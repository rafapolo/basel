// Worker de carga (módulo ES; pool em carga.js): baixa, confere e decodifica malhas, imagens e JSONs grandes
// (carga_tarefas.js) e devolve arrays tipados transferidos. O thread principal só monta as BufferGeometry.
import { TAREFAS, BAIXADOS } from './carga_tarefas.js';

self.onmessage = async (e) => {
  const { id, tipo, dados } = e.data;
  try {
    // bytes que chegam (barra da abertura), no máximo a cada 64 kB
    let ant = 0;
    const progresso = dados.progresso ? (n, total) => { if (n - ant >= 65536 || n === total) { ant = n; self.postMessage({ id, n, total }); } } : null;
    const { r, t } = await TAREFAS[tipo](dados, progresso);
    self.postMessage({ id, r, u: BAIXADOS.splice(0) }, t);
  } catch (err) {
    self.postMessage({ id, erro: String(err?.message || err), definitivo: !!err?.definitivo });
  }
};
self.postMessage({ pronto: true });
