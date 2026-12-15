// Basel como maquete (mapa.html), inspirada em mapped.earth: os mesmos prédios, relevo, ruas e Reno da cidade (cidade.js),
// sem foto nem céu, em cores chapadas por um atributo do GWR (ano de construção, andares ou uso), com legenda que isola
// uma classe, ficha do prédio ao clicar e a câmera no endereço (?cam=lon,lat,zoom,rumo,inclinação, como no mapped.earth).
// Reaproveita compacta.js (malhas), blocos.js (prédios e chão em blocos descartáveis) e chao.js (relevo e altura do chão).
// O cantão inteiro (Basel, Riehen e Bettingen) fora do recorte chega depois da abertura: o chão de 30 m (cantao.bin), os
// atributos (cantao/predios.json), os prédios de longe como caixas (cantao/caixas.bin, plantas extrudadas) e, perto do alvo
// da câmera, com telhado em blocos de 300 m (predios/c_*.bin), soltos de novo quando a câmera se afasta; mais as árvores
// (cantao/arvores.bin) e as ruas (cantao/r_*.webp, num atlas) no chão de 30 m. A sombra segue o alvo da câmera.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { decodifica, baixaBin } from './compacta.js';
import { ordenarPorBloco, permutar, malhasPorBloco } from './blocos.js';
import { criarChao } from './chao.js';
import { EPOCAS, SEM_REGISTRO } from './epocas.js'; // cores das épocas, as mesmas da prévia da cidade (previa.js)

// texturas do three (TextureLoader, KTX2) também acendem o anel de carregando da marca
THREE.DefaultLoadingManager.onStart = () => window.ocupado?.flag('three', true);
THREE.DefaultLoadingManager.onLoad = () => window.ocupado?.flag('three', false);
const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const CANTAO = q.get('cantao') !== '0'; // ?cantao=0: só o recorte detalhado
const barra = (f) => { const b = document.querySelector('#carregando .barra'); if (b) { b.firstElementChild.style.transform = `scaleX(${f})`; b.setAttribute('aria-valuenow', Math.round(f * 100)); } };

barra(0.05);
let sujo = true; // desenha só quando algo muda (ver o laço no fim)
function pedirQuadro() { sujo = true; }
const binTerreno = baixaBin('data/terreno.v2.bin');
let [meta, ruas, bin, reno, FRONTEIRA, arvMeta, arvBin] = await Promise.all([
  fetch('data/predios.json').then((r) => r.json()),
  fetch('data/ruas.json').then((r) => r.json()),
  baixaBin('data/predios.v2.bin'),
  fetch('data/reno.json').then((r) => r.json()),
  fetch('data/fronteira.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  fetch('data/arvores.json').then((r) => r.json()).catch(() => null),
  fetch('data/arvores.bin').then((r) => r.arrayBuffer()).catch(() => null),
]);
barra(0.55);
const P = meta.predios;
const NIVEL_RENO = 2.3; // m acima de BASE_Z: abaixo disso o relevo é água (o mesmo corte de cidade.js)

// ---------- LV95 ↔ WGS84 (fórmulas aproximadas da swisstopo, ~1 m de erro) ----------
const [OE, ON] = meta.origem_lv95;
function lv95ParaWgs(E, N) {
  const y = (E - 2600000) / 1e6, x = (N - 1200000) / 1e6;
  const lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y;
  const lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x * x * x;
  return [(lon * 100) / 36, (lat * 100) / 36];
}
function wgsParaLv95(lon, lat) {
  const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
  const E = 2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l * l * l;
  const N = 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p * p * p;
  return [E, N];
}
// local (x = leste, z = −norte, origem em origem_lv95) ↔ lon/lat
const localParaWgs = (x, z) => lv95ParaWgs(x + OE, ON - z);
const wgsParaLocal = (lon, lat) => { const [E, N] = wgsParaLv95(lon, lat); return [E - OE, ON - N]; };
window.lv95 = { lv95ParaWgs, wgsParaLv95, localParaWgs, wgsParaLocal }; // para conferir no console

// ---------- cena ----------
const canvas = $('cena');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // o PCFSoftShadowMap saiu do three 0.187
renderer.shadowMap.autoUpdate = false; // a luz não muda: a sombra é desenhada uma vez (e quando algo liga ou desliga)
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); addEventListener('pointerup', () => location.reload(), { once: true }); });
const FUNDO = new THREE.Color('#f1efea');
const cena = new THREE.Scene();
cena.background = FUNDO;
cena.fog = new THREE.Fog(FUNDO, 6000, 14000); // só apaga a borda do relevo, bem longe (cresce com a distância, no laço)

// fov de 36,87° (o do MapLibre/Mapbox): com ele o zoom do ?cam vale o mesmo que lá
const FOV = 2 * THREE.MathUtils.radToDeg(Math.atan(1 / 3));
const camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 2, 30000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.1;
controls.screenSpacePanning = false;
controls.zoomToCursor = true;
controls.minDistance = 40;
controls.maxDistance = 22000; // o cantão inteiro cabe na tela
controls.maxPolarAngle = THREE.MathUtils.degToRad(80);
controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }; // como num mapa (e na cidade)
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };

// luz de maquete: céu branco forte (sombras claras, nada preto) e um sol de sudoeste a ~48°, com sombra macia
const hemi = new THREE.HemisphereLight(0xffffff, 0xb8b2a6, 1.75);
const sol = new THREE.DirectionalLight(0xfffaf0, 2.1);
cena.add(hemi, sol, sol.target);
const REC = (() => { const [e0, n0, e1, n1] = meta.recorte_lv95; return { x0: e0 - OE, x1: e1 - OE, z0: -(n1 - ON), z1: -(n0 - ON) }; })();
const CX = (REC.x0 + REC.x1) / 2, CZ = (REC.z0 + REC.z1) / 2;
const DIR_SOL = new THREE.Vector3(-0.55, 1.15, 0.62).normalize(); // de sudoeste (−x = oeste, +z = sul), alto
sol.castShadow = true;
sol.shadow.mapSize.set(4096, 4096);
sol.shadow.bias = -0.0005;
sol.shadow.radius = 3;
// a sombra segue o alvo da câmera (para valer também no cantão): o quadrado dela cresce com a distância (de longe o cantão
// inteiro, ~4 m por texel; de perto ~1 m, como antes), em degraus de 25% e com o centro preso a uma grade de 1/4 do raio, para
// redesenhar o mapa de sombra só quando um degrau muda e a câmera para (sombraSegue, no laço)
const SOMBRA = { x: NaN, z: NaN, r: 0, pend: null, tMexeu: 0 };
function sombraPara(tg, d) { // de perto, nunca menos que os ~2 km de antes (o recorte inteiro numa vista inclinada)
  const r = 2000 * 1.25 ** Math.round(Math.log(THREE.MathUtils.clamp(d * 0.5, 2000, 9000) / 2000) / Math.log(1.25)), g = r / 4;
  return { x: Math.round(tg.x / g) * g, z: Math.round(tg.z / g) * g, r };
}
function aplicarSombra({ x, z, r }) {
  Object.assign(SOMBRA, { x, z, r, pend: null });
  sol.target.position.set(x, 0, z); sol.target.updateMatrixWorld();
  sol.position.copy(sol.target.position).addScaledVector(DIR_SOL, r + 2000); // acima de tudo: o relevo do cantão sobe no máximo uns 300 m sobre a base
  Object.assign(sol.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 10, far: 2 * r + 4000 });
  sol.shadow.camera.updateProjectionMatrix();
  sol.shadow.normalBias = 0.75 * (2 * r) / sol.shadow.mapSize.x; // ~0,8 com o recorte inteiro, como antes
  renderer.shadowMap.needsUpdate = true; sujo = true;
}
aplicarSombra(sombraPara({ x: CX, z: CZ }, 4400));

