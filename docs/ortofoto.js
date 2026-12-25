// Ortofoto swissIMAGE (tarefa 11): foto aérea no chão e nos telhados. Os tiles de script/ortofoto.py
// chegam aos poucos: primeiro a visão geral (~70 KB, 512 px), depois os 16 tiles de 1024 px, dos mais
// próximos da câmera aos mais distantes, todos desenhados num único canvas de 4096 px que vira textura.
// O chão e as faces de telhado (normal para cima) amostram essa textura por x, z do mundo; as paredes
// ficam de fora (a foto não vê fachada).
// A mesma foto no centro e no cantão (2026-12-06): os tiles do centro saem de script/ortofoto.py com as sombras clareadas e
// entram no shader × uOrtoK; as fotos dos quadrados do cantão (f_*.webp) e a foto grossa do chão de 30 m vêm cruas. Sem o
// mesmo tratamento, a borda do recorte virava uma emenda de dois tons. A foto é do verão de 2024: a vegetação dela (grama,
// copas) muda pela estação com a cor da grama de arvores.js, dos dois lados da borda.
// uAguaM: máscara dos rios fora do recorte (o Reno e a Wiese do OSM, entorno.json), para a água da foto, verde como a grama,
// não mudar de estação nem juntar neve (mascaraAgua, abaixo)
export const TOM = { uVegCor: { value: [0.18, 0.24, 0.05] }, uVegK: { value: 0 }, uAguaM: { value: null }, uAguaRet: { value: [0, 0, 0, 0] } };
const GLSL_TOM = `uniform vec3 uVegCor; uniform float uVegK; uniform sampler2D uAguaM; uniform vec4 uAguaRet;
float aguaM(vec2 p) { vec2 u = (p - uAguaRet.xy) * uAguaRet.zw; return u.x > 0.0 && u.y > 0.0 && u.x < 1.0 && u.y < 1.0 ? texture2D(uAguaM, u).r : 0.0; }
vec3 vegEstacao(vec3 c, float agua) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float veg = smoothstep(0.06, 0.24, (c.g - max(c.r, c.b)) / max(c.g, 1e-3)) * (1.0 - agua);
  return mix(c, uVegCor * (l / max(dot(uVegCor, vec3(0.2126, 0.7152, 0.0722)), 1e-3)), veg * uVegK);
}
// clareia_sombras de script/ortofoto.py (em sRGB aproximado): a curva que os tiles do centro já trazem assada
vec3 clareiaFoto(vec3 c) {
  vec3 s = pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
  float l = dot(s, vec3(0.299, 0.587, 0.114));
  return pow(clamp(s * (0.12 + 0.88 * pow(l, 0.62)) / max(l, 1e-3), 0.0, 1.0), vec3(2.2));
}`;
// cor e força da troca pela data: a grama de arvores.js (parda no inverno, verde vivo na primavera, seca no alto verão,
// amarelada no outono); no verão a foto fica como está
const GRAMA = { primavera: [0x5c, 0x9a, 0x36], verao: [0x75, 0x8a, 0x3e], outono: [0x8f, 0x8b, 0x45], inverno: [0x8c, 0x8a, 0x62] };
export function tomEstacao(data) {
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const [a, m, d] = data.split('-').map(Number), doy = Math.round((Date.UTC(a, m - 1, d) - Date.UTC(a, 0, 0)) / 86400000);
  const pri = ss(75, 110, doy) * (1 - ss(165, 200, doy)), seco = ss(180, 215, doy) * (1 - ss(250, 270, doy));
  const out = ss(260, 300, doy) * (1 - ss(330, 355, doy)), inv = Math.min(1, doy < 75 || doy > 330 ? 1 : (1 - ss(60, 100, doy)) + ss(320, 345, doy));
  const lin = (v) => ((v / 255) <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), cor = GRAMA.verao.map(lin);
  const lerp = (alvo, t) => alvo.map(lin).forEach((v, i) => { cor[i] += (v - cor[i]) * t; });
  lerp(GRAMA.primavera, pri); lerp(GRAMA.outono, Math.max(out, 0.35 * seco)); lerp(GRAMA.inverno, inv * 0.85);
  TOM.uVegCor.value = cor;
  TOM.uVegK.value = Math.max(0.75 * inv, 0.6 * out, 0.25 * seco, 0.2 * pri);
}

