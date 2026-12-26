// solta o thread principal por um quadro no meio da montagem da abertura: a barra (index.html), a prévia (previa.js) e o
// toque respondem entre um pedaço e outro. Com a aba escondida não há quadro: o tempo-limite segue sem ele.
export const respira = () => new Promise((ok) => { requestAnimationFrame(() => setTimeout(ok, 0)); setTimeout(ok, 50); });
