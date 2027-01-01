/*
 * 画笔：在图形上方单独一层书写笔记，不改变图形本身。
 *
 * 每一笔 stroke = { id, pts:[[x,y,p?]…], c 颜色, w 粗细, hl 荧光笔, a 所挂对象 }
 *   · 坐标以"画面单位"（像素 / cam.scale）记录，所以会随缩放、平移一起变化；
 *   · a 为空：坐标相对画面中心，旋转图形时不动；
 *   · a = { id }（点）或 { id, u, v }（面上的位置）：坐标相对该点在屏幕上的投影，跟着图形转，始终正对屏幕。
 * AI 笔写的另有 ai:1，合成过的有 sent:1（见 ink-ai.js）。
 * stroke 一经写入就不再改动（修改时换成新对象），因此撤销快照只需保存引用。
 */
(function (SG) {
  'use strict';
  const { V, G, UI } = SG;
  const { h } = UI;

  const COLORS = ['#1a1a1a', '#e03131', '#1f6fd1', '#2b8a3e', '#f08c00', '#7048e8'];
  const WIDTHS = [2.5, 5];
  const ERASER = [8, 16, 32];
  const r3 = (x) => Math.round(x * 1000) / 1000;

  // ------------------------------------------------------------ 几何
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
  }
  /** 两条线段的最近距离 */
  function segSeg(a, b, c, d) {
    const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return 0;
    return Math.min(segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b));
  }
  function bbox(pts) {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of pts) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }
    return b;
  }
  const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  const gap = (a, b) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));
  const ptGap = (p, b) => gap([p[0], p[1], p[0], p[1]], b);
  /** 加密：相邻点间距不超过 step */
  function densify(pts, step) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      for (let k = 1; k <= n; k++) out.push(a.map((v, j) => v + ((b[j] == null ? v : b[j]) - v) * (k / n)));
    }
    return out;
  }
  /** 平滑：以相邻点的中点为端点的二次曲线，取样成折线（导出用） */
  function smooth(pts) {
    if (pts.length < 3) return pts;
    const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
    const out = [pts[0]];
    let s = pts[0];
    for (let i = 1; i < pts.length - 1; i++) {
      const c = pts[i], e = i === pts.length - 2 ? pts[i + 1] : mid(pts[i], pts[i + 1]);
      for (let k = 1; k <= 4; k++) { const t = k / 4; out.push(s.map((v, j) => (1 - t) * (1 - t) * v + 2 * t * (1 - t) * c[j] + t * t * e[j])); }
      s = e;
    }
    return out;
  }
  const pw = (s, p) => s.w * (p == null ? 1 : 0.45 + 1.1 * p); // 压力 → 粗细

  class Ink {
    constructor(app, ui) {
      this.app = app;
      this.ui = ui;
      this.on = false;
      this.strokes = [];
      this.target = app.cam.target;
      this.seq = 0;
      this.sel = new Set();
      this.figSel = [];          // 圈中的图形（可锁定、整体平移）
      this.epoch = 0;            // 每次"保持字迹不动地换视角"后加一；撤销跨过它时连视角一起恢复
      this.epochs = [{}];
      this.epoch0 = 0;           // 换文件的次数
      this.versions = [{ strokes: [], target: this.target, epoch: 0 }];
      this.last = new WeakMap(); // 所挂位置最近一次的空间坐标（对象被删时用）
      this.paths = new WeakMap();
      this.o = Object.assign({ tool: 'pen', color: COLORS[1], width: 0, follow: false, erase: 'stroke', size: 1, finger: false, aiColor: COLORS[5], aiWidth: 0, aiThink: 'high', aiAll: false, dock: false, dockBoard: true }, UI.LS.get('sg.pen', {}));
      this.touches = new Map();
      this.penSeen = false;
      this.cv = h('canvas', { id: 'ink' });
      const stage = app.canvas.parentElement;
      stage.insertBefore(this.cv, app.canvas.nextSibling);
      this.bar = h('div', { id: 'penbar', class: 'hidden' });
      stage.appendChild(this.bar);
      this.ai = new SG.InkAI(this);
      this.bind();
      this.pins = new Map();
      app.on('draw', () => { this.paint(); this.syncPins(); });
      app.on('change', () => { this.prune(); this.syncBar(); });
      app.on('settings', () => this.syncBar());
      app.on('tool', (id) => {
        if (this.picking && id !== 'inkAnchor') { this.picking = false; if (id === 'select') { this.setOn(true, true); return; } }
        if (this.on) this.setOn(false);
        else this.syncBar(); // 点了左侧任何工具（包括"选择"）都退出画笔
      });
    }
    get cam() { return this.app.cam; }

    // ------------------------------------------------------------ 数据、撤销、保存
    /** 当前笔记的版本号（供撤销快照使用） */
    version() {
      const l = this.versions[this.versions.length - 1];
      if (l.strokes !== this.strokes || l.target !== this.target || l.epoch !== this.epoch) this.versions.push({ strokes: this.strokes, target: this.target, epoch: this.epoch });
      return this.versions.length - 1;
    }
    restore(i) {
      const v = this.versions[i];
      if (!v) return;
      if (v.epoch !== this.epoch) {
        this.epochs[this.epoch].cam = this.cam.toJSON();
        this.cam.load(this.epochs[v.epoch].cam);
        this.epoch = v.epoch;
        this.app.emit('viewmode'); this.app.emit('viewbase'); this.app.emit('camera');
      }
      this.strokes = v.strokes; this.target = v.target;
      this.prune();
    }
    /** 执行 fn（会改变视野的缩放、中心），固定在屏幕上的字迹保持原来的位置和大小 */
    keepScreen(fn) {
      this.settle();
      const cam = this.cam, k0 = cam.scale, o0 = [cam.cx, cam.cy], figs = this.app.figs, fc = figs.centers();
      this.version();
      this.epochs[this.epoch].cam = cam.toJSON();
      fn();
      this.epoch = this.epochs.push({}) - 1;
      const k = cam.scale, r = k0 / k, dx = (o0[0] - cam.cx) / k, dy = (o0[1] - cam.cy) / k;
      const r5 = (x) => Math.round(x * 1e5) / 1e5;
      this.strokes = this.strokes.map((s) => (s.a ? s : Object.assign({}, s, { w: r5(s.w * r), pts: s.pts.map((p) => [r5(p[0] * r + dx), r5(p[1] * r + dy)].concat(p.slice(2))) })));
      this.target = cam.target;
      figs.keep(fc); // 其他图形的中心也留在原处
    }
    toJSON() { return { target: this.target, strokes: this.strokes }; }
    load(j) {
      const list = j && Array.isArray(j.strokes) ? j.strokes.filter((s) => s && Array.isArray(s.pts) && s.pts.length && s.w > 0) : [];
      this.strokes = list;
      this.target = (j && j.target) || this.cam.target;
      for (const s of list) { const n = parseInt(String(s.id).slice(1), 10); if (n > this.seq) this.seq = n; }
      this.sel.clear();
      this.epoch0++;
      this.ai.stop();
    }
    clear() { this.strokes = []; this.sel.clear(); this.ai.stop(); }
    box(s) { return bbox(this.screen(s)); }
    prune() { this.figSel = this.figSel.filter((id) => this.app.S.fig(id)); const ids = new Set(this.strokes.map((s) => s.id)); for (const id of [...this.sel]) if (!ids.has(id)) this.sel.delete(id); }
    newId() { return 'k' + (++this.seq); }
    /** 开始 / 结束一次可撤销的修改 */
    begin() { return { snap: this.app.snapshot(), was: this.strokes }; }
    commit(b, light, force) {
      if (this.strokes !== b.was || force) { this.app.pushUndo(b.snap); this.app.autosave(); }
      this.app.emit('ink');
      this.prune();
      if (!light || this.o.tool === 'ai') this.syncBar();
      this.schedule();
    }
    edit(fn) { const b = this.begin(); fn(); this.commit(b); }

    // ------------------------------------------------------------ 坐标
    /** 所挂位置的空间坐标；对象已不存在时返回 null */
    world(a) {
      const o = this.app.S.map.get(a.id);
      if (!o) return null;
      let p = null;
      try {
        if (a.u == null) p = o.type === 'point' && !o.err ? o.v : null;
        else if (o.v && !o.err) { const pl = this.app.S.ctx.plane(a.id); p = V.add(pl.o, V.add(V.scale(pl.u, a.u), V.scale(pl.v, a.v))); }
      } catch (e) { /* 暂时无效：用上一次的位置 */ }
      if (p) this.last.set(a, p.slice());
      return p || this.last.get(a) || this.cam.target;
    }
    /** 一笔的坐标原点（屏幕像素） */
    origin(a) { const p = a && this.world(a); return p ? this.app.figs.camOf(a.id).project(p) : [this.cam.cx, this.cam.cy]; }
    screen(s) { const o = this.origin(s.a), k = this.cam.scale; return s.pts.map((p) => [o[0] + p[0] * k, o[1] + p[1] * k]); }
    shift(s, dx, dy) { return Object.assign({}, s, { pts: s.pts.map((p) => [r3(p[0] + dx), r3(p[1] + dy)].concat(p.slice(2))) }); }
    /** 换挂到 a（null 为不跟随），屏幕位置保持不变 */
    rehang(s, a) {
      const o0 = this.origin(s.a), o1 = this.origin(a), k = this.cam.scale;
      const n = this.shift(s, (o0[0] - o1[0]) / k, (o0[1] - o1[1]) / k);
      if (a) n.a = a; else delete n.a;
      return n;
    }
    /** 视野中心改变、所挂对象被删除时的处理 */
    settle() {
      this.app.figs.settle();
      const cam = this.cam, t0 = this.target, t1 = cam.target;
      if (t0 !== t1 && !this.app.gliding) {
        const d = V.sub(t0, t1), dx = V.dot(cam.a1, d), dy = -V.dot(cam.a2, d);
        if (Math.hypot(dx, dy) > 1e-9 && this.strokes.some((s) => !s.a)) this.strokes = this.strokes.map((s) => (s.a ? s : this.shift(s, dx, dy)));
        this.target = t1;
      }
      if (this.strokes.some((s) => s.a && !this.app.S.map.has(s.a.id))) {
        this.strokes = this.strokes.map((s) => {
          if (!s.a || this.app.S.map.has(s.a.id)) return s;
          const p = this.last.get(s.a);
          const o = p ? cam.project(p) : [cam.cx, cam.cy];
          const n = this.shift(s, (o[0] - cam.cx) / cam.scale, (o[1] - cam.cy) / cam.scale);
          delete n.a;
          return n;
        });
      }
    }

    // ------------------------------------------------------------ 挂到哪里
    /** 为屏幕范围 b 自动选择所挂位置：最近的点 → 笔迹下面的面 → 全图最近的点 */
    autoAnchor(b) {
      const dl = this.app.dl, S = this.app.S;
      let best = null, bd = Infinity;
      for (const p of (dl && dl.hits.points) || []) { const d = ptGap([p.x, p.y], b); if (d < bd) { bd = d; best = p.id; } }
      if (best && bd <= 45) return { id: best };
      const c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
      const f = this.ui.candidates(c[0], c[1]).find((x) => x.kind === 'face');
      const a = f && this.faceAnchor(f.id, c[0], c[1]);
      if (a) return a;
      return best && S.map.has(best) ? { id: best } : null;
    }
    faceAnchor(id, x, y) {
      try {
        const pl = this.app.S.ctx.plane(id), q = this.app.figs.camOf(id).rayPlane(x, y, pl);
        if (!q) return null;
        const w = V.sub(q, pl.o);
        return { id, u: V.dot(w, pl.u), v: V.dot(w, pl.v) };
      } catch (e) { return null; }
    }
    /** 把若干笔按远近分成几条笔记 */
    clusters(list, d) {
      const out = [];
      for (const s of list) {
        let cur = { b: bbox(this.screen(s)), list: [s] };
        for (let i = out.length - 1; i >= 0; i--) if (gap(out[i].b, cur.b) < d) { cur = { b: union(out[i].b, cur.b), list: out[i].list.concat(cur.list) }; out.splice(i, 1); i = out.length; }
        out.push(cur);
      }
      return out;
    }
    flash(anchors) {
      this.flashA = anchors.filter(Boolean);
      clearTimeout(this._fT);
      this._fT = setTimeout(() => { this.flashA = null; this.paint(); }, 900);
    }

    // ------------------------------------------------------------ 绘制
    path(s) {
      let P = this.paths.get(s);
      if (P) return P;
      const pts = s.pts;
      P = new Path2D();
      P.moveTo(pts[0][0], pts[0][1]);
      if (pts.length < 3) { const e = pts[pts.length - 1]; P.lineTo(e[0] + (pts.length === 1 ? 1e-4 : 0), e[1]); }
      else {
        for (let i = 1; i < pts.length - 2; i++) P.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
        const a = pts[pts.length - 2], b = pts[pts.length - 1];
        P.quadraticCurveTo(a[0], a[1], b[0], b[1]);
      }
      this.paths.set(s, P);
      return P;
    }
    stroke(ctx, s, extra) {
      const o = this.origin(s.a), k = this.cam.scale;
      ctx.save();
      ctx.translate(o[0], o[1]);
      ctx.scale(k, k);
      ctx.strokeStyle = extra ? (extra === true ? (this.board() ? 'rgba(140,200,255,.4)' : 'rgba(31,111,209,.28)') : extra) : this.tint(s.c);
      ctx.globalAlpha = s.hl && !extra ? 0.35 : 1;
      const add = extra ? 7 / k : 0;
      if (!extra && s.pts[0].length > 2) {
        const q = smooth(s.pts);
        for (let i = 0; i + 1 < q.length || i === 0; i++) {
          const a = q[i], b = q[i + 1] || [a[0] + 1e-4, a[1], a[2]];
          ctx.lineWidth = pw(s, (a[2] + b[2]) / 2);
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
      } else { ctx.lineWidth = s.w + add; ctx.stroke(this.path(s)); }
      ctx.restore();
    }
    board() { const b = this.app.board; return b && b.on && !this.raw ? b : null; }
    /** 黑板模式下把颜色换成看得清的 */
    tint(c) { const b = this.board(); return b ? b.map(c, 'line') : c; }
    schedule() { if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = null; this.paint(true); }); }
    /** 书写时的快速重画：之前的笔迹用缓存的底图，只画正在写的这一笔 */
    paintLive() {
      const cv = this.cv, ctx = cv.getContext('2d'), dpr = window.devicePixelRatio || 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.drawImage(this.under, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = ctx.lineJoin = 'round';
      this.stroke(ctx, this.g.s);
    }
    paint(live) {
      if (live && this.underOk && this.g && this.g.kind === 'write') { this.paintLive(); return; }
      this.underOk = false;
      const cv = this.cv, base = this.app.canvas, dpr = window.devicePixelRatio || 1;
      this.settle();
      if (cv.width !== base.width || cv.height !== base.height) { cv.width = base.width; cv.height = base.height; }
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, base.clientWidth, base.clientHeight);
      ctx.lineCap = ctx.lineJoin = 'round';
      const sel = this.strokes.filter((s) => this.sel.has(s.id));
      if (this.glow) for (const s of this.strokes) if (this.glow.has(s.id)) this.stroke(ctx, s, 'rgba(112,72,232,.22)'); // 刚发送的字迹闪一下
      for (const s of sel) this.stroke(ctx, s, true);
      for (const s of this.strokes) this.stroke(ctx, s);
      const g = this.g;
      if (g && g.kind === 'write') {
        const u = this.under || (this.under = document.createElement('canvas'));
        if (u.width !== cv.width || u.height !== cv.height) { u.width = cv.width; u.height = cv.height; }
        const uc = u.getContext('2d');
        uc.clearRect(0, 0, u.width, u.height);
        uc.drawImage(cv, 0, 0);
        this.underOk = true;
        this.stroke(ctx, g.s);
      }
      const ring = (a) => { const o = this.origin(a); ctx.beginPath(); ctx.arc(o[0], o[1], 9, 0, 7); ctx.strokeStyle = this.tint('#f08c00'); ctx.lineWidth = 2.5; ctx.stroke(); return o; };
      // 选中的笔记：虚线框；跟随图形的再连到所挂位置
      if (sel.length) {
        ctx.save();
        const done = new Map();
        for (const s of sel) {
          if (!s.a) continue;
          const key = JSON.stringify(s.a), b = bbox(this.screen(s));
          done.set(key, { a: s.a, b: done.has(key) ? union(done.get(key).b, b) : b });
        }
        for (const { a, b } of done.values()) {
          const o = ring(a);
          ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(240,140,0,.6)'; ctx.lineWidth = 1.3;
          ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); ctx.stroke(); ctx.setLineDash([]);
        }
        ctx.restore();
      }
      const sb = this.selBox();
      if (sb) {
        ctx.save();
        ctx.setLineDash([6, 4]); ctx.strokeStyle = this.tint('#1f6fd1'); ctx.lineWidth = 1.4;
        ctx.strokeRect(sb[0], sb[1], sb[2] - sb[0], sb[3] - sb[1]);
        ctx.restore();
      }
      for (const a of this.flashA || []) ring(a);
      if (g && g.lasso) {
        ctx.save();
        ctx.beginPath();
        g.lasso.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.closePath();
        ctx.fillStyle = g.kind === 'lassoErase' ? 'rgba(224,49,49,.08)' : 'rgba(31,111,209,.08)'; ctx.fill();
        ctx.setLineDash([5, 4]); ctx.strokeStyle = this.tint(g.kind === 'lassoErase' ? '#e03131' : '#1f6fd1'); ctx.lineWidth = 1.4; ctx.stroke();
        ctx.restore();
      }
      if (this.on && this.o.tool === 'erase' && this.o.erase !== 'lasso' && this.mouse) {
        ctx.beginPath(); ctx.arc(this.mouse[0], this.mouse[1], this.eraserR(), 0, 7);
        ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fill(); ctx.strokeStyle = '#5d6b7a'; ctx.lineWidth = 1.2; ctx.stroke();
      }
    }
    selBox() {
      let b = null;
      for (const s of this.strokes) if (this.sel.has(s.id)) { const x = bbox(this.screen(s)); b = b ? union(b, x) : x; }
      for (const id of this.figSel) { const x = this.app.figs.box(id); if (x) b = b ? union(b, x) : x; }
      return b && [b[0] - 10, b[1] - 10, b[2] + 10, b[3] + 10];
    }
    /** 导出：把笔记加到显示列表的最上层 */
    addTo(dl) {
      this.settle();
      const k = this.cam.scale;
      for (const s of this.strokes) {
        const o = this.origin(s.a);
        const q = smooth(s.pts).map((p) => [o[0] + p[0] * k, o[1] + p[1] * k, p[2]]);
        if (q.length === 1) q.push([q[0][0] + 0.01, q[0][1], q[0][2]]);
        const item = (pts, w) => dl.labels.push({ k: 'path', pts, color: s.c, width: w * k, dash: null, alpha: s.hl ? 0.35 : 1 });
        if (s.pts[0].length > 2) for (let i = 0; i + 1 < q.length; i++) item([q[i], q[i + 1]], pw(s, (q[i][2] + q[i + 1][2]) / 2));
        else item(q, s.w);
      }
    }

    /** 锁定的图形左上角显示 🔒，点一下解锁 */
    syncPins() {
      const figs = this.app.figs, live = new Set();
      for (const f of figs.list) {
        const b = f.pin && figs.box(f.id);
        if (!b) continue;
        live.add(f.id);
        let e = this.pins.get(f.id);
        if (!e) {
          e = h('button', { class: 'figpin', title: '已锁定：点不中，也转不动。点一下解锁', onclick: () => { figs.setPin([f.id], false); UI.toast('已解锁', 'ok'); } }, '🔒');
          this.cv.parentElement.insertBefore(e, this.cv);
          this.pins.set(f.id, e);
        }
        e.style.pointerEvents = this.ui.toolId === 'select' ? '' : 'none'; // 用别的工具时不挡操作
        e.style.transform = 'translate(' + Math.round(b[0] - 34) + 'px,' + Math.round(b[1] - 30) + 'px)';
      }
      for (const [id, e] of this.pins) if (!live.has(id)) { e.remove(); this.pins.delete(id); }
    }

    // ------------------------------------------------------------ 模式开关与工具条
    setOn(on, keep) {
      this.cancel();
      if (!keep) { this.sel.clear(); this.figSel = []; }
      if (on) {
        if (this.ui.toolId !== 'select') this.ui.setTool('select'); // 先换工具再打开，避免被上面的监听关掉
        if (this.hand || this.o.tool === 'pan') this.o.tool = 'pen';
      }
      this.on = on;
      if (on) {
        this.ui.clearLayer();
        this.app.select([]);
      }
      this.app.hover = null;
      this.app.emit('pen', on);
      this.syncBar();
      this.app.render();
      this.ui.updateStatus();
    }
    boardOn() { return !!(this.app.board && this.app.board.on); }
    /** 工具条是否常驻：黑板模式默认常驻，普通界面默认不常驻，各记各的 */
    get docked() { return !!(this.boardOn() ? this.o.dockBoard : this.o.dock); }
    /** 画笔里的"选择"：工具条还在，但手势交给图形（旋转、选对象、拖动点） */
    get hand() { return this.o.tool === 'hand'; }
    toggle() { this.setOn(!this.on); }
    set(k, v) {
      if (k === 'tool' && !this.on) this.setOn(true); // 工具条常驻时，直接点就进入画笔
      this.o[k] = v;
      if (k === 'tool') {
        if (v !== 'lasso') { this.sel.clear(); this.figSel = []; }
        this.cancel();
        this.mouse = null;
        this.ui.clearLayer();
        this.app.select([]);
        this.ui.updateStatus();
      }
      UI.LS.set('sg.pen', this.o);
      this.syncBar();
      this.schedule();
    }
    eraserR() { return this.o.erase === 'part' ? ERASER[this.o.size] : 9; }
    syncBar() {
      const bar = this.bar, o = this.o;
      const pinned = this.docked, dock = pinned && !this.on; // 常驻但没在用画笔：按钮都摆着，不高亮
      bar.classList.toggle('hidden', !this.on && !pinned);
      this.cv.classList.toggle('on', this.on && !this.hand);
      this.cv.classList.toggle('pan', this.o.tool === 'pan');
      document.body.classList.toggle('pen-on', this.on);
      document.body.classList.toggle('pen-hand', (this.on && this.hand) || dock);
      document.body.classList.toggle('pen-vis', this.on || pinned);
      if (!this.on && !dock) return;
      const B = (label, active, fn, title, cls) => h('button', { class: (active && !dock ? 'on ' : '') + (cls || ''), title: title || label, onclick: fn }, label);
      const colors = (cur, fn) => COLORS.map((c) => h('button', { class: 'dot' + (c === cur ? ' on' : ''), title: '颜色', style: { background: this.tint(c) }, onclick: () => fn(c) }));
      const sep = () => h('i', { class: 'sep' });
      const row1 = h('div', { class: 'pr' },
        B('✋ 选择', this.hand, () => this.set('tool', 'hand'), '不写字：直接旋转图形、选择对象、拖动点（快捷键 V）'),
        B('✥ 移动', o.tool === 'pan', () => this.set('tool', 'pan'), '单指拖动整个画面：图形和字迹一起走，讲完一题往上推一推，腾出地方（快捷键 M）'),
        B('✎ 笔', o.tool === 'pen', () => this.set('tool', 'pen'), '书写（快捷键 B）'),
        B('✦ AI 笔', o.tool === 'ai', () => this.set('tool', 'ai'), '写下作图要求或抄一道题，点"合成图形"让 AI 画出来（快捷键 A）'),
        B('荧光笔', o.tool === 'hl', () => this.set('tool', 'hl'), '半透明，用来圈重点'),
        B('橡皮', o.tool === 'erase', () => this.set('tool', 'erase')),
        B('圈选', o.tool === 'lasso', () => this.set('tool', 'lasso'), '圈住字迹或图形：移动、修改、转为 AI 笔、固定图形'),
        sep(),
        B('↶ 撤销', false, () => this.app.undo(), '撤销', 'i-undo'),
        B('清空', false, () => { if (this.strokes.length) this.edit(() => this.clear()); }, '清空全部笔记（可以撤销）', 'danger i-clear'),
        dock ? null : B('退出', false, () => this.setOn(false), '退出画笔 (Esc)', 'i-exit'),
        h('button', { class: 'dock' + (pinned ? ' on' : ''), title: pinned ? '已常驻：用别的工具时工具条也留着。点一下取消' : '常驻：用别的工具时工具条也留在这里，随时点"笔"接着写', onclick: () => { this.set(this.boardOn() ? 'dockBoard' : 'dock', !pinned); UI.toast(!pinned ? '工具条已固定在下面' : '已取消固定，退出画笔后工具条会收起'); } }, '📌'));
      const row2 = h('div', { class: 'pr' });
      const add = (...x) => x.flat().forEach((e) => row2.appendChild(e));
      if (dock) { /* 只摆第一排 */ }
      else if (o.tool === 'pen' || o.tool === 'hl') {
        add(colors(o.color, (c) => this.set('color', c)), sep(), B('细', o.width === 0, () => this.set('width', 0)), B('粗', o.width === 1, () => this.set('width', 1)), sep(),
          B('跟随图形：' + (o.follow ? '开' : '关'), o.follow, () => this.set('follow', !o.follow), '开：写下的笔记挂在附近的点或面上，跟着图形一起转；关：固定在屏幕上', 'follow'));
      } else if (o.tool === 'ai') {
        add(this.ai.row(B, sep, colors));
      } else if (o.tool === 'erase') {
        add([['stroke', '整笔擦'], ['part', '局部擦'], ['lasso', '圈选擦']].map(([k, l]) => B(l, o.erase === k, () => this.set('erase', k))));
        if (o.erase === 'part') add(sep(), ['小', '中', '大'].map((l, i) => B(l, o.size === i, () => this.set('size', i))));
      } else if (o.tool === 'pan') {
        add(h('span', { class: 'tip' }, '拖动画面，图形和字迹一起移动'));
      } else if (o.tool === 'lasso') {
        const sel = this.strokes.filter((s) => this.sel.has(s.id));
        const figs = this.app.figs, fs = this.figSel.map((id) => this.app.S.fig(id)).filter(Boolean);
        if (fs.length) {
          const all = fs.every((f) => f.pin);
          add(h('span', { class: 'tip' }, '图形 ' + fs.map((f) => figs.name(f.id)).join('、')),
            B(all ? '🔓 解锁' : '🔒 锁定', false, () => { figs.setPin(fs.map((f) => f.id), !all); this.syncBar(); this.schedule(); UI.toast(all ? '已解锁' : '已锁定：点不中，也转不动', 'ok'); },
              all ? '恢复成可以选中、旋转的图形' : '防误碰：锁定后点不中，也转不动，仍可圈住平移', all ? '' : 'pin'));
          if (sel.length) add(sep());
        }
        if (!sel.length && !fs.length) add(h('span', { class: 'tip' }, '圈住字迹或图形；也可以直接点一下。选中后可以拖动'));
        else if (sel.length) {
          const n = sel.filter((s) => s.a).length, ais = sel.filter((s) => s.ai);
          if (ais.length) add(this.ai.goBtn(ais.length, () => this.ai.run(this.strokes.filter((s) => s.ai && this.sel.has(s.id))), '✦ 合成选中的（' + ais.length + ' 笔）'), sep());
          if (sel.some((s) => !s.ai && !s.hl)) add(B('✦ 转为 AI 笔', false, () => this.toAI(true), '把普通笔写的字变成 AI 笔的字，就可以发给 AI 合成图形'));
          else if (ais.length === sel.length) add(B('转为普通笔', false, () => this.toAI(false), '不再发给 AI'));
          add(B('复制', false, () => this.copySel()), B('删除', false, () => this.deleteSel(), '', 'danger'), sep(), colors(null, (c) => this.mapSel((s) => Object.assign({}, s, { c }))), sep(),
            B('跟随图形：' + (n === sel.length ? '开' : n ? '部分' : '关'), n > 0, () => this.followSel(n < sel.length), '打开：挂到各自最近的点或面上；关闭：停在屏幕上', 'follow'),
            B('改挂到…', false, () => this.pickAnchor(), '在图形上点一个点或面，让选中的笔记跟着它'));
        }
      }
      if (this.penSeen && !this.hand && !dock) add(sep(), B('手指书写', o.finger, () => this.set('finger', !o.finger), '已识别到触控笔，默认不让手指写字（防误触）'));
      bar.innerHTML = '';
      bar.append(row1);
      if (row2.childNodes.length) bar.append(row2);
    }

    // ------------------------------------------------------------ 选中笔记的操作
    /** 普通笔 ↔ AI 笔（荧光笔不变） */
    toAI(on) {
      this.mapSel((s) => {
        if (s.hl || !!s.ai === on) return s;
        const n = Object.assign({}, s);
        if (on) { n.ai = 1; n.c = this.o.aiColor; } else { delete n.ai; n.c = this.o.color; }
        delete n.sent;
        return n;
      });
    }
    mapSel(fn) { this.edit(() => { this.strokes = this.strokes.map((s) => (this.sel.has(s.id) ? fn(s) : s)); }); }
    deleteSel() { this.edit(() => { this.strokes = this.strokes.filter((s) => !this.sel.has(s.id)); this.sel.clear(); }); }
    copySel() {
      const d = 24 / this.cam.scale;
      this.edit(() => {
        const add = this.strokes.filter((s) => this.sel.has(s.id)).map((s) => { const c = Object.assign(this.shift(s, d, d), { id: this.newId() }); delete c.sent; return c; });
        this.strokes = this.strokes.concat(add);
        this.sel = new Set(add.map((s) => s.id));
      });
    }
    /** 打开 / 关闭选中笔记的"跟随图形" */
    followSel(on) {
      if (!on) { this.mapSel((s) => (s.a ? this.rehang(s, null) : s)); return; }
      const to = new Map();
      for (const c of this.clusters(this.strokes.filter((s) => this.sel.has(s.id) && !s.a), 25)) { const a = this.autoAnchor(c.b); if (a) c.list.forEach((s) => to.set(s.id, a)); }
      if (!to.size) { UI.toast('图中还没有可以挂的点或面'); return; }
      this.mapSel((s) => (to.has(s.id) ? this.rehang(s, to.get(s.id)) : s));
      this.flash([...new Set(to.values())]);
    }
    /** 改挂到…：暂时离开书写，在图形上选一个点或面 */
    pickAnchor() {
      this.setOn(false, true);
      this.ui.setTool('inkAnchor');
      this.picking = true;
    }
    hangTo(id, x, y) {
      const o = this.app.S.map.get(id);
      const a = o && (o.type === 'point' ? { id } : this.faceAnchor(id, x, y));
      if (!a) return;
      this.mapSel((s) => this.rehang(s, a));
      this.flash([a]);
    }

    // ------------------------------------------------------------ 擦除
    eraseAt(p, q) {
      const r = this.eraserR(), part = this.o.erase === 'part', k = this.cam.scale;
      const out = [];
      let hit = false;
      for (const s of this.strokes) {
        const sc = this.screen(s), rr = r + (s.w * k) / 2 * (part ? 0.5 : 1);
        let near = false;
        for (let i = 0; i < sc.length && !near; i++) near = segSeg(p, q, sc[i], sc[Math.min(i + 1, sc.length - 1)]) <= rr;
        if (!near) { out.push(s); continue; }
        hit = true;
        if (!part) continue;
        const pts = densify(s.pts, Math.max(1.5, r / 4) / k), og = this.origin(s.a);
        let run = [];
        const flush = () => { if (run.length > 1) out.push(Object.assign({}, s, { id: this.newId(), pts: run.map((u) => u.map(r3)) })); run = []; };
        for (const u of pts) { if (segDist([og[0] + u[0] * k, og[1] + u[1] * k], p, q) <= rr) flush(); else run.push(u); }
        flush();
      }
      if (hit) this.strokes = out;
    }
    /** 圈内的笔画：一笔有一半以上（按长度）在圈里才算 */
    inside(poly) {
      if (poly.length < 3) return [];
      return this.strokes.filter((s) => { const q = densify(this.screen(s), 4); return q.filter((p) => G.pointInPoly2(p, poly)).length > q.length / 2; });
    }

    // ------------------------------------------------------------ 手势
    down(x, y, e) {
      const o = this.o, k = this.cam.scale;
      this.t0 = Date.now();
      if (o.tool === 'pan') this.g = { kind: 'pan', x, y };
      else if (o.tool === 'erase') {
        this.g = o.erase === 'lasso' ? { kind: 'lassoErase', lasso: [[x, y]] } : { kind: 'erase', b: this.begin(), p: [x, y] };
        if (this.g.kind === 'erase') this.eraseAt([x, y], [x, y]);
      } else if (o.tool === 'lasso') {
        const b = this.selBox();
        if (b && x > b[0] && x < b[2] && y > b[1] && y < b[3]) this.g = { kind: 'move', b: this.begin(), base: this.strokes, x, y, figs: this.app.figs.centers().filter(([id]) => this.figSel.includes(id)) };
        else this.g = { kind: 'lasso', lasso: [[x, y]] };
      } else {
        const hl = o.tool === 'hl';
        const pen = e.pointerType === 'pen' && !hl;
        const ai = o.tool === 'ai';
        const s = { id: this.newId(), pts: [], c: ai ? o.aiColor : o.color, w: r3((WIDTHS[ai ? o.aiWidth : o.width] * (hl ? 6 : 1)) / k) };
        if (hl) s.hl = 1;
        if (ai) s.ai = 1;
        this.g = { kind: 'write', s, pen, og: this.origin(null), px: [] };
        this.addPt(x, y, e);
      }
      this.schedule();
    }
    addPt(x, y, e, end) {
      const g = this.g, k = this.cam.scale, l = g.px[g.px.length - 1];
      if (l && Math.hypot(x - l[0], y - l[1]) < (end ? 0.5 : 1.5)) return;
      g.px.push([x, y]);
      const p = [r3((x - g.og[0]) / k), r3((y - g.og[1]) / k)];
      if (g.pen) { const pr = e.pressure || 0.5, q = g.s.pts[g.s.pts.length - 1]; p.push(Math.round((q ? q[2] * 0.6 + pr * 0.4 : pr) * 100) / 100); }
      g.s.pts.push(p); // 写完之前可以直接改
      this.paths.delete(g.s);
    }
    move(x, y, e) {
      const g = this.g;
      if (g.kind === 'pan') { this.cam.panX += x - g.x; this.cam.panY += y - g.y; g.x = x; g.y = y; this.app.render(); return; }
      if (g.kind === 'write') this.addPt(x, y, e);
      else if (g.kind === 'erase') { this.eraseAt(g.p, [x, y]); g.p = [x, y]; }
      else if (g.lasso) { const l = g.lasso[g.lasso.length - 1]; if (Math.hypot(x - l[0], y - l[1]) > 2) g.lasso.push([x, y]); }
      else if (g.kind === 'move') { const k = this.cam.scale; this.strokes = g.base.map((s) => (this.sel.has(s.id) ? this.shift(s, (x - g.x) / k, (y - g.y) / k) : s)); if (g.figs.length) { this.app.figs.keep(g.figs.map(([id, p]) => [id, [p[0] + x - g.x, p[1] + y - g.y]])); g.moved = x !== g.x || y !== g.y; this.app.render(); } }
      this.schedule();
    }
    up() {
      const g = this.g;
      this.g = null;
      if (!g) return;
      if (g.kind === 'pan') this.app.autosave();
      else if (g.kind === 'write') this.finishStroke(g.s);
      else if (g.kind === 'erase' || g.kind === 'move') this.commit(g.b, false, g.moved);
      else if (g.kind === 'lassoErase') { const ids = new Set(this.inside(g.lasso).map((s) => s.id)); if (ids.size) this.edit(() => { this.strokes = this.strokes.filter((s) => !ids.has(s.id)); }); }
      else if (g.kind === 'lasso') {
        const b = bbox(g.lasso);
        if (b[2] - b[0] < 8 && b[3] - b[1] < 8) { // 单击：选中这里的一条笔记
          const p = g.lasso[0];
          const s = this.strokes.slice().reverse().find((t) => { const q = this.screen(t); return q.some((u, i) => segDist(p, u, q[Math.min(i + 1, q.length - 1)]) < 12 + (t.w * this.cam.scale) / 2); });
          const c = s && this.clusters(this.strokes.filter((t) => !t.hl === !s.hl), 25).find((x) => x.list.includes(s));
          this.sel = new Set(c ? c.list.map((t) => t.id) : []);
          const f = !c && this.app.figs.at(p[0], p[1]);
          this.figSel = f ? [f] : [];
        } else { this.sel = new Set(this.inside(g.lasso).map((s) => s.id)); this.figSel = this.app.figs.inside(g.lasso); }
        this.syncBar();
      }
      this.schedule();
    }
    finishStroke(s) {
      const px = bbox(this.screen(s)), now = Date.now();
      const b = this.begin();
      if (this.o.follow && !s.ai) {
        // 间隔很短、位置挨着的几笔算同一条笔记，挂在同一个位置
        const l = this.prev;
        const lastS = l && this.strokes.find((t) => t.id === l.id);
        const same = lastS && lastS.a && this.t0 - l.t < 1500 && gap(bbox(this.screen(lastS)), px) < 40;
        const a = same ? lastS.a : this.autoAnchor(px);
        if (a) { s = this.rehang(s, a); this.flash([a]); }
        else UI.toast('图中还没有可以挂的点或面，这一笔先固定在屏幕上');
      }
      this.strokes = this.strokes.concat([s]);
      this.prev = { id: s.id, t: now };
      this.commit(b, true);
    }
    /** 放弃当前手势（第二根手指按下、切换工具时） */
    cancel() {
      const g = this.g;
      this.g = null;
      if (g && g.b) this.strokes = g.b.was;
      if (g && g.figs && g.figs.length) this.app.figs.keep(g.figs);
      this.pinch = null; this.rot = null;
    }

    bind() {
      const cv = this.cv, cam = () => this.cam;
      const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      const pinchState = () => { const [a, b] = [...this.touches.values()]; return { d: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; };
      cv.addEventListener('contextmenu', (e) => e.preventDefault());
      cv.addEventListener('pointerdown', (e) => {
        const [x, y] = pos(e);
        cv.setPointerCapture(e.pointerId);
        this.mouse = e.pointerType === 'touch' ? null : [x, y];
        if (e.pointerType === 'pen' && !this.penSeen) { this.penSeen = true; this.syncBar(); UI.toast('已识别到触控笔：手指不再写字，可在工具条打开"手指书写"'); }
        if (e.pointerType === 'touch') {
          if (this.g && this.pid !== e.pointerId && !this.touches.has(this.pid)) return; // 正在用笔书写：忽略手掌
          this.touches.set(e.pointerId, [x, y]);
          if (this.touches.size === 2) { this.cancel(); this.pinch = pinchState(); this.schedule(); return; }
          if (this.touches.size > 2 || (this.penSeen && !this.o.finger && this.o.tool !== 'pan')) return;
        } else if (e.button === 1 || e.button === 2) { this.rot = { x, y, pan: e.button === 1 || e.shiftKey, go: false }; return; }
        if (this.g) return;
        this.touches.forEach((v, id) => { if (id !== e.pointerId) this.touches.delete(id); });
        this.pinch = null;
        this.pid = e.pointerId;
        this.down(x, y, e);
      });
      cv.addEventListener('pointermove', (e) => {
        const [x, y] = pos(e);
        if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, [x, y]);
        if (this.pinch) {
          if (this.touches.size < 2) return;
          const s = pinchState(), c = cam();
          c.panX += s.m[0] - this.pinch.m[0]; c.panY += s.m[1] - this.pinch.m[1];
          this.ui.zoomAt(s.m[0], s.m[1], s.d / this.pinch.d);
          this.pinch = s;
          return;
        }
        if (this.rot && e.pointerType !== 'touch') {
          const dx = x - this.rot.x, dy = y - this.rot.y;
          if (!this.rot.pan && !this.rot.go) { this.rot.go = true; this.app.figs.focus(this.rot.x, this.rot.y); }
          if (this.rot.pan) { cam().panX += dx; cam().panY += dy; this.app.render(); } else this.app.rotateView(-dx * 0.4, dy * 0.4);
          this.rot.x = x; this.rot.y = y;
          return;
        }
        if (e.pointerType !== 'touch' || this.g) this.mouse = [x, y];
        if (this.g && e.pointerId === this.pid) {
          const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
          for (const c of list.length ? list : [e]) { const q = pos(c); this.move(q[0], q[1], c); }
        } else if (this.o.tool === 'erase') this.schedule();
      });
      const end = (e, ok) => {
        this.touches.delete(e.pointerId);
        if (e.pointerType === 'touch') this.mouse = null;
        if (this.pinch) { if (this.touches.size < 2) this.pinch = null; if (!this.touches.size) this.app.autosave(); return; }
        if (this.rot && e.pointerType !== 'touch') { this.rot = null; this.app.autosave(); return; }
        if (this.g && e.pointerId === this.pid) {
          if (!ok) { this.cancel(); this.schedule(); return; }
          if (this.g.kind === 'write') { const q = pos(e); this.addPt(q[0], q[1], e.pressure ? e : { pressure: 0.3 }, true); }
          this.up();
        }
      };
      cv.addEventListener('pointerup', (e) => end(e, true));
      cv.addEventListener('pointercancel', (e) => end(e, false));
      cv.addEventListener('pointerleave', () => { this.mouse = null; this.schedule(); });
      cv.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = pos(e); this.ui.zoomAt(x, y, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
      window.addEventListener('keydown', (e) => {
        if (/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '') || !document.getElementById('modal').classList.contains('hidden')) return;
        const k = e.key.toLowerCase(), plain = !e.ctrlKey && !e.metaKey && !e.altKey;
        if (plain && k === 'b') { if (!this.on) this.setOn(true); this.set('tool', 'pen'); }
        else if (!this.on) return;
        else if (plain && k === 'v') this.set('tool', 'hand');
        else if (plain && k === 'a') this.set('tool', 'ai');
        else if (plain && k === 'm') this.set('tool', 'pan');
        else if (this.hand) { // 其余按键交给图形；没有选中对象时 Esc 退出画笔
          if (e.key !== 'Escape' || this.app.sel.length || this.ui.menu) return;
          this.setOn(false);
        } else if (e.key === 'Escape') { if (this.sel.size || this.figSel.length) { this.sel.clear(); this.figSel = []; this.syncBar(); this.schedule(); } else this.setOn(false); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (this.sel.size) this.deleteSel(); }
        else return;
        e.stopImmediatePropagation();
      }, true);
    }
  }

  // ------------------------------------------------------------ 工具登记
  SG.Tools.byId.pen = { id: 'pen', label: '画笔', action: true, activate: (app) => app.ink.toggle() };
  SG.Tools.byId.inkAnchor = {
    id: 'inkAnchor', label: '笔记改挂到',
    inputs: [{ type: 'ptOrFace', label: '单击要挂的点，或某个面上的位置；被挡住的可以长按选择' }],
    run: (app, args) => {
      const ink = app.ink, ui = app.ui, [x, y] = ui.lastClick;
      const list = ui.candidates(x, y).filter((c) => c.kind === 'point' || c.kind === 'face').map((c) => c.id);
      const id = args[0];
      setTimeout(() => {
        ui.setTool('select'); // 回到画笔
        ink.hangTo(id, x, y);
        if (list.length > 1) ui.setLayer({ mode: 'ink', x, y, list, idx: Math.max(0, list.indexOf(id)), onNext: (i) => ink.hangTo(i, x, y) });
      }, 0);
      return true;
    },
  };
  SG.Tools.ICONS.pen = '<path d="M4 20l1-5L16 4l4 4L9 19z M14 6l4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>';
  SG.Tools.CATS.push({ id: 'pen', label: '画笔', tools: ['pen'] });

  Ink.unionAll = (bs) => bs.reduce(union);
  SG.Ink = Ink;
})(globalThis.SG = globalThis.SG || {});
