// Modo jogo (2026-11-19): uma bicicleta vermelha que sai do meio da Mittlere Brücke e corre pela cidade atrás de sete
// lugares (Marktplatz, Münsterplatz, Pfalz, Barfi, Rheinbord, Claraplatz e a chegada na estação SBB), contra o relógio. É uma
// e-bike (S-Pedelec): até 45 km/h. W/S ou ↑/↓ pedalam e freiam, A/D ou ←/→ viram, B toca a campainha, V troca a câmera
// (atrás / primeira pessoa), Esc sai. Bater num bonde ou num carro, ou cair no Reno, acaba a corrida: volta à largada.
// Sair e entrar de novo pelo botão retoma de onde parou (posição, lugares feitos e relógio).
// Em tela de toque, quatro botões. Os prédios são sólidos: uma grade de 1 m com a projeção dos telhados do LOD2
// (montada só na primeira volta); as pontes, pela altura das faixas do OSM. Fora do recorte (2026-12-06), o cantão inteiro
// em ladrilhos de 1 km sob demanda, com o relevo fino e a fronteira de Basel-Stadt como limite.
const C = window.cidade;
const { THREE, camera, controls, altura } = C;
const $ = (id) => document.getElementById(id);
const TAU = Math.PI * 2;

// ---------- lugares da corrida ----------
const ALVOS = [
  { n: 'Marktplatz', x: -124.2, z: 18.9 },
  { n: 'Münsterplatz', x: 162.6, z: 186.6 },
  { n: 'Pfalz', x: 247.9, z: 175.2 },
  { n: 'Barfüsserplatz', x: -8.4, z: 413.3 },
  { n: 'Rheinbord', x: 192.3, z: -172.3 },
  { n: 'Claraplatz', x: 340.3, z: -356.7 },
  { n: 'Bahnhof SBB', x: 64, z: 1088 }, // a chegada: Centralbahnplatz, na frente da estação (20 m livres em volta na grade)
];
const RAIO_ALVO = 9;

