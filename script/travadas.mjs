#!/usr/bin/env bun
// Engasgos do thread principal (tarefa 20, carga sob demanda): abre a cidade no Chromium empacotado do Playwright, voa da
// vista da Pfalz até Riehen, espera os blocos e quadrados de lá chegarem e volta, contando as Long Tasks (> 50 ms) por fase
// com um PerformanceObserver. Também conta quanto do tempo de cada fase foi desenho (renderer.render), para separar o
// custo do swiftshader (GPU por software) do custo da carga.
//   bun script/travadas.mjs http://localhost:8000/ [rodadas]
// SW=1 deixa o service worker valer (por padrão bloqueado: mede a carga da rede).
import { chromium } from 'playwright';

const url = process.argv[2] || 'http://localhost:8000/';
const rodadas = +(process.argv[3] || 1);
const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const todas = [];
try {
  for (let r = 0; r < rodadas; r++) {
    const ctx = await b.newContext({ viewport: { width: 960, height: 600 }, serviceWorkers: process.env.SW ? 'allow' : 'block' });
    const pg = await ctx.newPage();
    await pg.route((u) => u.origin !== new URL(url).origin, (x) => x.abort());
    const erros = []; pg.on('pageerror', (e) => erros.push(e.message));
    pg.on('requestfailed', (q) => { if (q.url().startsWith(url)) erros.push(`falhou: ${q.url()} ${q.failure()?.errorText}`); });
    pg.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') erros.push(`${m.type()}: ${m.text()}`.slice(0, 200)); });
    await pg.addInitScript(() => {
      window.__lt = []; window.__fase = 'abertura';
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ fase: window.__fase, t: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: true });
      // quadros: o maior intervalo entre rAFs por fase
      window.__q = {}; let ant = 0;
      const f = (t) => { if (ant) { const d = t - ant, q = (window.__q[window.__fase] ??= { n: 0, max: 0, s: 0, acima100: 0 }); q.n++; q.s += d; if (d > q.max) q.max = d; if (d > 100) q.acima100++; } ant = t; requestAnimationFrame(f); };
      requestAnimationFrame(f);
    });
    await pg.goto(url + '?hora=15&data=2026-06-21', { waitUntil: 'commit' });
    await pg.waitForSelector('#carregando.fora', { state: 'attached', timeout: 300000 });
    // desenho: mede o tempo de cada renderer.render (o swiftshader é lento; o que sobra nas long tasks é a carga)
    await pg.evaluate(() => {
      const R = window.cidade.renderer, orig = R.render.bind(R); window.__render = {}; window.__ri = [];
      R.render = (...a) => { const t0 = performance.now(); const x = orig(...a); const t1 = performance.now(), d = t1 - t0; const o = (window.__render[window.__fase] ??= { n: 0, s: 0, max: 0 }); o.n++; o.s += d; if (d > o.max) o.max = d; if (d > 5) window.__ri.push([t0, t1]); return x; };
    });
    const fase = (n) => pg.evaluate((n) => { window.__fase = n; }, n);
    // PROF=cantao: perfil só da fase logo depois da abertura (pilhas nativas mais quentes, com quem as chamou)
    const cdp0 = process.env.PROF === 'cantao' ? await ctx.newCDPSession(pg) : null;
    if (cdp0) { await cdp0.send('Profiler.enable'); await cdp0.send('Profiler.start'); }
    await fase('cantao'); await pg.waitForTimeout(15000); // o cantão em caixa chega 1,5 s depois da abertura
    if (cdp0) {
      const { profile: pr } = await cdp0.send('Profiler.stop'), dt = new Map(), pai = new Map(), por = new Map();
      for (let i = 0; i < pr.samples.length; i++) dt.set(pr.samples[i], (dt.get(pr.samples[i]) || 0) + (pr.timeDeltas[i] || 0));
      for (const n of pr.nodes) { por.set(n.id, n); for (const c of n.children || []) pai.set(c, n.id); }
      const pilha = (id) => { const l = []; for (let x = id; x != null && l.length < 6; x = pai.get(x)) { const cf = por.get(x).callFrame; l.push(`${cf.functionName || '(anon)'}@${cf.url.split('/').pop().replace(/\?.*/, '')}:${cf.columnNumber}`); } return l.join(' < '); };
      console.log([...dt].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => `${Math.round(v / 1000)} ms  ${pilha(id)}`).join('\n'));
      await ctx.close(); continue;
    }
    // voo: o alvo vai da Pfalz a Riehen (Baselstrasse, ~2616300/1269300) em 40 passos de 0,4 s, a 700 m de distância
    // (por passos e não por relógio: no swiftshader um quadro pode levar segundos, e o voo pularia o caminho)
    const voo = (de, ate, n) => pg.evaluate(([de, ate, n]) => new Promise((ok) => {
      const C = window.cidade; let i = 0;
      const passo = () => {
        const u = Math.min(1, ++i / n), a = de.map((v, k) => v + (ate[k] - v) * u);
        C.porCamera({ alvo: a, dist: 700, az: -0.98, polar: 1.1 });
        if (u < 1) setTimeout(passo, 400); else ok();
      };
      passo();
    }), [de, ate, n]);
    const PFALZ = [51, 24, 170], RIEHEN = [4950, 30, -1775];
    // PROF=1: perfil de CPU (CDP) do passeio (ida, Riehen e volta): tempo próprio do JS do thread principal por arquivo,
    // separado das chamadas de GL (no swiftshader elas dominam) e do ocioso
    const cdp = process.env.PROF ? await ctx.newCDPSession(pg) : null;
    if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
    // quantos blocos e quadrados chegaram no passeio (para comparar rodadas que carregaram quantidades diferentes)
    await pg.evaluate(() => { window.__vistos = { q: new Set(), b: new Set() }; setInterval(() => { for (const k of window.cidade.quadrados.keys()) window.__vistos.q.add(k); for (const k of window.cidade.lotes().keys()) window.__vistos.b.add(k); }, 500); });
    await fase('ida'); await voo(PFALZ, RIEHEN, 40);
    await fase('riehen'); await pg.waitForTimeout(25000);
    await fase('volta'); await voo(RIEHEN, PFALZ, 40);
    let perfil = null;
    if (cdp) {
      const { profile: pr } = await cdp.send('Profiler.stop'), dt = new Map(), grupo = new Map(), fn = new Map();
      for (let i = 0; i < pr.samples.length; i++) dt.set(pr.samples[i], (dt.get(pr.samples[i]) || 0) + (pr.timeDeltas[i] || 0));
      const GL = /^(bufferData|bufferSubData|texImage2D|texSubImage2D|texStorage2D|getProgramInfoLog|getShaderInfoLog|compileShader|linkProgram|getProgramParameter|getShaderParameter|drawElements|drawArrays|drawElementsInstanced|drawArraysInstanced|readPixels|generateMipmap|blitFramebuffer|uniform\w+|clear|getError|useProgram|bindTexture|getUniformLocation|getActiveUniform|getActiveAttrib|vertexAttribPointer|finish|flush)$/;
      for (const n of pr.nodes) {
        const cf = n.callFrame, ms = (dt.get(n.id) || 0) / 1000; if (!ms) continue;
        const nome = cf.functionName, g = nome === '(idle)' ? 'ocioso' : nome === '(garbage collector)' ? 'gc' : nome === '(program)' ? 'programa' : GL.test(nome) ? 'GL' : cf.url ? 'JS ' + cf.url.split('/').pop().replace(/\?.*/, '').replace(/-[a-z0-9]{8}\.js$/, '-*.js') : 'nativo ' + nome;
        grupo.set(g, (grupo.get(g) || 0) + ms);
        if (g.startsWith('JS') || g.startsWith('nativo')) { const k = `${nome || '(anon)'} ${cf.url.split('/').pop()}:${cf.lineNumber}:${cf.columnNumber}`; fn.set(k, (fn.get(k) || 0) + ms); }
      }
      perfil = [...grupo].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${Math.round(v)} ms  ${k}`).join('\n') + '\n-- funções (JS e nativas, sem GL):\n' + [...fn].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => `${Math.round(v)} ms  ${k}`).join('\n');
      const js = [...grupo].filter(([k]) => k.startsWith('JS') || k.startsWith('nativo') || k === 'gc').reduce((a, [, v]) => a + v, 0);
      perfil += `\nJS do thread principal no passeio (sem GL, com gc): ${Math.round(js)} ms`;
    }
    await fase('pfalz'); await pg.waitForTimeout(15000);
    const res = await pg.evaluate(() => {
      // o que cada long task gastou fora do renderer.render (o swiftshader compila e desenha devagar): a parte da carga
      const fora = (x) => { let d = x.d; for (const [a, b] of window.__ri) d -= Math.max(0, Math.min(b, x.t + x.d) - Math.max(a, x.t)); return Math.max(0, d); };
      return { lt: window.__lt.map((x) => ({ ...x, f: fora(x) })), q: window.__q, render: window.__render, quad: [...window.cidade.quadrados.keys()].length, lotes: window.cidade.lotes().size };
    });
    const fases = ['abertura', 'cantao', 'ida', 'riehen', 'volta', 'pfalz'];
    const linhas = fases.map((f) => {
      const l = res.lt.filter((x) => x.fase === f).map((x) => x.d).sort((a, b) => b - a), q = res.q[f], rd = res.render[f];
      const fr = res.lt.filter((x) => x.fase === f).map((x) => x.f).filter((d) => d > 50).sort((a, b) => b - a);
      return { fase: f, longTasks: l.length, foraRender: fr.length, maiorFora: Math.round(fr[0] || 0), somaFora: Math.round(fr.reduce((a, b) => a + b, 0)), topFora: fr.slice(0, 4).map(Math.round).join(' '), somaMs: Math.round(l.reduce((a, b) => a + b, 0)), maiorMs: Math.round(l[0] || 0), top5: l.slice(0, 5).map(Math.round).join(' '),
        quadroMax: Math.round(q?.max || 0), quadros100: q?.acima100 || 0, renderMedio: rd ? +(rd.s / rd.n).toFixed(1) : null, renderMax: rd ? Math.round(rd.max) : null };
    });
    console.table(linhas);
    const nav = res.lt.filter((x) => x.fase !== 'abertura'), d = nav.map((x) => x.d), f = nav.map((x) => x.f).filter((x) => x > 50);
    console.log(`depois da abertura: ${d.length} long tasks, soma ${Math.round(d.reduce((a, b) => a + b, 0))} ms, maior ${Math.round(Math.max(0, ...d))} ms; ` +
      `fora do render: ${f.length} acima de 50 ms, soma ${Math.round(f.reduce((a, b) => a + b, 0))} ms, maior ${Math.round(Math.max(0, ...f))} ms; quadrados ${res.quad}, blocos tardios ${res.lotes}`);
    const vistos = await pg.evaluate(() => ({ q: window.__vistos?.q.size, b: window.__vistos?.b.size }));
    console.log(`no passeio chegaram ${vistos.q} quadrados e ${vistos.b} blocos tardios`);
    if (perfil) console.log(perfil);
    if (erros.length) console.log('avisos/erros:\n' + [...new Set(erros)].slice(0, 15).join('\n'));
    todas.push(linhas);
    await ctx.close();
  }
} finally {
  await b.close();
}
