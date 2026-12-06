"""Mobiliário e vida do cantão fora do recorte, por quadrado de 1 km (2026-12-06).

Fora do recorte detalhado (script/recorte.py), em Basel-Stadt inteira (Riehen e Bettingen), do OpenStreetMap (Overpass,
data/24-cantao/osm_vida.json, baixado por script/baixa_osm.py; © OpenStreetMap contributors, ODbL):
  - postes de luz: os street_lamp do OSM (poucos: 357 no cantão) e, onde o OSM não tem, postes sintéticos a cada ~30 m
    ao longo das ruas, alternando os lados (a foto aérea e o Street View mostram poste em toda rua);
  - bancos, lixeiras e semáforos (o semáforo na borda da rua mais próxima, virado para ela);
  - paradas de bonde e ônibus (tram_stop, bus_stop e platform a menos de 15 m viram uma só), com abrigo nas de bonde e
    nas de ônibus com shelter=yes;
  - carros estacionados na fila das ruas residenciais (a regra dos 'estacionados' de docs/vida.js) e nos estacionamentos
    de superfície (amenity=parking sem underground/multi-storey/rooftop);
  - caminhos para os pedestres esparsos (footway, path, pedestrian, living_street, residential);
  - linhas de bonde (route=tram) cortadas pelo cantão e fora do recorte, com as paradas, para os bondes que saem do centro.
A altura de tudo vem da própria malha do relevo fino do quadrado (docs/data/cantao/t_*.bin, script/terreno_cantao.py),
interpolada nos triângulos, para assentar exatamente no chão que o navegador desenha; fora dela, o chão de 30 m
(docs/data/cantao.bin). Coordenadas locais como no resto do projeto (x = leste, z = −norte, y = cota − BASE_Z).

Saída em docs/data/cantao/:
  v_<E>-<N>.json   por quadrado: p postes, b bancos, l lixeiras, s semáforos, pa paradas, ab abrigos, c carros (listas planas
                   x, y, z, ângulo[, extra], em dm e centésimos de radiano) e g caminhos ([tipo, x, y, z, ...])
  vida.json        índice dos quadrados com as contagens
  bondes.json      trechos das linhas de bonde fora do recorte: linha, operadora, pontos a cada 3 m (x, y, z em dm) e as paradas (s em m)

  uv run --with polars --with shapely --with pyproj --with numpy --with matplotlib script/vida_cantao.py
Consulta do Overpass: CONSULTAS['data/24-cantao/osm_vida.json'] em script/baixa_osm.py. Fontes fixas (bs.json, cantao.bin) em
data/; BASEL_DADOS=<pasta> aponta para outro data/ (uma worktree sem os dados brutos).
"""
import json
import math
import os
import struct
from pathlib import Path

import numpy as np
import polars as pl
import shapely
from matplotlib.tri import LinearTriInterpolator, Triangulation
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon, shape
from shapely.ops import linemerge, unary_union

import compacta
from recorte import X0, X1, Z0, Z1, ORIGEM_E, ORIGEM_N, BASE_Z

RAIZ = Path(__file__).resolve().parent.parent
DADOS = Path(os.environ.get('BASEL_DADOS', RAIZ / 'data'))
DOCS = RAIZ / 'docs/data'
SAIDA = DOCS / 'cantao'
OSM = next(p for p in [RAIZ / 'data/24-cantao/osm_vida.json', DADOS / '24-cantao/osm_vida.json'] if p.exists())
rng = np.random.default_rng(24)
tr = Transformer.from_crs(4326, 2056, always_xy=True)

bs = json.loads((DADOS / '23-fronteira/bs.json').read_text())['results']
CANTAO_LV = unary_union([shape(r['geometry']) for r in bs]).buffer(0)
CANTAO = shapely.transform(CANTAO_LV, lambda c: np.stack([c[:, 0] - ORIGEM_E, ORIGEM_N - c[:, 1]], 1))  # em coordenadas locais
shapely.prepare(CANTAO)
REC = shapely.box(X0, Z0, X1, Z1)


