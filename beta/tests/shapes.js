// 通用图形（切割、旋转体、直纹面、曲线、曲面、多面体、圆弧）与右侧 AI 面板（选图形、附带板书）
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const shots = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  await page.evaluate(() => localStorage.clear()); await page.reload();
  const ev = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms || 80), step = (s) => console.log('· ' + s);
  const run = (cmds, keep) => ev(([c, k]) => { if (!k) SG.app.S.clear(); const r = SG.AIPrompt.execute(SG.app, c); if (!k) SG.app.setView(32, 18); SG.app.draw(); return r.created.map((i) => { const o = SG.app.S.map.get(i); return [o.type, SG.app.S.displayName(o)]; }); }, [cmds, keep]);
  const get = (n, f) => ev(([n, f]) => new Function('o', 'S', 'return ' + f)(SG.app.S.get(n), SG.app.S), [n, f]);
  const near = (a, x, t, m) => assert.ok(Math.abs(a - x) < t, (m || '') + ' ' + a + ' ≠ ' + x);
  const sphere = [{ op: 'point', name: 'O', coord: [0, 0, 0] }, { op: 'point', name: 'A', coord: [2, 0, 0] }, { op: 'point', name: 'B', coord: [0, 2, 0] }, { op: 'sphere', center: 'O', radius: 2, name: '球O' }];
  const VOL = '(() => { let s = 0; for (const [a, b, c] of o.v.T) s += Math.abs(SG.V.dot(SG.V.sub(o.v.P[a], REF), SG.V.cross(SG.V.sub(o.v.P[b], REF), SG.V.sub(o.v.P[c], REF)))) / 6; return s; })()';

  step('切割：半球、再切、跟着点动、换一侧、撤销');
  await run(sphere.concat([{ op: 'cut', target: '球O', plane: ['O', 'A', 'B'], keep: 'above', name: '半' }]));
  near(await get('半', VOL.replace(/REF/g, '[0,0,0.5]')), (2 / 3) * Math.PI * 8, 0.12, '半球体积'); assert.strictEqual(await get('球O', 'o.hidden'), true);
  const dashed = await ev(() => { const d = SG.app.dl.lines; return [d.filter((l) => l.dash).length, d.filter((l) => !l.dash).length]; }); assert.ok(dashed[0] >= 1 && dashed[1] >= 2, '底面圆后半虚、前半实 ' + dashed);
  await run([{ op: 'plane', name: 'k', mode: 'axis', axis: 'yz', offset: 0 }, { op: 'cut', target: '半', plane: 'k', keep: [1, 0, 0], name: '四分之一' }, { op: 'style', targets: ['k'], hidden: true }], true);
  near(await get('四分之一', VOL.replace(/REF/g, '[0.5,0,0.5]')), (1 / 3) * Math.PI * 8, 0.1, '四分之一球');
  await ev(() => { const S = SG.app.S; S.get('A').def.x = 3; S.recompute(); }); assert.strictEqual(await get('四分之一', '!!o.v'), true);
  await ev(() => SG.app.change('t', () => { SG.app.S.get('四分之一').def.side *= -1; })); assert.ok(await get('四分之一', 'o.v.P.every((p) => p[0] < 1e-6)'));
  await ev(() => { SG.app.undo(); SG.app.undo(); }); assert.ok(await ev(() => !SG.app.S.get('四分之一') && !SG.app.S.get('半').hidden));

  step('切割多面体：得到新的顶点、棱、面，体积精确；凹体、切不到时说明原因');
  await run([{ op: 'solid', shape: 'cube', a: 2 }, { op: 'cut', target: 'ABCD-A1B1C1D1', plane: ['A', 'C', 'B1'], keep: 'D', name: '剩' }, { op: 'measure', type: 'volume', items: ['剩'] }]);
  near(await ev(() => SG.app.S.objects.find((o) => o.type === 'measure').v.value), 8 - 8 / 6, 1e-9); assert.ok(await get('B', 'o.hidden')); assert.ok(await ev(() => SG.app.dl.hits.lines.length === 12));
  const fail = (c) => ev((c) => { try { SG.AIPrompt.execute(SG.app, c); return ''; } catch (e) { return e.message; } }, c);
  assert.ok((await fail([{ op: 'cut', target: '剩', plane: ['A', 'C', 'B1'], keep: 'D' }])).includes('没有切到')); assert.ok((await fail([{ op: 'curve', x: 'foo(t', t: [0, 1] }])).includes('foo')); assert.ok((await fail([{ op: 'surface', x: '1/u', y: 'v', z: '0', u: [-1, 1], v: [0, 1] }])).includes('没有定义'));

  step('旋转体、斜锥、斜柱、曲线、曲面参数、圆弧、凹多面体');
  await run([{ op: 'point', name: 'O', coord: [0, 0, 0] }, { op: 'point', name: 'C', coord: [2, 0, 0] }, { op: 'point', name: 'D', coord: [1, 0, 2] }, { op: 'point', name: 'E', coord: [0, 0, 2] }, { op: 'revolve', points: ['O', 'C', 'D', 'E'], axis: ['O', 'E'], name: '台' }, { op: 'circle', center: 'O', radius: 1, name: 'c' }, { op: 'point', name: 'P', coord: [0.6, 1, 3] }, { op: 'ruled', from: 'c', apex: 'P', name: '锥' }, { op: 'ruled', from: 'c', vector: ['O', 'P'], name: '柱' },
    { op: 'surface', name: '环', x: '(R+r cos(v)) cos(u)', y: '(R+r*cos(v))*sin(u)', z: 'r*sin(v)', u: [0, '2pi'], v: [0, '2pi'], vars: { R: 2, r: 0.6 }, origin: 'P', axis: ['O', 'P'] }, { op: 'curve', name: '椭', x: '2cos(t)', y: 'sin(t)', t: [0, '2pi'], fill: true }, { op: 'pointOnCurve', name: 'M', curve: '椭', t: 0.25 }, { op: 'arc', center: 'O', from: 'C', to: 'E', fill: 'sector', name: '扇' }]);
  near(await get('台', VOL.replace(/REF/g, '[0,0,1]')), (Math.PI * 2 * 7) / 3, 0.1); near(await get('锥', VOL.replace(/REF/g, '[0,0.2,0.5]')), Math.PI, 0.02); near(await get('柱', VOL.replace(/REF/g, '[0.3,0.5,1.5]')), 3 * Math.PI, 0.05);
  assert.deepStrictEqual((await get('M', 'o.v')).map((x) => Math.round(x * 1e6) / 1e6), [0, 1, 0]); near(await get('扇', 'SG.V.len(o.v.at(1))'), 2, 1e-9);
  assert.ok(await ev(() => { const S = SG.app.S, P = S.get('P').v; return SG.Shapes.silhouette(S.get('锥').v, SG.app.cam.F).filter((l) => l.some((q) => SG.V.dist(q, P) < 1e-6)).length >= 1; }), '锥的轮廓线连到尖上');
  const s0 = await get('环', 'o.v.size'); await run([{ op: 'setParam', target: '环', key: 'vars.R', value: 3 }], true); assert.ok((await get('环', 'o.v.size')) > s0 * 1.2);
  await ev(() => { SG.app.select(SG.app.S.get('环').id); }); await page.click('#side .tabs button[data-tab="props"]'); assert.ok(await page.locator('#pane-props input[type=range]').count() >= 3); await page.click('#side .tabs button[data-tab="objects"]'); assert.ok((await page.textContent('#pane-objects')).includes('曲线与曲面'));
  assert.ok(await ev(() => { const c = SG.app.exportCanvas(1); return c.width > 50; })); assert.ok(await ev(() => { const d = SG.app.exportDL(); return SG.Backend.toSVG(d, SG.Backend.contentBox(d), '#fff').includes('fill-rule="nonzero"'); }));
  const js = await ev(() => { const j = JSON.stringify(SG.app.fileData()); SG.app.loadData(JSON.parse(j)); return SG.app.S.objects.filter((o) => o.err).length; }); assert.strictEqual(js, 0, '存盘再打开');

  step('用左侧工具操作：切开、旋转体、曲线上的点');
  const R = await ev(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left, r.top]; });
  const at = async (w) => { const p = await ev((w) => SG.app.cam.project(w), w); await page.mouse.click(p[0] + R[0], p[1] + R[1]); await wait(); };
  await run(sphere); await ev(() => SG.app.ui.setTool('cutKeep')); await at([0, 0.3, 1.2]); assert.strictEqual(await ev(() => SG.app.ui.picked.length), 1); await at([2, 0, 0]); await at([0, 2, 0]); await at([0, 0, 0]);
  assert.strictEqual(await ev(() => SG.app.S.objects.filter((o) => o.type === 'surface').length), 1); assert.strictEqual(await ev(() => (SG.app.selected()[0] || {}).type), 'surface');
  assert.ok(await page.isVisible('#quickbar button:text-is("换成另一侧")'));
  await run([{ op: 'curve', name: 'c1', x: '2cos(t)', y: '2sin(t)', t: [0, 'pi'] }]); await ev(() => SG.app.ui.setTool('point')); await at([0, 2, 0]); assert.strictEqual(await ev(() => SG.app.S.objects.filter((o) => o.type === 'point').pop().def.kind), 'onCurve', '在曲线上直接建点');
  await ev(() => SG.app.ui.setTool('select'));

  step('右侧 AI 面板：正在问哪个图形，可多选；每个图形各用自己的坐标');
  await ev(() => {
    SG.app.settings.ai.apiKey = 'sk'; window.__r = []; window.__a = [];
    window.fetch = async (u, i) => { __r.push(JSON.parse(i.body)); return new Response(JSON.stringify({ choices: [{ message: { content: __a.shift() || '好的' } }] }), { headers: { 'content-type': 'application/json' } }); };
  });
  await run([{ op: 'solid', shape: 'cube', a: 2 }]);
  await page.click('#side .tabs button[data-tab="ai"]'); assert.ok((await page.textContent('.ai-figs')).includes('ABCD-A1B1C1D1'));
  await ev(() => { const a = SG.app, r = a.figs.build(() => SG.AIPrompt.runAll(a, [{ op: 'solid', shape: 'tetra', a: 2 }])); a.afterChange(); a.ink.ai.placeBeside(r.fig, new Set()); a.figs.setPin(['f1'], true); a.draw(); }); await wait(150);
  const bx = await ev(() => { const F = SG.app.figs; F.settle(); return F.list.map((f) => F.box(f.id)); }); assert.ok(bx[0][2] < bx[1][0] || bx[1][2] < bx[0][0] || bx[0][3] < bx[1][1] || bx[1][3] < bx[0][1], '屏幕满时也不重叠 ' + JSON.stringify(bx));
  const chips = () => page.locator('.ai-figs button').allTextContents(); let c = await chips(); assert.ok(c.length === 4 && c[0] === '自动' && c[1].includes('🔒') && c[2].startsWith('✓ 图2'), c.join('|'));
  if (shots) await page.screenshot({ path: shots + '/f1.png' });
  const ask = async (t, reply) => { if (reply) await ev((s) => __a.push(s), typeof reply === 'string' ? reply : JSON.stringify(reply)); await page.fill('#pane-ai textarea', t); await page.click('#pane-ai .ai-input .btn.primary'); await page.waitForFunction(() => document.querySelector('#pane-ai .ai-input .btn.primary').textContent === '发送' && !document.querySelector('#pane-ai textarea').value); await wait(); return ev(() => __r[__r.length - 1]); };
  const last = (r) => r.messages[r.messages.length - 1].content;
  let r = await ask('作高', { commands: [{ op: 'midpoint', name: 'M', a: 'B', b: 'C' }], message: 'ok' }); assert.ok(last(r).includes('正四面体') && !last(r).includes('正方体')); assert.strictEqual(await ev(() => SG.app.S.figOf(SG.app.S.objects.find((o) => o.name === 'M').id)), 'f2');
  await page.click('.ai-figs button:has-text("图1")'); assert.ok((await chips())[1].startsWith('✓') && !(await chips())[2].startsWith('✓')); assert.ok(await ev(() => SG.app.pickHL.length > 5), '闪一下');
  r = await ask('连线', { commands: [{ op: 'segment', a: 'A', b: 'C1' }], message: 'ok' }); assert.ok(last(r).includes('正方体') && !last(r).includes('正四面体')); assert.strictEqual(await ev(() => SG.app.S.figOf(SG.app.S.objects[SG.app.S.objects.length - 1].id)), 'f1', '固定住的图也能问、能加辅助线');
  await page.click('.ai-figs button:text-is("全选")'); r = await ask('都取中点', { commands: [{ op: 'midpoint', name: 'K', a: 'A', b: 'B', fig: 'f1' }, { op: 'midpoint', name: 'K', a: 'A', b: 'B', fig: 'f2' }], message: 'ok' });
  assert.ok(last(r).includes('"figures"') && last(r).includes('"fig":"f1"') && last(r).includes('正四面体') && last(r).includes('正方体'));
  const ks = await ev(() => SG.app.S.objects.filter((o) => o.name === 'K').map((o) => [SG.app.S.figOf(o.id), SG.app.S.localPt(o).map((x) => Math.round(x * 1e4) / 1e4).join()])); assert.deepStrictEqual(ks.map((x) => x[0]), ['f1', 'f2']); assert.strictEqual(ks[0][1], '2,1,0');
  await page.keyboard.press('Escape'); await ev(() => SG.app.undo()); assert.strictEqual(await ev(() => SG.app.S.objects.filter((o) => o.name === 'K').length), 0, '多图一次撤销');

  step('附带板书：发截图；Pro 看不了图，不让选');
  await ev(() => { SG.app.settings.ai.modelFast = 'deepseek-v4-pro'; SG.app.emit('settings'); }); const sel = '#pane-ai .model-sel'; assert.strictEqual(await page.inputValue(sel), 'deepseek-v4-pro');
  await ev(() => { const k = SG.app.ink; k.strokes = [{ id: 'k1', pts: [[-3, -2], [-2, -1.5], [-1, -2]], c: '#e03131', w: 0.05 }]; SG.app.render(); });
  await page.evaluate(() => document.querySelector('.ai-more').classList.add('open')); await page.click('.ai-chk:has-text("附带板书") input'); assert.strictEqual(await page.inputValue(sel), 'deepseek-flash'); assert.ok((await page.textContent('#toast')).includes('看不了图片'));
  await page.selectOption(sel, 'deepseek-v4-pro'); assert.strictEqual(await page.inputValue(sel), 'deepseek-flash', 'Pro 选不上'); assert.strictEqual(await ev(() => SG.app.settings.ai.modelFast), 'deepseek-v4-pro', '原来的选择不丢');
  await page.click('#pane-ai .sw button:text-is("对话")'); r = await ask('我写得对吗', '对的'); assert.strictEqual(r.model, 'deepseek-flash'); assert.deepStrictEqual(last(r).map((x) => x.type), ['text', 'image_url']); assert.ok(last(r)[0].text.includes('手写的板书'));
  if (shots) fs.writeFileSync(shots + '/f2.png', Buffer.from(last(r)[1].image_url.url.split(',')[1], 'base64'));
  await page.evaluate(() => document.querySelector('.ai-more').classList.add('open')); await page.click('.ai-chk:has-text("附带板书") input'); assert.strictEqual(await page.inputValue(sel), 'deepseek-v4-pro', '取消后换回'); r = await ask('你好', '好'); assert.strictEqual(typeof last(r), 'string'); assert.strictEqual(r.model, 'deepseek-v4-pro');
  assert.ok(r.messages.every((m) => typeof m.content === 'string'), '历史里不带图片');
  assert.deepStrictEqual(errors, []);
  console.log('shapes test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