// ---------- grade de ocupação (prédios) e de altura das pontes ----------
// No recorte, uma grade só (G, montada na primeira volta). Fora dele (2026-12-06: o cantão inteiro), ladrilhos de 1 km com
// a mesma chave dos quadrados de relevo fino (E-N em km, script/terreno_cantao.py): ocupação de 1 m (prédios dos blocos
// c_*.bin já chegados, ou a caixa enquanto não chegam; fronteira do cantão e água barram) e a altura do relevo fino em nós
// de 1 m, tirada da malha do quadrado quando ele chega (antes, o chão de 30 m). Montados perto da bici, soltos de longe
const R = C.relevo, G = { x0: R.x0, z0: R.z0, nx: Math.floor((R.nx - 1) * R.passo), nz: Math.floor((R.ny - 1) * R.passo), ocup: null };
let ocup = null, hPonte = null;
const LADO = 1000, VAZIO = -32768, ladrilhos = new Map();
const [OE, ON] = C.origem;
const chaveDe = (x, z) => `${Math.floor((x + OE) / LADO)}-${Math.floor((ON - z) / LADO)}`;
const ladrilho = (x, z) => ladrilhos.get(chaveDe(x, z));
// altura do chão: o relevo do recorte; fora dele, o relevo fino do ladrilho; sem ele, o chão de 30 m do cantão
function fina(x, z) {
  // os dois nós de cada lado no relevo do recorte (na última célula dele o bilinear misturava a altura com 0)
  if (C.dentro(x - 0.5, z - 0.5) && C.dentro(x + 0.5, z + 0.5)) return altura(x, z);
  const T = ladrilho(x, z);
  if (T?.h) {
    const fx = x - T.x0, fz = z - T.z0, i = Math.min(LADO - 1, Math.floor(fx)), j = Math.min(LADO - 1, Math.floor(fz)), u = fx - i, v = fz - j, n = LADO + 1, h = T.h;
    const a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
    if (a !== VAZIO && b !== VAZIO && c !== VAZIO && d !== VAZIO) return ((a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v) / 100;
  }
  return C.dentro(x, z) ? altura(x, z) : null;
}
// na fresta entre o relevo do recorte e um quadrado fino (onde o ladrilho cai todo no recorte e não tem quadrado), a média
// do relevo fino a 4 e 8 m em volta; só sem nada disso, o chão de 30 m (que erra metros)
const VOLTA = [[4, 0], [-4, 0], [0, 4], [0, -4], [8, 0], [-8, 0], [0, 8], [0, -8]];
function chao(x, z) {
  const f = fina(x, z); if (f != null) return f;
  let s = 0, n = 0; for (const [dx, dz] of VOLTA) { const v = fina(x + dx, z + dz); if (v != null) { s += v; n++; } }
  if (n) return s / n;
  const g = C.alturaCantao?.(x, z);
  return g != null && g > -50 ? g : altura(x, z);
}
// grade de um conjunto de triângulos (os da cidade inicial, ou os de um bloco que chegou depois) numa grade g (G ou um
// ladrilho): telhados, pisos e tetos barram; onde a superfície mais baixa fica a mais de 2,4 m do chão e há outra por cima,
// é vão (passagem, passarela)
function rasterizar(g, p, nt) {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  // só o retângulo dos triângulos que caem na grade (a grade inteira a cada bloco que chegava eram ~20 MB)
  let i0 = 1e9, i1 = -1e9, j0 = 1e9, j1 = -1e9;
  for (let k = 0; k < nt * 9; k += 3) { const i = Math.floor(p[k] - g.x0), j = Math.floor(p[k + 2] - g.z0); if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
  i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(g.nx - 1, i1 + 1); j1 = Math.min(g.nz - 1, j1 + 1);
  if (i0 > i1 || j0 > j1) return;
  const W = i1 - i0 + 1, H = j1 - j0 + 1, oc = g.ocup;
  // passagens (túneis sob prédios, o Messeplatz): por célula, a superfície horizontal mais baixa do prédio (piso, ou o teto
  // do vão) em decímetros; onde ela fica a mais de 2,4 m do chão e há outra por cima (o telhado), passa-se por baixo.
  // O sentido da normal não serve: no LOD2 muitos telhados vêm com os vértices na ordem trocada
  const baixo = new Uint16Array(W * H).fill(65535), cima = new Uint8Array(W * H);
  const dm = (y) => Math.max(0, Math.min(65534, Math.round((y + 200) * 10)));
  const varre = (d, fn) => {
    const x0 = Math.floor(Math.min(a.x, b.x, c.x) - g.x0), x1 = Math.ceil(Math.max(a.x, b.x, c.x) - g.x0);
    const z0 = Math.floor(Math.min(a.z, b.z, c.z) - g.z0), z1 = Math.ceil(Math.max(a.z, b.z, c.z) - g.z0);
    for (let j = Math.max(j0, z0); j <= Math.min(j1, z1); j++) for (let i = Math.max(i0, x0); i <= Math.min(i1, x1); i++) {
      const px = g.x0 + i + 0.5, pz = g.z0 + j + 0.5;
      const u = ((b.x - px) * (c.z - pz) - (c.x - px) * (b.z - pz)) / d, v = ((c.x - px) * (a.z - pz) - (a.x - px) * (c.z - pz)) / d;
      if (u >= -0.02 && v >= -0.02 && u + v <= 1.04) fn(j * g.nx + i, (j - j0) * W + i - i0, a.y * u + b.y * v + c.y * (1 - u - v));
    }
  };
  for (let passe = 0; passe < 2; passe++) for (let t = 0; t < nt; t++) {
    a.fromArray(p, t * 9); b.fromArray(p, t * 9 + 3); c.fromArray(p, t * 9 + 6);
    n.subVectors(b, a).cross(c.clone().sub(a));
    if (Math.abs(n.y) < 0.35 * n.length()) continue; // só telhados, pisos e tetos: a projeção deles é a planta do prédio
    const d = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
    if (Math.abs(d) < 1e-6) continue;
    if (passe === 0) varre(d, (q, l, y) => { oc[q] = 1; const h = dm(y); if (h < baixo[l]) baixo[l] = h; });
    else varre(d, (q, l, y) => { if (dm(y) > baixo[l] + 15) cima[l] = 1; });
  }
  // ladrilho ainda sem o relevo fino (g.fino === false): o chão de 30 m erra metros, e o vão sairia falso; sem vãos até ele chegar
  if (g.fino !== false) for (let l = 0; l < W * H; l++) {
    if (!cima[l]) continue;
    const i = i0 + (l % W), j = j0 + Math.floor(l / W);
    if (baixo[l] / 10 - 200 > chao(g.x0 + i + 0.5, g.z0 + j + 0.5) + 2.4) oc[j * g.nx + i] = 0;
  }
}
// planta de uma caixa (prédio ainda sem malha fina, { pts, y0 }) na grade g: v = 1 barra, 0 libera; a que começa a mais de
// 2,4 m do chão (uma passarela entre dois prédios) não barra
const caixaBB = (cx) => { if (!cx.bb) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of cx.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } cx.bb = [x0, x1, z0, z1]; } return cx.bb; };
function pintaPoligono(g, cx, v) {
  const pol = cx.pts, [x0, x1, z0, z1] = caixaBB(cx);
  if (x1 < g.x0 || z1 < g.z0 || x0 > g.x0 + g.nx || z0 > g.z0 + g.nz) return;
  if (v && g.fino !== false && cx.y0 != null && cx.y0 > chao((x0 + x1) / 2, (z0 + z1) / 2) + 2.4) return;
  for (let z = Math.floor(z0); z <= z1; z++) for (let x = Math.floor(x0); x <= x1; x++) {
    const i = x - g.x0, j = z - g.z0; if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) continue;
    const px = x + 0.5, pz = z + 0.5; let d = false;
    for (let a = 0, b = pol.length - 1; a < pol.length; b = a++) if ((pol[a][1] > pz) !== (pol[b][1] > pz) && px < ((pol[b][0] - pol[a][0]) * (pz - pol[a][1])) / (pol[b][1] - pol[a][1]) + pol[a][0]) d = !d;
    if (d) g.ocup[j * g.nx + i] = v;
  }
}
// um bloco chegou com malha fina (cidade.js): as caixas dele saem da grade e entram os triângulos, com os vãos (no recorte e
// nos ladrilhos já montados que ele toca)
function gradeBloco(pos, nt, caixas) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let k = 0; k < nt * 9; k += 3) { const x = pos[k], z = pos[k + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  for (const g of [G, ...ladrilhos.values()]) {
    if (!g.ocup || x1 < g.x0 || z1 < g.z0 || x0 > g.x0 + g.nx || z0 > g.z0 + g.nz) continue;
    for (const cx of caixas) pintaPoligono(g, cx, 0);
    rasterizar(g, pos, nt);
  }
}
// contorno do cantão (fronteira.json): por linha de células, os pares de cruzamentos com o anel delimitam o que fica dentro
const ANEIS = (C.fronteira?.cantao ?? []).map((l) => { const a = []; for (let i = 0; i < l.length; i += 3) a.push(l[i], l[i + 1]); return a; });
const noCantao = (x, z) => { let d = false; for (const a of ANEIS) for (let i = 0, k = a.length - 2; i < a.length; k = i, i += 2) if ((a[i + 1] > z) !== (a[k + 1] > z) && x < ((a[k] - a[i]) * (z - a[i + 1])) / (a[k + 1] - a[i + 1]) + a[i]) d = !d; return d; };
function mascaraFronteira(T) {
  if (!ANEIS.length) return;
  const xs = [];
  for (let j = 0; j < LADO; j++) {
    const pz = T.z0 + j + 0.5; xs.length = 0;
    for (const a of ANEIS) for (let i = 0, k = a.length - 2; i < a.length; k = i, i += 2) {
      const za = a[i + 1], zb = a[k + 1]; if ((za > pz) === (zb > pz)) continue;
      xs.push(a[i] + ((a[k] - a[i]) * (pz - za)) / (zb - za));
    }
    xs.sort((p, q) => p - q);
    let dentro = 0, s = 0; const lin = j * LADO;
    for (let i = 0; i < LADO; i++) {
      const px = T.x0 + i + 0.5;
      while (s < xs.length && xs[s] < px) { dentro ^= 1; s++; }
      if (!dentro) T.ocup[lin + i] = 1;
    }
  }
}
// altura em nós de 1 m tirada da malha do quadrado de relevo fino (cidade.js, carregarQuadrado), como em chao.js
function alturaDoQuadrado(T, m) {
  const n = LADO + 1, h = new Int16Array(n * n).fill(VAZIO), pos = m.geometry.attributes.position.array, idx = m.geometry.index.array;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, d = idx[t + 2] * 3;
    const ax = pos[a] - T.x0, az = pos[a + 2] - T.z0, bx = pos[b] - T.x0, bz = pos[b + 2] - T.z0, dx = pos[d] - T.x0, dz = pos[d + 2] - T.z0;
    const den = (bz - dz) * (ax - dx) + (dx - bx) * (az - dz); if (Math.abs(den) < 1e-9) continue;
    const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, dx) - 1e-6)), i1 = Math.min(LADO, Math.floor(Math.max(ax, bx, dx) + 1e-6));
    const j0 = Math.max(0, Math.ceil(Math.min(az, bz, dz) - 1e-6)), j1 = Math.min(LADO, Math.floor(Math.max(az, bz, dz) + 1e-6));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const l1 = ((bz - dz) * (i - dx) + (dx - bx) * (j - dz)) / den, l2 = ((dz - az) * (i - dx) + (ax - dx) * (j - dz)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      h[j * n + i] = Math.round((l1 * pos[a + 1] + l2 * pos[b + 1] + l3 * pos[d + 1]) * 100);
    }
  }
  // na borda do recorte o script tira os triângulos com centro dentro dele, e sobra uma fresta de até ~10 m sem nó entre as
  // duas malhas (lá o chão de 30 m errava 4 m e a bici dava um degrau): os nós vazios herdam a média dos vizinhos, 12 passadas
  for (let passe = 0, v = h.slice(); passe < 12; passe++, v.set(h)) {
    let mudou = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = j * n + i; if (v[q] !== VAZIO) continue;
      let s = 0, c = 0;
      if (i > 0 && v[q - 1] !== VAZIO) { s += v[q - 1]; c++; } if (i < LADO && v[q + 1] !== VAZIO) { s += v[q + 1]; c++; }
      if (j > 0 && v[q - n] !== VAZIO) { s += v[q - n]; c++; } if (j < LADO && v[q + n] !== VAZIO) { s += v[q + n]; c++; }
      if (c) { h[q] = Math.round(s / c); mudou++; }
    }
    if (!mudou) break;
  }
  return h;
}
// monta (ou remonta, quando o relevo fino chega) o ladrilho de chave k
function montarLadrilho(k) {
  const [E, N] = k.split('-').map(Number);
  const T = { k, x0: E * LADO - OE, z0: ON - (N + 1) * LADO, nx: LADO, nz: LADO, ocup: new Uint8Array(LADO * LADO), h: null, fino: false };
  const q = C.quadrados?.get(k);
  if (q) { T.h = alturaDoQuadrado(T, q); T.fino = true; }
  ladrilhos.set(k, T); // já vale para chao() nas caixas e nos vãos abaixo
  mascaraFronteira(T);
  // água abaixo do nível do Reno (o Reno a jusante, em Kleinhüningen) barra: fora do recorte não há boia nem corrente; o Wiese
  // e o Reno acima da barragem de Birsfelden ficam acima desse nível e não barram
  if (T.fino) {
    const h = T.h, n = LADO + 1, lim = (C.nivelReno - 0.25) * 400; // soma dos 4 nós em cm
    for (let j = 0; j < LADO; j++) for (let i = 0; i < LADO; i++) {
      const a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
      if (a === VAZIO || b === VAZIO || c === VAZIO || d === VAZIO || a + b + c + d >= lim) continue;
      if (!C.dentro(T.x0 + i + 0.5, T.z0 + j + 0.5)) T.ocup[j * LADO + i] = 1;
    }
  }
  // prédios: os blocos com malha fina já chegados entram pelos triângulos (com os vãos); os outros, pela caixa
  const lotes = C.lotes?.() ?? new Map(), cx0 = T.x0 + LADO / 2, cz0 = T.z0 + LADO / 2;
  for (const [kb, caixas] of C.caixasDoBloco ?? []) {
    const L = lotes.get(kb);
    if (!L) { for (const cx of caixas) pintaPoligono(T, cx, 1); continue; }
    const g = L.m.geometry, s = g.boundingSphere;
    if (Math.abs(s.center.x - cx0) > LADO / 2 + s.radius || Math.abs(s.center.z - cz0) > LADO / 2 + s.radius) continue;
    rasterizar(T, g.attributes.position.array, g.attributes.position.count / 3);
  }
  pontesNoLadrilho(T);
  return T;
}
// pontes do cantão (pontes.json, script/pontes_cantao.py; desenhadas por ruas_cantao.js): a cota do tabuleiro em cm (T.hp)
// nas células da faixa e o guarda-corpo (T.gc) na borda, onde o tabuleiro fica a mais de 1,5 m do chão. Quem está no
// tabuleiro anda nele por cima da água e do vale (a bici não desce mais ao leito do Wiese); quem passa por baixo segue no
// chão (sobreTabuleiro): sem isso a rua sob o viaduto da autoestrada jogava a bici lá em cima
function pontesNoLadrilho(T) {
  const lista = C.pontesCantao; if (!lista?.length) return;
  const n = LADO * LADO; let hp = null, gc = null;
  for (const passe of [0, 1]) for (const p of lista) { // 0: guarda-corpos; 1: tabuleiros (por cima dos guarda-corpos vizinhos)
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < p.n; i++) { x0 = Math.min(x0, p.x[i]); x1 = Math.max(x1, p.x[i]); z0 = Math.min(z0, p.z[i]); z1 = Math.max(z1, p.z[i]); }
    const r = p.w / 2 + 2;
    if (x1 + r < T.x0 || x0 - r > T.x0 + LADO || z1 + r < T.z0 || z0 - r > T.z0 + LADO) continue;
    if (!hp) { hp = new Int16Array(n).fill(VAZIO); gc = new Uint8Array(n); }
    const meia = p.w / 2 + 0.5;
    for (let i = 0; i < p.n - 1; i++) {
      const ax = p.x[i], az = p.z[i], bx = p.x[i + 1], bz = p.z[i + 1], L = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / L, uz = (bz - az) / L;
      for (let k = 0; k <= L; k += 0.5) {
        const x = ax + ux * k, z = az + uz * k, y = p.y[i] + ((p.y[i + 1] - p.y[i]) * k) / L;
        for (let b = -(meia + 1); b <= meia + 1; b += 0.5) {
          const cx = x - uz * b, cz = z + ux * b, ci = Math.floor(cx - T.x0), cj = Math.floor(cz - T.z0);
          if (ci < 0 || cj < 0 || ci >= LADO || cj >= LADO) continue;
          const q = cj * LADO + ci;
          if (Math.abs(b) <= meia) { if (passe) { hp[q] = Math.max(hp[q], Math.round(y * 100)); gc[q] = 0; } }
          else if (!passe && y - chao(cx, cz) > 1.5) gc[q] = 1;
        }
      }
    }
  }
  T.hp = hp; T.gc = gc;
}
// no tabuleiro da célula q do ladrilho T? A rampa perto do chão sempre; no alto, só quem já vem na altura dele
function sobreTabuleiro(T, q, x, z) {
  const h = T.hp[q]; if (h === VAZIO) return null;
  const y = h / 100;
  return y - chao(x, z) < 2.5 || S.y > y - 2 ? y : null;
}
// o ladrilho sob (x, z), montado na hora se faltar (fora do recorte; duplo clique, retomada)
function garantir(x, z) { if (cel(x, z) < 0) { const k = chaveDe(x, z); if (!ladrilhos.has(k)) montarLadrilho(k); } }
// perto da bici: monta o que falta a 250 m (um por vez), remonta quando o relevo fino chega e solta o que ficou longe
let tLad = 0;
function ladrilhosSobDemanda(agora) {
  if (agora - tLad < 400) return;
  tLad = agora;
  for (const [k, T] of ladrilhos) if (Math.hypot(T.x0 + LADO / 2 - S.x, T.z0 + LADO / 2 - S.z) > 1600) ladrilhos.delete(k);
  for (const T of ladrilhos.values()) if (!T.fino && C.quadrados?.has(T.k)) { montarLadrilho(T.k); return; }
  for (const [dx, dz] of [[0, 0], [250, 0], [-250, 0], [0, 250], [0, -250], [250, 250], [-250, 250], [250, -250], [-250, -250]]) {
    const x = S.x + dx, z = S.z + dz;
    if (cel(x, z) >= 0) continue;
    const k = chaveDe(x, z); if (!ladrilhos.has(k)) { montarLadrilho(k); return; }
  }
}
function montarGrade() {
  ocup = G.ocup = new Uint8Array(G.nx * G.nz);
  hPonte = new Float32Array(G.nx * G.nz).fill(NaN);
  rasterizar(G, C.posicoes, C.nTris);
  // prédios ainda sem malha fina (cidade.js, blocos): a planta da caixa barra inteira, menos a que flutua (passarela sobre a
  // rua); os blocos que já chegaram com malha fina entram pelos triângulos
  const lotes = C.lotes?.() ?? new Map();
  for (const [kb, caixas] of C.caixasDoBloco ?? []) {
    const L = lotes.get(kb);
    if (L) { const a = L.m.geometry.attributes.position; rasterizar(G, a.array, a.count / 3); } else for (const cx of caixas) pintaPoligono(G, cx, 1);
  }
  // carros estacionados (vida.js): barram como parede (4,3 x 1,9 m); bater num deles não acaba a corrida
  for (const [x, z, ux, uz] of window.vida?.estacionados ?? []) {
    for (let a = -2.15; a <= 2.15; a += 0.5) for (let b = -0.95; b <= 0.95; b += 0.5) {
      const q = cel(x + ux * a - uz * b, z + uz * a + ux * b); if (q >= 0) ocup[q] = 1;
    }
  }
  // pontes: cada faixa do OSM com ponte vira uma tira de altura (reta entre as cabeceiras, como em cidade.js)
  for (const l of C.ruas.linhas) {
    if (!l.ponte || l.c.length < 4) continue;
    const c0 = l.c, larg = (l.t === 'footway' || l.t === 'cycleway' || l.t === 'path' ? 3 : 8) / 2 + 1;
    const hA = C.cotaPonta(altura, c0[0], c0[1], c0[2], c0[3]), hB = C.cotaPonta(altura, c0.at(-2), c0.at(-1), c0.at(-4), c0.at(-3));
    let total = 0; for (let i = 0; i < c0.length - 2; i += 2) total += Math.hypot(c0[i + 2] - c0[i], c0[i + 3] - c0[i + 1]);
    let s = 0;
    for (let i = 0; i < c0.length - 2; i += 2) {
      const ax = c0[i], az = c0[i + 1], bx = c0[i + 2], bz = c0[i + 3], L = Math.hypot(bx - ax, bz - az) || 1;
      for (let k = 0; k <= L; k += 0.5) {
        const x = ax + ((bx - ax) * k) / L, z = az + ((bz - az) * k) / L, h = hA + (hB - hA) * ((s + k) / (total || 1)) + 0.6;
        for (let dj = -larg; dj <= larg; dj++) for (let di = -larg; di <= larg; di++) {
          if (di * di + dj * dj > larg * larg) continue;
          const ci = Math.floor(x + di - G.x0), cj = Math.floor(z + dj - G.z0);
          if (ci < 0 || cj < 0 || ci >= G.nx || cj >= G.nz) continue;
          const q = cj * G.nx + ci;
          hPonte[q] = Number.isNaN(hPonte[q]) ? h : Math.max(hPonte[q], h);
          ocup[q] = 0; // o tabuleiro passa por cima de qualquer coisa
        }
      }
      s += L;
    }
  }
}
const cel = (x, z) => { const i = Math.floor(x - G.x0), j = Math.floor(z - G.z0); return i < 0 || j < 0 || i >= G.nx || j >= G.nz ? -1 : j * G.nx + i; };
// fora do recorte, o ladrilho de 1 km; sem ele (ainda não montado), barra
const bloqueado = (x, z) => {
  const q = cel(x, z); if (q >= 0) return ocup[q] === 1;
  const T = ladrilho(x, z); if (!T) return true;
  const l = Math.floor(z - T.z0) * LADO + Math.floor(x - T.x0);
  if (T.hp) {
    if (sobreTabuleiro(T, l, x, z) != null) return false;
    if (T.gc[l] && S.y > chao(x, z) + 1.5) return true; // o guarda-corpo, para quem está no tabuleiro
  }
  return T.ocup[l] === 1;
};
// altura do piso: Mittlere (marcos.js), outras pontes (grade), relevo
function piso(x, z) {
  const m = C.cotaPonte(x, z);
  if (m != null) return { y: m, ponte: true };
  const q = cel(x, z), h = q >= 0 ? hPonte[q] : NaN;
  if (!Number.isNaN(h)) return { y: h, ponte: true };
  if (q < 0) { const T = ladrilho(x, z); if (T?.hp) { const y = sobreTabuleiro(T, Math.floor(z - T.z0) * LADO + Math.floor(x - T.x0), x, z); if (y != null) return { y, ponte: true }; } }
  return { y: chao(x, z), ponte: false };
}
// fora do recorte a água barra (ladrilhos): o Reno de boia só no recorte
const naAgua = (x, z) => { if (cel(x, z) < 0) return false; const p = piso(x, z); return !p.ponte && p.y < C.nivelReno - 0.25; };