export function criaOrtofoto(THREE, renderer, controls, base = 'data/ortofoto/') {
  const vazio = new THREE.DataTexture(new Uint8Array([200, 190, 170, 255]), 1, 1);
  vazio.needsUpdate = true;
  const vazio0 = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); vazio0.needsUpdate = true;
  TOM.uAguaM.value ??= vazio0;
  const U = {
    uOrto: { value: vazio },
    uOrtoRet: { value: new THREE.Vector4(0, 0, 1, 1) }, // x0, z0, 1/largura, 1/profundidade
    uOrtoChao: { value: 0 }, uOrtoTelhado: { value: 0 }, uOrtoK: { value: 0.78 },
    uGrossa: { value: vazio0 }, uGrossaRet: { value: new THREE.Vector4(0, 0, 0, 0) }, // foto grossa do cantão (grossa)
  };
  let pronto = false;
  const DECL = `uniform sampler2D uOrto; uniform vec4 uOrtoRet; uniform float uOrtoChao; uniform float uOrtoTelhado; uniform float uOrtoK;\n${GLSL_TOM}`;
  // vies: níveis de mipmap a mais; a foto borrada de propósito dá só a cor do lugar, sem carros, sombras e riscos esticados
  const amostra = (p, vies = '0.0') => `texture2D(uOrto, (${p} - uOrtoRet.xy) * uOrtoRet.zw, ${vies}).rgb * uOrtoK`;

  function encadeia(mat, fn, nome) {
    const ant = mat.onBeforeCompile;
    const chave = mat.customProgramCacheKey?.bind(mat);
    // os closures abaixo têm o mesmo texto: sem chave própria o three reaproveitaria um programa pelo outro
    mat.customProgramCacheKey = () => `orto-${nome}-${chave?.() ?? ant?.toString() ?? ''}`;
    mat.onBeforeCompile = (s, r) => { ant?.(s, r); Object.assign(s.uniforms, U, TOM); fn(s); };
    mat.needsUpdate = true;
  }

  return {
    // chão: a malha do relevo tem os vértices em coordenadas de mundo
    chao(malha) {
      encadeia(malha.material, (s) => {
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vOrtoP; varying float vOrtoY;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOrtoP = position.xz; vOrtoY = position.y;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec2 vOrtoP; varying float vOrtoY; ${DECL}`)
          // na altura dos olhos, perto da câmera, a foto aérea vira mancha: carros, guarda-sóis das barracas e as sombras da
          // hora da foto deitados no chão. Ali o calçamento desenhado (chao.js) pesa mais; de longe ou do alto, a foto inteira
          .replace('#include <color_fragment>', `#include <color_fragment>
  { float baixo = 1.0 - smoothstep(6.0, 30.0, cameraPosition.y - vOrtoY);
    float perto = 1.0 - smoothstep(30.0, 140.0, length(vec3(vOrtoP.x, vOrtoY, vOrtoP.y) - cameraPosition));
    vec3 foto = vegEstacao(${amostra('vOrtoP', '3.5 * baixo * perto')}, aguaM(vOrtoP));
    // pedra e asfalto na sombra da foto saíam roxos e azulados: onde não é planta, a foto perde quase toda a cor
    { float lf = dot(foto, vec3(0.299, 0.587, 0.114)), vf = smoothstep(0.02, 0.1, (foto.g - max(foto.r, foto.b)) / max(foto.g, 1e-3));
      foto = mix(mix(foto, vec3(lf) * vec3(1.04, 1.0, 0.94), 0.75), foto, max(vf, aguaM(vOrtoP))); }
    // fica a cor média da foto (o tom da praça), sem o desenho das manchas
    float lum = dot(foto, vec3(0.299, 0.587, 0.114)), lumC = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    vec3 suave = mix(diffuseColor.rgb * clamp(lum / max(lumC, 0.02), 0.85, 1.15), foto * 0.92, 0.35); // um terço do tom da foto: grama verde, pedra cinza
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(foto, suave, 0.85 * baixo * perto), uOrtoChao); }`);
      }, 'chao');
    },
    // prédios: só as faces com normal para cima (telhados), no ramo "de pé" (não nos lotes pálidos)
    telhados(mat) {
      encadeia(mat, (s) => {
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>\n${DECL}`)
          .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 nO = normalize(cross(dFdx(vMundo), dFdy(vMundo)));
    float teto = step(0.4, abs(nO.y)) * uOrtoTelhado;
    if (teto > 0.0) {
      // a foto não é ortho verdadeira: no telhado inclinado entram a sombra azulada do vizinho e o pátio ao lado.
      // Sombra da foto sem o azul; água inclinada puxada para a cor de telha do vértice (mantendo a luz da foto);
      // telhado plano fica com a foto (cascalho, claraboias, painéis)
      float inclinado = 1.0 - smoothstep(0.93, 0.98, abs(nO.y));
      vec3 foto = ${amostra('vMundo.xz', 'mix(2.2 * (1.0 - smoothstep(60.0, 260.0, length(vMundo - cameraPosition))), 3.0, inclinado)')}; // na água inclinada a foto nítida vinha em riscos e manchas de camuflagem (2026-12-25)
      float lum = dot(foto, vec3(0.299, 0.587, 0.114));
      foto = mix(foto, vec3(lum) * vec3(1.06, 0.98, 0.9), (1.0 - smoothstep(0.08, 0.3, lum)) * 0.7);
      // copa de árvore vizinha que a foto deita sobre o telhado: verde vira cinza quente
      foto = mix(foto, vec3(lum) * vec3(1.04, 1.0, 0.94), smoothstep(0.015, 0.08, foto.g - max(foto.r, foto.b)) * 0.8);
      // a foto já traz o sol dela, e com a luz da cena por cima cascalho e manta saíam brancos e lilases (2026-12-25): o claro
      // é comprimido até ~0,30 (cascalho, concreto velho) e o que é quase cinza vira cinza quente; painéis e plantas ficam
      { float l2 = dot(foto, vec3(0.299, 0.587, 0.114)), croma = max(foto.r, max(foto.g, foto.b)) - min(foto.r, min(foto.g, foto.b));
        foto = mix(vec3(l2) * vec3(1.05, 1.0, 0.93), foto, smoothstep(0.12, 0.4, croma / max(l2, 0.02)));
        foto *= 0.30 * (1.0 - exp(-l2 / 0.30)) / max(l2, 0.01); }
      // água inclinada: a cor é da telha do prédio (vértice); da foto fica só a luz e a sombra (o pátio e o vizinho
      // que a foto deita no telhado somem). Manchas de idade e musgo nas águas viradas para o norte
      vec3 nC = nO.y < 0.0 ? -nO : nO;
      vec2 pT = vMundo.xz;
      float idade = 0.88 + 0.24 * fhn(pT * 0.35);
      vec3 telha = diffuseColor.rgb * idade * clamp(0.78 + 0.45 * (lum - 0.35), 0.66, 0.95);
      float musgo = smoothstep(0.15, 0.55, -nC.z) * smoothstep(0.45, 0.8, fhn(pT * 0.8) * 0.7 + 0.3 * fhn(pT * 4.0));
      telha = mix(telha, vec3(0.30, 0.31, 0.21), musgo * 0.35);
      // 2026-12-09 (o Living Utrecht): a telha só dava a luz da foto e os telhados de longe saíam num vermelho uniforme;
      // agora a cor da foto também entra (telhas novas, velhas, de ardósia, chapas), e a do vértice segura o tom
      foto = mix(foto, telha, inclinado * 0.74);
      diffuseColor.rgb = mix(diffuseColor.rgb, foto, teto);
    }
  }`);
      }, 'telhado');
    },
    // quadrado de relevo fino do cantão (cidade.js, carregarQuadrado), depois das ruas dele: a foto crua (map) recebe o
    // tratamento dos tiles do centro, antes das ruas pintadas por cima
    fotoCantao(mat) {
      encadeia(mat, (s) => {
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vFotoP;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFotoP = (modelMatrix * vec4(position, 1.0)).xz;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec2 vFotoP; ${DECL}`)
          .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb = vegEstacao(clareiaFoto(diffuseColor.rgb), aguaM(vFotoP)) * uOrtoK;');
      }, 'cantao');
    },
    // chão grosso de 30 m do cantão (cidade.js, carregarCantao): a foto grossa (script/foto_grossa_cantao.py, ~7,8 m/px)
    // pelo x, z do mundo, com o mesmo tratamento; onde ela não cobre (alfa 0), fica a cor do vértice
    grossa(mat) {
      encadeia(mat, (s) => {
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vGrossaP;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrossaP = position.xz;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec2 vGrossaP; uniform sampler2D uGrossa; uniform vec4 uGrossaRet;\n${DECL}`)
          .replace('#include <color_fragment>', `#include <color_fragment>
  { vec4 fg = texture2D(uGrossa, (vGrossaP - uGrossaRet.xy) * uGrossaRet.zw);
    diffuseColor.rgb = mix(diffuseColor.rgb, vegEstacao(clareiaFoto(fg.rgb), aguaM(vGrossaP)) * uOrtoK, step(0.5, fg.a)); }`);
      }, 'grossa');
    },
    // máscara dos rios: os triângulos de água do entorno (x, z do mundo) pintados num canvas de ~5 m/px, um pouco alargados
    // (a margem da foto e a do OSM não batem ao metro)
    mascaraAgua(pos) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let i = 0; i < pos.length; i += 3) { x0 = Math.min(x0, pos[i]); x1 = Math.max(x1, pos[i]); z0 = Math.min(z0, pos[i + 2]); z1 = Math.max(z1, pos[i + 2]); }
      x0 -= 20; z0 -= 20; x1 += 20; z1 += 20;
      const k = 0.2, cv = document.createElement('canvas'); cv.width = Math.ceil((x1 - x0) * k); cv.height = Math.ceil((z1 - z0) * k);
      const c = cv.getContext('2d'); c.fillStyle = c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.lineJoin = 'round';
      for (let i = 0; i < pos.length; i += 9) {
        c.beginPath(); c.moveTo((pos[i] - x0) * k, (pos[i + 2] - z0) * k); c.lineTo((pos[i + 3] - x0) * k, (pos[i + 5] - z0) * k); c.lineTo((pos[i + 6] - x0) * k, (pos[i + 8] - z0) * k); c.closePath(); c.fill(); c.stroke();
      }
      const tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.colorSpace = THREE.NoColorSpace; // linha 0 = menor z
      TOM.uAguaM.value = tex; TOM.uAguaRet.value = [x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)];
    },
    async carregaGrossa(g, url) {
      const tex = await new THREE.TextureLoader().loadAsync(url);
      tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 4; // linha 0 = norte = menor z
      U.uGrossa.value = tex;
      U.uGrossaRet.value.set(g.x0, g.z0, 1 / (g.nx * 1000), 1 / (g.nz * 1000));
    },
    // KTX2 (2026-11-20, script/ortofoto_ktx2.py): tiles em Basis ETC1S transcodificados para o formato comprimido da GPU
    // (ETC2 ou BC1, 4 bits por pixel; BC7 ou ASTC, 8). A foto inteira de 5120 px fica em ~18 MB de memória de vídeo, contra ~140 MB em
    // RGBA (e 5120 px também no celular, que antes ia a 4096). Os tiles entram por compressedTexSubImage2D nos níveis 0–8 de
    // uma textura comprimida alocada vazia; a geral de 512 px mostra a cidade até o último tile chegar. Sem suporte, false:
    // fica o caminho webp.
    // o carregador e a detecção de formatos (getExtension espera a GPU: ~0,5 s) ainda atrás da tela de abertura
    prepararKTX2() {
      return (this.ktx2 ??= import('three/addons/loaders/KTX2Loader.js').then(({ KTX2Loader }) => new KTX2Loader().setTranscoderPath(new URL('data/basis/', location.href).href).detectSupport(renderer)));
    },
    // em todo lugar (?ktx2=0 desliga). Era só no celular porque o envio dos blocos travava 0,1–0,4 s por tile no Chromium;
    // remedido em 2026-11-20 (Chromium 159 e WebKit do Playwright, Metal, M4): nenhum quadro acima de 100 ms durante os 225
    // envios, enquanto o caminho webp ainda trava ~0,3 s uma vez ao montar a foto. No Mac sai BC7 (8 bits por pixel, ~35 MB
    // de memória de vídeo contra ~140 MB em RGBA); custa ~1,8 MB a mais de download, depois da abertura
    querKTX2() {
      return new URLSearchParams(location.search).get('ktx2') !== '0';
    },
    async carregaKTX2(meta) {
      const N = meta.grade, LADO = meta.lado, tam = N * LADO, NIV = 9; // nível 8: tile de 4 px, textura de 20 px (múltiplos do bloco 4×4)
      if (tam > renderer.capabilities.maxTextureSize || LADO >> (NIV - 1) < 4) return false;
      const ld = await (this.ktx2 ?? this.prepararKTX2());
      const gl = renderer.getContext();
      // o mesmo conversor de formatos do three: o enum que ele usou no texStorage2D é o que os envios por pedaço precisam
      const utils = new THREE.WebGLUtils(gl, renderer.extensions), glFormato = (t) => utils.convert(t.format, t.colorSpace);
      const fila = [];
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) fila.push({ i, j, d: Math.hypot(meta.x0 + ((i + 0.5) * (meta.x1 - meta.x0)) / N - controls.target.x, meta.z0 + ((j + 0.5) * (meta.z1 - meta.z0)) / N - controls.target.z) });
      fila.sort((a, b) => a.d - b.d);
      // o primeiro tile decide o formato (e se a GPU aceita); a geral de 512 px entra enquanto isso
      const [primeiro, geral] = await Promise.all([ld.loadAsync(base + `t_${fila[0].i}_${fila[0].j}.ktx2`), fetch(base + 'geral.webp').then((r) => r.blob()).then((b) => createImageBitmap(b))]);
      const fmt = glFormato(primeiro);
      if (!fmt || primeiro.mipmaps.length < NIV) { primeiro.dispose(); ld.dispose(); return false; }
      const texG = new THREE.Texture(geral); texG.colorSpace = THREE.SRGBColorSpace; texG.flipY = false; texG.anisotropy = 4; texG.needsUpdate = true;
      U.uOrto.value = texG;
      U.uOrtoRet.value.set(meta.x0, meta.z0, 1 / (meta.x1 - meta.x0), 1 / (meta.z1 - meta.z0));
      U.uOrtoChao.value = 1; U.uOrtoTelhado.value = 1;
      pronto = true;
      // a grande: só alocada (dataReady = false: o three faz o texStorage2D e não envia nada)
      const niveis = []; for (let l = 0; l < NIV; l++) niveis.push({ data: null, width: tam >> l, height: tam >> l });
      const tex = new THREE.CompressedTexture(niveis, tam, tam, primeiro.format, primeiro.type);
      tex.colorSpace = primeiro.colorSpace; tex.flipY = false; tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      tex.source.dataReady = false; tex.needsUpdate = true;
      renderer.initTexture(tex);
      const glt = renderer.properties.get(tex).__webglTexture;
      if (!glt) { tex.dispose(); primeiro.dispose(); ld.dispose(); return false; }
      const sobe = (t, i, j) => {
        renderer.state.bindTexture(gl.TEXTURE_2D, glt);
        for (let l = 0; l < NIV; l++) { const m = t.mipmaps[l]; gl.compressedTexSubImage2D(gl.TEXTURE_2D, l, (i * LADO) >> l, (j * LADO) >> l, m.width, m.height, fmt, m.data); }
        t.dispose();
      };
      // um tile por quadro, numa fila só (vários envios de uma vez enchiam o buffer de transferência e travavam o quadro)
      const quadro = () => new Promise((ok) => requestAnimationFrame(ok));
      let vez = quadro();
      const envia = (t, i, j) => (vez = vez.then(quadro).then(() => sobe(t, i, j)));
      envia(primeiro, fila[0].i, fila[0].j); fila.shift();
      let feitos = 1;
      const trabalha = async () => { while (fila.length) { const { i, j } = fila.shift(); await envia(await ld.loadAsync(base + `t_${i}_${j}.ktx2`), i, j); feitos++; } };
      await Promise.all([trabalha(), trabalha(), trabalha()]);
      await vez;
      U.uOrto.value = tex; texG.dispose(); geral.close?.(); ld.dispose();
      window.ortofotoTiles = feitos; window.ortofotoFormato = primeiro.format;
      return true;
    },
    async carrega() {
      const meta = await fetch(base + 'ortofoto.json').then((r) => r.json());
      const N = meta.grade, LADO = meta.lado;
      if (this.querKTX2() && (await this.carregaKTX2(meta).catch((e) => { console.warn('ortofoto KTX2:', e); return false; }))) return;
      // 5120 px fora do modo leve (o recorte de 3,4 km a 4096 px ficava com 0,83 m/px); celular e modo leve seguem em 4096
      const leve = new URLSearchParams(location.search).get('leve') === '1' || matchMedia('(pointer:coarse)').matches;
      const tam = Math.min(N * LADO, renderer.capabilities.maxTextureSize, leve ? 4096 : 5120);
      const k = tam / (N * LADO);
      // sem canvas (eram 105 MB na memória e, a cada rajada de tiles, a textura inteira subia de novo: ~0,4 s de quadro
      // travado): a foto geral vira a textura de uma vez e cada tile é copiado pela GPU só no seu pedaço, já no tamanho
      // final, reduzido fora da thread principal pelo createImageBitmap
      // tiles decodificados num worker (pixels crus, transferidos): o ImageBitmap ia para a GPU decodificando na hora, e cada
      // envio travava o quadro por 60–230 ms; sem OffscreenCanvas, o caminho antigo
      const tw = typeof OffscreenCanvas === 'function' && typeof Worker === 'function' ? new Worker(URL.createObjectURL(new Blob([`onmessage = async (e) => {
  const { id, url, w } = e.data;
  try {
    const bmp = await createImageBitmap(await (await fetch(url)).blob(), w ? { resizeWidth: w, resizeHeight: w, resizeQuality: 'high' } : {});
    const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
    const d = x.getImageData(0, 0, bmp.width, bmp.height).data.buffer;
    postMessage({ id, width: bmp.width, height: bmp.height, px: d }, [d]);
  } catch (err) { postMessage({ id, erro: String(err) }); }
};`], { type: 'text/javascript' }))) : null;
      const esperando = new Map(); let nId = 0;
      if (tw) tw.onmessage = (e) => { const f = esperando.get(e.data.id); esperando.delete(e.data.id); e.data.erro ? f.no(e.data.erro) : f.ok(e.data); };
      const pixels = (nome, w) => (tw ? new Promise((ok, no) => { const id = nId++; esperando.set(id, { ok, no }); tw.postMessage({ id, url: new URL(base + nome, location.href).href, w }); }) : img(nome, w));
      const img = (nome, w) => fetch(base + nome).then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(w ? { resizeWidth: w, resizeHeight: w, resizeQuality: 'high' } : {}) })); // sem conversão no envio
      // a textura grande nasce vazia na GPU (FramebufferTexture: só aloca) e recebe a foto geral de 512 px esticada pela própria
      // GPU; antes eram 105 MB montados num canvas e enviados de uma vez
      const geral = await img('geral.webp');
      const tex = new THREE.FramebufferTexture(tam, tam);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false; // linha 0 = norte = v 0 (z mínimo)
      tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      renderer.initTexture(tex);
      const gl = renderer.getContext(), glTex = () => renderer.properties.get(tex).__webglTexture;
      // cópia na GPU (blitFramebuffer) de uma textura pequena para um retângulo da grande: entra na fila de comandos, sem a
      // espera que o texSubImage2D direto na textura em uso causava (até 0,2 s por tile no ANGLE/Metal)
      const fl = gl.createFramebuffer(), fd = gl.createFramebuffer();
      const blit = (bmp, x, y, w, h) => {
        const t = bmp.px ? new THREE.DataTexture(new Uint8Array(bmp.px), bmp.width, bmp.height) : new THREE.Texture(bmp); t.magFilter = THREE.LinearFilter; t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
        renderer.initTexture(t);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fl); gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, renderer.properties.get(t).__webglTexture, 0);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fd); gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, glTex(), 0);
        gl.blitFramebuffer(0, 0, bmp.width, bmp.height, x, y, x + w, y + h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
        renderer.resetState();
        t.dispose(); bmp.close?.();
      };
      blit(geral, 0, 0, tam, tam);
      renderer.state.bindTexture(gl.TEXTURE_2D, glTex()); gl.generateMipmap(gl.TEXTURE_2D);
      U.uOrto.value = tex;
      U.uOrtoRet.value.set(meta.x0, meta.z0, 1 / (meta.x1 - meta.x0), 1 / (meta.z1 - meta.z0));
      U.uOrtoChao.value = 1;
      U.uOrtoTelhado.value = 1;
      pronto = true;
      const subir = (bmp, x, y) => { if (glTex()) { blit(bmp, x, y, bmp.width, bmp.height); pendente = true; } };
      // mipmaps refeitos na GPU no máximo a cada 300 ms (não a cada tile)
      let pendente = false;
      const mip = setInterval(() => { if (!pendente) return; pendente = false; const glt = renderer.properties.get(tex).__webglTexture; if (glt) { renderer.state.bindTexture(gl.TEXTURE_2D, glt); gl.generateMipmap(gl.TEXTURE_2D); } }, 300);

      // tiles de 1024 px, do mais perto do alvo da câmera ao mais longe
      const alvo = controls.target;
      const larg = (meta.x1 - meta.x0) / N, prof = (meta.z1 - meta.z0) / N;
      const fila = [];
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const d = Math.hypot(meta.x0 + (i + 0.5) * larg - alvo.x, meta.z0 + (j + 0.5) * prof - alvo.z);
        fila.push({ i, j, d });
      }
      fila.sort((a, b) => a.d - b.d);
      let feitos = 0;
      const um = async ({ i, j }) => {
        const x0 = Math.round(i * LADO * k), y0 = Math.round(j * LADO * k), w = Math.round((i + 1) * LADO * k) - x0;
        const b = await pixels(`t_${i}_${j}.webp`, w === LADO ? 0 : w);
        subir(b, x0, y0);
        feitos++;
      };
      // 3 downloads em paralelo, sem competir com a abertura
      const trabalha = async () => { while (fila.length) await um(fila.shift()); };
      await Promise.all([trabalha(), trabalha(), trabalha()]);
      setTimeout(() => { clearInterval(mip); gl.deleteFramebuffer(fl); gl.deleteFramebuffer(fd); tw?.terminate(); }, 400);
      window.ortofotoTiles = feitos;
    },
  };
}
