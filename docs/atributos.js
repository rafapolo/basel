// Atributos da maquete (2026-12-15: tirados de mapa.js, agora também usados pela maquete na página da cidade, maquete.js):
// classes do GWR por ano de construção (as épocas de epocas.js), andares e uso, cada uma com cor, rótulo e a função que
// diz a classe de um prédio. Os rótulos usam window.t (i18n.js), lido na hora em que criarAtributos() é chamado.
import { EPOCAS, SEM_REGISTRO } from './epocas.js';

export function criarAtributos() {
  const t = window.t;
  // uso: classes do GWR (alemão no registro) → [pt, en] (o alemão é a própria classe) e o grupo da legenda
  const USO = {
    'Gebäude mit drei oder mehr Wohnungen': ['moradia (3 ou mais apartamentos)', 'housing (3 or more flats)', 'casa'],
    'Gebäude mit einer Wohnung': ['moradia (1 apartamento)', 'housing (1 flat)', 'casa'],
    'Gebäude mit zwei  Wohnungen': ['moradia (2 apartamentos)', 'housing (2 flats)', 'casa'],
    'Wohngebäude mit Nebennutzung': ['moradia com outro uso', 'housing with other use', 'casa'],
    'Wohngebäude für Gemeinschaften': ['moradia coletiva (lar, asilo)', 'communal housing (homes, residences)', 'casa'],
    'Bürogebäude': ['escritórios', 'offices', 'trabalho'],
    'Gross-und Einzelhandelsgebäude': ['comércio', 'retail', 'trabalho'],
    'Hotelgebäude': ['hotel', 'hotel', 'trabalho'],
    'Restaurants und Bars in Gebäuden ohne Wohnnutzung': ['restaurante ou bar', 'restaurant or bar', 'trabalho'],
    'Andere Gebäude für kurzfristige Beherbergung': ['hospedagem', 'short-stay lodging', 'trabalho'],
    'Andere Gebäude für die kurzfristige Beherbergung': ['hospedagem', 'short-stay lodging', 'trabalho'],
    'Schul- und Hochschulgebäude, Forschungseinrichtungen': ['escola, universidade ou pesquisa', 'school, university or research', 'ensino'],
    'Krankenhäuser und Facheinrichtungen des Gesundheitswesens': ['hospital ou saúde', 'hospital or health care', 'ensino'],
    'Kirchen und sonstige Kultgebäude': ['igreja ou culto', 'church or place of worship', 'cultura'],
    'Museen und Bibliotheken': ['museu ou biblioteca', 'museum or library', 'cultura'],
    'Gebäude für Kultur- und Freizeitzwecke': ['cultura e lazer', 'culture and leisure', 'cultura'],
    'Sporthallen': ['ginásio', 'sports hall', 'cultura'],
    'Industriegebäude': ['indústria', 'industry', 'industria'],
    'Behälter, Silos und Lagergebäude': ['depósito, silo ou tanque', 'storage, silo or tank', 'industria'],
    'Landwirtschaftliche Betriebsgebäude': ['agrícola', 'farm building', 'industria'],
    'Garagengebäude': ['garagem', 'garage', 'transporte'],
    'Gebäude des Verkehrs- und Nachrichtenwesens ohne Garagen': ['transporte ou comunicação', 'transport or communications', 'transporte'],
    'Sonstige Hochbauten, anderweitig nicht genannt': ['outro', 'other', 'outro'],
  };
  const uso = (cls) => (USO[cls] ? t(USO[cls][0], USO[cls][1], cls) : cls);
  const SEM = SEM_REGISTRO; // sem registro: cinza, desenhado igual mas sem cor
  const sem = () => ({ k: 'sem', rot: t('sem registro', 'no record', 'nicht erfasst'), cor: SEM });
  // cada atributo: classes na ordem da legenda (com a cor) e classe(p) → índice da classe
  let ATRIB_ANO_B = null; // as épocas, para a linha do tempo
  const ATRIB = {
    ano: (() => {
      // épocas da história de Basel (2026-12-04), cada uma aberta por um marco: o terremoto de 1356, que derrubou a cidade; a
      // Reforma de 1529; a Revolução Helvética de 1798; a derrubada das muralhas, aprovada em 1859; a Primeira Guerra; o
      // pós-guerra até a crise do petróleo de 1973; Schweizerhalle (1986) e a Basel dos arquitetos; e as torres da Roche
      const B = [
        [-Infinity, 1356, t('antes de 1356', 'before 1356', 'vor 1356'), t('a cidade medieval, até o terremoto', 'the medieval town, up to the earthquake', 'die mittelalterliche Stadt bis zum Erdbeben'), EPOCAS[0][1]],
        [1356, 1529, '1356–1528', t('reconstrução, Concílio (1431) e universidade (1460)', 'rebuilt; the Council (1431) and the university (1460)', 'Wiederaufbau, Konzil (1431) und Universität (1460)'), EPOCAS[1][1]],
        [1529, 1798, '1529–1797', t('da Reforma às guildas, à seda e às fitas', 'from the Reformation to guilds, silk and ribbons', 'von der Reformation zu Zünften, Seide und Bändern'), EPOCAS[2][1]],
        [1798, 1859, '1798–1858', t('Revolução Helvética, o cantão (1833) e o trem (1844)', 'Helvetic Revolution, the canton (1833) and the railway (1844)', 'Helvetik, der Kanton (1833) und die Eisenbahn (1844)'), EPOCAS[3][1]],
        [1859, 1914, '1859–1913', t('as muralhas caem: química, Belle Époque', 'the walls come down: chemicals, Belle Époque', 'die Mauern fallen: Chemie, Belle Époque'), EPOCAS[4][1]],
        [1914, 1946, '1914–1945', t('guerras e entreguerras: cooperativas e Neues Bauen', 'wars and interwar: housing co-ops and Neues Bauen', 'Kriege und Zwischenkriegszeit: Genossenschaften, Neues Bauen'), EPOCAS[5][1]],
        [1946, 1974, '1946–1973', t('o boom do pós-guerra, até a crise do petróleo', 'the post-war boom, up to the oil crisis', 'der Nachkriegsboom bis zur Ölkrise'), EPOCAS[6][1]],
        [1974, 1991, '1974–1990', t('a cidade velha protegida, Schweizerhalle (1986)', 'the old town protected, Schweizerhalle (1986)', 'die geschützte Altstadt, Schweizerhalle (1986)'), EPOCAS[7][1]],
        [1991, 2009, '1991–2008', t('Basel dos arquitetos: Herzog & de Meuron, Novartis Campus', 'architects’ Basel: Herzog & de Meuron, Novartis Campus', 'Architektenstadt: Herzog & de Meuron, Novartis Campus'), EPOCAS[8][1]],
        [2009, Infinity, t('desde 2009', 'since 2009', 'seit 2009'), t('as torres da Roche, Erlenmatt, a cidade adensada', 'the Roche towers, Erlenmatt, a denser city', 'die Roche-Türme, Erlenmatt, die dichtere Stadt'), EPOCAS[9][1]],
      ];
      ATRIB_ANO_B = B;
      const classes = B.map(([, , rot, sub, cor]) => ({ rot, sub, cor })).concat(sem());
      return { classes, classe: (p) => { if (!p.ano) return B.length; return B.findIndex(([a, b]) => p.ano >= a && p.ano < b); } };
    })(),
    andares: (() => {
      const B = [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 10], [11, 99]];
      const cores = ['#f1e39a', '#d6e394', '#9fd5a8', '#6cc0aa', '#43a5ae', '#2f86a8', '#2d659b', '#2c4685', '#262a63'];
      const rot = ([a, b]) => (a === b ? `${a}` : b === 99 ? `${a}+` : `${a}–${b}`);
      const classes = B.map((b, i) => ({ rot: rot(b), sub: '', cor: cores[i] })).concat(sem());
      return { classes, classe: (p) => { if (!p.and) return B.length; return B.findIndex(([a, b]) => p.and >= a && p.and <= b); } };
    })(),
    uso: (() => {
      const G = [
        ['casa', t('moradia', 'housing', 'Wohnen'), '#efc483'],
        ['trabalho', t('escritório, comércio e hotel', 'office, retail and hotel', 'Büro, Handel und Hotel'), '#4f7fb6'],
        ['ensino', t('ensino e saúde', 'education and health', 'Bildung und Gesundheit'), '#8a63b3'],
        ['cultura', t('igreja, cultura e esporte', 'church, culture and sport', 'Kirche, Kultur und Sport'), '#c23b2e'],
        ['industria', t('indústria e depósito', 'industry and storage', 'Industrie und Lager'), '#6d7079'],
        ['transporte', t('garagem e transporte', 'garage and transport', 'Garage und Verkehr'), '#3b9c9a'],
        ['outro', t('outro', 'other', 'andere'), '#bba58a'],
      ];
      const classes = G.map(([k, rot, cor]) => ({ k, rot, sub: '', cor })).concat(sem());
      return { classes, classe: (p) => { const g = p.cls && USO[p.cls]?.[2]; const i = G.findIndex(([k]) => k === g); return i < 0 ? (p.cls ? G.length - 1 : G.length) : i; } };
    })(),
  };
  return { USO, uso, SEM, ATRIB, ANO_B: ATRIB_ANO_B };
}
