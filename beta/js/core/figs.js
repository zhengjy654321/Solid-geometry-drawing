/*
 * 多个图形并排（例如同一页上的第一题、第二题）。
 *
 * S.figs = [{ id, c 中心（自身坐标）, T 当前平移 }]，为空表示只有一个图形，一切照旧。
 * 带绝对坐标的"根"对象（自由点、模板立体……）记有 fig；其余对象随依赖关系归属。
 * 同一时间只有一个"当前图形"：它用主相机 app.cam 和 app.work；其他图形停在各自的视角 f.view（以及 f.work），
 * 由 camOf 给出它们的相机。切换当前图形时互换，画面不变。
 * 图形绕自己的中心（或 f.pivot 指定的点）原地转、在屏幕上的位置不变：主相机方向一变就重新计算各图形的平移 T。
 * f.pin 表示锁定（不能点选、旋转）。
 * S.figView 记录平移是按哪个视角算出来的，因此撤销、打开文件后也能还原。
 * 不同图形中的点可以同名；S.scope 指定时，按名称查找只在该图形内进行。
 */
(function (SG) {
  'use strict';
  const { V, G } = SG;

  /** 把 def 中的绝对坐标平移 d；没有绝对坐标返回 false */
  function moveDef(def, d) {
    switch (def.kind) {
      case 'free': def.x += d[0]; def.y += d[1]; def.z += d[2]; return true;
      case 'tpl': if (!def.frame) def.frame = SG.Solids.frameDefault(); def.frame.o = V.add(def.frame.o, d); return true;
      case 'planeAxis': def.t = V.add(def.t || [0, 0, 0], d); return true;
      case 'flat': def.pos = V.add(def.pos, d); return true;
      case 'text': if (def.page) return true; if (def.at || def.line || def.on) return false; def.pos = V.add(def.pos || [0, 0, 0], d); return true;
      case 'curveF': case 'surfF': if (def.origin) return false; def.o = V.add(def.o || [0, 0, 0], d); return true;
      case 'folded': return moveDef(def.inner, d);
      default: return false;
    }
  }
  const isRoot = (def) => def.kind === 'folded' ? isRoot(def.inner) : def.kind === 'free' || def.kind === 'tpl' || def.kind === 'planeAxis' || def.kind === 'flat' || def.kind === 'param' || ((def.kind === 'curveF' || def.kind === 'surfF') && !def.origin) || (def.kind === 'text' && !def.at && !def.line && !def.on && !def.page);

  const P = SG.Scene.prototype;
  /** 对象属于哪个图形（没有分图形时为 null） */
  P.figOf = function (id) {
    if (!this.figs.length || id == null) return null;
    const memo = this._figMemo || (this._figMemo = new Map());
    if (memo.has(id)) return memo.get(id);
    memo.set(id, null);
    const o = this.map.get(id);
    if (!o) return null;
    let f = isRoot(o.def) ? o.fig || null : null;
    if (!f) for (const d of this.deps(o).concat(o.parent || [])) if ((f = this.figOf(d))) break;
    memo.set(id, f);
    return f;
  };
  P.fig = function (id) { return this.figs.find((f) => f.id === id) || null; };
  /** 对象所在图形的平移量（显示坐标时减去它，得到图形自身的坐标） */
  P.shiftOf = function (o) { const f = this.figs.length && this.fig(this.figOf(o.id)); return f ? f.T : null; };
  P.localPt = function (o) { const T = this.shiftOf(o); return T ? V.sub(o.v, T).map((x) => Math.round(x * 1e9) / 1e9) : o.v; };
  /** 在某个图形的范围内按名称查找 */
  P.withScope = function (fig, fn) { const s = this.scope; this.scope = fig || null; try { return fn(); } finally { this.scope = s; } };

  /** 图形是否已锁定 */
  P.isPinned = function (id) { if (!this.figs.length) return false; const f = this.fig(this.figOf(id)); return !!(f && f.pin); };

  class Figs {
    constructor(app) { this.app = app; this._a = null; }
    get S() { return this.app.S; }
    get list() { return this.app.S.figs; }
    get multi() { return this.list.length > 0; }
    get active() { return this._a; }
    set active(id) { this.setCur(id); }
    /** 当前图形 */
    cur() { return this.S.fig(this._a) || this.list.filter((f) => !f.pin).pop() || this.list[this.list.length - 1] || null; }
    /** 操作了某个对象：它的图形成为当前图形（选中截面图不算，之后作的图仍归原图） */
    touch(id) { const o = id && this.S.map.get(id), f = o && o.type !== 'flat' && this.S.figOf(id); if (f) this.setCur(f); }
    /** 当前图形的平移（工作面、网格、坐标轴以它为原点） */
    T() { const f = this.cur(); return f ? f.T : [0, 0, 0]; }
    /** 可以操作的图形：当前图形锁定时换成别的没锁定的；都锁定时为 null */
    free() { const c = this.cur(); return c && !c.pin ? c : this.list.filter((f) => !f.pin).pop() || null; }
    /** 可以旋转的图形：取出的截面图是平面的，不能转 */
    spinner() { const ok = (f) => f && !f.pin && !f.flat, c = this.cur(); return ok(c) ? c : this.list.filter(ok).pop() || null; }
    /** 截面图是从哪个图形取出来的；fid 不是截面图时就是它自己 */
    source(fid) {
      const S = this.S, f = S.fig(fid);
      if (!f || !f.flat) return f;
      const o = this.objects(fid).find((x) => x.type === 'flat'), r = o && (Array.isArray(o.def.ref) ? o.def.ref[0] : o.def.ref);
      return S.fig(S.figOf(r)) || this.list.filter((x) => !x.flat).pop() || null;
    }
    /** 编号（图1、图2……），以及需要区分时放在文字前面的"图1 · " */
    no(id) { return '图' + (this.list.findIndex((f) => f.id === id) + 1); }
    tag() { const c = this.cur(); return c && this.list.length > 1 ? this.no(c.id) + ' · ' : ''; }

    // ---------------------------------------------------------- 当前图形与各自的视角
    /** 把主相机的视角、工作面记到当前图形上（存盘、切换之前） */
    stash() { const c = this.cur(); if (c && !c.flat) this._pose = this.app.cam.pose(); if (c) { c.view = this.app.cam.pose(); c.work = this.app.work; } this.S.figCur = c ? c.id : null; }
    /** 主相机换成当前图形的视角和工作面 */
    take() {
      const c = this.cur(), app = this.app;
      if (!c) return;
      this._a = c.id;
      this._top = !!c.flat;
      if (c.view) app.cam.setPose(c.view);
      app.work = c.work || { kind: 'xy', h: 0 };
      this.settle();
      app.emit('work'); app.emit('viewmode'); app.emit('viewbase');
    }
    /** 换一个图形作为当前图形，画面不变 */
    setCur(id) {
      const f = this.S.fig(id);
      if (!f) return;
      if (this.cur() === f) { this._a = id; return; }
      this.settle();
      this.stash();
      this._a = id;
      this.take();
      this.app.render();
    }
    /**
     * 对象（或图形）所用的相机：当前图形用主相机，其余停在自己的视角，只跟着页面平移、缩放。
     */
    camOf(id) {
      const cam = this.app.cam;
      if (!this.list.length) return cam;
      const f = this.S.fig(id) || this.S.fig(this.S.figOf(id));
      if (!f || !f.view || f === this.cur()) return cam;
      const k = SG.Camera.of(f.view), C = V.add(f.c, f.T), s = cam.project(C), r = {};
      for (const n of ['mode', 'az', 'el', 'yaw', 'base', 'a1', 'a2', 'F', 'M']) r[n] = { value: k[n] };
      return Object.create(cam, Object.assign(r, { target: { value: C }, panX: { value: s[0] - cam.w / 2 }, panY: { value: s[1] - cam.h / 2 } }));
    }
    /** 当前图形可以转吗？锁定时换成别的；全都锁定时提示 */
    turnable() {
      const c = this.cur();
      if (!c || !(c.pin || c.flat)) return true;
      const f = this.spinner();
      if (f) { this.setCur(f.id); return true; }
      if (Date.now() - (this._warn || 0) > 2500) { this._warn = Date.now(); SG.UI.toast(c.flat ? '截面图是平面的，不能旋转' : '图形已锁定，不能旋转。点图形左上角的 🔒 可以解锁'); }
      return false;
    }
    /** "全部一起转"时，除当前图形外还要一起转的 */
    others() { return this.app.view.turnAll ? this.list.filter((f) => !f.pin && !f.flat && f !== this.cur() && f.view) : []; }
    /** 手指（光标）按在哪个图形上或附近；离得都远时为 null。锁定的跳过 */
    pick(x, y, far) {
      if (!this.list.length) return null;
      const id = this.app.ui && this.app.ui.hitAny(x, y), f = id && this.S.fig(this.S.figOf(id));
      if (f && !f.pin) return f.id;
      const r = this.near([x, y, x, y], true);
      return r && r.d <= (far || 120) ? r.id : null;
    }
    /** 按在 (x, y) 处开始旋转：换到那里的图形 */
    focus(x, y) { const id = this.pick(x, y); if (id) this.setCur(id); }
    /** 离所有图形都很远（画点时自成一个新图形）。只有已经画出立体、面之后才这样判断 */
    farAway(x, y) {
      const S = this.S;
      if (!S.objects.length) return false;
      const ids = this.list.length ? this.list.map((f) => f.id) : [null];
      let far = false;
      for (const id of ids) {
        const b = this.box(id);
        if (!b) continue;
        const d = Math.hypot(Math.max(0, b[0] - x, x - b[2]), Math.max(0, b[1] - y, y - b[3]));
        if (d < Math.max(200, b[2] - b[0], b[3] - b[1])) return false;
        if (this.solid(id)) far = true;
      }
      return far;
    }
    /** 图形里有没有立体、面、球（而不只是几个点、几条线） */
    solid(id) { return (id ? this.objects(id) : this.S.objects).some((o) => ['solid', 'polygon', 'sphere', 'surface', 'circle'].includes(o.type)); }
    /** 新登记一个空图形并设为当前图形，坐标原点、视角与原来的当前图形相同 */
    spawn() {
      this.ensure();
      this.settle();
      const c = this.cur(), f = { id: this.newId(), c: [0, 0, 0], T: c ? c.T.slice() : [0, 0, 0], view: this.app.cam.pose() };
      this.S.figs.push(f);
      this.setCur(f.id);
      return f;
    }
    /** 把平面 ref 上的图形取出来，成为一张平面图（不能旋转）。在可撤销的步骤里调用，之后用 placeFlat 摆放 */
    addFlat(ref, name) {
      const S = this.S, cam = this.app.cam;
      this.ensure();
      this.settle();
      S.recompute();
      const pl = S.ctx.plane(ref), c = this.camOf(Array.isArray(ref) ? ref[0] : ref);
      const steep = Math.abs(pl.n[2]) < 0.985; // 不是水平面：图中朝上的方向取原图的竖直方向，否则取最接近屏幕上方的坐标轴（图才是正的）
      const f = { id: this.newId(), c: [0, 0, 0], T: [0, 0, 0], flat: true, view: { mode: 'ortho', az: -90, el: 90, yaw: 0, base: null } };
      const def = { kind: 'flat', ref, up: steep ? [0, 0, 1] : [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]].sort((p, q) => V.dot(q, c.a2) - V.dot(p, c.a2))[0], sgn: V.dot(pl.n, c.F) < 0 ? -1 : 1, pos: [0, 0, 0] };
      def.data = SG.Flat.compute(S, def);
      const o = S.add({ type: 'flat', name: name && !S.nameUsed(name) ? name : S.freshName('截面图1'), def });
      o.fig = f.id;
      S.figs.push(f);
      S._figMemo = null;
      S.recompute();
      const w = cam.target; // 先放在视野中心的深度上，随后再找空位
      this.shift(f, w);
      S.recompute();
      this.recenter();
      return o;
    }
    placeFlat(o) { const f = this.S.fig(o.fig); if (f) { this.app.ink.ai.placeBeside(f, new Set()); this.flash(f.id); } }
    /** 取出截面（一个可撤销的步骤） */
    takeFlat(ref) {
      let o = null;
      const ok = this.app.change('取出截面', () => { o = this.addFlat(ref); return o.id; });
      if (!ok) return null;
      this.placeFlat(o);
      this.app.select(o.id);
      this.app.fresh = o.id;
      this.app.autosave();
      return o.id;
    }
    /** 锁定 / 解锁 */
    setPin(ids, on) {
      this.app.change(on ? '锁定' : '解锁', () => { for (const f of this.list) if (ids.includes(f.id)) { if (on) f.pin = true; else delete f.pin; } });
      if (on) {
        this.app.select(this.app.sel.filter((id) => !this.S.isPinned(id)));
        const f = this.free();
        if (f) this.setCur(f.id);
      } else this.setCur(ids[ids.length - 1]);
    }
    /** 设置旋转中心：pid 为图中的一个点；null 恢复为图形正中 */
    setPivot(pid) {
      this.app.change('旋转中心', () => {
        this.ensure();
        const f = this.S.fig(pid ? this.S.figOf(pid) : (this.cur() || {}).id);
        if (!f) return;
        if (pid) f.pivot = pid; else delete f.pivot;
        this.setCur(f.id);
        this.recenter();
      });
    }
    pivotOf(f) { const o = f && f.pivot && this.S.map.get(f.pivot); return o && o.v && !o.err && this.S.figOf(o.id) === f.id ? o : null; }
    /** 在画布上用淡框闪一下 */
    flash(ids) { this._fl = { ids: [].concat(ids || (this.cur() || {}).id || []), t: Date.now() }; this.app.render(); }
    drawFrames(ctx) {
      if (this.list.length < 2 || this.app.view.figBox === false) return;
      const k = this._fl ? (Date.now() - this._fl.t) / 1000 : 1, S = this.S;
      const on = new Map();
      for (const id of this.app.sel) { const f = S.figOf(id); if (f) on.set(f, 0.6); }
      if (k < 1) { for (const id of this._fl.ids) on.set(id, Math.max(on.get(id) || 0, k < 0.5 ? 0.9 : 1.8 * (1 - k))); this.app.render(); } else this._fl = null;
      for (const [id, a] of on) {
        const b = S.fig(id) && this.box(id);
        if (!b) continue;
        ctx.save();
        ctx.globalAlpha = a; ctx.strokeStyle = ctx.fillStyle = '#4d94e0'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.roundRect(b[0] - 16, b[1] - 16, b[2] - b[0] + 32, b[3] - b[1] + 32, 8); ctx.stroke();
        ctx.font = '12px sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
        ctx.fillText(this.no(id), b[2] + 14, b[1] - 19);
        ctx.restore();
      }
    }
    /** 圈中的图形：一半以上的顶点在圈内 */
    inside(poly) {
      if (this.S.objects.length) this.ensure();
      return this.list.filter((f) => {
        const cam = this.camOf(f.id);
        let n = 0, k = 0;
        this.app.eachExtent(this.objects(f.id), (p) => { n++; if (G.pointInPoly2(cam.project(p), poly)) k++; });
        return n && k > n / 2;
      }).map((f) => f.id);
    }
    /** 该屏幕位置上的图形 */
    at(x, y) {
      if (this.S.objects.length) this.ensure();
      const f = this.list.find((g) => { const b = this.box(g.id); return b && x > b[0] - 6 && x < b[2] + 6 && y > b[1] - 6 && y < b[3] + 6; });
      return f && f.id;
    }
    name(fid) { return this.nameOf(this.objects(fid)); }
    /** 用最有代表性的对象给图形起个称呼 */
    nameOf(o) { o = o.filter((x) => !x.hidden); const s = ['solid', 'surface', 'sphere', 'polygon', 'curve', 'circle'].map((t) => o.find((x) => x.type === t)).find(Boolean); return s ? this.S.displayName(s) : '图形'; }
    /** 把现有内容登记为第一个图形 */
    ensure() {
      const S = this.S;
      if (S.figs.length) return;
      S.figs = [{ id: 'f1', c: this.center(S.objects) || [0, 0, 0], T: [0, 0, 0], view: this.app.cam.pose(), work: this.app.work }];
      this._a = 'f1';
      for (const o of S.objects) if (isRoot(o.def)) o.fig = 'f1';
      S.figView = this.view();
      S._figMemo = null;
    }

    shift(f, d) {
      if (V.len(d) < 1e-13) return;
      const S = this.S;
      for (const o of S.objects) {
        if (o.fig === f.id && isRoot(o.def)) moveDef(o.def, d);
        else if (o.type === 'trace' && o.data && S.figOf(o.id) === f.id) o.data = o.data.map((p) => V.add(p, d));
      }
      f.T = V.add(f.T, d);
    }
    view() { const c = this.app.cam; return { a1: c.a1.slice(), a2: c.a2.slice(), t: c.target.slice() }; }
    /** 中心移到画面坐标 (X, Y)（相对视野中心 t，单位长度） */
    put(f, X, Y, t) {
      const cam = this.app.cam, q = G.solve3([cam.a1, cam.a2, cam.F], [X, Y, 0]);
      this.shift(f, V.sub(V.add(t || cam.target, q), V.add(f.c, f.T)));
    }
    /** 视角方向变了：让每个图形的中心回到原来的屏幕位置 */
    settle() {
      const S = this.S, cam = this.app.cam, v = S.figView;
      if (!S.figs.length) return;
      if (v && Math.max(V.dist(v.a1, cam.a1), V.dist(v.a2, cam.a2)) > 1e-12) {
        for (const f of S.figs) { const q = V.sub(V.add(f.c, f.T), v.t); this.put(f, V.dot(v.a1, q), V.dot(v.a2, q), v.t); }
        S.recompute();
      }
      S.figView = this.view();
    }
    objects(fid) { return this.S.objects.filter((o) => this.S.figOf(o.id) === fid); }
    /** 图形在屏幕上的范围 */
    box(fid) {
      const b = [Infinity, Infinity, -Infinity, -Infinity], cam = fid ? this.camOf(fid) : this.app.cam;
      const add = (p, r) => { const s = cam.project(p); r = (r || 0) * cam.scale; b[0] = Math.min(b[0], s[0] - r); b[1] = Math.min(b[1], s[1] - r); b[2] = Math.max(b[2], s[0] + r); b[3] = Math.max(b[3], s[1] + r); };
      this.app.eachExtent(fid ? this.objects(fid) : this.S.objects, add);
      return isFinite(b[0]) ? b : null;
    }
    center(objs) {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      this.app.eachExtent(objs, (p, r) => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i] - (r || 0)); hi[i] = Math.max(hi[i], p[i] + (r || 0)); } });
      return isFinite(lo[0]) ? V.mid(lo, hi) : null;
    }
    /** 离屏幕范围 b 最近的图形 */
    near(b, freeOnly) {
      let best = null, bd = Infinity;
      for (const f of this.list) {
        const x = !(freeOnly && f.pin) && this.box(f.id);
        if (!x) continue;
        const g = Math.hypot(Math.max(0, x[0] - b[2], b[0] - x[2]), Math.max(0, x[1] - b[3], b[1] - x[3]));
        const d = g + 1e-3 * Math.hypot((x[0] + x[2] - b[0] - b[2]) / 2, (x[1] + x[3] - b[1] - b[3]) / 2);
        if (d < bd) { bd = d; best = { id: f.id, d: g }; }
      }
      return best;
    }
    nearest(b, freeOnly) { const r = this.near(b, freeOnly); return r && r.id; }
    /** 新建的根对象归入当前图形（坐标就是按它的视角、工作面算出来的）；去掉已经空了的图形；中心跟着内容更新 */
    tidy() {
      const S = this.S;
      const q = this.app.C.flats || []; // AI 指令里要求取出的截面
      if (q.length) {
        this.app.C.flats = [];
        for (const x of q) { try { const o = this.addFlat(x.ref, x.name); if (x.radii) o.def.radii = true; this.placeFlat(o); } catch (e) { SG.UI.toast('截面没有取出来：' + e.message, 'err'); } }
      }
      if (!S.figs.length) {
        if (this._top) { this._top = false; this.app.cam.setPose(this._pose || { mode: 'ortho', az: 32, el: 18, yaw: 0, base: null }); this.app.emit('viewmode'); this.app.emit('viewbase'); } // 画布清空前正看着截面图：视角换回来
        return;
      }
      S._figMemo = null;
      for (const o of S.objects) {
        if (!isRoot(o.def) || (o.fig && S.fig(o.fig))) continue;
        let c = this.cur();
        if (c && c.flat && o.type !== 'point' && o.type !== 'mark') { c = this.source(c.id); if (c && c.id !== this._a) this.setCur(c.id); } // 截面图里只放点、线、文字
        o.fig = (c && !c.pin ? c : this.spawn()).id; // 当前图形锁定了：新画的东西自成一个图形
        S._figMemo = null;
      }
      // 用线、面把两个图形连了起来：合成一个，否则一转就会错位
      const join = () => {
        for (const o of S.objects) {
          if (o.type === 'measure' || isRoot(o.def)) continue;
          const fs = [...new Set(S.deps(o).map((d) => S.figOf(d)).filter(Boolean))];
          if (fs.length < 2 || fs.some((f) => S.fig(f).pin || S.fig(f).flat)) continue;
          const c = (this.cur() || {}).id, big = fs.filter((f) => this.solid(f));
          this.merge(fs, big.includes(c) || !big.length ? c : big[0]);
          if (big.length > 1) SG.UI.toast('两个图形连在一起，已合成一个；点“撤销”可以分开', '', 3500);
          return true;
        }
        return false;
      };
      while (S.figs.length > 1 && join());
      const used = new Set(S.objects.filter((o) => o.type !== 'param').map((o) => S.figOf(o.id)));
      if (used.size && S.figs.some((f) => !used.has(f.id))) {
        S.figs = S.figs.filter((f) => used.has(f.id));
        for (const o of S.objects) if (o.type === 'param' && !S.fig(o.fig)) o.fig = (this.cur() || S.figs[0]).id; // 参数不算图形，图形没了就挪给当前的
        S._figMemo = null;
      }
      for (const f of S.figs) if (f.pivot && !S.map.has(f.pivot)) delete f.pivot;
      if (S.figs.length && !S.fig(this._a)) this.take();
      this.recenter();
    }
    /** 撤销 / 重做之后：各图形的视角不倒退（和缩放、平移一样，不算改动），刚恢复出来的图形用当时的视角 */
    keepViews() {
      this.stash();
      const live = new Map(this.list.map((f) => [f.id, f])), a = this._a;
      return () => {
        const S = this.S;
        for (const f of S.figs) { const l = live.get(f.id); if (l) { f.view = l.view; f.work = l.work; } }
        if (S.figs.length) { this._a = S.fig(a) ? a : S.figCur; this.take(); }
        else if (live.has('f1')) { // 只剩一个图形，回到不分图形的状态
          const f = live.get('f1');
          this._top = false;
          this.app.cam.setPose(f.view); this.app.work = f.work || { kind: 'xy', h: 0 };
          this.app.emit('work'); this.app.emit('viewmode'); this.app.emit('viewbase');
        }
      };
    }
    /** 打开文件之后：补上旧文件没有的视角。返回是不是旧文件 */
    adopt() {
      const S = this.S, app = this.app, w = app.work, pose = app.cam.pose();
      let old = false;
      for (const f of S.figs) {
        if (!f.view) { old = true; f.view = f.pin && f.pin.a1 ? SG.Camera.poseOf(f.pin) : pose; }
        if (f.pin) f.pin = true;
      }
      const r = w && w.kind === 'ref' && S.fig(S.figOf(Array.isArray(w.ref) ? w.ref[0] : w.ref));
      this._a = S.fig(S.figCur) ? S.figCur : r && !r.pin ? r.id : null;
      const c = this.cur();
      if (c) { c.work = w; this.take(); }
      return old;
    }
    /**
     * 在当前图形自身的坐标里执行 fn（平移归零，其他图形挪到远处，按名称只找这个图形）。
     * fn 抛出错误时不复原，由调用者用快照恢复。
     */
    local(fn, fid) {
      const S = this.S, f = S.fig(fid) || this.source((this.cur() || {}).id);
      if (!f) return fn();
      this.settle();
      const back = S.figs.map((g) => [g, g.T.slice()]);
      let i = 0;
      for (const g of S.figs) this.shift(g, V.sub(g === f ? [0, 0, 0] : [1000 * ++i, 0, 0], g.T));
      S.recompute();
      const r = S.withScope(f.id, () => { const x = fn(f); S._figMemo = null; for (const o of S.objects) if (isRoot(o.def) && !o.fig) o.fig = f.id; return x; });
      for (const [g, T] of back) this.shift(g, V.sub(T, g.T));
      S.recompute();
      return r;
    }
    /**
     * 在原有图形之外新画一个独立的图形（名称可与原图重复）。run 在空场景中执行作图指令。
     * 画好后由调用者用 placeNew 放到合适位置；run 抛出错误时由调用者用快照恢复。
     */
    build(run, unique) {
      const S = this.S;
      this.settle();
      this.ensure();
      if (unique) S.reserved = new Set(S.objects.map((o) => o.name).filter(Boolean).map((n) => String(n).replace(/_/g, '')));
      const old = S.objects, figs = S.figs, view = S.figView;
      S.objects = []; S.map = new Map(); S.figs = []; S._figMemo = null;
      let res;
      try { res = run(); } finally { S.reserved = null; }
      const f = { id: 'f' + (Math.max(0, ...figs.map((g) => +g.id.slice(1) || 0)) + 1), c: [0, 0, 0], T: [0, 0, 0], view: { mode: 'ortho', az: 32, el: 18, yaw: 0, base: null } };
      for (const o of S.objects) if (isRoot(o.def)) o.fig = f.id;
      f.c = this.center(S.objects) || f.c;
      S.objects = old.concat(S.objects);
      S.map = new Map(S.objects.map((o) => [o.id, o]));
      S.figs = figs.concat([f]);
      S.figView = view;
      S._figMemo = null;
      S.recompute();
      this.setCur(f.id);
      return { fig: f, res };
    }
    newId() { return 'f' + (Math.max(0, ...this.S.figs.map((g) => +g.id.slice(1) || 0)) + 1); }
    /** 图形内互不相连的几部分：[[对象…]…]（按依赖关系判断） */
    parts(fid) {
      const S = this.S, up = new Map(), list = this.objects(fid);
      const find = (x) => { while (up.get(x) !== x) x = up.get(x); return x; };
      for (const o of list) up.set(o.id, o.id);
      for (const o of list) for (const d of S.deps(o).concat(o.parent || [])) if (up.has(d)) up.set(find(o.id), find(d));
      const g = new Map();
      for (const o of list) { const r = find(o.id); if (!g.has(r)) g.set(r, []); g.get(r).push(o); }
      return [...g.values()];
    }
    /** 把一部分对象单独分成一个图形（各绕各的中心转），返回新图形 */
    split(objs) {
      const S = this.S, old = S.fig(S.figOf(objs[0].id));
      this.setCur(old.id);
      this.stash();
      const f = { id: this.newId(), c: old.c.slice(), T: old.T.slice(), view: old.view };
      S.figs.push(f);
      for (const o of objs) if (isRoot(o.def)) o.fig = f.id;
      S._figMemo = null;
      const w = old.work;
      if (w && w.kind === 'ref' && S.figOf(Array.isArray(w.ref) ? w.ref[0] : w.ref) === f.id) { f.work = w; this.app.work = { kind: 'xy', h: 0 }; }
      this.setCur(f.id);
      this.recenter();
      return f;
    }
    /** 合并为一个图形：以后一起转，各自留在原处，角度统一成 to（默认当前图形）的 */
    merge(ids, to) {
      const S = this.S, c = (this.cur() || {}).id;
      to = ids.includes(to) ? to : ids.includes(c) ? c : ids[0];
      this.setCur(to);
      for (const o of S.objects) if (ids.includes(o.fig)) o.fig = to;
      S.figs = S.figs.filter((f) => f.id === to || !ids.includes(f.id));
      S._figMemo = null;
      this.recenter();
    }
    /** 重新计算各图形的旋转中心（指定的点，或正中），画面不变 */
    recenter() {
      const S = this.S, cam = this.app.cam;
      let moved = false;
      for (const f of S.figs) {
        const p = this.pivotOf(f), w = p ? p.v : this.center(this.objects(f.id)), c = w && V.sub(w, f.T);
        if (!c || V.dist(c, f.c) < 1e-9) continue;
        if (f === this.cur()) { f.c = c; continue; }
        const s = this.camOf(f.id).project(w); // 停住的图形是以中心定位的
        f.c = c;
        this.put(f, (s[0] - cam.cx) / cam.scale, (cam.cy - s[1]) / cam.scale);
        moved = true;
      }
      if (moved) S.recompute();
    }
    /** 修复旧文件：同一图形里有互不相连、明显分开的立体时（以前会误归到一起），拆开各自旋转 */
    repair() {
      const S = this.S;
      let n = 0;
      for (const f of S.figs.slice()) {
        if (f.pin) continue;
        const ps = this.parts(f.id).filter((p) => p.some((o) => o.type === 'solid' && isRoot(o.def))).map((p) => {
          const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
          this.app.eachExtent(p, (q, r) => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i] - (r || 0)); hi[i] = Math.max(hi[i], q[i] + (r || 0)); } });
          return { p, lo, hi, size: V.dist(lo, hi) };
        });
        for (const a of ps.slice(1).reverse()) {
          const far = ps.every((b) => b === a || V.len([0, 1, 2].map((i) => Math.max(0, a.lo[i] - b.hi[i], b.lo[i] - a.hi[i]))) > 0.1 * Math.min(a.size, b.size));
          if (far) { this.split(a.p); n++; }
        }
      }
      return n;
    }
    /** 各图形中心的屏幕位置；keep(…) 在缩放改变后放回去 */
    centers() { return this.list.map((f) => [f.id, this.app.cam.project(V.add(f.c, f.T))]); }
    keep(list) {
      const cam = this.app.cam;
      for (const [id, p] of list) { const f = this.S.fig(id); if (f) this.put(f, (p[0] - cam.cx) / cam.scale, (cam.cy - p[1]) / cam.scale); }
      this.S.recompute();
      this.S.figView = this.view();
    }
    /** 把名称改写成 id（同名时控件才不会认错图形） */
    bindIds(x) {
      const S = this.S, skip = new Set(['label', 'desc', 'type', 'key', 'do', 'op', 'name', 'names', 'shape', 'mode', 'preset', 'color', 'dash', 'kind']);
      const tok = (s) => s.replace(/\{(len|ang|x|y|z|长度|角|坐标):([^{}|]+)/g, (m, t, a) => {
        const ns = (/[,，]/.test(a) ? a.split(/[,，]/) : SG.splitNames(a)).map((n) => n.trim()).filter(Boolean).map((n) => (S.byName(n) || { id: n }).id);
        return '{' + t + ':' + ns.join(',');
      });
      const walk = (v, k) => {
        if (typeof v === 'string') { if (skip.has(k)) return v; if (k === 'text') return tok(v); const o = S.byName(v); return o ? o.id : v; }
        if (Array.isArray(v)) return v.map((e) => walk(e, k));
        if (v && typeof v === 'object') { const r = {}; for (const [kk, vv] of Object.entries(v)) r[kk] = walk(vv, kk); return r; }
        return v;
      };
      return walk(x, '');
    }
  }
  SG.Figs = Figs;
})(globalThis.SG = globalThis.SG || {});
