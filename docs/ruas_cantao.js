// Ruas desenhadas no cantão fora do recorte (2026-12-06; script/ruas_cantao.py): por quadrado de 1 km, junto com o
// relevo fino e a foto (carregarQuadrado em cidade.js), e soltas com ele.
// - asfalto, calçada e leito do bonde: máscara r_<k>.webp pintada no shader do próprio relevo (como chao.js no centro),
//   então não há z-fighting nem draw call a mais;
// - meio-fio e trilhos (bitola métrica): uma malha só por quadrado, apoiada na malha do relevo já desenhada (não no
//   raster, que difere dela em até 0,6 m), amostrada a cada metro; some de longe (LOD).
// - faixas pintadas (2026-12-06): linhas de faixa brancas tracejadas, ciclofaixas amarelas e faixas de pedestres amarelas
//   (as da Suíça), em fitas finas logo acima do chão, com polygonOffset; paralelepípedo (OSM surface=sett) no shader;
// - postes e fio do bonde ao longo dos trilhos, como chao.js no centro;
// - pontes (pontes.json, script/pontes_cantao.py): tabuleiro de concreto com a rua por cima, guarda-corpo, pilares e os
//   trilhos nas do bonde; cada ponte vai com o quadrado do meio dela.
// vestirQuadrado(m, qd, pos, idx, borda): m = malha do relevo do quadrado, qd = item de terreno.json, pos/idx = os
// vértices e triângulos dela, borda(x, z) = altura do relevo do recorte junto à borda dele (ou null), para os trilhos
// que atravessam a fresta entre as duas malhas. m.userData.soltar() libera a máscara e as malhas (ao descartar o quadrado).
import * as THREE from 'three';
import { tarefa } from './carga.js'; // máscara e linhas baixadas e decodificadas nos workers de carga
import { baixaJSON } from './rede.js';

const BASE = 'data/cantao/';
let indice = null;
// índices com nova tentativa (rede.js); se ainda assim falharem, o próximo quadrado pede de novo (antes ficava sem ruas
// e sem pontes até recarregar a página)
const ind = () => (indice ??= baixaJSON(BASE + 'ruas.json').catch(() => { indice = null; return null; })
  .then((j) => new Map((j?.quadrados ?? []).map((q) => [q.k, q]))));
const matLinhas = new THREE.MeshLambertMaterial({ vertexColors: true });
const C_MEIO_FIO = new THREE.Color(0x9a948a), C_TRILHO = new THREE.Color(0x8b8e92), C_POSTE = new THREE.Color(0x9a9a98);
const C_BRANCO = new THREE.Color(0xd8d6cf), C_AMARELO = new THREE.Color(0xd9b21c);
const LONGE = 700; // m: além disso o meio-fio e os trilhos não aparecem
// pintura: logo acima do chão, puxada para a frente no teste de profundidade (como decalque), e some antes (LOD)
const matPintura = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: THREE.DoubleSide });
const LONGE_PINTURA = 380;
const matFio = new THREE.LineBasicMaterial({ color: 0x2a2622 });
const matPonte = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
// pontes do cantão (script/pontes_cantao.py): uma vez só, para os quadrados e para a e-bike (jogo.js)
let pontesP = null;
export const pontes = () => (pontesP ??= baixaJSON(BASE + 'pontes.json').catch(() => { pontesP = null; return null; }).then((j) => (j?.pontes ?? []).map((p) => {
  const n = p.c.length / 3, x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
  for (let i = 0; i < n; i++) { x[i] = p.c[i * 3] / 10; y[i] = p.c[i * 3 + 1] / 10; z[i] = p.c[i * 3 + 2] / 10; }
  return { t: p.t, w: p.w, l: p.l, x, y, z, n, mx: x[n >> 1], mz: z[n >> 1] };
})));
export const estat = { quadrados: 0, bytes: 0, tris: 0, pontes: 0, pinturas: 0 };
if (typeof window !== 'undefined') window.ruasCantao = estat;

