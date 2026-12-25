// Fachadas procedurais (tarefa 12): janelas em grade, andares, portas e vitrines, pedra e reboco,
// soco, telha com relevo, cumeeira, chaminés e trapeiras. Tudo no shader, sem textura baixada.
//
// O swissBUILDINGS3D é LOD2 (paredes lisas): o UV de parede, os andares e o beiral saem do próprio triângulo,
// aqui no cliente. Cada vértice ganha dois atributos vec4:
//   fa  parede: (u ao longo da parede em m, altura acima do pé da parede em m, comprimento da parede, altura até o beiral)
//       telhado: (y da cumeeira do plano, 1 se o plano toca o topo do prédio, 1 se inclinado, -1)
//   fb  parede: (andares, material + 10 se antigo, loja 0/1/2, semente da parede); telhado: (0, material, 0, 0)
// Do predios.json vêm: and (gastw do GWR), mat (0 reboco, 1 arenito, 2 concreto/vidro), lj (loja no térreo), ano.
//
// Ganchos para outros módulos (ortofoto etc.):
//   ganchos.telhadoCor  corpo GLSL de `vec3 telhadoCor(vec3 base, vec3 mundo)`: recebe a cor de telha do vértice e a
//                       posição no mundo e devolve a cor-base do telhado. Troque ANTES do primeiro render (o shader
//                       compila uma vez). A telha em relevo (uTelhaDetalhe) é multiplicada por cima do resultado.
//   U.uFotoTelhado      0..1 reservado para quem pintar o telhado com a foto aérea (a telha vira só um leve relevo)
//   U.uTelhaDetalhe     0..1 intensidade da telha/relevo e das chaminés; 0 deixa o telhado liso
//   U.uFachada          1 = materiais da fachada (reboco/pedra/concreto), 0 = cor chapada do modo "época"
//   U.uJanelas          0..1 liga e desliga a grade de janelas, portas e vitrines
import * as THREE from 'three';
import { injetarLuzPostes } from './luz-postes.js';
import { LC, GLSL_CEU } from './luz-ceu.js';
import { ceu } from './ceu.js';

// letreiros: fonte de 5 × 5 pontos (bit 0 = canto de cima, à esquerda) e palavras de até 6 letras, 5 bits por letra
// (A B C D E F H I K L M N O P R S T U W G): MODE, CAFE, OPTIK, BUCH, SCHUHE, BISTRO, UHREN, BLUMEN, BAR, TEE, WEIN, KUNST, PAPIER, HOTEL, FOTO, MUSIK, BROT
const GLSL_LETRAS = `
const int N_PAL = 17;
const int GLIFOS[32] = int[32](0, 18415150, 16301615, 31491134, 16303663, 32554047, 1096767, 18415153, 14815374, 9604265, 32539681, 18405233, 18667121, 15255086, 1097263, 18136623, 16267326, 4329631, 15255089, 18732593, 32039998, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
const int PALAVRAS[17] = int[17](168363, 170019, 9717197, 233026, 175709296, 452509954, 12762354, 408275266, 15394, 5297, 401587, 18362953, 508835886, 10667431, 443814, 9716299, 570850);`;

export const ganchos = { telhadoCor: 'return base;' };
// toldos retráteis sobre as vitrines (paredes de loja, passo 2): detalhes.js lê esta lista e desenha junto com os dos cafés
//   { x, z, y (pé da parede), r (giro: +z vira a normal para fora), w (largura), d (projeção), top (altura do alto), cor (índice) }
export const toldosLoja = [];

