// 多个图形：从工具栏新画的立体自成一个图形、各自原地旋转；拆开、合并；修复旧文件
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  await page.evaluate(() => localStorage.clear()); await page.reload();
  const ev = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms || 100), step = (s) => console.log('· ' + s);
  const figs = () => ev(() => { const F = SG.app.figs; F.settle(); return F.list.map((f) => ({ id: f.id, name: F.name(f.id), box: F.box(f.id), c: SG.app.cam.project(SG.V.add(f.c, f.T)) })); });
  const mid = (q) => [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2];
  const spin = async (msg) => { const a = await figs(); for (const [x, y] of [[50, 0], [70, 25], [90, -40]]) { await ev(([x, y]) => SG.app.rotateView(x, y), [x, y]); await wait(40); const c = await figs(); a.forEach((f, i) => { const p = f.c, q = c[i].c, m = mid(c[i].box), size = Math.hypot(f.box[2] - f.box[0], f.box[3] - f.box[1]); assert.ok(Math.hypot(m[0] - q[0], m[1] - q[1]) < size * 0.3, '中心在图形里'); assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 2, msg + ' ' + f.name + ' ' + p + ' → ' + q); }); } };
  const apart = (fs) => fs.forEach((f, i) => fs.slice(i + 1).forEach((g) => assert.ok(f.box[2] < g.box[0] || g.box[2] < f.box[0] || f.box[3] < g.box[1] || g.box[3] < f.box[1], '重叠 ' + f.name + ' ' + g.name)));
  const make = async (cat, name) => { await page.click(`#toolbar .cat[title="${cat}"]`); await page.click(`#flyout .tool:has(b:text-is("${name}"))`); await page.click('#modal .foot button.primary'); await wait(150); };

  step('依次画三个立体：各成一组、不重叠、点名不重复、原地旋转');
  await make('立体', '正方体'); assert.strictEqual((await figs()).length, 0, '只有一个时照旧');
  await make('立体', '正四面体'); await make('立体', '正方体');
  let f = await figs(); assert.strictEqual(f.length, 3); apart(f); await spin('旋转');
  assert.ok(await ev(() => { const n = SG.app.S.objects.filter((o) => o.type === 'point').map((o) => o.name); return new Set(n).size === n.length; }));
  await ev(() => SG.app.undo()); assert.strictEqual((await figs()).length, 2); await ev(() => SG.app.undo()); assert.strictEqual((await figs()).length, 0); await ev(() => { SG.app.redo(); SG.app.redo(); }); await wait(); assert.strictEqual((await figs()).length, 3); await spin('撤销重做后');

  step('工作面选在某个面上：接着那个图形画，属于同一组');
  await ev(() => { const S = SG.app.S, id = S.figs[1].id, p = S.objects.find((o) => o.type === 'polygon' && S.figOf(o.id) === id); SG.app.setWork({ kind: 'ref', ref: p.id }); });
  await make('立体', '正方体'); assert.strictEqual((await figs()).length, 3); assert.strictEqual(await ev(() => { const S = SG.app.S, o = S.objects.filter((x) => x.type === 'solid').pop(); return S.figOf(o.id); }), 'f2');
  await ev(() => { SG.app.undo(); SG.app.setWork({ kind: 'xy', h: 0 }); });

  step('连起来自动合并；手动合并与拆开');
  await ev(() => { const S = SG.app.S, P = (id) => S.objects.find((o) => o.type === 'point' && S.figOf(o.id) === id).id; SG.app.change('t', () => { SG.app.C.ensureSegment(P('f1'), P('f2')); }); }); await wait(); assert.strictEqual((await figs()).length, 2);
  await ev(() => SG.app.undo()); await wait(); assert.strictEqual((await figs()).length, 3);
  await ev(() => { const S = SG.app.S; SG.app.select(S.objects.filter((o) => o.type === 'solid').slice(0, 2).map((o) => o.id)); }); await page.click('#quickbar button:has-text("合成一个图形")'); await wait(); assert.strictEqual((await figs()).length, 2);
  await ev(() => { const S = SG.app.S; SG.app.select(S.objects.find((o) => o.type === 'solid').id); }); await page.click('#quickbar button:has-text("单独成一个图形")'); await wait(); assert.strictEqual((await figs()).length, 3); await spin('拆开后');

  step('旧文件：误归在一起、相距很远的立体，打开时自动拆开');
  await ev(() => { const a = SG.app; a.S.clear(); SG.AIPrompt.execute(a, [{ op: 'solid', shape: 'cube', a: 2 }, { op: 'solid', shape: 'cube', a: 2, origin: [40, 30, 0] }, { op: 'point', name: 'Z', coord: [1, 1, 1] }]); a.figs.ensure(); const j = JSON.parse(JSON.stringify(a.fileData())); a.loadData(j); }); await wait();
  assert.strictEqual((await figs()).length, 2); await spin('修复后');
  await ev(() => { const a = SG.app; a.S.clear(); SG.AIPrompt.execute(a, [{ op: 'solid', shape: 'cube', a: 2 }, { op: 'solid', shape: 'cube', a: 2, origin: [4, 0, 0] }]); a.figs.ensure(); a.loadData(JSON.parse(JSON.stringify(a.fileData()))); }); assert.strictEqual((await figs()).length, 1, '挨得近的不拆');
  assert.deepStrictEqual(errors, []);
  console.log('figs test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
