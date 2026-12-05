"""Prédios do cantão inteiro fora do recorte, com telhado real (2026-12-05).

Lê todas as folhas do swissBUILDINGS3D 3.0 em data/raw/cantao/sb3d (script/baixa_cantao.py), fica com os sólidos do cantão
(data/23-fronteira/bs.json) que não entram no recorte detalhado (mesma regra de script/predios.py: lá entra quem cabe
inteiro no recorte com 60 m de folga) e junta o GWR (data.bs.ch 100230/100231) como predios.py. Saída em docs/data/:

  predios/c_<i>_<j>.bin   um arquivo por bloco de 300 m, no formato de predios_blocos.py ('PB1', origem, compacta);
                           ids a partir de len(predios.json) (continuam a lista)
  cantao/predios.json     { "base": primeiro id, "predios": [atributos] } (os mesmos campos de predios.json)
  cantao/blocos.json      índice dos blocos, como predios/blocos.json
  cantao/caixas.bin       caixas por prédio: u32 n; i16 base 1/16 m, i16 topo, u16 id, u16 np, np × (i16 x, i16 z) em 0,5 m

  uv run --with polars --with shapely --with pyproj --with numpy script/predios_cantao.py
"""
import json
import re
import struct
import subprocess
import zipfile
from pathlib import Path

import numpy as np
import polars as pl
from shapely import STRtree, points, union_all
from shapely.geometry import MultiPolygon, Polygon, shape
from shapely.ops import unary_union

import compacta
from predios import COMERCIO_GWR, faixa_periodo, ano_estavel, material
from recorte import E0, E1, N0, N1, ORIGEM_E, ORIGEM_N, BASE_Z, ESCALA

RAIZ = Path(__file__).resolve().parent.parent
BRUTO = RAIZ / 'data/raw'
SB3D = BRUTO / 'cantao/sb3d'
SAIDA = RAIZ / 'docs/data'
LADO = 300

bs = json.loads((RAIZ / 'data/23-fronteira/bs.json').read_text())['results']
cantao = unary_union([shape(r['geometry']) for r in bs]).buffer(0)
CE0, CN0, CE1, CN1 = cantao.bounds


def le_folhas():
    for z in sorted(SB3D.glob('*.gdb.zip')):
        destino = SB3D / z.name[:-4]
        if not destino.exists():
            with zipfile.ZipFile(z) as f:
                f.extractall(SB3D)
    predios = {}
    for gdb in sorted(SB3D.glob('*.gdb')):
        tmp = SB3D / f'{gdb.stem}_cantao.geojson'
        if not tmp.exists():
            subprocess.run(['ogr2ogr', '-f', 'GeoJSON', str(tmp), str(gdb), 'Building_solid', '-spat', str(CE0), str(CN0), str(CE1), str(CN1),
                            '-nlt', 'MULTIPOLYGON Z', '-select', 'UUID,EGID,OBJEKTART,NAME_KOMPLETT,GESAMTHOEHE,GELAENDEPUNKT,DACH_MAX'],
                           check=True, stderr=subprocess.DEVNULL)
        for f in json.loads(tmp.read_text())['features']:
            p = f['properties']
            if p['UUID'] in predios or not f['geometry']:
                continue
            tris = [anel[0][:3] for anel in f['geometry']['coordinates'] if len(anel[0]) >= 4]
            if not tris:
                continue
            # o recorte já tem quem cabe inteiro nele com 60 m de folga (script/predios.py)
            if all(E0 - 60 < x < E1 + 60 and N0 - 60 < y < N1 + 60 for t in tris for x, y, _ in t):
                continue
            xs = [x for t in tris for x, _, _ in t]; ys = [y for t in tris for _, y, _ in t]
            if not cantao.contains(Polygon([(min(xs), min(ys)), (max(xs), min(ys)), (max(xs), max(ys)), (min(xs), max(ys))]).centroid):
                continue
            predios[p['UUID']] = (p, tris)
    return predios


