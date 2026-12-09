// Basel em 3D: prédios do swissBUILDINGS3D com o ano do GWR, relevo swissALTI3D, Reno, ruas e
// bondes do OSM; máquina do tempo no shader (cada prédio sobe no ano de construção), cor por época,
// noite com janelas acesas e ficha do prédio ao clicar. Dados gerados por script/predios.py.
import './bruma.js'; // a névoa em camada (bruma.js) antes de qualquer shader compilar
import './previa.js'; // a cidade leve da abertura, já baixando (previa.js)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { iniciarCeu } from './ceu.js';
import { criaOrtofoto, tomEstacao } from './ortofoto.js';
import { criarFachadas } from './fachadas.js';
import { criarMarcos, MITTLERE } from './marcos.js';
import { criaAgua } from './agua.js';
import { criarArvores } from './arvores.js';
import { criarChao, cotaPonta, juntarPontes } from './chao.js';
import { criarDetalhes } from './detalhes.js';
import { criarMuralha } from './muralha.js';
import { criarFlores } from './flores.js';
import { criarFundo, mascaraPais } from './fundo.js';
import { criarBarras } from './barras.js';
import { criarLocais } from './locais.js';
import { criarFronteira } from './fronteira.js';
import { decodifica, baixaBin } from './compacta.js';
import { tarefa, Falhas } from './carga.js'; // pool de workers da carga sob demanda (decodificar fora do thread principal)
import { sopa } from './carga_tarefas.js';
import { baixa, baixaJSON, bufDe } from './rede.js'; // nova tentativa e tempo-limite por inatividade: um tropeço da rede não derruba a abertura
import { vestirQuadrado, pontes as pontesCantao } from './ruas_cantao.js'; // ruas desenhadas no cantão (script/ruas_cantao.py)
import { atualizarNuvens, TEMPO, criarPlacasNuvens } from './nuvens.js';
import { vestirNeve, atualizarNeve, NEVE } from './neve.js';
import { criarRoche } from './roche.js';
import { criarRotulos } from './rotulos.js';
import { criarEntorno } from './entorno.js';
import { mascaraRios } from './rios.js';
import { ordenarPorBloco, permutar, malhasPorBloco, soltarAposSubir, atualizarLOD } from './blocos.js';

// texturas do three (TextureLoader, KTX2) também acendem o anel de carregando da marca
THREE.DefaultLoadingManager.onStart = () => window.ocupado?.flag('three', true);
THREE.DefaultLoadingManager.onLoad = () => window.ocupado?.flag('three', false);
const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);

const carga = window.carga;
carga?.etapa(0.03, t('baixando os dados…', 'downloading the data…', 'Daten werden geladen…'));
// blocos (tarefa 20, etapa 2c): só os prédios perto da câmera de abertura (raio de 1 km, mais a cidade velha,
// onde estão os marcos) chegam detalhados, em arquivos por bloco de 300 m (script/predios_blocos.py); o resto fica nas
// caixas de caixas.bin. Os blocos chegam em ordem e viram a mesma sopa de triângulos de predios.v2.bin (cols + índice)
const BLOCOS_ON = q.get('blocos') !== '0'; // padrão desde 2026-12-05; ?blocos=0 volta ao predios.v2.bin inteiro
const RAIO_INICIAL = 1000;
async function baixarBlocosIniciais() {
  const idx = await baixaJSON('data/predios/blocos.json');
  // ponto de referência: o alvo do # do link, ou a câmera da vista da Pfalz
  let cx = -720, cz = 682; { const p = location.hash.slice(1).split('/').map(Number); if (p.length === 6 && p.every(Number.isFinite)) { cx = p[0]; cz = p[2]; } }
  const perto = (b) => { const mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2, r = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2;
    return Math.hypot(mx - cx, mz - cz) - r < RAIO_INICIAL || Math.hypot(mx, mz) - r < 700; };
  // baixados e decodificados nos workers de carga (carga.js), em paralelo; um bloco que falha (depois das novas tentativas)
  // não derruba a abertura: fica em caixa e volta a ser pedido sob demanda, como os de longe
  const conta = (url) => (n, total) => carga?.bytes(url, n, total);
  const res = await Promise.all(idx.blocos.filter(perto).map((b) => { const url = `data/predios/b_${b.k}.bin`;
    return tarefa('blocoCru', { url: new URL(url, location.href).href, gz: !!globalThis.BASEL_GZ }, { progresso: carga ? conta(url) : null })
      .then((p) => [b, p], (e) => { console.warn('bloco inicial', b.k, e); return null; }); }));
  const sel = res.filter(Boolean).map(([b]) => b), partes = res.filter(Boolean).map(([, p]) => p);
  // junta os blocos: x e z voltam à origem local (1/16 m), o índice ganha o deslocamento dos vértices
  const nu = partes.reduce((a, p) => a + p.cols[0].length, 0), ni = partes.reduce((a, p) => a + p.idx.length, 0);
  const cols = [0, 1, 2, 3].map(() => new Int16Array(nu)), idxT = new Uint32Array(ni);
  let ou = 0, oi = 0;
  for (const p of partes) {
    const n = p.cols[0].length; // escala 16 (1/16 m), a de predios.json
    for (let k = 0; k < n; k++) { cols[0][ou + k] = p.cols[0][k] + p.ox * 16; cols[1][ou + k] = p.cols[1][k]; cols[2][ou + k] = p.cols[2][k] + p.oz * 16; cols[3][ou + k] = p.cols[3][k]; }
    for (let k = 0; k < p.idx.length; k++) idxT[oi + k] = p.idx[k] + ou;
    ou += n; oi += p.idx.length;
  }
  window.blocosCarregados = { sel: sel.map((b) => b.k), bytes: sel.reduce((a, b) => a + b.bytes, 0), total: idx.blocos.reduce((a, b) => a + b.bytes, 0) };
  return { decodificado: { cols, idx: idxT }, idsCarregados: new Set(sel.flatMap((b) => b.ids)), indice: idx.blocos, iniciais: new Set(sel.map((b) => b.k)) };
}
let binTerreno = baixaBin('data/terreno.v2.bin'); // em paralelo com os prédios: a barra da abertura conta os dois
const binCaixas = baixa('data/caixas.bin').then(bufDe).catch(() => null); // prédios em bloco: os de longe (abaixo)
let [meta, ruas, bin, rel, RETOQUES, FRONTEIRA] = await Promise.all([
  baixaJSON('data/predios.json'),
  baixaJSON('data/ruas.json'),
  BLOCOS_ON ? baixarBlocosIniciais() : baixaBin('data/predios.v2.bin'),
  baixa('data/relevo.bin').then(bufDe),
  // retoques por prédio (EGID → cor da parede, do telhado, material), tirados de fotos reais do Commons (script/casa_referencias.py)
  fetch('data/retoques.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  // fronteiras (script/fronteira.py): a nacional e a de Basel-Stadt, e os pedaços do terreno fora da Suíça (cortados)
  fetch('data/fronteira.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
]);
juntarPontes(ruas.linhas); // pontes em vários ways do OSM viram uma linha de cabeceira a cabeceira (chao.js)
const P = meta.predios;
for (const p of P) { const r = p.egid && RETOQUES[p.egid]; if (r) { if (r.mat != null) p.mat = r.mat; else if (r.parede && p.mat === 1) p.mat = 0; if (r.parede) p.cor = r.parede; if (r.telhado) p.telha = r.telhado; for (const k of ['and', 'jan', 'ven', 'frente', 'lj', 'jw', 'jh']) if (r[k] != null) p[k] = r[k]; if (r.and != null) p.andFoto = 1; } } // and/jan/ven/frente/lj: fachadas lidas de foto (script/fachadas_reno.py); cor lida de foto sem `mat` é reboco: o arenito (mat 1, público antes de 1900) ignorava a cor e pintava o Reinacherhof de tijolo
// recorte em coordenadas locais (predios.json): desde 2026-11-19 vai da Allschwilerplatz (oeste) à SBB (sul)
const REC = (() => { const [e0, n0, e1, n1] = meta.recorte_lv95, [oe, on] = meta.origem_lv95; return { x0: e0 - oe, x1: e1 - oe, z0: -(n1 - on), z1: -(n0 - on) }; })();
const foraREC = (x, z, f = 0) => x < REC.x0 + f || x > REC.x1 - f || z < REC.z0 + f || z > REC.z1 - f;
const NIVEL_RENO = 2.3; // m acima de BASE_Z (244 m): abaixo disso o relevo é água

// ---------- cena ----------
const canvas = $('cena');
const leve = q.get('leve') === '1' || (q.get('leve') !== '0' && (matchMedia('(pointer:coarse)').matches || innerWidth < 700 || (navigator.deviceMemory || 8) <= 4));
// sem MSAA na tela quando há o composer (ele tem o próprio alvo com 4 amostras) e no celular de tela densa (1,5 px por
// ponto já esconde o serrilhado); o modo leve desenha no máximo 1,5 px por ponto (eram 2: 78% a mais de pixels)
const PR_MAX = leve ? 1.5 : 2;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: leve && devicePixelRatio < 1.5, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, PR_MAX));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // o PCFSoftShadowMap saiu do three 0.187 (caía no PCF com aviso)
// celular: o sistema derruba o contexto WebGL quando falta memória ou a aba fica no fundo; em vez de uma tela preta, recarrega
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); document.body.classList.add('sem-gl'); addEventListener('pointerup', () => location.reload(), { once: true }); }); // o iOS às vezes nunca devolve o contexto: um toque recarrega
canvas.addEventListener('webglcontextrestored', () => location.reload());
renderer.outputColorSpace = THREE.SRGBColorSpace;
const cena = new THREE.Scene();
const COR = {
  papel: new THREE.Color('#efe6d2'), ceuNoite: new THREE.Color('#151a2a'),
};
cena.background = COR.papel.clone();
cena.fog = new THREE.Fog(COR.papel.clone(), 900, 2600);

const camera = new THREE.PerspectiveCamera(42, 1, 1, 12000); // 12 km: a névoa (ceu.js) vai até ~6 km da câmera
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = THREE.MathUtils.degToRad(86);
controls.minDistance = 25;
// zoom longo (2026-12-09, pedido): de 2,6 km para 12 km, acima das nuvens baixas e médias (placas em nuvens.js); o
// alcance da câmera (near/far) acompanha a distância em degraus (ajustarAlcance)
controls.maxDistance = 12000;
controls.screenSpacePanning = false;
// como num mapa (pedido de 2026-11-19): botão esquerdo arrasta o mapa, o direito gira; no toque, um dedo arrasta e dois giram e dão zoom
controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };

// ---------- câmera: posição por alvo, distância, rumo (az) e inclinação (polar) ----------
const esf = new THREE.Spherical();
function lerCamera() {
  esf.setFromVector3(camera.position.clone().sub(controls.target));
  return { alvo: controls.target.toArray(), dist: esf.radius, az: esf.theta, polar: esf.phi };
}
function porCamera({ alvo, dist, az, polar }) {
  controls.target.fromArray(alvo);
  esf.set(dist, polar, az);
  camera.position.setFromSpherical(esf).add(controls.target);
  camera.lookAt(controls.target);
}
// vista inicial: da Pfalz, atrás do Münster, olhando o Reno e a Mittlere Brücke (eco da vista de Merian)
// (a Mittlere Brücke fica em x≈25, z≈−204; o Münster em x≈213, z≈211; a câmera fica um pouco além e acima dele)
// celular em pé: o campo horizontal é estreito e a vista de paisagem mostrava só o Reno; mais longe e mais do alto
const RETRATO = innerHeight > innerWidth * 1.2;
// desde 2026-11-21 (pedido): de sudoeste e mais do alto, a ~1 km, com a cidade velha, o Reno e Kleinbasel no quadro
const VISTA_PFALZ = { alvo: [51.4, 24.3, 170], dist: RETRATO ? 1500 : 1009, az: THREE.MathUtils.degToRad(-56.4), polar: THREE.MathUtils.degToRad(RETRATO ? 58 : 66.6) };
porCamera(VISTA_PFALZ);
// vista do link (#x/y/z/distância/rumo/inclinação, ver VISTA abaixo): já aqui, para a abertura mostrar a cidade dela
{ const p = location.hash.slice(1).split('/').map(Number);
  if (p.length === 6 && p.every(Number.isFinite) && p[3] > 0) porCamera({ alvo: p.slice(0, 3), dist: p[3], az: THREE.MathUtils.degToRad(p[4]), polar: THREE.MathUtils.degToRad(p[5]) }); }
// prévia durante a abertura (uma, com a cidade quase montada, ~0,5 s que em boa parte só adianta o envio à GPU): desenha a
// cena como está (sem pós-processamento) atrás do véu, que vai ficando transparente
// shaders compilados em paralelo antes (compileAsync): desenhar direto compilava tudo de uma vez e atrasava a abertura em ~2 s
async function previa() {
  try {
    renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    await renderer.compileAsync(cena, camera).catch(() => {});
    renderer.render(cena, camera); window.carga?.vista?.();
  } catch { /* segue sem prévia */ }
}
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
const orto = criaOrtofoto(THREE, renderer, controls); // foto aérea no chão e nos telhados (docs/ortofoto.js)

const hemi = new THREE.HemisphereLight(0xfff6e4, 0xb9a785, 1.7);
cena.add(hemi);
const sol = new THREE.DirectionalLight(0xfff0d6, 2.4);
sol.position.set(-420, 520, 300);
sol.castShadow = true;
sol.shadow.mapSize.set(4096, 4096);
// modo leve (sem CSM): a sombra segue o alvo da câmera (quadro()); cobrir o recorte inteiro de 2,3 km deixava cada texel
// com 0,7 m e a parede se sombreava sozinha em pontinhos e listras (acne)
Object.assign(sol.shadow.camera, { left: -600, right: 600, top: 600, bottom: -600, near: 10, far: 2000 });
sol.shadow.bias = -0.0004;
sol.shadow.normalBias = 0.6;
cena.add(sol, sol.target);
// farol e lanterna da e-bike (jogo.js): sempre na cena desde antes da compilação da abertura, com intensidade 0 fora do jogo
// e de dia. Luz que entra ou sai da cena muda o programa de todo material iluminado: dentro do grupo da bici, escondido
// até o primeiro duplo clique, elas faziam o three recompilar a cidade inteira (~70 programas) antes de a bici aparecer
const luzesBici = { farol: new THREE.SpotLight(0xfff1d0, 0, 38, 0.42, 0.55, 1.4), lanterna: new THREE.PointLight(0xff2010, 0, 5, 2) };
luzesBici.farol.position.set(0, -500, 0); luzesBici.lanterna.position.set(0, -500, 0);
cena.add(luzesBici.farol, luzesBici.farol.target, luzesBici.lanterna);

