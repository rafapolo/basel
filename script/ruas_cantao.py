"""Ruas desenhadas no cantão fora do recorte, por quadrado de 1 km como o relevo fino (2026-12-06).

Para cada quadrado de docs/data/cantao/terreno.json (script/terreno_cantao.py), a partir das vias e trilhos de bonde do
OSM (data/24-cantao/osm_ruas.json, script/baixa_osm.py):

  r_<E>-<N>.webp  máscara RGB sem perdas, 2048 px (~0,49 m/px, a mesma grade da foto f_*.webp; linha 0 = norte):
                  R asfalto, G calçada (calçadas, caminhos e praças pavimentados), B leito do bonde (cobertura 0..1)
  r_<E>-<N>.bin   'RC1\\0', u16 nº de meios-fios, u16 nº de trilhos, depois cada linha: u16 nº de pontos e os pontos em
                  u16 (coluna, linha) no quadrado, 1000 m / 65535 (1,5 cm). Trilho = eixo da via (a cidade põe os dois
                  trilhos a ±0,5 m); só 2D: a altura vem da malha do relevo já desenhada (docs/ruas_cantao.js), não do
                  raster, que difere dela em até 0,6 m (o erro do RTIN)
  ruas.json       índice: {quadrados: [{k, mascara, bin, mf, tr}]}

A máscara é pintada no shader do próprio relevo (como chao.js no centro): sem z-fighting e sem draw call a mais. Fica
de fora: túnel, ponte, camada negativa e caminho de terra, cascalho ou grama (as trilhas das Lange Erlen e de Bettingen
continuam a foto). O meio-fio sai onde a borda do asfalto encosta numa calçada, inclusive as desenhadas à parte no OSM
(sidewalk=separate); o vão entre a pista e uma calçada paralela (até 1,5 m) vira calçada.

  uv run --with numpy --with shapely --with pillow --with pyproj --with polars script/ruas_cantao.py
"""
import json
import struct
from pathlib import Path

import numpy as np
import polars as pl
import shapely
from PIL import Image, ImageDraw
from pyproj import Transformer
from shapely.geometry import LineString, MultiLineString, Polygon, box, shape
from shapely.ops import unary_union

from recorte import X0, X1, Z0, Z1, ORIGEM_E, ORIGEM_N

RAIZ = Path(__file__).resolve().parent.parent
OSM = RAIZ / 'data/24-cantao/osm_ruas.json'
SAIDA = RAIZ / 'docs/data/cantao'
PX = 2048          # pixels da máscara por quadrado (como a foto)
K = 2              # supersample da cobertura
Q = 65535 / 1000   # quantização das linhas: unidades por metro

VIAS = {  # largura da pista (m); a do centro (chao.py) mais as classes que só aparecem fora do recorte
    'primary': 9.0, 'primary_link': 6.0, 'secondary': 8.0, 'secondary_link': 6.0, 'tertiary': 7.0, 'tertiary_link': 5.5,
    'unclassified': 5.6, 'residential': 5.4, 'living_street': 5.0, 'service': 3.4, 'road': 5.0, 'construction': 4.0,
    'motorway': 11.0, 'motorway_link': 6.0,
}
CAMINHOS = {'footway': 2.2, 'path': 1.8, 'steps': 2.0, 'cycleway': 2.2, 'platform': 3.0, 'pedestrian': 6.0, 'track': 3.0}
SEM_PAVIMENTO = {'ground', 'dirt', 'grass', 'gravel', 'compacted', 'fine_gravel', 'unpaved', 'earth', 'mud', 'sand', 'pebblestone',
                 'woodchips', 'grass_paver', 'rock', 'wood'}
COM_CALCADA = {'primary', 'secondary', 'tertiary', 'unclassified', 'residential'}

bs = json.loads((RAIZ / 'data/23-fronteira/bs.json').read_text())['results']
CANTAO = unary_union([shape(r['geometry']) for r in bs]).buffer(100)
RECORTE = box(X0 + ORIGEM_E, ORIGEM_N - Z1, X1 + ORIGEM_E, ORIGEM_N - Z0)  # em LV95