// altura da malha do quadrado numa grade de 1 m (cm, Int16), consultada com interpolação bilinear; onde a malha não cobre,
// borda(x, z) (o relevo do recorte, na fresta junto a ele), senão null
function grade(pos, idx, x0, z0, borda = null) {
  const G = 1001, VAZIO = -32768, g = new Int16Array(G * G).fill(VAZIO);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, d = idx[t + 2] * 3;
    const ax = pos[a] - x0, az = pos[a + 2] - z0, bx = pos[b] - x0, bz = pos[b + 2] - z0, dx = pos[d] - x0, dz = pos[d + 2] - z0;
    const den = (bz - dz) * (ax - dx) + (dx - bx) * (az - dz);
    if (Math.abs(den) < 1e-9) continue;
    const i0 = Math.max(0, Math.floor(Math.min(ax, bx, dx))), i1 = Math.min(G - 1, Math.ceil(Math.max(ax, bx, dx)));
    const j0 = Math.max(0, Math.floor(Math.min(az, bz, dz))), j1 = Math.min(G - 1, Math.ceil(Math.max(az, bz, dz)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const l1 = ((bz - dz) * (i - dx) + (dx - bx) * (j - dz)) / den, l2 = ((dz - az) * (i - dx) + (ax - dx) * (j - dz)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      g[j * G + i] = Math.round((l1 * pos[a + 1] + l2 * pos[b + 1] + l3 * pos[d + 1]) * 100);
    }
  }
  return (x, z) => {
    const fx = Math.min(G - 1.001, Math.max(0, x - x0)), fz = Math.min(G - 1.001, Math.max(0, z - z0)), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const w = [[i, j, (1 - u) * (1 - v)], [i + 1, j, u * (1 - v)], [i, j + 1, (1 - u) * v], [i + 1, j + 1, u * v]];
    let s = 0, p = 0;
    for (const [a, b, k] of w) { const y = g[b * G + a]; if (y !== VAZIO) { s += y * k; p += k; } }
    return p > 0.999 ? s / 100 : (borda?.(x, z) ?? (p > 1e-4 ? s / p / 100 : null));
  };
}

// fita de seção larg × (y0..y1) ao longo de pts [[x, z]...]: lado esquerdo, topo e lado direito; y = altura do chão
function fita(P, C, I, pts, alt, larg, y0, y1, cor, desloc = 0) {
  const n = pts.length, base = P.length / 3; let ok = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
    const cx = pts[i][0] - tz * desloc, cz = pts[i][1] + tx * desloc, nx = (-tz * larg) / 2, nz = (tx * larg) / 2, y = alt[i];
    P.push(cx - nx, y + y0, cz - nz, cx - nx, y + y1, cz - nz, cx + nx, y + y1, cz + nz, cx + nx, y + y0, cz + nz);
    for (let k = 0; k < 4; k++) C.push(cor.r, cor.g, cor.b);
  }
  for (let i = 0; i < n - 1; i++) {
    const o = base + i * 4, p = o + 4;
    for (const [a, b] of [[0, 1], [1, 2], [2, 3]]) { I.push(o + a, p + a, o + b, o + b, p + a, p + b); ok += 2; }
  }
  return ok;
}

// polilinha a cada ~1 m, com as alturas da malha; corta onde a malha falta
function amostrar(c, alt) {
  const trechos = []; let cur = [], ys = [];
  const fecha = () => { if (cur.length > 1) trechos.push([cur, ys]); cur = []; ys = []; };
  for (let i = 0; i < c.length - 1; i++) {
    const [ax, az] = c[i], [bx, bz] = c[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n, y = alt(x, z);
      if (y === null) { fecha(); continue; }
      cur.push([x, z]); ys.push(y);
    }
  }
  fecha();
  return trechos;
}

