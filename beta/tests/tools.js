// 工具：上一步、用完自动退出、下一层 / 长按在工具里可用、作不出来时不清空、逐个工具过一遍
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const shots = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await b.newPage({ viewport: { width: 1400, height: 850 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  await page.evaluate(() => localStorage.clear()); await page.reload();
  const ev = (f, a) => page.evaluate(f, a);
  const step = (s) => console.log('· ' + s);
  const wait = (ms) => page.waitForTimeout(ms || 60);
  const R = await ev(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left, r.top]; });
  const scr = (expr) => ev((e) => { const S = SG.app.S, V = SG.V; const P = (n) => S.get(n).v; return SG.app.cam.project(new Function('P', 'V', 'return ' + e)(P, V)); }, expr);
  const at = async (expr) => { const p = await scr(expr); await page.mouse.click(p[0] + R[0], p[1] + R[1]); await wait(); };
  const tool = (id) => ev((id) => SG.app.ui.setTool(id), id);
  const st = () => ev(() => { const u = SG.app.ui, n = (x) => (Array.isArray(x) ? x.map((i) => SG.app.S.displayName(SG.app.S.map.get(i))).join('+') : SG.app.S.displayName(SG.app.S.map.get(x))); return { tool: u.toolId, picked: u.picked.map(n), partial: u.partial.map(n), steps: u.steps.length, n: SG.app.S.objects.length }; });
  const fresh = async () => { await ev(() => { SG.app.ui.setTool('select'); SG.app.S.clear(); SG.AIPrompt.execute(SG.app, [{ op: 'solid', shape: 'cube', a: 2 }, { op: 'labels', show: true }]); SG.app.setView(32, 18); }); await wait(120); };
  const last = () => ev(() => { const S = SG.app.S, o = S.objects[S.objects.length - 1]; return [o.type, S.displayName(o)]; });
  const bar = () => page.textContent('#pickbar .lt');
  step('默认：设工作面、视角基准面、拉伸等用完退出，其余接着用');
  const isOnce = (id) => ev((id) => SG.ToolPrefs.isOnce(SG.app, id), id);
  for (const id of ['setWork', 'setViewBase', 'extrudePrism', 'circumSphere', 'fold', 'm_mVolume']) assert.ok(await isOnce(id), id);
  for (const id of ['point', 'segment', 'midpoint', 'section', 'm_mLength', 'text', 'lassoSel']) assert.ok(!(await isOnce(id)), id);
  await fresh(); await tool('setViewBase'); await at('V.lerp(V.mid(P("A"),P("B1")),P("B"),0.12)'); assert.strictEqual((await st()).tool, 'select');
  await tool('setViewBase'); await page.click('#toolopts button.once'); assert.ok(!(await isOnce('setViewBase'))); await at('V.lerp(V.mid(P("A"),P("B1")),P("B"),0.12)'); assert.strictEqual((await st()).tool, 'setViewBase', '可以改成接着用');
  await wait(300); await page.reload(); await wait(200); assert.ok(!(await isOnce('setViewBase')), '改过的会记住');
  const defN = await ev(() => { SG.app.setViewBase(null); const a = SG.ToolPrefs.groups().flatMap((g) => g.ids); const n = a.filter((i) => SG.ToolPrefs.isOnce(SG.app, i)).length + 1; SG.ToolPrefs.set(SG.app, a, false); return n; });
  await fresh();

  step('上一步：选错了可以退回，不用退出重来');
  await tool('planeLinePerp'); await at('V.mid(P("A"),P("B"))');
  assert.deepStrictEqual((await st()).picked, ['AB']); assert.ok(await page.isVisible('#toolopts button.back'));
  if (shots) await page.screenshot({ path: shots + '/t1.png' });
  await page.click('#toolopts button.back'); assert.deepStrictEqual((await st()).picked, []); assert.ok(!(await page.isVisible('#toolopts button.back')));
  await at('V.mid(P("B"),P("C"))'); assert.deepStrictEqual((await st()).picked, ['BC']);
  await page.keyboard.press('Backspace'); assert.deepStrictEqual((await st()).picked, []); assert.strictEqual((await st()).tool, 'planeLinePerp');
  // 顺手新建的点随"上一步"一起撤掉；撤销键同样先退一步
  await tool('segment'); const n0 = (await st()).n; await at('V.lerp(P("A"),P("B"),0.4)'); assert.strictEqual((await st()).n, n0 + 1);
  await page.keyboard.press('Control+z'); await wait(); let s = await st(); assert.ok(s.n === n0 && !s.picked.length && s.tool === 'segment');
  await tool('plane3'); await at('P("A")'); await at('P("B")'); await at('P("B")'); s = await st(); assert.deepStrictEqual(s.picked, ['A', 'B'], '重复点同一个点不算'); await page.click('#toolopts button.back'); assert.deepStrictEqual((await st()).picked, ['A']);

  step('作不出来时只退最后一步，前面选的还在');
  await tool('intersectLL'); await at('V.mid(P("A"),P("B"))'); await at('V.lerp(P("A1"),P("B1"),0.4)'); await wait(100);
  s = await st(); assert.deepStrictEqual([s.tool, s.picked], ['intersectLL', ['AB']]);
  await at('V.lerp(P("B"),P("B1"),0.4)'); assert.strictEqual((await st()).steps, 0);
  await tool('polygon'); await at('P("A")'); await at('P("B")'); await page.keyboard.press('Enter'); assert.deepStrictEqual((await st()).picked, ['A', 'B'], '点数不够，已点的不丢');

  step('工具里的"下一层"：外面的面挡住里面的，点一下换');
  await fresh(); await tool('setWork'); const face = 'V.lerp(V.mid(P("A"),P("B1")),P("B"),0.12)';
  await at(face); const w0 = await ev(() => SG.app.workPlaneLabel()); assert.ok(await page.isVisible('#pickbar button.nl'), '工具执行完也能换');
  await page.click('#pickbar button.nl'); await wait(); const w1 = await ev(() => SG.app.workPlaneLabel()); assert.notStrictEqual(w0, w1);
  await page.click('#pickbar button.nl'); await wait(); assert.strictEqual(await ev(() => SG.app.workPlaneLabel()), w0, '转一圈回到第一个');
  await ev(() => SG.app.setWork({ kind: 'xy', h: 0 }));
  await tool('m_mDihedral'); await at(face); const f0 = (await st()).picked[0]; await page.click('#pickbar button.nl'); await wait(); s = await st(); assert.ok(s.picked.length === 1 && s.picked[0] !== f0 && s.steps === 1);
  // 第二步点同一位置：自动换成还没选过的面
  await page.click('#pickbar button.nl'); await wait(); await at(face); await wait(); s = await st(); assert.strictEqual(s.steps, 0); const m0 = await last(); assert.strictEqual(m0[0], 'measure');
  const n1 = (await st()).n;
  // 点在顶点附近、想选的却是面：下一层从点换到面
  await tool('planeParallel'); await at('P("B")'); await at('V.addScaled(P("B1"),[0,0,1],0)'); assert.deepStrictEqual((await st()).partial, ['B1']); await page.click('#pickbar button.nl'); await wait();
  s = await st(); assert.ok(s.steps === 0 && s.n === n1 + 1, '换成面后直接作出平面'); assert.strictEqual((await last())[0], 'plane');
  await page.keyboard.press('Control+z'); await wait(); assert.strictEqual((await st()).n, n1);

  step('工具里的长按 / 右键列表，文字工具也有');
  const menu = async (expr) => { const p = await scr(expr); await page.mouse.click(p[0] + R[0], p[1] + R[1], { button: 'right' }); await wait(); return page.locator('.pickmenu button').allTextContents(); };
  await tool('m_mArea'); let m = await menu(face); assert.ok(m.length >= 2, m.join()); await page.locator('.pickmenu button').nth(1).click(); await wait(); assert.strictEqual((await last())[0], 'measure');
  await tool('text'); m = await menu('P("B1")'); assert.ok(m.some((t) => t.includes('点 B1')) && m.some((t) => t.includes('平面上')), m.join());
  await page.locator('.pickmenu button').first().click(); await page.fill('#txin textarea', '你好'); await page.keyboard.press('Enter'); await wait(); assert.ok(await ev(() => { const o = SG.app.S.objects[SG.app.S.objects.length - 1]; return o.def.kind === 'text' && !!o.def.at; }));

  step('用完自动退出：默认接着用；可单个、整组、全部设置');
  await fresh(); await tool('midpoint'); await at('V.lerp(P("A"),P("B"),0.4)'); assert.strictEqual((await st()).tool, 'midpoint', '默认接着用');
  await page.click('#toolopts button.once'); assert.ok(await ev(() => SG.app.settings.once.midpoint)); await at('V.lerp(P("B"),P("C"),0.4)'); s = await st(); assert.strictEqual(s.tool, 'select'); assert.strictEqual(await ev(() => SG.app.selected()[0].type), 'point', '结果仍选中');
  await tool('parallel'); await page.click('#toolopts button.once-all');
  if (shots) await page.screenshot({ path: shots + '/t2.png' });
  const cnt = () => ev(() => SG.ToolPrefs.groups().flatMap((g) => g.ids).filter((i) => SG.ToolPrefs.isOnce(SG.app, i)).length), total = await ev(() => SG.ToolPrefs.groups().flatMap((g) => g.ids).length); assert.ok(total > 50);
  await page.click('.tp button:text-is("全选")'); assert.strictEqual(await cnt(), total); await page.click('.tp button:text-is("反选")'); assert.strictEqual(await cnt(), 0);
  await page.click('.tp-h:has-text("度量") input'); const g = await ev(() => SG.ToolPrefs.groups().find((x) => x.label === '度量').ids.length); assert.strictEqual(await cnt(), g);
  await page.click('.tp button:text-is("恢复默认")'); assert.strictEqual(await cnt(), defN);
  await page.click('.tp button:text-is("全选")'); await page.click('#modal .foot button.primary');
  // 自动退出后，"下一层"仍可用，并且换完还是退出状态
  await tool('setWork'); await at(face); assert.strictEqual((await st()).tool, 'select'); const w2 = await ev(() => SG.app.workPlaneLabel()); await page.click('#pickbar button.nl'); await wait(); assert.notStrictEqual(await ev(() => SG.app.workPlaneLabel()), w2); assert.strictEqual((await st()).tool, 'select');
  await tool('point'); await at(face); assert.strictEqual((await st()).tool, 'select'); await page.click('#pickbar button.nl'); await wait(); assert.strictEqual((await last())[0], 'point');
  await tool('polygon'); for (const q of ['A', 'B', 'C1']) await at(`P("${q}")`); assert.strictEqual((await st()).tool, 'polygon', '没做完不退出'); await page.keyboard.press('Enter'); await wait(); assert.strictEqual((await st()).tool, 'select');
  await wait(500); await page.reload(); await wait(300); assert.strictEqual(await cnt(), total, '设置会记住');
  await ev(() => { SG.ToolPrefs.set(SG.app, SG.ToolPrefs.groups().flatMap((g) => g.ids), false); });
  await page.click('#topbar button[data-act="settings"]'); assert.ok(await page.isVisible('.tp-det')); await page.keyboard.press('Escape');

  const okAsk = async () => { if (await ev(() => !!(SG.Tools.byId[SG.app.ui.toolId] || {}).ask && SG.app.ui.asking)) { await page.click('#modal .foot .primary'); await wait(); } };
  step('每个工具都走一遍：每一步都能选、能退回，走完有结果');
  const P1 = { point: ['P("A")', 'P("B")', 'P("C")', 'P("D1")'], line: ['V.lerp(P("A"),P("B"),0.4)', 'V.lerp(P("B"),P("B1"),0.4)'], lcs: ['V.lerp(P("A"),P("B"),0.4)', 'V.lerp(P("B"),P("B1"),0.4)'], pl: ['V.lerp(P("C"),P("C1"),0.6)'], plane: ['V.lerp(V.mid(P("A"),P("B1")),P("B1"),0.2)', 'V.lerp(V.mid(P("A1"),P("C1")),P("C1"),0.2)'], polygon: ['V.lerp(V.mid(P("A1"),P("C1")),P("C1"),0.2)'], solid: ['V.lerp(V.mid(P("A"),P("B1")),P("B1"),0.2)'], loop: ['V.lerp(V.mid(P("A1"),P("C1")),P("C1"),0.2)'], cuttable: ['V.lerp(V.mid(P("A1"),P("C1")),P("C1"),0.2)'], curve: ['[4,1.4,0]'] };
  const ids = await ev(() => SG.ToolPrefs.groups().flatMap((g) => g.ids).filter((id) => { const t = SG.Tools.byId[id]; return id !== 'lassoSel' && !t.click && !t.variadic; }));
  const bad = [];
  for (const id of ids) {
    await ev(() => { document.getElementById('modal').classList.add('hidden'); });
    await fresh();
    const need = await ev((id) => SG.Tools.byId[id].inputs.map((i) => i.type), id);
    if (need.includes('sphere') || need.includes('circle')) await ev((c) => { SG.AIPrompt.execute(SG.app, c ? [{ op: 'circle', center: 'B', radius: 0.7, plane: 'ABCD' }] : [{ op: 'sphere', center: 'B', radius: 1.2 }]); }, need.includes('circle'));
    if (need.includes('curve')) await ev(() => { SG.AIPrompt.execute(SG.app, [{ op: 'curve', x: '4', y: '3t', z: '0', t: [0, 1] }]); });
    if (id === 'cutKeep') await ev(() => { SG.AIPrompt.execute(SG.app, [{ op: 'midpoint', name: 'M', a: 'A', b: 'B' }]); });
    await wait(80);
    const before = (await st()).n, use = {}, u0 = await ev(() => SG.app.undoStack.length);
    await tool(id);
    for (let i = 0; i < need.length; i++) {
      const go = async () => {
        if (need[i] === 'sphere' || need[i] === 'circle') { const p = await ev((c) => { const S = SG.app.S, o = S.objects.find((x) => x.type === (c ? 'circle' : 'sphere')); const v = o.v, q = c ? SG.V.addScaled(v.c, SG.V.norm([1, 0.35, 0]), v.r) : null; return c ? SG.app.cam.project(q) : [SG.app.cam.project(v.c)[0] - v.r * SG.app.cam.scale * 0.3, SG.app.cam.project(v.c)[1] - v.r * SG.app.cam.scale * 0.2]; }, need[i] === 'circle'); await page.mouse.click(p[0] + R[0], p[1] + R[1]); await wait(); return; }
        const k = use[need[i]] || 0; let e = P1[need[i]][k % P1[need[i]].length];
        if (need[i] === 'line' && need[0] === 'point' && i > 0) e = 'V.lerp(P("C"),P("C1"),0.6)';
        if (need[i] === 'point' && need[0] === 'polygon') e = 'P("B")';
        if (id === 'cutKeep' && i === 1) { await at('P("A")'); await at('P("C")'); e = 'P("B1")'; }
        if (id === 'revolveT' && i === 1) e = 'V.lerp(P("A1"),P("B1"),0.4)';
        if ((id === 'ruledCone' || id === 'ruledCyl') && i > 0) e = i === 1 ? 'P("A")' : 'P("B")';
        if (id === 'arcT' && i > 0) e = i === 1 ? 'P("B")' : 'P("D")';
        if (id === 'intersectLP' && i === 1) e = 'V.lerp(V.mid(P("B"),P("C1")),P("C1"),0.2)';
        await at(e);
      };
      await go();
      let q = await st();
      if (i < need.length - 1) {
        if (q.picked.length !== i + 1) { bad.push(id + ' 第' + (i + 1) + '步没选上 ' + JSON.stringify(q)); break; }
        await ev(() => SG.app.ui.stepBack()); await wait(30);
        if ((await st()).picked.length !== i) { bad.push(id + ' 不能退回'); break; }
        await go(); use[need[i]] = (use[need[i]] || 0) + 1;
        if ((await st()).picked.length !== i + 1) { bad.push(id + ' 退回后不能重选'); break; }
      } else {
        await okAsk(); await wait(40); q = await st();
        const done = id === 'setViewBase' ? await ev(() => !!SG.app.cam.base) : await ev((u0) => SG.app.undoStack.length > u0, u0);
        if (q.steps !== 0 || q.tool !== id || !done) bad.push(id + ' 没有完成 ' + JSON.stringify(q) + ' ' + (await page.textContent('#toast')));
      }
    }
  }
  assert.deepStrictEqual(bad, []);
  console.log('  共检查 ' + ids.length + ' 个工具');
  assert.deepStrictEqual(errors, []);
  console.log('tools test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
