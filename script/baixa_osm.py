"""Baixa do Overpass tudo o que vem do OpenStreetMap, com a caixa tirada de script/recorte.py (2026-11-19: antes cada
consulta tinha a sua caixa escrita à mão). Grava nos mesmos arquivos de sempre; o que já existe é mantido com --resto.
   uv run --with pyproj python script/baixa_osm.py
"""
import json, sys, time, urllib.parse, urllib.request
from pathlib import Path
import recorte as RC

RAIZ = Path(__file__).resolve().parent.parent
S, W, N, E = RC.bbox_wgs84(60)
B = f"({S},{W},{N},{E})"
S2, W2, N2, E2 = RC.bbox_wgs84(150)
B2 = f"({S2},{W2},{N2},{E2})"  # árvores, água e detalhes: um pouco além da borda
CONSULTAS = {
    "data/raw/osm.json": f'[out:json][timeout:180];(way["highway"]{B};way["railway"="tram"]{B};way["historic"="citywalls"](47.540,7.565,47.575,7.610);node["amenity"="fountain"]{B};);out geom;',
    "data/12-fachadas/lojas.json": f'[out:json][timeout:180];(node["shop"]{B};way["shop"]{B};node["amenity"~"^(restaurant|cafe|bar|pub|fast_food|ice_cream|bank|pharmacy)$"]{B};way["amenity"~"^(restaurant|cafe|bar|pub|fast_food|ice_cream|bank|pharmacy)$"]{B};);out center;',
    "data/14-reno/osm_agua.json": (RAIZ / "data/14-reno/q.txt").read_text().replace("(47.5525,7.5815,47.5640,7.5975)", B2),
    "data/16-arvores/osm_verde.json": (RAIZ / "data/16-arvores/q.txt").read_text().replace("(47.550,7.578,47.567,7.600)", B2),
    # cantão inteiro em caixa (2026-12-05): plantas de todos os prédios de Basel-Stadt (Basel, Riehen, Bettingen)
    "data/24-cantao/osm_predios.json": '[out:json][timeout:300];area["ISO3166-2"="CH-BS"]->.a;way["building"](area.a);out tags geom;',
    # ruas e trilhos de bonde do cantão inteiro (2026-12-06), para script/ruas_cantao.py desenhar fora do recorte
    "data/24-cantao/osm_ruas.json": '[out:json][timeout:300];area["ISO3166-2"="CH-BS"]->.a;(way["highway"](area.a);way["railway"="tram"](area.a););out tags geom;',
    # mobiliário que o Street View mostrou faltando (2026-12-05): colunas de cartaz, frades, caixas de correio, relógios, abrigos
    "data/17-detalhes/osm_mobiliario.json": f'[out:json][timeout:180];(node["advertising"]{B2};node["barrier"="bollard"]{B2};node["amenity"~"^(post_box|clock|telephone)$"]{B2};node["public_transport"="platform"]["shelter"="yes"]{B2};node["railway"="tram_stop"]{B2};node["highway"="bus_stop"]{B2};);out;',
    # mobiliário e vida do cantão fora do recorte (2026-12-06, script/vida_cantao.py): postes, bancos, lixeiras, semáforos,
    # paradas, ruas e caminhos, estacionamentos e as linhas de bonde (route=tram, com os trilhos em ponte)
    "data/24-cantao/osm_vida.json": '[out:json][timeout:300];area["ISO3166-2"="CH-BS"]->.a;(node["highway"~"^(street_lamp|bus_stop|traffic_signals)$"](area.a);node["amenity"~"^(bench|waste_basket)$"](area.a);node["railway"="tram_stop"](area.a);node["public_transport"="platform"](area.a););out;way["highway"~"^(secondary|tertiary|unclassified|residential|living_street|service|footway|path|pedestrian|cycleway|steps|primary|track)$"](area.a);out tags geom;way["amenity"="parking"](area.a);out tags geom;way["railway"="tram"]["bridge"](47.50,7.50,47.65,7.72);out tags;rel["route"="tram"](47.50,7.50,47.65,7.72);out geom;',
    "data/17-detalhes/osm_overpass.kumi.systems.json": (RAIZ / "data/17-detalhes/q.txt").read_text().replace("(47.5515,7.5800,47.5650,7.5990)", B2),
    # o que ainda faltava no recorte (2026-12-15): portas, muros/cercas/sebes, mesas na calçada, faixas de pedestre,
    # setas de faixa, arte e memoriais, e miudezas (máquinas de bilhete, hidrantes, reciclagem, recarga, informação, armários)
    "data/25-osm-extra/osm_extra.json": f'[out:json][timeout:240];(node["entrance"]{B2};way["barrier"~"^(wall|retaining_wall|fence|hedge|city_wall)$"]{B2};nwr["outdoor_seating"="yes"]{B2};nwr["leisure"="outdoor_seating"]{B2};way["footway"="crossing"]{B2};node["highway"="crossing"]{B2};way["highway"]["turn:lanes"]{B2};way["highway"]["turn:lanes:forward"]{B2};way["highway"]["turn:lanes:backward"]{B2};nwr["tourism"="artwork"]{B2};nwr["historic"~"^(memorial|monument)$"]{B2};node["amenity"~"^(vending_machine|recycling|charging_station|bicycle_rental|toilets)$"]{B2};node["emergency"="fire_hydrant"]{B2};node["tourism"="information"]{B2};node["man_made"="street_cabinet"]{B2};);out tags geom;',
}
SERVIDORES = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]

SO = [a for a in sys.argv[1:] if not a.startswith('-')]  # só estes arquivos, se dados
for arq, q in CONSULTAS.items():
    if SO and arq not in SO:
        continue
    assert B in q or B2 in q or "citywalls" in q or "CH-BS" in q, arq
    destino = RAIZ / arq
    for tentativa in range(8):
        url = SERVIDORES[tentativa % len(SERVIDORES)]
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": "basel-3d-prototipo/0.1"})
            corpo = urllib.request.urlopen(req, timeout=240).read()
            d = json.loads(corpo)
            if "elements" not in d or not d["elements"]:
                raise ValueError(d.get("remark", "vazio"))
            destino.write_bytes(corpo)
            print(f"{arq}: {len(d['elements'])} elementos ({len(corpo) / 1e6:.1f} MB)", flush=True)
            break
        except Exception as e:
            print(f"{arq}: tentativa {tentativa + 1} em {url.split('/')[2]} falhou: {str(e)[:80]}", flush=True)
            time.sleep(15 + 10 * tentativa)
    else:
        sys.exit(f"{arq}: desisti")
    time.sleep(5)
