// 外观：水滴选中块、视角过渡只改显示、AI 输入区固定、对话框关得掉、手机上不出屏
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }), errors = [];
  const open = async (o) => { const p = await b.newPage(o); p.setDefaultTimeout(6000); p.on('pageerror', (e) => errors.push(e.message)); await p.goto('file://' + path.resolve(__dirname, '..', 'index.html')); await p.waitForTimeout(400); return p; };
  const step = (s) => console.log('· ' + s);
  const page = await open({ viewport: { width: 1400, height: 860 } });
  const fly = (p, box, btn) => p.evaluate(async ([box, btn]) => { const d = document.querySelector(box + ' .drop'), o = [[d.offsetLeft, d.offsetTop, d.offsetWidth, d.offsetHeight]]; document.querySelector(btn).click(); const t = performance.now(); while (performance.now() - t < 900) { await new Promise(requestAnimationFrame); o.push([d.offsetLeft, d.offsetTop, d.offsetWidth, d.offsetHeight]); } const a = document.querySelector(btn); return { o, end: [a.offsetLeft, a.offsetTop, a.offsetWidth, a.offsetHeight] }; }, [box, btn]);

  step('水滴：横向、竖向都先拉长变细，最后正好落在选中的按钮上；快速连点不闪跳');
  let r = await fly(page, '#side .tabs', '#side [data-tab=controls]'); assert.deepStrictEqual(r.o.at(-1), r.end); assert.ok(Math.max(...r.o.map((x) => x[2])) > r.end[2] * 1.8, '拉长'); assert.ok(Math.min(...r.o.map((x) => x[3])) < r.end[3] - 8, '变细');
  r = await fly(page, '#toolbar', '#toolbar .cat[title="文字"]'); assert.deepStrictEqual(r.o.at(-1), r.end); assert.ok(Math.max(...r.o.map((x) => x[3])) > r.end[3] * 1.8); await page.evaluate(() => SG.app.ui.setTool('select'));
  const jump = await page.evaluate(async () => { const T = document.querySelector('#side .tabs'), d = T.querySelector('.drop'); let m = 0, at = d.offsetLeft; for (const t of ['ai', 'props', 'measures', 'objects']) { T.querySelector('[data-tab=' + t + ']').click(); m = Math.max(m, Math.abs(d.offsetLeft - at)); await new Promise((r) => setTimeout(r, 70)); at = d.offsetLeft; } return m; }); assert.ok(jump < 2, '点下去的一刻不跳 ' + jump);

  step('视角过渡：角度立即到位，只有画面慢慢转；中途按下鼠标就直接到位');
  await page.evaluate(() => { SG.AIPrompt.execute(SG.app, [{ op: 'solid', shape: 'cube', a: 2 }]); SG.app.fit(); SG.app.draw(); });
  r = await page.evaluate(async () => { const a = SG.app, s = []; a.on('draw', () => s.push(a.cam.az)); document.querySelector('[data-act=viewSide]').click(); const now = a.cam.az, saved = JSON.stringify(a.fileData().cam || ''); await new Promise((r) => setTimeout(r, 700)); const x = JSON.stringify(a.dl.lines); a.draw(); return { now, mid: s.some((v) => v > 35 && v < 85), same: x === JSON.stringify(a.dl.lines), keep: saved === JSON.stringify(a.fileData().cam || '') }; }); assert.deepStrictEqual(r, { now: 90, mid: true, same: true, keep: true });
  r = await page.evaluate(async () => { const a = SG.app; document.querySelector('[data-act=viewDefault]').click(); await new Promise((r) => setTimeout(r, 100)); window.dispatchEvent(new PointerEvent('pointerdown')); let z; a.on('draw', () => { z = z || a.cam.az; }); await new Promise((r) => setTimeout(r, 60)); return z; }); assert.strictEqual(r, 32);

  step('AI 助手：往上翻记录，输入框和模型不动');
  await page.click('#topbar [data-act=ai]'); await page.waitForTimeout(400);
  r = await page.evaluate(() => { const l = document.querySelector('.ai-log'); for (let i = 0; i < 40; i++) l.append(SG.UI.h('div', { class: 'msg ai' }, '第 ' + i + ' 条')); const at = () => ['.ai-composer', '.ai-model select', '.ai-head'].map((s) => document.querySelector(s).getBoundingClientRect().top), P = document.getElementById('pane-ai'); l.scrollTop = 1e6; const a = at(); l.scrollTop = 0; P.scrollTop = 500; return { a, b: at(), y: P.scrollTop, big: l.scrollHeight > l.clientHeight + 200 }; }); assert.deepStrictEqual(r.a, r.b); assert.ok(r.y === 0 && r.big);
  const geo = () => page.evaluate(() => ({ log: document.querySelector('.ai-log').clientHeight, bar: document.querySelector('.ai-composer').offsetHeight })); let q = await geo(); assert.ok(q.bar <= 90 && q.log > 540, '输入区只占两行 ' + JSON.stringify(q)); await page.fill('.ai-composer textarea', '第一行\n第二行\n第三行'); assert.ok((await geo()).bar > q.bar + 25, '写多了会长高'); await page.fill('.ai-composer textarea', '');
  await page.click('.ai-more-btn'); await page.click('.ai-more button:text-is("开启思考")'); assert.ok((await page.textContent('.ai-more-btn')).startsWith('思考 ')); assert.strictEqual((await geo()).log, q.log, '弹层不挤聊天记录'); await page.click('.ai-more button:text-is("关闭思考")'); assert.ok((await page.textContent('.ai-more-btn')).startsWith('不思考')); await page.click('.ai-log'); await page.waitForTimeout(250); assert.ok(!(await page.isVisible('.ai-more')));

  step('对话框：打开、关闭后不挡操作；菜单同样');
  await page.click('#topbar [data-act=settings]'); await page.keyboard.press('Escape'); await page.waitForSelector('#modal', { state: 'hidden' }); await page.click('#toolbar .cat[title="线"]'); assert.ok(await page.isVisible('#flyout')); await page.keyboard.press('Escape'); await page.waitForSelector('#flyout', { state: 'hidden' });

  step('左侧：点一级就滑过去，点空白处或按 Esc 就滑回来；选了工具就留下');
  const act = () => page.evaluate(() => document.querySelector('#toolbar .cat.active').title), gap = async () => { await page.waitForTimeout(800); return page.evaluate(() => { const a = document.querySelector('#toolbar .cat.active'), d = document.querySelector('#toolbar .drop'); return Math.abs(a.offsetTop - d.offsetTop); }); };
  const go = (t) => page.click('#toolbar .cat[title="' + t + '"]');
  await go('点'); await page.click('#flyout .tool:has(b:text-is("中点"))'); assert.strictEqual(await act(), '点');
  await go('度量'); assert.strictEqual(await act(), '度量'); assert.strictEqual(await gap(), 0); assert.strictEqual(await page.evaluate(() => SG.app.ui.toolId), 'midpoint', '还没换工具');
  await page.mouse.click(700, 760); assert.strictEqual(await act(), '点', '点空白放弃'); assert.strictEqual(await gap(), 0);
  await go('线'); await go('面'); assert.strictEqual(await act(), '面'); await page.keyboard.press('Escape'); assert.ok(['点', '选择'].includes(await act())); await go('线'); await page.click('#flyout .tool:has(b:text-is("线段"))'); assert.strictEqual(await act(), '线'); assert.strictEqual(await gap(), 0); await page.evaluate(() => SG.app.ui.setTool('select'));

  step('各种窗口宽度：顶栏不出界，底部几条不重叠，左侧工具都看得见');
  for (const [w, h] of [[1920, 950], [1366, 650], [1280, 680], [1150, 700], [1024, 700]]) {
    await page.setViewportSize({ width: w, height: h }); await page.evaluate(() => { const a = SG.app; a.ink.setOn(true); a.ink.set('tool', 'pen'); }); await page.waitForTimeout(600);
    const e = await page.evaluate(() => { const q = (s) => document.querySelector(s).getBoundingClientRect(), hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2; const ds = [...document.querySelectorAll('#penbar .dot')].map((x) => x.getBoundingClientRect()); return [ds.every((r, i) => !i || r.top > ds[i - 1].bottom || r.left - ds[i - 1].right >= 5) && q('[data-act=help]').right < q('#topbar').right && [...document.querySelectorAll('#topbar .lbl, #topbar .group > button')].every((x) => x.offsetHeight < 40), !hit(q('#penbar'), q('#status')), !hit(q('#penbar'), q('#viewctl')), q('#toolbar .cat[title="画笔"]').bottom < innerHeight]; });
    assert.deepStrictEqual(e, [true, true, true, true], w + ' ' + e); await page.evaluate(() => SG.app.ink.setOn(false));
  }

  step('弹窗：上下留出空，叉和底部按钮一直在，中间能滚到底');
  for (const [w, h] of [[1366, 620], [1280, 520], [390, 700]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const f of ['SG.openSettings(SG.app)', "document.querySelector('[data-act=help]').click()", "SG.Export.open(SG.app, 'anim')", 'new SG.ProblemUI.Wizard(SG.app).step1()', 'new SG.ProblemUI.Wizard(SG.app).step2({ title: "x", text: "y", figure: {} })']) {
      await page.evaluate('void (' + f + ')'); await page.waitForTimeout(420);
      const q = await page.evaluate(() => { const B = document.querySelector('.modal-box'), m = B.querySelector('.mbody'), b = B.getBoundingClientRect(), x = B.querySelector('.mx').getBoundingClientRect(), ft = B.querySelector('.foot').getBoundingClientRect(); m.scrollTop = 1e6; return [b.top >= 40, innerHeight - b.bottom >= 40, m.scrollTop + m.clientHeight >= m.scrollHeight - 1, document.elementFromPoint(x.x + 17, x.y + 17).className === 'mx', ft.bottom <= b.bottom + 1, m.scrollWidth <= m.clientWidth + 1]; });
      assert.deepStrictEqual(q, [true, true, true, true, true, true], w + ' ' + f + ' ' + q); await page.click('.mx'); await page.waitForSelector('#modal', { state: 'hidden' });
    }
  }

  step('对象列表：隐藏后眼睛上有斜杠，显示时没有');
  await page.setViewportSize({ width: 1366, height: 800 }); await page.click('#side [data-tab=objects]'); const eye = page.locator('.olist .item .eye').first(), bar = () => eye.evaluate((e) => getComputedStyle(e, '::after').content !== 'none'); assert.ok(!(await bar())); await eye.click(); await page.waitForTimeout(350); assert.ok(await bar()); assert.ok(await page.evaluate(() => SG.app.S.objects.some((o) => o.hidden))); if (process.argv[2]) await page.screenshot({ path: process.argv[2] + '/eye.png', clip: { x: 1010, y: 70, width: 356, height: 330 } }); await eye.click(); await page.waitForTimeout(100); assert.ok(!(await bar()));

  step('手机：菜单、快捷操作、AI 面板都在屏幕内');
  const ph = await open({ viewport: { width: 390, height: 760 }, hasTouch: true });
  await ph.evaluate(() => { const a = SG.app; SG.AIPrompt.execute(a, [{ op: 'solid', shape: 'cube', a: 2 }]); a.fit(); a.select(a.S.objects.find((o) => o.type === 'solid').id); });
  const inside = async (s) => { await ph.waitForTimeout(450); const q = await ph.locator(s).boundingBox(); assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.width <= 391 && q.y + q.height <= 761, s + JSON.stringify(q)); };
  await inside('#quickbar'); await ph.click('#topbar .dd-toggle >> nth=0'); await inside('#topbar .dropdown.open .dd-menu'); await ph.keyboard.press('Escape'); await ph.evaluate(() => document.querySelector('[data-act=ai]').click()); await inside('.ai-composer');
  for (const w of [390, 620, 820]) { await ph.setViewportSize({ width: w, height: 760 }); await ph.evaluate(() => document.body.classList.add('side-hidden')); await ph.waitForTimeout(250); const q = await ph.evaluate(async () => { const T = document.getElementById('topbar'), R = (s) => document.querySelector(s).getBoundingClientRect(), g = () => [R('#topbar .brand').left, R('[data-act=help]').right, R('[data-act=settings]').left].map(Math.round), a = g(); const can = T.scrollWidth > T.clientWidth + 5; T.scrollLeft = 9999; await new Promise(requestAnimationFrame); const b = g(), ai = R('[data-act=ai]').right <= R('.tail').left + 1; T.scrollLeft = 0; const top = (s) => { const r = R(s), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && !!e.closest(s); }; return { a, b, can, ai, hit: top('[data-act=settings]') && top('[data-act=help]') && top('#topbar .brand'), name: getComputedStyle(document.querySelector('#topbar .nm b')).display, tag: R('#topbar .beta').width > 20 && top('#topbar .beta') }; }); if (q.can) assert.ok(q.a.every((x, i) => Math.abs(x - q.b[i]) <= 1) && q.ai && q.hit && q.tag && q.name !== 'none' && q.b[1] <= w, w + JSON.stringify(q)); else assert.ok(w >= 820, '窄屏应可滑动'); if (process.argv[2] && w === 390) await ph.screenshot({ path: process.argv[2] + '/tb.png', clip: { x: 0, y: 0, width: 390, height: 70 } }); }
  const still = await open({ viewport: { width: 1200, height: 800 }, reducedMotion: 'reduce' }); r = await fly(still, '#side .tabs', '#side [data-tab=ai]'); assert.ok(r.o.slice(2).every((x) => x[0] === r.end[0]), '减少动态效果时直接切换');
  assert.deepStrictEqual(errors, []);
  console.log('look test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
