#!/usr/bin/env python3
"""Rua do centro a partir do Street View (tarefa 23, 2026-12-06): abrigos de bonde de vidro nas paradas, fileiras de motos
e scooters, vagas pintadas na rua, canteiros redondos de concreto, lampiões de ferro junto ao Reno e a pele de alumínio
trançado da Messe (Halle 1, Herzog & de Meuron). Gera docs/data/centro.json, lido por docs/centro.js.

Fontes:
  <dados>/raw/osm.json                  ruas e plataformas do OSM (public_transport=platform, shelter=yes). © OpenStreetMap, ODbL
  <dados>/17-detalhes/osm_mobiliario.json  paradas em nó com shelter=yes (script/baixa_osm.py). © OpenStreetMap, ODbL
  data/23-centro/osm_rua.json           OSM (Overpass, baixado aqui se faltar): amenity=motorcycle_parking,
                                        amenity=parking + parking=street_side|lane, man_made=planter. © OpenStreetMap, ODbL
Também lê docs/data/predios.json, predios.v2.bin (sólidos da Messe), ruas.json, reno.json, detalhes.json (postes que já
existem) e ruas_a.webp (máscara de rua e calçada, 0,5 m/px).

<dados> é a pasta data/ do repositório; numa worktree sem data/, BASEL_DADOS aponta para a do checkout principal.
Coordenadas locais como no resto do projeto: x = leste, z = −norte. `a` é a rotação em Y que leva o +z local à direção
dada: atan2(nx, nz) (como em script/detalhes.py).

Uso: BASEL_DADOS=/caminho/data uv run --with numpy --with shapely --with pyproj --with pillow script/centro.py
"""
import json
import math
import os
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
import shapely
import shapely.ops
from PIL import Image
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon

import compacta
import recorte as RC

RAIZ = Path(__file__).resolve().parent.parent
DADOS = Path(os.environ.get("BASEL_DADOS", RAIZ / "data"))
DOCS = RAIZ / "docs/data"
rng = np.random.default_rng(23)

meta = json.loads((DOCS / "predios.json").read_text())
P = meta["predios"]
E0, N0 = meta["origem_lv95"]
RE0, RN0, RE1, RN1 = meta["recorte_lv95"]
XMIN, XMAX, ZMIN, ZMAX = RE0 - E0, RE1 - E0, -(RN1 - N0), -(RN0 - N0)
tr = Transformer.from_crs(4326, 2056, always_xy=True)


def local(lon, lat):
    e, n = tr.transform(lon, lat)
    return round(e - E0, 2), round(-(n - N0), 2)


def dentro(x, z, folga=4):
    return XMIN + folga < x < XMAX - folga and ZMIN + folga < z < ZMAX - folga


def ang(nx, nz):
    return round(math.atan2(nx, nz), 3)


# ---------- OSM extra (motos, vagas, canteiros): baixa uma vez ----------
OSM_RUA = RAIZ / "data/23-centro/osm_rua.json"
if not OSM_RUA.exists() and (DADOS / "23-centro/osm_rua.json").exists():
    OSM_RUA = DADOS / "23-centro/osm_rua.json"
