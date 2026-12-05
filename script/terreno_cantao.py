"""Relevo fino e foto aérea do cantão fora do recorte, por quadrado de 1 km (2026-12-05).

Para cada quadrado do swissALTI3D 0,5 m e da SWISSIMAGE 10 cm em data/raw/cantao (script/baixa_cantao.py) que toca
Basel-Stadt: malha adaptativa (script/rtin.py) numa grade de 1025 × 1025 (~0,98 m), sem os triângulos que caem no recorte
detalhado (lá vale terreno.v2.bin) nem fora do cantão; e a foto reduzida a 2048 px (~0,49 m) em WebP. A cidade baixa cada
quadrado só quando a câmera chega perto.

Saída em docs/data/cantao/: t_<E>_<N>.bin ('TT1\\0', i32 e0, i32 n0, f32 passo, u16 nlado, depois compacta.terreno: coluna,
linha, altura em cm acima de 244 − 10 m, triângulos), f_<E>_<N>.webp e terreno.json (índice).

  uv run --with numpy --with numba --with shapely --with pillow script/terreno_cantao.py
"""
import json
import struct
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from shapely.geometry import box, shape
from shapely.ops import unary_union
import shapely

import compacta
import rtin
from recorte import X0, X1, Z0, Z1, ORIGEM_E, ORIGEM_N, BASE_Z

RAIZ = Path(__file__).resolve().parent.parent
BRUTO = RAIZ / 'data/raw/cantao'
SAIDA = RAIZ / 'docs/data/cantao'
N = 1025
PASSO = 1000 / (N - 1)
OFF = 10.0
ERRO = 0.6

bs = json.loads((RAIZ / 'data/23-fronteira/bs.json').read_text())['results']
cantao = unary_union([shape(r['geometry']) for r in bs]).buffer(100)


def main():
    SAIDA.mkdir(parents=True, exist_ok=True)
    indice = []
    altis = {f.name.split('_')[2]: f for f in sorted((BRUTO / 'alti').glob('*_0.5_2056_5728.tif'))}
    imgs = {f.name.split('_')[2]: f for f in sorted((BRUTO / 'img').glob('*_0.1_2056.tif'))}
    for tid, alti in sorted(altis.items()):
        e0, n0 = (int(x) * 1000 for x in tid.split('-'))
        q = box(e0, n0, e0 + 1000, n0 + 1000)
        if not q.intersects(cantao):
            continue
        # o quadrado inteiro dentro do recorte: lá já existe o relevo fino
        lx0, lx1, lz0, lz1 = e0 - ORIGEM_E, e0 + 1000 - ORIGEM_E, -(n0 + 1000 - ORIGEM_N), -(n0 - ORIGEM_N)
        if lx0 >= X0 and lx1 <= X1 and lz0 >= Z0 and lz1 <= Z1:
            continue
        with tempfile.TemporaryDirectory() as tmp:
            raw = Path(tmp) / 'h.raw'
            subprocess.run(['gdalwarp', '-q', '-overwrite', '-te', str(e0), str(n0), str(e0 + 1000), str(n0 + 1000), '-ts', str(N), str(N),
                            '-r', 'average', '-ot', 'Float32', '-of', 'ENVI', str(alti), str(raw)], check=True)
            h = np.fromfile(raw, np.float32).reshape(N, N)  # linha 0 = norte
        verts, tris = rtin.malha(h.astype(np.float64), ERRO)
        x = lx0 + verts[:, 0] * PASSO
        z = lz0 + verts[:, 1] * PASSO
        cx, cz = x[tris].mean(1), z[tris].mean(1)
        fora_rec = ~((cx > X0) & (cx < X1) & (cz > Z0) & (cz < Z1))
        no_cantao = shapely.contains_xy(cantao, cx + ORIGEM_E, ORIGEM_N - cz)
        tris = tris[fora_rec & no_cantao]
        if not len(tris):
            continue
        usados = np.unique(tris)
        novo = np.full(len(verts), -1, np.int64); novo[usados] = np.arange(len(usados))
        tris = novo[tris].astype(np.uint32)
        v = verts[usados]
        hv = np.round((h[v[:, 1], v[:, 0]] - BASE_Z + OFF) * 100)
        hv = np.clip(hv, 0, 65535)
        xs, zs = (lx0 + v[:, 0] * PASSO)[tris], (lz0 + v[:, 1] * PASSO)[tris]
        area = (xs[:, 1] - xs[:, 0]) * (zs[:, 2] - zs[:, 0]) - (xs[:, 2] - xs[:, 0]) * (zs[:, 1] - zs[:, 0])
        inv = area > 0
        tris[inv] = tris[inv][:, [0, 2, 1]]
        corpo = b'TT1\0' + struct.pack('<iifH', e0, n0, PASSO, N - 1) + compacta.terreno(v[:, 0], v[:, 1], hv, tris)
        (SAIDA / f't_{tid}.bin').write_bytes(corpo)
        item = {'k': tid, 'x0': lx0, 'z0': lz0, 'bytes': len(corpo), 'nt': int(len(tris))}
        if tid in imgs:
            with tempfile.TemporaryDirectory() as tmp:
                png = Path(tmp) / 'f.tif'
                subprocess.run(['gdal_translate', '-q', '-outsize', '2048', '2048', '-r', 'average', str(imgs[tid]), str(png)], check=True)
                im = Image.open(png).convert('RGB')
                im.save(SAIDA / f'f_{tid}.webp', quality=78, method=6)
            item['foto'] = (SAIDA / f'f_{tid}.webp').stat().st_size
        indice.append(item)
        print(tid, len(tris), 'triângulos', round(len(corpo) / 1e6, 2), 'MB', 'foto' if 'foto' in item else 'sem foto', flush=True)
    (SAIDA / 'terreno.json').write_text(json.dumps({'passo': PASSO, 'nlado': N - 1, 'off': OFF, 'quadrados': indice}, separators=(',', ':')))
    print(len(indice), 'quadrados,', round(sum(i['bytes'] for i in indice) / 1e6, 1), 'MB de malha,', round(sum(i.get('foto', 0) for i in indice) / 1e6, 1), 'MB de foto')


if __name__ == '__main__':
    main()
