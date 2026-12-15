#!/usr/bin/env python3
"""Semáforos do recorte (2026-12-15): grava docs/data/semaforos.json para docs/vida.js (e vidatransito.js).

Fontes (OSM, ODbL; baixadas por script/baixa_osm.py):
  - data/24-cantao/osm_vida.json: nós highway=traffic_signals (os semáforos de carro)
  - data/25-osm-extra/osm_extra.json: nós crossing=traffic_signals (travessias de pedestre com semáforo)
  - docs/data/ruas.json (ruas de carro) dá o rumo e a largura das ruas que chegam a cada nó
  - docs/data/faixas.json ("z", as faixas de pedestre) para ligar cada faixa ao semáforo que a controla

Cada nó vira "braços": uma entrada de rua por sentido de quem chega (linha de retenção a alguns metros antes do nó, poste
no lado direito de quem vem, olhando para ele). Nós a menos de 30 m uns dos outros são o mesmo cruzamento (um grupo); o
eixo de cada braço é 0 se o rumo for parecido com o do primeiro braço do grupo (±45°), senão 1: os dois eixos têm fases
opostas (cruzamento de duas fases). Grupo só com um eixo (travessia de pedestre no meio da quadra) tem o ciclo de botoeira:
verde longo para os carros e um vermelho curto.

Saída (sistema local do recorte: x = leste, z = −norte, metros, a partir de meta.origem_lv95):
  "g": [[x, z, ciclo, deslocamento_s]]            centro do cruzamento; ciclo 0 = duas fases, 1 = botoeira
  "b": [[sx, sz, px, pz, ang, grupo, eixo]]       linha de retenção, poste, rumo de quem chega (sin = x, cos = z), eixo
  "t": [[x0, z0, x1, z1, grupo, eixo]]            faixas de pedestre controladas; eixo = o da rua atravessada (o pedestre
                                                  anda quando essa rua está no vermelho)

  BASEL_DADOS=/caminho/para/data python3 script/semaforos.py
"""
import json
import math
import os
import random
from pathlib import Path

import numpy as np
import polars as pl
from pyproj import Transformer

from recorte import ORIGEM_E, ORIGEM_N, dentro

RAIZ = Path(__file__).resolve().parent.parent
DADOS = Path(os.environ.get("BASEL_DADOS", RAIZ / "data"))
FONTES = [DADOS / "24-cantao/osm_vida.json", DADOS / "25-osm-extra/osm_extra.json"]
RUAS = RAIZ / "docs/data/ruas.json"
FAIXAS = RAIZ / "docs/data/faixas.json"
SAIDA = RAIZ / "docs/data/semaforos.json"

LARG = {"primary": 9.0, "primary_link": 6.0, "secondary": 8.0, "secondary_link": 6.0, "tertiary": 7.0, "tertiary_link": 5.5,
        "unclassified": 6.0, "residential": 6.0, "living_street": 5.0, "service": 3.5}
RAIO_NO = 3.0        # m: rua que passa a menos disso do nó chega ao semáforo
RAIO_GRUPO = 30.0    # m: nós a menos disso são o mesmo cruzamento
tr = Transformer.from_crs(4326, 2056, always_xy=True)


def ler_nos():
    """Tabela (Polars) dos nós de semáforo no recorte, sem repetição de id."""
    linhas = []
    for f in FONTES:
        for e in json.loads(f.read_text())["elements"]:
            t = e.get("tags", {})
            if e.get("type") != "node":
                continue
            veic = t.get("highway") == "traffic_signals"
            if not (veic or t.get("crossing") == "traffic_signals"):
                continue
            x, y = tr.transform(e["lon"], e["lat"])
            linhas.append({"id": e["id"], "x": x - ORIGEM_E, "z": -(y - ORIGEM_N), "veic": veic})
    d = pl.DataFrame(linhas).unique("id", keep="first", maintain_order=True)
    return d.filter(pl.struct("x", "z").map_elements(lambda r: dentro(r["x"], r["z"], 5), return_dtype=pl.Boolean))


def segmentos_ruas():
    """Segmentos das ruas de carro: arrays (ax, az, bx, bz, largura)."""
    A = []
    for l in json.loads(RUAS.read_text())["linhas"]:
        w = LARG.get(l["t"])
        if not w or l.get("tunel"):
            continue
        c = l["c"]
        for i in range(0, len(c) - 2, 2):
            A.append((c[i], c[i + 1], c[i + 2], c[i + 3], w))
    return np.array(A)


def bracos_do_no(x, z, S):
    """Rumos de quem chega ao nó (x, z) pelas ruas de carro: lista de (dx, dz, largura, vertice) sem repetir sentido."""
    ax, az, bx, bz, w = S.T
    dx, dz = bx - ax, bz - az
    L2 = np.maximum(dx * dx + dz * dz, 1e-9)
    t = np.clip(((x - ax) * dx + (z - az) * dz) / L2, 0, 1)
    d = np.hypot(ax + dx * t - x, az + dz * t - z)
    achados = []
    for i in np.nonzero(d < RAIO_NO)[0]:
        L = math.sqrt(L2[i]); ux, uz = dx[i] / L, dz[i] / L
        if L < 1.5:
            continue
        if t[i] < 0.15:    # o nó é o começo do segmento: quem chega vem do outro lado, andando em −u
            achados.append((-ux, -uz, w[i], True))
        elif t[i] > 0.85:  # o nó é o fim: chega andando em +u
            achados.append((ux, uz, w[i], True))
        else:              # no meio da quadra: os dois sentidos
            achados.append((ux, uz, w[i], False)); achados.append((-ux, -uz, w[i], False))
    unicos = []
    for a in achados:
        if not any(a[0] * b[0] + a[1] * b[1] > 0.9 for b in unicos):
            unicos.append(a)
    return unicos