const hash = (i) => { let x = Math.imul((i | 0) ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
const hash2 = (a, b) => hash(Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663));

// térreo de loja (o shader repete a conta): altura do térreo, topo do vidro = h0 − 0,8 m, letreiro de h0 − 0,7 a h0 − 0,15 m
export const terreoLoja = (hW, nF) => (nF < 1.5 ? Math.min(hW, 4.2) : Math.max(hW / nF, Math.min(4.2, hW * 0.55)));
// baias da vitrine: largura ~5–7 m pela semente da parede (mesma conta no shader)
const baias = (len, seed) => Math.max(1, Math.floor(len / (5 + 2 * seed) + 0.5));

// ruas comerciais pelo nome (no OSM várias são `residential`, `living_street` ou só ciclovia, como a Centralbahnplatz)
const RUAS_LOJA = new Set(['Freie Strasse', 'Gerbergasse', 'Clarastrasse', 'Steinenvorstadt', 'Marktplatz', 'Barfüsserplatz', 'Centralbahnplatz',
  'Greifengasse', 'Eisengasse', 'Marktgasse', 'Falknerstrasse', 'Spalenberg', 'Schneidergasse', 'Rümelinsplatz', 'Fischmarkt', 'Claraplatz',
  'Untere Rebgasse', 'Rheingasse', 'Aeschenvorstadt', 'Steinentorstrasse', 'Elisabethenstrasse', 'Theaterstrasse', 'Gerbergässlein', 'Stadthausgasse',
  'Sattelgasse', 'Schifflände', 'Kohlenberg', 'Streitgasse', 'Weisse Gasse', 'Rebgasse', 'Feldbergstrasse', 'Güterstrasse', 'Spalenvorstadt']);
const CLS_SEM_LOJA = new Set(['Gebäude mit einer Wohnung', 'Garagengebäude', 'Kirchen und sonstige Kultgebäude', 'Industriegebäude',
  'Schul- und Hochschulgebäude, Forschungseinrichtungen', 'Behälter, Silos und Lagergebäude', 'Landwirtschaftliche Betriebsgebäude', 'Sporthallen',
  'Krankenhäuser und Facheinrichtungen des Gesundheitswesens', 'Museen und Bibliotheken']);
// prédios trocados por um marco (marcos.js: Rathaus, Münster, igrejas, portas): o LOD2 some e o toldo ficaria solto no ar
const EGID_MARCO = new Set([440080, 243009807, 243000946, 243008474, 243009202, 243010854, 243013263, 243013506, 243014187, 243016294, 243053964, 243058129, 2084811, 151515, 243040, 243057824, 243053610]); // os últimos: corpo da SBB (fachada pintada em locais.js) e Messe Halle 1 (vidro em centro.js), sem vitrine nem toldo
const CLS_COMERCIO = new Set(['Gross-und Einzelhandelsgebäude', 'Hotelgebäude', 'Bürogebäude']);

const GRADES = new WeakMap(), GRADES_P = new WeakMap();
let detalhesP = null; // detalhes.json uma vez só, para todas as chamadas (toldos dos cafés, abaixo)
// soComercio (os blocos do cantão, cidade.js): vitrine e toldo só nos prédios com loja no térreo (lj) virados para uma rua
export function criarFachadas({ cena, meta, posicoes, ids16, U, ruas, altura, soComercio = false, portas = null }) {
  toldosLoja.length = 0;
  const P = meta.predios, nTris = meta.n_tris, nVert = nTris * 3;
  let fa = new Float32Array(nVert * 4), fb = new Float32Array(nVert * 4); // soltos depois de virar atributo (83 MB)
  const muro = (p) => !p.egid && p.ano == null;
  // terraços da Pfalz e do Rheinsprung (Street View, 2026-12-06): parapeito de arenito avermelhado no topo do muro (material 4)
  const TERRACOS = [[200, 118, 278, 198], [-62, -146, 42, -22]]; // [x0, z0, x1, z1]
  const terraco = (x, z) => TERRACOS.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1);
  const velho = (p) => (p.ano ?? 2000) < 1950 ? 1 : 0;
  // época (fb.y = material + 10·época): 0 desde 1990, 1 1950–1989, 2 1900–1949, 3 antes de 1900, 4 antes de 1900 na cidade velha
  const epoca = (p, x, z) => {
    const a = p.ano ?? 2000;
    if (a >= 1990) return 0; if (a >= 1950) return 1; if (a >= 1900) return 2;
    return Math.hypot(x + 90, z - 150) < 540 || Math.hypot(x - 210, z + 250) < 230 ? 4 : 3; // Grossbasel e Kleinbasel medievais
  };

  // ruas amostradas a cada 2 m numa grade de 8 m: classe 1 comercial (pedestre ou nome da lista), 2 principal/bonde, 3 as outras.
  // Uma grade por `ruas` (GRADES): a cidade monta as fachadas em várias chamadas (blocos de perto e os outros em fatias)
  let ruaGrade = ruas && GRADES.get(ruas);
  if (!ruaGrade) {
    ruaGrade = new Map(); if (ruas) GRADES.set(ruas, ruaGrade);
    for (const l of ruas?.linhas ?? []) {
      if (l.t === 'steps' || l.t === 'platform' || l.t === 'motorway' || l.t === 'motorway_link' || l.t === 'elevator' || l.t === 'corridor') continue;
      const cl = l.t === 'pedestrian' || RUAS_LOJA.has(l.n) ? 1 : /^(primary|secondary|tertiary|tram|living_street)/.test(l.t) ? 2 : 3;
      const c = l.c;
      for (let i = 0; i + 3 < c.length; i += 2) {
        const dx = c[i + 2] - c[i], dz = c[i + 3] - c[i + 1], n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 2));
        for (let k = 0; k <= n; k++) {
          const x = c[i] + dx * k / n, z = c[i + 1] + dz * k / n, ch = Math.floor(x / 8) * 4096 + Math.floor(z / 8);
          const lista = ruaGrade.get(ch); if (lista) lista.push(x, z, cl); else ruaGrade.set(ch, [x, z, cl]);
        }
      }
    }
  }
  // melhor classe de rua à frente de (x, z) na direção (nx, nz), até `ate` m (0 = nenhuma)
  const ruaAFrente = (x, z, nx, nz, ate) => {
    let melhor = 0;
    for (let d = 1.5; d <= ate; d += 2) {
      const px = x + nx * d, pz = z + nz * d, cx = Math.floor(px / 8), cz = Math.floor(pz / 8);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const lista = ruaGrade.get((cx + i) * 4096 + cz + j); if (!lista) continue;
        for (let k = 0; k < lista.length; k += 3) {
          if ((lista[k] - px) ** 2 + (lista[k + 1] - pz) ** 2 < 6.25 && (melhor === 0 || lista[k + 2] < melhor)) melhor = lista[k + 2];
        }
      }
      if (melhor === 1) break;
    }
    return melhor;
  };

  // portas do OSM (portas.json: x·10, z·10, rumo·100, tipo, antigo) numa grade de 8 m: a parede que já tem uma não ganha a pintada
  let portaGrade = portas && GRADES_P.get(portas);
  if (portas && !portaGrade) {
    GRADES_P.set(portas, portaGrade = new Map());
    for (let i = 0; i < portas.length; i += 5) {
      const x = portas[i] / 10, z = portas[i + 1] / 10, a = portas[i + 2] / 100, ch = Math.floor(x / 8) * 4096 + Math.floor(z / 8);
      const l = portaGrade.get(ch), v = [x, z, Math.sin(a), Math.cos(a)]; if (l) l.push(v); else portaGrade.set(ch, [v]);
    }
  }
  const temPortaOSM = (g) => {
    if (!portaGrade) return false;
    for (let u = g.umin, fim = false; !fim; u += 8) {
      if (u >= g.umax) { u = g.umax; fim = true; }
      const cx = Math.floor((g.tx * u + g.nhx * g.dh) / 8), cz = Math.floor((g.tz * u + g.nhz * g.dh) / 8);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [x, z, nx, nz] of portaGrade.get((cx + i) * 4096 + cz + j) ?? []) {
        const w = x * g.tx + z * g.tz;
        if (w > g.umin - 0.3 && w < g.umax + 0.3 && Math.abs(x * g.nhx + z * g.nhz - g.dh) < 0.8 && nx * g.nhx + nz * g.nhz > 0.8) return true;
      }
    }
    return false;
  };

  // ---- 1. agrupa triângulos por plano: paredes (u,v) e telhados (cumeeira) ----
  // tabela de hash própria (endereçamento aberto) para as chaves numéricas: o Map com chaves acima de 2^31 (doubles) era
  // metade do tempo da etapa
  const tabela = (bits) => {
    const n = 1 << bits, mask = n - 1, k = new Float64Array(n), v = new Int32Array(n).fill(-1);
    return {
      get(c) { let i = (Math.imul((c / 65536) | 0, 0x9e3779b1) ^ (c & 0xffff) * 0x85eb) & mask; while (v[i] >= 0) { if (k[i] === c) return v[i]; i = (i + 1) & mask; } return undefined; },
      // o valor que já havia, ou undefined depois de guardar x (uma busca só)
      pegaOuPoe(c, x) { let i = (Math.imul((c / 65536) | 0, 0x9e3779b1) ^ (c & 0xffff) * 0x85eb) & mask; while (v[i] >= 0) { if (k[i] === c) return v[i]; i = (i + 1) & mask; } k[i] = c; v[i] = x; return undefined; },
      set(c, x) { let i = (Math.imul((c / 65536) | 0, 0x9e3779b1) ^ (c & 0xffff) * 0x85eb) & mask; while (v[i] >= 0) i = (i + 1) & mask; k[i] = c; v[i] = x; },
    };
  };
  const VIZ = [0, -1, 1, -65536, 65536, -81 * 65536, 81 * 65536]; // d ±0,2 m, nz ±1, nx ±1 (as diagonais custavam 25 ms e quase nada juntavam)
  const bitsTab = Math.max(10, Math.ceil(Math.log2(nTris))); // ~2 triângulos por grupo: carga < 30%
  const paredes = tabela(bitsTab), telhados = tabela(bitsTab);
  const triParede = new Int32Array(nTris).fill(-1);
  const grupos = [], gTelhado = [];
  const triTelhado = new Int32Array(nTris).fill(-1);
  const bTopo = new Float32Array(P.length).fill(-1e9);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  // chave numérica (era uma string por triângulo: ~60% do tempo da etapa); mesma conta do Vector3 (cross, normalize),
  // então os mesmos grupos na mesma ordem. id < 2^14, cada componente arredondado cabe em 7 bits, d em 16: < 2^53
  for (let t = 0; t < nTris; t++) {
    const o = t * 9;
    const ax = posicoes[o], ay = posicoes[o + 1], az = posicoes[o + 2];
    const ux = posicoes[o + 3] - ax, uy = posicoes[o + 4] - ay, uz = posicoes[o + 5] - az;
    const vx = posicoes[o + 6] - ax, vy = posicoes[o + 7] - ay, vz = posicoes[o + 8] - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz), area = len / 2;
    if (area < 1e-4) continue;
    const inv = 1 / len; nx *= inv; ny *= inv; nz *= inv;
    const id = ids16[t * 3];
    if (Math.abs(ny) <= 0.35) {
      const h = Math.hypot(nx, nz), tx = -nz / h, tz = nx / h;
      const d = nx * ax + nz * az;
      const chave = ((id * 81 + Math.round(nx * 40) + 40) * 81 + Math.round(nz * 40) + 40) * 65536 + Math.round(d * 5) + 32768;
      // parede quase plana partida entre baldes vizinhos (normal a ±1,4°, d a ±0,2 m): junta com o vizinho que já existe,
      // senão cada pedaço tinha comprimento e beiral próprios e triângulos inteiros ficavam sem janela
      let gi = paredes.get(chave);
      for (let i = 1; gi === undefined && i < VIZ.length; i++) gi = paredes.get(chave + VIZ[i]);
      if (gi === undefined) {
        gi = grupos.length; paredes.set(chave, gi);
        grupos.push({ id, tx, tz, nhx: nx / h, nhz: nz / h, dh: (nx * ax + nz * az) / h, umin: 1e9, umax: -1e9, ymin: 1e9, ymax: -1e9, tris: [] });
      }
      const g = grupos[gi];
      g.tris.push(t); triParede[t] = gi;
      for (let k = 0; k < 3; k++) {
        const u = posicoes[o + k * 3] * tx + posicoes[o + k * 3 + 2] * tz, y = posicoes[o + k * 3 + 1];
        if (u < g.umin) g.umin = u; if (u > g.umax) g.umax = u; if (y < g.ymin) g.ymin = y; if (y > g.ymax) g.ymax = y;
      }
    } else {
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const d = nx * ax + ny * ay + nz * az;
      const chave = (((id * 61 + Math.round(nx * 30) + 30) * 31 + Math.round(ny * 30)) * 61 + Math.round(nz * 30) + 30) * 65536 + Math.round(d * 3) + 32768;
      let gi = telhados.get(chave);
      if (gi === undefined) {
        gi = gTelhado.length; telhados.set(chave, gi);
        gTelhado.push({ id, ny, nx, nz, ymax: -1e9, area: 0, tris: [] });
      }
      const g = gTelhado[gi];
      g.tris.push(t); g.area += area; triTelhado[t] = gi;
      const ym = Math.max(ay, posicoes[o + 4], posicoes[o + 7]);
      if (ym > g.ymax) g.ymax = ym;
      if (ym > bTopo[id]) bTopo[id] = ym;
    }
  }

  // ---- 1b. as duas metades de um retângulo torcido (2026-12-25): longe da origem do mapa, 1° de diferença na normal muda o d
  // da chave em metros, e metade da parede ficava num grupo só dela: um triângulo liso, sem janela. Junta os grupos do mesmo
  // sólido que dividem uma aresta que não é vertical (a diagonal, ou a emenda de um andar) com normais a menos de ~10°. As
  // facetas de uma torre redonda só dividem arestas verticais e continuam separadas
  {
    const pai = Int32Array.from(grupos, (_, i) => i), raiz = (i) => { while (pai[i] !== i) i = pai[i] = pai[pai[i]]; return i; };
    const arestas = tabela(bitsTab + 2);
    let juntou = 0;
    for (let t = 0; t < nTris; t++) {
      if (triParede[t] < 0) continue;
      for (let k = 0; k < 3; k++) {
        const i = t * 9 + k * 3, j = t * 9 + ((k + 1) % 3) * 3;
        if (Math.abs(posicoes[i] - posicoes[j]) + Math.abs(posicoes[i + 2] - posicoes[j + 2]) < 0.3) continue; // vertical
        // o meio da aresta é a chave: o mesmo nos dois triângulos, em qualquer sentido
        const ch = (Math.round((posicoes[i] + posicoes[j]) * 10 + 131072) * 16384 + Math.round((posicoes[i + 1] + posicoes[j + 1]) * 10) + 4096) * 262144 + Math.round((posicoes[i + 2] + posicoes[j + 2]) * 10) + 131072;
        const o = arestas.pegaOuPoe(ch, t); if (o === undefined || triParede[o] === triParede[t]) continue;
        const a = raiz(triParede[t]), b = raiz(triParede[o]); if (a === b) continue;
        const A = grupos[a], B = grupos[b];
        if (A.id !== B.id || A.nhx * B.nhx + A.nhz * B.nhz < 0.985) continue;
        const maior = (A.umax - A.umin) * (A.ymax - A.ymin) >= (B.umax - B.umin) * (B.ymax - B.ymin) ? a : b;
        pai[maior === a ? b : a] = maior; juntou++;
      }
    }
    if (juntou) {
      const novo = new Int32Array(grupos.length).fill(-1); let n = 0;
      for (let i = 0; i < grupos.length; i++) if (pai[i] === i) { novo[i] = n; grupos[n++] = grupos[i]; } else {
        // os vértices da metade menor na direção da maior (a grade de janelas é uma só)
        const g = grupos[i], G = grupos[raiz(i) < i ? novo[raiz(i)] : raiz(i)];
        for (const t of g.tris) {
          G.tris.push(t);
          for (let k = 0; k < 3; k++) {
            const u = posicoes[t * 9 + k * 3] * G.tx + posicoes[t * 9 + k * 3 + 2] * G.tz, y = posicoes[t * 9 + k * 3 + 1];
            if (u < G.umin) G.umin = u; if (u > G.umax) G.umax = u; if (y < G.ymin) G.ymin = y; if (y > G.ymax) G.ymax = y;
          }
        }
      }
      grupos.length = n;
      for (let g = 0; g < n; g++) for (const t of grupos[g].tris) triParede[t] = g;
    }
  }

  // ---- 2. por parede: comprimento, beiral (aresta horizontal mais alta que cruza a parede) e andares ----
  // beiral: a cota (em dm) mais alta cuja faixa de vértices cobre metade da parede; cotas distintas são poucas por parede,
  // então busca linear em arrays reaproveitados (era um Map, um spread e um sort por parede)
  const bPe = new Float32Array(P.length).fill(1e9); // pé do prédio: a parede mais baixa (vitrine só nas que descem até a rua)
  for (const g of grupos) if (g.ymin < bPe[g.id]) bPe[g.id] = g.ymin;
  const fotoMax = new Map(); // EGID → { direção, u mínimo e máximo } da fachada lida de foto
  let yk = new Int32Array(64), umn = new Float64Array(64), umx = new Float64Array(64);
  for (const g of grupos) {
    const len = g.umax - g.umin;
    let m = 0;
    for (const t of g.tris) for (let k = 0; k < 3; k++) {
      const u = posicoes[t * 9 + k * 3] * g.tx + posicoes[t * 9 + k * 3 + 2] * g.tz, y = Math.round(posicoes[t * 9 + k * 3 + 1] * 10);
      let j = 0;
      while (j < m && yk[j] !== y) j++;
      if (j === m) {
        if (m === yk.length) { const n2 = m * 2; const y2 = new Int32Array(n2), a2 = new Float64Array(n2), b2 = new Float64Array(n2); y2.set(yk); a2.set(umn); b2.set(umx); yk = y2; umn = a2; umx = b2; }
        yk[m] = y; umn[m] = 1e9; umx[m] = -1e9; m++;
      }
      if (u < umn[j]) umn[j] = u; if (u > umx[j]) umx[j] = u;
    }
    let eave = g.ymax, melhor = -Infinity;
    // a faixa de cada cota junta os vértices até 0,5 m abaixo dela: os cantos de uma empena a 15,8 e 16,2 m são o mesmo beiral
    for (let j = 0; j < m; j++) {
      if (yk[j] <= melhor) continue;
      let a = umn[j], b = umx[j];
      for (let k = 0; k < m; k++) if (yk[k] < yk[j] && yk[k] >= yk[j] - 5) { if (umn[k] < a) a = umn[k]; if (umx[k] > b) b = umx[k]; }
      if (b - a >= 0.5 * len) melhor = yk[j];
    }
    if (melhor > -Infinity) eave = melhor / 10;
    // triângulo solto que desce até a rua: a única aresta larga é a de baixo, e o beiral caía no chão (parede cega)
    if (eave < g.ymin + 1 && g.ymax - g.ymin > 4 && g.ymin < bPe[g.id] + 1.2) eave = g.ymax;
    // o LOD2 desce a parede ~3–4 m abaixo da rua (até a base comum do sólido): o térreo começa no chão à frente da parede
    // (menor cota em três pontos a 1 m dela), não no pé do sólido; antes o térreo inteiro ficava enterrado e os andares esticados
    let y0 = g.ymin;
    if (altura) {
      let mn = Infinity;
      for (const f of [0.15, 0.5, 0.85]) { const uu = g.umin + f * len; mn = Math.min(mn, altura(g.tx * uu + g.nhx * (g.dh + 1), g.tz * uu + g.nhz * (g.dh + 1))); }
      if (Number.isFinite(mn)) y0 = Math.max(g.ymin, Math.min(mn, eave - 2.5));
    }
    // muro: fiadas contadas da cota 0, não do pé de cada pedaço; o muro do Rheinsprung e da Pfalz vem em dezenas de facetas
    // e cada uma começava as fiadas e o parapeito na sua altura (blocos em zigue-zague, faixas de arenito no meio do muro)
    if (muro(P[g.id])) y0 = 0;
    g.y0 = y0;
    const hW = Math.max(1, eave - y0);
    const p = P[g.id];
    let nF = p.and > 0 ? p.and : Math.round(hW / 3.1);
    nF = Math.max(1, Math.min(nF, 40));
    if (!p.andFoto && hW / nF < 2.5) nF = Math.max(1, Math.round(hW / 2.9)); // andares lidos de foto valem como estão
    if (!p.andFoto && hW / nF > 4.6) nF = Math.max(1, Math.round(hW / 4.0));
    g.len = len; g.hW = hW; g.nF = nF;
    g.seed = muro(p) ? hash(g.id * 977) : hash(g.id * 977 + Math.round(g.umin * 3) + Math.round(g.ymin));
    // sem registro no GWR (sem EGID nem ano): muro, cais ou terraço do swissBUILDINGS3D (o muro da Pfalz sob o
    // Münster é o caso clássico), não prédio: pedra de cantaria e nenhuma janela, porta ou vitrine (material 3)
    const um = (g.umin + g.umax) / 2, mx = g.tx * um + g.nhx * g.dh, mz = g.tz * um + g.nhz * g.dh; // meio da parede no chão
    g.ep = muro(p) ? 0 : epoca(p, mx, mz);
    // parapeito de arenito (material 4) só nas facetas que chegam ao topo do muro (o plano de cima mais alto do sólido)
    g.mat = (muro(p) ? (terraco(mx, mz) && eave > bTopo[g.id] - 0.6 ? 4 : 3) : (p.mat ?? 0)) + 10 * g.ep;
    if (!muro(p) && len > 3.2 && g.ymin < bPe[g.id] + 1.2 && temPortaOSM(g)) g.mat += 100; // já tem porta de verdade: sem a pintada
    // vitrine contínua no térreo (loja 3): só na parede que desce até a rua e está virada para ela, não nos pátios e fundos.
    // Uso de comércio (OSM/GWR) basta uma rua ou viela à frente; nas ruas comerciais, qualquer prédio de uso misto;
    // nas principais e de bonde, parte dos prédios de apartamentos com 3 andares ou mais
    g.loja = 0;
    if (!muro(p) && len > 3 && hW > 3.4 && g.ymin < bPe[g.id] + 1.2 && g.y0 - g.ymin < 6 && !CLS_SEM_LOJA.has(p.cls) && !EGID_MARCO.has(p.egid)) {
      const comercio = (p.lj ?? 0) > 0 || CLS_COMERCIO.has(p.cls);
      const cl = ruaAFrente(mx, mz, g.nhx, g.nhz, 13);
      const sorte = hash(g.id * 7 + 3);
      if (soComercio ? cl && (p.lj ?? 0) > 0 : cl && (comercio && (cl < 3 || p.cls !== 'Bürogebäude')) || (cl === 1 && nF >= 2) || (cl === 2 && nF >= 3 && sorte < 0.4 && (p.ano ?? 2000) < 1995)) g.loja = 3;
    }
    // toldo retrátil sobre cada baia em ~1/3 das paredes de loja (cor única por parede): petróleo, creme, verde-escuro, listrado
    if (g.loja && !(p.frente != null && p.jan) && hash(g.id * 13 + Math.round(g.umin)) < 0.24) {
      const nb = baias(len, g.seed), bw = len / nb, top = terreoLoja(hW, nF) - 0.75, cor = Math.floor(hash(g.id * 5 + Math.round(g.umin * 2)) * 7);
      const d = 1.2 + 0.3 * hash(g.id + 77), r = Math.atan2(g.nhx, g.nhz);
      for (let k = 0; k < nb; k++) {
        const uw = g.umin + (k + 0.5) * bw;
        toldosLoja.push({ x: g.tx * uw + g.nhx * g.dh, z: g.tz * uw + g.nhz * g.dh, y: g.y0, r, w: bw * 0.8, d, top, cor });
      }
    }
    // lido de foto (retoques.json, script/fachadas_reno.py): janelas por andar e cor das venezianas na fachada virada para
    // `frente` (graus, 0 = norte, 90 = leste); empacotado em fb.z junto com a loja: loja + 10·janelas + 1000·(cor RGB 4+4+4 bits + 1)
    if (p.frente != null && (p.jan || p.ven)) {
      const az = Math.atan2(g.tz, g.tx) * 180 / Math.PI; // normal para fora = (tz, −tx): az = atan2(nx, −nz), 0 = −z (norte), 90 = +x (leste)
      const dif = Math.abs(((az - p.frente) % 360 + 540) % 360 - 180);
      if (dif < 35) {
        g.jan = Math.min(60, p.jan ?? 0); // colunas na largura da fachada inteira (grade comum, abaixo)
        if (g.jan) {
          // largura da fachada do prédio (EGID: o swissBUILDINGS3D parte um prédio em vários sólidos), na direção desta parede
          const k = p.egid ?? -g.id - 1, f = fotoMax.get(k) ?? { tx: g.tx, tz: g.tz, a: Infinity, b: -Infinity };
          for (const t of g.tris) for (let q = 0; q < 3; q++) {
            const u = posicoes[t * 9 + q * 3] * f.tx + posicoes[t * 9 + q * 3 + 2] * f.tz;
            if (u < f.a) f.a = u; if (u > f.b) f.b = u;
          }
          fotoMax.set(k, f); g.fotoK = k;
        }
        if (p.ven) { const c = new THREE.Color(p.ven); g.ven = 1 + (Math.round(c.r * 15) << 8 | Math.round(c.g * 15) << 4 | Math.round(c.b * 15)); }
        // tamanho da janela medido na foto (jw: largura / coluna, jh: altura / andar), em passos de 0,05; vai em fb.w = semente + 2·código
        if (p.jw && p.jh) g.jdim = 1 + Math.round(Math.min(1, p.jw) * 20) + 21 * Math.round(Math.min(1, p.jh) * 20);
      }
    }
  }
  // a fachada lida de foto vem partida em pedaços e sólidos (o Reischacherhof somava 45 colunas para 10 eixos): todos os
  // pedaços usam uma grade só, com u a partir da borda da fachada inteira e as `jan` colunas da foto na largura toda
  for (let t = 0; t < nTris; t++) {
    const gi = triParede[t];
    if (gi >= 0) {
      const g = grupos[gi];
      for (let k = 0; k < 3; k++) {
        const v = (t * 3 + k) * 4;
        const f = g.jan ? fotoMax.get(g.fotoK) : null;
        fa[v] = f ? posicoes[t * 9 + k * 3] * f.tx + posicoes[t * 9 + k * 3 + 2] * f.tz - f.a : posicoes[t * 9 + k * 3] * g.tx + posicoes[t * 9 + k * 3 + 2] * g.tz - g.umin;
        fa[v + 1] = posicoes[t * 9 + k * 3 + 1] - g.y0; fa[v + 2] = f ? Math.max(g.len, f.b - f.a) : g.len; fa[v + 3] = g.hW;
        fb[v] = g.nF; fb[v + 1] = g.mat; fb[v + 2] = g.loja + 10 * (g.jan ?? 0) + 1000 * (g.ven ?? 0); fb[v + 3] = g.seed + 2 * (g.jdim ?? 0);
      }
      continue;
    }
    const ri = triTelhado[t];
    if (ri >= 0) {
      const g = gTelhado[ri], p = P[g.id];
      const inclinado = g.ny < 0.97 ? 1 : 0;
      const cumeeira = inclinado && g.ymax >= bTopo[g.id] - 0.6 ? 1 : 0;
      for (let k = 0; k < 3; k++) {
        const v = (t * 3 + k) * 4;
        fa[v] = g.ymax; fa[v + 1] = cumeeira; fa[v + 2] = inclinado; fa[v + 3] = -1;
        fb[v + 1] = (p.mat ?? 0) + 10 * velho(p);
      }
    }
  }

  // ---- 3. chaminés e trapeiras sobre os telhados inclinados ----
  const chamines = [], trapeiras = [];
  const porPredio = new Map();
  gTelhado.forEach((g) => { if (g.ny < 0.92 && g.ny > 0.3 && g.area > 6) { (porPredio.get(g.id) ?? porPredio.set(g.id, []).get(g.id)).push(g); } });
  const pontoNoPlano = (g, sorteio, encolhe) => {
    // triângulo sorteado por área; ponto perto do centroide (para não cair na borda)
    let alvo = sorteio(0) * g.area, ti = g.tris[0];
    for (const t of g.tris) { const o = t * 9; a.fromArray(posicoes, o); b.fromArray(posicoes, o + 3); c.fromArray(posicoes, o + 6); const ar = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2; alvo -= ar; ti = t; if (alvo <= 0) break; }
    const o = ti * 9; a.fromArray(posicoes, o); b.fromArray(posicoes, o + 3); c.fromArray(posicoes, o + 6);
    const cen = a.clone().add(b).add(c).divideScalar(3);
    const r1 = sorteio(1), r2 = sorteio(2);
    const s = r1 + r2 > 1 ? 1 : 0, u = s ? 1 - r1 : r1, v = s ? 1 - r2 : r2;
    const q = a.clone().multiplyScalar(1 - u - v).add(b.clone().multiplyScalar(u)).add(c.clone().multiplyScalar(v));
    return q.lerp(cen, encolhe);
  };
  for (const [id, gs] of porPredio) {
    const p = P[id];
    if ((p.mat ?? 0) === 2 || muro(p)) continue; // concreto e vidro: telhado quase sempre plano; muro: sem telhado
    const sorteio = (k) => hash2(id * 31 + 7, k);
    gs.sort((x, y) => y.ymax - x.ymax);
    const alto = gs[0];
    const topo = bTopo[id];
    const q = pontoNoPlano(alto, (k) => hash2(id * 131 + 3, k), 0.45);
    chamines.push({ x: q.x, y: q.y, z: q.z, topo: Math.min(topo + 0.9 + hash(id) * 0.5, q.y + 2.4 + hash(id) * 0.8), id, cor: hash(id + 5) });
    const grande = gs.filter((g) => g.area > 22);
    const nT = Math.min(3, Math.floor(grande.reduce((s, g) => s + g.area, 0) / 90));
    for (let k = 0; k < nT; k++) {
      const g = grande[Math.floor(hash2(id, k + 40) * grande.length)];
      if (g.ny > 0.86) continue;
      const q2 = pontoNoPlano(g, (j) => hash2(id * 17 + k, j + 90), 0.5);
      trapeiras.push({ x: q2.x, y: q2.y, z: q2.z, fx: g.nx, fz: g.nz, id, cor: hash2(id, k) });
    }
  }

  const corTelhaDe = (id) => P[id].telha ? new THREE.Color(P[id].telha).getHex() : P[id].ano > 1945 ? 0x8c8578 : [0x9c4f35, 0x8e4a33, 0xa85d3d, 0x7f4636, 0x6e5a4e][Math.floor(hash(id) * 5)];
  const instancias = [];
  const matInst = (chop) => {
    const m = chop ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }) : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      s.uniforms.uTelhaDetalhe = U.uTelhaDetalhe;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTelhaDetalhe;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  if (uTelhaDetalhe < 0.5) transformed = vec3(0.0);');
    };
    return m;
  };
  const caixa = (pos, col, x0, x1, y0, y1, z0, z1, cor) => {
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
    for (const f of [[4, 5, 6, 7], [1, 0, 3, 2], [5, 1, 2, 6], [0, 4, 7, 3], [7, 6, 2, 3], [0, 1, 5, 4]]) {
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...v[f[k]]); col.push(cor.r, cor.g, cor.b); }
    }
  };
  // chaminé: caixa de 0,7 m com boné; escala em y no instanciamento (a base afunda 1,2 m no telhado)
  {
    const pos = [], col = [];
    caixa(pos, col, -0.36, 0.36, 0, 0.92, -0.36, 0.36, new THREE.Color('#8b6a57'));
    caixa(pos, col, -0.46, 0.46, 0.92, 1.0, -0.46, 0.46, new THREE.Color('#6e655c'));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    instancias.push({ lista: chamines, geo: g, cor: () => new THREE.Color(1, 1, 1), matriz: (d, m) => {
      const base = d.y - 1.2, alt = Math.max(1.4, d.topo - base);
      m.makeScale(1, alt, 1).setPosition(d.x, base, d.z);
    } });
  }
  // trapeira: caixa com janela escura e telhado de duas águas
  {
    const pos = [], col = [];
    caixa(pos, col, -0.8, 0.8, -0.9, 1.0, -1.7, 0.0, new THREE.Color('#efe6d2'));
    caixa(pos, col, -0.38, 0.38, 0.12, 0.88, -0.02, 0.03, new THREE.Color('#33424d'));
    const tel = new THREE.Color('#8e4a33');
    const T = (p0, p1, p2, cc) => { pos.push(...p0, ...p1, ...p2); for (let i = 0; i < 3; i++) col.push(cc.r, cc.g, cc.b); };
    const xa = -0.95, xb = 0.95, zf = 0.1, zb = -1.8, yb = 1.0, yc = 1.75;
    T([xa, yb, zf], [xb, yb, zf], [0, yc, zf], new THREE.Color('#efe6d2'));
    T([xb, yb, zb], [xa, yb, zb], [0, yc, zb], new THREE.Color('#efe6d2'));
    for (const [p0, p1, p2, p3] of [[[xa, yb, zf], [0, yc, zf], [0, yc, zb], [xa, yb, zb]], [[xb, yb, zb], [0, yc, zb], [0, yc, zf], [xb, yb, zf]]]) {
      T(p0, p1, p2, tel); T(p0, p2, p3, tel);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    instancias.push({ lista: trapeiras, geo: g, cor: (d) => new THREE.Color(corTelhaDe(d.id)).lerp(new THREE.Color(1, 1, 1), 0.65 + 0.35 * 0), matriz: (d, m) => {
      q.setFromAxisAngle(up, Math.atan2(d.fx, d.fz));
      p.set(d.x, d.y - 0.35, d.z);
      m.compose(p, q, s);
    } });
  }
  const malhas = instancias.map(({ lista, geo, cor, matriz }) => {
    const mesh = new THREE.InstancedMesh(geo, matInst(false), lista.length);
    const m = new THREE.Matrix4();
    lista.forEach((d, i) => { matriz(d, m); mesh.setMatrixAt(i, m); mesh.setColorAt(i, cor(d)); });
    mesh.customDepthMaterial = matInst(true);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    cena.add(mesh);
    return mesh;
  });

  // toldos retráteis das vitrines: lona inclinada (do alto do vidro para a frente, 1,2–1,5 m) com bambolina. Lisos em
  // azul-petróleo, creme, verde-escuro e areia; ~2 em 7 listrados verde e branco (malha à parte com as listras no shader).
  // Os dos cafés continuam em detalhes.js; os nossos a menos de 4,5 m de um deles somem quando o detalhes.json chega
  {
    const g = new THREE.BufferGeometry();
    const v = [-0.5, 0, 0, 0.5, 0, 0, 0.5, -0.42, 1, -0.5, -0.42, 1, // lona (z escala com a projeção)
      -0.5, -0.42, 1, 0.5, -0.42, 1, 0.5, -0.66, 1, -0.5, -0.66, 1, // bambolina
      -0.5, 0, 0, -0.5, -0.42, 1, -0.5, -0.42, 0, 0.5, 0, 0, 0.5, -0.42, 0, 0.5, -0.42, 1]; // laterais
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setIndex([0, 3, 2, 0, 2, 1, 4, 7, 6, 4, 6, 5, 8, 10, 9, 11, 13, 12]);
    g.computeVertexNormals();
    const CORES = ['#1a6fa8', '#e6dcc3', '#2f5a3c', null, '#1d5f8c', '#d4c8a8', null].map((c) => c && new THREE.Color(c));
    const listra = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vTira;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTira = position.x * length(instanceMatrix[0].xyz);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTira;')
        .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.85, 0.80), step(0.5, fract(vTira / 0.32)));`);
    };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    const grupos2 = [toldosLoja.filter((t) => CORES[t.cor]), toldosLoja.filter((t) => !CORES[t.cor])];
    grupos2.forEach((lista, k) => {
      if (!lista.length) return;
      const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
      if (k === 1) { mat.onBeforeCompile = listra; mat.customProgramCacheKey = () => 'fach-toldo-listra'; }
      const mesh = new THREE.InstancedMesh(g, mat, lista.length);
      const verde = new THREE.Color('#2f6e45');
      const pos = (t, i, esc) => { q.setFromAxisAngle(up, t.r); p.set(t.x, t.y + t.top, t.z); mesh.setMatrixAt(i, m4.compose(p, q, s.set(t.w * esc, esc, t.d * esc))); };
      lista.forEach((t, i) => { pos(t, i, 1); mesh.setColorAt(i, CORES[t.cor] ?? verde); });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false; mesh.name = 'toldos-vitrine';
      cena.add(mesh); malhas.push(mesh);
      (detalhesP ??= fetch('data/detalhes.json').then((r) => r.json())).then((D) => {
        const cafes = D.toldos ?? [];
        lista.forEach((t, i) => { if (cafes.some(([x, z]) => (x - t.x) ** 2 + (z - t.z) ** 2 < 20)) pos(t, i, 0); });
        mesh.instanceMatrix.needsUpdate = true;
      }).catch(() => {});
    });
  }

  // ---- 4. atributos e shader ----
  const atributos = { fa: new THREE.BufferAttribute(fa, 4), fb: new THREE.BufferAttribute(fb, 4) };
  fa = fb = null; // o atributo segura o array até subir para a GPU (cidade.js, soltarAposSubir)
  // só na primeira chamada: as seguintes (blocos que chegam depois) usam os mesmos uniforms, já ligados aos shaders compilados
  for (const [k, v] of Object.entries({ uFachada: 1, uJanelas: 1, uTelhaDetalhe: 1, uFotoTelhado: 0 })) U[k] ??= { value: v };

  // cor sRGB → literal GLSL linear (o three trabalha em espaço linear: #2a3238 escrito direto saía cinza lavado)
  const L = (h) => { const c = new THREE.Color(h); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };
  const GLSL_FUNCOES = `
