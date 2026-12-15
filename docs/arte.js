// Arte pública e memoriais (OSM: tourism=artwork, historic=memorial|monument): o que o centro tinha de estátuas, esculturas e
// placas e a cidade não mostrava.
// - esculturas, estátuas, bustos, instalações, pedras e o obelisco: pedestal de pedra e figura abstrata simples (humana, pilha
//   de blocos, anel, bicho, busto, monólito, haste, pedra); bronze verde-escuro, pedra clara, aço, vermelho… conforme o `material`
// - murais e mosaicos (retângulos de cor viva com manchas) e relevos (moldura de pedra) encostados na parede mais próxima
// - placas de memorial (bronze ou pedra, a 1,6 m) e stolpersteine (quadradinhos de latão no chão rente à fachada)
// Posições: docs/data/arte.json (script/arte.py); o `nome` de cada obra fica no JSON para um futuro rótulo (não se desenha texto).
// Tudo em InstancedMesh fatiada por distância (blocos.js): ~20 chamadas de desenho no total e nenhuma textura.
// criarArte({ cena, altura, ceu, U, leve, cotaPonte }) -> { grupo, estat }
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fatiarInstancias } from './blocos.js';

const hash = (i) => { let x = Math.imul(i + 1, 0x9e3779b1); x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); return ((x ^ (x >>> 13)) >>> 0) / 4294967296; };
const M4 = (x, y, z, rx = 0, ry = 0, rz = 0, s = [1, 1, 1]) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(...s));
const sem = (g) => { const x = g.index ? g.toNonIndexed() : g; x.deleteAttribute('uv'); return x; };
const junta = (gs) => mergeGeometries(gs.map(sem));
const caixa = (a, b, c, ...t) => new THREE.BoxGeometry(a, b, c).applyMatrix4(M4(...t));
const cil = (rt, rb, h, seg, ...t) => new THREE.CylinderGeometry(rt, rb, h, seg).applyMatrix4(M4(...t));
const esfera = (r, ...t) => new THREE.SphereGeometry(r, 8, 6).applyMatrix4(M4(...t));

// cores por índice de material (arte.py): bronze verde-escuro, pedra clara, aço, vermelho, arenito, granito, mármore, madeira, plástico, latão
const MATERIAL = [0x3d5a4a, 0xc8c3b4, 0x8b9296, 0xb3281f, 0xb98a6c, 0x6c6b69, 0xe7e5de, 0x7b5b3a, 0xe3a032, 0xb59a45].map((c) => new THREE.Color(c));
// placas: bronze escuro, pedra, ouro (índices 0, 1 e 9)
const PLACA = { 0: 0x5d4b2e, 1: 0x9b9588, 9: 0xb8993b };
const VIVAS = ['#d63b2f', '#f2b705', '#1f78c8', '#2fa36b', '#e8590c', '#8e44ad', '#f4efe2', '#e84a8a', '#18b3b0', '#1d2a5b'].map((c) => new THREE.Color(c));