def main():
    base = len(json.loads((SAIDA / 'predios.json').read_text())['predios'])
    predios = le_folhas()
    uuids = list(predios)
    print(f'sólidos do cantão fora do recorte: {len(uuids)} (ids a partir de {base})')
    assert base + len(uuids) < 65535, 'ids passam do Uint16'

    gwr = pl.read_parquet(BRUTO / 'gwr_100230.parquet')
    ent = pl.read_parquet(BRUTO / 'gwr_100231.parquet')
    endereco = (ent.filter(pl.col('strname').is_not_null()).sort('egid', 'strname', 'deinr').group_by('egid', maintain_order=True)
                .agg(pl.concat_str(pl.col('strname'), pl.lit(' '), pl.col('deinr').fill_null('')).first().alias('endereco')))
    vivos = gwr.join(endereco, on='egid', how='left').filter(pl.col('gstat_decoded').is_in(['Gebäude bestehend', 'Gebäude im Bau']))
    por_egid = {r['egid']: r for r in vivos.iter_rows(named=True)}
    pegadas = []
    for u in uuids:
        t = [Polygon([(x, y) for x, y, _ in tr]) for tr in predios[u][1]]
        t = [x for x in t if x.is_valid and x.area > 0.01]
        pegadas.append(unary_union(t) if t else MultiPolygon())
    arvore = STRtree(pegadas)
    linhas = list(vivos.iter_rows(named=True))
    ip, ib = arvore.query(points(vivos['gkode'].to_numpy(), vivos['gkodn'].to_numpy()), predicate='within')
    dentro = {}
    for a, b in zip(ip, ib):
        dentro.setdefault(int(b), []).append(linhas[int(a)])

    atributos = []
    for i, u in enumerate(uuids):
        p, _ = predios[u]
        regs = ([por_egid[p['EGID']]] if p['EGID'] in por_egid else []) + [r for r in dentro.get(i, []) if r['egid'] != p['EGID']]
        anos = [r['gbauj'] for r in regs if r['gbauj']]
        pr = regs[0] if regs else None
        ano = min(anos) if anos else (ano_estavel(u, faixa_periodo(pr['gbaup_decoded'])) if pr and faixa_periodo(pr['gbaup_decoded']) else None)
        nome = p['NAME_KOMPLETT'] or (pr and pr['gbez']) or None
        a = {'ano': ano, 'alt': round(p['GESAMTHOEHE'] or 0, 1)}
        if nome:
            a['nome'] = nome
        if pr:
            a |= {'egid': pr['egid'], 'end': pr['endereco'], 'and': pr['gastw'], 'apt': pr['ganzwhg'], 'cls': pr['gklas_decoded'], 'per': pr['gbaup_decoded']}
            if pr['gschutzr_decoded'] == 'Ja':
                a['prot'] = 1
        a['mat'] = material(ano, nome, a.get('cls'), a.get('prot'))
        if a.get('cls') in COMERCIO_GWR:
            a['lj'] = 1
        atributos.append({k: v for k, v in a.items() if v is not None})

    # blocos de 300 m pelo centro do prédio, com origem própria; caixas por prédio
    (SAIDA / 'cantao').mkdir(exist_ok=True)
    for f in (SAIDA / 'predios').glob('c_*.bin'):
        f.unlink()
    por_bloco, caixas = {}, []
    for i, u in enumerate(uuids):
        tris = predios[u][1]
        pts = np.array([v for t in tris for v in t], np.float64)
        cx, cy = pts[:, 0].mean(), pts[:, 1].mean()
        lx, lz = cx - ORIGEM_E, -(cy - ORIGEM_N)
        por_bloco.setdefault((int(np.floor(lx / LADO)), int(np.floor(lz / LADO))), []).append(i)
        g = pegadas[i].simplify(0.6) if not pegadas[i].is_empty else None
        partes = list(g.geoms) if g is not None and hasattr(g, 'geoms') else [g]
        z0, ztop = pts[:, 2].min() - BASE_Z, np.percentile(pts[:, 2], 85) - BASE_Z
        for pol in partes:
            if pol is None or pol.geom_type != 'Polygon' or pol.area < 4:
                continue
            ext = np.asarray(pol.exterior.coords)[:-1]
            loc = np.stack([(ext[:, 0] - ORIGEM_E) * 2, -(ext[:, 1] - ORIGEM_N) * 2], 1).round()
            if len(loc) < 3 or np.abs(loc).max() > 32000:
                continue
            caixas.append((int(round(z0 * 16)), int(round(max(ztop, z0 + 2.5) * 16)), base + i, loc.astype('<i2')))
    lista, total = [], 0
    for (bi, bj), membros in sorted(por_bloco.items()):
        ox, oz = bi * LADO, bj * LADO
        tri = [(base + i, t) for i in membros for t in predios[uuids[i]][1]]
        q = np.empty((len(tri) * 3, 3), np.float64); ids = np.empty(len(tri) * 3, np.uint16)
        k = 0
        for idp, t in tri:
            for x, y, z in t:
                q[k] = (x - ORIGEM_E - ox, z - BASE_Z, -(y - ORIGEM_N) - oz); ids[k] = idp; k += 1
        qq = np.round(q * ESCALA)
        assert np.abs(qq).max() < 32767, (bi, bj)
        corpo = b'PB1\0' + struct.pack('<ii', ox, oz) + compacta.predios(qq.astype(np.int16), ids)
        (SAIDA / 'predios' / f'c_{bi}_{bj}.bin').write_bytes(corpo)
        ab = q[:, [0, 2]] + [ox, oz]
        lista.append({'k': f'c_{bi}_{bj}', 'x0': round(float(ab[:, 0].min()), 1), 'z0': round(float(ab[:, 1].min()), 1), 'x1': round(float(ab[:, 0].max()), 1),
                      'z1': round(float(ab[:, 1].max()), 1), 'n': len(tri), 'bytes': len(corpo), 'ids': sorted({base + i for i in membros})})
        total += len(corpo)
    (SAIDA / 'cantao/blocos.json').write_text(json.dumps({'lado': LADO, 'blocos': lista}, separators=(',', ':')))
    (SAIDA / 'cantao/predios.json').write_text(json.dumps({'base': base, 'predios': atributos}, ensure_ascii=False, separators=(',', ':')))
    buf = bytearray(struct.pack('<I', len(caixas)))
    for y0, y1, idp, loc in caixas:
        buf += struct.pack('<hhHH', y0, y1, idp, len(loc)) + loc.tobytes()
    (SAIDA / 'cantao/caixas.bin').write_bytes(bytes(buf))
    print(f'{len(lista)} blocos, {total / 1e6:.1f} MB; caixas {len(buf) / 1e6:.1f} MB; atributos {(SAIDA / "cantao/predios.json").stat().st_size / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
