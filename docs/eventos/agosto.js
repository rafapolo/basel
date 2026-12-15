// 1º de agosto, a festa nacional suíça (docs/eventos.js). Na noite de 31/7 a Bundesfeier am Rhein: das 21h30 em diante a
// margem enche de gente e, de barcaças ancoradas no Reno entre a Mittlere Brücke e a Wettsteinbrücke, sobem os fogos
// (auge 23h–23h20). No dia 1º só as bandeiras: a cruz branca suíça e a de Basel nos mastros das pontes e dos cais.
// Os fogos são um pool único de partículas (Points aditivo); o clarão é um sprite aditivo, o reflexo na água um plano
// aditivo e uma única PointLight dá o brilho nas fachadas. O som dos estouros vem do trovão do ambiente-som.js.
export function criar({ THREE, cena, altura, camera, leve, vida }) {
  const grupo = new THREE.Group(); grupo.name = 'evento: agosto'; grupo.visible = false; cena.add(grupo);
  const NIVEL = 0.8, TAU = Math.PI * 2;
  let sem = 20260801; const rnd = () => ((sem = (sem * 1664525 + 1013904223) >>> 0) / 4294967296); // semente fixa: mesma cena a cada visita
  const entre = (a, b) => a + (b - a) * rnd();

  // ---------- o leito do Reno: eixo (centro da água) entre a Mittlere e a Wettstein, tirado do reno.json ----------
  const EIXO = [[21, -201], [60, -148], [100, -97.5], [145, -52], [191, -8], [240, 34], [293, 69], [344, 107], [394, 146], [446, 183], [509, 207]];
  const CL = []; // pontos a cada ~6 m: x, z, tangente, lado do Kleinbasel e do Grossbasel (cota de margem)
  for (let i = 0; i < EIXO.length - 1; i++) {
    const [ax, az] = EIXO[i], [bx, bz] = EIXO[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 6);
    for (let k = 0; k < n; k++) CL.push({ x: ax + ((bx - ax) * k) / n, z: az + ((bz - az) * k) / n, tx: (bx - ax) / L, tz: (bz - az) / L });
  }
  // margem: andando do centro para fora até a cota passar de 3,8 m (o cais fica a ~5 m, o leito a −3)
  const margem = (c, lado) => {
    const px = -c.tz * lado, pz = c.tx * lado;
    for (let w = 30; w < 190; w++) if (altura(c.x + px * w, c.z + pz * w) > 3.8) return { w, px, pz };
    return null;
  };

  // ---------- gente (os modelos do vida.js: mesma roupa de verão da cidade), parada olhando o rio ----------
  const gente = [];  // { x, y, z, ang, esc }
  const poe = (x, z, y, ang) => gente.push({ x, y, z, ang, esc: entre(0.93, 1.07) });
  for (const lado of [-1, 1]) { // −1: Kleinbasel (Oberer Rheinweg), +1: Grossbasel (Rheinbord, Pfalz)
    for (let i = 4; i < CL.length - 4; i++) {
      const c = CL[i], m = margem(c, lado); if (!m) continue;
      // mais gente perto do meio do trecho dos fogos
      const dens = (leve ? 0.45 : 0.9) * (0.7 + 0.5 * Math.sin((i / CL.length) * Math.PI));
      for (let k = 0; k < 6 * dens; k++) {
        const w = m.w + 1.2 + entre(0, 8) * (rnd() < 0.5 ? 1 : 0.4), x = c.x + m.px * w + entre(-3, 3), z = c.z + m.pz * w + entre(-3, 3), y = altura(x, z);
        if (y < 3.4 || y > 14) continue;
        poe(x, z, y, Math.atan2(-m.px, -m.pz) + entre(-0.5, 0.5)); // olha para a água
      }
    }
  }
  // as pontes: Mittlere (eixo A→B, calçadas a ±7,5 m) e Wettstein
  const PONTES = [
    { A: [-49.7, -148.3], B: [95.1, -255.6], lado: 7.5, parapeito: 9.8, dens: 0.7 },
    { A: [449.5, 299.4], B: [607, 21], lado: 11, parapeito: 11.6, dens: 0.45 } // eixo no meio das duas pistas,
  ];
  for (const P of PONTES) {
    P.L = Math.hypot(P.B[0] - P.A[0], P.B[1] - P.A[1]); P.ux = (P.B[0] - P.A[0]) / P.L; P.uz = (P.B[1] - P.A[1]) / P.L;
    P.hA = altura(...P.A) + 0.5; P.hB = altura(...P.B) + 0.5;
    P.y = (s) => P.hA + (P.hB - P.hA) * (s / P.L);
  }
  // a Wettstein: as pontas caem na água do modelo; usa a cota da calçada (a Mittlere sobe 1,2 m de ponta a ponta)
  PONTES[1].hA = PONTES[1].hB = 8.8;
  for (const P of PONTES) {
    for (let s = 6; s < P.L - 6; s += 1 / (P.dens * (leve ? 0.5 : 1))) {
      const lado = rnd() < 0.5 ? -1 : 1, off = lado * (P.lado + entre(-1.5, 1.5));
      const x = P.A[0] + P.ux * s - P.uz * off, z = P.A[1] + P.uz * s + P.ux * off;
      poe(x, z, P.y(s), Math.atan2(-P.uz * lado, P.ux * lado) + entre(-0.7, 0.7)); // de costas para a pista, olhando o rio
    }
  }
  let gentes = null;
  if (vida?.modelos?.novaGente && gente.length) {
    gentes = vida.modelos.novaGente(gente.length); gentes.name = 'agosto: gente'; gentes.count = gente.length;
    const A = gentes.geometry.attributes.aAnim, m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), eY = new THREE.Vector3(0, 1, 0);
    gente.forEach((g, i) => {
      A.setY(i, 0); // sem balançar braços e pernas: parados
      gentes.setMatrixAt(i, m.compose(v.set(g.x, g.y, g.z), q.setFromAxisAngle(eY, g.ang), s.set(g.esc, g.esc, g.esc)));
    });
    gentes.instanceMatrix.needsUpdate = A.needsUpdate = true; gentes.castShadow = false; gentes.frustumCulled = false;
    grupo.add(gentes);
  }

  // ---------- texturas ----------
  const tex = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const texGlow = tex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
  const texSuica = tex(96, 96, (g) => { g.fillStyle = '#d52b1e'; g.fillRect(0, 0, 96, 96); g.fillStyle = '#fff'; g.fillRect(40, 16, 16, 64); g.fillRect(16, 40, 64, 16); });
  // Basel-Stadt: preto e branco, com o báculo (Baselstab) preto no branco
  const texBasel = tex(128, 96, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 96); g.fillStyle = '#111'; g.fillRect(0, 48, 128, 48);
    g.strokeStyle = '#111'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(64, 44); g.lineTo(64, 12); g.arc(72, 18, 8, Math.PI, Math.PI * 0.2, true); g.stroke(); g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(64, 78); g.lineTo(64, 56); g.stroke(); });

  // ---------- bandeiras: mastros nas pontes e nos cais; a bandeira ondula no vertex shader ----------
  const mastros = []; // { x, y, z, alt, suica }
  for (const P of PONTES) {
    const passo = P === PONTES[0] ? 11 : 16;
    for (let s = 5, k = 0; s < P.L - 4; s += passo, k++) for (const lado of [-1, 1]) {
      const off = lado * P.parapeito;
      mastros.push({ x: P.A[0] + P.ux * s - P.uz * off, y: P.y(s) + 0.3, z: P.A[1] + P.uz * s + P.ux * off, alt: 5.2, suica: (k + (lado > 0 ? 1 : 0)) % 3 !== 0 });
    }
  }
  for (const lado of [-1, 1]) for (let i = 6; i < CL.length - 4; i += leve ? 6 : 4) {
    const c = CL[i], m = margem(c, lado); if (!m) continue;
    const x = c.x + m.px * (m.w + 0.8), z = c.z + m.pz * (m.w + 0.8), y = altura(x, z);
    if (y > 14) continue;
    mastros.push({ x, y, z, alt: 6.5, suica: (i / 4) % 3 !== 0 });
  }
  const bandeira = (mapa, w, h) => {
    const mat = new THREE.MeshLambertMaterial({ map: mapa, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uT = bandeira.uT;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n float f = position.x / ' + w.toFixed(2) + ';\n transformed.z += sin(uT * 5.0 + position.x * 3.0 + instanceMatrix[3].x * 0.7) * 0.16 * f;\n transformed.y -= f * 0.06;');
    };
    mat.customProgramCacheKey = () => 'agosto-bandeira';
    return { geo: new THREE.PlaneGeometry(w, h, 8, 1).translate(w / 2, 0, 0), mat };
  };
  bandeira.uT = { value: 0 };
  {
    const sM = mastros.filter((m) => m.suica), bM = mastros.filter((m) => !m.suica);
    const poste = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.07, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0x9a9a98 }), mastros.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), eY = new THREE.Vector3(0, 1, 0);
    mastros.forEach((m, i) => poste.setMatrixAt(i, m4.compose(v.set(m.x, m.y, m.z), q.identity(), s.set(1, m.alt, 1)))); poste.frustumCulled = false; grupo.add(poste);
    for (const [lista, mapa, w, h] of [[sM, texSuica, 2.0, 2.0], [bM, texBasel, 2.4, 1.6]]) {
      if (!lista.length) continue;
      const { geo, mat } = bandeira(mapa, w, h), im = new THREE.InstancedMesh(geo, mat, lista.length);
      lista.forEach((m, i) => im.setMatrixAt(i, m4.compose(v.set(m.x, m.y + m.alt - h / 2 - 0.05, m.z), q.setFromAxisAngle(eY, -0.5 + (m.x * 13.7 % 1) * 0.5 - 0.4), s.set(1, 1, 1))));
      im.frustumCulled = false; grupo.add(im);
    }
  }

  // ---------- barcaças de lançamento ----------
  const barcacas = [];
  {
    const casco = new THREE.MeshLambertMaterial({ color: 0x2c3036 }), cx = new THREE.MeshLambertMaterial({ color: 0x57606b });
    const luz = new THREE.MeshBasicMaterial({ color: 0xff3b2a });
    for (const s of [140, 320, 500]) {
      const i = Math.min(CL.length - 2, Math.round(s / 6)), c = CL[i], b = new THREE.Group();
      b.position.set(c.x + entre(-8, 8), NIVEL + 0.5, c.z + entre(-8, 8)); b.rotation.y = -Math.atan2(c.tz, c.tx);
      b.add(new THREE.Mesh(new THREE.BoxGeometry(28, 1.6, 7), casco));
      for (let k = 0; k < 6; k++) { const r = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 4), cx); r.position.set(-9 + k * 3.6, 1.4, 0); b.add(r); }
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.25, 6, 4), luz); l.position.set(13, 2.4, 3); b.add(l);
      grupo.add(b); barcacas.push(b);
    }
  }

  // ---------- fogos ----------
  const NP = leve ? 3400 : 8000;
  const pos = new Float32Array(NP * 3).fill(-9999), vel = new Float32Array(NP * 3), cor = new Float32Array(NP * 3), vid = new Float32Array(NP), idade = new Float32Array(NP), arr = new Float32Array(NP), gra = new Float32Array(NP), fase = new Float32Array(NP);
  const cor0 = new Float32Array(NP * 3);
  let ponteiro = 0;
  const geoP = new THREE.BufferGeometry(); geoP.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); geoP.setAttribute('color', new THREE.BufferAttribute(cor, 3).setUsage(THREE.DynamicDrawUsage));
  const pontos = new THREE.Points(geoP, new THREE.PointsMaterial({ size: 4, map: texGlow, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, sizeAttenuation: true }));
  pontos.frustumCulled = false; pontos.renderOrder = 5; grupo.add(pontos);
  const emite = (x, y, z, vx, vy, vz, c, t, arrasto, grav) => {
    const i = ponteiro; ponteiro = (ponteiro + 1) % NP;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    cor[i * 3] = c[0]; cor[i * 3 + 1] = c[1]; cor[i * 3 + 2] = c[2]; vid[i] = t; idade[i] = 0; arr[i] = arrasto; gra[i] = grav; fase[i] = rnd() * 50;
    cor0[i * 3] = c[0]; cor0[i * 3 + 1] = c[1]; cor0[i * 3 + 2] = c[2];
  };
  const PALETA = [[1, 0.18, 0.12], [1, 0.9, 0.6], [1, 0.72, 0.2], [0.25, 1, 0.4], [0.3, 0.55, 1], [1, 0.3, 0.7], [0.4, 0.95, 1], [1, 1, 1], [0.75, 0.35, 1]];
  const escolhe = () => PALETA[Math.floor(rnd() * PALETA.length)];
  const esfera = (x, y, z, c, n, vmax, t, arrasto = 1.6, grav = 7) => {
    for (let k = 0; k < n; k++) { // direções uniformes na esfera
      const u = rnd() * 2 - 1, a = rnd() * TAU, r = Math.sqrt(1 - u * u), v = vmax * (0.85 + rnd() * 0.15);
      emite(x, y, z, r * Math.cos(a) * v, u * v, r * Math.sin(a) * v, c, t * (0.8 + rnd() * 0.4), arrasto, grav);
    }
  };
  const anel = (x, y, z, c, n, v, t) => {
    const a0 = rnd() * TAU, incl = rnd() * 1.2, ca = Math.cos(incl), sa = Math.sin(incl);
    for (let k = 0; k < n; k++) { const a = (k / n) * TAU + a0, px = Math.cos(a) * v, py = Math.sin(a) * v; emite(x, y, z, px, py * ca, py * sa, c, t, 1.5, 6); }
  };
  const TIPOS = ['esfera', 'esfera', 'dupla', 'anel', 'salgueiro', 'esfera'];
  const explode = (x, y, z, tipo, forte) => {
    const k = leve ? 0.5 : 1, c = escolhe();
    if (tipo === 'esfera') esfera(x, y, z, c, 150 * k, 38, 2.8);
    else if (tipo === 'dupla') { esfera(x, y, z, c, 110 * k, 42, 2.8); esfera(x, y, z, escolhe(), 70 * k, 22, 2.4); }
    else if (tipo === 'anel') { anel(x, y, z, c, 70 * k, 36, 2.6); esfera(x, y, z, [1, 1, 1], 24 * k, 10, 1.6); }
    else esfera(x, y, z, [1, 0.72, 0.28], 120 * k, 30, 4.8, 2.4, 3.2); // salgueiro: dourado, cai devagar
    clarao(x, y, z, c, forte ? 1.3 : 1);
    som(x, y, z);
  };

  // ---------- clarões: sprite no céu + reflexo na água + uma PointLight que ilumina de leve as fachadas ----------
  const claroes = [], N_CL = 6, cl = [];
  const luz = leve ? null : new THREE.PointLight(0xffffff, 0, 500, 2); if (luz) { luz.visible = false; grupo.add(luz); }
  const matSprite = () => new THREE.SpriteMaterial({ map: texGlow, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
  for (let i = 0; i < N_CL; i++) {
    const sp = new THREE.Sprite(matSprite()), rf = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: texGlow, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    sp.visible = rf.visible = false; sp.renderOrder = 6; rf.renderOrder = 4; grupo.add(sp, rf); cl.push({ sp, rf, t: 99, dur: 0.6, c: [1, 1, 1], f: 1 });
  }
  let prox = 0, luzC = [1, 1, 1], luzI = 0;
  function clarao(x, y, z, c, f) {
    const o = cl[prox]; prox = (prox + 1) % N_CL;
    o.t = 0; o.dur = 0.9; o.c = c; o.f = f; o.sp.position.set(x, y, z); o.rf.position.set(x, NIVEL + 0.25, z);
    luz?.position.set(x, y, z); luzC = c;
  }
  const claroesAtualiza = (dt) => {
    let soma = 0;
    for (const o of cl) {
      if (o.t >= o.dur) { o.sp.visible = o.rf.visible = false; continue; }
      o.t += dt; const u = Math.max(0, 1 - o.t / o.dur), a = u * u;
      o.sp.visible = o.rf.visible = true;
      o.sp.scale.setScalar(18 + 30 * (1 - u) * o.f); o.sp.material.color.setRGB(o.c[0] * a * 0.5, o.c[1] * a * 0.5, o.c[2] * a * 0.5);
      o.rf.scale.setScalar(110 * o.f); o.rf.material.color.setRGB(o.c[0] * a * 0.22, o.c[1] * a * 0.22, o.c[2] * a * 0.22);
      soma += a * o.f;
    }
    if (luz) { luzI += (soma * 1.5e4 - luzI) * 0.5; luz.intensity = luzI; luz.color.setRGB(luzC[0], luzC[1], luzC[2]); luz.visible = luzI > 200; }
  };
  // o estouro soa pelo ruído do ambiente (trovão: grave e abafado, com atraso pela distância)
  let ultimoSom = 0;
  function som(x, y, z) {
    const amb = window.ambiente; if (!amb?.trovao) return;
    const agora = performance.now(); if (agora - ultimoSom < 350) return; ultimoSom = agora;
    const d = Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z);
    amb.trovao(Math.min(0.95, Math.max(0.12, d / 1400)));
  }

  // ---------- foguetes: sobem de uma barcaça, deixam um rastro dourado e estouram ----------
  const foguetes = [];
  function lanca(forte) {
    const b = barcacas[Math.floor(rnd() * barcacas.length)].position, h = entre(75, forte ? 150 : 125);
    foguetes.push({ x: b.x + entre(-9, 9), z: b.z + entre(-3, 3), y0: NIVEL + 2, h, t: 0, dur: 1.2 + h / 150, tipo: TIPOS[Math.floor(rnd() * TIPOS.length)], forte, dx: entre(-12, 12), dz: entre(-12, 12) });
  }
  function foguetes_(dt) {
    for (let i = foguetes.length - 1; i >= 0; i--) {
      const f = foguetes[i]; f.t += dt; const u = Math.min(1, f.t / f.dur), e = 1 - (1 - u) * (1 - u);
      const x = f.x + f.dx * e, y = f.y0 + f.h * e, z = f.z + f.dz * e;
      for (let k = 0; k < 2; k++) emite(x, y, z, entre(-3, 3), entre(-6, -1), entre(-3, 3), [1, 0.7, 0.3], 0.5 + rnd() * 0.3, 1, 5);
      if (u >= 1) { explode(x, y, z, f.tipo, f.forte); foguetes.splice(i, 1); }
    }
  }
  function particulas(dt, t) {
    const dec = (k) => Math.exp(-k * dt);
    for (let i = 0; i < NP; i++) {
      if (vid[i] <= 0) continue;
      idade[i] += dt; const u = idade[i] / vid[i];
      if (u >= 1) { vid[i] = 0; pos[i * 3 + 1] = -9999; cor[i * 3] = cor[i * 3 + 1] = cor[i * 3 + 2] = 0; continue; }
      const d = dec(arr[i]), j = i * 3;
      vel[j] *= d; vel[j + 2] *= d; vel[j + 1] = vel[j + 1] * d - gra[i] * dt;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      // brilho: sobe rápido, cai no fim, com cintilar no final da vida
      const f = (1 - u) * (1 - u) * (u > 0.55 ? 0.65 + 0.35 * Math.sin(t * 38 + fase[i]) : 1);
      cor[j] = cor0[j] * f; cor[j + 1] = cor0[j + 1] * f; cor[j + 2] = cor0[j + 2] * f;
    }
    geoP.attributes.position.needsUpdate = geoP.attributes.color.needsUpdate = true;
  }

  // ---------- roteiro: quando e com que força lança ----------
  let ant = 0, relogio = 0, acumulado = 0, fogos = null;
  // taxa de lançamentos por segundo (de 21h30 a 23h20; auge entre 23h e 23h20)
  const taxa = (h) => {
    if (h < 21.5 || h > 23.42) return 0;
    if (h < 23) return 0.12 + 0.5 * ((h - 21.5) / 1.5);
    if (h < 23.33) return 2.4; // o grande final
    return 0.3;
  };
  const md = (d) => { const [, m, dd] = d.split('-').map(Number); return m * 100 + dd; };
  function atualizar(agora, e) {
    const dt = ant ? Math.min(0.1, Math.max(0, (agora - ant) / 1000)) : 0.016; ant = agora; relogio += dt;
    const dia = md(e.data), hora = e.hora;
    // 31/7 à noite: fogos e multidão; 1/8 (e qualquer outra data forçada): bandeiras
    const f = dia === 731 ? hora >= 21.5 && hora <= 23.5 : dia !== 801 && hora >= 21.5 && hora <= 23.5;
    if (f !== fogos) { fogos = f; if (gentes) gentes.visible = f; for (const b of barcacas) b.visible = f; pontos.visible = f; }
    bandeira.uT.value = relogio;
    if (fogos) {
      acumulado += taxa(hora) * dt;
      while (acumulado >= 1) { acumulado -= 1; lanca(hora >= 23 && hora < 23.34); if (hora >= 23 && hora < 23.34 && rnd() < 0.5) lanca(true); }
      foguetes_(dt); claroesAtualiza(dt);
    }
    particulas(dt, relogio);
  }
  function ligar(on) { grupo.visible = on; if (!on) { fogos = null; } }
  return { grupo, atualizar, ligar };
}
