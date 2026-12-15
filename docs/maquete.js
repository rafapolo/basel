// Maquete na página da cidade (2026-12-15, pedido: mapa.html na mesma página): o botão Model troca a cidade fotográfica
// pela maquete de cores chapadas por ano de construção, andares ou uso, com legenda que isola uma classe, na mesma câmera
// e sem baixar nada de novo. Uma segunda cena (cenaM) com gêmeos das malhas da cidade: a mesma geometria (na GPU uma
// vez só) com materiais de maquete. Os gêmeos seguem a cidade: entram quando um bloco ou um quadrado do cantão chega,
// saem quando ele é solto e copiam a visibilidade (a troca de caixa por malha fina perto da câmera). Tudo o que não tem
// gêmeo (gente, bondes, árvores, fachadas, céu, nuvens) fica de fora. cidade.js chama render() no lugar de ceu.render().
import { criarAtributos } from './atributos.js';

const C = window.cidade;
const { THREE, cena, camera, renderer, controls } = C;
const $ = (id) => document.getElementById(id);
const t = (...a) => window.t(...a);
const P = C.predios, REC = C.recorte;
const { ATRIB } = criarAtributos();
const FUNDO = new THREE.Color('#f1efea'), COR_CHAO = new THREE.Color('#e6e2d8'), COR_AGUA = new THREE.Color('#86b4d3'), COR_RUA = new THREE.Color('#fbfaf6');
const CINZA_ISOLADO = new THREE.Color('#e4e1da');

// ---------- cena da maquete: luz de maquete (mapa.js), sol de sudoeste com sombra que segue o alvo ----------
const cenaM = new THREE.Scene();
cenaM.background = FUNDO;
cenaM.fog = new THREE.Fog(FUNDO, 6000, 14000);
const hemi = new THREE.HemisphereLight(0xffffff, 0xb8b2a6, 1.75);
const sol = new THREE.DirectionalLight(0xfffaf0, 2.1);
sol.castShadow = true; sol.shadow.mapSize.set(2048, 2048); sol.shadow.bias = -0.0004; sol.shadow.normalBias = 0.6;
cenaM.add(hemi, sol, sol.target);
const DIR_SOL = new THREE.Vector3(-0.55, 1.15, 0.62).normalize(); // de sudoeste (−x = oeste, +z = sul), alto

// ---------- cor de cada prédio numa textura (um texel por prédio): trocar o atributo ou isolar uma classe só a repinta ----------
const TW = 2048;
const UM = { uCores: { value: null }, uTW: { value: new THREE.Vector2(1, 1) }, uSel: C.U.uSel, uSem: { value: new THREE.Color(ATRIB.ano.classes.at(-1).cor) } };
let tex = null, nTex = 0, atual = ATRIB[new URLSearchParams(location.search).get('cor')] ? new URLSearchParams(location.search).get('cor') : 'ano', isolada = -1;
const matsMarco = new Map(); // cor → material dos marcos (modelos à parte, um prédio por malha)
function indexar() { // classe de cada prédio em cada atributo (de novo quando o cantão chega)
  for (const a of Object.values(ATRIB)) {
    a.idx = Uint8Array.from(P, (p) => a.classe(p));
    a.n = new Uint32Array(a.classes.length);
    for (const i of a.idx) a.n[i]++;
    for (const c of a.classes) c.rgb ??= new THREE.Color(c.cor);
  }
}
function garantirTex() {
  if (tex && nTex === P.length) return false;
  nTex = P.length;
  const h = Math.ceil(nTex / TW);
  tex?.dispose();
  tex = new THREE.DataTexture(new Uint8Array(TW * h * 4), TW, h);
  tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = tex.minFilter = THREE.NearestFilter;
  UM.uCores.value = tex; UM.uTW.value.set(TW, h);
  indexar();
  return true;
}
const corDe = (i) => { const a = ATRIB[atual], k = a.idx[i] ?? a.classes.length - 1; return isolada >= 0 && k !== isolada ? CINZA_ISOLADO : a.classes[k].rgb; };
function pintar() {
  garantirTex();
  const d = tex.image.data, s = new THREE.Color();
  for (let i = 0; i < P.length; i++) { // o texel é sRGB (tex.colorSpace): os bytes da cor como escrita no CSS
    s.copy(corDe(i)).convertLinearToSRGB();
    d[i * 4] = Math.round(s.r * 255); d[i * 4 + 1] = Math.round(s.g * 255); d[i * 4 + 2] = Math.round(s.b * 255); d[i * 4 + 3] = 255;
  }
  tex.needsUpdate = true;
  for (const g of gemeos.values()) if (g.userData.tipo === 'marco') g.material = matMarco(g.userData.pid);
}
function matMarco(pid) {
  const c = pid >= 0 && pid < P.length ? corDe(pid) : UM.uSem.value, k = c.getHexString();
  if (!matsMarco.has(k)) matsMarco.set(k, new THREE.MeshLambertMaterial({ color: c.clone(), flatShading: true }));
  return matsMarco.get(k);
}

