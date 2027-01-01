/*
 * 密钥：可以添加多个（不同接口，或同一接口的几个）。每个密钥带来它那个接口的模型，
 * 所有能选模型的地方都从这里取列表。
 *   ai.keys = [{ id: 'k1', provider, name, apiKey, baseUrl, models: [另外手填的模型名], keyExpire, act: 激活密码得到的 }]
 * 选中的模型记作"模型名"；同一接口有几个密钥时，第二个起记作"模型名@密钥id"。
 */
(function (SG) {
  'use strict';
  const SHORT = { deepseek: 'DeepSeek', minimax: 'MiniMax', minimaxqw: 'MiniMax(千问)', deepseekqw: 'DeepSeek(千问)', openai: 'OpenAI' };
  const caps = (p) => SG.ModelUI.caps(p);

  /** 千问AI平台的 Key 各家模型通用：没填时借用已经添加的那个 */
  const QW = ['deepseekqw', 'minimaxqw'];
  const sibling = (ai, p) => (QW.includes(p) && ai.keys.find((k) => QW.includes(k.provider) && k.provider !== p && k.apiKey)) || null;

  function add(ai, k) {
    const n = Math.max(0, ...ai.keys.map((x) => +x.id.slice(1) || 0)) + 1;
    const e = Object.assign({ name: '', models: [] }, k, { id: 'k' + n });
    ai.keys.push(e);
    return e;
  }
  /** 旧版只有一个 Key（或每个接口一个）：转成列表。过期的激活 Key 去掉 */
  function list(ai) {
    if (!Array.isArray(ai.keys)) ai.keys = [];
    const take = (provider, s) => {
      if (!s || !s.apiKey || ai.keys.some((k) => k.provider === provider && k.apiKey === s.apiKey)) return;
      const known = (caps(provider).list || []).map(([v]) => v), used = [s.modelFast, s.modelThink].concat(Object.values(s.problem || {}).map((x) => x && x.model));
      add(ai, { provider, apiKey: s.apiKey, baseUrl: s.baseUrl || (SG.PROVIDERS[provider] || {}).baseUrl || '', keyExpire: s.keyExpire || 0, act: !!s.keyExpire, models: caps(provider).fixed ? [] : [...new Set(used.filter((m) => m && !(provider === 'deepseek' && (known.includes(m) || /^MiniMax/.test(m)))))] });
    };
    if (ai.apiKey) take(ai.provider || 'deepseek', ai);
    for (const [p, s] of Object.entries(ai.saved || {})) take(p, s);
    for (const k of ['apiKey', 'keyExpire', 'baseUrl', 'provider', 'saved']) delete ai[k];
    if (ai.keys.some((k) => k.keyExpire && Date.now() > k.keyExpire)) ai.keys = ai.keys.filter((k) => !(k.keyExpire && Date.now() > k.keyExpire));
    return ai.keys;
  }
  const has = (ai) => list(ai).length > 0;
  const modelsOf = (k) => (caps(k.provider).list || []).concat((k.models || []).map((m) => [m, m]));

  /** 全部可选模型：[{ ref, label, key, model, provider, see }] */
  function options(ai, see) {
    const ks = list(ai), all = ks.length ? ks : [{ id: '', provider: 'deepseek', apiKey: '', baseUrl: SG.PROVIDERS.deepseek.baseUrl }];
    const many = all.length > 1, first = new Set(), out = [];
    for (const k of all) {
      const nm = k.provider === 'custom' ? k.name || '其他' : (SHORT[k.provider] || k.provider);
      const twin = all.filter((x) => x.provider === k.provider).length > 1 && k.provider !== 'custom';
      for (const [m, l] of modelsOf(k)) {
        const c = caps(k.provider), s = !c.see || c.see.includes(m);
        const ref = first.has(m) ? m + '@' + k.id : m;
        first.add(m);
        if (see && !s) continue;
        out.push({ ref, label: (k.provider === 'custom' && !many && !k.name ? '' : nm + ' ') + l + (twin ? '［' + title(k) + '］' : ''), key: k, model: m, provider: k.provider, see: s });
      }
    }
    return out;
  }
  function find(ai, ref) {
    const [, m, id] = /^(.*?)(?:@(k\d+))?$/.exec(ref || ''), o = options(ai).filter((x) => x.model === m);
    return (id ? o.find((x) => x.key.id === id) : o.find((x) => x.ref === m)) || null;
  }
  /** 选中的模型还在就用它（see：还得能看图），否则换成第一个能用的 */
  function pick(ai, ref, see) {
    const f = find(ai, ref);
    return f && (!see || f.see) ? f : options(ai, see)[0] || options(ai)[0] || f;
  }
  /** 给密钥起个称呼 */
  function title(k) { return k.name || (k.act ? '激活密码' : '…' + String(k.apiKey).slice(-4)); }
  /** 用选中的模型发送；地址和密钥跟着模型走 */
  function chat(app, ref, opts) {
    const f = pick(app.settings.ai, ref);
    if (!f || (!f.key.apiKey && f.provider !== 'custom')) return Promise.reject(new Error('请先在"设置"中添加密钥'));
    return SG.AIClient.chat(Object.assign({}, opts, { baseUrl: f.key.baseUrl, apiKey: f.key.apiKey, provider: f.provider, model: f.model }));
  }
  SG.Keys = { list, add, sibling, has, options, find, pick, title, chat };
})(globalThis.SG = globalThis.SG || {});