// ---------- relevo e Reno ----------
const R = meta.relevo;
const alturas = new Uint16Array(rel);
let CH;
const altura = (x, z) => (CH ? CH.altura(x, z) : altura0(x, z));
const altura0 = (x, z) => {
  const fx = (x - R.x0) / R.passo, fz = (z - R.z0) / R.passo;
  const i = Math.max(0, Math.min(R.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(R.ny - 2, Math.floor(fz)));
  const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j));
  const h = (a, b) => alturas[b * R.nx + a] / 100;
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
};
carga?.etapa(0.7, t('o Reno…', 'the Rhine…', 'der Rhein…'));
const AGUA = await criaAgua({ THREE, cena, renderer, camera, meta, altura, ruas, q });
{
  const larg = (R.nx - 1) * R.passo, prof = (R.ny - 1) * R.passo;
  // relevo fino e ruas como áreas: docs/chao.js (tarefa 15); o relevo de 5 m (relevo.bin) fica só como reserva
  performance.mark('chao'); // tempo de montagem do relevo fino (script/perfil.mjs)
  CH = await criarChao(THREE, { meta, ruas, orto, nivelReno: NIVEL_RENO, ajuste: AGUA.relevo, binTerreno, fora: FRONTEIRA?.fora }); // ajuste: leito e margem do Reno (agua.js)
  performance.measure('chao', 'chao');
  binTerreno = null; // o arquivo baixado (8 MB) não fica preso na memória
  cena.add(CH.malha);
}

// ---------- ruas, bondes e muralha (faixas sobre o relevo) ----------
const LARGURA = { secondary: 8, secondary_link: 6, tertiary: 7, unclassified: 6, residential: 6, living_street: 5, pedestrian: 6,
  service: 3.5, footway: 2, path: 1.6, steps: 2, cycleway: 2, construction: 4, tram: 1.1 };
const ruasObj = new THREE.Group();
{
  const pos = [], cor = [];
  // pista de asfalto e calçada de lajes de granito (eram faixas creme, cor de papel, que denunciavam a ponte)
  const cRua = new THREE.Color('#57534e'), cPe = new THREE.Color('#9a948a'), cBonde = new THREE.Color('#2f6b3f');
  const faixa = (c, larg, cc, eleva, ponte) => {
    // subdivide a cada 4 m para seguir o relevo; ponte: reta entre as cotas das pontas
    const pts = [];
    for (let i = 0; i < c.length - 2; i += 2) {
      const [x0, z0, x1, z1] = [c[i], c[i + 1], c[i + 2], c[i + 3]];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 4));
      for (let k = 0; k < n; k++) pts.push([x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n]);
    }
    pts.push([c[c.length - 2], c[c.length - 1]]);
    const hA = cotaPonta(altura, ...pts[0], ...pts[1]), hB = cotaPonta(altura, ...pts.at(-1), ...pts.at(-2));
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
      const nx = (-dz / L) * larg / 2, nz = (dx / L) * larg / 2;
      // na ponte, calçada 7 cm acima da pista: as duas na mesma cota brigavam pelo pixel (listras escuras ao girar)
      const yp = 0.6 + (cc === cPe ? 0.07 : 0);
      const ya = ponte ? hA + (hB - hA) * (i / (pts.length - 1)) + yp : altura(ax, az) + eleva;
      const yb = ponte ? hA + (hB - hA) * ((i + 1) / (pts.length - 1)) + yp : altura(bx, bz) + eleva;
      pos.push(ax + nx, ya, az + nz, ax - nx, ya, az - nz, bx + nx, yb, bz + nz,
        ax - nx, ya, az - nz, bx - nx, yb, bz - nz, bx + nx, yb, bz + nz);
      for (let k = 0; k < 6; k++) cor.push(cc.r, cc.g, cc.b);
    }
  };
  for (const l of ruas.linhas) {
    const larg = LARGURA[l.t];
    if (!larg || !l.ponte || l.t === 'tram') continue; // chão e bonde: chao.js; aqui só as pontes
    const pe = ['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'living_street'].includes(l.t);
    faixa(l.c, larg, l.t === 'tram' ? cBonde : pe ? cPe : cRua, l.t === 'tram' ? 0.45 : pe ? 0.25 : 0.3, !!l.ponte);
  }
  // tabuleiro das outras pontes (a Mittlere tem o de pedra em marcos.js): no OSM cada pista e calçada é uma linha à
  // parte, e entre as faixas via-se o rio (a Wettsteinbrücke tem duas pistas separadas). Junta as linhas de ponte
  // próximas e põe por baixo uma laje de concreto que cobre de uma borda à outra, com 1,2 m de espessura.
  {
    const lin = ruas.linhas.filter((l) => l.ponte && l.c.length >= 4 && Math.hypot(l.c.at(-2) - l.c[0], l.c.at(-1) - l.c[1]) > 30);
    // só junta linhas quase paralelas (< 12°): a Markthallenbrücke cruza a Elisabethenanlage a 54° e a laje única das duas
    // virava um retângulo de 45 m por cima da rua, escuro e torto (2026-11-20)
    const grupos = [], rumo = (l) => { const dx = l.c.at(-2) - l.c[0], dz = l.c.at(-1) - l.c[1], L = Math.hypot(dx, dz); return [dx / L, dz / L]; };
    for (const l of lin) {
      const mx = (l.c[0] + l.c.at(-2)) / 2, mz = (l.c[1] + l.c.at(-1)) / 2, [ux, uz] = rumo(l);
      let g = grupos.find((G) => Math.hypot(G.mx - mx, G.mz - mz) < 40 && Math.abs(G.ux * ux + G.uz * uz) > 0.978);
      if (!g) grupos.push((g = { mx, mz, ux, uz, ls: [] }));
      g.ls.push(l);
    }
    const cConc = new THREE.Color('#8b877e');
    for (const G of grupos) {
      if (G.ls.some((l) => l.n === 'Mittlere Rheinbrücke')) continue;
      const ref = G.ls.reduce((a, b) => (Math.hypot(b.c.at(-2) - b.c[0], b.c.at(-1) - b.c[1]) > Math.hypot(a.c.at(-2) - a.c[0], a.c.at(-1) - a.c[1]) ? b : a));
      const ax = ref.c[0], az = ref.c[1], dx = ref.c.at(-2) - ax, dz = ref.c.at(-1) - az, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
      // pontos das linhas a cada 2 m, em (s ao longo da ponte, b de lado, meia largura): a laje segue as linhas em fatias de
      // 8 m, e uma rampa curva não vira mais um retângulo reto de ponta a ponta (eram 26–30 m de laje no vazio)
      const amostras = []; let s0 = Infinity, s1 = -Infinity;
      for (const l of G.ls) {
        const meia = (LARGURA[l.t] || 2) / 2;
        for (let i = 0; i < l.c.length - 2; i += 2) {
          const x0 = l.c[i], z0 = l.c[i + 1], x1 = l.c[i + 2], z1 = l.c[i + 3], k = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 2));
          for (let j = 0; j <= k; j++) {
            const px = x0 + ((x1 - x0) * j) / k - ax, pz = z0 + ((z1 - z0) * j) / k - az, s = px * ux + pz * uz;
            amostras.push([s, px * nx + pz * nz, meia]); s0 = Math.min(s0, s); s1 = Math.max(s1, s);
          }
        }
      }
      const hA = cotaPonta(altura, ax, az, ax + ux * 4, az + uz * 4), hB = cotaPonta(altura, ax + dx, az + dz, ax + dx - ux * 4, az + dz - uz * 4);
      const yTop = (s) => hA + (hB - hA) * (s / L) + 0.45; // 15 cm sob as faixas (0,6 m): com 5 cm a laje piscava por cima delas de longe
      const P = (s, b, y) => [ax + ux * s + nx * b, y, az + uz * s + nz * b];
      const quad = (a, b, c, d) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); for (let k = 0; k < 6; k++) cor.push(cConc.r, cConc.g, cConc.b); };
      const n = Math.max(1, Math.ceil((s1 - s0) / 8));
      for (let i = 0; i < n; i++) {
        const sa = s0 + ((s1 - s0) * i) / n, sb = s0 + ((s1 - s0) * (i + 1)) / n, ya = yTop(sa), yb = yTop(sb);
        let b0 = Infinity, b1 = -Infinity;
        for (const [s, b, meia] of amostras) if (s >= sa - 1 && s <= sb + 1) { b0 = Math.min(b0, b - meia - 0.8); b1 = Math.max(b1, b + meia + 0.8); }
        if (b0 === Infinity) continue;
        quad(P(sa, b0, ya), P(sa, b1, ya), P(sb, b1, yb), P(sb, b0, yb));                         // topo
        quad(P(sa, b0, ya - 1.2), P(sb, b0, yb - 1.2), P(sb, b1, yb - 1.2), P(sa, b1, ya - 1.2)); // fundo
        quad(P(sa, b0, ya), P(sb, b0, yb), P(sb, b0, yb - 1.2), P(sa, b0, ya - 1.2));             // lados
        quad(P(sa, b1, ya), P(sa, b1, ya - 1.2), P(sb, b1, yb - 1.2), P(sb, b1, yb));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cor, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.receiveShadow = true;
  ruasObj.add(m);
  // muralha (OSM historic=citywalls): faixa vertical de 5 m
  const mp = [];
  for (const c of ruas.muralha) for (let i = 0; i < c.length - 2; i += 2) {
    const [ax, az, bx, bz] = [c[i], c[i + 1], c[i + 2], c[i + 3]];
    if (foraREC(ax, az, -10)) continue;
    const ya = altura(ax, az), yb = altura(bx, bz);
    mp.push(ax, ya, az, bx, yb, bz, bx, yb + 5, bz, ax, ya, az, bx, yb + 5, bz, ax, ya + 5, az);
  }
  if (mp.length) {
    const gm = new THREE.BufferGeometry(); gm.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3)); gm.computeVertexNormals();
    const mm = new THREE.Mesh(gm, new THREE.MeshLambertMaterial({ color: 0x8a3b2a, side: THREE.DoubleSide }));
    mm.castShadow = true; ruasObj.add(mm);
  }
  ruasObj.add(CH.grupo);
  cena.add(ruasObj);
}

// ---------- prédios ----------
carga?.etapa(0.76, t('os prédios…', 'the buildings…', 'die Häuser…'));
const IDS_CARREGADOS = BLOCOS_ON ? bin.idsCarregados : null; // ?blocos=1: os prédios com malha fina; os outros são caixa
const INDICE_BLOCOS = BLOCOS_ON ? bin.indice : null, BLOCO_DE_ID = new Map(); if (INDICE_BLOCOS) for (const b of INDICE_BLOCOS) for (const id of b.ids) BLOCO_DE_ID.set(id, b.k);
const INICIAIS = BLOCOS_ON ? bin.iniciais : null;
if (BLOCOS_ON) meta.n_tris = bin.decodificado.idx.length / 3;
const nVert = meta.n_tris * 3;
// predios.v2.bin (script/compacta.py): vértices únicos + índice; aqui volta à sopa de triângulos de sempre
// sopa de triângulos a partir de vértices únicos + índice, com cada sólido do avesso desvirado (também para os blocos
// que chegam depois, com ?blocos=1)
// (carga_tarefas.js: a mesma função roda nos workers para os blocos que chegam depois)
const sopaDe = (d) => sopa(d, P.length);
const S0 = sopaDe(BLOCOS_ON ? bin.decodificado : decodifica(bin, 4, 2)); bin = null; // 9 MB
const ids16 = S0.ids16;
let q16 = S0.q16;
// triângulos ordenados por bloco de 300 m (blocos.js): cada bloco vira uma Mesh que o three descarta fora da vista e fora
// de cada cascata de sombra. Tudo o que vem depois (fachadas, marcos, jogo, ficha) lê os arrays já nesta ordem.
// O bloco é o do centro do prédio, não o de cada triângulo: o prédio fica inteiro num bloco e, como a ordenação é estável,
// com os triângulos na ordem original (as trapeiras e chaminés sorteadas por fachadas.js não mudam com os blocos)
const BLOCOS = (() => {
  const sx = new Float64Array(P.length), sz = new Float64Array(P.length), sn = new Uint32Array(P.length);
  for (let t = 0; t < meta.n_tris; t++) { const id = ids16[t * 3]; sx[id] += q16[t * 9] + q16[t * 9 + 3] + q16[t * 9 + 6]; sz[id] += q16[t * 9 + 2] + q16[t * 9 + 5] + q16[t * 9 + 8]; sn[id]++; }
  const { ordem, faixas } = ordenarPorBloco(meta.n_tris, (t, s) => { const id = ids16[t * 3]; s[0] = sx[id] / sn[id]; s[1] = sz[id] / sn[id]; }, 300 * 3 * meta.escala);
  permutar(q16, ordem, 9); permutar(ids16, ordem, 3);
  return faixas;
})();
const posicoes = new Float32Array(nVert * 3);
for (let i = 0; i < q16.length; i++) posicoes[i] = q16[i] / meta.escala;
q16 = null; // 15 MB a menos na memória
for (let v = 0; v < nVert; v++) { const dz = P[ids16[v]].dz; if (dz) posicoes[v * 3 + 1] -= dz; } // base flutuando sobre o relevo fino (chao.py)
let aPid = new Float32Array(nVert);
for (let v = 0; v < nVert; v++) aPid[v] = ids16[v];
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(posicoes, 3));
geo.setAttribute('pid', new THREE.BufferAttribute(aPid, 1)); aPid = null;
let cores = new Float32Array(nVert * 3);
geo.setAttribute('color', new THREE.BufferAttribute(cores, 3));
geo.computeBoundingSphere();

// telhado ou parede, pela normal de cada triângulo (para colorir sem depender do shader)
const ehTelhado = new Uint8Array(meta.n_tris);
{
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < meta.n_tris; t++) {
    a.fromArray(posicoes, t * 9); b.fromArray(posicoes, t * 9 + 3); c.fromArray(posicoes, t * 9 + 6);
    const n = b.sub(a).cross(c.sub(a)).normalize();
    ehTelhado[t] = Math.abs(n.y) > 0.35 ? 1 : 0;
  }
}

