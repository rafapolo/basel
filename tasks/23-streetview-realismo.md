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

- Fachadas da margem do Reno a partir de fotos livres (tarefa 22, item 4): começado na segunda rodada (abaixo); falta a
  fileira do Oberer Rheinweg casa a casa.
- Vitrines, toldos e persianas nos prédios do cantão que chegam depois (blocos `c_*`): `carregarBloco` já chama
  `criarFachadas` para eles (janelas e materiais saem), mas vitrine e toldo dependem de `ruaAFrente`, que só conhece as
  ruas de `ruas.json` (o recorte); faltaria baixar as ruas do cantão.
- ~~A SBB ainda tem a grade de janelas genérica~~ e ~~os letreiros espelhados~~: feitos na segunda rodada (abaixo).
- A e-bike atravessa abrigos, canteiros, motos e o guarda-corpo do cais (não entram na grade de colisão de `jogo.js`).
- Montar as fachadas passou de ~0,33 s para ~0,47 s na abertura (tarefa 22, item 2). `fachadas.js` lê `data/detalhes.json`
  e tem a lista `EGID_MARCO` copiada de `marcos.js` (atualizar se entrar marco novo).

## Segunda rodada (2026-12-06)

Conferido em swiftshader a ~1,7 m e de cima (capturas fora do repositório).

- **Letreiros espelhados** (`docs/fachadas.js`): não era só em algumas paredes, era em todas. O `u` da parede é
  `x·tx + z·tz` com `t = (−nz, nx)` e, depois do giro de `sopaDe` (`cidade.js`), a normal aponta para fora: visto da rua,
  `u` cresce para a esquerda. As letras (sempre com o traço da esquerda, como E, F, L) usam agora `bw − bu`. O resto da
  grade (janelas, portas, baias) é simétrico e ficou como estava.
- **Messe Halle 1** (`script/centro.py`, `docs/centro.js`): a "parede de baixo com janelas" não era outro sólido. É o
  mesmo Messeplatz 1 (EGID 243053610, sólido 12480): as paredes do volume de baixo são inclinadas (`|n.y|` 0,2–0,5,
  ~3.500 m²) e o filtro só aceitava `|n.y| ≤ 0,2`. Agora até 0,6 (telhado e laje de baixo do balanço são planos), e a pele
  começa a 17 m, logo acima do letreiro da vitrine do térreo (~4,2 m acima da praça); na foto «Basel-Messe-02-2026-gje.jpg»
  o térreo de vidro é mais alto (~6,5 m), mas com a pele a 19,5 m sobrava uma fileira de janelas de casa entre os dois. O Messeplatz
  13 (EGID 243019322) é o estacionamento branco com rampas em caracol, que fica sem pele, como na realidade. A textura virou
  fitas claras com aberturas em amêndoa desencontradas (fotos «Basel-Messe-02-2026-gje.jpg» e «Tram rolls in front of
  Messe Basel.jpg»), menos metálica (0,35): antes saía quase preta.
- **Cais da Schifflände** (`docs/centro.js`): granito em fiadas de 0,5 m com blocos de 0,8–1,7 m, cinco tons (cinza,
  rosado, azulado), aresta clara em cima e escura embaixo, manchas da face rústica, juntas escuras e pintas do grão (canvas
  512 × 256 = 4,4 × 2 m). O limo virou cor por vértice só até 0,5 m acima da água (antes a faixa escura repetia a cada 2 m).
- **Rheinsprung e Pfalz** (`docs/fachadas.js`), vistos do Reno com a câmera sobre a água: o muro vem em dezenas de
  facetas, e cada uma contava as fiadas e o parapeito de 1,2 m a partir do próprio pé e topo: blocos em zigue-zague e faixas
  de arenito no meio do barranco. Agora os muros contam as fiadas da cota 0, a semente é a do sólido e o arenito só vai nas
  facetas que chegam ao topo do muro (o plano de cima mais alto do sólido). O zigue-zague grande do barranco abaixo dos
  muros vinha do chão (`docs/chao.js`, encosta íngreme pintada de muro de arrimo): as fiadas usavam a tangente de cada
  triângulo do relevo; agora usam x ou z, o eixo mais de frente (vale para toda encosta íngreme, também no cantão; onde a
  encosta vira de eixo, a 45°, fica uma junta vertical).
- **SBB** (`docs/locais.js`, `sbbFachada`): pintura em canvas sobre a frente do sólido 243057824 (foto «Basel SBB
  Exterior.jpg»): bloco central de calcário em fiadas, térreo com janelas de caixilho vinho sob a marquise, no andar de
  cima o ritmo reta–arco–reta–arco–reta–arco–reta com aduelas e fecho, cordão, cornija e balaustrada; nas torres cunhais
  almofadados, o portal em arco com vidro em grade e a placa vermelha SBB CFF FFS, almofada em volta do relógio. O EGID entrou
  em `EGID_MARCO` (sem vitrine nem toldo) e os relógios foram 15 cm para a frente (a frente das torres fica a 1,09–1,19 m da
  do bloco).
