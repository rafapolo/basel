// Ruas desenhadas no cantão fora do recorte (2026-12-06; script/ruas_cantao.py): por quadrado de 1 km, junto com o
// relevo fino e a foto (carregarQuadrado em cidade.js), e soltas com ele.
// - asfalto, calçada e leito do bonde: máscara r_<k>.webp pintada no shader do próprio relevo (como chao.js no centro),
//   então não há z-fighting nem draw call a mais;
// - meio-fio e trilhos (bitola métrica): uma malha só por quadrado, apoiada na malha do relevo já desenhada (não no
//   raster, que difere dela em até 0,6 m), amostrada a cada metro; some de longe (LOD).
// vestirQuadrado(m, qd, pos, idx): m = malha do relevo do quadrado, qd = item de terreno.json, pos/idx = os vértices e
// triângulos dela. m.userData.soltar() libera a máscara e a malha (chamar ao descartar o quadrado).
import * as THREE from 'three';

const BASE = 'data/cantao/';
let indice = null;
const ind = () => (indice ??= fetch(BASE + 'ruas.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)
  .then((j) => new Map((j?.quadrados ?? []).map((q) => [q.k, q]))));
const matLinhas = new THREE.MeshLambertMaterial({ vertexColors: true });
const C_MEIO_FIO = new THREE.Color(0x9a948a), C_TRILHO = new THREE.Color(0x8b8e92);
const LONGE = 700; // m: além disso o meio-fio e os trilhos não aparecem
export const estat = { quadrados: 0, bytes: 0, tris: 0 };
if (typeof window !== 'undefined') window.ruasCantao = estat;

// altura da malha do quadrado numa grade de 1 m (cm, Int16), consultada com interpolação bilinear
function grade(pos, idx, x0, z0) {
  const G = 1001, VAZIO = -32768, g = new Int16Array(G * G).fill(VAZIO);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, d = idx[t + 2] * 3;
    const ax = pos[a] - x0, az = pos[a + 2] - z0, bx = pos[b] - x0, bz = pos[b + 2] - z0, dx = pos[d] - x0, dz = pos[d + 2] - z0;
    const den = (bz - dz) * (ax - dx) + (dx - bx) * (az - dz);
    if (Math.abs(den) < 1e-9) continue;
    const i0 = Math.max(0, Math.floor(Math.min(ax, bx, dx))), i1 = Math.min(G - 1, Math.ceil(Math.max(ax, bx, dx)));
    const j0 = Math.max(0, Math.floor(Math.min(az, bz, dz))), j1 = Math.min(G - 1, Math.ceil(Math.max(az, bz, dz)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const l1 = ((bz - dz) * (i - dx) + (dx - bx) * (j - dz)) / den, l2 = ((dz - az) * (i - dx) + (ax - dx) * (j - dz)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      g[j * G + i] = Math.round((l1 * pos[a + 1] + l2 * pos[b + 1] + l3 * pos[d + 1]) * 100);
    }
  }
  return (x, z) => {
    const fx = Math.min(G - 1.001, Math.max(0, x - x0)), fz = Math.min(G - 1.001, Math.max(0, z - z0)), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const w = [[i, j, (1 - u) * (1 - v)], [i + 1, j, u * (1 - v)], [i, j + 1, (1 - u) * v], [i + 1, j + 1, u * v]];
    let s = 0, p = 0;
    for (const [a, b, k] of w) { const y = g[b * G + a]; if (y !== VAZIO) { s += y * k; p += k; } }
    return p > 1e-4 ? s / p / 100 : null;
  };
}

// fita de seção larg × (y0..y1) ao longo de pts [[x, z]...]: lado esquerdo, topo e lado direito; y = altura do chão
function fita(P, C, I, pts, alt, larg, y0, y1, cor, desloc = 0) {
  const n = pts.length, base = P.length / 3; let ok = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
    const cx = pts[i][0] - tz * desloc, cz = pts[i][1] + tx * desloc, nx = (-tz * larg) / 2, nz = (tx * larg) / 2, y = alt[i];
    P.push(cx - nx, y + y0, cz - nz, cx - nx, y + y1, cz - nz, cx + nx, y + y1, cz + nz, cx + nx, y + y0, cz + nz);
    for (let k = 0; k < 4; k++) C.push(cor.r, cor.g, cor.b);
  }
  for (let i = 0; i < n - 1; i++) {
    const o = base + i * 4, p = o + 4;
    for (const [a, b] of [[0, 1], [1, 2], [2, 3]]) { I.push(o + a, p + a, o + b, o + b, p + a, p + b); ok += 2; }
  }
  return ok;
}

// polilinha a cada ~1 m, com as alturas da malha; corta onde a malha falta
function amostrar(c, alt) {
  const trechos = []; let cur = [], ys = [];
  const fecha = () => { if (cur.length > 1) trechos.push([cur, ys]); cur = []; ys = []; };
  for (let i = 0; i < c.length - 1; i++) {
    const [ax, az] = c[i], [bx, bz] = c[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n, y = alt(x, z);
      if (y === null) { fecha(); continue; }
      cur.push([x, z]); ys.push(y);
    }
  }
  fecha();
  return trechos;
}

function linhasDe(buf, x0, z0) {
  const dv = new DataView(buf), nmf = dv.getUint16(4, true), ntr = dv.getUint16(6, true), s = 1000 / 65535;
  let o = 8; const ler = () => { const n = dv.getUint16(o, true); o += 2; const c = []; for (let k = 0; k < n; k++, o += 4) c.push([x0 + dv.getUint16(o, true) * s, z0 + dv.getUint16(o + 2, true) * s]); return c; };
  const mf = [], tr = [];
  for (let i = 0; i < nmf; i++) mf.push(ler());
  for (let i = 0; i < ntr; i++) tr.push(ler());
  return { mf, tr };
}

const VERT = (s) => s.replace('#include <common>', '#include <common>\nvarying vec2 vRuaP;')
  .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRuaP = (modelMatrix * vec4(position, 1.0)).xz;');
const FRAG = (s) => s.replace('#include <common>', `#include <common>
varying vec2 vRuaP; uniform sampler2D uRuaMasc; uniform vec2 uRuaQ;
float rhsh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rhsh(i), rhsh(i + vec2(1, 0)), f.x), mix(rhsh(i + vec2(0, 1)), rhsh(i + vec2(1, 1)), f.x), f.y); }`)
  .replace('#include <map_fragment>', `#include <map_fragment>
  { vec3 rm = texture2D(uRuaMasc, (vRuaP - uRuaQ) / 1000.0).rgb;
    float asf = rm.r, cal = rm.g, cobre = clamp(asf + cal, 0.0, 1.0);
    if (cobre + rm.b > 0.003) {
      float dist = length(vViewPosition), perto = 1.0 - smoothstep(35.0, 170.0, dist), mancha = rnoise(vRuaP * 0.18 + 3.1) * 0.6 + rnoise(vRuaP * 0.4) * 0.4;
      vec3 foto = diffuseColor.rgb; float fotoLum = dot(foto, vec3(0.299, 0.587, 0.114));
      // cores lineares do centro (chao.js): asfalto com grão e manchas largas; calçada de lajes de 60 cm
      vec3 cAsf = vec3(0.075, 0.075, 0.08) * (0.82 + 0.3 * mancha + (rhsh(floor(vRuaP * 14.0)) - 0.5) * 0.18 * perto);
      vec2 lp = vRuaP / 0.6, lf = fract(lp);
      float jl = 1.0 - smoothstep(0.0, 0.035, min(min(lf.x, 1.0 - lf.x), min(lf.y, 1.0 - lf.y)));
      vec3 cCal = vec3(0.26, 0.25, 0.235) * (0.9 + 0.2 * rhsh(floor(lp)) * perto + 0.12 * mancha);
      cCal = mix(cCal, cCal * 0.7, jl * perto);
      vec3 cRua = (cAsf * asf + cCal * cal) / max(asf + cal, 1e-3);
      // a foto segue mandando no tom (sombras, manchas, faixas pintadas): mais de longe, menos de perto
      vec3 rua = mix(cRua, cRua * (0.62 + fotoLum * 0.7), mix(0.6, 0.2, perto));
      diffuseColor.rgb = mix(diffuseColor.rgb, rua, cobre * 0.9);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.098, 0.095) * (0.9 + 0.2 * mancha), rm.b * 0.7);
    }
  }`);

export async function vestirQuadrado(m, qd, pos, idx) {
  const item = (await ind()).get(qd.k);
  if (!item) return;
  const [tex, buf] = await Promise.all([
    new THREE.TextureLoader().loadAsync(`${BASE}r_${qd.k}.webp`).catch(() => null),
    fetch(`${BASE}r_${qd.k}.bin`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
  ]);
  const soltos = [];
  if (tex) {
    tex.flipY = false; tex.colorSpace = THREE.NoColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true;
    const mat = m.material, U = { uRuaMasc: { value: tex }, uRuaQ: { value: new THREE.Vector2(qd.x0, qd.z0) } };
    // encadeia o que já houver no material (sombra em cascata, neve), como ceu.js e cidade.js fazem
    const antes = mat.onBeforeCompile, chave = mat.customProgramCacheKey();
    mat.onBeforeCompile = function (s, r) { antes.call(this, s, r); Object.assign(s.uniforms, U); s.vertexShader = VERT(s.vertexShader); s.fragmentShader = FRAG(s.fragmentShader); };
    mat.customProgramCacheKey = () => `ruas-cantao|${chave}`;
    mat.needsUpdate = true; soltos.push(tex);
  }
  if (buf) {
    const { mf, tr } = linhasDe(buf, qd.x0, qd.z0), alt = grade(pos, idx, qd.x0, qd.z0), P = [], C = [], I = [];
    let nt = 0;
    // meio-fio: 20 cm de largura, 14 cm acima do chão e 12 cm enterrado (a malha do relevo entre amostras não abre fresta)
    for (const c of mf) for (const [pts, ys] of amostrar(c, alt)) nt += fita(P, C, I, pts, ys, 0.2, -0.12, 0.14, C_MEIO_FIO);
    // bonde: dois trilhos a ±0,5 m do eixo, só a cabeça aparece (3,5 cm)
    for (const c of tr) for (const [pts, ys] of amostrar(c, alt)) for (const lado of [-0.5, 0.5]) nt += fita(P, C, I, pts, ys, 0.065, -0.03, 0.035, C_TRILHO, lado);
    if (I.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.setIndex(P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1)); g.computeVertexNormals(); g.computeBoundingSphere();
      const linhas = new THREE.Mesh(g, matLinhas); linhas.name = 'cantão (meio-fio e trilhos)'; linhas.receiveShadow = true;
      const lod = new THREE.LOD(); lod.position.copy(g.boundingSphere.center); linhas.position.copy(g.boundingSphere.center).negate();
      const perto = new THREE.Group(); perto.add(linhas);
      lod.addLevel(perto, 0); lod.addLevel(new THREE.Object3D(), LONGE + g.boundingSphere.radius);
      m.add(lod); soltos.push(g); estat.tris += nt;
    }
  }
  estat.quadrados++; estat.bytes += (item.mascara ?? 0) + (item.bin ?? 0);
  m.userData.soltar = () => { for (const s of soltos) s.dispose(); estat.quadrados--; estat.bytes -= (item.mascara ?? 0) + (item.bin ?? 0); };
}
