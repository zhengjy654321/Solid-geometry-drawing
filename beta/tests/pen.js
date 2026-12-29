// 画笔（测试版）：书写、跟随图形、圈选、改挂、三种橡皮、撤销、保存、导出、触屏与触控笔
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const shots = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const ctx = await b.newContext({ viewport: { width: 1300, height: 850 }, hasTouch: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const url = 'file://' + path.resolve(__dirname, '..', 'index.html');
  await page.goto(url);
  await page.evaluate(() => localStorage.clear()); await page.reload();
  const ev = (f, a) => page.evaluate(f, a);
  const step = (s) => console.log('· ' + s);
  const rect = await ev(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left, r.top]; });
  const wait = (ms) => page.waitForTimeout(ms || 60);
  const line = async (pts) => { await page.mouse.move(pts[0][0] + rect[0], pts[0][1] + rect[1]); await page.mouse.down(); for (const p of pts.slice(1)) await page.mouse.move(p[0] + rect[0], p[1] + rect[1], { steps: 8 }); await page.mouse.up(); await wait(); };
  const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0 + 2]];
  const n = () => ev(() => SG.app.ink.strokes.length);
  const at = (i) => ev((i) => { const k = SG.app.ink; k.settle(); const s = k.strokes[i < 0 ? k.strokes.length + i : i]; return k.screen(s)[0]; }, i);
  const near = (p, q, t, m) => assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < (t || 1), (m || '') + ' ' + p + ' / ' + q);
  const proj = (nm) => ev((nm) => SG.app.cam.project(SG.app.S.get(nm).v), nm);
  const btn = (t) => page.click(`#penbar button:text-is("${t}")`);
  const setFollow = (v) => ev((v) => SG.app.ink.set('follow', v), v);

  await ev(() => { SG.AIPrompt.execute(SG.app, [{ op: 'solid', shape: 'cube', a: 2 }, { op: 'labels', show: true }]); SG.app.fit(); });
  await wait(150);

  step('工作面参考网格可以直接开关');
  assert.ok(!(await page.isVisible('#toolopts .wgrid')), '默认底面没有参考网格，不显示开关');
  await ev(() => SG.app.setWork({ kind: 'ref', ref: SG.app.S.objects.find((o) => o.type === 'polygon').id }));
  const wg = () => ev(() => [!!SG.app.viewOptions(false).workPlane, SG.app.work.kind]);
  assert.deepStrictEqual(await wg(), [true, 'ref']);
  if (shots) { await wait(); await page.screenshot({ path: shots + '/g1.png' }); }
  await page.click('#toolopts .wgrid');
  assert.deepStrictEqual(await wg(), [false, 'ref'], '关掉网格，工作面不变');
  if (shots) { await wait(); await page.screenshot({ path: shots + '/g2.png' }); }
  await page.click('#toolopts .wgrid'); assert.deepStrictEqual(await wg(), [true, 'ref']);
  await ev(() => SG.app.setWork({ kind: 'xy', h: 0 })); await wait();

  step('写字：固定在屏幕上，旋转不动，缩放跟着走');
  await page.click('#toolbar .cat[title="画笔"]');
  assert.ok(await page.isVisible('#penbar'));
  await line([[40, 100], [140, 120], [100, 180]]);
  assert.strictEqual(await n(), 1);
  near(await at(0), [40, 100], 1, '起点');
  await ev(() => SG.app.rotateView(50, 10)); await wait();
  near(await at(0), [40, 100], 1, '旋转后不动');
  await ev(() => SG.app.ui.zoomAt(0, 0, 1.5)); await wait();
  near(await at(0), [60, 150], 1, '跟着缩放');
  await ev(() => SG.app.setView(32, 18)); await wait(100);
  const rel = await ev(() => { const k = SG.app.ink, c = SG.app.cam; k.settle(); return SG.V.dist(c.target, k.target); });
  assert.ok(rel < 1e-9);

  step('跟随图形：挂在最近的点上；连写的几笔挂在一起');
  await setFollow(true);
  let A = await proj('A');
  await line([[A[0] - 30, A[1] + 12], [A[0] - 20, A[1] + 32]]);
  await line([[A[0] - 34, A[1] + 26], [A[0] - 14, A[1] + 26]]);
  const an = await ev(() => SG.app.ink.strokes.slice(-2).map((s) => SG.app.S.map.get(s.a.id).name));
  assert.deepStrictEqual(an, ['A', 'A']);
  await ev(() => SG.app.rotateView(70, 15)); await wait();
  A = await proj('A');
  near(await at(-2), [A[0] - 30, A[1] + 12], 1, '跟着 A 转');
  await ev(() => SG.app.setView(32, 18)); await wait(100);

  step('附近没有点：挂在面上');
  const mid = await ev(() => { const c = SG.app.cam, q = (m) => SG.app.S.get(m).v; const P = c.project(SG.V.mid(q('A'), q('B1'))); return P; });
  await line([[mid[0] - 8, mid[1]], [mid[0] + 8, mid[1] + 4]]);
  assert.ok(await ev(() => { const s = SG.app.ink.strokes.slice(-1)[0]; return s.a.u != null && SG.app.S.map.get(s.a.id).type === 'polygon'; }));

  step('圈选：只选笔记；拖动、复制、改颜色、删除、撤销');
  await btn('圈选');
  A = await proj('A');
  await line(box(A[0] - 60, A[1] - 10, A[0] + 12, A[1] + 60));
  assert.strictEqual(await ev(() => SG.app.ink.sel.size), 2);
  assert.strictEqual(await ev(() => SG.app.sel.length), 0);
  if (shots) await page.screenshot({ path: shots + '/pen1.png' });
  const p0 = await at(-3);
  await line([[A[0] - 24, A[1] + 24], [A[0] - 64, A[1] + 44]]);
  near(await at(-3), [p0[0] - 40, p0[1] + 20], 1.5, '拖动');
  assert.ok(await ev(() => !!SG.app.ink.strokes.slice(-3)[0].a), '拖动后仍挂着');
  await btn('复制'); assert.strictEqual(await n(), 6);
  await page.click('#penbar .dot >> nth=3');
  assert.strictEqual(await ev(() => SG.app.ink.strokes.slice(-1)[0].c), '#2b8a3e');
  await btn('删除'); assert.strictEqual(await n(), 4);
  await btn('↶ 撤销'); assert.strictEqual(await n(), 6);
  await btn('↶ 撤销'); await btn('↶ 撤销'); assert.strictEqual(await n(), 4);

  step('圈中后开关跟随、改挂');
  A = await proj('A');
  await line(box(4, A[1] - 0, A[0] - 20, A[1] + 90));
  assert.strictEqual(await ev(() => SG.app.ink.sel.size), 2);
  const q0 = await at(-3);
  await btn('跟随图形：开'); await btn('跟随图形：关'); await btn('跟随图形：开');
  assert.ok(await ev(() => !SG.app.ink.strokes.slice(-3)[0].a));
  near(await at(-3), q0, 1, '关闭跟随时位置不变');
  await btn('改挂到…');
  assert.ok(!(await page.isVisible('#penbar')));
  const B1 = await proj('B1');
  await page.mouse.click(B1[0] + rect[0], B1[1] + rect[1]); await wait(100);
  assert.ok(await page.isVisible('#penbar'), '选完回到画笔');
  assert.strictEqual(await ev(() => SG.app.S.map.get(SG.app.ink.strokes.slice(-3)[0].a.id).name), 'B1');
  near(await at(-3), q0, 1, '改挂时位置不变');
  if (shots) await page.screenshot({ path: shots + '/pen2.png' });
  if (await page.isVisible('#pickbar button.nl')) {
    await page.click('#pickbar button.nl');
    assert.notStrictEqual(await ev(() => (SG.app.S.map.get(SG.app.ink.strokes.slice(-3)[0].a.id) || {}).name), 'B1', '下一层可换挂的对象');
    await btn('↶ 撤销');
  }

  step('被挂的点删掉：笔记停在原地，撤销后恢复跟随');
  const hung = await at(-3), cnt = await n();
  await ev(() => { const S = SG.app.S; SG.app.change('t', () => S.remove(S.objects.find((o) => o.type === 'solid').id)); }); await wait();
  assert.strictEqual(await n(), cnt);
  assert.ok(await ev(() => SG.app.ink.strokes.every((s) => !s.a)));
  near(await at(-3), hung, 1, '停在原地');
  await ev(() => SG.app.undo()); await wait();
  assert.ok(await ev(() => !!SG.app.ink.strokes.slice(-3)[0].a));

  step('三种橡皮');
  await ev(() => SG.app.change('t', () => SG.app.ink.clear())); await setFollow(false);
  await btn('✎ 笔');
  await line([[40, 200], [200, 200]]); await line([[40, 230], [200, 230]]); await line([[40, 260], [200, 260]]);
  await btn('橡皮'); await btn('整笔擦');
  await line([[120, 190], [120, 212]]); assert.strictEqual(await n(), 2);
  await btn('局部擦'); await btn('小');
  await line([[120, 222], [120, 238]]); assert.strictEqual(await n(), 3, '擦断成两笔');
  assert.ok(await ev(() => { const k = SG.app.ink; return k.strokes.every((s) => k.screen(s).every((p) => Math.hypot(p[0] - 120, p[1] - 230) > 7)); }));
  await btn('圈选擦');
  await line(box(30, 245, 90, 275)); assert.strictEqual(await n(), 3, '不到一半不擦');
  await line(box(30, 245, 160, 275)); assert.strictEqual(await n(), 2);
  for (let i = 0; i < 3; i++) await btn('↶ 撤销');
  assert.strictEqual(await n(), 3);
  await btn('清空'); assert.strictEqual(await n(), 0); await btn('↶ 撤销'); assert.strictEqual(await n(), 3);
  await btn('荧光笔'); await line([[40, 300], [200, 300]]);
  assert.ok(await ev(() => SG.app.ink.strokes[3].hl === 1));

  step('导出可选带不带；存文件、刷新后还在；数据与正式版分开');
  const boxes = await ev(() => { const f = () => SG.app.exportDL().labels.filter((i) => i.k === 'path').length; const a = f(); SG.app.view.exportInk = false; const c = f(); SG.app.view.exportInk = true; return [a, c, SG.app.exportCanvas(1).width]; });
  assert.ok(boxes[0] === 4 && boxes[1] === 0 && boxes[2] > 100);
  await wait(600);
  assert.ok(await ev(() => Object.keys(localStorage).every((k) => k.startsWith('sgbeta.')) && localStorage.getItem('sgbeta.autosave')));
  const before = await at(3);
  const file = await ev(() => JSON.stringify(SG.app.fileData()));
  await page.reload(); await wait(300);
  assert.strictEqual(await n(), 4); near(await at(3), before, 1, '刷新后位置不变');
  await ev((f) => { SG.app.ink.clear(); SG.app.loadData(JSON.parse(f)); }, file); await wait();
  assert.strictEqual(await n(), 4);
  await ev(() => SG.app.loadData({ objects: [] })); assert.strictEqual(await n(), 0, '旧文件没有笔记也能打开');
  await ev(() => SG.app.undo()); assert.strictEqual(await n(), 4);

  step('触屏：单指书写，双指缩放不留笔迹；触控笔有压力且防误触');
  await ev(() => SG.app.ink.setOn(true)); await btn('✎ 笔');
  const cdp = await ctx.newCDPSession(page);
  const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0] + rect[0], y: p[1] + rect[1], id: i })) });
  await T('touchStart', [[60, 340]]); for (let i = 1; i < 8; i++) await T('touchMove', [[60 + i * 10, 340]]); await T('touchEnd', []); await wait();
  assert.strictEqual(await n(), 5);
  const sc = await ev(() => SG.app.cam.scale);
  await T('touchStart', [[300, 300]]); await T('touchMove', [[305, 300]]); await T('touchStart', [[300, 300], [400, 300]]);
  for (let i = 1; i < 6; i++) await T('touchMove', [[300 - i * 10, 300], [400 + i * 10, 300]]);
  await T('touchEnd', []); await wait();
  assert.strictEqual(await n(), 5); assert.ok((await ev(() => SG.app.cam.scale)) > sc * 1.5);
  const M = (type, x, y, f) => cdp.send('Input.dispatchMouseEvent', { type, x: x + rect[0], y: y + rect[1], button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'pen', force: f });
  await M('mousePressed', 60, 380, 0.2); for (let i = 1; i < 10; i++) await M('mouseMoved', 60 + i * 12, 380, 0.2 + i * 0.08); await M('mouseReleased', 170, 380, 0); await wait();
  assert.strictEqual(await n(), 6);
  assert.ok(await ev(() => { const p = SG.app.ink.strokes[5].pts; return p[0].length === 3 && p[p.length - 2][2] > p[0][2]; }), '压力');
  await T('touchStart', [[60, 420]]); await T('touchMove', [[100, 420]]); await T('touchEnd', []); await wait();
  assert.strictEqual(await n(), 6, '手指不再写字');

  step('退出后图形照常能选');
  await page.keyboard.press('Escape'); assert.ok(!(await page.isVisible('#penbar')));
  await ev(() => SG.app.fit()); await wait(150);
  const C = await proj('B'); await page.mouse.click(C[0] + rect[0], C[1] + rect[1]); await wait();
  assert.strictEqual(await ev(() => SG.app.S.map.get(SG.app.sel[0]).name), 'B');
  assert.deepStrictEqual(errors, []);
  console.log('pen test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
