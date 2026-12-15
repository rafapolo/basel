// Duas línguas no site: inglês (padrão) e alemão. O idioma vem do endereço (?lang=de, ou ?tour=de,
// que também abre o convite do tour); o seletor EN/DE troca na hora onde a página sabe (window.linguaAoVivo, a cidade:
// cada módulo refaz o que montou, no evento 'lingua') e recarrega com ?lang= onde não sabe. Os textos em português
// continuam nas tabelas (primeiro elemento) mas não são mais oferecidos.
(() => {
  const q = new URLSearchParams(location.search);
  const pedido = q.get('lang') || q.get('tour');
  let LANG = pedido === 'de' ? 'de' : 'en', LOC;
  window.t = (pt, en, de) => (LANG === 'en' ? en : LANG === 'de' ? de : pt);
  window.fmt = (n) => n.toLocaleString(LOC);
  const definir = (l) => { LANG = window.LANG = l; LOC = { pt: 'pt-BR', en: 'en-GB', de: 'de-CH' }[l]; document.documentElement.lang = LOC; };
  definir(LANG);

  // textos fixos da página: chave → [pt, en, de]
  const T = {
    titulo: ['Basel, prédio por prédio', 'Basel, building by building', 'Basel, Haus für Haus'],
    descr: ['A Altstadt de Basel em 3D, prédio por prédio, na hora, na data e na estação de agora, com gente, bondes e o Reno.',
      'Basel’s old town in 3D, building by building, at the current time, date and season, with people, trams and the Rhine.',
      'Die Basler Altstadt in 3D, Haus für Haus, zur aktuellen Uhrzeit, Jahreszeit und Stunde, mit Menschen, Trams und dem Rhein.'],
    carregando: ['Desenhando a cidade…', 'Drawing the city…', 'Die Stadt wird gezeichnet…'],
    'm-escuro': ['Modo escuro', 'Dark mode', 'Dunkelmodus'],
    'm-tempo': ['Linha do tempo', 'Timeline', 'Zeitleiste'],
    'm-tocar': ['Tocar a linha do tempo', 'Play the timeline', 'Zeitleiste abspielen'],
    'm-ano-linha': ['Ano', 'Year', 'Jahr'],
    sub: ['A cidade inteira, prédio por prédio, agora', 'The whole city, building by building, right now', 'Die ganze Stadt, Haus für Haus, jetzt'],
    som: ['som', 'sound', 'Ton'],
    muralha: ['muralha de 1400', 'city wall, 1400', 'Stadtmauer, 1400'],
    fronteira: ['fronteiras', 'borders', 'Grenzen'],
    linhas: ['cores das linhas', 'tram line colours', 'Tramlinien farbig'],
    agora: ['agora', 'now', 'jetzt'],
    tour: ['Tour de 2 min', '2-min tour', '2-Min-Tour'],
    jogo: ['Pedalar', 'Ride an e-bike', 'E-Bike fahren'],
    'jogo-titulo': ['Uma e-bike vermelha (45 km/h) na Mittlere Brücke: passe por sete lugares da cidade contra o relógio', 'A red e-bike (45 km/h) on the Mittlere Brücke: ride to seven places in town against the clock', 'Ein rotes E-Bike (45 km/h) auf der Mittleren Brücke: fahren Sie sieben Orte der Stadt auf Zeit an'],
    'tour-titulo': ['Um passeio de 2 minutos pela cidade e pelo Reno enquanto o ano passa, com som', 'A 2-minute flight through the city and along the Rhine as the year goes by, with sound', 'Ein 2-minütiger Flug durch die Stadt und am Rhein entlang, während das Jahr vergeht, mit Ton'],
    noite: ['noite', 'night', 'Nacht'],
    ruas: ['ruas e bondes', 'streets and trams', 'Strassen und Tram'],
    nota: ['A cidade abre na hora e na data de Basel e acompanha o relógio; mudar a hora, a data ou a noite congela o relógio. A estação muda as árvores, as roupas, a luz e quem está no Rheinbord. Clique num prédio para ver ano, andares e uso no registro federal (GWR). Por <a href="https://extrapolo.com" target="_blank" rel="noopener">extrapolo.com</a>',
      'The city opens at Basel’s current time and date and follows the clock; changing the hour, the date or night freezes it. The season changes the trees, the clothes, the light and who is out on the Rheinbord. Click a building for its year, floors and use in the federal register (GWR). By <a href="https://extrapolo.com" target="_blank" rel="noopener">extrapolo.com</a>',
      'Die Stadt öffnet zur aktuellen Basler Uhrzeit und geht mit der Uhr; wer Stunde, Datum oder Nacht ändert, hält sie an. Die Jahreszeit ändert Bäume, Kleidung, Licht und wer am Rheinbord sitzt. Klicken Sie auf ein Haus für Baujahr, Geschosse und Nutzung im eidgenössischen Register (GWR). Von <a href="https://extrapolo.com" target="_blank" rel="noopener">extrapolo.com</a>'],
    creditos: ['Prédios e relevo © <a href="https://www.swisstopo.admin.ch">swisstopo</a> · ano, andares e moradias: GWR (BFS) via <a href="https://data.bs.ch">data.bs.ch</a> · ruas © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · horários dos bondes: <a href="https://opentransportdata.swiss">opentransportdata.swiss</a> · contagens, zonas de nado e bairros: <a href="https://data.bs.ch">data.bs.ch</a>',
      'Buildings and terrain © <a href="https://www.swisstopo.admin.ch">swisstopo</a> · year, floors and flats: GWR (FSO) via <a href="https://data.bs.ch">data.bs.ch</a> · streets © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · tram timetables: <a href="https://opentransportdata.swiss">opentransportdata.swiss</a> · counts, swimming zones and districts: <a href="https://data.bs.ch">data.bs.ch</a>',
      'Gebäude und Relief © <a href="https://www.swisstopo.admin.ch">swisstopo</a> · Baujahr, Geschosse, Wohnungen: GWR (BFS) via <a href="https://data.bs.ch">data.bs.ch</a> · Strassen © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Tramfahrplan: <a href="https://opentransportdata.swiss">opentransportdata.swiss</a> · Zählungen, Schwimmzonen und Wohnviertel: <a href="https://data.bs.ch">data.bs.ch</a>'],
    convite: ['Começar o tour', 'Start the tour', 'Tour starten'],
    'convite-sub': ['2 minutos, com som', '2 minutes, with sound', '2 Minuten, mit Ton'],
    'som-titulo': ['Som do tour (liga/desliga)', 'Tour sound (on/off)', 'Ton der Tour (ein/aus)'],
    'aria-painel': ['Basel agora', 'Basel now', 'Basel jetzt'],
    hora: ['hora do dia', 'time of day', 'Tageszeit'],
    data: ['dia do ano', 'day of the year', 'Tag im Jahr'],
    vida: ['gente e bondes', 'people and trams', 'Leben und Tram'],
    ambiente: ['som ambiente', 'ambient sound', 'Umgebungsgeräusche'],
    leve: ['modo leve', 'light mode', 'Leichtmodus'],
    'aria-hora': ['Hora do dia', 'Time of day', 'Tageszeit'],
    'aria-data': ['Data', 'Date', 'Datum'],
    fechar: ['Fechar', 'Close', 'Schliessen'],
    // maquete (mapa.html): a cidade em cores chapadas por ano, andares ou uso
    maquete: ['Maquete', 'Model', 'Modell'],
    'maquete-titulo': ['A cidade como maquete: prédios coloridos por ano de construção, andares ou uso', 'The city as a scale model: buildings coloured by year built, floors or use', 'Die Stadt als Modell: Häuser nach Baujahr, Geschossen oder Nutzung eingefärbt'],
    'm-titulo': ['Basel, maquete', 'Basel, scale model', 'Basel, Modell'],
    'm-descr': ['Todos os prédios de Basel numa maquete 3D, coloridos pelo ano de construção, pelo número de andares ou pelo uso no registro federal (GWR).',
      'Every building in Basel in a 3D scale model, coloured by the year it was built, its number of floors or its use in the federal register (GWR).',
      'Jedes Haus in Basel als 3D-Modell, eingefärbt nach Baujahr, Geschosszahl oder Nutzung im eidgenössischen Register (GWR).'],
    'carregando-algo': ['Carregando…', 'Loading…', 'Lädt…'],
    'm-legenda': ['Legenda', 'Legend', 'Legende'],
    'm-carregando': ['Montando a maquete…', 'Building the model…', 'Das Modell wird gebaut…'],
    'm-sub': ['Cada prédio da cidade, pela cor', 'Every building in town, by colour', 'Jedes Haus der Stadt, nach Farbe'],
    'm-voltar': ['Cidade', 'City', 'Stadt'],
    'm-voltar-titulo': ['Voltar à cidade ao vivo, na mesma vista', 'Back to the live city, same view', 'Zurück zur lebendigen Stadt, gleiche Ansicht'],
    'm-cor': ['Cor por', 'Colour by', 'Farbe nach'],
    'm-ano': ['ano', 'year', 'Baujahr'],
    'm-andares': ['andares', 'floors', 'Geschosse'],
    'm-uso': ['uso', 'use', 'Nutzung'],
    'm-arvores': ['árvores', 'trees', 'Bäume'],
    'm-ruas': ['ruas', 'streets', 'Strassen'],
    'm-dica': ['Clique numa classe para isolá-la; clique num prédio para a ficha. Arraste para mover, botão direito para girar.',
      'Click a class to isolate it; click a building for its record. Drag to move, right-drag to rotate.',
      'Klicken Sie auf eine Klasse, um sie hervorzuheben, oder auf ein Haus für seinen Eintrag. Ziehen verschiebt, rechte Maustaste dreht.'],
    'm-creditos': ['Prédios e relevo © <a href="https://www.swisstopo.admin.ch">swisstopo</a> · ano, andares e uso: GWR (BFS) via <a href="https://data.bs.ch">data.bs.ch</a> · ruas e Reno © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · árvores: <a href="https://data.bs.ch">data.bs.ch</a> · por <a href="https://extrapolo.com" target="_blank" rel="noopener">extrapolo.com</a>',
      'Buildings and terrain © <a href="https://www.swisstopo.admin.ch">swisstopo</a> · year, floors and use: GWR (FSO) via <a href="https://data.bs.ch">data.bs.ch</a> · streets and Rhine © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · trees: <a href="https://data.bs.ch">data.bs.ch</a> · by <a href="https://extrapolo.com" target="_blank" rel="noopener">extrapolo.com</a>',
      'Gebäude und Relief © <a href="https://www.swisstopo.admin.ch">swisstopo</a> · Baujahr, Geschosse, Nutzung: GWR (BFS) via <a href="https://data.bs.ch">data.bs.ch</a> · Strassen und Rhein © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Bäume: <a href="https://data.bs.ch">data.bs.ch</a> · von <a href="https://extrapolo.com" target="_blank" rel="noopener">extrapolo.com</a>'],
    'm-aria-painel': ['Legenda da maquete', 'Model legend', 'Legende des Modells'],
  };
  window.T = (k) => t(...T[k]);

  function traduzir() {
    // cada página diz as chaves do próprio título e descrição (<html data-titulo="m-titulo" data-descr="m-descr">)
    const pg = document.documentElement.dataset;
    document.title = window.T(pg.titulo || 'titulo');
    const md = document.querySelector('meta[name=description]');
    if (md) md.content = window.T(pg.descr || 'descr');
    // links entre as páginas (a cidade e a maquete) levam a língua junto
    document.querySelectorAll('a[data-com-lang]').forEach((a) => { a.dataset.href0 ??= a.getAttribute('href'); const u = new URL(a.dataset.href0, location.href); if (LANG === 'de') u.searchParams.set('lang', 'de'); a.href = u.pathname.split('/').pop() + u.search + u.hash;
      if (a.dataset.vista) return; a.dataset.vista = 1;
      // a vista da cidade (#x/y/z/distância/rumo/inclinação) vai junto para a maquete, que abre no mesmo lugar
      a.addEventListener('click', () => { if (/^#[-\d.]+(\/[-\d.]+){5}$/.test(location.hash)) a.href = a.href.split('#')[0] + location.hash; }); });
    document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = window.T(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = window.T(el.dataset.i18nHtml); });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = window.T(el.dataset.i18nTitle); });
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', window.T(el.dataset.i18nAria)); });
    document.querySelectorAll('#linguas button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lang === LANG));
  }
  function aplicar() {
    traduzir();
    // seletor de idioma: o endereço leva a língua (para recarregar e compartilhar), sem recarregar onde a página sabe trocar
    document.querySelectorAll('#linguas button').forEach((b) => b.addEventListener('click', () => {
      const l = b.dataset.lang; if (l === LANG) return;
      const p = new URLSearchParams(location.search);
      p.delete('tour');
      if (l === 'en') p.delete('lang'); else p.set('lang', l);
      if (!window.linguaAoVivo) { location.search = p.toString(); return; }
      const s = p.toString(); history.replaceState(history.state, '', location.pathname + (s ? `?${s}` : '') + location.hash);
      definir(l); traduzir();
      dispatchEvent(new CustomEvent('lingua', { detail: l }));
    }));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', aplicar); else aplicar();
  // ?tour=1 (2026-12-15): o convite aparece já no começo do carregamento, não só quando a cidade termina (tour.js chega
  // no fim, às vezes depois de um minuto). Clicado antes, o tour começa sozinho quando a cidade fica pronta
  // (window.tourPedido: 'convite' aberto, 'iniciar' clicado, null dispensado)
  if (['1', 'pt', 'en', 'de'].includes(q.get('tour'))) {
    window.tourPedido = 'convite';
    const c = document.getElementById('tour-convite');
    if (c) {
      c.hidden = false; c.style.zIndex = 60;
      c.addEventListener('click', (e) => {
        if (window.tour) return; // tour.js já cuida
        c.hidden = true; window.tourPedido = e.target.closest('button') ? 'iniciar' : null;
      });
      c.querySelector('button')?.focus();
    }
  }
})();
