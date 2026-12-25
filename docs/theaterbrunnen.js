// Tinguely-Brunnen (Fasnachtsbrunnen, Jean Tinguely, 1977) na Theaterplatz, diante do Theater Basel (2026-12-06). Antes
// havia ali um fontanário genérico de pedra (detalhes.js, do amenity=fountain do OSM) no meio da bacia.
// Medidas e posições:
// - bacia: OSM way 84594477 (amenity=fountain, «Tinguely-Brunnen»), o octógono torto de ~20 × 20 m onde ficava o palco do
//   antigo Stadttheater; espelho d'água raso e escuro com borda baixa de concreto; chão a ~20 m (relevo do recorte)
// - as dez máquinas, nos nós tourism=artwork do OSM (10964124728–37), com o nome de cada uma: dr Theaterkopf (a maior, a
//   cabeça), d'Fontääne (o jato alto), dr Spritzer, dr Schuufler (a pá), s'Seechter, dr Waggler, dr Querpfyffer (o
//   flautim), dr Wäädel (o rabo), d'Spinne (a aranha) e dr Suuser (o rodopio). Ferro pintado de preto, rodas, canos e
//   bicos que giram, abanam e jogam água; tamanhos e gestos pelas fotos do Commons («Tinguely in Basel 01.jpg» e a
//   categoria «Fasnachtsbrunnen (Basel)»), sem pretensão de réplica peça por peça
// Poucas chamadas de desenho, como tinguely.js: borda (1), água (1), ferro (1, o movimento no shader de vértice) e jatos
// (1, gotas calculadas no shader).
import * as THREE from 'three';
import { injetarReflexo } from './luz-ceu.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// contorno da bacia (x, z locais), sentido do OSM
const BACIA = [[84.3, 513.4], [81.3, 526.9], [92.5, 529.7], [96.2, 528.0], [98.9, 524.5], [101.5, 512.5], [90.6, 509.9], [86.4, 510.9]];
export const CENTRO_BRUNNEN = [91.3, 519.6];
const BORDA = 0.45, Y_AGUA = 0.2, Y_BORDA = 0.34; // acima da cota mais alta do chão na borda

// contorno deslocado para fora a partir do centro (a bacia é quase convexa)
const desloca = (P, d) => P.map(([x, z]) => { const r = Math.hypot(x, z); return [x * (1 + d / r), z * (1 + d / r)]; });