// ---------- bicicleta vermelha com ciclista ----------
function criarBici() {
  const g = new THREE.Group();
  const vermelho = new THREE.MeshStandardMaterial({ color: 0xc4161c, roughness: 0.35, metalness: 0.4 });
  const preto = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.7 });
  const cromo = new THREE.MeshStandardMaterial({ color: 0xb8b8b8, roughness: 0.25, metalness: 0.9 });
  const tubo = (a, b, r, mat) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), L = va.distanceTo(vb);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 8), mat);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    m.castShadow = true; return m;
  };
  // quadro em z (frente = +z): roda traseira em z = −0,52, dianteira em +0,52, raio 0,34
  const R0 = 0.34, eixoT = [0, R0, -0.52], eixoD = [0, R0, 0.52], pedal = [0, 0.3, -0.02], selim = [0, 0.95, -0.2], guidao = [0, 1.02, 0.38];
  const rodas = [];
  for (const e of [eixoT, eixoD]) {
    const r = new THREE.Group(); r.position.set(...e);
    const pneu = new THREE.Mesh(new THREE.TorusGeometry(R0, 0.03, 8, 28), preto); pneu.rotation.y = Math.PI / 2; pneu.castShadow = true;
    r.add(pneu);
    for (let k = 0; k < 6; k++) { const s = tubo([0, 0, 0], [0, Math.cos(k / 6 * TAU) * R0, Math.sin(k / 6 * TAU) * R0], 0.006, cromo); r.add(s); }
    g.add(r); rodas.push(r);
  }
  g.add(tubo(eixoT, pedal, 0.022, vermelho), tubo(pedal, selim, 0.026, vermelho), tubo(eixoT, selim, 0.02, vermelho),
    tubo(selim, [0, 0.9, 0.33], 0.026, vermelho), tubo(pedal, [0, 0.9, 0.33], 0.03, vermelho), tubo([0, 0.9, 0.33], eixoD, 0.022, vermelho),
    tubo([0, 0.9, 0.33], guidao, 0.02, cromo), tubo([-0.26, 1.02, 0.38], [0.26, 1.02, 0.38], 0.016, preto));
  const sel = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.26), preto); sel.position.set(0, 0.98, -0.22); g.add(sel);
  // pedivela (gira com a pedalada)
  const pedivela = new THREE.Group(); pedivela.position.set(...pedal);
  pedivela.add(tubo([0.07, 0, 0], [0.07, 0.17, 0], 0.012, cromo), tubo([-0.07, 0, 0], [-0.07, -0.17, 0], 0.012, cromo));
  g.add(pedivela);
  // ciclista: casaco azul-escuro, capacete branco
  const roupa = new THREE.MeshStandardMaterial({ color: 0x24324a, roughness: 0.8 }), pele = new THREE.MeshStandardMaterial({ color: 0xd9a984, roughness: 0.8 });
  const calca = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.85 }), capacete = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.4 });
  g.add(tubo([0, 1.02, -0.18], [0, 1.5, 0.05], 0.15, roupa));
  const cab = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), pele); cab.position.set(0, 1.68, 0.1); g.add(cab);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8, 0, TAU, 0, Math.PI / 2), capacete); cap.position.set(0, 1.71, 0.09); g.add(cap);
  for (const s of [-1, 1]) g.add(tubo([s * 0.17, 1.42, 0.02], [s * 0.24, 1.04, 0.36], 0.04, roupa));
  const pernas = [];
  for (const s of [-1, 1]) { const p = tubo([0, 0, 0], [0, 1, 0], 0.055, calca); g.add(p); pernas.push({ m: p, s }); }
  // luzes: farol baixo no guidão (cone de luz para a frente e para baixo) e lanterna vermelha no bagageiro; as lentes
  // brilham (emissivas) e as luzes de verdade ficam sempre na cena, com intensidade 0 de dia (ligar e desligar uma luz
  // obriga o three a recompilar todos os materiais)
  const lenteF = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff3d6, emissiveIntensity: 0 });
  const lenteT = new THREE.MeshStandardMaterial({ color: 0x3a0505, emissive: 0xff1a10, emissiveIntensity: 0 });
  const farolM = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.07, 12).rotateX(Math.PI / 2), lenteF); farolM.position.set(0, 0.93, 0.46);
  const rack = tubo([0, 0.74, -0.2], [0, 0.74, -0.68], 0.012, preto);
  const lanternaM = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.025), lenteT); lanternaM.position.set(0, 0.72, -0.7);
  const farol = new THREE.SpotLight(0xfff1d0, 0, 38, 0.42, 0.55, 1.4);
  farol.position.set(0, 0.95, 0.5); farol.target.position.set(0, -0.6, 7); // farol baixo: ilumina o chão à frente, não a parede farol.castShadow = false;
  const lanterna = new THREE.PointLight(0xff2010, 0, 5, 2); lanterna.position.set(0, 0.72, -0.78);
  g.add(farolM, rack, lanternaM, farol, farol.target, lanterna);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { rodas, pedivela, pernas, R0, pedal, selim, luzes: { farol, lanterna, lenteF, lenteT } };
  return g;
}
const vA = new THREE.Vector3(), vB = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
function animarPernas(b, fase) {
  const { pernas, pedal, selim } = b.userData;
  for (const { m, s } of pernas) {
    const a = fase + (s > 0 ? 0 : Math.PI);
    vA.set(s * 0.09, selim[1] + 0.02, selim[2] + 0.02);
    vB.set(s * 0.09, pedal[1] + Math.cos(a) * 0.17, pedal[2] + Math.sin(a) * 0.17);
    const L = vA.distanceTo(vB);
    m.position.copy(vA).add(vB).multiplyScalar(0.5);
    m.scale.set(1, L, 1);
    m.quaternion.setFromUnitVectors(Y, vB.clone().sub(vA).normalize());
  }
}

