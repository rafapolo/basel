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
// o Reno desenhado fora do recorte (entorno.js): a água onde a e-bike pega a boia fora do recorte
const ENTORNO = await fetch('data/entorno.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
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
// a grade cobre o recorte inteiro (nx × passo): com (nx − 1) × passo ela parava 5 m antes das bordas leste e sul, e ali os
// prédios da cidade inicial (que não entram nos ladrilhos) não barravam a bici
const R = C.relevo, G = { x0: R.x0, z0: R.z0, nx: Math.round(R.nx * R.passo), nz: Math.round(R.ny * R.passo), ocup: null };
let ocup = null, hPonte = null;
const LADO = 1000, VAZIO = -32768, ladrilhos = new Map();
const [OE, ON] = C.origem;
const chaveDe = (x, z) => `${Math.floor((x + OE) / LADO)}-${Math.floor((ON - z) / LADO)}`;
const ladrilho = (x, z) => ladrilhos.get(chaveDe(x, z));
// para a altura: o ladrilho em montagem, assim que a altura dele sai (montando, abaixo), senão o pronto
const ladrilhoH = (x, z) => { const k = chaveDe(x, z), M = montando.get(k); return M?.T.h ? M.T : ladrilhos.get(k); };
// altura do chão: o relevo do recorte; fora dele, o relevo fino do ladrilho; sem ele, o chão de 30 m do cantão
function fina(x, z) {
  // os dois nós de cada lado no relevo do recorte (na última célula dele o bilinear misturava a altura com 0)
  if (C.dentro(x - 0.5, z - 0.5) && C.dentro(x + 0.5, z + 0.5)) return altura(x, z);
  const T = ladrilhoH(x, z);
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
function rasterizar(g, p, nt) { const R = rastIni(g, p, nt); if (!R) return; rastPasse(R, 0, 0, nt); rastPasse(R, 1, 0, nt); rastFim(R); rastBorda(R); }
// o mesmo em fatias de 4000 triângulos (a montagem dos ladrilhos em pedaços); o trabalho pesado fica em funções comuns (o V8
// otimiza mal laços dentro de geradores)
function* rasterizarG(g, p, nt) {
  const R = rastIni(g, p, nt); if (!R) return;
  for (let passe = 0; passe < 2; passe++) for (let t = 0; t < nt; t += 4000) { yield; rastPasse(R, passe, t, Math.min(nt, t + 4000)); }
  for (let l = 0; l < R.W * R.H; l += 250000) { yield; rastFim(R, l, Math.min(R.W * R.H, l + 250000)); }
  for (let l = 0; l < R.W * R.H; l += 250000) { yield; rastBorda(R, l, Math.min(R.W * R.H, l + 250000)); }
}
function rastIni(g, p, nt) {
  // só o retângulo dos triângulos que caem na grade (a grade inteira a cada bloco que chegava eram ~20 MB)
  let i0 = 1e9, i1 = -1e9, j0 = 1e9, j1 = -1e9;
  for (let k = 0; k < nt * 9; k += 3) { const i = Math.floor(p[k] - g.x0), j = Math.floor(p[k + 2] - g.z0); if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
  i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(g.nx - 1, i1 + 1); j1 = Math.min(g.nz - 1, j1 + 1);
  if (i0 > i1 || j0 > j1) return null;
  const W = i1 - i0 + 1, H = j1 - j0 + 1;
  // passagens (túneis sob prédios, o Messeplatz): por célula, a superfície horizontal mais baixa do prédio (piso, ou o teto
  // do vão) em decímetros; onde ela fica a mais de 2,4 m do chão e há outra por cima (o telhado), passa-se por baixo.
  // O sentido da normal não serve: no LOD2 muitos telhados vêm com os vértices na ordem trocada
  return { g, p, i0, i1, j0, j1, W, H, baixo: new Uint16Array(W * H).fill(65535), cima: new Uint8Array(W * H), vao: new Uint8Array(W * H) };
}
function rastPasse(R, passe, t0, t1) {
  const { g, p, i0, i1, j0, j1, W, baixo, cima } = R, oc = g.ocup, gx0 = g.x0, gz0 = g.z0, gnx = g.nx;
  for (let t = t0; t < t1; t++) {
    const o = t * 9, ax = p[o], ay = p[o + 1], az = p[o + 2], bx = p[o + 3], by = p[o + 4], bz = p[o + 5], cx = p[o + 6], cy = p[o + 7], cz = p[o + 8];
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (Math.abs(ny) < 0.35 * Math.hypot(nx, ny, nz)) continue; // só telhados, pisos e tetos: a projeção deles é a planta do prédio
    const d = ux * vz - vx * uz;
    if (Math.abs(d) < 1e-6) continue;
    const x0 = Math.floor(Math.min(ax, bx, cx) - gx0), x1 = Math.ceil(Math.max(ax, bx, cx) - gx0);
    const z0 = Math.floor(Math.min(az, bz, cz) - gz0), z1 = Math.ceil(Math.max(az, bz, cz) - gz0);
    for (let j = Math.max(j0, z0); j <= Math.min(j1, z1); j++) for (let i = Math.max(i0, x0); i <= Math.min(i1, x1); i++) {
      const px = gx0 + i + 0.5, pz = gz0 + j + 0.5;
      const u = ((bx - px) * (cz - pz) - (cx - px) * (bz - pz)) / d, v = ((cx - px) * (az - pz) - (ax - px) * (cz - pz)) / d;
      if (!(u >= -0.02 && v >= -0.02 && u + v <= 1.04)) continue;
      const l = (j - j0) * W + i - i0, h = Math.max(0, Math.min(65534, Math.round((ay * u + by * v + cy * (1 - u - v) + 200) * 10)));
      if (passe === 0) { oc[j * gnx + i] = 1; if (h < baixo[l]) baixo[l] = h; } else if (h > baixo[l] + 15) cima[l] = 1;
    }
  }
}
function rastFim(R, l0 = 0, l1 = R.W * R.H) {
  const { g, i0, j0, W, baixo, cima, vao } = R, oc = g.ocup;
  // ladrilho ainda sem o relevo fino (g.fino === false): o chão de 30 m erra metros, e o vão sairia falso; sem vãos até ele chegar
  if (g.fino !== false) for (let l = l0; l < l1; l++) {
    if (!cima[l]) continue;
    const i = i0 + (l % W), j = j0 + Math.floor(l / W);
    if (baixo[l] / 10 - 200 > chao(g.x0 + i + 0.5, g.z0 + j + 0.5) + 2.4) { oc[j * g.nx + i] = 0; vao[l] = 1; }
  }
}
// boca do vão: na beira do teto da passagem a parede até o telhado é vertical (a City Lounge da Messe: teto a 27 m, degrau
// até 32,6 m), e a célula só tem o teto, sem nada por cima; virava uma linha de 1 a 2 m que barrava a entrada. Célula alta
// sem nada por cima e a até 2 m de um vão de verdade também é vão
function rastBorda(R, l0 = 0, l1 = R.W * R.H) {
  const { g, i0, j0, W, H, baixo, cima, vao } = R, oc = g.ocup;
  if (g.fino === false) return;
  for (let l = l0; l < l1; l++) {
    if (cima[l] || vao[l] || baixo[l] === 65535) continue;
    const a = l % W, b = Math.floor(l / W); let perto = false;
    for (let db = -2; db <= 2 && !perto; db++) for (let da = -2; da <= 2; da++) { const aa = a + da, bb = b + db; if (aa >= 0 && bb >= 0 && aa < W && bb < H && vao[bb * W + aa]) { perto = true; break; } }
    if (!perto) continue;
    const i = i0 + a, j = j0 + b;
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
  for (const M of montando.values()) M.fila.push([pos, nt, caixas]); // em montagem: no fim dela
  for (const g of [G, ...ladrilhos.values()]) {
    // grade do recorte ainda em fatias: o bloco entra no fim dela, por cima da cidade (como quando ela era montada de uma vez)
    if (g === G && !ocup) { if (montandoG) filaG.push([pos, nt, caixas]); continue; }
    if (!g.ocup || x1 < g.x0 || z1 < g.z0 || x0 > g.x0 + g.nx || z0 > g.z0 + g.nz) continue;
    for (const cx of caixas) pintaPoligono(g, cx, 0);
    rasterizar(g, pos, nt);
  }
}
// ---------- objetos da rua que barram: os de centro.js no recorte e o mobiliário e os carros parados do cantão ----------
// pinta a célula de (x, z) na grade g (G ou um ladrilho)
const pinta = (g, x, z) => { const i = Math.floor(x - g.x0), j = Math.floor(z - g.z0); if (i >= 0 && j >= 0 && i < g.nx && j < g.nz) g.ocup[j * g.nx + i] = 1; };
// retângulo [lx0, lx1] × [lz0, lz1] no sistema do objeto (girado de a em torno do y, como o three: x' = x cos a + z sin a)
function pintaRet(g, x, z, a, lx0, lx1, lz0, lz1) {
  const c = Math.cos(a), s = Math.sin(a);
  for (let lx = lx0; lx <= lx1 + 1e-6; lx += Math.min(0.4, lx1 - lx0 || 1)) for (let lz = lz0; lz <= lz1 + 1e-6; lz += Math.min(0.4, lz1 - lz0 || 1))
    pinta(g, x + lx * c + lz * s, z - lx * s + lz * c);
}
function pintaLinha(g, ax, az, bx, bz) { const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 0.4)); for (let k = 0; k <= n; k++) pinta(g, ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n); }
// centro.js (window.centroObst): abrigos de bonde (fundo e laterais de vidro; a frente aberta para o trilho), motos e scooters,
// canteiros redondos e o guarda-corpo do cais da Schifflände
function pintaCentro(g) {
  const O = window.centroObst; if (!O) return;
  for (const [x, z, a, comp] of O.abrigos ?? []) {
    const m = (4 * comp) / 8;
    pintaRet(g, x, z, a, -m, m, -0.82, -0.82); pintaRet(g, x, z, a, -m, -m, -0.82, 0.55); pintaRet(g, x, z, a, m, m, -0.82, 0.55);
  }
  for (const [x, z, a] of O.motos ?? []) pintaRet(g, x, z, a, -0.35, 0.35, -1, 1);
  for (const [x, z, r] of O.canteiros ?? []) { const R2 = 1.04 * r; for (let dz = -R2; dz <= R2; dz += 0.4) for (let dx = -R2; dx <= R2; dx += 0.4) if (dx * dx + dz * dz <= R2 * R2) pinta(g, x + dx, z + dz); }
  for (const [ax, az, bx, bz] of O.guarda ?? []) pintaLinha(g, ax, az, bx, bz);
}
// mobiliário desenhado na cena (2026-12-15, pedido: "postes são obstáculos, seja realista"): postes do bonde (chao.js) e de
// luz, bancos, lixeiras, frades, fontes, colunas de cartaz, relógios, mesas de café e pilares de bicicletário (detalhes.js),
// lidos das instâncias de cada malha (posição e giro), e os troncos das árvores (arvores.js). Meia largura e meio
// comprimento de cada um, no sistema do objeto; [0, 0] é uma célula só (um poste)
const MOBILIA = {
  postes: [0, 0], lixeiras: [0, 0], frades: [0, 0], relogios: [0, 0], correio: [0, 0], 'bandeiras-mastros': [0, 0], 'bicicletario-pilares': [0, 0],
  bancos: [0.85, 0.22], 'colunas-cartaz': [0.55, 0.55], fontanarios: [1.25, 1.25], mesas: [0.45, 0.45],
};
const mobFora = new Set(); // células do mobiliário além da grade do recorte (postes do bonde no cantão): os ladrilhos não os têm
const chaveMob = (x, z) => (Math.floor(x) + 60000) * 120000 + Math.floor(z) + 60000;
function pintaMobilia(g) {
  const p1 = (x, z) => { if (cel(x, z) >= 0) pinta(g, x, z); else mobFora.add(chaveMob(x, z)); };
  C.cena.traverse((o) => {
    const tam = o.isInstancedMesh && MOBILIA[o.name]; if (!tam) return;
    const e = o.instanceMatrix.array;
    for (let i = 0; i < o.count; i++) {
      const b = i * 16; if (!e[b] && !e[b + 8] && !e[b + 10]) continue; // instância apagada (escala zero)
      const x = e[b + 12], z = e[b + 14];
      if (!tam[0]) p1(x, z); else pintaRet(g, x, z, Math.atan2(e[b + 8], e[b]), -tam[0], tam[0], -tam[1], tam[1]);
    }
  });
  for (const [x, z] of C.arvores?.posicoes?.() ?? []) p1(x, z);
}
// vidacantao.js (Q.obst do quadrado, em dm): carros parados (4,3 × 1,9 m), bancos, abrigos (fundo e laterais) e, numa
// célula, postes, lixeiras, semáforos e paradas. Bater neles não acaba a corrida, como nos carros parados do centro
const TAM_OB = { p: 4, b: 4, l: 3, s: 4, pa: 5, ab: 4, c: 5 };
function pintaCantao(T) {
  const O = window.cantaoVida?.quads.get(T.k)?.obst; if (!O) return;
  for (const [tipo, d] of Object.entries(O)) {
    const t = TAM_OB[tipo]; if (!d?.length) continue;
    for (let o = 0; o < d.length; o += t) {
      const x = d[o] / 10, z = d[o + 2] / 10, a = t > 3 ? d[o + 3] / 100 : 0;
      if (tipo === 'c') pintaRet(T, x, z, a, -0.95, 0.95, -2.15, 2.15);
      else if (tipo === 'b') pintaRet(T, x, z, a, -0.85, 0.85, -0.22, 0.22);
      else if (tipo === 'ab') { pintaRet(T, x, z, a, -2, 2, -0.75, -0.75); pintaRet(T, x, z, a, -2, -2, -0.75, 0.55); pintaRet(T, x, z, a, 2, 2, -0.75, 0.55); }
      else pinta(T, x, z);
    }
  }
}
// o quadrado da vida do cantão chegou depois do ladrilho (vidacantao.js chama)
function obstaculosCantao(k) { const T = ladrilhos.get(k); if (T) pintaCantao(T); }

// contorno do cantão (fronteira.json): por linha de células, os pares de cruzamentos com o anel delimitam o que fica dentro
const ANEIS = (C.fronteira?.cantao ?? []).map((l) => { const a = []; for (let i = 0; i < l.length; i += 3) a.push(l[i], l[i + 1]); return a; });
const noCantao = (x, z) => { let d = false; for (const a of ANEIS) for (let i = 0, k = a.length - 2; i < a.length; k = i, i += 2) if ((a[i + 1] > z) !== (a[k + 1] > z) && x < ((a[k] - a[i]) * (z - a[i + 1])) / (a[k + 1] - a[i + 1]) + a[i]) d = !d; return d; };
function mascaraFronteira(T) {
  if (!ANEIS.length) return;
  // só as arestas do anel que cruzam a faixa de z do ladrilho (cada linha percorria o contorno inteiro)
  const E = [];
  for (const a of ANEIS) for (let i = 0, k = a.length - 2; i < a.length; k = i, i += 2) {
    const za = a[i + 1], zb = a[k + 1]; if (Math.max(za, zb) < T.z0 || Math.min(za, zb) > T.z0 + LADO) continue;
    E.push(a[i], za, a[k], zb);
  }
  const xs = [];
  for (let j = 0; j < LADO; j++) {
    const pz = T.z0 + j + 0.5; xs.length = 0;
    for (let e = 0; e < E.length; e += 4) {
      const za = E[e + 1], zb = E[e + 3]; if ((za > pz) === (zb > pz)) continue;
      xs.push(E[e] + ((E[e + 2] - E[e]) * (pz - za)) / (zb - za));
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
// altura em nós de 1 m tirada da malha do quadrado de relevo fino (cidade.js, carregarQuadrado), como em chao.js. Gerador:
// devolve a vez (yield) a cada pedaço, para a montagem do ladrilho correr em fatias de poucos ms entre os quadros
function* alturaDoQuadrado(T, m) {
  const n = LADO + 1, h = new Int16Array(n * n).fill(VAZIO), pos = m.geometry.attributes.position.array, idx = m.geometry.index.array;
  for (let t = 0; t < idx.length; t += 6000) { yield; altTris(T, h, pos, idx, t, Math.min(idx.length, t + 6000)); }
  yield;
  yield* preencheVazios(h);
  return h;
}
function altTris(T, h, pos, idx, t0, t1) {
  const n = LADO + 1;
  for (let t = t0; t < t1; t += 3) {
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
}
function* preencheVazios(h) {
  // na borda do recorte o script tira os triângulos com centro dentro dele, e sobra uma fresta de até ~10 m sem nó entre as
  // duas malhas (lá o chão de 30 m errava 4 m e a bici dava um degrau): os nós vazios herdam a média dos vizinhos, 12 passadas.
  // Só a lista dos vazios é percorrida (eram 12 varreduras e cópias do milhão de nós inteiro); o resultado é o mesmo: cada
  // passada lê os valores da anterior e grava tudo de uma vez no fim
  let vaz = listaVazios(h);
  for (let passe = 0; passe < 12 && vaz?.length; passe++) { yield; vaz = passeVazios(h, vaz); }
}
function listaVazios(h) { const v = []; for (let q = 0; q < h.length; q++) if (h[q] === VAZIO) v.push(q); return v; }
// uma passada: os vazios com vizinho cheio recebem a média; devolve os que sobraram (null se nada mudou)
function passeVazios(h, vaz) {
  const n = LADO + 1, novo = [], val = [], resta = [];
  for (const q of vaz) {
    const i = q % n, j = (q - i) / n;
    let s = 0, c = 0;
    if (i > 0 && h[q - 1] !== VAZIO) { s += h[q - 1]; c++; } if (i < LADO && h[q + 1] !== VAZIO) { s += h[q + 1]; c++; }
    if (j > 0 && h[q - n] !== VAZIO) { s += h[q - n]; c++; } if (j < LADO && h[q + n] !== VAZIO) { s += h[q + n]; c++; }
    if (c) { novo.push(q); val.push(Math.round(s / c)); } else resta.push(q);
  }
  if (!novo.length) return null;
  for (let k = 0; k < novo.length; k++) h[novo[k]] = val[k];
  return resta;
}
// triângulos da cidade inicial que passam da grade do recorte (prédios da borda sul vão até ~55 m além dela): entram nos
// ladrilhos que tocam, senão o pedaço de fora não barrava
// (a varredura do 1,1 milhão de triângulos vai em fatias junto com a grade, nas folgas; senão, inteira no primeiro ladrilho)
let trisFora = null;
function trisForaDaGrade() { if (!trisFora) { const it = trisForaG(); while (!it.next().done); } return trisFora; }
function* trisForaG() {
  if (trisFora) return;
  const p = C.posicoes, n = C.nTris, sel = [];
  for (let t = 0; t < n; t += 100000) { yield; trisForaFaixa(p, t, Math.min(n, t + 100000), sel); }
  const tf = new Float32Array(sel.length * 9);
  sel.forEach((t, i) => tf.set(p.subarray(t * 9, t * 9 + 9), i * 9));
  trisFora = tf;
}
function trisForaFaixa(p, t0, t1, sel) {
  const x1 = G.x0 + G.nx, z1 = G.z0 + G.nz;
  for (let t = t0; t < t1; t++) for (let k = 0; k < 3; k++) {
    const x = p[t * 9 + k * 3], z = p[t * 9 + k * 3 + 2];
    if (x < G.x0 || z < G.z0 || x >= x1 || z >= z1) { sel.push(t); break; }
  }
}
// monta (ou remonta, quando o relevo fino chega) o ladrilho de chave k, em fatias (gerador). O ladrilho só entra em
// `ladrilhos` (e só passa a valer para bloqueado()) pronto; enquanto isso, se for remontagem, vale o antigo. A altura já
// vale para chao() (nos vãos e nas caixas) assim que sai, por `montando`
const montando = new Map(); // k → { T, it (gerador), fila (blocos que chegaram no meio) }
function* construirLadrilho(T) {
  const k = T.k, q = C.quadrados?.get(k);
  if (q) { T.h = yield* alturaDoQuadrado(T, q); T.fino = true; }
  yield;
  mascaraFronteira(T);
  yield;
  // água abaixo do nível do Reno (o Reno a montante, até a barragem de Birsfelden, e a jusante, em Kleinhüningen): fora do
  // recorte ela não barra, vira T.agua, e a bici que chega nela pergunta pela boia como no recorte. O Wiese e o Reno acima
  // da barragem ficam acima desse nível
  // O Reno a montante fica acima desse nível no relevo fino (o espelho d'água do swissALTI3D): ali vale o Reno desenhado na
  // cena fora do recorte (entorno.json, o mesmo de entorno.js)
  T.agua = new Uint8Array(LADO * LADO);
  if (T.fino) for (let j = 0; j < LADO; j += 100) { yield; aguaBaixa(T, j, j + 100); }
  yield; aguaDoEntorno(T);
  // prédios: os blocos com malha fina já chegados entram pelos triângulos (com os vãos); os outros, pela caixa
  { const tf = trisForaDaGrade(); if (tf.length) yield* rasterizarG(T, tf, tf.length / 9); }
  const lotes = C.lotes?.() ?? new Map(), cx0 = T.x0 + LADO / 2, cz0 = T.z0 + LADO / 2;
  for (const [kb, caixas] of C.caixasDoBloco ?? []) {
    const L = lotes.get(kb);
    if (!L) { for (const cx of caixas) pintaPoligono(T, cx, 1); continue; }
    const g = L.m.geometry, s = g.boundingSphere;
    if (Math.abs(s.center.x - cx0) > LADO / 2 + s.radius || Math.abs(s.center.z - cz0) > LADO / 2 + s.radius) continue;
    yield;
    yield* rasterizarG(T, g.attributes.position.array, g.attributes.position.count / 3);
  }
  yield;
  pintaCantao(T);
  // a água que caiu sob um prédio, fora do cantão ou sob um carro não é rio
  if (T.agua) for (let l = 0; l < LADO * LADO; l++) if (T.ocup[l]) T.agua[l] = 0;
  pontesNoLadrilho(T);
  return T;
}
function aguaBaixa(T, j0, j1) {
  const h = T.h, n = LADO + 1, lim = (C.nivelReno - 0.25) * 400; // soma dos 4 nós em cm
  for (let j = j0; j < j1; j++) for (let i = 0; i < LADO; i++) {
    const a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
    if (a === VAZIO || b === VAZIO || c === VAZIO || d === VAZIO || a + b + c + d >= lim) continue;
    if (!C.dentro(T.x0 + i + 0.5, T.z0 + j + 0.5)) T.agua[j * LADO + i] = 1;
  }
}
function aguaDoEntorno(T) {
  const A = ENTORNO?.agua; if (!A) return;
  for (let t = 0; t < A.length; t += 6) {
    const ax = A[t], az = A[t + 1], bx = A[t + 2], bz = A[t + 3], cx = A[t + 4], cz = A[t + 5];
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - T.x0)), x1 = Math.min(LADO - 1, Math.ceil(Math.max(ax, bx, cx) - T.x0));
    const z0 = Math.max(0, Math.floor(Math.min(az, bz, cz) - T.z0)), z1 = Math.min(LADO - 1, Math.ceil(Math.max(az, bz, cz) - T.z0));
    if (x0 > x1 || z0 > z1) continue;
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-9) continue;
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const px = T.x0 + i + 0.5, pz = T.z0 + j + 0.5;
      const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d, l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d;
      if (l1 >= 0 && l2 >= 0 && l1 + l2 <= 1 && !C.dentro(px, pz)) T.agua[j * LADO + i] = 1;
    }
  }
}
function iniciarLadrilho(k) {
  const [E, N] = k.split('-').map(Number);
  const T = { k, x0: E * LADO - OE, z0: ON - (N + 1) * LADO, nx: LADO, nz: LADO, ocup: new Uint8Array(LADO * LADO), h: null, fino: false, agua: null };
  const M = { T, it: construirLadrilho(T), fila: [] };
  montando.set(k, M);
  return M;
}
// um passo da montagem; no fim, os blocos que chegaram no meio e a troca pelo antigo
function avancarLadrilho(M) {
  if (!M.it.next().done) return false;
  for (const [pos, nt, caixas] of M.fila) { for (const cx of caixas) pintaPoligono(M.T, cx, 0); rasterizar(M.T, pos, nt); }
  montando.delete(M.T.k); ladrilhos.set(M.T.k, M.T);
  return true;
}
// inteiro, agora (garantir: o ladrilho sob a bici, duplo clique, retomada)
function montarLadrilho(k) { const M = montando.get(k) ?? iniciarLadrilho(k); while (!avancarLadrilho(M)); return M.T; }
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
// perto da bici: escolhe o que montar a 250 m (um por vez), remonta quando o relevo fino chega e solta o que ficou longe; a
// montagem anda a cada quadro, até ORCAMENTO ms (ela levava 35–80 ms de uma vez, um engasgo a cada ladrilho)
let tLad = 0;
const ORCAMENTO = 4;
const medeLad = { fatiaMax: 0, fatias: 0, ms: 0 }; // para medir (window.jogo.medeLad)
const EM_VOLTA = [[0, 0], [250, 0], [-250, 0], [0, 250], [0, -250], [250, 250], [-250, 250], [250, -250], [-250, -250]], SO_AQUI = [[0, 0]];
function ladrilhosSobDemanda(agora, cx = S.x, cz = S.z, perto = EM_VOLTA, orcamento = ORCAMENTO) {
  if (montando.size) {
    const t0 = performance.now();
    for (const M of montando.values()) { while (!avancarLadrilho(M) && performance.now() - t0 < orcamento); break; }
    const d = performance.now() - t0; medeLad.fatias++; medeLad.ms += d; if (d > medeLad.fatiaMax) medeLad.fatiaMax = d;
  }
  if (agora - tLad < 400) return;
  tLad = agora;
  for (const [k, T] of ladrilhos) if (Math.hypot(T.x0 + LADO / 2 - cx, T.z0 + LADO / 2 - cz) > 1600) ladrilhos.delete(k);
  for (const [k, M] of montando) if (Math.hypot(M.T.x0 + LADO / 2 - cx, M.T.z0 + LADO / 2 - cz) > 1600) montando.delete(k);
  if (montando.size) return;
  for (const T of ladrilhos.values()) if (!T.fino && C.quadrados?.has(T.k)) { iniciarLadrilho(T.k); return; }
  for (const [dx, dz] of perto) {
    const x = cx + dx, z = cz + dz;
    if (cel(x, z) >= 0) continue;
    const k = chaveDe(x, z); if (!ladrilhos.has(k)) { iniciarLadrilho(k); return; }
  }
}
// a grade do recorte, em fatias (gerador): inteira de uma vez eram ~0,45 s presos no primeiro duplo clique. Ela vai sendo
// montada nas folgas depois da abertura (gradeNasFolgas, abaixo); se o jogo ou o duplo clique chegam antes, o resto sai na
// hora. ocup e hPonte só passam a valer prontos (bloqueado e piso dependem deles inteiros)
let montandoG = null; const filaG = []; // filaG: blocos que chegaram durante a montagem
function* construirGrade() {
  // hp: altura das pontes só nas células delas (um Map; a grade inteira em Float32 eram 35 MB, agora montada para todo visitante)
  const oc = G.ocup = new Uint8Array(G.nx * G.nz), hp = new Map();
  yield* rasterizarG(G, C.posicoes, C.nTris);
  // prédios ainda sem malha fina (cidade.js, blocos): a planta da caixa barra inteira, menos a que flutua (passarela sobre a
  // rua); os blocos que já chegaram com malha fina entram pelos triângulos (um bloco que chega no meio entra por gradeBloco,
  // que já vê G.ocup)
  const lotes = C.lotes?.() ?? new Map();
  for (const [kb, caixas] of C.caixasDoBloco ?? []) {
    const L = lotes.get(kb);
    yield;
    if (L) { const a = L.m.geometry.attributes.position; yield* rasterizarG(G, a.array, a.count / 3); } else for (const cx of caixas) pintaPoligono(G, cx, 1);
  }
  yield;
  // carros estacionados (vida.js): barram como parede (4,3 x 1,9 m); bater num deles não acaba a corrida
  for (const [x, z, ux, uz] of window.vida?.estacionados ?? []) {
    for (let a = -2.15; a <= 2.15; a += 0.5) for (let b = -0.95; b <= 0.95; b += 0.5) {
      const q = cel(x + ux * a - uz * b, z + uz * a + ux * b); if (q >= 0) oc[q] = 1;
    }
  }
  pintaCentro(G);
  yield;
  // pontes: cada faixa do OSM com ponte vira uma tira de altura (reta entre as cabeceiras, como em cidade.js)
  for (const l of C.ruas.linhas) {
    if (!l.ponte || l.c.length < 4) continue;
    yield;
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
          const h0 = hp.get(q); hp.set(q, h0 === undefined ? h : Math.max(h0, h));
          oc[q] = 0; // o tabuleiro passa por cima de qualquer coisa
        }
      }
      s += L;
    }
  }
  pintaMobilia(G); // depois das pontes: os postes da catenária no tabuleiro também barram
  for (const [pos, nt, caixas] of filaG) { for (const cx of caixas) pintaPoligono(G, cx, 0); rasterizar(G, pos, nt); }
  filaG.length = 0;
  ocup = oc; hPonte = hp; FOLGAS.grade = performance.now();
  yield* trisForaG(); // para os ladrilhos do cantão
}
function montarGrade() { montandoG ??= construirGrade(); while (!ocup && !montandoG.next().done); } // sem a varredura do fim
let gradeFeita = false;
// nas folgas do navegador, depois da abertura: fatias de até 6 ms. Começa depois que as caixas dos prédios do cantão chegam
// (window.cantao, cidade.js): duas delas cruzam a grade do recorte e só são pintadas no laço das caixas (ou 20 s depois
// da abertura, se o cantão não vier)
const ocioso = (f, ms = 500) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: ms }) : setTimeout(() => f({ timeRemaining: () => 6 }), 50));
function gradeNasFolgas() {
  const t00 = performance.now();
  const fatia = (prazo) => {
    if (gradeFeita) return;
    if (!montandoG && !window.cantao && performance.now() - t00 < 20000) { setTimeout(() => ocioso(fatia), 300); return; }
    montandoG ??= construirGrade();
    const t0 = performance.now(), lim = Math.min(6, Math.max(2, prazo.timeRemaining()));
    while (performance.now() - t0 < lim) if (montandoG.next().done) { gradeFeita = true; return; }
    ocioso(fatia);
  };
  ocioso(fatia);
}
const cel = (x, z) => { const i = Math.floor(x - G.x0), j = Math.floor(z - G.z0); return i < 0 || j < 0 || i >= G.nx || j >= G.nz ? -1 : j * G.nx + i; };
// fora do recorte, o ladrilho de 1 km; sem ele (ainda não montado), barra
const bloqueado = (x, z) => {
  const q = cel(x, z); if (q >= 0) return ocup[q] === 1;
  const T = ladrilho(x, z); if (!T) return true;
  if (mobFora.size && mobFora.has(chaveMob(x, z))) return true;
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
  const q = cel(x, z), h = q >= 0 ? hPonte.get(q) ?? NaN : NaN;
  if (!Number.isNaN(h)) return { y: h, ponte: true };
  if (q < 0) { const T = ladrilho(x, z); if (T?.hp) { const y = sobreTabuleiro(T, Math.floor(z - T.z0) * LADO + Math.floor(x - T.x0), x, z); if (y != null) return { y, ponte: true }; } }
  return { y: chao(x, z), ponte: false };
}
// água: no recorte, pelo relevo; fora dele, a do ladrilho (T.agua: o Reno a montante e a jusante, dentro de Basel-Stadt)
const aguaFora = (x, z) => { const T = ladrilho(x, z); return !!T?.agua && T.agua[Math.floor(z - T.z0) * LADO + Math.floor(x - T.x0)] === 1; };
const naAgua = (x, z) => { if (cel(x, z) < 0) return aguaFora(x, z) && !piso(x, z).ponte; const p = piso(x, z); return !p.ponte && p.y < C.nivelReno - 0.25; };
// espelho d'água: o do Reno; fora do recorte, a montante, o relevo fino guarda o espelho do swissALTI3D, mais alto
const nivelAgua = (x, z) => (cel(x, z) < 0 ? Math.max(C.nivelReno, chao(x, z)) : C.nivelReno);
// de boia: a máscara do rio de vida.js no recorte (por baixo das pontes também é água); fora, a do ladrilho
const rioEm = (x, z) => (cel(x, z) < 0 ? aguaFora(x, z) : window.vida?.ehAgua?.(x, z) ?? naAgua(x, z));
// corrente fora do recorte (vida.js só a tem nele): o eixo da água num raio de 40 m (amostras a 4 m), virado para jusante
// (FLUXO de agua.js: noroeste); guardada por célula de 16 m
const fluxoFora = new Map();
function correnteFora(x, z) {
  const ch = `${Math.floor(x / 16)},${Math.floor(z / 16)}`; let f = fluxoFora.get(ch);
  if (f) return f;
  let n = 0, mx = 0, mz = 0, sxx = 0, szz = 0, sxz = 0;
  for (let dz = -40; dz <= 40; dz += 4) for (let dx = -40; dx <= 40; dx += 4) {
    if (dx * dx + dz * dz > 1600 || !aguaFora(x + dx, z + dz)) continue;
    n++; mx += dx; mz += dz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz;
  }
  if (n < 6) f = { x: -0.62, z: -0.78 };
  else {
    mx /= n; mz /= n; const a = sxx / n - mx * mx, b = sxz / n - mx * mz, c = szz / n - mz * mz;
    const ang = 0.5 * Math.atan2(2 * b, a - c); let ux = Math.cos(ang), uz = Math.sin(ang);
    if (ux * -0.62 + uz * -0.78 < 0) { ux = -ux; uz = -uz; }
    f = { x: ux, z: uz };
  }
  if (fluxoFora.size > 4000) fluxoFora.clear();
  fluxoFora.set(ch, f); return f;
}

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
  // As luzes moram na cena desde a abertura (cidade.js, C.luzesBici), fora do grupo: dentro dele, esconder a bici (fora do
  // jogo, de boia no Reno) tirava as luzes da conta, e o three recompilava todo material iluminado da cidade (~70 programas,
  // segundos antes de a bici aparecer no primeiro duplo clique). Aqui ficam só âncoras, e a luz segue a âncora (luzesBici)
  const LB = C.luzesBici, farol = LB?.farol ?? new THREE.SpotLight(0xfff1d0, 0, 38, 0.42, 0.55, 1.4), lanterna = LB?.lanterna ?? new THREE.PointLight(0xff2010, 0, 5, 2);
  const aF = LB ? new THREE.Object3D() : farol, aT = LB ? new THREE.Object3D() : farol.target, aL = LB ? new THREE.Object3D() : lanterna;
  aF.position.set(0, 0.95, 0.5); aT.position.set(0, -0.6, 7); // farol baixo: ilumina o chão à frente, não a parede
  aL.position.set(0, 0.72, -0.78);
  g.add(farolM, rack, lanternaM, aF, aT, aL);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { rodas, pedivela, pernas, R0, pedal, selim, luzes: { farol, lanterna, lenteF, lenteT, ancoras: LB ? [aF, aT, aL] : null } };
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