def local(lon, lat):
    e, n = tr.transform(lon, lat)
    return e - ORIGEM_E, ORIGEM_N - n


def fora(x, z, folga=2.0):
    """fora do recorte (lá vale docs/data/detalhes.json) e dentro do cantão."""
    x, z = np.asarray(x, float), np.asarray(z, float)
    noRec = (x > X0 - folga) & (x < X1 + folga) & (z > Z0 - folga) & (z < Z1 + folga)
    return ~noRec & shapely.contains_xy(CANTAO, x, z)


def quad(x, z):
    return f'{int(math.floor((x + ORIGEM_E) / 1000))}-{int(math.floor((ORIGEM_N - z) / 1000))}'


# ---------- relevo: a malha fina de cada quadrado, como o navegador a monta; fora dela, o chão de 30 m ----------
IT = json.loads((SAIDA / 'terreno.json').read_text())
INTERP = {}
for q in IT['quadrados']:
    buf = (SAIDA / f"t_{q['k']}.bin").read_bytes()
    passo = struct.unpack_from('<f', buf, 12)[0]
    (col, lin, hh), idx = compacta.decodifica(buf[18:], 3, 3)
    col, lin, hh = (a.view(np.uint16).astype(np.float64) for a in (col, lin, hh))
    t = Triangulation(q['x0'] + col * passo, q['z0'] + lin * passo, idx.reshape(-1, 3))
    INTERP[q['k']] = LinearTriInterpolator(t, hh / 100 - IT['off'])
cb = (DOCS / 'cantao.bin').read_bytes()
cx0, cz0, CP = struct.unpack_from('<fff', cb, 4)
cnx, cnz = struct.unpack_from('<HH', cb, 16)
CH = np.frombuffer(cb, np.int16, cnx * cnz, 20).reshape(cnz, cnx).astype(np.float64)


def grosso(x, z):
    fi, fj = (x - cx0) / CP, (cz0 - z) / CP
    i, j = np.clip(np.floor(fi).astype(int), 0, cnx - 2), np.clip(np.floor(fj).astype(int), 0, cnz - 2)
    u, v = fi - i, fj - j
    a, b, d, e = CH[j, i], CH[j, i + 1], CH[j + 1, i], CH[j + 1, i + 1]
    h = ((a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + e * u) * v) / 10
    return np.where((a == -32768) | (b == -32768) | (d == -32768) | (e == -32768), np.nan, h)


def alturas(x, z, so_fina=False):
    """cota local nos pontos; NaN onde não há malha fina (so_fina) ou chão nenhum."""
    x, z = np.atleast_1d(np.asarray(x, float)), np.atleast_1d(np.asarray(z, float))
    h = np.full(len(x), np.nan)
    ks = np.array([quad(a, b) for a, b in zip(x, z)])
    for k in np.unique(ks):
        if k in INTERP:
            s = ks == k
            v = INTERP[k](x[s], z[s])
            h[s] = np.where(np.ma.getmaskarray(v), np.nan, np.ma.getdata(v))
    if not so_fina:
        f = np.isnan(h)
        if f.any():
            h[f] = grosso(x[f], z[f])
    return h


# ---------- prédios (para nada nascer dentro de um) ----------
cx = (DOCS / 'cantao/caixas.bin').read_bytes()
n, o, polis = struct.unpack_from('<I', cx)[0], 4, []
for _ in range(n):
    y0, y1, idp, npt = struct.unpack_from('<hhHH', cx, o); o += 8
    pts = np.frombuffer(cx, np.int16, npt * 2, o).reshape(-1, 2) / 2; o += npt * 4
    if npt >= 3:
        polis.append(Polygon(pts).buffer(0))
ARV_P = STRtree(polis)


def em_predio(x, z, folga=0.4):
    return len(ARV_P.query(Point(x, z).buffer(folga), predicate='intersects')) > 0


