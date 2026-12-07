// Pool de workers de carga (2026-12-06): decodificar os blocos de prédios, o relevo fino e as fotos do cantão no thread
// principal travava o quadro por dezenas a centenas de ms a cada pedaço que chegava. Aqui 2–3 workers de módulo
// (carga.worker.js) fazem o trabalho de carga_tarefas.js e devolvem arrays tipados transferidos (sem cópia).
// Sem worker de módulo (navegador antigo) ou se o worker cair, a mesma tarefa roda no thread principal: carrega igual.
//   tarefa(tipo, dados, { progresso }) → Promise do resultado
//   Falhas: o que falhou espera (5 s, 20 s, 60 s) e tenta de novo, até 4 vezes; um 404 não volta
const N = Math.max(2, Math.min(3, (navigator.hardwareConcurrency || 4) - 1));
const LIMITE = 180000; // ms: uma tarefa sem resposta além disso falha (e quem a pediu tenta de novo depois); o worker segue
// (o download já tem tempo-limite por inatividade em rede.js: isto é só a rede de segurança)
let pool = null, local = null, nId = 0;
const pendentes = new Map(); // id → { ok, no, progresso, w, tipo, dados, relogio }

// a versão do código (script/build.js põe window.BASEL_V): o worker sai do mesmo deploy da página
const urlWorker = () => new URL(`carga.worker.js${globalThis.BASEL_V ? `?v=${globalThis.BASEL_V}` : ''}`, document.baseURI);
const noLocal = () => (local ??= import('./carga_tarefas.js'));

function criarWorker() {
  let w;
  try { w = new Worker(urlWorker(), { type: 'module' }); } catch { return null; }
  w.fila = 0; w.pronto = false;
  w.onmessage = (e) => {
    const d = e.data;
    if (d.pronto) { w.pronto = true; return; }
    const p = pendentes.get(d.id); if (!p) return;
    if (d.n != null && !('r' in d) && !d.erro) { p.progresso?.(d.n, d.total); return; }
    pendentes.delete(d.id); w.fila--; clearTimeout(p.relogio);
    if (d.u?.length) anota(d.u);
    if (d.erro) { const err = new Error(d.erro); err.definitivo = d.definitivo; p.no(err); } else p.ok(d.r);
  };
  // erro no worker (não carregou o módulo, faltou memória): as tarefas dele vão para o thread principal e ele é trocado
  // por outro; se nenhum chegou a ficar pronto, o pool desiste e tudo roda no thread principal
  w.onerror = (e) => { e.preventDefault?.(); derrubar(w); };
  return w;
}
function derrubar(w) {
  w.terminate();
  const i = pool.indexOf(w); if (i >= 0) pool.splice(i, 1);
  const algumPronto = w.pronto || pool.some((x) => x.pronto);
  if (algumPronto && pool.length < N) { const n = criarWorker(); if (n) pool.push(n); }
  // as tarefas do que caiu (e, se o pool desistiu, as de todos) vão para o thread principal
  const mortos = new Set([w]);
  if (!algumPronto) { for (const x of pool) { x.terminate(); mortos.add(x); } pool.length = 0; }
  for (const [id, p] of pendentes) if (mortos.has(p.w)) { pendentes.delete(id); clearTimeout(p.relogio); rodarLocal(p.tipo, p.dados, p.progresso).then(p.ok, p.no); }
}
async function rodarLocal(tipo, dados, progresso) {
  const m = await noLocal(), r = (await m.TAREFAS[tipo](dados, progresso)).r;
  anota(m.BAIXADOS.splice(0)); return r;
}
// o que foi baixado (o service worker guarda depois da abertura: script/build.js, REGISTRO)
const anota = (urls) => { const l = (globalThis.cargaBaixados ??= []); if (l.length < 2000) l.push(...urls); };

export function tarefa(tipo, dados, { progresso = null } = {}) {
  if (!pool) { pool = []; if (typeof Worker === 'function') for (let i = 0; i < N; i++) { const w = criarWorker(); if (w) pool.push(w); } }
  if (!pool.length) return rodarLocal(tipo, dados, progresso);
  const w = pool.reduce((a, b) => (b.fila < a.fila ? b : a)); // o menos ocupado
  const id = ++nId;
  const pr = new Promise((ok, no) => {
    const p = { ok, no, progresso, w, tipo, dados };
    p.relogio = setTimeout(() => { if (pendentes.get(id) !== p) return; pendentes.delete(id); w.fila--; no(new Error(`carga: sem resposta em ${LIMITE / 1000} s: ${dados.url}`)); }, LIMITE);
    pendentes.set(id, p); w.fila++;
    w.postMessage({ id, tipo, dados: { ...dados, progresso: !!progresso } });
  });
  return globalThis.ocupado ? globalThis.ocupado.seg(pr) : pr; // o anel de carregando da marca (index.html, mapa.html)
}

// quem falhou e quando pode tentar de novo (os conjuntos de falhos antigos nunca tentavam: um tropeço da rede deixava um
// bloco em caixa ou um quadrado sem relevo fino até recarregar a página)
export class Falhas {
  constructor(max = 4, esperas = [5000, 20000, 60000]) { this.max = max; this.esperas = esperas; this.m = new Map(); }
  marca(k, e, agora = performance.now()) {
    const f = this.m.get(k) ?? { n: 0, ate: 0 };
    f.n = e?.definitivo ? this.max : f.n + 1; f.ate = agora + this.esperas[Math.min(f.n - 1, this.esperas.length - 1)];
    this.m.set(k, f);
  }
  pode(k, agora = performance.now()) { const f = this.m.get(k); return !f || (f.n < this.max && agora >= f.ate); }
  limpa(k) { this.m.delete(k); }
}
