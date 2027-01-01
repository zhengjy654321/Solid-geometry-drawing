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
    if (!box) return;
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
      app.gliding = true; // 平面上的字迹、文字已经按最后的位置摆好，过渡中不再调整
      try { write(m); draw.call(app); } finally { write(b); app.gliding = false; }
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
        if (app.ink) app.ink.settle();
        if (SG.TextUI) SG.TextUI.settle(app);
        tw = { from: a, t0: performance.now() };
        app.render();
      });
    }
    const stop = () => { if (tw) { tw = null; app.render(); } };
    for (const type of ['pointerdown', 'wheel', 'keydown']) window.addEventListener(type, stop, { capture: true, passive: true });
  }

  /** 顶栏放不下时逐级收紧（先去图标，再缩间距，再收起名称），最后才允许横向滑动 */
  function fitTop() {
    const bar = document.getElementById('topbar'), LV = ['t1', 't2', 't3', 't4', 't5'];
    const fit = () => {
      bar.classList.remove(...LV);
      if (document.body.classList.contains('board')) { bar.classList.add('t1', 't2'); return; } // 黑板的“菜单”里：紧凑排
      if (!bar.offsetWidth) return;
      for (const c of LV) { if (bar.scrollWidth <= bar.clientWidth) break; bar.classList.add(c); }
    };
    new ResizeObserver(fit).observe(bar);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    fit();
  }
  /** 画布底部从下往上依次是：提示、画笔工具条、快捷操作 / 摇杆。按实际高度往上排，谁也不压谁 */
  function stackBottom(app) {
    const stage = document.getElementById('stage'), $ = (id) => document.getElementById(id), GAP = 6;
    const place = () => {
      const hgt = (id) => { const e = $(id); return e && e.offsetParent !== null ? e.offsetHeight : 0; };
      const board = document.body.classList.contains('board'), st = hgt('status'), pen = hgt('penbar'), v = {};
      if (board) { v.pen = 12; v.st = pen ? 12 + pen + GAP : 8; v.qb = st ? v.st + st + GAP : pen ? 12 + pen + GAP : 12; }
      else { v.st = 8; v.pen = st ? 8 + st + GAP : 12; v.qb = pen ? v.pen + pen + GAP : v.pen; }
      for (const k in v) stage.style.setProperty('--' + k, v[k] + 'px');
      tall();
      over();
    };
    /** 视角面板最高只到画布顶上（放得下就让开右上角的工作面），再多就在里面滑 */
    const tall = () => {
      const vc = $('viewctl'), t = $('toolopts');
      if (!vc || !vc.offsetWidth) return;
      const room = stage.clientHeight - (parseFloat(getComputedStyle(vc).bottom) || 0), bar = t && t.offsetHeight ? t.offsetTop + t.offsetHeight + GAP : 8;
      vc.style.maxHeight = Math.max(120, room - (room - bar >= 340 ? bar : 8)) + 'px';
    };
    /** 右上角的"移动方向"面板：窄屏时排在画笔条和多选条下面；高度不够、会压到视角面板时挪到它左边 */
    const over = () => {
      const dp = $('dirpanel');
      if (!dp || !dp.offsetWidth) return;
      dp.style.top = dp.style.right = '';
      const box = (id) => { const e = $(id); return e && e.offsetWidth ? { l: e.offsetLeft, t: e.offsetTop, r: e.offsetLeft + e.offsetWidth, b: e.offsetTop + e.offsetHeight } : null; }, me = () => box('dirpanel'), hit = (a, b) => a && b && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0;
      const under = () => { for (const id of ['penbar', 'pickbar', 'penbar']) { const b = box(id); if (b && b.t < stage.clientHeight / 2 && hit(me(), b)) dp.style.top = b.b + GAP + 'px'; } };
      under();
      const vc = box('viewctl');
      if (hit(me(), vc) && vc.l - GAP - dp.offsetWidth > 8) { dp.style.right = stage.clientWidth - vc.l + GAP + 'px'; under(); }
    };
    SG.Motion.place = place;
    const ro = new ResizeObserver(place);
    for (const id of ['status', 'penbar', 'viewctl', 'pickbar', 'stage']) if ($(id)) ro.observe($(id));
    app.on('board', place);
    place();
  }

  function start(app) {
    fitTop();
    stackBottom(app);
    // 建议的问题只有一行：鼠标滚轮可以横着翻
    const tips = document.querySelector('.ai-tips');
    if (tips) tips.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { tips.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    drop(document.querySelector('#side .tabs'), 'button.active');
    drop(document.getElementById('toolbar'), '.cat.active');
    for (const s of document.querySelectorAll('.ai-composer .sw, .ai-head .sw')) drop(s, 'button.on');
    // 画笔工具条每次都会重建：重新装上，从原来的位置接着滑
    const bar = document.getElementById('penbar');
    if (bar) {
      // 第一排放不下时：先缩间距，再把撤销、清空、退出换成图标，不让图钉自己掉到下一行
      const tight = () => { const r = bar.querySelector('.pr'), L = ['p1', 'p2', 'p3']; bar.classList.remove(...L); if (!r || !r.offsetWidth) return; const two = () => { const b = [...r.querySelectorAll('button')]; return b.length && b[b.length - 1].offsetTop > b[0].offsetTop + 8; }; for (const c of L) { if (!two()) break; bar.classList.add(c); } };
      new ResizeObserver(tight).observe(bar.parentElement);
      const vc = document.getElementById('viewctl'); if (vc) new ResizeObserver(tight).observe(vc);
      const fix = () => { tight(); const r = bar.querySelector('.pr'); if (r && !r._drop) { r._drop = true; drop(r, 'button.on:not(.dock)', 'pen'); } };
      new MutationObserver(fix).observe(bar, { childList: true });
      fix();
    }
    glideView(app);
  }
  SG.Motion = { drop, start, calm };
})(globalThis.SG = globalThis.SG || {});
