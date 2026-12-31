// 多个图形：从工具栏新画的立体自成一个图形、各自原地旋转；拆开、合并；修复旧文件
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await b.newPage({ viewport: { width: 1460, height: 936 } });
  page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  await page.evaluate(() => localStorage.clear()); await page.reload();
  const ev = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms || 100), step = (s) => console.log('· ' + s);
  const figs = () => ev(() => { const F = SG.app.figs; F.settle(); return F.list.map((f) => ({ id: f.id, name: F.name(f.id), box: F.box(f.id), c: SG.app.cam.project(SG.V.add(f.c, f.T)) })); });
  const mid = (q) => [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2];
  const spin = async (msg) => { const a = await figs(); for (const [x, y] of [[50, 0], [70, 25], [90, -40]]) { await ev(([x, y]) => SG.app.rotateView(x, y), [x, y]); await wait(40); const c = await figs(); a.forEach((f, i) => { const p = f.c, q = c[i].c, m = mid(c[i].box), size = Math.hypot(f.box[2] - f.box[0], f.box[3] - f.box[1]); assert.ok(Math.hypot(m[0] - q[0], m[1] - q[1]) < size * 0.3, '中心在图形里'); assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 2, msg + ' ' + f.name + ' ' + p + ' → ' + q); }); } };
  const apart = (fs) => fs.forEach((f, i) => fs.slice(i + 1).forEach((g) => assert.ok(f.box[2] < g.box[0] || g.box[2] < f.box[0] || f.box[3] < g.box[1] || g.box[3] < f.box[1], '重叠 ' + f.name + ' ' + g.name)));
  const make = async (cat, name) => { await page.click(`#toolbar .cat[title="${cat}"]`); await page.click(`#flyout .tool:has(b:text-is("${name}"))`); await page.click('#modal .foot button.primary'); await wait(150); };

  step('依次画三个立体：各成一组、不重叠、点名不重复、原地旋转');
  await make('立体', '正方体'); assert.strictEqual((await figs()).length, 0, '只有一个时照旧');
  await make('立体', '正四面体'); await make('立体', '正方体');
  let f = await figs(); assert.strictEqual(f.length, 3); apart(f); await spin('旋转');
  assert.ok(await ev(() => { const n = SG.app.S.objects.filter((o) => o.type === 'point').map((o) => o.name); return new Set(n).size === n.length; }));
  await ev(() => SG.app.undo()); assert.strictEqual((await figs()).length, 2); await ev(() => SG.app.undo()); assert.strictEqual((await figs()).length, 0); await ev(() => { SG.app.redo(); SG.app.redo(); }); await wait(); assert.strictEqual((await figs()).length, 3); await spin('撤销重做后');

  step('工作面选在某个面上：接着那个图形画，属于同一组');
  await ev(() => { const S = SG.app.S, id = S.figs[1].id, p = S.objects.find((o) => o.type === 'polygon' && S.figOf(o.id) === id); SG.app.fresh = null; SG.app.select(p.id); SG.app.setWork({ kind: 'ref', ref: p.id }); });
  await make('立体', '正方体'); assert.strictEqual((await figs()).length, 3); assert.strictEqual(await ev(() => { const S = SG.app.S, o = S.objects.filter((x) => x.type === 'solid').pop(); return S.figOf(o.id); }), 'f2');
  await ev(() => { SG.app.undo(); SG.app.setWork({ kind: 'xy', h: 0 }); });

  step('连起来自动合并；手动合并与拆开');
  await ev(() => { const S = SG.app.S, P = (id) => S.objects.find((o) => o.type === 'point' && S.figOf(o.id) === id).id; SG.app.change('t', () => { SG.app.C.ensureSegment(P('f1'), P('f2')); }); }); await wait(); assert.strictEqual((await figs()).length, 2);
  await ev(() => SG.app.undo()); await wait(); assert.strictEqual((await figs()).length, 3);
  await ev(() => { const S = SG.app.S; SG.app.select(S.objects.filter((o) => o.type === 'solid').slice(0, 2).map((o) => o.id)); }); await page.click('#quickbar button:has-text("合成一个图形")'); await wait(); assert.strictEqual((await figs()).length, 2);
  await ev(() => { const S = SG.app.S; SG.app.select(S.objects.find((o) => o.type === 'solid').id); }); await page.click('#quickbar button:has-text("单独成一个图形")'); await wait(); assert.strictEqual((await figs()).length, 3); await spin('拆开后');

  step('手放在哪个图形上就转哪个，其余不动；转的过程中不换；空白处转当前的');
  const pts = (id) => ev((id) => { const a = SG.app; a.figs.settle(); return a.figs.objects(id).filter((o) => o.type === 'point' && !o.hidden).map((o) => a.figs.camOf(id).project(o.v)); }, id);
  const far = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));
  const cur = () => ev(() => SG.app.figs.cur().id), R0 = await ev(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left, r.top]; });
  const drag = async (x, y, dx, dy, opt) => { await page.mouse.move(x + R0[0], y + R0[1]); await page.mouse.down(opt); await page.mouse.move(x + dx / 2 + R0[0], y + dy / 2 + R0[1], { steps: 4 }); await page.mouse.move(x + dx + R0[0], y + dy + R0[1], { steps: 4 }); await page.mouse.up(opt); await wait(); };
  await ev(() => { SG.app.select([]); SG.app.fit(); }); await wait();
  f = await figs(); const ids = f.map((g) => g.id); const all = async () => Object.fromEntries(await Promise.all(ids.map(async (i) => [i, await pts(i)])));
  for (const g of f) {
    for (const right of [false, true]) {
      const a = await all(); await drag(g.c[0] + 4, g.c[1] + 4, 90, 40, right ? { button: 'right' } : undefined); const z = await all();
      for (const i of ids) { const d = far(a[i], z[i]); assert.ok(i === g.id ? d > 8 : d < 0.01, (i === g.id ? '该转的没转 ' : '不该动的动了 ') + i + ' ' + d); }
      assert.strictEqual(await cur(), g.id);
    }
  }
  { // 从第一个拖到第二个上面，仍只转第一个
    const g = (await figs()), a = await all(); await drag(g[0].c[0], g[0].c[1], g[1].c[0] - g[0].c[0], g[1].c[1] - g[0].c[1]); const z = await all(); assert.ok(far(a[ids[1]], z[ids[1]]) < 0.01 && far(a[ids[0]], z[ids[0]]) > 5);
    await ev((i) => SG.app.figs.setCur(i), ids[2]); const s0 = await all(); await ev(() => SG.app.figs.setCur(SG.app.S.figs[0].id)); const s1 = await all(); for (const i of ids) assert.ok(far(s0[i], s1[i]) < 1e-6, '切换时画面不变 ' + far(s0[i], s1[i]));
    await ev(() => { SG.app.cam.scale *= 0.35; SG.app.draw(); }); const b0 = await all(); await drag(960, 60, -60, 30); const b1 = await all(); assert.ok(far(b0[ids[0]], b1[ids[0]]) > 2 && far(b0[ids[1]], b1[ids[1]]) < 0.01, '空白处转当前图形'); await ev(() => SG.app.fit());
  }

  step('全部一起转；闪框；各自的工作面、基准面、旋转中心');
  await page.click('.vc-check:has-text("全部图形一起转") input'); { const a = await all(); await ev(() => SG.app.rotateView(40, 0)); await wait(); const z = await all(); for (const i of ids) assert.ok(far(a[i], z[i]) > 5); } await page.click('.vc-check:has-text("全部图形一起转") input');
  const blue = () => ev(() => { const a = SG.app; return !!a.figs._fl; }); await wait(1100); assert.ok(!(await blue())); await ev(() => SG.app.rotateView(3, 0)); assert.ok(await blue()); await wait(1200); assert.ok(!(await blue()), '闪完就没');
  const face = (id) => ev((id) => { const S = SG.app.S; return S.objects.filter((o) => o.type === 'polygon' && S.figOf(o.id) === id)[1].id; }, id);
  const wl = () => page.textContent('#toolopts .wp .dd-toggle');
  const fa = await face(ids[0]), fb = await face(ids[1]);
  await ev((x) => SG.app.setWork({ kind: 'ref', ref: x }), fa); assert.ok((await wl()).startsWith('图1 · 平面')); await ev((i) => SG.app.figs.setCur(i), ids[1]); assert.ok(/^图2 · 底面/.test(await wl()), await wl());
  await ev((x) => SG.app.setViewBase(x), fb); assert.ok(await ev(() => !!SG.app.cam.base)); await ev((i) => SG.app.figs.setCur(i), ids[0]); assert.ok(await ev(() => !SG.app.cam.base && SG.app.work.kind === 'ref')); await ev((i) => SG.app.figs.setCur(i), ids[1]); assert.ok(await ev(() => !!SG.app.cam.base));
  await ev((i) => { const S = SG.app.S; SG.app.select(S.objects.find((o) => o.type === 'point' && S.figOf(o.id) === i).id); }, ids[1]);
  { const a = await all(); await page.click('#quickbar button:has-text("设为旋转中心")'); await wait(); const z = await all(); for (const i of ids) assert.ok(far(a[i], z[i]) < 1e-6, '设中心时画面不变'); assert.ok(await page.isVisible('#viewctl .vc-base:has-text("旋转中心")'));
    await ev(() => SG.app.rotateView(50, 20)); await wait(); const w = await all(); assert.ok(Math.hypot(w[ids[1]][0][0] - a[ids[1]][0][0], w[ids[1]][0][1] - a[ids[1]][0][1]) < 1e-6, '绕该点转'); assert.ok(far(w[ids[1]], a[ids[1]]) > 5);
    await ev((i) => SG.app.figs.setCur(i), ids[0]); const n = await all(); assert.ok(far(n[ids[1]], w[ids[1]]) < 1e-6); }

  step('存盘再打开、撤销重做：角度、工作面、基准面、旋转中心都在，画面不变');
  { const a = await all(); await ev(() => SG.app.loadData(JSON.parse(JSON.stringify(SG.app.fileData())))); await wait(); const z = await all(); for (const i of ids) assert.ok(far(a[i], z[i]) < 1e-6, '打开后 ' + i + ' ' + far(a[i], z[i])); assert.strictEqual((await figs()).length, 3); assert.strictEqual(await cur(), ids[0]); assert.ok((await wl()).startsWith('图1 · 平面'));
    await ev((i) => { const a = SG.app; a.figs.setCur(i); a.change('t', () => a.C.exec({ op: 'point', name: 'ZZ', coord: a.S.get(a.S.objects.find((o) => o.type === 'point' && a.S.figOf(o.id) === i).id).v })); }, ids[2]); await ev(() => SG.app.rotateView(30, 0)); await ev((i) => SG.app.figs.setCur(i), ids[1]); await wait(); const b0 = await all();
    await ev(() => SG.app.undo()); await wait(); const b1 = await all(); for (const i of ids) assert.ok(far(b1[i], b0[i].slice(0, b1[i].length)) < 1e-6, '撤销不改别的角度 ' + i + far(b1[i], b0[i])); assert.strictEqual(await cur(), ids[1]); await ev(() => SG.app.redo()); await wait(); const b2 = await all(); for (const i of ids) assert.ok(far(b0[i], b2[i]) < 1e-6); await ev(() => SG.app.undo()); }

  step('锁定：点不中、转不动，按在上面不会带动别的；解锁恢复');
  await ev((i) => SG.app.figs.setPin([i], true), ids[0]); await wait(); assert.ok(await cur() !== ids[0]);
  { const g = (await figs())[0], a = await all(); assert.strictEqual(await ev((p) => SG.app.ui.candidates(p[0], p[1]).length, g.c), 0); await drag(g.c[0], g.c[1], 70, 20); const z = await all(); assert.ok(far(a[ids[0]], z[ids[0]]) < 0.01); await page.click('.figpin'); await wait(); assert.strictEqual(await cur(), ids[0]); }

  step('用工具跨图形操作：没转到的图形上也能准确点中、在线上取点；画到一半不跳图；连起来才合并');
  { const clickAt = async (p) => { await page.mouse.click(p[0] + R0[0], p[1] + R0[1]); await wait(60); };
    const [A, B] = await ev((i) => { const S = SG.app.S, F = SG.app.figs, s = S.objects.find((o) => o.type === 'segment' && S.figOf(o.id) === i); return [s.v.a, s.v.b].map((p) => F.camOf(i).project(p)); }, ids[1]);
    await ev(() => SG.app.setWork({ kind: 'xy', h: 0 })); await ev(() => SG.app.ui.setTool('point')); const q = [A[0] * 0.7 + B[0] * 0.3, A[1] * 0.7 + B[1] * 0.3]; await clickAt(q);
    const r = await ev(() => { const o = SG.app.S.objects.filter((x) => x.type === 'point').pop(); return [o.def.kind, SG.app.S.figOf(o.id), SG.app.figs.camOf(o.id).project(o.v)]; }); assert.strictEqual(r[0], 'onLine'); assert.strictEqual(r[1], ids[1]); assert.ok(Math.hypot(r[2][0] - q[0], r[2][1] - q[1]) < 7);
    await ev(() => { SG.app.undo(); SG.app.ui.setTool('segment'); }); const pa = (await pts(ids[0]))[0], pb = (await pts(ids[1]))[0], n0 = (await figs()).length; await clickAt(pa); assert.strictEqual(await cur(), ids[0]); await page.mouse.move(pb[0] + R0[0], pb[1] + R0[1]); await wait(); assert.strictEqual(await cur(), ids[0], '画到一半不换图'); await clickAt(pb); assert.strictEqual((await figs()).length, n0 - 1); assert.ok((await page.textContent('#toast')).includes('合成一个')); await ev(() => SG.app.undo(true)); await wait(); assert.strictEqual((await figs()).length, n0); await ev(() => SG.app.ui.setTool('select')); }

  step('新图放在眼前的空处；工作面在屏幕外时自动换回底面；对象列表能把画面移过去');
  await ev((x) => { const a = SG.app; a.select([]); a.setWork({ kind: 'ref', ref: x }); a.cam.panX += 4000; a.draw(); }, fa); await make('立体', '正方体');
  { const g = await figs(), n = g[g.length - 1]; assert.ok(n.box[0] > 0 && n.box[1] > 0 && n.box[2] < 1070 && n.box[3] < 850, '在屏幕里 ' + n.box); assert.ok(n.box[2] - n.box[0] > 120, '不会太小 ' + n.box); assert.ok(await ev(() => SG.app.work.kind === 'xy')); apart(g);
    await page.click('#side .tabs button[data-tab="objects"]'); await page.click('#pane-objects .item >> nth=0'); await wait(); const o = await ev(() => { const a = SG.app; return a.onScreen(a.screenBox(a.sel)); }); assert.ok(o, '对象列表定位'); }
  { // 离得很远的空白处画点：自成新图形；附近则归原图
    await ev(() => { const a = SG.app; a.S.clear(); a.setWork({ kind: 'xy', h: 0 }); a.C.exec({ op: 'solid', shape: 'cube', a: 1 }); a.afterChange(); a.fit(); a.cam.scale = 90; a.ui.setTool('point'); }); await wait(); const b = await ev(() => SG.app.figs.box());
    await page.mouse.click(R0[0] + b[2] + 40, R0[1] + (b[1] + b[3]) / 2); await wait(); assert.ok((await figs()).length <= 1); await page.mouse.click(R0[0] + b[0] - 260, R0[1] + b[1] - 60); await wait(); assert.strictEqual((await figs()).length, 2); await ev(() => SG.app.ui.setTool('select')); }

  step('新建归到哪里：点中图形再建 → 一个图形；点空白再建 → 单独；提示条可以一键改');
  { const N = () => ev(() => SG.app.S.figs.length), solids = () => ev(() => SG.app.S.objects.filter((o) => o.type === 'solid').length), noteOn = () => page.locator('#newnote button.on').textContent(), click = async (p) => { await page.mouse.click(p[0] + R0[0], p[1] + R0[1]); await wait(); };
    await ev(() => { const a = SG.app; a.S.clear(); a.undoStack = []; a.fresh = null; a.select([]); a.setWork({ kind: 'xy', h: 0 }); a.afterChange(); }); await make('立体', '正方体'); assert.ok(!(await page.isVisible('#newnote')), '第一个图不提示');
    const v = () => ev(() => { const o = SG.app.S.objects.find((x) => x.type === 'point'); return SG.app.figs.camOf(o.id).project(o.v); });
    await click(await v()); assert.ok(await ev(() => SG.app.sel.length === 1)); await make('立体', '正四面体'); assert.strictEqual(await N(), 0, '点中后新建：同一个图形'); assert.ok((await noteOn()).includes('合并'));
    await page.click('#newnote button:text-is("单独")'); await wait(150); assert.strictEqual(await N(), 2); assert.strictEqual(await solids(), 2); assert.strictEqual(await noteOn(), '单独'); apart(await figs());
    await page.click('#newnote button:has-text("合并到图1")'); await wait(150); assert.strictEqual(await N(), 0); assert.strictEqual(await solids(), 2); await ev(() => SG.app.undo()); assert.strictEqual(await solids(), 1, '改来改去仍是一步撤销'); assert.ok(!(await page.isVisible('#newnote')), '撤销后提示消失');
    // 工作面设在它的面上，但点了空白：仍然单独
    await ev(() => { const a = SG.app; a.setWork({ kind: 'ref', ref: a.S.objects.find((o) => o.type === 'polygon').id }); }); await click([40, 500]); assert.ok(await ev(() => !SG.app.sel.length)); await make('立体', '正方体'); assert.strictEqual(await N(), 2, '点空白后新建：单独'); assert.ok(await ev(() => SG.app.work.kind === 'xy' && SG.app.S.figs[0].work.kind === 'ref'), '原图的工作面不变'); await make('立体', '球'); assert.strictEqual(await N(), 3, '连着新建：刚建好的不算点中');
    // 点中图2 再建公式曲线：归图2
    const q = await ev(() => { const F = SG.app.figs, o = SG.app.S.objects.find((x) => x.type === 'point' && SG.app.S.figOf(x.id) === F.list[1].id); return F.camOf(o.id).project(o.v); }); await click(q); await ev(() => SG.app.ui.setTool('curveF')); await page.click('#modal .foot button.primary'); await wait(150); const c = await ev(() => { const S = SG.app.S, o = S.objects.find((x) => x.type === 'curve'), f = S.fig(S.figOf(o.id)); return [f.id === S.figs[1].id, S.figs.length, SG.V.dist(o.v.at(0), SG.V.add(f.T, [2, 0, 0]))]; }); assert.ok(c[0] && c[1] === 3 && c[2] < 1e-6, JSON.stringify(c));
    await page.click('#newnote button:text-is("单独")'); await wait(150); assert.strictEqual(await N(), 4); await ev(() => SG.app.change('t', () => { SG.app.S.objects[0].hidden = false; })); assert.ok(!(await page.isVisible('#newnote')), '有别的改动后提示消失');
    await ev(() => SG.app.undo()); }

  step('旧文件：误归在一起、相距很远的立体，打开时自动拆开');
  await ev(() => { const a = SG.app; a.S.clear(); SG.AIPrompt.execute(a, [{ op: 'solid', shape: 'cube', a: 2 }, { op: 'solid', shape: 'cube', a: 2, origin: [40, 30, 0] }, { op: 'point', name: 'Z', coord: [1, 1, 1] }]); a.figs.ensure(); const j = JSON.parse(JSON.stringify(a.fileData())); delete j.scene.figs[0].view; a.loadData(j); }); await wait();
  assert.strictEqual((await figs()).length, 2); await spin('修复后');
  for (const [D, K, n] of [[2, false, 1], [3, false, 2], [4, false, 2], [6, false, 2], [15, false, 2], [80, false, 2], [6, true, 1]]) { // K：新文件，用户自己合并的不再拆
    await ev(([D, K]) => { const a = SG.app; a.S.clear(); SG.AIPrompt.execute(a, [{ op: 'solid', shape: 'cube', a: 2 }, { op: 'solid', shape: 'cube', a: 2, origin: [D, 0, 0] }]); a.figs.ensure(); const j = JSON.parse(JSON.stringify(a.fileData())); for (const f of j.scene.figs) if (!K) { delete f.view; delete j.scene.figCur; } a.loadData(j); }, [D, K]); assert.strictEqual((await figs()).length, n, '相距 ' + D); }
  assert.deepStrictEqual(errors, []);
  console.log('figs test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
