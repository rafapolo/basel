// Service worker do site publicado (mesmo desenho do ../cantography/sw.js, com uma diferença: os dados).
//  - código e página: cache com o nome do commit (script/build.js troca 'basel-dev'), refeito a cada deploy; a página
//    vem da rede primeiro (com 6 s de paciência, depois a cópia guardada), o resto do cache
//  - dados (docs/data): cache à parte, com chave pelo hash do conteúdo de cada arquivo (HASH, escrito pelo build).
//    Um deploy que só muda código não faz quem volta baixar de novo os ~2,7 MB de malhas e mapas.
//  - o que vem da rede só entra no cache se o hash bater (2026-12-06): depois de um deploy, o Pages já serve os dados
//    novos, e um service worker velho os guardava sob a chave dos antigos (código de um commit com dados de outro)
//  - cada página (e cada worker) diz de que commit é (window.BASEL_V, ?v= do worker): uma página de outro deploy que este
//    service worker controla pega os dados direto da rede, sem passar pelo cache, e o service worker se atualiza
//  - quadrados e blocos do cantão (data/cantao/, data/predios/c_*) num cache com limite de tamanho, soltos pelo uso
//    mais antigo (LRU): quem passeia pelo cantão inteiro não acumula os ~90 MB
//  - rede caída, 408/429/5xx: nova tentativa com espera crescente; nunca uma página de erro em HTML no lugar de um dado
const V = 'basel-dev';
const D = 'basel-dados';
const T = 'basel-tiles'; // sob demanda do cantão, com limite
const HASH = {}; // 'data/arquivo' → hash do conteúdo
const ABERTURA = []; // dados que a abertura sempre pede (pré-carregados na instalação)
const CODIGO = ['./', './index.html'];
const VERSAO = V.slice(6); // o commit (8 letras), o mesmo de window.BASEL_V nas páginas deste deploy
const LIMITE_T = 80 * 2 ** 20, ALVO_T = 60 * 2 ** 20; // bytes: acima do limite, solta os de uso mais antigo até o alvo

const base = () => new URL(self.registration.scope).pathname;
const chaveDado = (rel) => `${base()}${rel}?h=${HASH[rel]}`;
const ehTile = (rel) => /^data\/cantao\/[tfrv]_|^data\/predios\/c_/.test(rel); // os índices (predios.json, blocos.json…) ficam no D
const cacheDe = (rel) => (ehTile(rel) ? T : D);
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const html = (r) => /text\/html/.test(r.headers.get('content-type') || '');