const hash = (i) => { let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
// reboco de Basel (Street View: branco-quente, creme, cinza-esverdeado, salmão, amarelo, rosa, arenito, azul-acinzentado) e
// telha; telhado plano moderno cinza; retoque de foto real por cima. corTri: a cor de um triângulo (também dos blocos tardios)
const PAREDE = ['#efe6d8', '#e9e2cf', '#ebe3d3', '#e2d9c6', '#c9cfc4', '#e8b8a0', '#e3cc85', '#d8a0a0', '#c9a27a', '#b7bfc8', '#dcd3bf', '#d9c9a8'].map((c) => new THREE.Color(c));
const TELHAS = ['#9c4f35', '#8e4a33', '#a85d3d', '#7f4636', '#6e5a4e'].map((c) => new THREE.Color(c));
function corTri(id, telhado, c) {
  const h = hash(id), p = P[id];
  c.copy(telhado ? TELHAS[Math.floor(h * TELHAS.length)] : PAREDE[Math.floor(h * PAREDE.length)]);
  if (telhado && (p.ano ?? 0) > 1945) c.set('#8c8578');
  if (telhado ? p.telha : p.cor) c.set(telhado ? p.telha : p.cor);
  return c;
}
function colorir() {
  const c = new THREE.Color();
  for (let t = 0; t < meta.n_tris; t++) {
    corTri(ids16[t * 3], ehTelhado[t], c);
    for (let k = 0; k < 3; k++) c.toArray(cores, (t * 3 + k) * 3);
  }
  geo.attributes.color.needsUpdate = true;
}
colorir(); cores = null; // só uma vez; o atributo solta o array depois de subir (soltarAposSubir)

// destaque do prédio da ficha e noite, no shader (a cidade é a de hoje: sem máquina do tempo)
const U = { uSel: { value: -1 }, uNoite: { value: 0 }, uApagao: { value: 0 } }; // uApagao: Morgestraich, a cidade às escuras
let apagaAlvo = 0; // 1 durante o Morgestraich (fasnacht.js), ver laço
let raioT = -1e9, proxRaio = 0; const BRANCO_RAIO = new THREE.Color('#dfe6ff'); // relâmpagos em trovoada (nuvens.js → TEMPO)
// fachadas (tarefa 22, 2026-12-06): na abertura só os blocos de 300 m a menos de FACH_PERTO do alvo ou da câmera; os outros
// em fatias ociosas logo depois (montarFachadasRestantes, abaixo), com as paredes lisas até lá (fa = fb = 0: sem janelas nem
// telha, as cores de sempre). Cada prédio fica inteiro num bloco, então montar por bloco dá os mesmos atributos que montar
// tudo de uma vez. ?fach=tudo monta tudo na abertura, como antes
const FACH_PERTO = 450;
let faT = new Float32Array(nVert * 4), fbT = new Float32Array(nVert * 4); // soltos quando todos os blocos estiverem prontos
const FACH_FILA = []; // faixas de triângulos [t0, n] dos blocos deixados para depois
const FACH_STATS = { paredes: 0, lojas: 0, toldos: 0, telhados: 0, chamines: 0, trapeiras: 0 };
function fachadasDe(t0, n) {
  const F = criarFachadas({ cena, meta: { ...meta, n_tris: n }, posicoes: posicoes.subarray(t0 * 9, (t0 + n) * 9), ids16: ids16.subarray(t0 * 3, (t0 + n) * 3), U, ruas, altura });
  faT.set(F.atributos.fa.array, t0 * 12); fbT.set(F.atributos.fb.array, t0 * 12);
  for (const k in FACH_STATS) FACH_STATS[k] += F.stats[k];
  return F;
}
performance.mark('fachadas'); // tempo de montagem: performance.getEntriesByName('fachadas', 'measure')
const FACH = (() => {
  const c = camera.position, a = controls.target, todas = q.get('fach') === 'tudo';
  const perto = BLOCOS.map(([t0, n]) => {
    if (todas) return true;
    let sx = 0, sz = 0, k = 0; for (let t = t0; t < t0 + n; t += 7) { sx += posicoes[t * 9]; sz += posicoes[t * 9 + 2]; k++; }
    const x = sx / k, z = sz / k;
    return Math.hypot(x - a.x, z - a.z) < FACH_PERTO || Math.hypot(x - c.x, z - c.z) < FACH_PERTO;
  });
  // faixas contíguas: os blocos vizinhos na lista viram uma chamada só
  let F = null;
  for (let b = 0; b < BLOCOS.length;) {
    let e = b; while (e + 1 < BLOCOS.length && perto[e + 1] === perto[b] && BLOCOS[e + 1][0] === BLOCOS[e][0] + BLOCOS[e][1]) e++;
    const t0 = BLOCOS[b][0], n = BLOCOS[e][0] + BLOCOS[e][1] - t0;
    // os de longe em pedaços de até ~80 mil triângulos (~40 ms): cada chamada cria as próprias chaminés, trapeiras e toldos
    // (InstancedMesh desenhadas em todo passe), então poucas chamadas grandes em vez de uma por bloco
    if (perto[b]) F = fachadasDe(t0, n);
    else for (let i = b; i <= e; i++) { const u = FACH_FILA.at(-1); if (u && u[0] + u[1] === BLOCOS[i][0] && u[1] + BLOCOS[i][1] <= 80000) u[1] += BLOCOS[i][1]; else FACH_FILA.push([...BLOCOS[i]]); }
    b = e + 1;
  }
  F ??= fachadasDe(0, 0); // o shader (injetar) é o mesmo em todas as chamadas
  return { ...F, atributos: { fa: new THREE.BufferAttribute(faT, 4), fb: new THREE.BufferAttribute(fbT, 4) }, stats: FACH_STATS };
})();
performance.measure('fachadas', 'fachadas');
geo.setAttribute('fa', FACH.atributos.fa);
geo.setAttribute('fb', FACH.atributos.fb);
if (!FACH_FILA.length) faT = fbT = null;
// os pedaços que ficaram para depois, um por fatia ociosa; cada um sobe só a sua faixa dos atributos. No fim, o JS solta os arrays
function montarFachadasRestantes() {
  const fa = geo.attributes.fa, fb = geo.attributes.fb;
  const fatia = (prazo) => {
    while (FACH_FILA.length && (prazo.timeRemaining() > 4 || prazo.didTimeout)) {
      const [t0, n] = FACH_FILA.shift();
      fachadasDe(t0, n);
      fa.addUpdateRange(t0 * 12, n * 12); fb.addUpdateRange(t0 * 12, n * 12); fa.needsUpdate = fb.needsUpdate = true;
      if (prazo.didTimeout) break;
    }
    renderer.shadowMap.needsUpdate = true;
    if (FACH_FILA.length) ocioso(fatia);
    else { soltarAposSubir(fa, fb); faT = fbT = null; window.fachadasProntas = performance.now(); } // o último pedaço ainda sobe
  };
  ocioso(fatia);
}
const ocioso = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 300 }) : setTimeout(() => f({ timeRemaining: () => 8, didTimeout: true }), 16));
const VERT_DECL = `
attribute float pid;
uniform float uSel;
varying float vEstado; varying float vSel; varying vec3 vMundo; varying float vPid;`;
const VERT_CORPO = `
  vec3 transformed = pid < -1.5 ? vec3(0.0, -50.0, 0.0) : vec3(position); // pid −2: LOD2 trocado por um marco (marcos.js, esconde)
  vEstado = 0.0; // (era o estado na máquina do tempo; fica 0 para os shaders encadeados que ainda o leem)
  vSel = abs(pid - uSel) < 0.5 ? 1.0 : 0.0;
  vPid = pid;
  vMundo = (modelMatrix * vec4(transformed, 1.0)).xyz;`;
