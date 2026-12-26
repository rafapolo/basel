// Chão e ruas (tarefa 15): relevo swissALTI3D 0,5 m em malha adaptativa (terreno.v2.bin), ruas como áreas
// (ruas_a.webp / ruas_b.webp, rasterizadas por script/chao.py), pintadas no shader do chão por cima da ortofoto:
// paralelepípedo, asfalto com marca de faixa, calçada de lajes, oclusão falsa junto às fachadas e desgaste
// procedural (rugosidade com ruído, como na simulação do atlas do tocador, design/realismo-tocador-sim.md).
// Também: meio-fio em relevo, trilhos de bonde (bitola de 1 m), fio aéreo e postes.
// criarChao(THREE, { meta, ruas, orto, nivelReno }) -> { malha, altura, grupo, ruas(on) }
import { respira } from './respira.js';
import { decodifica, baixaBin } from './compacta.js';
import { injetarLuzPostes } from './luz-postes.js';
import { ordenarPorBloco, permutar, malhasPorBloco, fatiarInstancias, emBlocos } from './blocos.js';
import { ceu } from './ceu.js';
import { rebaixarEscadas } from './escadarias.js';

// cota da ponta de uma ponte do OSM: a ponta costuma cair na beira do cais, onde o relevo já despenca para o rio
// (a calçada de montante da Mittlere Brücke começava a 2,2 m, rente à água). Vale o maior entre a ponta e o chão
// 2 m para fora, na direção do caminho. (x, z) = ponta; (xi, zi) = o ponto vizinho, para dentro da ponte.
// pontes divididas em vários ways do OSM (a Johanniterbrücke: 53 m na margem de Grossbasel e o resto até Kleinbasel)
// viram uma linha só, de cabeceira a cabeceira: a cota de cada ponta sai do relevo (cotaPonta), e a emenda no meio do rio
// lia o leito e afundava o tabuleiro na água, a ponte parecia quebrada (2026-12-07). Junta linhas de ponte do mesmo tipo e
// nome que se tocam pela ponta (< 0,5 m), em qualquer sentido. Muda `linhas` no lugar.
export function juntarPontes(linhas) {
  const perto = (c, i, d, j) => Math.hypot(c[i] - d[j], c[i + 1] - d[j + 1]) < 0.5;
  const inverte = (c) => { const r = []; for (let i = c.length - 2; i >= 0; i -= 2) r.push(c[i], c[i + 1]); return r; };
  const pontes = linhas.filter((l) => l.ponte && l.c.length >= 4), fora = new Set();
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const l of pontes) {
      if (fora.has(l)) continue;
      for (const m of pontes) {
        if (m === l || fora.has(m) || m.t !== l.t || (m.n || '') !== (l.n || '')) continue;
        const a = l.c, b = m.c, fa = a.length - 2, fb = b.length - 2;
        if (perto(a, fa, b, 0)) l.c = a.concat(b.slice(2));
        else if (perto(a, fa, b, fb)) l.c = a.concat(inverte(b).slice(2));
        else if (perto(a, 0, b, fb)) l.c = b.concat(a.slice(2));
        else if (perto(a, 0, b, 0)) l.c = inverte(b).concat(a.slice(2));
        else continue;
        fora.add(m); mudou = true;
      }
    }
  }
  if (fora.size) for (let i = linhas.length - 1; i >= 0; i--) if (fora.has(linhas[i])) linhas.splice(i, 1);
  return fora.size;
}

export function cotaPonta(altura, x, z, xi, zi) {
  const dx = x - xi, dz = z - zi, L = Math.hypot(dx, dz) || 1;
  return Math.max(altura(x, z), altura(x + (dx / L) * 2, z + (dz / L) * 2));
}

