// 撤销记录：刷新后还能一路撤销到最开始；字迹也一样；很多步也不丢；换电脑式的清空后不留旧记录
const { chromium } = require('playwright');
const path = require('path'), assert = require('assert');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }), page = await b.newPage({ viewport: { width: 1366, height: 820 }, reducedMotion: 'reduce' }), errors = [];
  page.setDefaultTimeout(6000); page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (/撤销记录/.test(m.text())) errors.push(m.text()); });
  const url = 'file://' + path.resolve(__dirname, '..', 'index.html'), ev = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms || 80), step = (s) => console.log('· ' + s);
  await page.goto(url); await ev(() => localStorage.clear()); await page.reload(); await wait(400);
  const st = () => ev(() => [SG.app.S.objects.length, SG.app.ink.strokes.length, SG.app.undoStack.length]), reload = async () => { await wait(1100); await page.reload(); await wait(700); };
  const pen = async (y) => { await page.mouse.move(300, y); await page.mouse.down(); await page.mouse.move(380, y + 10, { steps: 4 }); await page.mouse.up(); await wait(); };

  step('画图、写字、再画图，刷新两次，仍能一步步退回空白，每一步都对');
  const want = [await st()]; const act = async (f) => { await f(); await wait(); want.push(await st()); };
  await act(() => ev(() => SG.AIPrompt.execute(SG.app, [{ op: 'solid', shape: 'cube', a: 2 }]))); await act(() => ev(() => SG.AIPrompt.execute(SG.app, [{ op: 'midpoint', name: 'M', a: 'A', b: 'B' }])));
  await page.keyboard.press('b'); for (const y of [300, 350, 400]) await act(() => pen(y)); await page.keyboard.press('v'); await reload(); assert.strictEqual((await st())[2], 5, '刷新后记录还在');
  await act(() => ev(() => SG.AIPrompt.execute(SG.app, [{ op: 'midpoint', name: 'N', a: 'B', b: 'C' }]))); await page.keyboard.press('b'); await act(() => pen(450)); await page.keyboard.press('v'); await reload();
  const shape = await ev(() => JSON.stringify(SG.app.ink.strokes.map((s) => s.pts.length))); assert.ok(shape.length > 4);
  for (let i = want.length - 2; i >= 0; i--) { await ev(() => SG.app.undo()); assert.deepStrictEqual((await st()).slice(0, 2), want[i].slice(0, 2), '第 ' + i + ' 步'); }
  for (let i = 1; i < want.length; i++) { await ev(() => SG.app.redo()); assert.deepStrictEqual((await st()).slice(0, 2), want[i].slice(0, 2), '重做 ' + i); } assert.strictEqual(await ev(() => JSON.stringify(SG.app.ink.strokes.map((s) => s.pts.length))), shape);

  step('撤销几步后刷新，再撤销也接得上；很多步（200 步）刷新后还在，体积不乱涨');
  await ev(() => { SG.app.undo(); SG.app.undo(); }); const now = await st(); await reload(); assert.deepStrictEqual(await st(), now); await ev(() => SG.app.undo()); assert.strictEqual((await st())[2], now[2] - 1);
  await ev(() => { const a = SG.app; for (let i = 0; i < 230; i++) a.change('t', () => { a.S.get('A').style.size = 3 + (i % 7); }); }); await reload(); assert.strictEqual((await st())[2], 200); const keys = await ev(async () => { const db = await SG.app.undoStore.open(); return new Promise((ok) => { const r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = () => ok(r.result.length); }); }); assert.ok(keys <= 210, '只留用得着的 ' + keys);
  await ev(() => { for (let i = 0; i < 200; i++) SG.app.undo(); }); assert.strictEqual((await st())[2], 0);

  step('没有上次的图时不接旧记录');
  await ev(() => SG.AIPrompt.execute(SG.app, [{ op: 'solid', shape: 'cube', a: 2 }])); await wait(1100); await ev(() => localStorage.clear()); await page.goto('about:blank'); await page.goto(url); await wait(500); assert.ok((await st())[2] <= 1);
  assert.deepStrictEqual(errors, []);
  console.log('undo test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
