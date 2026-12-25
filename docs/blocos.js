// Blocos (2026-11-20): prédios e chão eram uma malha só cada, desenhada inteira em todo passe (a cena, as três cascatas de
// sombra e o G-buffer do GTAO), mesmo quando a cascata mais próxima cobre só uma rua. Aqui os triângulos são ordenados
// por bloco de `lado` metros e cada bloco vira uma Mesh com a própria esfera envolvente, compartilhando os mesmos buffers
// na GPU (só drawRange muda): o three descarta o que está fora de cada câmera.

// centro(t, s): escreve em s[0], s[1] o (x, z) do triângulo t. Devolve a ordem nova dos triângulos e as faixas por bloco.
export function ordenarPorBloco(nTri, centro, lado) {
  const cx = new Float32Array(nTri), cz = new Float32Array(nTri), s = [0, 0];
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity;
  for (let t = 0; t < nTri; t++) { centro(t, s); cx[t] = s[0]; cz[t] = s[1]; if (s[0] < x0) x0 = s[0]; if (s[0] > x1) x1 = s[0]; if (s[1] < z0) z0 = s[1]; }
  const nbx = Math.floor((x1 - x0) / lado) + 1, chave = new Uint32Array(nTri);
  let nb = 0;
  for (let t = 0; t < nTri; t++) { const k = Math.floor((cz[t] - z0) / lado) * nbx + Math.floor((cx[t] - x0) / lado); chave[t] = k; if (k + 1 > nb) nb = k + 1; }
  const conta = new Uint32Array(nb + 1);
  for (let t = 0; t < nTri; t++) conta[chave[t] + 1]++;
  for (let b = 0; b < nb; b++) conta[b + 1] += conta[b];
  const ordem = new Uint32Array(nTri), cur = conta.slice(0, nb);
  for (let t = 0; t < nTri; t++) ordem[cur[chave[t]]++] = t;
  const faixas = [];
  for (let b = 0; b < nb; b++) if (conta[b + 1] > conta[b]) faixas.push([conta[b], conta[b + 1] - conta[b]]);
  return { ordem, faixas };
}

// permuta um array por triângulo (k valores por triângulo) na ordem dada
export function permutar(arr, ordem, k) {
  const c = arr.slice();
  for (let i = 0; i < ordem.length; i++) { const o = ordem[i] * k, d = i * k; for (let j = 0; j < k; j++) arr[d + j] = c[o + j]; }
}

// uma Mesh por faixa [triângulo inicial, n], com os atributos (e o índice) da geometria-mãe; pos: Float32 das posições
export function malhasPorBloco(THREE, geo, material, faixas, pos, nome) {
  const idx = geo.index?.array, out = [];
  for (const [t0, n] of faixas) {
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
    if (geo.index) g.setIndex(geo.index);
    g.setDrawRange(t0 * 3, n * 3);
    const b = new THREE.Box3(), v = new THREE.Vector3();
    for (let i = t0 * 3; i < (t0 + n) * 3; i++) { const j = idx ? idx[i] : i; b.expandByPoint(v.set(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2])); }
    g.boundingBox = b; g.boundingSphere = b.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, material); m.name = nome; m.matrixAutoUpdate = false;
    out.push(m);
  }
  return out;
}

// libera a cópia em JS de um atributo depois de subir para a GPU (cores, atributos das fachadas: ~120 MB nos prédios)
export function soltarAposSubir(...attrs) { for (const a of attrs) a.onUpload(function () { this.array = null; }); }

