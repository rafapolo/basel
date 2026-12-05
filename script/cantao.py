"""Basel-Stadt inteira em caixa (2026-12-05): docs/data/cantao.bin.

Fora do recorte detalhado, os prédios do cantão (Basel, Riehen e Bettingen) entram como blocos: a planta do OSM
(data/24-cantao/osm_predios.json, baixado por script/baixa_osm.py) extrudada até a altura (andares do GWR, data.bs.ch 100230,
ou building:levels / height do OSM), apoiada no relevo de 30 m do Copernicus GLO-30 (data/22-entorno, prédios tirados por
erosão, como em script/entorno.py). O chão do cantão vai junto, numa grade de 30 m (a cidade esconde as células que o relevo
fino já cobre). Sem foto aérea, ruas nem detalhes: dá para detalhar depois, bloco a bloco (tarefa add-all-basel).

Formato (little-endian), coordenadas locais (mesma origem de predios.json):
  'CT1\\0', f32 x0, f32 z0, f32 passo, u16 nx, u16 nz, nx·nz × i16 altura do chão em dm (−32768 fora do cantão)
  u32 n; por prédio: i16 y0 dm, i16 y1 dm, u16 ano (0 sem), u16 np, np × (i16 x, i16 z) em 0,5 m

  uv run --with numpy --with scipy --with shapely --with pyproj --with polars script/cantao.py
"""
import json
import struct
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import polars as pl
from pyproj import Transformer
from scipy import ndimage
from shapely import STRtree
from shapely.geometry import Point, Polygon, shape
from shapely.ops import unary_union

import recorte as RC

RAIZ = Path(__file__).resolve().parent.parent
DADOS = RAIZ / 'docs' / 'data'
meta = json.loads((DADOS / 'predios.json').read_text())
OE, ON = meta['origem_lv95']
BASE = meta['base_z']
PASSO = 30.0
t84 = Transformer.from_crs('EPSG:4326', 'EPSG:2056', always_xy=True)

# contorno do cantão (swissBOUNDARIES3D, LV95)
bs = json.loads((RAIZ / 'data/23-fronteira/bs.json').read_text())['results']
geoms = []
for r in bs:
    g = r.get('geometry') or r.get('geo_shape', {}).get('geometry')
    if g:
        geoms.append(shape(g))
cantao = unary_union(geoms).buffer(0)
if cantao.bounds[0] < 1000:  # veio em WGS84: reprojeta
    from shapely.ops import transform
    cantao = transform(lambda x, y, z=None: t84.transform(x, y), cantao)
E0, N0, E1, N1 = cantao.bounds
print(f'cantão: {cantao.area / 1e6:.1f} km², {E0:.0f}–{E1:.0f} × {N0:.0f}–{N1:.0f}')
recorte = Polygon([(RC.E0, RC.N0), (RC.E1, RC.N0), (RC.E1, RC.N1), (RC.E0, RC.N1)])

# relevo de 30 m sem prédios
nx, nz = int((E1 - E0) / PASSO) + 2, int((N1 - N0) / PASSO) + 2
with tempfile.TemporaryDirectory() as tmp:
    raw = Path(tmp) / 'dem.tif'
    subprocess.run(['gdalwarp', '-q', '-overwrite', '-s_srs', 'EPSG:4326', '-t_srs', 'EPSG:2056', '-te', str(E0 - PASSO / 2), str(N0 - PASSO / 2),
                    str(E0 - PASSO / 2 + nx * PASSO), str(N0 - PASSO / 2 + nz * PASSO), '-ts', str(nx), str(nz), '-r', 'bilinear', '-ot', 'Float32', '-of', 'ENVI',
                    str(RAIZ / 'data/22-entorno/cop30_N47_E007.tif'), str(raw)], check=True)
    dem = np.fromfile(raw, dtype=np.float32).reshape(nz, nx)[::-1]  # linha 0 = sul (N0)
dem = ndimage.gaussian_filter(ndimage.grey_erosion(dem, size=(3, 3)), 1.0)
alt = lambda e, n: float(dem[min(nz - 1, max(0, int(round((n - N0) / PASSO)))), min(nx - 1, max(0, int(round((e - E0) / PASSO))))])

# grade do chão: só dentro do cantão
import shapely
ee, nn = np.meshgrid(E0 + np.arange(nx) * PASSO, N0 + np.arange(nz) * PASSO)
dentro = shapely.contains_xy(cantao.buffer(PASSO), ee, nn)
grade = np.where(dentro, np.round((dem - BASE) * 10), -32768).astype(np.int16)

# GWR: andares e ano por ponto (prédios existentes)
gwr = pl.read_parquet(RAIZ / 'data/raw/gwr_100230.parquet').select(['gkode', 'gkodn', 'gastw', 'gbauj', 'gstat']).drop_nulls(['gkode', 'gkodn'])
pts = [Point(e, n) for e, n in zip(gwr['gkode'].to_list(), gwr['gkodn'].to_list())]
arv = STRtree(pts)
andares, anos = gwr['gastw'].to_list(), gwr['gbauj'].to_list()

osm = json.loads((RAIZ / 'data/24-cantao/osm_predios.json').read_text())['elements']
saida, sem_gwr = [], 0
for w in osm:
    if w.get('type') != 'way' or 'geometry' not in w or len(w['geometry']) < 4:
        continue
    xy = [t84.transform(p['lon'], p['lat']) for p in w['geometry']]
    try:
        pol = Polygon(xy).buffer(0)
    except Exception:
        continue
    if pol.is_empty or pol.area < 8 or pol.geom_type != 'Polygon':
        continue
    c = pol.centroid
    if recorte.contains(c) or not cantao.contains(c):
        continue
    t = w.get('tags', {})
    lv, ano = None, 0
    for k in arv.query(pol, predicate='contains'):
        if andares[k]:
            lv = max(lv or 0, andares[k])
        if anos[k]:
            ano = int(anos[k])
    if lv is None:
        sem_gwr += 1
        try:
            lv = float(t.get('building:levels', 'x'))
        except ValueError:
            lv = {'garage': 1, 'garages': 1, 'shed': 1, 'roof': 1, 'carport': 1, 'house': 2, 'detached': 2, 'residential': 3, 'apartments': 4, 'industrial': 3, 'commercial': 3}.get(t.get('building'), 2)
    h = None
    try:
        h = float(str(t.get('height', '')).replace('m', ''))
    except ValueError:
        pass
    h = h or lv * 3.1 + (1.2 if lv <= 3 else 0.6)
    y0 = alt(c.x, c.y) - BASE
    ring = np.asarray(pol.simplify(0.4).exterior.coords)[:-1]
    if len(ring) < 3:
        continue
    loc = np.stack([(ring[:, 0] - OE) * 2, -(ring[:, 1] - ON) * 2], 1).round()
    if np.abs(loc).max() > 32000:
        continue
    saida.append((int(round(y0 * 10)), int(round((y0 + h) * 10)), ano, loc.astype('<i2')))

buf = bytearray(b'CT1\0')
x0, z0 = E0 - OE, -(N0 - ON)
buf += struct.pack('<fffHH', x0, z0, PASSO, nx, nz) + grade.astype('<i2').tobytes()
buf += struct.pack('<I', len(saida))
for y0, y1, ano, loc in saida:
    buf += struct.pack('<hhHH', y0, y1, ano, len(loc)) + loc.tobytes()
(DADOS / 'cantao.bin').write_bytes(bytes(buf))
print(f'{len(saida)} prédios fora do recorte ({sem_gwr} sem andares no GWR), chão {nx}×{nz}, {len(buf) / 1e6:.1f} MB')
