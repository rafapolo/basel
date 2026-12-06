# 23 · Realismo a partir do Street View (25 lugares)

> Aberta em 2026-12-04. Cinco agentes compararam, em 25 lugares, uma volta de 360° do Google Street View (0/90/180/270°)
> com as mesmas vistas da cidade a 1,7 m do chão. As fotos do Street View são só referência visual: não vão para o
> repositório (são do Google) nem viram dados (os termos proíbem extrair dados das imagens). Nomes de lojas, se um dia
> entrarem, vêm do OpenStreetMap (`shop=*`, `amenity=*`, `name=*`).

Lugares: Marktplatz, Mittlere Brücke, Münsterplatz, Pfalz, Barfüsserplatz, Claraplatz, Centralbahnplatz, Markthalle,
Messeplatz, Oberer Rheinweg, Unterer Rheinweg, Rheinsprung, Spalenberg, Spalentor, Freie Strasse, Petersplatz,
St. Johanns-Vorstadt, Dreirosenbrücke (fora do recorte), Wettsteinplatz, St. Alban-Graben, St. Alban-Tal, Heuwaage,
Aeschenplatz, Theaterplatz, Schifflände. As coordenadas foram escolhidas de memória (erro de 20–40 m): vários pontos da
nossa cidade caíram dentro de quarteirões, no Reno ou em pátios. Isso não é defeito do relevo; refazer com coordenadas do
OSM (nós de praça e de rua) antes de uma segunda rodada.

## Feito (2026-12-04)

- Chão: cores do asfalto, do paralelepípedo, das lajes e do leito do bonde em espaço linear de verdade (antes os valores
  pareciam sRGB e o chão saía quase branco); chão sem rua desenhada em cinza de pedra, não bege-areia (`docs/chao.js`,
  `docs/ortofoto.js`).
- Gente com roupa sóbria (preto, cinza, azul-marinho, bege), quase sem jaqueta neon (`docs/vida.js`).
- Rathaus num vermelho mais vivo (`docs/marcos.js`); sem os vasos de flores em volta das fontes (`docs/flores.js`).
- Reno mais claro e reflexo das casas mais brando (`docs/agua.js`).

## Feito (2026-12-05)

- Fachadas (`docs/fachadas.js`): térreo começando na cota da rua (no LOD2 a parede desce 3–4 m abaixo dela), vitrine
  contínua com esquadria preta e faixa de letreiro genérico nas paredes de loja (5.142 paredes), 2.339 toldos de vitrine,
  persianas de enrolar por época, venezianas verde-acinzentadas, soco e molduras de arenito vermelho na cidade velha,
  janelas em metros, paleta do Street View (também nas caixas de longe, `cidade.js`).
- Rede do bonde (`docs/chao.js`): postes de concreto cinza dos dois lados, cabo de suspensão atravessando a rua,
  pendurais, fio de contato em zigue-zague, trilhos rentes ao calçamento.
- Bonde de piso baixo (BVB verde, BLT amarelo) no lugar do de 1914 (`docs/vida.js`).
- Mobiliário do OSM (`script/baixa_osm.py` → `osm_mobiliario.json`, `script/detalhes.py`, `docs/detalhes.js`): colunas de
  cartaz, frades, caixas de correio amarelas, relógios de poste; bancos de madeira mel, lixeiras de aço cinza; toldos de café
  em azul-petróleo, verde, creme, areia e vinho (só 3 em 10 listrados).
- Bandeiras compridas de Basel no Rathaus (`docs/marcos.js`); paralelepípedo em leque (`docs/chao.js`); árvores com mais
  variação de altura, copa e tom (`docs/arvores.js`).

## Aberto, por impacto

