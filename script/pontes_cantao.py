"""Pontes do cantão fora do recorte (2026-12-06): sobre a Wiese, o Birs, a ferrovia e as autoestradas.

Do OSM (data/24-cantao/osm_ruas.json): as vias e trilhos de bonde com bridge=* (menos as camadas negativas), que não caem
inteiras no recorte (lá valem cidade.js, chao.js e marcos.js). As linhas da mesma ponte, cortadas em vários trechos no
OSM, são juntadas pela ponta (mesma camada) antes de achar a cota: a cota de cada cabeceira é a da malha de relevo fino
desenhada (docs/data/cantao/t_*.bin; no recorte, terreno.v2.bin), o maior valor entre a ponta e 2 m para fora (a ponta
costuma cair na beira do barranco, como cotaPonta em chao.js), e o tabuleiro é reto entre as duas cabeceiras, nunca
abaixo do chão + 0,5 m (camada 1) ou + 5 m por camada a mais (o viaduto da A2 sobre a A3). O trecho dentro do recorte
fica de fora (a cota ainda usa a ponte inteira).

Saída: docs/data/cantao/pontes.json  {pontes: [{t: 'asf'|'cal'|'tram', w: largura (m), l: camada, c: [x, y, z, ...] em
dm, coordenadas locais, a cada ~4 m}]}. docs/ruas_cantao.js desenha o tabuleiro, a rua, o guarda-corpo e os trilhos;
docs/jogo.js usa as mesmas cotas como chão da e-bike.

  uv run --with numpy --with shapely --with pyproj --with matplotlib script/pontes_cantao.py
"""
import json
import struct
from collections import defaultdict
from pathlib import Path

import numpy as np
from matplotlib.tri import LinearTriInterpolator, Triangulation
from pyproj import Transformer
from shapely.geometry import LineString, Point, box
from shapely.ops import substring

import compacta
from recorte import X0, X1, Z0, Z1, ORIGEM_E, ORIGEM_N
from ruas_cantao import VIAS, CAMINHOS, _largura

RAIZ = Path(__file__).resolve().parent.parent
OSM = RAIZ / 'data/24-cantao/osm_ruas.json'
DOCS = RAIZ / 'docs/data'
SAIDA = DOCS / 'cantao'
REC = box(X0, Z0, X1, Z1)

# ---------- relevo: as malhas como o navegador as desenha ----------
IT = json.loads((SAIDA / 'terreno.json').read_text())
INTERP = {}
for q in IT['quadrados']:
    buf = (SAIDA / f"t_{q['k']}.bin").read_bytes()
    passo = struct.unpack_from('<f', buf, 12)[0]
    (col, lin, hh), idx = compacta.decodifica(buf[18:], 3, 3)
    col, lin, hh = (a.view(np.uint16).astype(np.float64) for a in (col, lin, hh))
    INTERP[q['k']] = LinearTriInterpolator(Triangulation(q['x0'] + col * passo, q['z0'] + lin * passo, idx.reshape(-1, 3)), hh / 100 - IT['off'])
T = json.loads((DOCS / 'predios.json').read_text())['terreno']
(col, lin, hh), idx = compacta.decodifica((DOCS / 'terreno.v2.bin').read_bytes(), 3, 3)
col, lin, hh = (a.view(np.uint16).astype(np.float64) for a in (col, lin, hh))
INTERP['rec'] = LinearTriInterpolator(Triangulation(T['x0'] + col * T['passo'], T['z0'] + lin * T['passo'], idx.reshape(-1, 3)), hh / 100 - T['off'])


def quad(x, z):
    return f'{int(np.floor((x + ORIGEM_E) / 1000))}-{int(np.floor((ORIGEM_N - z) / 1000))}'


def chao(x, z):
    """cota local da malha desenhada em (x, z); NaN fora de toda malha."""
    k = 'rec' if X0 + 1 < x < X1 - 1 and Z0 + 1 < z < Z1 - 1 else quad(x, z)
    for kk in (k, 'rec'):
        if kk in INTERP:
            v = INTERP[kk](np.array([x]), np.array([z]))
            if not np.ma.getmaskarray(v)[0]:
                return float(np.ma.getdata(v)[0])
    return float('nan')


def cota_ponta(p, q):
    """p = ponta, q = o vizinho para dentro da ponte."""
    d = np.subtract(p, q); d = d / (np.linalg.norm(d) or 1)
    hs = [chao(*p), chao(p[0] + d[0] * 2, p[1] + d[1] * 2), chao(p[0] + d[0] * 4, p[1] + d[1] * 4)]
    hs = [h for h in hs if not np.isnan(h)]
    return max(hs) if hs else float('nan')


