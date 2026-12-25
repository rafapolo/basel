// Luz do céu (2026-12-25): o que o céu manda para a cidade, sem textura nem passe a mais, igual no completo e no celular.
//  1. ambiente: uma sonda de luz (harmônicos esféricos de 2ª ordem) calculada na CPU a partir do céu de ceu.js e do chão
//     ensolarado, no lugar da HemisphereLight e da contraluz: a sombra fica azulada em cima, quente embaixo e mais clara do
//     lado que olha para a parte clara do céu. Só é refeita quando o sol anda ou o tempo muda;
//  2. reflexos: ceuRefl(direção), o mesmo céu em três cores (zênite, horizonte, chão) mais o sol e a linha dos telhados do
//     outro lado da rua. Vidro, carro, bonde e água refletem isto. Analítico de propósito: o shader do chão e o dos prédios
//     já usam os 16 samplers com as cascatas de sombra, e um envMap por material custaria memória e largura de banda no celular;
//  3. tom: uma curva só (AgX com contraste e saturação) para os dois modos, instalada no CustomToneMapping do three.
import * as THREE from 'three';

export const LC = {
  uCeuZen: { value: new THREE.Color(0.1, 0.2, 0.5) }, uCeuHor: { value: new THREE.Color(0.5, 0.6, 0.7) }, uCeuChao: { value: new THREE.Color(0.2, 0.19, 0.17) },
  uSolD: { value: new THREE.Vector3(0, 1, 0) }, uSolC: { value: new THREE.Color(0, 0, 0) },
};

export const GLSL_CEU = `
#ifndef LUZ_CEU
#define LUZ_CEU
uniform vec3 uCeuZen, uCeuHor, uCeuChao, uSolD, uSolC;
// d: direção do raio refletido (mundo); linha: seno da altura da linha de telhados em frente (0 = campo aberto)
vec3 ceuRefl(vec3 d, float linha) {
  vec3 c = mix(uCeuHor, uCeuZen, sqrt(clamp(d.y, 0.0, 1.0)));
  float s = max(dot(d, uSolD), 0.0);
  c += uSolC * (0.10 * pow(s, 12.0) + 2.5 * pow(s, 600.0));
  float az = atan(d.z, d.x);
  float tel = linha * (0.75 + 0.25 * sin(az * 5.0 + 1.3) + 0.12 * sin(az * 17.0));
  return mix(uCeuChao, c, smoothstep(tel - 0.03, tel + 0.03, d.y));
}
#endif`;

// reflexo do céu num material com normal (Standard, Lambert…): f0 = reflexo de frente, forca = brilho do verniz
export function injetarReflexo(s, { f0 = 0.04, forca = 1, linha = 0.25 } = {}) {
  Object.assign(s.uniforms, LC);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${GLSL_CEU}`)
    .replace('#include <opaque_fragment>', `{
    vec3 vC = normalize(vViewPosition), nC = normalize(normal);
    float fC = ${f0.toFixed(3)} + ${(1 - f0).toFixed(3)} * pow(1.0 - clamp(dot(nC, vC), 0.0, 1.0), 5.0);
    outgoingLight += ceuRefl(inverseTransformDirection(reflect(-vC, nC), viewMatrix), ${linha.toFixed(3)}) * fC * ${forca.toFixed(3)};
  }
  #include <opaque_fragment>`);
}