# ---------- OSM ----------
D = json.loads(OSM.read_text())['elements']
nos = [e for e in D if e['type'] == 'node']
vias = [e for e in D if e['type'] == 'way' and 'highway' in e.get('tags', {})]
estac = [e for e in D if e['type'] == 'way' and e.get('tags', {}).get('amenity') == 'parking']
rels = [e for e in D if e['type'] == 'relation']
pontes = {e['id'] for e in D if e['type'] == 'way' and e.get('tags', {}).get('railway') == 'tram'}  # trilho em ponte (a consulta só traz esses)
LARG = {'primary': 10, 'secondary': 8, 'tertiary': 7, 'unclassified': 6, 'residential': 6, 'living_street': 5, 'service': 3.5, 'pedestrian': 6,
        'footway': 2, 'path': 1.6, 'cycleway': 2, 'steps': 2, 'track': 3}
RUAS_CARRO = {'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service'}


def geo_local(e):
    g = e.get('geometry') or []
    return np.array([local(p['lon'], p['lat']) for p in g if p]) if g else np.zeros((0, 2))


linhas = []  # (tipo, LineString local, tags)
for e in vias:
    t = e['tags']
    c = geo_local(e)
    if len(c) < 2:
        continue
    linhas.append((t['highway'], LineString(c), t))
print(len(linhas), 'vias do OSM')
ruas = [(t, g, tg) for t, g, tg in linhas if t in RUAS_CARRO and tg.get('service') not in ('driveway',)]
ARV_R = STRtree([g for _, g, _ in ruas])


def rua_perto(x, z, maxd=40):
    """(tangente ux, uz, distância, largura, ponto mais próximo) da rua de carro mais próxima, ou None."""
    pt = Point(x, z)
    i = ARV_R.nearest(pt)
    if i is None:
        return None
    t, g, _ = ruas[int(i)]
    d = g.distance(pt)
    if d > maxd:
        return None
    s = g.project(pt)
    a, b = g.interpolate(max(0, s - 1)), g.interpolate(min(g.length, s + 1))
    dx, dz = b.x - a.x, b.y - a.y
    L = math.hypot(dx, dz) or 1
    p = g.interpolate(s)
    return dx / L, dz / L, d, LARG.get(t, 6), (p.x, p.y)


# trilhos de bonde (das relações): carros e postes sintéticos ficam longe
trilhos = []
for r in rels:
    for m in r.get('members', []):
        if m['type'] == 'way' and m.get('geometry') and m.get('role', '') in ('', 'forward', 'backward'):
            c = np.array([local(p['lon'], p['lat']) for p in m['geometry'] if p])
            if len(c) >= 2:
                trilhos.append(LineString(c))
ARV_T = STRtree(trilhos)


def perto_trilho(x, z, d=3.5):
    return len(ARV_T.query(Point(x, z).buffer(d), predicate='intersects')) > 0


saida = {}


def poe(k, cat, *vals):
    saida.setdefault(k, {}).setdefault(cat, []).extend(vals)


def item(cat, x, z, ang=None, extra=None, so_fina=True, y=None):
    if not fora(x, z):
        return False
    if y is None:
        y = float(alturas(x, z, so_fina)[0])
    if not np.isfinite(y):
        return False
    v = [round(x * 10), round(y * 10), round(z * 10)]
    if ang is not None:
        v.append(round(ang * 100))
    if extra is not None:
        v.append(int(extra))
    poe(quad(x, z), cat, *v)
    return True


ang = lambda nx, nz: math.atan2(nx, nz)