// rede com nova tentativa: até 3 vezes (0,5 s e 1,5 s de espera) para rede caída e 408/429/5xx
async function rede(req, tentativas = 3) {
  let ultimo;
  for (let i = 0; i < tentativas; i++) {
    if (i) await espera(500 * 3 ** (i - 1));
    try {
      const r = await fetch(req.clone ? req.clone() : req);
      if (r.ok || !(r.status === 408 || r.status === 429 || r.status >= 500)) return r;
      ultimo = r;
    } catch (e) { ultimo = e; }
  }
  if (ultimo instanceof Response) return ultimo;
  throw ultimo;
}
async function hashDe(buf) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(h.slice(0, 5), (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---- LRU do cache dos tiles: último uso e tamanho de cada chave, guardados no próprio cache (__lru) ----
// no arranque a frio, o que está no cache e não no __lru (o service worker morreu antes de gravar) entra com uso 0 e o
// tamanho do cabeçalho x-tam: nada fica fora do expurgo
let lru = null, gravando = null, sujo = false;
const LRU_CHAVE = '__lru';
async function lruDe() {
  if (lru) return lru;
  const m = new Map(), c = await caches.open(T);
  try { const r = await c.match(LRU_CHAVE); if (r) for (const [k, t, n] of await r.json()) m.set(k, { t, n }); } catch { /* começa vazio */ }
  for (const req of await c.keys()) {
    const u = new URL(req.url), k = u.pathname + u.search;
    if (u.pathname.endsWith(LRU_CHAVE) || m.has(k)) continue;
    const r = await c.match(req); m.set(k, { t: 0, n: +(r?.headers.get('x-tam') || 0) });
  }
  return (lru ??= m);
}
// grava o __lru (uma gravação por vez; o que muda durante ela sai na seguinte); quem chama espera, dentro do waitUntil
async function lruGravar() {
  sujo = true;
  while (gravando) await gravando;
  if (!sujo || !lru) return;
  sujo = false;
  gravando = caches.open(T).then((c) => c.put(LRU_CHAVE, new Response(JSON.stringify([...lru].map(([k, v]) => [k, v.t, v.n])), { headers: { 'content-type': 'application/json' } })))
    .catch(() => {}).finally(() => { gravando = null; });
  await gravando;
}
async function lruTocar(chave, n) {
  const m = await lruDe(), e = m.get(chave);
  m.set(chave, { t: Date.now(), n: n ?? e?.n ?? 0 });
}
async function lruExpurgar() {
  const m = await lruDe();
  let total = 0; for (const v of m.values()) total += v.n;
  if (total > LIMITE_T) {
    const c = await caches.open(T);
    for (const [k, v] of [...m].sort((a, b) => a[1].t - b[1].t)) {
      if (total <= ALVO_T) break;
      await c.delete(k); m.delete(k); total -= v.n;
    }
  }
  await lruGravar();
}

// guarda um dado vindo da rede só se o conteúdo for o deste deploy
async function guardarConferido(rel, res) {
  const buf = await res.arrayBuffer();
  if ((await hashDe(buf)) !== HASH[rel]) { self.registration.update().catch(() => {}); return false; } // outro deploy no ar
  const nome = cacheDe(rel), chave = chaveDado(rel), h = new Headers(res.headers);
  h.delete('content-encoding'); h.set('content-length', String(buf.byteLength)); h.set('x-tam', String(buf.byteLength)); // o corpo já vem decodificado
  await (await caches.open(nome)).put(chave, new Response(buf, { status: 200, headers: h }));
  if (nome === T) { await lruTocar(chave, buf.byteLength); await lruExpurgar(); }
  return true;
}

// de que commit é cada cliente (página ou worker): pela navegação (window.BASEL_V no HTML) e pelo ?v= do worker.
// obsoleto: uma página de um deploy mais novo passou por aqui; até o service worker novo assumir, dados só da rede
const versaoDe = new Map();
let obsoleto = false;
async function versaoCliente(id) {
  if (!id) return null;
  if (versaoDe.has(id)) return versaoDe.get(id);
  const c = await self.clients.get(id).catch(() => null);
  const v = c ? new URL(c.url).searchParams.get('v') : null; // um worker carrega a versão na própria URL
  if (v) versaoDe.set(id, v);
  return v;
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(Promise.all([
    // a página e o index por cima do cache HTTP (max-age=600 no Pages: senão uma visita de minutos antes do deploy enche o
    // cache novo de velhos); os scripts levam ?v=<commit> na URL, e o cache HTTP serve (a página acabou de baixá-los)
    caches.open(V).then((c) => Promise.all(CODIGO.map((u) => c.add(new Request(u, { cache: u.includes('?v=') || u.includes('/js/') ? 'default' : 'reload' })).catch(() => {})))),
    // dados da abertura: do cache HTTP quando servem (a primeira visita acabou de baixá-los), conferidos pelo hash
    caches.open(D).then(async (c) => {
      const um = async (rel) => {
        if (await c.match(chaveDado(rel))) return; // já está, com o mesmo conteúdo
        for (const modo of ['default', 'reload']) {
          const r = await fetch(rel, { cache: modo }).catch(() => null);
          if (r && r.ok && !html(r) && (await guardarConferido(rel, r))) return;
        }
      };
      const fila = [...ABERTURA];
      await Promise.all([0, 1, 2, 3].map(async () => { while (fila.length) await um(fila.shift()); }));
    }).catch(() => {}),
  ]));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== V && k !== D && k !== T) await caches.delete(k);
    // dados: fica só a versão atual de cada arquivo
    const validas = new Set(Object.keys(HASH).map(chaveDado));
    for (const nome of [D, T]) {
      const c = await caches.open(nome);
      for (const req of await c.keys()) {
        const u = new URL(req.url), k = u.pathname + u.search;
        if (u.pathname.endsWith(LRU_CHAVE) || validas.has(k)) continue;
        await c.delete(req);
        if (nome === T) (await lruDe()).delete(k);
      }
    }
    await lruDe(); await lruGravar();
    await self.clients.claim();
    // as páginas abertas de outro deploy ficam sabendo (recarregam quando saem de vista; script/build.js, REGISTRO)
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ tipo: 'versao', v: VERSAO });
  })());
});