function injetar(shader, cheio) {
  Object.assign(shader.uniforms, U);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
    .replace('#include <begin_vertex>', VERT_CORPO);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying float vEstado; varying float vSel; varying vec3 vMundo; varying float vPid; uniform float uNoite; uniform float uApagao;`)

  if (!cheio) return;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <color_fragment>', `#include <color_fragment>
  if (vSel > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.70, 0.15, 0.12), 0.65);`)
    // (as janelas acesas da noite são de fachadas.js, na grade real de cada fachada; a grade antiga de 2,7 x 3,2 m, calculada
    // pixel a pixel, voltou por engano em 2026-11-19 e salpicava as paredes de pontos claros: removida)
}
const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
material.onBeforeCompile = (s) => { injetar(s, true); FACH.injetar(s); };
// a ortofoto encadeia depois das fachadas: a foto entra logo após <color_fragment> e vira a base da telha
orto.telhados(material);
const predios = new THREE.Group(); predios.name = 'prédios';
{
  const prof = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  prof.onBeforeCompile = (s) => injetar(s, false);
  for (const m of malhasPorBloco(THREE, geo, material, BLOCOS, posicoes, 'prédios')) { m.castShadow = m.receiveShadow = true; m.customDepthMaterial = prof; predios.add(m); }
}
cena.add(predios);
// luz e céu (sol real, CSM, GTAO, bloom): ver ceu.js. Modo leve: ?leve=1, ou automático em celular
let arvores; // árvores (arvores.js): o G-buffer do GTAO precisa do recorte de folhas delas
carga?.etapa(0.82, t('o céu e a luz…', 'sky and light…', 'Himmel und Licht…'));
const ceu = await iniciarCeu({ cena, renderer, camera, hemi, sol, U, leve, patchNormal: (s) => { const f = s.fragmentShader; injetar(s, false); s.fragmentShader = f; arvores?.patchNormal(s); } });
arvores = q.get('arvores') === '0' ? null : await criarArvores({ THREE, cena, camera, altura, dentro: CH.dentro, ceu }); // cadastro de árvores e gramados (tarefa 16)
// marcos em alta definição (docs/marcos.js): substituem o sólido LOD2 pelo mesmo EGID
carga?.etapa(0.88, t('o Münster, o Rathaus e as pontes…', 'the Münster, the Rathaus and the bridges…', 'Münster, Rathaus und Brücken…'));
const MARC = criarMarcos({ renderer, cena, meta, posicoes, ids16, altura, nivelReno: NIVEL_RENO, U });
const OCULTOS = MARC.esconde(geo);
// ---- prédios de longe em bloco (etapa 2 da abertura rápida, 2026-12-04): cada bloco de 300 m mais longe que LONGE_DET da
// câmera troca o LOD2 com fachadas (o grosso dos triângulos e do custo de sombra) pela caixa do prédio (caixas.bin,
// script/caixas.py): a planta extrudada até o telhado, nas mesmas cores de colorir(). Perto, o detalhe volta
const LONGE_DET = 1500; // m até a borda do bloco; a névoa (ceu.js) começa por volta daí
// janelas acesas nas caixas (2026-12-06): a caixa não tem os atributos das fachadas (fa/fb), e à noite a cidade de longe e
// os prédios do cantão ainda em caixa ficavam sem nenhuma luz (a luz das janelas só existia em fachadas.js, no LOD2 de
// perto: afastando a câmera, cada bloco que virava caixa apagava). Aqui uma grade de janelas em coordenadas do mundo, só nas
// paredes (normal da face pelas derivadas, como no relevo das fachadas), ~2,8 m por coluna e 3,1 m por andar, acesas em
// 28% (menos que os 45% de fachadas.js: lá venezianas, persianas e paredes cegas já apagam parte; com 45% a cidade de longe
// brilhava mais que a de perto), na cor e força das casas de fachadas.js (GLSL_NOITE), com os mesmos uNoite e uApagao
function luzesDaCaixa(s) {
  s.uniforms.uNoite = U.uNoite; s.uniforms.uApagao = U.uApagao;
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vMundoC;')
    .replace('#include <project_vertex>', 'vMundoC = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vMundoC; uniform float uNoite; uniform float uApagao;
float hCaixa(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (uNoite > 0.01) {
    vec3 nC = normalize(cross(dFdx(vMundoC), dFdy(vMundoC)));
    if (abs(nC.y) < 0.3) {
      vec2 nh = normalize(nC.xz), tg = vec2(-nh.y, nh.x);
      float u = dot(vMundoC.xz, tg) / 2.8, v = vMundoC.y / 3.1;
      vec2 f = fract(vec2(u, v)), cel = floor(vec2(u, v));
      // a parede (distância da face à origem, arredondada) entra no sorteio: paredes paralelas não repetem o mesmo padrão
      float parede = floor(dot(vMundoC.xz, nh) * 0.5 + 0.5);
      float jan = step(0.28, f.x) * step(f.x, 0.72) * step(0.3, f.y) * step(f.y, 0.78);
      float acesa = step(0.72, hCaixa(cel + vec2(parede * 7.13, parede * 3.71)));
      totalEmissiveRadiance += vec3(1.0, 0.72, 0.38) * 1.5 * jan * acesa * uNoite * (1.0 - uApagao);
    }
  }`);
}
const caixasPorBloco = [], caixasSemMalha = [], caixaDoBloco = new Map(), caixasDoBlocoK = new Map(); // caixasSemMalha: plantas dos prédios sem malha fina (?blocos=1), para o jogo
{
  const blocoDe = new Int32Array(P.length).fill(-1);
  BLOCOS.forEach(([t0, n], b) => { for (let t = t0; t < t0 + n; t++) blocoDe[ids16[t * 3]] = b; });
  const bc = await binCaixas;
  if (bc) {
    const parede = PAREDE; // a mesma de corTri()
    const telhas = TELHAS, cinza = new THREE.Color('#8c8578');
    const porB = BLOCOS.map(() => ({ pos: [], cor: [], idx: [] }));
    const porFora = new Map(); // ?blocos=1: caixas dos prédios sem malha fina, sempre à vista
    const dv = new DataView(bc), n = dv.getUint32(0, true), v2 = [];
    let o = 4;
    for (let a = 0; a < n; a++) {
      const id = dv.getUint16(o, true), y0 = dv.getInt16(o + 2, true) / 16, y1 = dv.getInt16(o + 4, true) / 16, np = dv.getUint16(o + 6, true); o += 8;
      v2.length = 0; for (let k = 0; k < np; k++, o += 4) v2.push(new THREE.Vector2(dv.getInt16(o, true) / 16, dv.getInt16(o + 2, true) / 16));
      if (OCULTOS.has(id)) continue;
      let b = blocoDe[id], B;
      if (b >= 0) B = porB[b];
      else if (IDS_CARREGADOS && !IDS_CARREGADOS.has(id)) { const k = BLOCO_DE_ID.get(id) ?? 'x'; if (!porFora.has(k)) porFora.set(k, { pos: [], cor: [], idx: [] }); B = porFora.get(k); const cx = { id, y0, pts: v2.map((q) => [q.x, q.y]) }; caixasSemMalha.push(cx); if (!caixasDoBlocoK.has(k)) caixasDoBlocoK.set(k, []); caixasDoBlocoK.get(k).push(cx); } // ?blocos=1: prédio ainda sem malha fina
      else continue;
      const h = hash(id), p = P[id];
      const cp = p.cor ? new THREE.Color(p.cor) : parede[Math.floor(h * parede.length)];
      const ct = p.telha ? new THREE.Color(p.telha) : (p.ano ?? 0) > 1945 ? cinza : telhas[Math.floor(h * telhas.length)];
      for (let k = 0; k < np; k++) {
        const A = v2[k], C = v2[(k + 1) % np], i0 = B.pos.length / 3;
        B.pos.push(A.x, y0, A.y, C.x, y0, C.y, C.x, y1, C.y, A.x, y1, A.y);
        for (let r = 0; r < 4; r++) B.cor.push(cp.r, cp.g, cp.b);
        B.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3, i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
      }
      const i0 = B.pos.length / 3;
      for (const q of v2) { B.pos.push(q.x, y1, q.y); B.cor.push(ct.r, ct.g, ct.b); }
      for (const [a0, a1, a2] of THREE.ShapeUtils.triangulateShape(v2, [])) B.idx.push(i0 + a0, i0 + a2, i0 + a1, i0 + a0, i0 + a1, i0 + a2);
    }
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    mat.onBeforeCompile = luzesDaCaixa; // à noite, janelas acesas também nas caixas (de longe e no cantão)
    for (const [k, B] of porFora) { // sempre à vista (até o bloco detalhado chegar)
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(B.cor, 3)); g.setIndex(B.idx); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.name = 'prédios em bloco (sem malha)'; m.matrixAutoUpdate = false; m.receiveShadow = true; m.castShadow = true; cena.add(m); caixaDoBloco.set(k, m);
    }
    porB.forEach((B, b) => {
      if (!B.idx.length) { caixasPorBloco.push(null); return; }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(B.cor, 3)); g.setIndex(B.idx);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.name = 'prédios em bloco'; m.matrixAutoUpdate = false; m.visible = false; m.receiveShadow = true;
      cena.add(m); caixasPorBloco.push(m);
    });
  }
}
// o que se mexe ou muda com a data (gente, carros, bicicletas, flores) não dá para fatiar por célula: some inteiro quando a
// câmera está longe do alvo (a 700 m uma pessoa tem menos de 2 px); os bondes ficam
let zoomAnt = -1;
function zoomLOD() {
  const d = camera.position.distanceTo(controls.target), perto = d < 700;
  if (perto === zoomAnt) return; zoomAnt = perto;
  for (const nome of ['vida', 'flores', 'locais']) {
    const g = cena.getObjectByName(nome); if (!g) continue;
    for (const o of g.children) if (o.isInstancedMesh && o.name !== 'bondes') o.visible = perto;
  }
  renderer.shadowMap.needsUpdate = true;
}
// ---- ?blocos=1: blocos que chegam depois (etapa 2c). A câmera chega a menos de RAIO_CARGA da borda de um bloco ainda em
// caixa: o arquivo dele é baixado e montado como a cidade inicial (sopa, cores, fachadas, material) num grupo à parte, e a
// caixa some. Quando a câmera se afasta além de RAIO_DESCARTE, a malha é solta (GPU e JS) e a caixa volta. Até
// MAX_TARDIOS blocos ao mesmo tempo; um de cada vez, para não travar o quadro
const tardios = new THREE.Group(); tardios.name = 'prédios (blocos tardios)'; cena.add(tardios);
const RAIO_CARGA = 900, RAIO_DESCARTE = 1500, MAX_TARDIOS = 40;
const lotes = new Map(), falhos = new Falhas(); let carregando = null, tBlocos = 0; // falhos: espera e tenta de novo (até 4 vezes)
const profTardio = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); profTardio.onBeforeCompile = (s) => injetar(s, false);
async function carregarBloco(b) {
  // baixado, conferido ('PB1'), decodificado, desvirado e posto em metros num worker (carga_tarefas.js): aqui só o pé dz
  // de cada prédio, as cores (dependem dos atributos e dos retoques) e as fachadas
  const url = `data/predios/${b.k.startsWith('c_') ? b.k : `b_${b.k}`}.bin`; // os do cantão já se chamam c_<i>_<j>
  const { pos, ids, telhado } = await tarefa('bloco', { url: new URL(url, location.href).href, gz: !!globalThis.BASEL_GZ, escala: meta.escala, nIds: P.length });
  if (lotes.has(b.k)) return;
  const nV = ids.length;
  for (let v = 0; v < nV; v++) { const dz = P[ids[v]]?.dz; if (dz) pos[v * 3 + 1] -= dz; }
  const g = new THREE.BufferGeometry(), cor = new Float32Array(nV * 3), pid = new Float32Array(nV), c = new THREE.Color();
  for (let t = 0; t < nV / 3; t++) { corTri(ids[t * 3], telhado[t], c); for (let k = 0; k < 3; k++) { c.toArray(cor, (t * 3 + k) * 3); pid[t * 3 + k] = ids[t * 3]; } }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('pid', new THREE.BufferAttribute(pid, 1)); g.setAttribute('color', new THREE.BufferAttribute(cor, 3));
  // no cantão (c_*): as ruas do cantão à volta do bloco (eixos.bin) e o chão do relevo fino, não os do recorte, que lá
  // não valem (sem rua à frente não saía vitrine, e com o chão 0 o térreo ficava enterrado no pé do sólido)
  const doCantao = b.k.startsWith('c_'), ruasB = doCantao ? await ruasPerto(pos) : ruas;
  // o que entra na cena daqui até o fim é do bloco (sai com ele); a espera pelas ruas fica antes, senão um quadrado do
  // cantão que chegasse no meio dela era tomado por resto deste bloco e solto com ele
  const antes = new Set(cena.children);
  let F;
  try {
    F = criarFachadas({ cena, meta: { ...meta, n_tris: nV / 3 }, posicoes: pos, ids16: ids, U, ruas: ruasB, altura: doCantao ? alturaNoCantao : altura, soComercio: doCantao });
  } catch (e) { // o que as fachadas já puseram na cena sai junto: um bloco que falha não deixa restos
    for (const o of cena.children.filter((o) => !antes.has(o))) { o.parent?.remove(o); o.geometry?.dispose(); }
    g.dispose(); throw e;
  }
  const extras = cena.children.filter((o) => !antes.has(o));
  g.setAttribute('fa', F.atributos.fa); g.setAttribute('fb', F.atributos.fb); g.computeBoundingSphere();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  mat.onBeforeCompile = (s) => { injetar(s, true); F.injetar(s); }; orto.telhados(mat);
  for (const o of [mat, ...extras.flatMap((e) => { const l = []; e.traverse?.((x) => { if (x.material) l.push(...[x.material].flat()); }); return l; })]) vestirNeve(o); // neve, como no centro (neve.js)
  const m = new THREE.Mesh(g, mat); m.name = 'prédios'; m.castShadow = m.receiveShadow = true; m.customDepthMaterial = profTardio; m.matrixAutoUpdate = false;
  m.userData.ids16 = ids; tardios.add(m);
  soltarAposSubir(g.attributes.color, g.attributes.pid, g.attributes.fa, g.attributes.fb);
  caixaDoBloco.get(b.k)?.visible && (caixaDoBloco.get(b.k).visible = false);
  lotes.set(b.k, { m, extras, b });
  window.jogo?.gradeBloco?.(pos, nV / 3, caixasDoBlocoK.get(b.k) ?? []); // a e-bike passa a ver a malha fina (vãos e passarelas)
  renderer.shadowMap.needsUpdate = true;
}
// eixos das ruas do cantão (script/ruas_cantao.py → eixos.bin), no formato de ruas.linhas, baixados no primeiro bloco c_*
let eixosP = null;
const eixosCantao = () => (eixosP ??= tarefa('bin', { url: new URL('data/cantao/eixos.bin', location.href).href }).catch(() => null).then((buf) => {
  const out = []; if (!buf) { eixosP = null; return out; } // falhou: o próximo bloco do cantão pede de novo
  const dv = new DataView(buf), n = dv.getUint32(4, true), T = ['', 'pedestrian', 'primary', 'residential']; let o = 8;
  for (let i = 0; i < n; i++) {
    const cl = dv.getUint8(o), np = dv.getUint16(o + 2, true); o += 4;
    const c = new Float32Array(np * 2); for (let k = 0; k < np * 2; k++, o += 2) c[k] = dv.getInt16(o, true) / 4;
    out.push({ t: T[cl], c });
  }
  return out;
}));
const caixaLinha = (l) => { if (!l.bb) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < l.c.length; i += 2) { x0 = Math.min(x0, l.c[i]); x1 = Math.max(x1, l.c[i]); z0 = Math.min(z0, l.c[i + 1]); z1 = Math.max(z1, l.c[i + 1]); } l.bb = [x0, x1, z0, z1]; } return l.bb; };
// as ruas (do recorte e do cantão) que passam a menos de 20 m do retângulo dos vértices do bloco
async function ruasPerto(pos) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let v = 0; v < pos.length; v += 3) { x0 = Math.min(x0, pos[v]); x1 = Math.max(x1, pos[v]); z0 = Math.min(z0, pos[v + 2]); z1 = Math.max(z1, pos[v + 2]); }
  const perto = (l) => { const [a, b, c, d] = caixaLinha(l); return b > x0 - 20 && a < x1 + 20 && d > z0 - 20 && c < z1 + 20; };
  return { linhas: [...ruas.linhas.filter(perto), ...(await eixosCantao()).filter(perto)] };
}
// o chão no cantão: a malha do quadrado de relevo fino (ruas_cantao.js), o recorte junto à borda, senão o chão de 30 m
function alturaNoCantao(x, z) {
  const [OE, ON] = meta.origem_lv95, m = quadrados.get(`${Math.floor((x + OE) / 1000)}-${Math.floor((ON - z) / 1000)}`);
  return m?.userData.alt?.(x, z) ?? CH.alturaBorda(x, z) ?? window.cidade?.alturaCantao?.(x, z) ?? NaN;
}
function soltarBloco(k) {
  const L = lotes.get(k); if (!L) return;
  for (const o of [L.m, ...L.extras]) { o.parent?.remove(o); o.geometry?.dispose(); if (o.material && o.material !== profTardio) o.material.dispose?.(); }
  lotes.delete(k); const cx = caixaDoBloco.get(k); if (cx) cx.visible = true;
  renderer.shadowMap.needsUpdate = true;
}
function blocosSobDemanda(agora) {
  if (!INDICE_BLOCOS || carregando || agora - tBlocos < 800) return;
  tBlocos = agora;
  const p = camera.position, dist = (b) => Math.hypot((b.x0 + b.x1) / 2 - p.x, (b.z0 + b.z1) / 2 - p.z) - Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2;
  for (const [k, L] of [...lotes]) if (dist(L.b) > RAIO_DESCARTE) soltarBloco(k); // (o bloco guardado no lote: sem procurar no índice de 460 a cada vez)
  if (lotes.size >= MAX_TARDIOS || p.y > 2500) return; // do alto (zoom longo) o detalhe não se vê: não baixa
  let melhor = null, dm = RAIO_CARGA;
  for (const b of INDICE_BLOCOS) { if (INICIAIS.has(b.k) || lotes.has(b.k) || !falhos.pode(b.k, agora)) continue; const d = dist(b); if (d < dm) { dm = d; melhor = b; } }
  if (melhor) { carregando = melhor.k; carregarBloco(melhor).then(() => falhos.limpa(melhor.k), (e) => { console.warn('bloco', melhor.k, e); falhos.marca(melhor.k, e); }).finally(() => { carregando = null; }); }
}
// ---- o cantão inteiro em caixa (2026-12-05; script/cantao.py → cantao.bin, 0,9 MB): fora do recorte detalhado, o chão de
// Basel-Stadt numa grade de 30 m (Copernicus, só onde o relevo fino não cobre) e os 18 mil prédios de Basel, Riehen e
// Bettingen como blocos (planta do OSM, altura dos andares do GWR), nas cores dos prédios de longe. Baixado depois da
// abertura; ?cantao=0 desliga
// montado em fatias de ~8 ms (cede o thread entre elas): de uma vez eram centenas de ms de quadro parado logo depois da
// abertura (o chão de 30 m e a extrusão dos 18 mil prédios em bloco)
const cede = () => new Promise((ok) => setTimeout(ok, 0));
const fatiador = (ms = 8) => { let t = performance.now(); return () => { const a = performance.now(); if (a - t < ms) return false; t = a; return true; }; };
async function carregarCantao() {
  const buf = await baixa('data/cantao.bin').then(bufDe).catch((e) => { console.warn('cantao.bin', e); return null; }); if (!buf) return;
  const dv = new DataView(buf), passou = fatiador();
  const x0 = dv.getFloat32(4, true), z0 = dv.getFloat32(8, true), PASSO = dv.getFloat32(12, true), nx = dv.getUint16(16, true), nz = dv.getUint16(18, true);
  const h = new Int16Array(buf.slice(20, 20 + nx * nz * 2)), Y = (i, j) => h[j * nx + i];
  const [OE, ON] = meta.origem_lv95, quad = (x, z) => `${Math.floor((x + OE) / 1000)}-${Math.floor((ON - z) / 1000)}`; // quadrado de 1 km (E-N em km)
  // chão grosso (30 m) por quadrado de 1 km: some quando o quadrado de relevo fino com foto chega (abaixo)
  const CAMPO = ['#5d6b45', '#66724b', '#56643f', '#6e7350', '#61694a'].map((x) => new THREE.Color(x)); // escuros: com o sol do ACES o verde médio virava bege
  const chaos = new Map(), c = new THREE.Color();
  for (let j = 0; j < nz - 1; j++) { if (passou()) await cede(); for (let i = 0; i < nx - 1; i++) {
    const a = Y(i, j), b = Y(i + 1, j), d = Y(i, j + 1), e = Y(i + 1, j + 1);
    if (a === -32768 || b === -32768 || d === -32768 || e === -32768) continue;
    const xa = x0 + i * PASSO, za = z0 - j * PASSO;
    if (CH.dentro(xa + PASSO / 2, za - PASSO / 2) || CH.dentro(xa, za) || CH.dentro(xa + PASSO, za - PASSO)) continue;
    const k = quad(xa + PASSO / 2, za - PASSO / 2); if (!chaos.has(k)) chaos.set(k, { pos: [], cor: [] });
    const G = chaos.get(k); c.copy(CAMPO[(i * 7 + j * 13) % CAMPO.length]);
    const P4 = [[xa, a / 10, za], [xa + PASSO, b / 10, za], [xa, d / 10, za - PASSO], [xa + PASSO, e / 10, za - PASSO]];
    for (const q2 of [0, 1, 2, 1, 3, 2]) { G.pos.push(...P4[q2]); G.cor.push(c.r, c.g, c.b); } // face para cima
  } }
  const RIOS = await mascaraRios(); // sob o Reno, o chão desce abaixo da água (rios.js)
  const matChao = new THREE.MeshLambertMaterial({ vertexColors: true });
  orto.grossa(matChao); vestirNeve(matChao, { tira: 'aguaM(vGrossaP)' }); // a foto grossa e a neve, como no relevo fino (ortofoto.js, neve.js)
  for (const [k, G] of chaos) {
    if (passou()) await cede();
    const pa = new Float32Array(G.pos); RIOS?.afunda(pa);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pa, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(G.cor, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, matChao); m.name = 'cantão (chão)'; m.receiveShadow = true; cena.add(m); chaoGrosso.set(k, m);
  }
  const lote = (lotes, k) => { if (!lotes.has(k)) lotes.set(k, { pos: [], cor: [], idx: [] }); return lotes.get(k); };
  const extrudar = (B, v2, y0, y1, cp, ct) => {
    const np = v2.length;
    for (let q2 = 0; q2 < np; q2++) {
      const A = v2[q2], C = v2[(q2 + 1) % np], i0 = B.pos.length / 3;
      B.pos.push(A.x, y0, A.y, C.x, y0, C.y, C.x, y1, C.y, A.x, y1, A.y);
      for (let t2 = 0; t2 < 4; t2++) B.cor.push(cp.r, cp.g, cp.b);
      B.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3, i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
    }
    const i0 = B.pos.length / 3;
    for (const p2 of v2) { B.pos.push(p2.x, y1, p2.y); B.cor.push(ct.r, ct.g, ct.b); }
    for (const [a0, a1, a2] of THREE.ShapeUtils.triangulateShape(v2, [])) B.idx.push(i0 + a0, i0 + a2, i0 + a1, i0 + a0, i0 + a1, i0 + a2);
  };
  const malhaDe = (B, nome) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(B.cor, 3)); g.setIndex(B.idx); g.computeBoundingSphere();
    // fazem sombra como os prédios do centro: sem ela, de cima, o recorte tinha sombras e o cantão ao lado não (2026-12-06)
    const m = new THREE.Mesh(g, matCaixaCantao); m.name = nome; m.matrixAutoUpdate = false; m.receiveShadow = m.castShadow = true; cena.add(m); return m;
  };
  const cinza = new THREE.Color('#8c8578');
  // prédios com telhado real do cantão (script/predios_cantao.py): atributos, índice dos blocos e caixas por bloco
  const [attr, idxC, cxBuf] = await Promise.all(['data/cantao/predios.json', 'data/cantao/blocos.json', 'data/cantao/caixas.bin']
    .map((u, i) => (i === 2 ? baixa(u).then(bufDe) : baixaJSON(u)).catch(() => null)));
  if (attr && idxC && cxBuf && attr.base === P.length && INDICE_BLOCOS) {
    for (const a of attr.predios) P.push(a);
    for (const b of idxC.blocos) for (const id of b.ids) BLOCO_DE_ID.set(id, b.k); // no índice sob demanda só no fim (abaixo)
    const d2 = new DataView(cxBuf), n2 = d2.getUint32(0, true), lotes = new Map(), v2 = [];
    let o = 4;
    for (let a = 0; a < n2; a++) {
      if (!(a & 63) && passou()) await cede();
      let y0 = d2.getInt16(o, true) / 16, y1 = d2.getInt16(o + 2, true) / 16; const id = d2.getUint16(o + 4, true), np = d2.getUint16(o + 6, true); o += 8;
      v2.length = 0; for (let k = 0; k < np; k++, o += 4) v2.push(new THREE.Vector2(d2.getInt16(o, true) / 2, d2.getInt16(o + 2, true) / 2));
      const k = BLOCO_DE_ID.get(id); if (!k) continue;
      const hh = hash(id), p = P[id], cp = PAREDE[Math.floor(hh * PAREDE.length)], ct = (p.ano ?? 0) > 1945 ? cinza : TELHAS[Math.floor(hh * TELHAS.length)];
      extrudar(lote(lotes, k), v2, y0, y1, cp, ct);
      const cx = { id, y0, pts: v2.map((q) => [q.x, q.y]) }; caixasSemMalha.push(cx); if (!caixasDoBlocoK.has(k)) caixasDoBlocoK.set(k, []); caixasDoBlocoK.get(k).push(cx);
    }
    for (const [k, B] of lotes) { if (passou()) await cede(); caixaDoBloco.set(k, malhaDe(B, 'cantão (prédios em bloco)')); }
    // os blocos c_* entram na carga sob demanda só com as caixas prontas (montadas em fatias): um bloco que chegasse antes
    // da própria caixa ficaria com ela por cima
    for (const b of idxC.blocos) INDICE_BLOCOS.push(b);
    window.cantao = { predios: attr.predios.length, blocos: idxC.blocos.length, telhados: true };
  } else { // sem os dados do swissBUILDINGS3D: as plantas do OSM de cantao.bin
    let o = 20 + nx * nz * 2; const n = dv.getUint32(o, true); o += 4;
    const lotes = new Map(), v2 = [];
    for (let a = 0; a < n; a++) {
      if (!(a & 63) && passou()) await cede();
      let y0 = dv.getInt16(o, true) / 10, y1 = dv.getInt16(o + 2, true) / 10; const ano = dv.getUint16(o + 4, true), np = dv.getUint16(o + 6, true); o += 8;
      v2.length = 0; let sx = 0, sz = 0;
      for (let k = 0; k < np; k++, o += 4) { const x = dv.getInt16(o, true) / 2, z = dv.getInt16(o + 2, true) / 2; v2.push(new THREE.Vector2(x, z)); sx += x; sz += z; }
      const cx = sx / np, cz = sz / np;
      if (CH.dentro(cx, cz)) { const yb = altura(cx, cz); y1 += yb - y0; y0 = yb; }
      const hh = hash(Math.round(cx * 3) * 92821 ^ Math.round(cz * 3));
      extrudar(lote(lotes, `${Math.floor(cx / 1000)},${Math.floor(cz / 1000)}`), v2, y0, y1, PAREDE[Math.floor(hh * PAREDE.length)], ano && ano < 1945 ? TELHAS[Math.floor(hh * TELHAS.length)] : cinza);
    }
    for (const B of lotes.values()) malhaDe(B, 'cantão (prédios)');
    window.cantao = { predios: n, lotes: lotes.size, telhados: false };
  }
  // árvores do cadastro no cantão (script/arvores.py --cantao): a mesma floresta procedural, no chão grosso do cantão
  const alturaCantao = (x, z) => { const fi = (x - x0) / PASSO, fj = (z0 - z) / PASSO, i = Math.max(0, Math.min(nx - 2, Math.floor(fi))), j = Math.max(0, Math.min(nz - 2, Math.floor(fj))), u = fi - i, v = fj - j;
    const a = Y(i, j), b = Y(i + 1, j), d = Y(i, j + 1), e = Y(i + 1, j + 1); if (a === -32768 || b === -32768 || d === -32768 || e === -32768) return -100;
    return ((a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + e * u) * v) / 10; };
  if (window.cidade) window.cidade.alturaCantao = alturaCantao; // a e-bike, onde o relevo fino ainda não chegou
  criarArvores({ THREE, cena, camera, altura: (x, z) => (CH.dentro(x, z) ? altura(x, z) : alturaCantao(x, z)), dentro: () => true, ceu, base: 'data/cantao/' }).then((A) => A?.grupo.traverse((o) => { if (o.material) for (const m of [o.material].flat()) vestirNeve(m); })).catch((e) => console.warn('árvores do cantão', e));
  // relevo fino e foto do cantão (script/terreno_cantao.py): índice dos quadrados de 1 km, baixados sob demanda (abaixo)
  pontesCantao().then((l) => { if (window.cidade) window.cidade.pontesCantao = l; }); // pontes fora do recorte: tabuleiro (ruas_cantao.js) e chão da e-bike (jogo.js)
  const indiceT = await baixaJSON('data/cantao/terreno.json').catch(() => null);
  // mobiliário e vida do cantão (vidacantao.js, script/vida_cantao.py): por quadrado, junto com o relevo fino; ?mobcantao=0 desliga
  if (q.get('mobcantao') !== '0') VIDA_CANTAO = await import('./vidacantao.js').then((m) => m.criarVidaCantao({ THREE, cena, camera, origem: meta.origem_lv95, leve })).catch((e) => { console.warn('vida do cantão', e); return null; });
  INDICE_TERRENO = indiceT;
  if (indiceT?.grossa) orto.carregaGrossa(indiceT.grossa, 'data/cantao/foto_grossa.webp').catch((e) => console.warn('foto grossa do cantão', e));
  renderer.shadowMap.needsUpdate = true;
}
// ---- quadrados de 1 km de relevo fino com foto aérea do cantão, sob demanda (como os blocos de prédios) ----
const chaoGrosso = new Map(), matCaixaCantao = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
vestirNeve(matCaixaCantao); // prédios em caixa do cantão: a neve do centro (neve.js)
// neve no quadrado com ruas: o asfalto e a calçada da máscara (ruas_cantao.js) ficam limpos, como no centro
// e os rios da máscara de água (ortofoto.js) também, sem a foto do rio branca ou listrada sob a água do entorno
const TIRA_CANTAO = '(texture2D(uRuaMasc, (vRuaP - uRuaQ) / 1000.0).r * 0.85 + texture2D(uRuaMasc, (vRuaP - uRuaQ) / 1000.0).g * 0.45 + aguaM(vFotoP))';
let INDICE_TERRENO = null; const quadrados = new Map(), quadFalhos = new Falhas(); let carregandoQ = null, tQ = 0; let VIDA_CANTAO = null;
const abs = (u) => new URL(u, location.href).href;
async function carregarQuadrado(qd, I) {
  // relevo (posição, uv, normais) e foto (pixels crus) chegam prontos dos workers de carga (carga_tarefas.js): aqui só a
  // geometria e a textura. Sem a foto o quadrado entra na cor do campo
  const [R, foto] = await Promise.all([
    tarefa('quadrado', { url: abs(`data/cantao/t_${qd.k}.bin`), gz: !!globalThis.BASEL_GZ, x0: qd.x0, z0: qd.z0, off: I.off }),
    qd.foto ? tarefa('imagem', { url: abs(`data/cantao/f_${qd.k}.webp`), cru: true }).catch((e) => { console.warn('foto do quadrado', qd.k, e); return null; }) : null,
  ]);
  const RIOS = await mascaraRios();
  if (quadrados.has(qd.k)) return;
  const { pos, uv, nor, idx } = R;
  RIOS?.afunda(pos); // o rio da foto desce abaixo da água do entorno (rios.js): antes cobria a água ou brigava com ela em listras
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere();
  let tex = null;
  if (foto) { // linha 0 = norte = v 0 (o uv já vem assim): sem flipY, e mipmaps feitos pela GPU
    tex = foto.px ? new THREE.DataTexture(foto.px, foto.w, foto.h) : new THREE.Texture(foto.bmp);
    tex.flipY = false; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.needsUpdate = true;
    if (foto.px) tex.onUpdate = () => { tex.image.data = null; }; // a GPU guarda; 16 MB a menos no JS
  }
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial(tex ? { map: tex } : { color: 0x6e7350 })); m.name = 'cantão (relevo fino)'; m.receiveShadow = true; m.matrixAutoUpdate = false;
  await vestirQuadrado(m, qd, pos, idx, CH.alturaBorda).catch((e) => console.warn('ruas do quadrado', qd.k, e)); // asfalto, calçada, meio-fio e trilhos
  if (quadrados.has(qd.k)) { m.userData.soltar?.(); g.dispose(); tex?.dispose(); m.material.dispose(); return; }
  if (tex) { orto.fotoCantao(m.material); vestirNeve(m.material, { tira: m.material.customProgramCacheKey().includes('ruas-cantao') ? TIRA_CANTAO : 'aguaM(vFotoP)' }); } else vestirNeve(m.material); // o tom da foto do centro e a neve
  m.traverse((o) => { if (o !== m && o.material && !o.material.polygonOffset) vestirNeve(o.material); }); // meio-fio, trilhos e pontes; a pintura de faixa fica limpa
  cena.add(m); quadrados.set(qd.k, m); VIDA_CANTAO?.entra(qd);
  const cg = chaoGrosso.get(qd.k); if (cg) cg.visible = false;
  renderer.shadowMap.needsUpdate = true;
}
function quadradosSobDemanda(agora) {
  if (!INDICE_TERRENO || carregandoQ || agora - tQ < 900) return;
  tQ = agora;
  const p = camera.position, dist = (q) => Math.hypot(q.x0 + 500 - p.x, q.z0 + 500 - p.z) - 707;
  for (const [k, m] of quadrados) { const q = INDICE_TERRENO.quadrados.find((x) => x.k === k); if (dist(q) > 2600) { cena.remove(m); m.userData.soltar?.(); m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); quadrados.delete(k); VIDA_CANTAO?.sai(k); const cg = chaoGrosso.get(k); if (cg) cg.visible = true; } }
  if (p.y > 2500) return; // do alto (zoom longo) o relevo fino não se vê: não baixa
  let melhor = null, dm = 1600;
  for (const q of INDICE_TERRENO.quadrados) { if (quadrados.has(q.k) || !quadFalhos.pode(q.k, agora)) continue; const d = dist(q); if (d < dm) { dm = d; melhor = q; } }
  if (melhor) { carregandoQ = melhor.k; carregarQuadrado(melhor, INDICE_TERRENO).then(() => quadFalhos.limpa(melhor.k), (e) => { console.warn('quadrado', melhor.k, e); quadFalhos.marca(melhor.k, e); }).finally(() => { carregandoQ = null; }); }
}
// troca por distância: no laço, quando a câmera anda (ou a cada 0,5 s)
const vB = new THREE.Vector3(), camLOD = new THREE.Vector3(1e9, 0, 0); let tLOD = 0;
function trocarLOD(agora) {
  if (!caixasPorBloco.length || (camera.position.distanceToSquared(camLOD) < 400 && agora - tLOD < 500)) return;
  camLOD.copy(camera.position); tLOD = agora;
  const det = predios.children;
  for (let b = 0; b < det.length; b++) {
    const s = det[b].geometry.boundingSphere, perto = camera.position.distanceTo(vB.copy(s.center)) - s.radius < LONGE_DET;
    if (det[b].visible !== perto) { det[b].visible = perto; if (caixasPorBloco[b]) caixasPorBloco[b].visible = !perto; renderer.shadowMap.needsUpdate = true; }
  }
}
soltarAposSubir(geo.attributes.color, geo.attributes.pid); // a GPU guarda; o JS não relê
if (!FACH_FILA.length) soltarAposSubir(geo.attributes.fa, geo.attributes.fb); // senão, só depois das fatias (montarFachadasRestantes)

