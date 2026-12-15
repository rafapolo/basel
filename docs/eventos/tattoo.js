// Basel Tattoo (docs/eventos.js): o festival de bandas militares, de 17 a 26 de julho, das 17h às 23h30, no Kasernenhof
// (Kleinbasel, junto ao Reno): o pátio vira arena, com a Kaserne ao norte como pano de fundo e arquibancadas cobertas em
// U (oeste, leste e sul) cheias de público. Duas bandas em bloco marcham em volta do pátio (a de casaco vermelho e
// chapéu de pele, e a de túnica branca e capacete), holofotes varrem a arena à noite e um letreiro brilha no alto.
// Gente = modelos do vida.js; luz = feixes e clarões aditivos e uma única PointLight sobre a arena.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { criarPublico, textura, texGlow } from './publico.js';

export function criar({ THREE, cena, altura, leve, vida }) {
  const grupo = new THREE.Group(); grupo.name = 'evento: tattoo'; grupo.visible = false; cena.add(grupo);
  const TAU = Math.PI * 2;
  let sem = 20260717; const rnd = () => ((sem = (sem * 1664525 + 1013904223) >>> 0) / 4294967296);
  const entre = (a, b) => a + (b - a) * rnd();

  // ---------- o pátio: centro, eixos (a ao longo do pátio, b para o sul, longe do edifício) e meia-medida ----------
  const O = { x: 32, z: -515.5 }, U = { x: 0.905, z: -0.426 }, N = { x: 0.426, z: 0.905 }, HA = 21, HB = 25;
  const Y0 = altura(O.x, O.z);
  const mundo = (a, b) => [O.x + U.x * a + N.x * b, O.z + U.z * a + N.z * b];
  const ROT = Math.atan2(U.x, U.z); // yaw que leva +z local para o eixo u
  // grupo local: tudo o que é geometria fica aqui, em coordenadas (a, y, b) do pátio; x do grupo = a, z = b
  const L = new THREE.Group(); L.position.set(O.x, Y0, O.z); L.rotation.y = Math.atan2(-U.z, U.x); grupo.add(L); grupo.updateMatrixWorld(true); // matriz pronta: localToWorld abaixo
  // (rotation.y leva +x para (cos, −sin) em x,z: com ry = atan2(−Uz, Ux) o +x local cai em U e o +z local em N)

  const MAT = {
    degrau: new THREE.MeshStandardMaterial({ color: 0x5b6068, roughness: 0.85 }),
    teto: new THREE.MeshStandardMaterial({ color: 0xb9bdc3, roughness: 0.6, side: THREE.DoubleSide }),
    pilar: new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.5, metalness: 0.4 }),
    piso: new THREE.MeshStandardMaterial({ color: 0x6d6b66, roughness: 0.95 }),
  };
  // piso do pátio (o gramado/cascalho de verdade já está no chão; só um tapete de areia clara para a arena)
  { const p = new THREE.Mesh(new THREE.PlaneGeometry(HA * 2, HB * 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8c8676, roughness: 1 })); p.position.y = 0.06; p.receiveShadow = true; L.add(p); }

  // ---------- arquibancadas em U ----------
  const FILAS = 6, PASSO_F = 0.95, ALT_F = 0.5, FOLGA = 1.5;
  const bancadas = [ // dentro: direção para o pátio; t: tangente; ini/fim: extensão no eixo tangente; borda: onde a primeira fila começa
    { nome: 'oeste', out: [-1, 0], t: [0, 1], ini: -HB, fim: HB, borda: HA },
    { nome: 'leste', out: [1, 0], t: [0, 1], ini: -HB, fim: HB, borda: HA },
    { nome: 'sul', out: [0, 1], t: [1, 0], ini: -HA - FILAS * PASSO_F - FOLGA, fim: HA + FILAS * PASSO_F + FOLGA, borda: HB },
  ];
  const caixas = [], pessoas = []; // pessoas: [a, y, b, yawLocal]
  const espaco = leve ? 1.5 : 1.0;
  for (const B of bancadas) {
    const len = B.fim - B.ini, cx = (B.ini + B.fim) / 2;
    for (let r = 0; r < FILAS; r++) {
      const d = FOLGA + r * PASSO_F + PASSO_F / 2, h = 0.7 + r * ALT_F;
      const g = new THREE.BoxGeometry(B.out[0] ? PASSO_F : len, h, B.out[0] ? len : PASSO_F);
      g.translate(B.out[0] ? B.out[0] * (B.borda + d) : cx, h / 2, B.out[1] ? B.out[1] * (B.borda + d) : cx);
      caixas.push(g);
      const n = Math.floor(len / espaco);
      for (let k = 0; k < n; k++) {
        if (rnd() < 0.07) continue; // um lugar vago aqui e ali
        const s = B.ini + (k + 0.5) * (len / n) + entre(-0.15, 0.15), a = B.out[0] ? B.out[0] * (B.borda + d + 0.1) : s, b = B.out[1] ? B.out[1] * (B.borda + d + 0.1) : s;
        pessoas.push([a, h - 0.55, b, Math.atan2(-B.out[0], -B.out[1])]);
      }
    }
    // cobertura branca inclinada sobre as filas e os pilares das pontas
    const prof = FILAS * PASSO_F + 2.5, topo = 0.7 + FILAS * ALT_F + 3.3;
    const teto = new THREE.Mesh(new THREE.BoxGeometry(B.out[0] ? prof : len + 1, 0.22, B.out[0] ? len + 1 : prof), MAT.teto);
    teto.position.set(B.out[0] ? B.out[0] * (B.borda + FOLGA + prof / 2 - 1) : cx, topo, B.out[1] ? B.out[1] * (B.borda + FOLGA + prof / 2 - 1) : cx);
    // inclinação: mais baixo perto do pátio
    if (B.out[0]) teto.rotation.z = -B.out[0] * 0.07; else teto.rotation.x = B.out[1] * 0.07;
    L.add(teto);
    for (const s of [B.ini, B.fim, (B.ini + B.fim) / 2]) for (const dd of [FOLGA - 0.5, FOLGA + FILAS * PASSO_F + 0.5]) {
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, topo, 6), MAT.pilar);
      pil.position.set(B.out[0] ? B.out[0] * (B.borda + dd) : s, topo / 2, B.out[1] ? B.out[1] * (B.borda + dd) : s); L.add(pil);
    }
  }
  { const m = new THREE.Mesh(mergeGeometries(caixas), MAT.degrau); m.castShadow = !leve; m.receiveShadow = true; L.add(m); }

  // letreiro luminoso no alto da arquibancada sul (olhando para o pátio)
  const matLetreiro = new THREE.MeshBasicMaterial({ map: textura(THREE, 1024, 128, (g, w, h) => { g.fillStyle = '#0d0d12'; g.fillRect(0, 0, w, h); g.fillStyle = '#e63232'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
    g.fillStyle = '#f5f1e6'; g.font = '700 74px Georgia, serif'; g.textAlign = 'center'; g.fillText('BASEL TATTOO', w / 2, 88); }), color: 0xffffff });
  { const topo = 0.7 + FILAS * ALT_F + 3.3, s = new THREE.Mesh(new THREE.PlaneGeometry(26, 3.2), matLetreiro);
    s.position.set(0, topo - 1.6, HB + FOLGA + 0.2); s.rotation.y = Math.PI; L.add(s); } // a face (+z) olha para −b, ou seja, para o pátio

  // ---------- o público sentado ----------
  const bandaCfg = [ // formações: colunas × linhas, uniforme e ponto de partida na pista (0..1)
    { c: 6, l: 8, torso: '#b3161c', calca: '#15161a', chapeu: 'pele', ini: 0 },
    { c: 5, l: 7, torso: '#f1efe8', calca: '#1b2a4a', chapeu: 'capacete', ini: 0.5 },
  ];
  const nBanda = bandaCfg.reduce((s, b) => s + b.c * b.l + 1, 0);
  const pub = criarPublico(THREE, vida, pessoas.length + nBanda);
  const lw = new THREE.Vector3(), yL = L.rotation.y;
  if (pub) {
    pessoas.forEach(([a, y, b, yaw], i) => {
      lw.set(a, 0, b); L.localToWorld(lw);
      pub.poe(i, lw.x, Y0 + y, lw.z, yaw + yL + entre(-0.25, 0.25), entre(0.95, 1.06));
    });
    grupo.add(pub.im);
  }

  // ---------- bandas em formação ----------
  // pista: um retângulo de cantos arredondados (superelipse) no meio da arena, amostrado por comprimento de arco
  const PA = HA - 7, PB = HB - 9, pista = [];
  { const f = 400, pts = []; for (let k = 0; k <= f; k++) { const t = (k / f) * TAU, c = Math.cos(t), s = Math.sin(t); pts.push([PA * Math.sign(c) * Math.pow(Math.abs(c), 0.5), PB * Math.sign(s) * Math.pow(Math.abs(s), 0.5)]); }
    let acc = 0; pista.push([pts[0][0], pts[0][1], 0]); for (let k = 1; k <= f; k++) { acc += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); pista.push([pts[k][0], pts[k][1], acc]); } }
  const CIRC = pista[pista.length - 1][2];
  const naPista = (s) => { // posição e rumo (yaw local) por comprimento de arco
    s = ((s % CIRC) + CIRC) % CIRC; let lo = 0, hi = pista.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pista[m][2] <= s) lo = m; else hi = m; }
    const p = pista[lo], q = pista[Math.min(lo + 1, pista.length - 1)], u = (s - p[2]) / ((q[2] - p[2]) || 1);
    return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, Math.atan2(q[0] - p[0], q[1] - p[1])];
  };
  const membros = []; // { banda, i (índice no pub), dl (m na linha), dc (m na coluna), papel }
  let ip = pessoas.length;
  bandaCfg.forEach((B, bi) => {
    B.ini *= CIRC;
    const major = ip++; membros.push({ banda: bi, i: major, dl: 3.2, dc: 0, papel: 'major' }); pub?.veste(major, '#1a1a22', '#f1efe8');
    for (let l = 0; l < B.l; l++) for (let c = 0; c < B.c; c++) {
      const i = ip++; membros.push({ banda: bi, i, dl: -l * 1.15, dc: (c - (B.c - 1) / 2) * 1.0, papel: (c + l) % 4 === 0 ? 'tambor' : 'sopro' }); pub?.veste(i, B.torso, B.calca);
    }
  });
  // chapéus e instrumentos: uma malha instanciada cada, reposicionada junto com a banda
  const nB = membros.length;
  const chPele = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.25, 0.48, 10).translate(0, 1.96, 0), new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.95 }), nB);
  const chCap = new THREE.InstancedMesh(new THREE.ConeGeometry(0.26, 0.3, 10).translate(0, 1.86, 0), new THREE.MeshStandardMaterial({ color: 0xf4f2ea, roughness: 0.6 }), nB);
  const instr = new THREE.InstancedMesh(mergeGeometries([new THREE.CylinderGeometry(0.22, 0.22, 0.22, 12).translate(0, 0.98, 0.38), new THREE.CylinderGeometry(0.05, 0.1, 0.5, 8).rotateX(Math.PI / 2).translate(0.12, 1.4, 0.42)]), new THREE.MeshStandardMaterial({ color: 0xd9b24a, roughness: 0.3, metalness: 0.7 }), nB);
  for (const m of [chPele, chCap, instr]) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; grupo.add(m); }
  const zero = new THREE.Matrix4().makeScale(0, 0, 0), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), eY = new THREE.Vector3(0, 1, 0), s3 = new THREE.Vector3(1, 1, 1);
  const VEL = 1.4; // m/s: passo de desfile

  // ---------- luz: holofotes (feixes aditivos), clarões e uma PointLight sobre a arena ----------
  const holofotes = []; let piso;
  const texG = texGlow(THREE);
  {
    const topo = 0.7 + FILAS * ALT_F + 3.3, geo = new THREE.ConeGeometry(4, 60, 14, 1, true).translate(0, -30, 0).rotateX(-Math.PI / 2); // ponta na origem, base em +z (o lookAt aponta o +z para o alvo)
    // o feixe: fica escuro na ponta e some na base (vertex colors em modo aditivo)
    const cores = [0xfff1d0, 0xfff1d0, 0x6aa8ff, 0xff5fb8, 0xfff1d0, 0xffd27a, 0x6aa8ff, 0xff5fb8].slice(0, leve ? 4 : 8);
    const posLuz = [[-HA - 4, topo - 0.5, -HB + 2], [HA + 4, topo - 0.5, -HB + 2], [-HA - 4, topo - 0.5, HB - 2], [HA + 4, topo - 0.5, HB - 2], [-HA - 4, topo - 0.5, 0], [HA + 4, topo - 0.5, 0], [0, topo - 0.5, HB + 2], [-8, topo - 0.5, HB + 2]];
    cores.forEach((hex, k) => {
      const g = geo.clone(), n = g.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color(hex);
      for (let j = 0; j < n; j++) { const f = g.attributes.position.getZ(j) === 0 ? 1 : 0.05; /* brilha na ponta, some na base */ col[j * 3] = c.r * f; col[j * 3 + 1] = c.g * f; col[j * 3 + 2] = c.b * f; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const feixe = new THREE.Mesh(g, mat), pv = new THREE.Group(); pv.position.set(...posLuz[k]); pv.add(feixe); L.add(pv);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: texG, color: hex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, fog: false })); glow.scale.setScalar(5); glow.position.copy(pv.position); L.add(glow);
      holofotes.push({ pv, mat, glow, k, fase: rnd() * TAU, vel: entre(0.25, 0.5) });
    });
  }
  { // clarão do chão: uma mancha quente sobre a arena
    piso = new THREE.Mesh(new THREE.PlaneGeometry(HA * 2.6, HB * 2.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: texG, color: 0xffe0a8, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, fog: false }));
    piso.position.y = 0.2; L.add(piso);
  }
  const luz = new THREE.PointLight(0xffe2b0, 0, 140, 2); luz.position.set(0, 24, 0); L.add(luz);

  let ant = 0, tempo = 0;
  function atualizar(agora, e) {
    const dt = ant ? Math.min(0.1, Math.max(0, (agora - ant) / 1000)) : 0.016; ant = agora; tempo += dt;
    const nt = e.noite ?? 0;
    // luz: feixes só aparecem com o escuro; o brilho da arena já começa no fim da tarde
    for (const h of holofotes) {
      h.mat.opacity = Math.min(1, nt * 1.4) * 0.17; h.glow.material.opacity = Math.min(1, nt * 1.4);
      // o feixe varre a arena: aponta para um ponto que anda numa elipse lenta
      const ta = Math.sin(tempo * h.vel + h.fase) * (HA * 0.8), tb = Math.cos(tempo * h.vel * 0.8 + h.fase * 1.7) * (HB * 0.8);
      h.pv.lookAt(L.localToWorld(lw.set(ta, 1.5, tb)));
    }
    piso.material.opacity = 0.03 + nt * 0.16; luz.intensity = 150 + nt * 900;
    matLetreiro.color.setScalar(0.6 + 0.4 * nt);
    if (!pub) return;
    // bandas
    membros.forEach((mb, k) => {
      const B = bandaCfg[mb.banda], [pa, pb, rumo] = naPista(B.ini + tempo * VEL);
      const ca = Math.cos(rumo), sa = Math.sin(rumo); // frente = (sin, cos) no plano (a, b)
      // posição local: centro + dl ao longo da frente + dc de lado; o centro da formação fica a meio da coluna de linhas
      const meio = -(B.l - 1) * 1.15 / 2;
      const fa = Math.sin(rumo), fb = Math.cos(rumo), la = fb, lb = -fa;
      const a = pa + fa * (mb.dl - meio) + la * mb.dc, b = pb + fb * (mb.dl - meio) + lb * mb.dc;
      lw.set(a, 0, b); L.localToWorld(lw);
      const yaw = rumo + yL, esc = mb.papel === 'major' ? 1.1 : 1;
      pub.poe(mb.i, lw.x, Y0 + 0.1, lw.z, yaw, esc, VEL * 1.2);
      q4.setFromAxisAngle(eY, yaw); m4.compose(v3.set(lw.x, Y0 + 0.1, lw.z), q4, s3.set(esc, esc, esc));
      if (B.chapeu === 'pele') { chPele.setMatrixAt(k, m4); chCap.setMatrixAt(k, zero); } else { chCap.setMatrixAt(k, m4); chPele.setMatrixAt(k, zero); }
      if (mb.papel === 'major') instr.setMatrixAt(k, zero); else instr.setMatrixAt(k, m4);
    });
    pub.rolar(); chPele.instanceMatrix.needsUpdate = chCap.instanceMatrix.needsUpdate = instr.instanceMatrix.needsUpdate = true;
  }
  return { grupo, atualizar, ligar(on) { grupo.visible = on; } };
}