# ---------- nós do OSM: postes, bancos, lixeiras, semáforos, paradas ----------
cont = {}
lamp_osm = []
paradas = []  # [x, z, tipo (0 ônibus, 1 bonde), abrigo]
for e in nos:
    t = e.get('tags', {})
    x, z = local(e['lon'], e['lat'])
    if not fora(x, z):
        continue
    hw, am = t.get('highway'), t.get('amenity')
    if hw == 'street_lamp':
        if not em_predio(x, z, 0.2) and item('p', x, z, 0):
            lamp_osm.append((x, z))
    elif am == 'bench':
        r = rua_perto(x, z, 30)
        a = 0.0
        if r:  # de frente para a rua
            px, pz = r[4]
            a = ang(px - x, pz - z) if r[2] > 0.3 else ang(-r[1], r[0])
        item('b', x, z, a)
    elif am == 'waste_basket':
        item('l', x, z)
    elif hw == 'traffic_signals':
        r = rua_perto(x, z, 25)
        if not r:
            continue
        ux, uz, d, larg, (px, pz) = r
        nx, nz = uz, -ux  # à direita de quem vai no sentido da via
        off = larg / 2 + 0.9
        sx, sz = px + nx * off, pz + nz * off
        if em_predio(sx, sz, 0.3):
            sx, sz = px - nx * off, pz - nz * off
            ux, uz = -ux, -uz
        item('s', sx, sz, ang(-ux, -uz))  # as luzes olham para quem vem
    elif hw == 'bus_stop' or t.get('railway') == 'tram_stop' or t.get('public_transport') == 'platform':
        tipo = 1 if (t.get('railway') == 'tram_stop' or t.get('tram') == 'yes' or t.get('train') == 'yes') else 0
        paradas.append([x, z, tipo, t.get('shelter') == 'yes'])
# paradas a menos de 15 m viram uma só (a do abrigo, se houver)
usada = [False] * len(paradas)
for i, (x, z, tipo, ab) in enumerate(paradas):
    if usada[i]:
        continue
    grupo = [j for j in range(i, len(paradas)) if not usada[j] and math.hypot(paradas[j][0] - x, paradas[j][1] - z) < 15]
    for j in grupo:
        usada[j] = True
    tipo = max(paradas[j][2] for j in grupo)
    ab = any(paradas[j][3] for j in grupo)
    x, z = np.mean([paradas[j][0] for j in grupo]), np.mean([paradas[j][1] for j in grupo])
    r = rua_perto(x, z, 30)
    a = 0.0
    if r:
        ux, uz, d, larg, (px, pz) = r
        # na borda da rua (o nó costuma estar no eixo, ou no trilho)
        if d < larg / 2 + 1:
            nx, nz = uz, -ux
            if em_predio(px + nx * (larg / 2 + 1.5), pz + nz * (larg / 2 + 1.5)):
                nx, nz = -nx, -nz
            x, z = px + nx * (larg / 2 + 1.5), pz + nz * (larg / 2 + 1.5)
        a = ang(px - x, pz - z)  # +z olha para a rua
    if em_predio(x, z, 0.3):
        continue
    item('pa', x, z, a, tipo)
    if ab or tipo == 1:  # as paradas de bonde de Basel quase todas têm abrigo; o OSM raramente marca shelter=yes
        nx, nz = math.sin(a), math.cos(a)
        item('ab', x - nx * 1.2, z - nz * 1.2, a)

# ---------- postes sintéticos: a cada ~30 m nas ruas, lados alternados, onde o OSM não tem ----------
arv_l = STRtree([Point(p) for p in lamp_osm]) if lamp_osm else None
sint = []
for t, g, tg in ruas:
    if t not in ('primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street') or tg.get('bridge') or tg.get('tunnel'):
        continue
    larg = LARG[t]
    L = g.length
    lado = 1 if (hash(round(g.coords[0][0])) & 1) else -1
    for s in np.arange(12, L - 6, 30.0):
        p, q = g.interpolate(s), g.interpolate(min(L, s + 1))
        ux, uz = q.x - p.x, q.y - p.y
        Lt = math.hypot(ux, uz) or 1
        ux, uz = ux / Lt, uz / Lt
        nx, nz = uz * lado, -ux * lado
        x, z = p.x + nx * (larg / 2 + 0.5), p.y + nz * (larg / 2 + 0.5)
        lado = -lado
        if not fora(x, z, 4) or em_predio(x, z, 0.5) or perto_trilho(x, z, 2.5):
            continue
        if arv_l is not None and len(arv_l.query(Point(x, z).buffer(15), predicate='intersects')):
            continue
        sint.append((x, z))
