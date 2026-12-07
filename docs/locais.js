// Lugares com cara própria (2026-11-22): o letreiro MARKTHALLE em letras pretas sobre a fachada do Steinentorberg (como na
// foto da feira de quinta) e fileiras de bicicletas estacionadas na frente dela e na Centralbahnplatz (estação SBB), onde
// Basel deixa centenas. Coordenadas locais medidas nos sólidos do swissBUILDINGS3D (prédio 5921 e Centralbahnstrasse 10.1).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { criarTinguely } from './tinguely.js';
import { criarTheaterbrunnen } from './theaterbrunnen.js';
import { criarEscadarias } from './escadarias.js';

// Refeito com fotos do Commons (2026-11-22: «Basel - Markthalle.jpg», «Markthalle Basel.jpg», «Markthalle (50765362043).jpg»;
// «Bahnhof Basel SBB (2026-08-01).jpg», «Basel SBB, Bahnhof.jpg»):
// - Markthalle: o swissBUILDINGS3D faz da cúpula uma pirâmide de 8 faces (base a 29,1 m, lanterna a 36,7–40,9 m). Por cima
//   vai uma abóbada de 8 gomos curva, da cornija à lanterna (de cobre avermelhado fosco), as 8 nervuras e o anel da base em verde-menta e a
//   lanterna de vidro; o letreiro (cinza-escuro, letras espaçadas) em pé sobre a cornija do bloco da entrada (21,1 m).
// - SBB: no lugar do telhado de quatro águas da frente, o arco envidraçado entre as torres com moldura verde, o escudo
//   suíço no alto e um relógio em cada torre (marca a hora do céu).
const MINT = 0x86bfa9;
const tubo = (pts, r, fechado = false) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, fechado, 'centripetal'), pts.length * 4, r, 6, fechado);

function markthalle(g, leve) {
  const Y0 = 23.6, C = [-172.5, 1009.3]; // chão do sólido e centro da cúpula
  const BASE = [[-194.8, 1014.9], [-192.3, 997.5], [-184.2, 1028.9], [-178.2, 986.9], [-166.8, 1031.4], [-160.9, 989.4], [-152.8, 1020.8], [-150.3, 1003.4]]
    .sort((a, b) => Math.atan2(a[1] - C[1], a[0] - C[0]) - Math.atan2(b[1] - C[1], b[0] - C[0]));
  // abóbada: perfil de quarto de elipse da cornija do bloco da entrada (21,3 m, 1,25× o octógono do sólido) à lanterna
  // (37,3 m); assim cobre também a saia de telhado entre 21 e 29 m que o sólido tem: na foto a cúpula desce até a cornija
  const hb = Y0 + 21.3, H = 16, rhoL = 0.31, R0 = 1.25, NF = 14;
  const ponto = (k, phi, s = 1.004) => { const [x, z] = BASE[k % 8], rho = (rhoL + (R0 - rhoL) * Math.cos(phi)) * s;
    return new THREE.Vector3(C[0] + (x - C[0]) * rho, hb + H * Math.sin(phi), C[1] + (z - C[1]) * rho); };
  const pos = [];
  for (let k = 0; k < 8; k++) for (let j = 0; j < NF; j++) {
    const f0 = (j / NF) * Math.PI / 2, f1 = ((j + 1) / NF) * Math.PI / 2;
    const a = ponto(k, f0), b = ponto(k + 1, f0), c = ponto(k + 1, f1), d = ponto(k, f1);
    pos.push(...a.toArray(), ...c.toArray(), ...b.toArray(), ...a.toArray(), ...d.toArray(), ...c.toArray());
  }
  const gd = new THREE.BufferGeometry(); gd.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gd.computeVertexNormals();
  const cupula = new THREE.Mesh(gd, new THREE.MeshStandardMaterial({ color: 0x8e5547, roughness: 0.85, side: THREE.DoubleSide }));
  const meridiano = (k) => Array.from({ length: NF + 1 }, (_, j) => ponto(k, (j / NF) * Math.PI / 2, 1.02));
  const anel = (phi, s) => Array.from({ length: 8 }, (_, k) => ponto(k, phi, s));
  const verde = new THREE.MeshStandardMaterial({ color: MINT, roughness: 0.6 });
  const geoVerde = mergeGeometries([...Array.from({ length: 8 }, (_, k) => tubo(meridiano(k), 0.7)), tubo(anel(0, 1.02), 0.9, true), tubo(anel(Math.PI / 2, 1.03), 0.5, true)]);
  // lanterna: prisma de vidro de 8 lados sobre o topo, com tampa de cobre verde
  const L = anel(Math.PI / 2, 1.05), topo = hb + H, alt = 4.6, vidroPos = [], capPos = [], pico = new THREE.Vector3(C[0], topo + alt + 2.8, C[1]);
  for (let k = 0; k < 8; k++) { const a = L[k], b = L[(k + 1) % 8], a2 = a.clone().setY(topo + alt), b2 = b.clone().setY(topo + alt);
    vidroPos.push(...a.toArray(), ...b2.toArray(), ...b.toArray(), ...a.toArray(), ...a2.toArray(), ...b2.toArray()); capPos.push(...a2.toArray(), ...pico.toArray(), ...b2.toArray()); }
  const geo = (p) => { const x = new THREE.BufferGeometry(); x.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); x.computeVertexNormals(); return x; };
  const vidro = new THREE.Mesh(geo(vidroPos), new THREE.MeshStandardMaterial({ color: 0x55666c, roughness: 0.15, metalness: 0.6, side: THREE.DoubleSide }));
  const chapeu = new THREE.Mesh(geo(capPos), verde), tampa = new THREE.Mesh(mergeGeometries([tubo(L.map((v) => v.clone().setY(topo + alt)), 0.3, true), ...L.map((v) => new THREE.CylinderGeometry(0.14, 0.14, alt, 4).translate(v.x, topo + alt / 2, v.z))]), verde);
  const verdes = new THREE.Mesh(geoVerde, verde);
  for (const m of [cupula, verdes, vidro, tampa, chapeu]) { m.castShadow = !leve; m.receiveShadow = true; g.add(m); }
  // letreiro: letras cinza-escuras espaçadas, de pé na cornija do bloco da entrada (frente de (−189,2, 1037,4) a (−165,2, 1040,9))
  { const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128; const c = cv.getContext('2d');
    c.fillStyle = '#34373a'; c.font = '700 112px "Futura", "Century Gothic", Inter, Helvetica, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    if ('letterSpacing' in c) c.letterSpacing = '14px';
    c.fillText('MARKTHALLE', 512, 118);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(22, 2.75), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.4, roughness: 0.6, side: THREE.DoubleSide }));
    const ang = Math.atan2(1040.9 - 1037.4, -165.2 + 189.2); // a fachada gira ~8°
    m.rotation.y = -ang; m.position.set(-177.2 - Math.sin(ang) * 0.6, Y0 + 21.1 + 1.38, 1039.15 + Math.cos(ang) * 0.6); m.castShadow = !leve; g.add(m); }
}

