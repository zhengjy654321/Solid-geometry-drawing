/*
 * 参数：一个可以拖动的数（如 θ、x），其他尺寸可以写成含它的算式。
 *   对象 { type:'param', name:'θ', def:{ kind:'param', val, min, max, step, unit, label, expr } }；有 expr 的是由别的参数算出来的，不能拖
 *   其他对象的 exprs = { 'params.r1': 算式, 'x': 算式 }：每次计算前先把算式的值填进 def 里对应的位置，之后照常计算，
 *   所以没有用到参数的图形完全不受影响。
 * 算式里保存的是参数的 id（v_o12），改名后仍然有效；角度一律用度，sin(30) = 0.5。
 */
(function (SG) {
  'use strict';
  const { V } = SG;
  const err = (m) => { throw new Error(m); };
  const TRIG = { sin: 'sind', cos: 'cosd', tan: 'tand', cot: 'cotd', asin: 'asind', acos: 'acosd', atan: 'atand', arcsin: 'asind', arccos: 'acosd', arctan: 'atand' };
  const BACK = { sind: 'sin', cosd: 'cos', tand: 'tan', cotd: 'cot', asind: 'asin', acosd: 'acos', atand: 'atan' };
  const KNOWN = new Set(['pi', 'sqrt', 'cbrt', 'abs', 'exp', 'ln', 'log', 'min', 'max', 'pow', 'floor', 'sign', 'mod'].concat(Object.values(TRIG)));
  const ID = /[A-Za-zα-ωΑ-Ω_][A-Za-z0-9α-ωΑ-Ω_]*/g;
  const clean = (n) => String(n).replace(/_/g, '').trim();

  const all = (S) => S.objects.filter((o) => o.type === 'param');
  /** 按名称找参数：先在当前范围（同一个图形）里找 */
  function find(S, name, fig) {
    const n = clean(name), l = all(S).filter((o) => clean(o.name) === n), f = fig || S.scope;
    return l.find((o) => f && S.figOf(o.id) === f) || l[0] || null;
  }
  /** 把用户 / AI 写的算式转成内部写法；ids 为用到的参数 */
  function parse(S, text, fig) {
    const ids = [];
    const src = String(text).replace(/π/g, 'pi').replace(/√\s*(\d+(?:\.\d+)?|[A-Za-zα-ωΑ-Ω][A-Za-z0-9α-ωΑ-Ω_]*)/g, 'sqrt($1)').replace(/√/g, 'sqrt').replace(/°/g, '').replace(/((?:arc)?(?:sin|cos|tan)|cot|sqrt)(?=[α-ωΑ-Ω])/g, '$1 ').replace(/(\d)(?=[A-Za-zα-ωΑ-Ω])/g, '$1*').replace(/(\d)\*e([+-]?\d)/g, '$1e$2')
      .replace(ID, (t, i, s) => {
        const p = find(S, t, fig);
        if (p && !(/^\s*\(/.test(s.slice(i + t.length)) && (TRIG[t] || KNOWN.has(t)))) { if (!ids.includes(p.id)) ids.push(p.id); return 'v_' + p.id; }
        return TRIG[t] || (KNOWN.has(t) || t === 'e' || /^e\d*$/.test(t) ? t : err('算式“' + text + '”中有未知的量 ' + t));
      });
    SG.Shapes.compile(src); // 有语法错误时在这里报出
    return { src, ids };
  }
  /** 显示用：换回参数现在的名称 */
  function show(S, src) { return String(src).replace(/v_(o\d+)/g, (m, id) => (S.map.get(id) || { name: '?' }).name).replace(/\b(a?(?:sin|cos|tan)d|cotd)\b/g, (m) => BACK[m] || m); }
  const idsOf = (src) => [...String(src).matchAll(/v_(o\d+)/g)].map((m) => m[1]);
  function value(ctx, src) {
    const env = {};
    for (const id of idsOf(src)) env['v_' + id] = ctx.val(id).value;
    const v = SG.Shapes.compile(src)(env);
    if (!isFinite(v)) err('算式 ' + show(ctx.scene, src) + ' 算不出来');
    return v;
  }

  SG.registerKind('param', {
    type: 'param', deps: () => [],
    eval: (d, c) => { if (d.expr) d.val = value(c, d.expr); return { value: d.val }; },
    params: (d) => (d.expr ? [] : [{ key: 'val', label: '数值', min: d.min, max: d.max, step: d.step || undefined, unit: d.unit }]),
  });

  // ---------------------------------------------------------------- 把算式的值填进对象
  const inner = (o) => { let d = o.def; while (d.kind === 'folded') d = d.inner; return d; };
  const POS = new Set(['r', 'r1', 'h', 'a', 'b', 'c', 'len']);
  function slot(o, path) { // 找到要填的位置；定义已经变了（如解除约束）时返回 null
    const k = path.split('.');
    let x = inner(o);
    for (let i = 0; i < k.length - 1; i++) { x = x && x[k[i]]; if (x == null || typeof x !== 'object') return null; }
    return k[k.length - 1] in x ? { x, k: k[k.length - 1], key: k } : null;
  }
  function fill(S, o) {
    for (const [path, src] of Object.entries(o.exprs)) {
      const s = slot(o, path);
      if (!s) { delete o.exprs[path]; continue; }
      const v = value(S.ctx, src);
      if (v <= 1e-9 && POS.has(s.k) && ['solid', 'sphere', 'circle'].includes(o.type) || v < 0 && s.k === 'r2') err(show(S, src) + ' = ' + SG.Exact.fmtNum(v, 3) + '，尺寸必须是正数');
      s.x[s.k] = v + (S.figs.length ? S.absShift(o, { key: s.key }) : 0);
    }
  }
  const P = SG.Scene.prototype, evalObj = P.evalObj, remove = P.remove, setParam = P.setParam;
  P.evalObj = function (o) {
    if (!o.exprs || (this._memo && this._memo.has(o.id))) return evalObj.call(this, o);
    let bad = null;
    if (!this._stack.has(o.id)) { this._stack.add(o.id); try { fill(this, o); } catch (e) { bad = e.message; } this._stack.delete(o.id); }
    evalObj.call(this, o);
    if (bad) { o.v = null; o.err = bad; }
  };
  /** 直接给数值：不再用算式 */
  P.setParam = function (o, p, val) { if (o.exprs) unbind(o, pathOf(p)); return setParam.call(this, o, p, val); };
  /** 删掉参数时，用到它的地方停在当前的数值上 */
  P.remove = function (ids) {
    const r = remove.call(this, ids);
    for (const o of this.objects) {
      if (o.exprs) for (const [k, src] of Object.entries(o.exprs)) if (idsOf(src).some((id) => !this.map.has(id))) unbind(o, k);
      if (o.type === 'param' && o.def.expr && idsOf(o.def.expr).some((id) => !this.map.has(id))) delete o.def.expr;
    }
    return r;
  };
  const pathOf = (p) => (p.solid ? 'params.' : '') + p.key.join('.');
  function unbind(o, path) { if (!o.exprs) return; delete o.exprs[path]; if (!Object.keys(o.exprs).length) delete o.exprs; }
  function bind(S, o, path, src) { if (!slot(o, path)) err('这一项不能用算式'); o.exprs = Object.assign({}, o.exprs, { [path]: src }); }
  /** 把对象的某个参数设成 text：含参数名时记作算式，否则当作数值 */
  function assign(S, o, p, text) {
    const r = parse(S, text, S.figOf(o.id));
    if (!r.ids.length) { const v = SG.Shapes.compile(r.src)({}); if (!isFinite(v)) err('“' + text + '”不是有效的数'); S.setParam(o, p, v); return; }
    if (o.type === 'param') err('参数的算式请写在 expr 里');
    bind(S, o, pathOf(p), r.src);
  }

  // ---------------------------------------------------------------- 指令
  const C = SG.Commands.prototype, exec = C.exec;
  C.op_param = function (c) {
    const S = this.S, name = String(c.name || '').trim();
    if (!/^[A-Za-zα-ωΑ-Ω][A-Za-z0-9α-ωΑ-Ω_]*$/.test(name)) err('参数的名称要以字母开头，如 x、θ、r1');
    if (KNOWN.has(name) || TRIG[name] || name === 'e') err('“' + name + '”是函数或常数的名称，请换一个');
    const same = find(S, name);
    if (same && (!S.scope || S.figOf(same.id) === S.scope)) err('已经有名为 ' + name + ' 的参数，修改请用 setParam');
    const n = (x, d) => { if (x == null || x === '') return d; const v = SG.Shapes.compile(parse(S, x).src)(Object.fromEntries(all(S).map((o) => ['v_' + o.id, (o.v || {}).value]))); return isFinite(v) ? v : err('“' + x + '”不是有效的数'); };
    const def = { kind: 'param', val: 0, unit: c.unit === '°' || c.unit === '度' ? '°' : '', label: c.label || '' };
    if (c.expr != null && c.expr !== '') { def.expr = parse(S, c.expr).src; } else {
      let lo = n(c.min, null), hi = n(c.max, null);
      if (lo != null && hi != null && lo > hi) [lo, hi] = [hi, lo];
      const v = n(c.value != null ? c.value : c.val, lo != null && hi != null ? (lo + hi) / 2 : lo != null ? lo + 1 : 1);
      def.min = lo != null ? lo : Math.min(0, v); def.max = hi != null ? hi : Math.max(v * 2, v + 1);
      def.val = Math.max(def.min, Math.min(def.max, v));
      if (c.step) def.step = +c.step;
    }
    const o = S.add({ type: 'param', name, def });
    S.recompute();
    if (o.err) { const m = o.err; S.remove(o.id); err(m); }
    return o;
  };
  const FIELD = new Set(['radius', 'r', 'r1', 'r2', 'a2', 'h', 'height', 'dist', 'distance', 'len', 'length', 'angle', 'ang', 'th', 'ph', 't', 'k', 'offset', 'x', 'y', 'z']);
  const LISTS = new Set(['coord', 'origin', 'vector', 'normal', 'pos']);
  const SKIP = new Set(['param', 'curve', 'surface', 'ruled', 'measure', 'text', 'style', 'rename', 'delete', 'labels', 'setParam', 'moveTo', 'takeSection', 'markRadii']);
  /** 图形的选项（顶点位置 center / v3、梯形类型 iso……）是代号，不是算式 */
  const CHOICE = new Set(Object.values(SG.Solids.T).flatMap((t) => t.params.filter((p) => p.options).map((p) => p.key)));
  /** 指令中的数值可以写成含参数的算式。做法：先代入一个带记号的数去画，再到新对象里找这个数落在哪儿，记下算式 */
  C.exec = function (cmd) {
    const S = this.S, op = cmd.op || cmd.cmd || cmd.type;
    if (op === 'setParam' && typeof cmd.value === 'string') {
      const o = this.obj(cmd.target), key = String(cmd.key || cmd.param || 'val'), p = S.params(o).find((x) => x.key.join('.') === key || x.key[x.key.length - 1] === key || x.label === key);
      if (p && typeof S.getParam(o, p) === 'number') { assign(S, o, p, cmd.value); return { main: o.id, created: [] }; }
    }
    if (SKIP.has(op) || !op) return exec.call(this, cmd);
    const marks = [], out = Object.assign({}, cmd);
    const conv = (v, name) => {
      if (typeof v !== 'string' || !v.trim() || !isNaN(+v) || /[:：]/.test(v)) return v; // 2:1 是比例，由指令自己换算
      const r = parse(S, v);
      const val = SG.Shapes.compile(r.src)(Object.fromEntries(r.ids.map((id) => ['v_' + id, S.map.get(id).v.value])));
      if (!isFinite(val)) err('算式 ' + v + ' 算不出来');
      if (!r.ids.length) return val;
      const m = val + (marks.length + 1) * 1.37e-7 * (1 + Math.abs(val));
      marks.push({ m, src: r.src, name, text: v });
      return m;
    };
    const size = op === 'solid' ? new Set(['a', 'b', 'c']) : null;
    for (const [k, v] of Object.entries(cmd)) {
      if (FIELD.has(k) || (size && size.has(k))) out[k] = conv(v, k);
      else if (LISTS.has(k) && Array.isArray(v) && v.length === 3) out[k] = v.map((x) => conv(x, k));
      else if (k === 'params' && v && typeof v === 'object' && !Array.isArray(v)) out[k] = Object.fromEntries(Object.entries(v).map(([a, b]) => [a, CHOICE.has(a) ? b : conv(b, a)]));
    }
    if (!marks.length) return exec.call(this, out);
    const r = exec.call(this, out), hit = new Set();
    const walk = (o, x, path) => { for (const [k, v] of Object.entries(x)) { if (typeof v === 'number') { const q = marks.find((m) => m.m === v); if (q) { bind(S, o, path.concat(k).join('.'), q.src); hit.add(q); } } else if (v && typeof v === 'object') walk(o, v, path.concat(k)); } };
    for (const id of r.created) { const o = S.map.get(id); if (o) walk(o, inner(o), []); }
    const miss = marks.find((m) => !hit.has(m));
    if (miss) err('这条指令的 ' + miss.name + ' 不能写成含参数的算式（' + miss.text + '），请改用坐标或别的指令');
    S.recompute();
    return r;
  };

  // ---------------------------------------------------------------- 给 AI 的检查
  /** 拖动各个参数，核对 checks 里说的关系是否一直成立。返回 '' 或给 AI 看的说明 */
  function verify(app, checks, text, fig) {
    const S = app.S, ps = all(S).filter((o) => !o.def.expr && !o.err && (!fig || S.figOf(o.id) === fig)), used = all(S).some((o) => !fig || S.figOf(o.id) === fig);
    if (!used) return '';
    const list = Array.isArray(checks) ? checks.filter((c) => c && c.measure) : [];
    if (!list.length) return /相切|内切|外接|内接|外切|贴/.test(text || '') ? '你用了参数的算式，但没有给出 checks。请列出必须一直成立的关系（如球心到母线的距离等于半径），程序会拖动参数逐一核对。' : '';
    const one = (m) => { const d = app.C.measureDef(SG.AIPrompt.normalizeCommand(m)), deg = /^(angle|angleLines|angleLinePlane|dihedral)$/.test(m.type); return () => S.evalDef(d).value * (deg ? 180 / Math.PI : 1); };
    let msg = '';
    const old = ps.map((o) => o.def.val);
    try {
      const fs = list.map((c) => { const e = c.equals; return { c, l: one(c.measure), r: e && typeof e === 'object' ? one(e.measure || e) : ((q) => () => value(S.ctx, q.src))(parse(S, String(e), fig)) }; });
      const test = () => {
        S.recompute();
        const at = ps.map((o) => o.name + ' = ' + SG.Exact.fmtNum(o.def.val, 3)).join('，'), dead = S.objects.find((o) => o.err && (!fig || S.figOf(o.id) === fig));
        if (dead) return '当 ' + at + ' 时，' + S.displayName(dead) + ' 画不出来：' + dead.err;
        for (const { c, l, r } of fs) { const a = l(), b = r(); if (!(Math.abs(a - b) < 1e-4 * (1 + Math.abs(b)))) return '当 ' + at + ' 时，“' + (c.what || JSON.stringify(c.measure)) + '”不成立：量出来是 ' + SG.Exact.fmtNum(a, 4) + '，应当是 ' + SG.Exact.fmtNum(b, 4); }
        return '';
      };
      msg = test();
      for (const o of ps) for (const k of [0.02, 0.35, 0.68, 0.98]) { if (msg) break; ps.forEach((q, i) => { q.def.val = old[i]; }); o.def.val = o.def.min + (o.def.max - o.def.min) * k; msg = test(); }
    } catch (e) { msg = 'checks 写得不对：' + e.message; } finally { ps.forEach((o, i) => { o.def.val = old[i]; }); S.recompute(); }
    return msg && msg + '。请检查参数的算式和范围，改正后重新给出完整的内容。';
  }
  /** 能拖的参数里，还没有滑动条的 */
  const loose = (S, ctls, fig) => all(S).filter((o) => !o.def.expr && (!fig || S.figOf(o.id) === fig) && !(ctls || []).some((c) => c && c.type === 'slider' && (c.target === o.id || clean(c.target) === clean(o.name))));

  SG.Params = { all, find, parse, show, assign, unbind, pathOf, verify, loose, idsOf };
  void V;
})(globalThis.SG = globalThis.SG || {});
