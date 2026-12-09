#!/usr/bin/env python3
"""Nomes dos bairros para os rótulos da cidade (docs/rotulos.js): os 21 Wohnviertel do cantão (data.bs.ch 100042, CC BY 4.0),
cada um no seu ponto central, em coordenadas locais da cena (x = leste, z = −norte, a partir de origem_lv95).

Uso: uv run --with pyproj script/rotulos.py   → docs/data/rotulos.json
"""
import json, urllib.request
from pathlib import Path
from pyproj import Transformer

RAIZ = Path(__file__).resolve().parent.parent
meta = json.loads((RAIZ / "docs/data/predios.json").read_text())
oe, on = meta["origem_lv95"]
url = "https://data.bs.ch/api/explore/v2.1/catalog/datasets/100042/exports/geojson"
geo = json.load(urllib.request.urlopen(url, timeout=60))
lv95 = Transformer.from_crs("EPSG:4326", "EPSG:2056", always_xy=True)
bairros = []
for f in geo["features"]:
    p = f["properties"]
    e, n = lv95.transform(p["geo_point_2d"]["lon"], p["geo_point_2d"]["lat"])
    bairros.append([p["wov_name"], round(e - oe, 1), round(-(n - on), 1), p["gemeinde_name"]])
saida = {"fonte": "Wohnviertel: data.bs.ch 100042 (CC BY 4.0)", "bairros": bairros}
(RAIZ / "docs/data/rotulos.json").write_text(json.dumps(saida, ensure_ascii=False, separators=(",", ":")))
print(len(bairros), "bairros")
