// Prévia da abertura (2026-12-04; maquete desde 2026-12-15): enquanto cidade.js baixa e monta as malhas finas (11 MB de
// prédios, 10 MB de relevo), a cidade aparece em ~1 s no mesmo enquadramento, desenhada como a maquete (mapa.html): o
// relevo de 5 m (relevo.bin, 0,7 MB) em papel, o Reno em azul chapado (reno.json), as ruas em branco (ruas_a.webp, a
// mesma máscara que chao.js pede depois, já no cache) e os prédios em bloco (caixas.bin, ~0,4 MB: a planta de cada um,
// extrudada até a altura do telhado; script/caixas.py) subindo do chão na ordem do ano de construção, com a cor da
// época (epocas.js, a legenda da maquete). Num canvas próprio, por baixo do véu de carga; a câmera gira devagar. Quando a
// cidade completa fica pronta, cidade.js chama previa.fechar(): o canvas some num esmaecer e a cidade ganha vida.
// Sem await no topo: cidade.js importa este módulo primeiro e segue baixando o resto em paralelo.
import * as THREE from 'three';
import { baixaJSON } from './rede.js';
import { corDoAno } from './epocas.js';

// predios.json (os anos) é baixado uma vez só, aqui: cidade.js usa a mesma promessa, com ou sem prévia
export const metaPredios = baixaJSON('data/predios.json');

const q = new URLSearchParams(location.search);
const ligada = q.get('previa') !== '0' && !q.get('cam') && !document.documentElement.classList.contains('sem-previa');
const cv = document.createElement('canvas');
let renderer = null, raf = 0, fechada = false;

// as cores da maquete (mapa.js)
const FUNDO = '#f1efea', COR_CHAO = new THREE.Color('#e6e2d8'), COR_AGUA = new THREE.Color('#86b4d3'), COR_RUA = new THREE.Color('#fbfaf6');
const NIVEL_RENO = 2.3; // m acima da base: abaixo disso o relevo é água (o mesmo corte de cidade.js e mapa.js)
const SUBIDA = 3200; // ms para a cidade inteira subir, do mais antigo ao mais novo

