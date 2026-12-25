// Luz e céu de Basel: sol real (fórmulas do SunCalc) para a data e a hora locais, céu físico (Preetham, o
// `Sky` do three.js), névoa tirada do mesmo céu, tone mapping AgX com exposição que se ajusta devagar,
// sombras em cascata (CSM), oclusão de ambiente (GTAO) e bloom só de noite. Modo leve: sem CSM, GTAO e bloom.
// A luz ambiente, os reflexos e a curva de tom vêm de luz-ceu.js (2026-12-25), iguais nos dois modos.
// Desde 2026-12-09 (a imagem do Living Utrecht): AgX no lugar do ACES (menos saturado, cara de maquete), AO mais forte,
// bruma em camada (bruma.js) e, no fim, um passe de cor e nitidez (CAS) que leva a imagem da resolução interna à da tela.
//
// API para outros módulos (árvores, Reno…): `import { ceu } from './ceu.js'` (ou `window.ceu`):
//   ceu.estado()                  → { data, hora, altitude, azimute, dir, noite, dia, luz:{cor,intensidade}, nascer, poente }
//   ceu.definirHora(h, {animar})  → hora local de Basel, 0–24 (decimal); animar = desliza até lá
//   ceu.definirData('AAAA-MM-DD') → data (só mês e dia mudam o sol de forma visível)
//   ceu.noite(true|false)         → vai para a noite (22h30) ou volta à hora de antes
//   ceu.aoMudar(fn)               → fn(estado) a cada mudança de hora/data (também durante o deslize); devolve quem desliga
//   evento `ceu:mudou` na window  → mesmo estado em `e.detail`
//   ceu.solEm(data, hora)         → estado puro (sem mexer na cena), para sombras de árvores, reflexo do Reno etc.
//   ceu.leve                      → true se o modo leve está ligado
// Direção `dir` e `azimute`: `dir` aponta DO chão PARA o sol, no sistema da cena (x = leste, y = cima, z = −norte);
// `azimute` em radianos a partir do norte, no sentido horário (π/2 = leste); `altitude` em radianos acima do horizonte.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { NUV, GLSL_NUVEM } from './nuvens.js';
import { LC, criarSonda, nevoaNoTom } from './luz-ceu.js';

const LAT = 47.557, LNG = 7.59; // Basel
const rad = Math.PI / 180;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---------- sol (SunCalc, domínio público) ----------
function posicaoSol(ms) {
  const d = ms / 86400000 - 0.5 + 2440588 - 2451545;
  const M = rad * (357.5291 + 0.98560028 * d);
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad * 102.9372 + Math.PI, e = rad * 23.4397;
  const dec = Math.asin(Math.sin(L) * Math.sin(e));
  const ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
  const H = rad * (280.16 + 360.9856235 * d) - rad * -LNG - ra, phi = rad * LAT;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) + Math.PI; // do norte, horário
  return { altitude: alt, azimute: az };
}
// horário de verão da Europa: do último domingo de março ao último de outubro (01:00 UTC)
function deslocamentoBasel(a, m, d) {
  const ultDom = (mes) => { const u = new Date(Date.UTC(a, mes + 1, 0)); return u.getUTCDate() - u.getUTCDay(); };
  const t = Date.UTC(a, m - 1, d, 12);
  return t >= Date.UTC(a, 2, ultDom(2), 1) && t < Date.UTC(a, 9, ultDom(9), 1) ? 2 : 1;
}
function paraMs(data, hora) {
  const [a, m, d] = data.split('-').map(Number);
  return Date.UTC(a, m - 1, d) + (hora - deslocamentoBasel(a, m, d)) * 3600000;
}
// agora no fuso de Basel (Europe/Zurich), qualquer que seja o fuso de quem vê
function agoraEmBasel() {
  const f = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { data: `${f.year}-${f.month}-${f.day}`, hora: +f.hour + +f.minute / 60 + +f.second / 3600 };
}
const hhmm = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;