def main():
    nos = ler_nos()
    S = segmentos_ruas()
    print(f"nós no recorte: {nos.height} (carro {nos['veic'].sum()}, travessia {nos.height - nos['veic'].sum()})")
    nos = nos.with_columns(pl.Series("bracos", [bracos_do_no(x, z, S) for x, z in zip(nos["x"], nos["z"])], dtype=pl.Object))
    nos = nos.filter(pl.col("bracos").map_elements(len, return_dtype=pl.Int64) > 0)   # sem rua de carro por perto: de pedestre/ciclovia
    X, Z, veic = nos["x"].to_numpy(), nos["z"].to_numpy(), nos["veic"].to_numpy()
    # agrupa por proximidade (união-busca)
    pai = list(range(nos.height))
    def raiz(i):
        while pai[i] != i:
            pai[i] = pai[pai[i]]; i = pai[i]
        return i
    for i in range(nos.height):
        for j in np.nonzero(np.hypot(X - X[i], Z - Z[i]) < RAIO_GRUPO)[0]:
            pai[raiz(int(j))] = raiz(i)
    grupos = {}
    for i in range(nos.height):
        grupos.setdefault(raiz(i), []).append(i)
    G, B = [], []
    bracos = nos["bracos"].to_list()
    for idx, (_, ms) in enumerate(sorted(grupos.items())):
        # os nós de carro mandam; sem eles (travessia no meio da quadra), os de pedestre
        usa = [m for m in ms if veic[m]] or ms
        cx, cz = float(np.mean(X[usa])), float(np.mean(Z[usa]))
        ref = max((a for m in usa for a in bracos[m]), key=lambda a: a[2])
        arms = []   # (sx, sz, px, pz, ang, eixo)
        for m in usa:
            for dx, dz, w, vertice in bracos[m]:
                # nó solto na perna do cruzamento: só o sentido que vai para o centro (o outro já saiu dele)
                if len(usa) > 1 and not vertice and math.hypot(cx - X[m], cz - Z[m]) > 3 and (cx - X[m]) * dx + (cz - Z[m]) * dz < 0:
                    continue
                eixo = 0 if abs(dx * ref[0] + dz * ref[1]) > 0.7071 else 1
                recuo = (w / 2 + 2.5) if vertice else 3.0       # a linha de retenção antes do cruzamento, ou da travessia
                sx, sz = X[m] - dx * recuo, Z[m] - dz * recuo
                rx, rz = -dz, dx                                # direita de quem anda (−hz, hx), como em vida.js
                px, pz = sx + rx * (w / 2 + 0.9), sz + rz * (w / 2 + 0.9)
                if any(math.hypot(px - a[2], pz - a[3]) < 2.5 and abs(a[4] - math.atan2(dx, dz)) < 0.4 for a in arms):
                    continue                                    # dois nós do mesmo cruzamento, mesmo braço
                arms.append((sx, sz, px, pz, math.atan2(dx, dz), eixo))
        eixos = {a[5] for a in arms}
        g = len(G)
        G.append([round(cx, 1), round(cz, 1), 0 if len(eixos) > 1 else 1, random.Random(g * 7919 + 13).randrange(68)])
        for sx, sz, px, pz, ang, eixo in arms:
            B.append([round(sx, 1), round(sz, 1), round(px, 1), round(pz, 1), round(ang, 3), g, eixo])
    # faixas de pedestre controladas: a rua atravessada é a de um braço do grupo perpendicular à travessia
    T = []
    for x, z, ang, n in json.loads(FAIXAS.read_text())["z"]:
        sx, sz = math.sin(ang), math.cos(ang)
        x1, z1 = x + (n - 1) * sx, z + (n - 1) * sz
        mx, mz = (x + x1) / 2, (z + z1) / 2
        melhor = None
        for b in B:
            d = math.hypot(b[0] - mx, b[1] - mz)
            if d > 16 or melhor and d >= melhor[0]:
                continue
            if abs(math.sin(b[4]) * sx + math.cos(b[4]) * sz) < 0.5:   # o braço corre perpendicular à travessia: ela o atravessa
                melhor = (d, b[5], b[6])
        if melhor:
            T.append([round(x, 1), round(z, 1), round(x1, 1), round(z1, 1), melhor[1], melhor[2]])
    SAIDA.write_text(json.dumps({"g": G, "b": B, "t": T}, separators=(",", ":")))
    print(f"grupos {len(G)} (duas fases {sum(1 for g in G if g[2] == 0)}), braços {len(B)}, faixas controladas {len(T)} de "
          f"{len(json.loads(FAIXAS.read_text())['z'])} -> {SAIDA} ({SAIDA.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