1. **Térreo comercial** (Freie Strasse, Gerbergasse, Clarastrasse, Steinenvorstadt, Marktplatz, Barfüsserplatz,
   Centralbahnplatz): vitrine contínua de ~3–3,5 m, vidro escuro (#2a3238 a #6f8a90) com esquadria preta, ~80% da
   largura, luz quente por dentro à noite, faixa de letreiro de ~0,6 m acima. Hoje o térreo é igual aos andares.
2. **Toldos e persianas**: toldos retráteis azul-petróleo (#1a6fa8), creme, verde-escuro, listrados verde-branco (não só
   vermelho-branco); persianas de enrolar vermelho-vinho (#b03040), marrom-bege (#8a6a58), cinza, algumas baixadas.
3. **Paleta das fachadas**: menos ocre (#c9a56a) e menos verde saturado nas persianas (#3f7a3a); mais reboco
   branco-quente (#efe6d8), creme, cinza-esverdeado, salmão, amarelo, rosa, arenito rosado (#c9a27a), azul-acinzentado;
   soco e molduras de arenito vermelho (#8a3b34, #9a3b2e) nas casas antigas; persianas verde-acinzentadas (#7d9484).
4. **Rede do bonde**: 8–12 cabos por vão em X a ~6,5 m, pendurais, postes de concreto cinza (#9a9a98, ~9 m) em vez de
   postes pretos finos; trilhos embutidos numa faixa de asfalto, sem dormente saliente; bonde moderno (Combino) além do
   antigo.
5. **Mobiliário que falta**: colunas de cartaz (Litfasssäule), bancos longos de concreto/granito, lampiões de ferro com
   lanterna (~4,5 m) junto ao Reno, frades de aço, canteiros redondos de concreto, postes de amarração no cais,
   cavaletes de calçada, fileiras de scooters e motos, carros estacionados.
6. **Lugares específicos**: bandeiras verticais no Rathaus e na Mittlere Brücke; marquise de vidro e ferro, cúpula
   verde-cobre e torre do relógio na SBB; cobertura em malha de alumínio da Messe com a abertura redonda; muro de cais
   de granito na Schifflände; terraço da Pfalz e do Rheinsprung bem acima da água, com muro de arenito.
7. **Pisos por zona**: asfalto escuro com calçada de laje e meio-fio de 12–20 cm nas ruas largas; paralelepípedo em leque
   (arcos concêntricos) nas praças e ruas estreitas; faixas amarelas e azuis de estacionamento.
8. **Árvores**: copas menores e variadas (±30% na altura, tons de #5f8a38 a #7a9a40); plátanos podados e nus no inverno.

## Feito (2026-12-06)

- SBB (`docs/locais.js`, conferido com «Basel SBB Exterior.jpg» e «Empfangsgebäude Basel SBB und Tramstation (2023).jpg»
  do Commons): cúpulas bulbosas de cobre verde com lanterninha e mastro nas duas torres (cobrem a tampa de 50,9–58,1 m do
  swissBUILDINGS3D) e a marquise de vidro e ferro verde ao longo do térreo inteiro, a ~5,4 m, com consoles em mão-francesa.
  Os relógios das torres e o arco já existiam.
- Rua do centro num módulo novo (`docs/centro.js`, dados em `docs/data/centro.json` de `script/centro.py`; `?centro=0`
  desliga, `?detalhes=0` também):
  - 55 abrigos de bonde de vidro nas plataformas do OSM com `shelter=yes` (teto de metal, banco de madeira, cartaz aceso
    de noite, painel de partidas), de costas para o trilho;
  - 132 motos e scooters em fileiras nos `amenity=motorcycle_parking` do OSM;
  - ~9.800 vagas pintadas (decalque no relevo, somem além de 280 m): sob os carros parados de `vida.js`, com as vagas
    vazias entre vizinhos; azuis (Blaue Zone) na maior parte, brancas e amarelas por trecho. As 48 faixas
    `parking=street_side|lane` do OSM ficaram de fora: muitas caíam na calçada do chão desenhado;
  - 20 canteiros redondos de concreto com arbusto (4 do OSM `man_made=planter`, o resto nas ruas de pedestres, semente
    fixa, longe dos trilhos);
  - 57 lampiões de ferro fundido com lanterna de seis lados no lado do rio das ruas da margem (Oberer e Unterer Rheinweg,
    Schifflände, St. Johanns- e St. Alban-Rheinweg), pulando onde já há poste a menos de 8 m; acendem de noite;
  - Messe: pele de alumínio trançado (faixas onduladas, foto «Basel - Messe Basel-City Lounge» do Commons) nas paredes do
    Halle 1 (Messeplatz 1, EGID 243053610) acima de ~8 m, também na parede do óculo, que o swissBUILDINGS3D já traz furado
    (~24 m, centro em ~(801, −597));
  - Schifflände: muro de cais de blocos de granito da água ao nível do cais, faixa de lajes por cima e guarda-corpo de
    ferro, da cabeceira da Mittlere Brücke à curva do Blumenrain.
- Terraços da Pfalz e do Rheinsprung (`docs/fachadas.js`): nos muros sem EGID dessas duas zonas, o parapeito (1,2 m do
  topo) em arenito avermelhado (material 4); abaixo fica o cinza-bege dos muros do rio, como nas fotos do Commons
  («Basel - Münsterpfalz1.jpg», «Basler Münster und Pfalz.jpg»).
- Conferido a 1,7 m (capturas em swiftshader): SBB, abrigo, motos, vagas, canteiro, Pfalz, Schifflände, Messe sob a
  City Lounge. A pele da Messe só aparece na faixa alta e no óculo: a parede de baixo, com janelas, é de outro sólido.
  Montagem do `centro.js`: ~25 ms.

## Ainda aberto depois de 2026-12-06

- Fachadas da margem do Reno a partir de fotos livres (tarefa 22, item 4): não feito nesta rodada.
- Vitrines, toldos e persianas nos prédios do cantão que chegam depois (blocos `c_*`): `carregarBloco` já chama
  `criarFachadas` para eles (janelas e materiais saem), mas vitrine e toldo dependem de `ruaAFrente`, que só conhece as
  ruas de `ruas.json` (o recorte); faltaria baixar as ruas do cantão.
- A SBB ainda tem a grade de janelas genérica das fachadas no corpo de pedra (entrar em `EGID_MARCO` e ganhar textura própria).
- Os letreiros genéricos das lojas saem espelhados em algumas paredes (visto nas capturas da Messe e da Schifflände).
- A e-bike atravessa abrigos, canteiros, motos e o guarda-corpo do cais (não entram na grade de colisão de `jogo.js`).
- Montar as fachadas passou de ~0,33 s para ~0,47 s na abertura (tarefa 22, item 2). `fachadas.js` lê `data/detalhes.json`
  e tem a lista `EGID_MARCO` copiada de `marcos.js` (atualizar se entrar marco novo).

## Como conferir

Repetir as vistas a 1,7 m (posição da câmera, `controls.minDistance = 0.05`, alvo 30 cm à frente) nos mesmos pontos e
montar uma prancha "Street View | antes | depois" (fica fora do repositório).