// ---------- chão: o relevo de chao.js, repintado em cores chapadas, com as ruas da máscara (ruas_a.webp) ----------
barra(0.6);
const CH = await criarChao(THREE, { meta, ruas, orto: { chao() {} }, nivelReno: NIVEL_RENO, binTerreno, fora: FRONTEIRA?.fora });
const altura = CH.altura;
let MAT_AGUA = null, U_RUAS = null;
const COR_CHAO = new THREE.Color('#e6e2d8'), COR_AGUA = new THREE.Color('#86b4d3'), COR_RUA = new THREE.Color('#fbfaf6');
{
  const g = CH.malha.geometry, pos = g.attributes.position.array, cor = g.attributes.color.array;
  for (let k = 0; k < cor.length; k += 3) (pos[k + 1] < NIVEL_RENO ? COR_AGUA : COR_CHAO).toArray(cor, k);
  g.attributes.color.needsUpdate = true;
  const [x0, z0, x1, z1] = [REC.x0, REC.z0, REC.x1, REC.z1];
  const tex = (nome) => { const t = new THREE.TextureLoader().load('data/' + nome, () => pedirQuadro()); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t; };
  const U = { uRuas: { value: tex('ruas_a.webp') }, uRet: { value: new THREE.Vector4(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)) }, uRuasOn: { value: 1 }, uRua: { value: COR_RUA }, uNivel: { value: NIVEL_RENO } };
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform sampler2D uRuas; uniform vec4 uRet; uniform float uRuasOn; uniform vec3 uRua; uniform float uNivel;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  vec2 uvR = (vP.xz - uRet.xy) * uRet.zw;
  if (uRuasOn > 0.5 && vP.y > uNivel && all(greaterThan(uvR, vec2(0.0))) && all(lessThan(uvR, vec2(1.0)))) {
    vec4 ra = texture2D(uRuas, uvR);
    diffuseColor.rgb = mix(diffuseColor.rgb, uRua, clamp((ra.r + ra.g + ra.b) * 1.4, 0.0, 1.0));
  }`);
  };
  CH.malha.traverse((m) => { if (m.isMesh) { m.material = mat; m.receiveShadow = true; } });
  cena.add(CH.malha);
  window.ruasMaquete = (on) => { U.uRuasOn.value = on ? 1 : 0; };
  U_RUAS = U;
}
// o Reno: o contorno do OSM (reno.json) em azul chapado, rente ao nível do relevo que já é água
{
  const forma = (a) => { const v = []; for (let i = 0; i < a.length; i += 2) v.push(new THREE.Vector2(a[i], -a[i + 1])); return new THREE.Shape(v); };
  const geos = reno.aneis.map((a) => new THREE.ShapeGeometry(forma(a)));
  const mat = new THREE.MeshLambertMaterial({ color: COR_AGUA, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }); MAT_AGUA = mat;
  for (const g of geos) {
    g.rotateX(-Math.PI / 2); // (x, −z) do Shape → (x, 0, z)
    const m = new THREE.Mesh(g, mat); m.position.y = NIVEL_RENO - 0.6; m.receiveShadow = true; m.name = 'Reno'; cena.add(m);
  }
}

// ---------- prédios (mesma decodificação de cidade.js) ----------
barra(0.72);
// sólidos do avesso (z = −norte espelha o LV95) e abertos: desvira pelo volume e confere pelo telhado, como em cidade.js.
// nId: ids possíveis (os do cantão continuam a lista do recorte)
function sopaDe({ cols: [cx, cy, cz, cid], idx }, nId) {
  const nV = idx.length, ids16 = new Uint16Array(nV), q16 = new Int16Array(nV * 3);
  const vol = new Float64Array(nId);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    vol[cid[a]] += cx[a] * (cy[b] * cz[c] - cz[b] * cy[c]) - cy[a] * (cx[b] * cz[c] - cz[b] * cx[c]) + cz[a] * (cx[b] * cy[c] - cy[b] * cx[c]);
  }
  const y0 = new Int32Array(nId).fill(1 << 30), y1 = new Int32Array(nId).fill(-(1 << 30)), topo = new Float64Array(nId);
  for (let v = 0; v < idx.length; v++) { const k = idx[v], id = cid[k]; if (cy[k] < y0[id]) y0[id] = cy[k]; if (cy[k] > y1[id]) y1[id] = cy[k]; }
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2], id = cid[a];
    if ((cy[a] + cy[b] + cy[c]) / 3 < y0[id] + 0.66 * (y1[id] - y0[id])) continue;
    topo[id] += (cz[b] - cz[a]) * (cx[c] - cx[a]) - (cx[b] - cx[a]) * (cz[c] - cz[a]);
  }
  const gira = new Uint8Array(nId);
  for (let i = 0; i < nId; i++) { const g = vol[i] < 0, tt = g ? -topo[i] : topo[i]; gira[i] = tt < -1024 ? !g : g; }
  for (let v = 0; v < nV; v++) {
    const r = v % 3, k0 = idx[v - r];
    const k = gira[cid[k0]] && r ? idx[v - r + 3 - r] : idx[v];
    q16[v * 3] = cx[k]; q16[v * 3 + 1] = cy[k]; q16[v * 3 + 2] = cz[k]; ids16[v] = cid[k];
  }
  return { q16, ids16 };
}
const nVert = meta.n_tris * 3;
let { q16, ids16 } = sopaDe(decodifica(bin, 4, 2), P.length);
bin = null;
const CENTRO = new Float32Array(P.length * 3); // centro de cada prédio (x, topo, z): para a câmera e os testes
const BLOCOS = (() => {
  const sx = new Float64Array(P.length), sz = new Float64Array(P.length), sn = new Uint32Array(P.length);
  for (let t = 0; t < meta.n_tris; t++) { const id = ids16[t * 3]; sx[id] += q16[t * 9] + q16[t * 9 + 3] + q16[t * 9 + 6]; sz[id] += q16[t * 9 + 2] + q16[t * 9 + 5] + q16[t * 9 + 8]; sn[id]++; }
  for (let i = 0; i < P.length; i++) if (sn[i]) { CENTRO[i * 3] = sx[i] / sn[i] / 3 / meta.escala; CENTRO[i * 3 + 2] = sz[i] / sn[i] / 3 / meta.escala; }
  const { ordem, faixas } = ordenarPorBloco(meta.n_tris, (t, s) => { const id = ids16[t * 3]; s[0] = sx[id] / sn[id]; s[1] = sz[id] / sn[id]; }, 300 * 3 * meta.escala);
  permutar(q16, ordem, 9); permutar(ids16, ordem, 3);
  return faixas;
})();
const posicoes = new Float32Array(nVert * 3);
for (let i = 0; i < q16.length; i++) posicoes[i] = q16[i] / meta.escala;
q16 = null;
for (let v = 0; v < nVert; v++) { const dz = P[ids16[v]].dz; if (dz) posicoes[v * 3 + 1] -= dz; }
for (let v = 0; v < nVert; v++) { const i = ids16[v]; if (posicoes[v * 3 + 1] > CENTRO[i * 3 + 1]) CENTRO[i * 3 + 1] = posicoes[v * 3 + 1]; }
const aPid = new Float32Array(nVert);
for (let v = 0; v < nVert; v++) aPid[v] = ids16[v];
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(posicoes, 3));
geo.setAttribute('pid', new THREE.BufferAttribute(aPid, 1));

// cor de cada prédio numa textura (um texel por prédio): trocar o atributo reescreve 12 mil texels, não 3 milhões de vértices.
// 256 × 256 = todos os ids de 16 bits: os 17 mil prédios do cantão, que chegam depois, cabem sem trocar a textura
const TW = 256, TH = 256;
const texCor = new THREE.DataTexture(new Uint8Array(TW * TH * 4), TW, TH, THREE.RGBAFormat);
texCor.colorSpace = THREE.SRGBColorSpace; texCor.magFilter = texCor.minFilter = THREE.NearestFilter; texCor.generateMipmaps = false;
// ano e base de cada prédio (R: ano de construção, 0 sem registro; G: cota da base), para a linha do tempo: o prédio
// nasce no ano dele e sobe da base em 4 anos, com um clarão
const texAno = (() => {
  const d = new Float32Array(TW * TH * 4), base = new Float32Array(P.length).fill(1e9);
  for (let v = 0; v < nVert; v++) { const i = ids16[v], y = posicoes[v * 3 + 1]; if (y < base[i]) base[i] = y; }
  for (let i = 0; i < P.length; i++) { d[i * 4] = P[i].ano || 0; d[i * 4 + 1] = base[i] < 1e8 ? base[i] : 0; }
  const tx = new THREE.DataTexture(d, TW, TH, THREE.RGBAFormat, THREE.FloatType);
  tx.magFilter = tx.minFilter = THREE.NearestFilter; tx.generateMipmaps = false; tx.needsUpdate = true; return tx;
})();
const ANO_FIM = 2026; // sem registro: aparecem só no fim da linha
const UP = { uCores: { value: texCor }, uTW: { value: new THREE.Vector2(TW, TH) }, uSel: { value: -1 }, uAnos: { value: texAno }, uAno: { value: ANO_FIM + 10 } };
const GLSL_ANO = `
  vec4 anoB = texture2D(uAnos, (vec2(mod(pid, uTW.x), floor(pid / uTW.x)) + 0.5) / uTW);
  float anoP = anoB.r > 0.5 ? anoB.r : ${ANO_FIM}.0;
  float cresce = clamp((uAno - anoP + 0.001) / 4.0, 0.0, 1.0);
  cresce = 1.0 - (1.0 - cresce) * (1.0 - cresce);
  transformed.y = mix(anoB.g, transformed.y, cresce);
  if (uAno < anoP) transformed = vec3(0.0, -1e5, 0.0);`;
const material = new THREE.MeshLambertMaterial({ flatShading: true });
material.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, UP);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float pid; uniform sampler2D uCores, uAnos; uniform vec2 uTW; uniform float uSel, uAno; varying vec3 vCorP;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>${GLSL_ANO}
  vec2 uvC = (vec2(mod(pid, uTW.x), floor(pid / uTW.x)) + 0.5) / uTW;
  vCorP = mix(vec3(1.0, 0.93, 0.72), texture2D(uCores, uvC).rgb, 0.35 + 0.65 * cresce);
  if (abs(pid - uSel) < 0.5) vCorP = mix(vCorP, vec3(0.012, 0.010, 0.008), 0.72);`);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vCorP;')
    .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = vCorP;');
};
const predios = new THREE.Group(); predios.name = 'prédios';
const matSombra = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
matSombra.onBeforeCompile = (s) => { // a sombra segue a linha do tempo: prédio que ainda não nasceu não faz sombra
  Object.assign(s.uniforms, UP);
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float pid; uniform sampler2D uAnos; uniform vec2 uTW; uniform float uAno;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>${GLSL_ANO}`);
};
for (const m of malhasPorBloco(THREE, geo, material, BLOCOS, posicoes, 'prédios')) { m.castShadow = m.receiveShadow = true; m.customDepthMaterial = matSombra; predios.add(m); }
cena.add(predios);

// ---------- atributos, classes e legenda ----------
// uso: classes do GWR (alemão no registro) → [pt, en] (o alemão é a própria classe) e o grupo da legenda
const USO = {
  'Gebäude mit drei oder mehr Wohnungen': ['moradia (3 ou mais apartamentos)', 'housing (3 or more flats)', 'casa'],
  'Gebäude mit einer Wohnung': ['moradia (1 apartamento)', 'housing (1 flat)', 'casa'],
  'Gebäude mit zwei  Wohnungen': ['moradia (2 apartamentos)', 'housing (2 flats)', 'casa'],
  'Wohngebäude mit Nebennutzung': ['moradia com outro uso', 'housing with other use', 'casa'],
  'Wohngebäude für Gemeinschaften': ['moradia coletiva (lar, asilo)', 'communal housing (homes, residences)', 'casa'],
  'Bürogebäude': ['escritórios', 'offices', 'trabalho'],
  'Gross-und Einzelhandelsgebäude': ['comércio', 'retail', 'trabalho'],
  'Hotelgebäude': ['hotel', 'hotel', 'trabalho'],
  'Restaurants und Bars in Gebäuden ohne Wohnnutzung': ['restaurante ou bar', 'restaurant or bar', 'trabalho'],
  'Andere Gebäude für kurzfristige Beherbergung': ['hospedagem', 'short-stay lodging', 'trabalho'],
  'Andere Gebäude für die kurzfristige Beherbergung': ['hospedagem', 'short-stay lodging', 'trabalho'],
  'Schul- und Hochschulgebäude, Forschungseinrichtungen': ['escola, universidade ou pesquisa', 'school, university or research', 'ensino'],
  'Krankenhäuser und Facheinrichtungen des Gesundheitswesens': ['hospital ou saúde', 'hospital or health care', 'ensino'],
  'Kirchen und sonstige Kultgebäude': ['igreja ou culto', 'church or place of worship', 'cultura'],
  'Museen und Bibliotheken': ['museu ou biblioteca', 'museum or library', 'cultura'],
  'Gebäude für Kultur- und Freizeitzwecke': ['cultura e lazer', 'culture and leisure', 'cultura'],
  'Sporthallen': ['ginásio', 'sports hall', 'cultura'],
  'Industriegebäude': ['indústria', 'industry', 'industria'],
  'Behälter, Silos und Lagergebäude': ['depósito, silo ou tanque', 'storage, silo or tank', 'industria'],
  'Landwirtschaftliche Betriebsgebäude': ['agrícola', 'farm building', 'industria'],
  'Garagengebäude': ['garagem', 'garage', 'transporte'],
  'Gebäude des Verkehrs- und Nachrichtenwesens ohne Garagen': ['transporte ou comunicação', 'transport or communications', 'transporte'],
  'Sonstige Hochbauten, anderweitig nicht genannt': ['outro', 'other', 'outro'],
};
const uso = (cls) => (USO[cls] ? t(USO[cls][0], USO[cls][1], cls) : cls);
const SEM = SEM_REGISTRO; // sem registro: cinza, desenhado igual mas sem cor
const sem = () => ({ k: 'sem', rot: t('sem registro', 'no record', 'nicht erfasst'), cor: SEM });
// cada atributo: classes na ordem da legenda (com a cor) e classe(p) → índice da classe
let ATRIB_ANO_B = null; // as épocas, para a linha do tempo
const ATRIB = {
  ano: (() => {
    // épocas da história de Basel (2026-12-04), cada uma aberta por um marco: o terremoto de 1356, que derrubou a cidade; a
    // Reforma de 1529; a Revolução Helvética de 1798; a derrubada das muralhas, aprovada em 1859; a Primeira Guerra; o
    // pós-guerra até a crise do petróleo de 1973; Schweizerhalle (1986) e a Basel dos arquitetos; e as torres da Roche
    const B = [
      [-Infinity, 1356, t('antes de 1356', 'before 1356', 'vor 1356'), t('a cidade medieval, até o terremoto', 'the medieval town, up to the earthquake', 'die mittelalterliche Stadt bis zum Erdbeben'), EPOCAS[0][1]],
      [1356, 1529, '1356–1528', t('reconstrução, Concílio (1431) e universidade (1460)', 'rebuilt; the Council (1431) and the university (1460)', 'Wiederaufbau, Konzil (1431) und Universität (1460)'), EPOCAS[1][1]],
      [1529, 1798, '1529–1797', t('da Reforma às guildas, à seda e às fitas', 'from the Reformation to guilds, silk and ribbons', 'von der Reformation zu Zünften, Seide und Bändern'), EPOCAS[2][1]],
      [1798, 1859, '1798–1858', t('Revolução Helvética, o cantão (1833) e o trem (1844)', 'Helvetic Revolution, the canton (1833) and the railway (1844)', 'Helvetik, der Kanton (1833) und die Eisenbahn (1844)'), EPOCAS[3][1]],
      [1859, 1914, '1859–1913', t('as muralhas caem: química, Belle Époque', 'the walls come down: chemicals, Belle Époque', 'die Mauern fallen: Chemie, Belle Époque'), EPOCAS[4][1]],
      [1914, 1946, '1914–1945', t('guerras e entreguerras: cooperativas e Neues Bauen', 'wars and interwar: housing co-ops and Neues Bauen', 'Kriege und Zwischenkriegszeit: Genossenschaften, Neues Bauen'), EPOCAS[5][1]],
      [1946, 1974, '1946–1973', t('o boom do pós-guerra, até a crise do petróleo', 'the post-war boom, up to the oil crisis', 'der Nachkriegsboom bis zur Ölkrise'), EPOCAS[6][1]],
      [1974, 1991, '1974–1990', t('a cidade velha protegida, Schweizerhalle (1986)', 'the old town protected, Schweizerhalle (1986)', 'die geschützte Altstadt, Schweizerhalle (1986)'), EPOCAS[7][1]],
      [1991, 2009, '1991–2008', t('Basel dos arquitetos: Herzog & de Meuron, Novartis Campus', 'architects’ Basel: Herzog & de Meuron, Novartis Campus', 'Architektenstadt: Herzog & de Meuron, Novartis Campus'), EPOCAS[8][1]],
      [2009, Infinity, t('desde 2009', 'since 2009', 'seit 2009'), t('as torres da Roche, Erlenmatt, a cidade adensada', 'the Roche towers, Erlenmatt, a denser city', 'die Roche-Türme, Erlenmatt, die dichtere Stadt'), EPOCAS[9][1]],
    ];
    ATRIB_ANO_B = B;
    const classes = B.map(([, , rot, sub, cor]) => ({ rot, sub, cor })).concat(sem());
    return { classes, classe: (p) => { if (!p.ano) return B.length; return B.findIndex(([a, b]) => p.ano >= a && p.ano < b); } };
  })(),
  andares: (() => {
    const B = [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 10], [11, 99]];
    const cores = ['#f1e39a', '#d6e394', '#9fd5a8', '#6cc0aa', '#43a5ae', '#2f86a8', '#2d659b', '#2c4685', '#262a63'];
    const rot = ([a, b]) => (a === b ? `${a}` : b === 99 ? `${a}+` : `${a}–${b}`);
    const classes = B.map((b, i) => ({ rot: rot(b), sub: '', cor: cores[i] })).concat(sem());
    return { classes, classe: (p) => { if (!p.and) return B.length; return B.findIndex(([a, b]) => p.and >= a && p.and <= b); } };
  })(),
  uso: (() => {
    const G = [
      ['casa', t('moradia', 'housing', 'Wohnen'), '#efc483'],
      ['trabalho', t('escritório, comércio e hotel', 'office, retail and hotel', 'Büro, Handel und Hotel'), '#4f7fb6'],
      ['ensino', t('ensino e saúde', 'education and health', 'Bildung und Gesundheit'), '#8a63b3'],
      ['cultura', t('igreja, cultura e esporte', 'church, culture and sport', 'Kirche, Kultur und Sport'), '#c23b2e'],
      ['industria', t('indústria e depósito', 'industry and storage', 'Industrie und Lager'), '#6d7079'],
      ['transporte', t('garagem e transporte', 'garage and transport', 'Garage und Verkehr'), '#3b9c9a'],
      ['outro', t('outro', 'other', 'andere'), '#bba58a'],
    ];
    const classes = G.map(([k, rot, cor]) => ({ k, rot, sub: '', cor })).concat(sem());
    return { classes, classe: (p) => { const g = p.cls && USO[p.cls]?.[2]; const i = G.findIndex(([k]) => k === g); return i < 0 ? (p.cls ? G.length - 1 : G.length) : i; } };
  })(),
};
function indexar() { // classe de cada prédio em cada atributo (de novo quando o cantão chega)
  for (const a of Object.values(ATRIB)) {
    a.idx = Uint8Array.from(P, (p) => a.classe(p));
    a.n = new Uint32Array(a.classes.length);
    for (const i of a.idx) a.n[i]++;
    for (const c of a.classes) c.rgb ??= new THREE.Color(c.cor);
  }
}
indexar();
const CINZA_ISOLADO = new THREE.Color('#e4e1da');
let atual = ATRIB[q.get('cor')] ? q.get('cor') : 'ano', isolada = -1;
function pintar() {
  const a = ATRIB[atual], d = texCor.image.data, c = new THREE.Color();
  for (let i = 0; i < P.length; i++) {
    const k = a.idx[i];
    c.copy(isolada >= 0 && k !== isolada ? CINZA_ISOLADO : a.classes[k].rgb);
    // o texel é sRGB (texCor.colorSpace): grava os bytes da cor como escrita no CSS
    const s = c.clone().convertLinearToSRGB();
    d[i * 4] = Math.round(s.r * 255); d[i * 4 + 1] = Math.round(s.g * 255); d[i * 4 + 2] = Math.round(s.b * 255); d[i * 4 + 3] = 255;
  }
  texCor.needsUpdate = true;
  pedirQuadro();
}
function legenda() {
  const a = ATRIB[atual], total = P.length;
  document.querySelectorAll('#atributos button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.attr === atual));
  $('regua').innerHTML = a.classes.map((c, i) => `<i style="background:${c.cor};flex:${a.n[i]} 0 0" title="${c.rot}: ${fmt(a.n[i])}"></i>`).join('');
  const ul = $('classes');
  ul.classList.toggle('isolado', isolada >= 0);
  ul.innerHTML = a.classes.map((c, i) => (a.n[i] ? `<li><button type="button" class="classe" data-i="${i}" aria-pressed="${i === isolada}"><span class="cor" style="background:${c.cor}"></span><span>${c.rot}${c.sub ? `<small>${c.sub}</small>` : ''}</span><span class="n" title="${(100 * a.n[i] / total).toFixed(1)}%">${fmt(a.n[i])}</span></button></li>` : '')).join('');
}
$('classes').addEventListener('click', (e) => {
  const b = e.target.closest('.classe'); if (!b) return;
  const i = +b.dataset.i; isolada = isolada === i ? -1 : i;
  legenda(); pintar(); if (!$('ficha').hidden && selecionado >= 0) abrirFicha(selecionado);
});
$('atributos').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-attr]'); if (!b || b.dataset.attr === atual) return;
  atual = b.dataset.attr; isolada = -1; legenda(); pintar(); escreverURL(true);
  if (!$('ficha').hidden && selecionado >= 0) abrirFicha(selecionado);
});
legenda(); pintar();

// ---------- linha do tempo: os prédios nascem no ano em que foram feitos (tocar ou arrastar) ----------
// a régua não é linear: 1200–1800 tem pouco prédio de pé e ocupa pouco; de 1859 em diante (a maior parte) ganha espaço.
// Cada faixa é uma época da legenda, na mesma cor
const T0 = 1200, CORTES = [T0, 1356, 1529, 1798, 1859, 1914, 1946, 1974, 1991, 2009, ANO_FIM];
const LARG = [0.05, 0.07, 0.09, 0.07, 0.17, 0.16, 0.14, 0.09, 0.08, 0.08];
const ACUM = LARG.reduce((a, w) => (a.push(a.at(-1) + w), a), [0]);
const fracParaAno = (f) => { for (let i = 0; i < LARG.length; i++) if (f <= ACUM[i + 1] || i === LARG.length - 1) return CORTES[i] + (CORTES[i + 1] - CORTES[i]) * Math.min(1, Math.max(0, (f - ACUM[i]) / LARG[i])); };
const anoParaFrac = (a) => { for (let i = 0; i < LARG.length; i++) if (a <= CORTES[i + 1] || i === LARG.length - 1) return ACUM[i] + LARG[i] * Math.min(1, Math.max(0, (a - CORTES[i]) / (CORTES[i + 1] - CORTES[i]))); };
const MARCOS = [
  [1356, t('terremoto', 'earthquake', 'Erdbeben')], [1460, t('universidade', 'university', 'Universität')], [1529, t('Reforma', 'Reformation', 'Reformation')],
  [1833, t('cantão', 'canton', 'Kantonstrennung')], [1859, t('muralhas abaixo', 'walls down', 'Mauern fallen')], [1896, 'Roche'],
  [1945, t('fim da guerra', 'war ends', 'Kriegsende')], [1973, t('crise do petróleo', 'oil crisis', 'Ölkrise')], [1986, 'Schweizerhalle'], [2015, t('torre da Roche', 'Roche tower', 'Roche-Turm')],
];
$('t-faixas').innerHTML = LARG.map((w, i) => `<i style="flex:${w} 0 0;background:${ATRIB_ANO_B[i][4]}" title="${ATRIB_ANO_B[i][2]} · ${ATRIB_ANO_B[i][3]}"></i>`).join('');
function marcos() { // rótulos em cima ou embaixo da régua, onde couberem (largura estimada: 5,6 px por letra)
  const W = $('t-marcos').clientWidth || 600, fim = [-1e9, -1e9];
  $('t-marcos').innerHTML = MARCOS.map(([a, n]) => {
    const x = anoParaFrac(a) * W, txt = `${a} ${n}`, w = txt.length * 5.6;
    let lin = x - w / 2 > fim[0] + 6 ? 0 : x - w / 2 > fim[1] + 6 ? 1 : -1;
    if (lin >= 0) fim[lin] = x + w / 2;
    return `<b class="${lin === 1 ? 'baixo' : ''}" style="left:${(anoParaFrac(a) * 100).toFixed(2)}%"${lin < 0 ? ' title="' + txt + '"' : ''}>${lin < 0 ? '' : `<span>${txt}</span>`}</b>`;
  }).join('');
}
marcos(); addEventListener('resize', marcos);
let ANOS_P = Float32Array.from(P, (p) => p.ano || ANO_FIM);
let anoAtual = ANO_FIM, tocando = false, tAnt = 0, contaT = 0;
const DUR = 32; // segundos para atravessar a régua inteira
function porAno(a, { slider = true } = {}) {
  anoAtual = Math.min(ANO_FIM, Math.max(T0, a));
  UP.uAno.value = anoAtual >= ANO_FIM ? ANO_FIM + 10 : anoAtual;
  $('t-txt').textContent = Math.floor(anoAtual);
  if (slider) $('t-ano').value = Math.round(anoParaFrac(anoAtual) * 1000);
  const agora = performance.now();
  if (agora - contaT > 120 || !tocando) { // quantos de pé, e a legenda conta só os que já nasceram
    contaT = agora;
    let n = 0; for (let i = 0; i < ANOS_P.length; i++) if (ANOS_P[i] <= anoAtual) n++;
    $('t-n').textContent = t(`${fmt(n)} prédios de pé`, `${fmt(n)} buildings standing`, `${fmt(n)} Gebäude stehen`);
    for (const at of Object.values(ATRIB)) { at.n.fill(0); for (let i = 0; i < P.length; i++) if (ANOS_P[i] <= anoAtual) at.n[at.idx[i]]++; }
    legenda();
  }
  renderer.shadowMap.needsUpdate = true; pedirQuadro();
}
function tocar(on) {
  tocando = on; $('t-play').textContent = on ? '❚❚' : '▶';
  $('t-play').setAttribute('aria-label', on ? t('Pausar', 'Pause', 'Pause') : t('Tocar a linha do tempo', 'Play the timeline', 'Zeitleiste abspielen'));
  if (on && anoAtual >= ANO_FIM) porAno(T0);
  tAnt = performance.now();
  if (on) requestAnimationFrame(passoTempo);
}
function passoTempo(agora) {
  if (!tocando) return;
  const dt = Math.min(0.1, (agora - tAnt) / 1000); tAnt = agora;
  const f = anoParaFrac(anoAtual) + dt / DUR;
  porAno(fracParaAno(Math.min(1, f)));
  if (f >= 1) { porAno(ANO_FIM); tocar(false); return; }
  requestAnimationFrame(passoTempo);
}
$('t-play').addEventListener('click', () => tocar(!tocando));
$('t-ano').addEventListener('input', (e) => { if (tocando) tocar(false); porAno(fracParaAno(+e.target.value / 1000), { slider: false }); });
addEventListener('keydown', (e) => { if (e.code === 'Space' && !e.target.closest?.('input, button, textarea')) { e.preventDefault(); tocar(!tocando); } });
{ // sempre uma vez já na abertura: com ?cantao=0 nada mais escreve "N prédios de pé" (era o cantão que chamava porAno)
  const a = +q.get('ano'); porAno(a >= T0 && a < ANO_FIM ? a : ANO_FIM);
  if (!(a >= T0 && a < ANO_FIM) && q.get('tocar') === '1') setTimeout(() => tocar(true), 600);
}

// ---------- árvores: bolas verdes de maquete (cadastro de data.bs.ch + extras do OSM, arvores.bin) ----------
// vivas: [x, z, altura, copa, chão]; det: o detalhe do icosaedro (1 = 80 triângulos por árvore, 0 = 20)
const MAT_ARV = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
const GEO_ARV = [new THREE.IcosahedronGeometry(1, 0), new THREE.IcosahedronGeometry(1, 1)];
function bolasDeArvore(vivas, det, nome) {
  const m = new THREE.InstancedMesh(GEO_ARV[det], MAT_ARV, vivas.length);
  const M = new THREE.Matrix4(), v = new THREE.Vector3(), s = new THREE.Vector3(), qq = new THREE.Quaternion(), c = new THREE.Color();
  // verde-sálvia claro: não compete com as cores dos prédios (o verde de 1961–1980, a rampa dos andares)
  const verdes = ['#c9d6b8', '#c2d1b0', '#ced9bf', '#bccbaa'].map((x) => new THREE.Color(x));
  vivas.forEach(([x, z, h, d, y], i) => {
    const r = Math.max(1.4, Math.min(7, (d || h * 0.6) / 2.4)), hh = Math.max(4, Math.min(30, h || 8));
    s.set(r, Math.max(r, hh * 0.42), r);
    M.compose(v.set(x, y + hh - s.y, z), qq, s);
    m.setMatrixAt(i, M); m.setColorAt(i, c.copy(verdes[i % verdes.length]));
  });
  m.computeBoundingSphere(); m.castShadow = true; m.receiveShadow = true; m.name = nome; m.visible = $('c-arvores').checked;
  cena.add(m); return m;
}
const arvores = [];
if (arvMeta && arvBin) {
  const N = arvMeta.n, f32 = new Float32Array(arvBin, 0, N * 4), L = [];
  for (let i = 0; i < N; i++) L.push([f32[i * 4], f32[i * 4 + 1], f32[i * 4 + 2], f32[i * 4 + 3]]);
  arvMeta.extras.forEach(([x, z], i) => { const h = 7 + ((i * 7919) % 97) / 97 * 8; L.push([x, z, h, h * 0.7]); });
  const vivas = L.filter(([x, z]) => CH.dentro(x, z) && altura(x, z) > NIVEL_RENO + 0.3).map((a) => (a.push(altura(a[0], a[1])), a));
  arvores.push(bolasDeArvore(vivas, 1, 'árvores'));
}

// ---------- fronteiras: a nacional tracejada em vermelho, a do cantão em cinza (fronteira.json, linhas [x, z, y, …]) ----------
if (FRONTEIRA) {
  const linha = (ls, cor, traco) => {
    for (const l of ls) {
      const p = [];
      for (let i = 0; i < l.length; i += 3) p.push(l[i], l[i + 2] + 1, l[i + 1]);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      const o = new THREE.Line(g, new THREE.LineDashedMaterial({ color: cor, dashSize: traco, gapSize: traco * 0.6, transparent: true, opacity: 0.75 }));
      o.computeLineDistances(); o.frustumCulled = false; cena.add(o);
    }
  };
  linha(FRONTEIRA.nacional, 0xb3261e, 40);
  linha(FRONTEIRA.cantao, 0x4a443c, 24);
}

// ---------- câmera ----------
// alvo (x, y, z), distância, rumo (graus a partir do norte, horário, para onde a câmera olha) e inclinação (0 = de cima)
const esf = new THREE.Spherical();
function porCamera({ alvo, dist, rumo, incl }) {
  controls.target.set(alvo[0], alvo[1], alvo[2]);
  esf.set(dist, THREE.MathUtils.degToRad(incl), THREE.MathUtils.degToRad(-rumo));
  camera.position.setFromSpherical(esf).add(controls.target);
  camera.lookAt(controls.target);
  controls.update();
}
function lerCamera() {
  esf.setFromVector3(camera.position.clone().sub(controls.target));
  let rumo = -THREE.MathUtils.radToDeg(esf.theta);
  rumo = ((rumo + 540) % 360) - 180;
  return { alvo: controls.target.toArray(), dist: esf.radius, rumo, incl: THREE.MathUtils.radToDeg(esf.phi) };
}
// zoom como no MapLibre: metros por pixel = circunferência · cos(lat) / (512 · 2^zoom); a câmera fica a 1,5 alturas da tela
const C_TERRA = 40075016.686;
const zoomParaDist = (zoom, lat) => 1.5 * innerHeight * (C_TERRA * Math.cos(THREE.MathUtils.degToRad(lat))) / (512 * 2 ** zoom);
const distParaZoom = (dist, lat) => Math.log2((1.5 * innerHeight * C_TERRA * Math.cos(THREE.MathUtils.degToRad(lat))) / (512 * dist));
function camDoLink() {
  const c = (q.get('cam') || '').split(',').map(Number);
  if (c.length >= 3 && c.every(Number.isFinite)) {
    const [x, z] = wgsParaLocal(c[0], c[1]);
    return { alvo: [x, altura(x, z), z], dist: zoomParaDist(c[2], c[1]), rumo: c[3] || 0, incl: c[4] || 0 };
  }
  // vindo da cidade: o # dela (#x/y/z/distância/rumo/inclinação, com o rumo no sentido do three)
  const h = location.hash.slice(1).split('/').map(Number);
  if (h.length === 6 && h.every(Number.isFinite) && h[3] > 0) return { alvo: h.slice(0, 3), dist: h[3], rumo: -h[4], incl: h[5] };
  // ?predio=<EGID> sem câmera: abre olhando para ele
  const eg = +q.get('predio'), i = eg ? P.findIndex((p) => p.egid === eg) : -1;
  if (i >= 0) return { alvo: [CENTRO[i * 3], altura(CENTRO[i * 3], CENTRO[i * 3 + 2]), CENTRO[i * 3 + 2]], dist: 900, rumo: -12, incl: 55 };
  return null;
}
// vista inicial: o cantão inteiro de sul, a cidade velha na frente, Kleinbasel e Riehen atrás, Bettingen no morro à direita
// (com ?cantao=0, só o recorte: a cidade velha, o Reno e Kleinbasel, a Messe e o porto ao fundo)
const VISTA0 = CANTAO ? { alvo: [3700, 0, -300], dist: 14500, rumo: -8, incl: 42 } : { alvo: [200, 0, 60], dist: 4700, rumo: -12, incl: 50 }; // um pouco a leste: a legenda fica à direita
// tela em pé (telefone): a largura é o limite; afasta até o cantão caber de lado a lado e centra, sem a folga da legenda
if (CANTAO && innerWidth < innerHeight) { const asp = innerWidth / innerHeight; VISTA0.alvo[0] = 2000; VISTA0.dist *= Math.min(3, 1.45 / asp); }
VISTA0.alvo[1] = altura(VISTA0.alvo[0], VISTA0.alvo[2]);
porCamera(camDoLink() || VISTA0);
if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);

// endereço: ?cam=lon,lat,zoom,rumo,inclinação (vírgulas literais, como no mapped.earth) e ?cor= quando não é o ano
let ultURL = '';
function escreverURL(ja) {
  const c = lerCamera(), [lon, lat] = localParaWgs(c.alvo[0], c.alvo[2]);
  const cam = [lon.toFixed(5), lat.toFixed(5), distParaZoom(c.dist, lat).toFixed(2), c.rumo.toFixed(1), c.incl.toFixed(1)].join(',');
  const u = new URLSearchParams(location.search);
  u.delete('cam');
  if (atual === 'ano') u.delete('cor'); else u.set('cor', atual);
  if (anoAtual < ANO_FIM && !tocando) u.set('ano', Math.floor(anoAtual)); else u.delete('ano');
  if (selecionado >= 0 && P[selecionado].egid) u.set('predio', P[selecionado].egid); else u.delete('predio');
  const s = u.toString(), url = `${location.pathname}?${s ? `${s}&` : ''}cam=${cam}`;
  if (url !== ultURL) { ultURL = url; history.replaceState(history.state, '', url); }
  // a volta para a cidade leva esta vista (no # dela, com o rumo no sentido do three)
  const v = $('voltar');
  if (v) v.href = v.href.split('#')[0] + `#${c.alvo.map((x) => x.toFixed(1)).join('/')}/${Math.min(2600, c.dist).toFixed(1)}/${(-c.rumo).toFixed(1)}/${Math.min(86, c.incl).toFixed(1)}`;
  return ja;
}
setInterval(escreverURL, 600);

