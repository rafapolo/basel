// Basler Weihnachtsmarkt (2026-12-15): do fim de novembro a 23/12, das 10h30 às 21h30, na Barfüsserplatz e na Münsterplatz.
// Barracas de madeira com telhado de duas águas (boa parte coberta de neve falsa e todas com guirlanda de abeto), cordões de
// luzinhas quentes que acendem ao entardecer, uma árvore de Natal grande em cada praça e gente (mais densa no fim da tarde).
// Tudo instanciado e sem PointLight: a luz de noite é emissiva (lâmpadas, vitrine das barracas, poças de luz no chão).
import { amostrar, deslocar, criarLivre, criarSemArvore, criarFios, criarHalos, criarMultidao, mergeSimples, rng, suave } from './comum.js';

const TAU = Math.PI * 2;
// praças: árvore (x, z), fileiras de barracas (polilinhas; a frente olha para a árvore) e o centro delas
const PRACAS = [
  { nome: 'Barfüsserplatz', arvore: [36, 399], h: 14, fileiras: [
    [[16, 381], [50, 384]], [[14, 416], [38, 420]], [[12, 389], [12, 410]],
  ] },
  { nome: 'Münsterplatz', arvore: [183, 178], h: 12, fileiras: [
    [[160, 150], [160, 206]], [[198, 152], [200, 206]], [[168, 146], [192, 146]],
  ] },
];
const LARG = 3.0, PROF = 2.4, PASSO = 3.4; // barraca (m) e espaçamento

