#!/usr/bin/env bun
// Build do site (mesmo fluxo do ../cantography): docs/ → dist/, publicado pelo GitHub Actions (.github/workflows/deploy.yml).
//  - three.js e os addons empacotados com o código (Bun.build, só o que a cidade usa), sem o jsDelivr: um bloqueador
//    ou uma queda do CDN derrubava a página inteira; os import() dinâmicos viram pedaços à parte, carregados sob demanda
//  - terser por cima do minificador do Bun (comprime um pouco mais), index.html minificado
//  - sw.js com o cache batizado pelo commit; os scripts da página levam ?v=<commit>
// Em desenvolvimento docs/ continua servindo sozinho: o importmap aponta para docs/vendor/three, um link para node_modules/three
// criado pelo `bun run dev` (fora do git), sem CDN. As fontes moram em docs/fontes (sem Google Fonts).
import { minify } from 'html-minifier-terser';
import { minify as terser } from 'terser';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'fs';
import { join, relative } from 'path';
import { createHash } from 'crypto';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'docs');
const DIST = join(ROOT, 'dist');
rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
const sha = (process.env.GITHUB_SHA || Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: ROOT }).stdout.toString().trim() || 'dev').slice(0, 8);

// ── 1. módulos: cidade.js e mapa.js (a maquete) e tudo o que importam, three incluído (pedaços em comum, splitting) ─
const PAGINAS = [['index.html', 'cidade.js'], ['mapa.html', 'mapa.js']]; // página → módulo de entrada
// carga.worker.js: o worker de carga (carga.js), um módulo à parte, pedido com ?v=<commit> como os scripts da página
const WORKERS = ['carga.worker.js'];
const r = await Bun.build({
  entrypoints: [...PAGINAS.map(([, m]) => join(SRC, m)), ...WORKERS.map((w) => join(SRC, w))],
  outdir: DIST, root: SRC, target: 'browser', format: 'esm', splitting: true, minify: true,
  naming: { entry: '[name].[ext]', chunk: 'js/[name]-[hash].[ext]' },
  define: { 'process.env.NODE_ENV': '"production"' },
});
if (!r.success) throw new AggregateError(r.logs, 'bundle falhou');
const terse = async (arq, opts) => { const t = await terser(readFileSync(arq, 'utf-8'), opts); writeFileSync(arq, t.code); };
for (const o of r.outputs) if (o.path.endsWith('.js')) await terse(o.path, { module: true, compress: { passes: 2 }, mangle: true, format: { comments: false } });

// ── 2. scripts clássicos da página ───────────────────────────────────────────────────────────────────────────────
const CLASSICOS = ['i18n.js', 'som.js', 'ambiente-som.js'];
for (const f of CLASSICOS) {
  const t = await terser(readFileSync(join(SRC, f), 'utf-8'), { compress: { passes: 2 }, mangle: true, format: { comments: false } });
  writeFileSync(join(DIST, f), t.code);
}

