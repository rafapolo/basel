# 20 · Cidade inteira e peso

> Aberta em 2026-11-05.

O realismo das tarefas 11–19 só cabe se o carregamento for por partes.

- Basel-Stadt inteiro (Basel, Riehen, Bettingen) em tiles com nível de detalhe: 3D Tiles 1.1 / glTF com meshopt ou Draco,
  texturas KTX2.
- Alternativa a testar: o tileset da própria swisstopo (`https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json`
  responde 200; conferir licença, se tem textura e se dá para juntar com o ano do GWR).
- Compressão no servidor (brotli), service worker como no geoglifos.
- Orçamento: abrir em < 3 MB, 60 fps num notebook, 30 fps num celular médio.

## Feito em 2026-11-18 (bugs e peso; a cidade inteira continua aberta)

- **Malhas compactas** (`script/compacta.py`, decodificador `docs/compacta.js`): `predios.v2.bin` (vértices únicos +
  índice "marca d'água", deltas em zigzag em planos de bytes) e `terreno.v2.bin` no mesmo formato. Com o gzip do Pages:
  prédios 1,46 → 1,0 MB, terreno 1,31 → 0,73 MB. A sopa de triângulos dos prédios volta idêntica byte a byte (conferido
  em Python e no navegador); o terreno tem os mesmos triângulos, em outra ordem de vértices. Decodificar: ~10 ms cada.
- **Máscaras das ruas em WebP sem perdas** (`ruas_a.webp`, `ruas_b.webp`): 784 → 403 KB, pixels idênticos.
- Os geradores (`predios.py`, `chao.py`, `detalhes.py`) já leem e gravam o formato novo.
- **Prisma no Reno**: era o sólido 949 do swissBUILDINGS3D, a Käppelijoch (sem registro no GWR); o pé `dz` do relevo
  fino o afundava 9,35 m, porque o chão sob a ponte é o leito do rio. Agora `marcos.js` o esconde e a capela própria
  dele fica na posição do sólido (meio da ponte, s = 89,5 m).
- **Monte no Marktplatz**: não é bug do relevo. Ali o relevo real sobe de 9 para 25 m (encosta do Münsterhügel atrás da
  Rathaus), com a ortofoto dos telhados por cima. Hipótese, não verificada: aparecia pelas arcadas da Rathaus do LOD2.
  Hoje a Rathaus da tarefa 18 o cobre; conferido do alto e do nível da rua.
- **Peso medido no Pages ao vivo** (2026-11-18, carga fria): abertura 2,69 MB (antes ~3,9 MB), mais 1,97 MB das 16 tiles
  da ortofoto em segundo plano; total 4,67 MB (antes 6,01 MB). Sem erros nem 404.

Achados na ponte (vistos de perto) — **corrigidos em 2026-11-18** (rodada estética, detalhes em
`design/comparacao/README.md`):
- piso de tábuas sob os arcos: o pé do bloco da Mittlere Brücke (`marcos.js`) estava a 0,8 m, no nível do Reno; agora a −2,2 m;
- faixa creme na altura da água: a calçada de montante do OSM começava na beira do cais (2,2 m); `cotaPonta()` em `chao.js`
  sobe as pontas de toda ponte ao nível da rua (faixas, trilhos, gente, bondes, tabuleiro, pilares);
- bolha branca no tabuleiro: topo dos pilares genéricos de `reno.json` (`agua.js`) no meio dos vãos; na Mittlere eles dão
  lugar aos pilares de `marcos.js` (só espuma). Também: ponte com 20 m (as calçadas e os postes do OSM ficavam fora dela)
  e postes no parapeito em vez de dentro do rio.

Também na mesma rodada: 1.889 dos 1.892 sólidos (1.738 prédios) chegavam do avesso e perdiam o telhado vistos de cima
(`cidade.js` os desvira); névoa que acompanha a câmera e céu abaixo do horizonte menos branco (vista alta lavada).
Peso: `docs/data` igual, JS +4,2 KB em gzip. fps: em A/B intercalado, ~10% mais rápido que antes (pfalz 28,2 → 30,6 sem vsync).
Abertos: 363 triângulos de parede (172 sólidos) com giro trocado em relação aos vizinhos; 15 sólidos-casca sem tampa
(cobertos pelos irmãos do mesmo EGID).

Pendente: Basel-Stadt inteiro em tiles, KTX2 (a ortofoto num canvas de 4096 px caiu para ~0,5 m/px no recorte maior), metas de fps.

**2026-11-19:**
- Service worker com cache do código pelo commit e dos dados pelo hash do conteúdo (`script/sw.js`).
- Malhas em `.gz` com zopfli (`script/comprime_malhas.py`), lidas por DecompressionStream.
- Preload do que a abertura pede.
- Teste de fumaça com Playwright no CI (`script/smoke.mjs`).
- three empacotado no build, sem jsDelivr.

**Expansão do recorte (2026-11-19):**
- O recorte passa de 1,1 × 1,15 km para 2,05 × 1,95 km, da Allschwilerplatz à estação SBB.
- Origem fixa em 2611350/1267525: as coordenadas locais espalhadas pelo código continuam valendo.
- Tudo fica num lugar só: `script/recorte.py`.
- Int16 a 1/20 m, em vez de 1/50.
- Relevo fino: grade 4097² a 0,6 m, centrada no meio do recorte.
- Os marcos são achados pelo EGID, e não mais pelo índice.
- O OSM é baixado por `script/baixa_osm.py`, com a caixa do recorte.