AGUA.iniciar({ leve }); // superfície do Reno, depois do céu (usa o sol e a névoa dele)
// detalhes de rua (tarefa 17): fontes, postes, bancos, toldos, bandeiras, balsas e navios; antes do 1º render, para a sombra em cascata pegar
carga?.etapa(0.92, t('fontes, postes e bancos…', 'fountains, lamps and benches…', 'Brunnen, Laternen und Bänke…'));
const antesDetalhes = new Set(cena.children);
if (q.get('detalhes') !== '0') await criarDetalhes({ THREE, cena, renderer, U, altura, ceu, P, leve, nivelAgua: () => AGUA.nivel, cotaPonte: MARC.cotaPonte });
// Markthalle (letreiro) e as bicicletas estacionadas dela e da SBB (locais.js)
const LOCAIS = q.get('detalhes') !== '0' ? criarLocais({ cena, altura, ceu, leve }) : null;
// flores pela estação (flores.js): vasos nos fontanários, canteiros e gramados; ?flores=0 abre sem elas
if (q.get('flores') !== '0' && q.get('detalhes') !== '0') await criarFlores({ cena, altura, ceu, leve }).catch(() => null);
// muralha de antes de 1860 (muralha.js): liga e desliga no painel; abre desligada, ?muralha=1 abre com ela
const MURALHA = await criarMuralha({ cena, altura, dentro: CH.dentro, ponte: MITTLERE }).catch((e) => { console.warn('muralha', e); return null; });
if (MURALHA) {
  const cm = $('c-muralha');
  const ligaMuralha = (on) => { MURALHA.ligar(on); cm.checked = on; renderer.shadowMap.needsUpdate = true; };
  ligaMuralha(q.get('muralha') === '1');
  cm.addEventListener('change', (e) => ligaMuralha(e.target.checked));
} else $('c-muralha')?.closest('label')?.remove();
// fronteiras: a nacional e a de Basel-Stadt (fronteira.js). Desligadas desde 2026-12-06: as cortinas vermelhas e brancas
// tapavam o horizonte em faixas borradas nas vistas baixas; ?fronteiras=1 as traz de volta
const FRONT = q.get('fronteiras') === '1' ? criarFronteira({ cena, dados: FRONTEIRA }) : null;

