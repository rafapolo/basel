#!/usr/bin/env python3
"""Portas (tarefa 25): um nó `entrance=*` do OSM fica sobre o contorno do prédio; aqui cada um vira uma porta colada na parede
mais próxima, com a normal para fora. Gera docs/data/portas.json.

Fonte: data/25-osm-extra/osm_extra.json (Overpass, `out tags geom`), © OpenStreetMap contributors, ODbL.
Também lê docs/data/predios.json e predios.v2.bin (pegadas dos prédios; ano de construção para a moldura de arenito) e reno.json.

Descarta: nós a mais de 1,5 m de qualquer parede, dentro do Reno, em prédio com menos de 2,6 m de altura, e duplicatas a menos
de 0,9 m. Coordenadas locais como no resto do projeto (x = leste, z = −norte, em metros, a partir de `origem_lv95`).
`ang` = atan2(nx, nz), a rotação em Y que leva o +z local à normal para fora. A cota do chão sai de altura() no navegador.

Formato: {"n": N, "p": [x, z, ang*100, tipo, antigo, ...]} com 5 inteiros por porta (x e z em décimos de metro).
tipo: 0 comum (yes, home, secondary, staircase), 1 principal (main), 2 loja/restaurante (vidro), 3 portão (garage, service),
4 metal (emergency, exit).

Uso: uv run --with shapely --with pyproj --with numpy script/portas.py
"""
import json
import math
from pathlib import Path

import numpy as np
import shapely
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import Point, Polygon

import compacta

RAIZ = Path(__file__).resolve().parent.parent
BRUTO = Path("/Users/polux/Projetos/basel/data/25-osm-extra/osm_extra.json")
if not BRUTO.exists():
    BRUTO = RAIZ / "data/25-osm-extra/osm_extra.json"
DOCS = RAIZ / "docs/data"

meta = json.loads((DOCS / "predios.json").read_text())
P = meta["predios"]
E0, N0 = meta["origem_lv95"]
RE0, RN0, RE1, RN1 = meta["recorte_lv95"]
XMIN, XMAX, ZMIN, ZMAX = RE0 - E0, RE1 - E0, -(RN1 - N0), -(RN0 - N0)
tr = Transformer.from_crs(4326, 2056, always_xy=True)
TIPO = {"yes": 0, "home": 0, "secondary": 0, "staircase": 0, "main": 1, "shop": 2, "restaurant": 2,
        "garage": 3, "service": 3, "emergency": 4, "exit": 4}

# ---------- pegadas por sólido (união dos triângulos em xz), como em detalhes.py ----------
q, ids = compacta.le_predios(DOCS / "predios.v2.bin")
q = q / meta["escala"]
tris = q[:, [0, 2]].reshape(-1, 3, 2)
tid = ids[::3]
d1, d2 = tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]
area = 0.5 * np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0])
ok = area > 1e-4
polys = shapely.polygons(np.concatenate([tris, tris[:, :1]], axis=1))
validos, geos = [], []
for i in np.unique(tid):
    sel = (tid == i) & ok
    if sel.any():
        u = shapely.union_all(polys[sel]).buffer(0.05)
        if not u.is_empty:
            validos.append(int(i))
            geos.append(u)
arv = STRtree(geos)
print("prédios com pegada:", len(validos))

RENO = shapely.union_all([Polygon(np.array(a).reshape(-1, 2)).buffer(0) for a in json.loads((DOCS / "reno.json").read_text())["aneis"]])

# ---------- nós de entrada ----------
els = [e for e in json.loads(BRUTO.read_text())["elements"] if e["type"] == "node" and "entrance" in e.get("tags", {})]
print("nós entrance:", len(els))
cont = {"fora": 0, "longe": 0, "reno": 0, "baixo": 0, "dup": 0, "curto": 0}
saida, vistos = [], {}
for e in els:
    tipo = TIPO.get(e["tags"]["entrance"])
    if tipo is None:
        continue
    em, nn = tr.transform(e["lon"], e["lat"])
    x, z = em - E0, -(nn - N0)
    if not (XMIN + 3 < x < XMAX - 3 and ZMIN + 3 < z < ZMAX - 3):
        cont["fora"] += 1
        continue
    pt = Point(x, z)
    if RENO.contains(pt):
        cont["reno"] += 1
        continue
    melhor = None
    for ci in arv.query(pt.buffer(1.6)):
        g = geos[int(ci)]
        for poly in getattr(g, "geoms", [g]):
            for ring in [poly.exterior, *poly.interiors]:
                d = ring.distance(pt)
                if d <= 1.5 and (melhor is None or d < melhor[0]):
                    melhor = (d, ring, poly, int(ci))
    if melhor is None:
        cont["longe"] += 1
        continue
    d, ring, poly, ci = melhor
    pid = validos[ci]
    if P[pid]["alt"] < 2.6:
        cont["baixo"] += 1
        continue
    s = ring.project(pt)
    a, b = ring.interpolate(max(0, s - 0.7)), ring.interpolate(min(ring.length, s + 0.7))
    tx, tz = b.x - a.x, b.y - a.y
    L = math.hypot(tx, tz)
    if L < 0.8:
        cont["curto"] += 1
        continue
    tx, tz = tx / L, tz / L
    nx, nz = tz, -tx
    c = ring.interpolate(s)
    if poly.contains(Point(c.x + nx * 0.4, c.y + nz * 0.4)):  # a normal tem que cair fora da pegada
        nx, nz = -nx, -nz
    px, pz = round(c.x, 1), round(c.y, 1)
    k = (int(px // 0.9), int(pz // 0.9))
    if any(math.hypot(px - o[0], pz - o[1]) < 0.9 for dx in (-1, 0, 1) for dz in (-1, 0, 1) for o in vistos.get((k[0] + dx, k[1] + dz), [])):
        cont["dup"] += 1
        continue
    vistos.setdefault(k, []).append((px, pz))
    antigo = 1 if (P[pid].get("ano") or 9999) < 1919 else 0
    saida += [int(round(px * 10)), int(round(pz * 10)), int(round(math.atan2(nx, nz) * 100)), tipo, antigo]
n = len(saida) // 5
print("portas:", n, "descartes:", cont)
print("por tipo:", {t: saida[3::5].count(t) for t in range(5)}, "antigas:", sum(saida[4::5]))
destino = DOCS / "portas.json"
destino.write_text(json.dumps({"n": n, "p": saida}, separators=(",", ":")))
print("gravado", destino, round(destino.stat().st_size / 1024), "KB")