// a linha de ajuda do rodapé (refeita quando a língua muda)
function ajuda() {
  const melhor = lerMelhor();
  $('jogo-ajuda').innerHTML = t('W/S ou ↑/↓ pedala e freia · A/D ou ←/→ vira · espaço pula · arrastar olha em volta · B campainha · V câmera · Esc sai (o botão retoma) · cuidado com bondes e carros',
    'W/S or ↑/↓ pedal and brake · A/D or ←/→ steer · space jumps · drag to look around · B bell · V camera · Esc exits (the button resumes) · mind trams and cars',
    'W/S oder ↑/↓ treten und bremsen · A/D oder ←/→ lenken · Leertaste springt · ziehen zum Umschauen · B Klingel · V Kamera · Esc beendet (der Knopf macht weiter) · Achtung vor Trams und Autos') +
    (melhor ? `<br>${t('melhor tempo', 'best time', 'Bestzeit')}: ${mmss(melhor)}` : '');
}
addEventListener('lingua', () => {
  if (!ativo) return;
  ajuda();
  if (S.alvo >= ALVOS.length) $('jogo-alvo').textContent = t('chegada', 'finish', 'Ziel');
  if (!$('jogo-rio').hidden) { S.pergunta = 0; perguntarRio(); }
});
// demo (fim do tour, tour.js): a corrida começa da largada mesmo com o tour ativo; o tour pedala por um tempo (tecla) e
// depois entrega o controle (suaVez)
function iniciar(opcoes = {}) {
  const demo = opcoes.demo === true;
  if (ativo || (!demo && window.tour?.ativo())) return;
  if (demo) pausa = null;
  S.demo = demo ? 1 : 0; // na demo do tour não há batida nem pergunta do Reno (a bici seguiria parada até o fim)
  if (!ocup) montarGrade();
  criarBiciSeFalta();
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
  ajuda();
  if (demo) { /* as legendas do tour explicam */ }
  else if (retoma) mensagem(t('De volta à e-bike', 'Back on the e-bike', 'Zurück auf dem E-Bike'), `${S.alvo}/${ALVOS.length} · ${mmss(performance.now() - S.t0)}`, 1800);
  else mensagem(t('E-bike vermelha na Mittlere Brücke', 'Red e-bike on the Mittlere Brücke', 'Rotes E-Bike auf der Mittleren Brücke'),
    t(`Passe pelos ${ALVOS.length} lugares; siga a seta e a luz dourada.`, `Ride through all ${ALVOS.length} places; follow the arrow and the golden light.`, `Fahren Sie alle ${ALVOS.length} Orte an; folgen Sie dem Pfeil und dem goldenen Licht.`), 3800);
  saltoCamera(S.x, S.y, S.z);
  tAnt = performance.now();
  raf = requestAnimationFrame(passo);
}

