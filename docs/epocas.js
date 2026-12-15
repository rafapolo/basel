// Épocas da história de Basel e suas cores (as da maquete, mapa.js, legenda "ano"): [primeiro ano da época seguinte, cor].
// Compartilhado com a prévia da abertura (previa.js), que pinta a cidade como a maquete antes de a cidade completa entrar.
export const EPOCAS = [
  [1356, '#4a1410'], [1529, '#7a1f17'], [1798, '#a8321f'], [1859, '#cf5427'], [1914, '#e8843a'],
  [1946, '#f2b65a'], [1974, '#e6d98f'], [1991, '#9fcca0'], [2009, '#58a3b4'], [Infinity, '#2c6c9e'],
];
export const SEM_REGISTRO = '#cfcbc2'; // prédio sem ano no GWR
export const corDoAno = (ano) => (ano ? EPOCAS.find(([fim]) => ano < fim)[1] : SEM_REGISTRO);