// ---------- ficha do prédio ----------
const PERIODO = (s) => (LANG === 'de' ? s?.replace('Periode ', '')
  : LANG === 'en' ? s?.replace('Periode vor', 'before').replace('Periode nach', 'after').replace('Periode von', 'from').replace(' bis ', ' to ')
  : s?.replace('Periode vor', 'antes de').replace('Periode nach', 'depois de').replace('Periode von', 'de').replace(' bis ', ' a '));
let selecionado = -1;
const amostra = (a, i) => `<i style="background:${ATRIB[a].classes[ATRIB[a].idx[i]].cor}"></i>`;
function abrirFicha(id) {
  const p = P[id];
  selecionado = id; UP.uSel.value = id;
  $('f-nome').textContent = p.nome || (p.cls ? uso(p.cls).replace(/^\w/, (c) => c.toUpperCase()) : t('Prédio sem registro', 'Unregistered building', 'Gebäude ohne Eintrag'));
  $('f-end').textContent = p.end || t('endereço não registrado', 'no address on record', 'keine Adresse erfasst');
  const L = [];
  L.push([t('Ano', 'Year', 'Baujahr'), amostra('ano', id) + (p.ano ? `${p.ano}` : t('não registrado', 'not on record', 'nicht erfasst'))]);
  if (p.per) L.push([t('Época (GWR)', 'Period (GWR)', 'Bauperiode (GWR)'), PERIODO(p.per)]);
  L.push([t('Andares', 'Floors', 'Geschosse'), amostra('andares', id) + (p.and ?? t('não registrado', 'not on record', 'nicht erfasst'))]);
  if (p.apt) L.push([t('Apartamentos', 'Flats', 'Wohnungen'), p.apt]);
  if (p.alt) L.push([t('Altura', 'Height', 'Höhe'), `${fmt(p.alt)} m`]);
  L.push([t('Uso', 'Use', 'Nutzung'), amostra('uso', id) + (p.cls ? uso(p.cls) : t('não registrado', 'not on record', 'nicht erfasst'))]);
  if (p.prot) L.push([t('Proteção', 'Protection', 'Schutz'), t('patrimônio protegido', 'listed heritage', 'geschützt')]);
  if (p.egid) L.push(['EGID', `<a href="https://map.geo.admin.ch/?lang=${LANG}&layers=ch.bfs.gebaeude_wohnungs_register&swisssearch=${p.egid}" target="_blank" rel="noopener">${p.egid}</a>`]);
  $('f-dl').innerHTML = L.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  $('ficha').hidden = false;
  pedirQuadro();
}
function fecharFicha() { $('ficha').hidden = true; selecionado = -1; UP.uSel.value = -1; pedirQuadro(); }
$('ficha').querySelector('.x').addEventListener('click', fecharFicha);
addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharFicha(); });
const raio = new THREE.Raycaster();
let apertou = null;
canvas.addEventListener('pointerdown', (e) => { apertou = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', (e) => {
  if (!apertou || e.button !== 0 || Math.hypot(e.clientX - apertou[0], e.clientY - apertou[1]) > 5) return;
  const r = canvas.getBoundingClientRect();
  raio.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const pidDe = (h) => h.object.geometry.attributes.pid.getX(h.face.a); // vale para o recorte e para os blocos do cantão
  const hit = raio.intersectObject(predios, true).find((h) => h.object.visible && ANOS_P[pidDe(h)] <= anoAtual); // a caixa escondida não pega o clique
  if (hit) abrirFicha(pidDe(hit)); else fecharFicha();
});
{ const eg = +q.get('predio'); if (eg) { const i = P.findIndex((p) => p.egid === eg); if (i >= 0) abrirFicha(i); } }

