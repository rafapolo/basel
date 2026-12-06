// Trabalho pesado da carga sob demanda, sem DOM nem three (2026-12-06): roda nos workers de carga.worker.js e, onde não
// há worker de módulo, no próprio thread principal (carga.js). Cada tarefa baixa o arquivo, confere que é o que se pediu
// (nunca uma página de erro em HTML no lugar de um .bin), decodifica e devolve só arrays tipados, que voltam ao thread
// principal transferidos (sem cópia): lá só se criam as BufferGeometry e as texturas.
import { decodifica } from './compacta.js';

// rede (tempo-limite por inatividade, nova tentativa, nunca HTML no lugar de dado): rede.js
import { baixa, baixaMalha, bufDe as buf, ErroCarga, BAIXADOS } from './rede.js';
export { BAIXADOS };
const magia = (u8, m) => String.fromCharCode(u8[0], u8[1], u8[2]) === m;

// ---------- prédios: sopa de triângulos a partir de vértices únicos + índice ----------
// giro dos triângulos: o swissBUILDINGS3D chega com quase todo sólido do avesso (volume assinado negativo, porque
// z = −norte espelha o LV95); cada sólido do avesso é desvirado. Sólidos abertos têm volume com sinal que engana: confere
// o topo (soma de n.y·área no terço de cima tem de dar positiva depois do giro). nIds: quantos ids de prédio há.
export function sopa({ cols: [cx, cy, cz, cid], idx }, nIds) {
  if (nIds == null) { nIds = 0; for (let i = 0; i < cid.length; i++) if (cid[i] + 1 > nIds) nIds = cid[i] + 1; }
  const nV = idx.length, ids16 = new Uint16Array(nV), q16 = new Int16Array(nV * 3);
  const vol = new Float64Array(nIds);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    vol[cid[a]] += cx[a] * (cy[b] * cz[c] - cz[b] * cy[c]) - cy[a] * (cx[b] * cz[c] - cz[b] * cx[c]) + cz[a] * (cx[b] * cy[c] - cy[b] * cx[c]);
  }
  const y0 = new Int32Array(nIds).fill(1 << 30), y1 = new Int32Array(nIds).fill(-(1 << 30)), topo = new Float64Array(nIds);
  for (let v = 0; v < idx.length; v++) { const k = idx[v], id = cid[k]; if (cy[k] < y0[id]) y0[id] = cy[k]; if (cy[k] > y1[id]) y1[id] = cy[k]; }
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2], id = cid[a];
    if ((cy[a] + cy[b] + cy[c]) / 3 < y0[id] + 0.66 * (y1[id] - y0[id])) continue;
    topo[id] += (cz[b] - cz[a]) * (cx[c] - cx[a]) - (cx[b] - cx[a]) * (cz[c] - cz[a]); // n.y (·2·área)
  }
  const gira = new Uint8Array(nIds);
  for (let i = 0; i < nIds; i++) { const g = vol[i] < 0, tt = g ? -topo[i] : topo[i]; gira[i] = tt < -1024 ? !g : g; } // 1024 = 2 m² em 1/16 m
  for (let v = 0; v < nV; v++) {
    const r = v % 3, k0 = idx[v - r];
    const k = gira[cid[k0]] && r ? idx[v - r + 3 - r] : idx[v]; // do avesso: troca o 2º e o 3º vértice
    q16[v * 3] = cx[k]; q16[v * 3 + 1] = cy[k]; q16[v * 3 + 2] = cz[k]; ids16[v] = cid[k];
  }
  return { q16, ids16 };
}