## Abertura progressiva, como no Google Earth (2026-12-04)

- Feito, etapa 1: `docs/previa.js` desenha em ~2 s uma cidade leve (relevo de 5 m, foto aérea geral, cada prédio em
  bloco de `data/caixas.bin`, 340 KB, gerado por `script/caixas.py`) enquanto as malhas finas (21 MB) baixam; some e
  solta o contexto WebGL quando a cidade completa entra.
- Feito, etapa 2a/2b: blocos de 300 m a mais de 1,5 km da câmera desenham as caixas em vez do LOD2 com fachadas
  (`trocarLOD` em `cidade.js`); bancos, postes, bicicletários, fontes, toldos e bandeiras viraram peças por célula de
  120 m com corte por distância (`fatiarInstancias`/`atualizarLOD` em `blocos.js`); gente, carros, flores e bicicletas
  estacionadas somem com a câmera a mais de 700 m do alvo. Na vista de abertura: 22,8 → 15,7 milhões de triângulos por
  quadro (todos os passes), medido no Chromium headless com swiftshader.
- Feito, etapa 2c (2026-12-05, padrão; `?blocos=0` volta ao arquivo inteiro): prédios em 117 arquivos por bloco de 300 m
  com origem própria (`script/predios_blocos.py` → `data/predios/`, .gz no build); a abertura baixa os blocos a até 1 km da
  câmera e a cidade velha (61 blocos), o resto chega quando a câmera passa a 900 m e é solto além de 1,5 km (até 40).
  Medido no `dist/`: 16,4 → 15,3 MB antes de abrir, heap 72 → 69 MB, 1,10 → 0,75 milhão de triângulos de prédio; tour,
  maquete, ficha e e-bike conferidos num bloco tardio. A grade da e-bike usa as caixas dos prédios sem malha.
- Ainda aberto: o relevo fino (10 MB) continua inteiro; meio-fio, trilhos e gramados são malhas da cidade inteira; os
  blocos tardios não ganham passagens sob prédios na grade da e-bike.
- Antes (rascunho da 2c): baixar prédios e relevo fino por bloco, só perto da câmera. É o que reduz de fato a memória e o
  download; exige que `fachadas.js`, `marcos.js` e `jogo.js` trabalhem com prédios parciais (hoje leem todos os
  triângulos de uma vez). Também: relevo fino de longe trocado pelo de 5 m, e meio-fio, trilhos e gramados (malhas da
  cidade inteira) divididos por bloco.

## Carga sem travar nem quebrar (2026-12-06)

Pedido: "muitas vezes as coisas quebram/travam; use mais service workers".

- **Workers de carga** (`docs/carga.js` pool de 2–3 workers de módulo, `docs/carga.worker.js`, tarefas em
  `docs/carga_tarefas.js`): baixar, conferir ('PB1'), decodificar, desvirar (sopa) e pôr em metros os blocos de prédios
  (`b_*`, `c_*`, também os 61 da abertura, em paralelo), o relevo fino do cantão (`t_*`, com uv e normais) e as fotos
  (`f_*`, pixels crus) e máscaras (`r_*`, ImageBitmap sem pré-multiplicar) saem do thread principal, com Transferables. O
  thread principal só faz as BufferGeometry, as cores e as fachadas (`criarFachadas`, síncrona, segue o maior custo de
  cada bloco). Sem worker de módulo, as mesmas tarefas rodam no thread principal.
- **Rede** (`docs/rede.js`): nova tentativa com espera crescente (rede caída, 408/429/5xx, HTML no lugar do dado),
  tempo-limite por inatividade (não pelo download inteiro), no máximo 6 downloads por thread. A abertura (predios.json,
  ruas.json, relevo.bin, blocos.json, malhas via `baixaBin`) passa por ela; um bloco inicial que falha fica em caixa e volta
  sob demanda. Os conjuntos de falhos que nunca tentavam de novo viraram `Falhas` (5 s, 20 s, 60 s; até 4 vezes; 404 não
  volta). Os índices de ruas e pontes do cantão e o `bondes.json` não ficam mais presos a uma falha.
- `carregarCantao` montado em fatias de ~8 ms; os blocos `c_*` só entram na carga sob demanda com as caixas prontas.
- **Service worker** (`script/sw.js`): o que vem da rede só entra no cache se o sha256 bater com o HASH do deploy; a página
  é lida antes de responder e diz o commit (`window.BASEL_V`): com uma página de outro deploy, os dados vêm só da rede e o
  service worker se atualiza; páginas velhas recarregam ao sair de vista. Tiles do cantão (`data/cantao/[tfrv]_*`,
  `data/predios/c_*`) num cache à parte com LRU (80 MB, expurgo até 60 MB). Precache só do que a cidade abre; depois da
  abertura a página manda a lista do que baixou (inclusive pelos workers) e a segunda visita abre sem rede.
- Medida: `script/travadas.mjs` (voo Pfalz → Riehen → Pfalz, Long Tasks por fase, perfil com `PROF=1`).
