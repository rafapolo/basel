#!/usr/bin/env bun
// Medidas da abertura e do quadro (tarefa 22): abre a página no Chromium empacotado do Playwright e conta
//  - bytes baixados até a cidade abrir (#carregando.fora) e depois, em 10 s de câmera parada;
//  - tempos: primeiro quadro da prévia (previa.js), cidade aberta, montagem das fachadas e do chão (performance.measure);
//  - quadro (média e p90 dos intervalos de rAF, não a mediana: quadros alternados enganam a mediana) com a câmera parada
//    e girando.
//   bun script/perfil.mjs http://localhost:8000/ ['?cam=pfalz&res=fixa'] [rodadas]
// GPU por software (swiftshader): os números de quadro valem para comparar A/B, não como fps de verdade.
import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:8000/';
const qs = process.argv[3] ?? '?res=fixa&hora=15&data=2026-06-21';
const rodadas = +(process.argv[4] || 1), NQ = +(process.env.NQ || 30);
const [VW, VH] = (process.env.TELA || '1280x720').split('x').map(Number);
const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const b = await chromium.launch({ executablePath: CHROME, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const res = [];
try {
  for (let r = 0; r < rodadas; r++) {
    const ctx = await b.newContext({ viewport: { width: VW, height: VH }, serviceWorkers: 'block' });
    const pg = await ctx.newPage();
    await pg.route((u) => u.origin !== new URL(url).origin, (x) => x.abort());
    // bytes pela CDP: encodedDataLength de cada resposta que veio da rede (o requestfinished do Playwright também conta as
    // servidas do cache de memória, e o relevo.bin, o caixas.bin e o detalhes.json pareciam baixados 2–4 vezes)
    let bytes = 0, aberto = false, bytesAbertura = 0; const arqs = [], urlDe = new Map(), doCache = new Set();
    const cdp = await ctx.newCDPSession(pg); await cdp.send('Network.enable');
    cdp.on('Network.requestWillBeSent', (e) => urlDe.set(e.requestId, e.request.url));
    cdp.on('Network.requestServedFromCache', (e) => doCache.add(e.requestId));
    cdp.on('Network.loadingFinished', (e) => { if (doCache.has(e.requestId)) return; bytes += e.encodedDataLength; if (!aberto) arqs.push([(urlDe.get(e.requestId) || '').replace(url, ''), e.encodedDataLength]); });
    const erros = []; pg.on('pageerror', (e) => erros.push(e.message));
    const t0 = Date.now();
    await pg.goto(url + qs, { waitUntil: 'commit' });
    await pg.evaluate(() => { const c = window.carga; if (!c) return; const p = c.previa, v = c.vista; window.__t = {}; c.previa = (...a) => { window.__t.previa ??= performance.now(); return p?.(...a); }; c.vista = (...a) => { window.__t.vista ??= performance.now(); return v?.(...a); }; }).catch(() => {});
    await pg.waitForSelector('#carregando.fora', { state: 'attached', timeout: 240000 });
    aberto = true; bytesAbertura = bytes;
    const tAberto = Date.now() - t0;
    const m = await pg.evaluate(() => ({
      fora: performance.now(), previa: window.__t?.previa, vista: window.__t?.vista,
      fachadas: performance.getEntriesByName('fachadas', 'measure')[0]?.duration,
      chao: performance.getEntriesByName('chao', 'measure')[0]?.duration,
      heap: performance.memory?.usedJSHeapSize,
    }));
    console.log('aberta', JSON.stringify(m), (bytesAbertura / 1e6).toFixed(2), 'MB');
    if (!process.env.SO_QUADRO) await pg.waitForTimeout(10000);
    const bytes10 = bytes;
    // quadros: NQ parada, NQ girando 30°/s
    const q = await pg.evaluate(async (NQ) => {
      const med = (giro) => new Promise((ok) => {
        const C = window.cidade, c0 = C.lerCamera(), dts = []; let ant = null, t0 = null;
        const f = (t) => {
          if (ant != null) dts.push(t - ant); ant = t; t0 ??= t;
          if (giro) C.porCamera({ ...c0, az: c0.az + ((t - t0) / 1000) * (Math.PI / 6) });
          if (dts.length < NQ + 2) requestAnimationFrame(f); else { C.porCamera(c0); ok(dts); }
        };
        requestAnimationFrame(f);
      });
      const est = (d) => { d = d.slice(2); if (!d.length) return { n: 0, media: 0, p90: 0 }; const s = [...d].sort((a, b) => a - b); return { n: d.length, media: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(1), p90: +s[Math.floor(s.length * 0.9)].toFixed(1) }; };
      // ?perfil=ao (ceu.js): custo do passe do GTAO por quadro, com gl.finish() em volta (G-buffer e total)
      const P = window.perfilAO, zera = () => { if (P) P.gbuf.length = P.total.length = 0; }, ao = () => P && { gbuf: est([0, 0, ...P.gbuf]).media, total: est([0, 0, ...P.total]).media, n: P.total.length };
      zera(); const parada = est(await med(false)), aoParada = ao();
      zera(); const girando = est(await med(true)), aoGirando = ao();
      return { parada, girando, aoParada, aoGirando };
    }, NQ);
    res.push({ tAberto, ...m, bytesAbertura, bytes10, ...q, erros, arqs });
    await ctx.close();
  }
} finally {
  await b.close();
}
const MB = (x) => (x / 1e6).toFixed(2) + ' MB';
for (const x of res) {
  console.log(`abertura ${MB(x.bytesAbertura)} | +10 s ${MB(x.bytes10)} | prévia ${x.previa?.toFixed(0)} ms | vista ${x.vista?.toFixed(0)} ms | aberta ${x.fora.toFixed(0)} ms | fachadas ${x.fachadas?.toFixed(0)} ms | chão ${x.chao?.toFixed(0)} ms | heap ${MB(x.heap ?? 0)}`);
  console.log(`  quadro parado ${x.parada.media} ms (p90 ${x.parada.p90}, n ${x.parada.n}) | girando ${x.girando.media} ms (p90 ${x.girando.p90}, n ${x.girando.n})${x.erros.length ? ' | ERROS: ' + x.erros.join('; ') : ''}`);
  if (x.aoGirando) console.log(`  GTAO girando: G-buffer ${x.aoGirando.gbuf} ms, passe ${x.aoGirando.total} ms (n ${x.aoGirando.n}) | parada: passe ${x.aoParada.total} ms`);
}
if (process.env.ARQS) for (const [u, s] of res[0].arqs.sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(String(s).padStart(9), u);