function linhasDe(buf, x0, z0) {
  // 'RC1': meios-fios e trilhos; 'RC2': mais as pinturas (u16 tipo antes de cada linha)
  const dv = new DataView(buf), v2 = dv.getUint8(2) === 0x32, nmf = dv.getUint16(4, true), ntr = dv.getUint16(6, true), npi = v2 ? dv.getUint16(8, true) : 0, s = 1000 / 65535;
  let o = v2 ? 10 : 8; const ler = () => { const n = dv.getUint16(o, true); o += 2; const c = []; for (let k = 0; k < n; k++, o += 4) c.push([x0 + dv.getUint16(o, true) * s, z0 + dv.getUint16(o + 2, true) * s]); return c; };
  const mf = [], tr = [], pin = [];
  for (let i = 0; i < nmf; i++) mf.push(ler());
  for (let i = 0; i < ntr; i++) tr.push(ler());
  for (let i = 0; i < npi; i++) { const t = dv.getUint16(o, true); o += 2; pin.push({ t, c: ler() }); }
  return { mf, tr, pin };
}

// pedaços de uma polilinha [[x, z]...] ligados a cada `on` m e desligados a cada `off` m (tracejado)
function tracejar(c, on, off, fase = 0) {
  const out = [], ciclo = on + off; let s = fase, cur = null;
  for (let i = 0; i < c.length - 1; i++) {
    const [ax, az] = c[i], [bx, bz] = c[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 1e-6) continue;
    let t = 0;
    while (t < L - 1e-6) {
      const m = s % ciclo, liga = m < on, dt = Math.min((liga ? on : ciclo) - m, L - t);
      if (liga) {
        const p0 = [ax + ((bx - ax) * t) / L, az + ((bz - az) * t) / L], p1 = [ax + ((bx - ax) * (t + dt)) / L, az + ((bz - az) * (t + dt)) / L];
        if (!cur) { cur = [p0]; out.push(cur); }
        cur.push(p1);
      } else cur = null;
      t += dt; s += dt;
    }
  }
  return out.filter((p) => p.length > 1);
}

// fita chata (decalque) de largura larg ao longo de pts, a dy acima do chão
function decalque(P, C, I, pts, alt, larg, dy, cor) {
  const base = P.length / 3, n = pts.length, ys = [];
  for (const [x, z] of pts) { const y = alt(x, z); if (y === null) return 0; ys.push(y); }
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
    const nx = (-tz * larg) / 2, nz = (tx * larg) / 2, [x, z] = pts[i];
    P.push(x - nx, ys[i] + dy, z - nz, x + nx, ys[i] + dy, z + nz);
    C.push(cor.r, cor.g, cor.b, cor.r, cor.g, cor.b);
  }
  for (let i = 0; i < n - 1; i++) { const o = base + i * 2; I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  return (n - 1) * 2;
}

// faixas pintadas de um quadrado: 1 linha de faixa (branca, 3 m a cada 9 m), 2 ciclofaixa (amarela, 1 m a cada 2 m),
// 3 faixa de pedestres (listras amarelas de 0,5 m a cada 1 m, 4 m de comprimento, ao longo da travessia)
function pinturas(pin, alt) {
  const P = [], C = [], I = []; let nt = 0;
  const sub = (pts, passo) => { const out = []; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / passo)); for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]); } out.push(pts.at(-1)); return out; };
  for (const { t, c } of pin) {
    if (t === 1) for (const d of tracejar(c, 3, 6)) nt += decalque(P, C, I, sub(d, 1.5), alt, 0.13, 0.025, C_BRANCO);
    else if (t === 2) for (const d of tracejar(c, 1, 1)) nt += decalque(P, C, I, d, alt, 0.15, 0.025, C_AMARELO);
    else if (t === 3) {
      // cada listra: 0,5 m ao longo da travessia por 4 m na direção da rua
      for (const d of tracejar(c, 0.5, 0.5, 0.25)) {
        const a = d[0], b = d.at(-1), L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.2) continue;
        const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        nt += decalque(P, C, I, [[mx + uz * 2, mz - ux * 2], [mx, mz], [mx - uz * 2, mz + ux * 2]], alt, L, 0.03, C_AMARELO);
      }
    }
  }
  return { P, C, I, nt };
}

