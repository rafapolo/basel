"""Faixas de pedestre e setas de faixa no recorte (2026-12-15).

Lê o OSM extra (data/25-osm-extra/osm_extra.json, Overpass `out tags geom`, ODbL) e grava docs/data/faixas.json:

  "z": faixas de pedestre, corridas de listras amarelas [x, z, ang, n]: n listras de 0,5 m a cada 1,0 m ao longo do
       sentido da travessia (ang: sin = x, cos = z), a primeira centrada em (x, z); cada listra tem ~3,5 m na direção da rua.
       Vêm das vias footway=crossing marcadas (crossing=marked|zebra|uncontrolled ou crossing:markings ≠ no; a Suíça
       pinta zebra amarela também nas faixas com semáforo) e, de reserva, dos nós highway=crossing marcados que caem
       numa rua sem via de travessia (listras perpendiculares à rua). Fora: leito do bonde, zona de pedestres, ponte, túnel.
  "s": setas de faixa [x, z, ang, tipo]: tipo é máscara de bits 1 esquerda, 2 em frente, 4 direita; ang é o sentido da marcha.
       Vêm de turn:lanes (e :forward/:backward), ~18 m antes do fim da via no sentido da marcha, uma por faixa.

  uv run --with polars --with shapely --with pyproj --with numpy python3 script/faixas.py
"""
import json
import math
from pathlib import Path

from pyproj import Transformer
from shapely import STRtree, prepared
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

from recorte import E0, E1, N0, N1, ORIGEM_E, ORIGEM_N

RAIZ = Path(__file__).resolve().parent.parent
EXTRA = RAIZ / "data/25-osm-extra/osm_extra.json"
ZONA = RAIZ / "data/15-chao/fussgaenger.geojson"
RUAS = RAIZ / "docs/data/ruas.json"
SAIDA = RAIZ / "docs/data/faixas.json"

MARCADA = {"marked", "zebra", "uncontrolled"}
COMP_LISTRA = 3.5     # m na direção da rua
LARGURA_FAIXA_VIA = 3.2
LARGURA_VIA = {"primary": 9.0, "primary_link": 6.0, "secondary": 8.0, "secondary_link": 6.0, "tertiary": 7.0,
               "tertiary_link": 5.5, "unclassified": 5.6, "residential": 5.4, "living_street": 5.0}
tr = Transformer.from_crs(4326, 2056, always_xy=True)
recorte = box(E0, N0, E1, N1)


def linha_lv95(e):
    xs, ys = tr.transform([g["lon"] for g in e["geometry"]], [g["lat"] for g in e["geometry"]])
    return LineString(list(zip(xs, ys)))


def local(x, y):
    return x - ORIGEM_E, -(y - ORIGEM_N)


def faixa_marcada(t):
    if t.get("crossing") == "unmarked" or t.get("crossing:markings") == "no":
        return False
    return t.get("crossing") in MARCADA or t.get("crossing:markings") not in (None, "no")


def fora_de_obra(t):
    return bool(t.get("tunnel") or t.get("bridge")) or str(t.get("layer", "0")).startswith("-")