// ---------- o cantão fora do recorte (Basel, Riehen e Bettingen): chão de 30 m e prédios em blocos sob demanda ----------
// script/cantao.py → cantao.bin ('CT1\0', f32 x0, f32 z0, f32 passo, u16 nx, u16 nz, nx·nz × i16 altura em dm; as caixas
// do OSM que vêm depois não entram aqui); script/predios_cantao.py → cantao/predios.json (atributos, ids a partir de
// base = o tamanho de predios.json), cantao/blocos.json (índice) e predios/c_<i>_<j>.bin ('PB1\0', i32 ox, i32 oz, malha
// compacta com x e z relativos à origem do bloco). Os prédios usam o mesmo material do recorte: cor por classe, isolar
// uma classe e a linha do tempo valem para eles sem nada a mais
const MAT_CHAO_CANTAO = new THREE.MeshLambertMaterial({ vertexColors: true });
// as ruas do cantão (cantao/r_<k>.webp, script/ruas_cantao.py: máscaras de 2048 px por quadrado de 1 km, asfalto, calçada e
// bonde em R, G e B) num atlas só de 320 px por km (~3 m por pixel) e um canal (cobertura), pintadas no chão de 30 m na cor
// das ruas do recorte; a chave das ruas e o modo escuro valem igual (os mesmos uniforms)
const U_RUAS_C = { uRuasC: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) }, uAtlas: { value: new THREE.Vector4(0, 0, 1, 1) } };
U_RUAS_C.uRuasC.value.needsUpdate = true;
MAT_CHAO_CANTAO.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, U_RUAS_C, { uRuasOn: U_RUAS.uRuasOn, uRua: U_RUAS.uRua, uNivel: U_RUAS.uNivel });
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vP;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform sampler2D uRuasC; uniform vec4 uAtlas; uniform float uRuasOn; uniform vec3 uRua; uniform float uNivel;')
    .replace('#include <color_fragment>', `#include <color_fragment>
  vec2 uvA = (vP.xz - uAtlas.xy) * uAtlas.zw;
  if (uRuasOn > 0.5 && vP.y > uNivel && all(greaterThan(uvA, vec2(0.0))) && all(lessThan(uvA, vec2(1.0))))
    diffuseColor.rgb = mix(diffuseColor.rgb, uRua, texture2D(uRuasC, uvA).r);`);
};
async function ruasCantao() {
  const [ind, ter] = await Promise.all(['data/cantao/ruas.json', 'data/cantao/terreno.json'].map((u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
  if (!ind || !ter) return;
  const org = new Map(ter.quadrados.map((q) => [q.k, q])), qs = ind.quadrados.map((q) => org.get(q.k)).filter(Boolean);
  if (!qs.length) return;
  const S = 320, X0 = Math.min(...qs.map((q) => q.x0)), Z0 = Math.min(...qs.map((q) => q.z0));
  const W = (Math.max(...qs.map((q) => q.x0)) + 1000 - X0) / 1000 * S, H = (Math.max(...qs.map((q) => q.z0)) + 1000 - Z0) / 1000 * S;
  const cv = new OffscreenCanvas(W, H), ctx = cv.getContext('2d');
  // uma máscara de cada vez, já reduzida na decodificação (54 × 2048² inteiras dariam ~850 MB)
  for (let i = 0; i < qs.length; i += 4) await Promise.all(qs.slice(i, i + 4).map(async (q) => {
    const blob = await fetch(`data/cantao/r_${q.k}.webp`).then((r) => (r.ok ? r.blob() : null)).catch(() => null); if (!blob) return;
    const bm = await createImageBitmap(blob, { resizeWidth: S, resizeHeight: S, resizeQuality: 'high' });
    ctx.drawImage(bm, Math.round((q.x0 - X0) / 1000 * S), Math.round((q.z0 - Z0) / 1000 * S)); bm.close();
  }));
  const rgba = ctx.getImageData(0, 0, W, H).data, um = new Uint8Array(W * H);
  for (let k = 0; k < um.length; k++) um[k] = Math.min(255, (rgba[k * 4] + rgba[k * 4 + 1] + rgba[k * 4 + 2]) * 1.4); // como no recorte
  const tx = new THREE.DataTexture(um, W, H, THREE.RedFormat, THREE.UnsignedByteType);
  tx.onUpdate = () => { tx.image.data = null; }; // na GPU basta: solta os 10 MB em JS
  tx.unpackAlignment = 1; tx.magFilter = THREE.LinearFilter; tx.minFilter = THREE.LinearMipmapLinearFilter; tx.generateMipmaps = true; tx.anisotropy = 8; tx.needsUpdate = true;
  U_RUAS_C.uRuasC.value.dispose(); U_RUAS_C.uRuasC.value = tx; U_RUAS_C.uAtlas.value.set(X0, Z0, 1 / (W / S * 1000), 1 / (H / S * 1000));
  ESTADO_CANTAO.ruas = qs.length; pedirQuadro();
}
const ESTADO_CANTAO = { chao: false, predios: 0, blocos: 0, carregados: 0, caixas: 0, trisCaixas: 0, trisDetalhe: 0, soltos: 0 };
let BLOCOS_C = null; const blocosC = new Map(); let baixandoC = 0, tBlocosC = 0;
async function carregarCantao() {
  const [rc, attr, idxC, cxBuf] = await Promise.all([
    fetch('data/cantao.bin').then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
    fetch('data/cantao/predios.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch('data/cantao/blocos.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch('data/cantao/caixas.bin').then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
  ]);
  if (rc) { // chão: uma malha por faixa de 1 km (o frustum descarta o que fica fora), sem as células que o relevo fino cobre
    const dv = new DataView(rc), x0 = dv.getFloat32(4, true), z0 = dv.getFloat32(8, true), PASSO = dv.getFloat32(12, true), nx = dv.getUint16(16, true), nz = dv.getUint16(18, true);
    const h = new Int16Array(rc.slice(20, 20 + nx * nz * 2)), Y = (i, j) => h[j * nx + i], faixas = new Map();
    alturaC = (x, z) => { // o chão de 30 m como desenhado (bilinear nas células; null fora da grade ou sem dado)
      const fx = (x - x0) / PASSO, fz = (z0 - z) / PASSO, i = Math.floor(fx), j = Math.floor(fz);
      if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) return null;
      const a = Y(i, j), b = Y(i + 1, j), d = Y(i, j + 1), e = Y(i + 1, j + 1); if (a === -32768 || b === -32768 || d === -32768 || e === -32768) return null;
      const u = fx - i, v = fz - j; return ((a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + e * u) * v) / 10;
    };
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = Y(i, j), b = Y(i + 1, j), d = Y(i, j + 1), e = Y(i + 1, j + 1);
      if (a === -32768 || b === -32768 || d === -32768 || e === -32768) continue;
      const xa = x0 + i * PASSO, za = z0 - j * PASSO;
      // fica de fora só a célula que o relevo fino cobre inteira: a que pega a borda dele entra (sem ela sobrava uma fresta
      // de até 30 m, a linha escura do fundo no modo escuro), com os cantos de dentro 1,5 m abaixo, escondidos sob o relevo
      const dn = [CH.dentro(xa, za), CH.dentro(xa + PASSO, za), CH.dentro(xa, za - PASSO), CH.dentro(xa + PASSO, za - PASSO)];
      if (dn.every(Boolean) && CH.dentro(xa + PASSO / 2, za - PASSO / 2)) continue;
      const k = Math.floor(xa / 1000) * 100 + Math.floor(za / 1000); if (!faixas.has(k)) faixas.set(k, { pos: [], cor: [] });
      const F = faixas.get(k), P4 = [[xa, a / 10, za], [xa + PASSO, b / 10, za], [xa, d / 10, za - PASSO], [xa + PASSO, e / 10, za - PASSO]];
      const Y0 = P4.map((p) => p[1]); dn.forEach((s, v) => { if (s) P4[v][1] -= 1.5; });
      for (const v of [0, 1, 2, 1, 3, 2]) { F.pos.push(...P4[v]); const c = Y0[v] < NIVEL_RENO ? COR_AGUA : COR_CHAO; F.cor.push(c.r, c.g, c.b); } // face para cima
    }
    MAT_CHAO_CANTAO.color.setScalar(document.body.classList.contains('escuro') ? 0.17 : 1); // o tema já foi escolhido
    for (const F of faixas.values()) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(F.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(F.cor, 3)); g.computeVertexNormals();
      const m = new THREE.Mesh(g, MAT_CHAO_CANTAO); m.name = 'cantão (chão)'; m.receiveShadow = true; m.matrixAutoUpdate = false; cena.add(m);
    }
    ESTADO_CANTAO.chao = true;
    arvoresCantao().catch((e) => console.warn('árvores do cantão', e));
    ruasCantao().catch((e) => console.warn('ruas do cantão', e));
  }
  if (!attr || !idxC || attr.base !== P.length) return; // atributos de outra versão de predios.json: os ids não batem
  for (const a of attr.predios) { texAno.image.data[P.length * 4] = a.ano || 0; P.push(a); } // o ano de cada um na textura da linha do tempo
  texAno.needsUpdate = true;
  ANOS_P = Float32Array.from(P, (p) => p.ano || ANO_FIM);
  indexar(); pintar(); porAno(anoAtual, { slider: false }); // legenda, contagem e cores com o cantão
  BLOCOS_C = idxC.blocos.map((b) => ({ ...b, cx: (b.x0 + b.x1) / 2, cz: (b.z0 + b.z1) / 2, r: Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2 }));
  Object.assign(ESTADO_CANTAO, { predios: attr.predios.length, blocos: BLOCOS_C.length });
  if (cxBuf) caixasCantao(cxBuf);
  // ?predio=<EGID> de um prédio do cantão: a ficha abre já (a malha vem com o bloco) e, sem câmera no link, vai até o bloco
  const eg = +q.get('predio');
  if (eg && selecionado < 0) {
    const i = P.findIndex((p) => p.egid === eg), b = i >= 0 && BLOCOS_C.find((x) => x.ids.includes(i));
    if (i >= 0) abrirFicha(i);
    if (b && !q.get('cam')) porCamera({ alvo: [b.cx, altura(b.cx, b.cz), b.cz], dist: 900, rumo: -12, incl: 55 });
  }
  pedirQuadro();
}
// ---- de longe, caixas: a planta de cada prédio (cantao/caixas.bin, script/predios_cantao.py: u32 n; por prédio i16 base e
// i16 topo em 1/16 m, u16 id, u16 np, np × (i16 x, i16 z) em 0,5 m) extrudada até o telhado (o percentil 85 da malha).
// Uma malha por bloco de 300 m, com o mesmo material e o mesmo pid: cor por classe, isolar e linha do tempo valem igual.
// ~1/4 dos triângulos da malha com telhado, que só chega (e fica) nos blocos perto do alvo da câmera
let CAIXAS_OK = false;
function caixasCantao(buf) {
  const blocoDe = new Map(); for (const b of BLOCOS_C) for (const id of b.ids) blocoDe.set(id, b);
  const dv = new DataView(buf), n = dv.getUint32(0, true), lotes = new Map(), base = texAno.image.data, v2 = [];
  let o = 4, nc = 0;
  for (let a = 0; a < n; a++) {
    const y0 = dv.getInt16(o, true) / 16, y1 = dv.getInt16(o + 2, true) / 16, id = dv.getUint16(o + 4, true), np = dv.getUint16(o + 6, true); o += 8;
    v2.length = 0; for (let k = 0; k < np; k++, o += 4) v2.push(new THREE.Vector2(dv.getInt16(o, true) / 2, dv.getInt16(o + 2, true) / 2));
    const b = blocoDe.get(id); if (!b || np < 3) continue;
    if (!lotes.has(b)) lotes.set(b, { pos: [], pid: [], idx: [] });
    const L = lotes.get(b);
    let area = 0; for (let k = 0; k < np; k++) { const A = v2[k], C = v2[(k + 1) % np]; area += A.x * C.y - C.x * A.y; }
    if (area > 0) v2.reverse(); // z = −norte: com a área negativa as paredes abaixo olham para fora
    for (let k = 0; k < np; k++) {
      const A = v2[k], C = v2[(k + 1) % np], i0 = L.pos.length / 3;
      L.pos.push(A.x, y0, A.y, C.x, y0, C.y, C.x, y1, C.y, A.x, y1, A.y); L.pid.push(id, id, id, id);
      L.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    }
    const i0 = L.pos.length / 3;
    for (const q of v2) { L.pos.push(q.x, y1, q.y); L.pid.push(id); }
    for (const [t0, t1, t2] of THREE.ShapeUtils.triangulateShape(v2, [])) {
      const A = v2[t0], B = v2[t1], C = v2[t2], ny = (B.y - A.y) * (C.x - A.x) - (B.x - A.x) * (C.y - A.y); // telhado para cima
      L.idx.push(i0 + t0, ...(ny >= 0 ? [i0 + t1, i0 + t2] : [i0 + t2, i0 + t1]));
    }
    if (base[id * 4 + 3] < 0.5 || y0 < base[id * 4 + 1]) { base[id * 4 + 1] = y0; base[id * 4 + 3] = 1; } // a base, para a linha do tempo
    nc++;
  }
  texAno.needsUpdate = true;
  for (const [b, L] of lotes) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(L.pos, 3)); g.setAttribute('pid', new THREE.Float32BufferAttribute(L.pid, 1));
    g.setIndex(L.idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material); m.name = 'prédios do cantão (caixas)'; m.castShadow = m.receiveShadow = true; m.customDepthMaterial = matSombra; m.matrixAutoUpdate = false;
    m.visible = !blocosC.has(b.k); predios.add(m); b.caixa = m; ESTADO_CANTAO.trisCaixas += L.idx.length / 3;
  }
  ESTADO_CANTAO.caixas = nc; CAIXAS_OK = true;
  renderer.shadowMap.needsUpdate = true; pedirQuadro();
}
// as árvores do cadastro no cantão (cantao/arvores.bin, script/arvores.py --cantao: N × f32 [x, z, altura, copa], N × u8 classe,
// N × f32 chão), as mesmas bolas de maquete, só que de 20 triângulos (são 21 mil), apoiadas no chão de 30 m que se vê
let alturaC = null;
async function arvoresCantao() {
  const [m, bin] = await Promise.all([fetch('data/cantao/arvores.json').then((r) => (r.ok ? r.json() : null)), fetch('data/cantao/arvores.bin').then((r) => (r.ok ? r.arrayBuffer() : null))]);
  if (!m || !bin) return;
  const N = m.n, f32 = new Float32Array(bin, 0, N * 4), vivas = [];
  for (let i = 0; i < N; i++) {
    const x = f32[i * 4], z = f32[i * 4 + 1]; if (CH.dentro(x, z)) continue; // no recorte já há as do cadastro de lá
    const y = alturaC?.(x, z); if (y === null || y === undefined || y < NIVEL_RENO + 0.3) continue;
    vivas.push([x, z, f32[i * 4 + 2], f32[i * 4 + 3], y]);
  }
  arvores.push(bolasDeArvore(vivas, 0, 'árvores do cantão'));
  ESTADO_CANTAO.arvores = vivas.length; renderer.shadowMap.needsUpdate = true; pedirQuadro();
}
async function carregarBlocoC(b) {
  const buf = await baixaBin(`data/predios/${b.k}.bin`);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 3)) !== 'PB1') throw new Error('não é um bloco de prédios');
  if (!b.pedido || blocosC.has(b.k)) return; // a câmera já foi embora enquanto baixava (ou foi e voltou: outro download já pôs a malha)
  const dv = new DataView(buf), ox = dv.getInt32(4, true), oz = dv.getInt32(8, true);
  const { q16: qq, ids16: ids } = sopaDe(decodifica(buf.slice(12), 4, 2), P.length), nV = ids.length;
  const pos = new Float32Array(nV * 3), pid = new Float32Array(nV), base = texAno.image.data;
  for (let v = 0; v < nV; v++) {
    const id = ids[v], y = qq[v * 3 + 1] / meta.escala - (P[id].dz || 0);
    pos[v * 3] = qq[v * 3] / meta.escala + ox; pos[v * 3 + 1] = y; pos[v * 3 + 2] = qq[v * 3 + 2] / meta.escala + oz; pid[v] = id;
    if (base[id * 4 + 3] < 0.5 || y < base[id * 4 + 1]) { base[id * 4 + 1] = y; base[id * 4 + 3] = 1; } // A marca "já tem base"
  }
  texAno.needsUpdate = true; // a cota da base: na linha do tempo o prédio sobe do chão dele (Riehen e Bettingen estão no morro)
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('pid', new THREE.BufferAttribute(pid, 1)); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, material); m.name = 'prédios do cantão'; m.castShadow = m.receiveShadow = true; m.customDepthMaterial = matSombra; m.matrixAutoUpdate = false;
  predios.add(m); blocosC.set(b.k, m); if (b.caixa) b.caixa.visible = false; // a caixa sai só quando o detalhe já está na cena
  ESTADO_CANTAO.carregados = blocosC.size; ESTADO_CANTAO.trisDetalhe += nV / 3;
  renderer.shadowMap.needsUpdate = true; pedirQuadro();
}
function soltarBlocoC(b) { // volta à caixa e devolve a malha detalhada (GPU e JS); se a câmera voltar, baixa de novo (do cache)
  const m = blocosC.get(b.k); b.pedido = false;
  if (!m) return;
  if (b.caixa) b.caixa.visible = true;
  predios.remove(m); m.geometry.dispose(); blocosC.delete(b.k);
  ESTADO_CANTAO.carregados = blocosC.size; ESTADO_CANTAO.trisDetalhe -= m.geometry.attributes.position.count / 3; ESTADO_CANTAO.soltos++;
  renderer.shadowMap.needsUpdate = true; pedirQuadro();
}
// a cada 0,3 s: com as caixas, os blocos com telhado são os que estão a menos de RAIO_DET do alvo (até a borda do bloco), que
// cresce com a distância da câmera (de perto pouco chão aparece; a mais de 6 km nada pede detalhe: só caixas), do mais perto
// para o mais longe, três downloads de cada vez; os que ficam a mais de 1,4 × RAIO_DET + 200 m voltam a ser caixa. Sem as
// caixas (arquivo ausente), o de antes: tudo o que a vista alcança, e fica
const raioDet = (d) => (d > 6000 ? 0 : THREE.MathUtils.clamp(d * 0.55, 700, 2000));
function blocosSobDemanda(agora) {
  if (!BLOCOS_C || agora - tBlocosC < 300) return;
  tBlocosC = agora;
  const tg = controls.target, d = camera.position.distanceTo(tg), dist = (b) => Math.hypot(b.cx - tg.x, b.cz - tg.z) - b.r;
  const R = CAIXAS_OK ? raioDet(d) : Math.max(1800, d * 1.3);
  if (CAIXAS_OK) for (const b of BLOCOS_C) if (b.pedido && dist(b) > R * 1.4 + 200) soltarBlocoC(b);
  if (baixandoC >= 3) return;
  const fila = BLOCOS_C.filter((b) => !b.pedido && dist(b) < R).sort((a, b) => dist(a) - dist(b));
  for (const b of fila.slice(0, 3 - baixandoC)) {
    b.pedido = true; baixandoC++;
    carregarBlocoC(b).catch((e) => { b.pedido = false; console.warn('bloco do cantão', b.k, e); }).finally(() => { baixandoC--; });
  }
}

