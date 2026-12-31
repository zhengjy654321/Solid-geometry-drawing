// 有东西在变的题：识别"变化的量"、说明里的例子确实能动、画成静态图会自动退回重画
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
  const ev = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms || 100), step = (s) => console.log('· ' + s), near = (a, x, t, m) => assert.ok(Math.abs(a - x) < t, (m || '') + ' ' + a + ' ≠ ' + x);
  await ev(() => { window.__r = []; window.__a = []; window.fetch = async (u, i) => { __r.push(JSON.parse(i.body)); const t = __a.shift() || '{"commands":[]}'; return new Response(JSON.stringify({ choices: [{ message: { content: typeof t === 'string' ? t : JSON.stringify(t) } }] }), { headers: { 'content-type': 'application/json' } }); }; });
  const TEXT = '四个半径都是√2-1的铁球两两相切，放入上下底面半径分别为 r，R 的圆台形容器内，若圆台母线与下底面成角正切值的范围为[3/4,4/3]，则R的最小值为____.';
  const ex1 = await ev(() => JSON.parse(/\n(\{"commands":\[.*"answers":\[\]\}\})\n例 2/.exec(SG.Problem.BUILD_EXTRA)[1]));
  const ex2 = await ev(() => { const m = /大圆上动.*\n(\[\{.*?\}\])，params/.exec(SG.Problem.BUILD_EXTRA); return JSON.parse(m[1]); });
  const vol = { op: 'product', terms: [{ coef: 1.0471975512, measure: { type: 'length', items: ['P', 'H'] } }, { coef: 1, measure: { type: 'length', items: ['P', 'H'] } }, { coef: 1, measure: { type: 'length', items: ['A', 'H'] } }] };
  const cone = { commands: ex2, panel: { params: [{ id: 'P1', target: 'P', key: 'th', min: -85, max: 85 }], extrema: [{ label: 'V', type: 'max', params: ['P1'], target: vol, ai: { valueNum: (256 * Math.PI) / 81 } }] } };
  const still = { commands: [{ op: 'solid', shape: 'coneFrustum', r1: 1.682, r2: 0.6213, h: 1.4142 }], panel: { params: [], buttons: [], extrema: [] }, message: '静态' };

  step('说明里的两个例子能画、能拖，程序算出的最值正确');
  const build = (info, d, strict) => ev(([i, d, s]) => { try { const p = SG.ProblemUI.buildFromData ? SG.ProblemUI.buildFromData(SG.app, i, d, [], false, s) : null; const r = SG.Problem.scanExtremum(SG.app, p.panel, p.panel.extrema[0]); return { w: p.warnings, v: r.value, at: r.at, err: SG.app.S.objects.filter((o) => o.err).length }; } catch (e) { return { e: e.message }; } }, [info, d, strict]);
  let r = await build({ text: TEXT, varies: '母线倾角' }, ex1, true); assert.ok(!r.e, r.e); near(r.v, (9 * Math.SQRT2 - 6) / 4, 1e-6); near(r.at[0], 53.1301, 1e-2); assert.deepStrictEqual(r.w, []); assert.strictEqual(r.err, 0);
  const R = await ev(() => { const S = SG.app.S, T = SG.Params.find(S, 'θ'), o = []; for (const t of [53.1301023542, 45, 36.8698976458]) { T.def.val = t; S.recompute(); const B = S.get('B').v, D = S.get('D').v, c = S.objects.find((x) => x.type === 'solid').v.curved; o.push([B[0], D[0], SG.G.distPointLine(S.get('C1').v, B, D), c.r1, c.r2]); } T.def.val = 45; S.recompute(); SG.app.draw(); return o; }); near(R[0][0], 1.68198, 1e-4); near(R[2][0], 2.4379, 1e-4); for (const x of R) { near(x[2], Math.SQRT2 - 1, 1e-8, '始终相切'); near(x[3], x[0], 1e-9); near(x[4], x[1], 1e-9); } if (shots) await page.screenshot({ path: shots + '/mo1.png' });
  const bad = JSON.parse(JSON.stringify(ex1)); bad.commands.find((c) => c.name === 'R').expr = 'a+(h-a)/tan(θ)+a'; r = await build({ text: TEXT }, bad, true); assert.ok(/不成立/.test(r.e), '算式推错会退回：' + r.e); r = await build({ text: TEXT }, bad, false); assert.ok(r.w.join().includes('程序核对'), '第二次仍错：给图并提醒');
  r = await build({ text: '半径为 2 的球内接圆锥，求体积的最大值' }, cone, true); assert.ok(!r.e, r.e); near(r.v, (256 * Math.PI) / 81, 1e-4, '球内接圆锥'); assert.deepStrictEqual(r.w, []);

  step('静态图、不联动、没列目标量都会被指出；一个参数的立体可以直接用；不求最值的题不受影响');
  r = await build({ text: TEXT }, still, true); assert.ok(/静态图/.test(r.e), r.e); r = await build({ text: TEXT }, { ...still, panel: { params: [{ id: 'P1', target: 'O', key: 'r2', min: 0.5, max: 0.7 }], extrema: [{ type: 'min', params: ['P1'], target: { measure: { type: 'length', items: ['O', 'O1'] } } }] } }, true); assert.ok(/始终不变|找不到/.test(r.e), r.e);
  r = await build({ text: '求体积的最大值' }, { ...cone, panel: { ...cone.panel, extrema: [] } }, true); assert.ok(r.e.includes('extrema'), r.e);
  r = await ev(() => { const a = SG.app; a.S.clear(); a.C.exec({ op: 'solid', shape: 'cube', a: 2 }); a.S.recompute(); const p = { params: [{ id: 'P1', target: 'ABCD-A1B1C1D1', key: 'a', min: 1, max: 3 }], extrema: [{ type: 'max', params: ['P1'], target: { measure: { type: 'length', items: ['A', 'C1'] } } }] }; return [SG.Problem.motionProblem(a, { text: '求 AC1 的最大值' }, p), SG.Problem.validatePanel(a, p), SG.Problem.motionProblem(a, { text: '求证 AC1 垂直 平面 A1BD，并求二面角' }, {})]; }); assert.deepStrictEqual(r, ['', [], '']);
  assert.ok(await ev(() => SG.Problem.needsMotion({ varies: '高 h∈[1,3]' }) && !SG.Problem.needsMotion({ varies: '无', text: '求体积' }) && SG.Problem.needsMotion({ points: '[动点] M：线段 BD 上' })));

  step('从题目新建：识别出"变化的量"可以改；第一次画成静态图自动重画');
  await ev(() => { SG.app.S.clear(); SG.app.afterChange(); __r.length = 0; }); await ev(([t, still, ex]) => { __a.push({ title: '四球', text: t, solid: '圆台', varies: 'θ，tanθ∈[3/4,4/3]；R、r 随 θ 变', asks: 'R 的最小值', points: '' }, still, ex); new SG.ProblemUI.Wizard(SG.app).step1(); }, [TEXT, still, ex1]);
  await page.fill('.pb-text', TEXT); await page.click('#modal .foot button.primary'); const box = page.locator('.pb-field', { hasText: '变化的量' }).locator('textarea'); await box.waitFor(); assert.ok((await box.inputValue()).includes('tanθ')); await box.fill('母线倾角 θ，tanθ∈[3/4,4/3]，球不变'); if (shots) await page.screenshot({ path: shots + '/mo2.png' });
  await page.click('#modal .foot button.primary'); await page.waitForFunction(() => document.getElementById('modal').classList.contains('hidden')); await wait(400);
  const q = await ev(() => __r); assert.strictEqual(q.length, 3); assert.ok(q[1].messages[1].content.includes('球不变')); assert.ok(q[2].messages[q[2].messages.length - 1].content.includes('静态图')); assert.ok(await ev(() => !!SG.Params.find(SG.app.S, 'θ') && !document.body.textContent.includes('没有做成能动的')));
  await ev(([t, still]) => { SG.app.S.clear(); SG.app.afterChange(); __a.push(still, still); const w = new SG.ProblemUI.Wizard(SG.app); w.step2({ title: '', text: t, solid: '', given: '', points: '', varies: '', asks: '', notes: '', extra: '', figure: { has: false, points: {} } }); }, [TEXT, still]); await page.click('#modal .foot button.primary'); await page.waitForFunction(() => document.getElementById('modal').classList.contains('hidden')); await wait(300); assert.ok((await page.textContent('#pane-problem')).includes('没有做成能动的'), '两次都静态：照样给图，并提醒');

  step('右边 AI 面板：空画布上新画也会检查，自动重画一次；不是新画的不管');
  const dyn = { commands: ex2, controls: [{ type: 'slider', label: '高', target: 'P', key: 'th', min: -85, max: 85, pin: true }], message: 'ok' };
  await ev(([s, d]) => { SG.app.S.clear(); SG.app.setProblem(null); SG.app.afterChange(); __r.length = 0; __a.push(s, d); }, [still, dyn]); await page.click('#side .tabs button[data-tab="ai"]'); await page.fill('#pane-ai textarea', '半径为 2 的球内接圆锥，求体积的最大值，画图'); await page.click('#pane-ai .ai-input .btn.primary'); await page.waitForFunction(() => __r.length === 2 && document.querySelector('#pane-ai .ai-input .btn.primary').textContent === '发送'); await wait(200);
  assert.ok(await ev(() => !!SG.app.S.get('P') && !SG.app.S.get('O1') && SG.app.controls.some((c) => c.type === 'slider'))); assert.ok((await ev(() => JSON.stringify(__r[1].messages.slice(-1)))).includes('滑动条'));
  await ev(() => { __r.length = 0; __a.push({ commands: [{ op: 'segment', a: 'O', b: 'P' }], message: 'ok' }); }); await page.fill('#pane-ai textarea', '体积取最大值时连接 OP'); await page.click('#pane-ai .ai-input .btn.primary'); await wait(400); assert.strictEqual(await ev(() => __r.length), 1);

  step('AI 笔手抄题目也检查');
  const m = await ev(([s, d]) => { const f = (x) => { const a = SG.app; a.S.clear(); a.afterChange(); SG.AIPrompt.execute(a, x.commands); return SG.Problem.motionByControls(a, '球内接圆锥，求体积的最大值', x.controls); }; return [f(s), f(d)]; }, [still, dyn]); assert.ok(m[0].includes('静态图')); assert.strictEqual(m[1], '');
  assert.deepStrictEqual(errors, []);
  console.log('motion test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
