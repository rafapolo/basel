// Muros, cercas e sebes (tarefa 25): as vias barrier=wall|retaining_wall|fence|hedge do OSM (docs/data/barreiras.json,
// script/barreiras.py) viram caixas esticadas, uma instância por trecho de ~2,5 m apoiada no relevo em cada ponta.
// - muros: reboco claro ou blocos de arenito, ~1,7 m, com capa; muros de arrimo acompanham o desnível do terreno dos dois lados
//   (arenito em blocos, como o barranco de chao.js)
// - cercas: grade de ferro escura com lanças, ripas de madeira ou tela de arame; o padrão é feito no shader com alphaTest
//   (um plano por trecho, sem barras instanciadas) e sem sombra
// - sebes: caixa verde de borda irregular (ruído no vértice), ~1,5 m, que muda de tom com a data (ceu.estado().data)
// Uma InstancedMesh por tipo, fatiada por distância (blocos.js). O modelo da muralha e os muros de cais já foram recortados no script.
// criarBarreiras({ cena, altura, ceu, leve, cotaPonte, base }) -> { grupo, estat }
import * as THREE from 'three';
import { fatiarInstancias } from './blocos.js';

const hash = (i) => { let x = Math.imul(i + 1, 0x9e3779b1); x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); return ((x ^ (x >>> 13)) >>> 0) / 4294967296; };
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const PASSO = 2.5;

// funções GLSL comuns: hash e coordenada ao longo do muro (contínua entre trechos retos, para o padrão não recomeçar a cada 2,5 m)
const GLSL_COMUM = `
varying vec3 vWp; varying vec3 vNl; varying float vBase; varying vec2 vUm; varying float vAlong;
float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`;

