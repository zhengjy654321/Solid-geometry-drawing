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
  await page.click('#aibox button[title="折叠 / 展开"]'); assert.ok((await bx())[2] < 60); await page.click('#aibox button[title="折叠 / 展开"]'); assert.ok((await bx())[2] > 100);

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
  await btn('连发过的一起发'); assert.strictEqual(await page.textContent('#penbar button.go'), '✦ 合成图形（3 笔）'); await btn('连发过的一起发');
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
  assert.ok(await page.isVisible('#aibox .think'), '思考时自动展开');
  await btn('■ 停止合成'); await page.waitForFunction(() => !SG.app.ink.ai.busy); assert.ok((await status()).includes('已停止')); await ev(() => { window.__hang = false; });

  step('手抄新题：先问再清空；新图不压字迹，字迹原地不动；撤销全部恢复');
  const ids0 = await ev(() => SG.app.S.objects.map((o) => o.id).join()), cam0 = await ev(() => [SG.app.cam.scale, SG.app.cam.panX]);
  const quiz = { read: '四棱锥 P-ABCD', mode: 'new', commands: [{ op: 'solid', shape: 'rectPyramid', a: 2, b: 2, h: 2, apex: 'v0' }], message: '' };
  const p0 = await pos();
  await reply(quiz); await page.click('#penbar button.go'); await page.click('#modal button:has-text("取消")'); await page.waitForFunction(() => !SG.app.ink.ai.busy);
  assert.strictEqual(await ev(() => SG.app.S.objects.map((o) => o.id).join()), ids0);
  await reply(quiz); await page.click('#penbar button.go'); await page.click('#modal button.primary'); await page.waitForFunction(() => !SG.app.ink.ai.busy); await wait(150);
  const same = (a, c, m) => a.forEach((p, i) => assert.ok(Math.hypot(p[0] - c[i][0], p[1] - c[i][1]) < 1.5, m + p + '/' + c[i]));
  same(p0, await pos(), '字迹不动 ');
  assert.ok(await ev(() => !!SG.app.S.get('P') && !SG.app.S.get('A1') && SG.app.S.get('P').style.label));
  await page.keyboard.press('Control+z'); await wait(100);
  assert.strictEqual(await ev(() => SG.app.S.objects.map((o) => o.id).join()), ids0); same(p0, await pos(), '撤销后字迹 ');
  const cam1 = await ev(() => [SG.app.cam.scale, SG.app.cam.panX]); assert.ok(Math.abs(cam1[0] - cam0[0]) < 1e-6 && Math.abs(cam1[1] - cam0[1]) < 1e-6, '视角恢复');
  await page.keyboard.press('Control+y'); await wait(100); same(p0, await pos(), '重做后字迹 '); assert.ok(await ev(() => !!SG.app.S.get('P')));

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

  step('擦除、保存后标记还在');
  await btn('橡皮'); await btn('整笔擦'); await line([[600, 70], [600, 100]]); assert.strictEqual((await sent()).length, 7);
  await wait(600); await page.reload(); await wait(300); assert.strictEqual(await sent(), '1111111');
  assert.deepStrictEqual(errors, []);
  console.log('ai pen test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
