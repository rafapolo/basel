"""Foto aérea grossa do cantão (2026-12-06): um mosaico só, a 128 px por km (~7,8 m/px), para o chão grosso de 30 m
(cidade.js, carregarCantao) ter a cor da foto onde o quadrado de relevo fino ainda não chegou, em vez de um verde liso.

Lê as fotos de cada quadrado de 1 km (docs/data/cantao/f_<E>_<N>.webp, de script/terreno_cantao.py, já reduzidas da
SWISSIMAGE 10 cm de data/raw/cantao/img) e cola cada uma reduzida a 128 px no seu lugar. Onde não há quadrado, alfa 0
(a cidade fica com a cor de antes). Saída: docs/data/cantao/foto_grossa.webp e a entrada "grossa" em terreno.json
(x0, z0 do canto noroeste, em metros locais, e px por km); rode de novo depois de script/terreno_cantao.py, que reescreve
terreno.json sem ela.

  uv run --with pillow script/foto_grossa_cantao.py
"""
import json
from pathlib import Path

from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
PASTA = RAIZ / 'docs/data/cantao'
PX = 128


def main():
    indice = json.loads((PASTA / 'terreno.json').read_text())
    qs = [q for q in indice['quadrados'] if (PASTA / f"f_{q['k']}.webp").exists()]
    x0, z0 = min(q['x0'] for q in qs), min(q['z0'] for q in qs)
    nx, nz = round((max(q['x0'] for q in qs) - x0) / 1000) + 1, round((max(q['z0'] for q in qs) - z0) / 1000) + 1
    im = Image.new('RGBA', (nx * PX, nz * PX), (0, 0, 0, 0))
    for q in qs:
        f = Image.open(PASTA / f"f_{q['k']}.webp").convert('RGB').resize((PX, PX), Image.BOX)  # linha 0 = norte = z0
        im.paste(f, (round((q['x0'] - x0) / 1000) * PX, round((q['z0'] - z0) / 1000) * PX))
    saida = PASTA / 'foto_grossa.webp'
    im.save(saida, quality=70, method=6)
    indice['grossa'] = {'x0': x0, 'z0': z0, 'px_km': PX, 'nx': nx, 'nz': nz}
    (PASTA / 'terreno.json').write_text(json.dumps(indice, separators=(',', ':')))
    print(len(qs), 'quadrados,', im.size, round(saida.stat().st_size / 1e3), 'KB')


if __name__ == '__main__':
    main()