// ---- instâncias por célula, com corte por distância (2026-12-04) ----
// Uma InstancedMesh com objetos espalhados pela cidade inteira (bancos, postes, bicicletários…) tem a esfera envolvente do
// tamanho da cidade: o three nunca a descarta e desenha os milhares de cópias em todo passe, mesmo as que viram menos de um
// pixel a 1 km. Aqui ela vira uma peça por célula de `lado` metros, cada uma com a própria esfera (o frustum descarta) e
// escondida além de `dist` metros da câmera (atualizarLOD, no laço). Devolve um Group que faz as vezes da malha original
// (.visible, .material, .name); a geometria e o material são os mesmos (compartilhados na GPU).
const LOD_ITENS = [];
// malha indexada única (trilhos, meio-fio) em blocos de `lado` m, cada um com o próprio corte e escondido além de `dist` m
// (2026-12-25): os 773 mil triângulos dos dois iam inteiros em todo passe, mesmo vistos de um beco
export function emBlocos(THREE, malha, lado = 250, dist = 800) {
  const g = malha.geometry, idx = g.index.array, pos = g.attributes.position.array;
  const { ordem, faixas } = ordenarPorBloco(idx.length / 3, (t, s) => { const a = idx[t * 3] * 3; s[0] = pos[a]; s[1] = pos[a + 2]; }, lado);
  permutar(idx, ordem, 3);
  const r = new THREE.Group(); r.name = malha.name; r.material = malha.material;
  for (const m of malhasPorBloco(THREE, g, malha.material, faixas, pos, malha.name)) { m.receiveShadow = malha.receiveShadow; m.castShadow = malha.castShadow; m.renderOrder = malha.renderOrder; m.userData.lodDist = dist; LOD_ITENS.push(m); r.add(m); }
  return r;
}
export function fatiarInstancias(THREE, im, lado = 120, dist = 400) {
  const n = im.count, m4 = new THREE.Matrix4(), v = new THREE.Vector3(), cel = new Map();
  for (let i = 0; i < n; i++) {
    im.getMatrixAt(i, m4); v.setFromMatrixPosition(m4);
    const k = `${Math.floor(v.x / lado)},${Math.floor(v.z / lado)}`;
    if (!cel.has(k)) cel.set(k, []); cel.get(k).push(i);
  }
  const g = new THREE.Group(); g.name = im.name; g.material = im.material; g.userData = im.userData;
  const c = new THREE.Color();
  for (const ids of cel.values()) {
    const p = new THREE.InstancedMesh(im.geometry, im.material, ids.length);
    ids.forEach((i, j) => { im.getMatrixAt(i, m4); p.setMatrixAt(j, m4); if (im.instanceColor) { im.getColorAt(i, c); p.setColorAt(j, c); } });
    p.castShadow = im.castShadow; p.receiveShadow = im.receiveShadow; p.customDepthMaterial = im.customDepthMaterial;
    p.renderOrder = im.renderOrder; p.name = im.name; p.matrixAutoUpdate = false;
    p.computeBoundingSphere(); p.frustumCulled = true; p.userData.lodDist = dist;
    g.add(p); LOD_ITENS.push(p);
  }
  im.dispose?.();
  return g;
}
// liga e desliga as peças pela distância da câmera à esfera de cada uma; só quando a câmera anda 10 m (ou a cada 0,5 s)
const camAntLOD = { x: 1e9, y: 0, z: 0, t: 0 };
export function atualizarLOD(camera, agora = performance.now()) {
  const p = camera.position, dx = p.x - camAntLOD.x, dy = p.y - camAntLOD.y, dz = p.z - camAntLOD.z;
  if (dx * dx + dy * dy + dz * dz < 100 && agora - camAntLOD.t < 500) return false;
  camAntLOD.x = p.x; camAntLOD.y = p.y; camAntLOD.z = p.z; camAntLOD.t = agora;
  let mudou = false;
  for (const m of LOD_ITENS) {
    const s = m.boundingSphere ?? m.geometry.boundingSphere, ex = s.center.x - p.x, ey = s.center.y - p.y, ez = s.center.z - p.z;
    const vis = Math.sqrt(ex * ex + ey * ey + ez * ez) - s.radius < m.userData.lodDist;
    if (m.visible !== vis) { m.visible = vis; mudou = true; }
  }
  return mudou;
}