def _largura(t, base):
    try:
        w = float(str(t.get('width', '')).replace(',', '.').split()[0])
        if 1.0 <= w <= 30:
            return w
    except (ValueError, IndexError):
        pass
    return base


def vias():
    """As vias do OSM em LV95, já classificadas: (linha, área, classe 'asf'|'cal'|'tram', calçadas laterais)."""
    tr = Transformer.from_crs(4326, 2056, always_xy=True)
    saida = []
    for e in json.loads(OSM.read_text())['elements']:
        t = e.get('tags', {})
        if e['type'] != 'way' or not e.get('geometry'):
            continue
        hw, rw = t.get('highway'), t.get('railway')
        if (hw is None and rw != 'tram') or t.get('tunnel') not in (None, 'no') or t.get('bridge') not in (None, 'no') \
                or str(t.get('layer', '0')).startswith('-') or t.get('indoor') == 'yes':
            continue
        if t.get('footway') == 'crossing' or t.get('area:highway'):
            continue  # a faixa de pedestres fica por cima da pista
        xs, ys = tr.transform([g['lon'] for g in e['geometry']], [g['lat'] for g in e['geometry']])
        pts = list(zip(xs, ys))
        if len(pts) < 2:
            continue
        linha = LineString(pts)
        fechado = len(pts) > 3 and pts[0] == pts[-1] and t.get('area') == 'yes'
        if rw == 'tram':
            saida.append((linha, linha.buffer(1.45, cap_style=2), 'tram', []))
        elif hw in VIAS:
            w = _largura(t, VIAS[hw])
            lados = t.get('sidewalk', t.get('sidewalk:both', ''))
            calc = []
            if hw in COM_CALCADA:
                if lados in ('both', 'left', 'yes'):
                    calc.append(linha.buffer(w / 2 + 1.9, single_sided=True, cap_style=2))
                if lados in ('both', 'right', 'yes'):
                    calc.append(linha.buffer(-(w / 2 + 1.9), single_sided=True, cap_style=2))
            area = Polygon(pts).buffer(0) if fechado else linha.buffer(w / 2, cap_style=2)
            saida.append((linha, area, 'asf', calc))
        elif hw in CAMINHOS:
            s = t.get('surface')
            if s in SEM_PAVIMENTO or t.get('tracktype', 'grade1') != 'grade1':
                continue
            if hw in ('path', 'track') and s is None:
                continue  # trilha sem superfície no OSM: quase sempre de terra
            w = _largura(t, CAMINHOS[hw])
            area = Polygon(pts).buffer(0) if fechado else linha.buffer(w / 2, cap_style=2)
            saida.append((linha, area, 'asf' if hw == 'track' else 'cal', []))
    return saida


def desenha(geo, x0, n1, img):
    """Pinta (255) os polígonos de geo em img, LV95 → pixel do quadrado (supersample K); buracos voltam a 0."""
    d = ImageDraw.Draw(img)
    s = PX * K / 1000
    polys = [g for g in getattr(geo, 'geoms', [geo]) if g.geom_type == 'Polygon' and not g.is_empty]
    for g in sorted(polys, key=lambda p: -p.area):  # ilha dentro de um buraco vem depois do buraco
        d.polygon([((x - x0) * s, (n1 - y) * s) for x, y in g.exterior.coords], fill=255)
        for it in g.interiors:
            d.polygon([((x - x0) * s, (n1 - y) * s) for x, y in it.coords], fill=0)
    return np.array(img) > 0


def linhas_de(geo):
    if geo.is_empty:
        return []
    if geo.geom_type == 'LineString':
        return [geo]
    if geo.geom_type in ('MultiLineString', 'GeometryCollection'):
        return [g for h in geo.geoms for g in linhas_de(h)]
    return []


def grava_linhas(ls, e0, n1):
    out = []
    for l in ls:
        c = np.round((np.array(l.coords) - [e0, n1]) * [Q, -Q]).clip(0, 65535).astype('<u2')
        out.append(struct.pack('<H', len(c)) + c.tobytes())
    return out