if not OSM_RUA.exists():
    S, W, N, E = RC.bbox_wgs84(60)
    B = f"({S},{W},{N},{E})"
    q = (f'[out:json][timeout:180];(node["amenity"="motorcycle_parking"]{B};way["amenity"="motorcycle_parking"]{B};'
         f'node["man_made"="planter"]{B};way["man_made"="planter"]{B};'
         f'node["amenity"="parking"]["parking"~"street_side|lane"]{B};way["amenity"="parking"]["parking"~"street_side|lane"]{B};);out tags geom;')
    for url in ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"] * 2:
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": "basel-3d-prototipo/0.1 (https://rafapolo.github.io/basel/)"})
            corpo = urllib.request.urlopen(req, timeout=240).read()
            if json.loads(corpo).get("elements"):
                OSM_RUA.parent.mkdir(parents=True, exist_ok=True)
                OSM_RUA.write_bytes(corpo)
                break
        except Exception as e:
            print("overpass:", url.split("/")[2], str(e)[:80])
            time.sleep(10)
rua_osm = json.loads(OSM_RUA.read_text())["elements"]
osm = json.loads((DADOS / "raw/osm.json").read_text())["elements"]
mob_p = DADOS / "17-detalhes/osm_mobiliario.json"
mob = json.loads(mob_p.read_text())["elements"] if mob_p.exists() else []


def geom(e):
    return [local(p["lon"], p["lat"]) for p in e.get("geometry", [])] if e["type"] == "way" else [local(e["lon"], e["lat"])]


# ---------- máscara de rua/calçada (como em detalhes.py) ----------
ma = np.asarray(Image.open(DOCS / "ruas_a.webp").convert("RGB")).astype(np.float32) / 255
COB = np.clip(ma.sum(axis=2), 0, 1)


def andavel(x, z, lim=0.35):
    c, r = int((x - XMIN) / 0.5), int((z - ZMIN) / 0.5)
    return 0 <= r < COB.shape[0] and 0 <= c < COB.shape[1] and COB[r, c] > lim


# ---------- ruas e trilhos ----------
ruas = json.loads((DOCS / "ruas.json").read_text())
linhas = [(l, LineString(np.array(l["c"]).reshape(-1, 2))) for l in ruas["linhas"] if len(l["c"]) >= 4]
trilhos = [g for l, g in linhas if l["t"] == "tram"]
arv_tri = STRtree(trilhos)
carro = [g for l, g in linhas if l["t"] in ("primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "service", "secondary_link", "primary_link")]
arv_carro = STRtree(carro)


def dist_trilho(x, z):
    pt = Point(x, z)
    return trilhos[int(arv_tri.nearest(pt))].distance(pt)


def mais_proxima(arv, gs, x, z):
    pt = Point(x, z)
    g = gs[int(arv.nearest(pt))]
    return g, g.distance(pt)


reno = [Polygon(np.array(a).reshape(-1, 2)).buffer(0) for a in json.loads((DOCS / "reno.json").read_text())["aneis"]]
RENO = shapely.union_all(reno)


def retangulo(pts):
    """centro, direção unitária do lado comprido, comprimento e largura do retângulo mínimo em volta dos pontos."""
    g = shapely.MultiPoint(pts).minimum_rotated_rectangle
    if g.geom_type != "Polygon":
        (ax, az), (bx, bz) = pts[0], pts[-1]
        L = math.hypot(bx - ax, bz - az) or 1
        return ((ax + bx) / 2, (az + bz) / 2), ((bx - ax) / L, (bz - az) / L), L, 0.0
    c = list(g.exterior.coords)[:4]
    e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1]); e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    l1, l2 = math.hypot(*e1), math.hypot(*e2)
    u, L, W = (e1, l1, l2) if l1 >= l2 else (e2, l2, l1)
    n = math.hypot(*u) or 1
    return (g.centroid.x, g.centroid.y), (u[0] / n, u[1] / n), L, W


# ---------- abrigos de bonde: plataformas com shelter=yes ----------
abrigos = []
for e in osm + mob:
    t = e.get("tags", {})
    if t.get("shelter") != "yes" or t.get("public_transport") != "platform":
        continue
    pts = geom(e)
    (cx, cz), (ux, uz), L, W = retangulo(pts) if len(pts) > 1 else (pts[0], (1, 0), 0, 0)
    if not dentro(cx, cz, 6):
        continue
    via, dv = mais_proxima(arv_tri, trilhos, cx, cz)
    if dv > 14:  # parada de ônibus longe do bonde: alinha com a rua
        via, dv = mais_proxima(arv_carro, carro, cx, cz)
    if len(pts) == 1 or L < 1:  # nó: alinha com a via mais próxima
        s = via.project(Point(cx, cz)); a, b = via.interpolate(max(0, s - 1)), via.interpolate(min(via.length, s + 1))
        n = math.hypot(b.x - a.x, b.y - a.y) or 1; ux, uz = (b.x - a.x) / n, (b.y - a.y) / n; L = 12
    # normal para a via (a frente aberta do abrigo olha para o trilho); o abrigo fica no fundo da plataforma
    nx, nz = -uz, ux
    p = via.interpolate(via.project(Point(cx, cz)))
    if (p.x - cx) * nx + (p.y - cz) * nz < 0:
        nx, nz = -nx, -nz
    recua = max(0.0, W / 2 - 1.2) if W > 0 else 1.4
    x, z = cx - nx * recua, cz - nz * recua
    comp = round(float(np.clip(L * 0.4, 5.0, 11.0)), 1)
    if any(math.hypot(x - a[0], z - a[1]) < 6 for a in abrigos):
        continue
    abrigos.append([round(x, 2), round(z, 2), ang(nx, nz), comp])
print("abrigos de bonde:", len(abrigos))

# ---------- motos e scooters: amenity=motorcycle_parking (fileiras ao longo do lado comprido) ----------
motos = []
for e in rua_osm:
    t = e.get("tags", {})
    if t.get("amenity") != "motorcycle_parking":
        continue
    pts = geom(e)
    (cx, cz), (ux, uz), L, W = retangulo(pts) if len(pts) > 2 else (pts[0], (1, 0), 6, 2)
    if len(pts) <= 2:
        via, _ = mais_proxima(arv_carro, carro, cx, cz)
        s = via.project(Point(cx, cz)); a, b = via.interpolate(max(0, s - 1)), via.interpolate(min(via.length, s + 1))
        n = math.hypot(b.x - a.x, b.y - a.y) or 1; ux, uz = (b.x - a.x) / n, (b.y - a.y) / n
        L = float(t.get("capacity", 6)) * 1.0 if str(t.get("capacity", "")).isdigit() else 6
    if not dentro(cx, cz, 3):
        continue
    nx, nz = -uz, ux
    cap = int(t["capacity"]) if str(t.get("capacity", "")).isdigit() else int(L / 1.0)
    k = max(2, min(cap, int(L / 0.95), 40))
    for i in range(k):
        s = (i - (k - 1) / 2) * min(1.0, L / k)
        if rng.random() < 0.18:  # vaga vazia
            continue
        x, z = cx + ux * s, cz + uz * s
        # a moto fica perpendicular à fileira, de frente para a rua (com variação de poucos graus)
        a = ang(nx, nz) + float(rng.normal(0, 0.08))
        motos.append([round(x, 2), round(z, 2), round(a, 2), int(rng.random() < 0.45)])
print("motos e scooters:", len(motos))

# ---------- vagas pintadas: amenity=parking + parking=street_side|lane ----------
# Basel: zona azul (Blaue Zone) nas ruas de moradia, branca (paga) no centro, amarela (entrega, táxi, deficientes) aqui e ali
CENTRO = Point(0, 150)
vagas = []
for e in rua_osm:
    t = e.get("tags", {})
    if t.get("amenity") != "parking" or t.get("parking") not in ("street_side", "lane") or e["type"] != "way":
        continue
    pts = geom(e)
    (cx, cz), (ux, uz), L, W = retangulo(pts)
    if not dentro(cx, cz, 3) or L < 4:
        continue
    orient = t.get("orientation", "")
    perp = orient in ("perpendicular", "diagonal") or (W > 3.6 and orient != "parallel")
    passo = 2.6 if perp else 5.6
    W = max(2.0, min(W, 5.2 if perp else 2.3))
    cor = 1 if Point(cx, cz).distance(CENTRO) < 700 and rng.random() < 0.6 else 0
    if rng.random() < 0.1:
        cor = 2
    vagas.append([round(cx, 2), round(cz, 2), ang(ux, uz), round(L, 1), round(W, 1), round(passo, 1), cor])
print("faixas de vagas do OSM:", len(vagas), "(fora: muitas caem na calçada do chão desenhado; as vagas saem dos carros de vida.js)")
vagas = []

# ---------- canteiros redondos de concreto: OSM planter + zonas de pedestre (semente fixa) ----------
canteiros = []
for e in rua_osm:
    if e.get("tags", {}).get("man_made") == "planter":
        pts = geom(e)
        cx, cz = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
        if dentro(cx, cz, 3):
            canteiros.append([round(cx, 2), round(cz, 2), 0.9])
ped = [g for l, g in linhas if l["t"] == "pedestrian" and g.length > 25]
for g in ped:
    for s in np.arange(9.0, g.length - 6, 34.0):
        a, b = g.interpolate(s), g.interpolate(min(g.length, s + 1))
        n = math.hypot(b.x - a.x, b.y - a.y) or 1
        nx, nz = -(b.y - a.y) / n, (b.x - a.x) / n
        lado = 1 if rng.random() < 0.5 else -1
        for off in (2.6, 1.6):
            x, z = a.x + nx * off * lado, a.y + nz * off * lado
            if not dentro(x, z, 4) or dist_trilho(x, z) < 4.5 or RENO.contains(Point(x, z)):
                continue
            if not all(andavel(x + dx, z + dz, 0.5) for dx, dz in ((1.3, 0), (-1.3, 0), (0, 1.3), (0, -1.3), (0, 0))):
                continue
            if any(math.hypot(x - c[0], z - c[1]) < 12 for c in canteiros):
                continue
            canteiros.append([round(x, 2), round(z, 2), round(float(rng.choice([0.7, 0.85, 1.0])), 2)])
            break
print("canteiros redondos:", len(canteiros))

# ---------- lampiões de ferro junto ao Reno: no lado do rio das ruas da margem, a cada ~24 m ----------
D = json.loads((DOCS / "detalhes.json").read_text())
postes = np.array([[l[0], l[1]] for l in D["lampadas"]])
D_FONTES = D["fontes"]
MARGEM = ("Oberer Rheinweg", "Unterer Rheinweg", "Schifflände", "St. Johanns-Rheinweg", "St. Alban-Rheinweg", "Rheinsprung", "Blumenrain")
lampioes = []
for l, g in linhas:
    if l.get("n") not in MARGEM or l["t"] in ("platform", "steps", "tram"):
        continue
    if g.distance(RENO) > 30:
        continue
    for s in np.arange(6.0, g.length - 3, 24.0):
        a, b = g.interpolate(s), g.interpolate(min(g.length, s + 1))
        n = math.hypot(b.x - a.x, b.y - a.y) or 1
        nx, nz = -(b.y - a.y) / n, (b.x - a.x) / n
        if RENO.distance(Point(a.x + nx * 5, a.y + nz * 5)) > RENO.distance(Point(a.x - nx * 5, a.y - nz * 5)):
            nx, nz = -nx, -nz  # normal para o rio
        x = z = None
        for off in (3.4, 2.8, 2.2, 4.2, 5.2):
            px, pz = a.x + nx * off, a.y + nz * off
            if RENO.distance(Point(px, pz)) < 0.8:
                continue
            x, z = px, pz
            break
        if x is None or not dentro(x, z, 3) or RENO.distance(Point(x, z)) > 14:
            continue
        if len(postes) and np.min(np.hypot(postes[:, 0] - x, postes[:, 1] - z)) < 8:
            continue
        if any(math.hypot(x - c[0], z - c[1]) < 15 for c in lampioes):
            continue
        lampioes.append([round(x, 2), round(z, 2)])
print("lampiões do Reno:", len(lampioes))

# ---------- Messe (Halle 1): paredes dos sólidos acima da City Lounge, para a pele de alumínio trançado ----------
q, ids = compacta.le_predios(DOCS / "predios.v2.bin")
pos = q.astype(np.float64) / meta["escala"]
dz = np.array([P[i].get("dz", 0) for i in ids])
pos[:, 1] -= dz
tri = pos.reshape(-1, 3, 3)
tid = ids[::3]
cen = tri.mean(axis=1)
caixa = (cen[:, 0] > 760) & (cen[:, 0] < 905) & (cen[:, 2] > -675) & (cen[:, 2] < -520)
alvos = [int(i) for i in np.unique(tid[caixa]) if P[int(i)].get("egid") == 243053610]  # Messeplatz 1, o Halle 1 de 2013 (o 13 é a garagem de 1971)
Y_PELE = 17.0  # a pele começa logo acima do letreiro da vitrine do térreo (~4,2 m acima da praça, ~12,6 m): na foto «Basel-Messe-02-2026-gje.jpg» o térreo de vidro é mais alto (~6,5 m), mas a faixa entre a vitrine e a pele saía com janelas de casa
pele = []


def corta(poli, yc):
    """recorta o polígono (lista de pontos 3D) no semiespaço y >= yc."""
    out = []
    for i in range(len(poli)):
        a, b = poli[i], poli[(i + 1) % len(poli)]
        ia, ib = a[1] >= yc, b[1] >= yc
        if ia:
            out.append(a)
        if ia != ib:
            t = (yc - a[1]) / (b[1] - a[1])
            out.append(a + (b - a) * t)
    return out


def corta_abaixo(poli, yc):
    """recorta o polígono no semiespaço y <= yc."""
    vira = np.array([1, -1, 1])
    return [v * vira for v in corta([v * vira for v in poli], -yc)]


# u contínuo ao longo da parede (2026-12-25): x·tx + z·tz por triângulo pulava metros de uma faceta para a outra (a 800 m da
# origem, 1° de normal são 14 m) e cortava as amêndoas em pontas de flecha. Aqui o u anda de vértice em vértice pela malha
paredes_m = []
for t in tri[np.isin(tid, alvos)]:
    nrm = np.cross(t[1] - t[0], t[2] - t[0])
    ln = np.linalg.norm(nrm)
    # até |n.y| 0,6: as paredes do volume de baixo são inclinadas (n.y 0,2–0,5, ~3.500 m²) e ficavam de fora com a grade de
    # janelas; telhado e laje de baixo do balanço são planos (n.y ~1)
    if ln < 1e-6 or abs(nrm[1] / ln) > 0.6:
        continue
    paredes_m.append((t, nrm / ln))
vert_u, viz = {}, {}
ch = lambda v: tuple(np.round(v * 20).astype(int))
for k, (t, _) in enumerate(paredes_m):
    for v in t:
        viz.setdefault(ch(v), []).append(k)
u_tri = [None] * len(paredes_m)
for semente in range(len(paredes_m)):
    if u_tri[semente] is not None:
        continue
    fila = [(semente, None)]
    while fila:
        k, tan_ant = fila.pop(0)
        if u_tri[k] is not None:
            continue
        t, n = paredes_m[k]
        tan = np.array([-n[2], 0, n[0]]) / np.hypot(n[0], n[2])
        if tan_ant is not None and tan @ tan_ant < 0:
            tan = -tan
        sab = [q for q in range(3) if ch(t[q]) in vert_u]
        base = float(np.mean([vert_u[ch(t[q])] - t[q] @ tan for q in sab])) if sab else -float(t[0] @ tan)
        us = [vert_u.get(ch(v), base + float(v @ tan)) for v in t]
        u_tri[k] = us
        for v, u in zip(t, us):
            vert_u.setdefault(ch(v), u)
        # segue pelos vizinhos de parede quase contínua (até ~40°); numa quina a contagem recomeça
        for a, b in ((0, 1), (1, 2), (2, 0)):
            for o in set(viz[ch(t[a])]) & set(viz[ch(t[b])]):
                if u_tri[o] is None:
                    m = paredes_m[o][1]
                    if abs(n[0] * m[0] + n[2] * m[2]) / (np.hypot(n[0], n[2]) * np.hypot(m[0], m[2])) > 0.77:
                        fila.append((o, tan))
    vert_u = {}

# térreo de vidro contínuo (a mesma foto): do pé da parede à pele, nas paredes que descem até a praça
vidro, pele_u, vidro_u = [], [], []
for (t, nrm), us in zip(paredes_m, u_tri):
    A = np.array([t[1] - t[0], t[2] - t[0]]).T
    u_de = lambda v: us[0] + float(np.linalg.lstsq(A, v - t[0], rcond=None)[0] @ [us[1] - us[0], us[2] - us[0]])
    for c, dest, dest_u, fora in ((corta(list(t), Y_PELE), pele, pele_u, 0.15), (corta_abaixo(list(t), Y_PELE), vidro, vidro_u, 0.1)):
        for k in range(1, len(c) - 1):
            # a ordem dos vértices do swissBUILDINGS3D não diz de que lado é fora: uma cópia para cada lado (a de dentro some
            # na parede)
            for lado in (1, -1):
                for v in (c[0], c[k], c[k + 1]):
                    w = v + nrm * fora * lado
                    dest += [round(float(w[0]), 2), round(float(w[1]), 2), round(float(w[2]), 2)]
                    dest_u.append(round(u_de(v), 2))
print("Messe: sólidos", alvos, "→", len(pele) // 9, "triângulos de pele")

# ---------- miudezas da rua (OSM extra, Overpass `out tags geom`): máquinas, hidrantes, contêineres, recarga, painéis… ----------
# <dados>/25-osm-extra/osm_extra.json. © OpenStreetMap, ODbL
EXTRA = DADOS / "25-osm-extra/osm_extra.json"
extra = [e for e in json.loads(EXTRA.read_text())["elements"] if e["type"] == "node"] if EXTRA.exists() else []
# pegadas dos prédios (união dos triângulos por sólido, como em script/detalhes.py): nada de miudeza dentro de prédio e
# as máquinas encostam de costas na parede mais próxima
_q, _ids = compacta.le_predios(DOCS / "predios.v2.bin")
_t = (_q / meta["escala"])[:, [0, 2]].reshape(-1, 3, 2)
_tid = _ids[::3]
_a = 0.5 * np.abs((_t[:, 1, 0] - _t[:, 0, 0]) * (_t[:, 2, 1] - _t[:, 0, 1]) - (_t[:, 2, 0] - _t[:, 0, 0]) * (_t[:, 1, 1] - _t[:, 0, 1]))
_pol = shapely.polygons(np.concatenate([_t, _t[:, :1]], axis=1))
_pegadas = []
for i in np.unique(_tid):
    sel = (_tid == i) & (_a > 1e-4)
    if sel.any():
        _pegadas.append(shapely.union_all(_pol[sel]).buffer(0.05))
arv_pred = STRtree(_pegadas)


def em_predio(x, z):
    return len(arv_pred.query(Point(x, z), predicate="intersects")) > 0


def parede(x, z, alcance=2.5):
    """direção unitária (para fora da parede) da parede mais próxima até `alcance` m, ou None."""
    pt = Point(x, z)
    idx = arv_pred.query(pt.buffer(alcance), predicate="intersects")
    if not len(idx):
        return None
    g = min((_pegadas[i] for i in idx), key=lambda p: p.distance(pt))
    c = shapely.ops.nearest_points(g.exterior if g.geom_type == "Polygon" else g.boundary, pt)[0]
    dx, dz = x - c.x, z - c.y
    d = math.hypot(dx, dz)
    return None if d < 1e-3 else (dx / d, dz / d)


def paralelo_meio_fio(x, z):
    """normal (para a calçada, longe da via) da rua ou do trilho mais próximo: a máquina fica de frente para quem anda."""
    cand = []
    for arv, gs in ((arv_tri, trilhos), (arv_carro, carro)):
        g, d = mais_proxima(arv, gs, x, z)
        cand.append((d, g))
    d, g = min(cand, key=lambda c: c[0])
    s = g.project(Point(x, z)); a, b = g.interpolate(max(0, s - 1)), g.interpolate(min(g.length, s + 1))
    n = math.hypot(b.x - a.x, b.y - a.y) or 1
    nx, nz = -(b.y - a.y) / n, (b.x - a.x) / n
    p = g.interpolate(s)
    if (x - p.x) * nx + (z - p.y) * nz < 0:
        nx, nz = -nx, -nz
    return nx, nz


def orienta(x, z):
    """ângulo da frente: de costas para a parede mais próxima, senão paralela à via, olhando para a calçada."""
    w = parede(x, z) or paralelo_meio_fio(x, z)
    return ang(*w)


vistos_m = []  # todas as miudezas já postas (xz), para descartar duplicatas


def livre(x, z, min_trilho=1.8, dup=0.8):
    if not dentro(x, z, 3) or em_predio(x, z) or dist_trilho(x, z) < min_trilho or RENO.contains(Point(x, z)):
        return False
    if any(math.hypot(x - a, z - b) < dup for a, b in vistos_m):
        return False
    vistos_m.append((x, z))
    return True


bilhetes, parquimetros, maquinas, hidrantes, tampas, reciclagem, carga = [], [], [], [], [], [], []
aluguel, paineis, postes_info, armarios, banheiros, bebedouros = [], [], [], [], [], []
fontes_det = np.array([[f[0], f[1]] for f in D_FONTES]) if D_FONTES else np.zeros((0, 2))
for e in extra:
    t = e.get("tags", {})
    x, z = local(e["lon"], e["lat"])
    if not dentro(x, z, 3):
        continue
    am, em, tu, mm = t.get("amenity"), t.get("emergency"), t.get("tourism"), t.get("man_made")
    if am == "vending_machine":
        v = t.get("vending", "")
        if not livre(x, z):
            continue
        a = orienta(x, z)
        if v == "public_transport_tickets":
            bilhetes.append([x, z, a])
        elif v == "parking_tickets":
            parquimetros.append([x, z, a])
        elif v in ("cigarettes", "drinks", "sweets", "drinks;sweets", "snacks", "food", "e-cigarettes", "newspapers"):
            maquinas.append([x, z, a, {"cigarettes": 0, "newspapers": 0, "e-cigarettes": 0, "drinks": 1, "drinks;sweets": 1, "sweets": 2, "snacks": 2, "food": 2}[v]])
        else:  # sacos de fezes, câmara de ar, moeda esticada: caixa pequena, cor neutra
            maquinas.append([x, z, a, 3])
    elif em == "fire_hydrant":
        sub = t.get("fire_hydrant:type", "")
        if sub == "underground":
            if livre(x, z, 0.5, 0.6):
                tampas.append([x, z])
        elif livre(x, z, 1.0, 0.6):
            hidrantes.append([x, z])
    elif am == "recycling":
        if t.get("recycling_type") == "centre" or not livre(x, z, 2.2, 1.0):
            continue
        a = orienta(x, z)
        n = 3 if t.get("recycling:glass_bottles") == "yes" and t.get("recycling:paper") == "yes" else (2 + int(rng.integers(0, 3)))
        reciclagem.append([x, z, a, n])
    elif am == "charging_station":
        if livre(x, z, 1.5, 1.0):
            carga.append([x, z, orienta(x, z)])
    elif am == "bicycle_rental":
        if livre(x, z, 2.0, 1.0):
            aluguel.append([x, z, orienta(x, z)])
    elif tu == "information":
        k = t.get("information")
        if k in ("board", "map") and livre(x, z, 1.5, 1.0):
            paineis.append([x, z, orienta(x, z), 1 if k == "map" else 0])
        elif k == "guidepost" and livre(x, z, 1.2, 1.0):
            postes_info.append([x, z, round(float(rng.uniform(-3.1, 3.1)), 2), 2 + int(rng.integers(0, 3))])
    elif mm == "street_cabinet":
        if livre(x, z, 1.5, 1.0):
            armarios.append([x, z, orienta(x, z)])
    elif am == "toilets":
        if t.get("access") in ("customers", "private", "no") or "building" in t:
            continue
        if livre(x, z, 2.0, 1.5):
            banheiros.append([x, z, orienta(x, z)])
    elif am == "drinking_water":
        if len(fontes_det) and np.min(np.hypot(fontes_det[:, 0] - x, fontes_det[:, 1] - z)) < 5:
            continue
        if livre(x, z, 1.5, 1.0):
            bebedouros.append([x, z])
for nome, lista in (("bilhetes", bilhetes), ("parquímetros", parquimetros), ("máquinas", maquinas), ("hidrantes de coluna", hidrantes), ("tampas", tampas),
                    ("reciclagem", reciclagem), ("recarga", carga), ("aluguel de bici", aluguel), ("painéis", paineis), ("postes de trilha", postes_info),
                    ("armários", armarios), ("banheiros de rua", banheiros), ("bebedouros", bebedouros)):
    print(nome + ":", len(lista))


saida = {"abrigos": abrigos, "motos": motos, "vagas": vagas, "canteiros": canteiros, "lampioes": lampioes, "messe": pele, "messe_u": pele_u, "messe_vidro": vidro, "messe_vidro_u": vidro_u,
          "bilhetes": bilhetes, "parquimetros": parquimetros, "maquinas": maquinas, "hidrantes": hidrantes, "tampas": tampas, "reciclagem": reciclagem,
          "carga": carga, "aluguel": aluguel, "paineis": paineis, "trilha": postes_info, "armarios": armarios, "banheiros": banheiros, "bebedouros": bebedouros}
destino = DOCS / "centro.json"
destino.write_text(json.dumps(saida, separators=(",", ":"), ensure_ascii=False))
print("gravado", destino, round(destino.stat().st_size / 1024), "KB")
