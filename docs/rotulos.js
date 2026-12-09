// Rótulos sobre a cidade (2026-12-09, como o Living Utrecht): os bairros em serifa, os marcos em sans, o Reno em itálico.
// Cada um tem uma faixa de zoom (distância da câmera ao alvo) em que aparece; os que colidem na tela cedem lugar aos de
// mais prioridade (bairro > marco grande > marco), e entram e saem com um esmaecimento. HTML por cima do canvas: nítido em
// qualquer resolução interna, e o leitor de tela ignora (aria-hidden).
// Bairros: data/rotulos.json (script/rotulos.py, data.bs.ch 100042). Marcos: o centro do prédio pelo nome no GWR
// (cidade.centro), então só os de dentro do recorte detalhado.
import * as THREE from 'three';

// [nome do prédio no GWR, rótulo, prioridade (maior ganha), zoom máximo em m]
const MARCOS = [
  ['Münster', 'Münster', 3, 4200], ['Rathaus', 'Rathaus', 3, 3000], ['Spalentor', 'Spalentor', 2, 2600],
  ['Theater Basel', 'Theater Basel', 2, 2200], ['Kunstmuseum Basel', 'Kunstmuseum', 2, 2200], ['Martinskirche', 'Martinskirche', 1, 1800],
  ['St. Elisabethenkirche', 'Elisabethenkirche', 2, 2600], ['Historisches Museum Barfüsserkirche', 'Barfüsserkirche', 2, 2400],
  ['St. Leonhardskirche', 'Leonhardskirche', 1, 1800], ['Predigerkirche', 'Predigerkirche', 1, 1600], ['St. Clarakirche', 'Clarakirche', 1, 1800],
  ['Theodorskirche', 'Theodorskirche', 1, 1800], ['St. Alban-Tor (Stadt-Tor)', 'St. Alban-Tor', 1, 1800], ['St. Johanns-Tor', 'St. Johanns-Tor', 1, 1800],
  ['Alte Universität', 'Alte Universität', 1, 1400], ['Universität Basel, Kollegienhaus', 'Kollegienhaus', 1, 1400], ['Antikenmuseum', 'Antikenmuseum', 1, 1400],
  ['Messe Basel', 'Messe Basel', 2, 3200], ['Bahnhof SBB, französischer Bahnhof', 'Bahnhof SBB', 2, 3600], ['Bürohochhaus (Rocheturm)', 'Roche', 2, 5000],
  ['Matthäuskirche', 'Matthäuskirche', 1, 2000], ['Pauluskirche', 'Pauluskirche', 1, 2000], ['Museum für Gegenwartskunst', 'Gegenwartskunst', 1, 1200],
];
// o Reno, num ponto dentro do polígono do OSM (script: representative_point do trecho entre a Johanniter e a Wettstein)
const AGUAS = [['Rhein', -101, -384], ['Rhein', -367, -834]];

export async function criarRotulos({ camera, controls, altura, centro, base = 'data/' }) {
  const caixa = document.createElement('div'); caixa.id = 'rotulos'; caixa.setAttribute('aria-hidden', 'true');
  document.body.appendChild(caixa);
  const itens = [];
  const novo = (txt, cls, p, prio, zMin, zMax) => {
    const el = document.createElement('span'); el.className = 'rot ' + cls; el.textContent = txt; caixa.appendChild(el);
    itens.push({ el, p, prio, zMin, zMax, vis: false, w: 0, h: 0 });
  };
  const dados = await fetch(base + 'rotulos.json').then((r) => r.json()).catch(() => ({ bairros: [] }));
  for (const [nome, x, z, gem] of dados.bairros) {
    const h = altura(x, z); const y = (Number.isFinite(h) ? h : 0) + 25;
    // os bairros só aparecem de mais longe; Riehen e Bettingen (municípios) também de bem alto
    novo(nome, gem === 'Basel' ? 'bairro' : 'bairro municipio', new THREE.Vector3(x, y, z), 4, gem === 'Basel' ? 900 : 1500, gem === 'Basel' ? 7000 : 14000);
  }
  for (const [n, x, z] of AGUAS) novo(n, 'agua', new THREE.Vector3(x, 3, z), 3, 500, 6000);
  for (const [nome, txt, prio, zMax] of MARCOS) {
    const c = centro(nome); if (!c || (c[0] === 0 && c[2] === 0)) continue;
    novo(txt, 'marco', new THREE.Vector3(c[0], c[1] * 2 + 6, c[2]), prio, 0, zMax);
  }
  for (const it of itens) { const r = it.el.getBoundingClientRect(); it.w = r.width; it.h = r.height; }
  itens.sort((a, b) => b.prio - a.prio);

  const v = new THREE.Vector3(), postos = [], ordem = itens.slice();
  let oculto = false;
  return {
    atualizar(agora, esconder = false) {
      if (esconder !== oculto) { oculto = esconder; caixa.classList.toggle('fora', esconder); }
      // todo quadro (2026-12-09): a 20 por segundo o rótulo andava em degraus atrás da câmera e tremia
      if (esconder) return;
      const W = innerWidth, H = innerHeight, zoom = camera.position.distanceTo(controls.target);
      postos.length = 0;
      // quem já está na tela disputa o lugar primeiro (na mesma prioridade): sem isso, dois rótulos vizinhos trocavam de
      // lugar a cada quadro e piscavam
      ordem.sort((a, b) => b.prio - a.prio || b.vis - a.vis);
      for (const it of ordem) {
        let ok = zoom >= it.zMin && zoom <= it.zMax;
        if (ok) {
          v.copy(it.p).project(camera);
          ok = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
          if (ok) {
            const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
            const f = it.vis ? 0 : 8; // folga a mais para entrar do que para ficar
            const b = [x - it.w / 2 - 6 - f, y - it.h / 2 - 3 - f, x + it.w / 2 + 6 + f, y + it.h / 2 + 3 + f];
            // cantos com a interface: nada debaixo do cabeçalho nem do painel
            ok = b[1] > 70 && b[3] < H - 40 && !postos.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
            if (ok) { postos.push(it.vis ? b : [b[0] + f, b[1] + f, b[2] - f, b[3] - f]); it.el.style.transform = `translate3d(${(x - it.w / 2).toFixed(2)}px, ${(y - it.h / 2).toFixed(2)}px, 0)`; }
          }
        }
        if (ok !== it.vis) { it.vis = ok; it.el.classList.toggle('on', ok); }
      }
    },
  };
}
