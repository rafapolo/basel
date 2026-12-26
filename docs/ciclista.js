// A e-bike e quem a pedala (2026-12-26), para jogo.js: um modelo só para as duas câmeras, a de trás e a de primeira pessoa.
// Eram cilindros soltos, e na primeira pessoa não se via nada: a câmera corta tudo a menos de 1 m (camera.near), e o guidão
// fica a 0,8 m dos olhos. Aqui:
//  - o corpo é feito de malhas "loft" (seções superelípticas costuradas) com dobras de tecido, mãos de luva com os dedos
//    fechados na manopla e dois no freio; pernas e braços têm joelho e cotovelo (dois ossos)
//  - o guidão vira com a curva, com a roda da frente, e as mãos vão junto; os pés ficam no pedal, que segue na horizontal
//  - PRI (uniforme): na primeira pessoa a profundidade da bici é espremida na frente de tudo, com um corte próprio de 10 cm;
//    mexer em camera.near tiraria a precisão de profundidade da cidade inteira
//  - o visor mostra a velocidade de verdade
// As partes paradas são fundidas por material: ~25 malhas no total.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), TAU = Math.PI * 2, X = V(1, 0, 0), Y = V(0, 1, 0);
export const PRI = { value: 0 };

// ---------- materiais ----------
function comPri(m) {
  const antes = m.onBeforeCompile, chave = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (s, r) => {
    antes?.call(m, s, r); s.uniforms.uPri = PRI;
    // w é a distância à câmera: z/w vai de −1 (a 10 cm) a −0,9 (longe), sempre na frente da cidade, com a ordem entre as peças
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uPri;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nif (uPri > 0.5) gl_Position.z = -0.9 * gl_Position.w - 0.01;');
    // a lanterna de trás é uma luz sem sombra: atravessava o corpo e pintava as mãos de vermelho
    s.fragmentShader = s.fragmentShader.replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n#define getPointLightInfo(a, b, c) getPointLightInfo(a, b, c); directLight.color *= 0.04');
  };
  m.customProgramCacheKey = () => `${chave ? chave() : ''}|ciclista`;
  return m;
}
// relevo de tecido: trama fina com fiapos (o mesmo desenho serve ao casaco e à calça)
function texTrama() {
  const n = 128, cv = document.createElement('canvas'); cv.width = cv.height = n;
  const g = cv.getContext('2d'), im = g.createImageData(n, n); let s = 7;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    s = (s * 16807) % 2147483647;
    const diag = ((x + y) >> 1) & 3, v = 120 + (diag < 2 ? 34 : -20) + (s % 50) - 25, k = (y * n + x) * 4;
    im.data[k] = im.data[k + 1] = im.data[k + 2] = v; im.data[k + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 9); t.anisotropy = 4; return t;
}

// ---------- geometria ----------
// loft: costura seções fechadas. Cada uma: { c: centro, u, v: eixos unitários, a, b: meias-medidas, n: expoente (2 = elipse,
// 4 = quase caixa) }; as pontas fecham com um leque. dobra(i, ang) soma um deslocamento em m (pregas do tecido)
function loft(secoes, lados = 14, { dobra = null, fecha = true } = {}) {
  const pos = [], uv = [], idx = [], N = secoes.length; let comp = 0;
  for (let i = 0; i < N; i++) {
    const { c, u, v, a, b, n = 2 } = secoes[i]; if (i) comp += c.distanceTo(secoes[i - 1].c);
    for (let k = 0; k <= lados; k++) {
      const t = (k % lados) / lados * TAU, ct = Math.cos(t), st = Math.sin(t), d = dobra ? dobra(i / (N - 1), t) : 0;
      const x = Math.sign(ct) * Math.abs(ct) ** (2 / n) * (a + d), y = Math.sign(st) * Math.abs(st) ** (2 / n) * (b + d);
      pos.push(c.x + u.x * x + v.x * y, c.y + u.y * x + v.y * y, c.z + u.z * x + v.z * y); uv.push(k / lados, comp * 2.2);
    }
  }
  const L = lados + 1;
  for (let i = 0; i < N - 1; i++) for (let k = 0; k < lados; k++) { const p = i * L + k; idx.push(p, p + 1, p + L, p + 1, p + L + 1, p + L); }
  if (fecha) for (const [i, inv] of [[0, 1], [N - 1, 0]]) {
    const m = pos.length / 3, c = secoes[i].c; pos.push(c.x, c.y, c.z); uv.push(0.5, 0);
    for (let k = 0; k < lados; k++) { const p = i * L + k; if (inv) idx.push(m, p + 1, p); else idx.push(m, p, p + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  // a face da frente tem de olhar para fora: confere pelo volume com sinal e vira se preciso
  let vol = 0; const A = V(), B = V(), C = V(), p = g.attributes.position;
  for (let i = 0; i < idx.length; i += 3) { A.fromBufferAttribute(p, idx[i]); B.fromBufferAttribute(p, idx[i + 1]); C.fromBufferAttribute(p, idx[i + 2]); vol += A.dot(B.cross(C)); }
  if (vol < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); }
  g.computeVertexNormals();
  // a costura (k = 0 e k = lados) tem a mesma posição: iguala as normais, senão aparece um risco ao longo do membro
  const nn = g.attributes.normal;
  for (let i = 0; i < N; i++) { const a = i * L, b = a + lados; A.fromBufferAttribute(nn, a).add(B.fromBufferAttribute(nn, b)).normalize(); nn.setXYZ(a, A.x, A.y, A.z); nn.setXYZ(b, A.x, A.y, A.z); }
  return g;
}
// tubo de raio variável por pontos (curva suave); eixoU fixa a orientação das seções
function cordao(pontos, raios, { passos = 4, lados = 8, u = X, achata = 1 } = {}) {
  const cur = new THREE.CatmullRomCurve3(pontos.map((p) => (p.isVector3 ? p : V(...p))), false, 'centripetal'), n = (pontos.length - 1) * passos, s = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, f = t * (raios.length - 1), j = Math.min(raios.length - 2, Math.floor(f)), r = raios.length === 1 ? raios[0] : raios[j] + (raios[j + 1] - raios[j]) * (f - j);
    const T = cur.getTangent(t), uu = u.clone().addScaledVector(T, -u.dot(T)); if (uu.lengthSq() < 1e-4) uu.copy(Y).addScaledVector(T, -T.y); uu.normalize();
    s.push({ c: cur.getPoint(t), u: uu, v: T.clone().cross(uu).normalize(), a: r, b: r * achata });
  }
  return loft(s, lados);
}
const reta = (a, b, r, lados = 10) => { const A = V(...a), B = V(...b), L = A.distanceTo(B); return new THREE.CylinderGeometry(r, r, L, lados).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, B.clone().sub(A).normalize())).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); };
const bola = (r, x, y, z, sx = 1, sy = 1, sz = 1, d = 12) => new THREE.SphereGeometry(r, d, Math.ceil(d * 0.7)).scale(sx, sy, sz).translate(x, y, z);
const caixa = (w, h, d, x, y, z, canto = 0.008) => { // caixa de quinas boleadas: loft de seções quase quadradas
  const s = [], u = X, v = V(0, 1, 0), q = Math.min(canto, d / 2.01);
  for (const [t, k] of [[-d / 2, q], [-d / 2 + q * 0.3, q * 0.3], [-d / 2 + q, 0], [d / 2 - q, 0], [d / 2 - q * 0.3, q * 0.3], [d / 2, q]]) s.push({ c: V(x, y, z + t), u, v, a: w / 2 - k, b: h / 2 - k, n: 7 });
  return loft(s, 24);
};
const junta = (gs) => mergeGeometries(gs.map((g) => { const h = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(h.attributes)) if (!['position', 'normal', 'uv'].includes(k)) h.deleteAttribute(k); return h; }));