// face de relógio num canvas (mostrador branco, 12 marcas) e dois ponteiros que seguem a hora do céu
function relogio() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c = cv.getContext('2d');
  c.fillStyle = '#f4f1e8'; c.beginPath(); c.arc(64, 64, 60, 0, Math.PI * 2); c.fill(); c.lineWidth = 5; c.strokeStyle = '#2b2b2b'; c.stroke();
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; c.beginPath(); c.moveTo(64 + Math.sin(a) * 46, 64 - Math.cos(a) * 46); c.lineTo(64 + Math.sin(a) * 54, 64 - Math.cos(a) * 54); c.lineWidth = i % 3 ? 3 : 6; c.stroke(); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}

function sbb(g, leve, ceu) {
  const Y0 = 28.75, n = new THREE.Vector2(0.493, -0.869), u = new THREE.Vector2(0.869, 0.493); // normal da fachada (para a praça) e direção
  const M = [31.25, 1182.75], rotY = Math.atan2(u.y, u.x); // meio da frente do bloco central (a 17,1 m)
  // arco envidraçado: meia elipse de 29 m de vão e 10,5 m de flecha sobre a cornija, caixilhos e moldura verdes
  { const W = 1024, Hc = 384, cv = document.createElement('canvas'); cv.width = W; cv.height = Hc; const c = cv.getContext('2d');
    const arco = (r) => { c.beginPath(); c.ellipse(W / 2, Hc, (W / 2) * r, Hc * r, 0, Math.PI, 0); c.closePath(); };
    arco(1); c.fillStyle = '#86bfa9'; c.fill(); arco(0.93); c.fillStyle = '#7a8d92'; c.fill(); c.save(); arco(0.93); c.clip();
    c.strokeStyle = '#a9cbbb'; c.lineWidth = 5; for (let x = 0; x < W; x += 34) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, Hc); c.stroke(); }
    c.lineWidth = 4; for (let y = Hc - 48; y > 0; y -= 48) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(0, 0, W, Hc * 0.45); c.restore();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(29.4, 11.0), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.5, roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide }));
    m.rotation.y = Math.PI - rotY; m.position.set(M[0] + n.x * 0.35, Y0 + 17.1 + 5.5, M[1] + n.y * 0.35); m.castShadow = !leve; g.add(m);
    // escudo suíço no alto do arco
    const cs = document.createElement('canvas'); cs.width = cs.height = 64; const s = cs.getContext('2d');
    s.fillStyle = '#d52b1e'; s.fillRect(0, 0, 64, 64); s.fillStyle = '#fff'; s.fillRect(26, 12, 12, 40); s.fillRect(12, 26, 40, 12);
    const ts = new THREE.CanvasTexture(cs); ts.colorSpace = THREE.SRGBColorSpace;
    const e = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), new THREE.MeshStandardMaterial({ map: ts, roughness: 0.6 }));
    e.rotation.y = Math.PI - rotY; e.position.set(M[0] + n.x * 0.5, Y0 + 17.1 + 11.4, M[1] + n.y * 0.5); g.add(e); }
  // relógios: na frente de cada torre (centro + 3,75 m na normal), a 19,5 m
  const face = new THREE.MeshStandardMaterial({ map: relogio(), roughness: 0.5 }), preto = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6 });
  const ponteiros = [];
  for (const [x, z] of [[12.3, 1174.9], [48.1, 1195.3]]) {
    const r = new THREE.Group(); r.rotation.y = Math.PI - rotY; r.position.set(x + n.x * 3.95, Y0 + 19.5, z + n.y * 3.95); // à frente da fachada pintada das torres (sbbFachada)
    r.add(new THREE.Mesh(new THREE.CircleGeometry(1.35, 24), face));
    const hor = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.7, 0.04).translate(0, 0.3, 0.05), preto), min = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.04).translate(0, 0.47, 0.07), preto);
    r.add(hor, min); ponteiros.push([hor, min]); g.add(r);
  }
  const acerta = (st) => { const h = st.hora ?? 12; for (const [a, b] of ponteiros) { a.rotation.z = -((h % 12) / 12) * Math.PI * 2; b.rotation.z = -(h % 1) * Math.PI * 2; } };
  if (ceu) { acerta(ceu.estado()); ceu.aoMudar(acerta); }
  sbbCupulas(g, leve, n, u, rotY);
  sbbFachada(g, leve, n, u, rotY);
}

