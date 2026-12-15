#!/usr/bin/env python3
"""Muros, cercas e sebes (tarefa 25): vias barrier=wall|retaining_wall|fence|hedge|city_wall do OSM → docs/data/barreiras.json.

Fonte: data/25-osm-extra/osm_extra.json (Overpass, `out tags geom`). © OpenStreetMap contributors, ODbL.
Cada barreira vira uma polilinha simplificada (0,3 m) em coordenadas locais (x = leste, z = −norte, 0,1 m), com tipo, altura
da tag `height` (se houver) e material. Recortes: trechos dentro de prédios, em cima da rua (máscara ruas_a.webp), sobre a
muralha antiga (docs/muralha.js) ou rente aos muros de cais do Reno (docs/agua.js) são descartados. Muro de vidro (barreira de
som, parapeito) não entra. A altura sobre o relevo é calculada no navegador (docs/barreiras.js).

Uso: uv run --with polars --with shapely --with pyproj --with numpy --with pillow script/barreiras.py
"""
import json
import os
import re
from pathlib import Path

import numpy as np
import polars as pl
import shapely
from PIL import Image
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon

import compacta

RAIZ = Path(__file__).resolve().parent.parent
DADOS = RAIZ / "data"
if not (DADOS / "25-osm-extra").exists():
    DADOS = Path(os.environ.get("BASEL_DADOS", "/Users/polux/Projetos/basel/data"))
DOCS = RAIZ / "docs/data"

meta = json.loads((DOCS / "predios.json").read_text())
E0, N0 = meta["origem_lv95"]
RE0, RN0, RE1, RN1 = meta["recorte_lv95"]
XMIN, XMAX, ZMIN, ZMAX = RE0 - E0, RE1 - E0, -(RN1 - N0), -(RN0 - N0)
tr = Transformer.from_crs(4326, 2056, always_xy=True)


def local(lon, lat):
    e, n = tr.transform(lon, lat)
    return (e - E0, -(n - N0))


# ---------- prédios ----------
q, ids = compacta.le_predios(DOCS / "predios.v2.bin")
q = q / meta["escala"]
tris = q[:, [0, 2]].reshape(-1, 3, 2)
tid = ids[::3]
d1, d2 = tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]
ok = 0.5 * np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]) > 1e-4
polys = shapely.polygons(np.concatenate([tris, tris[:, :1]], axis=1))
geos = []
for i in np.unique(tid):
    sel = (tid == i) & ok
    if sel.any():
        g = shapely.union_all(polys[sel]).buffer(-0.15)  # encolhe um pouco: muro encostado na parede fica
        if not g.is_empty:
            geos.append(g)
predios = shapely.union_all(geos)
print("prédios:", len(geos))

# ---------- máscara de rua ----------
ma = np.asarray(Image.open(DOCS / "ruas_a.webp").convert("RGB")).astype(np.float32) / 255
print("máscara", ma.shape, [round(float(ma[..., k].mean()), 3) for k in range(3)])
COB = np.clip(ma.sum(axis=2), 0, 1)


def na_rua(x, z, lim=0.6):
    c, r = int((x - XMIN) / 0.5), int((z - ZMIN) / 0.5)
    return 0 <= r < COB.shape[0] and 0 <= c < COB.shape[1] and COB[r, c] > lim


# ---------- muralha antiga e cais do Reno ----------
mur = json.loads((DOCS / "muralha.json").read_text())
muralha = shapely.union_all([LineString([(p[0], p[1]) for p in l]) for l in mur["linhas"] if len(l) > 1]).buffer(7)
reno = json.loads((DOCS / "reno.json").read_text())
aneis = [Polygon(np.array(a).reshape(-1, 2)) for a in reno["aneis"]]
cais = shapely.union_all([a.exterior for a in aneis if a.area > 2000]).buffer(2.5)
vetado = shapely.union_all([muralha, cais])
shapely.prepare(vetado)
shapely.prepare(predios)

# ---------- classificação ----------
def metros(s):
    m = re.match(r"\s*([\d.,]+)", s or "")
    try:
        return float(m.group(1).replace(",", ".")) if m else None
    except ValueError:
        return None


