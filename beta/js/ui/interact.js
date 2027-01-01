/*
 * 画布交互：命中检测、吸附建点、工具状态机、拖动点、旋转/平移/缩放视角、键盘快捷键。
 */
(function (SG) {
  'use strict';
  const { V, G, UI } = SG;
  const { h } = UI;
  const FRACS = [[1 / 2, '中点'], [1 / 3, '三等分点'], [2 / 3, '三等分点'], [1 / 4, '四等分点'], [3 / 4, '四等分点']];

  function distToSeg2(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    let t = l2 < 1e-9 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
    const tc = Math.max(0, Math.min(1, t));
    return { d: Math.hypot(p[0] - a[0] - dx * tc, p[1] - a[1] - dy * tc), t, tc };
  }

  class Interact {
    constructor(app) {
      this.app = app;
      this.toolId = 'select';
      this.picked = [];      // 已完成的输入
      this.pickPos = [];     // 每个输入的单击位置（三维）
      this.partial = [];     // 当前输入的部分点（如直线的两点、平面的三点）
      this.steps = [];
      this.opts = {};        // 各工具选项
      this.drag = null;
      this.down = null;
      this.mouse = null;
      this.status = '';
      this.dirs = new Map(); // 点 → 只允许移动的方向：{ axis: 'x' } 或 { line: 线的 id }
      this.resize = null;    // 正在调整大小的截面图
      this.bind();
    }

    get tool() { return SG.Tools.byId[this.toolId]; }
    get S() { return this.app.S; }
    get cam() { return this.app.cam; }

    // ------------------------------------------------------------ 工具切换
    setTool(id) {
      const t = SG.Tools.byId[id];
      if (!t) return;
      if (t.action) { t.activate(this.app); return; }
      if (SG.TextUI) SG.TextUI.closeBox();
      this.toolId = id;
      this.pickHang = null;
      this.pinSel = [];
      this.clearLayer();
      this.reset();
      this.hideDir();
      if (id !== 'select' && this.app.sel.length) this.app.select([]);
      if (!this.opts[id]) {
        this.opts[id] = {};
        for (const o of t.options || []) this.opts[id][o.key] = o.def;
        if (id === 'text') Object.assign(this.opts[id], UI.LS.get('sg.textOpt', {}));
      }
      this.app.emit('tool', id);
      this.updateStatus();
    }
    reset() {
      this.picked = [];
      this.pickPos = [];
      this.partial = [];
      this.steps = [];       // 已完成的每一步，用于"上一步"
      this.app.pickHL = [];
      this.app.preview = [];
      this.app.render();
      this.updateStatus();
      this.app.emit('picks');
    }
    currentInput() {
      const t = this.tool;
      if (!t || !t.inputs || !t.inputs.length) return null;
      if (t.variadic) return t.inputs[0];
      return t.inputs[this.picked.length] || null;
    }

    // ------------------------------------------------------------ 命中检测
    hitAll(x, y) {
      const dl = this.app.dl;
      const out = { point: null, line: null, face: null, sphere: null, label: null };
      if (!dl) return out;
      let best = 10;
      const ok = (id) => this.pickable(id);
      for (const p of dl.hits.points) {
        if (!ok(p.id)) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < best) { best = d; out.point = p.id; out.pointDist = d; }
      }
      for (const lb of dl.hits.labels || []) {
        if (!ok(lb.id) || (lb.of && !ok(lb.of) && !this.S.map.has(lb.of))) continue;
        if (x >= lb.x && x <= lb.x + lb.w && y >= lb.y && y <= lb.y + lb.h) { out.label = lb.of || lb.id; out.labelVia = lb.of ? lb.id : null; out.labelIsText = !!lb.label; } // 截面图上的字：认回原图里的那个，via 是这张截面图
      }
      best = 6;
      for (const l of dl.hits.lines) {
        if (!ok(l.id)) continue;
        for (let i = 0; i + 1 < l.pts.length; i++) {
          const r = distToSeg2([x, y], l.pts[i], l.pts[i + 1]);
          if (r.d < best) { best = r.d; out.line = l.id; out.lineT = r.tc; out.lineSeg = i; out.linePts = l.pts; }
        }
      }
      let bz = -Infinity;
      for (const f of dl.hits.faces) {
        if (ok(f.id) && G.pointInPoly2([x, y], f.poly) && f.z > bz) { bz = f.z; out.face = f.id; }
      }
      let br = Infinity;
      for (const s of dl.hits.spheres) {
        const d = Math.hypot(s.cx - x, s.cy - y);
        if (ok(s.id) && d < s.r && s.r < br && (!s.tris || this.onMesh(s, x, y))) { br = s.r; out.sphere = s.id; }
      }
      return out;
    }

    onMesh(s, x, y) { return s.tris.some(([a, b, c]) => G.pointInPoly2([x, y], [s.Q[a], s.Q[b], s.Q[c]])); }
    pickable(id) { return !!id && !SG.isNoPick(this.S, id) && !this.S.isPinned(id); }

    /**
     * 光标处的全部对象，按"从外到内"排好：点 → 线 → 面（近的在前；同一平面上大的在前）→ 球。
     * 返回 [{id, kind}]，kind 为 point / line / face / sphere。
     */
    candidates(x, y) {
      const dl = this.app.dl, S = this.S;
      if (!dl) return [];
      const out = [], seen = new Set();
      const add = (id, kind) => { if (!this.pickable(id) || seen.has(id) || !S.map.get(id)) return; seen.add(id); out.push({ id, kind }); };
      dl.hits.points.map((p) => ({ id: p.id, d: Math.hypot(p.x - x, p.y - y) })).filter((p) => p.d < 10).sort((a, b) => a.d - b.d).forEach((p) => add(p.id, 'point'));
      const ls = new Map();
      for (const l of dl.hits.lines) {
        for (let i = 0; i + 1 < l.pts.length; i++) {
          const d = distToSeg2([x, y], l.pts[i], l.pts[i + 1]).d;
          if (d < 6 && (!ls.has(l.id) || d < ls.get(l.id))) ls.set(l.id, d);
        }
      }
      Array.from(ls.keys()).sort((a, b) => ls.get(a) - ls.get(b)).forEach((id) => add(id, 'line'));
      const planeOf = (o) => (o.type === 'polygon' ? o.v.plane : o.v);
      const area = (o) => (o.type === 'polygon' ? SG.G.polyArea(o.v.pts) : Infinity);
      const coplanar = (a, b) => {
        const p = planeOf(a), q = planeOf(b);
        if (!p || !q || !p.n || !q.n) return false;
        return V.len(V.cross(p.n, q.n)) < 1e-6 && Math.abs(V.dot(p.n, V.sub(q.o, p.o))) < 1e-6 * (1 + V.len(p.o) + V.len(q.o));
      };
      const fs = dl.hits.faces.filter((f) => G.pointInPoly2([x, y], f.poly)).map((f) => ({ f, o: S.map.get(f.id) })).filter((r) => r.o && r.o.v);
      fs.sort((a, b) => (coplanar(a.o, b.o) ? area(b.o) - area(a.o) : b.f.z - a.f.z));
      fs.forEach((r) => add(r.f.id, 'face'));
      dl.hits.spheres.filter((s) => Math.hypot(s.cx - x, s.cy - y) < s.r && (!s.tris || this.onMesh(s, x, y))).sort((a, b) => a.r - b.r).forEach((s) => add(s.id, 'sphere'));
      return out;
    }
    /** 简短的对象说明，例如"面 EFGH（立方体 ABCD-EFGH）" */
    shortName(id) {
      const S = this.S, o = S.map.get(id);
      if (!o) return '';
      const typeName = { point: '点', segment: '线段', line: '直线', ray: '射线', polygon: '面', plane: '平面', circle: '圆', curve: '曲线', surface: '曲面', flat: '截面图', param: '参数', sphere: '球', solid: '立体', trace: '轨迹', mark: '标注', measure: '度量' }[o.type] || '';
      const pid = o.parent || (o.def && o.def.kind === 'solidVertex' ? o.def.solid : null);
      const par = pid && S.map.get(pid);
      return (typeName + ' ' + S.displayName(o)).trim() + (par ? '（' + S.displayName(par) + '）' : '');
    }

    /** 选择工具下的命中优先级 */
    hitAny(x, y) {
      const h = this.hitAll(x, y);
      return h.point || h.line || h.face || h.sphere || null;
    }

    // ------------------------------------------------------------ 吸附
    snap(x, y, ev) {
      const S = this.S, cam = this.cam;
      const hits = this.hitAll(x, y);
      const noObj = ev && ev.altKey;
      if (hits.point && !noObj) {
        const o = S.map.get(hits.point);
        return { kind: 'point', id: o.id, pos: o.v, text: '点 ' + o.name };
      }
      if (!noObj) {
        const is = this.snapIntersection(x, y);
        if (is) return is;
      }
      for (const id of noObj ? [] : [hits.line, hits.face, hits.sphere]) {
        const r = id && this.snapFor(id, x, y);
        if (r) return r;
      }
      // 工作面：画到一半时接着画在同一个图形上；否则归最近的图形，离得都很远时自成一个新图形
      const figs = this.app.figs, near = !this.busy() && (figs.free() ? figs.nearest([x, y, x, y], true) : null);
      const fresh = !this.busy() && (this.app.work.kind !== 'ref' && figs.farAway(x, y) || (figs.multi && !figs.free()));
      if (near && !fresh) figs.setCur(near);
      const fc = figs.multi && figs.cur();
      if (fc && fc.flat && !noObj) { // 在截面图上画：吸附到它的点、线段端点
        for (const o of figs.objects(fc.id)) if (o.type === 'flat') for (const p of SG.Flat.nodes(o)) { const z = this.cam.project(p); if (Math.hypot(z[0] - x, z[1] - y) < 10) return { kind: 'work', pos: p, text: '截面图上的点' }; }
      }
      const wp = this.app.workPlane();
      let q = cam.rayPlane(x, y, wp);
      if (!q) return null;
      const view = this.app.view;
      if (view.snapGrid && !(ev && ev.altKey)) q = this.gridSnap(q, wp);
      const fmt = (v) => SG.Exact.fmtNum(v, 2);
      return { kind: 'work', fresh, pos: q, text: (fresh ? '新图形，' : '') + '工作面上 (' + q.map(fmt).join(', ') + ')' };
    }
    /** 工具已经选了前几步 */
    busy() { return this.picked.length + this.partial.length > 0; }
    /** 预览用主相机画：把别的图形里的点换成画面上同一位置的点 */
    shown(p, id) {
      const c = id ? this.app.figs.camOf(id) : this.cam;
      if (c === this.cam) return p;
      const s = c.project(p);
      return this.cam.ray(s[0], s[1]).o;
    }
    shownSnap(sn) { const d = sn.def || {}; return this.shown(sn.pos, sn.id || sn.ref || sn.circle || sn.sphere || sn.curve || sn.a || d.a || d.line || d.c1); }
    /** 在指定的线、圆、面或球上取光标处的点；不适用时返回 null */
    snapFor(id, x, y) {
      const S = this.S, cam = this.app.figs.camOf(id);
      const o = S.map.get(id);
      if (!o || !o.v) return null;
      {
        if (SG.LINE_TYPES.has(o.type)) {
          const a2 = cam.project(o.v.a), b2 = cam.project(o.v.b);
          const r = distToSeg2([x, y], a2, b2);
          let t = o.type === 'segment' ? r.tc : r.t;
          const len2 = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
          let text = '在 ' + S.displayName(o) + ' 上';
          let nice = false;
          for (const [f, nm] of FRACS) {
            if (Math.abs(t - f) * len2 < 7) { t = f; text = S.displayName(o) + ' 的' + nm + '（t = ' + SG.Exact.recognize(f) + '）'; nice = true; break; }
          }
          return { kind: 'onLine', a: o.def.a, b: o.def.b, t, mode: o.type === 'segment' ? 'seg' : 'line', nice, pos: V.lerp(o.v.a, o.v.b, t), text };
        }
        if (o && o.type === 'circle') {
          const C = o.v;
          const pl = G.planePN(C.c, C.n);
          const q = cam.rayPlane(x, y, pl) || C.c;
          const w = V.sub(q, C.c);
          let ang = (Math.atan2(V.dot(w, C.v), V.dot(w, C.u)) * 180) / Math.PI;
          return { kind: 'onCircle', circle: o.id, ang, pos: V.add(C.c, V.add(V.scale(C.u, C.r * Math.cos(ang * SG.D2R)), V.scale(C.v, C.r * Math.sin(ang * SG.D2R)))), text: '在圆上' };
        }
      }
      if (o.type === 'curve') {
        const t = this.curveT(o, x, y);
        return { kind: 'onCurve', curve: o.id, t, pos: o.v.at(t), text: '在' + (o.name || '曲线') + '上' };
      }
      if (o.type === 'polygon' || o.type === 'plane') {
        const pl = o.type === 'polygon' ? o.v.plane : o.v;
        const q = cam.rayPlane(x, y, pl);
        if (q) return { kind: 'onFace', ref: o.id, pos: q, text: '在面 ' + S.displayName(o) + ' 上' };
        return null;
      }
      if (o.type === 'sphere') {
        const r = cam.ray(x, y);
        const c = o.v.c, R = o.v.r;
        const oc = V.sub(r.o, c);
        const b = V.dot(oc, r.d), cc = V.len2(oc) - R * R;
        const disc = b * b - cc;
        if (disc >= 0) {
          const s = -b + Math.sqrt(disc);
          const q = V.addScaled(r.o, r.d, s);
          const w = V.norm(V.sub(q, c));
          return { kind: 'onSphere', sphere: o.id, th: (Math.atan2(w[1], w[0]) * 180) / Math.PI, ph: (Math.asin(Math.max(-1, Math.min(1, w[2]))) * 180) / Math.PI, pos: q, text: '在球面上' };
        }
      }
      return null;
    }
    /** 曲线上离光标最近处的参数 t（0~1） */
    curveT(o, x, y) {
      const cam = this.app.figs.camOf(o.id), d = (t) => { const p = cam.project(o.v.at(t)); return Math.hypot(p[0] - x, p[1] - y); };
      let b = 0, bd = Infinity;
      for (let i = 0; i <= 200; i++) { const e = d(i / 200); if (e < bd) { bd = e; b = i / 200; } }
      for (let h = 1 / 400; h > 1e-6; h /= 2) for (const t of [b - h, b + h]) if (t >= 0 && t <= 1 && d(t) < bd) { bd = d(t); b = t; }
      return b;
    }
    /** 光标处所有可以放点的位置（外层在前），用于"下一层"切换 */
    snapsAt(x, y, first) {
      const key = (sn) => sn.kind + ':' + (sn.ref || sn.circle || sn.sphere || sn.curve || (sn.a ? sn.a + '-' + sn.b : '') || sn.id || '');
      const out = first ? [first] : [];
      const seen = new Set(out.map(key));
      for (const c of this.candidates(x, y)) {
        if (c.kind === 'point') continue;
        const sn = this.snapFor(c.id, x, y);
        if (sn && !seen.has(key(sn))) { seen.add(key(sn)); out.push(sn); }
      }
      return out;
    }
    /** 光标附近两条曲线（直线、圆）的交点 */
    snapIntersection(x, y) {
      const S = this.S, dl = this.app.dl;
      let cam = this.cam;
      if (!dl) return null;
      const near = new Map();
      for (const l of dl.hits.lines) {
        const o = S.map.get(l.id);
        if (!o || !o.v || !(SG.LINE_TYPES.has(o.type) || o.type === 'circle') || !this.pickable(o.id)) continue;
        for (let i = 0; i + 1 < l.pts.length; i++) {
          const d = distToSeg2([x, y], l.pts[i], l.pts[i + 1]).d;
          if (d < 14 && (!near.has(o.id) || near.get(o.id) > d)) near.set(o.id, d);
        }
      }
      const ids = Array.from(near.keys()).sort((a, b) => near.get(a) - near.get(b)).slice(0, 6);
      let best = null;
      const I = SG.Isect;
      const consider = (pts, mk, text) => {
        (pts || []).forEach((p, w) => {
          const s2 = cam.project(p);
          const d = Math.hypot(s2[0] - x, s2[1] - y);
          if (d < 10 && (!best || d < best.d)) best = { d, kind: 'isect', def: mk(w), pos: p, text };
        });
      };
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          let a = S.map.get(ids[i]), b = S.map.get(ids[j]);
          const isL = (o) => SG.LINE_TYPES.has(o.type);
          if (S.figOf(a.id) !== S.figOf(b.id)) continue;
          cam = this.app.figs.camOf(a.id);
          if (!isL(a) && isL(b)) [a, b] = [b, a];
          const nm = S.displayName(a) + ' 与 ' + S.displayName(b) + ' 的交点';
          if (isL(a) && isL(b)) {
            if (a.def.a === b.def.a || a.def.a === b.def.b || a.def.b === b.def.a || a.def.b === b.def.b) continue;
            consider(I.lineLine(a.v.a, a.v.b, b.v.a, b.v.b), () => ({ kind: 'intersect', a: a.id, b: b.id, btype: 'line' }), nm);
          } else if (isL(a)) consider(I.lineCircle(a.v.a, a.v.b, b.v), (w) => ({ kind: 'intersectLC', line: a.id, circle: b.id, which: w }), nm);
          else consider(I.circleCircle(a.v, b.v), (w) => ({ kind: 'intersectCC', c1: a.id, c2: b.id, which: w }), nm);
        }
      }
      return best;
    }
    gridSnap(q, wp) {
      const st = this.app.view.snapStep || 0.5;
      const w = this.app.work;
      if (w.kind !== 'ref') {
        const ax = { xy: 2, xz: 1, yz: 0 }[w.kind];
        const T = this.app.figs.T();
        return q.map((v, i) => (i === ax ? v : Math.round((v - T[i]) / st) * st + T[i]));
      }
      const c = wp.center || wp.o;
      const d = V.sub(q, c);
      const u = Math.round(V.dot(d, wp.u) / st) * st, v = Math.round(V.dot(d, wp.v) / st) * st;
      return V.add(c, V.add(V.scale(wp.u, u), V.scale(wp.v, v)));
    }
    /** 根据吸附结果创建点，返回点 id */
    materialize(sn) {
      if (!sn) return null;
      if (sn.kind === 'point') return sn.id;
      return this.app.change('新建点', () => {
        const r = this.snapDef(sn);
        const o = this.app.C.addPoint(r.def, r.opts);
        if (sn.fresh) o.fig = this.app.figs.spawn().id;
        return o.id;
      });
    }
    /** 吸附结果对应的点定义 */
    snapDef(sn) {
      const S = this.S;
      const onPlane = (ref) => {
        const pl = S.ctx.plane(ref);
        const w = V.sub(sn.pos, pl.o);
        return { kind: 'onPlane', plane: ref, u: V.dot(w, pl.u), v: V.dot(w, pl.v) };
      };
      if (sn.kind === 'isect') return { def: sn.def, opts: { locked: true } };
      if (sn.kind === 'onLine') return { def: { kind: 'onLine', a: sn.a, b: sn.b, t: sn.t, mode: sn.mode }, opts: { locked: !!sn.nice } };
      if (sn.kind === 'onCircle') return { def: { kind: 'onCircle', circle: sn.circle, ang: sn.ang }, opts: {} };
      if (sn.kind === 'onSphere') return { def: { kind: 'onSphere', sphere: sn.sphere, th: sn.th, ph: sn.ph }, opts: {} };
      if (sn.kind === 'onCurve') return { def: { kind: 'onCurve', curve: sn.curve, t: sn.t }, opts: {} };
      if (sn.kind === 'onFace') return { def: onPlane(sn.ref), opts: {} };
      const wk = this.app.work;
      if (wk.kind === 'ref') return { def: onPlane(wk.ref), opts: {} };
      const r = (v) => Math.round(v * 1e9) / 1e9;
      return { def: { kind: 'free', x: r(sn.pos[0]), y: r(sn.pos[1]), z: r(sn.pos[2]) }, opts: {} };
    }

    // ------------------------------------------------------------ 输入解析
    /** 当前输入能接受哪个对象；返回 {ok, value} / {partial: pointId} / null */
    accept(input, hits, x, y, ev) {
      const S = this.S;
      const obj = (id) => (id ? S.map.get(id) : null);
      const P = obj(hits.point), Lo = obj(hits.line), Fo = obj(hits.face), Sp = obj(hits.sphere);
      switch (input.type) {
        case 'point':
          if (P) return { value: P.id };
          if (input.create) return { create: true };
          return null;
        case 'line':
          if (P) return { partial: P.id, need: 2 };
          if (Lo && SG.LINE_TYPES.has(Lo.type)) return { value: Lo.id };
          if (input.create !== false && this.partial.length) return { create: true, partialCreate: true, need: 2 };
          return null;
        case 'lcs':
          if (Lo && (SG.LINE_TYPES.has(Lo.type) || Lo.type === 'circle' || Lo.type === 'sphere')) return { value: Lo.id };
          if (Sp && Sp.type === 'sphere') return { value: Sp.id };
          return null;
        case 'pl':
          if (P) return { value: P.id };
          if (Lo && SG.LINE_TYPES.has(Lo.type)) return { value: Lo.id };
          return null;
        case 'plane':
          if (P) return { partial: P.id, need: 3 };
          if (this.partial.length) return null;
          if (Fo && (Fo.type === 'polygon' || Fo.type === 'plane')) return { value: Fo.id };
          if (Lo && Lo.type === 'circle') return { value: Lo.id };
          return null;
        case 'ptOrFace': // 点或面（笔记改挂）
          if (P) return { value: P.id };
          if (Fo && (Fo.type === 'polygon' || Fo.type === 'plane')) return { value: Fo.id };
          return null;
        case 'polygon':
          if (Fo && Fo.type === 'polygon') return { value: Fo.id };
          return null;
        case 'solid': {
          for (const o of [Lo, Fo, P]) {
            if (!o) continue;
            if (o.type === 'solid') return { value: o.id };
            if (o.parent && S.map.get(o.parent) && S.map.get(o.parent).type === 'solid') return { value: o.parent };
            if (o.type === 'point' && o.def.kind === 'solidVertex') return { value: o.def.solid };
          }
          return null;
        }
        case 'sphere':
          if (Lo && Lo.type === 'sphere') return { value: Lo.id };
          if (Sp && Sp.type === 'sphere') return { value: Sp.id };
          return null;
        case 'curve':
          if (Lo && Lo.type === 'curve') return { value: Lo.id };
          return null;
        case 'loop': // 圆、曲线、多边形
          if (Lo && (Lo.type === 'circle' || Lo.type === 'curve')) return { value: Lo.id };
          if (Fo && Fo.type === 'polygon') return { value: Fo.id };
          return null;
        case 'cuttable': { // 立体、球、曲面
          const so = this.accept({ type: 'solid' }, hits, x, y, ev);
          if (so) return so;
          for (const o of [Lo, Sp]) if (o && (o.type === 'sphere' || o.type === 'surface')) return { value: o.id };
          return null;
        }
        case 'circle':
          if (Lo && Lo.type === 'circle') return { value: Lo.id };
          return null;
        default:
          return null;
      }
    }

    // ------------------------------------------------------------ 单击（工具）
    toolClick(x, y, ev, over) {
      const t = this.tool;
      if (t.click) { // 文字：放好一次后按设置决定是否退出
        const L = this.toolId;
        Promise.resolve(t.click(this.app, this, x, y, ev, over)).then((ok) => { if (ok && this.toolId === L) this.afterUse(); });
        return;
      }
      const input = this.currentInput();
      if (!input) return;
      this.clearLayer();
      this.lastClick = [x, y];
      let hits = (over && over.hits) || this.hitAll(x, y);
      // 多边形：单击第一个点闭合
      if (t.variadic === 'closed' && this.picked.length >= 3 && hits.point === this.picked[0]) return this.finishVariadic();
      if (t.variadic === 'open' && this.picked.length >= 2 && hits.point === this.picked[this.picked.length - 1]) return this.finishVariadic();
      let r = this.accept(input, hits, x, y, ev);
      if (!r) { this.flash('这里没有可选的对象：' + this.inputHint(input)); return; }
      const st = this.mark();
      let opts = null, idx = 0;
      if (!r.create) {
        // 这个位置上还有别的对象也可以选：显示"下一层"
        opts = (over && over.opts) || this.pickOptions(x, y, ev, input);
        idx = Math.max(0, opts.findIndex((o) => o.key === this.keyOf(r)));
        if (this.usedPick(r)) { // 前面已经选过它：自动换成下面还没选过的
          const k = over && over.opts ? -1 : opts.findIndex((o) => !this.usedPick(o.r));
          if (k < 0) { this.flash('这个前面已经选过了，请选另一个'); if (over && over.opts) this.pickLayer(st, x, y, ev, opts, idx); return; }
          idx = k; r = opts[k].r; hits = opts[k].hits;
        }
      }
      let value = r.value;
      if (r.create) {
        const sn = (over && over.sn) || this.snap(x, y, ev);
        const id = this.materialize(sn);
        if (!id) return;
        if (sn && sn.kind === 'point' && this.usedPick(r.partialCreate ? { partial: id } : { value: id })) { this.flash('这个前面已经选过了，请选另一个'); return; }
        // 这个位置下面还有别的面、线：显示"下一层"
        if (sn && sn.kind !== 'point') {
          const snaps = this.snapsAt(x, y, sn);
          if (snaps.length > 1) this.setLayer({ mode: 'create', x, y, snaps, idx: 0, pointId: id });
        }
        if (r.partialCreate) r = { partial: id, need: r.need }; else value = id;
      }
      this.steps.push(st);
      this.ran = false;
      if (r.partial) {
        this.partial.push(r.partial);
        if (this.partial.length < r.need) value = null;
        else { value = this.partial.slice(); this.partial = []; }
      }
      if (value != null) {
        if (t.variadic === 'set' && this.picked.includes(value)) this.picked = this.picked.filter((x) => x !== value);
        else {
          this.picked.push(value);
          // 记录单击位置（翻折时用于判断折起哪一侧）
          let pos = null;
          const fo = !Array.isArray(value) && this.S.map.get(value);
          if (fo && (fo.type === 'polygon' || fo.type === 'plane') && fo.v) pos = this.app.figs.camOf(fo.id).rayPlane(x, y, fo.type === 'polygon' ? fo.v.plane : fo.v);
          this.pickPos[this.picked.length - 1] = pos;
        }
      }
      // 从哪个图形开始作图，就以它为当前图形
      if (st.picked.length + st.partial.length === 0) this.app.figs.touch(this.picked.concat(this.partial).flat()[0]);
      if (!t.variadic && this.picked.length >= t.inputs.length) this.runTool();
      else this.showPicks();
      if (opts && opts.length > 1 && !this.asking) this.pickLayer(st, x, y, ev, opts, idx);
      if (this.ran) this.afterUse();
    }
    showPicks() {
      this.app.pickHL = this.picked.flat().concat(this.partial);
      this.updateStatus();
      this.app.render();
      this.app.emit('picks');
    }

    // ------------------------------------------------------------ 工具中的"下一层"与"上一步"
    keyOf(r) { return JSON.stringify(r.partial ? ['p', r.partial] : r.value); }
    /** 当前步骤在光标处可以选的全部已有对象（外层在前，指同一个东西的只留一个） */
    pickOptions(x, y, ev, input) {
      const out = [], empty = { point: null, line: null, face: null, sphere: null, label: null };
      for (const c of this.candidates(x, y)) {
        const hits = Object.assign({}, empty, { [c.kind]: c.id });
        const r = this.accept(input, hits, x, y, ev);
        if (!r || r.create) continue;
        const key = this.keyOf(r);
        if (!out.some((o) => o.key === key)) out.push({ id: r.partial || r.value, hits, r, key });
      }
      return out;
    }
    /** 前面的步骤已经选过这个对象（选了也没有意义） */
    usedPick(r) {
      const t = this.tool;
      if (r.partial) return this.partial.includes(r.partial);
      if (t.variadic === 'set') return false;
      if (t.variadic === 'open') return this.picked[this.picked.length - 1] === r.value;
      return this.picked.includes(r.value);
    }
    /** 选好后可以换成同一位置的下一个对象；即使工具已经执行完，也会先退回这一步再重做 */
    pickLayer(st, x, y, ev, opts, idx) {
      const U = this.app.undoStack, end = U[U.length - 1];
      this.setLayer({
        mode: 'pick', x, y, list: opts.map((o) => o.id), idx,
        onNext: (id, i) => {
          if (U[U.length - 1] !== end) { UI.toast('后面又有别的改动，不能再换了，可以先撤销'); this.clearLayer(); return; }
          if (this.toolId !== st.tool) this.setTool(st.tool);
          if (this.app.sel.length) this.app.select([]);
          if (!this.restoreTo(st)) return;
          this.steps = st.steps.slice();
          this.toolClick(x, y, ev, { hits: opts[i].hits, opts });
        },
      });
    }
    /** 记下当前进度，供退回 */
    mark() { const U = this.app.undoStack; return { tool: this.toolId, steps: this.steps.slice(), picked: this.picked.slice(), pickPos: this.pickPos.slice(), partial: this.partial.slice(), top: U[U.length - 1] }; }
    /** 回到某个进度；这之后顺手新建的点也一起撤掉 */
    restoreTo(st) {
      const U = this.app.undoStack;
      if (st.top !== undefined && !U.includes(st.top)) return false;
      this._back = true;
      for (let k = 0; k < 10 && U.length && U[U.length - 1] !== st.top; k++) this.app.undo(true);
      this._back = false;
      this.picked = st.picked.slice(); this.pickPos = st.pickPos.slice(); this.partial = st.partial.slice();
      return true;
    }
    canBack() { return this.toolId !== 'select' && this.steps.length > 0; }
    stepBack() {
      const st = this.steps.pop();
      if (!st) return;
      this.clearLayer();
      if (!this.restoreTo(st)) { this.reset(); return; }
      this.showPicks();
    }
    /** 用完一次：按设置接着用，或自动退出（保留选中的结果和"下一层"） */
    afterUse() {
      if (!SG.ToolPrefs || !SG.ToolPrefs.isOnce(this.app, this.toolId)) return;
      const L = this.layer, pin = this.pinSel;
      this.setTool('select');
      this.pinSel = pin;
      if (pin && pin.length) SG.Quick.render(this.app);
      if (L) this.setLayer(L);
    }

    /** 以某个已有对象作为当前工具的下一个输入（快捷栏使用） */
    toolClickPick(id) {
      const t = this.tool;
      if (!t || !t.inputs) return;
      this.steps.push(this.mark());
      this.picked.push(id);
      this.ran = false;
      if (!t.variadic && this.picked.length >= t.inputs.length) this.runTool();
      else this.showPicks();
      if (this.ran) this.afterUse();
    }
    /** 执行 fn；新作出的对象如果无效（例如两直线平行没有交点）就报错回滚，不留下看不见的坏对象 */
    valid(fn) {
      const S = this.S, old = new Set(S.objects.map((o) => o.id));
      const res = fn();
      S.recompute();
      const bad = S.objects.find((o) => o.err && !old.has(o.id));
      if (bad) throw new Error(bad.err);
      const F = (id) => S.fig(S.figOf(id));
      if (S.figs.some((f) => f.flat)) for (const o of S.objects) if (!old.has(o.id)) { const fs = [...new Set(S.deps(o).map(F).filter(Boolean))]; if (fs.length > 1 && fs.some((f) => f.flat)) throw new Error('截面图是单独的平面图，不能和立体图形连在一起'); }
      return res;
    }
    runTool(asked) {
      const t = this.tool;
      if (t.ask && !asked) { this.askThen(t); return; }
      const args = this.picked.slice();
      const extra = { pos: this.pickPos.slice() };
      const o = this.opts[this.toolId] || {};
      const steps = this.steps;
      this.reset();
      const res = this.app.change(t.label, () => this.valid(() => t.run(this.app, args, o, extra)));
      if (res === undefined) { // 作不出来：只退回最后一步，前面选的还在
        this.steps = steps;
        this.stepBack();
        return;
      }
      if (res && res !== true) {
        const id = Array.isArray(res) ? res[0] : res;
        if (this.S.map.has(id) && this.toolId !== 'point') this.app.select(id);
      }
      if (t.after) t.after(this.app, args, o, res);
      this.ran = true;
      this.updateStatus();
    }
    /** 半径、高这类数：选好位置后弹窗来填，和"立体"菜单里新建时一样；取消就退回上一步 */
    async askThen(t) {
      const L = this.toolId, o = this.opts[L] || (this.opts[L] = {});
      this.ran = false; this.asking = true;
      this.showPicks();
      const r = await UI.form(t.label, (t.options || []).filter((f) => f.type === 'number').map((f) => ({ key: f.key, label: f.label, type: 'number', value: o[f.key] != null ? o[f.key] : f.def, step: f.step })), '完成');
      this.asking = false;
      if (this.toolId !== L || this.picked.length < t.inputs.length) return;
      if (!r) { if (this.steps.length) this.stepBack(); else this.reset(); this.updateStatus(); return; }
      Object.assign(o, r);
      this.runTool(true);
      if (this.ran) this.afterUse();
    }
    finishVariadic() {
      const t = this.tool;
      const ids = this.picked.slice(), need = { polygon: 3, polyline: 2, hull: 4 }[t.id] || 0;
      if (ids.length < need) { UI.toast({ polygon: '多边形至少需要 3 个顶点', polyline: '至少需要 2 个点', hull: '至少选择 4 个不共面的点' }[t.id], 'err'); return; }
      const st = this.mark(), steps = this.steps;
      this.reset();
      let id;
      if (t.id === 'polygon') id = this.app.change('多边形', () => this.valid(() => this.app.C.exec({ op: 'polygon', points: ids }).main));
      else if (t.id === 'polyline') id = this.app.change('折线', () => { for (let i = 0; i + 1 < ids.length; i++) this.app.C.ensureSegment(ids[i], ids[i + 1]); });
      else if (t.id === 'hull') id = this.app.change('多面体', () => this.valid(() => this.app.C.exec({ op: 'hull', points: ids }).main));
      if (id === undefined) { this.restoreTo(st); this.steps = steps; this.showPicks(); return; }
      if (id && id !== true) this.app.select(id);
      this.afterUse();
    }

    inputHint(input) {
      if (input.label) return input.label;
      return { point: '选择点', line: '选择直线', plane: '选择平面', polygon: '选择多边形', solid: '选择立体', sphere: '选择球', circle: '选择圆', curve: '选择曲线', loop: '选择圆、曲线或多边形', cuttable: '选择立体、球或曲面' }[input.type] || '';
    }
    typeHint(input) {
      switch (input.type) {
        case 'point': return input.create ? '（单击空白处、线上、面上可直接新建点；按住 Alt 不吸附）' : '';
        case 'line': return this.partial.length ? '（已选 ' + this.partial.length + ' 个点，再选 1 个点）' : '（单击线段，或依次单击两个点）';
        case 'plane': return this.partial.length ? '（已选 ' + this.partial.length + ' 个点，共需 3 个点）' : '（单击一个面，或依次单击三个点）';
        case 'solid': return '（单击立体的任意面、棱或顶点）';
        default: return '';
      }
    }
    updateStatus(extra) {
      if (this.app.ink && this.app.ink.on && !this.app.ink.hand) { this.app.emit('status', '<b>画笔</b>：单指或笔书写，双指缩放、平移；鼠标右键拖动可旋转图形，想用手旋转、选对象就点"选择"（V），继续写点"笔"（B）。Esc 退出'); return; }
      if (this.pickHang) { this.app.emit('status', '<b>文字跟随</b>：点一下要跟随的图形（点、线、面都行）；Esc 取消' + (extra ? '　<span style="color:#1f6fd1">' + UI.esc(extra) + '</span>' : '')); return; }
      const t = this.tool;
      let s;
      if (this.toolId === 'text') { this.app.emit('status', '<b>文字</b>：点一下要写字的地方；点已有的文字、点名可以直接改，按住可以挪' + (extra ? '　<span style="color:#1f6fd1">' + UI.esc(extra) + '</span>' : '')); return; }
      if (this.toolId === 'lassoSel') s = '<b>圈选</b>：' + (this.app.sel.length ? '已选择 ' + this.app.sel.length + ' 个对象，可以重新圈；' : '按住拖动画一个圈，') + '按住 Shift 加选；上方可以勾选要圈哪几类。要旋转图形请回到"选择"（Esc）';
      else if (!t || this.toolId === 'select') {
        const n = this.app.sel.length;
        s = n ? '已选择 ' + n + ' 个对象。' + (this.multi ? '多选已打开：单击对象加入或去掉；' : '点"多选"或 Shift+单击 可多选；') + '长按（右键）列出这里的全部对象；Delete 删除；Esc 取消选择' : (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? '点按选择对象，拖动蓝色动点；单指拖动空白处旋转，双指捏合缩放、双指拖动平移；右下角"视角"可精确转动' : '单击选择对象，拖动蓝色动点；拖动空白处旋转，右键拖动也可旋转，Shift+拖动平移，滚轮缩放');
      } else if (t.variadic) {
        const n = this.picked.length;
        s = '<b>' + t.label + '</b>：已选 ' + n + ' 个点。' + (t.variadic === 'closed' ? '单击第一个点闭合，或按 Enter 完成' : '按 Enter 或双击完成');
        s += '<span style="color:#888">' + this.typeHint(t.inputs[0]) + '</span>';
      } else {
        const input = this.currentInput();
        const k = this.picked.length + 1, n = t.inputs.length;
        s = '<b>' + t.label + '</b>' + (n > 1 ? '（第 ' + k + ' / ' + n + ' 步）' : '') + '：' + (input ? this.inputHint(input) : '') + '<span style="color:#888">' + (input ? this.typeHint(input) : '') + '</span>';
      }
      if (extra) s += '　<span style="color:#1f6fd1">' + UI.esc(extra) + '</span>';
      this.app.emit('status', s);
    }
    flash(msg) { this.app.emit('status', '<span class="err">' + UI.esc(msg) + '</span>'); clearTimeout(this._ft); this._ft = setTimeout(() => this.updateStatus(), 1800); }

    // ------------------------------------------------------------ 悬停
    hoverAt(x, y, ev) {
      const app = this.app;
      const t = this.tool;
      app.preview = [];
      let hoverId = null, extra = '';
      if (!t || this.toolId === 'select') {
        const hh = this.hitAll(x, y);
        hoverId = hh.point || hh.line || hh.face || hh.sphere || null;
        if (hoverId) {
          const o = this.S.map.get(hoverId);
          extra = this.describe(o);
        }
      } else if (this.toolId === 'text') {
        [hoverId, extra] = SG.TextUI.hover(app, x, y, this.hitAll(x, y));
      } else {
        const input = this.currentInput();
        if (input) {
          const hits = this.hitAll(x, y);
          const r = this.accept(input, hits, x, y, ev);
          if (r && r.value && !Array.isArray(r.value)) hoverId = r.value;
          if (r && r.partial) hoverId = r.partial;
          if (r && r.create) {
            const sn = this.snap(x, y, ev);
            if (sn) {
              if (sn.kind === 'point') hoverId = sn.id;
              else app.preview.push({ type: 'point', p: this.shownSnap(sn) });
              extra = sn.text;
              const last = this.lastPointPos();
              if (last && (t.id === 'segment' || t.id === 'lineInf' || t.id === 'ray' || t.variadic)) app.preview.push({ type: 'seg', a: last, b: this.shownSnap(sn) });
              if (t.id === 'sphereCR' && sn.pos) extra += '　半径 ' + (this.opts[t.id] || {}).r;
            }
          }
          if (t.variadic === 'closed' && this.picked.length >= 2) {
            const pts = this.picked.map((id) => this.shown(this.S.map.get(id).v, id));
            const sn = r && r.create ? this.snap(x, y, ev) : null;
            if (sn) pts.push(this.shownSnap(sn)); else if (hits.point) pts.push(this.shown(this.S.map.get(hits.point).v, hits.point));
            if (pts.length >= 3) app.preview.push({ type: 'poly', pts });
          }
        }
      }
      if (app.hover !== hoverId || app.preview.length || this._hadPreview) app.render();
      this._hadPreview = app.preview.length > 0;
      app.hover = hoverId;
      this.updateStatus(extra);
    }
    lastPointPos() {
      const t = this.tool;
      let id = null;
      if (t.variadic) id = this.picked[this.picked.length - 1];
      else if (this.partial.length) id = this.partial[this.partial.length - 1];
      else if (this.picked.length && t.inputs[this.picked.length - 1].type === 'point') id = this.picked[this.picked.length - 1];
      const o = id && this.S.map.get(id);
      return o && o.v && this.shown(o.v, id);
    }
    describe(o) {
      if (!o) return '';
      const S = this.S;
      const nm = S.displayName(o);
      const typeName = { point: '点', segment: '线段', line: '直线', ray: '射线', polygon: '面', plane: '平面', circle: '圆', curve: '曲线', surface: '曲面', flat: '截面图', param: '参数', sphere: '球', solid: '立体', trace: '轨迹', mark: '标注' }[o.type] || '';
      let s = typeName + ' ' + nm;
      if (o.type === 'segment' && o.v) s += '，长 ' + SG.Exact.fmtNum(V.dist(o.v.a, o.v.b), 3);
      if (o.type === 'point' && o.v) s += ' (' + S.localPt(o).map((v) => SG.Exact.fmtNum(v, 2)).join(', ') + ')';
      if (o.parent && S.map.get(o.parent)) s += '（属于 ' + S.displayName(S.map.get(o.parent)) + '，双击选中整个立体）';
      return s;
    }

    // ------------------------------------------------------------ 拖动点
    canDrag(o) {
      if (!o || o.type !== 'point' || o.locked) return false;
      if (o.exprs || (o.def.kind === 'solidVertex' && ((this.S.map.get(o.def.solid) || {}).exprs || {})['frame.o.0'])) return false; // 位置由参数的算式决定
      if (o.def.kind === 'solidVertex') {
        const so = this.S.map.get(o.def.solid);
        return so && so.def.kind === 'tpl' && !so.locked;
      }
      const k = SG.Kinds[o.def.kind];
      return !!(k && k.draggable);
    }
    startDrag(o, x, y) {
      this.app.figs.touch(o.id);
      this.drag = { kind: 'point', id: o.id, snap: this.app.snapshot(), moved: false, x0: x, y0: y, dir: this.dirVec(o), v0: o.v.slice() };
      if (o.def.kind === 'solidVertex') {
        const so = this.S.map.get(o.def.solid);
        this.drag.solid = so.id;
        this.drag.o0 = so.def.frame.o.slice();
        this.drag.p0 = o.v.slice();
      } else if (o.def.kind === 'free' || o.def.kind === 'offset') {
        this.drag.p0 = o.v.slice();
      }
    }
    dragTo(x, y, ev) {
      const d = this.drag;
      const S = this.S, cam = this.cam;
      const o = S.map.get(d.id);
      if (!o) return;
      const def = o.def;
      const wp = this.app.workPlane();
      const vertical = ev.shiftKey;
      const planeThrough = (p, n) => ({ o: p, n, d: V.dot(n, p) });
      if (!d.moved) this.showDir(o);
      const mag = this.app.view.magnet !== false && !ev.altKey, grid = mag && this.app.view.snapGrid; // 关掉自动吸附就完全随手，也不按格子跳
      d.mag = null;
      const pull = (q, raw, line, plane) => { if (!q || !mag) return q; const m = this.magnet(d, o, raw || q, line, plane); d.mag = m; return m ? m.pos : q; };
      // 沿固定方向移动：手指的位移投影到这个方向上
      const along = (p0, n, plain) => {
        const sd = cam.worldDirToScreen(n), l = Math.hypot(sd[0], sd[1]);
        if (l < 0.12 * cam.scale) { this.flash('这个方向几乎正对着你，先把图转一下再拖'); return null; }
        let s = ((x - d.x0) * sd[0] + (y - d.y0) * sd[1]) / (l * l);
        const raw = V.addScaled(p0, n, s);
        if (grid) { const st = this.app.view.snapStep || 0.5; s = Math.round(s / st) * st; }
        return plain ? V.addScaled(p0, n, s) : pull(V.addScaled(p0, n, s), raw, n);
      };
      const moveFree = (p0) => {
        let q;
        if (d.dir) return along(p0, d.dir);
        if (vertical) {
          const n = wp.n;
          const sd = cam.worldDirToScreen(n);
          const l = Math.hypot(sd[0], sd[1]);
          if (l < 1e-6) return null;
          const s = ((x - d.x0) * sd[0] + (y - d.y0) * sd[1]) / (l * l);
          const raw = q = V.addScaled(p0, n, s);
          if (grid) {
            const st = this.app.view.snapStep || 0.5;
            const ds = Math.round(s / st) * st;
            q = V.addScaled(p0, n, ds);
          }
          q = pull(q, raw, n);
        } else {
          q = cam.rayPlane(x, y, planeThrough(p0, wp.n));
          if (!q) return null;
          const raw = q;
          if (grid) {
            const g = this.gridSnap(q, Object.assign({}, wp, { center: V.add(wp.center || wp.o, V.scale(wp.n, V.dot(V.sub(p0, wp.center || wp.o), wp.n))) }));
            q = g;
          }
          q = pull(q, raw);
        }
        return q;
      };
      switch (def.kind) {
        case 'free': {
          const q = moveFree(d.p0);
          if (q) { def.x = q[0]; def.y = q[1]; def.z = q[2]; }
          break;
        }
        case 'offset': {
          const q = moveFree(d.p0);
          if (q) { const b = S.map.get(def.base).v; def.vec = V.sub(q, b); }
          break;
        }
        case 'solidVertex': {
          const q = moveFree(d.p0);
          if (q) { const so = S.map.get(d.solid); so.def.frame.o = V.add(d.o0, V.sub(q, d.p0)); }
          break;
        }
        case 'onLine': {
          const A = S.map.get(def.a).v, B = S.map.get(def.b).v;
          const a2 = cam.project(A), b2 = cam.project(B);
          const r = distToSeg2([x, y], a2, b2);
          let t = def.mode === 'seg' ? r.tc : r.t;
          const len2 = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
          if (mag) for (const [f] of FRACS.concat([[0], [1]])) if (Math.abs(t - f) * len2 < 6) t = f;
          const on = V.lerp(A, B, t), got = pull(on, null, V.norm(V.sub(B, A)));
          if (got !== on) { const k = V.dot(V.sub(got, A), V.sub(B, A)) / V.len2(V.sub(B, A)); if (def.mode !== 'seg' || (k >= 0 && k <= 1)) t = k; else d.mag = null; }
          def.t = t;
          break;
        }
        case 'onPlane': {
          const pl = S.ctx.plane(def.plane);
          let q;
          if (d.dir) { // 只能在自己的面内：取方向在面内的分量
            const n = V.sub(d.dir, V.scale(pl.n, V.dot(d.dir, pl.n)));
            if (V.len(n) < 0.05) { this.flash('这个点只能在它所在的面内移动，不能沿这个方向'); return; }
            q = along(d.v0, V.norm(n));
          } else q = pull(cam.rayPlane(x, y, pl), null, null, pl);
          if (q) { const w = V.sub(q, pl.o); def.u = V.dot(w, pl.u); def.v = V.dot(w, pl.v); }
          break;
        }
        case 'onCircle': {
          const C = S.map.get(def.circle).v;
          const q = cam.rayPlane(x, y, G.planePN(C.c, C.n));
          if (q) { const w = V.sub(q, C.c); def.ang = (Math.atan2(V.dot(w, C.v), V.dot(w, C.u)) * 180) / Math.PI; }
          break;
        }
        case 'onCurve': def.t = this.curveT(S.map.get(def.curve), x, y); break;
        case 'onSphere': {
          const Sv = S.map.get(def.sphere).v;
          const w = this.sphereDir(x, y, Sv.c, Sv.r);
          def.th = (Math.atan2(w[1], w[0]) * 180) / Math.PI;
          def.ph = (Math.asin(Math.max(-1, Math.min(1, w[2]))) * 180) / Math.PI;
          break;
        }
        case 'fixedLen': {
          const A = S.map.get(def.anchor).v;
          if (def.mode === 'plane') {
            const b = SG.fixedLenBasis(def, S.ctx);
            const q = cam.rayPlane(x, y, planeThrough(A, b.n));
            if (q) { const w = V.sub(q, A); def.th = (Math.atan2(V.dot(w, b.v), V.dot(w, b.u)) * 180) / Math.PI; }
          } else {
            const w = this.sphereDir(x, y, A, def.len);
            def.th = (Math.atan2(w[1], w[0]) * 180) / Math.PI;
            def.ph = (Math.asin(Math.max(-1, Math.min(1, w[2]))) * 180) / Math.PI;
          }
          break;
        }
        case 'alongNormal': {
          const base = S.map.get(def.base).v;
          const n = def.plane ? S.ctx.plane(def.plane).n : [0, 0, 1];
          const q = cam.rayPlane(x, y, planeThrough(base, V.norm(V.cross(n, V.cross(cam.F, n)))));
          if (q) { let s = V.dot(V.sub(q, base), n); if (grid) s = Math.round(s / 0.5) * 0.5; def.dist = s; }
          break;
        }
        default: return;
      }
      d.moved = true;
      this.app.live();
      this.updateStatus(this.describe(o) + (d.mag ? '，吸附到 ' + d.mag.text : ''));
    }
    /** 拖着的点动了，会跟着动的对象（不能拿它们当吸附目标） */
    followers(d, o) {
      const S = this.S, out = new Set([d.solid || o.id]);
      for (let go = true; go;) { go = false; for (const x of S.objects) if (!out.has(x.id) && (out.has(x.parent) || S.deps(x).some((i) => out.has(i)))) { out.add(x.id); go = true; } }
      return out;
    }
    /**
     * 自动吸附：拖动的点在画面上离别的点、线（含棱）、圆很近时，准确停到上面去。点优先于线。
     * raw 是没有吸附时的位置；line / plane：只能沿这个方向 / 只能在这个面内移动时，只考虑真能到达的位置。
     */
    magnet(d, o, raw, line, plane) {
      const S = this.S, cam = this.app.figs.camOf(o.id), skip = d.skip || (d.skip = this.followers(d, o)), fig = S.figOf(o.id), s = cam.project(raw), R = this.touches && this.touches.size ? 15 : 10;
      const eps = 1e-7 * (1 + V.len(raw)), b = line && V.add(raw, line);
      const can = (p) => (line ? G.distPointLine(p, raw, b) < eps : plane ? Math.abs(V.dot(plane.n, V.sub(p, plane.o))) < eps : true);
      const px = (p) => { const z = cam.project(p); return Math.hypot(z[0] - s[0], z[1] - s[1]); };
      let best = null, top = Infinity;
      const put = (x, pos, lim, text) => { const r = px(pos); if (!(r < lim) || !can(pos)) return; const c = r + (V.dist(pos, raw) * cam.scale > r + 3 ? 4 : 0); if (c < top) { top = c; best = { id: x.id, pos, text: text || this.shortName(x.id) }; } }; // 画面上一样近时，取真正离得近的
      const list = S.objects.filter((x) => x.v && !x.err && !x.hidden && !skip.has(x.id) && S.figOf(x.id) === fig && this.pickable(x.id));
      for (const x of list) if (x.type === 'point') put(x, x.v, R);
      if (best) return best;
      for (const x of list) {
        if (SG.LINE_TYPES.has(x.type)) {
          if (o.def.kind === 'onLine' && V.len(V.cross(V.norm(V.sub(x.v.b, x.v.a)), line)) < 1e-9) continue; // 自己所在的线
          const A = x.v.a, D = V.sub(x.v.b, A), inside = (t) => (x.type === 'line' || t >= -1e-9) && (x.type !== 'segment' || t <= 1 + 1e-9);
          if (line) { const r = G.lineLine(raw, b, A, x.v.b); if (!r.parallel && inside(r.t)) put(x, r.q, R); continue; }
          if (plane && Math.abs(V.dot(plane.n, V.norm(D))) > 1e-9) { const r = G.linePlane(A, x.v.b, plane); if (r && inside(r.t)) put(x, r.p, R); continue; }
          const a2 = cam.project(A), b2 = cam.project(x.v.b), L = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
          if (L < 3) continue;
          let t = ((s[0] - a2[0]) * (b2[0] - a2[0]) + (s[1] - a2[1]) * (b2[1] - a2[1])) / (L * L);
          if (x.type === 'segment') t = Math.max(0, Math.min(1, t)); else if (x.type === 'ray') t = Math.max(0, t);
          const half = x.type === 'segment' && Math.abs(t - 0.5) * L < 7;
          put(x, V.addScaled(A, D, half ? 0.5 : t), R * 0.8, half ? this.shortName(x.id) + ' 的中点' : '');
        } else if (x.type === 'circle' && !line && x.v.r > 0) {
          const C = x.v, on = (g) => V.add(C.c, V.add(V.scale(C.u, C.r * Math.cos(g)), V.scale(C.v, C.r * Math.sin(g))));
          let g = 0, m = Infinity, w = Math.PI / 36;
          for (let i = 0; i < 72; i++) { const r = px(on(i * w)); if (r < m) { m = r; g = i * w; } }
          if (m < 60) { for (let i = 0; i < 24; i++) { w /= 2; const l = px(on(g - w)), r = px(on(g + w)); if (l < m && l <= r) { m = l; g -= w; } else if (r < m) { m = r; g += w; } } put(x, on(g), R * 0.8); }
        }
      }
      return best;
    }
    /** 鼠标处在球面上的方向（前半球；在球外则取轮廓上最近处） */
    sphereDir(x, y, c, R) {
      const r = this.cam.ray(x, y);
      const oc = V.sub(r.o, c);
      const b = V.dot(oc, r.d), cc = V.len2(oc) - R * R;
      const disc = b * b - cc;
      if (disc >= 0) return V.norm(V.sub(V.addScaled(r.o, r.d, -b + Math.sqrt(disc)), c));
      const q = V.addScaled(r.o, r.d, -b);
      return V.norm(V.sub(q, c));
    }
    // ------------------------------------------------------------ 点只沿某个方向移动
    canDir(o) { return this.canDrag(o) && ['free', 'offset', 'onPlane', 'solidVertex'].includes(o.def.kind); }
    /** 该点设定的方向（单位向量）；没有设定、线已删除时为 null */
    dirVec(o) {
      const d = this.dirs.get(o.id), l = d && d.line && this.S.map.get(d.line);
      if (!d) return null;
      if (d.axis) return { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[d.axis].slice();
      if (!l || !l.v || l.err) { this.dirs.delete(o.id); return null; }
      const v = V.sub(l.v.b, l.v.a);
      return V.len(v) > 1e-9 ? V.norm(v) : null;
    }
    setDir(o, d) {
      this.pickDir = null;
      if (d) this.dirs.set(o.id, d); else this.dirs.delete(o.id);
      this.showDir(o);
      this.app.emit('dir');
      this.app.render();
      this.updateStatus();
    }
    /** 右侧的小面板：点能怎么移动。拖动一开始就出现，松手后留着，点别处或 ✕ 才消失 */
    showDir(o) {
      this.dirSel = this.app.sel.join();
      if (!this.canDir(o)) { this.hideDir(); return; }
      let el = this.dirEl;
      if (!el) {
        el = this.dirEl = h('div', { id: 'dirpanel' });
        el.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.app.canvas.parentElement.appendChild(el);
      }
      const d = this.dirs.get(o.id), v = this.dirVec(o), l = v && d.line && this.S.map.get(d.line);
      const key = [o.id, o.name, v && JSON.stringify(d), l && this.S.displayName(l), this.pickDir, this.app.view.magnet !== false].join();
      if (this.dirFor === o.id && el._key === key) return;
      this.dirFor = o.id;
      el._key = key;
      const so = o.def.kind === 'solidVertex' ? this.S.map.get(o.def.solid) : null;
      const B = (label, on, fn, title) => h('button', { class: on ? 'on' : '', title: title || '', onclick: fn }, label);
      el.innerHTML = '';
      el.append(h('div', { class: 'hd' }, h('b', { html: '移动 ' + UI.nameHTML(so ? this.S.displayName(so) : o.name) }), h('button', { class: 'x', title: '关掉（已选的方向仍然有效）', onclick: () => this.hideDir() }, '✕')),
        B('随手移动', !v && !this.pickDir, () => this.setDir(o, null), '跟着手指走，和平时一样'),
        ...['x', 'y', 'z'].map((a) => B('只沿 ' + a + ' 轴', !!v && d.axis === a, () => this.setDir(o, { axis: a }))),
        B(this.pickDir ? '请点一条线…' : l ? '平行于 ' + this.S.displayName(l) : '平行于一条线…', !!l || !!this.pickDir, () => { this.pickDir = this.pickDir ? null : o.id; this.showDir(o); if (this.pickDir) UI.toast('在图上点一条线，' + (o.name || '这个点') + ' 就只能沿平行于它的方向移动', '', 4000); }, '在图上点一条线作为方向'));
      el.append(h('label', { class: 'mag', title: '拖到别的点、线附近时自动停到上面。按住 Alt 可以临时不吸附' }, h('input', { type: 'checkbox', checked: this.app.view.magnet !== false, onchange: (e) => this.setMagnet(e.target.checked) }), '自动吸附'));
      el.classList.remove('hidden');
      if (SG.Motion && SG.Motion.place) SG.Motion.place();
    }
    setMagnet(on) { this.app.view.magnet = on; this.app.saveSettings(); this.app.emit('magnet'); const o = this.dirFor && this.S.map.get(this.dirFor); if (o) this.showDir(o); }
    hideDir() { this.pickDir = null; if (this.dirFor) { this.dirFor = null; this.dirEl._key = null; this.dirEl.classList.add('hidden'); this.app.render(); } }
    /** 给文字换一个跟随的对象：接下来在图上点一下 */
    startHang(id) {
      if (this.app.ink && this.app.ink.on) this.app.ink.setOn(false);
      this.setTool('select');
      this.app.select([id]);
      this.pickHang = id;
      this.updateStatus();
      UI.toast('点一下要跟随的图形（点、线、面都行），文字位置不变', '', 4000);
    }
    endHang(x, y) {
      const app = this.app, o = this.S.map.get(this.pickHang);
      if (!o) { this.pickHang = null; this.updateStatus(); return; }
      const to = SG.TextUI.hangPlan(app, o, x, y);
      if (!to) { this.flash('这里没有能跟随的图形，请点在图形上（Esc 取消）'); return; }
      this.pickHang = null;
      app.change('文字跟随', to.run);
      app.select([o.id]);
      const f = this.S.figOf(to.id);
      if (f) app.figs.flash(f);
      this.updateStatus();
      UI.toast('好了：' + SG.TextUI.where(app, o), 'ok');
    }
    /** 选中截面图：在原图里闪一下它取自哪个面。look：原图不在画面里时挪过去 */
    showSource(o, look) {
      const g = SG.Flat.origin(this.S, o);
      this._src = g && { id: o.id, t: performance.now() };
      if (look && g) this.app.reveal([g.id]);
      this.app.render();
    }
    drawSource(ctx) {
      const s = this._src, o = s && this.S.map.get(s.id);
      if (!o || o.hidden || this.app.sel.length !== 1 || this.app.sel[0] !== s.id) { this._src = null; return; }
      const g = SG.Flat.origin(this.S, o);
      if (!g) return;
      const k = (performance.now() - s.t) / 1000, go = k < 2.1, a = go ? 0.5 - 0.5 * Math.cos((k / 0.7) * 2 * Math.PI) : 0.35; // 闪三下，之后留一圈淡的，直到不选它
      const c = this.app.figs.camOf(g.id), P = (l) => l.map((p) => c.project(p)), path = (l) => { ctx.beginPath(); l.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); };
      ctx.save(); ctx.lineJoin = ctx.lineCap = 'round'; ctx.fillStyle = ctx.strokeStyle = '#f0640a';
      ctx.globalAlpha = 0.5 * a; for (const f of g.fills) { path(P(f)); ctx.fill(); }
      ctx.globalAlpha = 0.25 + 0.75 * a; ctx.lineWidth = go ? 2 + 2 * a : 2; for (const l of g.lines) { path(P(l)); ctx.stroke(); }
      const name = SG.Flat.source(o);
      if (name && !o.def.cap) { // 截面图旁边写明取自哪里
        const q = SG.Flat.corners(o).map((p) => this.app.figs.camOf(o.id).project(p)), x = (Math.min(...q.map((p) => p[0])) + Math.max(...q.map((p) => p[0]))) / 2, parts = SG.Renderer.parseText('取自 ' + name);
        ctx.globalAlpha = 1; ctx.font = '600 13px "Sogeo Sans", "PingFang SC", "Microsoft YaHei", sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        const F = (p) => { ctx.font = (p.sub ? '600 10px' : '600 13px') + ' "Sogeo Sans", "PingFang SC", "Microsoft YaHei", sans-serif'; }, W = parts.reduce((n, p) => { F(p); return n + ctx.measureText(p.t).width; }, 0);
        let X = Math.max(12, Math.min(this.app.canvas.clientWidth - W - 12, x - W / 2)); const lo = Math.max(...q.map((p) => p[1])) + 36, Y = lo < this.app.canvas.clientHeight - 20 ? lo : Math.max(20, Math.min(...q.map((p) => p[1])) - 44);
        ctx.fillStyle = '#c2500a'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(X - 9, Y - 12, W + 18, 24, 12) : ctx.rect(X - 9, Y - 12, W + 18, 24); ctx.fill();
        ctx.fillStyle = '#fff'; for (const p of parts) { F(p); ctx.fillText(p.t, X, Y + (p.sub ? 4 : 0)); X += ctx.measureText(p.t).width; }
      }
      ctx.restore();
      if (go) this.app.render();
    }
    /** 画布最上层：移动方向的参考线、截面图的缩放框 */
    overlay(ctx) {
      this.drawSource(ctx);
      const mg = this.drag && this.drag.kind === 'point' && this.drag.mag;
      if (mg) { // 吸附住了：画个圈
        const p = this.app.figs.camOf(this.drag.id).project(mg.pos);
        ctx.save(); ctx.strokeStyle = '#2f6beb'; ctx.lineWidth = 2; ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(p[0], p[1], 10, 0, 7); ctx.stroke(); ctx.globalAlpha = 0.16; ctx.fillStyle = '#2f6beb'; ctx.fill(); ctx.restore();
      }
      const S = this.S, o = this.dirFor && S.map.get(this.dirFor), v = o && o.v && this.dirVec(o);
      if (v) {
        const cam = this.app.figs.camOf(o.id), p = cam.project(o.v), s = cam.worldDirToScreen(v), l = Math.hypot(s[0], s[1]);
        if (l > 1) {
          const k = 2500 / l;
          ctx.save(); ctx.strokeStyle = '#e8590c'; ctx.globalAlpha = 0.75; ctx.lineWidth = 1.3; ctx.setLineDash([7, 5]);
          ctx.beginPath(); ctx.moveTo(p[0] - s[0] * k, p[1] - s[1] * k); ctx.lineTo(p[0] + s[0] * k, p[1] + s[1] * k); ctx.stroke(); ctx.restore();
        }
      }
      const b = this.resizeBox();
      if (b) {
        ctx.save(); ctx.strokeStyle = '#1f6fd1'; ctx.fillStyle = '#fff'; ctx.lineWidth = 1.6;
        ctx.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
        for (const [x, y] of [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]) { ctx.beginPath(); ctx.arc(x, y, 7.5, 0, 7); ctx.fill(); ctx.stroke(); }
        ctx.restore();
      }
    }

    // ------------------------------------------------------------ 截面图单独放大缩小
    setResize(id) { this.resize = id; this.app.emit('select'); this.app.render(); if (id) UI.toast('拖四个角上的圆点，可以按比例放大缩小'); }
    resizeBox() {
      const o = this.resize && this.S.map.get(this.resize);
      if (!o || !o.v || o.hidden || !this.app.sel.includes(o.id)) { this.resize = null; return null; }
      const cam = this.app.figs.camOf(o.id), P = SG.Flat.corners(o).map((p) => cam.project(p)), X = P.map((p) => p[0]), Y = P.map((p) => p[1]);
      return [Math.min(...X) - 22, Math.min(...Y) - 22, Math.max(...X) + 22, Math.max(...Y) + 22];
    }
    resizeAt(x, y, touch) {
      const b = this.resizeBox();
      if (!b || ![[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].some((c) => Math.hypot(c[0] - x, c[1] - y) < (touch ? 28 : 16))) return null;
      const o = this.S.map.get(this.resize), c = this.app.figs.camOf(o.id).project(o.v.pos);
      return { kind: 'resize', id: o.id, c, r: Math.max(12, Math.hypot(x - c[0], y - c[1])), k: o.def.k || 1, snap: this.app.snapshot() };
    }
    resizeTo(d, x, y) {
      let k = d.k * (Math.hypot(x - d.c[0], y - d.c[1]) / d.r);
      if (Math.abs(k - 1) < 0.04) k = 1; // 吸附到和原图一样大
      SG.Flat.scale(this.S, this.S.map.get(d.id), k);
      d.moved = true;
      this.app.live();
      this.updateStatus('大小 ' + Math.round(k * 100) + '%');
    }
    endDrag() {
      const d = this.drag;
      this.drag = null;
      if (d && d.moved && d.snap) { this.app.pushUndo(d.snap); this.app.afterChange(); }
    }

    // ------------------------------------------------------------ 事件绑定
    bind() {
      const cv = this.app.canvas;
      const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      this.bar = h('div', { id: 'pickbar', class: 'hidden' });
      this.bar.addEventListener('pointerdown', (e) => e.stopPropagation());
      if (cv.parentElement) cv.parentElement.appendChild(this.bar);
      this.app.on('select', () => {
        this.syncBar();
        const s = this.app.selected();
        if (s.length === 1 && s[0].type === 'flat') { if (!this._src || this._src.id !== s[0].id) this.showSource(s[0]); } else this._src = null;
        if (s.length === 1 && s[0].type === 'point' && this.canDir(s[0]) && this.toolId === 'select') { if (!this.pickDir) this.showDir(s[0]); } else if (s.length && !this.pickDir && !(this.dirFor && this.dirSel === this.app.sel.join())) this.hideDir(); // 选中的没换（例如选着一个面去拖点，松手时刷新了一下）就不收
      });
      this.app.on('change', () => {
        this.syncBar();
        if (this.dirFor) { const o = this.S.map.get(this.dirFor); if (o && o.v) this.showDir(o); else this.hideDir(); }
        // 已选的对象被删掉了（例如撤销）：重新开始这个工具
        if (!this._back && this.picked.flat().concat(this.partial).some((id) => !this.S.map.has(id))) this.reset();
      });
      this.app.on('camera', () => { if (this.layer) this.clearLayer(); });
      const cancelLong = () => { clearTimeout(this._lpT); this._lpT = null; };

      cv.addEventListener('contextmenu', (e) => e.preventDefault());
      // 触屏：记录所有手指，两指时进入"捏合缩放 / 双指平移"
      this.touches = new Map();
      const pinchState = () => {
        const [a, b] = Array.from(this.touches.values());
        return { dist: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
      };
      const endTouch = (e) => {
        if (e.pointerType !== 'touch') return false;
        this.touches.delete(e.pointerId);
        if (this.drag && this.drag.kind === 'pinch') {
          if (this.touches.size < 2) { this.drag = null; this.down = null; this.app.autosave(); }
          return true;
        }
        return false;
      };
      cv.addEventListener('pointerdown', (e) => {
        cv.setPointerCapture(e.pointerId);
        const [x, y] = pos(e);
        if (e.pointerType === 'touch') {
          this.touches.set(e.pointerId, [x, y]);
          if (this.touches.size >= 2) {
            // 第二根手指按下：放弃单指操作（已拖动的点照常保存），开始双指手势
            const d = this.drag;
            cancelLong();
            if (d && d.kind === 'point' && !d.pending) this.endDrag();
            if (d && d.kind === 'lasso') this.app.preview = [];
            this.drag = Object.assign({ kind: 'pinch' }, pinchState());
            this.down = null;
            return;
          }
        }
        this.down = { x, y, button: e.button, shift: e.shiftKey, t: Date.now(), moved: false };
        cancelLong();
        if (e.button === 0 && this.toolId === 'lassoSel') { this.drag = { kind: 'lasso', pts: [[x, y]], add: e.shiftKey }; return; }
        if (e.button === 0 && !e.shiftKey) {
          // 长按：弹出这里的全部对象
          const down = this.down, cx = e.clientX, cy = e.clientY;
          this._lpT = setTimeout(() => {
            this._lpT = null;
            if (this.down !== down || down.moved || (this.drag && this.drag.kind === 'label')) return;
            down.long = true;
            this.drag = null;
            this.openMenu(x, y, { clientX: cx, clientY: cy, shiftKey: false, altKey: false });
          }, 550);
        }
        if (e.button === 1 || (e.button === 0 && e.shiftKey && this.toolId !== 'select') || (e.button === 2 && e.shiftKey)) { this.drag = { kind: 'pan', x, y }; return; }
        if (e.button === 2) {
          if (this.tool && this.tool.variadic && this.picked.length) { this.finishVariadic(); this.down = null; return; }
          this.drag = { kind: 'rotate', x, y }; return;
        }
        if (this.toolId === 'select' || this.toolId === 'text') {
          const text = this.toolId === 'text', g = !text && this.resizeAt(x, y, e.pointerType === 'touch');
          if (g) { this.drag = g; return; }
          const hh = this.hitAll(x, y);
          // 点在文字框内时优先选文字（除非正好点在某个点上）
          if (hh.label && !this.pickHang && (!hh.point || hh.pointDist > 5)) {
            const o = this.S.map.get(hh.label);
            const lb = o && (this.app.dl.labels || []).find((it) => it.k === 'text' && (hh.labelVia ? it.id === hh.labelVia && it.of === o.id : it.id === o.id));
            if (o) { this.drag = { kind: 'label', via: hh.labelVia, still: !text, id: o.id, x, y, lx: lb ? lb.x : null, ly: lb ? lb.y : null, touch: e.pointerType === 'touch', snap: this.app.snapshot() }; return; }
          }
          const o = !text && hh.point && this.S.map.get(hh.point);
          if (o && !this.pickDir && !this.pickHang && this.canDrag(o)) { this.startDrag(o, x, y); this.drag.pending = true; return; }
        }
        this.drag = { kind: 'rotate', x, y, pending: true };
      });
      cv.addEventListener('pointermove', (e) => {
        const [x, y] = pos(e);
        this.mouse = [x, y];
        if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) this.touches.set(e.pointerId, [x, y]);
        const d = this.drag;
        if (d && d.kind === 'pinch') {
          if (this.touches.size < 2) return;
          const st = pinchState();
          this.cam.panX += st.mid[0] - d.mid[0];
          this.cam.panY += st.mid[1] - d.mid[1];
          this.zoomAt(st.mid[0], st.mid[1], st.dist / d.dist);
          d.dist = st.dist; d.mid = st.mid;
          return;
        }
        if (this.down && Math.hypot(x - this.down.x, y - this.down.y) > (e.pointerType === 'touch' ? 8 : 3)) { this.down.moved = true; cancelLong(); }
        if (!d) { this.hoverAt(x, y, e); return; }
        if (d.pending && !(this.down && this.down.moved)) return;
        d.pending = false;
        if (d.kind === 'lasso') {
          const l = d.pts[d.pts.length - 1];
          if (Math.hypot(x - l[0], y - l[1]) > 2) d.pts.push([x, y]);
          this.app.preview = [{ type: 'lasso', pts: d.pts }];
          this.app.render();
          return;
        }
        if (d.kind === 'rotate') {
          if (!d.go) {
            d.go = true;
            const F = this.app.figs, id = this.down && F.pick(this.down.x, this.down.y), f = id && F.S.fig(id);
            if (f && f.flat) { // 截面图不能转，拖动就是挪位置
              Object.assign(d, { kind: 'fig', id, snap: this.app.snapshot(), p0: F.centers().find(([i]) => i === id)[1], sx: this.down.x, sy: this.down.y });
              F.flash(id);
            } else if (id) F.setCur(id);
          }
          if (d.kind === 'fig') { this.moveFig(d, x, y); return; } // 手按在哪个图形上，就转哪个；转的过程中不再换
          let dx = x - d.x, dy = y - d.y;
          // 方向锁定：先判断这一下主要是横向还是竖向滑动，之后只按该方向旋转
          if (this.app.rotLockOn()) {
            if (!d.axis) {
              if (d.sx == null) { d.sx = this.down ? this.down.x : x; d.sy = this.down ? this.down.y : y; }
              const tx = x - d.sx, ty = y - d.sy;
              if (Math.hypot(tx, ty) < 8) return;
              d.axis = Math.abs(tx) >= Math.abs(ty) ? 'h' : 'v';
            }
            if (d.axis === 'h') dy = 0; else dx = 0;
          }
          d.x = x; d.y = y;
          this.app.rotateView(-dx * 0.4, dy * 0.4);
        } else if (d.kind === 'resize') {
          this.resizeTo(d, x, y);
        } else if (d.kind === 'fig') {
          this.moveFig(d, x, y);
        } else if (d.kind === 'pan') {
          this.cam.panX += x - d.x; this.cam.panY += y - d.y;
          d.x = x; d.y = y;
          this.app.render();
        } else if (d.kind === 'point') {
          this.dragTo(x, y, e);
        } else if (d.kind === 'label') {
          // 移动超过一定距离才算拖动文字，否则松开时当作单击（弹出菜单）
          if (!d.moved && Math.hypot(x - d.x, y - d.y) < (d.touch ? 10 : 5)) return;
          if (d.still) { Object.assign(d, { kind: 'rotate', x, y }); cancelLong(); return; } // 只有选了"文字"工具才能挪标签和文字，平时按在上面拖就是转图
          const o = this.S.map.get(d.id);
          const via = d.via && this.S.map.get(d.via);
          if (via) { if (d.lx != null) { SG.Flat.moveLabel(via, d.id, d.lx + x - d.x, d.ly + y - d.y, this.app.figs.camOf(via.id)); d.moved = true; this.app.render(); } return; }
          if (d.lx != null && SG.TextUI.moveTo(this.app, o, d.lx + x - d.x, d.ly + y - d.y)) { d.moved = true; this.app.render(); return; }
          const anchor = o.type === 'measure' ? o.v.at : o.type === 'mark' ? o.v && o.v.p : o.v;
          if (anchor && Array.isArray(anchor) && d.lx != null) {
            // 文字随手指 / 鼠标平移，不会跳到光标处
            const p = this.app.figs.camOf(o.id).project(anchor);
            o.style.labelOffset = [d.lx + x - d.x - p[0], d.ly + y - d.y - p[1]];
            d.moved = true;
            this.app.render();
          }
        }
      });
      cv.addEventListener('pointercancel', (e) => { cancelLong(); endTouch(e); if (!this.touches.size) { this.drag = null; this.down = null; } });
      cv.addEventListener('pointerup', (e) => {
        cancelLong();
        if (endTouch(e)) return;
        const [x, y] = pos(e);
        const d = this.drag;
        const down = this.down;
        this.drag = null;
        this.down = null;
        if (d && d.kind === 'point' && !d.pending) { this.drag = d; this.endDrag(); return; }
        if (d && d.kind === 'resize') { if (d.moved) { this.app.pushUndo(d.snap); this.app.afterChange(); } return; }
        if (d && d.kind === 'fig') { this.app.pushUndo(d.snap); this.app.afterChange(); return; }
        if (d && d.kind === 'lasso') { this.app.preview = []; if (d.pts.length > 3) this.lassoSelect(d.pts, d.add); else this.clickSelect(x, y, e); return; }
        if (d && d.kind === 'label') {
          if (d.moved) { this.app.pushUndo(d.snap); this.app.afterChange(); }
          else if (this.toolId === 'text' && SG.TextUI.editHere(this.app, d.id, d.via ? { p: [d.lx || x, d.ly || y], via: d.via } : null)) { /* 文字工具里：点了直接改 */ }
          else { this.app.select(d.id); if (SG.TextUI) SG.TextUI.labelMenu(this.app, d.id, e.clientX, e.clientY); }
          return;
        }
        if (down && down.long) return; // 长按已弹出列表
        if (d && d.kind === 'rotate' && down && !down.moved && down.button === 2) { this.openMenu(x, y, e); return; } // 右键单击
        if (d && (d.kind === 'rotate' || d.kind === 'pan') && !d.pending) { this.app.autosave(); return; }
        if (!down || down.moved || down.button !== 0) return;
        if (this.toolId === 'select') this.clickSelect(x, y, e);
        else this.toolClick(x, y, e);
      });
      cv.addEventListener('dblclick', (e) => {
        const [x, y] = pos(e);
        if (this.tool && this.tool.variadic) { this.finishVariadic(); return; }
        if (this.toolId === 'select') {
          const hh = this.hitAll(x, y);
          const id = hh.line || hh.face || hh.point;
          const o = id && this.S.map.get(id);
          const pid = o && (o.parent || (o.def.kind === 'solidVertex' ? o.def.solid : null));
          if (pid && this.S.map.get(pid)) this.app.select(pid);
        }
      });
      cv.addEventListener('pointerleave', () => { this.app.hover = null; this.app.preview = []; this.app.render(); });
      cv.addEventListener('wheel', (e) => {
        e.preventDefault();
        const [x, y] = pos(e);
        this.zoomAt(x, y, Math.exp(-e.deltaY * 0.0015));
      }, { passive: false });

      window.addEventListener('keydown', (e) => this.onKey(e));
    }
    moveFig(d, x, y) { this.app.figs.settle(); this.app.figs.keep([[d.id, [d.p0[0] + x - d.sx, d.p0[1] + y - d.sy]]]); this.app.render(); }
    zoomAt(x, y, f) {
      const cam = this.cam;
      const ns = Math.max(3, Math.min(2000, cam.scale * f));
      f = ns / cam.scale;
      const cx = cam.cx, cy = cam.cy;
      cam.scale = ns;
      cam.panX += (x - cx) * (1 - f);
      cam.panY += (y - cy) * (1 - f);
      this.app.render();
    }
    // ------------------------------------------------------------ 圈选
    /** 对象上用来判断是否在圈内的点（三维） */
    samples(o) {
      const v = o.v, ring = (c, u, w, r) => Array.from({ length: 16 }, (_, i) => V.add(c, V.add(V.scale(u, r * Math.cos(i * Math.PI / 8)), V.scale(w, r * Math.sin(i * Math.PI / 8)))));
      switch (o.type) {
        case 'point': return [v];
        case 'segment': case 'line': case 'ray': return [v.a, v.b];
        case 'polygon': return v.pts;
        case 'plane': return SG.Renderer.planeCorners(v, o.style.size);
        case 'circle': return ring(v.c, v.u, v.v, v.r);
        case 'sphere': { const cam = this.app.figs.camOf(o.id); return ring(v.c, cam.a1, cam.a2, v.r); }
        case 'solid': {
          if (v.curved) { const c = v.curved, u = V.anyPerp(c.n), w = V.cross(c.n, u); return ring(c.c0, u, w, c.r1).concat(ring(c.c1, u, w, c.r2)); }
          return (o.verts || []).map((id) => this.S.map.get(id)).filter((p) => p && p.v).map((p) => p.v);
        }
        case 'curve': return v.runs.flat();
        case 'surface': return v.P;
        case 'flat': return SG.Flat.corners(o);
        case 'measure': return v.at ? [v.at] : [];
        case 'mark': return v.p ? [v.p] : v.o ? [v.o] : [];
        default: return [];
      }
    }
    /** 选中圈内的全部对象：要整个都在圈里才算；锁定的图形单独记下，可以解锁 */
    lassoSelect(poly, add) {
      const S = this.S, app = this.app, o = this.opts.lassoSel || {};
      const kind = (t) => (t === 'point' ? 'pt' : SG.LINE_TYPES.has(t) || t === 'circle' || t === 'curve' ? 'ln' : t === 'polygon' || t === 'plane' ? 'fc' : t === 'solid' || t === 'sphere' || t === 'surface' ? 'sd' : null);
      const ids = [];
      for (const x of S.objects) {
        if (!x.v || x.err || x.hidden || !this.pickable(x.id)) continue;
        const par = x.parent && S.map.get(x.parent);
        if (par && par.hidden) continue;
        const k = kind(x.type);
        if (k && o[k] === false) continue;
        const ps = this.samples(x), cam = app.figs.camOf(x.id);
        if (ps.length && ps.every((p) => G.pointInPoly2(cam.project(p), poly))) ids.push(x.id);
      }
      const pins = app.figs.multi ? app.figs.inside(poly).filter((id) => S.fig(id).pin) : [];
      const old = add ? app.sel.slice() : [];
      this.pinSel = pins;
      app.select([...new Set(old.concat(ids))]);
      if (!ids.length && !pins.length) { UI.toast('圈里没有完整的对象，圈大一点再试'); return; }
      this.afterUse();
    }
    clickSelect(x, y, e) {
      this.pinSel = [];
      if (this.pickHang) { this.endHang(x, y); return; }
      if (this.pickDir) { // 正在给某个点选"平行于哪条线"
        const o = this.S.map.get(this.pickDir), l = this.candidates(x, y).find((c) => c.kind === 'line' && SG.LINE_TYPES.has(this.S.map.get(c.id).type));
        if (!l) { this.flash('这里没有直线，请点一条线（Esc 取消）'); return; }
        if (o) this.setDir(o, { line: l.id });
        return;
      }
      const list = this.candidates(x, y).map((c) => c.id);
      const add = this.multi || e.shiftKey || e.ctrlKey || e.metaKey;
      if (!list.length) {
        if (!add) { this.app.select([]); this.clearLayer(); this.hideDir(); }
        this.updateStatus();
        return;
      }
      this.app.fresh = null; // 自己点中的，不算"刚建好自动选中"
      this.app.select(list[0], add);
      if (list.length > 1 && this.app.sel.includes(list[0])) this.setLayer({ mode: 'select', x, y, list, idx: 0 });
      else this.setLayer({ mode: 'select', x, y, list: [list[0]], idx: 0 });
      this.updateStatus();
    }

    // ------------------------------------------------------------ 下一层、多选（画布上的小按钮条）
    setLayer(L) { this.layer = L; this.syncBar(); }
    clearLayer() { this.layer = null; this.syncBar(); }
    /** 切换到下一层：选择时换成下一层的对象；新建点时把刚建的点移到下一层的面上 */
    nextLayer() {
      const L = this.layer, app = this.app;
      if (!L) return;
      if (L.onNext) {
        L.idx = (L.idx + 1) % L.list.length;
        L.onNext(L.list[L.idx], L.idx);
      } else if (L.mode === 'select') {
        const prev = L.list[L.idx];
        L.idx = (L.idx + 1) % L.list.length;
        const id = L.list[L.idx];
        const sel = app.sel.slice();
        const i = sel.indexOf(prev);
        if (i >= 0) sel.splice(i, 1);
        if (!sel.includes(id)) sel.push(id);
        app.select(sel);
      } else {
        const o = this.S.map.get(L.pointId);
        if (!o) { this.clearLayer(); return; }
        L.idx = (L.idx + 1) % L.snaps.length;
        const r = this.snapDef(L.snaps[L.idx]);
        app.change('换到下一层', () => { o.def = r.def; o.locked = !!r.opts.locked; });
      }
      this.syncBar();
    }
    layerText() {
      const L = this.layer;
      if (!L) return '';
      if (L.mode !== 'create') return this.shortName(L.list[L.idx]);
      const sn = L.snaps[L.idx];
      return sn.kind === 'onFace' ? '在' + this.shortName(sn.ref) + '上' : sn.text;
    }
    syncBar() {
      const bar = this.bar;
      if (!bar) return;
      const app = this.app, L = this.layer;
      if (L && L.mode === 'create' && !this.S.map.has(L.pointId)) this.layer = null;
      if (L && L.mode === 'select' && !L.list.some((id) => app.sel.includes(id))) this.layer = null;
      const sel = (this.toolId === 'select' || this.toolId === 'lassoSel') && app.sel.length > 0;
      if (!sel) this.multi = false;
      const showLayer = this.layer && (this.layer.mode === 'create' ? this.layer.snaps.length : this.layer.list.length) > 1;
      bar.innerHTML = '';
      if (!showLayer && !sel) { bar.classList.add('hidden'); return; }
      const n = showLayer ? (this.layer.mode === 'create' ? this.layer.snaps.length : this.layer.list.length) : 0;
      if (showLayer) {
        bar.appendChild(h('button', { class: 'nl', onclick: () => this.nextLayer() }, '⇣ 下一层'));
        bar.appendChild(h('span', { class: 'lt' }, (this.layer.idx + 1) + '/' + n + '　' + this.layerText()));
      }
      if (sel) bar.appendChild(h('button', { class: 'mt' + (this.multi ? ' on' : ''), title: '打开后，单击对象加入选择，再次单击已选对象把它去掉', onclick: () => { this.multi = !this.multi; this.syncBar(); this.updateStatus(); } }, this.multi ? '多选 ✓' : '多选'));
      bar.classList.remove('hidden'); // 固定在画布上方居中，不挡住接下来要点的位置
    }

    // ------------------------------------------------------------ 长按 / 右键：候选列表
    menuOptions(x, y, ev) {
      const list = this.candidates(x, y);
      const opts = [];
      if (this.toolId === 'select') {
        list.forEach((c, i) => opts.push({ id: c.id, label: this.shortName(c.id), run: () => {
          this.app.select(c.id, this.multi || ev.shiftKey);
          this.setLayer({ mode: 'select', x, y, list: list.map((d) => d.id), idx: i });
        } }));
        return opts;
      }
      const input = this.currentInput();
      if (this.tool && this.tool.anchors) { // 文字：跟随这里的某个点、线，或固定位置
        const none = { point: null, line: null, face: null, sphere: null, label: null };
        for (const c of list) if (c.kind === 'point' || (c.kind === 'line' && SG.LINE_TYPES.has(this.S.map.get(c.id).type))) opts.push({ id: c.id, label: '跟随 ' + this.shortName(c.id), run: () => this.toolClick(x, y, ev, { hits: Object.assign({}, none, { [c.kind]: c.id }) }) });
        opts.push({ id: null, label: '写在平面上（不跟着转）', run: () => this.toolClick(x, y, ev, { hits: none, page: true }) });
        return opts;
      }
      if (!input || (this.tool && this.tool.click)) return opts;
      const empty = { point: null, line: null, face: null, sphere: null, label: null };
      const ps = this.pickOptions(x, y, ev, input);
      ps.forEach((o) => { if (!this.usedPick(o.r)) opts.push({ id: o.id, label: this.shortName(o.id), run: () => this.toolClick(x, y, ev, { hits: o.hits, opts: ps }) }); });
      const rc = this.accept(input, empty, x, y, ev);
      if (rc && rc.create) {
        for (const sn of this.snapsAt(x, y)) {
          const ref = sn.ref || sn.circle || sn.sphere || sn.curve || null;
          const lineId = sn.kind === 'onLine' ? list.find((c) => c.kind === 'line' && (this.S.map.get(c.id) || {}).def.a === sn.a && this.S.map.get(c.id).def.b === sn.b) : null;
          opts.push({ id: ref || (lineId && lineId.id), label: '新建点：' + (sn.kind === 'onFace' ? '在' + this.shortName(sn.ref) + '上' : sn.text), run: () => this.toolClick(x, y, ev, { hits: empty, sn }) });
        }
      }
      return opts;
    }
    openMenu(x, y, ev) {
      this.closeMenu();
      const opts = this.menuOptions(x, y, ev);
      if (!opts.length) { this.flash('这里没有可选的对象'); return; }
      const app = this.app;
      const setHover = (id) => { app.hover = id || null; app.render(); };
      const m = h('div', { class: 'pickmenu' }, h('div', { class: 'pm-t' }, '这里的对象（从外到内）'),
        opts.map((o) => {
          const b = h('button', { onclick: () => { this.closeMenu(); o.run(); } }, o.label);
          b.addEventListener('pointerenter', () => setHover(o.id));
          b.addEventListener('pointerleave', () => setHover(null));
          return b;
        }));
      // 手指在列表上滑动时也高亮对应对象
      m.addEventListener('pointermove', (e) => { const b = document.elementFromPoint(e.clientX, e.clientY); const i = b && b.closest ? [...m.querySelectorAll('button')].indexOf(b.closest('button')) : -1; if (i >= 0) setHover(opts[i].id); });
      document.body.appendChild(m);
      const W = window.innerWidth, H = window.innerHeight;
      let left = ev.clientX + 8, top = ev.clientY + 8;
      if (left + m.offsetWidth > W - 8) left = Math.max(8, W - 8 - m.offsetWidth);
      if (top + m.offsetHeight > H - 8) top = Math.max(8, ev.clientY - 8 - m.offsetHeight);
      m.style.left = left + 'px'; m.style.top = top + 'px';
      this.menu = m;
      if (opts[0].id) setHover(opts[0].id);
      const off = (e) => { if (this.menu === m && !m.contains(e.target)) this.closeMenu(); };
      this._menuOff = off;
      setTimeout(() => { if (this.menu === m) document.addEventListener('pointerdown', off, true); }, 0);
    }
    closeMenu() {
      if (!this.menu) return;
      this.menu.remove();
      this.menu = null;
      document.removeEventListener('pointerdown', this._menuOff, true);
      this.app.hover = null;
      this.app.render();
    }

    onKey(e) {
      const tag = (e.target && e.target.tagName) || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      if (!document.getElementById('modal').classList.contains('hidden')) return;
      const app = this.app;
      const k = e.key;
      if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'Z')) { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); return; }
      if ((e.ctrlKey || e.metaKey) && (k === 'y' || k === 'Y')) { e.preventDefault(); app.redo(); return; }
      if ((e.ctrlKey || e.metaKey) && (k === 's' || k === 'S')) { e.preventDefault(); app.saveFile(); return; }
      if ((e.ctrlKey || e.metaKey) && (k === 'a' || k === 'A')) { e.preventDefault(); app.select(app.S.objects.filter((o) => o.type === 'point').map((o) => o.id)); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'Escape') {
        if (this.menu) { this.closeMenu(); return; }
        if (this.pickHang) { this.pickHang = null; this.updateStatus(); return; }
        if (this.pickDir) { const o = this.S.map.get(this.pickDir); this.pickDir = null; if (o) this.showDir(o); return; }
        if (this.resize) { this.setResize(null); return; }
        this.hideDir();
        this.multi = false;
        this.clearLayer();
        if (this.picked.length || this.partial.length) this.reset();
        else if (this.toolId !== 'select') this.setTool('select');
        else app.select([]);
        return;
      }
      if (k === 'Enter') { if (this.tool && this.tool.variadic) this.finishVariadic(); return; }
      if (k === 'Backspace' && this.canBack()) { e.preventDefault(); this.stepBack(); return; }
      if (k === 'Delete' || k === 'Backspace') {
        if (app.sel.length) { e.preventDefault(); const ids = app.sel.slice(); if (ids.length > 1 && SG.Panels) SG.Panels.confirmRemove(app, ids); else app.change('删除', () => app.S.remove(ids)); }
        return;
      }
      const map = { v: 'select', p: 'point', s: 'segment', g: 'polygon', m: 'midpoint', t: 'text' };
      if (map[k]) { this.setTool(map[k]); return; }
      if (k === 'f' || k === 'F') { app.gather(); return; }
      if (k === 'l' || k === 'L') { app.emit('toggleLabels'); return; }
    }
  }

  SG.Interact = Interact;
  void h;
})(globalThis.SG = globalThis.SG || {});