// prédios: a cor vem da textura pelo id (pid nas malhas finas, pidM nas caixas); pid −2 é o LOD2 trocado por um marco
function matPredio(attr) {
  const m = new THREE.MeshLambertMaterial({ flatShading: true });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, UM);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float ${attr}; uniform sampler2D uCores; uniform vec2 uTW; uniform float uSel; uniform vec3 uSem; varying vec3 vCorP;`)
      .replace('#include <begin_vertex>', `vec3 transformed = ${attr} < -1.5 ? vec3(0.0, -1e5, 0.0) : vec3(position);
  if (${attr} < -0.5) vCorP = uSem;
  else vCorP = texture2D(uCores, (vec2(mod(${attr}, uTW.x), floor(${attr} / uTW.x)) + 0.5) / uTW).rgb;
  if (abs(${attr} - uSel) < 0.5) vCorP = mix(vCorP, vec3(0.012, 0.010, 0.008), 0.72);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCorP;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = vCorP;');
  };
  m.customProgramCacheKey = () => `maquete-${attr}`;
  return m;
}
const MAT = { pid: matPredio('pid'), pidM: matPredio('pidM'), neutro: new THREE.MeshLambertMaterial({ color: UM.uSem.value, flatShading: true }) };

// chão: papel, água abaixo do nível do Reno, ruas da máscara de mapa.js (ruas_a.webp sobre o recorte) em branco
const ruas = new THREE.TextureLoader().load('data/ruas_a.webp');
ruas.flipY = false; ruas.colorSpace = THREE.NoColorSpace; ruas.anisotropy = 8;
const UC = { uRuas: { value: ruas }, uRet: { value: new THREE.Vector4(REC.x0, REC.z0, 1 / (REC.x1 - REC.x0), 1 / (REC.z1 - REC.z0)) }, uRua: { value: COR_RUA }, uAgua: { value: COR_AGUA }, uNivel: { value: C.nivelReno } };
MAT.chao = new THREE.MeshLambertMaterial({ color: COR_CHAO });
MAT.chao.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, UC);
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPM;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPM = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vPM; uniform sampler2D uRuas; uniform vec4 uRet; uniform vec3 uRua; uniform vec3 uAgua; uniform float uNivel;')
    .replace('#include <color_fragment>', `#include <color_fragment>
  vec2 uvR = (vPM.xz - uRet.xy) * uRet.zw;
  if (vPM.y < uNivel - 0.3) diffuseColor.rgb = uAgua;
  else if (all(greaterThan(uvR, vec2(0.0))) && all(lessThan(uvR, vec2(1.0)))) {
    vec4 ra = texture2D(uRuas, uvR);
    diffuseColor.rgb = mix(diffuseColor.rgb, uRua, clamp((ra.r + ra.g + ra.b) * 1.4, 0.0, 1.0));
  }`);
};
MAT.chao.customProgramCacheKey = () => 'maquete-chao';
MAT.fundo = new THREE.MeshLambertMaterial({ color: COR_CHAO });
MAT.agua = new THREE.MeshLambertMaterial({ color: COR_AGUA, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });

