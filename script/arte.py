#!/usr/bin/env python3
"""Arte pública e memoriais: esculturas, estátuas, bustos, instalações, pedras e obeliscos (com pedestal), murais, mosaicos,
relevos e placas (encostados na parede mais próxima) e stolpersteine (latão no chão rente à fachada). Gera
docs/data/arte.json, lido por docs/arte.js.

Fonte: <dados>/25-osm-extra/osm_extra.json (Overpass, `out tags geom`): tourism=artwork e historic=memorial|monument.
© OpenStreetMap, ODbL. Também lê docs/data/predios.json e predios.v2.bin (pegadas dos prédios), reno.json, ruas.json,
detalhes.json (fontanários que já existem) e ruas_a.webp (máscara de rua e calçada, 0,5 m/px).

Não duplica o que já tem modelo feito à mão: fontes (artwork_type=fountain, historic=drinking_fountain, amenity=drinking_water
ou a menos de 6 m de um fontanário de detalhes.json), o Tinguely-Brunnen da Theaterplatz (docs/theaterbrunnen.js, onde ficam as
figuras «dr Schuufler», «d'Spinne»…), a Schwimmwasserplastik do museu (docs/tinguely.js) e a Käppelijoch (docs/marcos.js).

<dados> é a pasta data/ do repositório; numa worktree sem data/, BASEL_DADOS aponta para a do checkout principal.
Coordenadas locais como no resto do projeto: x = leste, z = −norte. `a` é a rotação em Y que leva o +z local à direção
dada: atan2(nx, nz).

Uso: BASEL_DADOS=/caminho/data uv run --with polars --with numpy --with shapely --with pyproj --with pillow script/arte.py
"""
import json
import math
import os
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
DADOS = Path(os.environ.get("BASEL_DADOS", RAIZ / "data"))
DOCS = RAIZ / "docs/data"
rng = np.random.default_rng(25)

meta = json.loads((DOCS / "predios.json").read_text())
P = meta["predios"]
E0, N0 = meta["origem_lv95"]
RE0, RN0, RE1, RN1 = meta["recorte_lv95"]
XMIN, XMAX, ZMIN, ZMAX = RE0 - E0, RE1 - E0, -(RN1 - N0), -(RN0 - N0)
tr = Transformer.from_crs(4326, 2056, always_xy=True)
CENTRO_BRUNNEN = (91.3, 519.6)  # docs/theaterbrunnen.js
SCHWIMM = (1678.4, -104.0)      # docs/tinguely.js (fora do recorte; vale como guarda)


def local(lon, lat):
    e, n = tr.transform(lon, lat)
    return round(e - E0, 2), round(-(n - N0), 2)


def dentro(x, z, folga=4):
    return XMIN + folga < x < XMAX - folga and ZMIN + folga < z < ZMAX - folga


def ang(nx, nz):
    return round(math.atan2(nx, nz), 3)


# ---------- prédios: pegadas por sólido ----------
q, ids = compacta.le_predios(DOCS / "predios.v2.bin")
q = q / meta["escala"]
tris = q[:, [0, 2]].reshape(-1, 3, 2)
tid = ids[::3]
d1, d2 = tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]
area = 0.5 * np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0])
ok = area > 1e-4
polys = shapely.polygons(np.concatenate([tris, tris[:, :1]], axis=1))
pegadas = []
for i in np.unique(tid):
    sel = (tid == i) & ok
    if sel.any():
        u = shapely.union_all(polys[sel]).buffer(0.05).simplify(0.12)
        if not u.is_empty:
            pegadas.append(u)
arv = STRtree(pegadas)
print("prédios com pegada:", len(pegadas))


def em_predio(x, z, folga=0.0):
    pt = Point(x, z)
    return len(arv.query(pt.buffer(folga) if folga else pt, predicate="intersects")) > 0