// ---------- farol do próximo alvo ----------
function criarFarol() {
  const g = new THREE.Group();
  const coluna = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 70, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  coluna.position.y = 35;
  const anel = new THREE.Mesh(new THREE.TorusGeometry(RAIO_ALVO * 0.8, 0.25, 8, 48), new THREE.MeshBasicMaterial({ color: 0xf2c14e }));
  anel.rotation.x = Math.PI / 2; anel.position.y = 0.4;
  g.add(coluna, anel);
  g.userData.anel = anel;
  return g;
}

// ---------- interface ----------
const css = document.createElement('style');
css.textContent = `
body.jogando #topo, body.jogando #ficha, body.jogando #creditos { opacity: 0; pointer-events: none; transition: opacity .4s; }
/* o painel fica: dá para mudar a hora e a data pedalando (no toque ele ficaria sobre os botões) */
@media (pointer: coarse) { body.jogando #painel { opacity: 0; pointer-events: none; } }
body.jogando #painel { z-index: 41; }
#jogo .ajuda { bottom: 16px; }
#jogo .pergunta { top: 40%; left: 50%; transform: translate(-50%, -50%); text-align: center; font-size: 20px; pointer-events: auto; }
#jogo .pergunta small { display: block; font-size: 13px; font-weight: 500; opacity: .8; margin: 4px 0 12px; }
#jogo .pergunta button { border: 0; border-radius: 999px; padding: 9px 16px; margin: 0 4px; font: 700 14px system-ui; cursor: pointer; }
#jogo .pergunta .sim { background: #ff8a1a; color: #1d1812; } #jogo .pergunta .nao { background: rgba(246,239,224,.16); color: #f6efe0; }
#jogo .pergunta[hidden] { display: none; }
#jogo { position: fixed; inset: 0; z-index: 40; pointer-events: none; font: 600 14px/1.3 system-ui, sans-serif; color: #f6efe0; }
#jogo[hidden] { display: none; }
#jogo .caixa { position: absolute; background: rgba(20,18,24,.72); border-radius: 12px; padding: 10px 14px; backdrop-filter: blur(6px); }
#jogo .topo { top: 14px; left: 50%; transform: translateX(-50%); display: flex; gap: 18px; align-items: center; white-space: nowrap; }
#jogo .topo b { color: #f2c14e; font-size: 16px; }
#jogo-seta { display: inline-block; width: 0; height: 0; border-left: 9px solid transparent; border-right: 9px solid transparent; border-bottom: 18px solid #f2c14e; transition: transform .1s linear; }
#jogo .vel { right: 16px; bottom: 16px; text-align: right; }
@media (pointer: fine) { #jogo .vel { right: 332px; } }
#jogo .vel b { font-size: 30px; display: block; line-height: 1; }
#jogo .ajuda { left: 16px; bottom: 16px; font-weight: 500; font-size: 12px; opacity: .85; max-width: 46ch; }
#jogo .msg { top: 38%; left: 50%; transform: translate(-50%, -50%); font-size: 22px; text-align: center; opacity: 0; transition: opacity .3s; }
#jogo .msg.on { opacity: 1; }
#jogo .msg small { display: block; font-size: 14px; font-weight: 500; margin-top: 6px; opacity: .85; }
#jogo-sair { position: absolute; top: 14px; left: 16px; pointer-events: auto; border: 0; border-radius: 999px; padding: 7px 14px; background: rgba(20,18,24,.72); color: #f6efe0; font: 600 13px system-ui; cursor: pointer; }
#jogo .toque { position: absolute; bottom: 90px; display: none; gap: 10px; pointer-events: auto; }
#jogo .toque button { width: 64px; height: 64px; border-radius: 50%; border: 0; background: rgba(20,18,24,.6); color: #fff; font-size: 24px; touch-action: none; user-select: none; -webkit-user-select: none; }
#jogo .toque.esq { left: 16px; } #jogo .toque.dir { right: 16px; }
@media (pointer: coarse) { #jogo .toque { display: flex; } #jogo .ajuda { display: none; } }
@media (max-width: 640px) { #jogo .topo { gap: 10px; font-size: 12px; } }`;
document.head.appendChild(css);
const hud = document.createElement('div');
hud.id = 'jogo'; hud.hidden = true;
hud.innerHTML = `
<button id="jogo-sair" type="button">✕ esc</button>
<div class="caixa topo"><span id="jogo-seta"></span><span><span id="jogo-alvo"></span> · <span id="jogo-dist"></span></span><span id="jogo-cont"></span><b id="jogo-tempo">0:00</b></div>
<div class="caixa vel"><b id="jogo-kmh">0</b>km/h</div>
<div class="caixa ajuda" id="jogo-ajuda"></div>
<div class="caixa msg" id="jogo-msg"></div>
<div class="caixa pergunta" id="jogo-rio" hidden><span data-t="rio"></span><small data-t="rio-sub"></small><button type="button" class="sim" id="jogo-boia"></button><button type="button" class="nao" id="jogo-volta"></button></div>
<div class="toque esq"><button data-k="esq" aria-label="left">◀</button><button data-k="dir" aria-label="right">▶</button></div>
<div class="toque dir"><button data-k="tras" aria-label="brake">▼</button><button data-k="frente" aria-label="pedal">▲</button></div>`;
document.body.appendChild(hud);

