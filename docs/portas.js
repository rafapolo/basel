// Portas (tarefa 25): um nó `entrance=*` do OSM por porta, colada na parede mais próxima (docs/data/portas.json, script/portas.py).
// Folha de madeira escura/verde/marrom (ou metal, ou vidro de loja), moldura de arenito vermelho nos prédios antigos, degrau,
// portão largo para garagem e serviço, bandeira de vidro e puxador nas principais, e uma lâmpada acesa de noite acima delas.
// Tudo em InstancedMesh fatiada por distância (blocos.js). A folha fica 4 cm à frente da moldura e a moldura 3 cm à frente da
// parede, para não brigar (z-fighting) com a pele do prédio. As portas pintadas pelo shader de fachadas.js continuam lá: onde
// uma cai ao lado de uma porta real, o prédio fica com duas.
// criarPortas({ cena, altura, ceu, U, leve, cotaPonte, base }) -> { grupo, estat }
import * as THREE from 'three';
import { fatiarInstancias } from './blocos.js';

const hash = (i) => { let x = Math.imul(i + 1, 0x9e3779b1); x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); return ((x ^ (x >>> 13)) >>> 0) / 4294967296; };
const MADEIRAS = ['#3b2a1e', '#4a3424', '#2f4a36', '#1f3a2c', '#5a3a26', '#6b4a2e', '#2b2f3a', '#7a2f26'];
const ARENITO = ['#a4503c', '#9a3b2e', '#b0604a'], REBOCO = ['#cfc8bb', '#b9b4a8', '#9d9a92', '#ddd6c6'];
const PORTAO = ['#6e7377', '#8b8f8c', '#4b5d52', '#a0a39f'], METAL = ['#5d6366', '#7a7f80'];