# tira os que caem perto de outro (cruzamentos, ruas paralelas)
if sint:
    S = np.array(sint)
    arv_s = STRtree([Point(p) for p in sint])
    vivo = np.ones(len(S), bool)
    for i in range(len(S)):
        if not vivo[i]:
            continue
        for j in arv_s.query(Point(S[i]).buffer(12)):
            if j > i:
                vivo[j] = False
    for x, z in S[vivo]:
        item('p', x, z, 0)
    print(int(vivo.sum()), 'postes sintéticos,', len(lamp_osm), 'do OSM')

# ---------- carros estacionados: fila no lado esquerdo das ruas residenciais (como vida.js) ----------
FILA = {'residential': 6, 'tertiary': 7, 'unclassified': 6, 'living_street': 5}


def h01(x, z):
    v = (int(round(x * 3)) * 73856093) ^ (int(round(z * 3)) * 19349663)
    v = (v * 0x9E3779B1) & 0xFFFFFFFF
    return ((v ^ (v >> 15)) & 0xFFFFFF) / 0xFFFFFF


ncar = 0
for t, g, tg in ruas:
    larg = FILA.get(t)
    if t == 'service' and tg.get('service') == 'parking_aisle':
        larg = 6
    if not larg or tg.get('bridge') or tg.get('tunnel'):
        continue
    c = np.array(g.coords)
    lados = (1, -1) if t == 'service' else (1,)
    for i in range(len(c) - 1):
        ax, az = c[i]
        bx, bz = c[i + 1]
        L = math.hypot(bx - ax, bz - az)
        if L < 14:
            continue
        ux, uz = (bx - ax) / L, (bz - az) / L
        for lado in lados:
            nx, nz = uz * lado, -ux * lado
            off = larg / 2 - 1.05
            for s in np.arange(7, L - 7, 5.3):
                x, z = ax + ux * s + nx * off, az + uz * s + nz * off
                hh = h01(x, z)
                if hh < 0.38 or not fora(x, z, 3) or em_predio(x, z, 1.0) or perto_trilho(x, z, 3.0):
                    continue
                a = ang(ux, uz) + (math.pi if hh > 0.7 else 0)
                if item('c', x, z, a, int(hh * 997) % 10):
                    ncar += 1
# estacionamentos de superfície: fileiras de vagas de 2,5 × 5 m alinhadas ao retângulo mínimo, ~65% ocupadas
for e in estac:
    t = e['tags']
    if t.get('parking') in ('underground', 'multi-storey', 'rooftop') or t.get('location') == 'underground' or t.get('layer', '0').startswith('-'):
        continue
    c = geo_local(e)
    if len(c) < 4:
        continue
    pg = Polygon(c).buffer(0)
    if pg.area < 60 or pg.area > 40000 or not fora(*np.array(pg.centroid.coords[0]), 2):
        continue
    mr = np.array(pg.minimum_rotated_rectangle.exterior.coords)[:4]
    e1, e2 = mr[1] - mr[0], mr[2] - mr[1]
    if np.hypot(*e1) < np.hypot(*e2):
        e1, e2 = e2, e1
    u = e1 / np.hypot(*e1)
    w = np.array([-u[1], u[0]])
    cc = np.array(pg.centroid.coords[0])
    pr = (c - cc) @ np.stack([u, w], 1)
    (a0, b0), (a1, b1) = pr.min(0), pr.max(0)
    dentro_lote = pg.buffer(-0.4)
    linha_v = 0
    for b in np.arange(b0 + 2.5, b1 - 2.4, 1.0):
        fase = linha_v % 16  # vaga 5 m, vaga 5 m, corredor 6 m
        linha_v += 1
        if fase not in (0, 5):
            continue
        for a in np.arange(a0 + 1.25, a1 - 1.2, 2.5):
            x, z = cc + u * a + w * b
            hh = h01(x, z)
            if hh < 0.35:
                continue
            vaga = shapely.affinity.rotate(shapely.box(-1.2, -2.4, 1.2, 2.4), -math.degrees(math.atan2(w[0], w[1])), origin=(0, 0))
            vaga = shapely.affinity.translate(vaga, x, z)
            if not dentro_lote.contains(vaga) or em_predio(x, z, 1.2) or perto_trilho(x, z, 3):
                continue
            if item('c', x, z, ang(w[0], w[1]) + (math.pi if fase == 5 else 0), int(hh * 997) % 10):
                ncar += 1