// relógio e estação no painel: a hora de Basel (ceu.js segue o relógio real até alguém mexer)
const ESTACAO = { inverno: ['inverno', 'winter', 'Winter'], primavera: ['primavera', 'spring', 'Frühling'], verao: ['verão', 'summer', 'Sommer'], outono: ['outono', 'autumn', 'Herbst'] };
const estacaoDe = (data) => { const [, m, d] = data.split('-').map(Number), x = m * 100 + d; return x < 320 || x >= 1221 ? 'inverno' : x < 621 ? 'primavera' : x < 923 ? 'verao' : x < 1221 ? 'outono' : 'inverno'; };
// ícone de cada estação, desenhado à mão (traço na cor do texto): floco de neve, broto com flor, sol, folha
const ICONE_EST = {
  inverno: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6.4 2.6 8 4.1l1.6-1.5M6.4 13.4 8 11.9l1.6 1.5"/></svg>',
  primavera: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 15V8.5M8 11.5c-2.6 0-4-1.4-4.2-3.4 2.4-.1 3.9 1 4.2 3.4ZM8 10c1.9-.1 3.2-1.1 3.5-2.9-2-.1-3.3.9-3.5 2.9Z"/><circle cx="8" cy="4.4" r="1.4"/><path d="M8 1.6v1.4M10.8 4.4H9.4M5.2 4.4h1.4M8 7.2V5.8"/></svg>',
  verao: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6 13 13M3 13l1.4-1.4M11.6 4.4 13 3"/></svg>',
  outono: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13C2.6 7 6.5 3 13.5 2.5 13.4 9.4 9.5 13.3 3 13Z"/><path d="M3 13 10 6M6.4 9.6 6 7M8.4 7.6l2.4.3"/></svg>',
};
function relogio(e) {
  $('relogio').textContent = `${String(Math.floor(e.hora)).padStart(2, '0')}:${String(Math.floor((e.hora % 1) * 60)).padStart(2, '0')}`;
  const tempo = ceu.aoVivo && TEMPO.ok ? ` · ${Math.round(TEMPO.temp)} °C` : '';
  const est = estacaoDe(e.data);
  $('estacao').className = `tag ${est}`;
  $('estacao').innerHTML = `${ICONE_EST[est]}<span>${t(...ESTACAO[est])}${ceu.aoVivo ? t(' · agora', ' · live', ' · live') : ''}${tempo}</span>`;
  $('c-agora').hidden = ceu.aoVivo;
}
addEventListener('tempo:agora', () => relogio(ceu.estado()));
// ---------- chaves ----------
// ruas e trilhos: sempre visíveis (sem chave desde 2026-11-21); ?ruas=0 ainda tira, para comparar
if (q.get('ruas') === '0') { ruasObj.visible = false; CH.ruas(false); }
let noiteAlvo = 0;
function definirNoite(on) { noiteAlvo = on ? 1 : 0; ceu.noite(on); $('c-noite').checked = on; document.body.classList.toggle('noite', on); }
$('c-noite').addEventListener('change', (e) => definirNoite(e.target.checked));

// ---------- ficha do prédio ----------
// uso do prédio: classes do GWR (em alemão no registro) → [pt, en, de]
const USO = {
  'Gebäude mit drei oder mehr Wohnungen': ['moradia (3 ou mais apartamentos)', 'housing (3 or more flats)'],
  'Gebäude mit einer Wohnung': ['moradia (1 apartamento)', 'housing (1 flat)'],
  'Gebäude mit zwei  Wohnungen': ['moradia (2 apartamentos)', 'housing (2 flats)'],
  'Bürogebäude': ['escritórios', 'offices'], 'Kirchen und sonstige Kultgebäude': ['igreja ou culto', 'church or place of worship'],
  'Museen und Bibliotheken': ['museu ou biblioteca', 'museum or library'],
  'Schul- und Hochschulgebäude, Forschungseinrichtungen': ['escola, universidade ou pesquisa', 'school, university or research'],
  'Gross-und Einzelhandelsgebäude': ['comércio', 'retail'], 'Hotelgebäude': ['hotel', 'hotel'],
  'Restaurants und Bars in Gebäuden ohne Wohnnutzung': ['restaurante ou bar', 'restaurant or bar'],
  'Garagengebäude': ['garagem', 'garage'], 'Gebäude für Kultur- und Freizeitzwecke': ['cultura e lazer', 'culture and leisure'],
  'Industriegebäude': ['indústria', 'industry'], 'Krankenhäuser und Facheinrichtungen des Gesundheitswesens': ['hospital ou saúde', 'hospital or health care'],
  'Wohngebäude mit Nebennutzung': ['moradia com outro uso', 'housing with other use'],
  'Sonstige Hochbauten, anderweitig nicht genannt': ['outro', 'other'],
  'Gebäude des Verkehrs- und Nachrichtenwesens ohne Garagen': ['transporte ou comunicação', 'transport or communications'],
  'Andere Gebäude für die kurzfristige Beherbergung': ['hospedagem', 'short-stay lodging'],
};
const uso = (cls) => (USO[cls] ? t(USO[cls][0], USO[cls][1], cls) : cls);
const PERIODO = (s) => (LANG === 'de' ? s?.replace('Periode ', '')
  : LANG === 'en' ? s?.replace('Periode vor', 'before').replace('Periode nach', 'after').replace('Periode von', 'from').replace(' bis ', ' to ')
  : s?.replace('Periode vor', 'antes de').replace('Periode nach', 'depois de').replace('Periode von', 'de').replace(' bis ', ' a '));
function abrirFicha(id) {
  const p = P[id];
  U.uSel.value = id;
  $('f-nome').textContent = p.nome || (p.cls ? uso(p.cls).replace(/^\w/, (c) => c.toUpperCase()) : t('Prédio sem registro', 'Unregistered building', 'Gebäude ohne Eintrag'));
  $('f-end').textContent = p.end || t('endereço não registrado', 'no address on record', 'keine Adresse erfasst');
  const linhas = [];
  if (p.ano) linhas.push([t('Ano', 'Year', 'Baujahr'), p.f === 'gbauj' ? `${p.ano}` : t(`por volta de ${p.ano} (estimado)`, `around ${p.ano} (estimated)`, `um ${p.ano} (geschätzt)`)]);
  else linhas.push([t('Ano', 'Year', 'Baujahr'), t('não registrado', 'not on record', 'nicht erfasst')]);
  if (p.per) linhas.push([t('Época (GWR)', 'Period (GWR)', 'Bauperiode (GWR)'), PERIODO(p.per)]);
  if (p.and) linhas.push([t('Andares', 'Floors', 'Geschosse'), p.and]);
  if (p.apt) linhas.push([t('Apartamentos', 'Flats', 'Wohnungen'), p.apt]);
  if (p.alt) linhas.push([t('Altura', 'Height', 'Höhe'), `${fmt(p.alt)} m`]);
  if (p.cls) linhas.push([t('Uso', 'Use', 'Nutzung'), uso(p.cls)]);
  if (p.prot) linhas.push([t('Proteção', 'Protection', 'Schutz'), t('patrimônio protegido', 'listed heritage', 'geschützt')]);
  if (p.egid) linhas.push(['EGID', `<a href="https://map.geo.admin.ch/?lang=${LANG}&layers=ch.bfs.gebaeude_wohnungs_register&swisssearch=${p.egid}" target="_blank" rel="noopener">${p.egid}</a>`]);
  $('f-dl').innerHTML = linhas.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  $('ficha').hidden = false;
}
function fecharFicha() { $('ficha').hidden = true; U.uSel.value = -1; }
$('ficha').querySelector('.x').addEventListener('click', fecharFicha);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !(typeof window.tour?.ativo === "function" && window.tour.ativo())) fecharFicha(); });

const raio = new THREE.Raycaster();
let apertou = null;
canvas.addEventListener('pointerdown', (e) => { apertou = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', (e) => {
  if (!apertou || Math.hypot(e.clientX - apertou[0], e.clientY - apertou[1]) > 5 || (typeof window.tour?.ativo === "function" && window.tour.ativo()) || window.jogo?.ativo()) return;
  const r = canvas.getBoundingClientRect();
  raio.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const hits = raio.intersectObjects([predios, tardios], true).sort((a, b) => a.distance - b.distance);
  const idDe = (h) => (h.object.userData.ids16 ?? ids16)[h.face.a]; // blocos tardios (?blocos=1) têm o próprio ids16
  const hit = hits.find((h) => !OCULTOS.has(idDe(h)));
  const hm = MARC.acerta(raio);
  if (hm && (!hit || hm.distance < hit.distance)) abrirFicha(hm.pid);
  else if (hit) abrirFicha(idDe(hit)); else fecharFicha();
});

