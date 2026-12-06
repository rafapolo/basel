// Rede com paciência (2026-12-06): um tropeço (conexão caída, 5xx, servidor que recusa no pico de pedidos da abertura)
// derrubava a página inteira ou deixava um pedaço da cidade sem carregar até recarregar. Usado pelo thread principal
// (compacta.js, cidade.js) e pelos workers de carga (carga_tarefas.js).
//  - nova tentativa com espera crescente (~0,6 s, ~1,8 s) para rede caída, 408/429/5xx e HTML no lugar do dado (portal
//    cativo, página de erro); 404/410 não voltam (o arquivo não existe neste deploy)
//  - tempo-limite por inatividade, não pelo download inteiro: numa rede lenta um arquivo grande que segue chegando não
//    é cortado; só um que parou de chegar (30 s sem cabeçalho, 20 s sem bytes)
//  - no máximo 6 downloads ao mesmo tempo por thread: a espera na fila não conta no tempo-limite
export class ErroCarga extends Error { constructor(msg, definitivo = false) { super(msg); this.definitivo = definitivo; } }
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
// URLs baixadas com sucesso: a página as passa ao service worker depois da abertura (script/build.js, REGISTRO)
export const BAIXADOS = [];
const SEM_CABECALHO = 30000, SEM_BYTES = 20000, MAX_JUNTOS = 6;
let ativos = 0; const fila = [];
const vez = () => (ativos < MAX_JUNTOS ? (ativos++, Promise.resolve()) : new Promise((ok) => fila.push(ok)));
const libera = () => { const p = fila.shift(); if (p) p(); else ativos--; };

async function umaVez(url, progresso) {
  const ac = new AbortController();
  let t = setTimeout(() => ac.abort(), SEM_CABECALHO);
  const rearma = () => { clearTimeout(t); t = setTimeout(() => ac.abort(), SEM_BYTES); };
  try {
    const r = await fetch(url, { signal: ac.signal });
    if (!r.ok) { r.body?.cancel().catch(() => {}); throw new ErroCarga(`${r.status} ${url}`, r.status === 404 || r.status === 410); }
    if (/text\/html/.test(r.headers.get('content-type') || '')) { r.body?.cancel().catch(() => {}); throw new ErroCarga(`HTML no lugar de ${url}`); }
    const total = +r.headers.get('content-length') || 0;
    if (!r.body) return new Uint8Array(await r.arrayBuffer());
    rearma();
    const rd = r.body.getReader(), partes = []; let n = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      rearma(); partes.push(value); n += value.byteLength; progresso?.(n, total);
    }
    if (partes.length === 1) return partes[0];
    const out = new Uint8Array(n); let o = 0; for (const p of partes) { out.set(p, o); o += p.byteLength; }
    return out;
  } catch (e) {
    if (e.name === 'AbortError') throw new ErroCarga(`parou de chegar: ${url}`);
    throw e;
  } finally { clearTimeout(t); }
}
export async function baixa(url, { tentativas = 3, progresso = null } = {}) {
  let ultimo;
  for (let i = 0; i < tentativas; i++) {
    if (i) await espera(600 * 3 ** (i - 1) * (0.75 + Math.random() * 0.5));
    await vez();
    try {
      const u8 = await umaVez(url, progresso);
      if (BAIXADOS.length < 2000) BAIXADOS.push(new URL(url, globalThis.location?.href).href);
      return u8;
    } catch (e) {
      ultimo = e;
      if (e instanceof ErroCarga && e.definitivo) throw e;
    } finally { libera(); }
  }
  throw ultimo;
}
export const baixaJSON = async (url, opts) => JSON.parse(new TextDecoder().decode(await baixa(url, opts)));
// malha: a cópia .gz com zopfli no site publicado (gz), aberta aqui; sem ela (404) ou corrompida, o arquivo como está
export async function baixaMalha(url, gz, opts) {
  if (gz && typeof DecompressionStream === 'function') {
    let z = null;
    try { z = await baixa(url + '.gz', opts); } catch (e) { if (!(e instanceof ErroCarga && e.definitivo)) throw e; }
    if (z) {
      try { return new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
      catch { /* .gz corrompido: cai no arquivo sem .gz */ }
    }
  }
  return baixa(url, opts);
}
// o ArrayBuffer de um Uint8Array (sem cópia quando ele ocupa o buffer inteiro)
export const bufDe = (u8) => (u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8.buffer : u8.slice().buffer);