// largada: na Mittlere, do lado de Kleinbasel, virada para Grossbasel; relógio e lugares do zero
function largada() {
  // na calçada de montante (7 m do eixo, fora dos trilhos do bonde que corre pelo meio da ponte)
  // na demo do tour (S.demo), perto da cabeceira de Grossbasel e rumo a Kleinbasel: ela freia no meio da ponte virada rio
  // acima, com as torres da Roche ao fundo sobre os telhados de Kleinbasel (f = 0,14: nem poste nem a capela na frente)
  const { A, B } = C.ponte, f = S.demo ? 0.14 : 0.62, L = Math.hypot(B[0] - A[0], B[1] - A[1]), nx = -(B[1] - A[1]) / L, nz = (B[0] - A[0]) / L;
  Object.assign(S, { x: A[0] + (B[0] - A[0]) * f + nx * 7, z: A[1] + (B[1] - A[1]) * f + nz * 7, rumo: S.demo ? Math.atan2(B[0] - A[0], B[1] - A[1]) : Math.atan2(A[0] - B[0], A[1] - B[1]), v: 0, incl: 0, alvo: 0, fim: 0, caiu: 0, morto: 0, derrubados: 0, h: 0, vh: 0, nado: 0, pergunta: 0 });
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
  pausa = S.fim || S.morto || S.demo ? null : performance.now(); // a demo do tour parada no Esc não vira corrida para retomar
  S.demo = 0;
  cancelAnimationFrame(raf);
  hud.hidden = true;
  document.body.classList.remove('jogando');
  bici.visible = farol.visible = false; luzesBici(0);
  if (boia) boia.visible = false;
  $('jogo-rio').hidden = true; S.pergunta = 0; OLHO.yaw = OLHO.pitch = 0; OLHO.arrasta = null;
  // a câmera fica por perto da bicicleta, em órbita
  C.porCamera({ alvo: [S.x, S.y + 1, S.z], dist: 60, az: S.rumo + Math.PI, polar: THREE.MathUtils.degToRad(62) });
  controls.enabled = true;
  controls.update();
  for (const k of Object.keys(tecla)) tecla[k] = false;
  // os ladrilhos ficam: fora do jogo, ladrilhosNasFolgas solta os que ficam a mais de 1,6 km do alvo da câmera e monta o
  // de baixo dele (antes eles eram soltos aqui, e o duplo clique seguinte remontava tudo na hora)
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
  // pernas (2026-12-15): presas no quadril, atrás do tronco e meio afundadas; batem como quem nada de peito para baixo
  // (passo() as anima: rápido com as setas apertadas, devagar à deriva)
  const pele = m(0xe0b894), maio = m(0x1c2a46), pernas = [];
  const quadril = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.26), maio); quadril.position.set(0, -0.1, -0.42); g.add(quadril);
  for (const lado of [-1, 1]) {
    const perna = new THREE.Group(); perna.position.set(lado * 0.09, -0.12, -0.52);
    const coxa = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.4, 3, 8).rotateX(Math.PI / 2), pele); coxa.position.z = -0.26;
    const pe = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.2), pele); pe.position.set(0, -0.03, -0.58);
    perna.add(coxa, pe); perna.rotation.x = 0.18; g.add(perna); pernas.push(perna);
  }
  g.userData.pernas = pernas;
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
  const rio = rioEm;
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