def main():
    V = vias()
    caixas = pl.DataFrame([(i, *a.bounds) for i, (_, a, _, _) in enumerate(V)], schema=['i', 'x0', 'y0', 'x1', 'y1'], orient='row')
    terreno = json.loads((SAIDA / 'terreno.json').read_text())
    indice, total = [], 0
    for qd in terreno['quadrados']:
        e0, n0 = (int(x) * 1000 for x in qd['k'].split('-'))
        e1, n1 = e0 + 1000, n0 + 1000
        q = box(e0, n0, e1, n1)
        valido = q.intersection(CANTAO).difference(RECORTE)  # onde há relevo fino do cantão
        if valido.is_empty:
            continue
        perto = caixas.filter((pl.col('x1') > e0 - 20) & (pl.col('x0') < e1 + 20) & (pl.col('y1') > n0 - 20) & (pl.col('y0') < n1 + 20))['i'].to_list()
        if not perto:
            continue
        asf = unary_union([V[i][1] for i in perto if V[i][2] == 'asf'] or [Polygon()])
        cal = unary_union([V[i][1] for i in perto if V[i][2] == 'cal'] + [c for i in perto for c in V[i][3]] or [Polygon()])
        tram = unary_union([V[i][1] for i in perto if V[i][2] == 'tram'] or [Polygon()])
        if not cal.is_empty and not asf.is_empty:  # o vão entre a pista e a calçada paralela vira calçada
            cal = unary_union([cal, asf.buffer(1.5).intersection(cal.buffer(1.5))]).difference(asf)
        cal = cal.difference(asf)
        q20 = valido.buffer(20, join_style=2)  # a máscara não pinta o recorte (lá vale chao.js), economiza bytes
        asf, cal, tram = asf.intersection(q20), cal.intersection(q20), tram.intersection(q20)

        # máscara: cobertura por sub-pixel
        W = PX * K
        A = desenha(asf, e0, n1, Image.new('L', (W, W), 0))
        C = desenha(cal, e0, n1, Image.new('L', (W, W), 0)) & ~A
        T = desenha(tram, e0, n1, Image.new('L', (W, W), 0))
        cob = lambda m: np.round(m.reshape(PX, K, PX, K).mean(axis=(1, 3)) * 255).astype(np.uint8)
        rgb = np.stack([cob(A), cob(C), cob(T)], axis=-1)

        # meio-fio: a borda do asfalto encostada numa calçada; trilhos: o eixo de cada via do bonde
        mf = []
        if not asf.is_empty and not cal.is_empty:
            borda = asf.boundary.intersection(cal.buffer(0.3)).intersection(valido)
            mf = [l.simplify(0.15) for l in linhas_de(shapely.line_merge(borda) if borda.geom_type == 'MultiLineString' else borda) if l.length > 1.0]
        tr = []
        for i in perto:
            if V[i][2] == 'tram':
                tr += [l for l in linhas_de(V[i][0].intersection(valido)) if l.length > 1.0]
        if not rgb.any() and not mf and not tr:
            continue
        nome = f"r_{qd['k']}"
        Image.fromarray(rgb, 'RGB').save(SAIDA / f'{nome}.webp', lossless=True, quality=100, method=6, exact=True)
        corpo = b'RC1\0' + struct.pack('<HH', len(mf), len(tr)) + b''.join(grava_linhas(mf, e0, n1) + grava_linhas(tr, e0, n1))
        (SAIDA / f'{nome}.bin').write_bytes(corpo)
        bm, bb = (SAIDA / f'{nome}.webp').stat().st_size, len(corpo)
        total += bm + bb
        indice.append({'k': qd['k'], 'mascara': bm, 'bin': bb, 'mf': len(mf), 'tr': len(tr)})
        print(qd['k'], f'{bm / 1e3:.0f} kB máscara, {bb / 1e3:.0f} kB linhas,', len(mf), 'meios-fios,', len(tr), 'trilhos,',
              f'{asf.intersection(valido).area / 1e3:.0f} mil m² de asfalto', flush=True)
    (SAIDA / 'ruas.json').write_text(json.dumps({'px': PX, 'quadrados': indice}, separators=(',', ':')))
    print(len(indice), 'quadrados,', round(total / 1e6, 2), 'MB; pior',
          max(indice, key=lambda x: x['mascara'] + x['bin'])['k'] if indice else '-')


if __name__ == '__main__':
    main()
