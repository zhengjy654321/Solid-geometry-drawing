// 参数：算式联动、改名、删除、撤销、存盘、多个图形、自动核对、界面；没用参数的图形不受影响
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const shots = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(6000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html')); await page.evaluate(() => { localStorage.clear(); localStorage.setItem('sgbeta.settings', JSON.stringify({ ai: { apiKey: 'sk' } })); }); await page.reload();
  const ev = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms || 100), step = (s) => console.log('· ' + s), near = (a, x, t, m) => assert.ok(Math.abs(a - x) < (t || 1e-9), (m || '') + ' ' + a + ' ≠ ' + x);
  const fresh = (c) => ev((c) => { const a = SG.app; a.ui.setTool('select'); a.select([]); a.S.clear(); a.setControls([]); a.undoStack = []; a.afterChange(); if (c) { SG.AIPrompt.execute(a, c); a.fit(); a.draw(); } }, c);
  const run = (c) => ev((c) => { try { SG.AIPrompt.execute(SG.app, c); return ''; } catch (e) { return e.message; } }, c);
  const set = (n, v) => ev(([n, v]) => { SG.app.change('t', () => { SG.Params.find(SG.app.S, n).def.val = v; }); }, [n, v]);
  const g = (f) => ev((f) => new Function('S', 'g', 'V', 'return ' + f)(SG.app.S, (n) => SG.app.S.get(n).v, SG.V), f);
  const cube = [{ op: 'param', name: 'x', value: 2, min: 1, max: 4 }, { op: 'solid', shape: 'cube', a: 'x' }, { op: 'point', name: 'O', coord: ['x/2', 'x/2', 'x/2'] }, { op: 'sphere', center: 'O', radius: 'x/2' }];

  step('一个参数带动几个尺寸；改名、撤销、存盘后仍有效；直接填数就脱开；删掉参数停在当前值');
  await fresh(cube); await set('x', 3); near(await g("V.dist(g('A'),g('B'))"), 3); near(await g("S.objects.find(o=>o.type==='sphere').v.r"), 1.5); near(await g("g('O')[2]"), 1.5);
  await ev(() => SG.app.undo()); near(await g("V.dist(g('A'),g('B'))"), 2, 1e-9, '撤销'); await ev(() => SG.app.redo()); await ev(() => { const a = SG.app; a.change('n', () => { SG.Params.find(a.S, 'x').name = 't2'; }); a.loadData(JSON.parse(JSON.stringify(a.fileData()))); }); await set('t2', 4); near(await g("V.dist(g('A'),g('B'))"), 4, 1e-9, '改名、存盘后'); assert.strictEqual(await ev(() => { const o = SG.app.S.objects.find((x) => x.type === 'sphere'); return SG.Params.show(SG.app.S, o.exprs.r); }), 't2/2');
  assert.strictEqual(await run([{ op: 'setParam', target: '球O', key: 'r', value: 1 }]), ''); await set('t2', 3); near(await g("S.objects.find(o=>o.type==='sphere').v.r"), 1); near(await g("V.dist(g('A'),g('B'))"), 3); await run([{ op: 'setParam', target: '球O', key: 'r', value: 't2/3' }]); near(await g("S.objects.find(o=>o.type==='sphere').v.r"), 1);
  await ev(() => SG.app.change('d', () => SG.app.S.remove(SG.Params.find(SG.app.S, 't2').id))); near(await g("V.dist(g('A'),g('B'))"), 3); assert.ok(await ev(() => SG.app.S.objects.every((o) => !o.exprs && !o.err)));

  step('角度用度、由算式得到的参数、各种指令；写错时说清楚且不留下东西');
  await fresh([{ op: 'param', name: 'θ', min: 'atan(3/4)', max: 'atan(4/3)', unit: '°' }, { op: 'param', name: 'R', expr: '2+1/tan(θ)' }, { op: 'point', name: 'R', coord: ['R', 0, 0] }, { op: 'point', name: 'A', coord: [0, 0, 0] }, { op: 'pointOnLine', name: 'M', a: 'A', b: 'R', t: '1/R' }, { op: 'pointAlongNormal', name: 'P', base: 'A', dist: '2sin(θ)' }, { op: 'plane', name: 'α', mode: 'axis', axis: 'xy', offset: 'R/4' }, { op: 'circle', center: 'A', radius: 'R-1' }, { op: 'rotatePoint', name: 'Q', point: 'R', axis: ['A', 'P'], angle: 'θ' }]);
  const chk = async (t) => { const T = (t * Math.PI) / 180, R = 2 + 1 / Math.tan(T); near(await g("g('R')[0]"), R, 1e-9, '同名的点'); near(await g("g('M')[0]"), 1); near(await g("g('P')[2]"), 2 * Math.sin(T)); near(await g("S.objects.find(o=>o.type==='circle').v.r"), R - 1); near(await g("g('α').o[2]"), R / 4); near(await g("g('Q')[0]"), R * Math.cos(T), 1e-9); };
  await chk((Math.atan(3 / 4) * 180) / Math.PI / 2 + (Math.atan(4 / 3) * 180) / Math.PI / 2); await set('θ', 40); await chk(40); await set('θ', 50); await chk(50);
  const n0 = await g('S.objects.length'); for (const [c, m] of [[[{ op: 'point', name: 'Z', coord: ['yy', 0, 0] }], '未知的量 yy'], [[{ op: 'param', name: 'θ', value: 1 }], '已经有'], [[{ op: 'param', name: 'sin' }], '函数'], [[{ op: 'point', name: 'Z', coord: ['θ+*2', 0, 0] }], '有误'], [[{ op: 'solid', shape: 'prism', n: 4, a: 'θ-90', h: 2 }], '正数']]) { const e = await run(c); assert.ok(e.includes(m), JSON.stringify(c) + ' → ' + e); } assert.strictEqual(await g('S.objects.length'), n0);
  assert.strictEqual(await run([{ op: 'param', name: 'u', expr: 'R*2' }]), ''); assert.ok(await ev(() => { const S = SG.app.S; try { SG.app.S.objects.find((o) => o.name === 'R' && o.type === 'param').def.expr = SG.Params.parse(S, 'u+1').src; S.recompute(); return S.objects.filter((o) => o.err).length > 0; } catch (e) { return false; } }), '互相引用时报错而不是卡死');

  step('多个图形：各用各的参数；单独新建的不受影响；旋转、转其他图后坐标不乱');
  await fresh(cube); await ev(() => { const a = SG.app, r = a.figs.build(() => SG.AIPrompt.runAll(a, [{ op: 'param', name: 'x', value: 1, min: 0.5, max: 3 }, { op: 'point', name: 'A', coord: ['x', 0, 0] }, { op: 'point', name: 'B', coord: [0, '2x', 0] }, { op: 'sphere', center: 'A', radius: 'x' }])); a.afterChange(); a.ink.ai.placeBeside(r.fig, new Set()); a.draw(); a.rotateView(70, 20); a.draw(); });
  const two = () => ev(() => { const S = SG.app.S, r = {}; for (const f of S.figs) r[f.id] = S.withScope(f.id, () => [SG.V.dist(S.get('A').v, S.get('B').v), S.localPt(S.get('A'))]); return r; }); let t = await two(); near(t.f1[0], 2); near(t.f2[0], Math.sqrt(5)); near(t.f2[1][0], 1, 1e-6);
  await ev(() => { const S = SG.app.S; SG.app.change('t', () => { SG.Params.find(S, 'x', 'f2').def.val = 2; }); SG.app.rotateView(-30, 10); SG.app.draw(); SG.app.figs.setCur('f1'); SG.app.rotateView(50, 0); SG.app.draw(); }); t = await two(); near(t.f1[0], 2); near(t.f2[0], 2 * Math.sqrt(5)); near(t.f2[1][0], 2, 1e-6); await ev(() => { const S = SG.app.S; SG.app.change('t', () => { SG.Params.find(S, 'x', 'f1').def.val = 3; }); }); t = await two(); near(t.f1[0], 3); near(t.f2[0], 2 * Math.sqrt(5));

  step('给 AI 的核对：关系不成立、算出负数、没写 checks 都会指出；目标量可以是参数');
  await fresh(cube); const vf = (c, s) => ev(([c, s]) => SG.Params.verify(SG.app, c, s), [c, s]); assert.strictEqual(await vf([{ what: '球与底面相切', measure: { type: 'distPointPlane', items: ['O', 'ABCD'] }, equals: 'x/2' }], '相切'), ''); const e1 = await vf([{ what: '半径', measure: { type: 'length', items: ['O', 'A'] }, equals: 'x' }], ''); assert.ok(e1.includes('不成立') && e1.includes('x ='), e1); assert.ok((await vf(null, '内切球')).includes('checks')); assert.strictEqual(await vf(null, '求体积'), ''); near(await ev(() => SG.app.S.objects.find((o) => o.type === 'param').def.val), 2, 1e-9, '核对后复原');
  await run([{ op: 'sphere', center: 'A', radius: '3-x', name: 's2' }]); assert.ok((await vf([{ measure: { type: 'length', items: ['A', 'B'] }, equals: 'x' }], '')).includes('正数'));
  assert.ok((await ev(() => JSON.stringify(SG.AIPrompt.describeScene(SG.app)))).includes('"params":[{"name":"x"'));
  near(await ev(() => { const p = { params: [{ id: 'P', target: 'x', key: 'val', min: 1, max: 4 }] }; return SG.Problem.scanExtremum(SG.app, p, { type: 'max', params: ['P'], target: { terms: [{ coef: 2, param: 'x' }] } }).value; }), 8, 1e-6);

  step('界面：控制页添加参数、拖动；属性里填算式；算式算不出来时有提示');
  await fresh([{ op: 'solid', shape: 'cube', a: 2 }]); await page.click('#side .tabs button[data-tab="controls"]'); await page.click('.param-box button:has-text("添加参数")'); await page.click('#modal .foot button.primary'); await wait(); assert.strictEqual(await page.locator('.param-row').count(), 1);
  await ev(() => SG.app.select(SG.app.S.objects.find((o) => o.type === 'solid').id)); await page.click('#side .tabs button[data-tab="props"]'); const inp = page.locator('#pane-props .field', { hasText: '棱长' }).locator('input.num'); await inp.fill('x/2+1'); await inp.press('Enter'); await inp.evaluate((e) => e.blur()); await wait(); assert.strictEqual(await page.inputValue('#pane-props input.expr'), 'x/2+1'); const x0 = await ev(() => SG.app.S.objects.find((o) => o.type === 'param').def.val); near(await g("V.dist(g('A'),g('B'))"), x0 / 2 + 1);
  if (shots) await page.screenshot({ path: shots + '/pa1.png' }); await page.click('#side .tabs button[data-tab="controls"]'); await page.locator('.param-row input[type=range]').evaluate((e) => { e.value = 4; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(); near(await g("V.dist(g('A'),g('B'))"), 3); await ev(() => SG.app.undo()); near(await g("V.dist(g('A'),g('B'))"), x0 / 2 + 1, 1e-9, '拖动可撤销'); if (shots) await page.screenshot({ path: shots + '/pa2.png' });
  await page.click('#side .tabs button[data-tab="props"]'); await page.fill('#pane-props input.expr', 'x/'); await page.locator('#pane-props input.expr').evaluate((e) => e.blur()); await wait(); assert.ok((await page.textContent('#toast')).includes('有误')); near(await g("V.dist(g('A'),g('B'))"), x0 / 2 + 1); await page.locator('#pane-props .field', { hasText: '棱长' }).locator('button:text-is("✕")').click(); await wait(); assert.ok(await ev(() => !SG.app.S.objects.find((o) => o.type === 'solid').exprs));
  assert.ok(await ev(() => { const S = SG.app.S; return SG.TextVars.render(S, '{参数:x}') !== '{?}'; }));

  step('没有参数的图形：存盘内容、计算结果和原来一模一样');
  await fresh([{ op: 'solid', shape: 'pyramid', n: 4, a: 2, h: 3 }, { op: 'midpoint', name: 'M', a: 'A', b: 'B' }, { op: 'point', name: 'N', coord: ['sqrt(2)', 1, 0] }]); assert.ok(!(await ev(() => JSON.stringify(SG.app.fileData().scene))).match(/exprs|param"/)); near(await g("g('N')[0]"), Math.SQRT2, 1e-9);
  assert.deepStrictEqual(errors, []);
  console.log('params test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
