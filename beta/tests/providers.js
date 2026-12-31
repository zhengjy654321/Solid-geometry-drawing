// 接口：MiniMax 官网、千问AI平台上的 MiniMax；各接口的 Key、模型、思考强度分开保存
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
  const field = (n) => page.locator('#modal .field', { has: page.locator('label:text-is("' + n + '")') }).first();
  const open = () => ev(() => SG.openSettings(SG.app)), pick = (v) => field('接口').locator('select').selectOption(v), save = async () => { await page.click('#modal .foot button.primary'); await wait(); };
  const opts = (l) => l.locator('option').evaluateAll((o) => o.map((x) => x.value));

  step('设置：列表里 DeepSeek 下面是两个 MiniMax；地址、模型、档位自动填好；Key 不串');
  await open(); assert.deepStrictEqual((await opts(field('接口').locator('select'))).slice(0, 3), ['deepseek', 'minimax', 'minimaxqw']);
  await pick('minimax'); assert.strictEqual(await field('接口地址').locator('input').inputValue(), 'https://api.minimax.cn/v1'); assert.strictEqual(await field('API Key').locator('input').inputValue(), '', '不带出 DeepSeek 的 Key');
  assert.deepStrictEqual(await opts(field('模型').locator('select')), ['MiniMax-M4', 'MiniMax-M4-Highspeed']); assert.ok(!(await field('非思考模型').isVisible())); assert.deepStrictEqual(await opts(field('思考强度').locator('select')), ['low', 'medium', 'high', 'xhigh', 'max']);
  await field('站点').locator('select').selectOption('https://api.minimax.io/v1'); assert.strictEqual(await field('接口地址').locator('input').inputValue(), 'https://api.minimax.io/v1'); await field('站点').locator('select').selectOption('https://api.minimax.cn/v1');
  if (shots) await page.screenshot({ path: shots + '/m1.png' });
  await field('API Key').locator('input').fill('sk-mm'); await page.click('#modal button:text-is("测试连接")'); await wait(150); let r = await last(); assert.strictEqual(r.url, 'https://api.minimax.cn/v1/chat/completions'); assert.strictEqual(r.key, 'Bearer sk-mm'); assert.ok(!('thinking' in r.body) && r.body.reasoning_effort === 'low' && r.body.max_completion_tokens === 131072);
  await field('思考强度').locator('select').selectOption('xhigh'); await save();

  step('AI 面板：没有思考开关，五档强度；发图；极速版有价格提示');
  await page.click('#side .tabs button[data-tab="ai"]'); assert.ok(!(await page.isVisible('#pane-ai .sw button:text-is("关闭思考")'))); const M = '#pane-ai .model-sel', E = '#pane-ai .effort-sel'; assert.strictEqual(await page.inputValue(E), 'xhigh'); assert.ok(!(await page.isDisabled(E))); assert.ok(!(await opts(page.locator(M))).includes('__custom'));
  await ev(() => SG.AIPrompt.execute(SG.app, [{ op: 'solid', shape: 'cube', a: 2 }])); await page.click('#pane-ai .sw button:text-is("对话")');
  const ask = async (t) => { await page.fill('#pane-ai textarea', t); await page.click('#pane-ai .ai-input .btn.primary'); await page.waitForFunction(() => document.querySelector('#pane-ai .ai-input .btn.primary').textContent === '发送'); await wait(); return last(); };
  await page.click('.ai-chk:has-text("附带板书") input'); r = await ask('看图'); assert.strictEqual(r.body.model, 'MiniMax-M4'); assert.strictEqual(r.body.reasoning_effort, 'xhigh'); const im = r.body.messages[r.body.messages.length - 1].content[1]; assert.strictEqual(im.image_url.detail, 'high'); assert.ok(im.image_url.url.startsWith('data:image/'));
  await page.selectOption(M, 'MiniMax-M4-Highspeed'); assert.ok((await page.textContent('#toast')).includes('2 倍')); if (shots) await page.screenshot({ path: shots + '/m2.png' }); r = await ask('再看'); assert.strictEqual(r.body.model, 'MiniMax-M4-Highspeed', '附带板书时极速版也能用');

  step('从题目新建、AI 笔也走 MiniMax；出错时说清楚');
  const d = await ev(() => ['rec', 'gen', 'check'].map((s) => SG.ProblemUI.stepDefaults(SG.app, s))); assert.ok(d.every((x) => x.model.startsWith('MiniMax-M4') && x.think), JSON.stringify(d));
  await ev(() => { SG.app.ink.setOn(true); SG.app.ink.set('tool', 'ai'); }); assert.deepStrictEqual(await opts(page.locator('.ai-think')), ['low', 'medium', 'high', 'xhigh', 'max']); assert.ok((await ev(() => SG.app.ink.ai.model())).startsWith('MiniMax-M4')); await ev(() => SG.app.ink.setOn(false));
  const err = (a) => ev(async (a) => { __a.push(a); const c = SG.app.settings.ai; try { await SG.AIClient.chat({ baseUrl: c.baseUrl, apiKey: 'x', provider: c.provider, model: 'm', messages: [], effort: 'max' }); return ''; } catch (e) { return e.message; } }, a);
  assert.ok((await err({ status: 401, j: { error: { message: 'login fail' } } })).includes('国际站')); assert.ok((await err({ j: { base_resp: { status_code: 1008, status_msg: '余额不足' } } })).includes('余额不足')); assert.ok((await err({ t: '', fin: 'length' })).includes('调低'));

  step('千问AI平台：地址、模型名不同，没有极速版，图片不带 detail');
  await open(); await pick('minimaxqw'); assert.strictEqual(await field('接口地址').locator('input').inputValue(), 'https://cn-beijing.maas.qianwenaiapi.com/compatible-mode/v1'); assert.deepStrictEqual(await opts(field('模型').locator('select')), ['MiniMax/MiniMax-M4']); assert.ok(!(await field('站点').isVisible())); await field('API Key').locator('input').fill('sk-qw'); await save();
  r = await ask('看图'); assert.strictEqual(r.url, 'https://cn-beijing.maas.qianwenaiapi.com/compatible-mode/v1/chat/completions'); assert.strictEqual(r.key, 'Bearer sk-qw'); assert.strictEqual(r.body.model, 'MiniMax/MiniMax-M4'); assert.strictEqual(r.body.max_completion_tokens, 131072); assert.strictEqual(r.body.reasoning_effort, 'high'); assert.deepStrictEqual(Object.keys(r.body.messages[r.body.messages.length - 1].content[1].image_url), ['url']); assert.ok(!('thinking' in r.body));

  step('换回 DeepSeek：原来的 Key、模型、开关都在；刷新后也在；激活码只给 DeepSeek');
  await open(); await pick('deepseek'); assert.strictEqual(await field('API Key').locator('input').inputValue(), 'sk-ds'); await save(); await page.click('.ai-chk:has-text("附带板书") input'); assert.ok(await page.isVisible('#pane-ai .sw button:text-is("关闭思考")')); assert.strictEqual(await page.inputValue(M), 'deepseek-v4-pro'); r = await ask('你好'); assert.strictEqual(r.url, 'https://api.deepseek.com/chat/completions'); assert.strictEqual(r.key, 'Bearer sk-ds'); assert.deepStrictEqual(r.body.thinking, { type: 'enabled' }); assert.ok(!('max_completion_tokens' in r.body)); assert.strictEqual(await ev(() => SG.ProblemUI.stepDefaults(SG.app, 'gen').effort), 'max');
  await open(); await pick('minimax'); assert.strictEqual(await field('API Key').locator('input').inputValue(), 'sk-mm'); await save(); await page.reload(); assert.strictEqual(await ev(() => SG.app.settings.ai.provider + SG.app.settings.ai.apiKey + SG.app.settings.ai.saved.minimaxqw.apiKey), 'minimaxsk-mmsk-qw');
  const act = await ev(async () => { const c = await SG.Vault.encrypt('sk-act', 'pw'); await SG.Vault.activate(SG.app, 'pw', c); const a = SG.app.settings.ai; return [a.provider, a.apiKey, a.baseUrl, a.saved.minimax.apiKey]; }); assert.deepStrictEqual(act, ['deepseek', 'sk-act', 'https://api.deepseek.com', 'sk-mm']);
  await open(); await pick('minimaxqw'); assert.strictEqual(await field('API Key').locator('input').inputValue(), 'sk-qw'); await pick('deepseek'); assert.ok(!(await field('API Key').locator('input').inputValue()) && (await field('API Key').locator('input').getAttribute('placeholder')).includes('已隐藏'));
  assert.deepStrictEqual(errors, []);
  console.log('providers test passed');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