// postes e fio do bonde ao longo dos trilhos, como chao.js: postes de concreto a ±5,5 m do eixo a cada ~32 m (sem repetir
// num raio de 4 m: via dupla), fio de contato em zigue-zague a 5,4 m e cabo de suspensão de poste a poste a 6,6 m
const GEO_POSTE = (() => {
  const a = new THREE.CylinderGeometry(0.1, 0.16, 7.4, 8).translate(0, 3.7, 0), b = new THREE.CylinderGeometry(0.11, 0.1, 0.25, 8).translate(0, 7.5, 0);
  const pa = [...a.toNonIndexed().attributes.position.array, ...b.toNonIndexed().attributes.position.array];
  a.dispose(); b.dispose(); return pa;
})();
function catenaria(tr, alt, P, C, I, fios) {
  const visto = new Set(); let nt = 0;
  for (const c of tr) {
    const pts = []; // a cada ~2 m
    for (let i = 0; i < c.length - 1; i++) { const [ax, az] = c[i], [bx, bz] = c[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2)); for (let k = 0; k < n; k++) pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]); }
    pts.push(c.at(-1));
    const ys = pts.map(([x, z]) => alt(x, z));
    let acc = 0; const wire = [];
    for (let i = 0; i < pts.length; i++) {
      if (i) acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (ys[i] === null) { wire.push(null); continue; }
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, zig = 0.2 * Math.sin((acc / 32) * Math.PI);
      wire.push([pts[i][0] - ((b[1] - a[1]) / L) * zig, ys[i] + 5.4, pts[i][1] + ((b[0] - a[0]) / L) * zig]);
    }
    for (let i = 0; i < wire.length - 1; i++) if (wire[i] && wire[i + 1]) fios.push(...wire[i], ...wire[i + 1]);
    acc = 0;
    for (let i = 1; i < pts.length; i++) {
      acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (acc < 32 || ys[i] === null) continue;
      acc = 0;
      const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, lados = [];
      for (const sg of [1, -1]) {
        const px = b[0] + nx * 5.5 * sg, pz = b[1] + nz * 5.5 * sg, py = alt(px, pz);
        if (py === null) continue;
        lados.push([px, pz]);
        const key = `${Math.round(px / 4)}_${Math.round(pz / 4)}`;
        if (visto.has(key)) continue;
        visto.add(key);
        const base = P.length / 3;
        for (let k = 0; k < GEO_POSTE.length; k += 3) { P.push(GEO_POSTE[k] + px, GEO_POSTE[k + 1] + py, GEO_POSTE[k + 2] + pz); C.push(C_POSTE.r, C_POSTE.g, C_POSTE.b); I.push(base + k / 3); }
        nt += GEO_POSTE.length / 9;
      }
      if (lados.length === 2) {
        const ys2 = ys[i] + 6.6;
        fios.push(lados[0][0], ys2, lados[0][1], lados[1][0], ys2, lados[1][1]); // cabo de suspensão, de poste a poste
        if (wire[i]) fios.push(b[0], ys2, b[1], ...wire[i]);                    // pendural até o fio de contato
      }
    }
  }
  return nt;
}