function desencalhar() {
  for (let r = 1; r <= 4; r++) for (let k = 0; k < 8 * r; k++) {
    const a = S.rumo + Math.PI + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (TAU / (8 * r)), x = S.x + Math.sin(a) * r, z = S.z + Math.cos(a) * r;
    if (!bloqueado(x, z) && !naAgua(x, z)) { S.x = x; S.z = z; S.v = 0; return true; }
  }
  return false;
}

let vista = 0; // 0 = atrás, 1 = primeira pessoa
const camAlvo = new THREE.Vector3(), olhar = new THREE.Vector3(), olharS = new THREE.Vector3();
// voo da câmera até a bici depois de um salto (duplo clique): de onde ela estava até atrás da bici em SALTO.ms, freando no
// fim. Antes ela vinha pelo lerp exponencial do quadro (5/s), ~0,7 s de 500 m a 60 qps e bem mais em quadros lentos
const SALTO = { t0: 0, ms: 450, de: new THREE.Vector3(), olharDe: new THREE.Vector3() };
function saltoCamera(x, y, z) {
  const d = Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z);
  if (vista || d < 25) return; // perto: o lerp de sempre basta
  // o olhar parte de onde a câmera olha agora, à distância da bici
  const f = new THREE.Vector3(); camera.getWorldDirection(f);
  SALTO.t0 = performance.now(); SALTO.de.copy(camera.position); SALTO.olharDe.copy(camera.position).addScaledVector(f, d);
}
function passo(agora) {
  if (!ativo) return;
  raf = requestAnimationFrame(passo);
  let dt = Math.min(0.05, (agora - tAnt) / 1000); tAnt = agora;
  ladrilhosSobDemanda(agora);
  // o ladrilho onde a bici está e o de 8 m à frente têm de estar prontos (a montagem em fatias costuma terminar muito antes,
  // a 250 m; só um salto ou uma corrida longa sem parar chegam a pedir a montagem inteira de uma vez)
  { const fx = Math.sin(S.rumo), fz = Math.cos(S.rumo); garantir(S.x, S.z); garantir(S.x + fx * 8, S.z + fz * 8); }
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
  // parada (ou quase, depois de bater numa parede) a bici gira no lugar, como quem a vira com os pés no chão: sem isso, a
  // virada dependia da velocidade e, de frente para a parede, não havia como sair sem dar ré
  const pega = Math.max(Math.min(1, Math.abs(S.v) / 2.5), Math.abs(S.v) < 1.2 ? 0.6 : 0);
  S.rumo += giro * dt * (1.9 - 0.8 * Math.min(1, Math.abs(S.v) / 12)) * pega * (S.v < -0.3 ? -1 : 1);
  if (!S.morto) S.incl += ((S.nado ? 0 : -giro * Math.min(1, S.v / 7) * 0.32) - S.incl) * Math.min(1, dt * 6);
  const fx = Math.sin(S.rumo), fz = Math.cos(S.rumo);
  const xAnt = S.x, zAnt = S.z; // para varrer o trajeto do quadro (a 45 km/h, ~0,8 m a 15 fps)
  let nx = S.x + fx * S.v * dt, nz = S.z + fz * S.v * dt;
  if (S.nado) { // a corrente do Reno leva (~1,5–2,5 m/s); a pessoa só nada um pouco para os lados
    const fl = cel(S.x, S.z) < 0 ? correnteFora(S.x, S.z) : window.vida?.fluxo?.(S.x, S.z) ?? { x: 0, z: 0 };
    const cr = 1.6 * (C.corrente?.() ?? 1); nx += fl.x * cr * dt; nz += fl.z * cr * dt; // correnteza do mês (agua.js)
    const rio = rioEm; // a máscara do rio: por baixo das pontes também é água
    if (!rio(nx + fx * 1.2, nz + fz * 1.2) && !rio(nx, nz)) { sairDaAgua(nx, nz); nx = S.x; nz = S.z; }
  } else if (!naAgua(S.x, S.z)) { S.secoX = S.x; S.secoZ = S.z; S.secoRumo = S.rumo; } // último chão firme (para voltar do Reno)
  // pulo (espaço): 0,5 m; no ar a bici segue reta
  if (S.h > 0 || S.vh > 0) { S.vh -= 9.81 * dt; S.h = Math.max(0, S.h + S.vh * dt); if (S.h === 0) { S.vh = 0; S.tremor = Math.max(S.tremor, 0.12); } }
  // a bici dentro de uma célula que passou a barrar (um bloco de prédios, um carro parado ou o mobiliário que chegou depois
  // dela): salta para a célula livre mais perto, até 4 m; senão ficava presa para sempre (livre() pede o lugar atual livre)
  if (!S.nado && bloqueado(S.x, S.z)) desencalhar();
  const frente = 0.7 * Math.sign(S.v || 1);
  // de cima de uma ponte não se sai pela lateral (2026-12-15: o pulo passava o guarda-corpo e caía no Reno): fora do
  // tabuleiro e mais de 1,5 m abaixo dele é parede; as cabeceiras, rentes ao chão, seguem livres
  const p0b = S.nado ? null : piso(S.x, S.z), naPonte = p0b?.ponte;
  const despenca = (x, z) => { if (!naPonte) return false; const p = piso(x, z); return !p.ponte && p.y < p0b.y - 1.5; };
  const livre = (x, z) => !bloqueado(x + fx * frente, z + fz * frente) && !bloqueado(x, z) && !despenca(x, z) && !despenca(x + fx * frente, z + fz * frente);
  if (livre(nx, nz)) { S.x = nx; S.z = nz; }
  else if (livre(nx, S.z)) { S.x = nx; S.v *= 1 - 1.5 * dt; }
  else if (livre(S.x, nz)) { S.z = nz; S.v *= 1 - 1.5 * dt; }
  else if (Math.abs(S.v) > 0.5) { if (Math.abs(S.v) > 3) { S.tremor = 0.35; campainha(); } S.v = -S.v * 0.2; }
  else S.v = 0;
  // Reno, bonde ou carro: fim da corrida (morrer() mostra o aviso; largada() vem 1,8 s depois)
  if (!S.morto && !S.nado && !S.pergunta && !S.demo && agora - S.t0 > 2000) { // 2 s de folga na largada
    if (naAgua(S.x, S.z) && !S.nado) perguntarRio();
    else { const v = window.vida?.bate(S.x + fx * 0.4, S.z + fz * 0.4, 0.45); if (v) morrer(agora, v); }
  }
  // pedestres: quem a bici pega cai no chão (e levanta 6 s depois); a bici perde metade da velocidade
  if (!S.morto && !S.nado && Math.abs(S.v) > 1.5) {
    let k = 0;
    const passos = Math.max(1, Math.ceil(Math.hypot(S.x - xAnt, S.z - zAnt) / 0.4));
    for (let p = 1; p <= passos; p++) {
      const px = xAnt + ((S.x - xAnt) * p) / passos + fx * 0.6, pz = zAnt + ((S.z - zAnt) * p) / passos + fz * 0.6;
      if (!S.demo) k += (window.vida?.atropela(px, pz, 0.75, fx, fz) || 0) + (C.fasnacht?.()?.derruba(px, pz, 0.75, fx, fz) || 0);
      if (!S.demo) C.locais?.derruba?.(px, pz, 0.75, fx, fz); // bicicletas estacionadas (locais.js): tombam, sem frear a e-bike
    }
    if (k) {
      S.v *= 0.5; S.tremor = 0.25; S.derrubados = (S.derrubados || 0) + k; campainha();
      mensagem(t('Opa! Derrubou alguém', 'Oops! Knocked someone over', 'Hoppla! Jemanden umgefahren'), t(`${S.derrubados} no chão nesta corrida`, `${S.derrubados} knocked down this race`, `${S.derrubados} umgefahren in diesem Rennen`), 1400);
    }
  }
  const nivel = nivelAgua(S.x, S.z), p0 = piso(S.x, S.z), naRio = S.morto && S.caiu, yAlvo = S.nado ? nivel - 0.55 + Math.sin(agora / 900) * 0.025 : naRio ? C.nivelReno - 1.2 : p0.y;
  S.y += (yAlvo - S.y) * Math.min(1, dt * (naRio ? 2 : 14));
  const pf = piso(S.x + fx * 0.6, S.z + fz * 0.6).y, pt = piso(S.x - fx * 0.6, S.z - fz * 0.6).y;
  const arfagem = S.nado ? 0 : Math.atan2(pf - pt, 1.2); // na água o leito do rio embaixo não inclina nada
  // ---- desenho da bici ----
  S.fase += (S.v / bici.userData.R0) * dt;
  bici.position.set(S.x, S.y + S.h, S.z);
  bici.visible = !S.nado; if (boia) { boia.visible = !!S.nado; boia.position.set(S.x, nivel + 0.02, S.z); boia.rotation.y = S.rumo; }
  if (boia && S.nado) { // as pernas batem alternadas: com as setas, rápido e fundo; à deriva, um balanço lento
    const nada = tecla.frente || tecla.esq || tecla.dir || tecla.tras;
    S.chuteF = (S.chuteF || 0) + ((nada ? 1 : 0) - (S.chuteF || 0)) * Math.min(1, dt * 4); // força da pernada, suavizada
    S.chute = (S.chute || 0) + dt * (2 + 11 * S.chuteF); // fase: ~2 rad/s à deriva, ~13 rad/s nadando
    const amp = 0.12 + 0.38 * S.chuteF;
    boia.userData.pernas.forEach((p, k) => { p.rotation.x = 0.18 + Math.sin(S.chute + k * Math.PI) * amp; });
  }
  bici.rotation.set(0, 0, 0);
  bici.rotateY(S.rumo); bici.rotateX(-arfagem); bici.rotateZ(S.incl);
  for (const r of bici.userData.rodas) r.rotation.x = S.fase;
  const pedalada = tecla.frente || Math.abs(S.v) > 0.3 ? S.fase * 0.55 : bici.userData.pedivela.rotation.x;
  bici.userData.pedivela.rotation.x = pedalada;
  animarPernas(bici, pedalada);
  // ---- luzes: acendem sozinhas ao anoitecer (uNoite vai de 0 a 1 devagar) ----
  { const n = THREE.MathUtils.smoothstep(C.U.uNoite.value, 0.25, 0.6), L = bici.userData.luzes;
    luzesBici(bici.visible ? n : 0);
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
    olhar.set(S.x + gx * 3, yH + 1.2, S.z + gz * 3);
    if (SALTO.t0) { // salto do duplo clique: um voo curto, pelo relógio (com dt preso a 50 ms, quadros lentos atrasavam a chegada)
      const ks = Math.min(1, (performance.now() - SALTO.t0) / SALTO.ms), e = 1 - (1 - ks) ** 3;
      camera.position.lerpVectors(SALTO.de, camAlvo, e); olharS.lerpVectors(SALTO.olharDe, olhar, e);
      if (ks === 1) SALTO.t0 = 0;
    } else {
      camera.position.lerp(camAlvo, 1 - Math.exp(-dt * (OLHO.arrasta ? 14 : S.nado ? 1.8 : 5))); // de boia, a câmera vem macia (a correnteza sacudia)
      olharS.lerp(olhar, 1 - Math.exp(-dt * (OLHO.arrasta ? 16 : S.nado ? 2.5 : 8)));
    }
    camera.lookAt(olharS);
  }
  if (S.tremor > 0) { S.tremor -= dt; camera.position.x += (Math.random() - 0.5) * S.tremor * 0.4; camera.position.y += (Math.random() - 0.5) * S.tremor * 0.4; }
  controls.target.set(S.x, yH + 1, S.z); // para a cidade (LOD, gente perto da câmera) saber onde se está
}

