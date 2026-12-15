// Herbstmesse (2026-12-15): a feira de outono de Basel, de 24/10 a 08/11, das 11h às 22h30. A roda-gigante na Münsterplatz,
// carrosséis e um Kettenkarussell na Petersplatz e na Barfüsserplatz, barracas de comida com toldo listrado, luzes coloridas
// de noite e gente. Brinquedos são grupos estáticos que só giram (nada de matriz por quadro além da roda e das cores das
// lâmpadas dela); a luz de noite é emissiva, sem PointLight.
import { amostrar, deslocar, criarLivre, criarSemArvore, criarFios, criarHalos, criarMultidao, mergeSimples, rng, suave } from './comum.js';

const TAU = Math.PI * 2;
const CORES = [0xff3b3b, 0xffd23f, 0x3fd0ff, 0x6bff5a, 0xff6bd6, 0xffffff];
// praças: centro (para as barracas olharem para ele), fileiras de barracas e a área onde se procuram lugares para os brinquedos
const PRACAS = {
  barfi: { centro: [34, 399], fileiras: [[[16, 381], [50, 384]], [[14, 416], [38, 420]], [[12, 389], [12, 410]]] },
  munster: { centro: [180, 178], fileiras: [[[160, 150], [160, 206]], [[198, 152], [200, 206]]] },
  peters: { centro: [-442, -84], fileiras: [[[-492, -113], [-398, -113]], [[-492, -52], [-412, -52]], [[-496, -100], [-496, -65]]] },
};
const LARG = 3.0, PROF = 2.4, PASSO = 3.5;

const caixa = (THREE, w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const pinta = (THREE, g, c) => { const a = new Float32Array(g.attributes.position.count * 3), k = new THREE.Color(c); for (let i = 0; i < a.length; i += 3) { a[i] = k.r; a[i + 1] = k.g; a[i + 2] = k.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
// cilindro entre dois pontos (pernas e raios da roda)
function barra(THREE, a, b, r, cor) {
  const d = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a)), l = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  const g2 = new THREE.CylinderGeometry(r, r, l, 5); g2.applyQuaternion(q); g2.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return pinta(THREE, g2, cor);
}
// cone de gomos listrados (toldo do carrossel): triângulos, cores alternadas
function toldo(THREE, R, h, y, n, c1, c2) {
  const pos = [], cor = [], a = new THREE.Color(c1), b = new THREE.Color(c2);
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * TAU, t1 = ((i + 1) / n) * TAU, c = i % 2 ? b : a;
    pos.push(0, y + h, 0, Math.cos(t1) * R, y, Math.sin(t1) * R, Math.cos(t0) * R, y, Math.sin(t0) * R); for (let k = 0; k < 3; k++) cor.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cor, 3)); g.computeVertexNormals(); return g;
}

