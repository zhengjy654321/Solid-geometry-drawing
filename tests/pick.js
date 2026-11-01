// 选择：下一层、长按/右键候选列表、不可选中、多选属性面板；AI 回复的 Markdown 显示
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
  const page = await b.newPage({ viewport: { width: 1300, height: 850 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  await page.evaluate(() => localStorage.clear()); await page.reload();
  await page.waitForTimeout(300);
  const rect = await page.evaluate(() => { const r = document.getElementById('cv').getBoundingClientRect(); return { x: r.left, y: r.top }; });
  const scr = async (p) => { const s = await page.evaluate((p) => SG.app.cam.project(p), p); return [s[0] + rect.x, s[1] + rect.y]; };
  const step = (s) => console.log('· ' + s);
  const ev = (fn, a) => page.evaluate(fn, a);
  const selNames = () => ev(() => SG.app.sel.map((id) => SG.app.ui.shortName(id)));

  // 大正方体里包着一个小正方体
  await ev(() => {
    SG.AIPrompt.execute(SG.app, [{ op: 'solid', shape: 'cube', a: 4 }, { op: 'solid', shape: 'cube', a: 1, origin: [1.5, 1.5, 1.5], names: ['E', 'F', 'G', 'H', 'E1', 'F1', 'G1', 'H1'] }]);
    SG.app.cam.az = 30; SG.app.cam.el = 20; SG.app.cam.update(); SG.app.fit();
  });
  await page.waitForTimeout(200);
  const P = await scr([2, 2, 2]); // 小正方体中心在屏幕上的位置

  step('单击：先选中外层的面，"下一层"依次换到里面的面');
  await page.mouse.click(P[0], P[1]);
  await page.waitForTimeout(80);
  const first = await selNames();
  assert.strictEqual(first.length, 1);
  assert.ok(first[0].includes('ABCD-A1B1C1D1'), '第一次应选中大正方体的面：' + first[0]);
  assert.ok(await page.isVisible('#pickbar button.nl'), '应出现"下一层"按钮');
  await page.click('#pickbar button.nl');
  const second = await selNames();
  assert.ok(second[0].includes('EFGH-E1F1G1H1'), '下一层应是小正方体的面：' + second[0]);
  assert.ok((await page.textContent('#pickbar .lt')).includes('EFGH-E1F1G1H1'), '应提示当前对象');

  step('多选：打开后单击加入，"下一层"只换最后一个');
  await page.click('#pickbar button.mt');
  const Q = await scr([3.8, 0.2, 3.8]);
  await page.mouse.click(Q[0], Q[1]);
  await page.waitForTimeout(80);
  assert.strictEqual((await selNames()).length, 2, '多选应加入第二个对象');
  // 属性面板：共同属性 + 逐个列出
  await page.click('#side .tabs button[data-tab="props"]');
  assert.ok(await page.isVisible('#pane-props .multi-list'), '应逐个列出对象');
  assert.strictEqual(await page.locator('#pane-props .multi-list details').count(), 2);
  await page.locator('#pane-props .multi-list summary').first().click();
  await page.waitForTimeout(100);
  assert.ok(await page.isVisible('#pane-props .multi-list details[open] .one input'), '展开后应显示该对象的属性');
  await page.locator('#pane-props .multi-list summary button').last().click();
  assert.strictEqual((await selNames()).length, 1, '✕ 只从选择中去掉');
  await page.keyboard.press('Escape');
  assert.ok(await ev(() => !SG.app.sel.length && !SG.app.ui.multi));

  step('长按：列出这里的全部对象，选中里面的面');
  await page.mouse.move(P[0], P[1]);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  assert.ok(await page.isVisible('.pickmenu'), '长按应弹出列表');
  const items = await page.locator('.pickmenu button').allTextContents();
  assert.ok(items.length >= 4, '至少应有大小正方体的前后两个面：' + items.join(' | '));
  assert.ok(items[0].includes('ABCD-A1B1C1D1') && items.some((t) => t.includes('EFGH-E1F1G1H1')));
  assert.ok(await ev(() => !SG.app.sel.length), '长按松开不应当作单击');
  await page.locator('.pickmenu button', { hasText: 'EFGH-E1F1G1H1' }).first().click();
  assert.ok((await selNames())[0].includes('EFGH-E1F1G1H1'));
  await page.keyboard.press('Escape');

  step('右键单击同样弹出列表；右键拖动仍是旋转');
  await page.mouse.click(P[0], P[1], { button: 'right' });
  assert.ok(await page.isVisible('.pickmenu'));
  await page.keyboard.press('Escape');
  assert.ok(!(await page.isVisible('.pickmenu')));

  step('新建点：先放在外层面上，"下一层"移到里面的面上');
  await page.keyboard.press('p');
  await page.mouse.click(P[0], P[1]);
  await page.waitForTimeout(80);
  const pt = await ev(() => { const o = SG.app.S.objects.filter((x) => x.type === 'point').pop(); return { id: o.id, plane: o.def.plane, n: SG.app.S.objects.length }; });
  const planeName = (id) => ev((id) => SG.app.ui.shortName(id), id);
  assert.ok((await planeName(pt.plane)).includes('ABCD-A1B1C1D1'));
  await page.click('#pickbar button.nl');
  const pt2 = await ev((id) => { const o = SG.app.S.map.get(id); return { kind: o.def.kind, plane: o.def.plane, n: SG.app.S.objects.length }; }, pt.id);
  assert.strictEqual(pt2.kind, 'onPlane');
  assert.ok((await planeName(pt2.plane)).includes('EFGH-E1F1G1H1'), '点应移到小正方体的面上');
  assert.strictEqual(pt2.n, pt.n, '不应多出新的点');
  await ev(() => SG.app.undo());
  assert.ok((await planeName(await ev((id) => SG.app.S.map.get(id).def.plane, pt.id))).includes('ABCD-A1B1C1D1'), '可以撤销');
  // 长按新建点：直接放在选中的面上
  await page.mouse.move(P[0], P[1]);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.locator('.pickmenu button', { hasText: 'EFGH-E1F1G1H1' }).first().click();
  const pt3 = await ev(() => SG.app.S.objects.filter((x) => x.type === 'point').pop().def.plane);
  assert.ok((await planeName(pt3)).includes('EFGH-E1F1G1H1'));
  await page.keyboard.press('Escape');

  step('不可选中：点击直接穿过外层，可在对象列表一键恢复');
  await ev(() => SG.app.change('t', () => SG.app.S.remove(SG.app.S.objects.filter((o) => o.type === 'point' && o.def.kind === 'onPlane').map((o) => o.id))));
  await ev(() => SG.app.ui.setTool('select'));
  await ev(() => { const S = SG.app.S; const big = S.objects.find((o) => o.type === 'solid' && S.displayName(o).startsWith('ABCD')); SG.app.change('t', () => { big.noPick = true; }); });
  await page.mouse.click(P[0], P[1]);
  await page.waitForTimeout(80);
  assert.ok((await selNames())[0].includes('EFGH-E1F1G1H1'), '应直接选中里面的面');
  await page.keyboard.press('Escape');
  await page.click('#side .tabs button[data-tab="objects"]');
  await page.click('#pane-objects button:has-text("全部恢复可选")');
  assert.ok(await ev(() => !SG.app.S.objects.some((o) => o.noPick)));
  await page.mouse.click(P[0], P[1]);
  assert.ok((await selNames())[0].includes('ABCD-A1B1C1D1'));
  await page.keyboard.press('Escape');

  step('同一平面：先选整个平行四边形，再选其中的三角形');
  await ev(() => {
    SG.app.S.clear();
    SG.AIPrompt.execute(SG.app, [
      { op: 'point', name: 'A', coord: [0, 0, 0] }, { op: 'point', name: 'B', coord: [3, 0, 0] }, { op: 'point', name: 'C', coord: [4, 2, 0] }, { op: 'point', name: 'D', coord: [1, 2, 0] },
      { op: 'polygon', points: ['A', 'B', 'C', 'D'] }, { op: 'polygon', points: ['A', 'B', 'C'] }]);
    SG.app.cam.az = 0; SG.app.cam.el = 60; SG.app.cam.update(); SG.app.fit();
  });
  await page.waitForTimeout(150);
  const T = await scr([2.4, 0.6, 0]);
  await page.mouse.click(T[0], T[1]);
  await page.waitForTimeout(80);
  assert.ok((await selNames())[0].includes('ABCD'), '先选整个：' + (await selNames())[0]);
  await page.click('#pickbar button.nl');
  assert.ok((await selNames())[0].includes('ABC') && !(await selNames())[0].includes('ABCD'), '再选三角形');
  await page.keyboard.press('Escape');

  step('多选删除：有依赖时先提示');
  await ev(() => SG.app.select([SG.app.S.get('A').id, SG.app.S.get('B').id]));
  await page.keyboard.press('Delete');
  assert.ok(await page.isVisible('#modal'), '应提示将同时删除依赖对象');
  assert.ok((await page.textContent('#modal')).includes('同时删除'));
  await page.click('#modal .foot button.primary');
  assert.ok(await ev(() => !SG.app.S.get('A') && !SG.app.S.objects.some((o) => o.type === 'polygon')));

  step('AI 回复的 Markdown 与公式');
  const html = await ev(() => SG.MD.render('## 解\n**所以** $\\frac{\\sqrt{6}}{3}$，$\\angle ABC=60^\\circ$\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<img src=x onerror=alert(1)>'));
  assert.ok(html.includes('<h2>') && html.includes('<strong>所以</strong>') && html.includes('√6/3') && html.includes('∠ABC=60°') && html.includes('<table>'), html);
  assert.ok(!html.includes('onerror') && !html.includes('<img'), '应过滤危险内容');

  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
  if (errors.length) process.exit(1);
  console.log('pick test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
