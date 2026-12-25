// Bruma (2026-12-09, a partir do Living Utrecht): a névoa linear do three (THREE.Fog) troca por uma bruma em camada, mais
// densa perto do chão e rala no alto. O raio da câmera ao ponto atravessa a camada exponencial (altura de escala BRUMA_H) e a
// espessura ótica é integrada exatamente: de baixo, olhando o horizonte, a cidade de longe some na bruma; do alto, olhando para
// baixo (acima das nuvens), o raio passa pouco tempo no ar denso e o chão fica nítido, só azulado pela distância.
// fogNear e fogFar seguem com o mesmo sentido para quem os ajusta (ceu.js): começo da bruma e distância em que, no nível do
// chão, ela chega a ~95%. Importar antes de qualquer material compilar (os chunks são lidos na compilação).
import * as THREE from 'three';

export const BRUMA_H = 700; // m: altura de escala da camada (Basel fica a ~250 m; o ar do vale do Reno)

// a mesma conta em GLSL, para quem desenha a névoa à mão (agua.js): d = distância, y0 = altura da câmera, y1 = do ponto
export const GLSL_BRUMA = `
float brumaF(float d, float y0, float y1, float perto, float longe) {
  y0 = max(y0, 0.0); y1 = max(y1, 0.0);
  float dy = y0 - y1, H = ${BRUMA_H.toFixed(1)};
  // média de exp(-y/H) ao longo do raio (o raio quase horizontal vê a densidade do ponto)
  float cam = abs(dy) > 1.0 ? H * (exp(-y1 / H) - exp(-y0 / H)) / dy : exp(-y1 / H);
  float x = max(d - perto, 0.0) / max(longe - perto, 1.0);
  // perspectiva aérea: além da camada, a distância sozinha ainda vela (o horizonte visto do alto)
  float ar = d / (longe * 8.0);
  return clamp(1.0 - exp(-2.2 * x * cam - ar * ar), 0.0, 1.0);
}`;

let feito = false;
export function instalarBruma() {
  if (feito) return; feito = true;
  const C = THREE.ShaderChunk;
  // vai a posição na vista (linear: a interpolação entre os vértices é exata) e a distância sai por pixel. A distância
  // calculada no vértice e interpolada errava em triângulo grande: no campo de fundo (40 km, dois triângulos) e nos
  // gramados e áreas grandes do OSM, perto da câmera ela valia quilômetros e a bruma pintava losangos brancos (2026-12-09)
  C.fog_pars_vertex = `#ifdef USE_FOG
  varying vec3 vFogPos; varying float vFogY;
#endif`;
  // altura do ponto no mundo sem a matriz inversa: mvPosition volta ao mundo pela transposta da rotação da vista
  C.fog_vertex = `#ifdef USE_FOG
  vFogPos = mvPosition.xyz;
  vFogY = (transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz)).y;
#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  varying vec3 vFogPos; varying float vFogY;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear; uniform float fogFar;
  #endif
  ${GLSL_BRUMA}
#endif`;
  C.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogD = length(vFogPos), fogFactor = 1.0 - exp(-fogDensity * fogDensity * fogD * fogD);
  #else
    float fogFactor = brumaF(length(vFogPos), cameraPosition.y, vFogY, fogNear, fogFar);
  #endif
  #ifdef TONE_MAPPING
    fogFactor = pow(fogFactor, 0.7); // modo leve: a mistura é feita já em sRGB, onde a mesma fração vela menos o que é escuro
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif`;
}
if (new URLSearchParams(location.search).get('bruma') !== '0') instalarBruma(); // ?bruma=0: a névoa linear do three (medir, comparar)