export async function criar({ THREE, cena, ceu, altura, leve, ruas }) {
  const grupo = new THREE.Group(); grupo.name = 'evento: herbstmesse'; grupo.visible = false; cena.add(grupo);
  const r = rng(1024);
  const livre = criarLivre(ruas, [-520, 260, -140, 480]), tronco = await criarSemArvore([[-442, -84], [180, 178], [34, 399]], 90);
  const matV = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  const bulbosMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const bulboG = new THREE.IcosahedronGeometry(0.13, 0);
  const C = new THREE.Color(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), E = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
  const fios = criarFios(THREE, { leve });
  const brilhos = [bulbosMat]; // lâmpadas coloridas das atrações: a intensidade segue a noite
  const instBulbos = (g, pts, cores = CORES) => { // g: grupo pai; pts: [x,y,z]
    const m = new THREE.InstancedMesh(bulboG, bulbosMat, pts.length);
    pts.forEach((p, i) => { M.makeTranslation(...p); m.setMatrixAt(i, M); m.setColorAt(i, C.set(cores[i % cores.length])); });
    m.frustumCulled = false; g.add(m); return m;
  };

  // lugar sem tronco para um brinquedo de raio `raio`: a grade de candidatos de cada praça, o que tem menos troncos dentro
  const ocupados = [];
  function lugar(centro, folga, raio) {
    let melhor = null, pior = 1e9;
    for (let dx = -folga; dx <= folga; dx += 3) for (let dz = -folga; dz <= folga; dz += 3) {
      const x = centro[0] + dx, z = centro[1] + dz;
      if (!livre(x, z, raio + 3) || ocupados.some(([ox, oz, or]) => Math.hypot(ox - x, oz - z) < or + raio + 3)) continue;
      let c = 0; for (let a = 0; a < TAU; a += 0.5) for (const rr of [raio * 0.5, raio]) if (tronco(x + Math.cos(a) * rr, z + Math.sin(a) * rr, 1.3)) c++;
      if (tronco(x, z, 1.5)) c += 8;
      if (c < pior) { pior = c; melhor = [x, z]; }
    }
    if (melhor) ocupados.push([melhor[0], melhor[1], raio]);
    return melhor;
  }

  // ---------- carrossel de cavalinhos ----------
  const giram = []; // { g, w }
  function carrossel(x, z, R = 5) {
    const y = altura(x, z), g = new THREE.Group(), gi = new THREE.Group(); g.position.set(x, y, z); g.add(gi);
    const cav = [], pecas = [
      pinta(THREE, new THREE.CylinderGeometry(R, R, 0.45, 20).translate(0, 0.6, 0), '#6b3b22'), pinta(THREE, new THREE.CylinderGeometry(0.5, 0.5, 4.6, 8).translate(0, 2.8, 0), '#e8d6a8'),
      pinta(THREE, new THREE.CylinderGeometry(R + 0.4, R + 0.4, 0.55, 20).translate(0, 5.0, 0), '#c8102e'), pinta(THREE, new THREE.CylinderGeometry(R * 0.3, R * 0.3, 0.45, 10).translate(0, 5.0, 0), '#ffd23f'),
    ];
    const nC = 10; for (let i = 0; i < nC; i++) {
      const a = (i / nC) * TAU, rr = R * 0.72, hy = 1.4 + (i % 2) * 0.35;
      pecas.push(barra(THREE, [Math.cos(a) * rr, 0.8, Math.sin(a) * rr], [Math.cos(a) * rr, 4.8, Math.sin(a) * rr], 0.045, '#d9b34a'));
      cav.push([Math.cos(a) * rr, hy, Math.sin(a) * rr, a]);
    }
    const ge = mergeSimples(THREE, pecas), meshE = new THREE.Mesh(ge, matV); meshE.castShadow = !leve; gi.add(meshE);
    const meshT = new THREE.Mesh(toldo(THREE, R + 0.6, 2.4, 5.25, 16, '#c8102e', '#f4f1ea'), matV); meshT.castShadow = !leve; gi.add(meshT);
    gi.add(new THREE.Mesh(pinta(THREE, new THREE.SphereGeometry(0.35, 6, 5).translate(0, 7.8, 0), '#ffd23f'), new THREE.MeshBasicMaterial({ color: 0xffd23f })));
    // cavalinhos: corpo, pescoço, cabeça e rabo, cada um numa cor
    const hg = mergeSimples(THREE, [caixa(THREE, 0.5, 0.55, 1.3, 0, 0, 0), caixa(THREE, 0.3, 0.7, 0.35, 0, 0.5, 0.6), caixa(THREE, 0.28, 0.3, 0.55, 0, 0.9, 0.85), caixa(THREE, 0.12, 0.5, 0.12, 0, -0.1, -0.7)].map((q) => pinta(THREE, q, '#ffffff')));
    const hm = new THREE.InstancedMesh(hg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), nC); hm.frustumCulled = false;
    const cs = ['#f4f1ea', '#8a5a2b', '#2b2b2b', '#e8b42a', '#c8102e', '#3a6aa8'];
    cav.forEach(([cx, cy, cz, a], i) => { Q.setFromAxisAngle(Y, -a); M.compose(V.set(cx, cy, cz), Q, E); hm.setMatrixAt(i, M); hm.setColorAt(i, C.set(cs[i % cs.length])); }); gi.add(hm);
    const n = 28, pts = Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU) * (R + 0.4), 4.6, Math.sin((i / n) * TAU) * (R + 0.4)]); instBulbos(gi, pts);
    grupo.add(g); giram.push({ g: gi, w: 0.5 });
    return g;
  }

  // ---------- Kettenkarussell: torre central e cadeiras penduradas por correntes, abertas pela força ----------
  function corrente(x, z, R = 3.2) {
    const y = altura(x, z), g = new THREE.Group(), gi = new THREE.Group(); g.position.set(x, y, z); gi.position.y = 9; g.add(gi);
    const base = mergeSimples(THREE, [pinta(THREE, new THREE.CylinderGeometry(1.2, 1.5, 0.5, 10).translate(0, 0.25, 0), '#5a5a62'), pinta(THREE, new THREE.CylinderGeometry(0.45, 0.6, 9, 8).translate(0, 4.5, 0), '#e8d6a8')]);
    const mb = new THREE.Mesh(base, matV); mb.castShadow = !leve; g.add(mb);
    const L = 6, phi = 0.62, nS = 16, pecas = [toldo(THREE, R + 2.4, 1.6, 0.1, 16, '#3a6aa8', '#f4f1ea'), pinta(THREE, new THREE.CylinderGeometry(R + 2.4, R + 2.4, 0.35, 16).translate(0, 0, 0), '#ffd23f')];
    const cad = new THREE.InstancedMesh(mergeSimples(THREE, [caixa(THREE, 0.55, 0.12, 0.5, 0, 0, 0), caixa(THREE, 0.55, 0.5, 0.1, 0, 0.3, -0.25)].map((q) => pinta(THREE, q, '#ffffff'))), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), nS); cad.frustumCulled = false;
    const cores = ['#c8102e', '#ffd23f', '#3a6aa8', '#2f7a4a', '#f4f1ea', '#c46a1a'];
    for (let i = 0; i < nS; i++) {
      const a = (i / nS) * TAU, rx = R * 0.9 + Math.sin(phi) * L, ry = -Math.cos(phi) * L, x0 = Math.cos(a) * R * 0.9, z0 = Math.sin(a) * R * 0.9, x1 = Math.cos(a) * rx, z1 = Math.sin(a) * rx;
      pecas.push(barra(THREE, [x0, -0.1, z0], [x1, ry + 0.5, z1], 0.025, '#b8b8c0'));
      Q.setFromAxisAngle(Y, -a + Math.PI / 2); M.compose(V.set(x1, ry, z1), Q, E); cad.setMatrixAt(i, M); cad.setColorAt(i, C.set(cores[i % cores.length]));
    }
    const mt = new THREE.Mesh(mergeSimples(THREE, pecas), matV); mt.castShadow = !leve; gi.add(mt, cad);
    instBulbos(gi, Array.from({ length: 24 }, (_, i) => [Math.cos((i / 24) * TAU) * (R + 2.3), 0.05, Math.sin((i / 24) * TAU) * (R + 2.3)]));
    grupo.add(g); giram.push({ g: gi, w: 0.7 });
  }

  // ---------- roda-gigante ----------
  let roda = null;
  function rodaGigante(x, z, R = 17) {
    const y = altura(x, z), H = R + 3, g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = Math.PI / 2; grupo.add(g); // o aro em x–y; girado para a roda ficar de lado para a praça
    const pernas = [], ZS = [-1.6, 1.6];
    for (const zz of ZS) { pernas.push(barra(THREE, [-R * 0.5, 0, zz * 1.6], [0, H, zz], 0.3, '#e8e8ee'), barra(THREE, [R * 0.5, 0, zz * 1.6], [0, H, zz], 0.3, '#e8e8ee')); }
    pernas.push(barra(THREE, [0, H, -1.6], [0, H, 1.6], 0.5, '#c8102e'), barra(THREE, [-R * 0.5, 0.4, -2.6], [R * 0.5, 0.4, -2.6], 0.2, '#8a8a92'), barra(THREE, [-R * 0.5, 0.4, 2.6], [R * 0.5, 0.4, 2.6], 0.2, '#8a8a92'));
    const mp = new THREE.Mesh(mergeSimples(THREE, pernas), matV); mp.castShadow = !leve; g.add(mp);
    // parte que gira: aros, raios e lâmpadas
    const gi = new THREE.Group(); gi.position.y = H; g.add(gi);
    const aro = [], nR = 16;
    for (const zz of ZS) {
      const t = new THREE.TorusGeometry(R, 0.22, 5, 40); t.translate(0, 0, zz); aro.push(pinta(THREE, t, '#f4f1ea'));
      const t2 = new THREE.TorusGeometry(R * 0.5, 0.15, 5, 24); t2.translate(0, 0, zz); aro.push(pinta(THREE, t2, '#c8102e'));
      for (let i = 0; i < nR; i++) { const a = (i / nR) * TAU; aro.push(barra(THREE, [0, 0, zz], [Math.cos(a) * R, Math.sin(a) * R, zz], 0.07, '#d8d8e0')); }
    }
    aro.push(barra(THREE, [0, 0, -2], [0, 0, 2], 0.6, '#ffd23f'));
    const ma = new THREE.Mesh(mergeSimples(THREE, aro), matV); gi.add(ma);
    const nB = leve ? 24 : 48, pts = []; for (const zz of ZS) for (let i = 0; i < nB; i++) { const a = (i / nB) * TAU; pts.push([Math.cos(a) * (R + 0.3), Math.sin(a) * (R + 0.3), zz]); }
    const lamp = instBulbos(gi, pts);
    // gôndolas: ficam de pé (matriz própria a cada quadro, só 16)
    const nG = 16, gon = new THREE.InstancedMesh(mergeSimples(THREE, [caixa(THREE, 1.8, 1.25, 2.6, 0, -0.9, 0), caixa(THREE, 2.0, 0.25, 2.8, 0, -0.1, 0), caixa(THREE, 0.12, 0.7, 0.12, 0, -0.45 + 0.4, 0)].map((q, k) => pinta(THREE, q, k === 1 ? '#f4f1ea' : '#ffffff'))), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), nG);
    gon.frustumCulled = false; gon.castShadow = !leve; g.add(gon);
    const cs = ['#c8102e', '#ffd23f', '#3a6aa8', '#2f9a5a', '#ff7a1a', '#8a2b8a'];
    for (let i = 0; i < nG; i++) gon.setColorAt(i, C.set(cs[i % cs.length]));
    // letreiro no cubo
    roda = { g, gi, gon, lamp, R, H, nG, ang: r() * TAU, base: new THREE.Matrix4() };
    return g;
  }

  // ---------- barracas de comida com toldo listrado ----------
  const barracas = [], lanes = [], paradas = [];
  for (const P of Object.values(PRACAS)) {
    const [ax, az] = P.centro;
    for (const pts of P.fileiras) {
      const A = amostrar(pts, PASSO), t = A[0], m = A.at(-1), lado = ((ax - (t.x + m.x) / 2) * -t.tz + (az - (t.z + m.z) / 2) * t.tx) > 0 ? 1 : -1;
      lanes.push(deslocar(pts, 3.2, lado));
      const fila = [];
      for (const s of A) {
        const nx = -s.tz * lado, nz = s.tx * lado;
        if (!livre(s.x, s.z, 4.5) || !livre(s.x + nx * 2, s.z + nz * 2, 2.5) || tronco(s.x, s.z, 1.7)) continue;
        const b = { x: s.x, z: s.z, y: altura(s.x, s.z), ang: Math.atan2(nx, nz), nx, nz, cor: Math.floor(r() * 5), placa: Math.floor(r() * 6) };
        barracas.push(b); fila.push(b);
        const lat = (r() - 0.5) * 2, fr = 1.7 + r() * 0.8; paradas.push({ x: b.x + nx * fr - nz * lat, z: b.z + nz * fr + nx * lat, rumo: Math.atan2(-nx, -nz) });
      }
      for (let i = 0; i < fila.length - 1; i++) {
        const a = fila[i], b = fila[i + 1]; if (Math.hypot(a.x - b.x, a.z - b.z) > PASSO * 1.6) continue;
        const f = (q) => [q.x + q.nx * (PROF / 2 + 0.9), q.y + 2.35, q.z + q.nz * (PROF / 2 + 0.9)];
        fios.fio(f(a), f(b), 0.35, 0.8, CORES);
      }
    }
  }
  const nB = barracas.length;
  // toldo inclinado em 6 faixas: as pares na cor da barraca (instanceColor), as ímpares em creme
  const faixas = (par) => { const gs = [], w = (LARG + 0.5) / 6; for (let i = par; i < 6; i += 2) { const g = new THREE.BoxGeometry(w, 0.06, 1.9); g.rotateX(0.38); g.translate(-(LARG + 0.5) / 2 + w * (i + 0.5), 2.75, PROF / 2 + 0.25); gs.push(pinta(THREE, g, '#ffffff')); } return mergeSimples(THREE, gs); };
  const corpoG = mergeSimples(THREE, [
    caixa(THREE, LARG, 2.4, 0.12, 0, 1.2, -PROF / 2), caixa(THREE, 0.12, 2.4, PROF, -LARG / 2, 1.2, 0), caixa(THREE, 0.12, 2.4, PROF, LARG / 2, 1.2, 0),
    caixa(THREE, LARG, 1.0, 0.3, 0, 0.5, PROF / 2 - 0.15), caixa(THREE, LARG + 0.2, 0.1, 0.55, 0, 1.05, PROF / 2 + 0.05), caixa(THREE, LARG, 0.1, PROF, 0, 2.4, 0), caixa(THREE, LARG, 0.12, PROF, 0, 0.06, 0),
  ].map((g) => pinta(THREE, g, '#e8dcc2')));
  const placaG = pinta(THREE, caixa(THREE, 1.7, 0.55, 0.08, 0, 2.55, -PROF / 2 + 0.2), '#ffffff');
  const mercG = mergeSimples(THREE, [-1.1, -0.55, 0, 0.55, 1.1].map((x, i) => pinta(THREE, caixa(THREE, 0.34, 0.28 + (i % 2) * 0.14, 0.3, x, 1.14 + (i % 2) * 0.07, PROF / 2 - 0.05), '#ffffff')));
  const vitG = new THREE.PlaneGeometry(LARG - 0.2, 1.2).translate(0, 1.7, -PROF / 2 + 0.08), matVit = new THREE.MeshBasicMaterial({ color: 0xffa860 });
  const inst = (g, m, n, sombra = false) => { const o = new THREE.InstancedMesh(g, m, Math.max(1, n)); o.count = n; o.castShadow = sombra; o.frustumCulled = false; grupo.add(o); return o; };
  const matI = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const mCorpo = inst(corpoG, matI(), nB, !leve), mA = inst(faixas(0), matI(), nB, !leve), mB = inst(faixas(1), new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.85 }), nB), mPlaca = inst(placaG, matI(), nB), mMerc = inst(mercG, matI(), nB), mVit = inst(vitG, matVit, nB);
  const TOLDOS = ['#c8102e', '#2f6ab8', '#e8a317', '#2f8a4a', '#8a2b8a'], PLACAS = ['#ffd23f', '#c8102e', '#3fd0ff', '#6bff5a', '#ff6bd6', '#f4f1ea'], MERC = ['#d9a441', '#c8102e', '#f4f1ea', '#8a5a2b', '#ff7aa8'];
  barracas.forEach((b, i) => {
    Q.setFromAxisAngle(Y, b.ang); M.compose(V.set(b.x, b.y, b.z), Q, E);
    for (const m of [mCorpo, mA, mB, mPlaca, mMerc, mVit]) m.setMatrixAt(i, M);
    mA.setColorAt(i, C.set(TOLDOS[b.cor])); mPlaca.setColorAt(i, C.set(PLACAS[b.placa])); mMerc.setColorAt(i, C.set(MERC[(b.cor + b.placa) % MERC.length]));
  });

  // ---------- onde cada brinquedo fica ----------
  const gr = lugar([180, 178], 14, 18), pc1 = lugar([-444, -84], 22, 6), pc2 = lugar([-425, -84], 22, 6), pk = lugar([-462, -84], 22, 7), bc = lugar([34, 399], 8, 6);
  if (gr) rodaGigante(gr[0], gr[1]);
  if (pc1) carrossel(pc1[0], pc1[1]); if (pc2) carrossel(pc2[0], pc2[1], 4.4); if (pk) corrente(pk[0], pk[1]); if (bc) carrossel(bc[0], bc[1], 4.6);
  const centrosRides = [gr, pc1, pc2, pk, bc].filter(Boolean);
  // quem olha os brinquedos: gente parada em anel e passeando por perto
  const lanes2 = [...lanes];
  for (const c of centrosRides) { const R = c === gr ? 21 : 9, pts = Array.from({ length: 9 }, (_, i) => [c[0] + Math.cos((i / 8) * TAU) * R, c[1] + Math.sin((i / 8) * TAU) * R]); lanes2.push(pts);
    for (let i = 0; i < 8; i++) { const a = r() * TAU; paradas.push({ x: c[0] + Math.cos(a) * (R - 1), z: c[1] + Math.sin(a) * (R - 1), rumo: a + Math.PI / 2 * 0 + Math.PI }); } }

  const luzes = fios.construir(grupo);
  const halos = criarHalos(THREE, grupo, [...barracas.map((b) => [b.x + b.nx * 3.2, b.z + b.nz * 3.2, 4.2]), ...centrosRides.map(([x, z]) => [x, z, 9])], altura, { cor: 0xffa860, max: leve ? 0 : 400 });
  const nG = leve ? 120 : 260;
  const multidao = criarMultidao(THREE, grupo, altura, { n: nG, lanes: lanes2, paradas, seed: 77, fracParados: 0.5 });

  let ult = 0, ultCor = 0;
  function atualizar(agora, e) {
    const dt = Math.min(0.1, Math.max(0, agora - ult)); ult = agora;
    const n = e.noite, k = 0.4 + 0.8 * n; // 2026-12-15: mais fracas
    bulbosMat.color.setScalar(k); luzes.brilho(0.4 + 0.8 * n); matVit.color.setScalar(0.35 + 0.5 * n);
    halos.opacidade(suave(0.15, 0.8, n) * 0.15);
    for (const a of giram) a.g.rotation.y += a.w * dt;
    if (roda) {
      roda.ang += 0.045 * dt; roda.gi.rotation.z = roda.ang;
      const { R, H, nG } = roda;
      for (let i = 0; i < nG; i++) {
        const a = roda.ang + (i / nG) * TAU;
        // gon é filho do grupo da roda: a matriz local é só a translação, então a gôndola não gira junto e fica de pé
        M.makeTranslation(Math.cos(a) * R, H + Math.sin(a) * R, 0); roda.gon.setMatrixAt(i, M);
      }
      roda.gon.instanceMatrix.needsUpdate = true;
      // lâmpadas em perseguição: a cor anda pelo aro a cada ~0,18 s
      if (agora - ultCor > 0.18) { ultCor = agora; const passo = Math.floor(agora * 5); for (let i = 0; i < roda.lamp.count; i++) roda.lamp.setColorAt(i, C.set(CORES[(i + passo) % CORES.length])); roda.lamp.instanceColor.needsUpdate = true; }
    }
    multidao.atualizar(agora, dt, 0.3 + 0.7 * Math.exp(-(((e.hora - 19) / 3.2) ** 2)), n);
  }
  function ligar(on) { grupo.visible = on; }
  return { grupo, atualizar, ligar };
}