async function montar() {
  const [meta, rel, reno] = await Promise.all([
    fetch('data/ortofoto/ortofoto.json').then((r) => r.json()),
    fetch('data/relevo.bin').then((r) => r.arrayBuffer()),
    fetch('data/reno.json').then((r) => r.json()).catch(() => null),
  ]);
  if (fechada) return;
  const cena = new THREE.Scene();
  cena.background = new THREE.Color(FUNDO); cena.fog = new THREE.Fog(FUNDO, 1400, 4200);

  // ---------- chão: relevo de 5 m (u16 em cm), aqui a cada 10 m, em papel; água abaixo do nível do Reno ----------
  const NX = 720, NY = 480, P = 5, X0 = meta.x0, Z0 = meta.z0, h = new Uint16Array(rel);
  const alt = (i, j) => h[Math.min(NY - 1, j) * NX + Math.min(NX - 1, i)] / 100;
  const S = 2, gx = Math.floor((NX - 1) / S), gz = Math.floor((NY - 1) / S);
  const gT = new THREE.PlaneGeometry(gx * S * P, gz * S * P, gx, gz).rotateX(-Math.PI / 2);
  { const p = gT.attributes.position, cor = new Float32Array(p.count * 3);
    for (let k = 0; k < p.count; k++) {
      const i = k % (gx + 1), j = Math.floor(k / (gx + 1)), y = alt(i * S, j * S);
      p.setXYZ(k, X0 + i * S * P, y, Z0 + j * S * P);
      (y < NIVEL_RENO ? COR_AGUA : COR_CHAO).toArray(cor, k * 3);
    }
    gT.setAttribute('color', new THREE.BufferAttribute(cor, 3));
    gT.computeVertexNormals(); }
  // ruas: a máscara de mapa.js (ruas_a.webp sobre o recorte, que é o retângulo da ortofoto), em branco por cima do papel
  const ruas = new THREE.TextureLoader().load('data/ruas_a.webp');
  ruas.flipY = false; ruas.colorSpace = THREE.NoColorSpace; ruas.anisotropy = 4;
  const UR = { uRuas: { value: ruas }, uRet: { value: new THREE.Vector4(meta.x0, meta.z0, 1 / (meta.x1 - meta.x0), 1 / (meta.z1 - meta.z0)) }, uRua: { value: COR_RUA }, uNivel: { value: NIVEL_RENO } };
  const mT = new THREE.MeshLambertMaterial({ vertexColors: true });
  mT.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, UR);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform sampler2D uRuas; uniform vec4 uRet; uniform vec3 uRua; uniform float uNivel;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  vec2 uvR = (vP.xz - uRet.xy) * uRet.zw;
  if (vP.y > uNivel && all(greaterThan(uvR, vec2(0.0))) && all(lessThan(uvR, vec2(1.0)))) {
    vec4 ra = texture2D(uRuas, uvR);
    diffuseColor.rgb = mix(diffuseColor.rgb, uRua, clamp((ra.r + ra.g + ra.b) * 1.4, 0.0, 1.0));
  }`);
  };
  cena.add(new THREE.Mesh(gT, mT));
  // o Reno: o contorno do OSM em azul chapado, por cima do relevo grosso (a margem de 10 m fica abaixo ou acima dele)
  if (reno) {
    const mR = new THREE.MeshLambertMaterial({ color: COR_AGUA, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    for (const a of reno.aneis) {
      const v = []; for (let i = 0; i < a.length; i += 2) v.push(new THREE.Vector2(a[i], -a[i + 1]));
      const m = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(v)).rotateX(-Math.PI / 2), mR);
      m.position.y = NIVEL_RENO; cena.add(m);
    }
  }
  // luz de maquete (mapa.js): céu branco forte e um sol de sudoeste, sem sombra (a prévia é leve)
  cena.add(new THREE.HemisphereLight(0xffffff, 0xb8b2a6, 1.75));
  const sol = new THREE.DirectionalLight(0xfffaf0, 2.1); sol.position.set(-400, 700, 300); cena.add(sol);

  // ---------- câmera: a mesma vista de abertura de cidade.js (a da Pfalz, ou a do # do link) ----------
  const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 2, 9000);
  const RETRATO = innerHeight > innerWidth * 1.2;
  let alvo = new THREE.Vector3(51.4, 24.3, 170), dist = RETRATO ? 1500 : 1009, az = THREE.MathUtils.degToRad(-56.4), polar = THREE.MathUtils.degToRad(RETRATO ? 58 : 66.6);
  { const p = location.hash.slice(1).split('/').map(Number);
    if (p.length === 6 && p.every(Number.isFinite) && p[3] > 0) { alvo = new THREE.Vector3(p[0], p[1], p[2]); dist = p[3]; az = THREE.MathUtils.degToRad(p[4]); polar = THREE.MathUtils.degToRad(p[5]); } }
  const esf = new THREE.Spherical();
  renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const ajusta = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  ajusta(); addEventListener('resize', ajusta);
  const UP = { uSobe: { value: 0 } }; let t0Predios = 0;
  const t0 = performance.now();
  giroAz = (agora) => ((agora - t0) / 60000) * THREE.MathUtils.degToRad(6) * Math.min(1, (agora - t0) / 3000);
  const quadro = (agora) => {
    if (fechada) return;
    raf = requestAnimationFrame(quadro);
    // gira 6° por minuto em volta do alvo: dá vida sem enjoar; a cidade entra nesse ângulo (previa.giro) e segue girando igual
    esf.set(dist, polar, az - giroAz(agora)); azAgora = esf.theta - az; // no sentido do giro da cidade (autoRotate)
    camera.position.setFromSpherical(esf).add(alvo); camera.lookAt(alvo);
    if (t0Predios) UP.uSobe.value = Math.min(1.2, (agora - t0Predios) / SUBIDA);
    renderer.render(cena, camera);
    if (!cv.style.opacity) { cv.style.opacity = '1'; window.carga?.previa?.(); }
  };
  raf = requestAnimationFrame(quadro);

  // ---------- prédios: as caixas, na cor da época, subindo na ordem do ano (o chão já está na tela enquanto chegam) ----------
  const [cx, mp] = await Promise.all([fetch('data/caixas.bin').then((r) => r.arrayBuffer()), metaPredios]);
  if (fechada) return;
  const PR = mp.predios;
  // ordem de subida: a posição do ano na fila (percentil), não o ano em si; sem isso os séculos com poucas casas
  // ocupariam metade da animação. Sem registro sobe por último, como na maquete
  const anos = PR.map((p) => p.ano || 9999).sort((a, b) => a - b);
  const rank = (ano) => { let lo = 0, hi = anos.length; while (lo < hi) { const m = (lo + hi) >> 1; if (anos[m] < ano) lo = m + 1; else hi = m; } return lo / anos.length; };
  const dv = new DataView(cx), n = dv.getUint32(0, true), pos = [], nor = [], cor = [], base = [], ord = [], idx = [];
  const c = new THREE.Color(), cache = new Map();
  let o = 4;
  const v2 = [];
  for (let a = 0; a < n; a++) {
    const pi = dv.getUint16(o, true); o += 2;
    const y0 = dv.getInt16(o, true) / 16, y1 = dv.getInt16(o + 2, true) / 16, np = dv.getUint16(o + 4, true); o += 6;
    v2.length = 0;
    for (let k = 0; k < np; k++, o += 4) v2.push(new THREE.Vector2(dv.getInt16(o, true) / 16, dv.getInt16(o + 2, true) / 16));
    const ano = PR[pi]?.ano || 0, hex = corDoAno(ano);
    if (!cache.has(hex)) cache.set(hex, new THREE.Color(hex));
    c.copy(cache.get(hex));
    const r = rank(ano || 9999) + Math.random() * 0.02; // um pouco de ruído: vizinhos do mesmo ano não sobem em bloco
    const empurra = (x, y, z, nx, ny, nz) => { pos.push(x, y, z); nor.push(nx, ny, nz); cor.push(c.r, c.g, c.b); base.push(y0); ord.push(r); };
    // paredes
    for (let k = 0; k < np; k++) {
      const A = v2[k], B = v2[(k + 1) % np], b = pos.length / 3, dx = B.x - A.x, dz = B.y - A.y, L = Math.hypot(dx, dz) || 1;
      const nx = dz / L, nz = -dx / L;
      empurra(A.x, y0, A.y, nx, 0, nz); empurra(B.x, y0, B.y, nx, 0, nz); empurra(B.x, y1, B.y, nx, 0, nz); empurra(A.x, y1, A.y, nx, 0, nz);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2); // os dois lados: a ordem dos anéis varia
    }
    // telhado plano no topo, da mesma cor (a maquete pinta o prédio inteiro)
    const tris = THREE.ShapeUtils.triangulateShape(v2, []), b = pos.length / 3;
    for (const p of v2) empurra(p.x, y1, p.y, 0, 1, 0);
    for (const [i0, i1, i2] of tris) idx.push(b + i0, b + i2, b + i1, b + i0, b + i1, b + i2);
  }
  const gP = new THREE.BufferGeometry();
  gP.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  gP.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  gP.setAttribute('color', new THREE.Float32BufferAttribute(cor, 3));
  gP.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 1));
  gP.setAttribute('aOrd', new THREE.Float32BufferAttribute(ord, 1));
  gP.setIndex(idx);
  // como a linha do tempo da maquete (mapa.js): cada prédio sobe da base em pouco tempo, com um clarão quente ao nascer
  const mP = new THREE.MeshLambertMaterial({ vertexColors: true });
  mP.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, UP);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBase, aOrd; uniform float uSobe;')
      .replace('#include <color_vertex>', '#include <color_vertex>\n  float cresce = clamp((uSobe - aOrd) / 0.08, 0.0, 1.0);\n  cresce = 1.0 - (1.0 - cresce) * (1.0 - cresce);\n  vColor.rgb = mix(vec3(1.0, 0.93, 0.72), vColor.rgb, 0.35 + 0.65 * cresce);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed.y = mix(aBase, transformed.y, cresce);\n  if (uSobe < aOrd) transformed = vec3(0.0, -1e5, 0.0);');
  };
  cena.add(new THREE.Mesh(gP, mP));
  t0Predios = performance.now();
}

// quanto a prévia já girou (rad): a cidade entra nesse mesmo ângulo, sem o salto de volta (cidade.js)
let giroAz = () => 0, azAgora = 0;
export const previa = {
  giro: () => (fechada ? 0 : azAgora),
  aberta: () => !fechada,
  fechar() {
    if (fechada) return;
    fechada = true; cancelAnimationFrame(raf);
    cv.style.opacity = '0';
    // sem forceContextLoss (2026-12-06): ele espera a GPU terminar tudo o que está na fila, inclusive o da cidade, que
    // nessa hora sobe as malhas do cantão; no swiftshader era a maior long task (49 s). O canvas vai a 1 × 1 px (a memória
    // do quadro volta já) e o contexto sai com o lixo
    setTimeout(() => { renderer?.dispose(); renderer?.setSize(1, 1, false); cv.remove(); renderer = null; }, 1300);
  },
};
window.previa = previa;
if (ligada) {
  // esmaecer mais longo que o do véu: a maquete se dissolve na cidade de verdade, que ganha vida por baixo
  Object.assign(cv.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '40', pointerEvents: 'none', transition: 'opacity 1.2s ease-in-out', opacity: '' });
  cv.id = 'previa';
  document.body.appendChild(cv);
  montar().catch((e) => { console.warn('prévia', e); previa.fechar(); });
} else fechada = true;