// ── 3. dados, e cópias .gz das malhas com zopfli quando o `uv` existe (o CI instala) ─────────────────────────────
cpSync(join(SRC, 'data'), join(DIST, 'data'), { recursive: true });
cpSync(join(SRC, 'fontes'), join(DIST, 'fontes'), { recursive: true }); // IM Fell English e Inter servidas daqui
for (const f of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', 'og.jpg']) cpSync(join(SRC, f), join(DIST, f)); // ícones e a imagem de compartilhamento
const MALHAS = ['data/predios.v2.bin', 'data/terreno.v2.bin'];
// prédios por bloco de 300 m (script/predios_blocos.py): a cidade baixa só os de perto; também vão com .gz (zopfli)
const BLOCOS = readdirSync(join(DIST, 'data/predios')).filter((f) => f.endsWith('.bin')).map((f) => `data/predios/${f}`);
// relevo do cantão por quadrado de 1 km (script/terreno_cantao.py), também com .gz
if (statSync(join(DIST, 'data/cantao'), { throwIfNoEntry: false })) BLOCOS.push(...readdirSync(join(DIST, 'data/cantao')).filter((f) => /^t_.*\.bin$/.test(f)).map((f) => `data/cantao/${f}`));
const z = Bun.spawnSync(['uv', 'run', '--quiet', '--with', 'zopfli', 'python', join(ROOT, 'script/comprime_malhas.py'), ...MALHAS.map((m) => join(DIST, m)), ...BLOCOS.map((m) => join(DIST, m))], { cwd: ROOT });
const comGz = z.exitCode === 0;
console.log(comGz ? z.stdout.toString().trim() : 'zopfli: sem uv, as malhas vão sem .gz');
// hash do conteúdo de cada arquivo de dados: chave do cache de dados do service worker
const HASH = {};
for (const f of readdirSync(join(DIST, 'data'), { recursive: true })) {
  const abs = join(DIST, 'data', String(f));
  if (statSync(abs).isDirectory()) continue;
  HASH[relative(DIST, abs)] = createHash('sha256').update(readFileSync(abs)).digest('hex').slice(0, 10);
}

// ── 4. páginas (index.html e mapa.html): sem importmap, scripts sob o commit, preload do que a abertura pede, service worker
// pedaços importados estaticamente por um módulo de entrada (o three entre eles): o navegador os pede já, sem esperar o parse
const estaticosDe = (m) => [...new Set([...readFileSync(join(DIST, m), 'utf-8').matchAll(/(?:^|[;}\s])import\s*(?:[^'"()]*?from\s*)?["'](\.\/js\/[^"']+)["']/g)].map((x) => x[1]))];
const ABERTURAS = {
  // a cidade não baixa mais predios.v2.bin (só os blocos de perto, escolhidos pela câmera): no preload, o índice dos blocos
  'index.html': ['data/predios.json', 'data/ruas.json', 'data/relevo.bin', 'data/entorno.json', 'data/predios/blocos.json', 'data/caixas.bin', comGz ? 'data/terreno.v2.bin.gz' : 'data/terreno.v2.bin'],
  'mapa.html': ['data/predios.json', 'data/ruas.json', 'data/reno.json', ...MALHAS.map((m) => (comGz ? m + '.gz' : m))],
};
const ABERTURA = ABERTURAS['index.html']; // o service worker pré-carrega os da cidade (os da maquete são quase os mesmos)
const estaticos = [];
// registro do service worker (sw.js). Depois da abertura, a página manda a ele a lista do que baixou, ela e os workers de
// carga (window.cargaBaixados, carga.js): o que for dado deste deploy entra no cache, e a segunda visita abre sem rede
// (de novo 45 s depois: os ladrilhos da ortofoto seguem chegando depois da abertura).
// Se um service worker de outro deploy assumir a página, ela recarrega na próxima vez que sair de vista (sem misturar
// código de um commit com dados de outro)
// (o buffer do Resource Timing cresce de 250 para 3000 entradas: com os ladrilhos da ortofoto e os blocos, as 250 de
// fábrica acabavam antes do cantão, e o cantao.bin ficava fora do cache)
const REGISTRO = `if('serviceWorker'in navigator){performance.setResourceTimingBufferSize&&performance.setResourceTimingBufferSize(3000);
  navigator.serviceWorker.addEventListener('message',(e)=>{const d=e.data||{};if(d.tipo==='versao'&&d.v&&d.v!==window.BASEL_V&&!window.baselVelha){window.baselVelha=1;document.addEventListener('visibilitychange',()=>{if(document.hidden)location.reload()})}});
  addEventListener('load',()=>navigator.serviceWorker.register('sw.js').then(()=>{
    const manda=()=>navigator.serviceWorker.ready.then((s)=>s.active&&s.active.postMessage({tipo:'guardar',v:window.BASEL_V,urls:[...performance.getEntriesByType('resource').map((x)=>x.name),...(window.cargaBaixados||[])].filter((u)=>u.includes('/data/'))}));
    const espera=(n)=>{const c=document.getElementById('carregando');if(!c||c.classList.contains('fora')||n>90){setTimeout(manda,4000);setTimeout(manda,45000)}else setTimeout(()=>espera(n+1),2000)};espera(0);
  }).catch(()=>{}))}`;
for (const [pagina, modulo] of PAGINAS) {
  let html = readFileSync(join(SRC, pagina), 'utf-8');
  const antes = html;
  html = html.replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '');
  if (html === antes) throw new Error(`${pagina}: importmap não encontrado`);
  for (const f of [...CLASSICOS, modulo]) {
    const a = html;
    html = html.replace(`src="${f}"`, `src="${f}?v=${sha}"`);
    if (html === a && (pagina === 'index.html' || f === modulo || f === 'i18n.js')) throw new Error(`${pagina}: <script src="${f}"> não encontrado`); // a maquete não usa os de som
  }
  const est = estaticosDe(modulo);
  if (pagina === 'index.html') for (const u of [...est, ...WORKERS.flatMap(estaticosDe)]) if (!estaticos.includes(u)) estaticos.push(u); // precache: só o que a cidade abre
  const pre = [
    ...est.map((u) => `<link rel="modulepreload" href="${u}">`),
    ...ABERTURAS[pagina].map((u) => `<link rel="preload" href="${u}" as="fetch" crossorigin>`),
  ].join('');
  // BASEL_V: o commit, para o worker de carga sair do mesmo deploy e o service worker saber de que deploy é a página
  html = html.replace('</head>', `${pre}<script>window.BASEL_V='${sha}'${comGz ? ';window.BASEL_GZ=1' : ''}</script></head>`);
  html = html.replace('</body>', `<script>${REGISTRO}</script>\n</body>`);
  const min = await minify(html, {
    collapseWhitespace: true, removeComments: true, removeRedundantAttributes: true, removeScriptTypeAttributes: true,
    removeStyleLinkTypeAttributes: true, useShortDoctype: true, minifyCSS: true, minifyJS: true, sortAttributes: true,
  });
  writeFileSync(join(DIST, pagina), min);
  console.log(`${pagina.padEnd(11)} preload ${est.length} módulos, ${ABERTURAS[pagina].length} arquivos de dados`);
}

// ── 5. service worker: código no cache do commit, dados no cache pelo conteúdo ───────────────────────────────────
// só o que a abertura da cidade usa (a maquete, mapa.html, entra no cache quando é aberta)
const CODIGO = ['./', './index.html', ...[...CLASSICOS, 'cidade.js', ...WORKERS].map((f) => `./${f}?v=${sha}`), ...estaticos];
let sw = readFileSync(join(ROOT, 'script/sw.js'), 'utf-8')
  .replace("const V = 'basel-dev';", `const V = 'basel-${sha}';`)
  .replace('const HASH = {};', `const HASH = ${JSON.stringify(HASH)};`)
  .replace('const ABERTURA = [];', `const ABERTURA = ${JSON.stringify(ABERTURA)};`)
  .replace("const CODIGO = ['./', './index.html'];", `const CODIGO = ${JSON.stringify(CODIGO)};`);
if (!sw.includes(`basel-${sha}`) || sw.includes('const HASH = {};')) throw new Error('sw.js: marcadores não encontrados');
writeFileSync(join(DIST, 'sw.js'), (await terser(sw, { toplevel: true, compress: { passes: 2 }, mangle: true, format: { comments: false } })).code);

// ── 6. tamanhos ──────────────────────────────────────────────────────────────────────────────────────────────────
const gz = (f) => Bun.gzipSync(readFileSync(f)).length;
const js = readdirSync(DIST, { recursive: true }).filter((f) => String(f).endsWith('.js')).map((f) => join(DIST, String(f)));
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(`index.html  ${kb(statSync(join(DIST, 'index.html')).size)} (${kb(gz(join(DIST, 'index.html')))} gzip)`);
console.log(`cidade.js   ${kb(statSync(join(DIST, 'cidade.js')).size)} (${kb(gz(join(DIST, 'cidade.js')))} gzip), com o three`);
console.log(`todo o JS   ${js.length} arquivos, ${kb(js.reduce((n, f) => n + gz(f), 0))} gzip`);
const du = (d) => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? du(join(d, e.name)) : statSync(join(d, e.name)).size), 0);
console.log(`dist/       ${(du(DIST) / 1048576).toFixed(1)} MB (cache basel-${sha})`);
