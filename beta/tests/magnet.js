// 拖动点时自动吸附到点、线、中点、圆；关掉就完全随手；底部各条、方向弹窗互不遮挡
const { chromium } = require('playwright');
const path = require('path'), assert = require('assert');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }), page = await b.newPage({ viewport: { width: 1460, height: 936 }, reducedMotion: 'reduce' }), errors = [];
  page.setDefaultTimeout(6000); page.on('pageerror', (e) => errors.push(e.message));
  const url = 'file://' + path.resolve(__dirname, '..', 'index.html'), ev = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms || 80), step = (s) => console.log('· ' + s);
  await page.goto(url); await ev(() => localStorage.clear()); await page.reload(); await wait(300);
  const fresh = (cmds) => ev((c) => { const a = SG.app; a.ui.setTool('select'); a.select([]); a.S.clear(); a.undoStack = []; a.ui.dirs.clear(); a.work = { kind: 'xy', h: 0 }; a.afterChange(); SG.AIPrompt.execute(a, c); a.fit(); a.setAngles(32, 25); a.draw(); }, cmds);
  // 表达式 → 画布上的位置（页面坐标）
  const scr = (e) => ev((e) => { const S = SG.app.S, r = document.getElementById('cv').getBoundingClientRect(), q = SG.app.cam.project(new Function('P', 'V', 'return ' + e)((n) => S.get(n).v, SG.V)); return [q[0] + r.left, q[1] + r.top]; }, e), v = (n) => ev((n) => SG.app.S.get(n).v.slice(), n);
  const drag = async (from, to, off, keep) => { const p = await scr(`P('${from}')`), q = (await scr(to)).map((x, i) => x + (off || [0, 0])[i]); await page.mouse.move(...p); await page.mouse.down(); await page.mouse.move((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, { steps: 4 }); await page.mouse.move(...q, { steps: 4 }); await wait(40); const m = await ev(() => { const g = SG.app.ui.drag && SG.app.ui.drag.mag; return g && g.text; }); if (!keep) await page.mouse.up(); await wait(); return m; };
  const near = (a, e, m, eps) => ev((e) => new Function('P', 'V', 'return ' + e)((n) => SG.app.S.get(n).v, SG.V), e).then((w) => assert.ok(a.every((x, i) => Math.abs(x - w[i]) < (eps || 1e-7)), m + ' ' + a + ' ≠ ' + w));
  const cube = [{ op: 'solid', shape: 'cube', a: 3 }, { op: 'labels', show: true }, { op: 'point', name: 'Q', coord: [5, 1, 0] }];

  step('拖到点旁边停在点上；拖到棱旁边停在棱上；靠近中点停在中点；离远了照常');
  await fresh(cube); let m = await drag('Q', "P('C1')", [5, 4]); assert.ok(/C1/.test(m), String(m)); await near(await v('Q'), "P('C1')", '点');
  await fresh(cube); m = await drag('Q', "V.lerp(P('B'), P('B1'), 0.3)", [5, 0]); assert.ok(/BB1/.test(m), String(m)); let q = await v('Q'); assert.ok(await ev((q) => SG.G.distPointLine(q, SG.app.S.get('B').v, SG.app.S.get('B1').v) < 1e-7, q), '在棱上');
  await fresh(cube); m = await drag('Q', "V.lerp(P('B'), P('C'), 0.5)", [4, 3]); assert.ok(/中点/.test(m), String(m)); await near(await v('Q'), "V.lerp(P('B'), P('C'), 0.5)", '中点');
  await fresh(cube); m = await drag('Q', "[6, 2.3, 0]"); assert.ok(!m); q = await v('Q'); assert.ok(Math.abs(q[2]) < 1e-9 && Math.hypot(q[0] - 6, q[1] - 2.3) < 0.5);
  await ev(() => SG.app.undo()); await near(await v('Q'), '[5, 1, 0]', '一次撤销回到原处');

  step('限制了方向的点只停在真能到的地方；立体拖顶点也能对上；不会吸附到自己身上');
  await fresh(cube); await ev(() => { const a = SG.app; a.ui.setDir(a.S.get('Q'), { axis: 'y' }); }); await drag('Q', '[5, 2.5, 0]'); q = await v('Q'); assert.ok(Math.abs(q[0] - 5) < 1e-9 && Math.abs(q[2]) < 1e-9);
  await fresh([{ op: 'solid', shape: 'cube', a: 2 }, { op: 'labels', show: true }, { op: 'point', name: 'Q', coord: [5, 1, 0] }]); m = await drag('B', "P('Q')", [5, 3]); assert.ok(/Q/.test(m), String(m)); await near(await v('B'), "P('Q')", '顶点对上点'); assert.ok(await ev(() => Math.abs(SG.V.dist(SG.app.S.get('A').v, SG.app.S.get('B').v) - 2) < 1e-9), '立体没变形');
  await fresh([{ op: 'solid', shape: 'cube', a: 3 }, { op: 'labels', show: true }]); m = await drag('B', '[4.3, 1.2, 0]'); assert.ok(!m, '自己的棱不算 ' + m);
  await fresh(cube.concat([{ op: 'segment', a: 'Q', b: 'A' }, { op: 'midpoint', name: 'M', a: 'Q', b: 'A' }])); m = await drag('Q', '[4.6, 1.4, 0]'); assert.ok(!m, '跟着自己动的线、中点不算 ' + m);

  step('线上的点停在交点；画面显示圈；圆');
  await fresh([{ op: 'solid', shape: 'cube', a: 3 }, { op: 'labels', show: true }, { op: 'segment', a: 'A', b: 'C' }, { op: 'segment', a: 'B', b: 'D' }, { op: 'pointOnLine', name: 'T', a: 'A', b: 'C', t: 0.2, locked: false }]); m = await drag('T', "V.lerp(P('A'), P('C'), 0.5)", [3, 2]); await near(await v('T'), "V.lerp(P('B'), P('D'), 0.5)", '交点');
  await fresh([{ op: 'point', name: 'O', coord: [0, 0, 0] }, { op: 'circle', center: 'O', radius: 2, normal: [0, 0, 1] }, { op: 'point', name: 'Q', coord: [4, 0, 0] }]); m = await drag('Q', '[1.2, 1.6, 0]', [4, 2]); q = await v('Q'); assert.ok(/圆/.test(m) && Math.abs(Math.hypot(q[0], q[1]) - 2) < 1e-5 && Math.abs(q[2]) < 1e-7, m + q);

  step('关掉：不吸附、也不按格子跳；两处开关同步，刷新后记住；按住 Alt 临时不吸附');
  await fresh(cube); await page.keyboard.down('Alt'); m = await drag('Q', "P('C')", [5, 4]); await page.keyboard.up('Alt'); assert.ok(!m);
  await fresh(cube); await drag('Q', '[5.5, 1, 0]'); await page.click('#dirpanel .mag'); assert.strictEqual(await ev(() => SG.app.view.magnet), false); assert.ok(await ev(() => [...document.querySelectorAll('#viewChecks label')].find((l) => /自动吸附/.test(l.textContent)).querySelector('input').checked === false), '显示菜单同步');
  m = await drag('Q', "P('C')", [5, 4]); q = await v('Q'); assert.ok(!m && Math.hypot(q[0] - 3, q[1] - 3) > 0.01, '没吸附'); m = await drag('Q', '[5.13, 1.27, 0]'); q = await v('Q'); assert.ok(Math.abs(q[0] - 5.13) < 0.03 && Math.abs(q[1] - 1.27) < 0.03, '不按格子跳 ' + q);
  await page.reload(); await wait(300); assert.strictEqual(await ev(() => SG.app.view.magnet), false); await ev(() => { SG.app.ui.setMagnet(true); });

  step('画笔条常驻时，选中对象出来的各条互不遮挡');
  for (const [w, h] of [[1366, 720], [1180, 700], [820, 1000], [390, 760]]) {
    await page.setViewportSize({ width: w, height: h }); await fresh(cube); await ev(() => { const a = SG.app; a.ink.setOn(true); a.ink.set('dock', true); a.ink.setOn(false); }); await wait(200); if (w < 700) { await ev(() => { document.body.classList.add('side-hidden'); document.querySelector('#viewctl .vc-head').click(); }); await wait(400); assert.ok(await ev(() => document.getElementById('viewctl').classList.contains('closed'))); } // 手机上默认是收起的
    for (const k of ['polygon', 'solid', 'point', 'segment']) {
      await ev((k) => { const a = SG.app, l = a.S.objects.filter((o) => o.type === k); a.select(l[l.length - 1].id); }, k); await wait(250);
      const hit = await ev(() => { const B = ['quickbar', 'penbar', 'status', 'viewctl', 'zoomctl', 'aimbtn', 'pickbar', 'dirpanel'].map((i) => [i, document.getElementById(i)]).filter(([, e]) => e && e.offsetWidth).map(([i, e]) => [i, e.getBoundingClientRect()]), out = []; B.forEach(([i, a], x) => B.slice(x + 1).forEach(([j, c]) => { if (Math.min(a.right, c.right) - Math.max(a.left, c.left) > 2 && Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 2) out.push(i + '+' + j); })); return out; });
      assert.deepStrictEqual(hit, [], w + ' ' + k);
    }
  }
  step('视角面板展开高级设置：不出画布，标题一直在，里面能滑到底');
  for (const [w, h] of [[1366, 720], [1180, 620], [1366, 500], [820, 1000], [390, 760], [780, 360]]) for (const bd of [false, true]) {
    await page.setViewportSize({ width: w, height: h }); await ev((bd) => { const a = SG.app, v = document.getElementById('viewctl'); document.body.classList.toggle('side-hidden', innerWidth < 1000); if (!!a.board.on !== bd) a.board.set(bd); a.select([]); if (v.classList.contains('closed')) v.querySelector('.vc-head').click(); v.querySelector('details').open = true; }, bd); await wait(350);
    const q = await ev(() => { const v = document.getElementById('viewctl'), b = v.querySelector('.vc-body'), r = v.getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(), hd = v.querySelector('.vc-head').getBoundingClientRect(); b.scrollTop = 9999; const L = v.querySelector('details').lastElementChild.getBoundingClientRect(); return { on: !!SG.app.board.on, in: r.top >= s.top - 1 && r.bottom <= s.bottom + 1 && r.left >= s.left - 1, head: hd.top >= r.top - 1 && hd.height > 20, end: L.bottom <= r.bottom + 1 && L.top >= hd.bottom - 1 }; }); assert.deepStrictEqual(q, { on: bd, in: true, head: true, end: true }, w + 'x' + h + JSON.stringify(q));
  }
  await ev(() => SG.app.board.set(false)); await page.setViewportSize({ width: 1180, height: 560 }); await wait(300); await ev(() => { document.querySelector('#viewctl .vc-body').scrollTop = 0; }); { const r = await ev(() => { const q = document.querySelector('#viewctl .vc-body').getBoundingClientRect(); return [q.left + q.width / 2, q.bottom - 30]; }); await page.mouse.move(...r); await page.mouse.wheel(0, 200); await wait(300); assert.ok(await ev(() => document.querySelector('#viewctl .vc-body').scrollTop) > 20, '滚轮能滑'); } if (process.argv[2]) await page.screenshot({ path: process.argv[2] + '/vc2.png' });
  assert.deepStrictEqual(errors, []);
  console.log('magnet test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