// ---------- estado ----------
let ativo = false, bici = null, farol = null, raf = 0, tAnt = 0;
const S = { x: 0, z: 0, y: 0, rumo: 0, v: 0, incl: 0, fase: 0, alvo: 0, t0: 0, fim: 0, tremor: 0, caiu: 0, morto: 0, h: 0, vh: 0, nado: 0, pergunta: 0, secoX: 0, secoZ: 0, secoRumo: 0 };
// olhar em volta: arrastar com o botão esquerdo gira a câmera em torno da bici; pedalando ela volta ao centro
const OLHO = { yaw: 0, pitch: 0, arrasta: null };
const tecla = { frente: false, tras: false, esq: false, dir: false };
const MAPA = { KeyW: 'frente', ArrowUp: 'frente', KeyS: 'tras', ArrowDown: 'tras', KeyA: 'esq', ArrowLeft: 'esq', KeyD: 'dir', ArrowRight: 'dir' };
let salvo = null;

let msgT = 0;
function mensagem(txt, sub = '', ms = 2200) {
  const m = $('jogo-msg');
  m.innerHTML = `${txt}${sub ? `<small>${sub}</small>` : ''}`;
  m.classList.add('on');
  clearTimeout(msgT); msgT = setTimeout(() => m.classList.remove('on'), ms);
}

// campainha: dois parciais de seno que se apagam (WebAudio, só depois de uma tecla)
let ac = null;
function campainha() {
  try {
    ac ??= new AudioContext();
    const t = ac.currentTime;
    for (const [f, g0] of [[2380, 0.18], [3150, 0.08]]) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = f; g.gain.setValueAtTime(g0, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.95);
    }
  } catch { /* sem áudio */ }
}

const melhorChave = 'basel-jogo-melhor';
const lerMelhor = () => { try { return +localStorage.getItem(melhorChave) || 0; } catch { return 0; } };
const gravarMelhor = (ms) => { try { localStorage.setItem(melhorChave, String(ms)); } catch { /* sem armazenamento */ } };
const mmss = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function proximoAlvo() {
  const a = ALVOS[S.alvo];
  if (!a) return;
  farol.position.set(a.x, piso(a.x, a.z).y, a.z);
  $('jogo-alvo').textContent = a.n;
  $('jogo-cont').textContent = `${S.alvo + 1}/${ALVOS.length}`;
}

function iniciar() {
  if (ativo || window.tour?.ativo()) return;
  // a pé na vista de rua: a bici aparece onde se está, virada para onde se olha
  let aqui = null;
  if (C.rua()) {
    const p = camera.position, d = new THREE.Vector3(); camera.getWorldDirection(d);
    aqui = { x: p.x, z: p.z, rumo: Math.atan2(d.x, d.z) };
    C.sairRua(false);
  }
  if (!ocup) montarGrade();
  if (!bici) { bici = criarBici(); farol = criarFarol(); C.cena.add(bici, farol); }
  bici.visible = farol.visible = true;
  ativo = true;
  salvo = C.lerCamera();
  C.fecharFicha();
  controls.enabled = false;
  document.body.classList.add('jogando');
  hud.hidden = false;
  const retoma = pausa != null && !S.fim;
  if (retoma) { S.t0 += performance.now() - pausa; S.v = 0; proximoAlvo(); farol.visible = S.alvo < ALVOS.length; }
  else largada();
  pausa = null;
  garantir(S.x, S.z); // retomada fora do recorte: os ladrilhos foram soltos ao sair
  if (aqui) garantir(aqui.x, aqui.z);
  if (aqui && !bloqueado(aqui.x, aqui.z)) { Object.assign(S, aqui, { v: 0 }); S.y = piso(S.x, S.z).y; }
  const melhor = lerMelhor();
  $('jogo-ajuda').innerHTML = t('W/S ou ↑/↓ pedala e freia · A/D ou ←/→ vira · espaço pula · arrastar olha em volta · B campainha · V câmera · Esc sai (o botão retoma) · cuidado com bondes e carros',
    'W/S or ↑/↓ pedal and brake · A/D or ←/→ steer · space jumps · drag to look around · B bell · V camera · Esc exits (the button resumes) · mind trams and cars',
    'W/S oder ↑/↓ treten und bremsen · A/D oder ←/→ lenken · Leertaste springt · ziehen zum Umschauen · B Klingel · V Kamera · Esc beendet (der Knopf macht weiter) · Achtung vor Trams und Autos') +
    (melhor ? `<br>${t('melhor tempo', 'best time', 'Bestzeit')}: ${mmss(melhor)}` : '');
  if (aqui) mensagem(t('E-bike aqui', 'E-bike right here', 'E-Bike genau hier'), t(`siga a seta até ${ALVOS[S.alvo]?.n ?? 'a chegada'}`, `follow the arrow to ${ALVOS[S.alvo]?.n ?? 'the finish'}`, `folgen Sie dem Pfeil zu ${ALVOS[S.alvo]?.n ?? 'dem Ziel'}`), 2200);
  else if (retoma) mensagem(t('De volta à e-bike', 'Back on the e-bike', 'Zurück auf dem E-Bike'), `${S.alvo}/${ALVOS.length} · ${mmss(performance.now() - S.t0)}`, 1800);
  else mensagem(t('E-bike vermelha na Mittlere Brücke', 'Red e-bike on the Mittlere Brücke', 'Rotes E-Bike auf der Mittleren Brücke'),
    t(`Passe pelos ${ALVOS.length} lugares; siga a seta e a luz dourada.`, `Ride through all ${ALVOS.length} places; follow the arrow and the golden light.`, `Fahren Sie alle ${ALVOS.length} Orte an; folgen Sie dem Pfeil und dem goldenen Licht.`), 3800);
  tAnt = performance.now();
  raf = requestAnimationFrame(passo);
}