def classe(t):
    b = t["barrier"]
    mat = t.get("material") or t.get("wall") or t.get("fence_type") or ""
    if mat in ("glass", "glass_pane"):
        return None
    if b == "hedge":
        return "sebe", ""
    if b == "fence":
        ft = t.get("fence_type", "")
        if mat in ("wood", "wooden") or ft in ("wood", "wooden", "split_rail", "paling", "panel"):
            return "cerca", "madeira"
        if ft in ("chain_link", "wire", "gravel"):
            return "cerca", "tela"
        return "cerca", "ferro"
    cod = {"stone": "pedra", "masonry": "pedra", "sandstone": "pedra", "brick": "tijolo", "concrete": "concreto"}.get(mat, "reboco")
    return ("arrimo" if b == "retaining_wall" else "muro"), cod


els = json.loads((DADOS / "25-osm-extra/osm_extra.json").read_text())["elements"]
linhas, cont, desc = [], {}, {"vidro": 0, "fora": 0}
for e in els:
    t = e.get("tags", {})
    if e["type"] != "way" or t.get("barrier") not in ("wall", "retaining_wall", "fence", "hedge", "city_wall"):
        continue
    cl = classe({**t, "barrier": "wall" if t["barrier"] == "city_wall" else t["barrier"]})
    if cl is None:
        desc["vidro"] += 1
        continue
    pts = [local(p["lon"], p["lat"]) for p in e.get("geometry", [])]
    if len(pts) < 2:
        continue
    ls = LineString(pts).simplify(0.3)
    # pedaços de ~1 m: cada um é descartado se o meio cai em prédio, rua ou muralha/cais
    L = ls.length
    n = max(1, int(np.ceil(L / 1.0)))
    ss = np.linspace(0, L, n + 1)
    pm = shapely.line_interpolate_point(ls, (ss[:-1] + ss[1:]) / 2)
    bom = np.ones(n, bool)
    for i, p in enumerate(pm):
        x, z = p.x, p.y
        if not (XMIN + 2 < x < XMAX - 2 and ZMIN + 2 < z < ZMAX - 2):
            bom[i] = False
        elif shapely.intersects(predios, p) or shapely.intersects(vetado, p) or (cl[0] != "arrimo" and na_rua(x, z)):
            bom[i] = False
    if t["barrier"] == "city_wall" and not bom.any():
        desc["fora"] += 1
        continue
    # reagrupa os pedaços bons consecutivos em polilinhas
    i = 0
    while i < n:
        if not bom[i]:
            i += 1
            continue
        j = i
        while j < n and bom[j]:
            j += 1
        if j - i >= 2:  # trecho de pelo menos 2 m
            a, b = ss[i], ss[j]
            seg = [ls.interpolate(a)] + [Point(c) for c in ls.coords if a < ls.project(Point(c)) < b] + [ls.interpolate(b)]
            xy = [(round(p.x, 1), round(p.y, 1)) for p in seg]
            h = metros(t.get("height"))
            if h is not None and not (0.1 <= h <= 8):
                h = None
            lin = {"t": cl[0], "m": cl[1], "c": [v for p in xy for v in p]}
            if h is not None:
                lin["h"] = round(h, 1)
            linhas.append(lin)
            cont[cl[0]] = cont.get(cl[0], 0) + 1
            cont["m_" + cl[0]] = cont.get("m_" + cl[0], 0) + int(round(b - a))
        i = j

df = pl.DataFrame({"t": [l["t"] for l in linhas], "m": [l["m"] for l in linhas], "n": [len(l["c"]) // 2 for l in linhas]})
print(df.group_by("t", "m").agg(pl.len().alias("trechos"), pl.col("n").sum().alias("pontos")).sort("t", "m"))
print("metros por tipo:", {k[2:]: v for k, v in cont.items() if k.startswith("m_")}, "descartes:", desc)
saida = {"fonte": "OSM (ODbL), way barrier=wall|retaining_wall|fence|hedge", "linhas": linhas}
destino = DOCS / "barreiras.json"
destino.write_text(json.dumps(saida, separators=(",", ":"), ensure_ascii=False))
print("gravado", destino, len(linhas), "linhas", round(destino.stat().st_size / 1024), "KB")