// prisma de telhado: seção triangular (z, y) extrudada ao longo de x (largura w)
function prisma(THREE, w, z0, z1, zc, y0, y1) {
  const s = new THREE.Shape(); s.moveTo(z0, y0); s.lineTo(z1, y0); s.lineTo(zc, y1); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }); g.rotateY(-Math.PI / 2); g.translate(w / 2, 0, 0); return g;
}
const caixa = (THREE, w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const pinta = (THREE, g, c) => { const a = new Float32Array(g.attributes.position.count * 3), k = new THREE.Color(c); for (let i = 0; i < a.length; i += 3) { a[i] = k.r; a[i + 1] = k.g; a[i + 2] = k.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };

export async function criar({ THREE, cena, ceu, altura, leve, ruas }) {
  const grupo = new THREE.Group(); grupo.name = 'evento: natal'; grupo.visible = false; cena.add(grupo);
  const r = rng(2025);
  const centros = PRACAS.map((p) => p.arvore), livre = criarLivre(ruas, [-80, 260, 120, 480]), tronco = await criarSemArvore(centros, 70);

  // ---------- onde ficam as barracas ----------
  const barracas = [], lanes = [], fios = criarFios(THREE, { leve });
  for (const P of PRACAS) {
    const [ax, az] = P.arvore;
    for (const pts of P.fileiras) {
      // a normal que olha para a árvore é a frente
      const A = amostrar(pts, PASSO), t = A[0], m = A.at(-1), lado = ((ax - (t.x + m.x) / 2) * -t.tz + (az - (t.z + m.z) / 2) * t.tx) > 0 ? 1 : -1;
      lanes.push({ pts: deslocar(pts, 3.1, lado), praca: P });
      const fila = [];
      for (const s of A) {
        const nx = -s.tz * lado, nz = s.tx * lado;
        if (!livre(s.x, s.z, 4.5) || !livre(s.x + nx * 2, s.z + nz * 2, 2.5) || tronco(s.x, s.z, 1.7)) continue;
        const b = { x: s.x, z: s.z, y: altura(s.x, s.z), ang: Math.atan2(nx, nz), nx, nz, praca: P, neve: r() < 0.62, cor: Math.floor(r() * 4), placa: Math.floor(r() * 6) };
        barracas.push(b); fila.push(b);
      }
      // cordão ao longo dos beirais da frente de cada fileira
      for (let i = 0; i < fila.length - 1; i++) {
        const a = fila[i], b = fila[i + 1]; if (Math.hypot(a.x - b.x, a.z - b.z) > PASSO * 1.6) continue;
        const f = (q) => [q.x + q.nx * (PROF / 2 + 0.55), q.y + 2.45, q.z + q.nz * (PROF / 2 + 0.55)];
        fios.fio(f(a), f(b), 0.35, 0.8, 0xffc56b);
      }
    }
  }

  // ---------- a barraca: corpo, vitrine acesa, telhado, neve, guirlanda, placa e mercadoria ----------
  const nB = barracas.length;
  const corpoG = mergeSimples(THREE, [
    caixa(THREE, LARG, 2.3, 0.12, 0, 1.15, -PROF / 2), caixa(THREE, 0.12, 2.3, PROF, -LARG / 2, 1.15, 0), caixa(THREE, 0.12, 2.3, PROF, LARG / 2, 1.15, 0),
    caixa(THREE, LARG, 1.0, 0.3, 0, 0.5, PROF / 2 - 0.15), caixa(THREE, 0.14, 2.3, 0.14, -LARG / 2, 1.15, PROF / 2), caixa(THREE, 0.14, 2.3, 0.14, LARG / 2, 1.15, PROF / 2),
    caixa(THREE, LARG, 0.12, PROF, 0, 0.06, 0), caixa(THREE, LARG + 0.1, 0.1, 0.5, 0, 1.05, PROF / 2 + 0.1),
  ].map((g) => pinta(THREE, g, '#8a6038')));
  const telhadoG = pinta(THREE, prisma(THREE, LARG + 0.7, -PROF / 2 - 0.25, PROF / 2 + 0.75, 0.15, 2.28, 3.25), '#ffffff');
  const neveG = prisma(THREE, LARG + 0.82, -PROF / 2 - 0.3, PROF / 2 + 0.8, 0.15, 2.36, 3.38);
  const guirlG = mergeSimples(THREE, [pinta(THREE, caixa(THREE, LARG + 0.6, 0.2, 0.2, 0, 2.28, PROF / 2 + 0.72), '#2f6a3a'),
    ...[-1.2, -0.4, 0.4, 1.2].map((x) => pinta(THREE, new THREE.SphereGeometry(0.1, 5, 4).translate(x, 2.2, PROF / 2 + 0.84), '#c8102e'))]);
  const mercG = mergeSimples(THREE, [-1.1, -0.55, 0, 0.55, 1.1].map((x, i) => pinta(THREE, caixa(THREE, 0.34, 0.25 + (i % 2) * 0.12, 0.3, x, 1.12 + (i % 2) * 0.05, PROF / 2 - 0.1), '#ffffff')));
  const placaG = pinta(THREE, caixa(THREE, 1.5, 0.45, 0.06, 0, 2.0, PROF / 2 + 0.55), '#ffffff');
  const matVitrine = new THREE.MeshBasicMaterial({ color: 0xffb860 });
  const vitrineG = new THREE.PlaneGeometry(LARG - 0.2, 1.15).translate(0, 1.7, -PROF / 2 + 0.07);
  const matMad = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const inst = (g, m, n, sombra = false) => { const o = new THREE.InstancedMesh(g, m, Math.max(1, n)); o.count = n; o.castShadow = sombra; o.receiveShadow = true; o.frustumCulled = false; grupo.add(o); return o; };
  const mCorpo = inst(corpoG, matMad, nB, !leve), mVit = inst(vitrineG, matVitrine, nB);
  const mTel = inst(telhadoG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), nB, !leve);
  const mGuir = inst(guirlG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), nB);
  const mMerc = inst(mercG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), nB);
  const mPlaca = inst(placaG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), nB);
  const nNeve = barracas.filter((b) => b.neve).length;
  const mNeve = inst(neveG, new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 1 }), nNeve);
  const TELHAS = ['#4a2f1e', '#8c2f2a', '#2f4f3a', '#5b4a3a'], PLACAS = ['#c8102e', '#e8b42a', '#f4f1ea', '#2f7a4a', '#c46a1a', '#3a6aa8'], MERC = ['#d9a441', '#c8102e', '#f4f1ea', '#8a5a2b', '#2f7a4a'];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), E = new THREE.Vector3(1, 1, 1), C = new THREE.Color(), Y = new THREE.Vector3(0, 1, 0);
  let ni = 0;
  barracas.forEach((b, i) => {
    Q.setFromAxisAngle(Y, b.ang); M.compose(V.set(b.x, b.y, b.z), Q, E);
    for (const m of [mCorpo, mVit, mTel, mGuir, mMerc, mPlaca]) m.setMatrixAt(i, M);
    if (b.neve) mNeve.setMatrixAt(ni++, M);
    mTel.setColorAt(i, C.set(TELHAS[b.cor])); mPlaca.setColorAt(i, C.set(PLACAS[b.placa])); mMerc.setColorAt(i, C.set(MERC[(b.cor + b.placa) % MERC.length]));
    mGuir.setColorAt(i, C.set('#ffffff'));
  });

  // ---------- árvore de Natal: cones empilhados, estrela, lâmpadas em espiral e bolas ----------
  const arvores = PRACAS.map((P) => {
    const [x, z] = P.arvore, y = altura(x, z), h = P.h, g = new THREE.Group(); g.position.set(x, y, z); grupo.add(g);
    const verde = new THREE.MeshStandardMaterial({ color: 0x1d4d2b, roughness: 0.95, flatShading: true });
    // 6 andares de cone, cada um mais estreito, com a barra pendendo sobre o de baixo (parece abeto de verdade)
    const nA = 6; for (let k = 0; k < nA; k++) { const t = k / nA, rr = h * 0.5 * (1 - t * 0.86), hh = h * 0.24; const c = new THREE.Mesh(new THREE.ConeGeometry(rr, hh, 12), verde); c.position.y = h * 0.16 + t * h * 0.78 + hh * 0.5; c.castShadow = !leve; g.add(c); }
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, h * 0.25, 6), new THREE.MeshStandardMaterial({ color: 0x4a3322 })); tr.position.y = h * 0.1; g.add(tr);
    const estrela = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0).scale(1, 1, 0.45), new THREE.MeshBasicMaterial({ color: 0xffe38a })); estrela.position.y = h * 1.02; g.add(estrela);
    // lâmpadas e bolas na superfície dos cones (espiral que desce)
    const nL = leve ? 70 : 140, nBo = leve ? 24 : 48;
    const lamp = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.13, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), nL);
    const bola = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 6, 5), new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.6 }), nBo);
    const raioEm = (yy) => { const t = Math.min(1, Math.max(0, (yy - h * 0.16) / (h * 0.9))); return Math.max(0.1, h * 0.5 * (1 - t * 0.9) * 0.8 + 0.15); };
    for (let i = 0; i < nL; i++) { const t = i / nL, yy = h * (0.9 - t * 0.7), a = t * TAU * 7, rr = raioEm(yy) * 1.02; M.makeTranslation(Math.cos(a) * rr, yy, Math.sin(a) * rr); lamp.setMatrixAt(i, M); lamp.setColorAt(i, C.set(i % 9 === 0 ? 0xff8a5a : 0xffd48a)); }
    for (let i = 0; i < nBo; i++) { const t = (i + 0.5) / nBo, yy = h * (0.85 - t * 0.6), a = t * TAU * 5 + 1, rr = raioEm(yy) * 1.04; M.makeTranslation(Math.cos(a) * rr, yy, Math.sin(a) * rr); bola.setMatrixAt(i, M); bola.setColorAt(i, C.set(['#c8102e', '#e8b42a', '#f4f1ea'][i % 3])); }
    lamp.frustumCulled = bola.frustumCulled = false; g.add(lamp, bola);
    // fios do alto da árvore aos telhados das barracas mais próximas (o "céu de luzes" do mercado)
    const perto = barracas.filter((b) => b.praca === P && Math.hypot(b.x - x, b.z - z) < 30).filter((_, i) => i % 3 === 0);
    for (const b of perto) fios.fio([x, y + h * 0.96, z], [b.x, b.y + 3.2, b.z], Math.min(3, 1 + Math.hypot(b.x - x, b.z - z) * 0.08), 1.3, [0xffc56b, 0xffe3b0]);
    return { g, lamp, estrela, verde };
  });
  const lampMat = arvores.map((a) => a.lamp.material);
  const luzes = fios.construir(grupo);
  const halos = criarHalos(THREE, grupo, barracas.map((b) => [b.x + b.nx * 3.2, b.z + b.nz * 3.2, 4.2]), altura, { max: leve ? 0 : 400 });

  // ---------- gente: parada junto às barracas e passeando pelos corredores em frente a elas ----------
  const nG = leve ? 110 : 230;
  const paradas = barracas.map((b) => { const lat = (r() - 0.5) * 2.2, fr = 1.65 + r() * 0.7; return { x: b.x + b.nx * fr + -b.nz * lat, z: b.z + b.nz * fr + b.nx * lat, rumo: Math.atan2(-b.nx, -b.nz) }; });
  const multidao = criarMultidao(THREE, grupo, altura, { n: nG, lanes: lanes.map((l) => l.pts), paradas, seed: 41 });

  let ult = 0;
  function atualizar(agora, e) {
    const dt = Math.min(0.1, Math.max(0, agora - ult)); ult = agora;
    const n = e.noite;
    // luz: lâmpadas e vitrines mais fortes ao anoitecer (por dia ficam apagadas por trás do brilho do sol)
    luzes.brilho(0.35 + 0.75 * n); matVitrine.color.setScalar(0.3 + 0.45 * n); // 2026-12-15: mais fracas (estouravam)
    for (const m of lampMat) m.color.setScalar(0.35 + 0.7 * n);
    for (const a of arvores) a.estrela.material.color.setScalar(0.6 + 0.5 * n);
    halos.opacidade(suave(0.15, 0.8, n) * 0.25);
    // densidade de gente: baixa de manhã, cheia no fim da tarde (Feierabend), esvazia perto do fechamento
    multidao.atualizar(agora, dt, 0.28 + 0.72 * Math.exp(-(((e.hora - 17.6) / 2.8) ** 2)), n);
  }
  function ligar(on) { grupo.visible = on; }
  return { grupo, atualizar, ligar };
}