float fh21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fhn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fh21(i), fh21(i + vec2(1, 0)), f.x), mix(fh21(i + vec2(0, 1)), fh21(i + vec2(1, 1)), f.x), f.y); }
// 1 se o trecho p → p + d cruza o retângulo lo–hi: a sombra que uma peça saliente joga na parede
float fsomb(vec2 p, vec2 d, vec2 lo, vec2 hi) {
  vec2 q = 1.0 / (d + vec2(1e-5)), a = (lo - p) * q, b = (hi - p) * q, m = min(a, b), M = max(a, b);
  return step(max(max(m.x, m.y), 0.0), min(min(M.x, M.y), 1.0));
}
vec3 telhadoCor(vec3 base, vec3 mundo) { ${ganchos.telhadoCor} }`;

  const GLSL_COR = `#include <color_fragment>
  float fachJan = 0.0, fachAcesa = 0.0, fachH = 0.0, fachBump = 0.0, fachLoja = 0.0, fachLetr = 0.0, fachInt = 1.0, fachSomb = 0.0; vec4 fachRefl = vec4(0.0); // reflexo do céu no vidro (rgb) e a parte de vidro (a)
  if (uJanelas > 0.5 || uTelhaDetalhe > 0.01) {
    float vPred = fh21(vec2(vPidF, 3.7));
    if (vFa.w < -0.5) {
      // ---- telhado ----
      vec3 nW = normalize(cross(dFdx(vMundo), dFdy(vMundo)));
      if (nW.y < 0.0) nW = -nW;
      vec3 base = telhadoCor(diffuseColor.rgb, vMundo);
      if (vFa.z > 0.5) {
        vec3 dn = normalize(vec3(nW.x, -(nW.x * nW.x + nW.z * nW.z) / max(nW.y, 0.05), nW.z));
        vec3 tr = cross(nW, dn);
        float s = dot(vMundo, dn) / 0.30, tt = dot(vMundo, tr) / 0.20;
        float lin = fwidth(s) * 0.30;
        float fade = (1.0 - smoothstep(0.05, 0.15, lin)) * uTelhaDetalhe; // some antes de virar pontilhado
        float row = floor(s), fr = s - row;
        float col = floor(tt + 0.5 * mod(row, 2.0)), fc = fract(tt + 0.5 * mod(row, 2.0));
        float tom = 0.80 + 0.34 * fh21(vec2(col, row) + vPred * 91.0);
        float lip = smoothstep(0.0, 0.85, fr) * (1.0 - 0.45 * pow(abs(fc - 0.5) * 2.0, 3.0));
        float sombra = mix(0.72, 1.0, smoothstep(0.0, 0.2, fr));
        float musgo = 0.92 + 0.16 * fhn(vMundo.xz * 0.35);
        base *= mix(1.0, tom * sombra * (0.88 + 0.2 * lip) * musgo, fade * (1.0 - 0.6 * uFotoTelhado));
        if (vFa.y > 0.5) {
          float dy = vFa.x - vMundo.y;
          float cap = 1.0 - smoothstep(0.10, 0.20, dy);
          base = mix(base, base * vec3(0.66, 0.62, 0.6), cap);
          base += vec3(0.05) * (1.0 - smoothstep(0.0, 0.06, dy)) * cap;
        }
        fachH = lip * fade; fachBump = 0.55;
      } else {
        // telhado plano: cascalho/impermeabilização
        float lin = fwidth(vMundo.x) + fwidth(vMundo.z);
        float fade = (1.0 - smoothstep(0.1, 0.4, lin)) * uTelhaDetalhe;
        base *= mix(1.0, 0.9 + 0.14 * fh21(floor(vMundo.xz * 7.0)), fade);
      }
      diffuseColor.rgb = base;
    } else if (vFa.z > 0.5 && uJanelas > 0.5) {
      // ---- parede ----
      float u = vFa.x, v = vFa.y, len = vFa.z, hW = vFa.w, nF = vFb.x, jdim = floor(vFb.w / 2.0), wseed = vFb.w - 2.0 * jdim;
      float mat = mod(vFb.y, 10.0), ep = floor(mod(vFb.y, 100.0) / 10.0), antigo = step(1.5, ep), centro = step(3.5, ep), loja = mod(vFb.z, 10.0);
      float janFoto = mod(floor(vFb.z / 10.0), 100.0), venFoto = floor(vFb.z / 1000.0); // lidos de foto (0 = procedural)
      vec3 venCor = vec3(floor((venFoto - 1.0) / 256.0), mod(floor((venFoto - 1.0) / 16.0), 16.0), mod(venFoto - 1.0, 16.0)) / 15.0;
      float lw = max(fwidth(u), fwidth(v));            // metros por pixel
      vec3 parede = diffuseColor.rgb;
      // referencial da parede (2026-12-15, aprendido do hsl-3d): normal para o lado da câmera e o olhar em (u, v, para fora),
      // para o vidro recuado e o interior das janelas
      vec3 nPar = normalize(cross(dFdx(vMundo), dFdy(vMundo)));
      vec3 olhoP = normalize(cameraPosition - vMundo);
      if (dot(nPar, olhoP) < 0.0) nPar = -nPar;
      vec3 eU = normalize(cross(vec3(0.0, 1.0, 0.0), nPar));
      if (dot(dFdx(vMundo), eU) * dFdx(u) + dot(dFdy(vMundo), eU) * dFdy(u) < 0.0) eU = -eU;
      vec3 vista = vec3(dot(olhoP, eU), olhoP.y, max(dot(olhoP, nPar), 0.08));
      // o sol no mesmo referencial: uma peça que sai h metros joga a sombra em −solS·h (fachSomb só tira a luz direta)
      vec3 solP = vec3(dot(uSolD, eU), uSolD.y, dot(uSolD, nPar));
      vec2 solS = solP.z > 0.04 ? clamp(solP.xy / solP.z, -3.5, 3.5) : vec2(0.0);
      // material
      if (uFachada > 0.5) {
        if (mat > 0.5 && mat < 1.5) {
          float rowB = floor(v / 0.42); float bu = u / 0.9 + 0.5 * mod(rowB, 2.0) + wseed * 7.0;
          float jx = smoothstep(0.0, 0.05, fract(bu)) * smoothstep(1.0, 0.95, fract(bu)), jy = smoothstep(0.0, 0.08, fract(v / 0.42));
          float f = 1.0 - smoothstep(0.12, 0.4, lw / 0.42);
          vec3 pedra = vec3(0.64, 0.36, 0.28) * (0.86 + 0.28 * fh21(vec2(floor(bu), rowB) + vPred * 37.0));
          parede = mix(vec3(0.60, 0.36, 0.29), pedra * mix(0.68, 1.0, jx * jy), f);
          fachH = mix(0.0, jx * jy, f); fachBump = 0.35;
        } else if (mat > 2.5) {
          // muro de cantaria (Pfalz, cais, terraços): blocos grandes de arenito acinzentado, juntas fundas, manchas de umidade
          float rowB = floor(v / 0.55); float bu = u / 1.3 + 0.5 * mod(rowB, 2.0) + wseed * 5.0;
          float jx = smoothstep(0.0, 0.04, fract(bu)) * smoothstep(1.0, 0.96, fract(bu)), jy = smoothstep(0.0, 0.07, fract(v / 0.55));
          float f = 1.0 - smoothstep(0.12, 0.45, lw / 0.55);
          float topo4 = mat > 3.5 ? step(hW - v, 1.2) : 0.0; // material 4: só o parapeito (1,2 m do topo) em arenito avermelhado
          vec3 pedra = mix(vec3(0.58, 0.52, 0.46), vec3(0.62, 0.42, 0.36), topo4) * (0.82 + 0.3 * fh21(vec2(floor(bu), rowB) + vPred * 23.0));
          pedra *= 1.0 - 0.18 * smoothstep(0.55, 0.9, fhn(vec2(u * 0.15, v * 0.5) + wseed * 9.0)); // escorrido de umidade
          parede = mix(mix(vec3(0.55, 0.50, 0.45), vec3(0.56, 0.40, 0.35), topo4), pedra * mix(0.62, 1.0, jx * jy), f);
          fachH = mix(0.0, jx * jy, f); fachBump = 0.45;
        } else if (mat > 1.5) {
          float pj = smoothstep(0.0, 0.025, fract(u / 2.4)) * smoothstep(0.0, 0.025, fract(v / 3.1));
          parede = mix(vec3(0.70, 0.69, 0.66), vec3(0.63, 0.64, 0.64), vPred) * mix(0.92, 1.0, mix(1.0, pj, 1.0 - smoothstep(0.2, 0.7, lw)));
        } else {
          float f = 1.0 - smoothstep(0.1, 0.35, lw);
          if (f > 0.0) parede *= 1.0 + f * (0.05 * (fhn(vec2(u, v) * 3.0) - 0.5) + 0.07 * (fhn(vec2(u, v) * 0.8 + wseed * 40.0) - 0.5));
          // reboco de depois de 1950: mais branco e cinza que o das casas antigas
          if (ep < 1.5) parede = mix(parede, vec3(dot(parede, vec3(0.3, 0.59, 0.11))), 0.4);
          parede = mix(vec3(dot(parede, vec3(0.3, 0.59, 0.11))), parede, 0.86) * 0.97; // reboco menos pastel (a cor de maquete)
        }
        // sujeira perto do chão e sombra sob o beiral
        parede *= mix(0.80, 1.0, smoothstep(0.0, 1.6, v)) * mix(0.9, 1.0, smoothstep(0.0, 0.5, hW - v));
      }
      if (len > 1.3 && v < hW + 0.01 && v > -0.05 && mat < 2.5) {
        float dist = 1.0 - smoothstep(0.15, 0.6, lw);     // 1 perto, 0 longe (começava a 0,30 m/px: janelas de 3 px cintilavam)
        float fino = 1.0 - smoothstep(0.02, 0.06, lw);    // detalhes de 3–7 cm (cruz, moldura, ripas) só quando cabem num pixel
        float esqF = 1.0 - smoothstep(0.03, 0.09, lw);    // esquadria preta da vitrine (4–5 cm)
        float hA = fh21(vec2(vPidF, 11.0)), hB = fh21(vec2(vPidF, 12.0)), hC = fh21(vec2(vPidF, 13.0));
        // andares: no prédio com loja o térreo tem ~4,2 m (vitrine e letreiro) e os de cima dividem o resto (terreoLoja no JS)
        float ehLoja = loja > 2.5 && len > 3.0 ? 1.0 : 0.0;
        float fh = hW / max(nF, 1.0), h0 = 0.0, ri = 0.0, fv = 0.0;
        if (ehLoja > 0.5) {
          h0 = nF < 1.5 ? min(hW, 4.2) : max(hW / nF, min(4.2, hW * 0.55));
          if (v < h0) { fv = v / h0; }
          else { fh = max(nF > 1.5 ? (hW - h0) / (nF - 1.0) : hW, 1.0); float r1 = floor((v - h0) / fh); ri = 1.0 + r1; fv = (v - h0) / fh - r1; }
        } else { ri = floor(v / fh); fv = v / fh - ri; }
        // colunas: célula de 2,0–2,6 m nas casas antigas, 2,6–3,3 m nas modernas; escritório: fita de janelas num módulo de 1,35–1,8 m
        float fita = mat > 1.5 && hB < 0.5 ? 1.0 : 0.0;
        float cwT = fita > 0.5 ? mix(1.35, 1.8, hC) : mat > 1.5 ? mix(2.4, 2.9, hA) : ep > 2.5 ? mix(2.0, 2.6, hA) : ep > 1.5 ? mix(2.3, 2.9, hA) : mix(2.6, 3.3, hA);
        float cols = janFoto > 0.5 ? janFoto : max(1.0, floor(len / cwT + 0.5));
        float cw = len / cols, cu = u / cw, ci = clamp(floor(cu), 0.0, cols - 1.0), fu = cu - ci;
        vec3 cJan = vec3(0.0); float tem = 0.0; float vidro = 0.0;
        // estilo (2026-12-25), pela época e por um sorteio do prédio; fachada lida de foto não ganha enfeite
        float hS = fh21(vec2(vPidF, 71.0)), hT = fh21(vec2(vPidF, 72.0)), semFoto = step(janFoto + venFoto + jdim, 0.5);
        float grund = ep > 1.5 && ep < 3.5 && mat < 1.5 ? semFoto * step(0.25, hS) : 0.0;          // 1870–1949: cornija, cordão, molduras claras
        float enxaimel = centro > 0.5 && mat < 0.5 && nF > 1.5 && hS > 0.95 ? semFoto : 0.0;         // madeirame à vista em poucas casas medievais
        float janela2 = ep < 0.5 && mat < 0.5 && hS < 0.45 ? semFoto : grund > 0.5 && hT > 0.72 ? 1.0 : 0.0; // porta-janela com guarda-corpo
        float perto = 1.0 - smoothstep(${ceu.leve ? '0.018, 0.05' : '0.03, 0.10'}, lw);  // relevo de 5–30 cm
        vec3 cPedra = mix(parede * 1.12, ${L('#cdbd9f')}, 0.55); // moldura clara das casas de 1900
        // janela em metros: altura ~metade do andar; largura = altura / 1,6 nas casas antigas, quase quadrada nas modernas
        float wHm = clamp(fh * mix(0.47, 0.55, hC), 1.15, 2.1);
        float wwm = ep > 1.5 ? wHm / 1.6 * mix(0.95, 1.12, hB) : wHm * mix(0.8, 1.15, hB);
        if (mat > 1.5) wwm = fita > 0.5 ? cw : mix(1.3, 1.7, hB);
        wwm = min(wwm, cw * (fita > 0.5 ? 0.94 : 0.7));
        float x0 = 0.5 - 0.5 * wwm / cw, wH = wHm / fh, y0 = clamp(0.9 / fh, 0.16, 0.34);
        if (y0 + wH > 0.92) y0 = max(0.05, 0.92 - wH);
        if (fita > 0.5) { wH = 0.48; y0 = 0.3; }
        if (janela2 > 0.5 && ri > 0.5) { y0 = 0.05; wH = max(wH, min(0.78, 2.3 / fh)); }
        if (jdim > 0.5) { // medido na foto
          float jw = mod(jdim - 1.0, 21.0) / 20.0, jh = floor((jdim - 1.0) / 21.0) / 20.0;
          x0 = 0.5 - 0.5 * jw; wH = jh; y0 = clamp(0.45 * (1.0 - jh), 0.1, 0.3);
        }
        float soco = antigo * (1.0 - ehLoja) * (1.0 - step(0.5, v));
        float sorteioC = fh21(vec2(ci, ri) + wseed * 53.0 + vPidF);
        float ehPorta = (ri < 0.5 && ehLoja < 0.5 && vFb.y < 99.5 && ci == floor(fh21(vec2(wseed, vPidF)) * cols) && len > 3.2) ? 1.0 : 0.0;
        if (ri < 0.5 && ehLoja > 0.5) {
          // ---- vitrine contínua: baias de 5–7 m, pilar, vidro escuro com esquadria preta, porta de vidro, letreiro ----
          float nb = max(1.0, floor(len / (5.0 + 2.0 * wseed) + 0.5)), bw = len / nb;
          float bi = clamp(floor(u / bw), 0.0, nb - 1.0), bu = u - bi * bw;
          float hb = fh21(vec2(bi, wseed * 71.0 + vPidF)), hb2 = fh21(vec2(bi, 3.0 + wseed * 17.0 + vPidF));
          float ph = clamp(0.09 * bw, 0.25, 0.6), gt = h0 - 0.8;
          float inG = step(ph, bu) * step(bu, bw - ph) * step(0.3, v) * step(v, gt);
          float inL = step(gt + 0.1, v) * step(v, gt + 0.65) * step(ph * 0.4, bu) * step(bu, bw - ph * 0.4);
          float bp = floor(fh21(vec2(wseed, vPidF + 5.0)) * nb);
          float inP = bi == bp ? step(abs(bu - bw * 0.5), 0.6) * step(v, 2.35) : 0.0;
          if (inG > 0.5 || inP > 0.5) {
            float refl = 0.2 + 0.5 * smoothstep(0.3, gt, v) + 0.3 * smoothstep(0.55, 0.85, fract((u + v * 0.7) * 0.16 + hb));
            vec3 vid = mix(${L('#2a3238')}, ${L('#6f8a90')}, refl * mix(0.7, 1.0, hb2));
            // de perto: mercadoria e prateleiras lá dentro
            if (perto > 0.5 && dist > 0.3) {
              // loja por dentro: expositores a 70 cm do vidro, estantes no fundo, assoalho e teto claros (o raio segue o olhar)
              vec3 dl = vec3(-vista.xy / vista.z, 1.0); vec2 g0 = vec2(bu, v) + dl.xy * 0.08;
              float fundoL = 3.4 + 1.6 * hb2, tH = h0 - 0.35;
              float tx = dl.x < 0.0 ? g0.x / -dl.x : (bw - g0.x) / max(dl.x, 1e-4), ty = dl.y < 0.0 ? (g0.y - 0.12) / -dl.y : (tH - g0.y) / max(dl.y, 1e-4);
              float tl = min(fundoL, min(tx, ty)); vec3 pl = vec3(g0, 0.0) + dl * tl; float luzL;
              vec3 dl3;
              if (tl >= fundoL - 1e-3) { // estantes: prateleiras a cada 45 cm com caixas de várias cores
                vec2 ce = vec2(floor(pl.x / 0.32), floor(pl.y / 0.45)); float he = fh21(ce + bi * 7.0 + vPidF);
                float cx = step(fract(pl.y / 0.45), 0.35 + 0.45 * he) * step(0.12, fract(pl.x / 0.32)) * step(pl.y, 2.3);
                dl3 = mix(${L('#b9a88c')}, mix(mix(${L('#7d4a3c')}, ${L('#d8cdb0')}, step(0.4, he)), ${L('#48606b')}, step(0.75, he)), cx); luzL = 0.75;
              } else if (tx < ty) { dl3 = ${L('#cfc6b4')} * 0.8; luzL = 0.6; }
              else if (dl.y > 0.0) { dl3 = vec3(0.8); luzL = 1.0; dl3 += 0.8 * step(length(fract(pl.xz / vec2(1.4, 1.2)) - 0.5), 0.09); }
              else { dl3 = ${L('#8a7052')} * (0.85 + 0.15 * step(0.5, fract(pl.x * 1.8))); luzL = 0.5; }
              dl3 *= 1.0 - 0.4 * tl / fundoL;
              vec3 pe = vec3(g0, 0.0) + dl * 0.7; float ne = floor(pe.x / 0.85), hx = fh21(vec2(ne, bi + vPidF)), dx = abs(fract(pe.x / 0.85) - 0.5) * 0.85;
              if (tl > 0.7 && hx > 0.3) { // pedestal claro e a peça em cima: busto, vaso ou caixa
                float al = 0.55 + 0.35 * hx, y = pe.y - al;
                if (pe.y < al && dx < 0.24) { dl3 = ${L('#d9d3c6')} * 0.8; luzL = 0.7; }
                else if (y > 0.0 && y < 0.75 && dx < (hx > 0.7 ? 0.19 * sqrt(max(0.0, 1.0 - pow(y / 0.38 - 1.0, 2.0))) : hx > 0.5 ? 0.17 * (1.0 - 0.6 * y / 0.75) : 0.16 * step(y, 0.35))) { dl3 = 0.75 * mix(mix(${L('#8e3b35')}, ${L('#3f5c6e')}, step(0.5, fract(hx * 13.0))), ${L('#caa65e')}, step(0.75, fract(hx * 29.0))); luzL = 0.65; }
              }
              float frL = 0.16 + 0.8 * pow(1.0 - vista.z, 3.0);
              vid = mix(dl3 * 0.55, vid, frL); fachInt = mix(luzL * 1.25, 0.5, frL);
            } else if (dist > 0.0) vid = mix(vid, ${L('#9a8068')} * (0.6 + 0.6 * hb), 0.5 * dist * smoothstep(0.55, 0.78, fhn(vec2(u * 2.2, v * 2.6) + bi * 13.0)) * (1.0 - smoothstep(1.2, 2.2, v)));
            float np = hb < 0.5 ? 2.0 : 3.0, pw = (bw - 2.0 * ph) / np, pu = mod(bu - ph, pw);
            float esq = max(max(step(pu, 0.045), step(pw - 0.045, pu)), max(step(abs(v - 0.32), 0.035), step(abs(v - gt), 0.04)));
            if (hb > 0.6) esq = max(esq, step(abs(v - 2.45), 0.03));
            if (inP > 0.5) {
              esq = max(step(0.55, abs(bu - bw * 0.5)), step(abs(v - 2.32), 0.035));
              if (abs(bu - bw * 0.5 - 0.35) < 0.02 && v > 0.9 && v < 1.3) esq = 1.0; // puxador
              vid *= 0.8;
            }
            esq *= esqF;
            cJan = mix(vid, ${L('#141618')}, esq); tem = 1.0; vidro = 1.0 - esq; fachLoja = 1.0;
            fachRefl.a = vidro;
          } else if (inL > 0.5) {
            // letreiro: fundo escuro ou cor de marca e letras genéricas em blocos (nenhum nome)
            vec3 fundo = hb2 < 0.42 ? ${L('#1b2a3a')} : hb2 < 0.58 ? ${L('#1d1e20')} : hb2 < 0.68 ? ${L('#7a1f24')} : hb2 < 0.78 ? ${L('#1f4a35')} : hb2 < 0.9 ? ${L('#ece8df')} : ${L('#8a6a2a')};
            vec3 letraC = hb2 >= 0.78 && hb2 < 0.9 ? ${L('#1b2a3a')} : ${L('#f0e9d8')};
            // u cresce para a esquerda de quem olha de fora (u = x·tx + z·tz com t = (−nz, nx) e a normal para fora, depois
            // do giro de sopaDe em cidade.js): as letras usam bw − bu, senão saíam espelhadas. Palavras de verdade, genéricas
            // (2026-12-25; os blocos sorteados pareciam letras espelhadas), em fonte de 5 × 5 pontos
            int pal = PALAVRAS[int(floor(fh21(vec2(bi + 2.0, wseed * 31.0 + vPidF)) * float(N_PAL)))];
            float nl = 0.0; for (int k = 0; k < 6; k++) if (((pal >> (5 * k)) & 31) != 0) nl += 1.0;
            float lc = min(0.36, bw * 0.8 / nl), xl = (bw - lc * nl) * 0.5;
            float lx = (bw - bu - xl) / lc, cel = floor(lx), fx = fract(lx), fy = (v - gt - 0.22) / 0.3, letra = 0.0;
            if (lx > 0.0 && lx < nl && fy > 0.0 && fy < 1.0 && fx > 0.1 && fx < 0.9) {
              int g = GLIFOS[(pal >> (5 * int(cel))) & 31];
              int px5 = int((fx - 0.1) / 0.8 * 5.0), py5 = 4 - int(fy * 5.0);
              letra = float((g >> (py5 * 5 + px5)) & 1);
            }
            letra *= 1.0 - smoothstep(0.03, 0.08, lw);
            cJan = mix(fundo, letraC, letra); tem = 1.0; fachLetr = letra;
          } else if (v < 0.3 && bu > ph && bu < bw - ph) {
            cJan = ${L('#3c3c3a')}; tem = 1.0; // rodapé da vitrine
          } else if (v < gt + 0.7) {
            cJan = parede * 0.86; tem = 1.0;  // pilar revestido, um tom abaixo do reboco
          }
        } else if (ehPorta > 0.5) {
          // porta em metros: 1–1,3 m de folha; em arco nas casas antigas (metade delas), bandeira de vidro, almofadas, moldura de pedra
          float dx = (fu - 0.5) * cw, lp = min(0.5 + 0.15 * hT, cw * 0.3), hp = min(2.15, fh * 0.72), arco = antigo * step(0.5, hT) * semFoto;
          float topo = hp + arco * sqrt(max(0.0, lp * lp - dx * dx)), topoM = hp + arco * sqrt(max(0.0, (lp + 0.16) * (lp + 0.16) - dx * dx)) + (1.0 - arco) * 0.16;
          vec3 cp = hB < 0.35 ? ${L('#4a3424')} : hB < 0.6 ? ${L('#35463a')} : hB < 0.8 ? ${L('#5d6b70')} : ${L('#3a3f4c')};
          if (abs(dx) < lp && v < topo) {
            tem = 1.0; float ax = abs(dx) / lp, alm = step(0.2, ax) * step(ax, 0.82) * step(0.22, fract(v / 0.72)) * fino; // duas folhas, três almofadas
            cJan = cp * (1.0 - 0.22 * alm) * (1.0 - 0.5 * step(abs(dx), 0.012) * fino);
            if (v > hp - 0.42 && ax < 0.88) { cJan = vec3(0.03, 0.04, 0.05); vidro = 0.6; fachRefl.a = 1.0; }
            fachSomb = max(fachSomb, (1.0 - step(v + solS.y * 0.2, topo) * step(abs(dx + solS.x * 0.2), lp)) * perto);
          } else if (antigo > 0.5 && abs(dx) < lp + 0.16 && v < topoM) {
            tem = 1.0; cJan = (centro > 0.5 ? ${L('#9c6350')} : cPedra) * (0.9 + 0.18 * fhn(vec2(u, v) * 5.0));
          }
        } else if (ri < nF - 0.5 || nF < 1.5) {
          float yy = ri < 0.5 ? y0 + 0.1 : y0;
          float bdu = 0.07 / cw, bdv = 0.07 / fh; // caixilho de 7 cm
          float inW = step(x0, fu) * step(fu, 1.0 - x0) * step(yy, fv) * step(fv, yy + wH);
          float inG = mix(inW, step(x0 + bdu, fu) * step(fu, 1.0 - x0 - bdu) * step(yy + bdv, fv) * step(fv, yy + wH - bdv), fino);
          vec3 ceu = mix(${L('#2e3b44')}, ${L('#8a9ca6')}, smoothstep(0.0, 1.0, (fv - yy) / max(wH, 0.1)));
          vec3 vid = ceu * (0.75 + 0.4 * sorteioC);
          float revela = 0.0;
          if (dist > 0.3 && fino > 0.5 && inG > 0.5) {
            // vidro 14 cm para dentro da parede: perto da borda, em ângulo, o olhar bate na ombreira (o recuo), não no vidro
            vec2 pc = vec2(fu * cw, fv * fh), sl = vista.xy / vista.z;
            vec2 g = pc - sl * 0.14;
            vec2 lo = vec2((x0 + bdu) * cw, (yy + bdv) * fh), hi = vec2((1.0 - x0 - bdu) * cw, (yy + wH - bdv) * fh);
            if (any(lessThan(g, lo)) || any(greaterThan(g, hi))) {
              revela = 1.0; // a verga (em cima) fica mais escura que as ombreiras e o peitoril
              vid = parede * (g.y > hi.y ? 0.45 : 0.68);
            } else {
              // interior: o raio segue do vidro até a parede do fundo, as laterais, o teto ou o chão do cômodo
              float hq = fh21(vec2(ci, ri) + vPidF * 1.37);
              float fundo = 3.2 + 1.8 * hq;
              vec3 d = vec3(-sl, 1.0);
              float tx = d.x < 0.0 ? g.x / -d.x : (cw - g.x) / max(d.x, 1e-4);
              float ty = d.y < 0.0 ? g.y / -d.y : (fh - g.y) / max(d.y, 1e-4);
              float t = min(fundo, min(tx, ty));
              vec3 h = vec3(g, 0.0) + d * t;
              vec3 tom = mix(${L('#d8cdb9')}, mix(${L('#c3ccc8')}, ${L('#d9c2a8')}, step(0.6, hq)), step(0.35, hq));
              vec3 dentro; float luzI;
              if (t >= fundo - 1e-3) { // parede do fundo, com uma estante ou um sofá escuro embaixo em parte das salas
                dentro = tom * 0.8; luzI = 0.85;
                if (h.y < 0.95 && hq > 0.3 && abs(h.x - cw * 0.5) < cw * 0.32) { dentro = mix(${L('#3b3029')}, ${L('#4b5560')}, step(0.7, hq)); luzI = 0.5; }
                if (h.y > 1.6 && h.y < 2.1 && hq > 0.55 && abs(h.x - cw * (0.3 + 0.4 * hq)) < 0.3) { dentro = ${L('#6b5a43')}; luzI = 0.6; } // quadro na parede
              } else if (tx < ty) { dentro = tom * 0.62; luzI = 0.6; } // parede do lado
              else if (d.y > 0.0) { dentro = vec3(0.86, 0.85, 0.82); luzI = 1.0; } // teto
              else { dentro = ${L('#6e5038')} * (0.85 + 0.15 * step(0.5, fract(h.z * 1.6))); luzI = 0.45; } // assoalho
              dentro *= 1.0 - 0.45 * smoothstep(0.0, fundo, h.z); // o fundo da sala mais escuro
              // de dia a sala é mais escura que a rua; o vidro reflete o céu cada vez mais conforme o olhar fica rasante
              float fr = 0.12 + 0.8 * pow(1.0 - vista.z, 3.0);
              vid = mix(dentro * 0.58, vid, fr);
              fachInt = mix(luzI, 0.25, fr);
            }
          }
          // a verga e a ombreira fazem sombra no caixilho e no vidro
          fachSomb = max(fachSomb, inW * perto * (1.0 - step(x0, fu + solS.x * 0.12 / cw) * step(fu + solS.x * 0.12 / cw, 1.0 - x0) * step(fv + solS.y * 0.12 / fh, yy + wH)));
          // cortina clara na metade de baixo de parte das janelas (casas, não escritórios)
          if (mat < 1.5 && sorteioC < 0.28) vid = mix(vid, ${L('#dcd8cc')}, step(fv, yy + wH * 0.55) * 0.75 * dist);
          // caixilho branco na maioria; creme ou cinza-claro em alguns; escritório: antracite ou alumínio
          float kc = fh21(vec2(vPidF, 41.0));
          vec3 mold = mat > 1.5 ? (kc < 0.6 ? ${L('#3a3d40')} : ${L('#9a9ea0')})
            : kc < 0.72 ? ${L('#f2efe8')} : kc < 0.88 ? ${L('#e4dccb')} : ${L('#b9bab5')};
          float meio = mat > 1.5 ? (fita > 0.5 ? 0.0 : step(abs(fu - 0.5), 0.012)) : step(abs(fu - 0.5), 0.6 * bdu);
          float trav = ep > 2.5 && mat < 1.5 ? step(abs(fv - yy - wH * 0.7), 0.5 * bdv) : 0.0; // travessa das janelas antigas
          float cruz = max(meio, trav) * step(0.5, fino);
          cJan = inG > 0.5 ? (cruz > 0.5 ? mold : vid) : mold;
          tem = inW; vidro = inG * (1.0 - cruz) * (1.0 - revela); fachRefl.a = 1.0;
          // grade de ferro em parte das janelas do térreo das casas antigas
          if (ri < 0.5 && antigo > 0.5 && hC < 0.4 && inG > 0.5 && fino > 0.5 && (fract(u / 0.12) < 0.14 || abs(fv - yy - wH * 0.5) < 0.024 / fh)) { cJan = ${L('#26282a')}; vidro = 0.0; }
          // moldura de arenito vermelho (casas antigas da cidade velha) e peitoril
          float bm = 0.11 / cw, bv = 0.11 / fh;
          float temMold = mat < 0.5 ? (centro > 0.5 ? step(hA, 0.6) : grund > 0.5 ? 1.0 : ep > 2.5 ? step(hA, 0.15) : 0.0) : 0.0;
          float inM = step(x0 - bm, fu) * step(fu, 1.0 - x0 + bm) * step(yy - bv, fv) * step(fv, yy + wH + bv);
          if (temMold > 0.5 && inM > 0.5 && tem < 0.5) { cJan = (grund > 0.5 ? cPedra : ${L('#96594a')}) * (0.88 + 0.22 * fhn(vec2(u, v) * 6.0)); tem = 1.0; }
          float peit = step(yy - 0.05, fv) * step(fv, yy) * step(x0 - 0.04, fu) * step(fu, 1.0 - x0 + 0.04) * step(0.5, fino);
          if (peit > 0.5 && tem < 0.5) { cJan = ${L('#cfc8bb')}; tem = 1.0; }
          float borda = temMold > 0.5 ? bm + 0.01 : 0.01;
          // peitoril (8 cm para fora), moldura (4 cm) e, nas casas de 1900, a cornija sobre a janela (14 cm): cor e sombra
          if (perto > 0.0 && tem < 0.5 && (temMold > 0.5 || fv < yy)) {
            vec2 pm = vec2(u - ci * cw, fv * fh), jl = vec2(x0 * cw, yy * fh), jh = vec2((1.0 - x0) * cw, (yy + wH) * fh);
            float sb = fsomb(pm, solS * 0.08, vec2(jl.x - 0.08, jl.y - 0.08), vec2(jh.x + 0.08, jl.y));
            if (temMold > 0.5) sb = max(sb, 0.8 * fsomb(pm, solS * 0.04, jl - 0.11, jh + 0.11));
            if (grund > 0.5 && hT > 0.35 && (ri > 0.5 && ri < 2.5)) {
              vec2 cl = vec2(jl.x - 0.2, jh.y + 0.14), ch = vec2(jh.x + 0.2, jh.y + 0.27);
              if (all(greaterThan(pm, cl)) && all(lessThan(pm, ch))) { cJan = cPedra * mix(0.86, 1.08, step(cl.y + 0.07, pm.y)); tem = 1.0; }
              else sb = max(sb, fsomb(pm, solS * 0.14, cl, ch));
            }
            fachSomb = max(fachSomb, sb * perto * (1.0 - tem));
          }
          // venezianas de madeira (casas antigas de reboco): verde-acinzentadas, azuis e cinzas, não o verde saturado
          // fachada lida de foto sem cor de veneziana (ven) é fachada sem venezianas (Blaues Haus, Alte Universität…)
          float temVen = mat < 0.5 && (venFoto > 0.5 || (janFoto < 0.5 && antigo > 0.5 && fh21(vec2(vPidF, 31.0)) > 0.42)) ? 1.0 : 0.0;
          float k = fh21(vec2(vPidF, 32.0));
          vec3 cs = venFoto > 0.5 ? venCor : k < 0.35 ? ${L('#7d9484')} : k < 0.6 ? ${L('#6f7d73')} : k < 0.75 ? ${L('#5a8a9a')} : k < 0.92 ? ${L('#8f9290')} : ${L('#6b5444')};
          cs *= 1.0 - 0.18 * smoothstep(0.35, 0.65, abs(fract(fv * fh / 0.07) - 0.5)) * fino;
          if (temVen > 0.5) {
            float sw = min(0.5 - x0, x0 - borda);
            float inS = (step(x0 - borda - sw, fu) * step(fu, x0 - borda) + step(1.0 - x0 + borda, fu) * step(fu, 1.0 - x0 + borda + sw)) * step(yy, fv) * step(fv, yy + wH);
            if (inS > 0.5 && tem < 0.5) { cJan = cs; tem = 1.0; }
            // algumas fechadas: as duas folhas sobre o vidro
            if (fh21(vec2(ci, ri) + vPidF * 3.1) > 0.82 && inW > 0.5) { cJan = mix(cs, cs * 0.7, step(abs(fu - 0.5), 0.008)); vidro = 0.0; }
          }
          // persiana de enrolar externa (prédios do século XX): vinho, marrom-bege ou cinza; parte das janelas meio baixada
          float hR = fh21(vec2(vPidF, 61.0));
          float temRol = temVen < 0.5 && venFoto < 0.5 && fita < 0.5 && abs(mat - 1.0) > 0.5 && jdim < 0.5
            && ((ep > 0.5 && ep < 1.5 && hR < 0.6) || (ep > 1.5 && ep < 2.5 && hR < 0.4) || (ep < 0.5 && hR < 0.2)) ? 1.0 : 0.0;
          if (temRol > 0.5 && inG > 0.5) {
            float kr = fh21(vec2(vPidF, 62.0)), r = fh21(vec2(ci, ri) + vPidF * 1.7);
            vec3 cr = kr < 0.25 ? ${L('#b03040')} : kr < 0.6 ? ${L('#8a6a58')} : kr < 0.9 ? ${L('#8d9093')} : ${L('#c8c6bf')};
            float desc = r < 0.5 ? 0.0 : r < 0.78 ? mix(0.25, 0.6, fract(r * 9.0)) : r < 0.9 ? 1.0 : 0.1;
            if (yy + wH - fv < desc * wH) { cJan = cr * (1.0 - 0.16 * step(0.72, fract(fv * fh / 0.05)) * fino); vidro = 0.0; }
          }
          // guarda-corpo de ferro das porta-janelas
          if (janela2 > 0.5 && ri > 0.5 && inW > 0.5 && fv * fh < y0 * fh + 0.95 && perto > 0.2) {
            float yg = fv * fh - y0 * fh, barra = max(step(fract(u / 0.11), 0.2), max(step(0.9, yg), step(yg, 0.06)));
            cJan = mix(cJan, ${L('#2b2d30')}, barra * (0.35 + 0.65 * fino)); vidro *= 1.0 - barra * fino;
          }
          // parapeito colorido sob as janelas dos blocos de 1950–89
          if (ep > 0.5 && ep < 1.5 && mat < 0.5 && semFoto > 0.5 && hS < 0.22 && tem < 0.5 && fu > x0 && fu < 1.0 - x0 && fv < yy - 0.06)
            parede *= hT < 0.35 ? vec3(0.80, 0.88, 0.95) : hT < 0.7 ? vec3(0.95, 0.86, 0.72) : vec3(0.84, 0.90, 0.82);
          // enxaimel: baldrame e frechal em cada andar, montantes ao lado das janelas e escoras cruzadas sob o peitoril
          float vigaF = 1.0 - smoothstep(0.03, 0.08, lw); // vigas de 16 cm: de longe viravam barras cintilando
          if (enxaimel * vigaF > 0.0 && ri > 0.5 && tem < 0.5) {
            float px = min(fu, 1.0 - fu) * cw, py = fv * fh, vig = max(step(py, 0.16), step(fh - py, 0.1));
            vig = max(vig, max(step(px, 0.08), step(abs(px - x0 * cw + 0.08), 0.08)));
            vig = max(vig, step(abs(py - y0 * fh + 0.1), 0.06));
            float esc = py / max(y0 * fh, 0.2); if (esc < 1.0) vig = max(vig, step(abs(px / max(x0 * cw, 0.2) - esc), 0.13));
            if (vig > 0.5) { cJan = ${L('#54402f')} * (0.85 + 0.3 * fhn(vec2(u * 2.0, v * 9.0))); tem = vigaF; }
          }
          // escorrido de chuva sob o peitoril: listras verticais mais escuras que somem para baixo
          if (tem < 0.5 && ri > 0.5 && fu > x0 && fu < 1.0 - x0 && fv < yy) {
            float esc = (1.0 - smoothstep(0.0, 0.45, yy - fv)) * smoothstep(0.35, 0.8, fhn(vec2(u * 14.0, v * 0.7) + wseed * 3.0));
            parede *= 1.0 - 0.13 * esc * (1.0 - smoothstep(0.03, 0.08, lw));
          }
        }
        if (soco > 0.5) {
          // soco de 50 cm: arenito vermelho na cidade velha, pedra cinza nas outras casas antigas
          float rb = floor(v / 0.25), bj = u / 0.7 + 0.5 * mod(rb, 2.0);
          float j = smoothstep(0.0, 0.07, fract(bj)) * smoothstep(0.0, 0.1, fract(v / 0.25));
          vec3 cSoco = centro > 0.5 && hB < 0.85 ? ${L('#845548')} : ${L('#8a857c')};
          cJan = cSoco * mix(0.8, 1.0, j) * (0.9 + 0.2 * fh21(vec2(floor(bj), rb))); tem = 1.0; vidro = 0.0;
        }
        // escorrido sob o beiral (o telhado pinga na parede): faixa irregular mais escura no alto
        if (mat < 2.5 && hW - v < 1.4) parede *= 1.0 - 0.10 * (1.0 - smoothstep(0.0, 1.4, hW - v)) * smoothstep(0.3, 0.7, fhn(vec2(u * 3.0, 1.0) + wseed));
        // cornija sob o beiral, cordão entre andares, cunhais e térreo com fiadas (relevo do prédio inteiro)
        if (perto > 0.0 && antigo > 0.5 && mat < 1.5 && enxaimel < 0.5 && semFoto > 0.5) {
          float dTopo = hW - v, cn = grund > 0.5 ? 0.42 : 0.2, sn = grund > 0.5 ? 0.32 : 0.14, sb = 0.0;
          if (hW > 5.0) {
            if (dTopo < cn && dTopo > -0.02) { // três filetes, o de cima mais saliente
              float fl = floor(dTopo / cn * 3.0); cJan = (grund > 0.5 ? cPedra : parede * 1.05) * (fl < 0.5 ? 1.05 : fl < 1.5 ? 0.86 : 0.95); tem = mix(tem, 1.0, perto); vidro *= 1.0 - perto; soco = 0.0;
            } else { float al = max(solS.y, 0.0) * sn; sb = 1.0 - smoothstep(al, al + 0.04 + lw, dTopo - cn); if (al < 0.02) sb = 0.0; parede *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.5, dTopo - cn)); }
          }
          if (grund > 0.5 && nF > 1.5) {
            float yc = ehLoja > 0.5 ? h0 : fh, dc = yc - v; // cordão sobre o térreo
            if (dc < 0.0 && dc > -0.2 && tem < 0.5) { cJan = cPedra * mix(0.88, 1.06, step(dc, -0.1)); tem = perto; }
            else if (dc > 0.0) { float al = max(solS.y, 0.0) * 0.1; sb = max(sb, (1.0 - smoothstep(al, al + 0.02 + lw, dc)) * step(0.02, al)); }
            float yq = v / 0.36, lq = mod(floor(yq), 2.0) < 0.5 ? 0.62 : 0.4, uq = min(u, len - u);
            float jq = 1.0 - smoothstep(0.05, 0.1, min(fract(yq), 1.0 - fract(yq)));
            if (hT < 0.55 && uq < lq && len > 6.0 && tem < 0.5) { cJan = cPedra * (1.0 - 0.22 * jq * perto) * (0.94 + 0.1 * fh21(vec2(floor(yq), hS))); tem = perto; }
            else if (ri < 0.5 && ehLoja < 0.5 && hT > 0.3 && tem < 0.5) parede *= 1.0 - 0.2 * jq * perto;
          }
          fachSomb = max(fachSomb, sb * perto);
        }
        // reboco remendado e manchado: placas de outro tom e o pé da parede encardido, irregular
        if (mat < 0.5 && ep > 0.5 && perto * semFoto > 0.0) {
          float mz = fhn(vec2(u, v) * 0.6 + wseed * 71.0);
          parede *= 1.0 - 0.07 * perto * smoothstep(0.62, 0.67, mz);
          if (v < 1.5) parede *= 1.0 - 0.16 * perto * (1.0 - smoothstep(0.15, 0.5 + 0.9 * fhn(vec2(u * 1.3, wseed * 9.0)), v));
        }
        // lintel/cordão entre andares nas casas de reboco
        if (mat < 0.5 && fv < 0.035 && ri > 0.5 && tem < 0.5) parede *= 0.93;
        // faixas de andar de longe (2026-12-09, o Living Utrecht): quando a janela já virou média, o prédio ainda mostra os
        // andares como faixas, uma linha escura na laje de cada um (larga o bastante para caber num pixel)
        if (dist < 0.9 && ri > 0.5) { float bw = clamp(lw * 1.4 / max(fh, 1.0), 0.05, 0.3); parede *= 1.0 - 0.2 * (1.0 - dist) * (1.0 - smoothstep(bw * 0.6, bw, fv)); }
        // cor por distância: de longe a janela vira uma média escura
        vec3 saida = mix(parede, cJan, tem * (0.35 + 0.65 * dist));
        if (tem > 0.5 && dist < 0.5) saida = mix(parede * 0.84, saida, dist * 2.0);
        diffuseColor.rgb = saida;
        // vidro: reflete o céu e a fileira de casas em frente (luz-ceu.js). Cada folha fica num ângulo um pouco diferente (o
        // vidro nunca está no prumo), e é isso que faz uma fachada de verdade faiscar janela por janela
        fachRefl.a *= vidro;
        if (fachRefl.a > 0.0) {
          float hv = fh21(vec2(ci + step(0.5, fu) * 0.5, ri) + vPidF * 2.3 + wseed);
          vec3 nV = normalize(nPar + eU * (hv - 0.5) * 0.07 + vec3(0.0, (fract(hv * 17.0) - 0.5) * 0.05, 0.0));
          float cV = clamp(dot(nV, olhoP), 0.0, 1.0);
          fachRefl.rgb = ceuRefl(reflect(-olhoP, nV), clamp(0.55 - 0.028 * v, 0.06, 0.5)) * (0.09 + 0.91 * pow(1.0 - cV, 5.0));
          fachRefl.a *= 0.4 + 0.6 * dist;
        }
        fachJan = vidro * fachInt; // à noite a sala acesa: teto e fundo claros, assoalho e laterais mais escuros
        fachSomb *= smoothstep(0.04, 0.12, solP.z) * (1.0 - uNoite);
        if (tem > 0.5 && soco < 0.5) fachBump = 0.0;
        fachAcesa = step(fachLoja > 0.5 ? 0.12 : 0.55, fh21(vec2(ci, ri) + vPidF * 0.618 + wseed * 3.1));
      } else {
        diffuseColor.rgb = parede;
      }
    }
  }`;

  const GLSL_BUMP = `#include <normal_fragment_maps>
  if (fachBump > 0.0) {
    vec3 sx = normalize(dFdx(-vViewPosition)), sy = normalize(dFdy(-vViewPosition));
    vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1);
    vec2 dh = vec2(dFdx(fachH), dFdy(fachH)) * fachBump;
    normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2));
  }`;

  const GLSL_NOITE = `#include <emissivemap_fragment>
  totalEmissiveRadiance += fachRefl.rgb * fachRefl.a * (1.0 - 0.5 * uNoite);
  if (uNoite > 0.01 && (fachJan > 0.0 || fachLetr > 0.0)) {
    // vitrine: luz quente de loja (#ffd9a0), mais fraca que a de casa (o vidro é grande e o bloom estourava em branco); letras do letreiro acesas; Morgestraich: tudo apagado
    vec3 corLuz = mix(vec3(1.0, 0.60, 0.25), ${L('#ffd9a0')}, fachLoja);
    // janelas e vitrines 40% mais fracas (2026-12-15): de cima viravam blocos brancos com halo de bloom
    totalEmissiveRadiance += (corLuz * fachJan * fachAcesa * mix(0.9, 0.45, fachLoja) + vec3(0.55, 0.51, 0.45) * fachLetr) * uNoite * (1.0 - uApagao);
  }`;

  return {
    atributos, malhas, ganchos, stats: { paredes: grupos.length, lojas: grupos.filter((g) => g.loja).length, toldos: toldosLoja.length, telhados: gTelhado.length, chamines: chamines.length, trapeiras: trapeiras.length },
    // chamado de dentro do onBeforeCompile do material dos prédios (depois de injetar do cidade.js)
    injetar(shader) {
      injetarLuzPostes(shader); // luz dos postes nas paredes (luz-postes.js)
      Object.assign(shader.uniforms, LC);
      shader.uniforms.uFachada = U.uFachada; shader.uniforms.uJanelas = U.uJanelas;
      shader.uniforms.uTelhaDetalhe = U.uTelhaDetalhe; shader.uniforms.uFotoTelhado = U.uFotoTelhado;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 fa; attribute vec4 fb; varying vec4 vFa; flat varying vec4 vFb; flat varying float vPidF;')
        .replace('#include <project_vertex>', 'vFa = fa; vFb = fb; vPidF = pid;\n#include <project_vertex>');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec4 vFa; flat varying vec4 vFb; flat varying float vPidF; uniform float uFachada; uniform float uJanelas; uniform float uTelhaDetalhe; uniform float uFotoTelhado;\n${GLSL_CEU}\n${GLSL_LETRAS}\n${GLSL_FUNCOES}`)
        .replace('#include <color_fragment>', GLSL_COR)
        .replace('#include <normal_fragment_maps>', GLSL_BUMP)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directDiffuse *= 1.0 - 0.9 * fachSomb;') // sombra das molduras, cornijas e vergas: só na luz direta
        // a grade de janelas acesas antiga (2,7 x 3,2 m) dá lugar à grade real das fachadas
        .replace('if (uNoite > 0.01 && vEstado < 0.5) {', 'if (false) {')
        .replace('#include <emissivemap_fragment>', GLSL_NOITE);
    },
  };
}