// ---------- céu Preetham em JS (o mesmo cálculo do shader do Sky, para a névoa) ----------
const PARAM = { turbidez: 4, rayleigh: 2, mie: 0.005, g: 0.8, azul: 0.85 };
// o céu ao longo do ano em Basel (47,5° N), por mês (2026-12-04). O aerossol dos Alpes e do Mittelland tem o ciclo das
// latitudes médias, máximo em julho e mínimo em dezembro (AERONET de Davos e Innsbruck, 2007–2023), e entra aqui como
// turbidez e coeficiente de Mie. Mesmo com mais aerossol, o céu de verão é o mais azul: ao meio-dia o sol está a 66° e a
// luz cruza pouca atmosfera, enquanto o sol de inverno (19°) clareia o céu inteiro. A turbidez 4 fixa de antes deixava o
// céu leitoso o ano todo; nos dias limpos ela fica entre 2 e 3. "azul": o reforço de azul no alto, maior no verão
const CEU_MES = { // jan … dez: [turbidez, mie, azul]
  turb: [2.3, 2.3, 2.5, 2.6, 2.7, 2.8, 3.0, 3.0, 2.7, 2.5, 2.4, 2.3],
  mie: [0.0032, 0.0033, 0.0036, 0.004, 0.0043, 0.0046, 0.005, 0.0049, 0.0044, 0.0039, 0.0035, 0.0032],
  azul: [0.72, 0.74, 0.8, 0.86, 0.92, 0.98, 1.0, 0.98, 0.9, 0.82, 0.75, 0.72],
};
function ceuDoMes(data) { // interpola entre os meios dos meses
  const [, m, d] = data.split('-').map(Number), f = m - 1 + (d - 15) / 30.5, i = Math.floor(f), k = f - i, a = (i + 12) % 12, b = (i + 13) % 12;
  PARAM.turbidez = CEU_MES.turb[a] * (1 - k) + CEU_MES.turb[b] * k;
  PARAM.mie = CEU_MES.mie[a] * (1 - k) + CEU_MES.mie[b] * k;
  PARAM.azul = CEU_MES.azul[a] * (1 - k) + CEU_MES.azul[b] * k;
}
function corDoCeu(dir, sol, noite) {
  const TR = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5];
  const MC = [1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14];
  const ci = clamp(sol.y, -1, 1);
  const sunE = 1000 * Math.max(0, 1 - Math.exp(-((1.6110731556870734 - Math.acos(ci)) / 1.5)));
  const fade = 1 - clamp(1 - Math.exp((sol.y * 400000) / 450000));
  const rc = PARAM.rayleigh - (1 - fade);
  const cm = 0.2 * PARAM.turbidez * 10e-18 * 0.434 * PARAM.mie;
  const z = Math.acos(Math.max(0, dir.y));
  const inv = 1 / (Math.cos(z) + 0.15 * Math.pow(93.885 - (z * 180) / Math.PI, -1.253));
  const cosT = dir.dot(sol), rPh = 0.05968310365946075 * (1 + Math.pow(cosT * 0.5 + 0.5, 2));
  const g2 = PARAM.g * PARAM.g, mPh = 0.07957747154594767 * ((1 - g2) / Math.pow(1 - 2 * PARAM.g * cosT + g2, 1.5));
  const mix = clamp(Math.pow(1 - sol.y, 5));
  const nf = [0, 0, 0];
  return TR.map((tr, i) => {
    const bR = tr * rc, bM = cm * MC[i];
    const fex = Math.exp(-(bR * 8400 * inv + bM * 1250 * inv));
    const base = sunE * ((bR * rPh + bM * mPh) / (bR + bM));
    const lin = Math.pow(base * (1 - fex), 1.5) * (1 + (Math.pow(base * fex, 0.5) - 1) * mix);
    const tex = (lin + 0.1 * fex) * 0.04 + [0, 0.0003, 0.00075][i];
    return Math.pow(tex, 1 / (1.2 + 1.2 * fade)) * (CEU_K + (1 - CEU_K) * noite) + noite * (NOITE_H[i] + (NOITE_Z[i] - NOITE_H[i]) * clamp(dir.y * 1.5)) + nf[i];
  });
}
// a exposição de dia subiu (paredes e ruas ao sol no claro certo): o céu, que tinha brilho próprio, desce na mesma proporção
const CEU_K = 0.6, EXPO = +(new URLSearchParams(location.search).get('expo') ?? 1.12);
const NOITE_H = [0.012, 0.017, 0.04], NOITE_Z = [0.003, 0.005, 0.018]; // horizonte e zênite da noite (linear)

// ---------- estado do sol ----------
const S = { data: '2026-06-21', hora: 15, alvo: 15, ant: null, deslize: null, aposNoite: 15, ouvintes: new Set(), cache: null, cacheChave: '', nascerPoente: null, nascerChave: '' };
function solEm(data, hora) {
  const p = posicaoSol(paraMs(data, hora));
  const ca = Math.cos(p.altitude);
  const dir = new THREE.Vector3(Math.sin(p.azimute) * ca, Math.sin(p.altitude), -Math.cos(p.azimute) * ca);
  const alt = p.altitude / rad;
  const noite = 1 - smooth(-10, 3, alt), dia = smooth(-2, 12, alt);
  const cor = new THREE.Color().setRGB(1, 0.5, 0.2).lerp(new THREE.Color().setRGB(1, 0.93, 0.82), smooth(0, 28, alt));
  return { data, hora, altitude: p.altitude, azimute: p.azimute, altitudeGraus: alt, dir, noite, dia, luz: { cor, intensidade: 3.6 * dia } };
}
function nascerPoente(data) {
  if (S.nascerChave === data) return S.nascerPoente;
  let nasc = null, poe = null, ant = solEm(data, 0).altitude;
  for (let h = 0.1; h <= 24; h += 0.1) {
    const a = solEm(data, h).altitude;
    if (ant < 0 && a >= 0) nasc = h; if (ant >= 0 && a < 0) poe = h;
    ant = a;
  }
  S.nascerChave = data; S.nascerPoente = { nascer: nasc, poente: poe };
  return S.nascerPoente;
}
function estado() {
  const k = `${S.data}|${S.hora.toFixed(4)}`;
  if (S.cacheChave !== k) { S.cache = { ...solEm(S.data, S.hora), ...nascerPoente(S.data) }; S.cacheChave = k; }
  return S.cache;
}
function emitir() {
  const e = estado();
  S.ouvintes.forEach((f) => f(e));
  dispatchEvent(new CustomEvent('ceu:mudou', { detail: e }));
}
const ceu = {
  leve: false,
  estado, solEm, nascerPoente,
  aoVivo: false, // segue o relógio real de Basel até alguém mudar hora, data ou noite
  definirHora(h, { animar = false, vivo = false } = {}) {
    if (!vivo) ceu.aoVivo = false;
    h = ((h % 24) + 24) % 24;
    if (animar) { S.deslize = { de: S.hora, para: h, t0: null }; return; }
    S.deslize = null; S.hora = S.alvo = h; emitir();
  },
  definirData(d, { vivo = false } = {}) { if (/^\d{4}-\d{2}-\d{2}$/.test(d)) { if (!vivo) ceu.aoVivo = false; S.data = d; emitir(); } },
  noite(on) {
    const e = estado();
    if (on) { if (e.noite < 0.5) { S.aposNoite = S.hora; ceu.definirHora(22.5, { animar: true }); } }
    else if (e.noite >= 0.5) ceu.definirHora(S.aposNoite, { animar: true });
  },
  aoMudar(f) { S.ouvintes.add(f); return () => S.ouvintes.delete(f); },
};
window.ceu = ceu;

