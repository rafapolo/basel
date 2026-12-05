"""Baixa da swisstopo (STAC de data.geo.admin.ch) tudo o que cobre Basel-Stadt inteira (2026-12-05): swissBUILDINGS3D 3.0
(folhas FileGDB), swissALTI3D 0,5 m e SWISSIMAGE 10 cm (quadrados de 1 km). Só a edição mais recente de cada folha ou
quadrado que toca o contorno do cantão (data/23-fronteira/bs.json, com 100 m de folga). Retomável: o que já está em disco
fica. Destino: data/raw/cantao/{sb3d,alti,img}/.

  uv run --with shapely script/baixa_cantao.py [sb3d|alti|img ...]
"""
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from shapely.geometry import box, shape
from shapely.ops import unary_union

RAIZ = Path(__file__).resolve().parent.parent
DEST = RAIZ / 'data/raw/cantao'
STAC = 'https://data.geo.admin.ch/api/stac/v0.9/collections/{c}/items?bbox=7.55,47.51,7.70,47.61&limit=100'
UA = {'User-Agent': 'basel-3d/0.1 (https://rafapolo.github.io/basel/)'}
COLECOES = {
    'sb3d': ('ch.swisstopo.swissbuildings3d_3_0', lambda a: a.endswith('.gdb.zip')),
    'alti': ('ch.swisstopo.swissalti3d', lambda a: a.endswith('_0.5_2056_5728.tif')),
    'img': ('ch.swisstopo.swissimage-dop10', lambda a: a.endswith('_0.1_2056.tif')),
}

bs = json.loads((RAIZ / 'data/23-fronteira/bs.json').read_text())['results']
cantao = unary_union([shape(r['geometry']) for r in bs]).buffer(100)


def itens(c):
    url, out = STAC.format(c=c), []
    while url:
        d = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60))
        out += d['features']
        url = next((l['href'] for l in d.get('links', []) if l.get('rel') == 'next'), None)
    return out


def toca(f):
    """o item toca o cantão? quadrados de 1 km pelo nome (EEEE-NNNN); folhas pela geometria (WGS84 → aproximação LV95)"""
    tid = f['id'].rsplit('_', 1)[-1]
    if '-' in tid and len(tid.split('-')[0]) == 4 and len(tid.split('-')[1]) == 4:
        e, n = (int(x) * 1000 for x in tid.split('-'))
        return box(e, n, e + 1000, n + 1000).intersects(cantao), tid
    import re
    if not re.fullmatch(r'\d{4}-\d{2}', tid):  # arquivos nacionais (a Suíça inteira, vários GB): fora
        return False, tid
    from pyproj import Transformer
    t = Transformer.from_crs(4326, 2056, always_xy=True)
    g = shape(f['geometry'])
    x0, y0 = t.transform(g.bounds[0], g.bounds[1]); x1, y1 = t.transform(g.bounds[2], g.bounds[3])
    return box(x0, y0, x1, y1).intersects(cantao), tid


def baixa(url, arq):
    if arq.exists() and arq.stat().st_size > 0:
        return f'já tinha {arq.name}'
    tmp = arq.with_suffix(arq.suffix + '.part')
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=600) as r, open(tmp, 'wb') as f:
        while bloco := r.read(1 << 20):
            f.write(bloco)
    tmp.rename(arq)
    return f'{arq.name}: {arq.stat().st_size / 1e6:.1f} MB'


for nome in sys.argv[1:] or list(COLECOES):
    col, filtro = COLECOES[nome]
    escolhidos = {}
    for f in itens(col):
        ok, tid = toca(f)
        if not ok:
            continue
        ano = int(f['id'].split('_')[-2]) if f['id'].split('_')[-2].isdigit() else 0
        if tid not in escolhidos or ano > escolhidos[tid][0]:
            escolhidos[tid] = (ano, f)
    (DEST / nome).mkdir(parents=True, exist_ok=True)
    tarefas = []
    for tid, (ano, f) in sorted(escolhidos.items()):
        for a, info in f['assets'].items():
            if filtro(a):
                tarefas.append((info['href'], DEST / nome / a))
    print(f'{nome}: {len(tarefas)} arquivos ({len(escolhidos)} folhas/quadrados)', flush=True)
    with ThreadPoolExecutor(6) as ex:
        for linha in ex.map(lambda t: baixa(*t), tarefas):
            print(' ', linha, flush=True)