- **Fachadas do Reno** (tarefa 22, item 4; `script/leitura_reno_fotos.json`, aplicado por `script/fachadas_reno.py aplica`):
  da foto frontal «Alte Universität, Blaues und Weisses Haus n Basel (2023).jpg», o Blaues Haus (azul-acinzentado, 18 eixos,
  sem venezianas), o Weisses Haus (branco, 10 eixos, venezianas azul-acinzentadas) e a Alte Universität (creme, 17 eixos,
  telhado de cobre verde); de «Basel Unterer Rheinweg (217731878).jpg», a Untere Rheingasse 15 (tijolo, 2 eixos, mansarda de
  cobre), vizinha do Unterer Rheinweg 14. Fachada lida de foto sem `ven` agora sai sem venezianas (antes ganhava as
  sorteadas das casas antigas); vale também para as outras lidas sem `ven` (Münsterplatz 2 e 8, Haus zum Gold, Oberer
  Rheinweg 87), cujas notas de leitura não citam venezianas.

### Ainda aberto depois da segunda rodada

- Térreo da Messe: a vitrine de baixo da pele ainda sai com baias e letreiros genéricos; na realidade é vidro contínuo e
  mais alto.
- Na base do cais da Schifflände e no barranco do Rheinsprung aparecem dentes cinza na linha d'água (relevo ou pedras,
  não é do muro novo).
- A fileira do Oberer Rheinweg casa a casa: as fotos do Münster mostram a fileira inteira sem endereço; a vista com
  rótulos (projetar o centro de cada prédio do `data/22-fachadas-reno/predios.json` na câmera da torre) bate com
  «Basel Blick vom Münster 4.JPG», mas não deu tempo de ler casa a casa.

## Terceira rodada (2026-12-25)

- **Metade das paredes sem janelas** (`docs/fachadas.js`): os dois triângulos de um retângulo torcido caíam em grupos
  diferentes, porque a chave usa a distância à origem do mapa e, a centenas de metros dela, 1° na normal são metros. Agora
  juntam-se os que dividem uma aresta não vertical. Na abertura, 223.713 → 127.132 paredes; montar custa ~50 ms a mais.
- **Messe**: térreo de vidro contínuo no lugar das lojinhas com toldo; a pele trançada sem pontas cortadas (u contínuo entre
  facetas em `script/centro.py` e costura da textura).
- **Cais da Schifflände**: os dentes cinza eram o relevo furando o muro; a face avançou 1,4 m sobre a rampa. No Rheinsprung,
  visto do rio, não apareceram.
- **Oberer Rheinweg casa a casa**: 18 casas (17–19, 25–27, 33–47, 53, 63, 73–81) lidas de «Basel Blick vom Münster 4.JPG» em
  `script/leitura_oberer_rheinweg.json`, casadas pela projeção da câmera na torre (divisas a até 10 px). As cores são de
  leitura visual, a foto é de dia nublado. **Falta:** 29, 31, 49, 57, 59, 69 e 71, atrás das árvores, e 83.
- **Arenito** (`script/predios.py`): só igrejas de pedra e poucos edifícios nomeados; 226 sólidos no recorte e 41 no cantão
  passaram de tijolo a reboco. A lista de igrejas rebocadas é de memória, sem foto conferida uma a uma.
- Miudezas da rua conferidas de perto: máquinas de bilhete, parquímetro, reciclagem, recarga, painel, sanitário, armário e
  placas de trilha estão no lugar, de frente para o lado certo.
- Já estavam feitas e seguiam na lista: vitrines nos blocos do cantão e colisão da e-bike com o mobiliário.

## Como conferir

Repetir as vistas a 1,7 m (posição da câmera, `controls.minDistance = 0.05`, alvo 30 cm à frente) nos mesmos pontos e
montar uma prancha "Street View | antes | depois" (fica fora do repositório).
- **Miudezas da rua** (`script/centro.py`, `docs/centro.js`, OSM extra `25-osm-extra`): máquinas de bilhete BVB (190), parquímetros (4), máquinas de cigarro/bebida/doce (16), hidrantes de coluna (7) e tampas de subterrâneo (33), contêineres de reciclagem (27 conjuntos), recarga (20), aluguel de bici com bicicletas (4), painéis e mapas (18), postes de trilha (56), armários (7), sanitários de rua (29); bebedouros: 0 (todos a <5 m de fonte do detalhes.json). Fora de prédio e do trilho, de costas para a parede ou paralelo à via; entram em `centroObst.canteiros` como círculos. Sem verificação visual (smoke estourou por carga da máquina).
