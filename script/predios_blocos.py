"""Prédios em arquivos por bloco de 300 m (tarefa 20, etapa 2c, 2026-12-05): docs/data/predios/b_<i>_<j>.bin + blocos.json.

A cidade (docs/cidade.js com ?blocos=1) baixa só os blocos perto da câmera; os outros ficam nas caixas de caixas.bin até a
câmera chegar perto. predios.v2.bin inteiro continua existindo (a maquete, docs/mapa.js, lê o arquivo todo).

Bloco = o do centro do prédio (o prédio fica inteiro num bloco, como em docs/blocos.js). Cada arquivo:
  4 bytes 'PB1\\0', i32 ox, i32 oz (origem do bloco em metros locais), e o blob de compacta.predios() com x e z relativos
  à origem (1/16 m): cabe qualquer cidade, não só os ±2 km do Int16 a partir da origem (Riehen e Bettingen, tarefa do cantão)
blocos.json: { "lado": 300, "blocos": [{ "k": "i_j", "x0", "z0", "x1", "z1", "n" (triângulos), "bytes", "ids": [...] }] }

  uv run --with numpy script/predios_blocos.py
"""
import json
import struct
from pathlib import Path

import numpy as np

from compacta import le_predios, predios

RAIZ = Path(__file__).resolve().parent.parent
DADOS = RAIZ / 'docs' / 'data'
LADO = 300


def main():
    meta = json.loads((DADOS / 'predios.json').read_text())
    esc = meta['escala']
    q, ids = le_predios(DADOS / 'predios.v2.bin')
    nt = len(ids) // 3
    tri = q.reshape(nt, 3, 3).astype(np.int64)
    tid = ids.reshape(nt, 3)[:, 0].astype(np.int64)
    n_p = int(tid.max()) + 1
    cnt = np.bincount(tid, minlength=n_p)
    cx = np.bincount(tid, tri[:, :, 0].mean(1), minlength=n_p) / np.maximum(1, cnt) / esc
    cz = np.bincount(tid, tri[:, :, 2].mean(1), minlength=n_p) / np.maximum(1, cnt) / esc
    bi, bj = np.floor(cx / LADO).astype(int), np.floor(cz / LADO).astype(int)
    tb_i, tb_j = bi[tid], bj[tid]
    saida = DADOS / 'predios'
    saida.mkdir(exist_ok=True)
    for f in saida.glob('b_*.bin'):
        f.unlink()
    lista, total = [], 0
    for (i, j) in sorted(set(zip(tb_i.tolist(), tb_j.tolist()))):
        sel = np.flatnonzero((tb_i == i) & (tb_j == j))  # triângulos do bloco, na ordem original
        ox, oz = i * LADO, j * LADO
        t = tri[sel].copy()
        t[:, :, 0] -= ox * esc
        t[:, :, 2] -= oz * esc
        assert np.abs(t).max() < 32767, (i, j)
        blob = predios(t.reshape(-1, 3).astype(np.int16), np.repeat(tid[sel], 3).astype(np.uint16))
        corpo = b'PB1\0' + struct.pack('<ii', ox, oz) + blob
        nome = f'b_{i}_{j}.bin'
        (saida / nome).write_bytes(corpo)
        pts = tri[sel].reshape(-1, 3) / esc
        lista.append({'k': f'{i}_{j}', 'x0': round(float(pts[:, 0].min()), 1), 'z0': round(float(pts[:, 2].min()), 1),
                      'x1': round(float(pts[:, 0].max()), 1), 'z1': round(float(pts[:, 2].max()), 1),
                      'n': int(len(sel)), 'bytes': len(corpo), 'ids': sorted(set(tid[sel].tolist()))})
        total += len(corpo)
    (saida / 'blocos.json').write_text(json.dumps({'lado': LADO, 'blocos': lista}, separators=(',', ':')))
    print(f'{len(lista)} blocos, {total / 1e6:.1f} MB (predios.v2.bin: {(DADOS / "predios.v2.bin").stat().st_size / 1e6:.1f} MB)')


if __name__ == '__main__':
    main()
