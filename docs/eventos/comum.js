// Peças que o mercado de Natal e a Herbstmesse dividem (2026-12-15): amostrar uma fileira de barracas ao longo de uma
// polilinha, evitar bonde e troncos de árvore, cordões de luzinhas (lâmpadas emissivas + fio) e gente simples instanciada.
// Tudo em InstancedMesh e geometria low-poly, no estilo do resto da cidade; nada aqui cria PointLight (a luz de noite é emissiva).
const TAU = Math.PI * 2;
export const rng = (s) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
export const suave = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// pontos a cada `passo` m ao longo da polilinha (centrados no trecho), com a tangente de cada um
export function amostrar(pts, passo) {
  const seg = []; let L = 0;
  for (let i = 0; i < pts.length - 1; i++) { const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dz); seg.push([L, l, dx / l, dz / l]); L += l; }
  const n = Math.max(1, Math.floor(L / passo)), ini = (L - (n - 1) * passo) / 2, out = [];
  for (let k = 0; k < n; k++) {
    const s = ini + k * passo; let j = 0; while (j < seg.length - 1 && s > seg[j][0] + seg[j][1]) j++;
    const [s0, , tx, tz] = seg[j], t = s - s0;
    out.push({ x: pts[j][0] + tx * t, z: pts[j][1] + tz * t, tx, tz });
  }
  return out;
}
// polilinha deslocada d metros para o lado da normal (nx, nz) de cada trecho (corredor de gente na frente das barracas)
export const deslocar = (pts, d, lado) => pts.map(([x, z], i) => {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [x + lado * d * -(b[1] - a[1]) / l, z + lado * d * (b[0] - a[0]) / l];
});

// "livre(x, z, m)": falso a menos de m metros de um trilho de bonde ou plataforma (ruas.json), para não pôr barraca na linha
export function criarLivre(ruas, [x0, x1, z0, z1]) {
  const S = [];
  for (const l of ruas.linhas) {
    if (l.t !== 'tram' && l.t !== 'platform') continue;
    const c = l.c;
    for (let i = 0; i < c.length - 2; i += 2) {
      const ax = c[i], az = c[i + 1], bx = c[i + 2], bz = c[i + 3];
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(az, bz) < z0 || Math.min(az, bz) > z1) continue;
      S.push([ax, az, bx, bz]);
    }
  }
  return (x, z, m) => {
    for (const [ax, az, bx, bz] of S) {
      const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < m) return false;
    }
    return true;
  };
}
// troncos do cadastro de árvores perto de alguns centros: "sem(x, z, m)" diz se há tronco a menos de m metros
export async function criarSemArvore(centros, raio) {
  const troncos = [];
  try {
    const [meta, bin] = await Promise.all([fetch('data/arvores.json').then((r) => r.json()), fetch('data/arvores.bin').then((r) => r.arrayBuffer())]);
    const f = new Float32Array(bin, 0, meta.n * 4);
    for (let i = 0; i < meta.n; i++) for (const [cx, cz] of centros) if (Math.hypot(f[i * 4] - cx, f[i * 4 + 1] - cz) < raio) { troncos.push([f[i * 4], f[i * 4 + 1]]); break; }
    for (const [x, z] of meta.extras) for (const [cx, cz] of centros) if (Math.hypot(x - cx, z - cz) < raio) { troncos.push([x, z]); break; }
  } catch (e) { console.warn('árvores (evento)', e); }
  return (x, z, m) => troncos.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < m);
}

// ---------- cordões de luzinhas ----------
// fio(a, b, folga, passo, cor): lâmpadas ao longo de uma catenária (sag = a folga no meio, em m)
export function criarFios(THREE, { leve = false } = {}) {
  const bulbos = [], cores = [], seg = [];
  const passoMin = leve ? 1.5 : 0.8;
  const c0 = new THREE.Color();
  function fio(a, b, folga, passo, cor) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(2, Math.round(L / Math.max(passo, passoMin)));
    let ant = null;
    for (let k = 0; k <= n; k++) {
      const t = k / n, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - folga * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
      if (ant) seg.push(...ant, ...p);
      ant = p;
      if (k % 1 === 0 && k > 0 && k < n) {
        bulbos.push(p[0], p[1] - 0.1, p[2]);
        const c = Array.isArray(cor) ? cor[(bulbos.length / 3) % cor.length | 0] : cor; c0.set(c); cores.push(c0.r, c0.g, c0.b);
      }
    }
  }
  function construir(grupo) {
    const n = bulbos.length / 3;
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const m = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.11, 0), mat, Math.max(1, n));
    const M = new THREE.Matrix4(), C = new THREE.Color();
    for (let i = 0; i < n; i++) { M.makeTranslation(bulbos[i * 3], bulbos[i * 3 + 1], bulbos[i * 3 + 2]); m.setMatrixAt(i, M); C.setRGB(cores[i * 3], cores[i * 3 + 1], cores[i * 3 + 2]); m.setColorAt(i, C); }
    m.count = n; m.frustumCulled = false; m.userData.semNeve = true; grupo.add(m);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    const linha = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1c1712 })); linha.frustumCulled = false; grupo.add(linha);
    return { malha: m, brilho: (k) => mat.color.setScalar(k), n };
  }
  return { fio, construir };
}

