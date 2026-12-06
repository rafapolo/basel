# Basel-Stadt inteira (Basel, Riehen e Bettingen)

> 2026-12-06: o cantão inteiro no nível do centro, baixado só onde o usuário navega:
> - prédios com telhado real do swissBUILDINGS3D (16.827 fora do recorte, 346 blocos `data/predios/c_*.bin`,
>   `script/predios_cantao.py`), com os atributos do GWR em `data/cantao/predios.json`, chegados depois da abertura;
> - relevo fino swissALTI3D 0,5 m e foto SWISSIMAGE 10 cm por quadrado de 1 km (63 quadrados, `script/terreno_cantao.py`),
>   sob demanda e soltos de longe; o chão de 30 m do Copernicus (`cantao.bin`) fica por baixo, por quadrado;
> - 21.139 árvores do cadastro (`script/arvores.py --cantao`), apoiadas no swissALTI3D 0,5 m (mediana 0,13 m do relevo fino
>   desenhado; no chão de 30 m eram 1,1 m);
> - a e-bike anda no cantão inteiro: ladrilhos de 1 km de ocupação e altura (`jogo.js`), montados perto da bici com os
>   blocos já chegados e o relevo fino, soltos a 1,6 km; a fronteira de Basel-Stadt barra. A montagem corre em fatias de
>   até ~4 ms por quadro (gerador; o ladrilho só vale pronto, e na remontagem vale o antigo até a troca), em vez de
>   35–80 ms de uma vez; o ladrilho sob a bici e o de 8 m à frente, se faltarem, saem inteiros na hora. Barram também os
>   objetos de `centro.js` (fundo e laterais dos abrigos de bonde, motos, canteiros, guarda-corpo do cais da Schifflände)
>   e, no cantão, carros parados, postes, bancos, lixeiras, semáforos, paradas e abrigos de `vidacantao.js`. A grade do
>   recorte cobre agora as bordas leste e sul (parava 5 m antes, e ali os prédios não barravam), e os prédios da cidade
>   inicial que passam da borda (até ~55 m ao sul) entram nos ladrilhos. Parada, a bici gira no lugar (de frente para a
>   parede não havia como virar) e, se a célula dela passa a barrar, salta para a livre mais perto.
> - boia no Reno também fora do recorte: a água do Reno desenhado fora dele (`entorno.json`) e a abaixo do nível do rio no
>   relevo fino viram `T.agua` no ladrilho; a bici pergunta pela boia como no recorte, a corrente segue o eixo local da
>   água (virado para jusante) e o nado acompanha o espelho d'água do relevo fino.
> - ruas desenhadas por quadrado de 1 km (54 quadrados, 2,0 MB, `script/ruas_cantao.py` a partir do OSM
>   `data/24-cantao/osm_ruas.json`): máscara de asfalto, calçada e leito do bonde pintada no shader do relevo fino
>   (`r_*.webp`), meio-fio e trilhos como uma malha por quadrado apoiada na própria malha do relevo (`r_*.bin`,
>   `docs/ruas_cantao.js`), baixados e soltos com o quadrado do terreno.
> - Mobiliário e vida fora do recorte (`script/vida_cantao.py` → `data/cantao/v_*.json`, `bondes.json`; `docs/vidacantao.js`),
>   por quadrado de 1 km junto com o relevo fino: 6.737 postes (272 do OSM, o resto sintético a cada ~30 m nas ruas),
>   1.160 bancos, 299 lixeiras, 184 semáforos, paradas com abrigo, 16.160 carros estacionados (com neve nos meses de neve,
>   como os do centro), pedestres esparsos (desviam das plantas dos prédios numa grade de 2 m por quadrado: outro
>   deslocamento no trecho, o outro lado da rua ou meia-volta) e os bondes de 13 linhas nos trilhos do OSM além do recorte.
>   Os bondes seguem o GTFS de `vida.js`: `script/vida.py` corta os trilhos na borda (antes descartava o way inteiro que a
>   passava, e o bonde sumia até centenas de metros antes dela) e leva cada padrão até a borda onde continua o trecho do
>   cantão da mesma linha; `vidacantao.js` casa padrão e trecho (até 18 m) e desenha cada viagem do horário no trecho, na
>   hora e com a velocidade da ponta, cada lado só com os módulos do seu lado da borda. O intervalo fixo fica só para os
>   trechos sem par. 2 MB (0,7 MB com gzip); `?mobcantao=0` desliga.
> - Pontes fora do recorte (`script/pontes_cantao.py` → `data/cantao/pontes.json`, 152 kB): 320 trechos do OSM com
>   bridge=* (Wiese, Birs, ferrovia, Schwarzwaldbrücke, viadutos da A2/A3), os pedaços de cada ponte juntados pela ponta e a
>   cota das cabeceiras tirada da malha desenhada (a maior entre a ponta e 2–4 m para fora), reto entre elas e nunca abaixo
>   do chão + 0,5 m (+5 m por camada a mais). `docs/ruas_cantao.js` desenha a laje com a pista, o eixo tracejado, a mureta,
>   o guarda-corpo, os pilares e os trilhos e fio nas do bonde, com o quadrado do meio da ponte; `jogo.js` guarda a cota
>   do tabuleiro nos ladrilhos (`T.hp`) e o guarda-corpo barra quem está no alto: a e-bike não desce mais ao leito, e quem
>   passa por baixo de um viaduto segue no chão.
> - Emenda com o recorte: `chao.js` corta na borda os trilhos que saem do recorte (antes descartava a via inteira) e a malha
>   do recorte vai só 6 m além dele (ia até 30 m, brigando com o relevo fino do cantão e sem máscara de rua: a rua acabava
>   na borda); `CH.alturaBorda` dá a altura do recorte na fresta, e os trilhos do cantão assentam nela até a borda.
> - Postes e fio do bonde fora do recorte (`ruas_cantao.js`, como `chao.js`): postes a ±5,5 m a cada ~32 m, fio de contato
>   em zigue-zague e cabo de suspensão, na malha dos trilhos do quadrado.
> - Faixas pintadas e paralelepípedo (`r_*.bin` agora `RC2`, `r_*.webp` RGBA, +29 kB): linhas de faixa brancas
>   tracejadas (lanes/eixo das principais, param nos cruzamentos e onde corre o bonde), ciclofaixas amarelas (cycleway=lane)
>   e faixas de pedestres amarelas (footway=crossing marcadas), em decalques com polygonOffset que somem a 380 m; o
>   paralelepípedo (surface=sett/cobblestone) no canal A da máscara, pintado no shader como no centro.
> - Fachadas dos blocos do cantão: `carregarBloco` passa a `fachadas.js` as ruas do cantão em volta do bloco
>   (`data/cantao/eixos.bin`, 155 kB, baixado no primeiro bloco `c_*`) e o chão do relevo fino (o térreo não fica mais
>   enterrado no pé do sólido); vitrine e toldo só nos prédios com loja no térreo (`lj`, 139 no cantão) virados para uma
>   rua (`soComercio`). Saem com o bloco (`extras` em `soltarBloco`).
> - Fontes em `data/raw/cantao/` (`script/baixa_cantao.py`, ~10 GB). Aberto fora do recorte: as pontes que cruzam a borda
>   do recorte continuam, dentro dele, com a cota de `cidade.js` (pode haver degrau); os padrões do GTFS sem trecho do
>   cantão na mesma linha e os trechos sem par seguem como antes; a água de boia fora do recorte não tem os nadadores.