print(ncar, 'carros estacionados')

# ---------- caminhos dos pedestres ----------
PED = {'footway': 0, 'path': 0, 'pedestrian': 0, 'living_street': 1, 'residential': 1}
caminhos = {}
for t, g, tg in linhas:
    if t not in PED or tg.get('bridge') or tg.get('tunnel') or tg.get('footway') == 'crossing' or g.length < 25:
        continue
    gg = g.segmentize(8)
    c = np.array(gg.coords)
    ok = fora(c[:, 0], c[:, 1], 3)
    if ok.mean() < 0.9:
        continue
    c = c[ok]
    y = alturas(c[:, 0], c[:, 1], True)
    if np.isnan(y).any():
        continue
    k = quad(*c[len(c) // 2])
    v = [PED[t]]
    for (x, z), yy in zip(c, y):
        v += [round(x * 10), round(yy * 10), round(z * 10)]
    caminhos.setdefault(k, []).append((g.length, v))
for k, cs in caminhos.items():
    cs.sort(key=lambda a: -a[0])
    saida.setdefault(k, {})['g'] = [v for _, v in cs[:160]]

# ---------- grava os quadrados ----------
for f in SAIDA.glob('v_*.json'):
    f.unlink()
indice = []
CAT = ('p', 'b', 'l', 's', 'pa', 'ab', 'c')
TAM = {'p': 4, 'b': 4, 'l': 3, 's': 4, 'pa': 5, 'ab': 4, 'c': 5}
for k in sorted(saida):
    d = saida[k]
    txt = json.dumps(d, separators=(',', ':'))
    (SAIDA / f'v_{k}.json').write_text(txt)
    e0, n0 = (int(a) * 1000 for a in k.split('-'))
    cont = {c: len(d.get(c, [])) // TAM[c] for c in CAT}
    cont['g'] = len(d.get('g', []))
    indice.append({'k': k, 'x0': e0 - ORIGEM_E, 'z0': -(n0 + 1000 - ORIGEM_N), 'bytes': len(txt), **cont})
tot = pl.DataFrame(indice)
print(tot.select([pl.col(c).sum() for c in (*CAT, 'g', 'bytes')]))

# ---------- bondes: linhas route=tram, cortadas pelo cantão e fora do recorte ----------
trechos = []
aceitos = {}  # linha → [LineString] já aceitos (sem duplicar variantes no mesmo trilho)
rels.sort(key=lambda r: -sum(len(m.get('geometry') or []) for m in r.get('members', [])))
for r in rels:
    t = r.get('tags', {})
    ref = t.get('ref', '?')
    op = 'BLT' if 'BLT' in t.get('operator', '') else 'BVB'
    # encadeia as vias na ordem da relação
    cadeias, atual, ponte_cad, ponte_at = [], [], [], []
    for m in r.get('members', []):
        if m['type'] != 'way' or m.get('role', '') not in ('', 'forward', 'backward') or not m.get('geometry'):
            continue
        c = [local(p['lon'], p['lat']) for p in m['geometry'] if p]
        if len(c) < 2:
            continue
        eh_ponte = m['ref'] in pontes
        if not atual:
            atual, ponte_at = list(c), [eh_ponte] * len(c)
            continue
        fim, ini = atual[-1], atual[0]
        dist = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1])
        if dist(fim, c[-1]) < 1:
            c = c[::-1]
        elif dist(fim, c[0]) >= 1 and len(atual) == len(ponte_at) and min(dist(ini, c[0]), dist(ini, c[-1])) < 1 and not cadeias:
            atual, ponte_at = atual[::-1], ponte_at[::-1]  # a primeira via estava ao contrário
            if dist(atual[-1], c[-1]) < 1:
                c = c[::-1]
        elif dist(fim, c[0]) >= 1:
            cadeias.append((atual, ponte_at)); atual, ponte_at = list(c), [eh_ponte] * len(c)
            continue
        atual += c[1:]; ponte_at += [eh_ponte] * (len(c) - 1)
    if atual:
        cadeias.append((atual, ponte_at))
    paradas_r = [local(m['lon'], m['lat']) for m in r.get('members', []) if m['type'] == 'node' and m.get('role', '').startswith('stop') and 'lon' in m]
    for c, pt in cadeias:
        c = np.array(c)
        if len(c) < 2:
            continue
        g = LineString(c)
        # reamostra a cada 3 m
        ss = np.arange(0, g.length, 3.0)
        P = shapely.get_coordinates(shapely.line_interpolate_point(g, ss))
        # ponte: pelo vértice mais próximo
        acc = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))])
        iv = np.clip(np.searchsorted(acc, ss) - 1, 0, len(c) - 1)
        pon = np.array(pt)[iv]
        ok = fora(P[:, 0], P[:, 1], 0)
        # trechos contíguos fora do recorte
        i = 0
        while i < len(P):
            if not ok[i]:
                i += 1
                continue
            j = i
            while j + 1 < len(P) and ok[j + 1]:
                j += 1
            if (j - i) * 3 >= 200:
                Q, pq = P[i:j + 1], pon[i:j + 1]
                lq = LineString(Q)
                dup = any(np.mean(shapely.distance(shapely.points(Q[::3]), a) < 1.5) > 0.8 for a in aceitos.get(ref, []))
                if not dup:
                    y = alturas(Q[:, 0], Q[:, 1])
                    # vale (Reno, Wiese): ponte é reta entre as pontas
                    y = np.where(np.isnan(y), np.nanmean(y), y)
                    a = 0
                    while a < len(pq):
                        if not pq[a]:
                            a += 1; continue
                        b = a
                        while b + 1 < len(pq) and pq[b + 1]:
                            b += 1
                        ya, yb = y[max(0, a - 1)], y[min(len(y) - 1, b + 1)]
                        y[a:b + 1] = np.linspace(ya, yb, b - a + 1)
                        a = b + 1
                    sp = []
                    for px, pz in paradas_r:
                        d = lq.distance(Point(px, pz))
                        if d < 25:
                            s = lq.project(Point(px, pz))
                            if 20 < s < lq.length - 20:
                                sp.append(round(s))
                    trechos.append({'l': ref, 'e': op, 'c': [int(v) for xyz in zip(np.round(Q[:, 0] * 10), np.round((y + 0.06) * 10), np.round(Q[:, 1] * 10)) for v in xyz], 'p': sorted(set(sp))})
                    aceitos.setdefault(ref, []).append(lq)
            i = j + 1
(SAIDA / 'bondes.json').write_text(json.dumps({'passo': 3, 'trechos': trechos}, separators=(',', ':')))
(SAIDA / 'vida.json').write_text(json.dumps({'quadrados': indice}, separators=(',', ':')))
print(len(trechos), 'trechos de bonde:', sorted({(t['l'], len(t['c']) // 3 * 3) for t in trechos}))
print('bondes.json', round((SAIDA / 'bondes.json').stat().st_size / 1e3), 'kB; quadrados', len(indice), round(sum(i['bytes'] for i in indice) / 1e6, 2), 'MB')
