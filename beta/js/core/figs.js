/*
 * 多个图形并排（例如同一页上的第一题、第二题）。
 *
 * S.figs = [{ id, c 中心（自身坐标）, T 当前平移 }]，为空表示只有一个图形，一切照旧。
 * 带绝对坐标的"根"对象（自由点、模板立体……）记有 fig；其余对象随依赖关系归属。
 * 旋转视角时，每个图形绕自己的中心原地转、在屏幕上的位置不变：视角方向一变就重新计算各图形的平移 T。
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
      case 'text': if (def.at || def.line) return false; def.pos = V.add(def.pos || [0, 0, 0], d); return true;
      case 'curveF': case 'surfF': if (def.origin) return false; def.o = V.add(def.o || [0, 0, 0], d); return true;
      case 'folded': return moveDef(def.inner, d);
      default: return false;
    }
  }
  const isRoot = (def) => def.kind === 'folded' ? isRoot(def.inner) : def.kind === 'free' || def.kind === 'tpl' || def.kind === 'planeAxis' || ((def.kind === 'curveF' || def.kind === 'surfF') && !def.origin) || (def.kind === 'text' && !def.at && !def.line);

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

  /** 图形是否已固定到二维 */
  P.isPinned = function (id) { if (!this.figs.length) return false; const f = this.fig(this.figOf(id)); return !!(f && f.pin); };

  class Figs {
    constructor(app) { this.app = app; this.active = null; }
    get S() { return this.app.S; }
    get list() { return this.app.S.figs; }
    get multi() { return this.list.length > 0; }
    /** 当前图形：最近操作的那个 */
    cur() { return this.S.fig(this.active) || this.list[this.list.length - 1] || null; }
    touch(id) { const f = id && this.S.figOf(id); if (f) this.active = f; }
    /** 当前图形的平移（工作面、网格、坐标轴以它为原点） */
    T() { const f = this.free(); return f ? f.T : [0, 0, 0]; }
    /** 当前可以操作的图形（没有固定的） */
    free() { const c = this.cur(); return c && !c.pin ? c : this.list.filter((f) => !f.pin).pop() || null; }
    /**
     * 对象（或图形）所用的相机：固定到二维的图形保留固定时的视角方向，只跟着页面平移、缩放。
     */
    camOf(id) {
      const cam = this.app.cam;
      if (!this.list.length) return cam;
      const f = this.S.fig(id) || this.S.fig(this.S.figOf(id));
      if (!f || !f.pin) return cam;
      const C = V.add(f.c, f.T), s = cam.project(C);
      return Object.create(cam, {
        a1: { value: f.pin.a1 }, a2: { value: f.pin.a2 }, F: { value: f.pin.F }, M: { value: [f.pin.a1, f.pin.a2, f.pin.F] },
        target: { value: C }, panX: { value: s[0] - cam.w / 2 }, panY: { value: s[1] - cam.h / 2 },
      });
    }
    /** 固定到二维 / 解锁（fid 为图形 id；还没有分图形时先登记） */
    setPin(ids, on) {
      this.app.change(on ? '固定到二维' : '解锁图形', () => {
        const cam = this.app.cam;
        for (const f of this.list) {
          if (!ids.includes(f.id)) continue;
          if (on) f.pin = { a1: cam.a1.slice(), a2: cam.a2.slice(), F: cam.F.slice() };
          else {
            // 解锁后以图形的画面中心为准，留在原处
            const b = this.box(f.id);
            delete f.pin;
            this.S.recompute();
            const c = this.center(this.objects(f.id));
            if (c) f.c = V.sub(c, f.T);
            const n = this.box(f.id), p = cam.project(V.add(f.c, f.T));
            if (b && n) this.keep([[f.id, [p[0] + (b[0] + b[2] - n[0] - n[2]) / 2, p[1] + (b[1] + b[3] - n[1] - n[3]) / 2]]]);
          }
        }
      });
      if (on) this.app.select(this.app.sel.filter((id) => !this.S.isPinned(id)));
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
      S.figs = [{ id: 'f1', c: this.center(S.objects) || [0, 0, 0], T: [0, 0, 0] }];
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
    nearest(b, freeOnly) {
      let best = null, bd = Infinity;
      for (const f of this.list) {
        const x = !(freeOnly && f.pin) && this.box(f.id);
        if (!x) continue;
        const d = Math.hypot(Math.max(0, x[0] - b[2], b[0] - x[2]), Math.max(0, x[1] - b[3], b[1] - x[3])) + 1e-3 * Math.hypot((x[0] + x[2] - b[0] - b[2]) / 2, (x[1] + x[3] - b[1] - b[3]) / 2);
        if (d < bd) { bd = d; best = f.id; }
      }
      return best;
    }
    /** 新建的根对象归入最近的图形；去掉已经空了的图形；中心跟着内容更新 */
    tidy(fid) {
      const S = this.S;
      if (!S.figs.length) return;
      S._figMemo = null;
      let fresh = null; // 其他图形都固定了：新画的东西自成一个图形
      for (const o of S.objects) {
        if (!isRoot(o.def) || (o.fig && S.fig(o.fig))) continue;
        if (!fid && !S.figs.some((f) => !f.pin)) {
          fresh = { id: this.newId(), c: [0, 0, 0], T: [0, 0, 0] };
          S.figs.push(fresh);
          this.active = fresh.id;
        }
        if (fresh) { o.fig = fresh.id; S._figMemo = null; continue; }
        const v = o.type === 'point' ? o.v : o.def.frame ? o.def.frame.o : o.def.pos;
        const p = v && this.app.cam.project(v);
        o.fig = fid || (p && this.nearest([p[0], p[1], p[0], p[1]], true)) || S.figs.find((f) => !f.pin).id;
        S._figMemo = null;
      }
      // 用线、面把两个图形连了起来：合成一个，否则一转就会错位
      const join = () => {
        for (const o of S.objects) {
          if (o.type === 'measure' || isRoot(o.def)) continue;
          const fs = [...new Set(S.deps(o).map((d) => S.figOf(d)).filter(Boolean))];
          if (fs.length > 1 && fs.every((f) => !S.fig(f).pin)) { this.merge(fs); return true; }
        }
        return false;
      };
      while (S.figs.length > 1 && join());
      const used = new Set(S.objects.map((o) => S.figOf(o.id)));
      if (S.figs.some((f) => !used.has(f.id))) S.figs = S.figs.filter((f) => used.has(f.id));
      for (const f of S.figs) { const c = !f.pin && this.center(this.objects(f.id)); if (c) f.c = V.sub(c, f.T); }
    }
    /**
     * 在当前图形自身的坐标里执行 fn（平移归零，其他图形挪到远处，按名称只找这个图形）。
     * fn 抛出错误时不复原，由调用者用快照恢复。
     */
    local(fn, fid) {
      const S = this.S, f = S.fig(fid) || this.cur();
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
      const f = { id: 'f' + (Math.max(0, ...figs.map((g) => +g.id.slice(1) || 0)) + 1), c: [0, 0, 0], T: [0, 0, 0] };
      for (const o of S.objects) if (isRoot(o.def)) o.fig = f.id;
      f.c = this.center(S.objects) || f.c;
      S.objects = old.concat(S.objects);
      S.map = new Map(S.objects.map((o) => [o.id, o]));
      S.figs = figs.concat([f]);
      S.figView = view;
      S._figMemo = null;
      S.recompute();
      this.active = f.id;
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
      const f = { id: this.newId(), c: old.c.slice(), T: old.T.slice() };
      S.figs.push(f);
      for (const o of objs) if (isRoot(o.def)) o.fig = f.id;
      S._figMemo = null;
      this.active = f.id;
      this.recenter();
      return f;
    }
    /** 合并为一个图形：以后一起转，保持现在看到的相对位置 */
    merge(ids) {
      const S = this.S, to = ids[0];
      for (const o of S.objects) if (ids.includes(o.fig)) o.fig = to;
      S.figs = S.figs.filter((f) => f.id === to || !ids.includes(f.id));
      S._figMemo = null;
      this.active = to;
      this.recenter();
    }
    recenter() { for (const f of this.S.figs) { const c = !f.pin && this.center(this.objects(f.id)); if (c) f.c = V.sub(c, f.T); } }
    /** 修复旧文件：同一图形里有相距极远、互不相连的立体时（以前会误归到一起），拆开各自旋转 */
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
          const far = ps.every((b) => b === a || V.len([0, 1, 2].map((i) => Math.max(0, a.lo[i] - b.hi[i], b.lo[i] - a.hi[i]))) > 3 * Math.max(a.size, b.size));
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
