// Rios fora do recorte (2026-12-06): a máscara dos triângulos de água de entorno.json, na CPU, para afundar o relevo do
// cantão sob a água, como agua.js (relevo) faz no recorte. O swissALTI3D põe a superfície do Reno plana, na mesma cota
// da água do entorno (ou um pouco acima): o relevo fino e o chão grosso, com a foto verde do rio, cobriam a água ou
// brigavam com ela em listras ao longe. Só afunda o que está perto do nível do Reno: a Wiese e a Birs correm mais alto
// e ficariam com valas.
const PX = 4; // m por pixel
let pronto = null;

export function mascaraRios(base = 'data/') {
  return (pronto ??= fetch(base + 'entorno.json').then((r) => r.json()).then((M) => {
    const a = M.agua, nivel = M.nivel;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); z0 = Math.min(z0, a[i + 1]); z1 = Math.max(z1, a[i + 1]); }
    const W = Math.ceil((x1 - x0) / PX) + 1, H = Math.ceil((z1 - z0) / PX) + 1;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d', { willReadFrequently: true }); c.fillStyle = '#fff';
    c.beginPath();
    for (let i = 0; i < a.length; i += 6) {
      c.moveTo((a[i] - x0) / PX, (a[i + 1] - z0) / PX); c.lineTo((a[i + 2] - x0) / PX, (a[i + 3] - z0) / PX); c.lineTo((a[i + 4] - x0) / PX, (a[i + 5] - z0) / PX); c.closePath();
    }
    c.fill();
    const px = c.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
    for (let i = 0; i < m.length; i++) m[i] = px[i * 4] > 127 ? 1 : 0;
    cv.width = cv.height = 1;
    const dentro = (x, z) => { const i = Math.floor((x - x0) / PX), j = Math.floor((z - z0) / PX); return i >= 0 && j >= 0 && i < W && j < H && m[j * W + i] === 1; };
    // pos: x, y, z do mundo intercalados; afunda até 2,5 m abaixo da água o que estiver até 2,5 m acima dela
    const afunda = (pos) => {
      let n = 0;
      for (let k = 0; k < pos.length; k += 3) {
        const y = pos[k + 1];
        if (y < nivel + 2.5 && y > nivel - 2.5 && dentro(pos[k], pos[k + 2])) { pos[k + 1] = nivel - 2.5; n++; }
      }
      return n;
    };
    return { nivel, dentro, afunda };
  }).catch((e) => { console.warn('máscara dos rios', e); return null; }));
}