// ---------- gêmeos: o que da cidade entra na maquete, e com que material ----------
const CHAOS = new Set(['relevo', 'cantão (relevo fino)', 'cantão (chão)']), AGUAS = new Set(['rio', 'Reno (entorno)']);
const dentroDosMarcos = (o) => { for (let p = o.parent; p; p = p.parent) if (p === C.MARC.grupo) return true; return false; };
function tipo(o) {
  if (!o.isMesh || o.isInstancedMesh || !o.geometry?.attributes.position) return null;
  const n = o.name, a = o.geometry.attributes;
  if (a.pid && n.startsWith('prédios')) return 'pid';
  if (a.pidM) return 'pidM';
  if (n.startsWith('cantão (prédios')) return 'neutro';
  if (CHAOS.has(n)) return 'chao';
  if (n === 'fundo') return 'fundo'; // o chão de longe fica abaixo do nível do Reno: papel liso, sem a regra da água
  if (AGUAS.has(n)) return 'agua';
  if (o.userData.pid >= 0 && dentroDosMarcos(o)) return 'marco';
  return null;
}
const gemeos = new Map(); // malha da cidade → gêmeo
let sombraSuja = true;
function soltar(o) { const g = gemeos.get(o); if (!g) return; cenaM.remove(g); gemeos.delete(o); sombraSuja = true; }
function varrer() {
  if (garantirTex()) pintar();
  cena.updateMatrixWorld();
  const vistos = new Set();
  cena.traverse((o) => {
    const tp = tipo(o); if (!tp) return;
    vistos.add(o);
    let g = gemeos.get(o);
    if (!g) {
      g = new THREE.Mesh(o.geometry, tp === 'marco' ? matMarco(o.userData.pid) : MAT[tp]);
      g.userData = { tipo: tp, pid: o.userData.pid };
      g.matrixAutoUpdate = false; g.frustumCulled = o.frustumCulled; g.renderOrder = o.renderOrder;
      g.castShadow = tp !== 'chao' && tp !== 'agua' && tp !== 'fundo'; g.receiveShadow = true;
      // a cidade solta a geometria quando o bloco sai (e os arrays já foram soltos depois de subir): o gêmeo sai antes de
      // ser desenhado de novo, senão a geometria voltaria à GPU sem dados
      o.geometry.addEventListener('dispose', () => soltar(o));
      cenaM.add(g); gemeos.set(o, g); sombraSuja = true;
    }
    g.matrix.copy(o.matrixWorld); g.matrixWorldNeedsUpdate = true;
  });
  for (const o of [...gemeos.keys()]) if (!vistos.has(o)) soltar(o);
}
const visivel = (o) => { for (; o; o = o.parent) { if (!o.visible) return false; if (o === cena) return true; } return false; };

// ---------- desenho: MSAA num alvo próprio quando a tela não tem (o modo completo deixa o antisserrilhado ao composer) ----------
const msaa = !renderer.getContextAttributes().antialias;
let alvoRT = null, cenaQ = null, camQ = null, quad = null;
if (msaa) {
  quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { tMaq: { value: null } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D tMaq; varying vec2 vUv; void main() { gl_FragColor = texture2D(tMaq, vUv);\n#include <colorspace_fragment>\n}',
  }));
  quad.frustumCulled = false; cenaQ = new THREE.Scene(); cenaQ.add(quad); camQ = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
}
const tam = new THREE.Vector2(), alvoSol = new THREE.Vector3(1e9, 0, 0);
let ativo = false, tVarre = -1e9, distSol = 1;
function render() {
  if (window.tour?.ativo() || window.jogo?.ativo()) { ligar(false); C.ceu.render(); return; } // o tour e a e-bike são da cidade viva
  const agora = performance.now();
  if (agora - tVarre > 1000) { tVarre = agora; varrer(); }
  for (const [o, g] of gemeos) { const v = visivel(o); if (g.visible !== v) { g.visible = v; sombraSuja = true; } }
  // sombra: a caixa da luz segue o alvo e cresce com a distância; é refeita só quando o alvo anda ou algo entra ou sai
  const alvo = controls.target, d = camera.position.distanceTo(alvo);
  if (sombraSuja || alvo.distanceTo(alvoSol) > d * 0.15 || Math.abs(d - distSol) / distSol > 0.25) {
    sombraSuja = false; alvoSol.copy(alvo); distSol = d;
    const r = Math.min(3000, Math.max(250, d * 0.9)), sc = sol.shadow.camera;
    sol.target.position.copy(alvo); sol.target.updateMatrixWorld();
    sol.position.copy(alvo).addScaledVector(DIR_SOL, r + 2000);
    Object.assign(sc, { left: -r, right: r, top: r, bottom: -r, near: 10, far: 2 * r + 4000 }); sc.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
  }
  cenaM.fog.near = 2500 + 1.5 * d; cenaM.fog.far = cenaM.fog.near + 9000 + 2 * d;
  const tm = renderer.toneMapping, ex = renderer.toneMappingExposure;
  renderer.toneMapping = THREE.NoToneMapping; renderer.toneMappingExposure = 1; // as cores da legenda, sem o AgX da cidade
  try {
    if (msaa) {
      renderer.getDrawingBufferSize(tam);
      if (!alvoRT || alvoRT.width !== tam.x || alvoRT.height !== tam.y) { alvoRT?.dispose(); alvoRT = new THREE.WebGLRenderTarget(tam.x, tam.y, { samples: 4, type: THREE.HalfFloatType }); }
      renderer.setRenderTarget(alvoRT); renderer.render(cenaM, camera);
      renderer.setRenderTarget(null); quad.material.uniforms.tMaq.value = alvoRT.texture; renderer.render(cenaQ, camQ);
    } else { renderer.setRenderTarget(null); renderer.render(cenaM, camera); }
  } finally { renderer.toneMapping = tm; renderer.toneMappingExposure = ex; }
}

