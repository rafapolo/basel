// Prévia da abertura (2026-12-04): enquanto cidade.js baixa e monta as malhas finas (11 MB de prédios, 10 MB de relevo),
// uma cidade leve aparece em ~1 s no mesmo enquadramento: o relevo de 5 m (relevo.bin, 0,7 MB) com a foto aérea geral e
// os prédios em bloco (caixas.bin, ~0,3 MB: a planta de cada um, extrudada até a altura do telhado; script/caixas.py).
// Num canvas próprio, por baixo do véu de carga; a câmera gira devagar. Quando a cidade completa fica pronta, cidade.js
// chama previa.fechar(): o canvas some num esmaecer e o contexto WebGL é solto (memória da GPU de volta).
// Sem await no topo: cidade.js importa este módulo primeiro e segue baixando o resto em paralelo.
import * as THREE from 'three';

const q = new URLSearchParams(location.search);
const ligada = q.get('previa') !== '0' && !q.get('cam') && !document.documentElement.classList.contains('sem-previa');
const cv = document.createElement('canvas');
let renderer = null, raf = 0, fechada = false;

async function montar() {
  const [meta, rel, cx] = await Promise.all([
    fetch('data/ortofoto/ortofoto.json').then((r) => r.json()),
    fetch('data/relevo.bin').then((r) => r.arrayBuffer()),
    fetch('data/caixas.bin').then((r) => r.arrayBuffer()),
  ]);
  if (fechada) return;
  // relevo: grade de 5 m (720 × 480, u16 em cm), aqui a cada 10 m
  const NX = 720, NY = 480, P = 5, X0 = meta.x0, Z0 = meta.z0, h = new Uint16Array(rel);
  const alt = (i, j) => h[Math.min(NY - 1, j) * NX + Math.min(NX - 1, i)] / 100;
  const S = 2, gx = Math.floor((NX - 1) / S), gz = Math.floor((NY - 1) / S);
  const gT = new THREE.PlaneGeometry(gx * S * P, gz * S * P, gx, gz).rotateX(-Math.PI / 2);
  { const p = gT.attributes.position, uv = gT.attributes.uv;
    for (let k = 0; k < p.count; k++) {
      const i = k % (gx + 1), j = Math.floor(k / (gx + 1));
      p.setXYZ(k, X0 + i * S * P, alt(i * S, j * S), Z0 + j * S * P);
      uv.setXY(k, (i * S * P) / (meta.x1 - meta.x0), 1 - (j * S * P) / (meta.z1 - meta.z0));
    }
    gT.computeVertexNormals(); }
  const foto = new THREE.TextureLoader().load('data/ortofoto/geral.webp', () => { pede = true; });
  foto.colorSpace = THREE.SRGBColorSpace; foto.anisotropy = 4;
  const cena = new THREE.Scene();
  const papel = new THREE.Color('#efe6d2');
  cena.background = papel; cena.fog = new THREE.Fog(papel, 1400, 4200);
  cena.add(new THREE.Mesh(gT, new THREE.MeshLambertMaterial({ map: foto })));
  // prédios: paredes em pedra clara, telhado com a cor da foto aérea no ponto (telha, cascalho, zinco)
  const dv = new DataView(cx), n = dv.getUint32(0, true), pos = [], nor = [], cor = [], idx = [];
  const parede = new THREE.Color('#d8cfbd'), cT = new THREE.Color('#b0644a');
  let o = 4;
  const v2 = [];
  for (let a = 0; a < n; a++) {
    o += 2; const y0 = dv.getInt16(o, true) / 16, y1 = dv.getInt16(o + 2, true) / 16, np = dv.getUint16(o + 4, true); o += 6;
    v2.length = 0;
    for (let k = 0; k < np; k++, o += 4) v2.push(new THREE.Vector2(dv.getInt16(o, true) / 16, dv.getInt16(o + 2, true) / 16));
    // paredes
    for (let k = 0; k < np; k++) {
      const A = v2[k], B = v2[(k + 1) % np], b = pos.length / 3, dx = B.x - A.x, dz = B.y - A.y, L = Math.hypot(dx, dz) || 1;
      pos.push(A.x, y0, A.y, B.x, y0, B.y, B.x, y1, B.y, A.x, y1, A.y);
      for (let r = 0; r < 4; r++) { nor.push(dz / L, 0, -dx / L); cor.push(parede.r, parede.g, parede.b); }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2); // os dois lados: a ordem dos anéis varia
    }
    // telhado plano no topo
    const tris = THREE.ShapeUtils.triangulateShape(v2, []), b = pos.length / 3;
    for (const p of v2) { pos.push(p.x, y1, p.y); nor.push(0, 1, 0); cor.push(cT.r, cT.g, cT.b); }
    for (const [i0, i1, i2] of tris) idx.push(b + i0, b + i2, b + i1, b + i0, b + i1, b + i2);
  }
  const gP = new THREE.BufferGeometry();
  gP.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  gP.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  gP.setAttribute('color', new THREE.Float32BufferAttribute(cor, 3));
  gP.setIndex(idx);
  const mP = new THREE.MeshLambertMaterial({ vertexColors: true });
  const U = { uFoto: { value: foto }, uRet: { value: new THREE.Vector4(meta.x0, meta.z0, 1 / (meta.x1 - meta.x0), 1 / (meta.z1 - meta.z0)) } };
  mP.onBeforeCompile = (s) => { // telhado: a cor da foto aérea naquele ponto, um pouco mais escura
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMP; varying float vTeto;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMP = position; vTeto = normal.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMP; varying float vTeto; uniform sampler2D uFoto; uniform vec4 uRet;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  if (vTeto > 0.5) { vec2 uvF = (vMP.xz - uRet.xy) * uRet.zw; diffuseColor.rgb = texture2D(uFoto, vec2(uvF.x, 1.0 - uvF.y)).rgb * 0.92; }`);
  };
  cena.add(new THREE.Mesh(gP, mP));
  cena.add(new THREE.HemisphereLight(0xfff6e4, 0xb9a785, 1.9));
  const sol = new THREE.DirectionalLight(0xfff1dc, 1.6); sol.position.set(-400, 700, 300); cena.add(sol);

  // câmera: a mesma vista de abertura de cidade.js (a da Pfalz, ou a do # do link)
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
  let pede = true; const t0 = performance.now();
  const quadro = (agora) => {
    if (fechada) return;
    raf = requestAnimationFrame(quadro);
    // gira 6° por minuto em volta do alvo: dá vida sem enjoar, e volta ao ângulo certo quando a cidade entra
    esf.set(dist, polar, az + ((agora - t0) / 60000) * THREE.MathUtils.degToRad(6) * Math.min(1, (agora - t0) / 3000));
    camera.position.setFromSpherical(esf).add(alvo); camera.lookAt(alvo);
    renderer.render(cena, camera); pede = false;
    if (!cv.style.opacity) { cv.style.opacity = '1'; window.carga?.previa?.(); }
  };
  raf = requestAnimationFrame(quadro);
}

export const previa = {
  fechar() {
    if (fechada) return;
    fechada = true; cancelAnimationFrame(raf);
    cv.style.opacity = '0';
    // sem forceContextLoss (2026-12-06): ele espera a GPU terminar tudo o que está na fila, inclusive o da cidade, que
    // nessa hora sobe as malhas do cantão; no swiftshader era a maior long task (49 s). O canvas vai a 1 × 1 px (a memória
    // do quadro volta já) e o contexto sai com o lixo
    setTimeout(() => { renderer?.dispose(); renderer?.setSize(1, 1, false); cv.remove(); renderer = null; }, 700);
  },
};
window.previa = previa;
if (ligada) {
  Object.assign(cv.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '40', pointerEvents: 'none', transition: 'opacity .6s', opacity: '' });
  cv.id = 'previa';
  document.body.appendChild(cv);
  montar().catch((e) => { console.warn('prévia', e); previa.fechar(); });
} else fechada = true;