// largada: na Mittlere, do lado de Kleinbasel, virada para Grossbasel; relógio e lugares do zero
function largada() {
  // na calçada de montante (7 m do eixo, fora dos trilhos do bonde que corre pelo meio da ponte)
  const { A, B } = C.ponte, f = 0.62, L = Math.hypot(B[0] - A[0], B[1] - A[1]), nx = -(B[1] - A[1]) / L, nz = (B[0] - A[0]) / L;
  Object.assign(S, { x: A[0] + (B[0] - A[0]) * f + nx * 7, z: A[1] + (B[1] - A[1]) * f + nz * 7, rumo: Math.atan2(A[0] - B[0], A[1] - B[1]), v: 0, incl: 0, alvo: 0, fim: 0, caiu: 0, morto: 0, derrubados: 0, h: 0, vh: 0, nado: 0, pergunta: 0 });
  $('jogo-rio').hidden = true; if (boia) boia.visible = false;
  S.y = piso(S.x, S.z).y;
  S.t0 = performance.now();
  bici.rotation.set(0, 0, 0);
  farol.visible = true;
  proximoAlvo();
}
// batida ou Reno: a bici tomba, a tela avisa e, 1,8 s depois, a corrida recomeça da largada
function morrer(agora, motivo) {
  if (S.morto) return;
  S.morto = agora; S.tremor = 0.6;
  const txt = {
    bonde: t('Bateu num bonde!', 'Hit by a tram!', 'Von einem Tram erwischt!'),
    carro: t('Bateu num carro!', 'Hit by a car!', 'Von einem Auto erwischt!'),
    reno: t('Tchibum! Caiu no Reno', 'Splash! Into the Rhine', 'Platsch! In den Rhein'),
  }[motivo];
  mensagem(txt, t('de volta à largada…', 'back to the start…', 'zurück zum Start…'), 1700);
}

let pausa = null; // instante em que se saiu no meio da corrida (para retomar e descontar do relógio)
function parar() {
  if (!ativo) return;
  ativo = false;
  pausa = S.fim || S.morto ? null : performance.now();
  cancelAnimationFrame(raf);
  hud.hidden = true;
  document.body.classList.remove('jogando');
  bici.visible = farol.visible = false;
  if (boia) boia.visible = false;
  $('jogo-rio').hidden = true; S.pergunta = 0; OLHO.yaw = OLHO.pitch = 0; OLHO.arrasta = null;
  // a câmera fica por perto da bicicleta, em órbita
  C.porCamera({ alvo: [S.x, S.y + 1, S.z], dist: 60, az: S.rumo + Math.PI, polar: THREE.MathUtils.degToRad(62) });
  controls.enabled = true;
  controls.update();
  for (const k of Object.keys(tecla)) tecla[k] = false;
  ladrilhos.clear(); // ~3 MB cada: o duplo clique remonta o que precisar
}

// ---------- Reno: pegar a boia (Wickelfisch) e descer com a corrente, ou voltar para a margem ----------
let boia = null;
function criarBoia() {
  const g = new THREE.Group(), m = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 });
  const peixe = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.6, 4, 10).rotateX(Math.PI / 2), m(0xff7a1a)); peixe.position.set(0.32, 0.05, 0.1);
  const rabo = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.3, 10).rotateX(-Math.PI / 2), m(0xff7a1a)); rabo.position.set(0.32, 0.05, -0.42);
  const cabeca = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), m(0xe0b894)); cabeca.position.set(0, 0.1, 0.12);
  const touca = new THREE.Mesh(new THREE.SphereGeometry(0.128, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), m(0xb3161c)); touca.position.set(0, 0.11, 0.115);
  const ombro = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.4), m(0x1c2a46)); ombro.position.set(0, -0.04, -0.12);
  for (const o of [peixe, rabo, cabeca, touca, ombro]) { o.castShadow = true; g.add(o); }
  g.visible = false; return g;
}
function perguntarRio() {
  if (S.pergunta) return;
  S.pergunta = 1; S.v = 0;
  const q = $('jogo-rio');
  q.querySelector('[data-t="rio"]').textContent = t('Chegou ao Reno!', 'You reached the Rhine!', 'Am Rhein angekommen!');
  q.querySelector('[data-t="rio-sub"]').textContent = t('Pegar o Wickelfisch e descer com a corrente, ou voltar?', 'Grab a Wickelfisch and float downstream, or go back?', 'Wickelfisch nehmen und mit der Strömung schwimmen, oder zurück?');
  $('jogo-boia').textContent = t('🐟 descer de boia (F)', '🐟 float down (F)', '🐟 schwimmen (F)');
  $('jogo-volta').textContent = t('voltar (R)', 'go back (R)', 'zurück (R)');
  q.hidden = false;
}
function pegarBoia() {
  if (!S.pergunta) return;
  if (!boia) { boia = criarBoia(); C.cena.add(boia); }
  S.pergunta = 0; S.nado = 1; S.v = 0.6; $('jogo-rio').hidden = true; campainha();
  // alguns metros para dentro do rio: na beirada a máscara do rio ainda dava margem, a boia saía na hora e a pergunta
  // voltava, em laço. Procura em frente e, se não der, em volta, um ponto com água a 4 m para todos os lados
  const rio = (x, z) => window.vida?.ehAgua?.(x, z) ?? naAgua(x, z);
  const fundo = (x, z) => rio(x, z) && [[4, 0], [-4, 0], [0, 4], [0, -4]].every(([dx, dz]) => rio(x + dx, z + dz));
  achar: for (let d = 3; d <= 30; d += 1) for (let k = 0; k < 16; k++) {
    const a = S.rumo + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (TAU / 16), x = S.x + Math.sin(a) * d, z = S.z + Math.cos(a) * d;
    if (fundo(x, z)) { Object.assign(S, { x, z, rumo: a }); break achar; }
  }
  mensagem(t('Tchibum! De boia no Reno', 'Splash! Floating down the Rhine', 'Platsch! Im Rhein'), t('A/D nada para os lados · W nada mais rápido · na margem, volta para a bici', 'A/D swim sideways · W swim faster · at the bank you get back on the bike', 'A/D seitwärts · W schneller · am Ufer zurück aufs Velo'), 3200);
}
function voltarDoRio() {
  if (!S.pergunta) return;
  S.pergunta = 0; $('jogo-rio').hidden = true;
  Object.assign(S, { x: S.secoX, z: S.secoZ, rumo: S.secoRumo + Math.PI, v: 0 }); S.y = piso(S.x, S.z).y;
}
function sairDaAgua(x, z) {
  S.nado = 0; S.v = 0;
  // a bici espera na margem: o primeiro chão firme à frente
  Object.assign(S, { x, z }); S.y = piso(x, z).y;
  mensagem(t('De volta à margem', 'Back on the bank', 'Zurück am Ufer'), t('a e-bike estava esperando', 'the e-bike was waiting', 'das E-Bike hat gewartet'), 1800);
}
$('jogo-boia').addEventListener('click', pegarBoia);
$('jogo-volta').addEventListener('click', voltarDoRio);
// arrastar com o botão esquerdo: olhar em volta (a câmera gira em torno da bici; pedalando, volta ao centro)
const tela = document.getElementById('cena');
tela.addEventListener('pointerdown', (e) => { if (!ativo || e.button !== 0) return; OLHO.arrasta = [e.clientX, e.clientY]; tela.setPointerCapture?.(e.pointerId); });
tela.addEventListener('pointermove', (e) => {
  if (!ativo || !OLHO.arrasta) return;
  const dx = e.clientX - OLHO.arrasta[0], dy = e.clientY - OLHO.arrasta[1]; OLHO.arrasta = [e.clientX, e.clientY];
  OLHO.yaw -= dx * 0.006; OLHO.pitch = Math.max(-0.6, Math.min(0.5, OLHO.pitch - dy * 0.004));
});
for (const ev of ['pointerup', 'pointercancel']) tela.addEventListener(ev, () => { OLHO.arrasta = null; });

