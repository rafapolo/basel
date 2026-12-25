// O Reno de verdade (tarefa 14): contorno do OSM (data/reno.json, gerado por script/reno.py), superfície com reflexo
// dos prédios e do céu, ondas que descem para noroeste, espuma nas margens e nos pilares, cor pela temperatura e
// turbidez reais (data.bs.ch 100046 e 100323), muros de cais, pilares de ponte e escadas até a água.
// Uso em cidade.js: `const AGUA = await criaAgua({...})`; AGUA.relevo(pos, cores) ajusta o relevo antes das normais;
// AGUA.iniciar({leve}) cria a água depois do céu; AGUA.atualizar(agora) a cada quadro.
import { ceu, corDoCeu } from './ceu.js';
import { MITTLERE, vaosMittlere } from './marcos.js';
import { cotaPonta } from './chao.js';
import { GLSL_BRUMA } from './bruma.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const FLUXO = [-0.62, -0.78]; // rio abaixo: para noroeste (−x oeste, −z norte)

// distância (m, em células de 1 m) até a célula mais próxima onde alvo[i] = 1; chanfro 3-4
function chanfro(alvo, W, H) {
  const d = new Float32Array(W * H), INF = 1e6;
  for (let i = 0; i < d.length; i++) d[i] = alvo[i] ? 0 : INF;
  const A = 1, B = 1.4142;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + A);
    if (y > 0) { v = Math.min(v, d[i - W] + A); if (x > 0) v = Math.min(v, d[i - W - 1] + B); if (x < W - 1) v = Math.min(v, d[i - W + 1] + B); }
    d[i] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x; let v = d[i];
    if (x < W - 1) v = Math.min(v, d[i + 1] + A);
    if (y < H - 1) { v = Math.min(v, d[i + W] + A); if (x < W - 1) v = Math.min(v, d[i + W + 1] + B); if (x > 0) v = Math.min(v, d[i + W - 1] + B); }
    d[i] = v;
  }
  return d;
}

