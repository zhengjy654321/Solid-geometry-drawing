// AI 笔（测试版，模拟接口）：发送字迹图片、合成、撤销、不重发、圈选重发、全部重发、改字重画、新图位置、停止、出错重试
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const shots = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await b.newPage({ viewport: { width: 1300, height: 850 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  await page.evaluate(() => localStorage.clear()); await page.reload();
  const ev = (f, a) => page.evaluate(f, a);
  const step = (s) => console.log('· ' + s);
  const wait = (ms) => page.waitForTimeout(ms || 60);
  const rect = await ev(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left, r.top]; });
  const line = async (pts) => { await page.mouse.move(pts[0][0] + rect[0], pts[0][1] + rect[1]); await page.mouse.down(); for (const p of pts.slice(1)) await page.mouse.move(p[0] + rect[0], p[1] + rect[1], { steps: 6 }); await page.mouse.up(); await wait(); };
  const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0 + 2]];
  const btn = (t) => page.click(`#penbar button:text-is("${t}")`);
  const go = async () => { await page.click('#penbar button.go'); await page.waitForFunction(() => !SG.app.ink.ai.busy); await wait(80); };
  const status = () => page.textContent('#aibox .st');
  const nObj = () => ev(() => SG.app.S.objects.length);
  const sent = () => ev(() => SG.app.ink.strokes.map((s) => s.sent || 0).join(''));
  const pos = () => ev(() => { const k = SG.app.ink; k.settle(); return k.strokes.map((s) => k.screen(s)[0]); });
  await ev(() => {
    window.__reqs = []; window.__replies = [];
    window.fetch = async (url, init) => {
      window.__reqs.push(JSON.parse(init.body));
      const text = window.__replies.shift(), enc = new TextEncoder();
      const stream = new ReadableStream({ async start(c) {
        const send = (d) => c.enqueue(enc.encode('data: ' + JSON.stringify({ choices: [{ delta: d }] }) + '\n\n'));
        send({ reasoning_content: '先认字：过 A 作垂线' });
        if (window.__hang) { init.signal.addEventListener('abort', () => c.error(Object.assign(new Error('x'), { name: 'AbortError' }))); return; }
        for (let i = 0; i < text.length; i += 40) send({ content: text.slice(i, i + 40) });
        c.close();
      } });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    };
  });
  const reply = (o) => ev((s) => window.__replies.push(s), '```json\n' + JSON.stringify(o) + '\n```');
  const req = (i) => ev((i) => window.__reqs[window.__reqs.length + i], i);
  const add = { read: '取 AB 中点 M，连 MC1', mode: 'add', commands: [{ op: 'midpoint', name: 'M', a: 'A', b: 'B' }, { op: 'segment', a: 'M', b: 'C1' }], message: '已取 **AB** 中点 M' };

  await ev(() => { SG.AIPrompt.execute(SG.app, [{ op: 'solid', shape: 'cube', a: 2 }]); SG.app.fit(); }); await wait(150);
  await page.keyboard.press('b'); await line([[20, 60], [60, 60]]);

  step('没有新字迹时按钮不亮；没有 Key 时提示设置');
  await btn('✦ AI 笔');
  assert.ok(await page.isDisabled('#penbar button.go'));
  await line([[40, 110], [60, 130], [40, 150]]); await line([[80, 110], [120, 112]]);
  assert.strictEqual(await page.textContent('#penbar button.go'), '✦ 合成图形（2 笔）');
  await page.click('#penbar button.go'); assert.ok(await page.isVisible('#modal')); await page.keyboard.press('Escape');
  await ev(() => { SG.app.settings.ai.apiKey = 'sk-test'; });

  step('合成：发送两张图片，画出辅助线，思考过程可展开收起');
  if (shots) await page.screenshot({ path: shots + '/a1.png' });
  const n0 = await nObj();
  await reply(add); await go();
  let r = await req(-1);
  assert.strictEqual(r.model, 'deepseek-flash'); assert.strictEqual(r.thinking.type, 'enabled'); assert.strictEqual(r.reasoning_effort, 'high');
  assert.ok(r.messages[0].content.includes('手写输入'));
  const c = r.messages[1].content;
  assert.deepStrictEqual(c.map((x) => x.type), ['text', 'image_url', 'image_url']);
  assert.ok(/图2 中各点的像素位置：.*B1\(\d+,\d+\)/.test(c[0].text) && c[0].text.includes('当前图形'));
  if (shots) c.slice(1).forEach((x, i) => fs.writeFileSync(shots + '/img' + (i + 1) + '.png', Buffer.from(x.image_url.url.split(',')[1], 'base64')));
  assert.ok(await ev(() => !SG.app.S.get('A').style.label), '截图不改变标签显示');
  assert.ok((await nObj()) > n0 && await ev(() => !!SG.app.S.get('M')));
  assert.ok((await status()).startsWith('✓ 已合成'));
  assert.ok(!(await page.isVisible('#aibox .think'))); await page.click('#aibox summary'); assert.ok((await page.textContent('#aibox .think')).includes('先认字')); assert.ok(await page.isVisible('#aibox .think'));
  assert.strictEqual(await sent(), '011');
  if (shots) await page.screenshot({ path: shots + '/a2.png' });

  const bx = () => ev(() => { const r = document.getElementById('aibox').getBoundingClientRect(); return [r.left, r.top, r.height]; });
  const b0 = await bx(); await page.mouse.move(b0[0] + 60, b0[1] + 20); await page.mouse.down(); await page.mouse.move(b0[0] - 40, b0[1] + 60, { steps: 4 }); await page.mouse.up();
  const b1 = await bx(); assert.ok(Math.abs(b1[0] - b0[0] + 100) < 2 && Math.abs(b1[1] - b0[1] - 40) < 2, '卡片可拖动');
