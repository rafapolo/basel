"""Cópias .gz das malhas com zopfli (mesmo formato gzip, ~4% menores que o gzip do GitHub Pages), só em dist/.
Chamado por script/build.js quando o `uv` existe; docs/compacta.js (baixaBin) as abre com DecompressionStream.

    uv run --with zopfli python script/comprime_malhas.py dist/data/predios.v2.bin dist/data/terreno.v2.bin

Cache pelo conteúdo (2026-12-15): o zopfli levava ~2 min por deploy recomprimindo os mesmos ~530 arquivos; cada .gz
fica em $ZOPFLI_CACHE (padrão .cache/zopfli) com o nome do sha256 do original e só o que mudou é comprimido de novo.
A CI guarda essa pasta com actions/cache.
"""
import gzip
import hashlib
import os
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor

import zopfli.gzip

CACHE = os.environ.get("ZOPFLI_CACHE", ".cache/zopfli")
ITERACOES = 15


def um(arq):
    b = open(arq, "rb").read()
    chave = os.path.join(CACHE, f"{hashlib.sha256(b).hexdigest()}-{ITERACOES}.gz")
    if os.path.exists(chave):
        shutil.copyfile(chave, arq + ".gz")
        return None
    z = zopfli.gzip.compress(b, numiterations=ITERACOES)
    assert gzip.decompress(z) == b, arq
    open(arq + ".gz", "wb").write(z)
    shutil.copyfile(arq + ".gz", chave)
    return f"{arq}: {len(b) / 1e6:.2f} MB → {len(z) / 1e6:.2f} MB"


if __name__ == "__main__":
    os.makedirs(CACHE, exist_ok=True)
    # os maiores primeiro: os dois de ~10 MB não ficam por último num processo sozinho
    arqs = sorted(sys.argv[1:], key=os.path.getsize, reverse=True)
    with ProcessPoolExecutor() as ex:
        novos = [l for l in ex.map(um, arqs) if l]
    for linha in novos:
        print(linha)
    print(f"zopfli: {len(arqs) - len(novos)} do cache, {len(novos)} comprimidos")
