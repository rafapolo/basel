// Luz dos postes com direção (2026-12-15, aprendido do hsl-3d de Helsinque): antes a rua de noite era um brilho chapado
// pela classe da via (chao.js) e um disco aditivo sob cada poste (detalhes.js); nada recebia luz com direção, e gente,
// carros e paredes ficavam pretos embaixo do poste. Agora cada material que chama injetarLuzPostes ganha difusa (N·L) e
// reflexo especular das lâmpadas mais próximas: o asfalto brilha em faixas rumo à câmera e a pessoa sob o poste fica
// clara de um lado.
//
// O hsl-3d guarda a luz numa textura (grade de 2 m); aqui o chão já usa os 16 samplers (chao.js), então vai só por
// uniform: a CPU escolhe as NL lâmpadas mais perto da câmera (até 100 m) e o shader soma as que estão a menos de R m do
// ponto. A luz some entre 59 e 96 m da câmera; dali em diante continuam o brilho por classe do chão e as poças de disco.
//
// Uso: iniciarLuzPostes({ camera, lampadas: [[x, y, z], …], leve }) uma vez (detalhes.js), atualizarLuzPostes(ligada) a cada
// quadro; no onBeforeCompile de um material: injetarLuzPostes(shader, { brilho }).

const NL = 48, R = 24; // raio de 24 m: as praças (Marktplatz) têm poucos postes, e com 18 m quem passava no meio ficava preto
export const LUZ = {
  uLamp: { value: new Float32Array(NL * 4) },
  uLampN: { value: 0 },
  uLampNoite: { value: 0 },
  uLampEsp: { value: 1 },
  // faróis (2026-12-15): os NF veículos mais perto da câmera; pose (x, z, ux, uz) e (meio comprimento, altura do farol, y do chão, 0)
  uFarolP: { value: new Float32Array(4 * 4) },
  uFarolD: { value: new Float32Array(4 * 4) },
  uFarolN: { value: 0 },
};
const NF = 4;
// veiculos: lista [[x, y, z, ux, uz, meioComprimento, alturaDoFarol], …] do quadro (vida.js); escolhe os NF mais perto
export function atualizarFarois(veiculos) {
  const n = LUZ.uFarolN;
  if (!cam || LUZ.uLampNoite.value < 0.01 || LUZ.uLampEsp.value === 0) { n.value = 0; return; }
  const c = cam.position, d = veiculos.map((v) => (v[0] - c.x) ** 2 + (v[2] - c.z) ** 2);
  const ord = veiculos.map((_, i) => i).filter((i) => d[i] < 75 * 75).sort((a, b) => d[a] - d[b]).slice(0, NF);
  const P = LUZ.uFarolP.value, D = LUZ.uFarolD.value;
  ord.forEach((i, j) => { const v = veiculos[i]; P.set([v[0], v[2], v[3], v[4]], j * 4); D.set([v[5], v[6], v[1], 0], j * 4); });
  n.value = ord.length;
}
let cam = null, todas = new Float32Array(0), nMax = NL, ultimo = -1e9;
const px = { x: 1e9, y: 1e9, z: 1e9 };
const dist = new Float32Array(4096), ordem = new Int32Array(4096);

export function iniciarLuzPostes({ camera, lampadas, leve = false }) {
  cam = camera;
  nMax = leve ? 16 : NL;
  LUZ.uLampEsp.value = leve ? 0 : 1;
  todas = new Float32Array(lampadas.length * 3);
  lampadas.forEach((l, i) => todas.set(l, i * 3));
  ultimo = -1e9;
}

// ligada: 0..1 (o mesmo dos postes acesos em detalhes.js: noite e Morgestraich)
export function atualizarLuzPostes(ligada, agora = performance.now()) {
  LUZ.uLampNoite.value = ligada;
  if (!cam || ligada < 0.01) return;
  const c = cam.position, mov = (c.x - px.x) ** 2 + (c.y - px.y) ** 2 + (c.z - px.z) ** 2;
  if (mov < 16 && agora - ultimo < 500) return; // muda quando a câmera anda 4 m, ou a cada meio segundo
  px.x = c.x; px.y = c.y; px.z = c.z; ultimo = agora;
  const n = todas.length / 3, lim = 100 * 100;
  let k = 0;
  for (let i = 0; i < n && k < dist.length; i++) {
    const dx = todas[i * 3] - c.x, dz = todas[i * 3 + 2] - c.z, d = dx * dx + dz * dz;
    if (d < lim) { dist[k] = d; ordem[k++] = i; }
  }
  const pos = Array.from({ length: k }, (_, j) => j).sort((a, b) => dist[a] - dist[b]);
  const A = LUZ.uLamp.value, m = Math.min(nMax, k);
  for (let j = 0; j < m; j++) { const i = ordem[pos[j]]; A[j * 4] = todas[i * 3]; A[j * 4 + 1] = todas[i * 3 + 1]; A[j * 4 + 2] = todas[i * 3 + 2]; A[j * 4 + 3] = 1; }
  LUZ.uLampN.value = m;
}

