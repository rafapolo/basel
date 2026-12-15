// Trânsito e convivência da cidade viva (2026-12-15), peças que docs/vida.js liga com ganchos pequenos:
//  - criarSemaforos: semáforos do OSM (data/semaforos.json, script/semaforos.py) com ciclo determinístico pelo relógio da
//    simulação; carros e bicicletas param antes do vermelho, pedestres esperam na borda da faixa até o sinal fechar para os carros
//  - criarEmbarque: nos pontos de bonde, a gente que espera caminha até a porta e some quando o bonde para, e alguns descem
//    e saem andando; a espera engrossa nos minutos antes de cada chegada (horário real, os mesmos quadros-chave dos bondes)
//  - criarDesvio: pedestres se desviam uns dos outros (grade espacial) e saem da frente quando a e-bike toca a campainha
// Tudo opcional: sem o arquivo de semáforos a cidade segue como antes.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const lim = (v, a, b) => Math.max(a, Math.min(b, v));
const suave = (a, b, v) => { const t = lim((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- semáforos ----------
// ciclo 0 (duas fases): 30 s verde, 4 s amarelo, 34 s vermelho (a rua cruzada anda meio ciclo adiante); ciclo 1 (botoeira,
// travessia no meio da quadra): 46 s verde, 3 s amarelo, 16 s vermelho para os carros
const CICLOS = [[30, 4, 68], [46, 3, 65]];
// 0 verde, 1 amarelo, 2 vermelho
const estadoSinal = (ciclo, desloc, eixo, t) => {
  const [v, a, T] = CICLOS[ciclo], ph = ((t + desloc + (eixo === 1 && ciclo === 0 ? T / 2 : 0)) % T + T) % T;
  return ph < v ? 0 : ph < v + a ? 1 : 2;
};
// o pedestre entra na faixa quando a rua atravessada já fechou há 1,5 s e ainda fica fechada por 6 s (tempo de atravessar)
const pedPode = (ciclo, desloc, eixo, t) => {
  const [v, a, T] = CICLOS[ciclo], ph = ((t + desloc + (eixo === 1 && ciclo === 0 ? T / 2 : 0)) % T + T) % T;
  return ph >= v + a + 1.5 && T - ph >= 6;
};
const CEL = 24; // m: lado da célula da grade de braços
const chaveCel = (i, j) => i * 4096 + j;

export function criarSemaforos({ THREE, grupo, altura, dados }) {
  const nulo = { veiculo: () => 0, pedestre: () => 0, quadro() {}, api: { bracos: [], grupos: [], travessias: [], estado: () => 0 } };
  if (!dados?.b?.length) return nulo;
  const G = dados.g, B = dados.b, TV = dados.t ?? [];
  let agora = 0;
  const estadoBraco = (k, t) => { const b = B[k], g = G[b[5]]; return estadoSinal(g[2], g[3], b[6], t); };
  // grade de braços (linha de retenção) e de pontas de travessia
  const gradeB = new Map(), gradeT = new Map();
  const poe = (m, x, z, v) => { const k = chaveCel(Math.floor(x / CEL) + 2048, Math.floor(z / CEL) + 2048); (m.get(k) ?? m.set(k, []).get(k)).push(v); };
  B.forEach((b, k) => poe(gradeB, b[0], b[1], k));
  TV.forEach((t, k) => { poe(gradeT, t[0], t[1], k); poe(gradeT, t[2], t[3], k); });
  const vizinhos = (m, x, z, fn) => {
    const ci = Math.floor(x / CEL) + 2048, cj = Math.floor(z / CEL) + 2048;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const l = m.get(chaveCel(ci + di, cj + dj)); if (l) for (let q = 0; q < l.length; q++) if (fn(l[q])) return true; }
    return false;
  };
  // fila no vermelho: quem para guarda onde está (quadro atual e anterior); quem chega atrás de um parado também para
  const NF = 256, fx = new Float32Array(NF * 4), fy = new Float32Array(NF * 4); let nAt = 0, nAnt = 0;
  const trocaFila = () => { fy.set(fx.subarray(0, nAt * 4)); nAnt = nAt; nAt = 0; };
  const naFila = (x, z, hx, hz) => {
    for (const [arr, n] of [[fy, nAnt], [fx, nAt]]) for (let q = 0; q < n; q++) {
      const dx = arr[q * 4] - x, dz = arr[q * 4 + 1] - z, a = dx * hx + dz * hz;
      if (a > 0.3 && a < 6.5 && Math.abs(-dx * hz + dz * hx) < 1.6 && arr[q * 4 + 2] * hx + arr[q * 4 + 3] * hz > 0.9) return true;
    }
    return false;
  };
  // devolve o que a espera() de populacao() entende: 0 segue, 3 reduz, 4 para (sem virar a volta, ao contrário do 1)
  function veiculo(x, z, hx, hz) {
    let ev = 0;
    vizinhos(gradeB, x, z, (k) => {
      const b = B[k], dx = Math.sin(b[4]), dz = Math.cos(b[4]);
      if (dx * hx + dz * hz < 0.8) return false;
      const rx = b[0] - x, rz = b[1] - z, a = rx * hx + rz * hz;
      if (a < 0.4 || a > 14 || Math.abs(-rx * hz + rz * hx) > 4.5) return false;
      const est = estadoBraco(k, agora);
      if (est === 0 || (est === 1 && a < 4)) return false; // verde, ou amarelo perto demais para frear: passa
      ev = a < 3 ? 4 : 3;
      return ev === 4;
    });
    if (ev !== 4 && naFila(x, z, hx, hz)) ev = 4;
    if (ev === 4 && nAt < NF) { const o = nAt++ * 4; fx[o] = x; fx[o + 1] = z; fx[o + 2] = hx; fx[o + 3] = hz; }
    return ev;
  }
  // pedestre: antes da ponta de uma faixa controlada, andando ao longo dela, espera enquanto a rua que ela atravessa está aberta
  function pedestre(x, z, hx, hz) {
    return vizinhos(gradeT, x, z, (k) => {
      const t = TV[k], cx = t[2] - t[0], cz = t[3] - t[1], L = Math.hypot(cx, cz) || 1, ux = cx / L, uz = cz / L;
      for (let p = 0; p < 2; p++) {
        const sx = p ? -ux : ux, sz = p ? -uz : uz, ex = p ? t[2] : t[0], ez = p ? t[3] : t[1];
        if (sx * hx + sz * hz < 0.75) continue;
        const rx = ex - x, rz = ez - z, a = rx * sx + rz * sz;
        if (a < 0.1 || a > 2.6 || Math.abs(-rx * sz + rz * sx) > 2.4) continue;
        const g = G[t[4]];
        if (!pedPode(g[2], g[3], t[5], agora)) return true;
      }
      return false;
    }) ? 4 : 0;
  }
  // ---------- desenho: poste com a caixa de três luzes (como as do cantão, vidacantao.js) e lâmpadas que acendem por fase ----------
  const cx = (a, b, c) => new THREE.BoxGeometry(a, b, c);
  const peca = (g, cor, x, y, z) => { g = g.toNonIndexed(); g.translate(x, y, z); const n = g.attributes.position.count, c = new Float32Array(n * 3), k = new THREE.Color(cor); for (let i = 0; i < n; i++) { c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g; };
  const geoPoste = mergeGeometries([
    peca(new THREE.CylinderGeometry(0.06, 0.07, 3.2, 6), 0x5b6063, 0, 1.6, 0),
    peca(cx(0.32, 0.9, 0.22), 0x1b1d1e, 0, 2.75, 0.08),
    peca(cx(0.5, 0.05, 0.3), 0x1b1d1e, 0, 3.22, 0.1), // pala contra o sol
  ]);
  const poste = new THREE.InstancedMesh(geoPoste, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 }), B.length);
  const geoLamp = new THREE.CircleGeometry(0.085, 8);
  const lamp = new THREE.InstancedMesh(geoLamp, new THREE.MeshBasicMaterial({ toneMapped: false }), B.length * 3);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), um = new THREE.Vector3(1, 1, 1);
  const LY = [3.03, 2.75, 2.47];
  B.forEach((b, k) => {
    const [, , px, pz, ang] = b, y = altura(px, pz);
    q.setFromAxisAngle(up, ang + Math.PI); // as luzes olham para quem vem (−rumo)
    poste.setMatrixAt(k, m4.compose(v.set(px, y, pz), q, um));
    for (let l = 0; l < 3; l++) { const o = new THREE.Vector3(0, LY[l], 0.2).applyQuaternion(q); lamp.setMatrixAt(k * 3 + l, m4.compose(v.set(px + o.x, y + o.y, pz + o.z), q, um)); }
  });
  poste.name = 'semaforos'; lamp.name = 'semaforos-luzes'; poste.frustumCulled = lamp.frustumCulled = false; poste.castShadow = false;
  const COR = [[1, 0.12, 0.08], [1, 0.72, 0.1], [0.12, 1, 0.38]], APAG = 0.1; // vermelho, amarelo, verde
  const cor = new THREE.Color(), ult = new Int8Array(B.length).fill(-1);
  grupo.add(poste, lamp);
  let tLuz = -1e9;
  function luzes() {
    let mudou = false;
    for (let k = 0; k < B.length; k++) {
      const est = estadoBraco(k, agora);
      if (est === ult[k]) continue;
      ult[k] = est; mudou = true;
      // lâmpada 0 vermelha (em cima), 1 amarela, 2 verde: a da fase acende, as outras ficam escuras
      for (let l = 0; l < 3; l++) { const acesa = (est === 2 && l === 0) || (est === 1 && l === 1) || (est === 0 && l === 2); const c = COR[l]; lamp.setColorAt(k * 3 + l, cor.setRGB(c[0] * (acesa ? 1 : APAG), c[1] * (acesa ? 1 : APAG), c[2] * (acesa ? 1 : APAG))); }
    }
    if (mudou && lamp.instanceColor) lamp.instanceColor.needsUpdate = true;
  }
  luzes();
  return {
    veiculo, pedestre,
    // uma vez por quadro, antes de os veículos andarem
    quadro(simT) { agora = simT; trocaFila(); if (Math.abs(simT - tLuz) > 0.25) { tLuz = simT; luzes(); } },
    api: { bracos: B, grupos: G, travessias: TV, estado: (k, t = agora) => estadoBraco(k, t), pedPode: (k, t = agora) => { const x = TV[k], g = G[x[4]]; return pedPode(g[2], g[3], x[5], t); } },
  };
}