Hoje o modelo cobre um recorte de 6,6 km² (`recorte_lv95` 2609600–2613000 × 1266150–1268100). Basel-Stadt tem
37 km². Esta nota reúne o que pesa hoje, o que pesaria o cantão inteiro (estimativa) e a memória medida no tour.

## O que pesa hoje (medido em 2026-11-20)

- Prédios: 8.979 do GWR no recorte (9.407 sólidos do swissBUILDINGS3D, 8.596 EGIDs), 868.971 triângulos.
- `docs/data`: 32 MB. Os maiores arquivos:

| Arquivo | Tamanho |
|---|---|
| `predios.v2.bin` | 8,8 MB |
| `terreno.v2.bin` | 8,2 MB (quadrado de 4,9 km) |
| `predios.json` | 1,6 MB |
| `ruas_b.webp` + `ruas_a.webp` | 1,1 MB |
| `ruas.json` | 0,6 MB |
| `relevo.bin` | 0,5 MB |

- `dist/`: 38 MB.
- Quadro (Chromium headless, Metal, M4, 1600×900, `?cam=pfalz&res=fixa`): ~25 ms parado, ~31,6 ms girando.
- Abertura: ~3–4 s.

## Prédios no GWR (data.bs.ch 100230, status «bestehend»)

| Município | Prédios |
|---|---|
| Basel | 23.971 |
| Riehen | 5.965 |
| Bettingen | 505 |
| **Total** | **30.441** (×3,4 o recorte) |