export function criarTheaterbrunnen(g, { altura, leve = false } = {}) {
  const [CX, CZ] = CENTRO_BRUNNEN;
  const y0 = Math.max(...BACIA.map(([x, z]) => altura(x, z)).filter(Number.isFinite));
  const grupo = new THREE.Group(); grupo.name = 'Tinguely-Brunnen (Theaterplatz)'; grupo.position.set(CX, y0, CZ); g.add(grupo);
  const L = BACIA.map(([x, z]) => [x - CX, z - CZ]);
  const UL = window.detalhes?.UL;
  const uTempo = { value: 0 }, uLuz = UL?.uLuz ?? { value: 0 };
  const relogio = () => { uTempo.value = UL ? UL.uTempo.value : performance.now() / 1000; };

  // ---------- borda de concreto: parede de dentro, topo e parede de fora até abaixo do chão ----------
  {
    const fora = desloca(L, BORDA), P = [], I = [];
    const anel = (A, ya, B, yb) => { // faixa entre os contornos A (cota ya) e B (cota yb)
      for (let i = 0; i < A.length; i++) {
        const j = (i + 1) % A.length, v = P.length / 3;
        P.push(A[i][0], ya, A[i][1], A[j][0], ya, A[j][1], B[j][0], yb, B[j][1], B[i][0], yb, B[i][1]);
        I.push(v, v + 1, v + 2, v, v + 2, v + 3);
      }
    };
    anel(L, Y_AGUA - 0.3, L, Y_BORDA); // dentro
    anel(L, Y_BORDA, fora, Y_BORDA); // topo
    anel(fora, Y_BORDA, fora, -0.6); // fora, enterrada
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setIndex(I);
    const ng = geo.toNonIndexed(); ng.computeVertexNormals();
    const m = new THREE.Mesh(ng, new THREE.MeshStandardMaterial({ color: 0x8c8780, roughness: 0.9, metalness: 0, side: THREE.DoubleSide }));
    m.name = 'Tinguely-Brunnen (borda)'; m.receiveShadow = true; m.castShadow = !leve; grupo.add(m);
  }

  // ---------- água: rasa e azul-clara (pedido de 2026-12-25; era um espelho preto), ondas pela normal, mais agitadas perto das máquinas ----------
  {
    const mat = new THREE.MeshStandardMaterial({ color: 0x8fcfe6, roughness: 0.07, metalness: 0 });
    mat.userData.semNeve = true;
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uTempo, uLuz });
      injetarReflexo(s, { f0: 0.03, forca: 0.8, linha: 0.2 }); // o céu e as casas na água (luz-ceu.js)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vTb;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTb = position.xz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vTb; uniform float uTempo; uniform float uLuz;')
        .replace('#include <color_fragment>', `#include <color_fragment>
  { // luz que dança no fundo raso (cáusticas), sobre o azul-claro
    vec2 pA = vTb * 1.9; float t = uTempo * 0.7;
    float ca = sin(pA.x + t + 1.7 * sin(pA.y * 0.8 - t * 0.6)) * sin(pA.y * 1.1 - t * 0.8 + 1.5 * sin(pA.x * 0.9 + t * 0.5));
    diffuseColor.rgb *= 0.86 + 0.4 * pow(1.0 - abs(ca), 5.0); }`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  { float ag = 0.1 + 0.25 * (0.5 + 0.5 * sin(vTb.x * 0.7 + 1.3) * sin(vTb.y * 0.6 - 0.4));
    vec3 dn = vec3(sin(vTb.x * 4.7 + uTempo * 2.1) + sin(vTb.y * 3.9 - uTempo * 1.8) + 0.6 * sin(length(vTb - vec2(1.7, -5.0)) * 8.0 - uTempo * 5.0), 0.0,
      cos(vTb.y * 5.1 + uTempo * 1.9) + cos(vTb.x * 3.3 - uTempo * 1.5) + 0.6 * cos(length(vTb - vec2(1.0, 1.4)) * 7.0 - uTempo * 4.2));
    normal = normalize(normal + ag * (viewMatrix * vec4(dn, 0.0)).xyz); }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += vec3(0.85, 0.82, 0.7) * uLuz * 0.02;`);
    };
    mat.customProgramCacheKey = () => 'theaterbrunnen-agua';
    const forma = new THREE.Shape(L.map(([x, z]) => new THREE.Vector2(x, -z)));
    const m = new THREE.Mesh(new THREE.ShapeGeometry(forma).rotateX(-Math.PI / 2).translate(0, Y_AGUA, 0), mat);
    m.name = 'Tinguely-Brunnen (água)'; m.receiveShadow = true; m.onBeforeRender = relogio; grupo.add(m);
  }

  // ---------- as dez máquinas: peças com pivô, eixo e movimento (aMov: giro rad/s, amplitude, frequência, fase) ----------
  // jatos: cada um sai de um bico [x, y, z] (na máquina, cota da água = 0), com rumo e velocidades; o bico gira (giro, raio)
  // ou abana (amp, freq, fase) com a peça que o leva
  const V = (x, y, z) => new THREE.Vector3(x, y, z), Y = V(0, 1, 0), BAIXO = V(0, -1, 0);
  const partes = [], jatos = [];
  const PRETO = 0x161615, BRANCO = 0xe8e4da;
  const peca = (geo, { cor = PRETO, piv = V(0, 0, 0), eixo = Y, mov = [0, 0, 0, 0] } = {}) => {
    const x = geo.index ? geo.toNonIndexed() : geo; x.deleteAttribute('uv');
    const n = x.attributes.position.count, k = new THREE.Color(cor), a = (arr) => new THREE.BufferAttribute(new Float32Array(n * arr.length).map((_, i) => arr[i % arr.length]), arr.length);
    x.setAttribute('color', a([k.r, k.g, k.b])); x.setAttribute('aPiv', a(piv.toArray()));
    x.setAttribute('aEixo', a(eixo.clone().normalize().toArray())); x.setAttribute('aMov', a(mov));
    partes.push(x);
  };
  const barra = (a, b, r) => { const d = b.clone().sub(a), Lb = d.length(); return new THREE.CylinderGeometry(r, r, Lb, 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); };
  const tubo = (pts, r) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 5, r, 5, false);
  const roda = (c, e, R, w, o = {}) => { // aro, cubo e raios, girando em volta do próprio eixo
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), e.clone().normalize()), gs = [new THREE.TorusGeometry(R, Math.max(0.025, R * 0.06), 4, 20), new THREE.CylinderGeometry(0.07, 0.07, 0.14, 8).rotateX(Math.PI / 2)];
    for (let i = 0; i < 6; i++) gs.push(new THREE.BoxGeometry(R * 2 - 0.05, 0.03, 0.03).rotateZ((i / 6) * Math.PI));
    for (const x of gs) peca(x.applyQuaternion(q).translate(c.x, c.y, c.z), { piv: c, eixo: e, mov: [w, 0, 0, 0], ...o });
  };
  // jato: n gotas do bico o, rumo, alcance vh e subida vy; giro (rad/s) e raio do braço; amp, freq e fase do abano
  const jato = (o, rumo, vh, vy, n, { giro = 0, raio = 0, amp = 0, freq = 0, fase = 0, abre = 0.08 } = {}) => jatos.push({ o, rumo, vh, vy, n, giro, raio, amp, freq, fase, abre });
  const maq = (x, z) => V(x - CX, 0, z - CZ); // posição da máquina no grupo

  // dr Theaterkopf: a maior, uma cabeça de chapa (disco com olhos) sobre uma torre de vigas; roda grande atrás e dois bicos
  // que abanam e jogam arcos para os lados
  { const p = maq(93.0, 514.6);
    for (const [dx, dz] of [[-0.6, -0.5], [0.6, -0.5], [-0.6, 0.5], [0.6, 0.5]]) peca(barra(p.clone().add(V(dx, -0.1, dz)), p.clone().add(V(dx * 0.35, 2.3, dz * 0.35)), 0.06));
    peca(new THREE.BoxGeometry(0.9, 0.5, 0.6).translate(p.x, p.y + 1.2, p.z));
    const ch = p.clone().add(V(0, 2.9, 0)); // centro da cabeça
    peca(new THREE.CylinderGeometry(0.75, 0.75, 0.08, 20).rotateX(Math.PI / 2).translate(ch.x, ch.y, ch.z + 0.25), { piv: ch, eixo: V(0, 0, 1), mov: [0, 0.25, 0.4, 0] });
    for (const s of [-1, 1]) peca(new THREE.SphereGeometry(0.13, 8, 6).translate(ch.x + s * 0.3, ch.y + 0.15, ch.z + 0.32), { cor: BRANCO, piv: ch, eixo: V(0, 0, 1), mov: [0, 0.25, 0.4, 0] });
    peca(new THREE.BoxGeometry(0.45, 0.08, 0.06).translate(ch.x, ch.y - 0.3, ch.z + 0.31), { piv: ch, eixo: V(0, 0, 1), mov: [0, 0.25, 0.4, 0] });
    roda(p.clone().add(V(0, 2.4, -0.35)), V(0, 0, 1), 0.9, 0.3);
    for (const [s, ph] of [[-1, 0], [1, 2.2]]) {
      const b = p.clone().add(V(s * 0.3, 2.2, 0.1)), rumo = s < 0 ? Math.PI : 0;
      peca(barra(b, b.clone().add(V(Math.cos(rumo) * 0.9, 0.15, Math.sin(rumo) * 0.9)), 0.035), { piv: b, eixo: BAIXO, mov: [0, 0.5, 0.35, ph] });
      jato(b.clone().add(V(0, 0.15, 0)), rumo, 2.4, 1.4, 120, { raio: 0.95, amp: 0.5, freq: 0.35, fase: ph });
    }
  }
  // d'Fontääne: cano em pé com o bico no alto que gira devagar; o jato alto, uns 3 m
  { const p = maq(92.3, 521.0), t = p.clone().add(V(0, 1.6, 0));
    peca(barra(p.clone().add(V(0, -0.1, 0)), t, 0.07)); peca(new THREE.CylinderGeometry(0.35, 0.45, 0.25, 10).translate(p.x, 0.05, p.z));
    roda(p.clone().add(V(0.3, 0.8, 0)), V(1, 0, 0), 0.35, 0.8);
    peca(new THREE.CylinderGeometry(0.06, 0.1, 0.25, 8).translate(t.x, t.y + 0.1, t.z));
    jato(t.clone().add(V(0, 0.25, 0)), 0, 0.25, 7.2, leve ? 120 : 220, { giro: 0.6, raio: 0.02, abre: 6.28 });
  }
  // dr Spritzer: braço comprido que varre de um lado a outro, jogando um arco longo
  { const p = maq(98.0, 514.6), b = p.clone().add(V(0, 1.0, 0));
    peca(barra(p.clone().add(V(0, -0.1, 0)), b, 0.06)); roda(p.clone().add(V(0, 0.55, 0.15)), V(0, 0, 1), 0.3, -1.0);
    const rumo = 2.4; peca(barra(b, b.clone().add(V(Math.cos(rumo) * 1.4, 0.35, Math.sin(rumo) * 1.4)), 0.04), { piv: b, eixo: BAIXO, mov: [0, 0.7, 0.28, 0.6] });
    jato(b.clone().add(V(0, 0.35, 0)), rumo, 2.9, 1.8, 130, { raio: 1.45, amp: 0.7, freq: 0.28, fase: 0.6 });
  }
  // dr Schuufler: a pá na ponta de um braço que dá a volta e cava a água
  { const p = maq(95.1, 526.6), c = p.clone().add(V(0, 0.9, 0));
    peca(barra(p.clone().add(V(-0.4, -0.1, 0)), c, 0.05)); peca(barra(p.clone().add(V(0.4, -0.1, 0)), c, 0.05));
    const ex = V(1, 0, 0), mv = [-0.9, 0, 0, 0];
    peca(new THREE.BoxGeometry(0.05, 0.05, 0.85).translate(c.x, c.y, c.z + 0.42), { piv: c, eixo: ex, mov: mv });
    peca(new THREE.BoxGeometry(0.4, 0.04, 0.3).rotateX(0.5).translate(c.x, c.y, c.z + 0.9), { piv: c, eixo: ex, mov: mv });
    jato(c.clone().add(V(0, -0.85, 0.3)), Math.PI / 2, 0.5, 1.4, 50, { abre: 1.2 });
  }
  // s'Seechter: cano curvo que acena e solta um fio d'água em arco
  { const p = maq(88.6, 513.9), b = p.clone().add(V(0, 0.9, 0));
    peca(tubo([p.clone().add(V(0, -0.1, 0)), p.clone().add(V(0.1, 0.5, 0)), b], 0.05));
    const rumo = 3.6; peca(barra(b, b.clone().add(V(Math.cos(rumo) * 0.5, 0.2, Math.sin(rumo) * 0.5)), 0.035), { piv: b, eixo: BAIXO, mov: [0, 0.3, 0.5, 1.3] });
    jato(b.clone().add(V(0, 0.2, 0)), rumo, 1.6, 0.9, 80, { raio: 0.55, amp: 0.3, freq: 0.5, fase: 1.3, abre: 0.03 });
  }
  // dr Waggler: haste alta com bico na ponta que abana depressa
  { const p = maq(96.2, 519.0), b = p.clone().add(V(0, 0.6, 0));
    peca(new THREE.BoxGeometry(0.5, 0.4, 0.4).translate(p.x, 0.25, p.z));
    peca(barra(b, b.clone().add(V(0, 1.4, 0)), 0.03), { piv: b, eixo: V(1, 0, 0), mov: [0, 0.35, 1.6, 0] });
    roda(p.clone().add(V(0, 0.4, 0.25)), V(0, 0, 1), 0.22, 2.0);
    jato(b.clone().add(V(0, 1.4, 0)), Math.PI / 2, 0.9, 1.0, 70, { amp: 0.35, freq: 1.6, abre: 0.4 });
  }
  // dr Querpfyffer: o flautim, um cano deitado com furos que borrifam para cima, balançando
  { const p = maq(84.7, 524.4), c = p.clone().add(V(0, 0.7, 0));
    peca(barra(p.clone().add(V(0, -0.1, 0)), c, 0.05));
    peca(barra(c.clone().add(V(-0.7, 0, 0)), c.clone().add(V(0.7, 0, 0)), 0.05), { piv: c, eixo: V(0, 0, 1), mov: [0, 0.18, 0.9, 0] });
    for (let i = -2; i <= 2; i++) jato(c.clone().add(V(i * 0.3, 0.05, 0)), Math.PI / 2 + i * 0.2, 0.25, 1.6, 30, { abre: 0.5 });
  }
  // dr Wäädel: o rabo, uma vara longa e curva que abana de lado e respinga
  { const p = maq(89.5, 523.8), b = p.clone().add(V(0, 0.45, 0));
    peca(new THREE.CylinderGeometry(0.3, 0.35, 0.45, 8).translate(p.x, 0.12, p.z));
    peca(tubo([b, b.clone().add(V(0.3, 0.8, 0.1)), b.clone().add(V(0.9, 1.3, 0.2)), b.clone().add(V(1.5, 1.2, 0.25))], 0.03), { piv: b, eixo: BAIXO, mov: [0, 0.8, 0.45, 2.0] });
    jato(b.clone().add(V(0, 1.2, 0)), 0.15, 0.6, 0.5, 60, { raio: 1.5, amp: 0.8, freq: 0.45, fase: 2.0, abre: 0.5 });
  }
  // d'Spinne: a aranha, corpo baixo com oito pernas e um borrifador que gira por cima
  { const p = maq(88.3, 519.9), c = p.clone().add(V(0, 0.55, 0));
    peca(new THREE.SphereGeometry(0.32, 10, 7).scale(1, 0.6, 1).translate(c.x, c.y, c.z));
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2, d = V(Math.cos(a), 0, Math.sin(a)); peca(tubo([c.clone().addScaledVector(d, 0.2), c.clone().addScaledVector(d, 0.6).add(V(0, 0.35, 0)), c.clone().addScaledVector(d, 0.95).setY(-0.1)], 0.022)); }
    const t = c.clone().add(V(0, 0.3, 0));
    peca(new THREE.BoxGeometry(0.9, 0.03, 0.03).translate(t.x, t.y, t.z), { piv: t, eixo: BAIXO, mov: [1.4, 0, 0, 0] });
    for (const s of [0, Math.PI]) jato(t, s, 1.1, 0.8, 70, { giro: 1.4, raio: 0.45 });
  }
  // dr Suuser: o rodopio, rotor de pás que gira depressa e espalha gotas em espiral
  { const p = maq(90.7, 517.0), t = p.clone().add(V(0, 1.1, 0));
    peca(barra(p.clone().add(V(0, -0.1, 0)), t, 0.06));
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; peca(new THREE.BoxGeometry(0.7, 0.03, 0.14).translate(0.35, 0, 0).rotateY(-a).translate(t.x, t.y, t.z), { piv: t, eixo: BAIXO, mov: [2.6, 0, 0, 0] }); }
    roda(p.clone().add(V(0, 0.6, 0)), V(0, 0, 1), 0.28, -1.6);
    for (let i = 0; i < 3; i++) jato(t, (i / 3) * Math.PI * 2, 1.3, 0.6, 50, { giro: 2.6, raio: 0.7 });
  }

  // ferro: o movimento das peças no shader de vértice (como tinguely.js)
  {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.5 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uTempo });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec3 aPiv; attribute vec3 aEixo; attribute vec4 aMov; uniform float uTempo;
vec3 girar(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  float angT = aMov.x * uTempo + aMov.y * sin(aMov.z * uTempo + aMov.w);
  objectNormal = girar(objectNormal, aEixo, angT);`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = aPiv + girar(transformed - aPiv, aEixo, angT);');
    };
    mat.customProgramCacheKey = () => 'theaterbrunnen-ferro';
    const geo = mergeGeometries(partes); geo.computeBoundingSphere(); geo.boundingSphere.radius += 2;
    const m = new THREE.Mesh(geo, mat); m.position.y = Y_AGUA; m.name = 'Tinguely-Brunnen (máquinas)'; m.castShadow = !leve; m.receiveShadow = true; m.onBeforeRender = relogio; grupo.add(m);
  }

  // jatos: gotas em parábola no shader; aOri: bico (x, y, z), aSem: fase, rumo, vh, vy; aBr: amp, freq, fase; aGi: giro, raio
  {
    const O = [], S = [], B = [], G = [], k = leve ? 0.5 : 1, rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
    let i = 0;
    for (const j of jatos) for (let q = 0, n = Math.max(8, Math.round(j.n * k)); q < n; q++, i++) {
      O.push(j.o.x, j.o.y, j.o.z); S.push(q / n, j.rumo + (rnd(i) - 0.5) * j.abre, j.vh * (0.9 + rnd(i + 5) * 0.2), j.vy * (0.93 + rnd(i + 2) * 0.14));
      B.push(j.amp, j.freq, j.fase); G.push(j.giro, j.raio);
    }
    const n = O.length / 3, geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('aOri', new THREE.Float32BufferAttribute(O, 3)); geo.setAttribute('aSem', new THREE.Float32BufferAttribute(S, 4));
    geo.setAttribute('aBr', new THREE.Float32BufferAttribute(B, 3)); geo.setAttribute('aGi', new THREE.Float32BufferAttribute(G, 2));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 14);
    const uPx = { value: 400 };
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTempo, uLuz, uPx }, transparent: true, depthWrite: false,
      vertexShader: `attribute vec3 aOri; attribute vec4 aSem; attribute vec3 aBr; attribute vec2 aGi; uniform float uTempo; uniform float uPx; varying float vA;
        void main() {
          float vy = aSem.w, vh = aSem.z, h0 = max(aOri.y, 0.0);
          float Tf = (vy + sqrt(vy * vy + 19.6 * h0)) / 9.8; // até cair na água (y = 0)
          float u = fract(uTempo / Tf * 0.5 + aSem.x), tt = u * Tf, te = uTempo - tt; // te: quando a gota saiu do bico
          float rumo = aSem.y + aGi.x * te + aBr.x * sin(aBr.y * te + aBr.z);
          vec2 d = vec2(cos(rumo), sin(rumo));
          vec3 o = aOri; o.xz += d * aGi.y; // o bico na ponta do braço que gira ou abana
          vec3 p = o + vec3(d.x * vh * tt, vy * tt - 4.9 * tt * tt, d.y * vh * tt);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uPx * 0.12 / max(1.0, -mv.z), 1.5, 12.0);
          vA = 0.85 * smoothstep(0.0, 0.05, u) * (1.0 - smoothstep(0.85, 1.0, u));
        }`,
      fragmentShader: `uniform float uLuz; varying float vA;
        void main() { vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); if (d > 0.25) discard;
          vec3 cor = mix(vec3(0.84, 0.93, 1.0), vec3(1.0, 0.95, 0.82), clamp(uLuz * 0.3, 0.0, 1.0));
          gl_FragColor = vec4(cor, vA * (1.0 - d * 3.0)); }`,
    });
    const pts = new THREE.Points(geo, mat); pts.position.y = Y_AGUA; pts.name = 'Tinguely-Brunnen (jatos)';
    pts.onBeforeRender = (r) => { relogio(); uPx.value = r.domElement.height * 0.5; };
    grupo.add(pts);
  }
  return grupo;
}