// ---------- embarque nos pontos de bonde ----------
const FIG = 40; // figurantes que caminham até a porta ou saem dela
export function criarEmbarque({ THREE, S, modulos, paradas, LUG, imPar, parSalvo, malha, matriz, altura, rnd, trilhos, lbound, posS, ATR, alvo }) {
  const nLug = LUG.x.length, ocultos = new Float32Array(nLug); // simT até quando o lugar fica vazio (quem embarcou)
  const nulo = { oculto: () => false, reforco: () => 0, atualizar() {}, api: {} };
  if (!imPar || !paradas?.length) return nulo;
  // a parada de cada lugar de espera (tipo 3): o ponto mais próximo
  const paradaDe = new Int16Array(nLug).fill(-1);
  for (let i = 0; i < nLug; i++) if (LUG.tipo[i] === 3) {
    let md = 8 * 8;
    paradas.forEach(([px, pz], j) => { const d = (px - LUG.x[i]) ** 2 + (pz - LUG.z[i]) ** 2; if (d < md) { md = d; paradaDe[i] = j; } });
  }
  // chegadas: em cada padrão de bonde, os quadros-chave de chegada [ta, s, 1] e o ponto onde caem
  const chegadas = [], pp = {};
  trilhos.forEach((tr, pi) => tr.kf.forEach(([ta, s, tipo]) => {
    if (tipo !== 1) return;
    posS(tr, s, pp);
    let md = 30 * 30, j = -1; paradas.forEach(([px, pz], jj) => { const d = (px - pp.x) ** 2 + (pz - pp.z) ** 2; if (d < md) { md = d; j = jj; } });
    if (j >= 0) chegadas.push([pi, ta, j]);
  }));
  const espera = new Float32Array(paradas.length).fill(1e9), reforcoI = new Float32Array(nLug);
  let tEsp = -1e9;
  function recalcula() { // a cada ~2 s: segundos até a próxima chegada em cada parada
    espera.fill(1e9);
    const dia = `i_${S.dia}`;
    for (const [pi, ta, j] of chegadas) {
      const ini = trilhos[pi].p[dia];
      for (const off of [0, 86400]) {
        const t = S.simT + off;
        for (let k = lbound(ini, t - ta - 20); k < ini.length; k++) { const w = ini[k] + ta - t; if (w > 240) break; if (w < espera[j]) espera[j] = Math.max(0, w); }
      }
    }
    for (let i = 0; i < nLug; i++) reforcoI[i] = paradaDe[i] < 0 ? 0 : 0.55 * (1 - suave(25, 240, espera[paradaDe[i]]));
  }
  // figurantes
  const A = malha.geometry.attributes, a = malha.instanceMatrix.array;
  const ag = Array.from({ length: FIG }, () => ({ on: false, i: -1, x: 0, z: 0, hx: 0, hz: 1, tx: 0, tz: 0, t: 0, fase: 0, esc: 0, alt: 1, larg: 1, v: 1.4, lugar: -1, depois: null }));
  const copia = (k, i) => { for (const n of ATR) { const s = imPar.geometry.attributes[n], d = A[n]; for (let c = 0; c < s.itemSize; c++) d.array[k * s.itemSize + c] = s.array[i * s.itemSize + c]; d.needsUpdate = true; } };
  const livre = () => ag.findIndex((q) => !q.on);
  const vistos = new Map(), pendentes = []; // bonde parado (chave pela posição) → desde quando; quem espera a sua hora de sair
  const info = { embarcaram: 0, desceram: 0, planejados: 0 };
  function chegouBonde(m) {
    const [mx, mz, ux, uz] = m, rx = -uz, rz = ux;
    if (alvo && Math.hypot(mx - alvo.x, mz - alvo.z) > 260) return; // só perto de quem olha: a malha de figurantes é pequena
    let perto = false; for (const [px, pz] of paradas) if (Math.hypot(px - mx, pz - mz) < 22) { perto = true; break; }
    if (!perto) return;
    // quem espera por perto embarca em parte, um a um
    let n = 0;
    for (let i = 0; i < nLug && n < 6; i++) {
      if (LUG.tipo[i] !== 3 || ocultos[i] > S.simT || parSalvo[i * 16 + 15] !== 1) continue;
      if (Math.hypot(LUG.x[i] - mx, LUG.z[i] - mz) > 16 || rnd() > 0.65) continue;
      pendentes.push({ i, em: S.simT + 0.5 + rnd() * 8, m, lado: (LUG.x[i] - mx) * rx + (LUG.z[i] - mz) * rz > 0 ? 1 : -1 }); n++;
    }
    // e desce gente: 0 a 3 por módulo, saindo pela porta do lado da plataforma
    const d = rnd() < 0.8 ? 1 + Math.floor(rnd() * 3) : 0;
    for (let k = 0; k < d; k++) pendentes.push({ i: -1, em: S.simT + 1 + rnd() * 5, m, lado: rnd() < 0.5 ? 1 : -1 });
    info.planejados += n + d;
  }
  function parte(p) {
    const k = livre(); if (k < 0) return;
    const [mx, mz, ux, uz] = p.m, rx = -uz, rz = ux, q = ag[k], porta = 1.35 * p.lado;
    const dx = mx + rx * porta, dz = mz + rz * porta;
    q.on = true; q.esc = 1; q.fase = 0; q.depois = null; q.t = 0;
    if (p.i >= 0) { // embarque: sai do lugar e vai até a porta
      ocultos[p.i] = S.simT + 50 + rnd() * 30; parSalvo.fill(0, p.i * 16, p.i * 16 + 16);
      imPar.instanceMatrix.array.fill(0, p.i * 16, p.i * 16 + 16);
      q.x = LUG.x[p.i]; q.z = LUG.z[p.i]; q.alt = LUG.alt[p.i]; q.larg = LUG.larg[p.i]; q.tx = dx; q.tz = dz; q.v = 1.3 + rnd() * 0.4; copia(k, p.i); q.lugar = p.i;
    } else { // desembarque: nasce na porta e vai embora andando, ao longo da plataforma e para longe do bonde
      const s = (rnd() < 0.5 ? 1 : -1), j = Math.floor(rnd() * nLug);
      q.x = dx; q.z = dz; q.alt = 0.94 + rnd() * 0.14; q.larg = 1; q.v = 1.2 + rnd() * 0.4; copia(k, j); q.lugar = -1;
      q.tx = dx + rx * p.lado * (2.5 + rnd() * 2) + ux * s * (3 + rnd() * 5); q.tz = dz + rz * p.lado * (2.5 + rnd() * 2) + uz * s * (3 + rnd() * 5);
      q.depois = [q.tx + ux * s * (10 + rnd() * 14), q.tz + uz * s * (10 + rnd() * 14)];
    }
    const L = Math.hypot(q.tx - q.x, q.tz - q.z) || 1; q.hx = (q.tx - q.x) / L; q.hz = (q.tz - q.z) / L;
    A.aAnim.setY(k, 1.2); A.aAnim.needsUpdate = true;
  }
  function atualizar(dt) {
    if (!(dt > 0)) return;
    const agora = S.simT;
    if (agora - tEsp > 2 || agora < tEsp) { tEsp = agora; recalcula(); }
    // bondes parados neste quadro
    const nv = new Set();
    for (const m of modulos) {
      if (Math.abs(m[4]) > 0.05) continue;
      const c = Math.round(m[0] / 2) * 8192 + Math.round(m[1] / 2); nv.add(c);
      if (!vistos.has(c)) { vistos.set(c, agora); chegouBonde(m); }
    }
    for (const c of vistos.keys()) if (!nv.has(c)) vistos.delete(c);
    for (let q = pendentes.length - 1; q >= 0; q--) if (agora >= pendentes[q].em) { parte(pendentes[q]); pendentes.splice(q, 1); }
    let ult = -1;
    for (let k = 0; k < FIG; k++) {
      const q = ag[k];
      if (!q.on) { a.fill(0, k * 16, k * 16 + 16); continue; }
      ult = k;
      if (q.fase === 0) {
        const dx = q.tx - q.x, dz = q.tz - q.z, d = Math.hypot(dx, dz), passo = q.v * dt;
        if (d <= passo + 0.05) {
          q.x = q.tx; q.z = q.tz;
          if (q.depois) { q.tx = q.depois[0]; q.tz = q.depois[1]; q.depois = null; } else q.fase = 1;
        } else { q.x += (dx / d) * passo; q.z += (dz / d) * passo; const h = Math.min(1, dt * 8); q.hx += (dx / d - q.hx) * h; q.hz += (dz / d - q.hz) * h; }
      } else { // chegou: embarcou (some ao entrar) ou foi embora (some de longe, encolhendo)
        q.esc -= dt / 0.4;
        if (q.esc <= 0) { q.on = false; q.lugar >= 0 ? info.embarcaram++ : info.desceram++; a.fill(0, k * 16, k * 16 + 16); A.aAnim.setY(k, 0); continue; }
      }
      matriz(malha, k, q.x, altura(q.x, q.z) + 0.02, q.z, q.hx, q.hz, q.larg * q.esc, q.alt * q.esc, q.larg * q.esc);
    }
    malha.count = ult + 1; malha.instanceMatrix.needsUpdate = true;
  }
  return { oculto: (i) => ocultos[i] > S.simT, reforco: (i) => reforcoI[i], atualizar, api: { info, espera: () => espera, ag, pendentes: () => pendentes.length, ocultos: () => ocultos.reduce((s, v) => s + (v > S.simT ? 1 : 0), 0), paradaDe } };
}