// poça de luz quente no chão (um quad com gradiente radial, aditivo): finge a claridade das barracas sem PointLight
export function texHalo(THREE) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.45, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function criarHalos(THREE, grupo, pos, altura, { raio = 5, cor = 0xffb25a, max = 400 } = {}) {
  const mat = new THREE.MeshBasicMaterial({ map: texHalo(THREE), color: cor, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, Math.min(max, pos.length));
  const M = new THREE.Matrix4(), s = new THREE.Vector3(), q = new THREE.Quaternion();
  pos.slice(0, max).forEach(([x, z, r = raio], i) => { s.set(r * 2, 1, r * 2); M.compose(new THREE.Vector3(x, altura(x, z) + 0.12, z), q, s); m.setMatrixAt(i, M); });
  m.frustumCulled = false; m.renderOrder = 3; m.userData.semNeve = true; grupo.add(m);
  return { opacidade: (o) => { mat.opacity = o; m.visible = o > 0.01; } };
}

// ---------- gente ----------
// pessoas de low-poly (pernas+casaco, cabeça, gorro) em 3 InstancedMesh; as matrizes são escritas direto no array
const CASACOS = ['#2f3b52', '#7a1f2b', '#1f4a3a', '#3b3b3b', '#b5651d', '#d9d2c3', '#4a3a6b', '#8a2a1a', '#243b5a', '#5a5a2a', '#c23b3b', '#e0b13a'];
const PELES = ['#f1c9a8', '#e2b08a', '#c68e66', '#8a5a3c', '#5a3a28', '#f4d6bd'];
const GORROS = ['#c8102e', '#1f4a8a', '#f4f1ea', '#2b2b2b', '#e8a317', '#2f7a4a', '#8a2b8a'];
export function criarGente(THREE, grupo, n, { casacos = CASACOS, seed = 7 } = {}) {
  const r = rng(seed);
  const pernas = new THREE.CylinderGeometry(0.15, 0.13, 0.55, 6).translate(0, 0.28, 0);
  const casaco = new THREE.CylinderGeometry(0.2, 0.3, 0.75, 8).translate(0, 0.9, 0);
  const cabeca = new THREE.SphereGeometry(0.17, 8, 6).translate(0, 1.55, 0);
  const gorro = new THREE.SphereGeometry(0.185, 8, 5, 0, TAU, 0, Math.PI * 0.55).translate(0, 1.6, 0);
  const cor = (g, c) => { const a = new Float32Array(g.attributes.position.count * 3), k = new THREE.Color(c); for (let i = 0; i < a.length; i += 3) { a[i] = k.r; a[i + 1] = k.g; a[i + 2] = k.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const corpoG = mergeSimples(THREE, [cor(pernas, '#26262b'), cor(casaco, '#ffffff')]);
  // à noite a gente não vira silhueta, mas também não fica branca (2026-12-15): o brilho próprio é uma fração da cor de
  // cada um (casaco, pele, gorro), não um cinza somado igual para todos
  const uLuzGente = { value: 0 };
  const proprio = (m) => { m.onBeforeCompile = (sh) => { sh.uniforms.uLuzGente = uLuzGente;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLuzGente;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * uLuzGente;'); }; return m; };
  const mats = [new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), new THREE.MeshStandardMaterial({ roughness: 0.7 }), new THREE.MeshStandardMaterial({ roughness: 0.95 })].map(proprio);
  const ms = [corpoG, cabeca, gorro].map((g, k) => { const m = new THREE.InstancedMesh(g, mats[k], n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; grupo.add(m); return m; });
  const C = new THREE.Color();
  for (let i = 0; i < n; i++) {
    ms[0].setColorAt(i, C.set(casacos[Math.floor(r() * casacos.length)]));
    ms[1].setColorAt(i, C.set(PELES[Math.floor(r() * PELES.length)]));
    ms[2].setColorAt(i, C.set(GORROS[Math.floor(r() * GORROS.length)]));
  }
  const a0 = ms[0].instanceMatrix.array, a1 = ms[1].instanceMatrix.array, a2 = ms[2].instanceMatrix.array;
  return {
    ms, uLuzGente,
    // posição, rumo (rad, +z local da pessoa), escala (crianças < 1)
    pos(i, x, y, z, rumo, esc = 1) {
      const c = Math.cos(rumo) * esc, s = Math.sin(rumo) * esc, o = i * 16;
      for (const a of [a0, a1, a2]) { a[o] = c; a[o + 1] = 0; a[o + 2] = -s; a[o + 3] = 0; a[o + 4] = 0; a[o + 5] = esc; a[o + 6] = 0; a[o + 7] = 0; a[o + 8] = s; a[o + 9] = 0; a[o + 10] = c; a[o + 11] = 0; a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1; }
    },
    contar(k) { for (const m of ms) m.count = k; },
    marcar() { for (const m of ms) m.instanceMatrix.needsUpdate = true; },
    ligar(on) { for (const m of ms) m.visible = on; },
  };
}
// fusão mínima (posição, normal, cor) sem importar BufferGeometryUtils (o módulo do evento carrega sob demanda)
export function mergeSimples(THREE, gs) {
  const gi = gs.map((g) => (g.index ? g.toNonIndexed() : g));
  const out = new THREE.BufferGeometry();
  for (const nome of ['position', 'normal', 'color']) {
    if (!gi[0].attributes[nome]) continue;
    const it = gi[0].attributes[nome].itemSize, tot = gi.reduce((a, g) => a + g.attributes[nome].array.length, 0), arr = new Float32Array(tot);
    let o = 0; for (const g of gi) { arr.set(g.attributes[nome].array, o); o += g.attributes[nome].array.length; }
    out.setAttribute(nome, new THREE.BufferAttribute(arr, it));
  }
  return out;
}

// multidão: parte parada nos pontos `paradas` ({x, z, rumo}), parte passeando de lá para cá pelas `lanes` (polilinhas).
// atualizar(agora, dt, fracao, noite): `fracao` (0..1) é quanta gente aparece (a ordem é embaralhada, então cortar tira dos dois tipos)
export function criarMultidao(THREE, grupo, altura, { n, lanes, paradas, seed = 3, fracParados = 0.45, casacos }) {
  const r = rng(seed), gente = criarGente(THREE, grupo, n, { seed: seed + 1, casacos }), G = [];
  for (let i = 0; i < n; i++) {
    if ((r() < fracParados && paradas.length) || !lanes.length) {
      const p = paradas[Math.floor(r() * paradas.length)] ?? { x: 0, z: 0, rumo: 0 };
      G.push({ parado: true, x: p.x + (r() - 0.5) * 0.8, z: p.z + (r() - 0.5) * 0.8, rumo: p.rumo + (r() - 0.5) * 0.8, esc: 0.9 + r() * 0.15, ph: r() * TAU });
    } else {
      const L = lanes[Math.floor(r() * lanes.length)], seg = [0];
      for (let k = 1; k < L.length; k++) seg.push(seg[k - 1] + Math.hypot(L[k][0] - L[k - 1][0], L[k][1] - L[k - 1][1]));
      G.push({ L, seg, tot: seg.at(-1), s: r() * seg.at(-1) * 2, v: 0.7 + r() * 0.5, lat: (r() - 0.5) * 2.4, esc: r() < 0.12 ? 0.7 : 0.92 + r() * 0.15, ph: r() * TAU });
    }
  }
  for (let i = G.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [G[i], G[j]] = [G[j], G[i]]; }
  const ponto = (g, s) => { // ponto da lane na distância s (vai e volta)
    const t = s % (g.tot * 2), d = t < g.tot ? t : g.tot * 2 - t; let k = 1; while (k < g.seg.length - 1 && d > g.seg[k]) k++;
    const a = g.L[k - 1], b = g.L[k], u = (d - g.seg[k - 1]) / (g.seg[k] - g.seg[k - 1] || 1), dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, sn = t < g.tot ? 1 : -1;
    return [a[0] + dx * u + (-dz / l) * g.lat, a[1] + dz * u + (dx / l) * g.lat, Math.atan2(dx * sn, dz * sn)];
  };
  return {
    gente,
    atualizar(agora, dt, fracao, noite) {
      const k = Math.floor(n * fracao); gente.contar(k);
      for (let i = 0; i < k; i++) {
        const g = G[i];
        if (g.parado) { gente.pos(i, g.x, altura(g.x, g.z) + Math.sin(agora * 0.9 + g.ph) * 0.01, g.z, g.rumo + Math.sin(agora * 0.4 + g.ph) * 0.12, g.esc); continue; }
        g.s += g.v * dt;
        const [x, z, rumo] = ponto(g, g.s);
        gente.pos(i, x, altura(x, z) + Math.abs(Math.sin(agora * 7 * g.v + g.ph)) * 0.04, z, rumo, g.esc);
      }
      gente.marcar();
      gente.uLuzGente.value = 0.1 * noite; // à noite um pouco da própria cor (ver criarGente)
    },
  };
}