// ---------- pontes ----------
// laje de concreto de 1 m com a pista por cima (asfalto, laje de pedestre ou o leito do bonde), bordas de 0,5 m com mureta
// de 25 cm e guarda-corpo metálico de 1,1 m (montantes a cada 2,5 m, travessa e corrimão), eixo tracejado nas pistas
// largas, pilares onde o vão passa de 4 m e, nas do bonde, os dois trilhos e o fio. y já vem do arquivo, na malha desenhada
const C_CONCRETO = new THREE.Color(0x8b877e), C_ASF = new THREE.Color(0x3a3a3c), C_LAJE = new THREE.Color(0x8a857c), C_LEITO = new THREE.Color(0x4a4744), C_GRADE = new THREE.Color(0x5d6266);
function caixaPts(P, C, I, pts, larg, y0, y1, cor, desloc = 0, faces = [[0, 1], [1, 2], [2, 3], [3, 0]], tampas = true) {
  // seção retangular larg × (y0..y1) ao longo de pts [[x, y, z]...]
  const n = pts.length, base = P.length / 3; let nt = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[2] - a[2]; const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
    const cx = pts[i][0] - tz * desloc, cz = pts[i][2] + tx * desloc, nx = (-tz * larg) / 2, nz = (tx * larg) / 2, y = pts[i][1];
    P.push(cx - nx, y + y0, cz - nz, cx - nx, y + y1, cz - nz, cx + nx, y + y1, cz + nz, cx + nx, y + y0, cz + nz);
    for (let k = 0; k < 4; k++) C.push(cor.r, cor.g, cor.b);
  }
  for (let i = 0; i < n - 1; i++) {
    const o = base + i * 4, p = o + 4;
    for (const [a, b] of faces) { I.push(o + a, p + a, o + b, o + b, p + a, p + b); nt += 2; }
  }
  if (tampas) for (const o of [base, base + (n - 1) * 4]) { I.push(o, o + 1, o + 2, o, o + 2, o + 3, o, o + 2, o + 1, o, o + 3, o + 2); nt += 4; }
  return nt;
}
function ponteGeo(p, P, C, I, fios, chaoDe) {
  const pts = []; // a cada ~2 m, y interpolado
  for (let i = 0; i < p.n - 1; i++) {
    const L = Math.hypot(p.x[i + 1] - p.x[i], p.z[i + 1] - p.z[i]), n = Math.max(1, Math.ceil(L / 2));
    for (let k = 0; k < n; k++) { const f = k / n; pts.push([p.x[i] + (p.x[i + 1] - p.x[i]) * f, p.y[i] + (p.y[i + 1] - p.y[i]) * f, p.z[i] + (p.z[i + 1] - p.z[i]) * f]); }
  }
  pts.push([p.x[p.n - 1], p.y[p.n - 1], p.z[p.n - 1]]);
  if (pts.length < 2) return 0;
  const w = p.w, borda = 0.5, larg = w + 2 * borda; let nt = 0;
  const pista = p.t === 'tram' ? C_LEITO : p.t === 'cal' ? C_LAJE : C_ASF;
  nt += caixaPts(P, C, I, pts, larg, -1.0, -0.06, C_CONCRETO);                  // laje
  nt += caixaPts(P, C, I, pts, w, -0.1, 0.0, pista, 0, [[1, 2]], false);         // pista (só o topo)
  for (const sg of [-1, 1]) {
    const d = sg * (w / 2 + borda / 2);
    nt += caixaPts(P, C, I, pts, borda, -0.1, 0.25, C_CONCRETO, d);             // mureta
    nt += caixaPts(P, C, I, pts, 0.06, 1.02, 1.1, C_GRADE, d, undefined, false); // corrimão
    nt += caixaPts(P, C, I, pts, 0.03, 0.55, 0.59, C_GRADE, d, undefined, false); // travessa do meio
  }
  let acc = 2.5; // montantes do guarda-corpo
  for (let i = 1; i < pts.length; i++) {
    acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]);
    if (acc < 2.5) continue; acc = 0;
    const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, tx = (b[0] - a[0]) / L, tz = (b[2] - a[2]) / L;
    for (const sg of [-1, 1]) {
      const d = sg * (w / 2 + borda / 2), cx = b[0] - tz * d, cz = b[2] + tx * d;
      nt += caixaPts(P, C, I, [[cx - tx * 0.03, b[1], cz - tz * 0.03], [cx + tx * 0.03, b[1], cz + tz * 0.03]], 0.06, 0.25, 1.05, C_GRADE, 0, [[0, 1], [1, 2], [2, 3], [3, 0]], false);
    }
  }
  if (p.t === 'asf' && w >= 6) { // eixo tracejado: cada traço segue a cota do tabuleiro
    const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]));
    const yEm = (x, z) => { let bi = 0, bd = 1e18; for (let i = 0; i < pts.length; i++) { const dd = (pts[i][0] - x) ** 2 + (pts[i][2] - z) ** 2; if (dd < bd) { bd = dd; bi = i; } } return pts[bi][1]; };
    for (const d of tracejar(pts.map((q) => [q[0], q[2]]), 3, 6)) nt += caixaPts(P, C, I, d.map(([x, z]) => [x, yEm(x, z) + 0.008, z]), 0.13, 0, 0.004, C_BRANCO, 0, [[1, 2]], false);
  }
  if (p.t === 'tram') {
    for (const lado of [-0.5, 0.5]) nt += caixaPts(P, C, I, pts, 0.065, -0.03, 0.04, C_TRILHO, lado, [[0, 1], [1, 2], [2, 3]], false);
    for (let i = 0; i < pts.length - 1; i++) fios.push(pts[i][0], pts[i][1] + 5.4, pts[i][2], pts[i + 1][0], pts[i + 1][1] + 5.4, pts[i + 1][2]);
  }
  acc = 0; // pilares a cada ~25 m onde o tabuleiro passa de 4 m sobre o chão (a malha do quadrado)
  for (let i = 1; i < pts.length - 1; i++) {
    acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]);
    if (acc < 25) continue;
    const g = chaoDe(pts[i][0], pts[i][2]); if (g === null || pts[i][1] - g < 4) continue;
    acc = 0;
    const a = pts[i - 1], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, tx = (b[0] - a[0]) / L, tz = (b[2] - a[2]) / L;
    nt += caixaPts(P, C, I, [[pts[i][0] - tx * 0.6, g - 1.5, pts[i][2] - tz * 0.6], [pts[i][0] + tx * 0.6, g - 1.5, pts[i][2] + tz * 0.6]], Math.max(1.2, w * 0.55), 0, pts[i][1] - 1.0 - (g - 1.5), C_CONCRETO, 0, [[0, 1], [1, 2], [2, 3], [3, 0]], false);
  }
  return nt;
}

