// 黑板模式、普通字转 AI 笔、图形固定到二维 / 解锁
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const shots = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await b.newPage({ viewport: { width: 1460, height: 886 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  await page.evaluate(() => localStorage.clear()); await page.reload();
  const ev = (f, a) => page.evaluate(f, a);
  const step = (s) => console.log('· ' + s);
  const wait = (ms) => page.waitForTimeout(ms || 80);
  let R; const rect = async () => { R = await ev(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left, r.top]; }); };
  const line = async (pts) => { await page.mouse.move(pts[0][0] + R[0], pts[0][1] + R[1]); await page.mouse.down(); for (const p of pts.slice(1)) await page.mouse.move(p[0] + R[0], p[1] + R[1], { steps: 6 }); await page.mouse.up(); await wait(); };
  const around = (q, m) => [[q[0] - m, q[1] - m], [q[2] + m, q[1] - m], [q[2] + m, q[3] + m], [q[0] - m, q[3] + m], [q[0] - m, q[1] - m + 3]];
  const btn = (t) => page.click(`#penbar button:text-is("${t}")`);
  const box = (id) => ev((id) => { SG.app.figs.settle(); return SG.app.figs.box(id); }, id);
  const pts = (id) => ev((id) => { const a = SG.app; a.figs.settle(); return a.figs.objects(id).filter((o) => o.type === 'point').map((o) => a.figs.camOf(id).project(o.v)); }, id);
  const same = (p, q, m, t) => { assert.strictEqual(p.length, q.length, m); p.forEach((x, i) => assert.ok(Math.hypot(x[0] - q[i][0], x[1] - q[i][1]) < (t || 0.01), m + ' ' + x + ' / ' + q[i])); };

  await ev(() => { SG.AIPrompt.execute(SG.app, [{ op: 'solid', shape: 'cube', a: 2 }, { op: 'midpoint', name: 'M', a: 'A', b: 'B1' }, { op: 'segment', a: 'M', b: 'C1' }, { op: 'style', targets: ['MC1'], color: '#0b3d1e' }, { op: 'style', targets: ['AB'], color: '#1f6fd1' }, { op: 'labels', show: true }]); SG.app.fit(); });
  await wait(150);

  step('进入黑板：全屏、收起顶栏和右侧栏、画笔工具条出现，颜色都看得清');
  await ev(() => SG.app.ui.setTool('midpoint')); await page.click('#topbar button[data-act="board"]'); await wait(300); await rect();
  assert.deepStrictEqual(await ev(() => [SG.app.ui.toolId, SG.app.ink.on]), ['midpoint', false], '进黑板不换工具'); await page.keyboard.press('Escape'); await ev(() => SG.app.ink.setOn(true)); await wait();
  assert.ok(!(await page.isVisible('#topbar')) && !(await page.isVisible('#side')) && await page.isVisible('#penbar') && await page.isVisible('#toolbar') && await page.isVisible('#boardbar'));
  assert.ok(await ev(() => !!document.fullscreenElement));
  const area = await ev(() => { const c = document.getElementById('cv').getBoundingClientRect(); return [c.width / innerWidth, c.height / innerHeight]; });
  assert.ok(area[0] > 0.94 && area[1] > 0.99, '画布占满：' + area);
  const bad = () => ev(() => { const a = SG.app, d = a.dl, bg = a.board.cfg.bg, r = []; for (const [l, need] of [['lines', 3], ['points', 3], ['labels', 4.5]]) for (const i of d[l]) { const c = i.color || i.fill; if (c && SG.Board.contrast(c, bg) < need) r.push(l + c); } return r; });
  assert.deepStrictEqual(await bad(), []);
  assert.deepStrictEqual(await ev(() => { const S = SG.app.S; return [S.get('MC1').style.color, S.get('AB').style.color]; }), ['#0b3d1e', '#1f6fd1'], '不改图形自身的颜色');
  const px = await ev(() => Array.from(document.getElementById('cv').getContext('2d').getImageData(5, 5, 1, 1).data.slice(0, 3))); assert.deepStrictEqual(px, [31, 77, 58]);
  await ev(() => SG.app.ink.set('color', '#1a1a1a')); await line([[60, 560], [130, 590], [200, 560]]);
  assert.strictEqual(await ev(() => SG.app.ink.tint(SG.app.ink.strokes[0].c)), '#ffffff', '黑色笔在黑板上是白色');
  if (shots) await page.screenshot({ path: shots + '/c1.png' });

  step('黑板下每个二级菜单、工具条的字都看得清');
  // 逐个检查可见文字与实际底色的对比度
  const faint = (sel) => ev((sel) => {
    const parse = (c) => { const m = c.match(/[\d.]+/g).map(Number); return [m[0], m[1], m[2], m[3] == null ? 1 : m[3]]; };
    const over = (t, u) => t.slice(0, 3).map((x, i) => x * t[3] + u[i] * (1 - t[3]));
    const out = [];
    for (const root of document.querySelectorAll(sel)) for (const e of [root, ...root.querySelectorAll('*')]) {
      if (!e.offsetWidth || e.disabled || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const chain = []; for (let x = e; x && x.id !== 'stage' && x.id !== 'main'; x = x.parentElement) chain.unshift(getComputedStyle(x));
      if (chain.some((c) => c.backgroundImage !== 'none')) continue;
      let bg = [31, 77, 58]; for (const c of chain) bg = over(parse(c.backgroundColor), bg);
      const fg = over(parse(getComputedStyle(e).color), bg), r = SG.Board.contrast('rgb(' + fg.map(Math.round) + ')', 'rgb(' + bg.map(Math.round) + ')');
      if (r < 3.4) out.push(e.textContent.trim().slice(0, 14) + ' ' + r.toFixed(1));
    }
    return out;
  }, sel);
  assert.deepStrictEqual(await faint('#toolbar, #penbar, #boardbar, #viewctl, #toolopts'), []);
  for (const t of ['点', '线', '面', '平面图形', '立体', '球与圆', '截面折叠', '度量', '标注轨迹']) { await page.click(`#toolbar .cat[title="${t}"]`); assert.deepStrictEqual(await faint('#flyout'), [], t); if (t === '面' && shots) await page.screenshot({ path: shots + '/d1.png' }); }
  await page.click('#flyout .tool >> nth=0'); await wait(); assert.deepStrictEqual(await faint('#toolopts, #status'), []); await page.keyboard.press('Escape');
  await page.click('#toolopts .wp .dd-toggle'); assert.deepStrictEqual(await faint('#toolopts'), []); await page.click('#toolopts .wp .dd-toggle');

  step('右侧贴边标签：每个面板都能打开、收起；不点开几乎不占地方');
  const rail = await page.locator('#boardrail').boundingBox(); assert.ok(rail.width < 40 && rail.height < 420, JSON.stringify(rail));
  assert.deepStrictEqual(await faint('#boardrail, #boardbar'), []);
  // 按钮里的字要完整显示，没有被切掉
  assert.deepStrictEqual(await ev(() => [...document.querySelectorAll('#boardrail button, #boardbar button, #penbar button')].filter((b) => { if (!b.offsetWidth) return false; const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), k = b.getBoundingClientRect(); return t.top < k.top - 1 || t.bottom > k.bottom + 1 || t.left < k.left - 1 || t.right > k.right + 1; }).map((b) => b.textContent)), []);
  if (shots) await page.screenshot({ path: shots + '/e1.png' });
  for (const t of ['props', 'objects', 'measures', 'problem', 'controls', 'ai']) {
    await page.click(`#boardrail button[data-t=${t}]`); assert.ok(await page.isVisible('#side #pane-' + t) && !(await page.isVisible('#boardrail')), t);
    if (t === 'measures' && shots) await page.screenshot({ path: shots + '/e2.png' });
    await page.click('#side .side-close'); assert.ok(!(await page.isVisible('#side')) && await page.isVisible('#boardrail'));
  }
  step('菜单：顶栏的功能一个不少');
  await page.click('#boardbar button:text-is("☰ 菜单")');
  if (shots) await page.screenshot({ path: shots + '/e3.png' });
  for (const a of ['new', 'open', 'save', 'viewDefault', 'viewFront', 'viewSide', 'viewTop', 'viewOblique', 'fit', 'toggleLabels', 'ai', 'settings', 'help']) assert.ok(await page.isVisible(`#topbar [data-act=${a}]`), a);
  await page.click('#topbar .dd-toggle:has-text("导出")'); assert.ok(await page.isVisible('#topbar [data-act=exportPNG]')); await page.click('#topbar .dd-toggle:has-text("显示")'); assert.ok(await page.isVisible('#viewChecks'));
  await page.click('#topbar [data-act=viewFront]'); assert.ok(await ev(() => SG.app.cam.az === 0)); await page.click('#topbar [data-act=viewDefault]'); await wait();
  await page.click('#topbar [data-act=settings]'); assert.ok(await page.isVisible('#modal')); await page.click('#modal .foot button >> nth=0');
  const sn = await ev(() => SG.app.ink.strokes.length); await page.mouse.click(300 + R[0], 80 + R[1]); await wait(); assert.ok(!(await page.isVisible('#topbar')), '点别处收起'); assert.strictEqual(await ev(() => SG.app.ink.strokes.length), sn, '收起菜单的这一下不写字');

  step('画笔工具条的图钉：用别的工具时也留在下面，点"笔"直接接着写');
  assert.ok(await page.isVisible('#penbar') && await ev(() => SG.app.ink.docked), '黑板模式默认常驻');
  await page.click('#toolbar .cat[title="文字"]');
  assert.ok(await page.isVisible('#penbar') && !(await ev(() => SG.app.ink.on)) && await page.locator('#penbar button.on:not(.dock)').count() === 0, '摆着但没有选中');
  assert.strictEqual(await ev(() => SG.app.ui.toolId), 'text');
  if (shots) await page.screenshot({ path: shots + '/d3.png' });
  await btn('✎ 笔'); assert.ok(await ev(() => SG.app.ink.on && SG.app.ink.o.tool === 'pen' && SG.app.ui.toolId === 'select'));
  await page.click('#toolbar .cat[title="选择"]'); assert.ok(await page.isVisible('#penbar'));
  await page.click('#penbar button.dock'); assert.ok(!(await page.isVisible('#penbar')), '取消常驻后收起');

  step('左侧"选择"里的圈选：选中整个图形的全部对象，可按类型筛选，可固定 / 解锁');
  await page.click('#toolbar .cat[title="选择"]'); await page.click('#flyout .tool:has-text("圈选")');
  let bx = await box(); await line(around(bx, 25));
  const got = await ev(() => { const S = SG.app.S, r = {}; for (const id of SG.app.sel) { const t = S.map.get(id).type; r[t] = (r[t] || 0) + 1; } return [r, S.objects.length, SG.app.sel.length, SG.app.ui.toolId]; });
  assert.deepStrictEqual(got[0], { solid: 1, point: 9, polygon: 6, segment: 13 }); assert.strictEqual(got[1], got[2]); assert.strictEqual(got[3], 'lassoSel', '圈完还在圈选');
  await line([[20, 700], [40, 700], [40, 720], [20, 720]]); assert.strictEqual(await ev(() => SG.app.ui.toolId), 'lassoSel', '没圈上也不跳走'); await line(around(bx, 25));
  if (shots) await page.screenshot({ path: shots + '/d4.png' });
  await page.click('#quickbar button:has-text("锁定")'); await wait(); assert.ok(await ev(() => SG.app.figs.list[0].pin && !SG.app.sel.length));
  await line(around(bx, 25));
  await page.click('#quickbar button:has-text("解锁")'); await wait(); assert.ok(await ev(() => !SG.app.figs.list[0].pin));
  await ev(() => SG.app.ui.setTool('lassoSel')); await page.click('#toolopts .opt:has-text("面") input[type=checkbox] >> nth=0'); 
  await ev(() => { const o = SG.app.ui.opts.lassoSel; o.pt = true; o.ln = o.fc = o.sd = false; }); await line(around(bx, 25));
  assert.ok(await ev(() => SG.app.sel.length === 9 && SG.app.selected().every((o) => o.type === 'point')), '只圈点');
  const am = await ev(() => { const S = SG.app.S; return [S.get('A').v, S.get('A1').v].map((p) => SG.app.cam.project(p)); });
  await ev(() => { const o = SG.app.ui.opts.lassoSel; o.ln = o.fc = o.sd = true; SG.app.ui.setTool('lassoSel'); });
  await line(around([Math.min(am[0][0], am[1][0]), Math.min(am[0][1], am[1][1]), Math.max(am[0][0], am[1][0]), Math.max(am[0][1], am[1][1])], 15));
  assert.deepStrictEqual(await ev(() => SG.app.selected().map((o) => SG.app.S.displayName(o)).sort()), ['A', 'A1', 'AA1'], '只碰到边的不算');
  await page.keyboard.press('Escape'); await page.click('#toolbar .cat[title="选择"]'); await page.click('#flyout .tool:has-text("全部锁定")'); assert.ok(await ev(() => SG.app.figs.list.every((f) => f.pin)));
  await page.click('#toolbar .cat[title="选择"]'); await page.click('#flyout .tool:has-text("全部解锁")'); assert.ok(await ev(() => SG.app.figs.list.every((f) => !f.pin)));
  await page.keyboard.press('Escape'); await page.keyboard.press('b'); await wait();

  step('板面设置；导出默认白底；浅色板面用深色线');
  await page.click('#boardbar button:text-is("⚙ 板面")'); assert.ok(await page.isVisible('.bd-set'));
  if (shots) await page.screenshot({ path: shots + '/c2.png' });
  await page.click('.bd-set .sw[title="米黄"]'); await wait(); assert.deepStrictEqual(await bad(), []); assert.strictEqual(await ev(() => SG.app.board.lineColor()), '#1a1a1a');
  await page.click('.bd-set button:text-is("恢复默认")'); await page.click('#modal .foot button.primary'); await wait();
  const ex = (v) => ev((v) => { SG.app.settings.board = Object.assign(SG.app.board.cfg, { exportDark: v }); const c = SG.app.exportCanvas(1); return Array.from(c.getContext('2d').getImageData(1, 1, 1, 1).data.slice(0, 3)); }, v);
  assert.deepStrictEqual(await ex(true), [31, 77, 58]); assert.deepStrictEqual(await ex(false), [255, 255, 255]);

  step('圈住普通笔写的字 → 转为 AI 笔 → 可以合成；也能转回来');
  await btn('圈选'); await line(around([60, 560, 200, 590], 20));
  await btn('✦ 转为 AI 笔'); assert.ok(await ev(() => SG.app.ink.strokes[0].ai === 1 && !SG.app.ink.strokes[0].sent)); assert.strictEqual(await page.textContent('#penbar button.go'), '✦ 合成选中的（1 笔）');
  await btn('转为普通笔'); assert.ok(await ev(() => !SG.app.ink.strokes[0].ai)); await btn('↶ 撤销'); assert.ok(await ev(() => SG.app.ink.strokes[0].ai === 1));
  // 发给 AI 的图片仍是白底原色
  assert.ok(await ev(() => new Promise((ok) => { const k = SG.app.ink, i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let ink = 0; for (let j = 0; j < d.length; j += 4) if (d[j + 1] < 100) ink++; ok(d[0] === 255 && ink > 50); }; i.src = k.ai.images(k.strokes).urls[0]; })));

  step('圈住图形 → 固定到二维：旋转不动，能平移；画下一个图各转各的');
  await line(around(await ev(() => SG.app.figs.box()), 25));
  assert.deepStrictEqual(await ev(() => [SG.app.ink.figSel, SG.app.ink.sel.size]), [['f1'], 0]);
  const p0 = await pts('f1');
  await btn('🔒 锁定'); await wait(); same(p0, await pts('f1'), '固定瞬间不变');
  await ev(() => SG.app.rotateView(70, 25)); await wait(); same(p0, await pts('f1'), '旋转时不动');
  assert.ok(await page.isVisible('.figpin')); assert.deepStrictEqual(await bad(), []);
  assert.strictEqual(await ev((p) => SG.app.ui.candidates(p[0], p[1]).length, p0[0]), 0, '固定后点选会穿过它');
  let q = await box('f1'); await line([[(q[0] + q[2]) / 2, (q[1] + q[3]) / 2], [(q[0] + q[2]) / 2 - 120, (q[1] + q[3]) / 2 - 60]]);
  const p1 = await pts('f1'); same(p0.map((p) => [p[0] - 120, p[1] - 60]), p1, '圈中后可以拖动', 1.5);
  await btn('↶ 撤销'); await wait(); same(p0, await pts('f1'), '拖动可撤销', 0.5); await ev(() => SG.app.redo()); await wait();
  await ev(() => SG.app.ink.set('tool', 'hand'));
  await ev(async () => { const id = SG.app.change('t', () => SG.app.C.exec({ op: 'solid', shape: 'tetra', a: 2 }).main); SG.app.afterTemplate(id, true); }); await wait();
  const ids = await ev(() => SG.app.figs.list.map((f) => [f.id, !!f.pin])); assert.deepStrictEqual(ids, [['f1', true], ['f2', false]]);
  const f1 = await box('f1'), f2 = await box('f2'); assert.ok(f1[2] < f2[0] || f2[2] < f1[0] || f1[3] < f2[1] || f2[3] < f1[1], '新图放在空处 ' + JSON.stringify([f1, f2]));
  const a1 = await pts('f1'), a2 = await pts('f2');
  await line([[f2[0] - 12, f2[1] - 12], [f2[0] + 100, f2[1] - 12]]); // 手拖动旋转
  same(a1, await pts('f1'), '第一题不动'); const a3 = await pts('f2'); assert.ok(a2.some((p, i) => Math.hypot(p[0] - a3[i][0], p[1] - a3[i][1]) > 15), '第二题转了');
  if (shots) await page.screenshot({ path: shots + '/c3.png' });
  await ev(() => SG.app.ui.zoomAt(300, 300, 1.2)); await wait(); await ev(() => SG.app.fit()); await wait();
  for (const id of ['f1', 'f2']) { const x = await box(id); assert.ok(x[0] > 0 && x[1] > 0 && x[2] < 1330 && x[3] < 850, '适应后都看得到'); }

  step('点 📌 解锁：恢复三维、留在原处；存盘刷新后固定状态还在');
  await wait(600); await page.reload(); await wait(300); await rect();
  assert.deepStrictEqual(await ev(() => SG.app.figs.list.map((f) => !!f.pin)), [true, false]);
  const s1 = await pts('f1'); await ev(() => SG.app.rotateView(-30, 0)); await wait(); same(s1, await pts('f1'), '刷新后仍固定');
  const m0 = await box('f1'); await page.click('.figpin'); await wait();
  const m1 = await box('f1'); assert.ok(Math.hypot((m0[0] + m0[2] - m1[0] - m1[2]) / 2, (m0[1] + m0[3] - m1[1] - m1[3]) / 2) < 2, '留在原处'); assert.ok(!(await page.isVisible('.figpin')));
  const s2 = await pts('f1'); await ev(() => SG.app.rotateView(50, 0)); await wait(); const s3 = await pts('f1'); assert.ok(s2.some((p, i) => Math.hypot(p[0] - s3[i][0], p[1] - s3[i][1]) > 15), '又能转了');
  assert.ok(await ev(() => Math.abs(SG.V.dist(SG.app.S.get('A').v, SG.app.S.get('B').v) - 2) < 1e-9));

  step('退出黑板：界面和颜色恢复');
  await page.click('#topbar button[data-act="board"]'); await wait(200); await page.click('#boardbar button:text-is("✕ 退出黑板")'); await wait(200);
  assert.ok(await page.isVisible('#topbar') && await page.isVisible('#side') && !(await page.isVisible('#boardbar')) && !(await page.isVisible('#penbar')));
  assert.ok(await ev(() => !document.fullscreenElement && SG.app.dl.lines.some((l) => l.color === '#1a1a1a')));
  await page.click('#topbar button[data-act="board"]'); await wait(200); await ev(() => document.exitFullscreen()); await wait(200); assert.ok(!(await ev(() => SG.app.board.on)), '浏览器退出全屏时一起退出');
  assert.deepStrictEqual(errors, []);
  console.log('board test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