export async function criarPortas({ cena, altura, ceu, U, leve = false, cotaPonte = () => null, base = 'data/' }) {
  const D = await fetch(base + 'portas.json').then((r) => r.json());
  const grupo = new THREE.Group(); grupo.name = 'portas'; cena.add(grupo);
  const estat = { portas: D.n };
  const noChao = (x, z) => cotaPonte(x, z) ?? altura(x, z);

  // caixa unitária: x centrado, base em y=0, face de trás (a da parede) em z=0
  const cx = new THREE.BoxGeometry(1, 1, 1); cx.translate(0, 0.5, 0.5);
  const mat = (cor, extra = {}) => new THREE.MeshStandardMaterial({ color: cor, roughness: 0.75, metalness: 0.05, ...extra });
  const folhaM = mat(0xffffff), moldM = mat(0xffffff, { roughness: 0.9 }), degM = mat(0x9a968c, { roughness: 0.95 });
  const vidroM = mat(0x1d2a33, { roughness: 0.15, metalness: 0.6 }), pxM = mat(0xc9a14a, { roughness: 0.35, metalness: 0.8 });
  const luzM = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.5 });
  const UL = { uNoite: U?.uNoite ?? { value: 0 }, uApagao: U?.uApagao ?? { value: 0 } };
  luzM.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, UL);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNoite; uniform float uApagao;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.78, 0.5) * clamp((uNoite - 0.15) / 0.45, 0.0, 1.0) * (1.0 - uApagao) * 3.5;');
  };
  luzM.customProgramCacheKey = () => 'portas-luz';

  const grupos = { folha: [], mold: [], deg: [], vidro: [], px: [], luz: [] };
  const col = (lista, i, ofs = 0) => new THREE.Color(lista[Math.floor(hash(i * 7 + ofs) * lista.length)]);
  const p = D.p;
  for (let i = 0; i < D.n; i++) {
    const o = i * 5, x = p[o] / 10, z = p[o + 1] / 10, ang = p[o + 2] / 100, tipo = p[o + 3], antigo = p[o + 4];
    const nx = Math.sin(ang), nz = Math.cos(ang), h = hash(i);
    // cota do chão: a menor entre a da parede e a de 1 m à frente (rua mais baixa que o prédio: a porta sobe pelo degrau)
    const y = Math.min(noChao(x - nx * 0.2, z - nz * 0.2), noChao(x + nx * 1.0, z + nz * 1.0));
    let w = 1.0 + h * 0.25, hh = 2.1, deg = 0.14, mold = true, corF, vid = false;
    if (tipo === 1) { w = 1.3 + h * 0.4; hh = 2.35; }
    else if (tipo === 2) { w = 1.35 + h * 0.3; hh = 2.25; deg = 0.04; mold = false; vid = true; corF = new THREE.Color('#2b2d2e'); }
    else if (tipo === 3) { w = 2.6 + h * 1.0; hh = 2.3 + h * 0.3; deg = 0; mold = false; corF = col(PORTAO, i, 1); }
    else if (tipo === 4) { w = 1.05; hh = 2.05; deg = 0.05; mold = false; corF = col(METAL, i, 2); }
    else if (h > 0.8) { w = 0.9; hh = 2.0; }
    corF ??= col(MADEIRAS, i, 3);
    const e = { x, y, z, ang, w, hh, deg, corF };
    grupos.folha.push(e);
    if (mold) grupos.mold.push({ ...e, corM: antigo ? col(ARENITO, i, 4) : col(REBOCO, i, 5) });
    if (deg > 0.06) grupos.deg.push(e);
    if (vid) grupos.vidro.push({ ...e, vh: hh - 0.5, vw: w - 0.22, vy: 0.25 });
    if (tipo === 1) { grupos.vidro.push({ ...e, vh: 0.4, vw: w - 0.3, vy: hh - 0.45 }); grupos.luz.push(e); }
    if (tipo === 0 || tipo === 1) grupos.px.push(e);
  }

  const q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), v = new THREE.Vector3(), s3 = new THREE.Vector3();
  // ponto à frente da parede (dz, ao longo da normal) e ao lado (dx, ao longo da parede); a normal é (sen ang, cos ang)
  const pos = (e, dz, dx, dy) => v.set(e.x + Math.cos(e.ang) * dx + Math.sin(e.ang) * dz, e.y + dy, e.z - Math.sin(e.ang) * dx + Math.cos(e.ang) * dz);
  function instanciar(nome, lista, material, f, { cores = false, dist = 130 } = {}) {
    if (!lista.length) return;
    const im = new THREE.InstancedMesh(cx, material, lista.length);
    lista.forEach((e, i) => {
      const { dz, dx = 0, dy = 0, sx, sy, sz, cor } = f(e);
      q.setFromAxisAngle(UP, e.ang);
      im.setMatrixAt(i, m4.compose(pos(e, dz, dx, dy), q, s3.set(sx, sy, sz)));
      if (cores) im.setColorAt(i, cor);
    });
    im.name = 'portas_' + nome; im.castShadow = false; im.receiveShadow = !leve;
    estat[nome] = lista.length;
    grupo.add(fatiarInstancias(THREE, im, 150, dist));
  }
  // moldura de 10 cm de fundo a 3 cm da parede; folha de 7 cm, saindo 4 cm à frente da moldura
  instanciar('moldura', grupos.mold, moldM, (e) => ({ dz: 0.03, sx: e.w + 0.34, sy: e.hh + 0.18 + e.deg, sz: 0.1, cor: e.corM }), { cores: true });
  instanciar('folha', grupos.folha, folhaM, (e) => ({ dz: 0.07, dy: e.deg, sx: e.w, sy: e.hh, sz: 0.07, cor: e.corF }), { cores: true });
  instanciar('degrau', grupos.deg, degM, (e) => ({ dz: 0, sx: e.w + 0.5, sy: e.deg, sz: 0.5 }));
  // vidro: loja inteira ou bandeira acima da porta principal; fica à frente da folha
  instanciar('vidro', grupos.vidro, vidroM, (e) => ({ dz: 0.14, dy: e.deg + e.vy, sx: e.vw, sy: e.vh, sz: 0.01 }));
  instanciar('puxador', grupos.px, pxM, (e) => ({ dz: 0.14, dx: e.w * 0.38, dy: e.deg + 1.0, sx: 0.04, sy: 0.22, sz: 0.05 }), { dist: 60 });
  instanciar('luz', grupos.luz, luzM, (e) => ({ dz: 0.03, dy: e.deg + e.hh + 0.32, sx: 0.28, sy: 0.12, sz: 0.14 }), { dist: 200 });
  return { grupo, estat };
}