// ---------- chaves ----------
$('c-arvores').addEventListener('change', (e) => { for (const a of arvores) a.visible = e.target.checked; renderer.shadowMap.needsUpdate = true; pedirQuadro(); });
$('c-ruas').addEventListener('change', (e) => { window.ruasMaquete(e.target.checked); pedirQuadro(); });

// ---------- modo escuro: mesa preta, ruas e água escuras, luz mais baixa; guardado no navegador, ?tema=escuro no link ----------
const RUA_CLARA = COR_RUA.clone();
function tema(escuro) {
  document.body.classList.toggle('escuro', escuro);
  $('tema').setAttribute('aria-pressed', escuro); $('tema').textContent = escuro ? '☀' : '☾';
  FUNDO.set(escuro ? '#16171b' : '#f1efea'); cena.fog.color.copy(FUNDO);
  CH.malha.traverse((m) => { if (m.isMesh) m.material.color.setScalar(escuro ? 0.17 : 1); });
  MAT_CHAO_CANTAO.color.setScalar(escuro ? 0.17 : 1);
  COR_RUA.copy(escuro ? new THREE.Color('#3a3d45') : RUA_CLARA);
  MAT_AGUA?.color.set(escuro ? '#26415a' : '#86b4d3');
  hemi.intensity = escuro ? 1.2 : 1.75; hemi.groundColor.set(escuro ? 0x2a2a30 : 0xb8b2a6);
  try { localStorage.setItem('basel-tema', escuro ? 'escuro' : 'claro'); } catch { /* sem armazenamento */ }
  pedirQuadro();
}
$('tema').addEventListener('click', () => tema(!document.body.classList.contains('escuro')));
{ let g = null; try { g = localStorage.getItem('basel-tema'); } catch { /* */ }
  const pedido = q.get('tema') || g; tema(pedido ? pedido === 'escuro' : matchMedia('(prefers-color-scheme: dark)').matches); }