// figuras de 1 m de altura, base em y = 0 (a escala é a altura da obra)
const FIGURAS = [
  junta([cil(0.1, 0.17, 0.62, 8, 0, 0.31, 0), caixa(0.32, 0.2, 0.17, 0, 0.72, 0), esfera(0.08, 0, 0.9, 0), caixa(0.07, 0.34, 0.07, -0.2, 0.66, 0, 0, 0, 0.18), caixa(0.07, 0.34, 0.07, 0.2, 0.7, 0, 0, 0, -0.35)]), // 0 humana
  junta([caixa(0.34, 0.5, 0.3, 0, 0.25, 0, 0, 0.5, 0), esfera(0.22, 0.12, 0.72, 0), new THREE.ConeGeometry(0.15, 0.36, 5).applyMatrix4(M4(-0.14, 0.88, 0, 0, 0, 0.5))]), // 1 pilha abstrata
  junta([caixa(0.5, 0.06, 0.2, 0, 0.03, 0), new THREE.TorusGeometry(0.34, 0.07, 6, 14).applyMatrix4(M4(0, 0.42, 0)), esfera(0.09, 0.2, 0.9, 0)]), // 2 anel
  junta([esfera(0.5, 0, 0.5, 0, 0, 0, 0, [0.9, 0.5, 0.5]), esfera(0.17, 0.7, 0.72, 0), cil(0.07, 0.07, 0.4, 5, 0.45, 0.2, 0.18), cil(0.07, 0.07, 0.4, 5, 0.45, 0.2, -0.18), cil(0.07, 0.07, 0.4, 5, -0.45, 0.2, 0.18), cil(0.07, 0.07, 0.4, 5, -0.45, 0.2, -0.18), caixa(0.4, 0.05, 0.05, -0.62, 0.62, 0, 0, 0, 0.5)].map((g) => g.rotateY(-Math.PI / 2))), // 3 bicho (a cabeça vai para +z)
  junta([caixa(0.52, 0.3, 0.3, 0, 0.15, 0), cil(0.07, 0.1, 0.12, 6, 0, 0.36, 0), esfera(0.2, 0, 0.62, 0, 0, 0, 0, [0.85, 1.1, 0.95])]), // 4 busto
  junta([cil(0.24, 0.34, 0.9, 4, 0, 0.45, 0, 0, Math.PI / 4), new THREE.ConeGeometry(0.24, 0.1, 4).applyMatrix4(M4(0, 0.95, 0, 0, Math.PI / 4, 0))]), // 5 monólito (obelisco, pedras)
  junta([cil(0.035, 0.07, 1.0, 6, 0, 0.5, 0), esfera(0.13, 0, 0.96, 0), caixa(0.5, 0.05, 0.05, 0.15, 0.78, 0, 0, 0, 0.35)]), // 6 haste
  junta([esfera(0.5, 0, 0.3, 0, 0, 0, 0, [1, 0.62, 0.8]), esfera(0.34, 0.1, 0.78, 0.05, 0, 0, 0, [1, 0.7, 0.85])]), // 7 pedra sobre pedra
];