export async function criaAgua({ THREE, cena, renderer, camera, meta, altura, ruas, q }) {
  const [{ Reflector }, reno] = await Promise.all([
    import('three/addons/objects/Reflector.js'),
    fetch('data/reno.json').then((r) => r.json()),
  ]);
  const NIVEL = reno.nivel; // m acima de BASE_Z (superfície da água)
  const R = meta.relevo;
  const X0 = R.x0, Z0 = R.z0, W = (R.nx - 1) * R.passo, H = (R.ny - 1) * R.passo; // 1 m por célula
  const anel = reno.aneis[0];

  // ---- máscara e campo de distância assinado (+ dentro da água, − fora) ----
  // só numa janela em volta do rio (2026-11-20): o recorte inteiro eram 6,6 M células em três passes de chanfro e ~90 MB
  // de campos guardados; fora da janela é terra a mais de 80 m da água
  const MJ = 80;
  let jx0 = Infinity, jz0 = Infinity, jx1 = -Infinity, jz1 = -Infinity;
  for (const a of reno.aneis) for (let i = 0; i < a.length; i += 2) { jx0 = Math.min(jx0, a[i]); jx1 = Math.max(jx1, a[i]); jz0 = Math.min(jz0, a[i + 1]); jz1 = Math.max(jz1, a[i + 1]); }
  const JX0 = Math.max(X0, Math.floor(jx0 - MJ)), JZ0 = Math.max(Z0, Math.floor(jz0 - MJ));
  const JW = Math.min(X0 + W, Math.ceil(jx1 + MJ)) - JX0, JH = Math.min(Z0 + H, Math.ceil(jz1 + MJ)) - JZ0;
  const cv = document.createElement('canvas'); cv.width = JW; cv.height = JH;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.fillStyle = '#000'; cx.fillRect(0, 0, JW, JH);
  cx.fillStyle = '#fff';
  for (const a of reno.aneis) {
    cx.beginPath();
    for (let i = 0; i < a.length; i += 2) cx[i ? 'lineTo' : 'moveTo'](a[i] - JX0, a[i + 1] - JZ0);
    cx.fill();
  }
  const px = cx.getImageData(0, 0, JW, JH).data;
  cv.width = cv.height = 1; // solta o canvas
  const dentro = new Uint8Array(JW * JH), fora = new Uint8Array(JW * JH);
  for (let i = 0; i < JW * JH; i++) { dentro[i] = px[i * 4] > 127 ? 1 : 0; fora[i] = dentro[i] ? 0 : 1; }
  // pilares entram como "terra" para a espuma cercá-los
  const terraPil = Uint8Array.from(fora);
  // pilares: os de reno.json são genéricos (um a cada ~32 m do trecho molhado). Na Mittlere Brücke os arcos de
  // marcos.js têm pilares próprios; os genéricos caíam no meio dos vãos e o topo furava o tabuleiro (a "bolha branca").
  // Lá eles dão lugar aos pilares de marcos.js, só para a espuma (sem geometria: `marco`)
  const pil = (() => {
    const { A, B, larg, pilar } = MITTLERE, L = Math.hypot(B[0] - A[0], B[1] - A[1]), ux = (B[0] - A[0]) / L, uz = (B[1] - A[1]) / L;
    const naPonte = (p) => { const s = (p.x - A[0]) * ux + (p.z - A[1]) * uz, b = -(p.x - A[0]) * uz + (p.z - A[1]) * ux; return Math.abs(b) < larg / 2 && s > 0 && s < L; };
    const outros = reno.pilares.filter((p) => !naPonte(p));
    return outros.concat(vaosMittlere(altura).pilares.map((p) => ({ x: p.x, z: p.z, w: pilar, l: larg + 3, marco: true })));
  })();
  for (const p of pil) {
    const r = Math.ceil(Math.max(p.w, p.l) / 2) + 1;
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const x = Math.round(p.x - JX0) + dx, z = Math.round(p.z - JZ0) + dz;
      if (x < 0 || z < 0 || x >= JW || z >= JH) continue;
      // elipse alinhada ao fluxo
      const u = dx * FLUXO[0] + dz * FLUXO[1], v = -dx * FLUXO[1] + dz * FLUXO[0];
      if ((u / (p.l / 2)) ** 2 + (v / (p.w / 2)) ** 2 <= 1) terraPil[z * JW + x] = 1;
    }
  }
  const dInt = chanfro(fora, JW, JH), dExt = chanfro(dentro, JW, JH), dPil = chanfro(terraPil, JW, JH);
  const dsig = (x, z) => { // + dentro, − fora (m), por célula; fora da janela, terra longe
    const ix = Math.round(x - JX0), iz = Math.round(z - JZ0);
    if (ix < 0 || iz < 0 || ix >= JW || iz >= JH) return -MJ - 1;
    const i = iz * JW + ix;
    return dentro[i] ? dInt[i] : -dExt[i];
  };
  const dados = new Uint8Array(JW * JH * 2);
  for (let i = 0; i < JW * JH; i++) { dados[i * 2] = dentro[i] ? Math.min(255, dPil[i] * 5) : 0; dados[i * 2 + 1] = dentro[i] ? Math.min(255, dInt[i] * 5) : 0; }
  const texDist = new THREE.DataTexture(dados, JW, JH, THREE.RGFormat, THREE.UnsignedByteType);
  texDist.minFilter = texDist.magFilter = THREE.LinearFilter; texDist.needsUpdate = true;

  // alcance da cheia: até onde a água pode transbordar da margem (35 m do contorno, esmaecendo nos últimos 8). O resto é a
  // profundidade do próprio desenho: a água sobe sobre o terreno e o que está mais alto a tapa, então os degraus do
  // Rheinbord, mais baixos que a cota, ficam sob a superfície sem tocar nos prédios
  const ALCANCE = 35;
  const alc = new Uint8Array(JW * JH);
  for (let i = 0; i < JW * JH; i++) alc[i] = dentro[i] ? 0 : Math.round(255 * clamp((ALCANCE - dExt[i]) / 8));
  const texAlc = new THREE.DataTexture(alc, JW, JH, THREE.RedFormat, THREE.UnsignedByteType);
  texAlc.minFilter = texAlc.magFilter = THREE.LinearFilter; texAlc.needsUpdate = true;

  // ---- cor pela temperatura e turbidez ----
  const clima = { ...reno.clima };
  // o Reno ao longo do ano, para quando a data não é a de agora. Vazão: médias mensais de Basel-Rheinhalle, 1891–2020
  // (BAFU, hydrodaten.admin.ch, estação 2289; média 1048 m³/s): regime nival, baixo no inverno e cheio em junho com o degelo
  // dos Alpes. Temperatura: ciclo aproximado da água em Basel (6 °C em fevereiro, 22 °C em agosto). Turbidez: sobe com a
  // vazão (o degelo e as chuvas de verão trazem sedimento; no inverno os lagos suíços deixam o Reno verde e claro)
  const ANO = {
    vazao: [784, 787, 864, 1045, 1295, 1532, 1452, 1252, 1052, 878, 820, 801],
    temp: [6.4, 6.2, 7.8, 10.4, 13.9, 17.6, 20.6, 21.8, 19.4, 15.6, 11.4, 8.2],
  };
  const doMes = (serie, data) => { // interpola entre os meios dos meses
    const [, m, d] = data.split('-').map(Number), f = m - 1 + (d - 15) / 30.5, i = Math.floor(f), k = f - i;
    return serie[(i + 12) % 12] * (1 - k) + serie[(i + 13) % 12] * k;
  };
  const vivo = { ...clima }; // o que data.bs.ch disse (ou o instantâneo de reno.json)
  // ---- nível do Reno (data.bs.ch 100089, estação 2289 Basel-Rheinhalle): a superfície sobe e desce em torno de NIVEL ----
  // REF_RENO: nível médio do Reno em Basel (m ü. M.; a média da série de 100089 é 245,2–245,5). A cena não guarda a cota
  // absoluta: NIVEL é só a água do levantamento, então só a diferença para a média mexe na superfície
  const REF_RENO = 245.5, DELTA_MIN = -1.5, DELTA_MAX = 4, CHEIA_A_PARTIR_DE = 2;
  const forcaCheia = q.get('rio') === 'cheia'; // ?rio=cheia: cheia de +3,5 m para testar
  // window.rio: o que os outros módulos leem (nivel em m ü. M., delta em m sobre a média, cheia se delta > 2 m);
  // AGUA.nivel continua a cota-base da cena, que vida.js, neve.js e cidade.js capturam na abertura
  const rio = window.rio = { nivel: REF_RENO, delta: 0, cheia: false };
  let deltaAlvo = 0, deltaVis = 0, pegelVivo = null, abflussVivo = null; // vis: o que se vê (suaviza as mudanças)
  const uCais = { value: NIVEL }; // uniforme da linha d'água do cais (estruturas)
  let fatorBase = 1, fatorCorrente = 1; // velocidade da correnteza em relação à média: ~ (Q / Qmédio)^0,4 (fórmula de regime, v ∝ Q^0,4)
  function climaDoDia(e) {
    const aoVivo = ceu.aoVivo, qm = doMes(ANO.vazao, e.data), q = aoVivo && abflussVivo != null ? abflussVivo : qm;
    fatorBase = (q / 1048) ** 0.4;
    if (aoVivo) Object.assign(clima, vivo);
    else Object.assign(clima, { temp: doMes(ANO.temp, e.data), turb: 2.5 + 14 * smooth(800, 1550, qm) });
    clima.vazao = q;
    defineNivel();
    corDaAgua(); pintaRotulo(); if (mat) aplicaCores();
  }
  // só ao vivo vale o nível medido; com data escolhida, o nível médio (a menos de ?rio=cheia)
  function defineNivel() {
    deltaAlvo = forcaCheia ? 3.5 : ceu.aoVivo && pegelVivo != null ? clamp(pegelVivo - REF_RENO, DELTA_MIN, DELTA_MAX) : 0;
    rio.delta = deltaAlvo; rio.nivel = REF_RENO + deltaAlvo; rio.cheia = deltaAlvo > CHEIA_A_PARTIR_DE;
  }
  const cRasa = new THREE.Color(), cFunda = new THREE.Color();
  const cBarroR = new THREE.Color('#8f6b3f'), cBarroF = new THREE.Color('#5c4126');
  function corDaAgua() {
    const k = smooth(2, 45, clima.turb ?? 6), f = smooth(4, 24, clima.temp ?? 11); // turvo → marrom-verde; quente → mais verde (algas)
    cRasa.set('#5f9f92').lerp(new THREE.Color('#9a9660'), k).lerp(new THREE.Color('#5f9a6a'), f * 0.25);
    cFunda.set('#1d5a60').lerp(new THREE.Color('#55512c'), k).lerp(new THREE.Color('#1c5a3c'), f * 0.25);
    // cheia: água de barro, marrom-café (atualizada a cada quadro enquanto o nível sobe)
    const m = smooth(0.8, 2.8, deltaVis);
    if (m > 0) { cRasa.lerp(cBarroR, m * 0.9); cFunda.lerp(cBarroF, m * 0.9); }
  }
  corDaAgua();
  const rotulo = document.createElement('div');
  rotulo.style.cssText = 'position:fixed;right:16px;bottom:30px;z-index:5;font:11px/1.2 Inter,system-ui,sans-serif;color:#6b5f48;pointer-events:none;text-shadow:0 0 3px #efe6d2';
  function pintaRotulo() {
    if (clima.temp == null && clima.turb == null) return;
    const f = (n, d = 1) => n.toFixed(d).replace('.', LANG === 'en' ? '.' : ',');
    rotulo.textContent = `${t('Reno', 'Rhine', 'Rhein')}: ${clima.temp != null ? f(clima.temp) + ' °C' : ''}${clima.turb != null ? ` · ${f(clima.turb)} FNU` : ''}${clima.vazao ? ` · ~${Math.round(clima.vazao / 10) * 10} m³/s` : ''} · ${t('nível', 'level', 'Pegel')} ${f(rio.nivel)} m${rio.cheia ? ` ${t('(cheia)', '(flood)', '(Hochwasser)')}` : ''} (${forcaCheia ? '?rio=cheia' : ceu.aoVivo ? 'data.bs.ch' : t('média do mês', 'monthly mean', 'Monatsmittel')})`;
  }
  pintaRotulo(); document.body.appendChild(rotulo); addEventListener('lingua', pintaRotulo);
  // dados ao vivo; se falhar (offline), fica o instantâneo de reno.json
  const base = 'https://data.bs.ch/api/explore/v2.1/catalog/datasets';
  Promise.all([
    fetch(`${base}/100046/records?limit=8&order_by=startzeitpunkt%20desc&select=startzeitpunkt,rus_w_o_s3_te`).then((r) => r.json()),
    fetch(`${base}/100323/records?limit=4&order_by=startzeitpunkt%20desc&select=startzeitpunkt,rus_w_o_ms_tr`).then((r) => r.json()),
    // 100089: nível (pegel, m ü. M.) e vazão (abfluss, m³/s) de Basel-Rheinhalle, de 5 em 5 min
    fetch(`${base}/100089/records?limit=6&order_by=timestamp%20desc&select=timestamp,pegel,abfluss`).then((r) => r.json()).catch(() => null),
  ]).then(([a, b, c]) => {
    const pg = c?.results?.find((r) => r.pegel > 200)?.pegel, ab = c?.results?.find((r) => r.abfluss > 0)?.abfluss; // 0 = sensor sem leitura
    if (pg != null) pegelVivo = pg; if (ab != null) abflussVivo = vivo.vazao = ab;
    if (ceu.aoVivo) { clima.vazao = abflussVivo ?? clima.vazao; if (abflussVivo != null) fatorBase = (abflussVivo / 1048) ** 0.4; }
    defineNivel();
    const te = a.results.find((r) => r.rus_w_o_s3_te != null)?.rus_w_o_s3_te, tr = b.results.find((r) => r.rus_w_o_ms_tr != null)?.rus_w_o_ms_tr;
    if (te != null) vivo.temp = te; if (tr != null) vivo.turb = tr;
    if (ceu.aoVivo) { if (te != null) clima.temp = te; if (tr != null) clima.turb = tr; }
    corDaAgua(); pintaRotulo(); if (mat) aplicaCores();
  }).catch(() => {});

  // ---- hook no relevo: dentro da água o leito afunda; fora, a margem sobe até a altura do cais ----
  const bed = new THREE.Color('#5d6a55'), terra = new THREE.Color('#d6caa8');
  const COTA_CAIS = NIVEL + 2.0;
  // a malha do relevo (chao.js, swissALTI3D 0,5 m) já traz a margem; aqui só afunda o leito dentro do contorno
  // (a água plana do DEM ficaria na mesma cota da superfície) e tira a cor de água de fora do contorno
  function relevo(pos, cores) {
    for (let k = 0; k < pos.count; k++) {
      const d = dsig(pos.getX(k), pos.getZ(k));
      // até 4 m no meio do rio (era 0,7 m): de longe, o corte oblíquo do reflexo (Reflector) perde precisão e o leito raso
      // vazava para dentro do espelho d'água, em placas verdes no verão e brancas com neve, que mudavam ao mover e parar
      if (d > 0) { pos.setY(k, Math.min(pos.getY(k), NIVEL - Math.min(4.0, 0.08 + 0.25 * d))); bed.toArray(cores, k * 3); }
      else if (pos.getY(k) < 2.4) terra.toArray(cores, k * 3);
    }
  }

  // ---- geometria: muros de cais, pilares e escadas (construída em iniciar(), depois do relevo) ----
  const grupo = new THREE.Group(); grupo.name = 'agua-estruturas';
  function estruturas() {
  // arenito de cais: blocos de ~2,5 × 0,5 m pintados num canvas (u pelo comprimento do muro, v pela altura).
  // Arenito vermelho-acinzentado do Reno (Buntsandstein), com tom por bloco e junta escura; sorteio com semente
  // (antes era Math.random e um creme claro e uniforme, uma grade regular que denunciava o muro ao longo do rio inteiro)
  let sem = 0x5eed; const rnd = () => { sem = (sem + 0x6d2b79f5) | 0; let t = Math.imul(sem ^ (sem >>> 15), 1 | sem); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const tc = document.createElement('canvas'); tc.width = tc.height = 256;
  { const c = tc.getContext('2d'); c.fillStyle = '#77726a'; c.fillRect(0, 0, 256, 256); // junta clara: de longe a junta escura fazia o muro ler como tijolo
    for (let r = 0; r < 8; r++) for (let b = -1; b < 4; b++) {
      const x = b * 64 + (r % 2) * 32 + Math.round((rnd() - 0.5) * 10), y = r * 32;
      // 2026-11-19: o vermelho dominante lia como tijolo; o cais é quase todo de calcário e arenito cinza-bege, com
      // blocos de arenito vermelho trocados aqui e ali (sob a Pfalz há mais deles)
      const k = rnd(), verm = rnd() < 0.2 ? 1 : 0;
      const R = verm ? 150 + k * 20 : 156 + k * 26, G = verm ? 122 + k * 16 : 152 + k * 24, B = verm ? 108 + k * 14 : 142 + k * 22;
      c.fillStyle = `rgb(${R | 0},${G | 0},${B | 0})`; c.fillRect(x + 2, y + 2, 60, 28);
      for (let i = 0; i < 70; i++) { c.fillStyle = `rgba(${rnd() < 0.5 ? '40,30,25' : '220,200,180'},${rnd() * 0.1})`; c.fillRect(x + 2 + rnd() * 56, y + 2 + rnd() * 25, 1 + rnd() * 5, 1 + rnd() * 3); }
    } }
  const texPedra = new THREE.CanvasTexture(tc); texPedra.wrapS = texPedra.wrapT = THREE.RepeatWrapping; texPedra.colorSpace = THREE.SRGBColorSpace; texPedra.anisotropy = 4;
  texPedra.repeat.set(0.5, 0.5); // o canvas tem 4 × 8 blocos: mesma escala de antes (2,5 × 0,5 m), menos repetição
  const pedra = new THREE.MeshLambertMaterial({ map: texPedra, color: 0xffffff, side: THREE.DoubleSide });
  // faixa molhada e lodo junto à linha d'água (pela altura no mundo), mais escura e esverdeada
  pedra.onBeforeCompile = (sh) => {
    sh.uniforms.uNivelCais = uCais; // a linha d'água do cais sobe junto com o Reno
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vCaisY;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  { vec4 wp = vec4(transformed, 1.0);\n  #ifdef USE_INSTANCING\n  wp = instanceMatrix * wp;\n  #endif\n  vCaisY = (modelMatrix * wp).y; }');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCaisY; uniform float uNivelCais;')
      .replace('#include <map_fragment>', `#include <map_fragment>
  { float molhado = 1.0 - smoothstep(uNivelCais + 0.35, uNivelCais + 1.1, vCaisY);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.5, 0.54, 0.47), molhado * 0.8); }`);
  };
  pedra.customProgramCacheKey = () => 'cais-molhado';
  {
    const pos = [], idx = [], uvs = [];
    const area = anel.reduce((s, _, i) => (i % 2 ? s : s + anel[i] * anel[(i + 3) % anel.length] - anel[(i + 2) % anel.length] * anel[i + 1]), 0);
    const sgn = area > 0 ? 1 : -1; // normal para fora da água
    const amostras = []; // pontos da margem, de 3 em 3 m; liga: este ponto e o anterior formam um trecho de muro
    const bordaMapa = (x, z) => Math.abs(x - (X0 + W / 2)) > W / 2 - 3 || Math.abs(z - (Z0 + H / 2)) > H / 2 - 3;
    for (let i = 0; i < anel.length - 2; i += 2) {
      const [ax, az, bx, bz] = [anel[i], anel[i + 1], anel[i + 2], anel[i + 3]];
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.1) continue;
      const nx = (sgn * (bz - az)) / L, nz = (-sgn * (bx - ax)) / L;
      const corte = bordaMapa(ax, az) && bordaMapa(bx, bz); // corte do recorte, não é margem
      const n = Math.max(1, Math.ceil(L / 3));
      for (let k = 0; k <= n; k++) {
        const x0 = ax + ((bx - ax) * k) / n, z0 = az + ((bz - az) * k) / n;
        const x = x0 - nx * 1.8, z = z0 - nz * 1.8; // o muro entra 1,8 m na água: esconde o talude que a grade de 5 m deixa
        const h = Math.max(altura(x0 + nx * 2, z0 + nz * 2), altura(x0 + nx * 4, z0 + nz * 4), altura(x0 + nx * 6, z0 + nz * 6)) - 0.15;
        amostras.push({ x, z, nx, nz, h, liga: k > 0 && !corte });
      }
    }
    // topo do muro: média móvel de ±18 m (a grade de 5 m do relevo serrilha a margem), nunca abaixo da cota do cais
    const N = amostras.length;
    amostras.forEach((a2, i) => {
      let s2 = 0, c2 = 0; for (let j = -6; j <= 6; j++) { s2 += amostras[(i + j + N) % N].h; c2++; }
      a2.topo = Math.max(COTA_CAIS, s2 / c2 + 0.1);
    });
    let acum = 0;
    for (let i = 1; i < N; i++) {
      const A = amostras[i - 1], C = amostras[i]; if (!C.liga) continue;
      const u0 = acum / 5, u1 = (acum += Math.hypot(C.x - A.x, C.z - A.z)) / 5;
      const v0 = pos.length / 3, fundo = NIVEL - 1.2, c = 0.45; // coroamento: laje de 45 cm que avança sobre o chão
      pos.push(A.x, fundo, A.z, C.x, fundo, C.z, C.x, C.topo, C.z, A.x, A.topo, A.z,
        A.x, A.topo, A.z, C.x, C.topo, C.z, C.x + C.nx * c, C.topo, C.z + C.nz * c, A.x + A.nx * c, A.topo, A.z + A.nz * c);
      const vv = (y) => y / 2;
      uvs.push(u0, vv(fundo), u1, vv(fundo), u1, vv(C.topo), u0, vv(A.topo), u0, 0, u1, 0, u1, 0.2, u0, 0.2);
      idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3, v0 + 4, v0 + 5, v0 + 6, v0 + 4, v0 + 6, v0 + 7);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, pedra); m.castShadow = m.receiveShadow = true; m.name = 'muros-de-cais';
    // 2026-11-19: fora. O muro corria a margem inteira, 1,8 m dentro da água, e deixava um canal entre ele e a margem ("não
    // existe rio murado"); com o relevo fino de 0,6 m a margem de verdade (degraus, taludes, cais) já aparece sozinha
    m.visible = false;
    grupo.add(m);
  }
  {
    // pilares: octógonos alongados no sentido da corrente, do leito até a pista da ponte (mesma fórmula de cidade.js)
    const geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1, false).translate(0, 0.5, 0);
    const pg = pil.filter((c) => !c.marco);
    const im = new THREE.InstancedMesh(geo, pedra, pg.length);
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    // a ponte de cada pilar (reno.json) pode ser só um trecho de uma ponte dividida no OSM: com as linhas já juntadas
    // (juntarPontes, chao.js), as pontas passam a ser as cabeceiras da ponte inteira, como a pista
    const inteira = (c) => {
      const tem = (v, p) => { for (let i = 0; i < v.length; i += 2) if (Math.hypot(v[i] - p[0], v[i + 1] - p[1]) < 0.5) return true; return false; };
      const l = ruas.linhas.find((l) => l.ponte && l.c.length > 4 && tem(l.c, c.a) && tem(l.c, c.b));
      if (!l) return c;
      const a = [l.c[0], l.c[1]], b = [l.c.at(-2), l.c.at(-1)], ux = b[0] - a[0], uz = b[1] - a[1];
      return { ...c, a, b, f: ((c.x - a[0]) * ux + (c.z - a[1]) * uz) / (ux * ux + uz * uz) };
    };
    pg.forEach((c0, i) => {
      const c = inteira(c0);
      // pontas como as faixas da ponte (cotaPonta), para o topo ficar sob a pista
      const ux = c.b[0] - c.a[0], uz = c.b[1] - c.a[1];
      const hA = cotaPonta(altura, c.a[0], c.a[1], c.a[0] + ux * 0.01, c.a[1] + uz * 0.01), hB = cotaPonta(altura, c.b[0], c.b[1], c.b[0] - ux * 0.01, c.b[1] - uz * 0.01);
      const topo = hA + (hB - hA) * c.f - 0.2; // dentro da laje de concreto das pontes (cidade.js, de −0,65 a +0,55 m): sem furar o tabuleiro
      const fundo = NIVEL - 2.5;
      e.set(0, -Math.atan2(FLUXO[1], FLUXO[0]) + Math.PI / 2, 0);
      qt.setFromEuler(e); s.set(c.w, Math.max(2, topo - fundo), c.l); p.set(c.x, fundo, c.z);
      im.setMatrixAt(i, m4.compose(p, qt, s));
    });
    im.castShadow = im.receiveShadow = true; im.frustumCulled = false; im.name = 'pilares';
    grupo.add(im);
  }
  {
    // escadas da margem: degraus (OSM highway=steps) com uma ponta a menos de 7 m da água descem até a água
    const degraus = [];
    for (const l of ruas.linhas) {
      if (l.t !== 'steps' || l.c.length < 4) continue;
      const c = l.c, a = [c[0], c[1]], b = [c[c.length - 2], c[c.length - 1]];
      const da = dsig(...a), db = dsig(...b);
      const perto = (d) => d > -7 && d < 3;
      if (!perto(da) && !perto(db)) continue;
      const [agua, terra2] = perto(da) && (!perto(db) || da > db) ? [a, b] : [b, a];
      const Lw = Math.hypot(terra2[0] - agua[0], terra2[1] - agua[1]);
      if (Lw < 3 || Lw > 40) continue;
      const hTopo = altura(terra2[0], terra2[1]), hBase = NIVEL + 0.1;
      if (hTopo - hBase < 0.8 || hTopo - hBase > 7) continue;
      const n = Math.round((hTopo - hBase) / 0.17), run = Lw / n;
      const ang = Math.atan2(terra2[1] - agua[1], terra2[0] - agua[0]);
      for (let k = 0; k < n; k++) {
        const t0 = (k + 0.5) / n;
        degraus.push([agua[0] + (terra2[0] - agua[0]) * t0, agua[1] + (terra2[1] - agua[1]) * t0, hBase + (hTopo - hBase) * ((k + 1) / n), run, ang]);
      }
    }
    if (degraus.length) {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, -0.5, 0), pedra, degraus.length);
      const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      degraus.forEach((d, i) => {
        qt.setFromAxisAngle(up, -d[4]); s.set(d[3] * 1.05, Math.max(0.3, d[2] - (NIVEL - 0.6)), 2.4); p.set(d[0], d[2], d[1]);
        im.setMatrixAt(i, m4.compose(p, qt, s));
      });
      im.castShadow = im.receiveShadow = true; im.frustumCulled = false; im.name = 'escadas-da-margem';
      grupo.add(im);
    }
  }
  cena.add(grupo);
  }

  // ---- superfície ----
  let mat = null, malha = null, reflexo = false, aoMudarOff = null;
  const U = {
    uCheia: { value: 0 }, uBarro: { value: new THREE.Color('#7d5a33') }, uAlc: { value: texAlc }, uTempo: { value: 0 }, uChuvaR: { value: 0 }, uDeriva: { value: 0 }, uDist: { value: texDist }, uDim: { value: new THREE.Vector4(JX0, JZ0, JW, JH) },
    uRasa: { value: cRasa }, uFunda: { value: cFunda }, uFluxo: { value: new THREE.Vector2(...FLUXO) },
    uSolDir: { value: new THREE.Vector3(0, 1, 0) }, uSolCor: { value: new THREE.Color(1, 1, 1) }, uSolI: { value: 1 },
    uZenite: { value: new THREE.Color(0.1, 0.2, 0.5) }, uHoriz: { value: new THREE.Color(0.5, 0.6, 0.7) },
    uLuz: { value: 1 }, uNoite: { value: 0 }, uRefl: { value: 1 },
    uFogCor: { value: new THREE.Color() }, uFogPerto: { value: 900 }, uFogLonge: { value: 2600 },
    // água de fora do recorte (estender): o retângulo do recorte (x0, z0, x1, z1) e a máscara do país (fundo.js)
    uRec: { value: new THREE.Vector4(-1e6, -1e6, 1e6, 1e6) }, uPais: { value: null }, uPaisJ: { value: 20000 },
  };
  const COMUM = `
    uniform float uTempo, uChuvaR, uDeriva, uLuz, uNoite, uRefl, uSolI, uFogPerto, uFogLonge;
    uniform vec4 uDim; uniform vec2 uFluxo; uniform sampler2D uDist;
    uniform vec3 uRasa, uFunda, uSolDir, uSolCor, uZenite, uHoriz, uFogCor;
    uniform vec4 uRec; uniform sampler2D uPais; uniform float uPaisJ; uniform float uCheia; uniform sampler2D uAlc; uniform vec3 uBarro;`;
  const VERT = `
    uniform mat4 textureMatrix; varying vec4 vUvR; varying vec3 vMundo;
    attribute float aFora; varying float vFora;
    void main() {
      vFora = aFora;
      vUvR = textureMatrix * vec4(position, 1.0);
      vec4 w = modelMatrix * vec4(position, 1.0); vMundo = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;
  const FRAG = `
    ${COMUM}
    uniform sampler2D tDiffuse; varying vec4 vUvR; varying vec3 vMundo; varying float vFora;
    ${GLSL_BRUMA}
    float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
    // inclinação da superfície: ondas que andam com a corrente (noroeste) e marolinhas cruzadas
    vec2 onda(vec2 p, float t, float px) {
      vec2 g = vec2(0.0);
      vec2 F = uFluxo, P = vec2(-F.y, F.x);
      const int N = 6;
      float comp[6] = float[6](23.0, 11.0, 6.3, 3.4, 1.9, 1.1);
      float amp[6] = float[6](0.12, 0.09, 0.06, 0.04, 0.026, 0.016);
      float rum[6] = float[6](0.00, 0.55, -0.7, 1.15, -1.3, 0.3);
      for (int i = 0; i < N; i++) {
        float c = cos(rum[i]), s = sin(rum[i]);
        vec2 d = normalize(F * c + P * s);
        float k = 6.2832 / comp[i], w = sqrt(9.81 * k) * 0.8 + 0.6; // um pouco mais rápido que a água parada: lê-se a correnteza
        float fase = dot(d, p) * k - w * t + float(i) * 2.17 + sin(dot(P, p) * 0.05 * float(i + 1)) * 1.5;
        g += d * cos(fase) * amp[i] * k * smoothstep(3.0, 9.0, comp[i] / px);
      }
      // ruído fino arrastado pela corrente
      vec2 a = p * 0.55 - F * t * 0.9, b = p * 1.3 + P * t * 0.3 - F * t * 1.4;
      g += (vec2(vn(a + 3.1) - vn(a - 3.1), vn(a + vec2(0, 3.1)) - vn(a - vec2(0, 3.1))) + 0.5 * vec2(vn(b + 1.7) - vn(b - 1.7), vn(b + vec2(0, 1.7)) - vn(b - vec2(0, 1.7)))) * 0.09 * smoothstep(1.5, 5.0, 1.8 / px);
      return g;
    }
    // pingos de chuva (2026-12-15): em cada célula de ~0,9 m uma gota abre um anel que se espalha e some em ~0,8 s; duas
    // camadas desencontradas. A inclinação do anel entra nas ondas; só de perto (anel menor que uns 3 px vira chiado)
    vec2 pingos(vec2 p, float t) {
      vec2 g = vec2(0.0);
      for (int k = 0; k < 2; k++) {
        vec2 q = p * 1.1 + float(k) * 17.3, c = floor(q), f = fract(q) - 0.5;
        float h = h21(c + float(k) * 7.0);
        vec2 d = f - (vec2(h21(c + 3.3), h21(c + 9.1)) - 0.5) * 0.5;
        float L = length(d), ph = fract(t * 1.25 + h), rr = ph * 0.45;
        float anel = exp(-pow((L - rr) / 0.05, 2.0)) * (1.0 - ph);
        g += (L > 1e-3 ? d / L : vec2(0.0)) * anel * sin((L - rr) * 70.0) * 0.8;
      }
      return g;
    }
    void main() {
      vec2 p = vMundo.xz;
      vec2 uvd = (p - uDim.xy) / uDim.zw;
      vec2 dd = texture2D(uDist, uvd).rg * 51.0; // x: m até a terra ou pilar; y: m até a margem
      // fora da janela do campo de distância (a água do entorno, estender): rio fundo, sem espuma. O ClampToEdge
      // esticaria a última coluna da janela em listras pelo cantão
      bool foraJ = vFora > 0.5 || uvd.x < 0.0 || uvd.y < 0.0 || uvd.x > 1.0 || uvd.y > 1.0;
      if (foraJ) dd = vec2(30.0);
      float alcance = 1.0;
      if (vFora > 1.5) { // transbordo: só onde a cheia alcança e fora do contorno (dentro, a malha do rio já desenha)
        alcance = uCheia > 0.0 && uvd.x > 0.0 && uvd.y > 0.0 && uvd.x < 1.0 && uvd.y < 1.0 ? texture2D(uAlc, uvd).r : 0.0;
        if (alcance < 0.02) discard;
        dd = vec2(30.0, 0.6);
      }
      float dPil = dd.x, dMargem = dd.y;
      // tamanho do pixel no chão: o maior entre a distância e a derivada de tela (rasante, o pixel se estica ao longo
      // da vista e as ondas curtas viravam anéis e moiré regulares); onda menor que ~3 px some
      vec2 fw = fwidth(p);
      float px = max(0.05, max(length(vMundo - cameraPosition) * 0.0016, max(fw.x, fw.y) * 0.9));
      vec2 g = onda(p, uTempo, px);
      // ondas menores perto da margem/pilar (água abrigada) e mais agitadas ao meio
      g *= mix(0.5, 1.0, smoothstep(0.0, 14.0, dPil));
      if (uChuvaR > 0.01) g += pingos(p, uTempo) * uChuvaR * (1.0 - smoothstep(0.06, 0.25, px));
      if (uRefl < 0.5) g *= 0.65; // sem o reflexo das casas, as ondas fortes viravam faixas regulares de céu
      vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
      vec3 V = normalize(cameraPosition - vMundo);
      float cosv = clamp(dot(N, V), 0.0, 1.0);
      float fres = clamp(0.05 + 0.95 * pow(1.0 - cosv, 4.0), 0.0, 1.0);
      vec3 Rv = reflect(-V, N);
      // céu refletido: do horizonte (cor da névoa) ao zênite
      vec3 ceuR = mix(uHoriz * 0.8, uZenite, pow(clamp(Rv.y, 0.0, 1.0), 0.45)); // horizonte refletido um pouco abaixo do céu (a água absorve)
      // sol: disco mais halo, quebrado pelas ondas
      float sd = max(dot(Rv, uSolDir), 0.0);
      // brilho contido: o halo largo e o disco somados estouravam um rastro branco no Reno inteiro nas vistas altas
      vec3 brilho = min(uSolCor * uSolI * (pow(sd, 900.0) * 18.0 + pow(sd, 80.0) * 0.25), vec3(2.2));
      vec3 refl = ceuR;
      if (uRefl < 0.5) {
        // modo leve, sem a textura espelhada (2026-11-20): só o céu azul refletido deixava o Reno inteiro azul vivo. Perto da
        // margem, o raio refletido rasante encontra as casas e as árvores da beira: tom escuro, quente e verde, que some
        // para o meio do rio e para os raios que sobem para o céu
        float beira = (1.0 - smoothstep(4.0, 46.0, dMargem)) * (1.0 - smoothstep(0.04, 0.32, Rv.y));
        vec3 margemR = mix(vec3(0.20, 0.19, 0.15), vec3(0.17, 0.21, 0.14), smoothstep(0.4, 0.6, vn(p * 0.05))) * (0.08 + 0.92 * uLuz);
        refl = mix(mix(ceuR, uHoriz * 0.62, 0.55) * vec3(0.84, 0.94, 0.88), margemR, beira * 0.85); // o reflexo da cidade inteira, na média, puxa o céu para o verde-cinza do modo completo
      } else {
        vec2 uv = vUvR.xy / vUvR.w + g * 0.035;
        vec4 tr = texture2D(tDiffuse, uv);
        // 2026-12-09 (o Living Utrecht): o espelho manda, quebrado pelas ondas; a água escura em vez de turquesa opaca
        refl = mix(ceuR, tr.rgb, tr.a * 0.82);
        // colunas de luz: de noite, só as luzes de verdade (janelas, postes, pontes; o que passa de ~0,5 no reflexo HDR)
        // se esticam na direção de quem olha, em faixas verticais tremidas pelas ondas
        if (uNoite > 0.05) {
          vec3 col = vec3(0.0);
          for (int k = 1; k <= 8; k++) {
            float fk = float(k);
            vec2 o = vec2(g.x * 0.02 * fk + sin(p.x * 0.9 + uTempo * 2.0 + fk) * 0.0015, 0.011 * fk);
            vec3 c = texture2D(tDiffuse, uv + o).rgb;
            col += max(c - 0.45, 0.0) * (1.0 - fk / 9.0);
          }
          refl += col * 0.55 * uNoite * (0.6 + 0.4 * smoothstep(0.0, 0.3, length(g)));
        }
      }
      // corpo da água: mais claro e verde perto da margem (raso), escuro ao meio
      vec3 corpo = mix(uRasa, uFunda, smoothstep(1.0, 22.0, dMargem)) * (0.04 + 0.96 * uLuz) * (uRefl > 0.5 ? 0.72 : 1.0);
      corpo += uHoriz * 0.025;
      vec3 cor = mix(corpo, refl, fres) + brilho * fres * 1.2;
      cor = mix(cor, uBarro * (0.06 + 0.94 * uLuz), uCheia * 0.55 * (1.0 - fres * 0.5)); // cheia: o barro tinge até o reflexo
      // espuma: manchas que descem a corrente, coladas nas margens e nos pilares
      vec2 pf = p * 0.8 - uFluxo * uDeriva * 1.3; // uDeriva: o tempo vezes a força da correnteza do mês
      float ru = vn(pf) * 0.6 + vn(pf * 2.3 + 7.0) * 0.4;
      float perto = 1.0 - smoothstep(0.2, 3.2, dPil + ru * 1.6);
      // rastro depois do pilar (a jusante): amostra a máscara rio acima
      vec2 acima = (p + uFluxo * 7.0 - uDim.xy) / uDim.zw;
      float dAc = foraJ ? 30.0 : texture2D(uDist, acima).r * 51.0;
      float rastro = (1.0 - smoothstep(0.5, 3.0, dAc + ru * 2.0)) * 0.75;
      float espuma = clamp(max(perto, rastro) * smoothstep(0.38, 0.62, ru + 0.15), 0.0, 1.0);
      float linha = 1.0 - smoothstep(0.0, 0.9, dPil);
      espuma = max(espuma, linha * 0.9);
      cor = mix(cor, vec3(0.86, 0.88, 0.86) * (0.05 + 0.95 * uLuz) + uHoriz * 0.05, espuma * 0.85);
      float alfa = mix(0.62, 0.97, smoothstep(0.0, 5.0, dMargem));
      alfa = max(alfa, max(espuma, fres)) * alcance;
      float dist = length(vMundo - cameraPosition);
      cor = mix(cor, uFogCor, brumaF(dist, cameraPosition.y, vMundo.y, uFogPerto, uFogLonge)); // a mesma bruma em camada (bruma.js)
      if (vFora > 0.5) {
        // a água de fora some com a distância do recorte (80 a 650 m; longe, a faixa escura subia pela névoa do horizonte
        // como uma sombra no céu) e fora da Suíça, onde tudo é preto (como em entorno.js)
        vec2 dr = max(uRec.xy - p, p - uRec.zw);
        alfa *= 1.0 - smoothstep(80.0, 650.0, length(max(dr, 0.0)));
        alfa *= texture2D(uPais, (p + uPaisJ) / (2.0 * uPaisJ)).r;
      }
      if (uRefl < 0.5) cor *= 1.0 - 0.6 * uNoite; // sem o espelho, o céu refletido sozinho clareava o rio de noite
      gl_FragColor = vec4(cor, alfa);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  function aplicaCores() { U.uRasa.value = cRasa; U.uFunda.value = cFunda; }

  // forma: o polígono do rio, triangulado (shape y = −z, depois a malha gira −90° em X)
  function geometria() {
    const pts = []; for (let i = 0; i < anel.length - 2; i += 2) pts.push(new THREE.Vector2(anel[i], -anel[i + 1]));
    const s = new THREE.ShapeGeometry(new THREE.Shape(pts)).toNonIndexed(), n0 = s.attributes.position.count;
    // mais um retângulo (aFora = 2) sobre a janela do campo de distância: é o transbordo da cheia, recortado no shader
    const x0 = JX0, x1 = JX0 + JW, y0 = -JZ0, y1 = -(JZ0 + JH);
    const quad = [x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0];
    const pos = new Float32Array(n0 * 3 + 18), fora = new Float32Array(n0 + 6);
    pos.set(s.attributes.position.array); pos.set(quad, n0 * 3); fora.fill(2, n0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aFora', new THREE.BufferAttribute(fora, 1));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n0 * 3 + 18).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
    s.dispose();
    return g;
  }
  // a água de fora do recorte (entorno.js, triângulos com x, y = nível, z do mundo) entra nesta mesma malha: o mesmo
  // shader e o mesmo reflexo dos dois lados da borda, onde antes havia um material fosco de outra cor (2026-12-06)
  const branco = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); branco.needsUpdate = true;
  U.uPais.value = branco;
  function estender(geoFora, recorte, pais) {
    if (!malha || !geoFora) return false;
    const a = malha.geometry.index ? malha.geometry.toNonIndexed() : malha.geometry, pa = a.attributes.position.array, fa = geoFora.attributes.position.array;
    const n0 = pa.length / 3, n1 = fa.length / 3, pos = new Float32Array((n0 + n1) * 3), fora = new Float32Array(n0 + n1);
    pos.set(pa); fora.set(a.attributes.aFora.array);
    for (let i = 0; i < n1; i++) { pos[(n0 + i) * 3] = fa[i * 3]; pos[(n0 + i) * 3 + 1] = -fa[i * 3 + 2]; fora[n0 + i] = 1; } // forma: (x, −z, 0)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aFora', new THREE.BufferAttribute(fora, 1));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((n0 + n1) * 3).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
    g.computeBoundingSphere();
    malha.geometry.dispose(); a.dispose(); malha.geometry = g;
    if (recorte) U.uRec.value.set(...recorte);
    if (pais) { U.uPais.value = pais.tex; U.uPaisJ.value = pais.J; }
    return true;
  }

  function iniciar({ leve }) {
    estruturas();
    reflexo = !leve;
    const forma = { name: 'AguaReno', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, ...U }, vertexShader: VERT, fragmentShader: FRAG };
    U.uRefl.value = reflexo ? 1 : 0;
    if (reflexo) {
      const pr = Math.min(renderer.getPixelRatio(), 1);
      malha = new Reflector(geometria(), { textureWidth: Math.round(innerWidth * 0.5 * pr), textureHeight: Math.round(innerHeight * 0.5 * pr), clipBias: 0.01, shader: forma, multisample: 0 });
      mat = malha.material;
      Object.assign(mat.uniforms, U); // o Reflector clona os uniformes: volta aos compartilhados
      // a sombra já foi desenhada neste quadro; o desenho espelhado a reaproveita
      const antes = malha.onBeforeRender;
      // o espelho redesenhava a cidade inteira a cada quadro (~20 ms num M4, 2026-12-25). Agora:
      //  - só o que se vê na água: prédios, marcos, pontes, árvores e margem; gente, móveis e gramados (ceu.semAO) ficam fora,
      //    menos de noite, quando as luzes da rua fazem as colunas no rio;
      //  - um quadro sim, um não (com as ondas, o atraso de um quadro não se percebe); com a câmera parada, um em cada seis;
      //  - nada quando se está no meio das ruas, longe da margem, com as casas tapando o rio
      const mAnt = new Float32Array(16); let nq = 0, feito = false; const esc = [];
      malha.onBeforeRender = (r, s, c) => {
        if (s.overrideMaterial) return; // passe de normais do GTAO: refletiria as normais (rio azul e rosa) e contaria como quadro
        const m = c.matrixWorld.elements, p = c.position; nq++;
        let andou = false; for (let i = 0; i < 16; i++) if (Math.abs(m[i] - mAnt[i]) > 1e-4) { andou = true; break; }
        if (feito && (nq % (andou ? 2 : 6) || (p.y < altura(p.x, p.z) + 25 && dsig(p.x, p.z) < -120))) return;
        for (let i = 0; i < 16; i++) mAnt[i] = m[i];
        feito = true; esc.length = 0;
        if (ceu.estado().noite < 0.3) for (const o of ceu.semAO) if (o.visible && o !== malha) { o.visible = false; esc.push(o); }
        const a = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
        try { antes.call(malha, r, s, c); } finally { r.shadowMap.autoUpdate = a; for (const o of esc) o.visible = true; }
      };
      const rt = malha.getRenderTarget();
      ceu.reflexoRT = rt;
      addEventListener('resize', () => { rt.setSize(Math.round(innerWidth * 0.5 * pr), Math.round(innerHeight * 0.5 * pr)); });
    } else {
      mat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, textureMatrix: { value: new THREE.Matrix4() }, ...U }, vertexShader: VERT, fragmentShader: FRAG });
      malha = new THREE.Mesh(geometria(), mat);
    }
    mat.transparent = true; mat.depthWrite = false; mat.side = THREE.DoubleSide;
    malha.rotation.x = -Math.PI / 2; malha.position.y = NIVEL + deltaVis; malha.name = 'rio'; malha.renderOrder = 2;
    cena.add(malha);
    if (forcaCheia) { defineNivel(); deltaVis = deltaAlvo; } // a cheia de teste já começa cheia
    aoMudarOff = ceu.aoMudar((e) => { sol(e); climaDoDia(e); });
    sol(ceu.estado()); climaDoDia(ceu.estado());
  }

  const lua = new THREE.Vector3(-0.35, 0.8, 0.45).normalize(), vTopo = new THREE.Vector3(0, 1, 0);
  function sol(e) {
    const lunar = e.altitude < 0;
    U.uSolDir.value.copy(lunar ? lua : e.dir);
    U.uSolCor.value.copy(lunar ? new THREE.Color(0x8fa6e6) : e.luz.cor);
    U.uSolI.value = (lunar ? 0.5 * smooth(-3, -12, e.altitudeGraus) : e.luz.intensidade * 0.45) * (1 - 0.85 * (window.chuva?.agora?.() ?? 0)); // na chuva, sem brilho de sol
    U.uLuz.value = clamp(e.dia * 0.9 + 0.1 * smooth(0, 30, e.altitudeGraus) + (lunar ? 0.03 : 0));
    U.uNoite.value = e.noite;
    const z = corDoCeu(vTopo, U.uSolDir.value, e.noite);
    U.uZenite.value.setRGB(z[0], z[1], z[2], THREE.LinearSRGBColorSpace);
  }
  let tAnt = 0;
  function atualizar(agora) {
    if (!malha) return;
    const dt = tAnt ? Math.min(0.1, (agora - tAnt) / 1000) : 0; tAnt = agora;
    // nível: a superfície vai até o alvo aos poucos (a cheia sobe, não pula); a correnteza e a cor acompanham
    if (Math.abs(deltaAlvo - deltaVis) > 0.002) {
      deltaVis += (deltaAlvo - deltaVis) * Math.min(1, dt * 1.2);
      malha.position.y = NIVEL + deltaVis; uCais.value = NIVEL + deltaVis; corDaAgua(); aplicaCores();
    }
    U.uCheia.value = deltaVis > 0.1 ? smooth(0.8, 2.8, deltaVis) * 0.999 + 0.001 : 0; // > 0 liga o transbordo; o resto é a cor
    fatorCorrente = fatorBase * (1 + 0.7 * smooth(0.3, 3.5, deltaVis)); // cheia: mais rápida
    U.uTempo.value = agora / 1000; U.uChuvaR.value = window.chuva?.agora?.() ?? 0; U.uDeriva.value += dt * fatorCorrente;
    U.uHoriz.value.copy(cena.fog.color);
    U.uFogCor.value.copy(cena.fog.color); U.uFogPerto.value = cena.fog.near; U.uFogLonge.value = cena.fog.far;
  }
  return { relevo, iniciar, atualizar, estender, corrente: () => fatorCorrente, nivel: NIVEL, rio, distancia: dsig, reno, clima, grupo, get malha() { return malha; } };
}