// ---------- laço: desenha só quando algo muda (a câmera, a cor, a ficha) ----------
controls.addEventListener('change', () => { SOMBRA.tMexeu = performance.now(); pedirQuadro(); });
function sombraSegue(agora) {
  const s = sombraPara(controls.target, camera.position.distanceTo(controls.target));
  if (s.x === SOMBRA.x && s.z === SOMBRA.z && s.r === SOMBRA.r) return;
  if (agora - SOMBRA.tMexeu > 250) aplicarSombra(s); // só com a câmera parada: um passe de sombra com 2 milhões de triângulos
}
function ajustar() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); pedirQuadro();
}
addEventListener('resize', ajustar);
ajustar();
// o alvo não sai do relevo: o retângulo do cantão (contorno em fronteira.json), ou o do recorte com ?cantao=0
const LIM = CANTAO ? { x0: -2650, x1: 7850, z0: -4780, z1: 4360 } : { x0: -2600, x1: 2600, z0: -2600, z1: 2600 };
renderer.shadowMap.needsUpdate = true;
renderer.setAnimationLoop((agora) => {
  controls.update();
  const tg = controls.target;
  if (tg.x < LIM.x0 || tg.x > LIM.x1 || tg.z < LIM.z0 || tg.z > LIM.z1) { const dx = THREE.MathUtils.clamp(tg.x, LIM.x0, LIM.x1) - tg.x, dz = THREE.MathUtils.clamp(tg.z, LIM.z0, LIM.z1) - tg.z; tg.x += dx; tg.z += dz; camera.position.x += dx; camera.position.z += dz; }
  blocosSobDemanda(agora);
  sombraSegue(agora);
  if (!sujo) return;
  sujo = false;
  const d = camera.position.distanceTo(tg);
  camera.near = Math.max(1, d / 200); camera.far = Math.max(12000, d * 6); camera.updateProjectionMatrix();
  cena.fog.near = Math.max(6000, d * 1.3); cena.fog.far = Math.max(14000, d * 3); // de longe o cantão inteiro fica nítido
  renderer.render(cena, camera);
});

barra(1);
requestAnimationFrame(() => requestAnimationFrame(() => {
  $('carregando').classList.add('fora');
  window.mapa = { THREE, camera, controls, P, CENTRO, ATRIB, abrirFicha, fecharFicha, lerCamera, porCamera, escreverURL, altura, renderer, cena, ids16, cantao: ESTADO_CANTAO };
  window.mapaPronto = true;
  if (CANTAO) setTimeout(() => carregarCantao().catch((e) => console.warn('cantão', e)), 400); // depois da abertura
}));