let vista = 0; // 0 = atrás, 1 = primeira pessoa
const camAlvo = new THREE.Vector3(), olhar = new THREE.Vector3(), olharS = new THREE.Vector3();
function passo(agora) {
  if (!ativo) return;
  raf = requestAnimationFrame(passo);
  let dt = Math.min(0.05, (agora - tAnt) / 1000); tAnt = agora;
  ladrilhosSobDemanda(agora);
  if (S.pergunta) dt = 0; // esperando a escolha no Reno: tudo parado
  // ---- física ----
  if (S.morto) { // tombada: só a queda e a espera até recomeçar
    S.v *= 1 - 4 * dt; S.incl += (1.45 - S.incl) * Math.min(1, dt * 5);
    if (agora - S.morto > 1800) largada();
  }
  const vmax = S.nado ? 2.2 : 12.5; // e-bike rápida (S-Pedelec): 45 km/h; de boia, a braçada ajuda um pouco a corrente
  if (S.morto) { /* sem pedal */ }
  else if (tecla.frente) S.v += (S.v < 0 ? 6 : 5.2 * (1 - (S.v / vmax) ** 2)) * dt; // o motor ajuda até perto do teto
  else if (tecla.tras) S.v = S.v > 0 ? Math.max(0, S.v - 9 * dt) : Math.max(-2.2, S.v - 2 * dt);
  else S.v *= 1 - 0.25 * dt;
  if (S.v > vmax) S.v -= (S.v - vmax) * 2 * dt;
  const giro = (tecla.esq ? 1 : 0) - (tecla.dir ? 1 : 0);
  const pega = Math.min(1, Math.abs(S.v) / 2.5);
  S.rumo += giro * dt * (1.9 - 0.8 * Math.min(1, Math.abs(S.v) / 12)) * pega * Math.sign(S.v || 1);
  if (!S.morto) S.incl += ((S.nado ? 0 : -giro * Math.min(1, S.v / 7) * 0.32) - S.incl) * Math.min(1, dt * 6);
  const fx = Math.sin(S.rumo), fz = Math.cos(S.rumo);
  const xAnt = S.x, zAnt = S.z; // para varrer o trajeto do quadro (a 45 km/h, ~0,8 m a 15 fps)
  let nx = S.x + fx * S.v * dt, nz = S.z + fz * S.v * dt;
  if (S.nado) { // a corrente do Reno leva (~1,5–2,5 m/s); a pessoa só nada um pouco para os lados
    const fl = window.vida?.fluxo?.(S.x, S.z) ?? { x: 0, z: 0 };
    const cr = 1.6 * (C.corrente?.() ?? 1); nx += fl.x * cr * dt; nz += fl.z * cr * dt; // correnteza do mês (agua.js)
    const rio = (x, z) => window.vida?.ehAgua?.(x, z) ?? naAgua(x, z); // a máscara do rio: por baixo das pontes também é água
    if (!rio(nx + fx * 1.2, nz + fz * 1.2) && !rio(nx, nz)) { sairDaAgua(nx, nz); nx = S.x; nz = S.z; }
  } else if (!naAgua(S.x, S.z)) { S.secoX = S.x; S.secoZ = S.z; S.secoRumo = S.rumo; } // último chão firme (para voltar do Reno)
  // pulo (espaço): 0,5 m; no ar a bici segue reta
  if (S.h > 0 || S.vh > 0) { S.vh -= 9.81 * dt; S.h = Math.max(0, S.h + S.vh * dt); if (S.h === 0) { S.vh = 0; S.tremor = Math.max(S.tremor, 0.12); } }
  const frente = 0.7 * Math.sign(S.v || 1);
  const livre = (x, z) => !bloqueado(x + fx * frente, z + fz * frente) && !bloqueado(x, z);
  if (livre(nx, nz)) { S.x = nx; S.z = nz; }
  else if (livre(nx, S.z)) { S.x = nx; S.v *= 1 - 1.5 * dt; }
  else if (livre(S.x, nz)) { S.z = nz; S.v *= 1 - 1.5 * dt; }
  else if (Math.abs(S.v) > 0.5) { if (Math.abs(S.v) > 3) { S.tremor = 0.35; campainha(); } S.v = -S.v * 0.2; }
  else S.v = 0;
  // Reno, bonde ou carro: fim da corrida (morrer() mostra o aviso; largada() vem 1,8 s depois)
  if (!S.morto && !S.nado && !S.pergunta && agora - S.t0 > 2000) { // 2 s de folga na largada
    if (naAgua(S.x, S.z) && !S.nado) perguntarRio();
    else { const v = window.vida?.bate(S.x + fx * 0.4, S.z + fz * 0.4, 0.45); if (v) morrer(agora, v); }
  }
  // pedestres: quem a bici pega cai no chão (e levanta 6 s depois); a bici perde metade da velocidade
  if (!S.morto && !S.nado && Math.abs(S.v) > 1.5) {
    let k = 0;
    const passos = Math.max(1, Math.ceil(Math.hypot(S.x - xAnt, S.z - zAnt) / 0.4));
    for (let p = 1; p <= passos; p++) {
      const px = xAnt + ((S.x - xAnt) * p) / passos + fx * 0.6, pz = zAnt + ((S.z - zAnt) * p) / passos + fz * 0.6;
      k += (window.vida?.atropela(px, pz, 0.75, fx, fz) || 0) + (C.fasnacht?.()?.derruba(px, pz, 0.75, fx, fz) || 0);
      C.locais?.derruba?.(px, pz, 0.75, fx, fz); // bicicletas estacionadas (locais.js): tombam, sem frear a e-bike
    }
    if (k) {
      S.v *= 0.5; S.tremor = 0.25; S.derrubados = (S.derrubados || 0) + k; campainha();
      mensagem(t('Opa! Derrubou alguém', 'Oops! Knocked someone over', 'Hoppla! Jemanden umgefahren'), t(`${S.derrubados} no chão nesta corrida`, `${S.derrubados} knocked down this race`, `${S.derrubados} umgefahren in diesem Rennen`), 1400);
    }
  }
  const p0 = piso(S.x, S.z), naRio = S.morto && S.caiu, yAlvo = S.nado ? C.nivelReno - 0.55 + Math.sin(agora / 900) * 0.025 : naRio ? C.nivelReno - 1.2 : p0.y;
  S.y += (yAlvo - S.y) * Math.min(1, dt * (naRio ? 2 : 14));
  const pf = piso(S.x + fx * 0.6, S.z + fz * 0.6).y, pt = piso(S.x - fx * 0.6, S.z - fz * 0.6).y;
  const arfagem = S.nado ? 0 : Math.atan2(pf - pt, 1.2); // na água o leito do rio embaixo não inclina nada
  // ---- desenho da bici ----
  S.fase += (S.v / bici.userData.R0) * dt;
  bici.position.set(S.x, S.y + S.h, S.z);
  bici.visible = !S.nado; if (boia) { boia.visible = !!S.nado; boia.position.set(S.x, C.nivelReno + 0.02, S.z); boia.rotation.y = S.rumo; }
  bici.rotation.set(0, 0, 0);
  bici.rotateY(S.rumo); bici.rotateX(-arfagem); bici.rotateZ(S.incl);
  for (const r of bici.userData.rodas) r.rotation.x = S.fase;
  const pedalada = tecla.frente || Math.abs(S.v) > 0.3 ? S.fase * 0.55 : bici.userData.pedivela.rotation.x;
  bici.userData.pedivela.rotation.x = pedalada;
  animarPernas(bici, pedalada);
  // ---- luzes: acendem sozinhas ao anoitecer (uNoite vai de 0 a 1 devagar) ----
  { const n = THREE.MathUtils.smoothstep(C.U.uNoite.value, 0.25, 0.6), L = bici.userData.luzes;
    L.farol.intensity = 26 * n; L.lanterna.intensity = 2.5 * n;
    L.lenteF.emissiveIntensity = 2.2 * n; L.lenteT.emissiveIntensity = (1.4 + 0.6 * (tecla.tras ? 1 : 0)) * n; } // freio: a lanterna brilha mais
  // ---- alvo ----
  const a = ALVOS[S.alvo];
  if (a) {
    farol.userData.anel.rotation.z += dt * 0.8;
    const d = Math.hypot(a.x - S.x, a.z - S.z);
    $('jogo-dist').textContent = `${Math.round(d)} m`;
    // seta: ângulo do alvo em relação ao rumo da câmera
    const ang = Math.atan2(a.x - S.x, a.z - S.z) - S.rumo;
    $('jogo-seta').style.transform = `rotate(${-ang}rad)`;
    if (d < RAIO_ALVO && !S.morto) {
      campainha();
      S.alvo++;
      if (S.alvo < ALVOS.length) { mensagem(a.n, t('próximo: ', 'next: ', 'nächstes: ') + ALVOS[S.alvo].n, 1800); proximoAlvo(); }
      else {
        S.fim = agora - S.t0;
        const melhor = lerMelhor(), recorde = !melhor || S.fim < melhor;
        if (recorde) gravarMelhor(S.fim);
        farol.visible = false;
        $('jogo-alvo').textContent = t('chegada', 'finish', 'Ziel'); $('jogo-dist').textContent = '✓'; $('jogo-seta').style.transform = 'scale(0)';
        mensagem(t(`Volta completa em ${mmss(S.fim)}`, `Lap done in ${mmss(S.fim)}`, `Runde in ${mmss(S.fim)}`),
          recorde ? t('novo recorde!', 'new best time!', 'neue Bestzeit!') : t(`melhor: ${mmss(melhor)}`, `best: ${mmss(melhor)}`, `Bestzeit: ${mmss(melhor)}`), 6000);
      }
    }
  }
  $('jogo-tempo').textContent = mmss(S.fim || agora - S.t0);
  $('jogo-kmh').textContent = Math.round(Math.abs(S.v) * 3.6);
  // ---- câmera ----
  // olhar em volta: quem pedala (ou nada) volta a olhar para a frente
  if (!OLHO.arrasta && (tecla.frente || tecla.tras || tecla.esq || tecla.dir || Math.abs(S.v) > 1)) { const k = Math.exp(-dt * 3); OLHO.yaw *= k; OLHO.pitch *= k; }
  const yH = S.y + S.h + (S.nado ? -1.1 : 0), ry = S.rumo + OLHO.yaw, gx = Math.sin(ry), gz = Math.cos(ry);
  if (vista === 1) {
    camera.position.set(S.x + fx * 0.15, yH + 1.62, S.z + fz * 0.15);
    olhar.set(S.x + gx * 10, yH + 1.3 + Math.tan(arfagem) * 10 + Math.tan(OLHO.pitch) * 10, S.z + gz * 10);
    camera.up.set(Math.cos(S.rumo) * S.incl * 0.4, 1, -Math.sin(S.rumo) * S.incl * 0.4).normalize();
    camera.lookAt(olhar);
    camera.up.set(0, 1, 0);
  } else {
    // atrás e acima; se um prédio ficar entre a bici e a câmera, ela chega mais perto
    let dist = 6.5;
    for (let k = 1; k <= 8; k++) { const s = (k / 8) * 6.5; if (bloqueado(S.x - gx * s, S.z - gz * s)) { dist = Math.max(1.8, s - 1); break; } }
    camAlvo.set(S.x - gx * dist, yH + 2.4 + (6.5 - dist) * 0.25 + OLHO.pitch * 5, S.z - gz * dist);
    // olhando de baixo (arrastar para baixo) a câmera ia para dentro do chão; cidade.js a empurrava de volta a 1,5 m depois
    // do lookAt, e as duas brigavam a cada quadro: presa e tremendo. O mesmo piso aqui, antes de mirar
    { const h = chao(camAlvo.x, camAlvo.z); camAlvo.y = Math.max(camAlvo.y, (Number.isFinite(h) ? Math.max(h, C.nivelReno) : C.nivelReno) + 1.55, piso(camAlvo.x, camAlvo.z).y + 1.55); }
    camera.position.lerp(camAlvo, 1 - Math.exp(-dt * (OLHO.arrasta ? 14 : S.nado ? 1.8 : 5))); // de boia, a câmera vem macia (a correnteza sacudia)
    olhar.set(S.x + gx * 3, yH + 1.2, S.z + gz * 3);
    olharS.lerp(olhar, 1 - Math.exp(-dt * (OLHO.arrasta ? 16 : S.nado ? 2.5 : 8)));
    camera.lookAt(olharS);
  }
  if (S.tremor > 0) { S.tremor -= dt; camera.position.x += (Math.random() - 0.5) * S.tremor * 0.4; camera.position.y += (Math.random() - 0.5) * S.tremor * 0.4; }
  controls.target.set(S.x, yH + 1, S.z); // para a cidade (LOD, gente perto da câmera) saber onde se está
}