// depois da abertura, a página manda a lista do que baixou (os blocos iniciais vêm dos workers, fora do controle na
// primeira visita): o que é dado deste deploy e ainda não está no cache é guardado, do cache HTTP. A segunda visita
// abre sem rede
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.tipo !== 'guardar' || !Array.isArray(d.urls)) return;
  if (d.v && d.v !== VERSAO) return; // página de outro deploy
  e.waitUntil((async () => {
    const fila = [...new Set(d.urls.map((u) => { try { return new URL(u, self.registration.scope).pathname.slice(base().length); } catch { return ''; } }))].filter((rel) => HASH[rel]);
    const um = async (rel) => {
      const c = await caches.open(cacheDe(rel));
      if (await c.match(chaveDado(rel))) return;
      const r = await fetch(rel).catch(() => null);
      if (r && r.ok && !html(r)) await guardarConferido(rel, r).catch(() => {});
    };
    await Promise.all([0, 1, 2, 3].map(async () => { while (fila.length) await um(fila.shift()); }));
  })());
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // data.bs.ch (temperatura do Reno) segue o cache HTTP dela
  if (e.request.mode === 'navigate') { e.respondWith(pagina(e)); return; }
  const rel = url.pathname.slice(base().length);
  // o worker de carga diz o commit na URL: a versão do cliente que ele vai ser
  if (rel === 'carga.worker.js' && e.resultingClientId && url.searchParams.get('v')) versaoDe.set(e.resultingClientId, url.searchParams.get('v'));
  if (HASH[rel] && !url.search) { e.respondWith(dado(e, rel)); return; }
  // código e o resto: cache primeiro dentro de um deploy
  e.respondWith(caches.match(e.request, { cacheName: V }).then((hit) => hit || rede(new Request(e.request, { cache: 'no-cache' }))
    .then((res) => { if (res.ok && res.type !== 'opaque' && !(html(res) && e.request.destination === 'script')) e.waitUntil(caches.open(V).then((c) => c.put(e.request, res.clone())).catch(() => {})); return res; })
    .catch(() => fetch(e.request, { cache: 'force-cache' }))));
});

// página: rede primeiro, para o deploy aparecer na hora; sem resposta em 6 s (rede ruim) ou sem rede, a cópia guardada.
// O HTML (~8 kB com gzip) é lido inteiro antes de responder: o commit dele precisa estar conhecido antes dos preloads
// do <head> chegarem aqui
async function pagina(e) {
  const guardada = await caches.match(e.request, { cacheName: V }).then((h) => h || caches.match('./index.html', { cacheName: V }));
  const daRede = fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' }).then(async (res) => {
    if (!res.ok) return guardada && res.type !== 'opaqueredirect' ? guardada : res;
    const txt = await res.text(), v = txt.match(/BASEL_V=["']([0-9a-z]+)["']/)?.[1];
    if (v && e.resultingClientId) versaoDe.set(e.resultingClientId, v);
    if (v && v !== VERSAO) { obsoleto = true; self.registration.update().catch(() => {}); } // um deploy novo: este service worker é velho
    const h = new Headers(res.headers); h.delete('content-encoding'); h.delete('content-length');
    const nova = new Response(txt, { status: res.status, statusText: res.statusText, headers: h });
    e.waitUntil(caches.open(V).then((c) => c.put(e.request, nova.clone())).catch(() => {}));
    return nova;
  });
  if (!guardada) return daRede.catch(() => Response.error());
  return Promise.race([daRede.catch(() => guardada), espera(6000).then(() => guardada)]);
}

// dado conhecido: cache pelo conteúdo (vale entre deploys); da rede, conferido antes de guardar
async function dado(e, rel) {
  const v = await versaoCliente(e.clientId);
  if (obsoleto || (v && v !== VERSAO)) { self.registration.update().catch(() => {}); return rede(new Request(e.request, { cache: 'no-cache' })); } // outro deploy: sem cache
  const nome = cacheDe(rel), chave = chaveDado(rel);
  const hit = await (await caches.open(nome)).match(chave);
  if (hit) { if (nome === T) e.waitUntil(lruTocar(chave).then(lruGravar)); return hit; }
  const res = await rede(new Request(e.request, { cache: 'no-cache' }));
  if (res.ok && !html(res)) e.waitUntil(guardarConferido(rel, res.clone()).catch(() => {}));
  return res;
}
