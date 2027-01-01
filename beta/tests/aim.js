// 右下角"对准"：不管跑到哪里、放多大，一点就把全部内容（图形、截面图、文字、字迹）放回屏幕中间
const { chromium } = require('playwright');
const path = require('path'), assert = require('assert');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }), page = await b.newPage({ viewport: { width: 1366, height: 820 }, reducedMotion: 'reduce' }), errors = [];
  page.setDefaultTimeout(6000); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html')); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(300);
  const wait = (ms) => page.waitForTimeout(ms || 120);
  const set = (k) => page.evaluate((k) => { const a = SG.app; a.ui.setTool('select'); a.S.clear(); a.ink.clear(); a.afterChange(); const X = (c) => { const r = a.figs.build(() => SG.AIPrompt.runAll(a, c)); a.afterChange(); if (r.fig && a.figs.list.length > 1) a.ink.ai.placeBeside(r.fig, new Set()); a.draw(); }, cube = [{ op: 'solid', shape: 'cube', a: 2 }, { op: 'labels', show: true }];
    const ink = (x, y) => { const s = (i) => ({ id: 'k' + i, pts: [[x + i * 0.1, y], [x + 0.3, y + 0.2], [x + 0.6, y]], c: '#e03131', w: 0.03 }); a.ink.strokes = a.ink.strokes.concat([s(1), s(2)]); };
    if (k === 'one') X(cube); if (k === 'text') { X(cube); a.fit(); a.draw(); const o = a.S.map.get(a.C.exec({ op: 'text', text: '写在很远的地方的一段文字', place: { page: [9, 4], tgt: a.cam.target.slice() } }).main); void o; a.afterChange(); } if (k === 'ink') { X(cube); a.fit(); ink(-9, -6); } if (k === 'onlyink') ink(14, 9); if (k === 'many') { X(cube); X([{ op: 'solid', shape: 'cylinder', r: 1, h: 2 }]); a.figs.takeFlat(a.S.objects.find((o) => o.type === 'polygon' && o.parent).id); ink(8, 8); } a.select([]); a.draw(); }, k);
  const away = (dx, dy, z) => page.evaluate(([dx, dy, z]) => { const a = SG.app; a.cam.scale *= z; a.cam.panX += dx; a.cam.panY += dy; a.draw(); }, [dx, dy, z]);
  const look = () => page.evaluate(() => { const a = SG.app; a.draw(); const W = a.canvas.clientWidth, H = a.canvas.clientHeight, bs = [a.screenBox(a.S.objects.filter((o) => !o.hidden).map((o) => o.id))].concat(a.dl.hits.labels.map((l) => [l.x, l.y, l.x + l.w, l.y + l.h]), a.ink.strokes.map((s) => a.ink.box(s))).filter(Boolean), u = bs.length ? SG.Ink.unionAll(bs) : null; return { u, W, H, in: !u || (u[0] >= 0 && u[1] >= 0 && u[2] <= W && u[3] <= H), big: u && Math.max((u[2] - u[0]) / W, (u[3] - u[1]) / H), s: a.cam.scale }; });
  for (const [w, h] of [[1366, 820], [820, 1000], [390, 760]]) {
    await page.setViewportSize({ width: w, height: h }); await page.evaluate((w) => { document.body.classList.toggle('side-hidden', w < 1000); const v = document.getElementById('viewctl'); if (w < 700 && !v.classList.contains('closed')) v.querySelector('.vc-head').click(); }, w); await wait(300);
    for (const k of ['one', 'text', 'ink', 'onlyink', 'many']) for (const [dx, dy, z] of [[6000, -4000, 1], [-900, 700, 6], [300, 200, 0.05]]) {
      await set(k); await away(dx, dy, z); await page.click('#aimbtn'); await wait(); const q = await look(); assert.ok(q.in && q.big > (k === 'onlyink' ? 0.14 : 0.25), [w, k, dx, z].join() + JSON.stringify(q)); const s = q.s; await page.click('#aimbtn'); await wait(60); const r = await look(); assert.ok(Math.abs(r.s / s - 1) < 0.02, '再点一次不会越来越小 ' + k + s + ' ' + r.s);
    }
    if (process.argv[2]) await page.screenshot({ path: process.argv[2] + '/aim' + w + '.png' });
  }
  console.log('· 三种屏幕、五种内容、三种跑偏方式：一点都回来，再点不变'); await set('zero'); await page.click('#aimbtn'); await page.keyboard.press('f');
  await page.evaluate(() => SG.app.select([])); await set('one'); await away(5000, 0, 1); await page.keyboard.press('f'); await wait(); assert.ok((await look()).in, 'F 键一样'); await page.emulateMedia({ reducedMotion: 'no-preference' }); await set('text'); await away(3000, 900, 2); await page.click('#aimbtn'); await wait(900); assert.ok((await look()).in, '有过渡动画时也对'); console.log('· 空画布、F 键、带过渡动画');
  assert.deepStrictEqual(errors, []);
  console.log('aim test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