addEventListener('keydown', (e) => {
  if (!ativo) return;
  if (e.key === 'Escape') { parar(); return; }
  const k = MAPA[e.code];
  if (k) { tecla[k] = true; e.preventDefault(); }
  if (e.code === 'KeyB' && !e.repeat) campainha();
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat && !S.nado && !S.pergunta && !S.morto && S.h === 0) { S.vh = Math.sqrt(2 * 9.81 * 0.5); } }
  if (S.pergunta && (e.code === 'KeyF' || e.code === 'Enter')) { e.preventDefault(); pegarBoia(); }
  if (S.pergunta && e.code === 'KeyR') { e.preventDefault(); voltarDoRio(); }
  if (e.code === 'KeyV' && !e.repeat) { vista = 1 - vista; if (vista === 0) olharS.copy(olhar); }
});
addEventListener('keyup', (e) => { const k = MAPA[e.code]; if (k) tecla[k] = false; });
addEventListener('blur', () => { for (const k of Object.keys(tecla)) tecla[k] = false; });
for (const b of hud.querySelectorAll('.toque button')) {
  const k = b.dataset.k;
  b.addEventListener('pointerdown', (e) => { tecla[k] = true; b.setPointerCapture(e.pointerId); e.preventDefault(); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => { tecla[k] = false; });
}
$('jogo-sair').addEventListener('click', parar);
$('jogo-abrir').addEventListener('click', iniciar);
// para a vista de rua (cidade.js): o ponto está fora de qualquer prédio, com folga de f metros? (monta a grade se preciso)
const livreRua = (x, z, f = 1.5) => { if (!ocup) montarGrade(); garantir(x, z); for (const [dx, dz] of [[0, 0], [f, 0], [-f, 0], [0, f], [0, -f]]) if (bloqueado(x + dx, z + dz)) return false; return true; };
// duplo clique no mapa durante a corrida: a bici salta para lá, virada no sentido do salto, e o relógio segue
function levar(x, z, rumoPedido = null) {
  garantir(x, z);
  if (!ativo || S.morto || bloqueado(x, z) || naAgua(x, z)) return false;
  const rumo = rumoPedido ?? (Math.hypot(x - S.x, z - S.z) > 1 ? Math.atan2(x - S.x, z - S.z) : S.rumo);
  Object.assign(S, { x, z, rumo, v: 0, h: 0, vh: 0, nado: 0, pergunta: 0 });
  S.y = piso(x, z).y; $('jogo-rio').hidden = true; if (boia) boia.visible = false;
  OLHO.yaw = OLHO.pitch = 0;
  return true;
}
window.jogo = { iniciar, parar, levar, gradeBloco, ativo: () => ativo, estado: () => ({ ...S }), S, tecla, bloqueado, piso, livreRua, noCantao, ladrilhos };
if (new URLSearchParams(location.search).get('jogo') === '1') iniciar();