const VERT = (s) => s.replace('#include <common>', '#include <common>\nvarying vec2 vRuaP;')
  .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRuaP = (modelMatrix * vec4(position, 1.0)).xz;');
const FRAG = (s) => s.replace('#include <common>', `#include <common>
varying vec2 vRuaP; uniform sampler2D uRuaMasc; uniform vec2 uRuaQ;
float rhsh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rhsh(i), rhsh(i + vec2(1, 0)), f.x), mix(rhsh(i + vec2(0, 1)), rhsh(i + vec2(1, 1)), f.x), f.y); }`)
  .replace('#include <map_fragment>', `#include <map_fragment>
  { vec4 rm = texture2D(uRuaMasc, (vRuaP - uRuaQ) / 1000.0);
    float asf = rm.r, cal = rm.g, cobre = clamp(asf + cal, 0.0, 1.0);
    if (cobre + rm.b > 0.003) {
      float dist = length(vViewPosition), perto = 1.0 - smoothstep(35.0, 170.0, dist), mancha = rnoise(vRuaP * 0.18 + 3.1) * 0.6 + rnoise(vRuaP * 0.4) * 0.4;
      vec3 foto = diffuseColor.rgb; float fotoLum = dot(foto, vec3(0.299, 0.587, 0.114));
      // cores lineares do centro (chao.js): asfalto com grão e manchas largas; calçada de lajes de 60 cm
      vec3 cAsf = vec3(0.075, 0.075, 0.08) * (0.82 + 0.3 * mancha + (rhsh(floor(vRuaP * 14.0)) - 0.5) * 0.18 * perto);
      vec2 lp = vRuaP / 0.6, lf = fract(lp);
      float jl = 1.0 - smoothstep(0.0, 0.035, min(min(lf.x, 1.0 - lf.x), min(lf.y, 1.0 - lf.y)));
      vec3 cCal = vec3(0.26, 0.25, 0.235) * (0.9 + 0.2 * rhsh(floor(lp)) * perto + 0.12 * mancha);
      cCal = mix(cCal, cCal * 0.7, jl * perto);
      vec3 cRua = (cAsf * asf + cCal * cal) / max(asf + cal, 1e-3);
      // paralelepípedo (A = 1 − cobertura / 2): fileiras desencontradas de pedras de ~16 x 11 cm, como no centro (chao.js)
      float pedra = clamp((1.0 - rm.a) * 2.0, 0.0, 1.0);
      if (pedra > 0.01) {
        vec2 pp = vRuaP / vec2(0.17, 0.115); float fil = floor(pp.y); pp.x += rhsh(vec2(fil, 3.0)) * 8.0;
        vec2 cel = floor(pp), fr = fract(pp);
        float junta = 1.0 - smoothstep(0.0, 0.16, min(min(fr.x, 1.0 - fr.x) * 0.7, min(fr.y, 1.0 - fr.y)));
        vec3 cPav = mix(vec3(0.12, 0.118, 0.115), vec3(0.22, 0.205, 0.19), rhsh(cel)) * (0.85 + 0.25 * mancha);
        cPav = mix(cPav, cPav * 0.45, junta * perto);
        cPav = mix(cPav, vec3(0.17, 0.162, 0.155) * (0.9 + 0.2 * mancha), 1.0 - perto);
        cRua = mix(cRua, cPav, pedra);
      }
      // a foto segue mandando no tom (sombras, manchas, faixas pintadas): mais de longe, menos de perto
      vec3 rua = mix(cRua, cRua * (0.62 + fotoLum * 0.7), mix(0.6, 0.2, perto));
      diffuseColor.rgb = mix(diffuseColor.rgb, rua, cobre * 0.9);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.098, 0.095) * (0.9 + 0.2 * mancha), rm.b * 0.7);
    }
  }`);