export async function criarArte({ cena, altura, ceu, U, leve = false, cotaPonte = () => null, base = 'data/' }) {
  const D = await fetch(base + 'arte.json').then((r) => r.json()), t0 = performance.now();
  const grupo = new THREE.Group(); grupo.name = 'arte'; cena.add(grupo);
  const estat = {};
  const noChao = (x, z) => cotaPonte(x, z) ?? altura(x, z);
  const q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), v = new THREE.Vector3(), s3 = new THREE.Vector3();
  // itens: [{ x, y, z, r, sx, sy, sz, cor }]
  function instanciar(nome, geo, mat, itens, { sombra = true, dist = 300 } = {}) {
    if (!itens.length) return;
    const im = new THREE.InstancedMesh(geo, mat, itens.length);
    itens.forEach((it, i) => {
      q.setFromAxisAngle(UP, it.r ?? 0);
      im.setMatrixAt(i, m4.compose(v.set(it.x, it.y, it.z), q, s3.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1)));
      im.setColorAt(i, it.cor);
    });
    im.castShadow = sombra && !leve; im.receiveShadow = !leve; im.name = nome;
    estat[nome] = itens.length;
    grupo.add(fatiarInstancias(THREE, im, 150, dist));
  }
  const unidade = new THREE.BoxGeometry(1, 1, 1); unidade.deleteAttribute('uv');
  const mat = (r, m = 0.1) => new THREE.MeshStandardMaterial({ roughness: r, metalness: m });

  // ---------- painéis na parede: cada peça é uma caixa unitária escalada, no referencial da parede (x ao longo, y para cima, z para fora) ----------
  const P = [];
  const peca = (x, z, a, y, ox, oy, oz, sx, sy, sz, cor) => {
    const c = Math.cos(a), s = Math.sin(a);
    P.push({ x: x + ox * c + oz * s, z: z - ox * s + oz * c, y: y + oy, r: a, sx, sy, sz, cor: cor instanceof THREE.Color ? cor : new THREE.Color(cor) });
  };
  for (const [x, z, a, w, h, yc, tipo, cor, seed] of D.paineis) {
    const y0 = noChao(x, z), r = (k) => hash(seed + k);
    if (tipo === 0) { // placa: lâmina de bronze ou pedra com miolo em relevo mais claro
      const c = new THREE.Color(PLACA[cor] ?? PLACA[0]);
      peca(x, z, a, y0, 0, yc, 0, w, h, 0.05, c);
      peca(x, z, a, y0, 0, yc, 0.03, w * 0.82, h * 0.78, 0.03, c.clone().offsetHSL(0, 0, cor === 0 ? 0.08 : -0.1));
      peca(x, z, a, y0, 0, yc + h * 0.18, 0.05, w * 0.5, 0.025, 0.02, c.clone().offsetHSL(0, 0, cor === 0 ? 0.2 : -0.22)); // linhas de texto
      peca(x, z, a, y0, 0, yc - h * 0.05, 0.05, w * 0.58, 0.025, 0.02, c.clone().offsetHSL(0, 0, cor === 0 ? 0.2 : -0.22));
    } else if (tipo === 1) { // relevo: moldura de pedra com campo mais escuro e duas figuras salientes
      const c = new THREE.Color(cor === 0 ? 0x5a5a48 : MATERIAL[cor] ?? MATERIAL[1]);
      peca(x, z, a, y0, 0, yc, 0, w, h, 0.12, c);
      peca(x, z, a, y0, 0, yc, 0.06, w * 0.84, h * 0.84, 0.05, c.clone().offsetHSL(0, 0, -0.12));
      for (let k = 0; k < 2; k++) peca(x, z, a, y0, (k - 0.5) * w * 0.38, yc - h * 0.04, 0.12, w * 0.2, h * 0.55, 0.12, c.clone().offsetHSL(0, 0, 0.06));
    } else { // mural (2) e mosaico (3): base de cor viva e manchas de outras cores
      const b = VIVAS[Math.floor(r(1) * VIVAS.length)];
      peca(x, z, a, y0, 0, yc, 0, w, h, 0.05, b);
      const n = tipo === 3 ? 7 : 4;
      for (let k = 0; k < n; k++) {
        const c = VIVAS[Math.floor(r(10 + k) * VIVAS.length)], ww = w * (0.18 + 0.3 * r(20 + k)), hh = h * (0.2 + 0.4 * r(30 + k));
        peca(x, z, a, y0, (r(40 + k) - 0.5) * (w - ww), yc + (r(50 + k) - 0.5) * (h - hh), 0.03 + 0.005 * k, ww, hh, 0.02, c);
      }
    }
  }
  instanciar('arte-paineis', unidade, mat(0.8), P, { sombra: false, dist: 220 });

  // ---------- stolpersteine: 13 cm de latão no chão ----------
  instanciar('arte-stolpersteine', unidade, mat(0.35, 0.6), D.chao.map(([x, z, a]) => ({ x, y: noChao(x, z) + 0.03, z, r: a, sx: 0.13, sy: 0.05, sz: 0.13, cor: new THREE.Color(0xc4a43a) })), { sombra: false, dist: 90 });

  // ---------- esculturas, estátuas, bustos, instalações, pedras: pedestal + figura ----------
  const ped = [], cap = [], fig = FIGURAS.map(() => []);
  for (const [x, z, a, tipo, vr, H, Hp, cor, seed] of D.estatuas) {
    const y0 = noChao(x, z), pedra = new THREE.Color(0xb6b0a2).offsetHSL(0, 0, (hash(seed) - 0.5) * 0.12);
    const larg = tipo === 'busto' ? 0.55 : tipo === 'estatua' ? 1.0 : 0.9;
    if (Hp > 0) {
      ped.push({ x, y: y0, z, r: a, sx: larg, sy: Hp, sz: larg, cor: pedra });
      cap.push({ x, y: y0 + Hp - 0.06, z, r: a, sx: larg + 0.14, sy: 0.12, sz: larg + 0.14, cor: pedra.clone().offsetHSL(0, 0, -0.07) });
      if (tipo !== 'busto') cap.push({ x, y: y0, z, r: a, sx: larg + 0.2, sy: 0.14, sz: larg + 0.2, cor: pedra.clone().offsetHSL(0, 0, -0.07) });
    }
    const f = { x, y: y0 + Hp, z, r: a, sx: H, sy: H, sz: H, cor: MATERIAL[cor] ?? MATERIAL[0] };
    if (vr === 5) { f.sx = f.sz = tipo === 'obelisco' ? 0.55 : H * 0.6; }
    if (vr === 2) { f.sx = f.sz = H * 0.9; }
    fig[vr].push(f);
  }
  const mp = mat(0.9, 0), mf = mat(0.55, 0.3);
  instanciar('arte-pedestais', unidade.clone().translate(0, 0.5, 0), mp, ped, { dist: 450 });
  instanciar('arte-pedestais-capa', unidade.clone().translate(0, 0.5, 0), mp, cap, { dist: 450 });
  fig.forEach((it, i) => instanciar('arte-figura-' + i, FIGURAS[i], mf, it, { dist: 500 }));
  estat.ms = Math.round(performance.now() - t0);
  return { grupo, estat };
}