// ---------- vista de rua: clique duplo no chão desce a câmera à altura dos olhos ali ----------
// Arrastar olha em volta (a órbita fica a 30 cm à frente do olho), um novo clique duplo anda até o ponto, a roda para trás
// ou Esc voltam para o alto. Clique duplo num prédio desce na rua em frente à fachada clicada.
const RUA = { on: false, salvo: null, anim: 0 };
const chipRua = document.createElement('div');
chipRua.id = 'rua-chip'; chipRua.hidden = true;
chipRua.textContent = t('Vista de rua · W/S ou ↑/↓ anda, A/D ou ←/→ vira, Shift corre · arraste para olhar · clique duplo salta · roda ou Esc sai', 'Street view · W/S or ↑/↓ walk, A/D or ←/→ turn, Shift runs · drag to look · double-click jumps · scroll or Esc to leave', 'Strassenansicht · W/S oder ↑/↓ gehen, A/D oder ←/→ drehen, Shift rennt · ziehen zum Umschauen · Doppelklick springt · Mausrad oder Esc beendet');
Object.assign(chipRua.style, { position: 'fixed', left: '50%', bottom: '18px', transform: 'translateX(-50%)', zIndex: 30, background: 'rgba(20,18,24,.75)', color: '#f6efe0', font: '600 13px system-ui, sans-serif', padding: '8px 14px', borderRadius: '999px', pointerEvents: 'none', maxWidth: 'calc(100% - 32px)', textAlign: 'center' });
document.body.appendChild(chipRua);
function voarPara(posFim, alvoFim, ms = 900) {
  cancelAnimationFrame(RUA.anim);
  const p0 = camera.position.clone(), a0 = controls.target.clone(), t0 = performance.now();
  const passo = (agora) => {
    const k = Math.min(1, (agora - t0) / ms), e = k * k * (3 - 2 * k);
    camera.position.lerpVectors(p0, posFim, e); controls.target.lerpVectors(a0, alvoFim, e);
    camera.lookAt(controls.target);
    if (k < 1) RUA.anim = requestAnimationFrame(passo);
  };
  RUA.anim = requestAnimationFrame(passo);
}
function entrarRua(x, z) {
  if (!RUA.on) {
    RUA.salvo = { mouseButtons: { ...controls.mouseButtons }, touches: { ...controls.touches }, minDistance: controls.minDistance, maxPolarAngle: controls.maxPolarAngle, minPolarAngle: controls.minPolarAngle, enablePan: controls.enablePan, enableZoom: controls.enableZoom, rotateSpeed: controls.rotateSpeed };
    Object.assign(controls, { minDistance: 0.05, maxPolarAngle: THREE.MathUtils.degToRad(170), minPolarAngle: THREE.MathUtils.degToRad(10), enablePan: false, enableZoom: false, rotateSpeed: -0.35,
      mouseButtons: { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }, touches: { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE } }); // a pé: arrastar olha em volta
    RUA.on = true; chipRua.hidden = false; fecharFicha(); window.jogo?.livreRua(0, 0); velRua = 0;
    camera.near = 0.25; camera.updateProjectionMatrix(); // perto das fachadas: o corte de 1 m mostrava o lado de dentro
  }
  // olha na direção em que a câmera já olhava, na horizontal
  const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; if (f.lengthSq() < 1e-6) f.set(0, 0, -1); f.normalize();
  const y = altura(x, z) + 1.7, olho = new THREE.Vector3(x, y, z);
  voarPara(olho, olho.clone().addScaledVector(f, 0.3));
}
function sairRua(voo = true) {
  if (!RUA.on) return;
  RUA.on = false; chipRua.hidden = true;
  camera.near = 1; camera.updateProjectionMatrix();
  const salvo = RUA.salvo;
  if (!voo) { cancelAnimationFrame(RUA.anim); Object.assign(controls, salvo); return; } // o jogo assume a câmera daqui
  setTimeout(() => { if (!RUA.on) Object.assign(controls, salvo); }, 1150); // depois do voo: com minDistance de 25 m já valendo, a câmera saltava
  const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; f.normalize();
  const alvo = camera.position.clone(); alvo.y -= 1.7;
  voarPara(alvo.clone().addScaledVector(f, -90).add(new THREE.Vector3(0, 80, 0)), alvo, 1100);
}
canvas.addEventListener('dblclick', (e) => {
  if (typeof window.tour?.ativo === 'function' && window.tour.ativo()) return;
  const naBici = !!window.jogo?.ativo();
  const r = canvas.getBoundingClientRect();
  raio.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  // chão: o relevo do recorte e, no cantão, os quadrados de relevo fino (ou o chão de 30 m onde eles ainda não chegaram)
  const chao = raio.intersectObjects([CH.malha, ...[...quadrados.values(), ...chaoGrosso.values()].filter((m) => m.visible)], true).sort((a, b) => a.distance - b.distance)[0];
  let pr = raio.intersectObjects([predios, tardios], true).sort((a, b) => a.distance - b.distance).find((h) => !OCULTOS.has((h.object.userData.ids16 ?? ids16)[h.face.a]));
  const cx = raio.intersectObjects([...caixaDoBloco.values()].filter((m) => m.visible), false).sort((a, b) => a.distance - b.distance)[0]; // prédios do cantão ainda em caixa
  if (cx && (!pr || cx.distance < pr.distance)) pr = cx;
  let p = chao?.point;
  // prédio na frente do chão: desce na rua diante da fachada clicada
  if (pr && (!chao || pr.distance < chao.distance)) p = pr.point.clone();
  if (!p || (foraREC(p.x, p.z, 2) && !window.jogo?.noCantao?.(p.x, p.z))) return; // fora do recorte, só dentro de Basel-Stadt
  // fora de qualquer prédio: recua na horizontal, para o lado de quem olha, até achar a rua (grade de jogo.js, 1 m)
  const livre = window.jogo?.livreRua;
  if (livre && !livre(p.x, p.z)) {
    const v = new THREE.Vector2(camera.position.x - p.x, camera.position.z - p.z).normalize();
    let d0 = 0;
    for (let d = 1; d <= 40 && !d0; d += 1) if (livre(p.x + v.x * d, p.z + v.y * d)) d0 = d;
    if (!d0) return;
    // e mais até 8 m pela rua (enquanto livre), para ver a fachada clicada inteira e não colado nela
    let d1 = d0; while (d1 < d0 + 8 && livre(p.x + v.x * (d1 + 1), p.z + v.y * (d1 + 1))) d1++;
    p = p.clone(); p.x += v.x * d1; p.z += v.y * d1;
  }
  e.preventDefault();
  // o duplo clique chama a e-bike (2026-12-04: sem mais vista a pé): fora do jogo, ele começa (ou retoma) e a bici aparece
  // ali, virada para onde a câmera olha; já pedalando, ela salta para o ponto
  const J = window.jogo; if (!J) return;
  if (!naBici) { J.iniciar(); if (!J.ativo()) return; const f = new THREE.Vector3(); camera.getWorldDirection(f); if (J.levar(p.x, p.z, Math.atan2(f.x, f.z))) marcarPouso(p.x, p.z); return; }
  if (J.levar(p.x, p.z)) marcarPouso(p.x, p.z);
});
// pouso da vista de rua: um anel dourado no chão, no ponto escolhido, que fecha enquanto a câmera desce até ele
const anelRua = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.15, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf2c14e, transparent: true, depthTest: false, fog: false }));
anelRua.renderOrder = 10; anelRua.visible = false; anelRua.material.userData.semNeve = true; cena.add(anelRua);
let anelT = 0;
function marcarPouso(x, z) {
  anelRua.position.set(x, (window.jogo?.piso?.(x, z).y ?? altura(x, z)) + 0.06, z); anelRua.visible = true; anelT = performance.now();
  const passo = (agora) => {
    const t = (agora - anelT) / 1000; // ~1,1 s de voo, mais 0,5 s sumindo
    if (t > 1.6) { anelRua.visible = false; return; }
    const k = Math.min(1, t / 1.1), s = 7 - 6 * (1 - (1 - k) ** 3); // de 7 m a 1 m, freando no fim
    anelRua.scale.setScalar(s); anelRua.material.opacity = t < 1.1 ? 0.9 : 0.9 * (1 - (t - 1.1) / 0.5);
    requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
}
canvas.addEventListener('wheel', (e) => { if (RUA.on && e.deltaY > 0) sairRua(); }, { passive: true });
// andar na vista de rua, como na e-bike (jogo.js): W/S ou ↑/↓ para frente e para trás, A/D ou ←/→ viram, Shift corre.
// Os prédios e o Reno barram o passo (grade de jogo.js); o olho segue o relevo e as pontes a 1,7 m
const PASSO_RUA = { frente: false, tras: false, esq: false, dir: false, correr: false };
const TECLA_RUA = { KeyW: 'frente', ArrowUp: 'frente', KeyS: 'tras', ArrowDown: 'tras', KeyA: 'esq', ArrowLeft: 'esq', KeyD: 'dir', ArrowRight: 'dir', ShiftLeft: 'correr', ShiftRight: 'correr' };
addEventListener('keydown', (e) => { const k = TECLA_RUA[e.code]; if (k && RUA.on && !e.target.closest?.('input, textarea, select')) { PASSO_RUA[k] = true; e.preventDefault(); } });
addEventListener('keyup', (e) => { const k = TECLA_RUA[e.code]; if (k) PASSO_RUA[k] = false; });
addEventListener('blur', () => { for (const k in PASSO_RUA) PASSO_RUA[k] = false; });
const vRua = new THREE.Vector3();
let velRua = 0;
function andarRua(dt) {
  if (!RUA.on || !window.jogo) return;
  const P = PASSO_RUA, J = window.jogo;
  const giro = (P.esq ? 1 : 0) - (P.dir ? 1 : 0);
  // vira: gira o alvo (30 cm à frente) em torno do olho
  if (giro) { vRua.subVectors(controls.target, camera.position).applyAxisAngle(THREE.Object3D.DEFAULT_UP, giro * 1.6 * dt); controls.target.copy(camera.position).add(vRua); }
  const quer = (P.frente ? 1 : 0) - (P.tras ? 1 : 0), vmax = P.correr ? 4.2 : 1.6; // passo e corrida (m/s)
  velRua += (quer * vmax - velRua) * Math.min(1, dt * 6);
  if (Math.abs(velRua) < 0.02) return;
  vRua.subVectors(controls.target, camera.position); vRua.y = 0;
  if (vRua.lengthSq() < 1e-8) return;
  vRua.normalize();
  const x = camera.position.x, z = camera.position.z, s = Math.sign(velRua);
  // 1,2 m de folga à frente: a parede não chega ao plano de corte da câmera
  const pode = (px, pz) => { if (J.bloqueado(px + vRua.x * 1.2 * s, pz + vRua.z * 1.2 * s) || J.bloqueado(px, pz) || foraREC(px, pz, 2)) return false; const p = J.piso(px, pz); return p.ponte || p.y > AGUA.nivel - 0.25; };
  let nx = x + vRua.x * velRua * dt, nz = z + vRua.z * velRua * dt;
  if (!pode(nx, nz)) { if (pode(nx, z)) nz = z; else if (pode(x, nz)) nx = x; else { velRua = 0; return; } } // desliza ao longo da parede
  const y = J.piso(nx, nz).y + 1.7 + Math.abs(Math.sin(performance.now() / 280)) * 0.03 * Math.min(1, Math.abs(velRua));
  // esbarrão: quem está no caminho cai (e o passo para um instante)
  const fx = vRua.x * s, fz = vRua.z * s;
  if ((window.vida?.atropela(nx + fx * 0.45, nz + fz * 0.45, 0.5, fx, fz) || 0) + (window.cidade?.fasnacht?.()?.derruba(nx + fx * 0.45, nz + fz * 0.45, 0.5, fx, fz) || 0)) velRua *= 0.2;
  const d = new THREE.Vector3(nx - x, y - camera.position.y, nz - z);
  camera.position.add(d); controls.target.add(d);
}
addEventListener('keydown', (e) => { if (e.key === 'Escape' && RUA.on) sairRua(); });

// ?cam=<nome>: uma das 6 câmeras fixas de cameras.js (tarefa 21), para comparar com fotos da cidade real
const CAM = q.get('cam') && (await import('./cameras.js')).CAMERAS[q.get('cam')];

// ---------- laço ----------
function redimensionar() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  ceu.redimensionar?.(w, h);
}
addEventListener('resize', redimensionar);
redimensionar();
// resolução que se adapta (2026-11-20): se o quadro médio passa de 38 ms por 2,5 s, desenha menos pixels (0,25 por vez, até
// 0,75 px por ponto no modo leve e 1 no completo); com folga (< 20 ms) volta a subir, nunca antes de 15 s da última descida.
// ?res=fixa desliga (capturas)
const RES = { ema: 16, t: 0, pr: renderer.getPixelRatio(), min: leve ? 0.75 : 1, max: Math.min(devicePixelRatio, PR_MAX), baixou: -1e9, on: q.get('res') !== 'fixa' };
window.resolucao = RES;
function adaptarResolucao(dt, agora) {
  if (!RES.on) return;
  if (dt > 250) { RES.t = 0; return; } // aba voltando do fundo, carga de tiles: não conta
  RES.ema += (dt - RES.ema) * 0.05; RES.t += dt;
  if (RES.t < 2500) return;
  RES.t = 0;
  let novo = RES.pr;
  if (RES.ema > 38 && RES.pr > RES.min) { novo = Math.max(RES.min, RES.pr - 0.25); RES.baixou = agora; }
  else if (RES.ema < 20 && RES.pr < RES.max && agora - RES.baixou > 15000) novo = Math.min(RES.max, RES.pr + 0.25);
  // completo: a tela fica na densidade dela e só a resolução interna do composer muda (ceu.js, passe final com CAS)
  if (novo !== RES.pr) { RES.pr = novo; if (ceu.render && !leve) ceu.resInterna = novo; else renderer.setPixelRatio(novo); redimensionar(); }
}