export async function vestirQuadrado(m, qd, pos, idx, borda = null) {
  const item = (await ind()).get(qd.k), lista = await pontes();
  const minhas = lista.filter((p) => p.mx >= qd.x0 && p.mx < qd.x0 + 1000 && p.mz >= qd.z0 && p.mz < qd.z0 + 1000);
  let alt = null; const altQ = () => (alt ??= grade(pos, idx, qd.x0, qd.z0, borda));
  m.userData.alt = (x, z) => altQ()(x, z); // a altura desta malha (fachadas dos blocos do cantão, cidade.js)
  if (!item && !minhas.length) return;
  // máscara como ImageBitmap sem pré-multiplicar nem converter cor (o canal A é dado: o paralelepípedo), decodificada fora
  const abs = (u) => new URL(u, location.href).href;
  const [bmp, buf] = item ? await Promise.all([
    tarefa('imagem', { url: abs(`${BASE}r_${qd.k}.webp`) }).then((x) => x.bmp).catch(() => null),
    tarefa('bin', { url: abs(`${BASE}r_${qd.k}.bin`) }).catch(() => null),
  ]) : [null, null];
  const tex = bmp ? new THREE.Texture(bmp) : null;
  if (tex) tex.onUpdate = () => bmp.close?.(); // na GPU basta
  const soltos = [];
  // um LOD por malha: o que só vale de perto
  const lodDe = (g, mat, longe, nome, fios = null) => {
    const malha = new THREE.Mesh(g, mat); malha.name = nome; malha.receiveShadow = true;
    const lod = new THREE.LOD(); lod.position.copy(g.boundingSphere.center); malha.position.copy(g.boundingSphere.center).negate();
    const perto = new THREE.Group(); perto.add(malha);
    if (fios) { const lf = new THREE.LineSegments(fios, matFio); lf.position.copy(malha.position); lf.name = `${nome} (fio)`; perto.add(lf); soltos.push(fios); }
    lod.addLevel(perto, 0); lod.addLevel(new THREE.Object3D(), longe + g.boundingSphere.radius);
    m.add(lod); soltos.push(g); return malha;
  };
  const malhaDe = (P, C, I) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setIndex(P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1)); g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  };
  const geoFios = (F) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(F, 3)); return g; };
  if (tex) {
    tex.flipY = false; tex.premultiplyAlpha = false; tex.colorSpace = THREE.NoColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; tex.needsUpdate = true;
    const mat = m.material, U = { uRuaMasc: { value: tex }, uRuaQ: { value: new THREE.Vector2(qd.x0, qd.z0) } };
    // encadeia o que já houver no material (sombra em cascata, neve), como ceu.js e cidade.js fazem
    const antes = mat.onBeforeCompile, chave = mat.customProgramCacheKey();
    mat.onBeforeCompile = function (s, r) { antes.call(this, s, r); Object.assign(s.uniforms, U); s.vertexShader = VERT(s.vertexShader); s.fragmentShader = FRAG(s.fragmentShader); };
    mat.customProgramCacheKey = () => `ruas-cantao|${chave}`;
    mat.needsUpdate = true; soltos.push(tex);
  }
  if (buf) {
    const { mf, tr, pin } = linhasDe(buf, qd.x0, qd.z0), alt = altQ(), P = [], C = [], I = [], F = [];
    let nt = 0;
    // meio-fio: 20 cm de largura, 14 cm acima do chão e 12 cm enterrado (a malha do relevo entre amostras não abre fresta)
    for (const c of mf) for (const [pts, ys] of amostrar(c, alt)) nt += fita(P, C, I, pts, ys, 0.2, -0.12, 0.14, C_MEIO_FIO);
    // bonde: dois trilhos a ±0,5 m do eixo, só a cabeça aparece (3,5 cm)
    for (const c of tr) for (const [pts, ys] of amostrar(c, alt)) for (const lado of [-0.5, 0.5]) nt += fita(P, C, I, pts, ys, 0.065, -0.03, 0.035, C_TRILHO, lado);
    nt += catenaria(tr, alt, P, C, I, F); // postes e fio do bonde
    if (I.length) { lodDe(malhaDe(P, C, I), matLinhas, LONGE, 'cantão (meio-fio, trilhos e postes do bonde)', F.length ? geoFios(F) : null); estat.tris += nt; }
    const pi = pinturas(pin, alt);
    if (pi.I.length) { lodDe(malhaDe(pi.P, pi.C, pi.I), matPintura, LONGE_PINTURA, 'cantão (faixas pintadas)'); estat.tris += pi.nt; estat.pinturas += pin.length; }
  }
  if (minhas.length) {
    const P = [], C = [], I = [], F = []; let nt = 0;
    const chaoDe = (x, z) => (x >= qd.x0 && x <= qd.x0 + 1000 && z >= qd.z0 && z <= qd.z0 + 1000 ? altQ()(x, z) : null);
    for (const p of minhas) nt += ponteGeo(p, P, C, I, F, chaoDe);
    if (I.length) { const mp = lodDe(malhaDe(P, C, I), matPonte, 1400, 'cantão (pontes)', F.length ? geoFios(F) : null); mp.castShadow = true; estat.tris += nt; estat.pontes += minhas.length; }
  }
  const bytes = (item?.mascara ?? 0) + (item?.bin ?? 0);
  estat.quadrados++; estat.bytes += bytes;
  m.userData.soltar = () => { for (const s of soltos) s.dispose(); estat.quadrados--; estat.bytes -= bytes; estat.pontes -= minhas.length; };
}
