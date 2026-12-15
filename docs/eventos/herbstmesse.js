// evento 'herbstmesse' (docs/eventos.js): esqueleto, a preencher. criar(ctx) devolve { grupo, atualizar(agora, e), ligar(on) }
export function criar({ THREE, cena }) {
  const grupo = new THREE.Group(); grupo.name = 'evento: herbstmesse'; grupo.visible = false; cena.add(grupo);
  return { grupo, atualizar() {}, ligar(on) { grupo.visible = on; } };
}
