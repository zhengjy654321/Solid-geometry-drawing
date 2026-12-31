// 取出截面图（跟着原图变 / 锁定内容）、切开默认留较大的一块并可一键改、AI 新画图的检查
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const shots = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(6000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html')); await page.evaluate(() => localStorage.clear()); await page.reload();
  const ev = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms || 100), step = (s) => console.log('· ' + s);
  const fresh = (cmds) => ev((c) => { const a = SG.app; a.ui.setTool('select'); a.select([]); a.S.clear(); a.undoStack = []; a.work = { kind: 'xy', h: 0 }; a.afterChange(); SG.AIPrompt.execute(a, c); a.fit(); a.draw(); }, cmds);
  const flat = (n) => ev((n) => { const o = SG.app.S.objects.filter((x) => x.type === 'flat')[n || 0]; return o && { d: o.def.data, lock: !!o.def.lock, lost: o.def.lost, fig: SG.app.S.figOf(o.id), id: o.id, name: o.name }; }, n);
  const near = (a, x, t, m) => assert.ok(Math.abs(a - x) < t, (m || '') + ' ' + a + ' ≠ ' + x);
  const len = (l) => l.p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - l.p[i][0], q[1] - l.p[i][1]), 0);
  // 说明书里的圆台内切球示例
  const demo = await ev(() => JSON.parse(/示例（圆台内切球[^\n]*\n(\[.*\])/.exec(SG.AIPrompt.SYSTEM_PROMPT)[1]));

  step('AI 说明里的圆台内切球示例能画出来，切点在球面上；拼出来的假圆台、假圆锥会被指出');
  await fresh(demo); near(await ev(() => SG.V.dist(SG.app.S.get('O').v, SG.app.S.get('T').v)), 2, 1e-9, '切点'); assert.strictEqual(await ev(() => SG.AIPrompt.fakeSolid(SG.app)), ''); if (shots) await page.screenshot({ path: shots + '/g1.png' });
  const ring = (z, r, n) => [{ op: 'point', name: n, coord: [0, 0, z] }, { op: 'circle', center: n, radius: r }, { op: 'point', name: n + '1', coord: [r, 0, z] }, { op: 'point', name: n + '2', coord: [-r, 0, z] }];
  await fresh(ring(0, 4, 'P').concat(ring(4, 1, 'Q'), [{ op: 'segment', a: 'P1', b: 'Q1' }, { op: 'segment', a: 'P2', b: 'Q2' }])); assert.ok((await ev(() => SG.AIPrompt.fakeSolid(SG.app))).includes('coneFrustum'));
  await fresh(ring(0, 2, 'P').concat([{ op: 'point', name: 'S', coord: [0, 0, 3] }, { op: 'point', name: 'P3', coord: [0, 2, 0] }], ['P1', 'P2', 'P3'].map((x) => ({ op: 'segment', a: 'S', b: x })))); assert.ok((await ev(() => SG.AIPrompt.fakeSolid(SG.app))).includes('"cone"'));

  step('取出圆台的轴截面：梯形、大圆、参考线、点都在；尺寸准确；正对屏幕');
  await fresh(demo); await ev(() => { const S = SG.app.S; SG.app.select(S.objects.find((o) => o.isSection).id); }); await page.click('#quickbar button:text-is("取出截面图")'); await wait(150);
  let f = await flat(); near(f.d.w, 8, 1e-3, '宽'); near(f.d.h, 4, 1e-3, '高'); const box = f.d.lines.filter((l) => l.p.length === 5); assert.strictEqual(box.length, 1, '梯形'); near(len(box[0]), 8 + 2 + 10, 2e-3, '梯形周长');
  const circ = f.d.lines.filter((l) => l.p.length > 60); assert.strictEqual(circ.length, 1); near(len(circ[0]), 4 * Math.PI, 2e-3, '大圆'); for (const n of ['O', 'O1', 'O2', 'A', 'B', 'T']) assert.ok(f.d.dots.some((d) => d.name === n), n); assert.ok(f.d.lines.some((l) => l.c === '#1f6fd1'), '参考线保留颜色'); const D = Object.fromEntries(f.d.dots.map((d) => [d.name, d])); assert.ok(D.O2.y > D.O1.y, '上下方向和原图一致');
  const bx = () => ev(() => { const F = SG.app.figs; F.settle(); return F.list.map((x) => F.box(x.id)); }); let B = await bx(); assert.ok(B[0][2] < B[1][0] || B[1][2] < B[0][0] || B[0][3] < B[1][1] || B[1][3] < B[0][1], '不重叠 ' + JSON.stringify(B)); near((B[1][2] - B[1][0]) / (B[1][3] - B[1][1]), 2, 0.01, '正对屏幕'); if (shots) await page.screenshot({ path: shots + '/g2.png' });
  await ev(() => SG.app.undo()); assert.strictEqual(await flat(), undefined, '一步撤销'); await ev(() => SG.app.redo()); await wait(); assert.ok(await flat());

  step('不能旋转，拖动是挪位置；转原图时它不动');
  const R = await ev(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left, r.top]; });
  B = await bx(); const c = [(B[1][0] + B[1][2]) / 2 + R[0] + 3, B[1][3] + R[1] - 12]; await page.mouse.move(c[0], c[1]); await page.mouse.down(); await page.mouse.move(c[0] + 20, c[1] - 10, { steps: 3 }); await page.mouse.move(c[0] + 40, c[1] - 25, { steps: 3 }); await page.mouse.up(); await wait(); let B2 = await bx(); near(B2[1][0] - B[1][0], 40, 1, '拖动'); near(B2[1][2] - B2[1][0], B[1][2] - B[1][0], 0.01, '形状不变');
  await ev(() => SG.app.undo()); await wait(); near((await bx())[1][0], B[1][0], 1, '拖动可撤销');
  await ev(() => { SG.app.figs.setCur(SG.app.S.figs[1].id); SG.app.rotateView(60, 20); }); await wait(); B2 = await bx(); near(B2[1][0], B[1][0], 0.01); near(B2[1][3], B[1][3], 0.01); assert.strictEqual(await ev(() => SG.app.figs.cur().id), 'f1', '摇杆转的是原图');

  step('原图变，它跟着变；锁定内容后不变；解锁又跟上；原图删掉后保留');
  const h = (v) => ev((v) => SG.app.change('t', () => SG.app.C.exec({ op: 'setParam', target: 'O1', key: 'h', value: v })), v); const setH = async (v) => { await ev((v) => SG.app.change('t', () => { SG.app.S.objects.find((o) => o.type === 'solid').def.params.h = v; }), v); await wait(); };
  void h; await setH(6); near((await flat()).d.h, 6, 1e-3, '跟着变'); await ev(() => SG.app.select(SG.app.S.objects.find((o) => o.type === 'flat').id)); await page.click('#quickbar button:has-text("锁定内容")'); await setH(3); near((await flat()).d.h, 6, 1e-3, '锁定后不变'); await ev(() => SG.app.select(SG.app.S.objects.find((o) => o.type === 'flat').id)); await page.click('#quickbar button:has-text("跟着原图变")'); await wait(); near((await flat()).d.h, 4.5, 1e-3, '解锁后更新');
  await ev(() => SG.app.loadData(JSON.parse(JSON.stringify(SG.app.fileData())))); await wait(); await setH(5); near((await flat()).d.h, 5, 1e-3, '存盘后仍跟随'); await ev(() => SG.app.change('t', () => SG.app.S.remove(SG.app.S.objects.find((o) => o.isSection).id))); await wait(); f = await flat(); assert.ok(f && f.lost, '保留'); near(f.d.h, 5, 1e-3);

  step('多面体、内切球、斜截面、水平面、半球的切面；没截到东西时说明');
  await fresh([{ op: 'solid', shape: 'cube', a: 2 }, { op: 'insphere', solid: 'ABCD-A1B1C1D1' }, { op: 'section', solid: 'ABCD-A1B1C1D1', plane: ['A', 'C', 'B1'] }]); await ev(() => SG.app.figs.takeFlat(['A', 'C', 'B1'].map((n) => SG.app.S.get(n).id))); f = await flat(); assert.strictEqual(f.d.lines.filter((l) => l.p.length === 2).length, 3, '三角形三条边不重复'); near(len(f.d.lines.find((l) => l.p.length > 60)), 2 * Math.PI * Math.sqrt(2 / 3), 2e-3, '内切球的截线');
  await ev(() => { const a = SG.app; const p = a.change('t', () => a.C.exec({ op: 'plane', mode: 'axis', axis: 'xy', offset: 1, name: 'μ' }).main); a.figs.takeFlat(p); }); f = await flat(1); assert.strictEqual(f.d.lines.filter((l) => l.p.length === 2).length, 5, '正方形加上截面三角形的交线'); near(f.d.w, 2, 1e-6); assert.ok(f.name !== (await flat(0)).name);
  const n0 = await ev(() => SG.app.S.objects.length); assert.ok((await ev(() => { const a = SG.app, p = a.change('t', () => a.C.exec({ op: 'plane', mode: 'axis', axis: 'xy', offset: 9, name: 'ν' }).main); a.figs.takeFlat(p); return document.getElementById('toast').textContent; })).includes('没有')); assert.strictEqual(await ev(() => SG.app.S.objects.length), n0 + 1, '失败时不留东西');
  await fresh([{ op: 'point', name: 'O', coord: [0, 0, 0] }, { op: 'sphere', center: 'O', radius: 2 }, { op: 'plane', name: 'α', mode: 'axis', axis: 'xy', offset: 1 }, { op: 'cut', target: '球O', plane: 'α', keep: 'above', name: '冠' }]); await ev(() => SG.app.select(SG.app.S.get('冠').id)); await page.click('#quickbar button:text-is("取出截面图")'); await wait(); f = await flat(); near(f.d.w, 2 * Math.sqrt(3), 0.02, '球冠底面圆');
  await fresh([{ op: 'solid', shape: 'cylinder', r: 1, h: 3 }, { op: 'point', name: 'X', coord: [0, 0, 1.5] }, { op: 'plane', name: 'β', mode: 'pointNormal', point: 'X', normal: [1, 0, 1] }, { op: 'takeSection', plane: 'β' }]); await wait(); f = await flat(); assert.ok(f, 'AI 指令也能取'); near(Math.max(f.d.w, f.d.h), 2 * Math.SQRT2, 1e-3, '椭圆长轴'); near(Math.min(f.d.w, f.d.h), 2, 1e-3, '短轴');

  step('左侧工具取出截面；在截面图上取点会吸附；不能和立体连线；立体不会建到里面');
  await fresh([{ op: 'solid', shape: 'cube', a: 2 }]); await ev(() => SG.app.ui.setTool('takeFlat')); const at = async (p) => { await page.mouse.click(p[0] + R[0], p[1] + R[1]); await wait(80); }; const P = (n) => ev((n) => { const o = SG.app.S.get(n); return SG.app.figs.camOf(o.id).project(o.v); }, n); for (const n of ['A', 'C', 'C1']) await at(await P(n)); await wait(); f = await flat(); near(f.d.w, 2 * Math.SQRT2, 1e-3); near(f.d.h, 2, 1e-3); assert.strictEqual(await ev(() => SG.app.undoStack.length), 2);
  const node = await ev(() => { const o = SG.app.S.objects.find((x) => x.type === 'flat'), p = SG.Flat.nodes(o)[0]; return [SG.app.figs.camOf(o.id).project(p), o.id]; }); await ev(() => SG.app.ui.setTool('segment')); await at([node[0][0] + 4, node[0][1] - 3]); const q = await ev(() => { const S = SG.app.S, o = S.objects.filter((x) => x.type === 'point').pop(); return [S.figOf(o.id), SG.app.figs.camOf(o.id).project(o.v)]; }); assert.strictEqual(q[0], f.fig); near(q[1][0], node[0][0], 0.01); await at(await P('B1')); assert.ok((await page.textContent('#toast')).includes('不能和立体图形连')); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');

  step('切开：默认留较大的一块，提示条说明并可一键改；仍是一步撤销');
  const cutAt = async (pts) => { await ev(() => SG.app.ui.setTool('cutKeep')); await at(await ev(() => { const S = SG.app.S, A = S.get('A1').v, C = S.get('C1').v; return SG.app.cam.project(SG.V.lerp(A, C, 0.6)); })); for (const n of pts) await at(await P(n)); };
  await fresh([{ op: 'solid', shape: 'cube', a: 2 }]); await cutAt(['A', 'C', 'B1']); const vol = () => ev(() => { const a = SG.app, o = a.S.objects.filter((x) => x.type === 'solid' && !x.hidden).pop(); return a.S.evalDef(a.C.measureDef({ type: 'volume', items: [o.id] })).value; });
  near(await vol(), 8 - 8 / 6, 1e-6, '留大的'); assert.ok((await page.textContent('#newnote button.on')).includes('D')); if (shots) await page.screenshot({ path: shots + '/g3.png' }); await page.click('#newnote button:has-text("B")'); await wait(); near(await vol(), 8 / 6, 1e-6, '改留小的'); await page.click('#newnote button:not(.on):not(.x)'); await wait(); near(await vol(), 8 - 8 / 6, 1e-6, '又改回来'); await ev(() => SG.app.undo()); near(await vol(), 8, 1e-9, '一步撤销');
  const big = (cmds, name) => fresh(cmds).then(() => ev((n) => { const o = SG.app.S.get(n); return SG.V.centroid(o.v.P); }, name));
  assert.ok((await big([{ op: 'solid', shape: 'cone', r: 2, h: 4 }, { op: 'plane', name: 'α', mode: 'axis', axis: 'xy', offset: 0.5 }, { op: 'cut', target: 'O', plane: 'α', name: '块' }], '块').catch(() => [0, 0, 9]))[2] > 0.5, '圆锥：z>0.5 的部分体积较大'); assert.ok((await big([{ op: 'solid', shape: 'cone', r: 2, h: 4 }, { op: 'plane', name: 'α', mode: 'axis', axis: 'xy', offset: 1.5 }, { op: 'cut', target: 'O', plane: 'α', name: '块' }], '块'))[2] < 1.5, '圆锥：下面较大');
  assert.deepStrictEqual(errors, []);
  console.log('flat test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
