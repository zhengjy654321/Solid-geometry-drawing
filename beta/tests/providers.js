// 密钥可以添加多个，它们的模型出现在所有能选模型的地方；MiniMax 官网、千问AI平台上的 MiniMax
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const shots = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(6000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'));
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('sgbeta.settings', JSON.stringify({ ai: { apiKey: 'sk-ds', modelThink: 'deepseek-v4-pro', think: true, problem: { gen: { model: 'deepseek-v4-pro', think: false, effort: 'max' } }, problemV: 2 } })); }); await page.reload();
  const ev = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms || 80), step = (s) => console.log('· ' + s);
  await ev(() => {
    window.__r = []; window.__a = [];
    window.fetch = async (u, i) => { __r.push({ url: u, key: i.headers.Authorization, body: JSON.parse(i.body) }); const a = __a.shift() || { t: '好的' }; if (a.status) return new Response(JSON.stringify(a.j), { status: a.status }); if (a.j) return new Response(JSON.stringify(a.j), { headers: { 'content-type': 'application/json' } });
      return new Response(['data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: '想一想' } }] }), 'data: ' + JSON.stringify({ choices: [{ delta: { content: a.t }, finish_reason: a.fin || 'stop' }] }), 'data: [DONE]'].join('\n\n') + '\n\n', { headers: { 'content-type': 'text/event-stream' } }); };
  });
  const last = () => ev(() => __r[__r.length - 1]);
  const F = (n) => page.locator('#modal .key-form .field', { has: page.locator('label:text-is("' + n + '")') }).first();
  const open = () => ev(() => SG.openSettings(SG.app)), save = async () => { await page.click('#modal .foot button.primary'); await wait(); };
  const opts = (l) => l.locator('option').evaluateAll((o) => o.map((x) => x.value)), all = ['deepseek-flash', 'deepseek-v4-pro', 'MiniMax-M4', 'MiniMax-M4-Highspeed'];
  const addKey = async (p, k) => { await page.click('#modal .key-add'); await F('接口').locator('select').selectOption(p); await page.fill('#modal .k-key', k); };

  step('旧版的单个 Key 自动转成密钥列表，选择都在');
  assert.deepStrictEqual(await ev(() => { const a = SG.app.settings.ai; return [a.keys.map((k) => k.provider + k.apiKey), a.apiKey, a.modelThink]; }), [['deepseeksk-ds'], undefined, 'deepseek-v4-pro']);

  step('再加一个 MiniMax 密钥：DeepSeek 的还在，两家的模型一起出现在所有能选的地方');
  await page.click('#side .tabs button[data-tab="ai"]'); const M = '#pane-ai .model-sel', E = '#pane-ai .effort-sel'; assert.deepStrictEqual(await opts(page.locator(M)), all.slice(0, 2));
  await open(); assert.ok((await page.textContent('#modal .key-item')).includes('…k-ds')); await addKey('minimax', 'sk-mm'); assert.strictEqual(await F('接口地址').locator('input').inputValue(), 'https://api.minimax.cn/v1');
  await F('站点').locator('select').selectOption('https://api.minimax.io/v1'); assert.strictEqual(await F('接口地址').locator('input').inputValue(), 'https://api.minimax.io/v1'); await F('站点').locator('select').selectOption('https://api.minimax.cn/v1');
  await page.click('#modal button:text-is("测试连接")'); await wait(150); let r = await last(); assert.strictEqual(r.url, 'https://api.minimax.cn/v1/chat/completions'); assert.strictEqual(r.key, 'Bearer sk-mm'); assert.ok(!('thinking' in r.body) && r.body.reasoning_effort === 'low' && r.body.max_completion_tokens === 131072);
  if (shots) await page.screenshot({ path: shots + '/m1.png' });
  await page.click('#modal .key-form .btn.primary'); await wait(); assert.strictEqual(await page.locator('#modal .key-item').count(), 2); if (shots) await page.screenshot({ path: shots + '/m3.png' });
  assert.deepStrictEqual(await opts(page.locator('#modal .model-sel').first()), all, '设置里'); await save(); assert.deepStrictEqual(await opts(page.locator(M)), all, 'AI 面板里');
  await ev(() => { SG.app.ink.setOn(true); SG.app.ink.set('tool', 'ai'); }); assert.deepStrictEqual(await opts(page.locator('#penbar .ai-md')), ['deepseek-flash', 'MiniMax-M4', 'MiniMax-M4-Highspeed'], 'AI 笔只列能看图的'); await page.selectOption('#penbar .ai-md', 'MiniMax-M4'); assert.deepStrictEqual(await opts(page.locator('#penbar .ai-think:not(.ai-md)')), ['low', 'medium', 'high', 'xhigh', 'max']); if (shots) await page.screenshot({ path: shots + '/m4.png' }); await ev(() => SG.app.ink.setOn(false));
  await ev(() => new SG.ProblemUI.Wizard(SG.app).step1()); const row = page.locator('.pb-model-row'); assert.deepStrictEqual(await opts(row.locator('.model-sel')), all, '从题目新建'); await row.locator('.model-sel').selectOption('MiniMax-M4'); assert.ok(await row.locator('select').nth(1).isDisabled()); assert.strictEqual(await row.locator('select').nth(1).inputValue(), '1'); assert.strictEqual((await opts(row.locator('.effort-sel'))).length, 5); await row.locator('.model-sel').selectOption('deepseek-flash'); assert.ok(!(await row.locator('select').nth(1).isDisabled())); assert.strictEqual(await row.locator('select').nth(1).inputValue(), '0', '换回后思考开关恢复'); await page.keyboard.press('Escape');

  step('选哪个模型就用哪家的地址和 Key');
  await ev(() => SG.AIPrompt.execute(SG.app, [{ op: 'solid', shape: 'cube', a: 2 }])); await page.click('#pane-ai .sw button:text-is("对话")');
  const ask = async (t) => { await page.fill('#pane-ai textarea', t); await page.click('#pane-ai .ai-input .btn.primary'); await page.waitForFunction(() => document.querySelector('#pane-ai .ai-input .btn.primary').textContent === '发送'); await wait(); return last(); };
  r = await ask('一'); assert.strictEqual(r.url, 'https://api.deepseek.com/chat/completions'); assert.strictEqual(r.key, 'Bearer sk-ds'); assert.strictEqual(r.body.model, 'deepseek-v4-pro'); assert.deepStrictEqual(r.body.thinking, { type: 'enabled' }); assert.ok(!('max_completion_tokens' in r.body));
  await page.selectOption(M, 'MiniMax-M4'); assert.ok(!(await page.isVisible('#pane-ai .sw button:text-is("关闭思考")'))); await page.evaluate(() => document.querySelector('.ai-more').classList.add('open')); await page.selectOption(E, 'xhigh'); await page.evaluate(() => document.querySelector('.ai-more').classList.add('open')); await page.click('.ai-chk:has-text("附带板书") input'); r = await ask('二'); assert.strictEqual(r.url, 'https://api.minimax.cn/v1/chat/completions'); assert.strictEqual(r.key, 'Bearer sk-mm'); assert.strictEqual(r.body.model, 'MiniMax-M4'); assert.strictEqual(r.body.reasoning_effort, 'xhigh'); const im = r.body.messages[r.body.messages.length - 1].content[1]; assert.strictEqual(im.image_url.detail, 'high'); assert.ok(im.image_url.url.startsWith('data:image/'));
  await page.selectOption(M, 'MiniMax-M4-Highspeed'); assert.ok((await page.textContent('#toast')).includes('2 倍')); r = await ask('三'); assert.strictEqual(r.body.model, 'MiniMax-M4-Highspeed');
  await page.selectOption(M, 'deepseek-v4-pro'); assert.strictEqual(await page.inputValue(M), 'MiniMax-M4-Highspeed', 'Pro 看不了图，选不上'); await page.evaluate(() => document.querySelector('.ai-more').classList.add('open')); await page.click('.ai-chk:has-text("附带板书") input'); await page.selectOption(M, 'deepseek-flash'); assert.ok(await page.isVisible('#pane-ai .sw button:text-is("关闭思考")')); assert.strictEqual(await page.inputValue(E), 'max', 'DeepSeek 没有"很高"，换成最接近的'); r = await ask('四'); assert.strictEqual(r.body.reasoning_effort, 'max');

  step('千问AI平台、同一家两个密钥、其他接口');
  await open(); await addKey('minimaxqw', 'sk-qw'); assert.ok(!(await F('站点').isVisible())); await page.click('#modal .key-form .btn.primary'); await page.click('#modal .key-add'); await page.fill('#modal .k-key', 'sk-ds2'); await F('备注名').locator('input').fill('第二个'); await page.click('#modal .key-form .btn.primary');
  await addKey('custom', 'sk-c'); await F('接口地址').locator('input').fill('https://x.test/v1'); await F('模型名').locator('input').fill('abc，def'); await save(); assert.strictEqual(await ev(() => SG.app.settings.ai.keys.length), 5, '填好没点"添加"，保存时一起存');
  const o = await opts(page.locator(M)); assert.deepStrictEqual(o, all.concat(['MiniMax/MiniMax-M4', 'deepseek-flash@k4', 'deepseek-v4-pro@k4', 'abc', 'def'])); assert.ok((await page.textContent(M)).includes('第二个'));
  await page.selectOption(M, 'MiniMax/MiniMax-M4'); r = await ask('五'); assert.strictEqual(r.url, 'https://cn-beijing.maas.qianwenaiapi.com/compatible-mode/v1/chat/completions'); assert.strictEqual(r.key, 'Bearer sk-qw'); assert.strictEqual(r.body.model, 'MiniMax/MiniMax-M4'); assert.strictEqual(r.body.max_completion_tokens, 131072);
  await page.selectOption(M, 'deepseek-flash@k4'); r = await ask('六'); assert.strictEqual(r.key, 'Bearer sk-ds2'); assert.strictEqual(r.body.model, 'deepseek-flash'); await page.selectOption(M, 'abc'); r = await ask('七'); assert.strictEqual(r.url, 'https://x.test/v1/chat/completions'); assert.strictEqual(r.key, 'Bearer sk-c');

  step('千问AI平台上的 DeepSeek：名字分得清，思考开关和强度按它的写法，Key 可以借用，Pro 看不了图');
  await open(); await page.click('#modal .key-add'); await F('接口').first().locator('select').selectOption('deepseekqw'); assert.ok((await page.getAttribute('#modal .k-key', 'placeholder')).includes('留空')); await page.click('#modal .key-form .btn.primary'); await save(); const kq = await ev(() => SG.app.settings.ai.keys.at(-1)); assert.ok(kq.provider === 'deepseekqw' && kq.apiKey === 'sk-qw');
  assert.ok((await page.textContent(M)).includes('DeepSeek(千问) Flash') && (await page.textContent(M)).includes('DeepSeek(千问) Pro') && (await page.textContent(M)).includes('DeepSeek Flash')); await page.selectOption(M, 'deepseek-v4-pro-0813'); await ev(() => { SG.app.settings.ai.think = true; SG.app.emit('settings'); }); await page.evaluate(() => document.querySelector('.ai-more').classList.add('open')); await page.selectOption(M, 'deepseek-v4-pro-0813'); await page.selectOption(E, 'low'); r = await ask('千一'); assert.strictEqual(r.url, 'https://cn-beijing.maas.qianwenaiapi.com/compatible-mode/v1/chat/completions'); assert.strictEqual(r.key, 'Bearer sk-qw'); assert.strictEqual(r.body.model, 'deepseek-v4-pro-0813'); assert.ok(r.body.enable_thinking === true && r.body.reasoning_effort === 'low' && !('thinking' in r.body) && !('max_completion_tokens' in r.body));
  await page.evaluate(() => document.querySelector('.ai-more').classList.add('open')); await page.click('#pane-ai .sw button:text-is("关闭思考")'); await page.selectOption(M, 'deepseek-v4.1-flash'); r = await ask('千二'); assert.ok(r.body.enable_thinking === false && !('reasoning_effort' in r.body) && r.body.model === 'deepseek-v4.1-flash'); assert.deepStrictEqual(await ev(() => SG.Keys.options(SG.app.settings.ai, true).filter((x) => x.provider === 'deepseekqw').map((x) => x.model)), ['deepseek-v4.1-flash']);
  assert.deepStrictEqual(await ev(() => { const a = SG.app.settings.ai, old = a.keys, pb = a.problem; a.keys = old.filter((k) => k.provider === 'deepseekqw'); a.problem = {}; const r = ['rec', 'gen'].map((s) => SG.ProblemUI.stepDefaults(SG.app, s).model); a.keys = old; a.problem = pb; return r; }), ['deepseek-v4.1-flash', 'deepseek-v4-pro-0813'], '只有它时，从题目新建的默认模型');
  await ev(() => { const a = SG.app.settings.ai; a.keys.pop(); a.modelFast = a.modelThink = 'abc'; a.think = false; SG.app.saveSettings(); SG.app.emit('settings'); });

  step('刷新后都在；修改、删除立即生效，删掉后自动换成能用的');
  await page.reload(); await page.click('#side .tabs button[data-tab="ai"]'); assert.deepStrictEqual(await opts(page.locator(M)), o); assert.strictEqual(await page.inputValue(M), 'abc');
  await open(); const it = (n) => page.locator('#modal .key-item').nth(n); await it(0).locator('button:text-is("修改")').click(); assert.strictEqual(await page.inputValue('#modal .k-key'), '', '不显示原来的 Key'); await F('备注名').locator('input').fill('主'); await page.click('#modal .key-form .btn.primary'); assert.strictEqual(await ev(() => SG.app.settings.ai.keys[0].apiKey + SG.app.settings.ai.keys[0].name), 'sk-ds主');
  for (const n of [4, 3, 2, 0]) { await it(n).locator('button:text-is("删除")').click(); await it(n).locator('button:text-is("确认删除")').click(); } await save(); assert.deepStrictEqual(await opts(page.locator(M)), ['MiniMax-M4', 'MiniMax-M4-Highspeed']); assert.ok(await ev(() => ['rec', 'gen', 'check'].every((s) => { const d = SG.ProblemUI.stepDefaults(SG.app, s); return d.model.startsWith('MiniMax-M4') && d.think; }) && SG.app.ink.ai.model().startsWith('MiniMax-M4')), '只剩 MiniMax 时各处都能用');
  await ev(() => { window.__a = []; window.fetch = async () => { const a = __a.shift(); if (a.status) return new Response(JSON.stringify(a.j), { status: a.status }); if (a.j) return new Response(JSON.stringify(a.j), { headers: { 'content-type': 'application/json' } }); return new Response('data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: 'x' }, finish_reason: a.fin }] }) + '\n\n', { headers: { 'content-type': 'text/event-stream' } }); }; });
  const err = (a) => ev(async (a) => { __a.push(a); try { await SG.Keys.chat(SG.app, 'MiniMax-M4', { messages: [] }); return ''; } catch (e) { return e.message; } }, a);
  assert.ok((await err({ status: 401, j: { error: { message: 'login fail' } } })).includes('国际站')); assert.ok((await err({ j: { base_resp: { status_code: 1008, status_msg: '余额不足' } } })).includes('余额不足')); assert.ok((await err({ fin: 'length' })).includes('调低'));
  const act = await ev(async () => { const c = await SG.Vault.encrypt('sk-act', 'pw'); await SG.Vault.activate(SG.app, 'pw', c); await SG.Vault.activate(SG.app, 'pw', c); return SG.app.settings.ai.keys.map((k) => k.provider + k.apiKey); }); assert.deepStrictEqual(act, ['minimaxsk-mm', 'deepseeksk-act'], '激活只添加 DeepSeek，不影响别的'); await open(); assert.ok(!(await page.innerHTML('#modal')).includes('sk-act'));
  assert.deepStrictEqual(errors, []);
  console.log('providers test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