def parede(x, z, maxd):
    """parede mais próxima: (px, pz, nx, nz, comprimento do trecho, distância) com a normal para fora, ou None."""
    pt = Point(x, z)
    melhor = None
    for gi in arv.query(pt.buffer(maxd)):
        g = pegadas[int(gi)]
        for poly in getattr(g, "geoms", [g]):
            c = np.asarray(poly.exterior.coords)
            a, b = c[:-1], c[1:]
            ab = b - a
            L2 = (ab ** 2).sum(axis=1) + 1e-12
            t = np.clip(((x - a[:, 0]) * ab[:, 0] + (z - a[:, 1]) * ab[:, 1]) / L2, 0, 1)
            px, pz = a[:, 0] + ab[:, 0] * t, a[:, 1] + ab[:, 1] * t
            d = np.hypot(px - x, pz - z)
            # trechos curtos (cantos arredondados do buffer) não servem de parede
            d = np.where(np.sqrt(L2) < 0.8, d + 50, d)
            k = int(np.argmin(d))
            if d[k] > maxd or (melhor and d[k] >= melhor[5]):
                continue
            L = math.sqrt(L2[k])
            nx, nz = ab[k, 1] / L, -ab[k, 0] / L
            if poly.intersects(Point(px[k] + nx * 0.3, pz[k] + nz * 0.3)):
                nx, nz = -nx, -nz
            melhor = (float(px[k]), float(pz[k]), nx, nz, float(L), float(d[k]))
    return melhor


# ---------- máscara de rua/calçada, ruas, Reno, fontanários ----------
ma = np.asarray(Image.open(DOCS / "ruas_a.webp").convert("RGB")).astype(np.float32) / 255
COB = np.clip(ma.sum(axis=2), 0, 1)


def andavel(x, z, lim=0.35):
    c, r = int((x - XMIN) / 0.5), int((z - ZMIN) / 0.5)
    return 0 <= r < COB.shape[0] and 0 <= c < COB.shape[1] and COB[r, c] > lim


ruas = json.loads((DOCS / "ruas.json").read_text())
linhas = [LineString(np.array(l["c"]).reshape(-1, 2)) for l in ruas["linhas"] if len(l["c"]) >= 4 and l["t"] not in ("tram", "platform")]
arv_ruas = STRtree(linhas)


def para_rua(x, z):
    """ângulo (como ang) da direção do ponto para a rua mais próxima: a escultura olha para quem passa."""
    pt = Point(x, z)
    g = linhas[int(arv_ruas.nearest(pt))]
    p = g.interpolate(g.project(pt))
    dx, dz = p.x - x, p.y - z
    return ang(dx, dz) if math.hypot(dx, dz) > 0.3 else round(float(rng.uniform(-3.14, 3.14)), 3)


RENO = shapely.union_all([Polygon(np.array(a).reshape(-1, 2)).buffer(0) for a in json.loads((DOCS / "reno.json").read_text())["aneis"]])
D = json.loads((DOCS / "detalhes.json").read_text())
fontes = np.array([[f[0], f[1]] for f in D["fontes"]])

# ---------- OSM extra: arte e memoriais ----------
els = json.loads((DADOS / "25-osm-extra/osm_extra.json").read_text())["elements"]
linhas_osm = []
for e in els:
    t = e.get("tags", {})
    if t.get("tourism") != "artwork" and t.get("historic") not in ("memorial", "monument"):
        continue
    if e["type"] == "node":
        x, z = local(e["lon"], e["lat"])
    else:
        gs = e.get("geometry") or []
        if not gs:
            continue
        pts = [local(p["lon"], p["lat"]) for p in gs]
        x, z = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
    linhas_osm.append({"x": x, "z": z, "tipo_osm": e["type"], "artwork": t.get("artwork_type"), "memorial": t.get("memorial"),
                       "historic": t.get("historic"), "amenity": t.get("amenity"), "turismo": t.get("tourism"), "material": t.get("material"),
                       "cor": t.get("colour"), "nome": t.get("name") or t.get("subject") or "", "altura": t.get("height")})
