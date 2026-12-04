// Basel como maquete (mapa.html), inspirada em mapped.earth: os mesmos prédios, relevo, ruas e Reno da cidade (cidade.js),
// sem foto nem céu, em cores chapadas por um atributo do GWR (ano de construção, andares ou uso), com legenda que isola
// uma classe, ficha do prédio ao clicar e a câmera no endereço (?cam=lon,lat,zoom,rumo,inclinação, como no mapped.earth).
// Reaproveita compacta.js (malhas), blocos.js (prédios e chão em blocos descartáveis) e chao.js (relevo e altura do chão).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { decodifica, baixaBin } from './compacta.js';
import { ordenarPorBloco, permutar, malhasPorBloco } from './blocos.js';
import { criarChao } from './chao.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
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
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false; // a luz não muda: a sombra é desenhada uma vez (e quando algo liga ou desliga)
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); addEventListener('pointerup', () => location.reload(), { once: true }); });
const FUNDO = new THREE.Color('#f1efea');
const cena = new THREE.Scene();
cena.background = FUNDO;
cena.fog = new THREE.Fog(FUNDO, 6000, 14000); // só apaga a borda do relevo, bem longe

// fov de 36,87° (o do MapLibre/Mapbox): com ele o zoom do ?cam vale o mesmo que lá
const FOV = 2 * THREE.MathUtils.radToDeg(Math.atan(1 / 3));
const camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 2, 30000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.1;
controls.screenSpacePanning = false;
controls.zoomToCursor = true;
controls.minDistance = 40;
controls.maxDistance = 14000;
controls.maxPolarAngle = THREE.MathUtils.degToRad(80);
controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }; // como num mapa (e na cidade)
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };

// luz de maquete: céu branco forte (sombras claras, nada preto) e um sol de sudoeste a ~48°, com sombra macia
const hemi = new THREE.HemisphereLight(0xffffff, 0xb8b2a6, 1.75);
const sol = new THREE.DirectionalLight(0xfffaf0, 2.1);
cena.add(hemi, sol, sol.target);
const REC = (() => { const [e0, n0, e1, n1] = meta.recorte_lv95; return { x0: e0 - OE, x1: e1 - OE, z0: -(n1 - ON), z1: -(n0 - ON) }; })();
const CX = (REC.x0 + REC.x1) / 2, CZ = (REC.z0 + REC.z1) / 2;
{
  const dir = new THREE.Vector3(-0.55, 1.15, 0.62).normalize(); // de sudoeste (−x = oeste, +z = sul), alto
  sol.target.position.set(CX, 0, CZ);
  sol.position.copy(sol.target.position).addScaledVector(dir, 3000);
  sol.castShadow = true;
  sol.shadow.mapSize.set(4096, 4096);
  const r = Math.hypot(REC.x1 - REC.x0, REC.z1 - REC.z0) / 2 + 40; // cobre o recorte inteiro em qualquer giro
  Object.assign(sol.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1000, far: 5200 });
  sol.shadow.bias = -0.0005;
  sol.shadow.normalBias = 0.8;
  sol.shadow.radius = 3;
}

// ---------- chão: o relevo de chao.js, repintado em cores chapadas, com as ruas da máscara (ruas_a.webp) ----------
barra(0.6);
const CH = await criarChao(THREE, { meta, ruas, orto: { chao() {} }, nivelReno: NIVEL_RENO, binTerreno, fora: FRONTEIRA?.fora });
const altura = CH.altura;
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
}
// o Reno: o contorno do OSM (reno.json) em azul chapado, rente ao nível do relevo que já é água
{
  const forma = (a) => { const v = []; for (let i = 0; i < a.length; i += 2) v.push(new THREE.Vector2(a[i], -a[i + 1])); return new THREE.Shape(v); };
  const geos = reno.aneis.map((a) => new THREE.ShapeGeometry(forma(a)));
  const mat = new THREE.MeshLambertMaterial({ color: COR_AGUA, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  for (const g of geos) {
    g.rotateX(-Math.PI / 2); // (x, −z) do Shape → (x, 0, z)
    const m = new THREE.Mesh(g, mat); m.position.y = NIVEL_RENO - 0.6; m.receiveShadow = true; m.name = 'Reno'; cena.add(m);
  }
}

// ---------- prédios (mesma decodificação de cidade.js) ----------
barra(0.72);
const nVert = meta.n_tris * 3;
const ids16 = new Uint16Array(nVert);
let q16 = new Int16Array(nVert * 3);
{
  const { cols: [cx, cy, cz, cid], idx } = decodifica(bin, 4, 2);
  bin = null;
  // sólidos do avesso (z = −norte espelha o LV95) e abertos: desvira pelo volume e confere pelo telhado, como em cidade.js
  const vol = new Float64Array(P.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    vol[cid[a]] += cx[a] * (cy[b] * cz[c] - cz[b] * cy[c]) - cy[a] * (cx[b] * cz[c] - cz[b] * cx[c]) + cz[a] * (cx[b] * cy[c] - cy[b] * cx[c]);
  }
  const y0 = new Int32Array(P.length).fill(1 << 30), y1 = new Int32Array(P.length).fill(-(1 << 30)), topo = new Float64Array(P.length);
  for (let v = 0; v < idx.length; v++) { const k = idx[v], id = cid[k]; if (cy[k] < y0[id]) y0[id] = cy[k]; if (cy[k] > y1[id]) y1[id] = cy[k]; }
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2], id = cid[a];
    if ((cy[a] + cy[b] + cy[c]) / 3 < y0[id] + 0.66 * (y1[id] - y0[id])) continue;
    topo[id] += (cz[b] - cz[a]) * (cx[c] - cx[a]) - (cx[b] - cx[a]) * (cz[c] - cz[a]);
  }
  const gira = new Uint8Array(P.length);
  for (let i = 0; i < P.length; i++) { const g = vol[i] < 0, tt = g ? -topo[i] : topo[i]; gira[i] = tt < -1024 ? !g : g; }
  for (let v = 0; v < nVert; v++) {
    const r = v % 3, k0 = idx[v - r];
    const k = gira[cid[k0]] && r ? idx[v - r + 3 - r] : idx[v];
    q16[v * 3] = cx[k]; q16[v * 3 + 1] = cy[k]; q16[v * 3 + 2] = cz[k]; ids16[v] = cid[k];
  }
}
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