await page.click('#aibox .hd .x'); assert.ok(!(await page.isVisible('#aibox')) && (await page.textContent('#aipill')).includes('已合成'), '叉掉变成小标签');
  await page.click('#aipill'); assert.ok(await page.isVisible('#aibox') && !(await page.isVisible('#aipill')) && (await page.textContent('#aibox')).includes('中点 M') && (await page.textContent('#aibox .think')).includes('先认字'), '展开后内容还在');

  step('发过的不重发；撤销后可以再发；改字重画');
  assert.ok(await page.isDisabled('#penbar button.go'));
  await page.click('#aibox button:text-is("撤销这次合成")'); await wait();
  assert.strictEqual(await nObj(), n0); assert.strictEqual(await sent(), '000');
  await reply(add); await go(); assert.strictEqual(await sent(), '011');
  await page.fill('#aibox textarea', '取 BC 中点 N'); await reply({ read: '取 BC 中点 N', mode: 'add', commands: [{ op: 'midpoint', name: 'N', a: 'B', b: 'C' }], message: 'ok' });
  await page.click('#aibox button:text-is("按改好的字重画")'); await page.waitForFunction(() => !SG.app.ink.ai.busy); await wait();
  assert.ok((await req(-1)).messages[1].content[0].text.includes('取 BC 中点 N'));
  assert.ok(await ev(() => !SG.app.S.get('M') && !!SG.app.S.get('N')), '旧结果撤掉，换成新的');

  step('只发新写的 / 全部重发 / 圈选重发');
  await line([[40, 180], [80, 200]]);
  assert.strictEqual(await page.textContent('#penbar button.go'), '✦ 合成图形（1 笔）');
  await btn('全部重发'); assert.strictEqual(await page.textContent('#penbar button.go'), '✦ 合成图形（3 笔）'); await btn('全部重发');
  await btn('圈选重发'); await line(box(70, 95, 130, 125));
  assert.strictEqual(await page.textContent('#penbar button.go'), '✦ 合成选中的（1 笔）');
  await reply({ read: 'x', mode: 'add', commands: [{ op: 'segment', a: 'A', b: 'C' }], message: '' }); await go();
  assert.strictEqual(await sent(), '0110', '没圈到的新字迹仍是未发送');

  step('指令出错自动重试；看不清时不算已发；停止');
  await btn('✦ AI 笔');
  await ev(() => SG.app.ink.set('aiThink', 'off'));
  await reply({ read: 'y', mode: 'add', commands: [{ op: 'segment', a: 'A', b: 'ZZ' }] }); await reply({ read: 'y', mode: 'add', commands: [], message: '第二个字看不清' });
  const n1 = await nObj(); await go();
  r = await req(-1); assert.ok(r.messages[3].content.includes('执行出错')); assert.strictEqual(r.thinking.type, 'disabled');
  assert.strictEqual(await nObj(), n1); assert.strictEqual(await sent(), '0110'); assert.ok((await page.textContent('#aibox')).includes('看不清'));
  await ev(() => { window.__hang = true; }); await page.click('#penbar button.go'); await wait(100);
  await wait(450); assert.ok(await page.isVisible('#aibox .think'), '思考时自动展开');
  const w0 = await ev(() => SG.app.ink.strokes.length);
  await page.click('#aibox .hd .x'); await line([[40, 240], [90, 250]]);
  assert.strictEqual(await ev(() => SG.app.ink.strokes.length), w0 + 1, '思考时可以接着写'); assert.ok((await page.textContent('#aipill')).includes('正在认字')); await page.click('#aipill');
  await ev(() => SG.app.undo());
  await btn('■ 停止合成'); await page.waitForFunction(() => !SG.app.ink.ai.busy); assert.ok((await status()).includes('已停止')); await ev(() => { window.__hang = false; });

  const quiz = { read: '四棱锥 P-ABCD', mode: 'new', commands: [{ op: 'solid', shape: 'rectPyramid', a: 2, b: 2, h: 2, apex: 'v0' }], message: '' };
  const same = (a, c, m) => a.forEach((p, i) => assert.ok(Math.hypot(p[0] - c[i][0], p[1] - c[i][1]) < 1.5, m + p + '/' + c[i]));
  const figBox = () => ev(() => { const g = SG.app.figs; g.settle(); return g.list.map((f) => g.box(f.id)); });
  const mid = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const apart = (a, c, m) => assert.ok(a[2] < c[0] || c[2] < a[0] || a[3] < c[1] || c[3] < a[1], m + JSON.stringify([a, c]));

  step('空白画布右侧写一整块题目：图画在左边，不重叠');
  await ev(() => { SG.app.change('t', () => { SG.app.S.clear(); SG.app.ink.clear(); }); document.getElementById('aibox').classList.add('hidden'); });
  for (let y = 80; y < 400; y += 40) await line([[430, y], [500, y + 14], [600, y], [690, y + 10]]);
  const q0 = await pos();
  await reply(quiz); await go(); await wait(100);
  assert.strictEqual((await req(-1)).messages[1].content.length, 2, '空画布只发字迹');
  same(q0, await pos(), '字迹不动 ');
  const over = await ev(() => { const a = SG.app, k = a.ink, pts = a.S.objects.filter((o) => o.type === 'point').map((o) => a.cam.project(o.v)); const X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]); const bs = k.strokes.map((s) => k.box(s)); return { fig: [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)], ink: Math.min(...bs.map((b) => b[0])) }; });
  assert.ok(over.fig[2] < over.ink && over.fig[0] > 0 && over.fig[2] - over.fig[0] > 120, JSON.stringify(over));
  if (shots) await page.screenshot({ path: shots + '/a3.png' });

  step('两道题：第一题往上推，抄第二题，图自动出在旁边，第一题的图和字都保留');
  await ev(() => document.getElementById('aibox').classList.add('hidden'));
  await btn('✥ 移动'); await line([[300, 520], [300, 160]]);
  const q1 = await pos(); same(q0.map((p) => [p[0], p[1] - 360]), q1, '画面整体上移 ');
  const idsA = await ev(() => SG.app.S.objects.map((o) => o.id).join());
  await page.keyboard.press('a');
  for (let y = 250; y < 480; y += 40) await line([[430, y], [500, y + 14], [600, y], [690, y + 10]]);
  const q2 = await pos(), camB = await ev(() => [SG.app.cam.scale, SG.app.cam.panX]);
  await reply({ read: '正方体 ABCD，棱长 6，E 为 AB 中点', mode: 'new', commands: [{ op: 'solid', shape: 'cube', a: 6 }, { op: 'midpoint', name: 'E', a: 'A', b: 'B' }, { op: 'point', name: 'Q', coord: [3, 3, 6] }, { op: 'text', pos: [3, 3, 3], text: 'AB={len:A,B}' }], controls: [{ type: 'text', label: 'L', text: 'BB1={len:B,B1}' }], message: '' });
  await go(); await wait(100);
  assert.ok(!(await page.isVisible('#modal')), '不再弹窗');
  assert.ok((await ev(() => SG.app.S.objects.map((o) => o.id).join())).startsWith(idsA), '原图保留');
  same(q2, await pos(), '两题的字迹都不动 ');
  let [f1, f2] = await figBox();
  assert.ok(await ev(() => document.getElementById('aibox').classList.contains('hidden') && !document.getElementById('aipill').classList.contains('hidden')), '卡片挡住字迹时自动折叠');
  const inkBox = await ev(() => { const k = SG.app.ink; return SG.Ink.unionAll(k.strokes.slice(-6).map((s) => k.box(s))); });
  apart(f1, f2, '两图不重叠'); apart(f2, inkBox, '不压字迹');
  assert.ok(f2[0] >= 0 && f2[1] >= 50 && f2[3] < 700 && f2[2] <= inkBox[0], '在第二题文字左边：' + JSON.stringify([f2, inkBox]));
  assert.ok(inkBox[0] - f2[2] < 120, '离文字不远'); assert.ok(Math.max(f2[2] - f2[0], f2[3] - f2[1]) > 130, '不太小');
  if (shots) await page.screenshot({ path: shots + '/b1.png' });
  const lens = () => ev(() => { const S = SG.app.S, r = {}; for (const f of S.figs) r[f.id] = S.withScope(f.id, () => [SG.V.dist(S.get('A').v, S.get('B').v), SG.TextVars.render(S, '{坐标:C}')]); return r; });
  const L0 = await lens();
  assert.ok(Math.abs(L0.f1[0] - 2) < 1e-9 && Math.abs(L0.f2[0] - 6) < 1e-9, '同名点互不干扰'); assert.strictEqual(L0.f2[1], '(0, 6, 0)', '坐标按各自的图形显示');
  assert.ok((await ev(() => SG.app.dl.labels.map((l) => (l.parts || []).map((p) => p.t).join('')).join())).includes('AB=6'));
  assert.strictEqual(await ev(() => SG.TextVars.render(SG.app.S, SG.app.controls[0].text)), 'BB1=6', '控件认得第二题的点');

  step('旋转：两图各自原地转；测得的长度不变');
  const c1 = mid(f1), c2 = mid(f2);
  for (const [a, e] of [[40, 0], [60, 20], [90, 15], [-250, -40]]) {
    await ev(([a, e]) => SG.app.rotateView(a, e), [a, e]); await wait();
    const [g1, g2] = await figBox();
    assert.ok(Math.hypot(mid(g1)[0] - c1[0], mid(g1)[1] - c1[1]) < 45 && Math.hypot(mid(g2)[0] - c2[0], mid(g2)[1] - c2[1]) < 45, '原地转 ' + JSON.stringify([mid(g1), c1, mid(g2), c2]));
  }
  if (shots) await page.screenshot({ path: shots + '/b2.png' });
  same(q2, await pos(), '旋转时字迹不动 '); assert.deepStrictEqual(await lens(), L0);

  step('在第二题的字旁边写辅助线：只发第二题的图，加在第二题上');
  await line([[440, 520], [470, 535]]); await line([[480, 520], [520, 522]]);
  await reply({ read: '取 BC 中点 F', mode: 'add', commands: [{ op: 'midpoint', name: 'F', a: 'B', b: 'C' }, { op: 'point', name: 'G', coord: [0, 6, 3] }], message: '' }); await go();
  const tx = (await req(-1)).messages[1].content[0].text;
  assert.ok(tx.includes('ABCD-A1B1C1D1') && !tx.includes('P-ABCD') && /"name":"A1","coord":\[6,0,6\]/.test(tx), '描述的是第二题，坐标干净');
  const chk = await ev(() => { const S = SG.app.S, f = S.get('F'), g = S.get('G'); return [S.figOf(f.id), S.figOf(g.id), S.localPt(f).join(), S.localPt(g).join()]; });
  assert.deepStrictEqual(chk, ['f2', 'f2', '3,6,0', '0,6,3']);

  step('撤销一步步退回，重做恢复；存盘、刷新后仍能各转各的');
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await wait(100);
  assert.strictEqual(await ev(() => SG.app.S.objects.map((o) => o.id).join()), idsA); same(q2, await pos(), '撤销后字迹 ');
  const camC = await ev(() => [SG.app.cam.scale, SG.app.cam.panX]); assert.ok(Math.abs(camC[0] - camB[0]) < 1e-6 && Math.abs(camC[1] - camB[1]) < 1e-6, '缩放恢复');
  await page.keyboard.press('Control+y'); await wait(100); same(q2, await pos(), '重做后字迹 ');
  await ev(() => SG.app.rotateView(35, 5)); await wait();
  [f1, f2] = await figBox(); assert.ok(Math.hypot(mid(f2)[0] - c2[0], mid(f2)[1] - c2[1]) < 45); apart(f1, f2, '重做后');
  await wait(600); await page.reload(); await wait(300);
  const [h1, h2] = await figBox(); same([mid(f1), mid(f2)], [mid(h1), mid(h2)], '刷新后 ');
  await ev(() => SG.app.rotateView(80, 0)); await wait(); const [k1, k2] = await figBox();
  assert.ok(Math.hypot(mid(k2)[0] - c2[0], mid(k2)[1] - c2[1]) < 45); apart(k1, k2, '刷新后旋转');
  // 拖动第二题里的自由点：按第二题自己的坐标吸附
  await ev(() => { SG.app.change('t', () => { SG.app.ink.clear(); }); });
  const q = await ev(() => { const S = SG.app.S, o = S.get('Q'); return SG.app.cam.project(o.v); });
  await line([q, [q[0] + 25, q[1] + 12]]);
  assert.ok(await ev(() => { const S = SG.app.S, p = S.localPt(S.get('Q')); return S.figOf(S.get('Q').id) === 'f2' && p.every((x) => Math.abs(x * 2 - Math.round(x * 2)) < 1e-6) && Math.abs(p[2] - 6) < 1e-6 && p.join() !== '3,3,6'; }), '拖动');
  // 用工具在第二题旁新建点，归入第二题；删掉一题后另一题照常
  await ev(() => SG.app.ui.setTool('point')); await page.mouse.click((await figBox())[1][2] + 12 + rect[0], mid((await figBox())[1])[1] + rect[1]); await wait();
  assert.strictEqual(await ev(() => { const S = SG.app.S; return S.figOf(S.objects.filter((o) => o.type === 'point').pop().id); }), 'f2');
  await ev(() => { SG.app.ui.setTool('select'); SG.app.figs.active = 'f2'; SG.app.ink.ai.onlyThis(); }); await wait();
  assert.ok(await ev(() => !SG.app.S.get('P') && SG.app.S.figs.length === 1 && !!SG.app.S.get('E')));
  assert.deepStrictEqual(errors, []);
  console.log('ai pen test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
