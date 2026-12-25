// Rua do centro pelo Street View (tarefa 23, 2026-12-06): o que as voltas de 360° mostraram e a cidade não tinha.
// - abrigos de bonde de vidro nas paradas (OSM: plataformas com shelter=yes), teto de metal, banco, painel de cartaz aceso
// - fileiras de motos e scooters (OSM amenity=motorcycle_parking)
// - vagas pintadas na rua: azuis (Blaue Zone), brancas (pagas) e amarelas (entrega); sob os carros parados de vida.js
//   (com as vagas vazias entre eles) e nas faixas de estacionamento do OSM (parking=street_side|lane)
// - canteiros redondos de concreto nas zonas de pedestre (OSM man_made=planter e, no resto, com semente fixa)
// - lampiões de ferro fundido com lanterna nas ruas da margem do Reno (Oberer e Unterer Rheinweg, Schifflände…)
// - Messe: pele de alumínio trançado (faixas onduladas) nas paredes do Halle 1 acima da City Lounge, também no óculo
// - miudezas da rua (OSM extra): máquinas de bilhete, parquímetros, hidrantes, contêineres de reciclagem, recarga, aluguel de bici,
//   painéis e postes de trilha, armários de rua, sanitários públicos e bebedouros
// - muro de cais de granito na Schifflände; parapeito de arenito vermelho nos terraços da Pfalz e do Rheinsprung
// Posições: docs/data/centro.json (script/centro.py). Tudo em InstancedMesh fatiada por distância (blocos.js).
// criarCentro({ cena, altura, ceu, U, leve, cotaPonte, estacionados, nivelReno }) -> { grupo, estat }
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fatiarInstancias } from './blocos.js';

const T = (x, y, z, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
const caixa = (a, b, c) => new THREE.BoxGeometry(a, b, c);
const cil = (r0, r1, h, seg = 8) => new THREE.CylinderGeometry(r1, r0, h, seg);
const hash = (i) => { let x = Math.imul(i + 1, 0x9e3779b1); x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); return ((x ^ (x >>> 13)) >>> 0) / 4294967296; };

// junta peças { g, c (cor), luz (0/1: acende de noite), m (matriz) } numa geometria com cor e luz por vértice
function juntar(partes) {
  return mergeGeometries(partes.map(({ g, c, luz = 0, m }) => {
    const x = g.index ? g.toNonIndexed() : g.clone();
    if (m) x.applyMatrix4(m);
    x.deleteAttribute('uv');
    const n = x.attributes.position.count, cor = new Float32Array(n * 3), lz = new Float32Array(n).fill(luz), cc = new THREE.Color(c);
    for (let i = 0; i < n; i++) cc.toArray(cor, i * 3);
    x.setAttribute('color', new THREE.BufferAttribute(cor, 3)); x.setAttribute('luz', new THREE.BufferAttribute(lz, 1));
    return x;
  }));
}