def main():
    tr = Transformer.from_crs(4326, 2056, always_xy=True)
    vias = []
    for e in json.loads(OSM.read_text())['elements']:
        t = e.get('tags', {})
        if e['type'] != 'way' or not e.get('geometry') or t.get('bridge') in (None, 'no'):
            continue
        hw, rw = t.get('highway'), t.get('railway')
        if str(t.get('layer', '1')).startswith('-') or t.get('tunnel') not in (None, 'no'):
            continue
        if rw == 'tram':
            tipo, w = 'tram', 3.0
        elif hw in VIAS:
            tipo, w = 'asf', _largura(t, VIAS[hw])
        elif hw in CAMINHOS:
            tipo, w = 'cal', _largura(t, CAMINHOS[hw])
        else:
            continue
        xs, ys = tr.transform([g['lon'] for g in e['geometry']], [g['lat'] for g in e['geometry']])
        pts = [(x - ORIGEM_E, ORIGEM_N - y) for x, y in zip(xs, ys)]
        if len(pts) < 2 or LineString(pts).length < 3:
            continue
        try:
            camada = max(1, int(str(t.get('layer', '1')).split(';')[0]))
        except ValueError:
            camada = 1
        vias.append({'id': e['id'], 'pts': pts, 'tipo': tipo, 'w': w, 'l': camada, 'nos': (e['nodes'][0], e['nodes'][-1]) if 'nodes' in e else None})

    # junta os trechos da mesma ponte pela ponta (mesmo tipo e camada); só onde as pontas encostam duas a duas
    chave = lambda p: (round(p[0], 1), round(p[1], 1))
    pontas = defaultdict(list)
    for i, v in enumerate(vias):
        pontas[(chave(v['pts'][0]), v['tipo'], v['l'])].append(i)
        pontas[(chave(v['pts'][-1]), v['tipo'], v['l'])].append(i)
    usado, cadeias = set(), []
    for i, v in enumerate(vias):
        if i in usado:
            continue
        usado.add(i)
        pts = list(v['pts'])
        for frente in (True, False):
            while True:
                p = pts[-1] if frente else pts[0]
                viz = [j for j in pontas[(chave(p), v['tipo'], v['l'])] if j not in usado]
                if len(viz) != 1 or len(pontas[(chave(p), v['tipo'], v['l'])]) != 2:
                    break
                j = viz[0]; usado.add(j); q = vias[j]['pts']
                if chave(q[0]) != chave(p):
                    q = q[::-1]
                if frente:
                    pts = pts + q[1:]           # q começa em p
                else:
                    pts = q[::-1][:-1] + pts    # q começa em p: invertido, termina em p
        cadeias.append({**v, 'pts': pts})

    saida, n_rec = [], 0
    for c in cadeias:
        L = LineString(c['pts'])
        if REC.buffer(-1).contains(L):
            n_rec += 1
            continue
        hA, hB = cota_ponta(c['pts'][0], c['pts'][1]), cota_ponta(c['pts'][-1], c['pts'][-2])
        if np.isnan(hA) and np.isnan(hB):
            continue
        hA = hB if np.isnan(hA) else hA
        hB = hA if np.isnan(hB) else hB
        fora = L.difference(REC) if L.intersects(REC) else L
        for g in getattr(fora, 'geoms', [fora]):
            if g.geom_type != 'LineString' or g.length < 3:
                continue
            s0 = L.project(g.interpolate(0)); s1 = L.project(g.interpolate(g.length))
            if s1 < s0:
                s0, s1 = s1, s0
            # pontos a cada ~4 m, mantendo os vértices (curvas das rampas)
            cs = [L.project(Point(p)) for p in substring(L, s0, s1).coords]
            amostras = sorted(set(cs + list(np.arange(s0, s1, 4.0)) + [s1]))
            out = []
            for s in amostras:
                p = L.interpolate(s)
                y = hA + (hB - hA) * (s / L.length)
                h = chao(p.x, p.y)
                if not np.isnan(h):
                    y = max(y, h + (0.5 if c['l'] <= 1 else 5.0 * (c['l'] - 1)) * min(1.0, s / 12, (L.length - s) / 12))
                out += [int(round(p.x * 10)), int(round(y * 10)), int(round(p.y * 10))]
            saida.append({'t': c['tipo'], 'w': round(c['w'], 1), 'l': c['l'], 'c': out})
    (SAIDA / 'pontes.json').write_text(json.dumps({'pontes': saida}, separators=(',', ':')))
    print(len(vias), 'trechos de ponte do OSM,', len(cadeias), 'pontes juntadas,', n_rec, 'no recorte;', len(saida), 'gravadas,',
          round((SAIDA / 'pontes.json').stat().st_size / 1e3), 'kB')


if __name__ == '__main__':
    main()
