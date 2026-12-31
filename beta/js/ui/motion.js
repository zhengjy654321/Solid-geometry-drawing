/*
 * 动画：选中块像水滴一样滑过去；切换视角时平滑转过去。
 * 只管显示，不改任何数据；系统开启“减少动态效果”时全部跳过。
 */
(function (SG) {
  'use strict';
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  /** 与 CSS 的 cubic-bezier 相同 */
  function bezier(x1, y1, x2, y2) {
    const f = (a, b, t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
    return (x) => {
      if (x <= 0) return 0; if (x >= 1) return 1;
      let lo = 0, hi = 1;
      for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (f(x1, x2, m) < x) lo = m; else hi = m; }
      return f(y1, y2, (lo + hi) / 2);
    };
  }
  const lead = bezier(0.2, 0.7, 0.3, 1), trail = bezier(0.5, 0, 0.25, 1.25), soft = (t) => (1 - Math.cos(Math.PI * t)) / 2;
  const T_LEAD = 280, T_TRAIL = 550, T_ALL = 620;

  /**
   * 水滴选中块。box 内凡是符合 sel 的那个按钮，背后就是它；换了按钮，前边先冲过去，后边再跟上，中途变细，到了微微鼓一下。
   * key：box 会被整个重建时，靠它接着上一次的位置走。
   */
  const last = new Map();
  function drop(box, sel, key) {
    const el = document.createElement('i');
    el.className = 'drop';
    let cur = (key && last.get(key)) || null, to = cur, from = null, t0 = 0, raf = 0, vert = false, thin = 0, s0 = 0, sq = 0;
    const put = () => {
      if (!cur) { el.style.opacity = 0; return; }
      const [l, t, r, b] = cur, x = vert ? sq : 0, y = vert ? 0 : sq;
      el.style.opacity = 1;
      el.style.left = l + x + 'px'; el.style.top = t + y + 'px';
      el.style.width = Math.max(4, r - l - 2 * x) + 'px'; el.style.height = Math.max(4, b - t - 2 * y) + 'px';
      if (key) last.set(key, cur);
    };
    const frame = (now) => {
      const dt = now - t0, a = lead(clamp(dt / T_LEAD)), z = trail(clamp(dt / T_TRAIL)), k = clamp(dt / T_ALL);
      const i = vert ? 1 : 0, j = 1 - i, fwd = to[i] + to[i + 2] >= from[i] + from[i + 2];
      const mix = (n, e) => from[n] + (to[n] - from[n]) * e;
      cur = [];
      cur[i] = mix(i, fwd ? z : a); cur[i + 2] = mix(i + 2, fwd ? a : z);
      cur[j] = mix(j, a); cur[j + 2] = mix(j + 2, a);
      sq = k < 0.32 ? s0 + (thin - s0) * soft(k / 0.32) : k < 0.75 ? thin + (-2.5 - thin) * soft((k - 0.32) / 0.43) : -2.5 * (1 - soft((k - 0.75) / 0.25));
      if (k >= 1) { cur = to; sq = 0; raf = 0; } else raf = requestAnimationFrame(frame);
      put();
    };
    const sync = (jump) => {
      if (el.parentNode !== box) box.appendChild(el);
      const b = box.querySelector(sel);
      if (!b || !b.offsetWidth) { cancelAnimationFrame(raf); raf = 0; cur = to = null; sq = 0; put(); return; }
      const n = [b.offsetLeft, b.offsetTop, b.offsetLeft + b.offsetWidth, b.offsetTop + b.offsetHeight];
      if (to && n.every((v, i) => v === to[i])) { if (!raf) { cur = to; put(); } return; }
      const was = cur;
      to = n;
      if (jump === true || !was || calm()) { cancelAnimationFrame(raf); raf = 0; cur = to; sq = 0; put(); return; }
      from = was; s0 = sq; t0 = performance.now();
      const dx = Math.abs(n[0] - was[0]), dy = Math.abs(n[1] - was[1]);
      vert = dy > dx;
      const size = vert ? b.offsetHeight : b.offsetWidth, cross = vert ? b.offsetWidth : b.offsetHeight;
      thin = Math.min(cross * 0.3, 4 + ((vert ? dy : dx) / (size || 1)) * 2.5);
      if (!raf) raf = requestAnimationFrame(frame);
    };
    new MutationObserver(sync).observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    let w = 0, hh = 0;
    new ResizeObserver(() => { if (box.offsetWidth !== w || box.offsetHeight !== hh) { w = box.offsetWidth; hh = box.offsetHeight; sync(true); } }).observe(box);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => sync(true));
    put();
    sync();
  }

  /**
   * 点“正 / 侧 / 俯 / 转到背面 / 适应 / 放大”等按钮时，画面平滑过渡。
   * 镜头的数据在点下去时已经到位，这里只在画每一帧时临时换成中间的角度，画完立刻换回来。
   */
  function glideView(app) {
    const HOT = '[data-act^="view"], [data-act="fit"], [data-act^="zoom"], .vc-btns button, .vc-gizmo';
    const NUM = ['az', 'el', 'yaw', 'scale', 'panX', 'panY'], TIME = 420;
    const read = () => { const c = app.cam, s = { cam: c, mode: c.mode, base: c.base, target: c.target.slice() }; for (const k of NUM) s[k] = c[k]; return s; };
    const write = (s) => { const c = app.cam; for (const k of NUM) c[k] = s[k]; c.target = s.target; c.update(); };
    const turn = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;
    let before = null, tw = null;
    const draw = app.draw;
    app.draw = function () {
      if (!tw) return draw.call(app);
      const t = (performance.now() - tw.t0) / TIME, a = tw.from, b = read();
      if (t >= 1 || b.cam !== a.cam || b.mode !== a.mode || b.base !== a.base || app.figs.list.length > 1) { tw = null; return draw.call(app); }
      const e = 1 - Math.pow(1 - clamp(t), 3), m = {}, mix = (x, y) => x + (y - x) * e;
      for (const k of NUM) m[k] = mix(a[k], b[k]);
      for (const k of ['az', 'el', 'yaw']) m[k] = a[k] + turn(a[k], b[k]) * e;
      m.scale = a.scale * Math.pow(b.scale / a.scale, e);
      m.target = b.target.map((v, i) => mix(a.target[i], v));
      try { write(m); draw.call(app); } finally { write(b); }
      app.render();
    };
    const hot = (e) => e.target.closest && e.target.closest(HOT);
    for (const type of ['click', 'pointerup']) {
      window.addEventListener(type, (e) => { before = hot(e) && !calm() ? read() : null; }, true);
      window.addEventListener(type, () => {
        const a = before, b = before && read();
        before = null;
        if (!a || app.figs.list.length > 1 || a.cam !== b.cam || a.mode !== b.mode || a.base !== b.base) return;
        if (NUM.every((k) => Math.abs(a[k] - b[k]) < 1e-6) && a.target.every((v, i) => Math.abs(v - b.target[i]) < 1e-9)) return;
        tw = { from: a, t0: performance.now() };
        app.render();
      });
    }
    const stop = () => { if (tw) { tw = null; app.render(); } };
    for (const type of ['pointerdown', 'wheel', 'keydown']) window.addEventListener(type, stop, { capture: true, passive: true });
  }

  function start(app) {
    drop(document.querySelector('#side .tabs'), 'button.active');
    drop(document.getElementById('toolbar'), '.cat.active');
    for (const s of document.querySelectorAll('.ai-composer .sw, .ai-head .sw')) drop(s, 'button.on');
    // 画笔工具条每次都会重建：重新装上，从原来的位置接着滑
    const bar = document.getElementById('penbar');
    if (bar) {
      const fix = () => { const r = bar.querySelector('.pr'); if (r && !r._drop) { r._drop = true; drop(r, 'button.on:not(.dock)', 'pen'); } };
      new MutationObserver(fix).observe(bar, { childList: true });
      fix();
    }
    glideView(app);
  }
  SG.Motion = { drop, start, calm };
})(globalThis.SG = globalThis.SG || {});
