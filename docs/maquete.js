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
const ANO_FIM = 2026; // fim da linha do tempo: os sem registro aparecem só aqui
const UM = { uCores: { value: null }, uAnos: { value: null }, uAno: { value: ANO_FIM + 10 }, uTW: { value: new THREE.Vector2(1, 1) }, uSel: C.U.uSel, uSem: { value: new THREE.Color(ATRIB.ano.classes.at(-1).cor) } };
let tex = null, texAno = null, nTex = 0, BASE = new Float32Array(0), atual = ATRIB[new URLSearchParams(location.search).get('cor')] ? new URLSearchParams(location.search).get('cor') : 'ano', isolada = -1;
const matsMarco = new Map(); // cor → material dos marcos (modelos à parte, um prédio por malha)
function indexar() { // classe de cada prédio em cada atributo (de novo quando o cantão chega)
  for (const a of Object.values(ATRIB)) {
    a.idx = Uint8Array.from(P, (p) => a.classe(p));
    a.n = new Uint32Array(a.classes.length);
    for (const i of a.idx) a.n[i]++;
    for (const c of a.classes) c.rgb ??= new THREE.Color(c.cor);
  }
}
// a base de cada prédio (a cota de onde ele sobe na linha do tempo) vem das caixas, que trazem y0 por prédio: os ids por
// vértice da malha da cidade já foram soltos depois de subir para a GPU. Os dois arquivos já estão no cache da abertura
const baseCarregada = (async () => {
  const [a, b] = await Promise.all(['data/caixas.bin', 'data/cantao/caixas.bin'].map((u) => fetch(u).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)));
  const base = new Map();
  const le = (buf, cantao) => { if (!buf) return; const dv = new DataView(buf), n = dv.getUint32(0, true); let o = 4;
    for (let k = 0; k < n; k++) {
      const id = cantao ? dv.getUint16(o + 4, true) : dv.getUint16(o, true), y0 = dv.getInt16(cantao ? o : o + 2, true) / 16, np = dv.getUint16(o + 6, true);
      o += 8 + np * 4; if (!(base.get(id) <= y0)) base.set(id, y0);
    } };
  le(a, false); le(b, true);
  return base;
})();
let baseMapa = null;
baseCarregada.then((m) => { baseMapa = m; if (texAno) anos(); });
function anos() {
  const d = texAno.image.data;
  for (let i = 0; i < P.length; i++) { d[i * 4] = P[i].ano || 0; d[i * 4 + 1] = baseMapa?.get(i) ?? 0; }
  texAno.needsUpdate = true;
  ANOS_P = Float32Array.from(P, (p) => p.ano || ANO_FIM);
}
let ANOS_P = new Float32Array(0);
function garantirTex() {
  if (tex && nTex === P.length) return false;
  nTex = P.length;
  const h = Math.ceil(nTex / TW);
  tex?.dispose(); texAno?.dispose();
  tex = new THREE.DataTexture(new Uint8Array(TW * h * 4), TW, h);
  tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = tex.minFilter = THREE.NearestFilter;
  // ano e base de cada prédio (R: ano, 0 sem registro; G: cota da base), para a linha do tempo
  texAno = new THREE.DataTexture(new Float32Array(TW * h * 4), TW, h, THREE.RGBAFormat, THREE.FloatType);
  texAno.magFilter = texAno.minFilter = THREE.NearestFilter;
  UM.uCores.value = tex; UM.uAnos.value = texAno; UM.uTW.value.set(TW, h);
  indexar(); anos();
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
      .replace('#include <common>', `#include <common>\nattribute float ${attr}; uniform sampler2D uCores; uniform sampler2D uAnos; uniform float uAno; uniform vec2 uTW; uniform float uSel; uniform vec3 uSem; varying vec3 vCorP;`)
      .replace('#include <begin_vertex>', `vec3 transformed = ${attr} < -1.5 ? vec3(0.0, -1e5, 0.0) : vec3(position);
  if (${attr} < -0.5) vCorP = uSem;
  else {
    vec2 uvC = (vec2(mod(${attr}, uTW.x), floor(${attr} / uTW.x)) + 0.5) / uTW;
    vCorP = texture2D(uCores, uvC).rgb;
    // linha do tempo (a de mapa.js): o prédio nasce no ano dele e sobe da base em 4 anos, com um clarão quente
    vec4 anoB = texture2D(uAnos, uvC);
    float anoP = anoB.r > 0.5 ? anoB.r : ${ANO_FIM}.0;
    float cresce = clamp((uAno - anoP + 0.001) / 4.0, 0.0, 1.0);
    cresce = 1.0 - (1.0 - cresce) * (1.0 - cresce);
    transformed.y = mix(anoB.g, transformed.y, cresce);
    vCorP = mix(vec3(1.0, 0.93, 0.72), vCorP, 0.35 + 0.65 * cresce);
    if (uAno < anoP) transformed = vec3(0.0, -1e5, 0.0);
  }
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
  if (garantirTex()) { pintar(); contaT = 0; porAno(anoAtual, { slider: false }); legenda(); } // chegaram prédios (o cantão): a contagem refaz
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
// de noite (body.noite, o relógio da cidade) a maquete vira a de modo escuro do mapa.html: mesa preta, chão, ruas e água
// escuros, luz mais baixa (mapa.js, tema)
let escuro = null;
function tema(e) {
  escuro = e;
  FUNDO.set(e ? '#16171b' : '#f1efea'); cenaM.fog.color.copy(FUNDO);
  const k = e ? 0.17 : 1;
  MAT.chao.color.copy(COR_CHAO).multiplyScalar(k); MAT.fundo.color.copy(COR_CHAO).multiplyScalar(k);
  COR_RUA.set(e ? '#3a3d45' : '#fbfaf6'); COR_AGUA.set(e ? '#26415a' : '#86b4d3'); MAT.agua.color.copy(COR_AGUA);
  hemi.intensity = e ? 1.2 : 1.75; hemi.groundColor.set(e ? 0x2a2a30 : 0xb8b2a6);
  sol.intensity = e ? 1.4 : 2.1;
}
function render() {
  if (window.tour?.ativo() || window.jogo?.ativo()) { ligar(false); C.ceu.render(); return; } // o tour e a e-bike são da cidade viva
  const noite = document.body.classList.contains('noite');
  if (noite !== escuro) tema(noite);
  const agora = performance.now();
  if (agora - tVarre > 1000) { tVarre = agora; varrer(); }
  for (const [o, g] of gemeos) {
    let v = visivel(o);
    if (v && g.userData.tipo === 'marco' && anoAtual < ANO_FIM) v = (P[g.userData.pid]?.ano || ANO_FIM) <= anoAtual; // os marcos nascem no ano deles
    if (g.visible !== v) { g.visible = v; sombraSuja = true; }
  }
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
/* de noite o painel escurece como o do relógio (index.html, body.noite #painel) */
body.noite #maq { background: rgba(24,22,30,.86); color: #e8e1d0; border-color: rgba(232,225,208,.18); }
body.noite #maq .classe { color: #e8e1d0; } body.noite #maq .classe:hover { background: rgba(232,225,208,.07); }
body.noite #maq .classe small, body.noite #maq .classe .n, body.noite #maq .nota { color: #a99f8c; }
body.noite #maq .seg, body.noite #maq .seg button + button, body.noite #maq-fechar { border-color: rgba(232,225,208,.18); }
body.noite #maq .seg button { color: #a99f8c; } body.noite #maq-fechar { color: #e8e1d0; }
body.noite #maq .seg button[aria-pressed="true"] { background: var(--ouro); color: #1d1812; }
body.noite #maq .classe .cor { box-shadow: inset 0 0 0 1px rgba(255,255,255,.15); }
body.noite #mapa-abrir[aria-pressed="true"] { background: var(--ouro) !important; color: #1d1812 !important; }
#mapa-abrir[aria-pressed="true"] { background: var(--tinta) !important; color: var(--papel) !important; }
/* linha do tempo (a de mapa.html): os prédios aparecem no ano em que foram feitos; tocar ou arrastar */
#maq-tempo { position: fixed; left: 332px; right: 352px; bottom: 16px; z-index: 10; display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 12px; background: rgba(239,230,210,.94); border: 1px solid var(--linha); border-radius: 8px; padding: 8px 14px 8px 8px; backdrop-filter: blur(6px); }
body:has(#painel.fechado) #maq-tempo { right: 240px; }
#maq-tempo[hidden], #maq[hidden] { display: none; } /* só com a maquete aberta: o display: grid passava por cima do hidden */
#mt-play { width: 38px; height: 38px; border-radius: 50%; border: 0; background: var(--tinta); color: var(--papel); cursor: pointer; font-size: 14px; display: grid; place-items: center; }
#mt-play:focus-visible, #mt-ano:focus-visible { outline: 2px solid var(--ouro); outline-offset: 2px; }
#maq-tempo .trilho { position: relative; height: 38px; }
#mt-faixas { position: absolute; left: 0; right: 0; top: 15px; height: 8px; display: flex; border-radius: 3px; overflow: hidden; }
#mt-faixas i { display: block; height: 100%; }
#mt-marcos { position: absolute; inset: 0; pointer-events: none; }
#mt-marcos b { position: absolute; top: 9px; width: 1px; height: 20px; background: rgba(29,24,18,.45); }
#mt-marcos b span { position: absolute; bottom: 21px; left: 50%; transform: translateX(-50%); font: 500 10px Inter, sans-serif; color: var(--suave); white-space: nowrap; }
#mt-marcos b.baixo span { bottom: auto; top: 21px; }
#mt-ano { position: absolute; left: -8px; right: -8px; top: 9px; width: calc(100% + 16px); height: 20px; margin: 0; background: none; -webkit-appearance: none; appearance: none; cursor: pointer; }
#mt-ano::-webkit-slider-runnable-track { height: 20px; background: transparent; }
#mt-ano::-moz-range-track { height: 20px; background: transparent; }
#mt-ano::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 26px; margin-top: -3px; border-radius: 4px; background: var(--papel); border: 2px solid var(--tinta); box-shadow: 0 1px 3px rgba(0,0,0,.25); }
#mt-ano::-moz-range-thumb { width: 12px; height: 22px; border-radius: 4px; background: var(--papel); border: 2px solid var(--tinta); }
#maq-tempo .t-lado { text-align: right; min-width: 74px; }
#mt-txt { display: block; font: 400 30px/1 'IM Fell English', Georgia, serif; font-variant-numeric: tabular-nums; }
#mt-n { font-size: 11px; color: var(--suave); white-space: nowrap; }
body.noite #maq-tempo { background: rgba(24,22,30,.86); color: #e8e1d0; border-color: rgba(232,225,208,.18); }
body.noite #mt-play { background: var(--ouro); color: #1d1812; } body.noite #mt-n, body.noite #mt-marcos b span { color: #a99f8c; }
body.noite #mt-marcos b { background: rgba(232,225,208,.45); }
/* janela estreita e telefone: a linha do tempo sobe para baixo da barra do topo, como em mapa.html */
@media (max-width: 1000px) {
  #maq-tempo { left: 10px; right: 10px; bottom: auto; top: 64px; padding: 6px 10px 4px 6px; gap: 0 8px; }
  body:has(#painel.fechado) #maq-tempo { right: 10px; }
  #mt-play { width: 44px; height: 44px; grid-row: 1 / span 2; }
  #maq-tempo .trilho { grid-column: 2; grid-row: 1; margin-right: 10px; }
  #maq-tempo .t-lado { display: contents; }
  #mt-txt { grid-column: 3; grid-row: 1; font-size: 22px; text-align: right; }
  #mt-n { grid-column: 2 / 4; grid-row: 2; text-align: right; font-size: 10px; line-height: 1.2; }
  #mt-marcos b span { display: none; }
}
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
const tempo = document.createElement('section');
tempo.id = 'maq-tempo'; tempo.hidden = true;
tempo.innerHTML = `<button id="mt-play" type="button">▶</button>
<div class="trilho"><div id="mt-faixas" aria-hidden="true"></div><div id="mt-marcos" aria-hidden="true"></div><input type="range" id="mt-ano" min="0" max="1000" step="1" value="1000"></div>
<div class="t-lado"><output id="mt-txt">${ANO_FIM}</output><small id="mt-n"></small></div>`;
document.body.append(tempo);
function textos() {
  tempo.setAttribute('aria-label', t('Linha do tempo', 'Timeline', 'Zeitleiste'));
  $('mt-ano').setAttribute('aria-label', t('Ano', 'Year', 'Jahr'));
  $('mt-play').setAttribute('aria-label', t('Tocar a linha do tempo', 'Play the timeline', 'Zeitleiste abspielen'));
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

// ---------- linha do tempo (a de mapa.js): a régua não é linear; 1200–1800 tem pouco prédio de pé e ocupa pouco ----------
const T0 = 1200, CORTES = [T0, 1356, 1529, 1798, 1859, 1914, 1946, 1974, 1991, 2009, ANO_FIM];
const LARG = [0.05, 0.07, 0.09, 0.07, 0.17, 0.16, 0.14, 0.09, 0.08, 0.08];
const ACUM = LARG.reduce((a, w) => (a.push(a.at(-1) + w), a), [0]);
const fracParaAno = (f) => { for (let i = 0; i < LARG.length; i++) if (f <= ACUM[i + 1] || i === LARG.length - 1) return CORTES[i] + (CORTES[i + 1] - CORTES[i]) * Math.min(1, Math.max(0, (f - ACUM[i]) / LARG[i])); };
const anoParaFrac = (a) => { for (let i = 0; i < LARG.length; i++) if (a <= CORTES[i + 1] || i === LARG.length - 1) return ACUM[i] + LARG[i] * Math.min(1, Math.max(0, (a - CORTES[i]) / (CORTES[i + 1] - CORTES[i]))); };
const MARCOS = () => [
  [1356, t('terremoto', 'earthquake', 'Erdbeben')], [1460, t('universidade', 'university', 'Universität')], [1529, t('Reforma', 'Reformation', 'Reformation')],
  [1833, t('cantão', 'canton', 'Kantonstrennung')], [1859, t('muralhas abaixo', 'walls down', 'Mauern fallen')], [1896, 'Roche'],
  [1945, t('fim da guerra', 'war ends', 'Kriegsende')], [1973, t('crise do petróleo', 'oil crisis', 'Ölkrise')], [1986, 'Schweizerhalle'], [2015, t('torre da Roche', 'Roche tower', 'Roche-Turm')],
];
function regua() {
  const B = ATRIB.ano.classes;
  $('mt-faixas').innerHTML = LARG.map((w, i) => `<i style="flex:${w} 0 0;background:${B[i].cor}" title="${B[i].rot} · ${B[i].sub}"></i>`).join('');
  const W = $('mt-marcos').clientWidth || 600, fim = [-1e9, -1e9];
  $('mt-marcos').innerHTML = MARCOS().map(([a, n]) => { // rótulos em cima ou embaixo, onde couberem (5,6 px por letra)
    const x = anoParaFrac(a) * W, txt = `${a} ${n}`, w = txt.length * 5.6;
    const lin = x - w / 2 > fim[0] + 6 ? 0 : x - w / 2 > fim[1] + 6 ? 1 : -1;
    if (lin >= 0) fim[lin] = x + w / 2;
    return `<b class="${lin === 1 ? 'baixo' : ''}" style="left:${(anoParaFrac(a) * 100).toFixed(2)}%"${lin < 0 ? ` title="${txt}"` : ''}>${lin < 0 ? '' : `<span>${txt}</span>`}</b>`;
  }).join('');
}
addEventListener('resize', () => { if (ativo) regua(); });
let anoAtual = ANO_FIM, tocando = false, tAntT = 0, contaT = 0;
const DUR = 32; // segundos para atravessar a régua inteira
function porAno(a, { slider = true } = {}) {
  anoAtual = Math.min(ANO_FIM, Math.max(T0, a));
  UM.uAno.value = anoAtual >= ANO_FIM ? ANO_FIM + 10 : anoAtual;
  $('mt-txt').textContent = Math.floor(anoAtual);
  if (slider) $('mt-ano').value = Math.round(anoParaFrac(anoAtual) * 1000);
  const agora = performance.now();
  if (agora - contaT > 120 || !tocando) { // quantos de pé; a legenda conta só os que já nasceram
    contaT = agora;
    let n = 0; for (let i = 0; i < ANOS_P.length; i++) if (ANOS_P[i] <= anoAtual) n++;
    $('mt-n').textContent = t(`${fmt(n)} prédios de pé`, `${fmt(n)} buildings standing`, `${fmt(n)} Gebäude stehen`);
    for (const at of Object.values(ATRIB)) { at.n.fill(0); for (let i = 0; i < P.length; i++) if (ANOS_P[i] <= anoAtual) at.n[at.idx[i]]++; }
    legenda();
  }
  sombraSuja = true;
}
function tocar(on) {
  tocando = on; $('mt-play').textContent = on ? '❚❚' : '▶';
  $('mt-play').setAttribute('aria-label', on ? t('Pausar', 'Pause', 'Pause') : t('Tocar a linha do tempo', 'Play the timeline', 'Zeitleiste abspielen'));
  if (on && anoAtual >= ANO_FIM) porAno(T0);
  tAntT = performance.now();
  if (on) requestAnimationFrame(passoTempo);
}
function passoTempo(agora) {
  if (!tocando || !ativo) return;
  const dt = Math.min(0.1, (agora - tAntT) / 1000); tAntT = agora;
  const f = anoParaFrac(anoAtual) + dt / DUR;
  porAno(fracParaAno(Math.min(1, f)));
  if (f >= 1) { porAno(ANO_FIM); tocar(false); return; }
  requestAnimationFrame(passoTempo);
}
$('mt-play').addEventListener('click', () => tocar(!tocando));
// a língua trocou sem recarregar (i18n.js): rótulos das classes, legenda, marcos da régua e a contagem de novo
addEventListener('lingua', () => {
  const novo = criarAtributos().ATRIB;
  for (const k in ATRIB) ATRIB[k].classes.forEach((c, i) => { const d = novo[k]?.classes[i]; if (d) { c.rot = d.rot; c.sub = d.sub; } });
  textos(); legenda(); contaT = 0;
  if (ativo) { regua(); porAno(anoAtual); }
  $('mt-play').setAttribute('aria-label', tocando ? t('Pausar', 'Pause', 'Pause') : t('Tocar a linha do tempo', 'Play the timeline', 'Zeitleiste abspielen'));
});
$('mt-ano').addEventListener('input', (e) => { if (tocando) tocar(false); porAno(fracParaAno(+e.target.value / 1000), { slider: false }); });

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
  if (on) { garantirTex(); varrer(); tVarre = performance.now(); pintar(); textos(); tempo.hidden = false; regua(); porAno(anoAtual); }
  else { if (tocando) tocar(false); renderer.shadowMap.needsUpdate = true; } // a sombra da cidade volta a ser a dela
  painel.hidden = !on; tempo.hidden = !on;
  document.body.classList.toggle('maquete', on);
  $('mapa-abrir').setAttribute('aria-pressed', String(on));
  escreverURL();
}
export const ativa = () => ativo;
window.maquete = { ligar, ativa, render, gemeos: () => gemeos.size };
