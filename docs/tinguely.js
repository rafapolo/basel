// Fonte do Museum Tinguely (2026-12-06): a «Schwimmwasserplastik» (Jean Tinguely, 1980) no espelho d'água redondo da
// Solitude, na frente do museu (Paul Sacher-Anlage 1), fora do recorte a leste, onde não havia nada. Medidas:
// - bacia: OSM way 24063910 (amenity=fountain, círculo de 6 m de raio com centro em (1678,4, −104,0) locais) e a ortofoto
//   SWISSIMAGE 10 cm (2024): água até 5,85 m, meio-fio de pedra escura rente ao chão e um anel de paralelepípedos claros
//   até 8,1 m, depois o gramado; chão a 257,5 m (swissALTI3D, plano em volta), ou seja y = 13,5
// - escultura (fotos do Commons «Museum Tinguely Brunnen.jpg», «Brunnen im Park vom Tinguely-Museum.jpg», «Basel Tinguely
//   vor Museum.jpg»): emaranhado de ferro preto de ~2,5 m sobre um chassi no meio da água, com rodas raiadas que giram
//   devagar, volutas, hastes finas em arco que balançam, um mastro de ~5 m com um borrifador que gira no alto e lança a
//   água em espiral, bicos que vão e voltam jogando arcos na bacia, e holofotes pretos em pé dentro d'água, que acendem de noite
// Poucas chamadas de desenho: pedra (1), água (1), ferro com holofotes (1, o movimento é no shader de vértice) e jatos (1,
// pontos calculados no shader, sem custo de CPU). Sem sombra projetada, como o resto do cantão; a neve pega na pedra e no
// ferro (cidade.js), não na água.
import * as THREE from 'three';
import { injetarReflexo } from './luz-ceu.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const C = [1678.4, 13.5, -104.0]; // centro da bacia e cota do chão
// a água fica 27 cm acima da cota: a malha simplificada do relevo fino do cantão (t_2613-1267.bin, triângulos de ~15 m)
// passa por cima dos 13,5 m do swissALTI3D, até 13,74 m dentro da bacia e 13,78 m na borda do anel, e furava o espelho
const R_AGUA = 5.85, R_MEIO = 6.15, R_ANEL = 8.1, Y_AGUA = 0.27, Y_ANEL = 0.3;
// bicos que vão e voltam: [altura, rumo médio, amplitude (rad), frequência (rad/s), fase, alcance horizontal (m/s), subida (m/s)]
const BRACOS = [[1.05, 0.4, 0.55, 0.23, 0.0, 2.3, 1.2], [1.35, 2.6, 0.45, 0.19, 1.7, 2.0, 1.6], [0.8, 4.4, 0.6, 0.27, 3.1, 2.6, 0.9]];
const TOPO = 4.9, BARRA = 0.32, GIRO = 0.9; // borrifador no alto do mastro: altura, meia barra, rad/s