export async function criarCentro({ cena, altura, ceu, U, leve = false, cotaPonte = () => null, estacionados = [], nivelReno = 0.8, base = 'data/' }) {
  const D = await fetch(base + 'centro.json').then((r) => r.json()), t0 = performance.now();
  const grupo = new THREE.Group(); grupo.name = 'centro'; cena.add(grupo);
  const estat = {}, marca = (k) => { estat['ms_' + k] = Math.round(performance.now() - t0); }; // ms acumulados até o fim de cada parte
  const noChao = (x, z) => cotaPonte(x, z) ?? altura(x, z);

  // material com cor por vértice e luz própria de noite (mesma curva dos postes de detalhes.js, sem precisar do laço)
  const UL = { uNoite: U.uNoite, uApagao: U.uApagao ?? { value: 0 } };
  function material(nome, extra = {}) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2, ...extra });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, UL);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float luz; varying float vLuz;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLuz = luz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLuz; uniform float uNoite; uniform float uApagao;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.78, 0.5) * vLuz * clamp((uNoite - 0.15) / 0.45, 0.0, 1.0) * (1.0 - uApagao) * 3.5;');
    };
    m.customProgramCacheKey = () => `centro-${nome}`;
    return m;
  }
  const q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), v = new THREE.Vector3(), s3 = new THREE.Vector3();
  // itens: [{ x, y, z, r, sx?, sy?, sz?, cor? }]
  function instanciar(nome, geo, mat, itens, { sombra = true, dist = 350, cores = false } = {}) {
    if (!itens.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, itens.length);
    itens.forEach((it, i) => {
      q.setFromAxisAngle(UP, it.r ?? 0);
      im.setMatrixAt(i, m4.compose(v.set(it.x, it.y, it.z), q, s3.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1)));
      if (cores) im.setColorAt(i, it.cor);
    });
    im.castShadow = sombra && !leve; im.receiveShadow = !leve; im.name = nome;
    estat[nome] = itens.length;
    const g = fatiarInstancias(THREE, im, 150, dist); grupo.add(g); return g;
  }

  // ---------- abrigos de bonde: vidro com caixilho fino, teto de metal cinza-escuro, banco e painel de cartaz aceso ----------
  // geometria para 8 m de comprimento (eixo x), frente aberta para +z (o trilho); escala em x pelo comprimento da plataforma
  {
    const MET = 0x41474a, CLARO = 0xc9ccc8, MAD = 0x8a6440;
    const partes = [
      { g: caixa(8.3, 0.14, 2.2), c: MET, m: T(0, 2.62, 0.05) },
      { g: caixa(8.3, 0.06, 0.06), c: 0xf2efe6, luz: 1, m: T(0, 2.53, 1.08) }, // luz sob a borda do teto
      ...[-4, 0, 4].map((x) => ({ g: caixa(0.09, 2.55, 0.09), c: MET, m: T(x, 1.28, -0.82) })),
      ...[-4, 4].map((x) => ({ g: caixa(0.07, 2.55, 0.07), c: MET, m: T(x, 1.28, 0.55) })),
      { g: caixa(8.0, 0.06, 0.05), c: MET, m: T(0, 0.12, -0.82) }, { g: caixa(8.0, 0.05, 0.05), c: MET, m: T(0, 2.45, -0.82) },
      { g: caixa(2.6, 0.06, 0.42), c: MAD, m: T(-1.6, 0.47, -0.55) },
      ...[-2.7, -0.5].map((x) => ({ g: caixa(0.05, 0.45, 0.35), c: MET, m: T(x, 0.23, -0.6) })),
      { g: caixa(1.25, 1.85, 0.14), c: MET, m: T(3.2, 1.15, -0.74) },
      { g: caixa(1.1, 1.65, 0.16), c: CLARO, luz: 1, m: T(3.2, 1.17, -0.74) }, // cartaz iluminado por trás
      { g: caixa(0.5, 0.32, 0.08), c: 0x1b1d1f, m: T(-3.4, 2.2, 0.85) }, // painel de partidas
      { g: caixa(0.44, 0.06, 0.09), c: 0xffb43a, luz: 1, m: T(-3.4, 2.26, 0.85) },
    ];
    const vidro = mergeGeometries([caixa(7.9, 2.25, 0.025).translate(0, 1.3, -0.82), caixa(0.025, 2.25, 1.3).translate(-4, 1.3, -0.12), caixa(0.025, 2.25, 1.3).translate(4, 1.3, -0.12)]
      .map((g) => { g.deleteAttribute('uv'); return g; }));
    const itens = D.abrigos.map(([x, z, a, comp]) => ({ x, z, y: noChao(x, z), r: a, sx: comp / 8 }));
    instanciar('abrigos', juntar(partes), material('abrigo', { metalness: 0.5, roughness: 0.45 }), itens, { dist: 450 });
    const mv = new THREE.MeshStandardMaterial({ color: 0x9fb4b8, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false });
    const gv = instanciar('abrigos-vidro', vidro, mv, itens, { sombra: false, dist: 450 });
    if (gv) gv.renderOrder = 2;
  }

  marca('abrigos');
  // ---------- motos e scooters ----------
  {
    const PRETO = 0x161718, CROMO = 0x8d9294;
    const roda = (r, z) => ({ g: new THREE.TorusGeometry(r, r * 0.32, 6, 12).rotateY(Math.PI / 2), c: PRETO, m: T(0, r * 1.1, z) });
    // a cor da carenagem vem da instância (setColorAt multiplica a cor do vértice: peças pretas ficam pretas)
    const moto = juntar([roda(0.3, 0.72), roda(0.3, -0.7),
      { g: caixa(0.34, 0.36, 1.0), c: 0xffffff, m: T(0, 0.72, 0.05) }, { g: caixa(0.3, 0.12, 0.62), c: PRETO, m: T(0, 0.95, -0.28) },
      { g: caixa(0.26, 0.3, 0.42), c: CROMO, m: T(0, 0.45, 0.05) }, { g: cil(0.03, 0.03, 0.75), c: CROMO, m: T(0, 0.95, 0.62, 0, 0.4) },
      { g: caixa(0.7, 0.04, 0.04), c: PRETO, m: T(0, 1.12, 0.48) }, { g: cil(0.07, 0.04, 0.5, 6), c: CROMO, m: T(0.2, 0.4, -0.55, 0, Math.PI / 2 - 0.2) }]);
    const scooter = juntar([roda(0.21, 0.6), roda(0.21, -0.58),
      { g: caixa(0.36, 0.1, 0.8), c: 0x2a2b2c, m: T(0, 0.3, 0.0) }, { g: caixa(0.38, 0.42, 0.62), c: 0xffffff, m: T(0, 0.55, -0.42) },
      { g: caixa(0.28, 0.1, 0.6), c: PRETO, m: T(0, 0.82, -0.36) }, { g: caixa(0.42, 0.75, 0.12), c: 0xffffff, m: T(0, 0.65, 0.48, 0, -0.25) },
      { g: cil(0.035, 0.035, 0.45), c: CROMO, m: T(0, 1.05, 0.58, 0, -0.25) }, { g: caixa(0.62, 0.05, 0.05), c: PRETO, m: T(0, 1.24, 0.62) },
      { g: caixa(0.3, 0.32, 0.03), c: 0x9fb0b5, m: T(0, 1.4, 0.6, 0, -0.35) }]);
    const CORES = ['#1d1d1f', '#2a2c30', '#8a1c1c', '#d9d6cf', '#1f3a5f', '#6f7275', '#b8b2a2', '#2e4a33', '#c46a1c', '#f0eee8'].map((c) => new THREE.Color(c));
    const mat = material('moto', { metalness: 0.45, roughness: 0.4 });
    for (const [tipo, geo, nome] of [[0, moto, 'motos'], [1, scooter, 'scooters']]) {
      const itens = D.motos.filter((m) => m[3] === tipo).map(([x, z, a], i) => ({ x, z, y: noChao(x, z), r: a, cor: CORES[Math.floor(hash(i * 7 + tipo) * CORES.length)] }));
      instanciar(nome, geo, mat, itens, { cores: true, dist: 250 });
    }
  }

  marca('motos');
  // ---------- canteiros redondos de concreto ----------
  {
    const CONC = 0xa8a399;
    const geo = juntar([
      { g: cil(1.0, 1.04, 0.55, 20), c: CONC, m: T(0, 0.275, 0) },
      { g: new THREE.TorusGeometry(0.98, 0.07, 4, 20).rotateX(Math.PI / 2), c: 0xb5b0a5, m: T(0, 0.55, 0) },
      { g: cil(0.9, 0.9, 0.04, 16), c: 0x3b3026, m: T(0, 0.52, 0) },
      { g: new THREE.IcosahedronGeometry(0.62, 1), c: 0x4f6e33, m: new THREE.Matrix4().makeScale(1.05, 0.62, 1.05).premultiply(T(0, 0.82, 0)) },
      { g: new THREE.IcosahedronGeometry(0.34, 0), c: 0x6b8a3c, m: T(0.3, 1.05, -0.2) },
    ]);
    const itens = D.canteiros.map(([x, z, r], i) => ({ x, z, y: noChao(x, z), r: hash(i) * 6.28, sx: r, sy: 0.85 + 0.25 * hash(i + 9), sz: r }));
    instanciar('canteiros', geo, material('canteiro', { metalness: 0, roughness: 0.9 }), itens, { dist: 300 });
  }

  marca('canteiros');
  // ---------- lampiões de ferro fundido na margem do Reno (~4,6 m): base canelada, fuste fino, lanterna de seis lados ----------
  {
    const FERRO = 0x1e2421, VIDRO = 0xf6e7c2;
    const geo = juntar([
      { g: cil(0.26, 0.2, 0.22, 8), c: FERRO, m: T(0, 0.11, 0) },
      { g: cil(0.18, 0.11, 0.9, 8), c: FERRO, m: T(0, 0.67, 0) },
      { g: new THREE.TorusGeometry(0.12, 0.035, 4, 8).rotateX(Math.PI / 2), c: FERRO, m: T(0, 1.14, 0) },
      { g: cil(0.075, 0.055, 2.75, 6), c: FERRO, m: T(0, 2.52, 0) },
      { g: new THREE.TorusGeometry(0.09, 0.03, 4, 8).rotateX(Math.PI / 2), c: FERRO, m: T(0, 3.88, 0) },
      ...[0, 1, 2, 3].map((k) => ({ g: caixa(0.03, 0.03, 0.34), c: FERRO, m: T(0, 3.82, 0, (k * Math.PI) / 2).multiply(T(0, 0, 0.17, 0, -0.5)) })),
      { g: cil(0.12, 0.2, 0.08, 6), c: FERRO, m: T(0, 3.97, 0) },
      { g: cil(0.17, 0.24, 0.55, 6), c: VIDRO, luz: 1, m: T(0, 4.28, 0) },
      { g: new THREE.ConeGeometry(0.31, 0.26, 6), c: FERRO, m: T(0, 4.68, 0) },
      { g: cil(0.04, 0.02, 0.22, 5), c: FERRO, m: T(0, 4.9, 0) },
      { g: new THREE.SphereGeometry(0.045, 6, 4), c: FERRO, m: T(0, 5.03, 0) },
    ]);
    const itens = D.lampioes.map(([x, z], i) => ({ x, z, y: noChao(x, z), r: hash(i) * 6.28 }));
    instanciar('lampioes', geo, material('lampiao', { metalness: 0.55, roughness: 0.5 }), itens, { dist: 600 });
  }

  marca('lampioes');
  // ---------- vagas pintadas na rua: decalque no relevo, sem sombra ----------
  {
    const COR = [new THREE.Color(0x2f6fd0), new THREE.Color(0xf2f2ec), new THREE.Color(0xf2c21b)]; // azul, branca, amarela
    // por célula de 200 m (o frustum descarta o que está fora da tela); números soltos, sem arrays intermediários
    const cel = new Map();
    let pos = null, cor = null;
    // altura: só nas duas pontas de cada vaga (hA, hB), interpolada ao longo dela (10 mil vagas: 2 consultas cada, não 36)
    const faixa = (cx, cz, ux, uz, a0, a1, b0, b1, c, L, hA, hB) => {
      const nx = uz, nz = -ux, h = (a) => hA + (hB - hA) * (a / L + 0.5) + 0.035;
      const P = [[a0, b0], [a1, b0], [a1, b1], [a0, b1]];
      for (const k of [0, 1, 2, 0, 2, 3]) { const [a, b] = P[k]; pos.push(cx + ux * a + nx * b, h(a), cz + uz * a + nz * b); cor.push(c.r, c.g, c.b); } // anti-horário visto de cima
    };
    // uma vaga: linha do lado do trânsito e as duas pontas (W de largura, L de comprimento, centrada em cx, cz)
    const vaga = (cx, cz, ux, uz, L, W, c, lado = -1) => {
      const k = `${Math.floor(cx / 200)},${Math.floor(cz / 200)}`;
      if (!cel.has(k)) cel.set(k, { p: [], c: [] });
      ({ p: pos, c: cor } = cel.get(k));
      const e = 0.11, bt = lado * W / 2, hA = altura(cx - ux * L / 2, cz - uz * L / 2), hB = altura(cx + ux * L / 2, cz + uz * L / 2);
      faixa(cx, cz, ux, uz, -L / 2, L / 2, bt - e / 2, bt + e / 2, c, L, hA, hB);
      for (const a of [-L / 2, L / 2]) faixa(cx, cz, ux, uz, a - e / 2, a + e / 2, Math.min(bt, -bt), Math.max(bt, -bt), c, L, hA, hB);
    };
    const corRua = (x, z) => { const h = hash((Math.round(x / 60) * 7919) ^ (Math.round(z / 60) * 104729)); return h < 0.68 ? 0 : h < 0.92 ? 1 : 2; };
    // sob os carros parados (vida.js põe um a cada 5,3 m e pula ~38%): pinta a vaga de cada um e as vazias entre vizinhos
    let n = 0;
    for (let i = 0; i < estacionados.length; i++) {
      const [x, z, ux, uz] = estacionados[i], c = COR[corRua(x, z)];
      vaga(x, z, ux, uz, 5.3, 2.0, c); n++;
      const p = estacionados[i + 1];
      if (!p || Math.abs(p[2] - ux) > 1e-6 || Math.abs(p[3] - uz) > 1e-6) continue;
      const dx = p[0] - x, dz = p[1] - z, along = dx * ux + dz * uz, lat = Math.abs(dx * uz - dz * ux), k = Math.round(along / 5.3);
      if (lat > 0.05 || k < 2 || k > 4 || Math.abs(along - k * 5.3) > 0.05) continue;
      for (let j = 1; j < k; j++) { vaga(x + ux * 5.3 * j, z + uz * 5.3 * j, ux, uz, 5.3, 2.0, c); n++; }
    }
    // faixas do OSM: [cx, cz, ângulo do lado comprido, comprimento, largura, passo, cor]
    for (const [cx, cz, a, L, W, passo, c] of D.vagas) {
      const ux = Math.sin(a), uz = Math.cos(a), k = Math.max(1, Math.floor(L / passo));
      for (let j = 0; j < k; j++) { const s = (j - (k - 1) / 2) * passo; vaga(cx + ux * s, cz + uz * s, ux, uz, passo, W, COR[c]); n++; }
    }
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    for (const { p, c } of cel.values()) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      g.computeVertexNormals(); g.computeBoundingSphere();
      // InstancedMesh de uma cópia só, para entrar no corte por distância de blocos.js: de longe, as linhas viram riscos
      const im = new THREE.InstancedMesh(g, mat, 1); im.setMatrixAt(0, new THREE.Matrix4()); im.name = 'vagas'; im.receiveShadow = !leve;
      grupo.add(fatiarInstancias(THREE, im, 1e6, 280));
    }
    estat.vagas = n;
  }

  marca('vagas');
  // ---------- Messe: pele de alumínio trançado ----------
  if (D.messe?.length) {
    // faixas horizontais onduladas que se cruzam (como na foto do Commons «Basel - Messe Basel-City Lounge»): canvas
    // repetido, u ao longo da parede e v na altura, em metros
    // refeito com «Basel-Messe-02-2026-gje.jpg» e «Tram rolls in front of Messe Basel.jpg»: fitas de alumínio claro em
    // fiadas de 0,5 m, cada fita torcida deixa aberturas em amêndoa (escuras) desencontradas de uma fiada para a outra;
    // a abertura cresce e diminui em ondas largas, como na fachada. 512 px = 3,2 × 3,0 m
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 512; const c = cv.getContext('2d');
    c.fillStyle = '#c9ced1'; c.fillRect(0, 0, 512, 512);
    const FI = 6, LA = 2, ah = 512 / FI, aw = 512 / LA; // fiadas e amêndoas por fiada
    for (let f = 0; f < FI; f++) {
      const y0 = f * ah;
      const g = c.createLinearGradient(0, y0, 0, y0 + ah); g.addColorStop(0, '#eef0f1'); g.addColorStop(0.55, '#c4c9cc'); g.addColorStop(1, '#9ea4a8');
      c.fillStyle = g; c.fillRect(0, y0, 512, ah);
      for (let k = -1; k <= LA; k++) {
        const cx = (k + 0.5 + (f % 2) * 0.5) * aw, cy = y0 + ah * 0.55;
        const abre = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin((f / FI) * Math.PI * 2 + ((k + LA) % LA) * 1.3)); // 0,25–1: abertura da amêndoa (a que passa da borda volta igual do outro lado)
        const hw = aw * 0.47, hh = ah * 0.42 * abre;
        c.beginPath(); c.moveTo(cx - hw, cy); c.quadraticCurveTo(cx, cy - 2 * hh, cx + hw, cy); c.quadraticCurveTo(cx, cy + 2 * hh, cx - hw, cy); c.closePath();
        c.fillStyle = '#23272a'; c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 2; c.beginPath(); c.moveTo(cx - hw, cy); c.quadraticCurveTo(cx, cy + 2 * hh, cx + hw, cy); c.stroke(); // borda de baixo da fita, no sol
      }
      c.fillStyle = 'rgba(40,44,48,0.35)'; c.fillRect(0, y0 + ah - 2, 512, 2); // junta entre fiadas
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 8;
    // u: metros ao longo da parede, contínuo de faceta em faceta (centro.py)
    const p = new Float32Array(D.messe), uv = new Float32Array((p.length / 3) * 2);
    for (let v = 0; v < p.length / 3; v++) { uv[v * 2] = D.messe_u[v] / 3.2; uv[v * 2 + 1] = p[v * 3 + 1] / 3.0; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.35, side: THREE.DoubleSide }));
    m.name = 'messe-pele'; m.castShadow = false; m.receiveShadow = !leve; grupo.add(m);
    estat.messe = p.length / 9;
    // térreo de vidro contínuo até a pele (foto «Basel-Messe-02-2026-gje.jpg»), no lugar das lojinhas com toldo: módulos de
    // 1,6 m com montante fino, travessa a 3 m, salão com luz por trás. 256 px = 4 módulos de largura; v = metros acima da praça
    if (D.messe_vidro?.length) {
      const H = Math.max(3, 17 - altura(800, -560)), W = 6.4, cv2 = document.createElement('canvas'); cv2.width = 512; cv2.height = 512; const k = cv2.getContext('2d');
      const gr = k.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, '#8b9da5'); gr.addColorStop(0.35, '#64757d'); gr.addColorStop(1, '#434f55');
      k.fillStyle = gr; k.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 9; i++) { // o salão atrás do vidro: pilares, balcões e lâmpadas, sem contorno nítido
        const x = hash(i * 5 + 2) * 512, w = 14 + hash(i * 5 + 3) * 50; k.fillStyle = i % 3 ? 'rgba(12,16,18,0.35)' : 'rgba(190,176,150,0.16)'; k.fillRect(x, 190 + hash(i * 5 + 4) * 160, w, 512);
      }
      k.fillStyle = 'rgba(255,236,200,0.5)'; for (let i = 0; i < 8; i++) k.fillRect(i * 64 + 20, 60, 24, 5);
      k.fillStyle = '#14181a'; for (let i = 0; i < 4; i++) k.fillRect(i * 128, 0, 6, 512); // montantes
      const yT = 512 * (1 - Math.min(0.9, 3 / H)); k.fillRect(0, yT, 512, 7); k.fillRect(0, 0, 512, 12); k.fillRect(0, 498, 512, 14);
      const t2 = new THREE.CanvasTexture(cv2); t2.colorSpace = THREE.SRGBColorSpace; t2.wrapS = THREE.RepeatWrapping; t2.anisotropy = 8;
      const q = new Float32Array(D.messe_vidro), uv2 = new Float32Array((q.length / 3) * 2);
      for (let v = 0; v < q.length / 3; v++) { uv2[v * 2] = D.messe_vidro_u[v] / W; uv2[v * 2 + 1] = 1 - (17 - q[v * 3 + 1]) / H; }
      const gv = new THREE.BufferGeometry(); gv.setAttribute('position', new THREE.BufferAttribute(q, 3)); gv.setAttribute('uv', new THREE.BufferAttribute(uv2, 2)); gv.computeVertexNormals();
      const mv = new THREE.Mesh(gv, new THREE.MeshStandardMaterial({ map: t2, emissive: 0xffffff, emissiveMap: t2, emissiveIntensity: 0.12, roughness: 0.12, metalness: 0.1, side: THREE.DoubleSide }));
      mv.name = 'messe-vidro'; mv.receiveShadow = !leve; grupo.add(mv);
    }
  }

  marca('messe');
  // ---------- muro de cais de granito na Schifflände ----------
  // a borda é a do Reno (reno.json) da cabeceira da Mittlere Brücke até a curva do Blumenrain; o relevo de 0,6 m faz do cais
  // uma rampa verde (a foto aérea esticada): aqui vira parede vertical de blocos de granito cinza da água ao nível do cais,
  // com uma faixa de lajes por cima até 2,6 m para dentro (cobre a rampa), meio-fio de granito e guarda-corpo de ferro
  {
    const BORDA = [[-58.7, -157.8], [-60.5, -157.1], [-68.7, -166.1], [-68.5, -169.2], [-84.8, -187.0], [-107.1, -220.9], [-118.6, -243.2]];
    // granito em fiadas de 0,5 m com blocos de 0,8–1,7 m (a textura cobre 4,4 × 2 m, 512 × 256 px): cada bloco num tom
    // (cinza, cinza-rosado, cinza-azulado), face rústica com pintas do grão, aresta de cima clara e a de baixo escura (o
    // bloco salta da junta), juntas fundas escuras. O limo junto da água vem da cor por vértice (abaixo), não da textura
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const c = cv.getContext('2d');
    const PXU = 512 / 4.4, PXV = 128, TONS = [[172, 172, 170], [182, 174, 168], [160, 165, 170], [150, 150, 148], [190, 188, 182]];
    c.fillStyle = '#5c5b57'; c.fillRect(0, 0, 512, 256);
    for (let r = 0; r < 4; r++) {
      const ls = []; let soma = 0;
      while (soma < 4.4 - 0.8) { const l = 0.8 + 0.9 * hash(r * 53 + ls.length * 7 + 3); ls.push(l); soma += l; }
      const esc = 4.4 / soma, off = hash(r * 11 + 5) * 4.4; // fecha a fiada em 4,4 m (a textura repete sem costura)
      let x = off;
      ls.forEach((l0, k) => {
        const l = l0 * esc, hb = hash(r * 97 + k * 13 + 1), tom = TONS[Math.floor(hb * TONS.length)], f = 0.97 + 0.18 * hash(r * 7 + k * 31);
        for (const dx of [-4.4, 0]) { // a parte que passa da borda volta pelo outro lado
          const x0 = (x + dx) * PXU, x1 = (x + l + dx) * PXU, y0 = r * 64, y1 = y0 + 64;
          if (x1 < 0 || x0 > 512) continue;
          c.fillStyle = `rgb(${tom[0] * f | 0},${tom[1] * f | 0},${tom[2] * f | 0})`; c.fillRect(x0 + 2, y0 + 2, x1 - x0 - 4, 60);
          c.fillStyle = 'rgba(235,232,224,0.35)'; c.fillRect(x0 + 2, y0 + 2, x1 - x0 - 4, 4); c.fillRect(x0 + 2, y0 + 2, 3, 60);
          c.fillStyle = 'rgba(30,30,28,0.35)'; c.fillRect(x0 + 2, y1 - 7, x1 - x0 - 4, 5); c.fillRect(x1 - 6, y0 + 2, 4, 60);
          for (let i = 0; i < 5; i++) { // face rústica: manchas largas e fracas
            const hx = hash(r * 401 + k * 37 + i * 3), hy = hash(r * 409 + k * 41 + i * 5);
            c.fillStyle = i % 2 ? 'rgba(255,250,240,0.10)' : 'rgba(20,20,20,0.12)';
            c.beginPath(); c.ellipse(x0 + 6 + hx * (x1 - x0 - 12), y0 + 8 + hy * 48, 8 + 18 * hx, 5 + 8 * hy, 0, 0, Math.PI * 2); c.fill();
          }
        }
        x += l;
      });
    }
    // grão do granito em pintas (sem getImageData: ler o canvas trava esperando a GPU, ~20 s no swiftshader)
    for (let i = 0; i < 9000; i++) { const h = hash(i * 3 + 1); c.fillStyle = h < 0.45 ? 'rgba(25,25,25,0.4)' : h < 0.9 ? 'rgba(240,238,232,0.32)' : 'rgba(150,110,100,0.4)'; c.fillRect(hash(i * 3 + 2) * 512, hash(i * 3 + 3) * 256, 1 + (h * 4 | 0) % 2, 1 + (h * 7 | 0) % 2); }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 8;
    const pos = [], uv = [], cor = [], lajes = [], ferro = [], guarda = []; // guarda: linha do guarda-corpo (a e-bike bate nele)
    // quad com cor por vértice: ka embaixo, kb em cima (1 = a cor da textura; < 1 escurece e esverdeia: limo)
    const quad = (a, b, cc, d, ua, ub, va, vb, ka = 1, kb = 1) => {
      pos.push(...a, ...b, ...cc, ...a, ...cc, ...d); uv.push(ua, va, ub, va, ub, vb, ua, va, ub, vb, ua, vb);
      const L = (k) => [k * (0.85 + 0.15 * k), k, k * (0.8 + 0.2 * k)];
      for (const k of [ka, ka, kb, ka, kb, kb]) cor.push(...L(k));
    };
    let acc = 0;
    // a face avança sobre a rampa do relevo, que furava o muro na linha d'água em dentes cinza (2026-12-25)
    const AVANCO = 1.4;
    for (let i = 0; i < BORDA.length - 1; i++) {
      const [ax, az] = BORDA[i], [bx, bz] = BORDA[i + 1], L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
      let nx = -uz, nz = ux; // normal para a terra: o lado onde o relevo sobe
      const cx = (ax + bx) / 2, cz = (az + bz) / 2; if (altura(cx + nx * 4, cz + nz * 4) < altura(cx - nx * 4, cz - nz * 4)) { nx = -nx; nz = -nz; }
      const k = Math.max(1, Math.ceil(L / 1.5));
      for (let j = 0; j < k; j++) {
        const s0 = (j / k) * L, s1 = ((j + 1) / k) * L;
        const p0 = [ax + ux * s0, az + uz * s0], p1 = [ax + ux * s1, az + uz * s1];
        const topo = (p) => Math.max(altura(p[0] + nx * 2.6, p[1] + nz * 2.6), altura(p[0] + nx * 3.4, p[1] + nz * 3.4));
        const h0 = topo(p0), h1 = topo(p1), y0 = nivelReno - 1.2;
        const x = (p, d) => p[0] - nx * (d > 0 ? d + AVANCO : d), z = (p, d) => p[1] - nz * (d > 0 ? d + AVANCO : d);
        // face para o rio, 5 cm para fora da borda: até 0,5 m acima da água escura de limo, depois o granito limpo (v = y / 2 m)
        const yl = Math.min(nivelReno + 0.5, Math.min(h0, h1)), V = (y) => y / 2;
        quad([x(p0, 0.05), y0, z(p0, 0.05)], [x(p1, 0.05), y0, z(p1, 0.05)], [x(p1, 0.05), yl, z(p1, 0.05)], [x(p0, 0.05), yl, z(p0, 0.05)], (acc + s0) / 4.4, (acc + s1) / 4.4, V(y0), V(yl), 0.6, 0.92);
        quad([x(p0, 0.05), yl, z(p0, 0.05)], [x(p1, 0.05), yl, z(p1, 0.05)], [x(p1, 0.05), h1 + 0.12, z(p1, 0.05)], [x(p0, 0.05), h0 + 0.12, z(p0, 0.05)], (acc + s0) / 4.4, (acc + s1) / 4.4, V(yl), V((h0 + h1) / 2 + 0.12), 0.92, 1);
        // lajes do cais, da borda até 2,8 m para dentro
        lajes.push([x(p0, 0.05), h0 + 0.12, z(p0, 0.05)], [x(p1, 0.05), h1 + 0.12, z(p1, 0.05)], [x(p1, -2.8), h1 + 0.04, z(p1, -2.8)], [x(p0, -2.8), h0 + 0.04, z(p0, -2.8)]);
        // guarda-corpo: montante a cada 1,5 m e corrimão
        ferro.push(new THREE.BoxGeometry(0.05, 1.0, 0.05).translate(x(p0, -0.25), h0 + 0.62, z(p0, -0.25)));
        guarda.push([x(p0, -0.25), z(p0, -0.25), x(p1, -0.25), z(p1, -0.25)]);
        const mx = (x(p0, -0.25) + x(p1, -0.25)) / 2, mz = (z(p0, -0.25) + z(p1, -0.25)) / 2;
        ferro.push(new THREE.BoxGeometry(0.05, 0.05, Math.hypot(s1 - s0, h1 - h0)).rotateX(Math.atan2(h0 - h1, s1 - s0)).rotateY(Math.atan2(ux, uz)).translate(mx, (h0 + h1) / 2 + 1.1, mz));
        ferro.push(new THREE.BoxGeometry(0.025, 0.025, s1 - s0).rotateY(Math.atan2(ux, uz)).translate(mx, (h0 + h1) / 2 + 0.6, mz));
      }
      acc += L;
    }
    const gm = new THREE.BufferGeometry(); gm.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gm.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); gm.setAttribute('color', new THREE.Float32BufferAttribute(cor, 3)); gm.computeVertexNormals();
    const muro = new THREE.Mesh(gm, new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
    const lp = []; for (let i = 0; i < lajes.length; i += 4) { const [a, b, cc, d] = lajes.slice(i, i + 4); lp.push(...a, ...b, ...cc, ...a, ...cc, ...d); }
    const gl = new THREE.BufferGeometry(); gl.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); gl.computeVertexNormals();
    const laje = new THREE.Mesh(gl, new THREE.MeshStandardMaterial({ color: 0x8e8b85, roughness: 0.8, side: THREE.DoubleSide }));
    const gr = new THREE.Mesh(mergeGeometries(ferro.map((g) => { g.deleteAttribute('uv'); return g; })), new THREE.MeshStandardMaterial({ color: 0x23282a, roughness: 0.5, metalness: 0.6 }));
    for (const o of [muro, laje, gr]) { o.castShadow = !leve; o.receiveShadow = true; o.name = 'cais-schifflaende'; grupo.add(o); }
    estat.guarda = guarda;
  }

  marca('cais');
  // ---------- miudezas da rua (OSM: amenity=vending_machine, emergency=fire_hydrant, amenity=recycling, charging_station,
  // bicycle_rental, tourism=information, man_made=street_cabinet, amenity=toilets, drinking_water) ----------
  // todas com a frente para +z local; `a` do json gira a frente para fora da parede (ou para a calçada) como nos abrigos
  {
    const mat = material('miudeza', { metalness: 0.3, roughness: 0.55 });
    const obst = []; // [x, z, raio]: entra no que barra a e-bike (jogo.js lê centroObst.canteiros como círculos)
    const itensDe = (lista, raio, f = () => ({})) => (lista ?? []).map((l, i) => {
      if (raio) obst.push([l[0], l[1], +(raio / 1.04).toFixed(2)]);
      return { x: l[0], z: l[1], y: noChao(l[0], l[1]), r: l[2] ?? 0, ...f(l, i) };
    });
    const CINZA = 0x8b9093, ESCURO = 0x24282b, TELA = 0x9fd0e8;

    // máquina de bilhete da BVB: caixa verde-escura com tela, teclado e fenda de moedas; a tela acende de noite
    const bilhete = juntar([
      { g: caixa(0.58, 1.75, 0.34), c: 0x2c6a4c, m: T(0, 0.88, 0) }, { g: caixa(0.62, 0.1, 0.38), c: CINZA, m: T(0, 1.78, 0) },
      { g: caixa(0.4, 0.3, 0.02), c: TELA, luz: 1, m: T(0, 1.4, 0.175) }, { g: caixa(0.4, 0.22, 0.03), c: ESCURO, m: T(0, 1.05, 0.18, 0, -0.35) },
      { g: caixa(0.12, 0.08, 0.02), c: 0xffcc33, m: T(0.14, 0.8, 0.175) }, { g: caixa(0.34, 0.1, 0.02), c: ESCURO, m: T(0, 0.55, 0.175) },
      { g: caixa(0.5, 0.04, 0.02), c: 0xe8e6dc, m: T(0, 1.65, 0.175) },
    ]);
    instanciar('bilhetes', bilhete, mat, itensDe(D.bilhetes, 0.35), { dist: 140 });

    // parquímetro: fuste fino cinza, cabeça com tela e painel solar inclinado
    const parq = juntar([
      { g: cil(0.05, 0.05, 1.25, 6), c: CINZA, m: T(0, 0.62, 0) }, { g: caixa(0.32, 0.42, 0.2), c: 0x6d7377, m: T(0, 1.46, 0) },
      { g: caixa(0.2, 0.12, 0.02), c: TELA, luz: 1, m: T(0, 1.55, 0.105) }, { g: caixa(0.18, 0.1, 0.02), c: ESCURO, m: T(0, 1.38, 0.105) },
      { g: caixa(0.3, 0.02, 0.2), c: 0x1d2b4a, m: T(0, 1.7, 0.02, 0, -0.35) },
    ]);
    instanciar('parquimetros', parq, mat, itensDe(D.parquimetros, 0.2), { dist: 120 });

    // máquinas de cigarro, bebida e doce: caixa encostada na parede; a cor da frente vem da instância
    const maq = juntar([
      { g: caixa(0.95, 1.85, 0.62), c: 0xffffff, m: T(0, 0.93, 0) }, { g: caixa(0.6, 0.9, 0.02), c: 0xe8f3f8, luz: 1, m: T(-0.1, 1.2, 0.32) },
      { g: caixa(0.2, 0.7, 0.02), c: ESCURO, m: T(0.32, 1.15, 0.32) }, { g: caixa(0.5, 0.18, 0.04), c: ESCURO, m: T(-0.1, 0.35, 0.32) },
    ]);
    const CM = [0x8a8f95, 0xc22a2a, 0xe08a1f, 0x5b6a73].map((c) => new THREE.Color(c));
    instanciar('maquinas', maq, mat, itensDe(D.maquinas, 0.5, (l) => ({ cor: CM[l[3]] })), { cores: true, dist: 140 });

    // hidrante de coluna suíço (~0,9 m): fuste vermelho, tampa, dois bocais laterais e um frontal
    const hid = juntar([
      { g: cil(0.14, 0.11, 0.18, 8), c: 0x7d1a15, m: T(0, 0.09, 0) }, { g: cil(0.1, 0.1, 0.62, 8), c: 0xc6261c, m: T(0, 0.48, 0) },
      { g: cil(0.12, 0.12, 0.06, 8), c: 0x7d1a15, m: T(0, 0.8, 0) }, { g: new THREE.SphereGeometry(0.1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), c: 0xc6261c, m: T(0, 0.83, 0) },
      ...[-1, 1].map((k) => ({ g: cil(0.05, 0.05, 0.12, 6), c: 0x9c9c98, m: T(k * 0.14, 0.58, 0, 0, 0, Math.PI / 2) })),
      { g: cil(0.06, 0.06, 0.1, 6), c: 0x9c9c98, m: T(0, 0.52, 0.13, 0, Math.PI / 2) },
    ]);
    instanciar('hidrantes', hid, mat, itensDe(D.hidrantes, 0.3, (l, i) => ({ r: hash(i + 51) * 6.28 })), { dist: 120 });

    // hidrante subterrâneo: só a tampa de ferro no chão, com a placa de sinalização amarela na parede perto (omitida)
    const tampa = juntar([{ g: cil(0.2, 0.2, 0.025, 10), c: 0x3a3e40, m: T(0, 0.012, 0) }, { g: cil(0.12, 0.12, 0.03, 8), c: 0x6b2a22, m: T(0, 0.016, 0) }]);
    instanciar('hidrantes-tampa', tampa, mat, itensDe(D.tampas, 0), { sombra: false, dist: 60 });

    // contêineres de reciclagem (vidro verde, branco e marrom, papel azul, lata cinza): 2 a 4 lado a lado
    const CR = [0x2f7a4a, 0xd9d6cc, 0x7a4f2f, 0x2b5fa8, 0x8e9498].map((c) => new THREE.Color(c));
    const cont = juntar([
      { g: caixa(1.1, 1.0, 1.1), c: 0xffffff, m: T(0, 0.5, 0) }, { g: cil(0.55, 0.55, 0.5, 12).rotateZ(Math.PI / 2).scale(1, 1, 1), c: 0xffffff, m: T(0, 1.0, 0) },
      { g: caixa(0.32, 0.08, 0.04), c: ESCURO, m: T(0, 0.8, 0.56) }, { g: caixa(1.12, 0.06, 1.12), c: 0x303436, m: T(0, 0.03, 0) },
    ]);
    const itR = [];
    D.reciclagem.forEach(([x, z, a, n], i) => {
      const c = Math.cos(a), s = Math.sin(a);
      for (let k = 0; k < n; k++) {
        const o = (k - (n - 1) / 2) * 1.3, px = x + o * c, pz = z - o * s;
        itR.push({ x: px, z: pz, y: noChao(px, pz), r: a, cor: CR[Math.floor(hash(i * 5 + k * 3) * (k === 0 ? 3 : CR.length))] });
      }
      obst.push([x, z, +(Math.max(0.6, (n * 1.3) / 2) / 1.04).toFixed(2)]);
    });
    instanciar('reciclagem', cont, mat, itR, { cores: true, dist: 220 });

    // coluna de recarga de carro elétrico (~1,4 m): corpo escuro, faixa verde que acende, tomada e cabo
    const recarga = juntar([
      { g: caixa(0.32, 1.4, 0.24), c: 0x2d3235, m: T(0, 0.7, 0) }, { g: caixa(0.34, 0.08, 0.26), c: 0x1b1e20, m: T(0, 1.42, 0) },
      { g: caixa(0.2, 0.55, 0.02), c: 0x3dbd6b, luz: 1, m: T(0, 1.0, 0.125) }, { g: caixa(0.16, 0.12, 0.02), c: TELA, luz: 1, m: T(0, 1.28, 0.125) },
      { g: cil(0.04, 0.04, 0.4, 6), c: ESCURO, m: T(0.2, 0.7, 0.05) },
    ]);
    instanciar('recarga', recarga, mat, itensDe(D.carga, 0.3), { dist: 160 });

    // aluguel de bicicleta: totem vermelho com tela e barra de trava; 3 bicicletas paradas lado a lado
    const totem = juntar([
      { g: caixa(0.42, 1.55, 0.3), c: 0xd8352f, m: T(0, 0.78, 0) }, { g: caixa(0.3, 0.26, 0.02), c: TELA, luz: 1, m: T(0, 1.2, 0.155) },
      { g: caixa(0.34, 0.06, 0.02), c: 0xf1efe6, m: T(0, 1.5, 0.155) }, { g: caixa(3.2, 0.06, 0.1), c: 0x3b4043, m: T(0, 0.16, 1.3) },
    ]);
    instanciar('aluguel', totem, mat, itensDe(D.aluguel, 0.4), { dist: 200 });
    const PR = 0x1a1c1d, roda = (z) => ({ g: new THREE.TorusGeometry(0.33, 0.025, 5, 14).rotateY(Math.PI / 2), c: PR, m: T(0, 0.35, z) });
    const bici = juntar([roda(0.55), roda(-0.55),
      { g: cil(0.015, 0.015, 0.85, 4), c: 0xd8352f, m: T(0, 0.55, 0.0, 0, 1.1) }, { g: cil(0.015, 0.015, 0.7, 4), c: 0xd8352f, m: T(0, 0.52, -0.3, 0, -0.5) },
      { g: cil(0.015, 0.015, 0.55, 4), c: 0xd8352f, m: T(0, 0.62, 0.38, 0, -0.35) }, { g: caixa(0.5, 0.025, 0.025), c: PR, m: T(0, 0.98, 0.45) },
      { g: caixa(0.1, 0.04, 0.2), c: PR, m: T(0, 0.9, -0.38) }]);
    const itB = [];
    D.aluguel.forEach(([x, z, a], i) => {
      const c = Math.cos(a), s = Math.sin(a);
      for (const o of [-1.1, 0, 1.1]) { // as bicicletas ficam na linha da barra de trava, de frente para o totem
        if (hash(i * 3 + Math.round(o * 5)) < 0.2) continue;
        const px = x + o * c + 1.3 * s, pz = z - o * s + 1.3 * c;
        itB.push({ x: px, z: pz, y: noChao(px, pz), r: a + 0.0 });
      }
    });
    instanciar('aluguel-bicis', bici, mat, itB, { dist: 160 });

    // painéis de informação: duas hastes e a placa (0 = painel de cartaz azul-escuro, 1 = mapa da cidade bege com rio)
    const haste = [-0.6, 0.6].map((x) => ({ g: caixa(0.06, 2.1, 0.06), c: 0x3a3f42, m: T(x, 1.05, -0.04) }));
    const painel = juntar([...haste, { g: caixa(1.45, 1.0, 0.05), c: 0x2d3a46, m: T(0, 1.6, 0) }, { g: caixa(1.3, 0.85, 0.02), c: 0xdad7ca, m: T(0, 1.6, 0.03) },
      { g: caixa(1.3, 0.16, 0.02), c: 0xc0392b, m: T(0, 2.0, 0.035) }]);
    const mapa = juntar([...haste, { g: caixa(1.45, 1.0, 0.05), c: 0x2d3a46, m: T(0, 1.6, 0) }, { g: caixa(1.3, 0.85, 0.02), c: 0xe3dcc2, m: T(0, 1.6, 0.03) },
      { g: caixa(1.3, 0.2, 0.02), c: 0x7aaed0, m: T(0, 1.55, 0.04, 0, 0, 0.12) }, { g: caixa(0.5, 0.3, 0.02), c: 0xa8c58a, m: T(-0.35, 1.9, 0.04) },
      { g: caixa(0.12, 0.12, 0.02), c: 0xc0392b, m: T(0.3, 1.3, 0.045) }]);
    instanciar('paineis', painel, mat, itensDe(D.paineis.filter((l) => !l[3]), 0.5), { dist: 160 });
    instanciar('mapas', mapa, mat, itensDe(D.paineis.filter((l) => l[3]), 0.5), { dist: 160 });

    // poste de trilha (Wanderwege): fuste e três plaquinhas amarelas em flecha com borda preta
    const AM = 0xf3c614;
    const trilha = juntar([
      { g: cil(0.045, 0.05, 2.7, 6), c: 0x55595c, m: T(0, 1.35, 0) },
      ...[[2.45, 0.2], [2.2, -0.55], [1.95, 0.9]].flatMap(([y, r]) => [
        { g: caixa(0.62, 0.15, 0.03), c: ESCURO, m: T(0.2, y, 0, r) }, { g: caixa(0.58, 0.11, 0.035), c: AM, m: T(0.2, y, 0, r) },
        { g: caixa(0.08, 0.11, 0.035), c: AM, m: T(0.5, y, 0, r).multiply(T(0, 0, 0, 0, 0, 0.8)) }]),
    ]);
    instanciar('trilha', trilha, mat, itensDe(D.trilha, 0.2), { dist: 160 });

    // armário de rua (Verteilerkasten) cinza, com a porta de duas folhas e o rodapé
    const armario = juntar([{ g: caixa(0.9, 1.2, 0.38), c: 0x8b9093, m: T(0, 0.66, 0) }, { g: caixa(0.94, 0.12, 0.42), c: 0x4d5255, m: T(0, 0.06, 0) },
      { g: caixa(0.02, 1.0, 0.02), c: 0x4d5255, m: T(0, 0.66, 0.2) }, { g: caixa(0.94, 0.04, 0.42), c: 0x6d7377, m: T(0, 1.28, 0) }]);
    instanciar('armarios', armario, mat, itensDe(D.armarios, 0.5), { dist: 160 });

    // sanitário público de rua: cabine verde-escura com teto, porta, placa azul e luz de aviso que acende
    const wc = juntar([
      { g: caixa(1.45, 2.5, 1.45), c: 0x2f4a3a, m: T(0, 1.25, 0) }, { g: caixa(1.6, 0.14, 1.6), c: 0x3d4a45, m: T(0, 2.57, 0) },
      { g: caixa(0.86, 2.0, 0.03), c: 0x20322a, m: T(0, 1.05, 0.73) }, { g: caixa(0.1, 0.06, 0.04), c: 0xc9ccc8, m: T(0.32, 1.1, 0.755) },
      { g: caixa(0.34, 0.34, 0.03), c: 0x1f66b4, m: T(0, 2.28, 0.735) }, { g: caixa(0.14, 0.14, 0.03), c: 0x7ed07e, luz: 1, m: T(-0.45, 1.8, 0.745) },
      { g: caixa(1.5, 0.12, 1.5), c: 0x5b625f, m: T(0, 0.06, 0) },
    ]);
    instanciar('banheiros', wc, mat, itensDe(D.banheiros, 0.85), { dist: 260 });

    // bebedouro: coluna de pedra com bica e bacia baixa
    const beb = juntar([{ g: cil(0.16, 0.2, 0.95, 8), c: 0x9a9a94, m: T(0, 0.47, 0) }, { g: cil(0.26, 0.2, 0.1, 8), c: 0x85857f, m: T(0, 0.97, 0) },
      { g: cil(0.03, 0.03, 0.14, 6), c: 0x3a3f42, m: T(0, 1.07, 0.1, 0, 0.6) }]);
    instanciar('bebedouros', beb, mat, itensDe(D.bebedouros, 0.3), { dist: 140 });
    estat.miudezas_obst = obst.length;
    window.centroObstMiudezas = obst;
  }

  marca('miudezas');
  estat.ms = Math.round(performance.now() - t0);
  window.centroEstat = estat; // para medir (contagens e ms de montagem)
  // o que barra a e-bike (jogo.js): abrigos, motos, canteiros e o guarda-corpo do cais
  window.centroObst = { abrigos: D.abrigos, motos: D.motos, canteiros: [...D.canteiros, ...(window.centroObstMiudezas ?? [])], guarda: estat.guarda ?? [] };
  delete estat.guarda;
  return { grupo, estat };
}
