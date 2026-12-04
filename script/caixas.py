"""Prédios em bloco para a abertura rápida (2026-12-04): docs/data/caixas.bin.

Para cada prédio de predios.v2.bin, a planta (a união dos triângulos de telhado vistos de cima, simplificada a 0,6 m)
com a cota da base e a do telhado. A prévia (docs/previa.js) extruda isso em ~0,1 s e mostra a cidade inteira antes
das malhas finas (11 MB de prédios e 10 MB de relevo) chegarem.

Formato (little-endian), coordenadas em 1/16 m como predios.v2.bin, já com o ajuste dz de predios.json:
  u32 n_aneis
  por anel: u16 id do prédio, i16 y da base, i16 y do topo, u16 n pontos, n × (i16 x, i16 z)

  uv run --with numpy --with shapely script/caixas.py
"""
import json
import struct
from pathlib import Path

import numpy as np
from shapely import union_all
from shapely.geometry import Polygon

from compacta import le_predios

RAIZ = Path(__file__).resolve().parent.parent
DADOS = RAIZ / 'docs' / 'data'


def main():
    meta = json.loads((DADOS / 'predios.json').read_text())
    esc = meta['escala']
    P = meta['predios']
    q, ids = le_predios(DADOS / 'predios.v2.bin')
    q = q.astype(np.float64) / esc
    nt = len(ids) // 3
    tri = q.reshape(nt, 3, 3)
    tid = ids.reshape(nt, 3)[:, 0]
    a, b, c = tri[:, 0], tri[:, 1], tri[:, 2]
    n = np.cross(b - a, c - a)
    nn = np.linalg.norm(n, axis=1) + 1e-9
    plano = np.abs(n[:, 1]) / nn > 0.35  # telhados, pisos e topos: a projeção deles é a planta
    ordem = np.argsort(tid, kind='stable')
    tid_o = tid[ordem]
    cortes = np.flatnonzero(np.diff(tid_o)) + 1
    grupos = np.split(ordem, cortes)
    saida = []
    for g in grupos:
        i = int(tid[g[0]])
        dz = P[i].get('dz', 0) or 0
        ys = tri[g][:, :, 1].ravel()
        y0, y1 = ys.min() - dz, ys.max() - dz
        # topo do bloco: entre o beiral e a cumeeira (75% das cotas dos vértices de cima)
        ytop = np.percentile(ys, 85) - dz
        gp = g[plano[g]]
        if len(gp) == 0:
            continue
        polis = [Polygon(t[:, [0, 2]]) for t in tri[gp]]
        polis = [p for p in polis if p.is_valid and p.area > 0.01]
        if not polis:
            continue
        u = union_all(polis).buffer(0.05).buffer(-0.05).simplify(0.6, preserve_topology=True)
        partes = list(u.geoms) if hasattr(u, 'geoms') else [u]
        for p in partes:
            if p.geom_type != 'Polygon' or p.area < 4:
                continue
            ext = np.asarray(p.exterior.coords)[:-1]
            if len(ext) < 3 or len(ext) > 65535:
                continue
            saida.append((i, y0, max(ytop, y0 + 2.5), ext))
    buf = bytearray(struct.pack('<I', len(saida)))
    for i, y0, y1, ext in saida:
        buf += struct.pack('<HhhH', i, round(y0 * esc), round(y1 * esc), len(ext))
        buf += np.round(ext * esc).astype('<i2').tobytes()
    (DADOS / 'caixas.bin').write_bytes(bytes(buf))
    print(f'{len(saida)} anéis de {len(grupos)} prédios, {len(buf) / 1024:.0f} KB')


if __name__ == '__main__':
    main()