function material(nome, { dupla = false, alpha = false, vert = '', frag, tema = {} }) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, side: dupla ? THREE.DoubleSide : THREE.FrontSide, alphaTest: alpha ? 0.5 : 0, ...tema });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${GLSL_COMUM}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vec4 wp0 = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWp = wp0.xyz; vNl = normal; vBase = instanceMatrix[3].y;
  vec2 dirH = normalize(instanceMatrix[0].xz + vec2(1e-5));
  vAlong = dot(wp0.xz, dirH); vUm = vec2(uv.x * sc.x, uv.y * sc.y);
  ${vert}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${GLSL_COMUM}\nuniform vec3 uFolha;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${frag}`);
    s.uniforms.uFolha = m.userData.uFolha ?? { value: new THREE.Color(1, 1, 1) };
    m.userData.uFolha = s.uniforms.uFolha;
  };
  m.customProgramCacheKey = () => `barreiras-${nome}`;
  return m;
}

export async function criarBarreiras({ cena, altura, ceu, leve = false, cotaPonte = () => null, base = 'data/' }) {
  const D = await fetch(base + 'barreiras.json').then((r) => r.json()), t0 = performance.now();
  const grupo = new THREE.Group(); grupo.name = 'barreiras'; cena.add(grupo);
  const estat = {};
  const chao = (x, z) => cotaPonte(x, z) ?? altura(x, z);

  // ---------- materiais ----------
  // reboco: grão fino por célula de 7 cm e um leve escurecimento junto ao chão
  const mReboco = material('reboco', {
    frag: `if (vNl.y < 0.5) { float g = hsh(floor(vec2(vAlong, vWp.y) * 14.0)); diffuseColor.rgb *= 0.9 + 0.14 * g; diffuseColor.rgb *= mix(0.78, 1.0, smoothstep(0.0, 0.45, vWp.y - vBase)); }` });
  // arenito: blocos de ~0,6 × 0,3 m em fiadas deslocadas, com junta escura e tom por bloco (mesma ideia do barranco de chao.js)
  const mPedra = material('pedra', {
    frag: `if (vNl.y < 0.5) {
    vec2 q = vec2(vAlong / 0.62, vWp.y / 0.3); float fil = floor(q.y); q.x += hsh(vec2(fil, 7.0)) * 3.0;
    vec2 cel = floor(q), fr = fract(q);
    float junta = 1.0 - smoothstep(0.0, 0.08, min(min(fr.x, 1.0 - fr.x) * 0.45, min(fr.y, 1.0 - fr.y)));
    float tom = hsh(cel); diffuseColor.rgb *= (0.82 + 0.3 * tom) * (1.0 - 0.38 * junta);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, 0.92, 0.84), step(0.75, tom));
  }` });
  const mCapa = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  // grade de ferro: barras de 2 cm a cada 13 cm, trilho em cima (com lanças) e embaixo, poste a cada trecho
  const mFerro = material('ferro', { dupla: true, alpha: true, tema: { roughness: 0.6, metalness: 0.5 }, frag: `{
    float h = uFh; float u = vUm.x, v = vUm.y;
    float bx = abs(fract(u / 0.13) - 0.5); float barra = step(bx, 0.075);
    float lanca = step(h - 0.12, v) * step(bx, 0.075 * (1.0 - (v - (h - 0.12)) / 0.12));
    float tri = step(v, 0.07) + step(0.25, v) * step(v, 0.29) + step(h - 0.2, v) * step(v, h - 0.16);
    float poste = step(u, 0.06) + step(vUm.x, 0.06);
    float topo = step(v, h - 0.12) * barra + lanca;
    diffuseColor.a = clamp(topo + tri + poste, 0.0, 1.0);
  }`.replace(/uFh/g, 'sc2.y') });
  // ripas de madeira de ~10 cm, topo irregular, tom por ripa
  const mMadeira = material('madeira', { dupla: true, alpha: true, tema: { roughness: 0.85 }, frag: `{
    float u = vUm.x, v = vUm.y; float k = floor(u / 0.115);
    float ripa = step(fract(u / 0.115), 0.9); float topo = sc2.y - 0.08 * hsh(vec2(k, 1.0));
    diffuseColor.a = ripa * step(v, topo) * step(0.05, v + 0.06);
    diffuseColor.rgb *= 0.78 + 0.4 * hsh(vec2(k, 5.0));
  }` });
  // tela de arame: losangos a 45° a cada 6 cm, tubo em cima, poste a cada trecho
  const mTela = material('tela', { dupla: true, alpha: true, tema: { roughness: 0.55, metalness: 0.6 }, frag: `{
    float u = vUm.x, v = vUm.y;
    float a1 = abs(fract((u + v) / 0.07) - 0.5), a2 = abs(fract((u - v) / 0.07) - 0.5);
    float malha = max(step(0.42, a1), step(0.42, a2)) * step(v, sc2.y - 0.03);
    float tubo = step(sc2.y - 0.05, v); float poste = step(u, 0.05) + step(vUm.x, 0.05);
    diffuseColor.a = clamp(malha + tubo + poste, 0.0, 1.0);
  }` });
  // todos os planos de cerca sabem a própria altura (sc2 = escala da instância)
  for (const m of [mFerro, mMadeira, mTela]) {
    const antes = m.onBeforeCompile;
    m.onBeforeCompile = (s) => { antes(s); s.fragmentShader = s.fragmentShader.replace('uniform vec3 uFolha;', 'uniform vec3 uFolha; varying vec3 vSc;').replace(/sc2/g, 'vSc');
      s.vertexShader = s.vertexShader.replace('varying vec3 vWp;', 'varying vec3 vWp; varying vec3 vSc;').replace('vWp = wp0.xyz;', 'vWp = wp0.xyz; vSc = sc;'); };
  }
  // sebe: folhagem por ruído em torno do volume (o deslocamento depende só da posição no mundo, então os trechos emendam sem frestas)
  const mSebe = material('sebe', {
    vert: `{ vec3 w = wp0.xyz * 2.3; vec3 d = vec3(sin(w.x * 1.7 + w.z * 2.1 + w.y * 3.0), sin(w.z * 2.3 - w.x * 1.1 + w.y * 2.0), sin(w.y * 3.1 + w.x * 1.3 - w.z * 1.9));
    transformed += d * 0.09 / max(sc, vec3(0.05)); }`,
    tema: { roughness: 1.0 },
    frag: `{ vec3 w = vWp * 6.0; float n = hsh(floor(w.xz * 1.0 + floor(w.y)) ) * 0.5 + hsh(floor(w * 2.0).xz + floor(w.y * 2.0)) * 0.5;
    diffuseColor.rgb *= uFolha * (0.62 + 0.75 * n); }` });

  // ---------- geometrias (comprimento 1 ao longo de +x a partir da origem, base em y = 0, espessura centrada em z) ----------
  const caixa = (sx, sy, sz) => { const g = new THREE.BoxGeometry(1, 1, 1, sx, sy, sz); g.translate(0.5, 0.5, 0); return g; };
  const gMuro = caixa(1, 1, 1), gSebe = caixa(3, 3, 2);
  const gPlano = new THREE.PlaneGeometry(1, 1); gPlano.translate(0.5, 0.5, 0);

  // ---------- trechos ----------
  const grupos = { muro: [], arrimo: [], ferro: [], madeira: [], tela: [], sebe: [] }, capas = [];
  const q = new THREE.Quaternion(), qz = new THREE.Quaternion(), qy = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), ZZ = new THREE.Vector3(0, 0, 1);
  const PALETA_REBOCO = [0xe3dccd, 0xd8cfbb, 0xcfc7b8, 0xebe6da, 0xc9bfa9, 0xbdb5a8];
  const cor = new THREE.Color();
  D.linhas.forEach((ln, li) => {
    const c = ln.c, r1 = hash(li), r2 = hash(li + 5000);
    const tipo = ln.t === 'cerca' ? { ferro: 'ferro', madeira: 'madeira', tela: 'tela' }[ln.m] : ln.t;
    const pedra = ln.t === 'arrimo' || ln.m === 'pedra';
    for (let i = 0; i + 3 < c.length; i += 2) {
      const ax = c[i], az = c[i + 1], bx = c[i + 2], bz = c[i + 3], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.2) continue;
      const n = Math.max(1, Math.round(L / PASSO)), dx = (bx - ax) / n, dz = (bz - az) / n, nx = -dz / (L / n), nz = dx / (L / n);
      for (let k = 0; k < n; k++) {
        const x0 = ax + dx * k, z0 = az + dz * k, x1 = x0 + dx, z1 = z0 + dz;
        const g0 = chao(x0, z0), g1 = chao(x1, z1);
        let y0 = g0 - 0.15, y1 = g1 - 0.15, h;
        if (tipo === 'arrimo') { // o muro vai do pé (lado baixo) à crista (lado alto): lê o relevo dos dois lados nas duas pontas
          const ext = (x, z, g) => { const a = chao(x + nx * 1.6, z + nz * 1.6), b = chao(x - nx * 1.6, z - nz * 1.6); return [Math.min(a, b, g), Math.max(a, b, g)]; };
          const [lo0, hi0] = ext(x0, z0, g0), [lo1, hi1] = ext(x1, z1, g1);
          y0 = lo0 - 0.2; y1 = lo1 - 0.2; h = Math.min(4, Math.max(1.0, (hi0 - lo0 + hi1 - lo1) / 2 + 0.45));
        } else h = ln.h ?? { muro: 1.7, ferro: 1.2, madeira: 1.1, tela: 1.6, sebe: 1.5 }[tipo];
        const vx = x1 - x0, vz = z1 - z0, vy = y1 - y0, Lh = Math.hypot(vx, vz);
        const esp = { muro: pedra ? 0.34 : 0.26, arrimo: 0.55, sebe: 0.5 + 0.35 * r2 }[tipo] ?? 1;
        const it = { x: x0, y: y0, z: z0, yaw: -Math.atan2(vz, vx), pit: Math.atan2(vy, Lh), sx: Math.hypot(Lh, vy) + 0.06, sy: h + (tipo === 'arrimo' ? 0 : 0.15), sz: esp };
        if (tipo === 'sebe') { it.sy = h * (0.85 + 0.3 * hash(li * 97 + k)); cor.setScalar(0.85 + 0.3 * hash(li * 31 + k)); it.cor = cor.clone(); }
        else if (tipo === 'muro' || tipo === 'arrimo') {
          if (pedra) cor.setRGB(0.74, 0.66, 0.55).multiplyScalar(0.9 + 0.2 * r1);
          else cor.setHex(ln.m === 'concreto' ? 0xa6a39d : ln.m === 'tijolo' ? 0xa4624b : PALETA_REBOCO[Math.floor(r1 * PALETA_REBOCO.length) % PALETA_REBOCO.length]);
          it.cor = cor.clone();
          if (it.sy > 0.7) capas.push({ ...it, y: it.y + it.sy - 0.02, sy: 0.07, sz: esp + 0.1, cor: new THREE.Color(pedra ? 0x8d857a : 0xa39e94) });
        } else { cor.setHex(tipo === 'ferro' ? 0x25282b : tipo === 'tela' ? 0x7f858a : 0xffffff).multiplyScalar(0.9 + 0.2 * r2); it.cor = cor.clone(); it.sz = 1; }
        const lista = tipo === 'muro' && pedra ? grupos.arrimo : grupos[tipo];
        lista.push(it);
      }
    }
  });

  function instanciar(nome, geo, mat, itens, { sombra = true, dist = 380 } = {}) {
    if (!itens.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, itens.length), m4 = new THREE.Matrix4(), v = new THREE.Vector3(), s3 = new THREE.Vector3();
    itens.forEach((it, i) => {
      qy.setFromAxisAngle(UP, it.yaw); qz.setFromAxisAngle(ZZ, it.pit); q.copy(qy).multiply(qz);
      im.setMatrixAt(i, m4.compose(v.set(it.x, it.y, it.z), q, s3.set(it.sx, it.sy, it.sz)));
      im.setColorAt(i, it.cor);
    });
    im.castShadow = sombra && !leve; im.receiveShadow = !leve; im.name = nome; estat[nome] = itens.length;
    const g = fatiarInstancias(THREE, im, 150, dist); grupo.add(g); return g;
  }
  instanciar('muros', gMuro, mReboco, grupos.muro);
  instanciar('arrimos', gMuro, mPedra, grupos.arrimo);
  instanciar('capas', gMuro, mCapa, capas, { sombra: false, dist: 200 });
  instanciar('grades', gPlano, mFerro, grupos.ferro, { sombra: false, dist: 230 });
  instanciar('ripas', gPlano, mMadeira, grupos.madeira, { sombra: false, dist: 230 });
  instanciar('telas', gPlano, mTela, grupos.tela, { sombra: false, dist: 200 });
  instanciar('sebes', gSebe, mSebe, grupos.sebe, { dist: 320 });

  // ---------- estação: tom da sebe pela data ----------
  const chaves = [[0, '#4b5a39'], [75, '#566b3a'], [110, '#5f9a3a'], [150, '#3f7d2c'], [270, '#42762c'], [300, '#7a7a30'], [330, '#58603a'], [366, '#4b5a39']].map(([d, c]) => [d, new THREE.Color(c)]);
  const tinta = new THREE.Color();
  function estacao(e) {
    const [a, mes, dia] = e.data.split('-').map(Number);
    const doy = Math.round((Date.UTC(a, mes - 1, dia) - Date.UTC(a, 0, 0)) / 86400000);
    let j = 1; while (j < chaves.length - 1 && doy > chaves[j][0]) j++;
    const [d0, c0] = chaves[j - 1], [d1, c1] = chaves[j];
    tinta.copy(c0).lerp(c1, ss(d0, d1, doy));
    const f = mSebe.userData.uFolha; if (f) f.value.copy(tinta).multiplyScalar(1.55);
  }
  mSebe.userData.uFolha = { value: new THREE.Color(0.5, 0.8, 0.4) };
  estacao(ceu.estado());
  ceu.aoMudar?.(estacao);

  estat.ms = Math.round(performance.now() - t0);
  return { grupo, estat };
}