// SBB, fachada de pedra (2026-12-06, foto do Commons «Basel SBB Exterior.jpg»): no lugar da grade genérica de janelas das
// fachadas, uma pintura em canvas sobre a frente do swissBUILDINGS3D, 12 cm para fora (sólido 243057824):
// - bloco central (s −15 a 15,2 m, da praça à cornija a 45,85 m): calcário cinza-claro em fiadas, térreo com janelas de
//   caixilho vinho, no andar de cima o ritmo da foto (janela reta, janela em arco, reta, arco, reta, arco, reta) com aduelas
//   e fecho, cornija e balaustrada
// - torres (s −25,6 a −14,9 e 15,3 a 26,2 m, 1,1–1,2 m à frente): cunhais em pedra almofadada, o portal em arco com o vidro em grade e a placa
//   vermelha, almofada lisa em volta do relógio (o relógio de verdade é a malha de sbb())
function sbbFachada(g, leve, n, u, rotY) {
  const PX = 48, CHAO = 34.3; // pixels por metro; cota da praça
  const pedra = (c, w, h, sem) => {
    c.fillStyle = '#d3cfc5'; c.fillRect(0, 0, w, h);
    const fi = 0.55 * PX; let k = 0;
    for (let y = h; y > 0; y -= fi, k++) for (let x = -((k % 2) * 0.6 * PX); x < w; x += 1.2 * PX) {
      const t = Math.sin((x + 7) * 12.9898 + y * 78.233 + sem) * 43758.5453 % 1, v = Math.abs(t);
      c.fillStyle = `rgb(${200 + v * 26 | 0},${196 + v * 24 | 0},${186 + v * 22 | 0})`; c.fillRect(x + 1, y - fi + 1, 1.2 * PX - 2, fi - 2);
    }
    c.fillStyle = 'rgba(70,64,56,0.18)'; for (let i = 0; i < 260; i++) c.fillRect((Math.sin(i * 91.7 + sem) * 0.5 + 0.5) * w, (Math.sin(i * 37.3 + sem) * 0.5 + 0.5) * h, 2 + (i % 4), 1); // veios
    const so = c.createLinearGradient(0, h - 1.4 * PX, 0, h); so.addColorStop(0, 'rgba(60,55,50,0)'); so.addColorStop(1, 'rgba(60,55,50,0.35)');
    c.fillStyle = so; c.fillRect(0, h - 1.4 * PX, w, 1.4 * PX); // sujeira junto do chão
  };
  const VINHO = '#5a2a24', VIDRO = '#2f393d';
  // janela: moldura de pedra mais clara, caixilho vinho, vidro escuro em grade; arco = semicírculo no alto, com aduelas
  const janela = (c, cx, y0, w, h, arco, pinazios = 3) => {
    const X = (m) => cx * PX + m * PX, Y = (m) => (y0 - m) * PX; // y0: cota do peitoril contada do alto do canvas em m
    const contorno = (d) => {
      c.beginPath();
      if (arco) { const r = w / 2 + d; c.moveTo(X(-r), Y(-d)); c.lineTo(X(-r), Y(h - w / 2)); c.arc(X(0), Y(h - w / 2), r * PX, Math.PI, 0); c.lineTo(X(r), Y(-d)); }
      else c.rect(X(-w / 2 - d), Y(h + d), (w + 2 * d) * PX, (h + 2 * d) * PX);
      c.closePath();
    };
    contorno(0.3); c.fillStyle = '#e2ded5'; c.fill(); contorno(0.32); c.strokeStyle = 'rgba(90,82,72,0.5)'; c.lineWidth = 2; c.stroke();
    if (arco) { // aduelas e fecho
      c.strokeStyle = 'rgba(120,110,98,0.55)'; c.lineWidth = 1.5;
      for (let i = 1; i < 9; i++) { const a = Math.PI + (i / 9) * Math.PI; c.beginPath(); c.moveTo(X(0) + Math.cos(a) * (w / 2) * PX, Y(h - w / 2) + Math.sin(a) * (w / 2) * PX); c.lineTo(X(0) + Math.cos(a) * (w / 2 + 0.3) * PX, Y(h - w / 2) + Math.sin(a) * (w / 2 + 0.3) * PX); c.stroke(); }
      c.fillStyle = '#ece8df'; c.fillRect(X(-0.22), Y(h + 0.38), 0.44 * PX, 0.5 * PX);
    }
    contorno(0); c.fillStyle = VINHO; c.fill();
    contorno(-0.09); c.fillStyle = VIDRO; c.fill();
    c.save(); contorno(-0.09); c.clip();
    const ref = c.createLinearGradient(0, Y(h), 0, Y(0)); ref.addColorStop(0, 'rgba(150,175,185,0.35)'); ref.addColorStop(1, 'rgba(150,175,185,0.05)');
    c.fillStyle = ref; c.fillRect(X(-w), Y(h + 1), 2 * w * PX, (h + 2) * PX);
    c.strokeStyle = VINHO; c.lineWidth = 0.07 * PX;
    for (let i = 1; i < pinazios; i++) { const x = X(-w / 2 + (i * w) / pinazios); c.beginPath(); c.moveTo(x, Y(h + 1)); c.lineTo(x, Y(0)); c.stroke(); }
    for (let yy = 0.85; yy < h; yy += 0.85) { c.beginPath(); c.moveTo(X(-w), Y(yy)); c.lineTo(X(w), Y(yy)); c.stroke(); }
    c.restore();
    c.fillStyle = '#c9c4b9'; c.fillRect(X(-w / 2 - 0.35), Y(0) - 2, (w + 0.7) * PX, 0.16 * PX); // peitoril
  };
  const textura = (cv) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const placa = (W, H, s, o, y0, tex) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0 }));
    m.rotation.y = Math.PI - rotY; // +x local = −u: o canvas se lê da esquerda para a direita de quem olha da praça
    m.position.set(31.25 + u.x * s + n.x * o, y0 + H / 2, 1182.75 + u.y * s + n.y * o);
    m.receiveShadow = true; m.castShadow = false; g.add(m);
  };
  // ---- bloco central: 30,2 × 11,55 m ----
  {
    const Wm = 30.2, Hm = 45.85 - CHAO + 0.3, cv = document.createElement('canvas'); cv.width = Math.round(Wm * PX); cv.height = Math.round(Hm * PX);
    const c = cv.getContext('2d'), w = cv.width, h = cv.height;
    pedra(c, w, h, 1);
    c.fillStyle = '#a9a398'; c.fillRect(0, h - 0.7 * PX, w, 0.7 * PX); // soco
    const passo = Wm / 7;
    for (let k = 0; k < 7; k++) {
      const cx = (k + 0.5) * passo, largo = k % 2 === 1;
      janela(c, cx, Hm - 0.9, largo ? 2.5 : 1.35, 3.4, false, largo ? 4 : 2); // térreo, sob a marquise
      janela(c, cx, Hm - 6.4, largo ? 2.5 : 1.3, largo ? 3.6 : 2.7, largo, largo ? 4 : 2); // andar de cima: arco nas largas
    }
    // cordão sob o andar de cima, cornija e balaustrada
    c.fillStyle = '#e4e0d7'; c.fillRect(0, (Hm - 5.85) * PX, w, 0.3 * PX);
    c.fillStyle = '#e8e4db'; c.fillRect(0, (Hm - 10.75) * PX, w, 0.45 * PX); c.fillStyle = 'rgba(80,72,64,0.45)'; c.fillRect(0, (Hm - 10.3) * PX, w, 0.08 * PX);
    c.fillStyle = '#ddd8ce'; c.fillRect(0, 0, w, 0.25 * PX); c.fillRect(0, (Hm - 10.75 - 0.08) * PX, w, 0.1 * PX);
    for (let x = 0.2; x < Wm; x += 0.32) { c.fillStyle = 'rgba(60,56,52,0.55)'; c.fillRect(x * PX, 0.28 * PX, 0.13 * PX, (Hm - 10.85 - 0.28) * PX); } // vãos entre balaústres
    for (let k = 0; k <= 7; k++) { c.fillStyle = '#e4e0d7'; c.fillRect((k * passo - 0.3) * PX, 0, 0.6 * PX, (Hm - 10.75) * PX); } // pilaretes
    placa(Wm, Hm, 0.15, 0.12, CHAO - 0.3, textura(cv));
  }
  // ---- torres: 10,6 × 16,9 m, frente 1 m à frente do bloco ----
  {
    const Wm = 10.8, Hm = 50.9 - CHAO + 0.3, cv = document.createElement('canvas'); cv.width = Math.round(Wm * PX); cv.height = Math.round(Hm * PX);
    const c = cv.getContext('2d'), w = cv.width, h = cv.height, Y = (m) => (Hm - m - 0.3) * PX, X = (m) => m * PX;
    pedra(c, w, h, 2);
    // cunhais almofadados nas bordas
    for (let y = 0, k = 0; y < Hm; y += 0.6, k++) for (const x0 of [0, Wm - (k % 2 ? 1.0 : 1.5)]) {
      const lw = k % 2 ? 1.0 : 1.5; c.fillStyle = '#ddd9cf'; c.fillRect(X(x0) + 2, Y(y + 0.6) + 2, lw * PX - 4, 0.6 * PX - 4);
      c.strokeStyle = 'rgba(90,82,72,0.45)'; c.lineWidth = 2; c.strokeRect(X(x0) + 2, Y(y + 0.6) + 2, lw * PX - 4, 0.6 * PX - 4);
    }
    c.fillStyle = '#a9a398'; c.fillRect(0, Y(0.7), w, 0.7 * PX + 0.3 * PX);
    // portal: arco de 6,4 m de vão, nascença a 6,3 m; embaixo a abertura escura e as portas, em cima o vidro em grade
    const cx = Wm / 2, r = 3.2, yn = 6.3;
    const arco = (d) => { c.beginPath(); c.moveTo(X(cx - r - d), Y(0)); c.lineTo(X(cx - r - d), Y(yn)); c.arc(X(cx), Y(yn), (r + d) * PX, Math.PI, 0); c.lineTo(X(cx + r + d), Y(0)); c.closePath(); };
    arco(0.55); c.fillStyle = '#e3dfd6'; c.fill();
    c.strokeStyle = 'rgba(110,100,90,0.6)'; c.lineWidth = 2;
    for (let i = 0; i <= 14; i++) { const a = Math.PI + (i / 14) * Math.PI; c.beginPath(); c.moveTo(X(cx) + Math.cos(a) * r * PX, Y(yn) + Math.sin(a) * r * PX); c.lineTo(X(cx) + Math.cos(a) * (r + 0.55) * PX, Y(yn) + Math.sin(a) * (r + 0.55) * PX); c.stroke(); }
    c.fillStyle = '#efebe3'; c.fillRect(X(cx - 0.35), Y(yn + r + 0.75), 0.7 * PX, 0.85 * PX); // fecho
    arco(0); c.fillStyle = '#4d6260'; c.fill();
    c.save(); arco(0); c.clip();
    c.strokeStyle = '#7f9a8c'; c.lineWidth = 0.06 * PX;
    for (let x = cx - r; x < cx + r; x += 0.4) { c.beginPath(); c.moveTo(X(x), Y(5.2)); c.lineTo(X(x), Y(yn + r)); c.stroke(); }
    for (let y = 5.6; y < yn + r; y += 0.55) { c.beginPath(); c.moveTo(X(cx - r), Y(y)); c.lineTo(X(cx + r), Y(y)); c.stroke(); }
    c.fillStyle = 'rgba(200,220,215,0.18)'; c.fillRect(X(cx - r), Y(yn + r), 2 * r * PX, 2.2 * PX);
    c.fillStyle = '#2a2624'; c.fillRect(X(cx - r), Y(5.2), 2 * r * PX, 5.2 * PX); // abertura do térreo
    c.fillStyle = '#3a3532'; for (const dx of [-2.2, -0.75, 0.75]) c.fillRect(X(cx + dx), Y(2.6), 1.4 * PX, 2.6 * PX);
    c.restore();
    // placa vermelha com a sigla, na nascença do arco
    c.fillStyle = '#d0101b'; c.fillRect(X(cx - 2.3), Y(5.95), 4.6 * PX, 0.55 * PX);
    c.fillStyle = '#fff'; c.font = `bold ${0.4 * PX | 0}px Arial, Helvetica, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('SBB CFF FFS', X(cx + 0.35), Y(5.67));
    c.fillRect(X(cx - 2.05), Y(5.82), 0.42 * PX, 0.3 * PX); c.fillStyle = '#d0101b'; c.fillRect(X(cx - 1.94), Y(5.73), 0.2 * PX, 0.1 * PX);
    // cordão sobre o portal e a almofada do relógio (o relógio está a ~14 m)
    c.fillStyle = '#e6e2d9'; c.fillRect(0, Y(10.6), w, 0.35 * PX); c.fillRect(0, Y(16.3), w, 0.4 * PX);
    c.fillStyle = '#ddd9cf'; c.fillRect(X(cx - 2.3), Y(16.0), 4.6 * PX, 4.6 * PX);
    c.strokeStyle = 'rgba(90,82,72,0.5)'; c.lineWidth = 3; c.strokeRect(X(cx - 2.3), Y(16.0), 4.6 * PX, 4.6 * PX);
    c.beginPath(); c.arc(X(cx), Y(13.95), 1.75 * PX, 0, Math.PI * 2); c.stroke();
    const tex = textura(cv);
    for (const s of [-20.25, 20.75]) placa(Wm, Hm, s, 1.27, CHAO - 0.3, tex); // a frente das torres fica entre 1,09 e 1,19 m
  }
}

// SBB, 2026-12-06 (fotos do Commons «Basel SBB Exterior.jpg», «Empfangsgebäude Basel SBB und Tramstation (2023).jpg»):
// - cúpulas bulbosas de cobre verde sobre as duas torres, com lanterninha e mastro. O sólido do swissBUILDINGS3D tem o
//   corpo da torre até 50,9 m e uma tampa de ~4,3 m de raio até 58,1 m (medido com raios verticais); a cúpula a cobre.
// - a marquise de vidro e ferro que corre na frente do térreo inteiro, a ~5,4 m da praça (34,3 m), com consoles de ferro
//   verde a cada ~3,6 m; nas torres (que saem 1,2 m da fachada) ela anda junto
function sbbCupulas(g, leve, n, u, rotY) {
  const COBRE = new THREE.MeshStandardMaterial({ color: 0x7fae96, roughness: 0.55, metalness: 0.25 });
  const FERRO = new THREE.MeshStandardMaterial({ color: 0x4f6f5c, roughness: 0.5, metalness: 0.4 });
  const perfil = [[0, 50.6], [4.75, 50.6], [4.75, 51.3], [4.45, 51.5], [4.55, 52.6], [4.62, 53.6], [4.4, 54.7], [3.85, 55.8], [2.95, 56.8], [1.8, 57.6], [0.95, 58.1], [0.62, 58.35], [0.62, 59.6], [0.85, 59.75], [0, 60.5]]
    .map(([r, y]) => new THREE.Vector2(r, y - 50.6));
  const cupula = new THREE.LatheGeometry(perfil, 20);
  const pecas = [];
  for (const [x, z] of [[12.3, 1174.9], [48.1, 1195.3]]) {
    pecas.push(cupula.clone().translate(x, 50.6, z));
    pecas.push(new THREE.CylinderGeometry(0.05, 0.07, 3.2, 5).translate(x, 62.0, z)); // mastro
    pecas.push(new THREE.SphereGeometry(0.16, 8, 6).translate(x, 60.6, z));
  }
  const m = new THREE.Mesh(mergeGeometries(pecas.map((p) => (p.index ? p.toNonIndexed() : p)).map((p) => { p.deleteAttribute('uv'); return p; })), COBRE);
  m.castShadow = !leve; m.receiveShadow = true; g.add(m);
  // marquise: telhado de vidro levemente inclinado para fora, perfil de ferro na borda e consoles em mão-francesa
  const Y0 = 34.3, H = 5.4, F = [31.25, 1182.75];
  const trechos = [[-27, -15.6, 1.2], [-15.6, 15.6, 0], [15.6, 27, 1.2]]; // [s0, s1, quanto sai da fachada]
  const vidro = [], ferro = [];
  for (const [s0, s1, sai] of trechos) {
    const L = s1 - s0, sm = (s0 + s1) / 2, cx = F[0] + u.x * sm + n.x * (sai + 1.35), cz = F[1] + u.y * sm + n.y * (sai + 1.35);
    vidro.push(new THREE.BoxGeometry(L, 0.04, 2.7).rotateX(0.07).rotateY(Math.PI - rotY).translate(cx, Y0 + H, cz));
    const bx = F[0] + u.x * sm + n.x * (sai + 2.7), bz = F[1] + u.y * sm + n.y * (sai + 2.7);
    ferro.push(new THREE.BoxGeometry(L, 0.32, 0.08).rotateY(Math.PI - rotY).translate(bx, Y0 + H - 0.12, bz));
    ferro.push(new THREE.BoxGeometry(L, 0.1, 0.12).rotateY(Math.PI - rotY).translate(F[0] + u.x * sm + n.x * (sai + 0.05), Y0 + H + 0.1, F[1] + u.y * sm + n.y * (sai + 0.05)));
    for (let s = s0 + 0.4; s <= s1 - 0.3; s += L / Math.max(1, Math.round(L / 3.6))) {
      const px = F[0] + u.x * s, pz = F[1] + u.y * s;
      // console: viga sob o vidro e a escora diagonal até a parede
      ferro.push(new THREE.BoxGeometry(0.08, 0.14, 2.7).rotateX(0.07).rotateY(Math.PI - rotY).translate(px + n.x * (sai + 1.35), Y0 + H - 0.1, pz + n.y * (sai + 1.35)));
      ferro.push(new THREE.BoxGeometry(0.07, 0.07, 2.2).rotateX(-0.62).rotateY(Math.PI - rotY).translate(px + n.x * (sai + 0.85), Y0 + H - 0.75, pz + n.y * (sai + 0.85)));
    }
  }
  const mv = new THREE.Mesh(mergeGeometries(vidro), new THREE.MeshStandardMaterial({ color: 0x8fa9a4, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.45, side: THREE.DoubleSide }));
  const mf = new THREE.Mesh(mergeGeometries(ferro), FERRO);
  mv.castShadow = !leve; mf.castShadow = !leve; mf.receiveShadow = true; g.add(mv, mf);
}

export function criarLocais({ cena, altura, ceu, leve = false }) {
  const g = new THREE.Group(); g.name = 'locais';
  markthalle(g, leve); sbb(g, leve, ceu);
  criarTinguely(g, leve); // fonte do Museum Tinguely, com a escultura que joga água (tinguely.js)
  criarTheaterbrunnen(g, { altura, leve }); // Tinguely-Brunnen da Theaterplatz, as dez máquinas que jogam água (theaterbrunnen.js)
  criarEscadarias(g, { leve }); // os três lances de degraus diante do Theater Basel (escadarias.js)
  // bicicletas estacionadas: rodas, quadro e guidão, em fileiras com tons e ângulos variados
  const roda = (z) => new THREE.TorusGeometry(0.33, 0.025, 4, 12).rotateY(Math.PI / 2).translate(0, 0.35, z);
  const parte = (w, h, d, x, y, z, rx = 0) => new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z);
  const geo = mergeGeometries([roda(0.52), roda(-0.52), parte(0.04, 0.04, 1.0, 0, 0.58, 0, -0.25), parte(0.04, 0.45, 0.04, 0, 0.55, -0.2, 0.3), parte(0.45, 0.03, 0.03, 0, 0.95, 0.42), parte(0.1, 0.04, 0.22, 0, 0.84, -0.22)]);
  const filas = [[-212, 1051.5, -140, 1051.5, 0.75], [-2, 1146, 60, 1146, 0.65], [-2, 1163, 60, 1163, 0.65], [66, 1150, 66, 1166, 0.7]];
  const pos = []; for (const [ax, az, bx, bz, passo] of filas) { const L = Math.hypot(bx - ax, bz - az); for (let s = 0; s < L; s += passo) if (Math.sin(s * 12.9898 + ax) > -0.55) pos.push([ax + (bx - ax) * s / L, az + (bz - az) * s / L, Math.atan2(bz - az, bx - ax)]); }
  const n = leve ? Math.floor(pos.length / 2) : pos.length;
  const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.4 }), n);
  const CORES = ['#1d1d1d', '#2f4a6b', '#7a1d1d', '#d8d4cc', '#2f6b3a', '#8a8a88', '#c8a020', '#1d1d1d'].map((c) => new THREE.Color(c));
  const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), um = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  for (let i = 0; i < n; i++) { const [x, z, a] = pos[leve ? i * 2 : i]; q.setFromAxisAngle(Y, a + Math.PI / 2 + Math.sin(i * 7.1) * 0.12); im.setMatrixAt(i, mt.compose(p.set(x, altura(x, z), z), q, um)); im.setColorAt(i, CORES[i % CORES.length]); }
  im.castShadow = !leve; im.receiveShadow = true; g.add(im);
  cena.add(g);
  // a e-bike (jogo.js) que encosta numa delas derruba a bicicleta, que tomba de lado em 0,4 s e puxa as vizinhas da
  // fileira, uma atrás da outra (dominó, 90 ms cada); ficam no chão 25 s e voltam a ficar de pé
  const caida = new Float64Array(n), base = [], lado = new Float32Array(n), X = new Float32Array(n), Z = new Float32Array(n);
  for (let i = 0; i < n; i++) { const [x, z, a] = pos[leve ? i * 2 : i]; X[i] = x; Z[i] = z; base.push({ a: a + Math.PI / 2 + Math.sin(i * 7.1) * 0.12, y: altura(x, z) }); }
  const qT = new THREE.Quaternion(), F = new THREE.Vector3(0, 0, 1);
  let raf = 0;
  const anima = () => {
    raf = 0; const agora = performance.now(); let segue = false;
    for (let i = 0; i < n; i++) {
      if (!caida[i]) continue;
      const t = (agora - caida[i]) / 1000;
      if (t < 0) { segue = true; continue; }
      const k = t > 25 ? Math.max(0, 1 - (t - 25) / 0.6) : Math.min(1, t / 0.4), e = k * k * (3 - 2 * k);
      q.setFromAxisAngle(Y, base[i].a); qT.setFromAxisAngle(F, lado[i] * e * 1.45); q.multiply(qT);
      im.setMatrixAt(i, mt.compose(p.set(X[i], base[i].y + 0.04 * e, Z[i]), q, um));
      if (t > 25.6) caida[i] = 0; else segue = true;
    }
    im.instanceMatrix.needsUpdate = true;
    if (segue) raf = requestAnimationFrame(anima);
  };
  function derruba(x, z, r, fx, fz) {
    let k = 0; const agora = performance.now();
    for (let i = 0; i < n; i++) {
      if (caida[i] || Math.hypot(X[i] - x, Z[i] - z) > r + 0.35) continue;
      caida[i] = agora; k++;
      // tomba para o lado para onde a e-bike empurra; as vizinhas, em cadeia pela fileira
      const a = base[i].a, ladoX = Math.cos(a), ladoZ = -Math.sin(a); lado[i] = fx * ladoX + fz * ladoZ >= 0 ? -1 : 1;
      for (let d = 1, j = i; d < 8; d++) {
        const prox = [j - 1, j + 1].find((v) => v >= 0 && v < n && !caida[v] && Math.hypot(X[v] - X[j], Z[v] - Z[j]) < 1.6);
        if (prox == null) break;
        caida[prox] = agora + d * 90; lado[prox] = lado[i]; j = prox;
      }
    }
    if (k && !raf) raf = requestAnimationFrame(anima);
    return k;
  }
  return { g, bicicletas: n, derruba };
}