const GLSL_FUNC = `
#define LAMP_NL ${NL}
// LUZ_K (2026-12-15): força geral de postes e faróis; em 1.0 a rua estourava de noite
#define LUZ_K 0.55
uniform vec4 uLamp[LAMP_NL]; uniform int uLampN; uniform float uLampNoite; uniform float uLampEsp;
uniform vec4 uFarolP[4], uFarolD[4]; uniform int uFarolN;
// faróis: um foco em cone à frente de cada veículo (branco frio, até ~22 m, mais largo longe) e a lanterna vermelha curta
// atrás. difusa em rgb, especular (reflexo no asfalto, que se estica rumo à câmera em ângulo rasante) em a
vec4 farois(vec3 p, vec3 n, vec3 v, float pot) {
  vec4 r = vec4(0.0);
  vec3 rv = reflect(-v, n);
  for (int i = 0; i < 4; i++) {
    if (i >= uFarolN) break;
    vec4 P = uFarolP[i], D = uFarolD[i];
    vec2 u = P.zw, q = p.xz - P.xy;
    float ao = dot(q, u), lado = dot(q, vec2(-u.y, u.x));
    if (abs(lado) > 9.0 || ao < -D.x - 7.0 || ao > D.x + 24.0) continue;
    // frente
    vec3 f = vec3(P.x + u.x * D.x, D.z + D.y, P.y + u.y * D.x), df = p - f;
    float d2 = dot(df, df), dl = sqrt(d2);
    vec3 l = -df / max(dl, 1e-3);
    float cone = smoothstep(0.72, 0.93, dot(normalize(vec3(u.x, -0.12, u.y)), -l)) * (1.0 - smoothstep(16.0, 24.0, dl));
    float at = cone / (1.0 + d2 / 40.0) * 1.6;
    r.rgb += vec3(0.95, 0.97, 1.05) * at * max(dot(n, l), 0.0);
    r.a += at * pow(max(dot(rv, l), 0.0), pot);
    // trás: vermelho, curto
    vec3 b = vec3(P.x - u.x * D.x, D.z + 0.9, P.y - u.y * D.x), db = p - b;
    float b2 = dot(db, db);
    float tras = step(dot(db.xz, u), 0.0) * (1.0 - smoothstep(2.0, 7.0, sqrt(b2))) / (1.0 + b2 / 3.0) * 0.35;
    r.rgb += vec3(1.0, 0.06, 0.03) * tras * max(dot(n, -db / max(sqrt(b2), 1e-3)), 0.0);
  }
  return r * uLampNoite * LUZ_K;
}
varying vec3 vLpW;
// x: difusa, y: especular (expoente pot), z: luz sem direção (para quem não tem normal útil)
vec3 luzPostes(vec3 p, vec3 n, vec3 v, float pot) {
  vec3 r = vec3(0.0);
  if (uLampNoite < 0.01) return r;
  float fade = 1.0 - smoothstep(59.0, 96.0, distance(p.xz, cameraPosition.xz));
  if (fade <= 0.0) return r;
  vec3 rv = reflect(-v, n);
  // limite pelo uniform (WebGL2): com limite constante o compilador desenrolava o laço 48 vezes em cada variante do
  // shader dos prédios e do chão, e a abertura passava de 20 s para minutos
  int nL = min(uLampN, LAMP_NL);
  for (int i = 0; i < nL; i++) {
    vec4 L = uLamp[i];
    vec3 d = L.xyz - p;
    float d2 = dot(d, d);
    if (d2 > ${(R * R).toFixed(1)}) continue;
    float q = 1.0 - d2 / ${(R * R).toFixed(1)};
    float at = q * q / (1.0 + d2 / 60.0) * L.w;
    vec3 l = d * inversesqrt(max(d2, 1e-4));
    r.x += at * max(dot(n, l), 0.0);
    r.y += at * pow(max(dot(rv, l), 0.0), pot);
    r.z += at;
  }
  return r * fade * uLampNoite * LUZ_K;
}`;

// cor do sódio/LED quente dos postes da cidade velha (as cabeças em detalhes.js: #f3e6c0 acesas em laranja)
const COR = 'vec3(1.0, 0.68, 0.38)';

// brilho: multiplica a força (gente e carros um pouco mais, para ler de longe); especular: 0 desliga o reflexo
export function injetarLuzPostes(s, { brilho = 1, especular = 1 } = {}) {
  Object.assign(s.uniforms, LUZ);
  if (s.vertexShader.includes('varying vec3 vLpW;')) return; // já injetado (cadeias de onBeforeCompile)
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vLpW;')
    .replace('#include <project_vertex>', `{
#ifdef USE_INSTANCING
  vLpW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vLpW = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif
}
#include <project_vertex>`);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>\n${GLSL_FUNC}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  if (uLampNoite > 0.01) {
    vec3 nLp = inverseTransformDirection(normal, viewMatrix), vLp = normalize(cameraPosition - vLpW);
#ifdef STANDARD
    float lisoLp = 1.0 - roughnessFactor;
#else
    float lisoLp = 0.0; // Lambert (paredes, telhados): sem reflexo, o relevo da telha cintilava em grão
#endif
    vec3 lp = luzPostes(vLpW, nLp, vLp, mix(10.0, 90.0, lisoLp * lisoLp));
    float kLp = ${brilho.toFixed(3)} * 2.0;
    reflectedLight.directDiffuse += diffuseColor.rgb * ${COR} * (lp.x * 0.85 + lp.z * 0.15) * kLp;
    reflectedLight.directSpecular += ${COR} * lp.y * kLp * uLampEsp * ${especular.toFixed(3)} * (0.08 + 1.6 * lisoLp * lisoLp) * step(0.001, lisoLp);
    if (uFarolN > 0) {
      vec4 fa = farois(vLpW, nLp, vLp, mix(8.0, 70.0, lisoLp * lisoLp));
      reflectedLight.directDiffuse += diffuseColor.rgb * fa.rgb * 2.2;
      reflectedLight.directSpecular += vec3(0.95, 0.97, 1.05) * fa.a * (0.1 + 1.5 * lisoLp * lisoLp) * step(0.001, lisoLp) * 2.2;
    }
  }`);
}
