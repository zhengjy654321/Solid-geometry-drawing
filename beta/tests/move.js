// 点只沿某方向移动、标签平时不能挪、截面图单独缩放、AI 输出再快画布也不卡
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const shots = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await (await b.newContext({ viewport: { width: 1460, height: 936 }, hasTouch: true })).newPage();
  page.setDefaultTimeout(6000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html')); await page.evaluate(() => localStorage.clear()); await page.reload();
  const ev = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms || 90), step = (s) => console.log('· ' + s);
  const R = await ev(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left, r.top]; });
  const fresh = (cmds) => ev((c) => { const a = SG.app; a.ui.setTool('select'); a.select([]); a.S.clear(); a.undoStack = []; a.work = { kind: 'xy', h: 0 }; a.afterChange(); SG.AIPrompt.execute(a, c); a.fit(); a.setAngles(32, 25); a.draw(); }, cmds);
  const at = (n) => ev((n) => { const o = SG.app.S.get(n); return SG.app.figs.camOf(o.id).project(o.v); }, n), v = (n) => ev((n) => SG.app.S.get(n).v, n);
  const drag = async (p, dx, dy) => { await page.mouse.move(p[0] + R[0], p[1] + R[1]); await page.mouse.down(); await page.mouse.move(p[0] + dx / 2 + R[0], p[1] + dy / 2 + R[1], { steps: 4 }); await page.mouse.move(p[0] + dx + R[0], p[1] + dy + R[1], { steps: 4 }); await page.mouse.up(); await wait(); };
  const click = async (p) => { await page.mouse.click(p[0] + R[0], p[1] + R[1]); await wait(); };
  const panel = () => page.isVisible('#dirpanel'), P = (t) => page.locator('#dirpanel button', { hasText: t });
  const same = (a, b, i, m) => a.forEach((x, k) => i.includes(k) || assert.ok(Math.abs(x - b[k]) < 1e-9, m + ' ' + a + ' → ' + b));

  step('拖点：面板随拖动出现，松手后还在；选了轴向就只沿它走；默认和以前一样');
  await fresh([{ op: 'solid', shape: 'cube', a: 3 }, { op: 'point', name: 'Q', coord: [5, 1, 0] }]); assert.ok(!(await panel()));
  let q0 = await v('Q'); await drag(await at('Q'), 60, 30); let q1 = await v('Q'); assert.ok(Math.abs(q1[2]) < 1e-9 && (q1[0] !== q0[0] || q1[1] !== q0[1]), '默认在工作面内'); assert.ok(await panel(), '松手后还在'); assert.strictEqual(await page.textContent('#dirpanel button.on'), '随手移动');
  for (const [ax, i] of [['z', 2], ['x', 0], ['y', 1]]) { await P('只沿 ' + ax + ' 轴').click(); q0 = await v('Q'); await drag(await at('Q'), 70, -60); q1 = await v('Q'); assert.ok(Math.abs(q1[i] - q0[i]) > 0.4, ax + ' 动了'); same(q0, q1, [i], '只沿 ' + ax); assert.ok(await panel()); }
  if (shots) await page.screenshot({ path: shots + '/h1.png' });

  step('平行于一条线：点一下线就行；换点互不影响；点空白面板消失，方向仍记得');
  await P('平行于一条线').click(); const mid = await ev(() => SG.app.cam.project(SG.V.lerp(SG.app.S.get('B').v, SG.app.S.get('C1') ? SG.app.S.get('C').v : 0, 0.35))); void mid;
  await ev(() => SG.app.C.exec({ op: 'segment', a: 'A', b: 'C1' })); await ev(() => { SG.app.S.recompute(); SG.app.draw(); }); await click(await ev(() => SG.app.cam.project(SG.V.lerp(SG.app.S.get('A').v, SG.app.S.get('C1').v, 0.8)))); assert.strictEqual(await page.textContent('#dirpanel button.on'), '平行于 AC1');
  q0 = await v('Q'); await drag(await at('Q'), 60, -50); q1 = await v('Q'); { const d = q1.map((x, i) => x - q0[i]), w = await ev(() => SG.V.norm(SG.V.sub(SG.app.S.get('C1').v, SG.app.S.get('A').v))), l = Math.hypot(...d); assert.ok(l > 0.4 && Math.abs(Math.abs(d[0] * w[0] + d[1] * w[1] + d[2] * w[2]) - l) < 1e-9, '平行于 AC1'); }
  await ev(() => SG.app.undo()); assert.deepStrictEqual(await v('Q'), q0, '可撤销');
  await click([300, 60]); assert.ok(!(await panel()), '点空白消失'); await click(await at('Q')); assert.ok(await panel()); assert.strictEqual(await page.textContent('#dirpanel button.on'), '平行于 AC1'); await P('随手移动').click(); await ev(() => SG.app.ui.setMagnet(false)); q0 = await v('Q'); await drag(await at('Q'), 40, 10); assert.ok(Math.abs((await v('Q'))[2] - q0[2]) < 1e-9, '恢复随手移动'); await ev(() => SG.app.ui.setMagnet(true));
  await P('平行于一条线').click(); await page.keyboard.press('Escape'); assert.strictEqual(await page.textContent('#dirpanel button.on'), '随手移动');

  step('立体的顶点、面上的点也能锁方向；摇杆同样只沿方向；方向正对着自己时有提示');
  await click([300, 60]); await drag(await at('B'), 20, 10); await P('只沿 z 轴').click(); q0 = await v('A'); await drag(await at('B'), 0, -70); q1 = await v('A'); same(q0, q1, [2], '整个立体沿 z'); assert.ok(q1[2] > q0[2] + 0.4);
  await fresh([{ op: 'solid', shape: 'cube', a: 3 }, { op: 'pointOnPlane', name: 'M', plane: 'A1B1C1D1', coord: [1.5, 1.5, 3] }, { op: 'point', name: 'Q', coord: [5, 1, 0] }]); await ev(() => { SG.app.S.get('M').locked = false; }); await drag(await at('M'), 5, 5); await P('只沿 x 轴').click(); q0 = await v('M'); await drag(await at('M'), -50, 40); q1 = await v('M'); same(q0, q1, [0], '面上的点沿 x'); assert.ok(Math.abs(q1[0] - q0[0]) > 0.3);
  await click(await at('Q')); await P('只沿 y 轴').click(); q0 = await v('Q'); { const p = await page.locator('#joystick .pad').boundingBox(); await page.mouse.move(p.x + 60, p.y + 60); await page.mouse.down(); await page.mouse.move(p.x + 100, p.y + 60, { steps: 3 }); await wait(400); await page.mouse.up(); await wait(); } q1 = await v('Q'); same(q0, q1, [1], '摇杆沿 y'); assert.ok(q1[1] > q0[1] + 0.05);
  await ev(() => { SG.app.setAngles(90, 0); SG.app.draw(); }); q0 = await v('Q'); await drag(await at('Q'), 60, 20); assert.deepStrictEqual(await v('Q'), q0); await page.keyboard.press('Escape');

  step('选着一个面去拖点：松手后方向弹窗还在；换选别的才收');
  await fresh([{ op: 'solid', shape: 'cube', a: 3 }, { op: 'point', name: 'Q', coord: [5, 1, 0] }]); await ev(() => SG.app.select(SG.app.S.objects.find((o) => o.type === 'polygon').id)); await wait(); await drag(await at('Q'), 40, 20); assert.ok(await panel(), '面选着，拖自由点'); await drag(await at('B'), 30, 10); assert.ok(await panel(), '面选着，拖立体的顶点'); await P('只沿 z 轴').click(); q0 = await v('B'); await drag(await at('B'), 0, -50); same(q0, await v('B'), [2], '弹窗里选的方向管用'); assert.ok(await panel()); await ev(() => SG.app.select(SG.app.S.objects.find((o) => o.type === 'segment').id)); await wait(); assert.ok(!(await panel()), '换选别的就收'); await fresh([{ op: 'solid', shape: 'cube', a: 3 }, { op: 'point', name: 'Q', coord: [5, 1, 0] }]); await drag(await at('Q'), 20, 10);

  step('标签、文字、度量：平时拖不动（是在转图），点一下仍出菜单；选了"文字"才能挪');
  await fresh([{ op: 'solid', shape: 'cube', a: 3 }, { op: 'labels', show: true }, { op: 'measure', type: 'length', items: ['A', 'B'] }, { op: 'text', pos: [1.5, 1.5, 1.5], text: '说明文字' }]);
  const lab = (t) => ev((t) => { const S = SG.app.S, o = S.objects.find((x) => (t === 'C1' ? x.name === t : x.type === t || (x.def.kind === t))), l = SG.app.dl.hits.labels.find((x) => x.id === o.id); return { id: o.id, p: [l.x + l.w / 2, l.y + l.h / 2], off: JSON.stringify(o.style.labelOffset || null) }; }, t);
  for (const t of ['C1', 'measure', 'text']) {
    await ev(() => { SG.app.setAngles(32, 20); SG.app.fit(); }); await wait(); let l = await lab(t); const az = await ev(() => SG.app.cam.az); await drag(l.p, 60, 5); const l2 = await lab(t); assert.strictEqual(l2.off, l.off, t + ' 不动'); assert.notStrictEqual(await ev(() => SG.app.cam.az), az, '拖动是转图 ' + t + JSON.stringify(l) + await ev((p) => { const e = document.elementFromPoint(p[0], p[1]); return e.id || e.className; }, [l.p[0] + R[0], l.p[1] + R[1]]));
    await click((await lab(t)).p); assert.ok(await page.isVisible('.tx-menu')); await page.keyboard.press('Escape'); await ev(() => SG.app.select([]));
    await page.keyboard.press('t'); l = await lab(t); await drag(l.p, 40, 20); const l3 = await lab(t); assert.ok(Math.abs(l3.p[0] - l.p[0] - 40) < 1.5 && Math.abs(l3.p[1] - l.p[1] - 20) < 1.5, t + ' 文字工具里能挪'); assert.ok(!(await page.isVisible('#modal'))); await ev(() => SG.app.ui.setTool('select'));
  }
  const cdp = await page.context().newCDPSession(page), tp = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0] + R[0], y: p[1] + R[1] }] : [] }); { const l = await lab('C1'); await tp('touchStart', l.p); for (let i = 1; i < 6; i++) await tp('touchMove', [l.p[0] + i * 12, l.p[1] + 4]); await tp('touchEnd'); await wait(); assert.strictEqual((await lab('C1')).off, l.off, '手指也挪不动'); }

  step('截面图单独放大缩小：别的图不变，按比例，可撤销、可恢复、跟着原图变时保持大小');
  await fresh([{ op: 'solid', shape: 'cube', a: 2 }]); await ev(() => SG.app.figs.takeFlat(['A', 'C', 'C1'].map((n) => SG.app.S.get(n).id))); await wait();
  const boxes = () => ev(() => { const F = SG.app.figs; F.settle(); return F.list.map((f) => F.box(f.id)); }); let B0 = await boxes(); const w = (x) => x[2] - x[0], hh = (x) => x[3] - x[1];
  await page.click('#quickbar button:has-text("调整大小")'); await wait(); const c = await ev(() => SG.app.ui.resizeBox()); if (shots) await page.screenshot({ path: shots + '/h2.png' }); const cx = (c[0] + c[2]) / 2, cy = (c[1] + c[3]) / 2; await drag([c[2], c[3]], (c[2] - cx) * 0.5, (c[3] - cy) * 0.5); let B1 = await boxes();
  assert.ok(Math.abs(w(B1[1]) / w(B0[1]) - 1.5) < 0.02 && Math.abs(hh(B1[1]) / hh(B0[1]) - 1.5) < 0.02, '按比例 1.5 倍'); assert.deepStrictEqual(B1[0].map(Math.round), B0[0].map(Math.round), '原图不变');
  await ev(() => SG.app.change('t', () => { SG.app.S.objects.find((o) => o.type === 'solid').def.params.a = 3; })); assert.ok(Math.abs(await ev(() => SG.app.S.objects.find((o) => o.type === 'flat').v.k) - 1.5) < 0.02); await ev(() => { SG.app.undo(); SG.app.undo(); }); B1 = await boxes(); assert.ok(Math.abs(w(B1[1]) - w(B0[1])) < 0.5, '撤销'); await ev(() => SG.app.redo());
  await ev(() => SG.app.loadData(JSON.parse(JSON.stringify(SG.app.fileData())))); await wait(); assert.ok(Math.abs(w((await boxes())[1]) / w(B0[1]) - 1.5) < 0.02, '存盘'); await ev(() => SG.app.select(SG.app.S.objects.find((o) => o.type === 'flat').id)); await page.click('#quickbar button:has-text("恢复原大小")'); assert.strictEqual(await ev(() => SG.app.S.objects.find((o) => o.type === 'flat').v.k), 1);

  step('AI 思考输出很快时画布不卡；文字不丢；往上翻看时不被拉回');
  await ev(() => { SG.app.settings.ai.apiKey = 'sk'; const enc = new TextEncoder(); window.__N = 9000; window.fetch = async () => new Response(new ReadableStream({ async start(q) { for (let i = 0; i < __N; i++) { q.enqueue(enc.encode('data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: '第' + i + '步，设球心为 O，考虑轴截面。' + (i % 6 ? '' : '\n') } }] }) + '\n\n')); if (i % 30 === 0) await new Promise((r) => setTimeout(r, 4)); } await new Promise((r) => { window.__end = r; }); q.enqueue(enc.encode('data: ' + JSON.stringify({ choices: [{ delta: { content: '{"commands":[],"message":"好"}' } }] }) + '\n\ndata: [DONE]\n\n')); q.close(); } }), { headers: { 'content-type': 'text/event-stream' } }); });
  await page.click('#side .tabs button[data-tab="ai"]'); await page.fill('#pane-ai textarea', '画'); await ev(() => { window.__g = []; let l = performance.now(); const f = (t) => { __g.push(t - l); l = t; if (!window.__stop) requestAnimationFrame(f); }; requestAnimationFrame(f); }); await page.click('#pane-ai .ai-input .btn.primary');
  await page.waitForFunction(() => window.__end, null, { timeout: 40000 }); const g = await ev(() => { window.__stop = 1; const a = __g.slice(5).sort((x, y) => x - y); return { n: a.length, mid: a[a.length >> 1], p95: a[Math.floor(a.length * 0.95)], max: a[a.length - 1] }; }); console.log('  帧间隔 ms', JSON.stringify(g)); assert.ok(g.p95 < 60, '多数帧流畅 ' + JSON.stringify(g));
  await wait(600); assert.ok(await ev(() => { const t = document.querySelector('#pane-ai .think').textContent; return t.startsWith('第0步') && t.includes('第' + (__N - 1) + '步') && t.split('第').length === __N + 1; }), '文字完整'); await ev(() => __end()); await page.waitForFunction(() => document.querySelector('#pane-ai .ai-input .btn.primary').textContent === '发送');
  assert.deepStrictEqual(errors, []);
  console.log('move test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