df = pl.DataFrame(linhas_osm, infer_schema_length=None)
print("arte e memoriais no OSM:", df.height)

# material → índice de cor em arte.js: 0 bronze verde-escuro, 1 pedra clara, 2 aço, 3 vermelho, 4 arenito, 5 granito, 6 mármore,
# 7 madeira, 8 plástico/colorido, 9 latão/ouro
MAT = {"bronze": 0, "bronze;marble": 0, "metal": 2, "steel": 2, "stone": 1, "granite": 5, "marble": 6, "sandstone": 4, "wood": 7,
       "plastic": 8, "brass": 9}


def cor_idx(r, padrao):
    if r["cor"] == "red":
        return 3
    if r["cor"] == "gold":
        return 9
    return MAT.get(r["material"] or "", padrao)


NOME_ANIMAL = ("fisch", "schlange", "basilisk", "bulldogge", "katze", "tier", "diana", "drache", "lälle", "spinne")
paineis, chao, estatuas = [], [], []
cont = {}
pulados = {}


def pula(motivo):
    pulados[motivo] = pulados.get(motivo, 0) + 1


for r in df.iter_rows(named=True):
    x, z = r["x"], r["z"]
    art, mem, nome = r["artwork"], r["memorial"], r["nome"]
    if not dentro(x, z, 3):
        pula("fora do recorte")
        continue
    if art == "fountain" or r["historic"] == "drinking_fountain" or r["amenity"] == "drinking_water":
        pula("fonte")
        continue
    if r["turismo"] == "attraction":
        pula("Käppelijoch (marcos.js)")
        continue
    if math.hypot(x - CENTRO_BRUNNEN[0], z - CENTRO_BRUNNEN[1]) < 25 or math.hypot(x - SCHWIMM[0], z - SCHWIMM[1]) < 15:
        pula("Tinguely (modelo próprio)")
        continue
    if len(fontes) and np.min(np.hypot(fontes[:, 0] - x, fontes[:, 1] - z)) < 6:
        pula("a menos de 6 m de fontanário")
        continue

    # ----- stolperstein: quadradinho de latão no chão, rente à fachada -----
    if mem == "stolperstein" or art == "stolperstein":
        w = parede(x, z, 5)
        if w:
            px, pz, nx, nz, L, d = w
            xs, zs, a = px + nx * 0.45, pz + nz * 0.45, ang(nx, nz)
        elif not em_predio(x, z):
            xs, zs, a = x, z, 0.0
        else:
            pula("stolperstein sem chão")
            continue
        # pedras no mesmo lugar (a família na mesma porta) ficam lado a lado, 14 cm entre os centros
        vizinhas = [c for c in chao if math.hypot(c[0] - xs, c[1] - zs) < 0.7]
        if vizinhas:
            xs, zs = vizinhas[0][0] + math.cos(a) * 0.15 * len(vizinhas), vizinhas[0][1] - math.sin(a) * 0.15 * len(vizinhas)
        chao.append([round(xs, 2), round(zs, 2), a, nome])
        cont["stolperstein"] = cont.get("stolperstein", 0) + 1
        continue

    # ----- encostados na parede: placa, mural, mosaico, relevo -----
    if mem == "plaque" or art in ("mural", "mosaic", "relief"):
        w = parede(x, z, 10)
        if not w:
            pula("sem parede a 10 m")
            continue
        px, pz, nx, nz, L, d = w
        if RENO.contains(Point(px, pz)):
            pula("no Reno")
            continue
        seed = int(rng.integers(1, 1 << 30))
        if mem == "plaque":
            lw, lh = float(rng.choice([0.32, 0.4, 0.5, 0.6])), float(rng.choice([0.25, 0.32, 0.45]))
            tipo, yc, cor = 0, 1.6, cor_idx(r, 0 if rng.random() < 0.65 else 1)
        elif art == "relief" and (r["material"] == "metal" or r["material"] == "bronze"):
            lw, lh, tipo, yc, cor = 1.0, 1.3, 1, 2.1, 0
        elif art == "relief":
            lw, lh, tipo, yc, cor = float(rng.choice([1.1, 1.5, 2.0])), float(rng.choice([0.9, 1.3, 1.8])), 1, 2.3, cor_idx(r, 4 if rng.random() < 0.6 else 1)
        elif art == "mosaic":
            lw, lh, tipo, yc, cor = 2.6, 2.0, 3, 2.6, 8
        elif r["material"] == "bronze":
            lw, lh, tipo, yc, cor = 1.0, 1.4, 1, 2.1, 0
        else:
            lw, lh = float(rng.choice([3.0, 4.0, 5.0, 6.0])), float(rng.choice([2.4, 3.0, 3.6]))
            tipo, yc, cor = 2, 0.9 + lh / 2, 8
        lw = min(lw, max(0.3, L - 0.6))
        paineis.append([round(px + nx * 0.05, 2), round(pz + nz * 0.05, 2), ang(nx, nz), round(lw, 2), round(lh, 2), round(yc, 2), tipo, cor, seed, nome])
        cont[["placa", "relevo", "mural", "mosaico"][tipo]] = cont.get(["placa", "relevo", "mural", "mosaico"][tipo], 0) + 1
        continue

    # ----- livres: escultura, estátua, busto, instalação, pedra, obelisco -----
    if em_predio(x, z, 0.4):
        pula("dentro de prédio")
        continue
    if RENO.distance(Point(x, z)) < 0.5:
        pula("no Reno")
        continue
    nl = nome.lower()
    seed = int(rng.integers(1, 1 << 30))
    h = None
    try:
        h = float(str(r["altura"]).replace(",", ".").split()[0]) if r["altura"] else None
    except ValueError:
        h = None
    if mem == "obelisk":
        tipo, var, H, Hp, cor = "obelisco", 5, 5.0, 0.0, cor_idx(r, 1)
    elif mem == "stone" or art == "stone":
        tipo, var, H, Hp, cor = "pedra", 5, h or 1.4, 0.0, cor_idx(r, 1)
    elif mem == "bust" or art == "bust":
        tipo, var, H, Hp, cor = "busto", 4, h or 0.6, 1.4, cor_idx(r, 0)
    elif mem == "statue" or art == "statue":
        animal = any(s in nl for s in NOME_ANIMAL)
        tipo, var, H, Hp, cor = "estatua", 3 if animal else 0, h or (0.9 if animal else 1.9), 1.0 if animal else 1.5, cor_idx(r, 0 if rng.random() < 0.7 else 1)
    elif art in ("installation",):
        tipo, var, H, Hp, cor = "instalacao", int(rng.choice([1, 2, 5])), h or 1.6, 0.0, cor_idx(r, 2)
    else:  # escultura (inclui as sem tipo): plinto baixo + forma abstrata
        animal = any(s in nl for s in NOME_ANIMAL)
        if "stengel" in nl:
            var = 6
        elif r["material"] in ("stone", "granite") and ("rock" in nl or "perle" in nl):
            var = 7
        elif animal:
            var = 3
        else:
            var = int(rng.choice([0, 1, 1, 2, 5]))
        tipo, H, Hp, cor = "escultura", h or float(rng.choice([1.5, 1.9, 2.4])), 0.35 if var != 6 else 0.0, cor_idx(r, 0 if rng.random() < 0.55 else 2)
    estatuas.append([round(x, 2), round(z, 2), para_rua(x, z), tipo, var, round(H, 2), round(Hp, 2), cor, seed, nome])
    cont[tipo] = cont.get(tipo, 0) + 1

print("entraram:", cont, "| total", sum(cont.values()))
print("pulados:", pulados)
saida = {"paineis": paineis, "chao": chao, "estatuas": estatuas}
destino = DOCS / "arte.json"
destino.write_text(json.dumps(saida, separators=(",", ":"), ensure_ascii=False))
print("gravado", destino, round(destino.stat().st_size / 1024, 1), "KB")
