/*
 * 模型下拉选择：DeepSeek 可选 Flash / Pro；MiniMax 只有 M4；其他接口列出设置中的模型；最后一项"自定义…"可手动输入。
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
    minimaxqw: { list: [['MiniMax/MiniMax-M4', 'M4（支持看图）']], fixed: true, always: true, efforts: E5 },
  };
  const caps = (p) => CAPS[p] || { efforts: E3 };
  /** 换成该接口有的模型 */
  const modelFor = (p, m) => { const c = caps(p); return c.fixed && !c.list.some(([v]) => v === m) ? c.list[0][0] : m; };
  /** 换成该接口有的思考强度 */
  function effortFor(p, e) {
    const l = caps(p).efforts.map(([v]) => v);
    return l.includes(e) ? e : { off: 'low', none: 'low', medium: 'high', xhigh: 'max' }[e] || 'high';
  }

  /**
   * opts: { provider: () => 'deepseek'|..., known: () => [模型名], flashOnly: bool, onChange }
   * 返回 { el, get(), set(v), setFlashOnly(b) }
   */
  function select(value, opts) {
    opts = opts || {};
    const sel = h('select', { class: 'model-sel' });
    const inp = h('input', { type: 'text', class: 'model-custom', placeholder: '模型名称' });
    const el = h('span', { class: 'model-pick' }, sel, inp);
    let flashOnly = !!opts.flashOnly;
    let cur = value || '';
    const provider = () => (opts.provider ? opts.provider() : 'deepseek');
    const build = () => {
      const c = caps(provider()), flash = provider() === 'deepseek' && flashOnly;
      const list = c.list ? c.list.filter(([v]) => !flash || v === 'deepseek-flash')
        : Array.from(new Set(((opts.known && opts.known()) || []).filter(Boolean))).map((m) => [m, m]);
      cur = modelFor(provider(), cur);
      sel.innerHTML = '';
      for (const [v, l] of list) sel.appendChild(h('option', { value: v }, l));
      if (!flash && !c.fixed) sel.appendChild(h('option', { value: '__custom' }, '自定义…'));
      if (list.some(([v]) => v === cur)) { sel.value = cur; inp.style.display = 'none'; }
      else if (flash) { sel.value = 'deepseek-flash'; cur = 'deepseek-flash'; inp.style.display = 'none'; }
      else { sel.value = '__custom'; inp.value = cur; inp.style.display = ''; }
    };
    sel.addEventListener('change', () => {
      if (sel.value === '__custom') { inp.style.display = ''; inp.value = cur; inp.focus(); }
      else { inp.style.display = 'none'; cur = sel.value; }
      if (/-Highspeed$/.test(sel.value)) UI.toast('极速版的价格是普通版的 2 倍（输出速度约快 2~3 倍）', '', 5000);
      if (opts.onChange) opts.onChange();
    });
    inp.addEventListener('input', () => { cur = inp.value.trim(); if (opts.onChange) opts.onChange(); });
    build();
    return {
      el,
      get: () => (sel.value === '__custom' ? inp.value.trim() : sel.value),
      set: (v) => { cur = v || ''; build(); },
      setFlashOnly: (b) => { flashOnly = !!b; cur = flashOnly ? 'deepseek-flash' : cur; build(); },
      rebuild: build,
    };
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

  /** 设置中的已知模型 */
  function known(app) {
    const ai = app.settings.ai;
    const p = ai.problem || {};
    return [ai.modelFast, ai.modelThink, p.rec && p.rec.model, p.gen && p.gen.model, p.check && p.check.model];
  }

  SG.ModelUI = { select, known, effortSelect, caps, modelFor, effortFor, DS };
})(globalThis.SG = globalThis.SG || {});