// membro (osso) de comprimento 1 em +Y, com raios por altura e pregas de tecido; o comprimento real entra na escala Y
function osso(raios, { lados = 14, aneis = 22, pregas = 0, semente = 1, juntaEm = -1 } = {}) {
  const s = [];
  for (let i = 0; i <= aneis; i++) { const t = i / aneis, f = t * (raios.length - 1), j = Math.min(raios.length - 2, Math.floor(f)), r = raios[j] + (raios[j + 1] - raios[j]) * THREE.MathUtils.smoothstep(f - j, 0, 1); s.push({ c: V(0, t, 0), u: X, v: V(0, 0, 1), a: r, b: r }); }
  // pregas oblíquas, mais fundas perto da junta (cotovelo, joelho)
  const dobra = pregas ? (t, a) => { const k = juntaEm < 0 ? 0.4 : Math.exp(-((t - juntaEm) ** 2) / 0.05); return pregas * (0.3 + k) * (Math.sin(t * 34 + Math.sin(a + semente) * 2.2 + semente) * 0.6 + Math.sin(t * 19 - Math.cos(a * 2 + semente) * 1.7) * 0.4); } : null;
  const g = loft(s, lados, { dobra });
  return g;
}

// ---------- mão de luva fechada na manopla ----------
// eixo da manopla em X, no centro da origem; o antebraço chega por trás (−z) e um pouco por cima; s = +1 mão esquerda (x > 0)
const PUNHO = V(0, 0.046, -0.085); // onde a mão encontra o antebraço, no referencial da manopla
function mao(s) {
  const luva = [], pele = [], punho = [];
  // costas da mão: do punho aos nós dos dedos, arqueando por cima da manopla
  const sec = (x, y, z, a, b, inc, n = 2.6) => ({ c: V(x, y, z), u: X, v: V(0, Math.cos(inc), Math.sin(inc)), a, b, n });
  luva.push(loft([sec(0, 0.047, -0.094, 0.024, 0.017, 0.12, 2.1), sec(0, 0.047, -0.08, 0.028, 0.0195, 0.1, 2.2), sec(-s * 0.001, 0.046, -0.058, 0.034, 0.0195, 0.05), sec(-s * 0.002, 0.043, -0.034, 0.04, 0.019, 0),
    sec(-s * 0.001, 0.0395, -0.014, 0.0425, 0.0155, 0.12), sec(0, 0.036, -0.002, 0.0415, 0.0115, 0.4), sec(0, 0.031, 0.006, 0.038, 0.006, 0.7)], 20));
  // reforço das costas da luva, com a costura em volta
  punho.push(loft([sec(-s * 0.002, 0.0575, -0.06, 0.012, 0.0045, 0, 3), sec(-s * 0.002, 0.0572, -0.052, 0.021, 0.0062, 0, 3), sec(-s * 0.002, 0.0545, -0.034, 0.0255, 0.0072, 0.02, 3), sec(-s * 0.002, 0.0505, -0.02, 0.0235, 0.0052, 0.12, 3), sec(-s * 0.002, 0.049, -0.015, 0.016, 0.003, 0.15, 3)], 18));
  punho.push(loft([sec(0, 0.0472, -0.1, 0.0285, 0.0215, 0.12, 2.1), sec(0, 0.0472, -0.097, 0.031, 0.0235, 0.12, 2.1), sec(0, 0.047, -0.078, 0.0335, 0.0245, 0.1, 2.2), sec(0, 0.047, -0.075, 0.031, 0.022, 0.1, 2.2)], 18));
  punho.push(caixa(0.022, 0.004, 0.018, s * 0.006, 0.0725, -0.0875, 0.0015)); // o velcro
  // dedos: ang mede em volta da manopla, de cima (90°) para a frente e para baixo; indicador e médio repousam na manete
  const R = 0.0165, em = (x, g, r) => { const a = g * Math.PI / 180; return V(x, Math.sin(a) * r, Math.cos(a) * r); };
  const D = [[-0.0325, 0.0088, 1], [-0.0108, 0.0094, 1], [0.0112, 0.009, 0], [0.0318, 0.0078, 0]]; // x (do polegar para o mindinho), raio, no freio
  for (const [dx, r, freio] of D) {
    const x = -s * -dx, k = V(x * 0.95, 0.0385, -0.008);
    const p = freio ? [k, V(x, 0.0375, 0.02), V(x * 1.02, 0.025, 0.046), V(x * 1.02, 0.006, 0.0615), V(x, -0.012, 0.0585)]
      : [k, em(x, 50, R + r + 0.011), em(x, 22, R + r + 0.008), em(x, 0, R + r + 0.004), em(x, -45, R + r + 0.002), em(x, -88, R + r)];
    const c = new THREE.CatmullRomCurve3(p), corte = freio ? 0.44 : 0.5, amostra = (a, b, n) => Array.from({ length: n }, (_, i) => c.getPoint(a + (b - a) * i / (n - 1)));
    luva.push(cordao(amostra(0, corte, 5), [r * 1.18, r * 1.2, r * 1.12, r * 1.17], { passos: 2, lados: 10 }));
    punho.push(cordao(amostra(corte - 0.035, corte + 0.01, 3), [r * 1.24], { passos: 1, lados: 10 })); // a barra da luva sem dedos
    pele.push(cordao(amostra(corte - 0.03, 1, 7), [r, r * 1.02, r * 0.93, r * 0.97, r * 0.86, r * 0.5], { passos: 2, lados: 10 }));
    luva.push(bola(r * 1.25, x * 0.97, 0.0405, -0.004, 1, 0.75, 1.15, 12)); // o nó do dedo
  }
  // polegar: por dentro, por baixo da manopla, com a base cheia (tênar)
  const t = -s * 0.04;
  luva.push(cordao([V(-s * 0.02, 0.04, -0.058), V(-s * 0.036, 0.03, -0.036), V(t * 1.12, 0.014, -0.027)], [0.013, 0.0155, 0.0118], { passos: 4, lados: 10 }));
  pele.push(cordao([V(t * 1.1, 0.016, -0.028), V(t * 1.2, -0.004, -0.028), V(t * 1.16, -0.022, -0.015), V(t * 1.05, -0.028, 0.002)], [0.0104, 0.0106, 0.0096, 0.0055], { passos: 4, lados: 10 }));
  return { luva: junta(luva), pele: junta(pele), punho: junta(punho) };
}