// ---------- passe final: cor de maquete e nitidez (2026-12-09) ----------
// Vem depois do OutputPass (a imagem já em sRGB, na resolução interna) e desenha na tela: amostra com filtro linear e aplica o
// CAS (contrast-adaptive sharpening, da AMD), que devolve a nitidez da ampliação sem halo; depois a cor: um pouco menos de
// saturação, sombras levemente quentes, um S suave e uma vinheta discreta, como a imagem do Living Utrecht.
const GRADE = { sat: 1.0, nitidez: 0.5, vinheta: 0.1 };
function criarPasseFinal(ShaderPass) {
  const p = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1 / 1024, 1 / 768) }, uSat: { value: GRADE.sat }, uNit: { value: GRADE.nitidez }, uVin: { value: GRADE.vinheta }, uNoite: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uTexel; uniform float uSat, uNit, uVin, uNoite; varying vec2 vUv;
    vec3 px(vec2 o) { return texture2D(tDiffuse, vUv + o * uTexel).rgb; }
    void main() {
      vec3 a = px(vec2(0, -1)), b = px(vec2(-1, 0)), c = px(vec2(0)), d = px(vec2(1, 0)), e = px(vec2(0, 1));
      // CAS: o peso negativo dos vizinhos cai onde o contraste local já é alto (nada de halo nas bordas dos telhados)
      vec3 mn = min(min(min(a, b), min(d, e)), c), mx = max(max(max(a, b), max(d, e)), c);
      vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0));
      vec3 w = -amp * mix(0.125, 0.2, uNit);
      vec3 col = clamp((c + (a + b + d + e) * w) / (1.0 + 4.0 * w), 0.0, 1.0);
      // cor
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.12); // S leve: o contraste e a cor já vêm da curva de tom (luz-ceu.js)
      vec2 q = vUv - 0.5; col *= 1.0 - uVin * smoothstep(0.25, 0.85, dot(q, q) * 2.2);
      gl_FragColor = vec4(col, 1.0);
    }`,
  });
  p.material.toneMapped = false;
  return p;
}

// ---------- cena: céu, luzes, sombras e pós-processamento ----------
ceu.semAO = [];
export async function iniciarCeu({ cena, renderer, camera, hemi, sol, U, patchNormal, leve = false, pixelMax = 1.5 }) {
  ceu.leve = leve;
  const q = new URLSearchParams(location.search);
  // sem ?hora/?data/?noite: abre na hora e na data reais de Basel e acompanha o relógio (a cada 20 s)
  const agora = agoraEmBasel();
  S.data = q.get('data') || agora.data;
  S.hora = S.alvo = q.get('hora') != null ? +q.get('hora') : q.get('noite') ? 22.5 : agora.hora;
  if (q.get('noite')) S.aposNoite = 15;
  ceu.aoVivo = !q.get('hora') && !q.get('data') && !q.get('noite');
  setInterval(() => {
    if (!ceu.aoVivo || S.deslize) return;
    const a = agoraEmBasel();
    if (a.data !== S.data) ceu.definirData(a.data, { vivo: true });
    ceu.definirHora(a.hora, { vivo: true });
  }, 20000);
  const fundo = cena.background;
  // a mesma curva nos dois modos (luz-ceu.js); no leve ela roda dentro de cada material, sem passe a mais
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = 1;

  // céu: cena à parte, desenhada antes (a cúpula do Sky fica sempre no fundo)
  const cenaCeu = new THREE.Scene();
  const sky = new Sky();
  sky.scale.setScalar(450000);
  const su = sky.material.uniforms;
  su.turbidity.value = PARAM.turbidez; su.rayleigh.value = PARAM.rayleigh; su.mieCoefficient.value = PARAM.mie; su.mieDirectionalG.value = PARAM.g;
  su.uCeuK = { value: CEU_K }; su.uNevoa = { value: new THREE.Color() }; su.uNoite = { value: 0 }; su.uAzul = { value: PARAM.azul };
  Object.assign(su, NUV); // a mesma camada de nuvens que faz sombra no chão (nuvens.js)
  su.cloudCoverage && (su.cloudCoverage.value = 0); // as nuvens do Sky do three (0.18x): as nossas vêm do tempo real
  sky.material.onBeforeCompile = (s) => {
    // o fim do shader do Sky mudou no three (retColor com gama virou texColor linear) e o replace abaixo não achava mais a
    // linha: o céu ficou branco, sem as nuvens, o azul do alto, o disco do sol e a noite (corrigido em 2026-12-25)
    const FIM = 'gl_FragColor = vec4( texColor, 1.0 );';
    if (!s.fragmentShader.includes(FIM)) console.warn('ceu.js: o shader do Sky mudou, o céu fica sem nuvens nem noite');
    s.fragmentShader = s.fragmentShader.replace(FIM, 'vec3 retColor = pow( texColor, vec3( 1.0 / ( 1.2 + 1.2 * vSunfade ) ) );\n gl_FragColor = vec4( retColor, 1.0 );')
      .replace('varying float vSunE;', 'varying float vSunE; varying float vSunfade;');
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', `uniform float uNoite, uAzul, uCeuK; uniform vec3 uNevoa;\n${GLSL_NUVEM}\nvoid main() {`)
      // abaixo do horizonte (fora do recorte, vista de cima) o Preetham dava um cinza-claro chapado (#e8e8ea): escurece
    // para uma bruma de terra distante, verde-acinzentada, que deixa a borda da cidade legível
    .replace('gl_FragColor = vec4( retColor, 1.0 );', `retColor = mix(retColor, retColor * vec3(0.3, 0.34, 0.32), smoothstep(0.0, -0.35, direction.y));
    // nuvens: o raio de visão encontra a camada a 1,5 km; densa = base cinza, rala = branca iluminada pelo sol,
    // somem perto do horizonte (a camada fica longe demais) e escurecem à noite
    // degradê próprio: o Preetham com a bruma de Basel saía quase branco até o zênite; azul mais fundo no alto
    float zen = smoothstep(0.02, 0.65, direction.y) * (1.0 - uNoite);
    retColor *= mix(vec3(1.0), vec3(0.50, 0.66, 0.98), zen * uAzul);
    if (direction.y > 0.0) {
      // três camadas com as coberturas de agora (Open-Meteo: baixa, média, alta), de trás para a frente
      float lumC = dot(retColor, vec3(0.299, 0.587, 0.114));
      float solV = pow(max(dot(direction, vSunDirection), 0.0), 8.0);
      vec3 brilho = vec3(1.0, 0.85, 0.65) * solV * lumC, noiteK = vec3(1.0 - 0.85 * uNoite);
      vec2 dH = direction.xz / max(direction.y, 0.02);
      float a = camadaAlta(cameraPosition.xz + dH * max(9000.0 - cameraPosition.y, 0.0)) * smoothstep(0.03, 0.25, direction.y) * step(cameraPosition.y, 8800.0);
      retColor = mix(retColor, (vec3(lumC * 1.6 + 0.2) + brilho * 1.4) * noiteK, a * 0.75);       // cirros: finos e brancos
      float m = camadaMedia(cameraPosition.xz + dH * max(3500.0 - cameraPosition.y, 0.0)) * smoothstep(0.02, 0.2, direction.y) * (1.0 - smoothstep(3000.0, 3400.0, cameraPosition.y));
      retColor = mix(retColor, (vec3(lumC * 1.75 + 0.14) * mix(vec3(1.0), vec3(0.8, 0.82, 0.86), m) + brilho) * noiteK, m * 0.85);
      // acima de uma camada, ela não está mais no céu: quem a desenha é a placa de nuvens (nuvens.js), vista de cima
      float d = camadaBaixa(cameraPosition.xz + dH * max(1200.0 - cameraPosition.y, 0.0)) * smoothstep(0.02, 0.16, direction.y) * (1.0 - smoothstep(900.0, 1150.0, cameraPosition.y));
      vec3 corN = vec3(lumC * 1.9 + 0.12) * mix(vec3(1.0), vec3(0.62, 0.65, 0.7), smoothstep(0.3, 1.0, d) * (0.5 + 0.5 * uNuvBaixa)) + brilho;
      corN *= 1.0 - 0.5 * mapaNuv(cameraPosition.xz + dH * max(1200.0 - cameraPosition.y, 0.0)).a; // onde o radar vê chuva: nuvem de chuva, cinza-chumbo
      retColor = mix(retColor, corN * noiteK, d * 0.94);
      // o disco do sol onde ele está (e.dir): ~1,1° (o dobro do real, para se ver na tela) e um halo, atrás das nuvens; o
      // disco do Preetham (0,5°) sumia no tone mapping e na bruma
      float cs = dot(direction, vSunDirection), vis = (1.0 - d * 0.94) * (1.0 - m * 0.8) * (1.0 - a * 0.4);
      float disco = smoothstep(0.99989, 0.99994, cs), halo = pow(max(cs, 0.0), 900.0) * 0.9 + pow(max(cs, 0.0), 60.0) * 0.12;
      float baixo = smoothstep(0.0, 0.12, vSunDirection.y); // perto do horizonte, vermelho e mais fraco
      vec3 corSol = mix(vec3(1.0, 0.45, 0.2), vec3(1.0, 0.95, 0.85), baixo);
      retColor += corSol * (disco * mix(3.0, 12.0, baixo) + halo) * vis * (1.0 - uNoite) * smoothstep(-0.02, 0.01, vSunDirection.y);
    }
    retColor += uNoite * mix(vec3(${NOITE_H.join(',')}), vec3(${NOITE_Z.join(',')}), clamp(direction.y * 1.5, 0.0, 1.0));
    retColor *= mix(uCeuK, 1.0, uNoite);
    // o céu encosta na névoa (que é a cor em que a cidade de longe some): sem isto o horizonte era uma linha reta de dois tons
    retColor = mix(uNevoa, retColor, smoothstep(-0.005, 0.11, direction.y));
    gl_FragColor = vec4( retColor, 1.0 );`);
  };
  cenaCeu.add(sky);

  let dataCeu = '';
  const vRoda = new THREE.Vector3(), dirLuz = new THREE.Vector3(), lua = new THREE.Vector3(-0.35, 0.8, 0.45).normalize(), luaCor = new THREE.Color(0x8fa6e6);
  hemi.visible = false; // a luz do céu é a sonda (luz-ceu.js)
  if (leve) nevoaNoTom(cena.fog, renderer); // no leve o tom roda no material e a névoa entra depois dele
  const SONDA = criarSonda(cena), vZen = new THREE.Vector3(0, 1, 0);
  let luzes = [sol], csm = null, composer = null, gtao = null, bloom = null, passeFinal = null, expo = 1, fundoOculto = false, csmPronto = false;

  if (leve) {
    sol.shadow.mapSize.set(2048, 2048);
  } else {
    const [{ CSM }, { EffectComposer }, { RenderPass }, { GTAOPass }, { UnrealBloomPass }, { OutputPass }, { ShaderPass }] = await Promise.all([
      import('three/addons/csm/CSM.js'), import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'),
      import('three/addons/postprocessing/GTAOPass.js'), import('three/addons/postprocessing/UnrealBloomPass.js'), import('three/addons/postprocessing/OutputPass.js'),
      import('three/addons/postprocessing/ShaderPass.js'),
    ]);
    sol.castShadow = false; sol.visible = false;
    csm = new CSM({ camera, parent: cena, cascades: 3, maxFar: 1800, mode: 'practical', shadowMapSize: 2048, shadowBias: -0.0004,
      lightDirection: new THREE.Vector3(-0.5, -1, -0.3).normalize(), lightIntensity: 3, lightNear: 1, lightFar: 12000, lightMargin: 1500 }); // far e margem folgados: com o sol baixo e a câmera alta,
    // prédios fora da caixa da luz eram cortados e a cascata de longe mostrava a borda quadrada da sombra
    csm.fade = true;
    luzes = csm.lights;
    luzes.forEach((l, i) => { l.shadow.normalBias = 0.25 + i * 0.4; });
    const w = innerWidth, h = innerHeight, pr = Math.min(renderer.getPixelRatio(), pixelMax);
    const alvoRT = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, alvoRT);
    composer.setPixelRatio(pr);
    const passeCeu = new RenderPass(cenaCeu, camera);
    const passeCena = new RenderPass(cena, camera);
    passeCena.clear = false; passeCena.clearDepth = true;
    gtao = new GTAOPass(cena, camera, w, h);
    // mais forte (2026-12-09): becos, pátios e o pé das paredes escuros, cada quarteirão se destaca (o Living Utrecht)
    gtao.updateGtaoMaterial({ radius: 7, distanceExponent: 1.4, thickness: 6, scale: 1.45, samples: 8, distanceFallOff: 1, screenSpaceRadius: false });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 8 }); // 6 amostras ou 1 anel: < 1 ms a menos girando (ruído), não compensa
    gtao.blendIntensity = 1;
    // o G-buffer do GTAO desenhava a cena inteira de novo, gente, detalhes e confete inclusive (milhões de triângulos que
    // quase não fazem sombra de contato): os objetos em ceu.semAO ficam fora desse passe
    { const orig = gtao._renderOverride.bind(gtao), esc = [];
      gtao._renderOverride = (...a) => { esc.length = 0; for (const o of ceu.semAO) if (o.visible) { o.visible = false; esc.push(o); } orig(...a); for (const o of esc) o.visible = true; }; }
    // AO guardado (2026-11-20): o que fica no G-buffer não se mexe (prédios, chão, árvores e marcos, desenhados com o
    // material de normais, sem vento nem ondas), então com a câmera parada o AO do quadro anterior serve: só o blend roda.
    // Refaz quando a câmera ou a projeção mudam, quando o tamanho muda e, por garantia (estações, botões), a cada 30 quadros
    { const render = gtao.render.bind(gtao), ant = new Float64Array(34); let idade = 0;
      gtao.render = (r, w, ler, ...x) => {
        const m = camera.matrixWorld.elements, p = camera.projectionMatrix.elements;
        let refaz = ++idade >= 30 || gtao.output !== GTAOPass.OUTPUT.Default || gtao.width !== ant[32] || gtao.height !== ant[33];
        for (let i = 0; i < 16; i++) { if (m[i] !== ant[i]) { refaz = true; ant[i] = m[i]; } if (p[i] !== ant[16 + i]) { refaz = true; ant[16 + i] = p[i]; } }
        ant[32] = gtao.width; ant[33] = gtao.height;
        if (refaz) { idade = 0; return render(r, w, ler, ...x); }
        const saida = gtao.renderToScreen ? null : w;
        gtao.copyMaterial.uniforms.tDiffuse.value = ler.texture; gtao.copyMaterial.blending = THREE.NoBlending;
        gtao._renderPass(r, gtao.copyMaterial, saida);
        gtao.blendMaterial.uniforms.intensity.value = gtao.blendIntensity; gtao.blendMaterial.uniforms.tDiffuse.value = gtao.pdRenderTarget.texture;
        gtao._renderPass(r, gtao.blendMaterial, saida);
      }; }
    // ?perfil=ao (script/perfil.mjs): custo do passe, esperando a GPU antes e depois (só para medir: trava a fila)
    if (q.get('perfil') === 'ao') {
      // gl.finish() não espera no Chromium (swiftshader): ler 1 pixel da tela força a fila inteira a terminar
      const gl = renderer.getContext(), P = (window.perfilAO = { gbuf: [], total: [] }), px = new Uint8Array(4);
      const espera = () => { const fb = gl.getParameter(gl.FRAMEBUFFER_BINDING); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); };
      const ro = gtao._renderOverride, rd = gtao.render;
      gtao._renderOverride = (...a) => { espera(); const t = performance.now(); ro(...a); espera(); P.gbuf.push(performance.now() - t); };
      gtao.render = (...a) => { espera(); const t = performance.now(); rd(...a); espera(); P.total.push(performance.now() - t); };
    }
    if (q.get('dbg') === 'ao') gtao.output = GTAOPass.OUTPUT.AO; if (q.get('dbg') === 'normal') gtao.output = GTAOPass.OUTPUT.Normal;
    // o G-buffer do GTAO também precisa da máquina do tempo (prédios que sobem), senão o AO erra com o ano < 2026
    gtao.normalMaterial.flatShading = true; // os prédios não têm atributo normal (o material deles usa flatShading)
    if (patchNormal) { gtao.normalMaterial.onBeforeCompile = patchNormal; gtao.normalMaterial.customProgramCacheKey = () => 'gtao-ano'; }
    bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0, 0.55, 0.9);
    composer.addPass(passeCeu); composer.addPass(passeCena); if (q.get('dbg') !== 'nogtao') composer.addPass(gtao); composer.addPass(bloom); composer.addPass(new OutputPass());
    passeFinal = criarPasseFinal(ShaderPass); if (q.get('dbg') !== 'semfinal') composer.addPass(passeFinal);
    ceu.gtaoPasse = gtao; // depuração e medição
    ceu.aoMeia = () => { const sz = composer.renderTarget1; gtao.setSize(Math.round(sz.width / 2), Math.round(sz.height / 2)); passeFinal.uniforms.uTexel.value.set(1 / sz.width, 1 / sz.height); };
    ceu.aoMeia();
    csm.update();
  }

  // todo material da cena recebe a sombra em cascata; encadeia o onBeforeCompile que já existia (a máquina do tempo)
  const vistos = new WeakSet();
  function comCSM(m) {
    if (vistos.has(m) || !m.isMeshLambertMaterial && !m.isMeshPhongMaterial && !m.isMeshStandardMaterial) return;
    vistos.add(m);
    const antes = m.onBeforeCompile, chave = m.customProgramCacheKey();
    csm.setupMaterial(m);
    const dele = m.onBeforeCompile;
    m.onBeforeCompile = function (s, r) { antes.call(this, s, r); dele.call(this, s, r); };
    m.customProgramCacheKey = () => `csm|${chave || ''}`;
    m.addEventListener('dispose', () => csm.shaders.delete(m)); // quadrados e blocos do cantão vão e vêm
    m.needsUpdate = true;
  }
  function ligarCSM() {
    csmPronto = true;
    if (!csm || q.get('dbg') === 'nocsm') return;
    cena.traverse((o) => { for (const m of [].concat(o.material || [])) comCSM(m); });
  }
  // o que entra depois da abertura (o cantão: quadrados de relevo fino, chão grosso, prédios, árvores, ruas e mobiliário)
  // também: sem a cascata, o material somava as três luzes do CSM e quase não pegava sombra, e o cantão saía claro e sem
  // sombra ao lado do recorte (2026-12-06). Uma varredura por segundo
  let tCSM = 0;
  function ligarNovos(agora) {
    if (!csm || !csmPronto || q.get('dbg') === 'nocsm' || agora - tCSM < 1000) return;
    tCSM = agora;
    cena.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) comCSM(m); });
  }

  const vFrente = new THREE.Vector3(), corN = new THREE.Color();
  let tAnt = null, ultimoEmit = '';
  function atualizar(agora) {
    const dt = tAnt == null ? 0.016 : Math.min(0.1, (agora - tAnt) / 1000); tAnt = agora;
    // deslize suave da hora (3 s, com ease)
    if (S.deslize) {
      const d = S.deslize; if (d.t0 == null) d.t0 = agora;
      const k = clamp((agora - d.t0) / 3000), e = k * k * (3 - 2 * k);
      S.hora = d.de + (d.para - d.de) * e; if (k >= 1) { S.hora = d.para; S.deslize = null; }
      emitir();
    }
    const e = estado(), n = e.noite;
    const chave = `${e.data}|${e.hora.toFixed(3)}`;
    if (chave !== ultimoEmit) { ultimoEmit = chave; atualizarUI(e); }
    U.uNoite.value = n;
    document.body.classList.toggle('noite', n > 0.5);

    // luz: sol de dia, lua azulada de noite (a troca acontece com as duas quase apagadas)
    // céu fechado (2026-12-15): na chuva o sol quase some e a luz vira a difusa do céu, sem sombra dura; com nuvem baixa
    // cobrindo quase tudo (o Hochnebel do inverno), o sol também perde força
    const chv = window.chuva?.agora?.() ?? 0, baixa = window.nuvens?.uNuvBaixa?.value ?? 0;
    const encoberto = Math.min(1, 0.8 * chv + 0.45 * Math.max(0, (baixa - 0.65) / 0.35));
    const lunar = e.altitude < 0, intens = (lunar ? 0.55 * smooth(-3, -12, e.altitudeGraus) : e.luz.intensidade) * (1 - encoberto);
    dirLuz.copy(lunar ? lua : e.dir);
    if (!lunar && dirLuz.y < 0.07) { dirLuz.y = 0.07; dirLuz.normalize(); } // sol rasante: não deixa a sombra esticar ao infinito
    const cor = lunar ? luaCor : e.luz.cor;
    if (csm) {
      // alcance das sombras pela altura da câmera: vista do alto, a borda onde a sombra acabava (1,8 km) ficava na tela e
      // andava junto com o mapa; agora vai até 5 km, refazendo as cascatas só quando muda mais de 15%
      const alcance = Math.min(5000, Math.max(1800, camera.position.y * 3 + 1200));
      if (Math.abs(alcance - csm.maxFar) / csm.maxFar > 0.15) { csm.maxFar = alcance; csm.updateFrustums(); }
      csm.lightDirection.copy(dirLuz).negate(); luzes.forEach((l) => { l.color.copy(cor); l.intensity = intens; }); csm.update();
    }
    else { sol.position.copy(sol.target.position).addScaledVector(dirLuz, 3000); sol.color.copy(cor); sol.intensity = intens; }
    // céu e névoa
    if (e.data !== dataCeu) { dataCeu = e.data; ceuDoMes(e.data); su.turbidity.value = PARAM.turbidez; su.mieCoefficient.value = PARAM.mie; su.uAzul.value = PARAM.azul; }
    su.sunPosition.value.copy(e.dir).multiplyScalar(400000);
    su.uNoite.value = n;
    camera.getWorldDirection(vFrente); vFrente.y = 0; if (vFrente.lengthSq() < 1e-4) vFrente.set(0, 0, -1);
    vFrente.normalize(); vFrente.y = 0.03; vFrente.normalize();
    // a névoa toma a cor do céu à frente, metade dela da média das quatro direções: olhando para o sol, o brilho em volta
    // dele virava uma névoa branca que lavava a cidade inteira (2026-12-04); e um pouco mais escura que o céu, para os
    // telhados de longe não sumirem
    let [fr, fg, fb] = corDoCeu(vFrente, e.dir, n);
    { let r = 0, g = 0, b = 0;
      for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { vRoda.set(x, 0.03, z).normalize(); const c = corDoCeu(vRoda, e.dir, n); r += c[0] / 4; g += c[1] / 4; b += c[2] / 4; }
      fr = (fr + r) * 0.5 * 0.9; fg = (fg + g) * 0.5 * 0.92; fb = (fb + b) * 0.5 * 0.95; }
    cena.fog.color.setRGB(fr, fg, fb, THREE.LinearSRGBColorSpace);
    // névoa que acompanha a câmera (como na sim do tocador): de 900–2600 m fixos, a câmera alta (500–900 m) via a
    // cidade do outro lado do recorte já leitosa; o começo e o fim crescem com a distância da câmera ao centro
    const dc = camera.position.length();
    // (2026-12-04) mais longe e mais rala: olhando para o horizonte, sobretudo contra o sol, a cidade a 1–2 km sumia num
    // branco leitoso que não parecia real
    cena.fog.near = Math.max(1500, 600 + 1.0 * dc); cena.fog.far = cena.fog.near + 3200 + 1.5 * dc;
    if (fundo) fundo.copy(cena.fog.color);
    su.uNevoa.value.copy(cena.fog.color);
    // ambiente e reflexos (luz-ceu.js); ceu.relampago: clarão da trovoada (cidade.js)
    SONDA.atualizar({ corCeu: (d) => corDoCeu(d, e.dir, n), sol: { dir: dirLuz, cor, intens }, ceuK: (0.25 + 1.2 * e.dia - 0.13 * n) * (1 + 0.5 * encoberto), encoberto, noite: n, extra: ceu.relampago ?? 0 });
    { const z = corDoCeu(vZen, e.dir, n), nub = Math.min(1, encoberto + 0.35 * baixa), l = (z[0] + z[1] + z[2]) / 3 + 0.12 * e.dia, k = 1 - PARAM.azul * (1 - n);
      LC.uCeuZen.value.setRGB(z[0] * (k + (1 - k) * 0.5), z[1] * (k + (1 - k) * 0.66), z[2]).lerp(corN.setRGB(l, l, l * 1.04), nub * 0.7);
      LC.uCeuHor.value.copy(cena.fog.color).multiplyScalar(1.1); LC.uSolD.value.copy(dirLuz); LC.uSolC.value.copy(cor).multiplyScalar(intens); }

    // exposição: mais aberta com o sol baixo e de noite, devagar (constante de ~1,2 s)
    const alvoExpo = EXPO + 0.25 * smooth(25, 0, e.altitudeGraus) + ((leve ? 0.85 : 1.17) - EXPO) * n; // leve: sem o AO e o passe final, a noite saía clara // sol baixo: abria demais e estourava o céu e a névoa
    expo += (alvoExpo - expo) * (1 - Math.exp(-dt / 1.2));
    renderer.toneMappingExposure = expo;
    if (bloom) { bloom.strength = 0.75 * n; bloom.enabled = n > 0.03; }
    if (passeFinal) passeFinal.uniforms.uNoite.value = n;
    if (gtao) { gtao.blendIntensity = 1 - 0.3 * n; gtao.enabled = camera.position.y < 1600; } // de muito alto a sombra de contato não se vê: poupa o passe inteiro (~8 ms)
  }

  // controles na página (hora, data, modo leve)
  const hr = document.getElementById('c-hora'), dt = document.getElementById('c-data'), dtx = document.getElementById('data-txt'), tx = document.getElementById('hora-txt'), info = document.getElementById('sol-info'), lv = document.getElementById('c-leve');
  function atualizarUI(e) {
    if (hr && document.activeElement !== hr) hr.value = e.hora;
    const cn = document.getElementById('c-noite'); if (cn) cn.checked = e.noite > 0.5;
    if (tx) tx.textContent = hhmm(e.hora);
    // data: só dia e mês num slider (dia 0–364 de um ano comum; o ano fica o que já era, e 29/2 cai em 1/3)
    const [, m, d] = e.data.split('-').map(Number), doy = Math.round((Date.UTC(2025, m - 1, d) - Date.UTC(2025, 0, 1)) / 86400000);
    if (dt && document.activeElement !== dt) dt.value = doy;
    if (dtx) dtx.textContent = fmtDia(m, d);
    if (info) info.textContent = `${Math.round(e.altitudeGraus)}° · ${e.nascer ? hhmm(e.nascer) : '—'} → ${e.poente ? hhmm(e.poente) : '—'}`;
  }
  hr?.addEventListener('input', () => ceu.definirHora(+hr.value));
  // "agora": volta à data e à hora reais de Basel e ao relógio ao vivo (só aparece quando alguém mexeu)
  document.getElementById('c-agora')?.addEventListener('click', () => { const a = agoraEmBasel(); ceu.definirData(a.data, { vivo: true }); ceu.definirHora(a.hora, { vivo: true, animar: true }); ceu.aoVivo = true; emitir(); });
  const fmtDia = (m, d) => new Intl.DateTimeFormat(document.documentElement.lang || 'pt', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(Date.UTC(2025, m - 1, d)).replace('.', '');
  let pedido = 0; // arrastar o slider recalcula sol, árvores e roupas: no máximo uma vez por quadro
  dt?.addEventListener('input', () => {
    const x = new Date(Date.UTC(2025, 0, 1 + +dt.value)), mm = String(x.getUTCMonth() + 1).padStart(2, '0'), dd = String(x.getUTCDate()).padStart(2, '0');
    if (dtx) dtx.textContent = fmtDia(x.getUTCMonth() + 1, x.getUTCDate());
    cancelAnimationFrame(pedido); pedido = requestAnimationFrame(() => ceu.definirData(`${S.data.slice(0, 4)}-${mm}-${dd}`));
  });
  if (lv) {
    lv.checked = leve;
    lv.addEventListener('change', () => { const p = new URLSearchParams(location.search); p.set('leve', lv.checked ? '1' : '0'); location.search = p.toString(); });
  }

  ceu.atualizar = atualizar;
  ceu.alcanceMudou = () => { if (csm) csm.updateFrustums(); };
  ceu.ligarSombras = () => { if (!csmPronto) ligarCSM(); }; // antes do compileAsync da abertura (cidade.js)
  ceu.redimensionar = (w, h) => {
    // resolução interna (2026-12-09): a tela fica sempre na densidade dela; só o composer desenha menos pixels, e o passe
    // final (CAS) amplia e devolve a nitidez. cidade.js (adaptarResolucao) baixa e sobe ceu.resInterna
    if (composer) { composer.setPixelRatio(Math.min(ceu.resInterna ?? renderer.getPixelRatio(), pixelMax)); composer.setSize(w, h); ceu.aoMeia(); csm.updateFrustums(); }
  };
  ceu.render = () => {
    if (!csmPronto) ligarCSM(); else ligarNovos(performance.now());
    cena.background = null; // o céu é desenhado à parte
    // try/finally: um erro no meio (shader que não compila) deixava o fundo nulo para sempre e o laço caía a cada quadro
    try {
      if (composer) composer.render();
      else { renderer.autoClear = false; renderer.clear(); renderer.render(cenaCeu, camera); renderer.clearDepth(); renderer.render(cena, camera); renderer.autoClear = true; }
    } finally { cena.background = fundo; }
  };
  ceu.pronto = true;
  atualizarUI(estado());
  return ceu;
}
export { ceu, posicaoSol, corDoCeu };
