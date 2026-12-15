// Calendário de Basel (2026-12-15): eventos que aparecem na cidade na data e hora certas. Cada evento é um módulo em
// docs/eventos/<nome>.js (mod: o import() dele), baixado só quando a data dele chega (ou chega perto), que exporta
//   criar(ctx) → { grupo?, atualizar(agora, e), ligar(on) }
// ctx = { THREE, cena, ceu, altura, camera, U, leve, ruas, locais, vida }; e = ceu.estado() (data 'AAAA-MM-DD', hora, noite…).
// ligar(false) esconde tudo (fora da data); atualizar só roda com o evento ligado.
// ?evento=<nome> liga um à força (para ver fora da data); window.eventos expõe o estado (depuração e vídeos).
const DIA = (d) => { const [, m, dd] = d.split('-').map(Number); return m * 100 + dd; }; // 1215 = 15 de dezembro
// janela de cada evento: dias (MMDD, inclusive) e, quando importa, horas (de, até; até < de cruza a meia-noite)
export const EVENTOS = [
  // Basler Weihnachtsmarkt: Barfüsserplatz e Münsterplatz, do fim de novembro a 23 de dezembro, das 11h às 20h30
  { nome: 'natal', mod: () => import('./eventos/natal.js'), dias: [1126, 1223], horas: [10.5, 21.5] },
  // Herbstmesse: a feira de outono, do penúltimo sábado de outubro por 16 dias (Petersplatz, Münsterplatz, Barfi, Messe)
  { nome: 'herbstmesse', mod: () => import('./eventos/herbstmesse.js'), dias: [1024, 1108], horas: [11, 22.5] },
  // 1º de agosto: festa nacional; na noite de 31/7 os fogos sobre o Reno (Bundesfeier am Rhein), e o dia 1º com bandeiras
  { nome: 'agosto', mod: () => import('./eventos/agosto.js'), dias: [731, 801] },
  // Art Basel: a feira de arte na Messeplatz, em meados de junho (quinta a domingo, mais os dias de pré-estreia)
  { nome: 'artbasel', mod: () => import('./eventos/artbasel.js'), dias: [615, 621], horas: [10, 21] },
  // Basel Tattoo: o festival de bandas militares no pátio da Kaserne, em Kleinbasel, na segunda quinzena de julho, à noite
  { nome: 'tattoo', mod: () => import('./eventos/tattoo.js'), dias: [717, 726], horas: [17, 23.5] },
];
const dentro = (x, [a, b]) => (a <= b ? x >= a && x <= b : x >= a || x <= b);

export function criarEventos(ctx) {
  const forcado = new URLSearchParams(location.search).get('evento');
  const vivos = new Map(); // nome → { api, ligado } (ou { carregando: true })
  const estado = { ativos: [] };
  async function carregar(ev) {
    vivos.set(ev.nome, { carregando: true });
    try {
      const m = await ev.mod(); // import() escrito por extenso: o empacotador (script/build.js) precisa ver o caminho
      const api = await m.criar(ctx);
      api.ligar?.(false);
      vivos.set(ev.nome, { api, ligado: false });
    } catch (e) { console.warn('evento', ev.nome, e); vivos.set(ev.nome, { erro: true }); }
  }
  function atualizar(agora) {
    const e = ctx.ceu.estado(), dia = DIA(e.data);
    estado.ativos.length = 0;
    for (const ev of EVENTOS) {
      const naData = forcado ? forcado === ev.nome : dentro(dia, ev.dias);
      const naHora = forcado || !ev.horas || dentro(e.hora, ev.horas);
      // baixa já na véspera (o módulo pronto quando a data chega); liga só na data e na hora
      const perto = naData || dentro(dia, [ev.dias[0] - 1, ev.dias[1]]);
      const v = vivos.get(ev.nome);
      if (!v && perto) { carregar(ev); continue; }
      if (!v?.api) continue;
      const on = naData && naHora;
      if (on !== v.ligado) { v.ligado = on; v.api.ligar?.(on); }
      if (on) { estado.ativos.push(ev.nome); v.api.atualizar?.(agora, e); }
    }
  }
  window.eventos = { estado, vivos, EVENTOS };
  return { atualizar };
}
