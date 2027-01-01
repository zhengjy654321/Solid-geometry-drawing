/*
 * 模型下拉选择：列出所有已添加密钥的模型（DeepSeek：Flash / Pro；MiniMax：M4；其他接口：添加密钥时填写的模型名）。
 */
(function (SG) {
  'use strict';
  const { UI } = SG;
  const { h } = UI;

  const DS = [
    ['deepseek-flash', 'Flash（快、便宜，支持看图）'],
    ['deepseek-v4-pro', 'Pro（更强，更贵）'],
  ];

  const E3 = [['low', '低'], ['high', '高'], ['max', '最高']];
  const E5 = [['low', '低'], ['medium', '中'], ['high', '高'], ['xhigh', '很高'], ['max', '最高']];
  /**
   * 各接口的模型与能力：list 可选模型；fixed 只能从中选；see 能看图的模型；always 思考始终开启；efforts 思考强度档位
   */
  const CAPS = {
    deepseek: { list: DS, see: ['deepseek-flash'], efforts: E3 },
    minimax: { list: [['MiniMax-M4', 'M4（支持看图）'], ['MiniMax-M4-Highspeed', 'M4 极速（价格 2 倍）']], fixed: true, always: true, efforts: E5 },
    // 千问平台上不带日期的 deepseek-v4-pro 是旧计价，所以用带日期的，和 DeepSeek 官网现用的是同一版
    deepseekqw: { list: [['deepseek-v4.1-flash', 'Flash（快、便宜，支持看图）'], ['deepseek-v4-pro-0813', 'Pro（更强，更贵）']], see: ['deepseek-v4.1-flash'], fixed: true, efforts: E3 },
    minimaxqw: { list: [['MiniMax/MiniMax-M4', 'M4（支持看图）']], fixed: true, always: true, efforts: E5 },
  };
  const caps = (p) => CAPS[p] || { efforts: E3 };
  /** 换成该接口有的思考强度 */
  function effortFor(p, e) {
    const l = caps(p).efforts.map(([v]) => v);
    return l.includes(e) ? e : { off: 'low', none: 'low', medium: 'high', xhigh: 'max' }[e] || 'high';
  }

  /**
   * 模型下拉：列出全部密钥能用的模型，密钥有增减时自动更新。opts: { see: 只列能看图的, onChange }
   * 返回 { el, get(), set(v), setSee(b), info() }
   */
  function select(app, value, opts) {
    opts = opts || {};
    const ai = app.settings.ai, el = h('select', { class: 'model-sel' });
    let see = !!opts.see, cur = value || '';
    const info = () => SG.Keys.pick(ai, cur, see);
    const build = () => {
      el.innerHTML = '';
      for (const o of SG.Keys.options(ai, see)) el.appendChild(h('option', { value: o.ref }, o.label));
      const f = info();
      el.value = f ? f.ref : '';
    };
    el.addEventListener('change', () => {
      cur = el.value;
      if (/-Highspeed/.test(cur)) UI.toast('极速版的价格是普通版的 2 倍（输出速度约快 2~3 倍）', '', 5000);
      if (opts.onChange) opts.onChange();
    });
    app.on('settings', () => { build(); if (opts.onList) opts.onList(); });
    build();
    return { el: h('span', { class: 'model-pick' }, el), get: () => el.value, info, set: (v) => { cur = v || ''; build(); }, setSee: (b) => { see = !!b; build(); } };
  }

  /** 思考强度下拉：返回 select 元素；setProvider(接口, 强度) 换成该接口的档位 */
  function effortSelect(provider, value, onChange, prefix) {
    const sel = h('select', { class: 'effort-sel', title: '思考强度：越高想得越久、越仔细，也更慢、更贵' });
    sel.setProvider = (p, v) => {
      sel.innerHTML = '';
      for (const [k, l] of caps(p).efforts) sel.appendChild(h('option', { value: k }, (prefix == null ? '思考强度：' : prefix) + l));
      sel.value = effortFor(p, v || 'high');
    };
    sel.setProvider(provider, value);
    if (onChange) sel.addEventListener('change', () => onChange(sel.value));
    return sel;
  }

  SG.ModelUI = { select, effortSelect, caps, effortFor };
})(globalThis.SG = globalThis.SG || {});