// ---------- visor da e-bike: velocidade e bateria num canvas ----------
function visor() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 96; const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; let ant = -1;
  const desenha = (kmh) => {
    if (kmh === ant) return; ant = kmh;
    g.fillStyle = '#0b1114'; g.fillRect(0, 0, 128, 96); g.textBaseline = 'alphabetic';
    g.fillStyle = '#e9f3f1'; g.font = '700 54px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(String(kmh), 58, 60);
    g.font = '600 14px system-ui, sans-serif'; g.textAlign = 'right'; g.fillText('km/h', 122, 60);
    g.fillStyle = '#5fd08a'; for (let i = 0; i < 5; i++) { g.globalAlpha = i < 4 ? 1 : 0.25; g.fillRect(8 + i * 14, 76, 11, 10); } g.globalAlpha = 1;
    g.fillStyle = '#7d8c8b'; g.font = '600 12px system-ui, sans-serif'; g.fillText('SPORT', 122, 86); tex.needsUpdate = true;
  };
  desenha(0); return { tex, desenha };
}

export function criarCiclista({ luzesBici: LB }) {
  const g = new THREE.Group(), trama = texTrama();
  const M = (o) => comPri(new THREE.MeshStandardMaterial(o));
  const vermelho = M({ color: 0xb01218, roughness: 0.28, metalness: 0.35 }), preto = M({ color: 0x17181a, roughness: 0.62 }), borracha = M({ color: 0x1b1b1c, roughness: 0.92 });
  const cromo = M({ color: 0xb9bcbf, roughness: 0.27, metalness: 0.9 }), pele = M({ color: 0xc69c82, roughness: 0.62 });
  const roupa = M({ color: 0x33424e, roughness: 0.84, bumpMap: trama, bumpScale: 0.7 }), calca = M({ color: 0x34363c, roughness: 0.92, bumpMap: trama, bumpScale: 0.8 });
  const luva = M({ color: 0x24272b, roughness: 0.85, bumpMap: trama, bumpScale: 0.5 }), detalhe = M({ color: 0x565d63, roughness: 0.78, bumpMap: trama, bumpScale: 0.6 }), branco = M({ color: 0xeceae4, roughness: 0.42 });
  const poe = (pai, mat, gs) => { const m = new THREE.Mesh(junta(gs), mat); m.castShadow = true; m.receiveShadow = true; pai.add(m); return m; };

  // ---------- quadro, em z (frente = +z): rodas em z = ±0,52, raio 0,34 ----------
  const R0 = 0.34, eixoT = [0, R0, -0.52], pedal = [0, 0.3, -0.02], selim = [0, 0.95, -0.2], cabeca = [0, 0.93, 0.33], baixoC = [0, 0.76, 0.375];
  const PIVO = V(0, 0.93, 0.33), RAKE = -0.255; // eixo da direção, inclinado como o tubo da cabeça
  const roda = () => {
    const r = new THREE.Group();
    poe(r, borracha, [new THREE.TorusGeometry(R0 - 0.022, 0.024, 10, 48).rotateY(Math.PI / 2)]);
    const raios = []; for (let k = 0; k < 24; k++) { const a = k / 24 * TAU, l = k % 2 ? 1 : -1; raios.push(reta([l * 0.026, Math.cos(a + 0.35 * l) * 0.03, Math.sin(a + 0.35 * l) * 0.03], [0, Math.cos(a) * (R0 - 0.05), Math.sin(a) * (R0 - 0.05)], 0.0013, 3)); }
    poe(r, cromo, [new THREE.TorusGeometry(R0 - 0.052, 0.009, 6, 48).rotateY(Math.PI / 2), reta([-0.045, 0, 0], [0.045, 0, 0], 0.02), ...raios]);
    return r;
  };
  const rT = roda(); rT.position.set(...eixoT); g.add(rT);
  poe(rT, preto, [reta([-0.05, 0, 0], [0.05, 0, 0], 0.055, 20), new THREE.TorusGeometry(0.075, 0.004, 4, 28).rotateY(Math.PI / 2).translate(-0.05, 0, 0)]); // motor no cubo, disco
  const forca = (x) => [reta([x, R0, -0.52], [x * 0.55, 0.32, -0.06], 0.011), reta([x, R0, -0.52], [x * 0.4, 0.8, -0.165], 0.0095)];
  poe(g, vermelho, [...forca(0.062), ...forca(-0.062), reta(pedal, [0, 0.86, -0.178], 0.018, 14), reta([0, 0.835, -0.172], [0, 0.9, 0.325], 0.019, 14), reta(baixoC, cabeca, 0.026, 16),
    cordao([V(0, 0.31, -0.01), V(0, 0.42, 0.1), V(0, 0.77, 0.36)], [0.034, 0.036, 0.03], { passos: 5, lados: 14 })]);
  // bateria no tubo de baixo, para-lama de trás, bagageiro, canote
  const paralama = (a0, a1, r) => { const s = []; for (let i = 0; i <= 14; i++) { const a = a0 + (a1 - a0) * i / 14, n = V(0, Math.cos(a), Math.sin(a)); s.push({ c: n.clone().multiplyScalar(r), u: X, v: n, a: 0.028, b: 0.0035, n: 3 }); } return loft(s, 10); };
  poe(g, preto, [cordao([V(0, 0.47, 0.105), V(0, 0.7, 0.275)], [0.036], { passos: 3, lados: 12 }), paralama(-2.2, 0.5, R0 + 0.022).translate(...eixoT), reta([0, 0.31, -0.02], [0, 0.31, 0.03], 0.055, 18),
    reta([-0.06, 0.745, -0.24], [-0.06, 0.745, -0.7], 0.0065, 6), reta([0.06, 0.745, -0.24], [0.06, 0.745, -0.7], 0.0065, 6), ...[-0.3, -0.42, -0.54, -0.66].map((z) => reta([-0.06, 0.745, z], [0.06, 0.745, z], 0.005, 6)),
    reta([0.062, 0.745, -0.6], [0.062, R0, -0.52], 0.005, 6), reta([-0.062, 0.745, -0.6], [-0.062, R0, -0.52], 0.005, 6)]);
  poe(g, cromo, [reta([0, 0.84, -0.173], [0, 0.955, -0.2], 0.0135, 12)]);
  { const L = [[-0.35, 0.068, 0.014], [-0.33, 0.08, 0.022], [-0.27, 0.078, 0.026], [-0.2, 0.05, 0.022], [-0.12, 0.022, 0.018], [-0.075, 0.015, 0.012]];
    poe(g, borracha, [loft(L.map(([z, a, b]) => ({ c: V(0, 0.975 - (z + 0.2) * 0.04, z), u: X, v: Y, a, b, n: 2.6 })), 16)]); }
  // pedivela e pedais (os pedais seguem na horizontal)
  const pedivela = new THREE.Group(); pedivela.position.set(...pedal); g.add(pedivela);
  poe(pedivela, cromo, [reta([0.07, 0, 0], [0.082, 0.17, 0], 0.0095), reta([-0.07, 0, 0], [-0.082, -0.17, 0], 0.0095), new THREE.TorusGeometry(0.088, 0.0045, 6, 40).rotateY(Math.PI / 2).translate(-0.06, 0, 0), ...[0, 1, 2, 3, 4].map((k) => reta([-0.06, 0, 0], [-0.06, Math.cos(k / 5 * TAU) * 0.088, Math.sin(k / 5 * TAU) * 0.088], 0.005, 5))]);
  const pedais = [1, -1].map((s) => { const p = new THREE.Group(); p.position.set(s * 0.13, s * 0.17, 0); poe(p, preto, [caixa(0.085, 0.018, 0.09, 0, 0, 0, 0.004), reta([-s * 0.05, 0, 0], [0, 0, 0], 0.007)]); pedivela.add(p); return p; });

  // ---------- direção: garfo, roda da frente, mesa, guidão ----------
  const eixoDir = new THREE.Group(); eixoDir.position.copy(PIVO); eixoDir.rotation.x = RAKE; g.add(eixoDir);
  const direcao = new THREE.Group(); eixoDir.add(direcao); // gira em Y, no eixo do tubo da cabeça
  const dentro = new THREE.Matrix4().makeRotationX(-RAKE).multiply(new THREE.Matrix4().makeTranslation(-PIVO.x, -PIVO.y, -PIVO.z)); // do referencial da bici para o da direção
  const peca = new THREE.Group(); peca.applyMatrix4(dentro); direcao.add(peca); // daqui para dentro, coordenadas da bici
  const rD = roda(); rD.position.set(0, R0, 0.52); peca.add(rD);
  poe(rD, cromo, [new THREE.TorusGeometry(0.075, 0.004, 4, 28).rotateY(Math.PI / 2).translate(0.045, 0, 0)]);
  const GY = 1.115, GZ = 0.44, P = V(0.262, GY + 0.002, GZ - 0.045); // centro do guidão e da manopla (esquerda; a direita é o espelho)
  poe(peca, vermelho, [reta([0.055, R0, 0.52], [0.05, 0.7, 0.4], 0.014), reta([-0.055, R0, 0.52], [-0.05, 0.7, 0.4], 0.014), reta([-0.055, 0.7, 0.398], [0.055, 0.7, 0.398], 0.018)]);
  poe(peca, preto, [paralama(-1.5, 0.95, R0 + 0.022).translate(0, R0, 0.52), reta([0, 0.92, 0.333], [0, 1.02, 0.307], 0.019, 14), reta([0, 1.045, 0.3], [0, 0.94, 0.327], 0.0225, 16),
    cordao([V(0, 1.035, 0.305), V(0, 1.075, 0.37), V(0, GY, GZ)], [0.021, 0.018, 0.021], { passos: 5, lados: 14 }), reta([-0.024, GY, GZ], [0.024, GY, GZ], 0.0225, 16),
    cordao([V(-0.335, GY + 0.002, GZ - 0.055), V(-0.2, GY + 0.002, GZ - 0.034), V(-0.09, GY + 0.002, GZ - 0.004), V(0, GY, GZ), V(0.09, GY + 0.002, GZ - 0.004), V(0.2, GY + 0.002, GZ - 0.034), V(0.335, GY + 0.002, GZ - 0.055)], [0.0112, 0.0112, 0.0125, 0.0155, 0.0125, 0.0112, 0.0112], { passos: 6, lados: 12, u: Y })]);
  const maos = [];
  for (const s of [1, -1]) { // referencial da manopla: X no sentido do tubo
    const h = new THREE.Group(); h.position.set(s * P.x, P.y, P.z); h.rotation.y = s * 0.152; peca.add(h);
    const aneis = Array.from({ length: 11 }, (_, i) => new THREE.TorusGeometry(0.0163, 0.0013, 5, 18).rotateY(Math.PI / 2).translate(-0.05 + i * 0.01, 0, 0));
    poe(h, borracha, [reta([-0.062, 0, 0], [0.062, 0, 0], 0.0162, 18), ...aneis, reta([s * 0.06, 0, 0], [s * 0.068, 0, 0], 0.0195, 18), reta([-s * 0.066, 0, 0], [-s * 0.058, 0, 0], 0.0195, 18)]);
    // manete de freio: abraçadeira, corpo e alavanca curva à frente dos dedos
    poe(h, preto, [reta([-s * 0.096, 0, 0], [-s * 0.08, 0, 0], 0.0175, 16), cordao([V(-s * 0.088, 0.004, 0.012), V(-s * 0.09, 0.002, 0.034), V(-s * 0.112, 0, 0.046)], [0.0095, 0.011, 0.009], { passos: 4, lados: 10 })]);
    poe(h, cromo, [cordao([V(-s * 0.088, -0.002, 0.036), V(-s * 0.055, -0.004, 0.049), V(-s * 0.005, -0.005, 0.0475), V(s * 0.045, -0.005, 0.05), V(s * 0.056, -0.005, 0.055)], [0.006, 0.0056, 0.0052, 0.0052, 0.0066], { passos: 5, lados: 8, u: Y, achata: 0.7 })]);
    const m = mao(s), gm = new THREE.Group(); h.add(gm); poe(gm, luva, [m.luva]); poe(gm, pele, [m.pele]); poe(gm, detalhe, [m.punho]); maos.push(gm);
  }
  // cabos dos freios e do visor, campainha à esquerda, comando da assistência
  poe(peca, borracha, [...[1, -1].map((s) => cordao([V(s * 0.155, GY + 0.004, GZ + 0.028), V(s * 0.1, GY + 0.03, GZ + 0.085), V(s * 0.035, GY - 0.02, GZ + 0.1), V(s * 0.022, 0.96, 0.4), V(s * 0.012, 0.86, 0.37)], [0.0027], { passos: 7, lados: 6 })),
    cordao([V(0.12, GY - 0.012, GZ - 0.004), V(0.075, GY + 0.004, GZ + 0.04), V(0.03, GY + 0.03, GZ + 0.03)], [0.002], { passos: 6, lados: 5 }), caixa(0.026, 0.028, 0.02, 0.148, GY + 0.014, GZ - 0.036, 0.005)]);
  poe(peca, cromo, [new THREE.SphereGeometry(0.0205, 20, 10, 0, TAU, 0, Math.PI / 2).scale(1, 0.75, 1).translate(-0.118, GY + 0.021, GZ - 0.012), reta([-0.118, GY + 0.008, GZ - 0.012], [-0.118, GY + 0.023, GZ - 0.012], 0.0135, 14), bola(0.004, -0.118, GY + 0.037, GZ - 0.012, 1, 1, 1, 8), ...[-0.013, 0.013].flatMap((x) => [0.012, -0.012].map((y) => reta([x, GY + y, GZ + 0.019], [x, GY + y, GZ + 0.0245], 0.0032, 6)))]);
  const VI = visor(), tela = new THREE.Group(); tela.position.set(0, GY + 0.042, GZ + 0.008); tela.rotation.x = 0.85; peca.add(tela);
  poe(tela, preto, [caixa(0.088, 0.066, 0.014, 0, 0, 0, 0.005), reta([-0.012, -0.016, 0.02], [0.012, -0.016, 0.02], 0.016, 10)]);
  // (a tela é a face −z, que o giro vira para cima e para o rosto de quem pedala)
  const vidroM = M({ color: 0x0a0d0f, roughness: 0.22, emissive: 0xffffff, emissiveMap: VI.tex, emissiveIntensity: 0.75 });
  const vidro = new THREE.Mesh(new THREE.PlaneGeometry(0.076, 0.055), vidroM); vidro.position.z = -0.0078; vidro.rotation.y = Math.PI; tela.add(vidro);

  // ---------- quem pedala ----------
  const S2 = (y, z, a, b, inc, n = 2.4) => ({ c: V(0, y, z), u: X, v: V(0, -Math.sin(inc), Math.cos(inc)), a, b, n });
  const pregasT = (t, a) => 0.004 * Math.sin(t * 26 + Math.sin(a * 2) * 1.6) * (1 - t * 0.6) + 0.0025 * Math.sin(a * 5 + t * 9);
  // só visto de fora (na primeira pessoa a câmera está dentro): some da imagem, mas segue fazendo sombra
  const deFora = [];
  const fora = (mat, gs) => { const m = poe(g, mat.clone(), gs); comPri(Object.assign(m.material, { onBeforeCompile: () => {} })); deFora.push(m); return m; };
  fora(roupa, [loft([S2(0.965, -0.235, 0.12, 0.085, 0.3), S2(0.99, -0.225, 0.158, 0.118, 0.3), S2(1.06, -0.205, 0.155, 0.118, 0.32), S2(1.16, -0.165, 0.15, 0.112, 0.36), S2(1.28, -0.11, 0.17, 0.118, 0.42), S2(1.38, -0.058, 0.188, 0.112, 0.46, 2.7), S2(1.445, -0.02, 0.176, 0.092, 0.5, 2.6), S2(1.49, 0.008, 0.115, 0.075, 0.5), S2(1.515, 0.024, 0.066, 0.064, 0.4), S2(1.55, 0.04, 0.062, 0.062, 0.35)], 26, { dobra: pregasT })]);
  fora(calca, [loft([S2(0.94, -0.2, 0.1, 0.09, 0.2), S2(0.965, -0.205, 0.158, 0.13, 0.25), S2(1.01, -0.215, 0.15, 0.118, 0.3), S2(1.03, -0.212, 0.13, 0.1, 0.3)], 22)]);
  // mochila com faixa refletiva
  { const cM = (d, dy = 0) => V(0, 1.27 + dy, -0.25).add(V(0, 0.42 * d, -0.9 * d)), u = X, v = V(0, 0.92, 0.39);
    fora(preto, [loft([[-0.02, 0.105, 0.17], [0, 0.13, 0.2], [0.05, 0.132, 0.2], [0.1, 0.122, 0.185], [0.125, 0.09, 0.15]].map(([d, a, b]) => ({ c: cM(d), u, v, a, b, n: 3.6 })), 28), loft([[0.1, 0.085, 0.07], [0.14, 0.085, 0.07], [0.152, 0.07, 0.055]].map(([d, a, b]) => ({ c: cM(d, -0.065), u, v, a, b, n: 4 })), 22),
      ...[1, -1].map((s) => cordao([V(s * 0.085, 1.4, -0.17), V(s * 0.1, 1.475, -0.05), V(s * 0.115, 1.4, 0.075), V(s * 0.13, 1.22, 0.0), V(s * 0.12, 1.12, -0.14)], [0.018], { passos: 5, lados: 8, achata: 0.3 }))]);
    const f = fora(detalhe, [loft([[0.112, 0.105], [0.128, 0.1]].map(([d, a]) => ({ c: cM(d, 0.085), u, v, a, b: 0.012, n: 6 })), 16)]); f.material.color.set(0xd9dcd2); }
  // pescoço, cabeça, orelhas, cabelo na nuca, capacete com aberturas
  const CX = [0, 1.665, 0.1];
  fora(pele, [cordao([V(0, 1.5, 0.02), V(0, 1.6, 0.075)], [0.056, 0.052], { passos: 3, lados: 14 }), bola(0.1, CX[0], CX[1], CX[2] + 0.004, 0.76, 1.12, 0.96, 22), bola(0.055, 0, CX[1] - 0.068, CX[2] + 0.044, 0.95, 0.75, 0.9, 14), bola(0.017, 0, CX[1] - 0.006, CX[2] + 0.104, 0.75, 1.3, 1, 10), ...[1, -1].map((s) => bola(0.024, s * 0.079, CX[1] - 0.012, CX[2] - 0.006, 0.4, 1.25, 0.8, 10))]);
  const cabelo = fora(preto, [bola(0.1, 0, CX[1] - 0.006, CX[2] - 0.016, 0.8, 0.98, 0.93, 18)]); cabelo.material.color.set(0x3a2a1e);
  { const secs = []; for (let i = 0; i <= 12; i++) { const t = i / 12, z = -0.135 + 0.27 * t, k = Math.sqrt(Math.max(0.03, 1 - ((t - 0.48) / 0.54) ** 2)); secs.push({ c: V(0, CX[1] + 0.052 + 0.02 * k, CX[2] + z), u: X, v: Y, a: 0.093 * k, b: 0.082 * k, n: 2.15 }); }
    const casco = loft(secs, 30), p = casco.attributes.position; // a barriga do casco achata: só a metade de cima aparece
    for (let i = 0; i < p.count; i++) { const lim = CX[1] + 0.022 + 0.02 * ((p.getZ(i) - CX[2]) / 0.13); if (p.getY(i) < lim) p.setY(i, lim + (p.getY(i) - lim) * 0.12); } casco.computeVertexNormals();
    fora(branco, [casco]);
    const vao = []; for (const x of [-0.054, -0.018, 0.018, 0.054]) for (const z of [-0.075, -0.012, 0.055]) { const y = CX[1] + 0.071 + 0.081 * Math.sqrt(Math.max(0.05, 1 - (x / 0.093) ** 2 - ((z + 0.006) / 0.142) ** 2)); vao.push(bola(0.026, x, y - 0.003, CX[2] + z, 0.36, 0.28, 1.15, 10)); }
    fora(preto, [...vao, ...[1, -1].map((s) => cordao([V(s * 0.083, CX[1] + 0.035, CX[2] + 0.01), V(s * 0.079, CX[1] - 0.05, CX[2] + 0.024), V(0, CX[1] - 0.113, CX[2] + 0.044)], [0.0065], { passos: 6, lados: 6, achata: 0.35 }))]); }

  // pernas: quadril → joelho → tornozelo; o tênis acompanha o pedal
  const membro = (mat, geo) => { const m = poe(g, mat, [geo]); return m; };
  const pernas = [1, -1].map((s, i) => {
    const pe = new THREE.Group(); g.add(pe);
    const pp = (z, y, a, b, n = 2.6) => ({ c: V(0, y, z), u: X, v: Y, a, b, n }); // o tênis: origem na planta, sob a bola do pé
    poe(pe, luva, [loft([pp(-0.175, 0.052, 0.024, 0.034), pp(-0.165, 0.055, 0.034, 0.045), pp(-0.13, 0.062, 0.038, 0.054), pp(-0.09, 0.062, 0.037, 0.054), pp(-0.045, 0.05, 0.039, 0.04), pp(0, 0.042, 0.046, 0.031), pp(0.045, 0.036, 0.045, 0.025), pp(0.085, 0.03, 0.036, 0.019), pp(0.103, 0.027, 0.02, 0.012)], 18)]);
    poe(pe, branco, [loft([pp(-0.183, 0.012, 0.022, 0.009, 4), pp(-0.17, 0.012, 0.038, 0.012, 4), pp(-0.1, 0.012, 0.04, 0.012, 4), pp(-0.04, 0.011, 0.04, 0.011, 4), pp(0.015, 0.011, 0.049, 0.011, 4), pp(0.07, 0.012, 0.043, 0.011, 4), pp(0.106, 0.015, 0.022, 0.008, 4)], 18), ...[0, 1, 2, 3].map((k) => reta([-0.02, 0.09 - k * 0.0065, -0.055 + k * 0.021], [0.02, 0.09 - k * 0.0065, -0.055 + k * 0.021], 0.0028, 5))]);
    poe(pe, detalhe, [cordao([V(0, 0.085, -0.115), V(0, 0.15, -0.122)], [0.036, 0.037], { passos: 3, lados: 12 })]); // a meia
    return { s, coxa: membro(calca, osso([0.088, 0.09, 0.08, 0.068, 0.062], { aneis: 30, lados: 20, pregas: 0.0045, semente: 1 + i, juntaEm: 1 })), canela: membro(calca, osso([0.062, 0.064, 0.062, 0.052, 0.049], { pregas: 0.0045, semente: 4 + i, juntaEm: 0 })), joelho: membro(calca, bola(0.0635, 0, 0, 0, 1, 1, 1, 16)), pe };
  });
  // braços: ombro → cotovelo → punho (o da mão, que está no guidão)
  const bracos = [1, -1].map((s, i) => ({ s, mao: maos[i], ombro: membro(roupa, bola(0.067, 0, 0, 0, 1, 1, 1, 16)), cima: membro(roupa, osso([0.066, 0.062, 0.055, 0.05, 0.05], { aneis: 30, lados: 22, pregas: 0.0062, semente: 2 + i, juntaEm: 1 })), cotovelo: membro(roupa, bola(0.0505, 0, 0, 0, 1, 1, 1, 14)),
    baixo: membro(roupa, osso([0.05, 0.051, 0.047, 0.041, 0.0375, 0.036], { aneis: 36, lados: 22, pregas: 0.0056, semente: 6 + i, juntaEm: 0.05 })), barra: membro(detalhe, osso([0.0372, 0.0385, 0.0385, 0.0372], { aneis: 6, lados: 18 })) }));

  // ---------- luzes: farol baixo no guidão e lanterna vermelha no bagageiro ----------
  // As luzes moram na cena desde a abertura (cidade.js, C.luzesBici), fora do grupo: dentro dele, esconder a bici (fora do
  // jogo, de boia no Reno) tirava as luzes da conta, e o three recompilava todo material iluminado da cidade (~70 programas,
  // segundos antes de a bici aparecer no primeiro duplo clique). Aqui ficam só âncoras, e a luz segue a âncora (luzesBici)
  const lenteF = M({ color: 0xc9ced0, roughness: 0.25, emissive: 0xfff3d6, emissiveIntensity: 0 }), lenteT = M({ color: 0x6a0808, roughness: 0.35, emissive: 0xff1a10, emissiveIntensity: 0 });
  poe(peca, preto, [cordao([V(0, 0.985, 0.4), V(0, 0.985, 0.43), V(0, 0.985, 0.47)], [0.02, 0.033, 0.036], { passos: 4, lados: 18 }), reta([0, 0.985, 0.41], [0, 1.05, 0.345], 0.007, 8)]);
  poe(peca, lenteF, [bola(0.0325, 0, 0.985, 0.471, 1, 1, 0.3, 18)]);
  poe(g, lenteT, [caixa(0.085, 0.036, 0.024, 0, 0.72, -0.712, 0.008)]);
  const farol = LB?.farol ?? new THREE.SpotLight(0xfff1d0, 0, 38, 0.42, 0.55, 1.4), lanterna = LB?.lanterna ?? new THREE.PointLight(0xff2010, 0, 5, 2);
  const aF = LB ? new THREE.Object3D() : farol, aT = LB ? new THREE.Object3D() : farol.target, aL = LB ? new THREE.Object3D() : lanterna;
  aF.position.set(0, 0.95, 0.5); aT.position.set(0, -0.6, 7); // farol baixo: ilumina o chão à frente, não a parede
  aL.position.set(0, 0.72, -0.78);
  g.add(aF, aT, aL);

  // ---------- pose ----------
  const A = V(), B = V(), J = V(), d = V(), polo = V(), q = new THREE.Quaternion();
  const liga = (m, a, b, extra = 1) => { d.subVectors(b, a); const L = d.length() || 1e-6; m.position.copy(a); m.quaternion.setFromUnitVectors(Y, d.divideScalar(L)); m.scale.set(1, L * extra, 1); };
  // dois ossos (l1, l2) de a até b, com a junta para o lado do polo; o alcance é limitado para nunca esticar
  const junta2 = (a, b, l1, l2, p, sai) => { d.subVectors(b, a); let D = d.length(); d.divideScalar(D || 1); const Dm = Math.min(D, (l1 + l2) * 0.998); const x = (l1 * l1 - l2 * l2 + Dm * Dm) / (2 * Dm), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)); polo.copy(p).addScaledVector(d, -p.dot(d)).normalize(); return sai.copy(a).addScaledVector(d, x * (D / Dm)).addScaledVector(polo, h); };
  const inv = new THREE.Matrix4();
  // fase: ângulo do pedal; guia: virada do guidão (rad); primeira: a câmera está nos olhos de quem pedala
  function posa(fase, guia, primeira) {
    pedivela.rotation.x = fase; for (const p of pedais) p.rotation.x = -fase;
    direcao.rotation.y = guia;
    for (const { s, coxa, canela, joelho, pe } of pernas) {
      const a = fase + (s > 0 ? 0 : Math.PI), pend = 0.1 + 0.2 * Math.sin(a); // o calcanhar sobe um pouco na volta de trás
      pe.position.set(s * 0.125, pedal[1] + Math.cos(a) * 0.17 + 0.01, pedal[2] + Math.sin(a) * 0.17); pe.rotation.set(pend, s * 0.06, 0);
      B.set(0, 0.125, -0.12).applyQuaternion(pe.quaternion).add(pe.position); A.set(s * 0.088, 0.985, -0.195);
      junta2(A, B, 0.43, 0.42, polo.set(s * 0.12, 0.25, 1).clone(), J);
      liga(coxa, A, J); liga(canela, J, B); joelho.position.copy(J);
    }
    g.updateWorldMatrix(true, true); inv.copy(g.matrixWorld).invert();
    for (const { s, mao: m, ombro, cima, cotovelo, baixo, barra } of bracos) {
      B.copy(PUNHO).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
      if (primeira) A.set(s * 0.205, 1.36, -0.13); else A.set(s * 0.172, 1.43, -0.02); // de dentro, os ombros recuam para não tapar a vista
      junta2(A, B, 0.29, 0.262, d.set(s * 0.75, -0.8, -0.15).clone(), J);
      ombro.position.copy(A); cotovelo.position.copy(J); liga(cima, A, J); liga(baixo, J, B, 0.965);
      A.lerpVectors(J, B, 0.86); J.lerpVectors(J, B, 0.985); liga(barra, A, J); // a barra da manga
    }
  }
  let eraPrimeira = null;
  function primeira(on) {
    PRI.value = on ? 1 : 0; if (on === eraPrimeira) return; eraPrimeira = on;
    for (const m of deFora) { m.material.colorWrite = !on; m.material.depthWrite = !on; }
  }
  g.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  vidro.castShadow = false;
  g.userData = { rodas: [rT, rD], pedivela, R0, posa, primeira, visor: VI.desenha, luzes: { farol, lanterna, lenteF, lenteT, vidroM, ancoras: LB ? [aF, aT, aL] : null } };
  posa(0, 0, false);
  return g;
}
