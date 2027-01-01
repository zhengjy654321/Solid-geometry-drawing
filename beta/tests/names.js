// 由点、面搭出的立体：按形状起名；各种叫法都找得到、不会认错；找不到时说清楚图里有什么
const { chromium } = require('playwright');
const path = require('path'), assert = require('assert');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }), page = await b.newPage({ viewport: { width: 1366, height: 820 } }), errors = [];
  page.setDefaultTimeout(6000); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html')); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(300);
  const step = (s) => console.log('· ' + s);
  // 执行指令，返回立体名称、交线总长；出错时返回 err
  const run = (c) => page.evaluate((c) => { const a = SG.app, S = a.S; S.clear(); a.afterChange(); try { for (const x of c) { const r = a.C.exec(SG.AIPrompt.normalizeCommand(x)); S.recompute(); const bad = r.created.map((i) => S.map.get(i)).find((o) => o && o.err); if (bad) throw new Error(bad.err); } } catch (e) { return { err: e.message, names: S.objects.filter((o) => o.type === 'solid').map((o) => o.name) }; } const m = S.objects.find((o) => o.def.kind === 'mSum'); return { names: S.objects.filter((o) => o.type === 'solid').map((o) => o.name), sum: m && m.v.value / Math.PI }; }, c);
  const pts = (o) => Object.entries(o).map(([name, coord]) => ({ op: 'point', name, coord })), r3 = Math.sqrt(3), base = { A: [0, 0, 0], B: [2 * r3, 0, 0], C: [2 * r3, 2 * r3, 0], D: [0, 4 * r3, 0] }, pyr = Object.assign({ P: [0, 0, 2 * Math.sqrt(6)] }, base);
  const faces = [['A', 'B', 'C', 'D'], ['P', 'A', 'B'], ['P', 'B', 'C'], ['P', 'C', 'D'], ['P', 'D', 'A']], ball = [{ op: 'midpoint', name: 'M', a: 'A', b: 'C' }, { op: 'sphere', center: 'M', radius: 2 }], hull = (s, name) => ({ op: 'hull', points: s.split(' '), name });
  let r;

  step('直角梯形底的四棱锥：怎么建都叫 P-ABCD，八种叫法都能求球面交线，总长 (5+√2)π');
  for (const so of [hull('P A B C D'), hull('A B C D P'), hull('C A P D B'), hull('A B C D P', 'P-ABCD'), { op: 'polyhedron', faces }, { op: 'extrude', base: ['A', 'B', 'C', 'D'], mode: 'pyramid', apex: 'P' }]) for (const ref of ['P-ABCD', 'ABCD-P', 'PABCD', 'ABCDP', 'P-DCBA', '四棱锥P-ABCD', '四棱锥 P－ABCD', '多面体PABCD']) { r = await run(pts(pyr).concat([so], ball, [{ op: 'sphereSolidIntersect', sphere: '球M', solid: ref }])); assert.ok(!r.err && Math.abs(r.sum - 5 - Math.SQRT2) < 1e-9, JSON.stringify([so, ref, r])); assert.deepStrictEqual(r.names, ['P-ABCD']); }

  step('棱柱、棱台、三棱锥、五棱锥、长方体、认不出的形状；自己给的名字照用');
  const q = (o, l, name) => run(pts(o).concat([hull(l, name)])).then((x) => x.names[0] || x.err);
  const tri = { A: [0, 0, 0], B: [3, 0, 0], C: [0, 2, 0] }, up = (o, h, k, s) => Object.fromEntries(Object.entries(o).map(([n, p]) => [s(n), [p[0] * k, p[1] * k, h]])), one = (n) => n + '1', rect = { A: [0, 0, 0], B: [3, 0, 0], C: [3, 2, 0], D: [0, 2, 0] };
  assert.strictEqual(await q(Object.assign({}, tri, up(tri, 2, 1, one)), 'A B C A1 B1 C1'), 'ABC-A1B1C1'); assert.strictEqual(await q(Object.assign({}, base, up(base, 2, 0.5, one)), 'A B C D A1 B1 C1 D1'), 'ABCD-A1B1C1D1'); assert.strictEqual(await q(Object.assign({}, rect, up(rect, 1, 1, one)), 'C1 A B D1 C D A1 B1'), 'ABCD-A1B1C1D1', '长方体有三对平行面，要选对'); assert.strictEqual(await q(Object.assign({}, tri, up(tri, 2, 1, (n) => ({ A: 'D', B: 'E', C: 'F' }[n]))), 'A B C D E F'), 'ABC-DEF');
  assert.strictEqual(await q(Object.assign({ P: [0, 0, 3] }, tri), 'P A B C'), 'P-ABC'); assert.strictEqual(await q(Object.assign({ D: [0, 0, 3] }, tri), 'A B C D'), 'A-BCD'); assert.strictEqual(await q({ S: [1, 1, 3], A: [0, 0, 0], B: [2, 0, 0], C: [3, 1, 0], D: [1, 3, 0], E: [-1, 1, 0] }, 'A B C D E S'), 'S-ABCDE');
  assert.ok((await q(Object.assign({ E: [0, 0, 3], F: [1, 1, 4] }, rect), 'A B C D E F')).startsWith('多面体')); assert.strictEqual(await q(pyr, 'P A B C D', '几何体Ω'), '几何体Ω');
  r = await run(pts(Object.assign({}, tri, up(tri, 2, 1, one))).concat([hull('A B C A1 B1 C1'), { op: 'measure', type: 'volume', items: ['三棱柱 ABC-A₁B₁C₁'] }, { op: 'text', at: 'A', text: '{体积:A1B1C1-ABC}' }])); assert.ok(!r.err, r.err); assert.strictEqual(await page.evaluate(() => SG.TextVars.render(SG.app.S, '{体积:A1B1C1-ABC}')), '6');

  step('不认错：顶点差一个不算；两个顶点一样的不猜；报错列出现有的立体');
  r = await run(pts(Object.assign({ E: [9, 9, 9] }, pyr)).concat([hull('P A B C D'), { op: 'measure', type: 'volume', items: ['P-ABCE'] }])); assert.ok(/找不到立体 "P-ABCE"。图里现有的立体：P-ABCD$/.test(r.err), r.err); r = await run(pts(pyr).concat([{ op: 'measure', type: 'volume', items: ['P-ABCD'] }])); assert.ok(/图里还没有立体/.test(r.err), r.err);
  r = await run(pts(pyr).concat([hull('P A B C D'), hull('P A B C D'), { op: 'measure', type: 'volume', items: ['ABCD-P'] }])); assert.ok(/找不到立体/.test(r.err) && /P-ABCD、P-ABCD\(2\)/.test(r.err), JSON.stringify(r)); r = await run(pts(pyr).concat([hull('P A B C D'), { op: 'measure', type: 'volume', items: ['P'] }])); assert.ok(/"P" 不是立体。图里现有的立体：P-ABCD/.test(r.err), r.err);
  r = await run(pts(pyr).concat([hull('P A B C D'), { op: 'style', target: '四棱锥ABCD-P', color: '#ff0000' }])); assert.ok(!r.err, r.err);

  step('以前存的图名字不变，用题目的叫法也找得到');
  r = await page.evaluate(() => { const a = SG.app, d = JSON.parse(JSON.stringify(a.fileData()).replace(/"P-ABCD"/g, '"多面体PABCD"')); a.loadData(d); const o = a.S.objects.find((x) => x.type === 'solid'); return [o.name, a.C.solid('P-ABCD') === o.id]; }); assert.deepStrictEqual(r, ['多面体PABCD', true]);
  assert.deepStrictEqual(errors, []);
  console.log('names test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
