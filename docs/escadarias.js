// Escadarias do Theater Basel (2026-12-07): os três lances largos de concreto que sobem da Theaterplatz (Tinguely-Brunnen,
// ~17 m) ao pátio da escultura de Serra (~20 m) e dali ao terraço do foyer (~23 m) e à entrada lateral (~26 m). O relevo
// do recorte (swissALTI3D) só tem uma rampa lisa ali, e o OSM só tem a linha de cada metade (highway=steps, 18 a 22
// degraus, corrimão no meio). Contornos medidos na SWISSIMAGE, com os lados paralelos aos muros do OSM (ways
// 1553793503–05); cotas de baixo e de cima lidas no relevo logo fora de cada lance (a de baixo pela borda mais alta, para o chão não subir
// sobre o primeiro degrau), degraus de ~15 cm.
// rebaixarEscadas() (chao.js) desce o relevo sob os degraus até o plano da escada, senão a rampa atravessa os degraus.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// sentido de subida (U) e de largura (LAT), o mesmo nos três lances: ~13° do sul local (+z)
const U = [-0.228, 0.974], LAT = [0.974, 0.228];
// a: canto de baixo à esquerda (x, z); w: largura ao longo de LAT; L: comprimento ao longo de U; h0/h1: cotas; n: degraus
const LANCES = [
  { a: [57.4, 532.0], w: 16.6, L: 9.0, h0: 16.95, h1: 19.85, n: 19 }, // Theaterplatz → pátio da Serra, junto ao kult.kino
  { a: [73.5, 555.9], w: 13.3, L: 8.3, h0: 20.55, h1: 22.92, n: 16 }, // pátio da Serra → terraço do foyer
  { a: [87.3, 573.5], w: 9.5, L: 10.4, h0: 23.45, h1: 25.96, n: 16 }, // terraço → entrada lateral, junto ao teatro
];
const MURETA = 0.3, H_MURETA = 0.85, PATAMAR = 0.8;
const pt = (a, s, t) => [a[0] + U[0] * s + LAT[0] * t, a[1] + U[1] * s + LAT[1] * t];

// pos: x, y, z intercalados (o relevo do recorte). Dentro de cada lance, com as muretas e o patamar, nenhum vértice fica
// acima do plano da escada (que passa pela quina de trás de cada degrau)
export function rebaixarEscadas(pos) {
  for (const { a, w, L, h0, h1 } of LANCES) {
    for (let k = 0; k < pos.length; k += 3) {
      const dx = pos[k] - a[0], dz = pos[k + 2] - a[1];
      const s = dx * U[0] + dz * U[1], t = dx * LAT[0] + dz * LAT[1];
      if (s < -0.2 || s > L + PATAMAR || t < -MURETA || t > w + MURETA) continue;
      const y = h0 + (h1 - h0) * Math.min(1, Math.max(0, s / L)) - 0.04;
      if (pos[k + 1] > y) pos[k + 1] = y;
    }
  }
}

export function criarEscadarias(g, { leve = false } = {}) {
  const degraus = [], muretas = [], ferro = [];
  // caixa orientada: centro (x, z), comprimento s ao longo de U, largura t ao longo de LAT, de y0 a y1
  const ang = Math.atan2(U[0], U[1]);
  const caixa = (lista, x, z, s, t, y0, y1) => lista.push(new THREE.BoxGeometry(t, y1 - y0, s).rotateY(ang).translate(x, (y0 + y1) / 2, z));
  // prisma inclinado (mureta, corrimão): faixa t0..t1 ao longo de s = 0..L a partir de a; topo de ya a yb, base de ba a bb
  const rampa = (lista, a, t0, t1, L, ya, yb, ba, bb) => {
    const c = [[0, t0], [0, t1], [L, t1], [L, t0]].map(([s, t]) => pt(a, s, t)), topo = [ya, ya, yb, yb], fundo = [ba, ba, bb, bb];
    const P = [];
    for (let i = 0; i < 4; i++) P.push(c[i][0], fundo[i], c[i][1]);
    for (let i = 0; i < 4; i++) P.push(c[i][0], topo[i], c[i][1]);
    const F = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    const pos = [];
    for (const f of F) for (const k of [f[0], f[1], f[2], f[0], f[2], f[3]]) pos.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    lista.push(geo); // a ordem dos cantos muda com o lado: o material é DoubleSide
  };
  for (const { a, w, L, h0, h1, n } of LANCES) {
    const run = L / n, rise = (h1 - h0) / n, base = h0 - 0.6;
    for (let k = 0; k < n; k++) {
      const [x, z] = pt(a, (k + 0.5) * run, w / 2);
      caixa(degraus, x, z, run + 0.01, w, base, h0 + (k + 1) * rise);
    }
    { const [x, z] = pt(a, L + PATAMAR / 2, w / 2); caixa(degraus, x, z, PATAMAR, w, base, h1); } // patamar até o chão de cima
    // muretas de concreto nos dois lados, acompanhando o declive
    for (const [t0, t1] of [[-MURETA, 0], [w, w + MURETA]]) rampa(muretas, a, t0, t1, L + PATAMAR, h0 + H_MURETA, h1 + H_MURETA, base, base);
    // corrimão no meio (entre as duas metades do OSM): barra inclinada a 0,9 m sobre montantes
    const tm = w / 2, alt = 0.9, perfil = (s) => h0 + ((h1 - h0) * s) / L + rise / 2;
    const s0 = 0.25, s1 = L - 0.25;
    rampa(ferro, pt(a, s0, 0), tm - 0.025, tm + 0.025, s1 - s0, perfil(s0) + alt + 0.05, perfil(s1) + alt + 0.05, perfil(s0) + alt, perfil(s1) + alt);
    const nPost = Math.max(2, Math.round(L / 2.2));
    for (let i = 0; i <= nPost; i++) {
      const s = s0 + ((s1 - s0) * i) / nPost, [x, z] = pt(a, s, tm);
      caixa(ferro, x, z, 0.045, 0.045, h0 + Math.min(n, Math.ceil(s / run)) * rise, perfil(s) + alt);
    }
  }
  const grupo = new THREE.Group(); grupo.name = 'escadarias do Theater Basel'; g.add(grupo);
  const concreto = new THREE.MeshStandardMaterial({ color: 0xb9b4aa, roughness: 0.92 });
  const muro = new THREE.MeshStandardMaterial({ color: 0xa7a299, roughness: 0.95, side: THREE.DoubleSide });
  const metal = new THREE.MeshStandardMaterial({ color: 0x55585a, roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide });
  const malha = (lista, mat) => {
    const m = new THREE.Mesh(mergeGeometries(lista.map((q) => { q = q.index ? q.toNonIndexed() : q; if (q.attributes.uv) q.deleteAttribute('uv'); return q; })), mat);
    m.castShadow = !leve; m.receiveShadow = true; grupo.add(m); return m;
  };
  malha(degraus, concreto); malha(muretas, muro); malha(ferro, metal);
  return grupo;
}