// ---------- legenda (a de mapa.html): atributo, régua com as proporções, classes que isolam ----------
const fmt = (n) => n.toLocaleString(document.documentElement.lang || 'en');
const estilo = document.createElement('style');
estilo.textContent = `
#maq { position: fixed; left: 16px; bottom: 16px; z-index: 10; width: 300px; max-height: calc(100vh - 120px); overflow: auto; background: rgba(239,230,210,.94); border: 1px solid var(--linha); border-radius: 8px; padding: 12px 14px; backdrop-filter: blur(4px); scrollbar-width: thin; }
#maq header { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 10px; }
#maq h2 { margin: 0; font: 400 24px/1 'IM Fell English', Georgia, serif; }
#maq-fechar { border: 1px solid var(--linha); background: none; border-radius: 999px; padding: 4px 10px; font: 600 12px Inter, sans-serif; cursor: pointer; color: var(--tinta); }
#maq .seg { display: grid; grid-template-columns: repeat(3, 1fr); border: 1px solid var(--linha); border-radius: 8px; overflow: hidden; margin-bottom: 10px; }
#maq .seg button { border: 0; background: none; padding: 7px 4px; font: 600 13px Inter, sans-serif; cursor: pointer; color: var(--suave); }
#maq .seg button + button { border-left: 1px solid var(--linha); }
#maq .seg button[aria-pressed="true"] { background: var(--tinta); color: var(--papel); }
#maq-regua { display: flex; height: 10px; border-radius: 3px; overflow: hidden; margin: 0 0 8px; }
#maq-regua i { display: block; height: 100%; }
#maq-classes { list-style: none; margin: 0; padding: 0; }
#maq .classe { display: grid; grid-template-columns: 14px 1fr auto; align-items: center; gap: 9px; width: 100%; border: 0; background: none; padding: 4px 6px; margin: 0 -6px; border-radius: 5px; cursor: pointer; text-align: left; font: 13px/1.25 Inter, sans-serif; color: var(--tinta); }
#maq .classe:hover { background: rgba(29,24,18,.05); }
#maq .classe .cor { width: 14px; height: 14px; border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.12); }
#maq .classe small { display: block; font-size: 11px; color: var(--suave); }
#maq .classe .n { font-variant-numeric: tabular-nums; font-size: 12px; color: var(--suave); }
#maq-classes.isolado .classe:not([aria-pressed="true"]) { opacity: .4; }
#maq .nota { margin: 8px 0 0; font-size: 11px; color: var(--suave); }
body.maquete #creditos { display: none; }
#mapa-abrir[aria-pressed="true"] { background: var(--tinta) !important; color: var(--papel) !important; }
@media (max-width: 640px) {
  #maq { left: 8px; right: 8px; bottom: 8px; width: auto; max-height: 44vh; padding: 10px 12px; }
  #maq-classes { columns: 2; column-gap: 10px; } #maq .classe { margin: 0; padding: 6px 4px; min-height: 36px; font-size: 12px; } #maq .classe small { display: none; }
  #maq .nota { display: none; } body.maquete #painel { display: none; }
}`;
document.head.append(estilo);
const painel = document.createElement('aside');
painel.id = 'maq'; painel.hidden = true;
painel.innerHTML = `<header><h2></h2><button id="maq-fechar" type="button"></button></header>
<div class="seg" role="group" id="maq-attr"><button type="button" data-attr="ano"></button><button type="button" data-attr="andares"></button><button type="button" data-attr="uso"></button></div>
<div id="maq-regua" aria-hidden="true"></div><ul id="maq-classes"></ul><p class="nota"></p>`;
document.body.append(painel);
function textos() {
  painel.setAttribute('aria-label', t('Legenda da maquete', 'Model legend', 'Legende des Modells'));
  painel.querySelector('h2').textContent = t('Maquete', 'Model', 'Modell');
  $('maq-fechar').textContent = t('✕ cidade', '✕ city', '✕ Stadt');
  const [a, b, c] = painel.querySelectorAll('#maq-attr button');
  a.textContent = t('ano', 'year', 'Baujahr'); b.textContent = t('andares', 'floors', 'Geschosse'); c.textContent = t('uso', 'use', 'Nutzung');
  painel.querySelector('.nota').textContent = t('Clique numa classe para isolá-la; num prédio para a ficha.', 'Click a class to isolate it; click a building for its record.', 'Klasse anklicken, um sie hervorzuheben; Gebäude anklicken für Details.');
}
function legenda() {
  const a = ATRIB[atual];
  painel.querySelectorAll('#maq-attr button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.attr === atual));
  $('maq-regua').innerHTML = a.classes.map((c, i) => `<i style="background:${c.cor};flex:${a.n[i]} 0 0" title="${c.rot}: ${fmt(a.n[i])}"></i>`).join('');
  const ul = $('maq-classes');
  ul.classList.toggle('isolado', isolada >= 0);
  ul.innerHTML = a.classes.map((c, i) => (a.n[i] ? `<li><button type="button" class="classe" data-i="${i}" aria-pressed="${i === isolada}"><span class="cor" style="background:${c.cor}"></span><span>${c.rot}${c.sub ? `<small>${c.sub}</small>` : ''}</span><span class="n">${fmt(a.n[i])}</span></button></li>` : '')).join('');
}
$('maq-classes').addEventListener('click', (e) => {
  const b = e.target.closest('.classe'); if (!b) return;
  const i = +b.dataset.i; isolada = isolada === i ? -1 : i; legenda(); pintar();
});
$('maq-attr').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-attr]'); if (!b || b.dataset.attr === atual) return;
  atual = b.dataset.attr; isolada = -1; legenda(); pintar(); escreverURL();
});
$('maq-fechar').addEventListener('click', () => ligar(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && ativo && !e.target.closest?.('input, textarea')) ligar(false); });

function escreverURL() {
  const u = new URLSearchParams(location.search);
  if (ativo) u.set('maquete', '1'); else u.delete('maquete');
  if (ativo && atual !== 'ano') u.set('cor', atual); else u.delete('cor');
  history.replaceState(null, '', location.pathname + (u.size ? `?${u}` : '') + location.hash);
}

// liga (true), desliga (false) ou alterna (sem argumento)
export function ligar(on = !ativo) {
  if (on === ativo) return;
  ativo = on;
  if (on) { garantirTex(); varrer(); tVarre = performance.now(); pintar(); textos(); legenda(); }
  else renderer.shadowMap.needsUpdate = true; // a sombra da cidade volta a ser a dela
  painel.hidden = !on;
  document.body.classList.toggle('maquete', on);
  $('mapa-abrir').setAttribute('aria-pressed', String(on));
  escreverURL();
}
export const ativa = () => ativo;
window.maquete = { ligar, ativa, render, gemeos: () => gemeos.size };