// a câmera para o som: distância, inclinação, rumo, velocidade e giro (lidos por som.js)
const camSom = { dist: 400, polar: 1, az: 0, vel: 0, giro: 0 };
window.camSom = camSom;
let ant = null;
const cDia = { hemi: new THREE.Color(0xfff6e4), hemiChao: new THREE.Color(0xb9a785), sol: new THREE.Color(0xfff0d6) };
const cNoite = { hemi: new THREE.Color(0x4a5a86), hemiChao: new THREE.Color(0x1d1a22), sol: new THREE.Color(0x9fb3e8) };
let tQuadro = 0;
// near e far da câmera pela distância ao alvo, em degraus de ~25%: do alto, com near 1 m, a profundidade perdia precisão e
// os telhados tremiam; com far fixo de 12 km o horizonte sumia acima das nuvens. A projeção nova refaz as cascatas
let alcanceAnt = 0;
function ajustarAlcance() {
  const d = Math.max(camera.position.distanceTo(controls.target), camera.position.y);
  const degrau = 1.25 ** Math.round(Math.log(Math.max(d, 400) / 400) / Math.log(1.25));
  if (degrau === alcanceAnt) return; alcanceAnt = degrau;
  camera.near = Math.min(30, Math.max(1, degrau * 0.6)); camera.far = Math.max(12000, degrau * 400 * 9);
  camera.updateProjectionMatrix(); ceu.alcanceMudou?.();
}
const NUVENS_ALTO = criarPlacasNuvens(cena);
// o giro da abertura (2026-12-09, como o Living Utrecht): a câmera gira ~90° em torno da cidade, em ~6 s (a volta
// inteira levava 27 s, longa demais, pedido), e para antes se alguém tocar; nada disso com ?cam, vista no link, tour, jogo ou movimento reduzido
const GIRO = { on: false, feito: 0, azAnt: 0 };
let ROT = null; // rótulos (rotulos.js), montados depois da abertura
function iniciarGiro() {
  if (CAM || location.hash.length > 1 || q.get('tour') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  GIRO.on = true; GIRO.feito = 0; GIRO.azAnt = lerCamera().az;
  controls.autoRotate = true; controls.autoRotateSpeed = 2.6; // ~23 s por volta inteira: 90° em ~6 s
  controls.addEventListener('start', pararGiro, { once: true });
}
function pararGiro() { GIRO.on = false; controls.autoRotate = false; }
function giro() {
  if (!GIRO.on) return;
  if (document.body.classList.contains('touring') || window.jogo?.ativo?.() || RUA.on) return pararGiro();
  const az = lerCamera().az; let d = az - GIRO.azAnt; d = Math.atan2(Math.sin(d), Math.cos(d)); GIRO.azAnt = az;
  GIRO.feito += Math.abs(d); if (GIRO.feito >= Math.PI / 2) pararGiro();
}
function quadro(agora) {
  requestAnimationFrame(quadro);
  const dtq = agora - (tQuadro || agora);
  andarRua(Math.min(0.05, dtq / 1000)); tQuadro = agora;
  trocarLOD(agora); blocosSobDemanda(agora); quadradosSobDemanda(agora); if (atualizarLOD(camera, agora)) renderer.shadowMap.needsUpdate = true; zoomLOD();
  adaptarResolucao(dtq, agora);
  giro();
  if (!(typeof window.tour?.ativo === "function" && window.tour.ativo()) && !window.jogo?.ativo()) controls.update(controls.autoRotate ? Math.min(0.1, dtq / 1000) : undefined); // dt só no giro: com dt o amortecimento nunca assenta e o AO guardado (ceu.js) era refeito a cada quadro
  ajustarAlcance();
  // nunca abaixo do chão nem dentro do Reno: a câmera fica ao menos 1,5 m acima do relevo (ou da água)
  { const p = camera.position;
    const h = foraREC(p.x, p.z) ? 0 : altura(p.x, p.z); // fora do recorte só há o Reno
    const piso = Math.max(Number.isFinite(h) ? h : 0, AGUA.nivel) + 1.5;
    if (p.y < piso) p.y = piso;
    const t = controls.target, pisoT = altura(t.x, t.z) - 2; if (t.y < pisoT) t.y = pisoT; }
  // noite que cai devagar
  const n = U.uNoite.value + (noiteAlvo - U.uNoite.value) * 0.04;
  U.uNoite.value = n;
  cena.background.copy(COR.papel).lerp(COR.ceuNoite, n);
  cena.fog.color.copy(cena.background);
  FUNDO?.atualizar(n, diaCeu);
  hemi.color.copy(cDia.hemi).lerp(cNoite.hemi, n); hemi.groundColor.copy(cDia.hemiChao).lerp(cNoite.hemiChao, n);
  hemi.intensity = 1.7 - n * 1.25;
  // trovoada (Open-Meteo, código 95–99, ao vivo; ou ?tempo=trovoada): um relâmpago a cada 5–23 s, a cidade pisca branca
  // duas vezes e o trovão vem depois, mais tarde e mais abafado quanto mais longe
  if (TEMPO.trovoada && (ceu.aoVivo || TEMPO.forcado) && agora > proxRaio) { raioT = agora; proxRaio = agora + 5000 + Math.random() * 18000; window.ambiente?.trovao?.(Math.random()); }
  { const fr = agora - raioT, flash = fr < 0 || fr > 650 ? 0 : fr < 80 ? 1 : fr < 170 ? 0.15 : fr < 240 ? 0.85 : 0.5 * (1 - (fr - 240) / 410);
    if (flash > 0) { hemi.intensity += 4 * flash; cena.background.lerp(BRANCO_RAIO, 0.5 * flash); } }
  sol.color.copy(cDia.sol).lerp(cNoite.sol, n); sol.intensity = 2.4 - n * 2.05;
  // som: velocidade da câmera (m/s relativos à distância + giro)
  const c = lerCamera();
  if (ant) {
    const dt = Math.max(0.001, (agora - ant.t) / 1000);
    const mov = Math.hypot(c.alvo[0] - ant.alvo[0], c.alvo[1] - ant.alvo[1], c.alvo[2] - ant.alvo[2]) / Math.max(60, c.dist);
    let giro = c.az - ant.az; giro = Math.atan2(Math.sin(giro), Math.cos(giro));
    const bruto = (mov + Math.abs(Math.log(c.dist / ant.dist)) + Math.abs(giro) * 0.8 + Math.abs(c.polar - ant.polar)) / dt;
    const alvo = Math.min(1, Math.sqrt(bruto / 1.2));
    camSom.vel += (alvo - camSom.vel) * (alvo > camSom.vel ? 0.25 : 0.05);
    camSom.giro = THREE.MathUtils.radToDeg(giro) / dt;
  }
  ant = { ...c, t: agora };
  Object.assign(camSom, { dist: c.dist, polar: c.polar, az: c.az });
  MARC.atualiza(U.uSel.value);
  VIDA.atualizar(agora); VIDA_CANTAO?.atualizar(agora);
  U.uApagao.value += (apagaAlvo - U.uApagao.value) * 0.06;
  if (CH?.luzNoite) { CH.luzNoite.value = U.uNoite.value * (1 - U.uApagao.value); // luz das ruas (chao.js)
    // a máscara só é montada na primeira vez que escurece: quem visita de dia não paga os ~13 MP de canvas
    if (CH.luzNoite.value > 0.01 && CH.montarLuzRuas) { const f = CH.montarLuzRuas; CH.montarLuzRuas = null; setTimeout(() => { try { f(); } catch (e) { console.warn('luz das ruas', e); } }, 0); } } // apaga em ~1 s, como o comando às 4h em ponto
  FAS?.atualizar(agora, camera, U.uNoite.value, U.uApagao.value);
  atualizarNuvens(agora, ceu);
  atualizarNeve(agora, ceu, cena, camera, leve);
  ceu.atualizar(agora);
  NUVENS_ALTO.atualizar(camera, U.uNoite.value, cena.fog.color);
  ROT?.atualizar(agora, RUA.on || document.body.classList.contains('touring') || !!window.jogo?.ativo?.() || q.get('rotulos') === '0');
  if (sol.castShadow) { // a sombra do modo leve acompanha a câmera, em passos de 8 m (sem tremer a cada quadro)
    // e cresce com a distância (2026-11-22): o quadrado fixo de 1,2 km ficava inteiro na tela vista do alto, um retângulo
    // escuro andando sobre a cidade. Em degraus de 25%, para não refazer a projeção a cada quadro
    { const d = camera.position.distanceTo(controls.target), lado = Math.min(8000, Math.max(600, 600 * 1.25 ** Math.ceil(Math.log(Math.max(1, d * 1.1) / 600) / Math.log(1.25))));
      const sc = sol.shadow.camera; if (sc.right !== lado) { sc.left = sc.bottom = -lado; sc.right = sc.top = lado; sc.far = 6000 + 2 * lado; sc.updateProjectionMatrix(); renderer.shadowMap.needsUpdate = true; } }
    const tx = Math.round(controls.target.x / 8) * 8, tz = Math.round(controls.target.z / 8) * 8;
    if (tx !== sol.target.position.x || tz !== sol.target.position.z) {
      const d = sol.position.clone().sub(sol.target.position);
      sol.target.position.set(tx, 0, tz); sol.target.updateMatrixWorld(); sol.position.copy(sol.target.position).add(d);
    }
  }
  AGUA.atualizar(agora);
  // sombras (2026-11-20): com a câmera parada, o mapa de sombras é redesenhado em quadro sim, quadro não (o sol anda devagar;
  // só bondes e gente mudam): ~4 ms a menos por quadro no modo completo. Câmera andando: todo quadro
  { const m = camera.matrixWorld.elements; let mudou = false;
    for (let i = 0; i < 16; i++) if (Math.abs(m[i] - camAnt[i]) > 1e-4) { mudou = true; camAnt[i] = m[i]; }
    // perto de um bonde andando (a < 150 m do alvo, câmera a < 300 m) a sombra dele pularia 0,5 m a cada dois quadros: todo quadro
    // (2026-12-09, o Living Utrecht) de longe (> 700 m, onde gente e carros já somem, zoomLOD) nada que faça sombra se
    // mexe de um quadro para o outro: com a câmera parada a sombra só é refeita quando o sol anda ~0,1° ou a cidade muda
    // (carga de blocos e quadrados, que já pedem needsUpdate)
    const e = ceu.estado(), solMudou = Math.abs(e.altitude - solAnt[0]) + Math.abs(e.azimute - solAnt[1]) > 0.002;
    if (solMudou || mudou) { solAnt[0] = e.altitude; solAnt[1] = e.azimute; }
    // os bondes seguem visíveis (e com sombra) até ~2,6 km: até lá a sombra é refeita a cada 5 quadros, para não ficar parada
    // na rua com o bonde já longe; perto (< 700 m, gente e carros), quadro sim, quadro não
    const n = ++nQuadro, perto = camSom.dist < 700, medio = camSom.dist < 2600;
    renderer.shadowMap.needsUpdate = renderer.shadowMap.needsUpdate || mudou || solMudou || (perto && (n & 1) === 0) || (medio && n % 5 === 0) || (camSom.dist < 300 && VIDA.bondePerto() < 150); }
  ceu.render();
}
const camAnt = new Float32Array(16), solAnt = [0, 0]; let nQuadro = 0;
renderer.shadowMap.autoUpdate = false;
// entorno (entorno.js): o chão em volta e o Reno da fronteira alemã à francesa; a cidade não termina mais numa borda
const ENTORNO = q.get('entorno') === '0' ? null : await criarEntorno({ cena, pais: mascaraPais(FRONTEIRA) }).catch(() => null);
if (ENTORNO) orto.mascaraAgua(ENTORNO.agua.geometry.attributes.position.array); // rios da foto do cantão sem neve nem estação
// a água de fora entra na malha do Reno do recorte (agua.js, estender): o mesmo shader, reflexo e cor dos dois lados da
// borda; a malha fosca do entorno sai de cena (2026-12-06: a emenda era um degrau de cor bem visível)
if (ENTORNO && AGUA.estender(ENTORNO.agua.geometry, ENTORNO.recorte, mascaraPais(FRONTEIRA))) cena.remove(ENTORNO.agua);
const FUNDO = criarFundo({ cena, dados: FRONTEIRA }); // chão escuro fora do quadrado, preto fora da Suíça
let diaCeu = ceu.estado().dia; ceu.aoMudar((e) => { diaCeu = e.dia; });
tomEstacao(ceu.estado().data); ceu.aoMudar((e) => tomEstacao(e.data)); // a vegetação da foto aérea pela estação (ortofoto.js)
// torres da Roche (roche.js)
const ROCHE = q.get('roche') === '0' ? null : await criarRoche({ cena, U, recorte: (() => { const T = meta.terreno, L = (T.nvlado ?? 2048) * T.passo; return { x0: T.x0 + 0.3, x1: T.x0 + L - 0.3, z0: T.z0 + 0.3, z1: T.z0 + L - 0.3, y: 8 }; })() }); // buraco do tamanho do relevo fino (chao.py), não do relevo de 5 m
// neve (neve.js): em tudo o que já está na cena (prédios, marcos, árvores, detalhes), antes da gente e dos bondes; o chão à
// parte, com as ruas limpas (a máscara de ruas de chao.js tira a neve do asfalto e de parte das calçadas)
// (vestirNeve: o que chega depois, no cantão, se veste ao chegar: carregarQuadrado, carregarBloco, carregarCantao)
{
  NEVE.uNeveAgua.value = AGUA.nivel + 0.05;
  vestirNeve(CH.malha.material, { xz: 'vChaoP', tira: '(texture2D(uRuasA, (vChaoP - uRuasRet.xy) * uRuasRet.zw).r * 0.85 + texture2D(uRuasA, (vChaoP - uRuasRet.xy) * uRuasRet.zw).b * 0.45) * uRuasOn' });
  cena.traverse((o) => { if ((o.isMesh || o.isInstancedMesh) && o !== CH.malha && !o.userData.semNeve) for (const m of [o.material].flat()) vestirNeve(m); });
}
// gente e movimento (tarefa 19, docs/vida.js): bondes pelo horário do GTFS, pedestres, bicicletas, carros, gaivotas e nadadores
await previa(); carga?.etapa(0.96, t('gente e bondes…', 'people and trams…', 'Menschen und Trams…'));
const VIDA = await (await import('./vida.js')).criarVida({ THREE, cena, ceu, altura, ruas, camera, controls, nivelReno: AGUA.nivel + 0.05, nivelRio: AGUA.nivel, leve, cotaPonte: MARC.cotaPonte, ponte: MITTLERE, recorte: REC });
// cores das linhas de bonde: desligadas por padrão; ligadas, a legenda dos números aparece embaixo das chaves (?linhas=1)
{
  const cl = $('c-linhas'), leg = $('legenda-linhas');
  leg.innerHTML = VIDA.coresLinhas().map(([l, c]) => `<span style="--c:${c}">${l}</span>`).join('');
  const liga = (on) => { VIDA.linhasCores(on); cl.checked = on; leg.hidden = !on; };
  liga(q.get('linhas') === '1');
  cl.addEventListener('change', (e) => liga(e.target.checked));
}
// gente e bondes: sempre ligados (sem chave desde 2026-11-21); ?vida=0 ainda abre sem eles, para medir
// Fasnacht (fasnacht.js): Cliques pelas ruas do centro nos três dias reais, ou quando o tour chega em fevereiro
const MOD_FAS = await import('./fasnacht.js'), FAS = MOD_FAS.criarFasnacht({ cena, altura, ruas, ceu }), FAS_SEG = MOD_FAS.segundaFasnacht;
{ const ap = (e) => { apagaAlvo = MOD_FAS.ehMorgestraich(e.data, e.hora) ? 1 : 0; }; ap(ceu.estado()); ceu.aoMudar(ap); }
// rua do centro pelo Street View (centro.js): abrigos de bonde, motos, vagas pintadas, canteiros, lampiões do Reno, cais, Messe
const CENTRO = q.get('detalhes') !== '0' && q.get('centro') !== '0' ? await import('./centro.js').then((m) => m.criarCentro({ cena, altura, ceu, U, leve, cotaPonte: MARC.cotaPonte, estacionados: VIDA.estacionados, nivelReno: AGUA.nivel })).catch((e) => { console.warn('centro', e); return null; }) : null;
if (q.get('vida') === '0') VIDA.ligar(false);
// fora do G-buffer do GTAO: tudo o que entrou na cena desde os detalhes (postes, bancos, gente, bondes, Cliques, o Reno de
// fora), menos as torres da Roche, que fazem sombra de contato de verdade
for (const o of cena.children) if (!antesDetalhes.has(o) && o !== ROCHE?.malha) ceu.semAO.push(o);
relogio(ceu.estado()); ceu.aoMudar(relogio);
// barras do painel (barras.js): a cor do céu em cada hora do dia escolhido e a das copas ao longo do ano
criarBarras({ ceu });
if (q.get('noite')) definirNoite(true);
if (CAM && !(location.hash.length > 1)) {
  const a = typeof CAM.alvo === 'string' ? centro(CAM.alvo) : [...CAM.alvo];
  if (a[1] === null) a[1] = altura(a[0], a[2]);
  porCamera({ alvo: a, dist: CAM.dist, az: THREE.MathUtils.degToRad(CAM.az), polar: THREE.MathUtils.degToRad(CAM.polar) });
  controls.update();
}
// ---------- vista na URL (como em geoglifos-amazonia): a câmera no #x/y/z/distância/rumo/inclinação, e na query a data e a
// hora quando não estão ao vivo, a noite e o prédio da ficha (?predio=<EGID>); o endereço acompanha a navegação, então
// copiar o link compartilha exatamente esta vista. O tour e a vista de rua não escrevem (o tour volta à câmera de antes).
const VISTA = (() => {
  const g = THREE.MathUtils.radToDeg;
  if (location.hash.length > 1 && !CAM) controls.update(); // a câmera do # já foi posta no começo
  let ult = '';
  const escrever = () => {
    if (document.body.classList.contains('touring') || RUA.on || window.jogo?.ativo?.()) return;
    const c = lerCamera(), e = ceu.estado(), u = new URLSearchParams(location.search);
    const hash = `#${c.alvo.map((v) => v.toFixed(1)).join('/')}/${c.dist.toFixed(1)}/${g(c.az).toFixed(1)}/${g(c.polar).toFixed(1)}`;
    u.delete('cam');
    if (ceu.aoVivo) { u.delete('data'); u.delete('hora'); } else { u.set('data', e.data); u.set('hora', String(+e.hora.toFixed(2))); }
    if (noiteAlvo) u.set('noite', '1'); else u.delete('noite');
    const sel = U.uSel.value >= 0 && !$('ficha').hidden ? P[U.uSel.value]?.egid : null;
    if (sel) u.set('predio', sel); else u.delete('predio');
    const url = location.pathname + (u.size ? `?${u}` : '') + hash;
    if (url !== ult) { ult = url; history.replaceState(history.state, '', url); }
  };
  setInterval(escrever, 700); // pega qualquer movimento (arrastar, rolar, botões, voos), sem depender de eventos de cada um
  // ?predio=<EGID>: abre a ficha (a câmera é a do #, de quem compartilhou)
  const eg = +q.get('predio');
  if (eg) { const i = P.findIndex((p) => p.egid === eg); if (i >= 0) abrirFicha(i); }
  return { escrever };
})();
// shaders compilados antes de tirar a tela de abertura, em paralelo quando o navegador tem KHR_parallel_shader_compile: sem
// isso o primeiro quadro compilava tudo de uma vez e a cidade aparecia congelada (1,3 s num M4; vários no celular)
carga?.etapa(0.98, t('preparando a luz e as cores…', 'preparing light and colour…', 'Licht und Farben…'));
ceu.ligarSombras?.();
// foto aérea comprimida: a detecção de formatos espera a GPU, melhor aqui, junto com a compilação dos shaders
const prepKTX2 = orto.querKTX2() ? orto.prepararKTX2().catch(() => {}) : null;
await renderer.compileAsync(cena, camera).catch(() => {});
await prepKTX2;
renderer.shadowMap.needsUpdate = true; try { ceu.render(); } catch (e) { console.warn('primeiro quadro', e); } // um quadro ainda atrás da abertura: compila o que sobra (sombras, G-buffer do GTAO, composer)
requestAnimationFrame(quadro);
orto.carrega(); // tiles chegam depois da abertura
if (FACH_FILA.length) montarFachadasRestantes(); // fachadas dos blocos de longe, em fatias ociosas
carga?.etapa(1, '');
$('carregando').classList.add('fora');
iniciarGiro();
window.previa?.fechar(); // a cidade completa entra no lugar da prévia
if (q.get('cantao') !== '0') setTimeout(() => carregarCantao().catch((e) => console.warn('cantão', e)), 1500); // Riehen e Bettingen, depois da abertura

// ---------- estatística para o tour (contada dos dados) ----------
// o swissBUILDINGS3D parte um prédio em vários sólidos (o Museum der Kulturen são 8): a contagem é por prédio (EGID)
const estat = { total: new Set(P.map((p, i) => p.egid ?? `s${i}`)).size, solidos: P.length };

// centro e topo de um prédio pelo nome (para o tour mirar em marcos sem coordenadas fixas)
function centro(nome) {
  const ids = new Set(P.map((p, i) => (p.nome === nome ? i : -1)).filter((i) => i >= 0));
  let sx = 0, sz = 0, n = 0, topo = 0;
  for (let v = 0; v < nVert; v++) if (ids.has(ids16[v])) {
    sx += posicoes[v * 3]; sz += posicoes[v * 3 + 2]; topo = Math.max(topo, posicoes[v * 3 + 1]); n++;
  }
  return n ? [sx / n, topo * 0.5, sz / n] : [0, 10, 0];
}

window.cidade = {
  THREE, FACH, MARC, U, camera, renderer, arvores, centro, controls, lerCamera, porCamera, definirNoite, fecharFicha, abrirFicha,
  noite: () => ceu.estado().noite > 0.5, estat, VISTA_PFALZ, altura, ceu, cena, sairRua, rua: () => RUA.on, fasnacht: () => FAS, fasnachtSegunda: (a) => FAS_SEG(a),
  // para o modo jogo (jogo.js): plantas dos prédios, pontes e o Reno
  posicoes, nTris: meta.n_tris, ruas, cotaPonta, cotaPonte: MARC.cotaPonte, nivelReno: AGUA.nivel, corrente: AGUA.corrente, locais: LOCAIS, caixasSemMalha, relevo: R, ponte: MITTLERE,
  // e no cantão: relevo do recorte, origem LV95 dos ladrilhos, caixas e malhas dos blocos, quadrados de relevo fino, fronteira
  dentro: CH.dentro, origem: meta.origem_lv95, caixasDoBloco: caixasDoBlocoK, lotes: () => lotes, quadrados, fronteira: FRONTEIRA, alturaCantao: null,
  luzesBici,
};
criarRotulos({ camera, controls, altura, centro }).then((r) => { ROT = r; }).catch((e) => console.warn('rótulos', e));
await import('./tour.js');
await import('./jogo.js');