// pavimento de paralelepípedos (canvas): fiadas de pedras cinza-claras com juntas escuras; 1 m por ladrilho
function texturaPave() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d');
  c.fillStyle = '#7d776c'; c.fillRect(0, 0, 256, 256);
  const n = 8, s = 256 / n;
  for (let j = 0; j < n; j++) for (let i = -1; i < n; i++) {
    const x = i * s + (j % 2) * s / 2, v = Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1;
    const k = 196 + v * 34 | 0; c.fillStyle = `rgb(${k},${k - 5},${k - 13})`;
    c.beginPath(); c.roundRect(x + 2, j * s + 2, s - 4, s - 4, 5); c.fill();
  }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function criarTinguely(g, leve) {
  const grupo = new THREE.Group(); grupo.name = 'Museum Tinguely (fonte)'; grupo.position.set(...C); g.add(grupo);
  const UL = window.detalhes?.UL; // relógio e luz noturna dos postes (detalhes.js)
  const uTempo = { value: 0 }, uLuz = UL?.uLuz ?? { value: 0 };
  const relogio = () => { uTempo.value = UL ? UL.uTempo.value : performance.now() / 1000; };

  // ---------- pedra: anel de paralelepípedos e meio-fio, numa malha só (cor do vértice × textura) ----------
  {
    const anel = new THREE.RingGeometry(R_MEIO, R_ANEL, 72, 1).rotateX(-Math.PI / 2).translate(0, Y_ANEL, 0);
    // meio-fio: parede de dentro até a água, topo um pouco acima do anel, e a saia de fora do anel enterrada no gramado
    const meio = new THREE.LatheGeometry([[R_AGUA, Y_AGUA - 0.05], [R_AGUA, Y_ANEL + 0.05], [R_AGUA + 0.04, Y_ANEL + 0.07], [R_MEIO, Y_ANEL + 0.07], [R_MEIO, Y_ANEL]].map(([r, y]) => new THREE.Vector2(r, y)), 72);
    const saia = new THREE.LatheGeometry([[R_ANEL, Y_ANEL], [R_ANEL + 0.08, Y_ANEL - 0.7]].map(([r, y]) => new THREE.Vector2(r, y)), 72);
    const cores = [[anel, 0xffffff], [meio, 0x9a948a], [saia, 0xd0cbc0]].map(([geo, cor]) => {
      const x = geo.index ? geo.toNonIndexed() : geo, p = x.attributes.position, n = p.count, uv = new Float32Array(n * 2), c = new Float32Array(n * 3), k = new THREE.Color(cor);
      for (let i = 0; i < n; i++) { uv[i * 2] = p.getX(i) * 1.0 + p.getY(i); uv[i * 2 + 1] = p.getZ(i) * 1.0; c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b; }
      x.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); x.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return x;
    });
    const m = new THREE.Mesh(mergeGeometries(cores), new THREE.MeshStandardMaterial({ map: texturaPave(), vertexColors: true, roughness: 0.92, metalness: 0 }));
    m.name = 'Tinguely (pedra)'; m.receiveShadow = true; grupo.add(m);
  }

  // ---------- água: disco azul-claro com o céu refletido, ondas pela normal (mais agitada perto da escultura); de noite, o brilho dos holofotes ----------
  {
    const mat = new THREE.MeshStandardMaterial({ color: 0x8fcfe6, roughness: 0.07, metalness: 0 });
    mat.userData.semNeve = true;
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uTempo, uLuz });
      injetarReflexo(s, { f0: 0.03, forca: 0.8, linha: 0.2 }); // o céu e as casas na água (luz-ceu.js)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vTg;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTg = position.xz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vTg; uniform float uTempo; uniform float uLuz;')
        .replace('#include <color_fragment>', `#include <color_fragment>
  { // luz que dança no fundo raso (cáusticas), sobre o azul-claro
    vec2 pA = vTg * 1.9; float t = uTempo * 0.7;
    float ca = sin(pA.x + t + 1.7 * sin(pA.y * 0.8 - t * 0.6)) * sin(pA.y * 1.1 - t * 0.8 + 1.5 * sin(pA.x * 0.9 + t * 0.5));
    diffuseColor.rgb *= 0.86 + 0.4 * pow(1.0 - abs(ca), 5.0); }`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  { float r = length(vTg), ag = 0.12 + 0.3 * smoothstep(4.5, 0.5, r);
    vec3 dn = vec3(sin(vTg.x * 5.0 + uTempo * 2.2) + sin(vTg.y * 4.3 - uTempo * 1.9) + 0.8 * sin(r * 9.0 - uTempo * 5.0), 0.0,
      cos(vTg.y * 5.4 + uTempo * 2.0) + cos(vTg.x * 3.7 - uTempo * 1.6) + 0.8 * cos(r * 8.0 - uTempo * 4.3));
    normal = normalize(normal + ag * (viewMatrix * vec4(dn, 0.0)).xyz); }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vec3(0.85, 0.8, 0.62) * uLuz * 0.025 * exp(-dot(vTg, vTg) / 6.0);`);
    };
    mat.customProgramCacheKey = () => 'tinguely-agua';
    const m = new THREE.Mesh(new THREE.CircleGeometry(R_AGUA + 0.02, 64).rotateX(-Math.PI / 2).translate(0, Y_AGUA, 0), mat);
    m.name = 'Tinguely (água)'; m.receiveShadow = true; m.onBeforeRender = relogio; grupo.add(m);
  }

  // ---------- escultura de ferro: peças com pivô, eixo e movimento próprios (aMov: giro contínuo rad/s, amplitude, frequência, fase) ----------
  {
    const partes = [], V = (x, y, z) => new THREE.Vector3(x, y, z), Y = V(0, 1, 0);
    const PRETO = 0x1b1b1a, FERRUGEM = 0x2a2420;
    // geo já posicionada no lugar; piv/eixo/mov dizem como ela se mexe
    const peca = (geo, { cor = PRETO, luz = 0, piv = V(0, 0, 0), eixo = Y, mov = [0, 0, 0, 0] } = {}) => {
      const x = geo.index ? geo.toNonIndexed() : geo; x.deleteAttribute('uv');
      const n = x.attributes.position.count, k = new THREE.Color(cor), a = (arr) => new THREE.BufferAttribute(new Float32Array(n * arr.length).map((_, i) => arr[i % arr.length]), arr.length);
      x.setAttribute('color', a([k.r, k.g, k.b])); x.setAttribute('luz', a([luz])); x.setAttribute('aPiv', a(piv.toArray()));
      x.setAttribute('aEixo', a(eixo.clone().normalize().toArray())); x.setAttribute('aMov', a(mov));
      partes.push(x);
    };
    const tubo = (pts, r, seg = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 5, r, seg, false);
    const barra = (a, b, r) => { const d = b.clone().sub(a), L = d.length(); return new THREE.CylinderGeometry(r, r, L, 5).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); };
    // roda raiada (aro, cubo e raios) com centro c e eixo e; gira com velocidade w
    const roda = (c, e, R, w, raios = 8) => {
      const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), e.clone().normalize()), gs = [new THREE.TorusGeometry(R, Math.max(0.022, R * 0.05), 4, 22), new THREE.CylinderGeometry(0.06, 0.06, 0.12, 8).rotateX(Math.PI / 2)];
      for (let i = 0; i < raios; i++) { const a = (i / raios) * Math.PI * 2; gs.push(new THREE.BoxGeometry(R * 2 - 0.04, 0.025, 0.025).rotateZ(a)); }
      if (raios < 8) for (let i = 0; i < 3; i++) gs.push(new THREE.BoxGeometry(0.09, 0.14, 0.09).translate(R * 0.98, 0, 0).rotateZ(i * 2.09)); // pás da roda d'água
      for (const x of gs) peca(x.applyQuaternion(q).translate(c.x, c.y, c.z), { piv: c, eixo: e, mov: [w, 0, 0, 0] });
      peca(barra(c.clone().addScaledVector(e.clone().normalize(), -0.22), c.clone().addScaledVector(e.clone().normalize(), 0.22), 0.025)); // eixo fixo
    };
    // chassi no fundo da bacia: vigas, caixa de motor e pés
    peca(new THREE.BoxGeometry(1.5, 0.12, 0.9).translate(0, 0.12, 0));
    peca(new THREE.BoxGeometry(0.55, 0.45, 0.45).translate(0.15, 0.42, 0.05), { cor: FERRUGEM });
    peca(new THREE.CylinderGeometry(0.16, 0.16, 0.5, 10).rotateZ(Math.PI / 2).translate(-0.35, 0.38, -0.2)); // tambor
    for (const [x, z] of [[-0.7, -0.42], [0.7, -0.42], [-0.7, 0.42], [0.7, 0.42]]) peca(barra(V(x, 0, z), V(x * 0.4, 1.0, z * 0.4), 0.035));
    // colunas do emaranhado
    peca(barra(V(0, 0.2, 0), V(0.05, 2.7, 0.02), 0.05));
    peca(barra(V(0.3, 0.2, 0.2), V(0.25, 2.0, 0.25), 0.035)); peca(barra(V(-0.3, 0.2, -0.15), V(-0.35, 1.9, -0.1), 0.035));
    peca(barra(V(-0.45, 1.3, -0.1), V(0.45, 1.3, 0.15), 0.03)); peca(barra(V(-0.2, 2.0, -0.2), V(0.35, 2.05, 0.3), 0.03));
    // rodas: a grande em pé, as menores em vários planos, umas para cada lado, devagar
    roda(V(0.05, 1.75, -0.12), V(0.15, 0, 1), 0.55, 0.35, 10);
    roda(V(-0.55, 1.05, 0.15), V(1, 0, 0.3), 0.42, -0.5);
    roda(V(0.55, 1.1, 0.05), V(0.9, 0.2, -0.4), 0.36, 0.7);
    roda(V(0.35, 2.3, 0.2), V(0.2, 0, 1), 0.3, -0.8);
    roda(V(-0.35, 2.05, -0.3), V(1, 0.3, 0.1), 0.26, 1.1);
    roda(V(0.0, 0.75, 0.55), V(0, 0, 1), 0.33, 0.45, 5); // roda d'água de pás que bate na superfície
    roda(V(0.75, 0.55, -0.35), V(0.3, 1, 0), 0.22, -1.3);
    // volutas (as espirais de ferro chato da foto), paradas
    for (const [cx, cy, cz, e, s] of [[-0.25, 1.5, 0.35, 0.3, 1], [0.45, 1.65, -0.25, 1.9, -1], [-0.1, 2.4, -0.1, 3.4, 1]]) {
      const pts = []; for (let i = 0; i <= 20; i++) { const a = (i / 20) * Math.PI * 3.2, r = 0.05 + (i / 20) * 0.24; pts.push(V(cx + Math.cos(e) * Math.cos(a) * r * s, cy + Math.sin(a) * r, cz + Math.sin(e) * Math.cos(a) * r * s)); }
      peca(tubo(pts, 0.018, 4));
    }
    // mastro fino e curvo até o borrifador; a barra do alto gira em volta do mastro
    const topo = V(-0.05, TOPO, 0.1);
    peca(tubo([V(0.05, 2.6, 0.02), V(0.15, 3.4, 0.05), V(0.05, 4.2, 0.12), topo], 0.03));
    peca(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 8).translate(topo.x, topo.y, topo.z));
    peca(new THREE.BoxGeometry(BARRA * 2, 0.04, 0.04).translate(topo.x, topo.y + 0.06, topo.z), { piv: topo, mov: [GIRO, 0, 0, 0] });
    for (const s of [-1, 1]) peca(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 6).translate(topo.x + s * BARRA, topo.y + 0.1, topo.z), { piv: topo, mov: [GIRO, 0, 0, 0] });
    // hastes em arco que balançam (as "antenas" da foto)
    for (const [ang, alt, curva, ph] of [[0.9, 3.6, 0.7, 0], [3.3, 3.1, 0.9, 2.1], [5.0, 2.8, 0.6, 4.0]]) {
      const b = V(0.05, 2.5, 0.02), d = V(Math.cos(ang), 0, Math.sin(ang));
      peca(tubo([b, b.clone().addScaledVector(d, curva * 0.4).setY(alt - 0.3), b.clone().addScaledVector(d, curva).setY(alt), b.clone().addScaledVector(d, curva * 1.35).setY(alt - 0.45)], 0.014, 4),
        { piv: b, eixo: V(-d.z, 0, d.x), mov: [0, 0.09, 0.55 + ph * 0.05, ph] });
    }
    // bicos que vão e voltam (o rumo é o mesmo dos jatos, no shader dos pontos)
    for (const [h, rumo, amp, f, ph] of BRACOS) {
      const p = V(0, h, 0), L = 0.75;
      peca(barra(p, V(Math.cos(rumo) * L, h + 0.12, Math.sin(rumo) * L), 0.03), { piv: p, mov: [0, amp, f, ph], eixo: V(0, -1, 0) });
      peca(new THREE.CylinderGeometry(0.035, 0.05, 0.1, 6).rotateZ(-Math.PI / 2).rotateY(-rumo).translate(Math.cos(rumo) * (L + 0.04), h + 0.13, Math.sin(rumo) * (L + 0.04)), { piv: p, mov: [0, amp, f, ph], eixo: V(0, -1, 0) });
    }
    // holofotes pretos em pé dentro d'água, virados para a escultura, com a lente que acende de noite
    for (const [a, r] of [[0.3, 2.6], [1.5, 3.2], [2.5, 2.3], [3.6, 3.0], [4.6, 2.5], [5.6, 3.3]]) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r, rumo = Math.atan2(-z, -x);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -rumo + Math.PI / 2, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35, 0, 0)));
      peca(new THREE.CylinderGeometry(0.025, 0.025, 0.42, 5).translate(x, 0.21, z));
      peca(new THREE.CylinderGeometry(0.15, 0.12, 0.26, 10).rotateX(Math.PI / 2).applyQuaternion(q).translate(x, 0.48, z));
      peca(new THREE.CircleGeometry(0.13, 10).translate(0, 0, 0.132).applyQuaternion(q).translate(x, 0.48, z), { cor: 0xf3eedc, luz: 1 });
    }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.55 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uTempo, uLuz });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec3 aPiv; attribute vec3 aEixo; attribute vec4 aMov; attribute float luz; varying float vLuz; uniform float uTempo;
vec3 girar(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  float angT = aMov.x * uTempo + aMov.y * sin(aMov.z * uTempo + aMov.w);
  objectNormal = girar(objectNormal, aEixo, angT);`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = aPiv + girar(transformed - aPiv, aEixo, angT); vLuz = luz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vLuz; uniform float uLuz;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.92, 0.75) * vLuz * uLuz;');
    };
    mat.customProgramCacheKey = () => 'tinguely-ferro';
    const geo = mergeGeometries(partes); geo.computeBoundingSphere(); geo.boundingSphere.radius += 1.5; // folga para o que balança
    const m = new THREE.Mesh(geo, mat); m.position.y = Y_AGUA - 0.06; m.name = 'Tinguely (escultura)'; m.receiveShadow = true; m.onBeforeRender = relogio; grupo.add(m);
  }

  // ---------- jatos: gotas em parábola calculadas no shader (como os fontanários de detalhes.js) ----------
  // aOri: origem (x, y, z) e tipo (0 borrifador do alto, 1 bico que vai e volta); aSem: fase, rumo, alcance, subida; aBr: amplitude, frequência, fase do bico
  {
    const O = [], S = [], B = [], k = leve ? 0.5 : 1, rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
    let i = 0;
    for (const s of [0, Math.PI]) for (let j = 0, n = 140 * k; j < n; j++, i++) { O.push(0, TOPO + 0.12, 0, 0); S.push(j / n, s + (rnd(i) - 0.5) * 0.12, 1.9 + rnd(i + 7) * 0.5, 1.2 + rnd(i + 3) * 0.5); B.push(0, 0, 0); }
    for (const [h, rumo, amp, f, ph, vh, vy] of BRACOS) for (let j = 0, n = 110 * k; j < n; j++, i++) { O.push(0, h + 0.13, 0, 1); S.push(j / n, rumo + (rnd(i) - 0.5) * 0.06, vh * (0.95 + rnd(i + 5) * 0.1), vy * (0.95 + rnd(i + 2) * 0.1)); B.push(amp, f, ph); }
    // respingos: gotas curtas que pulam onde a roda de pás bate na água e no pé da escultura
    for (let j = 0, n = 50 * k; j < n; j++, i++) { O.push((rnd(i) - 0.5) * 1.6, 0.08, 0.4 + (rnd(i + 1) - 0.5) * 1.2, 2); S.push(rnd(i + 2), rnd(i + 3) * 6.283, 0.3 + rnd(i + 4) * 0.4, 0.8 + rnd(i + 5) * 0.9); B.push(0, 0, 0); }
    const n = O.length / 4, geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('aOri', new THREE.Float32BufferAttribute(O, 4)); geo.setAttribute('aSem', new THREE.Float32BufferAttribute(S, 4)); geo.setAttribute('aBr', new THREE.Float32BufferAttribute(B, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2.5, 0), 7);
    const uPx = { value: 400 };
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTempo, uLuz, uPx }, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aOri; attribute vec4 aSem; attribute vec3 aBr; uniform float uTempo; uniform float uPx; varying float vA;
        void main() {
          float tipo = aOri.w, vy = aSem.w, vh = aSem.z, h0 = aOri.y - 0.06; // a escultura e os jatos sobem com a água: nas coordenadas deles a superfície fica a 6 cm
          float Tf = (vy + sqrt(vy * vy + 19.6 * max(h0, 0.0))) / 9.8;
          float u = fract(uTempo / Tf * (tipo > 1.5 ? 0.7 : 0.45) + aSem.x), tt = u * Tf, te = uTempo - tt; // te: quando a gota saiu
          vec3 o = aOri.xyz; float rumo = aSem.y;
          if (tipo < 0.5) { float a = rumo + ${GIRO.toFixed(2)} * te; vec2 d = vec2(cos(a), sin(a)); o.xz += vec2(-0.05, 0.1) + d * ${BARRA.toFixed(2)};
            rumo = a + 1.1; } // a gota sai de lado da barra que gira: espiral
          else if (tipo < 1.5) { rumo += aBr.x * sin(aBr.y * te + aBr.z); o.xz += vec2(cos(rumo), sin(rumo)) * 0.8; }
          vec3 p = o + vec3(cos(rumo) * vh * tt, vy * tt - 4.9 * tt * tt, sin(rumo) * vh * tt);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uPx * (tipo > 1.5 ? 0.09 : 0.13) / max(1.0, -mv.z), 1.5, 12.0);
          vA = (tipo > 1.5 ? 0.6 : 0.9) * smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.85, 1.0, u));
        }`,
      fragmentShader: `uniform float uLuz; varying float vA;
        void main() { vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); if (d > 0.25) discard;
          vec3 cor = mix(vec3(0.84, 0.93, 1.0), vec3(1.0, 0.95, 0.82), clamp(uLuz * 0.3, 0.0, 1.0)); // de noite, a água pega a luz dos holofotes
          gl_FragColor = vec4(cor, vA * (1.0 - d * 3.0)); }`,
    });
    const pts = new THREE.Points(geo, mat); pts.position.y = Y_AGUA - 0.06; pts.name = 'Tinguely (jatos)';
    pts.onBeforeRender = (r) => { relogio(); uPx.value = r.domElement.height * 0.5; };
    grupo.add(pts);
  }
  return grupo;
}
