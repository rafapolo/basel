"""Ruas desenhadas no cantão fora do recorte, por quadrado de 1 km como o relevo fino (2026-12-06).

Para cada quadrado de docs/data/cantao/terreno.json (script/terreno_cantao.py), a partir das vias e trilhos de bonde do
OSM (data/24-cantao/osm_ruas.json, script/baixa_osm.py):

  r_<E>-<N>.webp  máscara RGBA sem perdas, 2048 px (~0,49 m/px, a mesma grade da foto f_*.webp; linha 0 = norte):
                  R asfalto, G calçada (calçadas, caminhos e praças pavimentados), B leito do bonde, A paralelepípedo (OSM
                  surface=sett/cobblestone, sobre o asfalto ou a calçada) como 255 − 127 × cobertura (cobertura 0..1)
  r_<E>-<N>.bin   'RC2\\0', u16 nº de meios-fios, u16 nº de trilhos, u16 nº de pinturas, depois cada linha: u16 nº de
                  pontos e os pontos em
                  u16 (coluna, linha) no quadrado, 1000 m / 65535 (1,5 cm). Trilho = eixo da via (a cidade põe os dois
                  trilhos a ±0,5 m); só 2D: a altura vem da malha do relevo já desenhada (docs/ruas_cantao.js), não do
                  raster, que difere dela em até 0,6 m (o erro do RTIN). As pinturas vêm depois dos trilhos, cada uma com
                  u16 tipo antes (1 linha de faixa branca tracejada, 2 ciclofaixa amarela tracejada, 3 faixa de pedestres:
                  a linha da travessia, as listras amarelas saem em docs/ruas_cantao.js)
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


PEDRA = {'sett', 'cobblestone', 'unhewn_cobblestone'}  # paralelepípedo (Riehen Dorf, os pátios e vielas antigas)
FAIXA_MARCADA = {'marked', 'zebra', 'uncontrolled'}  # faixa de pedestres pintada (amarela, na Suíça)
EIXO = {'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified'}


def _int(v, padrao=0):
    try:
        return int(str(v).split(';')[0])
    except (ValueError, TypeError):
        return padrao


def vias():
    """As vias do OSM em LV95, já classificadas: (linha, área, classe 'asf'|'cal'|'tram', calçadas laterais, extra), extra =
    {'pedra': paralelepípedo, 'w': largura, 'faixas': nº de faixas pintadas (0 = sem eixo), 'ciclo': lados com ciclofaixa
    (+1 esquerda, −1 direita), 'mao': sentido único}. As faixas de pedestres pintadas voltam à parte, (linha, None, 'zebra', [], {})."""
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
        if t.get('footway') == 'crossing' or t.get('cycleway') == 'crossing' or t.get('area:highway'):
            # a faixa de pedestres fica por cima da pista: só a pintura, quando marcada
            if t.get('footway') == 'crossing' and (t.get('crossing') in FAIXA_MARCADA or t.get('crossing:markings') not in (None, 'no')) \
                    and t.get('crossing') != 'unmarked':
                xs, ys = tr.transform([g['lon'] for g in e['geometry']], [g['lat'] for g in e['geometry']])
                if len(xs) >= 2:
                    saida.append((LineString(list(zip(xs, ys))), None, 'zebra', [], {}))
            continue
        xs, ys = tr.transform([g['lon'] for g in e['geometry']], [g['lat'] for g in e['geometry']])
        pts = list(zip(xs, ys))
        if len(pts) < 2:
            continue
        pedra = t.get('surface') in PEDRA
        linha = LineString(pts)
        fechado = len(pts) > 3 and pts[0] == pts[-1] and t.get('area') == 'yes'
        if rw == 'tram':
            saida.append((linha, linha.buffer(1.45, cap_style=2), 'tram', [], {'hw': 'tram'}))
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
            mao = t.get('oneway') in ('yes', '1', '-1')
            n = _int(t.get('lanes'), 0)
            if t.get('lane_markings') == 'no' or fechado or pedra:
                n = 0
            elif n == 0:
                n = 2 if hw in EIXO and not mao else 0
            elif n == 1 or w < 5.5:
                n = 0
            ciclo = []
            for chave, lados in (('cycleway', (1, -1)), ('cycleway:both', (1, -1)), ('cycleway:left', (1,)), ('cycleway:right', (-1,))):
                if t.get(chave) in ('lane', 'opposite_lane'):
                    ciclo += [l for l in lados if l not in ciclo]
            if t.get('cycleway') == 'lane' and mao:
                ciclo = [-1]
            saida.append((linha, area, 'asf', calc, {'pedra': pedra, 'w': w, 'faixas': n, 'ciclo': ciclo if w >= 6 else [], 'mao': mao,
                                               'hw': hw, 'n': t.get('name')}))
        elif hw in CAMINHOS:
            s = t.get('surface')
            if s in SEM_PAVIMENTO or t.get('tracktype', 'grade1') != 'grade1':
                continue
            if hw in ('path', 'track') and s is None:
                continue  # trilha sem superfície no OSM: quase sempre de terra
            w = _largura(t, CAMINHOS[hw])
            area = Polygon(pts).buffer(0) if fechado else linha.buffer(w / 2, cap_style=2)
            saida.append((linha, area, 'asf' if hw == 'track' else 'cal', [], {'pedra': pedra, 'hw': hw, 'n': t.get('name')}))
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


def pintura(V, perto, asf, tram, valido):
    """Faixas pintadas: (tipo, linha) com tipo 1 = linha de faixa tracejada branca (eixo e divisão das faixas), 2 = ciclofaixa
    (tracejado amarelo, 1,5 m da borda), 3 = faixa de pedestres (a linha da travessia; as listras amarelas saem no navegador).
    O eixo para nos cruzamentos (as outras pistas, com 1 m de folga) e onde o bonde corre no meio da rua."""
    out = []
    ruas = [i for i in perto if V[i][2] == 'asf' and V[i][1] is not None]
    if not ruas:
        return out
    arvore = shapely.STRtree([V[i][1] for i in ruas])
    for a, i in enumerate(ruas):
        linha, area, _, _, x = V[i]
        if not x.get('faixas') and not x.get('ciclo'):
            continue
        viz = [ruas[j] for j in arvore.query(area.buffer(2)) if j != a]
        corte = unary_union([V[j][1].buffer(1.0) for j in viz] + [tram.buffer(1.0)] if viz or not tram.is_empty else [Polygon()])
        w, n = x['w'], x.get('faixas', 0)
        offs = []
        if n >= 2:  # divisões entre as n faixas, simétricas no eixo (a pista de sentido único também)
            offs += [(1, w * (k / n - 0.5)) for k in range(1, n)]
        for lado in x.get('ciclo', []):
            offs.append((2, lado * (w / 2 - 1.5)))
        for tipo, d in offs:
            try:
                l = linha.offset_curve(d) if abs(d) > 0.01 else linha
            except Exception:
                continue
            g = l.difference(corte).intersection(valido)
            out += [(tipo, s.simplify(0.15)) for s in linhas_de(g) if s.length > 4]
    for i in perto:
        if V[i][2] != 'zebra':
            continue
        g = V[i][0].intersection(asf).intersection(valido)
        out += [(3, s) for s in linhas_de(g) if s.length > 2]
    return out


# ruas comerciais do cantão fora do recorte (como RUAS_LOJA em docs/fachadas.js): o centro de Riehen e as ruas de lojas
# de Kleinhüningen, Gundeldingen e St. Johann que ficam além da borda
RUAS_LOJA = {'Baselstrasse', 'Schmiedgasse', 'Rössligasse', 'Webergässchen', 'Kleinhüningerstrasse', 'Güterstrasse', 'Gundeldingerstrasse',
             'St. Johanns-Vorstadt', 'Elsässerstrasse', 'Hegenheimerstrasse', 'Klybeckstrasse'}


def eixos(V):
    """Eixos das ruas do cantão para as fachadas dos blocos c_*.bin (docs/fachadas.js: vitrine e toldo só na parede virada
    para uma rua): eixos.bin = 'EX1\\0', u32 nº de linhas, cada uma u8 classe (1 comercial ou de pedestres, 2 principal ou
    de bonde, 3 as outras), u8 0, u16 nº de pontos e os pontos em int16 (x, z locais em quartos de metro)."""
    out = []
    for linha, _, cls, _, x in V:
        hw = x.get('hw') if x else None
        if hw is None or hw in ('steps', 'platform', 'motorway', 'motorway_link'):
            continue
        c = 1 if hw == 'pedestrian' or x.get('n') in RUAS_LOJA else 2 if hw in ('primary', 'secondary', 'tertiary', 'living_street', 'tram') else 3
        l = linha.simplify(0.5)
        xs = np.array(l.coords)
        loc = np.stack([xs[:, 0] - ORIGEM_E, ORIGEM_N - xs[:, 1]], 1)
        if (np.abs(loc) > 8100).any():
            continue
        if ((loc[:, 0] > X0 + 30) & (loc[:, 0] < X1 - 30) & (loc[:, 1] > Z0 + 30) & (loc[:, 1] < Z1 - 30)).all():
            continue  # no recorte valem as ruas de docs/data/ruas.json
        q = np.round(loc * 4).astype('<i2')
        out.append(struct.pack('<BBH', c, 0, len(q)) + q.tobytes())
    corpo = b'EX1\0' + struct.pack('<I', len(out)) + b''.join(out)
    (SAIDA / 'eixos.bin').write_bytes(corpo)
    print('eixos.bin:', len(out), 'ruas,', round(len(corpo) / 1e3), 'kB')


def grava_linhas(ls, e0, n1):
    out = []
    for l in ls:
        c = np.round((np.array(l.coords) - [e0, n1]) * [Q, -Q]).clip(0, 65535).astype('<u2')
        out.append(struct.pack('<H', len(c)) + c.tobytes())
    return out


def main():
    V = vias()
    eixos(V)
    caixas = pl.DataFrame([(i, *(a if a is not None else l).bounds) for i, (l, a, _, _, _) in enumerate(V)], schema=['i', 'x0', 'y0', 'x1', 'y1'], orient='row')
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
        pedra = unary_union([V[i][1] for i in perto if V[i][1] is not None and V[i][4].get('pedra')] or [Polygon()])
        q20 = valido.buffer(20, join_style=2)  # a máscara não pinta o recorte (lá vale chao.js), economiza bytes
        asf, cal, tram, pedra = asf.intersection(q20), cal.intersection(q20), tram.intersection(q20), pedra.intersection(q20)

        # máscara: cobertura por sub-pixel
        W = PX * K
        A = desenha(asf, e0, n1, Image.new('L', (W, W), 0))
        C = desenha(cal, e0, n1, Image.new('L', (W, W), 0)) & ~A
        T = desenha(tram, e0, n1, Image.new('L', (W, W), 0))
        Pd = desenha(pedra, e0, n1, Image.new('L', (W, W), 0)) & (A | C)
        cob = lambda m: np.round(m.reshape(PX, K, PX, K).mean(axis=(1, 3)) * 255).astype(np.uint8)
        # A: paralelepípedo, gravado como 255 − 127 × cobertura: o navegador guarda a imagem pré-multiplicada pelo alfa, e
        # com alfa 0 o RGB do resto da máscara se perderia
        rgb = np.stack([cob(A), cob(C), cob(T), 255 - cob(Pd) // 2], axis=-1)

        # meio-fio: a borda do asfalto encostada numa calçada; trilhos: o eixo de cada via do bonde
        mf = []
        if not asf.is_empty and not cal.is_empty:
            borda = asf.boundary.intersection(cal.buffer(0.3)).intersection(valido)
            mf = [l.simplify(0.15) for l in linhas_de(shapely.line_merge(borda) if borda.geom_type == 'MultiLineString' else borda) if l.length > 1.0]
        tr = []
        for i in perto:
            if V[i][2] == 'tram':
                tr += [l for l in linhas_de(V[i][0].intersection(valido)) if l.length > 1.0]
        pin = pintura(V, perto, asf, tram, valido)
        if not rgb.any() and not mf and not tr:
            continue
        nome = f"r_{qd['k']}"
        Image.fromarray(rgb, 'RGBA').save(SAIDA / f'{nome}.webp', lossless=True, quality=100, method=6, exact=True)
        corpo = b'RC2\0' + struct.pack('<HHH', len(mf), len(tr), len(pin)) + b''.join(grava_linhas(mf, e0, n1) + grava_linhas(tr, e0, n1)) \
            + b''.join(struct.pack('<H', k) + b for k, b in zip([k for k, _ in pin], grava_linhas([l for _, l in pin], e0, n1)))
        (SAIDA / f'{nome}.bin').write_bytes(corpo)
        bm, bb = (SAIDA / f'{nome}.webp').stat().st_size, len(corpo)
        total += bm + bb
        indice.append({'k': qd['k'], 'mascara': bm, 'bin': bb, 'mf': len(mf), 'tr': len(tr), 'pin': len(pin)})
        print(qd['k'], f'{bm / 1e3:.0f} kB máscara, {bb / 1e3:.0f} kB linhas,', len(mf), 'meios-fios,', len(tr), 'trilhos,', len(pin), 'pinturas,',
              f'{asf.intersection(valido).area / 1e3:.0f} mil m² de asfalto', flush=True)
    (SAIDA / 'ruas.json').write_text(json.dumps({'px': PX, 'quadrados': indice}, separators=(',', ':')))
    print(len(indice), 'quadrados,', round(total / 1e6, 2), 'MB; pior',
          max(indice, key=lambda x: x['mascara'] + x['bin'])['k'] if indice else '-')


if __name__ == '__main__':
    main()
