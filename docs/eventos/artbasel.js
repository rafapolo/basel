// Art Basel (docs/eventos.js): a feira de arte de 15 a 21 de junho, das 10h às 21h, na Messeplatz (Kleinbasel, entre a
// Halle 1, o Congress Center e a torre da Messe). A praça enche de gente que entra e sai dos pavilhões (andando entre as
// portas e as obras), faixas verticais da feira nos mastros, um toldo de entrada e duas obras grandes: um cachorro de
// balão cromado rosa (à la Koons) e uma estabile vermelha de chapas (à la Calder). Gente = modelos do vida.js.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { criarPublico, textura } from './publico.js';

export function criar({ THREE, cena, altura, leve, vida }) {
  const grupo = new THREE.Group(); grupo.name = 'evento: artbasel'; grupo.visible = false; cena.add(grupo);
  const TAU = Math.PI * 2;
  let sem = 20260615; const rnd = () => ((sem = (sem * 1664525 + 1013904223) >>> 0) / 4294967296);
  const entre = (a, b) => a + (b - a) * rnd();
  // a praça (medida na vista de cima): centro e meia-largura em x e z; as portas dos pavilhões ao norte e ao sul
  const C = { x: 870, z: -646 }, RX = 22, RZ = 25;
  const PORTAS = [{ x: 873, z: -673 }, { x: 864, z: -620 }, { x: 893, z: -640 }, { x: 848, z: -655 }];
  const chao = (x, z) => altura(x, z), OBRAS = [];

  // ---------- as obras ----------
  const matPlinto = new THREE.MeshStandardMaterial({ color: 0xe9e7e2, roughness: 0.7 });
  {
    // cachorro de balão: elipsoides juntas num material brilhante (sem mapa de ambiente: espelhado vira preto, então
    // metal parcial e uma pontinha de emissivo mantêm o rosa vivo)
    const el = (x, y, z, rx, ry, rz, rot = [0, 0, 0]) => { const g = new THREE.SphereGeometry(1, 20, 14); g.scale(rx, ry, rz); g.rotateX(rot[0]); g.rotateY(rot[1]); g.rotateZ(rot[2]); return g.translate(x, y, z); };
    const partes = [
      el(0, 1.3, 0, 0.75, 0.52, 0.52), el(-0.95, 1.2, 0, 0.6, 0.5, 0.5), el(0.85, 1.6, 0, 0.36, 0.48, 0.36, [0, 0, -0.5]),
      el(1.2, 2.05, 0, 0.52, 0.4, 0.4), el(1.75, 1.95, 0, 0.46, 0.22, 0.22), el(1.05, 2.5, 0.3, 0.2, 0.36, 0.15, [0.3, 0, 0.1]), el(1.05, 2.5, -0.3, 0.2, 0.36, 0.15, [-0.3, 0, 0.1]),
      el(0.5, 0.55, 0.3, 0.2, 0.55, 0.2), el(0.5, 0.55, -0.3, 0.2, 0.55, 0.2), el(-1.05, 0.55, 0.3, 0.2, 0.55, 0.2), el(-1.05, 0.55, -0.3, 0.2, 0.55, 0.2),
      el(-1.65, 1.7, 0, 0.22, 0.4, 0.2, [0, 0, 0.5]),
    ];
    const cao = new THREE.Mesh(mergeGeometries(partes), new THREE.MeshStandardMaterial({ color: 0xff2fa0, roughness: 0.18, metalness: 0.35, emissive: 0x520a30, emissiveIntensity: 0.6 }));
    cao.scale.setScalar(2.3); cao.castShadow = !leve;
    const x = C.x + 9, z = C.z + 8, p = new THREE.Group(), base = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.5, 5), matPlinto);
    p.position.set(x, chao(x, z), z); p.rotation.y = 0.5; base.position.y = 0.25; cao.position.y = 0.5; p.add(base, cao); grupo.add(p);
    OBRAS.push({ x, z, r: 6.5 });
  }
  {
    // estabile: três chapas vermelhas inclinadas que se encontram no alto, um aro preto e um disco, sobre base preta
    const verm = new THREE.MeshStandardMaterial({ color: 0xd8261c, roughness: 0.5, metalness: 0.15 }), preto = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.6 });
    const e = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + 0.4, pl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 9, 3.2 - k * 0.5), verm);
      pl.position.set(Math.cos(a) * 1.3, 4.3 - k * 0.3, Math.sin(a) * 1.3); pl.rotation.set(Math.sin(a) * 0.22, a, -Math.cos(a) * 0.22 - 0.1); pl.rotateY(0); pl.castShadow = !leve; e.add(pl);
    }
    const aro = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.16, 8, 28), preto); aro.position.set(0, 7.6, 0); aro.rotation.set(0.3, 0.8, 0); e.add(aro);
    const disco = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.18, 24), verm); disco.position.set(2.3, 9.2, 0.6); disco.rotation.set(1.2, 0, 0.5); e.add(disco);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.2, 0.4, 20), preto); base.position.y = 0.2; e.add(base);
    const x = C.x - 12, z = C.z - 6; e.position.set(x, chao(x, z), z); grupo.add(e); OBRAS.push({ x, z, r: 5 });
  }

  // ---------- faixas verticais da feira e o toldo da entrada ----------
  {
    const faixa = (fundo, tinta, destaque) => textura(THREE, 128, 448, (g, w, h) => {
      g.fillStyle = fundo; g.fillRect(0, 0, w, h); g.fillStyle = destaque; g.fillRect(0, h - 70, w, 70);
      g.fillStyle = tinta; g.textAlign = 'center'; g.font = '700 46px Georgia, serif'; g.fillText('Art', w / 2, 120); g.font = '700 38px Georgia, serif'; g.fillText('Basel', w / 2, 168);
      g.font = '600 15px sans-serif'; g.fillText('MESSE BASEL', w / 2, 230); g.fillText('15–21 JUNE', w / 2, 252);
    });
    const mats = [faixa('#f4f2ec', '#111', '#111'), faixa('#111', '#f4f2ec', '#ff3b2f'), faixa('#f4f2ec', '#111', '#ff3b2f'), faixa('#ffd23f', '#111', '#111')]
      .map((map) => new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
    const mastro = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.6 });
    const pontos = [];
    for (let i = 0; i < 6; i++) pontos.push([C.x - RX + 4 + i * ((RX * 2 - 8) / 5), C.z + RZ - 1, 0]);      // fileira ao sul
    for (let i = 0; i < 6; i++) pontos.push([C.x - RX + 4 + i * ((RX * 2 - 8) / 5), C.z - RZ + 1, 0]);      // fileira ao norte
    for (let i = 0; i < 3; i++) pontos.push([C.x + RX - 1, C.z - 14 + i * 14, Math.PI / 2]);
    pontos.forEach(([x, z, rot], i) => {
      const y = chao(x, z), m = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 11, 6), mastro); m.position.set(x, y + 5.5, z); grupo.add(m);
      const f = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 6.6), mats[i % mats.length]); f.position.set(x, y + 7.5, z); f.rotation.y = rot + 0.15 * Math.sin(i * 2.1); grupo.add(f);
    });
    // toldo branco sobre a porta norte, com o letreiro
    const px = PORTAS[0].x, pz = PORTAS[0].z + 3.5, py = chao(px, pz), t = new THREE.Group();
    const teto = new THREE.Mesh(new THREE.BoxGeometry(16, 0.5, 7), new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.6 })); teto.position.y = 5.5; t.add(teto);
    for (const sx of [-7.5, 7.5]) for (const sz of [-3, 3]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 5.4, 8), mastro); p.position.set(sx, 2.7, sz); t.add(p); }
    const letreiro = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.6), new THREE.MeshBasicMaterial({ map: textura(THREE, 512, 64, (g, w, h) => { g.fillStyle = '#111'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '700 44px Georgia, serif'; g.textAlign = 'center'; g.fillText('Art Basel', w / 2, 47); }) }));
    letreiro.position.set(0, 4.7, 3.6); t.add(letreiro);
    t.position.set(px, py, pz); grupo.add(t);
  }

  // ---------- gente: parados em volta das obras e das portas, e caminhantes entre as portas ----------
  const NPARADOS = leve ? 40 : 90, NANDA = leve ? 45 : 100, parados = [], ar = criarPublico(THREE, vida, NPARADOS + NANDA);
  const andantes = [];
  if (ar) {
    let i = 0;
    for (; i < NPARADOS; i++) { // anel solto em volta de uma obra (olhando para ela) ou ao redor das portas, de papo
      const o = rnd() < 0.62 ? OBRAS[Math.floor(rnd() * OBRAS.length)] : null;
      let x, z, yaw;
      if (o) { const a = rnd() * TAU, r = o.r * entre(0.85, 1.5); x = o.x + Math.cos(a) * r; z = o.z + Math.sin(a) * r; yaw = Math.atan2(o.x - x, o.z - z) + entre(-0.3, 0.3); }
      else { x = C.x + entre(-RX, RX); z = C.z + entre(-RZ, RZ); yaw = rnd() * TAU; }
      const esc = entre(0.94, 1.06); parados.push([i, x, chao(x, z), z, yaw, esc]); ar.poe(i, x, chao(x, z), z, yaw, esc);
    }
    for (let k = 0; k < NANDA; k++, i++) {
      const a = PORTAS[Math.floor(rnd() * PORTAS.length)], b = rnd() < 0.55 ? OBRAS[Math.floor(rnd() * OBRAS.length)] : PORTAS[Math.floor(rnd() * PORTAS.length)];
      andantes.push({ i, a: { x: a.x, z: a.z }, b: { x: b.x + entre(-4, 4), z: b.z + entre(-4, 4) }, u: rnd(), v: entre(1.0, 1.6), esc: entre(0.94, 1.06), espera: 0 });
    }
    ar.rolar(); grupo.add(ar.im);
  }
  const novoDestino = (w) => { // a chegada vira a nova partida; o destino é uma porta, uma obra ou um ponto da praça
    w.a = w.b; const r = rnd();
    w.b = r < 0.5 ? (() => { const p = PORTAS[Math.floor(rnd() * PORTAS.length)]; return { x: p.x + entre(-2, 2), z: p.z + entre(-1, 1) }; })()
      : r < 0.8 ? (() => { const o = OBRAS[Math.floor(rnd() * OBRAS.length)], a = rnd() * TAU; return { x: o.x + Math.cos(a) * o.r, z: o.z + Math.sin(a) * o.r }; })()
      : { x: C.x + entre(-RX, RX), z: C.z + entre(-RZ, RZ) };
    w.u = 0; w.v = entre(1.0, 1.6);
  };

  let ant = 0, nPAnt = -1;
  function atualizar(agora, e) {
    if (!ar) return;
    const dt = ant ? Math.min(0.1, Math.max(0, (agora - ant) / 1000)) : 0.016; ant = agora;
    // a praça enche do meio-dia ao fim da tarde e esvazia nas pontas do horário
    const h = e.hora, cheio = Math.min(1, Math.max(0.35, 1 - Math.abs(h - 15.5) / 8));
    const nA = Math.round(NANDA * cheio), nP = Math.round(NPARADOS * Math.max(0.5, cheio));
    for (let k = 0; k < andantes.length; k++) {
      const w = andantes[k];
      if (k >= nA) { ar.some(w.i); continue; }
      const dx = w.b.x - w.a.x, dz = w.b.z - w.a.z, L = Math.hypot(dx, dz) || 1;
      w.u += (w.v * dt) / L;
      if (w.u >= 1) novoDestino(w);
      const x = w.a.x + dx * w.u, z = w.a.z + dz * w.u;
      // entra e sai pelas portas: encolhe nos últimos/primeiros 1,5 m perto de uma porta
      const dp = Math.min(...PORTAS.map((p) => Math.hypot(p.x - x, p.z - z)));
      const esc = w.esc * (dp < 1.5 ? Math.max(0.01, dp / 1.5) : 1);
      ar.poe(w.i, x, chao(x, z), z, Math.atan2(dx, dz), esc, w.v * 1.05);
    }
    if (nP !== nPAnt) { nPAnt = nP; parados.forEach((q, k) => (k < nP ? ar.poe(...q) : ar.some(q[0]))); }
    ar.rolar();
  }
  return { grupo, atualizar, ligar(on) { grupo.visible = on; } };
}