## Estimativa para o cantão inteiro

Não medido: estimado escalando o recorte de hoje.

| | Hoje (recorte de 6,6 km²) | Basel-Stadt (37 km²) |
|---|---|---|
| Malha dos prédios | 8,8 MB | ~25–30 MB (as casas de Riehen têm telhados mais simples) |
| Terreno | 8,2 MB | ~15 MB (cortado no cantão) a ~30 MB (o retângulo inteiro, 10,5 × 9,1 km) |
| Ruas, árvores e o resto | ~3 MB | ~9 MB |
| **Download dos dados** | **~32 MB** | **~75–85 MB** (menos com gzip) |
| Pico de memória JS (abertura) | ~500 MB (medido) | ~1,5 GB |
| Memória JS em uso normal | ~45–170 MB (medido) | ~150–500 MB |
| GPU, prédios | ~250 MB | ~800 MB |
| Montagem das fachadas | ~230 ms | ~800 ms |
| Abertura num M4 | ~3 s | ~8–10 s |
| Quadro em vista aérea | ~25 ms | ~45–55 ms; de perto quase igual (os blocos de 300 m fora da vista são descartados) |

**No celular não cabe do jeito que está:** o Safari do iPhone derruba a página por volta de 1–1,5 GB, e o pico seria
na abertura. Precisaria de:

- carregar os bairros (blocos) sob demanda, em vez de tudo na abertura;
- versão simplificada (LOD) dos prédios distantes;
- decodificar as malhas por partes, para não juntar ~1,5 GB de uma vez.

## Memória JS durante o tour (medida em 2026-11-20)

Como medi: Chromium headless com `--enable-precise-memory-info`, versão de produção (`dist/`), `JSHeapUsedSize` pelo
CDP, uma amostra por segundo. Script em `scratchpad/memtour.mjs`.

| Momento | Memória JS em uso |
|---|---|
| Abertura (montando a cidade) | sobe até **499 MB** (reservado: 582 MB) |
| Parado, depois de abrir | **45–66 MB** |
| Durante o tour | **43–167 MB** |
| Depois do tour | 52–74 MB |
| Depois de forçar a coleta de lixo | **44 MB** |

Por cena:

| Cena | Mês | Memória |
|---|---|---|
| Abertura do voo | janeiro | 55–78 MB |
| Fasnacht a pé | fevereiro | 76–120 MB |
| Münster e Pfalz | março a maio | 111–140 MB |
| Mittlere Brücke | maio | 123–156 MB |
| Rheinbord | junho | 141–165 MB |
| Reno | julho | 55–167 MB (o pico; aqui o coletor de lixo limpa) |
| Marktplatz | julho e agosto | 43–85 MB |
| Barfüsserplatz e SBB | setembro e outubro | 51–81 MB |
| Final | novembro e dezembro | 52–81 MB |

- **Sem vazamento:** a memória sobe em dente de serra, cerca de 2–3 MB/s de lixo, e o coletor devolve tudo. Depois do
  tour, forçando a coleta, volta a 44 MB, o mesmo do começo.
- **De onde vem o lixo:** o tour muda a data ~8 vezes por segundo (`estacoes()` em `tour.js`), e cada troca recalcula
  sol, árvores e roupas. O auge cai no verão porque, além disso, há gente, bicicletas e os 5.000 nadadores. Dá para
  reduzir se valer a pena: menos trocas de data por segundo, ou recolorir só quando a estação muda.
- **Correção de um número anterior:** o `mem` de 620–700 MB do `perfil.mjs` é `performance.memory` logo depois da
  abertura, ainda com a sobra da montagem. O uso normal é de ~45–170 MB; o pico real é a abertura (~500 MB), quando as
  malhas são decodificadas antes de ir para a GPU.
- A memória da GPU não aparece nessa medida (os ~250 MB dos prédios são estimativa).

## Dados para começar

- Contorno do cantão: `data/23-fronteira/bs.json` (swissBOUNDARIES3D, LV95), baixado por `script/fronteira.py`.
- GWR do cantão inteiro: `data/raw/gwr_100230.parquet` e `gwr_100231.parquet`.
- swissBUILDINGS3D: hoje só os blocos 1047-34 e 1047-43 em `data/raw/sb3d`. Riehen e Bettingen pedem os blocos a leste.
- Relevo: `relevo.bin` (5 m) só cobre o recorte. O cantão pede swissALTI3D de Riehen e Bettingen; fora dele, o
  Copernicus GLO-30 em `data/22-entorno` serve de reserva.