// ---------- tarefas (nome → função(dados, progresso) → { r: resultado, t: [transferíveis] }) ----------
export const TAREFAS = {
  // um bloco de prédios (data/predios/b_*.bin ou c_*.bin, script/predios_blocos.py): cabeçalho 'PB1' + origem (ox, oz) em
  // metros + malha compacta. Só decodificado (abertura: a cidade inicial junta os blocos e faz a sopa de uma vez)
  async blocoCru({ url, gz }, progresso) {
    const u8 = await baixaMalha(url, gz, { progresso });
    if (!magia(u8, 'PB1')) throw new ErroCarga(`não é um bloco de prédios: ${url}`);
    const dv = new DataView(u8.buffer, u8.byteOffset), ox = dv.getInt32(4, true), oz = dv.getInt32(8, true);
    const { cols, idx } = decodifica(buf(u8.subarray(12)), 4, 2);
    return { r: { ox, oz, cols, idx }, t: [...cols.map((c) => c.buffer), idx.buffer] };
  },
  // um bloco que chega depois (carregarBloco em cidade.js): já em sopa desvirada, posição em metros (com a origem do
  // bloco somada em ponto flutuante: no cantão a coordenada passa dos ±2 km do Int16 a 1/16 m) e telhado ou parede por
  // triângulo (pela normal). O pé dz de cada prédio e as cores ficam no thread principal (dependem dos atributos)
  async bloco({ url, gz, escala, nIds }) {
    const { r: { ox, oz, cols, idx } } = await TAREFAS.blocoCru({ url, gz });
    const { q16, ids16 } = sopa({ cols, idx }, nIds), nV = ids16.length, pos = new Float32Array(nV * 3);
    for (let v = 0; v < nV; v++) { pos[v * 3] = q16[v * 3] / escala + ox; pos[v * 3 + 1] = q16[v * 3 + 1] / escala; pos[v * 3 + 2] = q16[v * 3 + 2] / escala + oz; }
    const nT = nV / 3, telhado = new Uint8Array(nT);
    for (let t = 0; t < nT; t++) { // |n.y| > 0,35 da normal normalizada (como ehTelhadoTri em cidade.js)
      const o = t * 9, ax = pos[o + 3] - pos[o], ay = pos[o + 4] - pos[o + 1], az = pos[o + 5] - pos[o + 2], bx = pos[o + 6] - pos[o], by = pos[o + 7] - pos[o + 1], bz = pos[o + 8] - pos[o + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot(nx, ny, nz);
      telhado[t] = l > 0 && Math.abs(ny / l) > 0.35 ? 1 : 0;
    }
    return { r: { pos, ids: ids16, telhado }, t: [pos.buffer, ids16.buffer, telhado.buffer] };
  },
  // quadrado de 1 km de relevo fino do cantão (data/cantao/t_*.bin, script/terreno_cantao.py): posição, uv (v = linha/nl,
  // de cima para baixo, com a foto sem flipY) e normais por vértice (como computeVertexNormals do three)
  async quadrado({ url, gz, x0, z0, off }) {
    const u8 = await baixaMalha(url, gz, {});
    if (u8.byteLength < 18) throw new ErroCarga(`relevo curto demais: ${url}`);
    const dv = new DataView(u8.buffer, u8.byteOffset), passo = dv.getFloat32(12, true), nl = dv.getUint16(16, true);
    const { cols: [col, lin, hh], idx } = decodifica(buf(u8.subarray(18)), 3, 3);
    const nv = col.length, pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), nor = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) {
      const c2 = col[v] & 0xffff, l2 = lin[v] & 0xffff;
      pos[v * 3] = x0 + c2 * passo; pos[v * 3 + 1] = (hh[v] & 0xffff) / 100 - off; pos[v * 3 + 2] = z0 + l2 * passo;
      uv[v * 2] = c2 / nl; uv[v * 2 + 1] = l2 / nl;
    }
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ex = pos[c] - pos[b], ey = pos[c + 1] - pos[b + 1], ez = pos[c + 2] - pos[b + 2], fx = pos[a] - pos[b], fy = pos[a + 1] - pos[b + 1], fz = pos[a + 2] - pos[b + 2];
      const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx; // (c − b) × (a − b), a ordem do three
      for (const k of [a, b, c]) { nor[k] += nx; nor[k + 1] += ny; nor[k + 2] += nz; }
    }
    for (let k = 0; k < nor.length; k += 3) { const l = Math.hypot(nor[k], nor[k + 1], nor[k + 2]) || 1; nor[k] /= l; nor[k + 1] /= l; nor[k + 2] /= l; }
    return { r: { pos, uv, nor, idx }, t: [pos.buffer, uv.buffer, nor.buffer, idx.buffer] };
  },
  // imagem decodificada fora do thread principal. cru: pixels RGBA (as fotos opacas; o envio à GPU não decodifica nada);
  // senão um ImageBitmap sem pré-multiplicar nem converter cor (as máscaras, cujo canal A é dado)
  async imagem({ url, cru }) {
    const u8 = await baixa(url, {});
    const blob = new Blob([u8], { type: 'image/webp' });
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    if (!cru || typeof OffscreenCanvas !== 'function') return { r: { bmp, w: bmp.width, h: bmp.height }, t: [bmp] };
    const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(bmp, 0, 0); bmp.close();
    const px = x.getImageData(0, 0, c.width, c.height).data;
    return { r: { px, w: c.width, h: c.height }, t: [px.buffer] };
  },
  // arquivo binário qualquer (r_*.bin das ruas, eixos.bin, caixas.bin…), com tempo-limite e nova tentativa
  async bin({ url }) { const u8 = await baixa(url, {}); const b = buf(u8); return { r: b, t: [b] }; },
  // JSON grande lido fora (o texto não passa pelo thread principal; só a cópia estruturada do resultado)
  async json({ url }) { const u8 = await baixa(url, {}); return { r: JSON.parse(new TextDecoder().decode(u8)), t: [] }; },
};
