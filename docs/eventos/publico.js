// Ajudantes dos eventos (artbasel, tattoo): gente instanciada com a roupa do vida.js e faixas pintadas num canvas.
// Fica à parte para os módulos de evento não repetirem o mesmo código (cada um só é baixado na sua data).

// n pessoas num InstancedMesh só (modelos do vida.js; vazio se a vida não existe). poe() escreve uma pessoa; a
// velocidade (aAnim.y) liga o balanço de braços e pernas, 0 = parada. rolar() empurra as matrizes para a GPU.
export function criarPublico(THREE, vida, n) {
  if (!vida?.modelos?.novaGente || n <= 0) return null;
  const im = vida.modelos.novaGente(n); im.count = n; im.castShadow = false; im.frustumCulled = false;
  const A = im.geometry.attributes.aAnim, m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), eY = new THREE.Vector3(0, 1, 0);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0), T = im.geometry.attributes.aTorso, K = im.geometry.attributes.aCalca, cc = new THREE.Color();
  let suja = false;
  return {
    im, n,
    poe(i, x, y, z, yaw, esc = 1, vel = 0) { im.setMatrixAt(i, m.compose(v.set(x, y, z), q.setFromAxisAngle(eY, yaw), s.set(esc, esc, esc))); A.setY(i, vel); },
    // uniforme: cor do casaco e da calça (hex) e sem chapéu/cachecol/mochila sorteados
    veste(i, torso, calca) { cc.set(torso); T.setXYZ(i, cc.r, cc.g, cc.b); cc.set(calca); K.setXYZ(i, cc.r, cc.g, cc.b); A.setZ(i, 0); suja = true; },
    some(i) { im.setMatrixAt(i, zero); },
    rolar() { im.instanceMatrix.needsUpdate = true; A.needsUpdate = true; if (suja) { T.needsUpdate = K.needsUpdate = true; suja = false; } },
  };
}

// textura de canvas (sRGB)
export function textura(THREE, w, h, f) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// mancha radial branca (glow, ponto de luz): multiplicada pela cor do material aditivo
export const texGlow = (THREE) => textura(THREE, 64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(255,255,255,0.5)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