// ---------- pedestres que se desviam ----------
const R_VIZ = 1.5, CEL_D = 2, NH = 4096;
// arrays de populacao(): posição do centro (x, z), rumo (hx, hz), deslocamento lateral próprio (offA), escala (esc), e o
// desvio (dsv, em m para a direita) que esta função preenche. Quem anda a menos de R_VIZ e à frente (ou ao lado) leva um
// empurrão para o lado oposto; de frente um para o outro, os dois vão para a sua direita (mão direita)
export function criarDesvio({ n, x, z, hx, hz, offA, esc, dsv, tipoC, caido }) {
  const cab = new Int32Array(NH), prox = new Int32Array(n), px = new Float32Array(n), pz = new Float32Array(n);
  const fuga = new Float32Array(n), fugaT = new Float32Array(n), pausa = new Float32Array(n);
  const acaoMax = 2.3; // m: quanto alguém pode sair do próprio caminho
  const h = (i, j) => (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) & (NH - 1);
  const est = { vizinhos: 0, quadros: 0 };
  function atualizar(dt, alvoCam) {
    if (!(dt > 0)) return;
    cab.fill(-1);
    const R2 = R_VIZ * R_VIZ, ativo = [];
    const cx = alvoCam?.x ?? 0, cz = alvoCam?.z ?? 0, perto = alvoCam ? 160 * 160 : 1e12; // só perto de quem olha
    for (let i = 0; i < n; i++) {
      if (esc[i] < 0.5 || caido[i] > 0) { dsv[i] *= Math.max(0, 1 - dt * 4); continue; }
      if (tipoC[i] === 1) { px[i] = x[i]; pz[i] = z[i]; } else { px[i] = x[i] - hz[i] * (offA[i] + dsv[i]); pz[i] = z[i] + hx[i] * (offA[i] + dsv[i]); }
      if ((px[i] - cx) ** 2 + (pz[i] - cz) ** 2 > perto) { dsv[i] *= Math.max(0, 1 - dt * 4); continue; }
      const k = h(Math.floor(px[i] / CEL_D), Math.floor(pz[i] / CEL_D));
      prox[i] = cab[k]; cab[k] = i; ativo.push(i);
    }
    let viz = 0;
    for (const i of ativo) {
      if (tipoC[i] === 1) { dsv[i] = 0; continue; } // a criança de mão acompanha o adulto
      const rx = -hz[i], rz = hx[i], ci = Math.floor(px[i] / CEL_D), cj = Math.floor(pz[i] / CEL_D);
      let soma = 0;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        for (let j = cab[h(ci + di, cj + dj)]; j >= 0; j = prox[j]) {
          if (j === i) continue;
          const dx = px[j] - px[i], dz = pz[j] - pz[i], d2 = dx * dx + dz * dz;
          if (d2 > R2) continue;
          viz++;
          const al = dx * hx[i] + dz * hz[i], la = dx * rx + dz * rz; // à frente e à direita
          if (al < -0.4) continue; // já ficou para trás
          const aLa = Math.abs(la); if (aLa > 0.95) continue;
          const prox_ = al > 0 ? 1 - al / 1.6 : 0.5, lado = la > 0.12 ? -1 : la < -0.12 ? 1 : 1; // empate: para a direita
          soma += lado * (1 - aLa) * Math.max(0, prox_);
        }
      }
      let alvo = lim(soma * 0.9, -1.1, 1.1);
      if (fugaT[i] > 0) { fugaT[i] -= dt; alvo += fuga[i] * Math.min(1, fugaT[i] / 0.5); }
      if (pausa[i] > 0) pausa[i] -= dt;
      dsv[i] += (lim(alvo, -acaoMax, acaoMax) - dsv[i]) * Math.min(1, dt * 4);
    }
    est.vizinhos = viz; est.quadros++;
  }
  // a campainha da e-bike em (x0, z0) rumo (fx, fz): quem está à frente, a até 18 m, sai para o lado (ou para, se anda
  // cruzando o caminho); dura ~3 s
  function campainha(x0, z0, fx = 0, fz = 0) {
    const Lf = Math.hypot(fx, fz), sem = Lf < 1e-3; fx = sem ? 0 : fx / Lf; fz = sem ? 0 : fz / Lf;
    const bx = -fz, bz = fx; let k = 0;
    for (let i = 0; i < n; i++) {
      if (esc[i] < 0.5 || caido[i] > 0 || tipoC[i] === 1) continue;
      const dx = x[i] - x0, dz = z[i] - z0, d = Math.hypot(dx, dz); if (d > 18) continue;
      const a = sem ? d : dx * fx + dz * fz, perp = sem ? 0 : dx * bx + dz * bz;
      if (!sem && (a < -1.5 || Math.abs(perp) > 3.6)) continue; // só quem está no caminho
      const dir = perp > 0.15 ? 1 : perp < -0.15 ? -1 : (i & 1 ? 1 : -1); // lado do caminho em que já está (empate: sorteio estável)
      const wx = bx * dir, wz = bz * dir, na = wx * -hz[i] + wz * hx[i]; // esse lado visto da direita do pedestre
      if (sem) { fuga[i] = Math.sign(dx * -hz[i] + dz * hx[i] || 1) * 1.8; fugaT[i] = 3; k++; continue; }
      if (Math.abs(na) > 0.45) fuga[i] = Math.sign(na) * Math.max(1.2, 2.3 - Math.abs(perp)); else { fuga[i] = 0; pausa[i] = 1.6; } // anda cruzando: espera passar
      fugaT[i] = 3; k++;
    }
    return k;
  }
  return { atualizar, campainha, pausa, est, fuga, fugaT };
}