def main():
    osm = json.loads(EXTRA.read_text())
    ruas = json.loads(RUAS.read_text())
    # zona de pedestres (paralelepípedo): sem listras
    zonas = []
    for f in json.loads(ZONA.read_text())["features"]:
        g = f["geometry"]
        for p in [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]:
            an = [[tr.transform(lo, la) for lo, la in r] for r in p]
            pg = Polygon(an[0], an[1:]).buffer(0)
            if not pg.is_empty:
                zonas.append(pg)
    zona = prepared.prep(unary_union(zonas))
    # bonde: leito de ±1,45 m (como chao.py), mais a meia listra
    bondes = [LineString([(ORIGEM_E + l["c"][i], ORIGEM_N - l["c"][i + 1]) for i in range(0, len(l["c"]), 2)])
              for l in ruas["linhas"] if l["t"] == "tram" and not l.get("ponte") and len(l["c"]) >= 4]
    leito = unary_union([b.buffer(1.45 + 0.6, cap_style=2) for b in bondes])
    leito_p = prepared.prep(leito)

    # ---------------- faixas de pedestre
    travessias = []  # (ponto de início, ponto de fim) em LV95
    ways_cross = []
    for e in osm["elements"]:
        t = e.get("tags", {})
        if e["type"] != "way" or t.get("footway") != "crossing" or not e.get("geometry"):
            continue
        ln = linha_lv95(e)
        ways_cross.append(ln)
        if fora_de_obra(t) or not faixa_marcada(t) or not ln.intersects(recorte):
            continue
        if t.get("crossing") == "traffic_signals" and t.get("crossing:markings") in (None, "no"):
            continue
        travessias.append((ln.coords[0], ln.coords[-1], "via"))
    n_via = len(travessias)
    # reserva: nós marcados fora de qualquer via de travessia, sobre uma rua desenhada
    classes = [l for l in ruas["linhas"] if l["t"] in LARGURA_VIA and not l.get("ponte") and len(l["c"]) >= 4]
    rua_ln = [LineString([(ORIGEM_E + l["c"][i], ORIGEM_N - l["c"][i + 1]) for i in range(0, len(l["c"]), 2)]) for l in classes]
    arv_rua = STRtree(rua_ln)
    arv_cr = STRtree(ways_cross)
    for e in osm["elements"]:
        t = e.get("tags", {})
        if e["type"] != "node" or t.get("highway") != "crossing" or fora_de_obra(t) or not faixa_marcada(t):
            continue
        x, y = tr.transform(e["lon"], e["lat"])
        p = Point(x, y)
        if not recorte.contains(p) or len(arv_cr.query(p.buffer(8))) and any(ways_cross[i].distance(p) < 8 for i in arv_cr.query(p.buffer(8))):
            continue
        cand = [i for i in arv_rua.query(p.buffer(1.5)) if rua_ln[i].distance(p) < 1.5]
        if not cand:
            continue
        i = min(cand, key=lambda i: rua_ln[i].distance(p))
        s = rua_ln[i].project(p)
        a, b = rua_ln[i].interpolate(max(0, s - 1)), rua_ln[i].interpolate(min(rua_ln[i].length, s + 1))
        dx, dy = b.x - a.x, b.y - a.y
        n = math.hypot(dx, dy)
        if n < 0.1:
            continue
        w = max(4.0, LARGURA_VIA[classes[i]["t"]] - 1.2) / 2
        px, py = -dy / n, dx / n  # perpendicular à rua: o sentido da travessia
        travessias.append(((x - px * w, y - py * w), (x + px * w, y + py * w), "no"))
    zs, vistos = [], []
    n_via_ok = n_no_ok = n_listras = 0
    for (a, b, origem) in travessias:
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L < 2.5:
            continue
        L = min(L, 16.0)
        ux, uy = (b[0] - a[0]) / math.hypot(b[0] - a[0], b[1] - a[1]), (b[1] - a[1]) / math.hypot(b[0] - a[0], b[1] - a[1])
        mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        # repetida (duas vias de travessia coladas, uma por mão): uma só
        if any(abs(mx - vx) < 1.5 and abs(my - vy) < 1.5 and abs(ux * vux + uy * vuy) > 0.9 for vx, vy, vux, vuy in vistos):
            continue
        vistos.append((mx, my, ux, uy))
        n = int((L + 0.5) // 1.0)
        if n < 2:
            continue
        s0 = (L - (n - 1.0)) / 2  # centro da primeira listra, a partir do começo
        mx0, my0 = (a[0] + b[0]) / 2 - ux * L / 2, (a[1] + b[1]) / 2 - uy * L / 2  # a corda recortada a L, centrada
        ok = []
        for k in range(n):
            cx, cy = mx0 + ux * (s0 + k), my0 + uy * (s0 + k)
            r = Polygon([(cx - ux * .25 - uy * COMP_LISTRA / 2, cy - uy * .25 + ux * COMP_LISTRA / 2),
                         (cx + ux * .25 - uy * COMP_LISTRA / 2, cy + uy * .25 + ux * COMP_LISTRA / 2),
                         (cx + ux * .25 + uy * COMP_LISTRA / 2, cy + uy * .25 - ux * COMP_LISTRA / 2),
                         (cx - ux * .25 + uy * COMP_LISTRA / 2, cy - uy * .25 - ux * COMP_LISTRA / 2)])
            ok.append(not leito_p.intersects(r) and not zona.contains(Point(cx, cy)))
        k = 0
        while k < n:  # corridas contíguas de listras livres
            if not ok[k]:
                k += 1; continue
            j = k
            while j < n and ok[j]:
                j += 1
            if j - k >= 2:
                x, z = local(mx0 + ux * (s0 + k), my0 + uy * (s0 + k))
                dx, dz = ux, -uy
                zs.append([round(x, 1), round(z, 1), round(math.atan2(dx, dz), 3), j - k])
                n_listras += j - k
                if origem == "via": n_via_ok += 1
                else: n_no_ok += 1
            k = j

    # ---------------- setas de faixa
    BITS = {"left": 1, "slight_left": 1, "sharp_left": 1, "through": 2, "right": 4, "slight_right": 4, "sharp_right": 4}

    def mascara(tok):
        m = 0
        for p in tok.split(";"):
            m |= BITS.get(p.strip(), 0)
        return m

    ss = []
    cruz_ctr = [Point(ORIGEM_E + z[0], ORIGEM_N - z[1]) for z in zs]
    arv_z = STRtree(cruz_ctr) if cruz_ctr else None
    n_vias_seta = 0
    for e in osm["elements"]:
        t = e.get("tags", {})
        if e["type"] != "way" or not e.get("geometry") or not t.get("highway") or fora_de_obra(t):
            continue
        ln = linha_lv95(e)
        if not ln.intersects(recorte) or ln.length < 10:
            continue
        ow = t.get("oneway")
        if ow == "yes" or t.get("junction") == "roundabout":
            sentidos = [(False, t.get("turn:lanes") or t.get("turn:lanes:forward"))]
        elif ow == "-1":
            sentidos = [(True, t.get("turn:lanes") or t.get("turn:lanes:backward"))]
        else:  # mão dupla: só as chaves :forward/:backward dizem de que lado é cada lista
            sentidos = [(False, t.get("turn:lanes:forward")), (True, t.get("turn:lanes:backward"))]
        mao_dupla = ow not in ("yes", "-1") and t.get("junction") != "roundabout"
        usou = False
        for fim_reverso, txt in sentidos:
            if not txt:
                continue
            tokens = txt.split("|")
            nl = len(tokens)
            if not any(mascara(k) for k in tokens):
                continue
            L = ln.length
            lin = LineString(list(ln.coords)[::-1]) if fim_reverso else ln
            d_fim = 18.0 if L >= 36 else L * 0.4
            s = L - d_fim
            a, b = lin.interpolate(max(0, s - 1.5)), lin.interpolate(min(L, s + 1.5))
            dx, dy = b.x - a.x, b.y - a.y
            n = math.hypot(dx, dy)
            if n < 0.1:
                continue
            dx, dy = dx / n, dy / n
            c = lin.interpolate(s)
            rx, ry = dy, -dx  # à direita da marcha (LV95)
            try:
                larg = float(str(t.get("width", "")).replace(",", ".").split()[0])
            except (ValueError, IndexError):
                larg = None
            lw = LARGURA_FAIXA_VIA
            if mao_dupla:
                cap = (larg / 2 if larg else 99)
                lw = min(lw, cap / nl) if larg else lw
            elif larg:
                lw = min(lw, larg / nl)
            for i, tok in enumerate(tokens):
                m = mascara(tok)
                if not m:
                    continue
                off = (i + 0.5) * lw if mao_dupla else (i - (nl - 1) / 2) * lw
                px, py = c.x + rx * off, c.y + ry * off
                p = Point(px, py)
                if not recorte.contains(p) or zona.contains(p) or leito_p.contains(p) or leito_p.intersects(p.buffer(1.2)):
                    continue
                if arv_z is not None and any(cruz_ctr[j].distance(p) < 5 for j in arv_z.query(p.buffer(5))):
                    continue
                x, z = local(px, py)
                ss.append([round(x, 1), round(z, 1), round(math.atan2(dx, -dy), 3), m])
                usou = True
        n_vias_seta += usou

    SAIDA.write_text(json.dumps({"z": zs, "s": ss}, separators=(",", ":")))
    print(f"faixas de pedestre: {n_via} vias marcadas -> {n_via_ok} corridas de vias + {n_no_ok} de nós; {n_listras} listras")
    print(f"setas: {len(ss)} em {n_vias_seta} vias; {SAIDA.name} {SAIDA.stat().st_size / 1e3:.1f} kB")


if __name__ == "__main__":
    main()