// ---------- sonda ----------
const DIRS = []; // 64 direções quase uniformes (espiral de Fibonacci)
for (let i = 0; i < 64; i++) { const y = 1 - (2 * i + 1) / 64, r = Math.sqrt(1 - y * y), a = i * 2.39996323; DIRS.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)); }
const base = new Array(9), cor = [0, 0, 0];
export function criarSonda(cena) {
  const sonda = new THREE.LightProbe(); sonda.intensity = 1; sonda.name = 'luz do céu';
  cena.add(sonda);
  let chave = '';
  return {
    sonda,
    // corCeu(dir) → [r, g, b]; sol: { dir, cor, intens }; ceuK: irradiância do céu inteiro para cima; encoberto 0..1; noite 0..1
    atualizar({ corCeu, sol, ceuK, encoberto, noite, extra = 0 }) {
      const k = [sol.dir.x, sol.dir.y, sol.dir.z, sol.intens / 4, ceuK, encoberto, noite, extra].map((v) => v.toFixed(2)).join();
      if (k === chave) return; chave = k;
      const lum = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
      const amostras = DIRS.map((d) => (d.y > 0 ? corCeu(d) : null));
      let m = 0, n = 0; for (let i = 0; i < 64; i++) if (amostras[i]) { m += lum(amostras[i]) * DIRS[i].y; n += DIRS[i].y; }
      const esc = ceuK / Math.PI / Math.max(m / n, 1e-4); // radiância média que dá a irradiância pedida
      // chão da cidade (pedra e reboco claros, albedo ~0,3): devolve o sol e o céu, quente
      const E = sol.intens * Math.max(sol.dir.y, 0) + ceuK, g = (0.3 * E) / Math.PI;
      const chao = [g * (0.35 + 0.65 * sol.cor.r) * 1.06, g * (0.35 + 0.65 * sol.cor.g), g * (0.35 + 0.65 * sol.cor.b) * 0.9];
      // parede ensolarada em frente: do lado oposto ao sol, perto do horizonte, vem luz quente rebatida
      const hx = -sol.dir.x, hz = -sol.dir.z, hl = Math.hypot(hx, hz) || 1, reb = sol.intens * hl * 0.1;
      const c = sonda.sh.coefficients; for (const v of c) v.set(0, 0, 0);
      for (let i = 0; i < 64; i++) {
        const d = DIRS[i], a = amostras[i];
        if (a) { const l = lum(a), z = 0.7 + 0.25 * encoberto; for (let j = 0; j < 3; j++) cor[j] = (a[j] + (l - a[j]) * z) * esc; } // sombra azulada, não azul: a cidade filtra
        else for (let j = 0; j < 3; j++) cor[j] = chao[j];
        const frente = Math.max(0, (d.x * hx + d.z * hz) / hl) * Math.max(0, 1 - Math.abs(d.y) * 1.8) * reb;
        cor[0] += frente * sol.cor.r; cor[1] += frente * sol.cor.g * 0.92; cor[2] += frente * sol.cor.b * 0.8;
        THREE.SphericalHarmonics3.getBasisAt(d, base);
        for (let q = 0; q < 9; q++) { const w = base[q] * ((4 * Math.PI) / 64); c[q].x += (cor[0] + extra) * w; c[q].y += (cor[1] + extra) * w; c[q].z += (cor[2] + extra) * w; }
      }
      LC.uCeuChao.value.setRGB(chao[0] * 0.9, chao[1] * 0.86, chao[2] * 0.8);
    },
  };
}

// ---------- tom ----------
// AgX (não estoura nem muda de matiz no claro) com o contraste e a saturação que lhe faltam; meio-tom sobe, preto não lava
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `
vec3 CustomToneMapping( vec3 color ) {
  color = max(AgXToneMapping(color), 0.0);
  float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = max(mix(vec3(l), color, 1.2), 0.0);
  color = pow(color, vec3(1.3)) * 1.18;
  return clamp(color, 0.0, 1.0);
}`);

// a mesma curva em JS, para a cor da névoa no modo leve: ali cada material aplica o tom e só depois mistura a névoa, e a cor
// crua não casava com o céu (faixa escura no horizonte do celular). Troca só o que o three lê para o shader (getRGB em sRGB);
// quem lê cena.fog.color na CPU continua com a cor linear
const m3 = (m, v) => [0, 1, 2].map((i) => m[i] * v[0] + m[i + 3] * v[1] + m[i + 6] * v[2]);
const P2020 = [0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.088, 0.0433, 0.0113, 0.8956], DE2020 = [1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187];
const ENTRA = [0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859];
const SAI = [1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405];
export function tomJS(rgb, expo) {
  let c = m3(ENTRA, m3(P2020, rgb.map((v) => v * expo))).map((v) => { const x = Math.min(1, Math.max(0, (Math.log2(Math.max(v, 1e-10)) + 12.47393) / 16.5)), x2 = x * x, x4 = x2 * x2;
    return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; });
  c = m3(DE2020, m3(SAI, c).map((v) => Math.max(0, v) ** 2.2)).map((v) => Math.min(1, Math.max(0, v)));
  const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  return c.map((v) => Math.min(1, Math.max(l + (v - l) * 1.2, 0) ** 1.3 * 1.18));
}
export function nevoaNoTom(fog, renderer) {
  const orig = fog.color.getRGB, tmp = new THREE.Color(), ult = [-1, 0, 0, 0]; // o three pergunta a cada material desenhado: a curva só refaz quando a cor ou a exposição muda
  fog.color.getRGB = function (alvo, espaco) {
    if (espaco !== THREE.SRGBColorSpace || renderer.toneMapping === THREE.NoToneMapping) return orig.call(this, alvo, espaco);
    const e = renderer.toneMappingExposure;
    if (ult[0] !== e || ult[1] !== this.r || ult[2] !== this.g || ult[3] !== this.b) {
      ult[0] = e; ult[1] = this.r; ult[2] = this.g; ult[3] = this.b;
      const [r, g, b] = tomJS([this.r, this.g, this.b], e); tmp.setRGB(r, g, b, THREE.LinearSRGBColorSpace);
    }
    return orig.call(tmp, alvo, espaco);
  };
}