// pulo de 0,5 m (espaço), só no chão e andando de bici
function pular() { if (ativo && !S.nado && !S.pergunta && !S.morto && S.h === 0) S.vh = Math.sqrt(2 * 9.81 * 0.5); }
// fim da demo do tour: solta as teclas que o tour segurava e o relógio da corrida começa agora
function suaVez() {
  if (!ativo) return;
  for (const k of Object.keys(tecla)) tecla[k] = false;
  S.demo = 0;
  S.t0 = performance.now();
  mensagem(t('Sua vez!', 'Your turn!', 'Du bist dran!'),
    t(`Passe pelos ${ALVOS.length} lugares; siga a seta e a luz dourada.`, `Ride through all ${ALVOS.length} places; follow the arrow and the golden light.`, `Fahren Sie alle ${ALVOS.length} Orte an; folgen Sie dem Pfeil und dem goldenen Licht.`), 3800);
}

addEventListener('keydown', (e) => {
  if (!ativo) return;
  if (e.key === 'Escape') { parar(); return; }
  const k = MAPA[e.code];
  if (k) { tecla[k] = true; e.preventDefault(); }
  if (e.code === 'KeyB' && !e.repeat) { campainha(); window.vida?.campainha?.(S.x, S.z, Math.sin(S.rumo), Math.cos(S.rumo)); } // quem está à frente sai do caminho
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) pular(); }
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
$('jogo-abrir').addEventListener('click', () => iniciar());
// para o clique duplo (cidade.js): o ponto está fora de qualquer prédio, com folga de f metros? (monta a grade se preciso)
const livreRua = (x, z, f = 1.5) => { if (!ocup) montarGrade(); garantir(x, z); for (const [dx, dz] of [[0, 0], [f, 0], [-f, 0], [0, f], [0, -f]]) if (bloqueado(x + dx, z + dz)) return false; return true; };
// farol e lanterna na intensidade n (0 a 1), no lugar das âncoras da bici
function luzesBici(n) {
  const L = bici.userData.luzes;
  L.farol.intensity = 26 * n; L.lanterna.intensity = 2.5 * n;
  if (!L.ancoras || !n) return;
  const [aF, aT, aL] = L.ancoras;
  bici.updateMatrixWorld();
  aF.getWorldPosition(L.farol.position); aT.getWorldPosition(L.farol.target.position); aL.getWorldPosition(L.lanterna.position);
}
// a bici e o farol do alvo, criados escondidos
function criarBiciSeFalta() {
  if (bici) return;
  bici = criarBici(); farol = criarFarol(); bici.visible = farol.visible = false; C.cena.add(bici, farol);
}
// para medir (window.jogo.folgas): quando a grade do recorte ficou pronta nas folgas
const FOLGAS = { grade: 0, gradePronta: () => !!ocup };
// fora do jogo, o ladrilho sob o alvo da câmera (no cantão, perto o bastante para um duplo clique) vai sendo montado nas
// folgas: o duplo clique ali não para mais para montá-lo inteiro (~25–60 ms de uma vez, mais com o relevo fino)
function ladrilhosNasFolgas() {
  ocioso((prazo) => {
    const t = controls.target;
    // longe demais (a cidade inteira na tela), só solta os que ficaram a mais de 1,6 km
    if (!ativo) ladrilhosSobDemanda(performance.now(), t.x, t.z, camera.position.distanceTo(t) < 1800 ? SO_AQUI : [], Math.min(6, Math.max(2, prazo.timeRemaining())));
    if (montando.size && !ativo) ladrilhosNasFolgas(); else setTimeout(ladrilhosNasFolgas, 400);
  });
}
// duplo clique no mapa durante a corrida: a bici salta para lá, virada no sentido do salto, e o relógio segue
function levar(x, z, rumoPedido = null) {
  garantir(x, z);
  if (!ativo || S.morto || bloqueado(x, z) || naAgua(x, z)) return false;
  const rumo = rumoPedido ?? (Math.hypot(x - S.x, z - S.z) > 1 ? Math.atan2(x - S.x, z - S.z) : S.rumo);
  Object.assign(S, { x, z, rumo, v: 0, h: 0, vh: 0, nado: 0, pergunta: 0 });
  S.y = piso(x, z).y; $('jogo-rio').hidden = true; if (boia) boia.visible = false;
  OLHO.yaw = OLHO.pitch = 0;
  saltoCamera(x, S.y, z);
  return true;
}
window.jogo = { iniciar, demo: () => iniciar({ demo: true }), suaVez, pular, campainha, parar, levar, gradeBloco, obstaculosCantao, medeLad, montando, montarLadrilho, naAgua, rioEm, correnteFora, ativo: () => ativo, estado: () => ({ ...S }), S, tecla, bloqueado, piso, livreRua, noCantao, ladrilhos, folgas: FOLGAS };
if (new URLSearchParams(location.search).get('jogo') === '1') iniciar();
else gradeNasFolgas(); // o primeiro duplo clique já encontra a grade pronta
setTimeout(ladrilhosNasFolgas, 1500);