export async function criarChao(THREE, { meta, ruas, orto, nivelReno, ajuste, base = 'data/', binTerreno = null, fora = null }) {
  const T = meta.terreno;
  const REC = (() => { const [e0, n0, e1, n1] = meta.recorte_lv95, [oe, on] = meta.origem_lv95; return { x0: e0 - oe, x1: e1 - oe, z0: -(n1 - on), z1: -(n0 - on) }; })();
  // terreno.v2.bin (script/compacta.py): mesmos vértices e triângulos do terreno.bin.gz, em ~55% dos bytes
  let { cols, idx } = decodifica(await (binTerreno ?? baixaBin(base + 'terreno.v2.bin')), 3, 3); // binTerreno: já pedido no começo (cidade.js), junto com os prédios
  const nv = cols[0].length; let nt = idx.length / 3;
  const [col, lin, hh] = cols.map((c) => new Uint16Array(c.buffer));
  const pos = new Float32Array(nv * 3), cores = new Float32Array(nv * 3);
  // chão sem rua desenhada: cinza de pedra, não bege-areia (Street View, 2026-12-04: praças e ruas de Basel são cinza-escuras)
  const cChao = new THREE.Color('#8f8b85'), cAgua = new THREE.Color('#6f8e99'), cMargem = new THREE.Color('#8a857c'), c = new THREE.Color();
  for (let k = 0; k < nv; k++) {
    const y = hh[k] / 100 - T.off;
    pos[k * 3] = T.x0 + col[k] * T.passo; pos[k * 3 + 1] = y; pos[k * 3 + 2] = T.z0 + lin[k] * T.passo;
    if (y < nivelReno) c.copy(cAgua); else c.copy(cChao).lerp(cMargem, Math.max(0, 1 - (y - nivelReno) / 3));
    c.toArray(cores, k * 3);
  }
  if (ajuste) ajuste({ count: nv, getX: (k) => pos[k * 3], getY: (k) => pos[k * 3 + 1], getZ: (k) => pos[k * 3 + 2], setX: (k, v) => { pos[k * 3] = v; }, setY: (k, v) => { pos[k * 3 + 1] = v; }, setZ: (k, v) => { pos[k * 3 + 2] = v; } }, cores); // ganchos do Reno (agua.js)
  // buraco de ~3 m no gramado diante da fonte da Theaterplatz (uma falha do relevo, não um poço): volta à cota do entorno
  for (let v = 0; v < pos.length; v += 3) if (Math.hypot(pos[v] - 91.5, pos[v + 2] - 504) < 7 && pos[v + 1] < 19.3) pos[v + 1] = 19.3;
  rebaixarEscadas(pos); // os degraus do Theater Basel (escadarias.js) ficam sobre o relevo, não atravessados por ele
  await respira();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(cores, 3));
  // fora da Suíça (França ao noroeste): os triângulos com o centro num dos polígonos de `fora` (script/fronteira.py) saem;
  // a cidade acaba na fronteira, como o país
  if (fora?.length) {
    const polis = fora.map((a) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); z0 = Math.min(z0, a[i + 1]); z1 = Math.max(z1, a[i + 1]); } return { a, x0, x1, z0, z1 }; });
    const dentroP = (p, x, z) => { if (x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1) return false; let d = false; const a = p.a; for (let i = 0, j = a.length - 2; i < a.length; j = i, i += 2) if ((a[i + 1] > z) !== (a[j + 1] > z) && x < ((a[j] - a[i]) * (z - a[i + 1])) / (a[j + 1] - a[i + 1]) + a[i]) d = !d; return d; };
    let k = 0;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, d = idx[t + 2] * 3, x = (pos[a] + pos[b] + pos[d]) / 3, z = (pos[a + 2] + pos[b + 2] + pos[d + 2]) / 3;
      if (polis.some((p) => dentroP(p, x, z))) continue;
      idx[k++] = idx[t]; idx[k++] = idx[t + 1]; idx[k++] = idx[t + 2];
    }
    idx = idx.slice(0, k); nt = k / 3;
  }
  // além do recorte a malha vai até ~30 m (o quadrado do DEM), por baixo do relevo fino do cantão (ruas_cantao.js pinta a
  // rua nele): as duas brigavam pelo pixel e a faixa de fora, sem máscara de rua aqui, cortava as ruas na borda. Fica só
  // uma folga de 6 m (a malha do cantão perde os triângulos com o centro no recorte, e a fresta precisa de cobertura)
  {
    const F = 6; let k = 0;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, d = idx[t + 2] * 3, x = (pos[a] + pos[b] + pos[d]) / 3, z = (pos[a + 2] + pos[b + 2] + pos[d + 2]) / 3;
      if (x < REC.x0 - F || x > REC.x1 + F || z < REC.z0 - F || z > REC.z1 + F) continue;
      idx[k++] = idx[t]; idx[k++] = idx[t + 1]; idx[k++] = idx[t + 2];
    }
    if (k < idx.length) { idx = idx.slice(0, k); nt = k / 3; }
    // a folga desce 0,8 m: na mesma cota do relevo fino do cantão as duas malhas brigavam pelo pixel (z-fighting) e, vista do
    // alto, a borda virava uma faixa preta contínua em x = 1650, na terra e no Reno; a fresta continua coberta, logo
    // abaixo (2026-12-06)
    for (let v = 0; v < pos.length; v += 3) {
      const x = pos[v], z = pos[v + 2];
      if (x < REC.x0 - 0.5 || x > REC.x1 + 0.5 || z < REC.z0 - 0.5 || z > REC.z1 + 0.5) pos[v + 1] -= 0.8;
    }
  }
  // triângulos por bloco de 300 m (blocos.js): cada bloco é descartado fora da vista e de cada cascata de sombra
  await respira();
  const { ordem, faixas } = ordenarPorBloco(nt, (t, s) => { const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, d = idx[t * 3 + 2] * 3; s[0] = pos[a] + pos[b] + pos[d]; s[1] = pos[a + 2] + pos[b + 2] + pos[d + 2]; }, 900);
  permutar(idx, ordem, 3);
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  { // o three só desenha a face da frente: se a ordem saiu invertida, vira os triângulos
    const n = g.attributes.normal; let s = 0;
    for (let k = 0; k < nv; k += 7) s += n.getY(k);
    if (s < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.computeVertexNormals(); }
  }

  // altura(x, z): o triângulo da malha sob o ponto, rasterizado numa grade de 1 m (consulta em O(1)). Só no recorte e em
  // centímetros (Int16): o quadrado inteiro do DEM em Float32 eram 97 MB de memória, agora ~13 MB
  // (2026-12-06) com 30 m de folga além do recorte, onde a malha do relevo também vai: os trilhos e as ruas do cantão que
  // chegam à borda (ruas_cantao.js) assentam nela na fresta até a malha do quadrado; dentro() continua só no recorte
  await respira();
  const BORDA = 30, P1 = 1, X0 = Math.floor(REC.x0) - BORDA, Z0 = Math.floor(REC.z0) - BORDA, GX = Math.ceil(REC.x1 - X0) + BORDA + 1, GZ = Math.ceil(REC.z1 - Z0) + BORDA + 1, VAZIO = -32768;
  const grade = new Int16Array(GX * GZ).fill(VAZIO);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, d = idx[t + 2] * 3;
    const ax = pos[a], az = pos[a + 2], bx = pos[b], bz = pos[b + 2], dx = pos[d], dz = pos[d + 2];
    const den = (bz - dz) * (ax - dx) + (dx - bx) * (az - dz);
    if (Math.abs(den) < 1e-9) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, dx) - X0) / P1)), i1 = Math.min(GX - 1, Math.ceil((Math.max(ax, bx, dx) - X0) / P1));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz, dz) - Z0) / P1)), j1 = Math.min(GZ - 1, Math.ceil((Math.max(az, bz, dz) - Z0) / P1));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = X0 + i * P1, pz = Z0 + j * P1;
      const l1 = ((bz - dz) * (px - dx) + (dx - bx) * (pz - dz)) / den, l2 = ((dz - az) * (px - dx) + (ax - dx) * (pz - dz)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      grade[j * GX + i] = Math.round((l1 * pos[a + 1] + l2 * pos[b + 1] + l3 * pos[d + 1]) * 100);
    }
  }
  const h = (a, b) => { if (a < 0 || b < 0 || a >= GX || b >= GZ) return 0; const y = grade[b * GX + a]; return y === VAZIO ? 0 : y / 100; };
  const altura = (x, z) => {
    const fx = (x - X0) / P1, fz = (z - Z0) / P1, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
  };

  // ---------- texturas das ruas ----------
  const carregaImg = (nome) => new Promise((ok, no) => {
    const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = base + nome;
  });
  const [imA, imB] = await Promise.all([carregaImg('ruas_a.webp'), carregaImg('ruas_b.webp')]);
  const mk = (im) => {
    const t = new THREE.Texture(im);
    t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t;
  };
  const [x0, z0, x1, z1] = [meta.recorte_lv95[0] - meta.origem_lv95[0], -(meta.recorte_lv95[3] - meta.origem_lv95[1]),
    meta.recorte_lv95[2] - meta.origem_lv95[0], -(meta.recorte_lv95[1] - meta.origem_lv95[1])];
  // luz das ruas à noite (2026-12-09, o Living Utrecht): uma máscara pela classe do OSM, avenidas claras, ruas de bairro
  // fracas, caminhos de parque quase apagados; desenhada uma vez num canvas (~1,7 m por pixel) e borrada para virar halo
  // Vai no canal alfa de ruas_b (a imagem é RGB, o alfa estava livre): uma textura a mais estourava os 16 samplers do
  // shader do chão com as cascatas de sombra. Montada depois da abertura (o laço em 13 MP levava segundos): até lá a
  // textura é a ruas_b pura, e o uniform troca de valor sem recompilar
  function montarLuzRuas() {
    const W = imB.naturalWidth, H = imB.naturalHeight, k = 4, w = Math.ceil(W / k), h = Math.ceil(H / k);
    // as linhas num canvas 4 vezes menor; o halo é um blur nesse canvas pequeno
    const cp = document.createElement('canvas'); cp.width = w; cp.height = h;
    const gp = cp.getContext('2d'), sx = w / (x1 - x0), sz = h / (z1 - z0);
    const NIVEL = { primary: [1, 16], secondary: [0.9, 14], tertiary: [0.75, 12], primary_link: [0.8, 10], secondary_link: [0.7, 10], motorway_link: [0.7, 10],
      unclassified: [0.5, 9], residential: [0.45, 9], living_street: [0.4, 8], pedestrian: [0.55, 10], road: [0.4, 8], service: [0.22, 6],
      footway: [0.12, 4], path: [0.06, 3], cycleway: [0.15, 4], steps: [0.12, 3], platform: [0.5, 6] };
    gp.fillStyle = '#000'; gp.fillRect(0, 0, w, h); gp.lineCap = gp.lineJoin = 'round'; gp.globalCompositeOperation = 'lighten';
    for (const l of ruas?.linhas || []) {
      const n = NIVEL[l.t]; if (!n || l.c.length < 4) continue;
      const v = Math.round(255 * n[0]); gp.strokeStyle = `rgb(${v},${v},${v})`; gp.lineWidth = Math.max(1, n[1] * sx);
      gp.beginPath(); for (let i = 0; i < l.c.length; i += 2) { const px = (l.c[i] - x0) * sx, pz = (l.c[i + 1] - z0) * sz; i ? gp.lineTo(px, pz) : gp.moveTo(px, pz); } gp.stroke();
    }
    const cb = document.createElement('canvas'); cb.width = w; cb.height = h; const gb = cb.getContext('2d', { willReadFrequently: true });
    gb.filter = 'blur(1.5px)'; gb.drawImage(cp, 0, 0);
    const luz = gb.getImageData(0, 0, w, h).data;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(imB, 0, 0);
    const px = g.getImageData(0, 0, W, H).data;
    for (let y = 0, i = 3; y < H; y++) { const ly = Math.min(h - 1, (y / k) | 0) * w; for (let x = 0; x < W; x++, i += 4) px[i] = luz[(ly + ((x / k) | 0)) * 4]; }
    const t = new THREE.DataTexture(px, W, H, THREE.RGBAFormat);
    t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
    t.onUpdate = () => { t.image.data = null; }; // depois de subir para a GPU, solta os 54 MB do JS (perder o contexto recarrega a página)
    const velha = U.uRuasB.value; U.uRuasB.value = t; velha.dispose();
  }
  const U = {
    uRuasA: { value: mk(imA) }, uRuasB: { value: mk(imB) }, uRuasRet: { value: new THREE.Vector4(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)) },
    uRuasOn: { value: 1 }, uLuzNoite: { value: 0 },
  };

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    injetarLuzPostes(s); // luz dos postes com direção e reflexo no asfalto (luz-postes.js)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vChaoP; varying float vChaoY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvChaoP = position.xz; vChaoY = position.y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vChaoP; varying float vChaoY; uniform sampler2D uRuasA; uniform sampler2D uRuasB; uniform vec4 uRuasRet; uniform float uRuasOn;
uniform float uLuzNoite;
float hsh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hsh(i), hsh(i + vec2(1, 0)), f.x), mix(hsh(i + vec2(0, 1)), hsh(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { return vnoise(p) * 0.6 + vnoise(p * 2.1 + 7.3) * 0.4; }
float gRelevo = 0.0; // relevo fino da rua (m), só perto da câmera: vira normal em <normal_fragment_maps>`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  if (uRuasOn > 0.5) {
    vec2 uvR = (vChaoP - uRuasRet.xy) * uRuasRet.zw;
    vec4 ra = texture2D(uRuasA, uvR), rb = texture2D(uRuasB, uvR);
    // fora do recorte (a folga de 6 m) a máscara não vale: o ClampToEdge esticaria a última coluna dela pela folga (2026-12-06)
    float dentroR = step(0.0, uvR.x) * step(uvR.x, 1.0) * step(0.0, uvR.y) * step(uvR.y, 1.0); ra *= dentroR; rb *= dentroR;
    float dist = length(vViewPosition);
    // o desenho das pedras some quando elas ficam menores que o pixel (fwidth), não só pela distância: rasante, cintilava
    vec2 fwC = fwidth(vChaoP); float pxC = max(fwC.x, fwC.y);
    float perto = (1.0 - smoothstep(35.0, 170.0, dist)) * (1.0 - smoothstep(0.05, 0.16, pxC)) * uRuasOn;
    float asf = ra.r, pav = ra.g, cal = ra.b, ao = rb.g;
    float cobre = clamp(asf + pav + cal, 0.0, 1.0) * uRuasOn;
    if (cobre > 0.003 || rb.b + rb.r > 0.003) {
    float ruido = fbm(vChaoP * 0.9), mancha = fbm(vChaoP * 0.18 + 3.1);
    vec3 foto = diffuseColor.rgb;
    // cores em espaço linear (2026-12-04, Street View): asfalto ~#4c4c4f na tela, pedra ~#66–#82, laje ~#8b; antes os
    // valores pareciam sRGB e o chão saía quase branco
    // asfalto: cinza quente, grão fino e manchas largas; rugosidade com ruído
    float grao = hsh(floor(vChaoP * 14.0));
    vec3 cAsf = vec3(0.075, 0.075, 0.08) * (0.82 + 0.3 * mancha + (grao - 0.5) * 0.18 * perto);
    // paralelepípedo: fileiras desencontradas de pedras de ~16 x 11 cm, junta escura, cor por pedra
    // em leque (Segmentbogenpflaster, como nas praças e ruas antigas de Basel no Street View): arcos de 1,6 m de corda,
    // pedras de ~16 x 11 cm assentadas ao longo de cada arco
    vec2 gq = vChaoP / 1.6, fq = fract(gq) - vec2(0.5, 0.0), cq = floor(gq);
    float rq = length(fq + vec2(0.0, 0.75)), aq = atan(fq.x, fq.y + 0.75);
    vec2 pp = vec2(aq * rq * 1.6 / 0.17, rq * 1.6 / 0.115 + hsh(cq) * 3.0); float fil = floor(pp.y); pp.x += hsh(vec2(fil, 3.0)) * 8.0;
    vec2 cel = floor(pp), fr = fract(pp);
    float junta = 1.0 - smoothstep(0.0, 0.16, min(min(fr.x, 1.0 - fr.x) * 0.7, min(fr.y, 1.0 - fr.y)));
    float tom = hsh(cel);
    vec3 cPav = mix(vec3(0.12, 0.118, 0.115), vec3(0.22, 0.205, 0.19), tom) * (0.85 + 0.25 * mancha);
    cPav = mix(cPav, cPav * 0.45, junta * perto);
    cPav = mix(cPav, vec3(0.17, 0.162, 0.155) * (0.9 + 0.2 * mancha), 1.0 - perto);
    // calçada: lajes de 60 cm com juntas finas, mais clara e lisa onde se pisa
    vec2 lp = vChaoP / 0.6; vec2 lf = fract(lp);
    float jl = 1.0 - smoothstep(0.0, 0.035, min(min(lf.x, 1.0 - lf.x), min(lf.y, 1.0 - lf.y)));
    vec3 cCal = vec3(0.26, 0.25, 0.235) * (0.9 + 0.2 * hsh(floor(lp)) * perto + 0.12 * mancha);
    cCal = mix(cCal, cCal * 0.7, jl * perto);
    float cobMat = max(asf + pav + cal, 1e-3);
    vec3 cRua = (cAsf * asf + cPav * pav + cCal * cal) / cobMat;
    // a foto continua mandando no tom (cobertura parcial da máscara = borda macia); o material dá a textura
    float pesoFoto = mix(0.55, 0.18, perto);
    vec3 fotoLum = vec3(dot(foto, vec3(0.299, 0.587, 0.114)));
    vec3 rua = mix(cRua, cRua * (0.62 + fotoLum * 0.7), pesoFoto); // a foto clara do meio-dia não clareia mais a rua
    // ---- de perto (até ~40 m): relevo das pedras, juntas fundas, bueiros e manchas de óleo; de longe nada disso pesa
    float rente = (1.0 - smoothstep(12.0, 40.0, dist)) * uRuasOn;
    if (rente > 0.01) {
      // paralelepípedo abaulado (até 2 cm no meio da pedra), laje com junta afundada, asfalto com grão
      float domo = (1.0 - junta) * (0.6 + 0.4 * hsh(cel + 3.0));
      float laje = 1.0 - jl;
      gRelevo = rente * (pav * 0.02 * domo + cal * 0.006 * laje + asf * 0.003 * (1.0 - smoothstep(0.006, 0.02, pxC)) * hsh(floor(vChaoP * 40.0))) / cobMat * cobre;
      // manchas de óleo e de chuva no asfalto
      float oleo = smoothstep(0.62, 0.8, fbm(vChaoP * 1.7 + 11.0)) * asf;
      rua *= 1.0 - 0.25 * oleo * rente;
      // bueiros e tampas de ferro: um a cada ~20 m de asfalto, sorteado por célula
      vec2 cB = floor(vChaoP / 19.0), oB = (vec2(hsh(cB), hsh(cB + 5.0)) * 0.6 + 0.2) * 19.0;
      float dB = length(vChaoP - (cB * 19.0 + oB));
      float tampa = (1.0 - smoothstep(0.33, 0.36, dB)) * step(0.6, asf) * step(0.35, hsh(cB + 9.0));
      float aro = smoothstep(0.27, 0.29, dB) * (1.0 - smoothstep(0.33, 0.35, dB));
      float grelha = step(0.5, fract(dot(vChaoP, vec2(0.7071)) * 9.0));
      vec3 ferro = vec3(0.16, 0.15, 0.14) * (0.8 + 0.4 * grelha) * (1.0 - 0.4 * aro);
      rua = mix(rua, ferro, tampa * rente);
      gRelevo += tampa * rente * (aro * 0.01 - 0.004);
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, rua, cobre * 0.92);
    // leito do bonde: concreto escuro; marca de faixa branca
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.098, 0.095) * (0.9 + 0.2 * ruido), rb.b * 0.7 * uRuasOn);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.84, 0.78), rb.r * 0.85 * (0.4 + 0.6 * perto));
    // oclusão falsa junto às fachadas (só a luz indireta, mas aqui basta escurecer o chão)
    diffuseColor.rgb *= mix(1.0, 0.62, ao * uRuasOn * cobre);
    // rugosidade: asfalto e calçada gastos ficam mais lisos no meio (mancha), pedra áspera
    roughnessFactor = clamp(0.95 - 0.28 * mancha * (asf + cal) - 0.06 * ruido + 0.05 * pav, 0.4, 1.0);
    }
    diffuseColor.rgb *= mix(1.0, 0.62, ao * uRuasOn * 0.35 * (1.0 - cobre));
    // fora das ruas, de perto (até ~140 m): a foto aérea (10–25 cm por pixel) vista rente vira um borrão liso; ganha manchas
    // largas e um grão leve, como terra batida, grama rala e cascalho, para não parecer uma foto esticada
    { float pertoD = (1.0 - smoothstep(25.0, 140.0, length(vViewPosition))) * (1.0 - clamp(cobre, 0.0, 1.0));
      if (pertoD > 0.01) {
        // o que a foto mostra verde vira grama (tufos e fios); o resto, praça e pátio, calçamento de pedra em fiadas (2026-12-25)
        vec3 cF = diffuseColor.rgb;
        float veg = smoothstep(0.02, 0.14, (cF.g - max(cF.r, cF.b)) / max(cF.g, 1e-3));
        vec2 fwD = fwidth(vChaoP); float pxD = max(fwD.x, fwD.y), fD = pertoD * (1.0 - smoothstep(0.05, 0.16, pxD));
        float tufo = vnoise(vChaoP * 5.0) * 0.5 + vnoise(vChaoP * 23.0) * 0.5;
        vec3 cG = cF * vec3(0.92, 1.06, 0.72) * (0.62 + 0.76 * tufo);
        vec2 qD = vChaoP / vec2(0.21, 0.14); float fiD = floor(qD.y); qD.x += hsh(vec2(fiD, 5.0)) * 4.0;
        vec2 frD = fract(qD); float juD = 1.0 - smoothstep(0.0, 0.14, min(min(frD.x, 1.0 - frD.x) * 0.8, min(frD.y, 1.0 - frD.y)));
        vec3 cP = cF * (0.8 + 0.36 * hsh(floor(qD))) * (1.0 - 0.45 * juD);
        diffuseColor.rgb = mix(cF * (1.0 + pertoD * 0.25 * (fbm(vChaoP * 1.7) - 0.5)), mix(cP, cG, veg), fD);
        gRelevo += fD * mix((1.0 - juD) * 0.012, tufo * 0.02, veg);
      }
    }
  }`)
      // encosta íngreme (as margens do Reno sob a Pfalz e o Rheinsprung, os taludes): a foto aérea, vista de cima, esticava
      // num borrão verde na parede; ali vira muro de arrimo em blocos de arenito e calcário, com hera aqui e ali
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (uLuzNoite > 0.01) { // luz das ruas: sódio quente nas avenidas, LED mais frio e fraco nas de bairro
    vec2 uvL = (vChaoP - uRuasRet.xy) * uRuasRet.zw;
    float l = texture2D(uRuasB, uvL).a * step(0.0, uvL.x) * step(uvL.x, 1.0) * step(0.0, uvL.y) * step(uvL.y, 1.0);
    // de perto quem ilumina é cada poste (luz-postes.js): aqui fica só um fundo fraco, e a máscara volta inteira de longe
    float longeL = mix(0.3, 1.0, smoothstep(59.0, 96.0, length(vViewPosition)));
    totalEmissiveRadiance += mix(vec3(0.55, 0.5, 0.42), vec3(1.0, 0.66, 0.32), smoothstep(0.5, 0.9, l)) * l * l * 0.85 * uLuzNoite * longeL; // 1,4 → 0,85 (2026-12-15): de cima o asfalto ficava cinza-claro, nevoento
  }
  { vec3 nW = inverseTransformDirection(normal, viewMatrix);
    float ingreme = 1.0 - smoothstep(0.5, 0.78, nW.y);
    if (ingreme > 0.01) {
      // fiadas pela coordenada do eixo mais de frente (x ou z), não pela tangente de cada triângulo: a tangente mudava de
      // faceta em faceta do relevo e os blocos saíam em zigue-zague no barranco do Rheinsprung e da Pfalz (visto do Reno)
      vec2 q = vec2(abs(nW.x) > abs(nW.z) ? vChaoP.y : vChaoP.x, vChaoY) / vec2(0.95, 0.42);
      float fil = floor(q.y); q.x += hsh(vec2(fil, 7.0)) * 3.0;
      vec2 cel = floor(q), fr = fract(q);
      float junta = 1.0 - smoothstep(0.0, 0.08, min(min(fr.x, 1.0 - fr.x) * 0.45, min(fr.y, 1.0 - fr.y)));
      float tom = hsh(cel);
      vec3 cPedra = mix(vec3(0.56, 0.53, 0.48), vec3(0.60, 0.46, 0.40), step(0.72, tom)) * (0.85 + 0.25 * tom);
      cPedra *= 1.0 - 0.4 * junta;
      float hera = smoothstep(0.58, 0.78, fbm(vChaoP * 0.12 + vChaoY * 0.08));
      cPedra = mix(cPedra, vec3(0.19, 0.28, 0.13) * (0.75 + 0.5 * fbm(vChaoP * 2.3 + vChaoY)), hera * 0.85);
      diffuseColor.rgb = mix(diffuseColor.rgb, cPedra, ingreme * 0.88);
    }
  }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  { // relevo fino (bump) a partir de gRelevo: método de Mikkelsen, como o bumpmap do three
    vec2 dH = vec2(dFdx(gRelevo), dFdy(gRelevo));
    if (abs(dH.x) + abs(dH.y) > 1e-6) {
      vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
      float det = dot(sx, r1);
      normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2));
    }
  }`);
  };
  // a primeira Mesh de bloco é a `malha` (material, raio com recursive), as outras são filhas dela
  await respira();
  const [malha, ...resto] = malhasPorBloco(THREE, g, mat, faixas, pos, 'relevo');
  for (const m of [malha, ...resto]) m.receiveShadow = true;
  if (resto.length) malha.add(...resto);
  orto.chao(malha);

  // ---------- meio-fio, trilhos, fio e postes ----------
  const grupo = new THREE.Group();
  const caixa = (pts, larg, alto, dy, cor, opts = {}) => {
    // fita com seção retangular larg × alto ao longo de pts [[x, y, z]...] (y = chão); devolve a malha
    const P = [], I = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const [x, y, z] = pts[i];
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0], tz = b[2] - a[2]; const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
      const nx = -tz * larg / 2, nz = tx * larg / 2, y0 = y + dy, y1 = y + dy + alto;
      P.push(x - nx, y0, z - nz, x - nx, y1, z - nz, x + nx, y1, z + nz, x + nx, y0, z + nz);
    }
    for (let i = 0; i < n - 1; i++) {
      const o = i * 4, p = o + 4;
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) I.push(o + a, p + a, o + b, o + b, p + a, p + b);
    }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); gg.setIndex(I); gg.computeVertexNormals();
    const m = new THREE.Mesh(gg, new THREE.MeshStandardMaterial({ color: cor, roughness: 0.6, metalness: 0, side: THREE.DoubleSide, ...opts }));
    m.castShadow = true; m.receiveShadow = true; return m;
  };
  const fundir = (geos) => {
    const P = [], I = []; let o = 0;
    for (const gg of geos) { P.push(...gg.attributes.position.array); I.push(...Array.from(gg.index.array, (v) => v + o)); o += gg.attributes.position.count; }
    const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); r.setIndex(I); r.computeVertexNormals(); return r;
  };
  // meio-fio: fita de 18 cm de largura e 14 cm de altura sobre a linha da calçada
  await respira();
  {
    const gs = [];
    for (const c of ruas.meio_fio ?? []) {
      const pts = [];
      for (let i = 0; i < c.length - 2; i += 2) {
        const n = Math.max(1, Math.ceil(Math.hypot(c[i + 2] - c[i], c[i + 3] - c[i + 1]) / 3));
        for (let k = 0; k < n; k++) { const x = c[i] + ((c[i + 2] - c[i]) * k) / n, z = c[i + 1] + ((c[i + 3] - c[i + 1]) * k) / n; pts.push([x, altura(x, z), z]); }
      }
      pts.push([c[c.length - 2], altura(c[c.length - 2], c[c.length - 1]), c[c.length - 1]]);
      if (pts.length > 1) gs.push(caixa(pts, 0.2, 0.14, 0.0, 0).geometry);
    }
    if (gs.length) {
      const m = new THREE.Mesh(fundir(gs), new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.85 }));
      m.receiveShadow = true; m.castShadow = false; m.name = 'meio-fio'; { const b = emBlocos(THREE, m, 250, 600); ceu.semAO.push(b); grupo.add(b); } // sem sombra própria: 14 cm não se veem no mapa de sombra; de longe a máscara da rua já desenha a calçada
    }
  }
  // bonde: dois trilhos a 1 m (bitola métrica, eixo a eixo), fio a 5,6 m e postes a cada ~32 m
  await respira();
  {
    const trilhos = [], fios = [], postes = [], visto = new Set();
    // a via que sai do recorte é cortada na borda (antes era descartada inteira, e o trilho tinha um vão de dezenas de metros
    // até o do cantão, ruas_cantao.js, que começa na borda); a ponte que sai continua inteira de fora (cotas das pontas)
    const noRec = (x, z) => x >= REC.x0 - 0.5 && x <= REC.x1 + 0.5 && z >= REC.z0 - 0.5 && z <= REC.z1 + 0.5;
    const vias = [];
    for (const l of ruas.linhas) {
      if (l.t !== 'tram') continue;
      const c = l.c, pts = [];
      for (let i = 0; i < c.length - 2; i += 2) {
        const n = Math.max(1, Math.ceil(Math.hypot(c[i + 2] - c[i], c[i + 3] - c[i + 1]) / 2));
        for (let k = 0; k < n; k++) pts.push([c[i] + ((c[i + 2] - c[i]) * k) / n, c[i + 1] + ((c[i + 3] - c[i + 1]) * k) / n]);
      }
      pts.push([c[c.length - 2], c[c.length - 1]]);
      if (pts.every(([x, z]) => noRec(x, z))) { vias.push([l, pts]); continue; }
      if (l.ponte) continue;
      let cur = [];
      for (const p of pts) { if (noRec(...p)) cur.push(p); else { if (cur.length > 1) vias.push([l, cur]); cur = []; } }
      if (cur.length > 1) vias.push([l, cur]);
    }
    for (const [l, pts] of vias) {
      const hA = cotaPonta(altura, ...pts[0], ...pts[1]), hB = cotaPonta(altura, ...pts.at(-1), ...pts.at(-2));
      const y = (i) => (l.ponte ? hA + (hB - hA) * (i / (pts.length - 1)) + 0.6 : // ponte: trilho rente à faixa da pista (0,6 m), não enterrado nela
        altura(pts[i][0], pts[i][1]) + 0.02); // embutido: só a cabeça do trilho aparece (Street View, 2026-12-05)
      for (const lado of [-0.5, 0.5]) {
        const f = pts.map(([x, z], i) => {
          const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          return [x - ((b[1] - a[1]) / L) * lado, y(i), z + ((b[0] - a[0]) / L) * lado];
        });
        trilhos.push(caixa(f, 0.065, 0.035, 0, 0).geometry);
      }
      // fio de contato em zigue-zague (±20 cm entre postes, para não gastar o pantógrafo num ponto só)
      let accZ = 0; const zig = [];
      for (let i = 0; i < pts.length; i++) { if (i) accZ += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); zig.push(0.2 * Math.sin((accZ / 32) * Math.PI)); }
      const wire = pts.map(([x, z], i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [x - ((b[1] - a[1]) / L) * zig[i], y(i) + 5.4, z + ((b[0] - a[0]) / L) * zig[i]];
      });
      for (let i = 0; i < wire.length - 1; i++) fios.push(...wire[i], ...wire[i + 1]);
      let acc = 0;
      for (let i = 1; i < pts.length; i++) {
        acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        if (acc < 32) continue;
        acc = 0;
        const a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
        // postes dos dois lados (5,5 m do trilho), cabo de suspensão atravessando a rua e um pendural até o fio de contato
        const yb = y(i), lados = [];
        for (const sg of [1, -1]) {
          const px = b[0] + nx * 5.5 * sg, pz = b[1] + nz * 5.5 * sg; // via dupla: 5,5 m de cada trilho cai na calçada de cada lado
          const key = `${Math.round(px / 4)}_${Math.round(pz / 4)}`;
          lados.push([px, pz]);
          if (visto.has(key)) continue;
          visto.add(key); postes.push([px, altura(px, pz) + (l.ponte ? yb - altura(b[0], b[1]) : 0), pz, b[0], b[1]]);
        }
        if (!l.ponte) {
          const ys = yb + 6.6;
          fios.push(lados[0][0], ys, lados[0][1], lados[1][0], ys, lados[1][1]); // cabo de suspensão, de poste a poste
          fios.push(b[0], ys, b[1], wire[i][0], wire[i][1], wire[i][2]);         // pendural até o fio de contato
        }
      }
    }
    if (trilhos.length) {
      const m = new THREE.Mesh(fundir(trilhos), new THREE.MeshStandardMaterial({ color: 0x8b8e92, roughness: 0.4, metalness: 0.35 }));
      m.receiveShadow = true; m.name = 'trilhos'; { const b = emBlocos(THREE, m, 250, 900); ceu.semAO.push(b); grupo.add(b); } // rentes ao chão: sem sombra própria
    }
    if (fios.length) {
      const gf = new THREE.BufferGeometry(); gf.setAttribute('position', new THREE.Float32BufferAttribute(fios, 3));
      const lf = new THREE.LineSegments(gf, new THREE.LineBasicMaterial({ color: 0x2a2622 })); lf.name = 'fio'; lf.frustumCulled = false; grupo.add(lf);
    }
    if (postes.length) {
      // poste de concreto cinza, ~7,4 m, mais grosso embaixo (Street View: Centralbahnplatz, Markthalle, Messeplatz)
      const poste = new THREE.CylinderGeometry(0.1, 0.16, 7.4, 8).translate(0, 3.7, 0);
      const topo = new THREE.CylinderGeometry(0.11, 0.1, 0.25, 8).translate(0, 7.5, 0);
      const gp = fundir([poste, topo]);
      const im = new THREE.InstancedMesh(gp, new THREE.MeshStandardMaterial({ color: 0x9a9a98, roughness: 0.85, metalness: 0.05 }), postes.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), e = new THREE.Vector3(), esc = new THREE.Vector3(1, 1, 1);
      postes.forEach(([x, y, z, tx, tz], i) => {
        q.setFromAxisAngle(up, Math.atan2(x - tx, z - tz) + Math.PI); // o braço (−z local) aponta ao trilho
        m4.compose(e.set(x, y, z), q, esc); im.setMatrixAt(i, m4);
      });
      im.castShadow = true; im.name = 'postes'; grupo.add(fatiarInstancias(THREE, im, 150, 900)); // por célula, some de longe
    }
  }
  await respira();
  // ---------- faixas de pedestre e setas de faixa (script/faixas.py): decalque no relevo, sem sombra ----------
  // listras amarelas (a zebra suíça) e setas brancas, em fitas rentes ao chão com polygonOffset, por célula de 200 m
  // (blocos.js liga e desliga pela distância). Dados à parte (faixas.json): se faltar, a cidade segue sem pintura.
  const estatPintura = { listras: 0, setas: 0 };
  try {
    const rf = await fetch(base + 'faixas.json');
    const F = rf.ok ? await rf.json() : null;
    if (F) {
      const AMARELO = new THREE.Color(0xe6bf1c), BRANCO = new THREE.Color(0xe9e7df), LIFT = 0.04;
      const cel = new Map();
      const celula = (x, z, nome) => { const k = `${nome}${Math.floor(x / 200)},${Math.floor(z / 200)}`; if (!cel.has(k)) cel.set(k, { nome, p: [] }); return cel.get(k).p; };
      // triângulo (x, z) ×3 apoiado no relevo; a normal vai explícita para cima (o lado do enrolamento não importa)
      const tri = (p, a, b, c) => { const cruz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (cruz > 0) [b, c] = [c, b]; for (const [x, z] of [a, b, c]) p.push(x, altura(x, z) + LIFT, z); }; // anti-horário visto de cima (normal para cima)
      for (const [x, z, ang, n] of F.z) {
        const ux = Math.sin(ang), uz = Math.cos(ang), wx = uz, wz = -ux, p = celula(x, z, 'z');
        for (let k = 0; k < n; k++) {
          const cx = x + ux * k, cz = z + uz * k;
          // 0,5 m ao longo da travessia por 3,5 m na direção da rua, em 3 trechos para seguir o abaulamento da pista
          for (let j = 0; j < 3; j++) {
            const b0 = -1.75 + (3.5 * j) / 3, b1 = b0 + 3.5 / 3;
            const A = [cx - ux * 0.25 + wx * b0, cz - uz * 0.25 + wz * b0], B = [cx + ux * 0.25 + wx * b0, cz + uz * 0.25 + wz * b0];
            const C = [cx + ux * 0.25 + wx * b1, cz + uz * 0.25 + wz * b1], D = [cx - ux * 0.25 + wx * b1, cz - uz * 0.25 + wz * b1];
            tri(p, A, B, C); tri(p, A, C, D);
          }
          estatPintura.listras++;
        }
      }
      // seta: componentes em (u à direita, v à frente) a partir da base; fita de 0,22 m e ponta de 0,9 m de largura
      const fita = (pts, larg) => pts.slice(1).map((q, i) => { const o = pts[i], dx = q[0] - o[0], dv = q[1] - o[1], L = Math.hypot(dx, dv), nx = dv / L * larg / 2, nv = -dx / L * larg / 2, ex = dx / L * 0.06, ev = dv / L * 0.06;
        const a = [o[0] - ex - nx, o[1] - ev - nv], b = [q[0] + ex - nx, q[1] + ev - nv], c = [q[0] + ex + nx, q[1] + ev + nv], d = [o[0] - ex + nx, o[1] - ev + nv]; return [a, b, c, a, c, d]; }).flat();
      const ponta = (e, d) => [[e[0] + d[1] * 0.45, e[1] - d[0] * 0.45], [e[0] - d[1] * 0.45, e[1] + d[0] * 0.45], [e[0] + d[0] * 0.9, e[1] + d[1] * 0.9]];
      const R = Math.SQRT1_2;
      const seta = (m) => {
        const t = [];
        if (m & 2) { t.push(...fita([[0, 0], [0, 3]], 0.22), ...ponta([0, 3], [0, 1])); }
        for (const [bit, s] of [[1, -1], [4, 1]]) {
          if (!(m & bit)) continue;
          const v0 = (m & 2) ? 1.4 : 1.5, e = [s * 0.85, v0 + 0.85];
          t.push(...fita((m & 2) ? [[0, v0], e] : [[0, 0], [0, v0], e], 0.22), ...ponta(e, [s * R, R]));
        }
        return t;
      };
      const modelos = new Map();
      for (const [x, z, ang, m] of F.s) {
        if (!modelos.has(m)) modelos.set(m, seta(m));
        const fx = Math.sin(ang), fz = Math.cos(ang), rx = -fz, rz = fx, p = celula(x, z, 's');
        const T = modelos.get(m);
        for (let i = 0; i < T.length; i += 3) tri(p, ...[0, 1, 2].map((q) => [x + rx * T[i + q][0] + fx * T[i + q][1], z + rz * T[i + q][0] + fz * T[i + q][1]]));
        estatPintura.setas++;
      }
      const mat = { z: new THREE.MeshLambertMaterial({ color: AMARELO, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }),
        s: new THREE.MeshLambertMaterial({ color: BRANCO, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }) };
      const grupoPintura = new THREE.Group(); grupoPintura.name = 'faixas pintadas';
      for (const { nome, p } of cel.values()) {
        const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
        gg.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(p.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
        gg.computeBoundingSphere();
        const im = new THREE.InstancedMesh(gg, mat[nome], 1); im.setMatrixAt(0, new THREE.Matrix4()); im.name = nome === 'z' ? 'faixas de pedestre' : 'setas de faixa';
        grupoPintura.add(fatiarInstancias(THREE, im, 1e6, nome === 'z' ? 280 : 220));
      }
      grupo.add(grupoPintura);
    }
  } catch (e) { console.warn('faixas.json', e); }
  // dentro(x, z): o relevo cobre o ponto? (fora do recorte a grade fica vazia e altura() devolve 0)
  const dentro = (x, z) => { if (x < REC.x0 - 0.5 || x > REC.x1 + 0.5 || z < REC.z0 - 0.5 || z > REC.z1 + 0.5) return false; const i = Math.round((x - X0) / P1), j = Math.round((z - Z0) / P1); return i >= 0 && j >= 0 && i < GX && j < GZ && grade[j * GX + i] !== VAZIO; };
  // alturaBorda(x, z): a malha do recorte, também na folga além dele; null onde ela não cobre (os quatro nós da célula)
  const alturaBorda = (x, z) => {
    const i = Math.floor((x - X0) / P1), j = Math.floor((z - Z0) / P1);
    if (i < 0 || j < 0 || i >= GX - 1 || j >= GZ - 1) return null;
    for (const q of [j * GX + i, j * GX + i + 1, (j + 1) * GX + i, (j + 1) * GX + i + 1]) if (grade[q] === VAZIO) return null;
    return altura(x, z);
  };
  return { malha, altura, alturaBorda, dentro, grupo, ruas: (on) => { U.uRuasOn.value = on ? 1 : 0; grupo.visible = on; }, estat: { nv, nt, pintura: estatPintura }, luzNoite: U.uLuzNoite, montarLuzRuas };
}
