// Mobiliário e vida do cantão fora do recorte (2026-12-06; dados de script/vida_cantao.py em data/cantao/):
// postes de luz (os do OSM e os sintéticos ao longo das ruas, que acendem de noite como os do centro), bancos, lixeiras,
// semáforos, paradas de bonde e ônibus com abrigo, carros estacionados, pedestres esparsos e os bondes que saem do centro
// (2, 6 até Riehen Grenze, 14, 3, 8…) nos trilhos do OSM (route=tram), além do recorte. Os modelos são os de detalhes.js
// e vida.js (window.detalhes.modelos, window.vida.modelos). Cada quadrado de 1 km chega junto com o relevo fino dele
// (cidade.js chama entra/sai) e é solto com ele; as alturas já vêm nos dados, tiradas da mesma malha. ?mobcantao=0 desliga.
// Fora do recorte não há sombra (cada carga invalidaria o mapa de sombras) e cada tipo some além de uma distância (no modo
// leve, 60% dela, e metade dos pedestres).

import { injetarNeve } from './neve.js';
import { baixaJSON } from './rede.js';

export function criarVidaCantao({ THREE, cena, camera, origem, leve = false, base = 'data/cantao/' }) {
  const DET = window.detalhes?.modelos, VID = window.vida?.modelos, VS = window.vida?.S;
  const [OE, ON] = origem;
  const chave = (x, z) => `${Math.floor((x + OE) / 1000)}-${Math.floor((ON - z) / 1000)}`;
  const grupo = new THREE.Group(); grupo.name = 'cantão (mobiliário e vida)'; cena.add(grupo);
  const hash01 = (i) => { let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- modelos ----------
  const T = (x, y, z, ry = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1));
  const cx = (a, b, c) => new THREE.BoxGeometry(a, b, c), cil = (r0, r1, h, s = 6) => new THREE.CylinderGeometry(r1, r0, h, s);
  const M = {}; // tipo → { geo, mat, dist (m), cores }
  if (DET) {
    const { juntar, material } = DET;
    M.p = { geo: DET.geoPoste, mat: DET.matLamp, dist: 900 };
    M.b = { geo: DET.geoBanco, mat: DET.matBanco, dist: 350 };
    M.l = { geo: DET.geoLixo, mat: material('lixo', { luz: false }), dist: 300 };
    // semáforo: haste cinza, caixa preta com as três luzes viradas para quem vem (+z)
    M.s = { geo: juntar([
      { g: cil(0.07, 0.06, 3.2, 6), c: 0x5b6063, m: T(0, 1.6, 0) },
      { g: cx(0.32, 0.9, 0.22), c: 0x1b1d1e, m: T(0, 2.75, 0.08) },
      { g: cil(0.08, 0.08, 0.04, 8).rotateX(Math.PI / 2), c: 0xd8241c, luz: 1, m: T(0, 3.03, 0.2) },
      { g: cil(0.08, 0.08, 0.04, 8).rotateX(Math.PI / 2), c: 0x5a4a10, m: T(0, 2.75, 0.2) },
      { g: cil(0.08, 0.08, 0.04, 8).rotateX(Math.PI / 2), c: 0x123d1a, m: T(0, 2.47, 0.2) },
    ]), mat: material('semaforo'), dist: 450 };
    // parada: poste com a placa branca de borda verde da BVB
    M.pa = { geo: juntar([
      { g: cil(0.045, 0.045, 2.7, 6), c: 0x3b4042, m: T(0, 1.35, 0) },
      { g: cx(0.62, 0.62, 0.05), c: 0x2f8a3c, m: T(0, 2.45, 0) },
      { g: cx(0.52, 0.52, 0.06), c: 0xf2f2ee, m: T(0, 2.45, 0) },
      { g: cx(0.5, 0.16, 0.04), c: 0x2f8a3c, m: T(0, 2.0, 0) },
    ]), mat: material('parada', { luz: false }), dist: 450 };
    // abrigo: teto, fundo e laterais de vidro, banco dentro; aberto para a rua (+z)
    M.ab = { geo: juntar([
      { g: cx(4.2, 0.12, 1.7), c: 0x3c4245, m: T(0, 2.45, 0) },
      { g: cx(4.0, 2.2, 0.04), c: 0xa9c0c6, luz: 0.25, m: T(0, 1.3, -0.75) },
      { g: cx(0.04, 2.2, 1.3), c: 0xa9c0c6, m: T(-2.0, 1.3, -0.1) },
      { g: cx(0.04, 2.2, 1.3), c: 0xa9c0c6, m: T(2.0, 1.3, -0.1) },
      ...[-2.05, 2.05].flatMap((x) => [{ g: cx(0.08, 2.45, 0.08), c: 0x3c4245, m: T(x, 1.22, -0.78) }, { g: cx(0.08, 2.45, 0.08), c: 0x3c4245, m: T(x, 1.22, 0.75) }]),
      { g: cx(1.6, 0.05, 0.38), c: 0xa8723f, m: T(0.5, 0.46, -0.5) },
      { g: cx(1.0, 1.6, 0.06), c: 0xe9e2c8, luz: 1, m: T(-1.3, 1.25, -0.71) }, // cartaz iluminado
    ]), mat: material('abrigo', { roughness: 0.3 }), dist: 500 };
  }
  if (VID?.geoEstacionado) M.c = { geo: VID.geoEstacionado, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 }), dist: 650, cores: VID.CARRO };
  const TAM = { p: 4, b: 4, l: 3, s: 4, pa: 5, ab: 4, c: 5 };
  // neve (neve.js) nos meses de neve, como no centro: cidade.js veste os materiais que já estão na cena uma vez só, antes do
  // cantão chegar; os materiais novos daqui (carros parados, semáforos, paradas, abrigos) se vestem sozinhos. Os de
  // detalhes.js (postes, bancos) já vieram vestidos
  for (const md of Object.values(M)) {
    const m = md.mat, chave = m.customProgramCacheKey();
    if (m.userData.semNeve || chave.includes('neve') || !(m.isMeshStandardMaterial || m.isMeshLambertMaterial)) continue;
    const orig = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => { orig?.call(m, sh, r); injetarNeve(sh); };
    m.customProgramCacheKey = () => `${chave}|neve`;
  }

  // ---------- quadrados ----------
  const quads = new Map(); // k → { x0, z0, malhas: [{ im, dist }], caminhos }
  const pedidos = new Set();
  const q4 = new THREE.Quaternion(), m4 = new THREE.Matrix4(), v3 = new THREE.Vector3(), um = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
  const estat = { quadrados: 0, instancias: 0, malhas: 0, pedestres: 0, bondes: 0 };
  async function entra(qd) {
    if (quads.has(qd.k) || pedidos.has(qd.k)) return;
    baixaBondes();
    pedidos.add(qd.k);
    const D = await baixaJSON(`${base}v_${qd.k}.json`).catch(() => null); // com nova tentativa (rede.js)
    if (!pedidos.has(qd.k)) return; // saiu antes de chegar
    pedidos.delete(qd.k);
    const Q = { x0: qd.x0, z0: qd.z0, malhas: [], caminhos: [] };
    quads.set(qd.k, Q);
    if (!D) return;
    for (const [tipo, md] of Object.entries(M)) {
      const a = D[tipo], t = TAM[tipo]; if (!a?.length) continue;
      const n = a.length / t, im = new THREE.InstancedMesh(md.geo, md.mat, n);
      for (let i = 0; i < n; i++) {
        const o = i * t;
        q4.setFromAxisAngle(UP, t > 3 ? a[o + 3] / 100 : 0);
        im.setMatrixAt(i, m4.compose(v3.set(a[o] / 10, a[o + 1] / 10, a[o + 2] / 10), q4, um));
        if (md.cores) im.setColorAt(i, md.cores[a[o + 4] % md.cores.length]);
      }
      im.computeBoundingSphere(); im.frustumCulled = true; im.matrixAutoUpdate = false;
      im.castShadow = false; im.receiveShadow = true; im.name = `cantão ${tipo}`; im.visible = false;
      grupo.add(im); Q.malhas.push({ im, dist: md.dist * (leve ? 0.6 : 1) });
      estat.instancias += n; estat.malhas++;
    }
    // caminhos dos pedestres: [tipo, x, y, z, ...] em dm
    for (const c of D.g ?? []) {
      const n = (c.length - 1) / 3, X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n), S = new Float32Array(n);
      for (let i = 0; i < n; i++) { X[i] = c[1 + i * 3] / 10; Y[i] = c[2 + i * 3] / 10; Z[i] = c[3 + i * 3] / 10; if (i) S[i] = S[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]); }
      if (S[n - 1] > 20) Q.caminhos.push({ rua: c[0] === 1, X, Y, Z, S, L: S[n - 1] });
    }
    Q.compr = Q.caminhos.reduce((s, c) => s + c.L, 0);
    Q.predios = gradePredios(Q);
    // o que barra a e-bike (jogo.js): carros parados, postes, bancos, lixeiras, semáforos, paradas e abrigos, em dm
    Q.obst = { c: D.c, p: D.p, b: D.b, l: D.l, s: D.s, pa: D.pa, ab: D.ab };
    window.jogo?.obstaculosCantao?.(qd.k);
    estat.quadrados = quads.size; tVis = 0;
  }
  // plantas dos prédios do quadrado numa grade de 2 m (as caixas de cidade.js, as mesmas que a e-bike usa enquanto a malha
  // fina não chega): os pedestres desviam delas
  const PG = 2, NG = 1000 / PG;
  function gradePredios(Q) {
    const g = new Uint8Array(NG * NG), x1 = Q.x0 + 1000, z1 = Q.z0 + 1000;
    for (const caixas of window.cidade?.caixasDoBloco?.values() ?? []) for (const cx of caixas) {
      const pol = cx.pts; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      for (const [x, z] of pol) { if (x < a0) a0 = x; if (x > a1) a1 = x; if (z < b0) b0 = z; if (z > b1) b1 = z; }
      if (a1 < Q.x0 || b1 < Q.z0 || a0 > x1 || b0 > z1) continue;
      const j0 = Math.max(0, Math.floor((b0 - Q.z0) / PG)), j1 = Math.min(NG - 1, Math.floor((b1 - Q.z0) / PG));
      const i0 = Math.max(0, Math.floor((a0 - Q.x0) / PG)), i1 = Math.min(NG - 1, Math.floor((a1 - Q.x0) / PG));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = Q.x0 + (i + 0.5) * PG, pz = Q.z0 + (j + 0.5) * PG; let d = false;
        for (let a = 0, b = pol.length - 1; a < pol.length; b = a++) if ((pol[a][1] > pz) !== (pol[b][1] > pz) && px < ((pol[b][0] - pol[a][0]) * (pz - pol[a][1])) / (pol[b][1] - pol[a][1]) + pol[a][0]) d = !d;
        if (d) g[j * NG + i] = 1;
      }
    }
    return g;
  }
  // o ponto (x, z) cai num prédio? (fora do quadrado, no do lado, se já chegou)
  const emPredio = (Q, x, z) => {
    let i = Math.floor((x - Q.x0) / PG), j = Math.floor((z - Q.z0) / PG);
    if (i < 0 || j < 0 || i >= NG || j >= NG) { const O = quads.get(chave(x, z)); if (!O?.predios) return false; Q = O; i = Math.floor((x - Q.x0) / PG); j = Math.floor((z - Q.z0) / PG); }
    return Q.predios[j * NG + i] === 1;
  };
  function sai(k) {
    pedidos.delete(k);
    const Q = quads.get(k); if (!Q) return;
    for (const { im } of Q.malhas) { grupo.remove(im); im.dispose(); estat.instancias -= im.count; estat.malhas--; } // geometria e material são compartilhados
    for (let i = 0; i < NPED; i++) if (ped.q[i] === Q) ped.q[i] = null;
    quads.delete(k); estat.quadrados = quads.size;
  }
  // distância horizontal da câmera ao quadrado (0 dentro), somada à altura
  const distQ = (Q, p) => { const dx = Math.max(Q.x0 - p.x, 0, p.x - Q.x0 - 1000), dz = Math.max(Q.z0 - p.z, 0, p.z - Q.z0 - 1000); return Math.hypot(dx, dz, Math.max(0, p.y - 40)); };
  let tVis = 0;
  function visibilidade(agora) {
    if (agora - tVis < 400) return; tVis = agora;
    const p = camera.position;
    for (const Q of quads.values()) { Q.d = distQ(Q, p); for (const m of Q.malhas) m.im.visible = Q.d < m.dist; }
  }

  // ---------- pedestres esparsos: um conjunto só, repartido entre os quadrados perto da câmera ----------
  const NPED = leve ? 130 : 260;
  const ped = { im: VID ? VID.novaGente(NPED) : null, q: new Array(NPED).fill(null), c: new Array(NPED).fill(null), s: new Float32Array(NPED), dir: new Int8Array(NPED), v: new Float32Array(NPED), off: new Float32Array(NPED), seg: new Int32Array(NPED),
    alvo: new Float32Array(NPED), oc: new Float32Array(NPED), segOk: new Int32Array(NPED).fill(-1) }; // alvo: deslocamento do trecho; oc: o atual, que anda até ele
  if (ped.im) { ped.im.name = 'cantão (pedestres)'; ped.im.count = 0; grupo.add(ped.im); }
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  function sorteiaCaminho(Q, i) {
    let r = hash01(i * 7919 + Math.floor(performance.now())) * Q.compr;
    for (const c of Q.caminhos) { r -= c.L; if (r <= 0) return c; }
    return Q.caminhos[Q.caminhos.length - 1];
  }
  // deslocamento lateral para o trecho j do caminho c: o sorteado, ou um mais perto do eixo, ou o outro lado, o primeiro que
  // não entra num prédio (testado no começo, no meio e no fim do trecho); null se nenhum serve (o pedestre dá meia-volta)
  function desvio(Q, c, j, o) {
    const L = c.S[j + 1] - c.S[j] || 1, ux = (c.X[j + 1] - c.X[j]) / L, uz = (c.Z[j + 1] - c.Z[j]) / L;
    for (const f of [1, 0.7, 0.4, 0, -0.4, -0.7, -1]) {
      const oo = o * f; let ok = true;
      for (const u of [0.1, 0.5, 0.9]) if (emPredio(Q, c.X[j] + (c.X[j + 1] - c.X[j]) * u + uz * oo, c.Z[j] + (c.Z[j + 1] - c.Z[j]) * u - ux * oo)) { ok = false; break; }
      if (ok) return oo;
    }
    return null;
  }
  let rr = 1;
  const rnd = () => { rr = (rr * 16807) % 2147483647; return rr / 2147483647; };
  function pedestres(dt) {
    if (!ped.im) return;
    const p = camera.position;
    // quantos por quadrado: ~1 a cada 90 m de caminho, até 45, menos de noite e quando a câmera está alta
    const noite = VS?.noite ?? 0, fat = (1 - 0.8 * noite) * lim(1 - (p.y - 150) / 450, 0, 1);
    const quer = new Map(); let total = 0;
    for (const Q of quads.values()) {
      if (!(Q.d < 500) || !Q.caminhos.length) continue;
      const n = Math.round(Math.min(45, Q.compr / 90) * fat * (leve ? 0.5 : 1)); if (n > 0) { quer.set(Q, n); total += n; }
    }
    const tem = new Map();
    for (let i = 0; i < NPED; i++) { const Q = ped.q[i]; if (!Q) continue; if (!quer.has(Q) || (tem.get(Q) ?? 0) >= quer.get(Q)) { ped.q[i] = null; continue; } tem.set(Q, (tem.get(Q) ?? 0) + 1); }
    for (const [Q, n] of quer) {
      for (let k = tem.get(Q) ?? 0, i = 0; k < n && i < NPED; i++) {
        if (ped.q[i]) continue;
        const c = sorteiaCaminho(Q, i);
        ped.q[i] = Q; ped.c[i] = c; ped.s[i] = rnd() * c.L; ped.dir[i] = rnd() < 0.5 ? 1 : -1; ped.v[i] = 0.95 + rnd() * 0.7; ped.seg[i] = 0;
        ped.off[i] = c.rua ? (rnd() < 0.5 ? -1 : 1) * (3 + 1.1 + rnd() * 0.6) : (rnd() - 0.5) * 1.2; // nas ruas, na calçada
        ped.segOk[i] = -1; ped.oc[i] = NaN;
        k++;
      }
    }
    const A = ped.im.geometry.attributes.aAnim; let n = 0, maxI = 0;
    for (let i = 0; i < NPED; i++) {
      const c = ped.c[i];
      if (!ped.q[i]) { ped.im.setMatrixAt(i, zero); continue; }
      maxI = i + 1; n++;
      let s = ped.s[i] + ped.dir[i] * ped.v[i] * dt;
      if (s < 0) { s = -s; ped.dir[i] = 1; } else if (s > c.L) { s = 2 * c.L - s; ped.dir[i] = -1; }
      ped.s[i] = s;
      let j = ped.seg[i]; const S = c.S;
      while (j > 0 && S[j] > s) j--;
      while (j < S.length - 2 && S[j + 1] < s) j++;
      ped.seg[i] = j;
      // trecho novo: o deslocamento que não entra em prédio; sem nenhum, meia-volta (e fica no lugar neste quadro)
      if (ped.segOk[i] !== j) {
        const d = desvio(ped.q[i], c, j, ped.off[i]);
        if (d == null) { ped.dir[i] = -ped.dir[i]; ped.s[i] = s = Math.min(c.L, Math.max(0, s + ped.dir[i] * 0.6)); j = ped.seg[i]; while (j > 0 && S[j] > s) j--; while (j < S.length - 2 && S[j + 1] < s) j++; ped.seg[i] = j; ped.segOk[i] = -1; }
        else { ped.alvo[i] = d; ped.segOk[i] = j; if (Number.isNaN(ped.oc[i])) ped.oc[i] = d; }
      }
      if (Number.isNaN(ped.oc[i])) { ped.im.setMatrixAt(i, zero); continue; }
      ped.oc[i] += Math.max(-1.5 * dt, Math.min(1.5 * dt, ped.alvo[i] - ped.oc[i])); // atravessa para o outro lado andando
      const L = S[j + 1] - S[j] || 1, u = (s - S[j]) / L, ux = (c.X[j + 1] - c.X[j]) / L, uz = (c.Z[j + 1] - c.Z[j]) / L, o = ped.oc[i];
      const x = c.X[j] + (c.X[j + 1] - c.X[j]) * u + uz * o, z = c.Z[j] + (c.Z[j + 1] - c.Z[j]) * u - ux * o, y = c.Y[j] + (c.Y[j + 1] - c.Y[j]) * u;
      q4.setFromAxisAngle(UP, Math.atan2(ux * ped.dir[i], uz * ped.dir[i]));
      ped.im.setMatrixAt(i, m4.compose(v3.set(x, y, z), q4, um));
      A.setY(i, ped.v[i]);
    }
    ped.im.count = maxI; ped.im.instanceMatrix.needsUpdate = true; A.needsUpdate = true;
    estat.pedestres = n;
  }

  // ---------- bondes nos trilhos de fora do recorte ----------
  const B = VID?.bonde;
  let trechos = [];
  const NB = 56;
  const mB = B ? [B.cab, B.meio, B.cabBLT, B.meioBLT].map((g, i) => { const m = new THREE.InstancedMesh(g, B.mat, i % 2 ? NB : NB * 2); m.frustumCulled = false; m.count = 0; m.name = 'cantão (bondes)'; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); grupo.add(m); return m; }) : null;
  let pediuBondes = false; // os trilhos de fora (368 kB) só quando o primeiro quadrado chega
  // se falhar (depois das novas tentativas de rede.js), o próximo quadrado pede de novo
  const baixaBondes = () => { if (pediuBondes) return; pediuBondes = true; baixaJSON(base + 'bondes.json').catch(() => { pediuBondes = false; return null; }).then((J) => {
    if (!J) return;
    const DS = J.passo, V = 6.5, PARA = 18; // velocidade média entre paradas e tempo parado
    trechos = J.trechos.map((t, ti) => {
      const n = t.c.length / 3, X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
      for (let i = 0; i < n; i++) { X[i] = t.c[i * 3] / 10; Y[i] = t.c[i * 3 + 1] / 10; Z[i] = t.c[i * 3 + 2] / 10; }
      const total = (n - 1) * DS, kf = [[0, 0, 2]]; let tp = 0, sp = 0;
      for (const s of t.p) { tp += (s - sp) / V; kf.push([tp, s, 1]); tp += PARA; kf.push([tp, s, 2]); sp = s; }
      tp += (total - sp) / V; kf.push([tp, total, 3]);
      return { X, Y, Z, n, DS, total, kf, T: tp, blt: t.e === 'BLT', l: t.l, p: t.p, fase: hash01(ti * 131 + 7) };
    });
  }).catch(() => {}); };
  function sDe(tr, t) {
    const kf = tr.kf;
    for (let j = 0; j < kf.length - 1; j++) {
      const a = kf[j], b = kf[j + 1];
      if (t > b[0]) continue;
      if (b[1] === a[1] || b[0] === a[0]) return a[1];
      const u = lim((t - a[0]) / (b[0] - a[0]), 0, 1), ini = a[2] === 2, fim = b[2] === 1;
      const e = ini && fim ? u * u * (3 - 2 * u) : ini ? u * u : fim ? 1 - (1 - u) * (1 - u) : u;
      return a[1] + (b[1] - a[1]) * e;
    }
    return kf.at(-1)[1];
  }
  // além das pontas, reto (o bonde que atravessa a borda do recorte)
  const pos = (tr, s, o) => {
    const f = lim(s / tr.DS, 0, tr.n - 1.001), i = Math.floor(f), u = f - i; o.x = tr.X[i] + (tr.X[i + 1] - tr.X[i]) * u; o.y = tr.Y[i] + (tr.Y[i + 1] - tr.Y[i]) * u; o.z = tr.Z[i] + (tr.Z[i + 1] - tr.Z[i]) * u;
    const fora = s < 0 ? s : s > tr.total ? s - tr.total : 0;
    if (fora) { const a = s < 0 ? 0 : tr.n - 2, L = Math.hypot(tr.X[a + 1] - tr.X[a], tr.Z[a + 1] - tr.Z[a]) || 1; o.x += ((tr.X[a + 1] - tr.X[a]) / L) * fora; o.z += ((tr.Z[a + 1] - tr.Z[a]) / L) * fora; }
  };
  const pA = {}, pB = {}, pC = {}, eu = new THREE.Euler(0, 0, 0, 'YXZ');
  // intervalo pela hora (sem bonde de ~0h45 às 5h); as linhas de reforço passam menos
  const intervalo = (h, l) => (h >= 0.75 && h < 5 ? 0 : (h < 6.5 || h >= 20 ? 900 : 450) * (['17', '21', '12'].includes(l) ? 2 : 1));
  // ---------- o mesmo bonde do recorte, continuando (2026-12-06) ----------
  // Os padrões do GTFS de vida.js que acabam (ou começam) na borda do recorte casam com o trecho da mesma linha que começa
  // (ou acaba) ali: cada viagem do horário segue pelo trecho na hora certa, com a velocidade da ponta, e cada lado desenha só
  // os módulos do seu lado da borda (vida.js até MEIA_FRESTA além da ponta dele; aqui, o resto). O intervalo fixo fica só
  // para os trechos sem par (linhas que no recorte não vão até a borda, ou do lado de lá de uma ponta solta)
  let ligados = null;
  const lboundV = (a, v) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; } return lo; };
  function casar() {
    const TR = window.vida?.trilhos?.(); if (!TR) return;
    const MF = window.vida.MEIA_FRESTA ?? 4, DS = 2, V = 6.5, PARA = 18;
    ligados = [];
    for (const pd of TR) for (const sai of [true, false]) {
      if (sai ? !pd.sai : !pd.entra) continue;
      const px = sai ? pd.xs.at(-1) : pd.xs[0], pz = sai ? pd.zs.at(-1) : pd.zs[0];
      let melhor = null, dm = 18;
      for (const tr of trechos) {
        if (tr.l !== pd.p.l) continue;
        const d = sai ? Math.hypot(tr.X[0] - px, tr.Z[0] - pz) : Math.hypot(tr.X[tr.n - 1] - px, tr.Z[tr.n - 1] - pz);
        if (d < dm) { dm = d; melhor = tr; }
      }
      if (!melhor) continue;
      const tr = melhor, v = sai ? pd.vFim : pd.vIni;
      // quadros-chave do trecho para esta viagem: saindo, chega à 1ª parada freando desde a velocidade v da ponta (2s/t = v);
      // entrando, sai da última parada e chega à borda a v
      const kf = [[0, 0, sai ? 0 : 2]]; let tp = 0, sp = 0;
      tr.p.forEach((st, i) => { tp += sai && !i ? Math.max(0.5, (2 * (st - sp)) / v) : (st - sp) / V; kf.push([tp, st, 1]); tp += PARA; kf.push([tp, st, 2]); sp = st; });
      tp += sai ? (tr.p.length ? (tr.total - sp) / V : tr.total / v) : Math.max(0.5, (2 * (tr.total - sp)) / v); kf.push([tp, tr.total, 3]);
      tr.casado = true;
      ligados.push({ tr, pd, sai, v, gap: dm, kf: { kf }, T: tp, mf: MF, corte: sai ? MF - dm : tr.total + dm - MF });
    }
  }
  function bondesLigados(t, p, cont) {
    const LM = B.LM, GAP = B.GAP, dia = `i_${VS?.dia ?? 'util'}`;
    for (const L of ligados) {
      const { tr, pd, sai, v, gap, T } = L, ini = pd.p[dia]; if (!ini?.length) continue;
      for (const off of [0, 86400]) {
        const tt = t + off;
        // saindo: a frente cruza a borda em ini + T_padrão + fresta/v; entrando: chega à borda (o fim do trecho) em ini − fresta/v
        const a = sai ? tt - pd.p.T - gap / v - T - 30 : tt - 30, b = sai ? tt - pd.p.T + 30 : tt + T + gap / v + 30;
        for (let k = lboundV(ini, a); k < ini.length && ini[k] <= b; k++) {
          let s;
          if (sai) { const tA = ini[k] + pd.p.T + gap / v; if (tt < ini[k] + pd.p.T - (LM + GAP + L.mf) / v - 0.5 || tt > tA + T) continue; s = tt < tA ? v * (tt - tA) : sDe(L.kf, tt - tA); } // a cabine da frente passa a borda antes do centro
          else { const tb = ini[k] - gap / v; if (tt < tb - T || tt > ini[k] + 30) continue; s = tt > tb ? tr.total + v * (tt - tb) : sDe(L.kf, tt - (tb - T)); }
          pos(tr, s, pA);
          if (Math.hypot(pA.x - p.x, pA.z - p.z) > 2200 || !quads.has(chave(pA.x, pA.z))) continue;
          const nn = tr.blt ? cont.nL : cont.nB; if (nn >= NB) continue;
          let algum = false;
          for (let q = 0; q < 3; q++) {
            const sc = s + (q - 1) * (LM + GAP); // como em vida.js: q = 0 é a cabine de trás (virada)
            const fora = sai ? sc < L.corte : sc > L.corte;
            if (!fora) { pos(tr, sc, pA); pos(tr, sc - 3, pB); pos(tr, sc + 3, pC); }
            const dx = pC.x - pB.x, dz = pC.z - pB.z, dy = pC.y - pB.y, Lh = Math.hypot(dx, dz) || 1, tras = q === 0;
            if (fora) m4.makeScale(0, 0, 0);
            else { eu.set(tras ? Math.atan2(dy, Lh) : -Math.atan2(dy, Lh), Math.atan2(dx, dz) + (tras ? Math.PI : 0), 0); q4.setFromEuler(eu); m4.compose(v3.set(pA.x, pA.y, pA.z), q4, um); algum = true; }
            if (q === 1) mB[tr.blt ? 3 : 1].setMatrixAt(nn, m4);
            else mB[tr.blt ? 2 : 0].setMatrixAt(nn * 2 + (q ? 1 : 0), m4);
          }
          if (!algum) continue;
          if (tr.blt) cont.nL++; else cont.nB++;
          cont.ligados++;
        }
      }
    }
  }
  function bondes() {
    if (!mB || !trechos.length) return;
    if (!ligados) casar();
    const t = VS?.simT ?? performance.now() / 1000, h = (t / 3600) % 24, p = camera.position;
    const cont = { nB: 0, nL: 0, ligados: 0 };
    if (ligados) bondesLigados(t, p, cont);
    let { nB, nL } = cont;
    for (const tr of trechos) {
      if (tr.casado) continue;
      const P = intervalo(h, tr.l); if (!P) continue;
      const ciclo = P * Math.ceil((tr.T + 30) / P);
      for (let k = 0; k * P < ciclo; k++) {
        const tau = (((t + tr.fase * ciclo - k * P) % ciclo) + ciclo) % ciclo;
        if (tau > tr.T) continue;
        const s = sDe(tr, tau);
        pos(tr, s, pA);
        if (Math.hypot(pA.x - p.x, pA.z - p.z) > 2200 || !quads.has(chave(pA.x, pA.z))) continue; // só sobre relevo fino carregado
        const nn = tr.blt ? nL : nB; if (nn >= NB) continue;
        const LM = B.LM, GAP = B.GAP;
        for (let q = 0; q < 3; q++) {
          const sc = s - q * (LM + GAP) - LM / 2; // o trem vem atrás da frente
          pos(tr, sc, pA); pos(tr, sc - 3, pB); pos(tr, sc + 3, pC);
          const dx = pC.x - pB.x, dz = pC.z - pB.z, dy = pC.y - pB.y, Lh = Math.hypot(dx, dz) || 1, tras = q === 2;
          eu.set(tras ? Math.atan2(dy, Lh) : -Math.atan2(dy, Lh), Math.atan2(dx, dz) + (tras ? Math.PI : 0), 0);
          q4.setFromEuler(eu); m4.compose(v3.set(pA.x, pA.y, pA.z), q4, um);
          if (q === 1) mB[tr.blt ? 3 : 1].setMatrixAt(nn, m4);
          else mB[tr.blt ? 2 : 0].setMatrixAt(nn * 2 + (q ? 1 : 0), m4);
        }
        if (tr.blt) nL++; else nB++;
      }
    }
    mB[0].count = nB * 2; mB[1].count = nB; mB[2].count = nL * 2; mB[3].count = nL;
    for (const m of mB) m.instanceMatrix.needsUpdate = true;
    estat.bondes = nB + nL; estat.bondesLigados = cont.ligados; estat.trechosCasados = ligados ? new Set(ligados.map((L) => L.tr)).size : 0;
  }

  let ult = 0; const quieto = matchMedia('(prefers-reduced-motion: reduce)');
  function atualizar(agora) {
    const dt = ult ? Math.min(0.1, (agora - ult) / 1000) : 0.016; ult = agora;
    visibilidade(agora);
    pedestres(quieto.matches ? 0 : dt);
    bondes();
  }
  const api = { entra, sai, atualizar, estat, quads, grupo, trechos: () => trechos };
  window.cantaoVida = api;
  return api;
}