// cor de cada prédio numa textura (um texel por prédio): trocar o atributo reescreve 12 mil texels, não 3 milhões de vértices
const TW = 128, TH = Math.ceil(P.length / TW);
const texCor = new THREE.DataTexture(new Uint8Array(TW * TH * 4), TW, TH, THREE.RGBAFormat);
texCor.colorSpace = THREE.SRGBColorSpace; texCor.magFilter = texCor.minFilter = THREE.NearestFilter; texCor.generateMipmaps = false;
const UP = { uCores: { value: texCor }, uTW: { value: new THREE.Vector2(TW, TH) }, uSel: { value: -1 } };
const material = new THREE.MeshLambertMaterial({ flatShading: true });
material.onBeforeCompile = (s) => {
  Object.assign(s.uniforms, UP);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float pid; uniform sampler2D uCores; uniform vec2 uTW; uniform float uSel; varying vec3 vCorP;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec2 uvC = (vec2(mod(pid, uTW.x), floor(pid / uTW.x)) + 0.5) / uTW;
  vCorP = texture2D(uCores, uvC).rgb;
  if (abs(pid - uSel) < 0.5) vCorP = mix(vCorP, vec3(0.012, 0.010, 0.008), 0.72);`);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vCorP;')
    .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = vCorP;');
};
const predios = new THREE.Group(); predios.name = 'prédios';
for (const m of malhasPorBloco(THREE, geo, material, BLOCOS, posicoes, 'prédios')) { m.castShadow = m.receiveShadow = true; predios.add(m); }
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
const SEM = '#cfcbc2'; // sem registro: cinza, desenhado igual mas sem cor
const sem = () => ({ k: 'sem', rot: t('sem registro', 'no record', 'nicht erfasst'), cor: SEM });
// cada atributo: classes na ordem da legenda (com a cor) e classe(p) → índice da classe
const ATRIB = {
  ano: (() => {
    // épocas de Basel: a cidade dentro das muralhas, a derrubada delas (1859) e a cidade que cresce em volta, as duas guerras,
    // o pós-guerra, a cidade do carro, e a de agora
    const B = [
      [-Infinity, 1800, t('antes de 1800', 'before 1800', 'vor 1800'), t('a cidade das muralhas', 'the walled town', 'die ummauerte Stadt'), '#7a1f17'],
      [1800, 1860, '1800–1859', t('antes de derrubarem as muralhas', 'before the walls came down', 'bevor die Mauern fielen'), '#ae3420'],
      [1860, 1900, '1860–1899', t('a cidade sai das muralhas', 'the town spills out', 'die Stadt wächst hinaus'), '#d55a2b'],
      [1900, 1919, '1900–1918', t('até a Grande Guerra', 'up to the Great War', 'bis zum Ersten Weltkrieg'), '#ec8b3e'],
      [1919, 1946, '1919–1945', t('entreguerras e guerra', 'interwar and war', 'Zwischenkriegszeit und Krieg'), '#f4bd5e'],
      [1946, 1961, '1946–1960', t('pós-guerra', 'post-war', 'Nachkriegszeit'), '#eadf94'],
      [1961, 1981, '1961–1980', t('a cidade do carro', 'the car city', 'die Autostadt'), '#a6d0a3'],
      [1981, 2001, '1981–2000', '', '#5ea7b6'],
      [2001, Infinity, t('desde 2001', 'since 2001', 'seit 2001'), '', '#2c6c9e'],
    ];
    const classes = B.map(([, , rot, sub, cor]) => ({ rot, sub, cor })).concat(sem());
    return { classes, classe: (p) => { if (!p.ano) return B.length; return B.findIndex(([a, b]) => p.ano >= a && p.ano < b); } };
  })(),
  andares: (() => {
    const B = [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 10], [11, 99]];
    const cores = ['#eef3c4', '#cfe8b0', '#9fd5a8', '#6cc0aa', '#43a5ae', '#2f86a8', '#2d659b', '#2c4685', '#262a63'];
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
for (const a of Object.values(ATRIB)) {
  a.idx = Uint8Array.from(P, (p) => a.classe(p));
  a.n = new Uint32Array(a.classes.length);
  for (const i of a.idx) a.n[i]++;
  for (const c of a.classes) c.rgb = new THREE.Color(c.cor);
}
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

// ---------- árvores: bolas verdes de maquete (cadastro de data.bs.ch + extras do OSM, arvores.bin) ----------
let arvores = null;
if (arvMeta && arvBin) {
  const N = arvMeta.n, f32 = new Float32Array(arvBin, 0, N * 4), L = [];
  for (let i = 0; i < N; i++) L.push([f32[i * 4], f32[i * 4 + 1], f32[i * 4 + 2], f32[i * 4 + 3]]);
  arvMeta.extras.forEach(([x, z], i) => { const h = 7 + ((i * 7919) % 97) / 97 * 8; L.push([x, z, h, h * 0.7]); });
  const vivas = L.filter(([x, z]) => CH.dentro(x, z) && altura(x, z) > NIVEL_RENO + 0.3);
  const g = new THREE.IcosahedronGeometry(1, 1);
  const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), vivas.length);
  const M = new THREE.Matrix4(), v = new THREE.Vector3(), s = new THREE.Vector3(), qq = new THREE.Quaternion(), c = new THREE.Color();
  // verde-sálvia claro: não compete com as cores dos prédios (o verde de 1961–1980, a rampa dos andares)
  const verdes = ['#c9d6b8', '#c2d1b0', '#ced9bf', '#bccbaa'].map((x) => new THREE.Color(x));
  vivas.forEach(([x, z, h, d], i) => {
    const r = Math.max(1.4, Math.min(7, (d || h * 0.6) / 2.4)), hh = Math.max(4, Math.min(30, h || 8));
    s.set(r, Math.max(r, hh * 0.42), r);
    M.compose(v.set(x, altura(x, z) + hh - s.y, z), qq, s);
    m.setMatrixAt(i, M); m.setColorAt(i, c.copy(verdes[i % verdes.length]));
  });
  m.castShadow = true; m.receiveShadow = true; m.name = 'árvores';
  cena.add(m); arvores = m;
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
// vista inicial: de sul, a cidade velha na frente, o Reno e Kleinbasel atrás, a Messe e o porto ao fundo
const VISTA0 = { alvo: [200, 0, 60], dist: 4700, rumo: -12, incl: 50 }; // um pouco a leste: a legenda fica à direita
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
  const hit = raio.intersectObject(predios, true)[0];
  if (hit) abrirFicha(ids16[hit.face.a]); else fecharFicha();
});
{ const eg = +q.get('predio'); if (eg) { const i = P.findIndex((p) => p.egid === eg); if (i >= 0) abrirFicha(i); } }

// ---------- chaves ----------
$('c-arvores').addEventListener('change', (e) => { if (arvores) arvores.visible = e.target.checked; renderer.shadowMap.needsUpdate = true; pedirQuadro(); });
$('c-ruas').addEventListener('change', (e) => { window.ruasMaquete(e.target.checked); pedirQuadro(); });

// ---------- laço: desenha só quando algo muda (a câmera, a cor, a ficha) ----------
controls.addEventListener('change', pedirQuadro);
function ajustar() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); pedirQuadro();
}
addEventListener('resize', ajustar);
ajustar();
const LIM = 2600; // o alvo não sai do relevo
renderer.shadowMap.needsUpdate = true;
renderer.setAnimationLoop(() => {
  controls.update();
  const tg = controls.target;
  if (Math.abs(tg.x) > LIM || Math.abs(tg.z) > LIM) { const dx = THREE.MathUtils.clamp(tg.x, -LIM, LIM) - tg.x, dz = THREE.MathUtils.clamp(tg.z, -LIM, LIM) - tg.z; tg.x += dx; tg.z += dz; camera.position.x += dx; camera.position.z += dz; }
  if (!sujo) return;
  sujo = false;
  const d = camera.position.distanceTo(tg);
  camera.near = Math.max(1, d / 200); camera.far = Math.max(12000, d * 6); camera.updateProjectionMatrix();
  renderer.render(cena, camera);
});

barra(1);
requestAnimationFrame(() => requestAnimationFrame(() => {
  $('carregando').classList.add('fora');
  window.mapa = { THREE, camera, controls, P, CENTRO, ATRIB, abrirFicha, fecharFicha, lerCamera, porCamera, escreverURL, altura, renderer, cena, ids16 };
  window.mapaPronto = true;
}));
