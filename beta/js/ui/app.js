/*
 * 应用状态：场景、相机、选择、撤销/重做、工作面、自动保存、导出。
 */
(function (SG) {
  'use strict';
  const { V, UI } = SG;

  const DEFAULT_SETTINGS = {
    ai: {
      modelThink: 'deepseek-flash',
      modelFast: 'deepseek-flash',
      think: false,
      effort: 'high',
      history: 6,
      mode: 'draw', // draw 作图 / chat 对话
      attachProblem: true,
    },
    board: {},
    once: {}, // 用完自动退出的工具
    view: {
      fontSize: 17, lineScale: 1, hiddenMode: 'dashed', gridStep: 1, gridExtent: 5,
      snapGrid: true, magnet: true, snapStep: 0.5, showDots: true, labelNew: false, exportHud: true,
      axes: false, axisNumbers: false, ground: false, grid3d: false, coords: false, workGrid: true, figBox: true, turnAll: false,
    },
  };
  const PROVIDERS = {
    // DeepSeek：同一个模型名，用 thinking 参数开关思考、reasoning_effort 控制思考强度
    deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', modelThink: 'deepseek-flash', modelFast: 'deepseek-flash', thinkingParam: true },
    // MiniMax：思考始终开启；官网分国内站、国际站，Key 不通用。千问AI平台的模型名带 MiniMax/ 前缀，没有极速版
    minimax: { label: 'MiniMax（官网）', baseUrl: 'https://api.minimax.cn/v1', modelThink: 'MiniMax-M4', modelFast: 'MiniMax-M4', sites: [['https://api.minimax.cn/v1', '国内站（minimaxi.com）'], ['https://api.minimax.io/v1', '国际站（minimax.io）']] },
    minimaxqw: { label: 'MiniMax（千问AI平台）', baseUrl: 'https://cn-beijing.maas.qianwenaiapi.com/compatible-mode/v1', modelThink: 'MiniMax/MiniMax-M4', modelFast: 'MiniMax/MiniMax-M4' },
    deepseekqw: { label: 'DeepSeek（千问AI平台）', baseUrl: 'https://cn-beijing.maas.qianwenaiapi.com/compatible-mode/v1', modelThink: 'deepseek-v4.1-flash', modelFast: 'deepseek-v4.1-flash' },
    openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', modelThink: 'gpt-5', modelFast: 'gpt-4.1' },
    custom: { label: '其他（OpenAI 兼容接口）', baseUrl: '', modelThink: '', modelFast: '' },
  };

  function deepMerge(a, b) {
    const out = JSON.parse(JSON.stringify(a));
    for (const k of Object.keys(b || {})) {
      if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && out[k] && typeof out[k] === 'object') out[k] = deepMerge(out[k], b[k]);
      else out[k] = b[k];
    }
    return out;
  }

  class App {
    constructor() {
      this.S = new SG.Scene();
      this.C = new SG.Commands(this.S);
      this.cam = new SG.Camera();
      this.figs = new SG.Figs(this);
      this.settings = deepMerge(DEFAULT_SETTINGS, UI.LS.get('sg.settings', {}));
      // 旧版保存的 DeepSeek 模型名（deepseek-chat / deepseek-reasoner）已停用，自动换成 deepseek-flash
      const ai = this.settings.ai;
      {
        let changed = false;
        for (const k of ['modelThink', 'modelFast']) if (['deepseek-chat', 'deepseek-reasoner'].includes(ai[k])) { ai[k] = 'deepseek-flash'; changed = true; }
        if (changed) UI.LS.set('sg.settings', this.settings);
      }
      SG.Keys.list(ai); // 旧版的单个 Key 转成密钥列表，过期的去掉
      this.saveSettings();
      this.view = this.settings.view;
      this.sel = [];
      this.hover = null;
      this.preview = [];
      this.pickHL = [];
      this.undoStack = [];
      this.redoStack = [];
      this.work = { kind: 'xy', h: 0 };
      this.hud = { items: [] };   // 画布左上角浮动面板中的内容：{kind:'obj'|'ctl'|'pbtn'|'pprm', id}
      this.controls = [];         // "控制"分区中的控件（不依赖题目）
      this.ev = {};
      this.dl = null;
    }

    on(name, fn) { (this.ev[name] = this.ev[name] || []).push(fn); }
    emit(name, ...args) { for (const fn of this.ev[name] || []) { try { fn(...args); } catch (e) { console.error(e); } } }

    attach(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      new ResizeObserver(() => this.render()).observe(canvas);
    }

    saveSettings() { UI.LS.set('sg.settings', this.settings); }

    // ------------------------------------------------------------ 修改与撤销
    snapshot() { this.figs.stash(); const j = this.S.toJSON(); if (this.ink) j.inkV = this.ink.version(); return JSON.stringify(j); }
    restore(snap) {
      this.C.flats = [];
      const j = JSON.parse(snap), views = this.figs.keepViews();
      this.S.load(j); this.markSeen(); this.S.recompute();
      if (this.ink && j.inkV != null) this.ink.restore(j.inkV);
      views();
    }
    markSeen() { for (const o of this.S.objects) o._seen = true; }

    /** 在一个可撤销的步骤中执行 fn；出错则回滚 */
    change(label, fn) {
      const snap = this.snapshot();
      let res;
      try {
        res = fn();
        this.S.recompute();
      } catch (e) {
        console.warn(e);
        this.restore(snap);
        UI.toast(e.message || String(e), 'err');
        this.afterChange();
        return undefined;
      }
      this.pushUndo(snap);
      this.applyNewDefaults();
      this.afterChange();
      return res === undefined ? true : res;
    }
    pushUndo(snap) {
      this.undoStack.push(snap);
      if (this.undoStack.length > 500) this.undoStack.shift();
      this.redoStack = [];
    }
    /** raw：直接撤销；否则工具做到一半时先退回上一步 */
    undo(raw) {
      if (raw !== true && this.ui && this.ui.canBack && this.ui.canBack()) { this.ui.stepBack(); return; }
      if (!this.undoStack.length) return UI.toast('没有可撤销的操作');
      this.redoStack.push(this.snapshot());
      this.restore(this.undoStack.pop());
      this.afterChange();
    }
    redo() {
      if (!this.redoStack.length) return UI.toast('没有可重做的操作');
      this.undoStack.push(this.snapshot());
      this.restore(this.redoStack.pop());
      this.afterChange();
    }
    applyNewDefaults() {
      if (!this.view.labelNew) return;
      for (const o of this.S.objects) {
        if (o.type === 'point' && !o._seen) { o.style.label = true; }
        o._seen = true;
      }
    }
    afterChange() {
      this.sel = this.sel.filter((id) => this.S.map.has(id));
      if (this.hover && !this.S.map.has(this.hover)) this.hover = null;
      this.recordTraces();
      this.figs.tidy();
      this.render();
      this.emit('change');
      this.emit('select');
      this.autosave();
    }
    /** 拖动等连续操作时的轻量更新（不进入撤销栈） */
    live() {
      this.S.recompute();
      this.recordTraces();
      this.render();
      this.emit('live');
    }

    recordTraces() {
      for (const o of this.S.objects) {
        if (o.type !== 'trace' || !o.recording) continue;
        const p = this.S.map.get(o.def.p);
        if (!p || !p.v) continue;
        o.data = o.data || [];
        const last = o.data[o.data.length - 1];
        if (!last || V.dist(last, p.v) > 1e-3) o.data.push(p.v.slice());
        if (o.data.length > 20000) o.data.shift();
        o.v = { pts: o.data };
      }
    }

    autosave() {
      clearTimeout(this._asT);
      this._asT = setTimeout(() => UI.LS.set('sg.autosave', this.fileData()), 400);
    }

    // ------------------------------------------------------------ 选择
    select(ids, add) {
      ids = (Array.isArray(ids) ? ids : [ids]).filter((x) => x != null);
      if (add) {
        for (const id of ids) {
          const i = this.sel.indexOf(id);
          if (i >= 0) this.sel.splice(i, 1); else this.sel.push(id);
        }
      } else this.sel = ids.slice();
      if (this.figs.multi && ids.length) this.figs.touch(ids[ids.length - 1]);
      this.render();
      this.emit('select');
    }
    selected() { return this.sel.map((id) => this.S.map.get(id)).filter(Boolean); }

    // ------------------------------------------------------------ 工作面
    workPlane() {
      const w = this.work;
      const mk = (o, n, u, v) => ({ o, n, u, v, d: V.dot(n, o), center: o });
      const T = this.figs.T(); // 多个图形时以当前图形的原点为准
      if (w.kind === 'xy') return mk(V.add([0, 0, w.h || 0], T), [0, 0, 1], [1, 0, 0], [0, 1, 0]);
      if (w.kind === 'xz') return mk(V.add([0, w.h || 0, 0], T), [0, 1, 0], [1, 0, 0], [0, 0, 1]);
      if (w.kind === 'yz') return mk(V.add([w.h || 0, 0, 0], T), [1, 0, 0], [0, 1, 0], [0, 0, 1]);
      try {
        const pl = this.S.ctx.plane(w.ref);
        return Object.assign({}, pl, { center: V.centroid(pl.anchors || [pl.o]) });
      } catch (e) {
        this.work = { kind: 'xy', h: 0 };
        return this.workPlane();
      }
    }
    workPlaneLabel() {
      const w = this.work;
      if (w.kind === 'xy') return w.h ? '水平面 z = ' + SG.Exact.fmtNum(w.h) : '底面（xOy 平面，z = 0）';
      if (w.kind === 'xz') return '竖直面 y = ' + SG.Exact.fmtNum(w.h || 0) + '（正面）';
      if (w.kind === 'yz') return '竖直面 x = ' + SG.Exact.fmtNum(w.h || 0) + '（侧面）';
      if (Array.isArray(w.ref)) return '平面 ' + w.ref.map((id) => (this.S.map.get(id) || {}).name || '?').join('');
      const o = this.S.map.get(w.ref);
      return o ? (o.type === 'polygon' ? '平面 ' : '') + this.S.displayName(o) : '底面';
    }
    setWork(w) {
      if (w.kind === 'ref') this.figs.touch(Array.isArray(w.ref) ? w.ref[0] : w.ref); // 工作面各图形各设各的
      this.work = w;
      this.render();
      this.emit('work');
      this.autosave();
    }

    // ------------------------------------------------------------ 绘制
    render() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = null; this.draw(); });
    }
    viewOptions(exportMode) {
      const v = Object.assign({}, this.view, { exportMode });
      if (this.figs.multi) v.origin = this.figs.T();
      if (this.board && this.board.use(exportMode)) { const c = this.board.cfg; v.lineScale = (v.lineScale || 1) * c.width; v.fontSize = c.font; }
      const isDefault = this.work.kind === 'xy' && !this.work.h;
      if (!exportMode && this.view.workGrid && !isDefault) v.workPlane = this.workPlane();
      return v;
    }
    highlightMap() {
      const hl = new Map();
      for (const id of this.pickHL) hl.set(id, 'pick');
      for (const id of this.sel) hl.set(id, 'sel');
      if (this.hover && !hl.has(this.hover)) hl.set(this.hover, 'hover');
      return hl;
    }
    /** 生成显示列表；当前图形以外的图形停在各自的视角，单独画；锁定的不参与点选 */
    buildDL(exportMode, extra) {
      if (SG.TextUI && !this.gliding) SG.TextUI.settle(this);
      const S = this.S, B = SG.Renderer.build, view = this.viewOptions(exportMode);
      const cur = this.figs.cur(), pins = S.figs.filter((f) => f !== cur);
      if (!pins.length) return B(S, this.cam, view, extra);
      const sub = (test) => Object.create(S, { objects: { writable: true, value: S.objects.filter((o) => test(S.figOf(o.id))) } });
      const ids = new Set(pins.map((f) => f.id));
      const dl = B(sub((f) => !ids.has(f)), this.cam, view, extra);
      const plain = Object.assign({}, view, { ground: false, grid3d: false, axes: false, workPlane: null });
      for (const f of pins) {
        const d = B(sub((g) => g === f.id), this.figs.camOf(f.id), plain, { hl: extra.hl });
        for (const k of ['bg', 'fills', 'lines', 'marks', 'points', 'labels', 'over']) dl[k] = d[k].concat(dl[k]);
        if (!f.pin) for (const k of Object.keys(dl.hits)) dl.hits[k] = dl.hits[k].concat(d.hits[k]);
      }
      return dl;
    }
    draw() {
      const cv = this.canvas;
      if (!cv) return;
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      this.cam.setSize(w, h);
      this.figs.settle();
      const ctx = this.ctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const bd = this.board;
      ctx.fillStyle = bd ? bd.bg() : '#fff';
      ctx.fillRect(0, 0, w, h);
      const dl = this.buildDL(false, { hl: this.highlightMap(), preview: this.preview });
      if (bd && bd.use()) bd.mapDL(dl);
      SG.Backend.draw(ctx, dl);
      this.dl = dl;
      this.figs.drawFrames(ctx);
      if (this.ui) this.ui.overlay(ctx);
      this.emit('draw');
    }

    /** 依次给出决定图形大小的点（及半径） */
    eachExtent(objs, add) {
      for (const o of objs) {
        if (!o.v || o.hidden) continue;
        if (o.type === 'point') add(o.v);
        if (o.type === 'sphere') add(o.v.c, o.v.r);
        if (o.type === 'flat') SG.Flat.corners(o).forEach((p) => add(p));
        if (o.type === 'curve') for (const r of o.v.runs) r.forEach((p, i) => { if (i % 4 === 0 || i === r.length - 1) add(p); });
        if (o.type === 'surface') o.v.P.forEach((p, i) => { if (i % 3 === 0) add(p); });
        if (o.type === 'solid' && o.v.curved) { const c = o.v.curved; add(c.c0, c.r1); add(c.c1, Math.max(c.r2, 0.01)); }
        if (o.type === 'plane') for (const p of SG.Renderer.planeCorners(o.v, o.style.size)) add(p);
      }
    }
    /** 有多个图形时：整页（图形和字迹）一起缩放、平移到屏幕中间 */
    fitPage(top) {
      const cam = this.cam, W = this.canvas.clientWidth, H = this.canvas.clientHeight;
      cam.setSize(W, H);
      this.ink.settle();
      const bs = this.figs.list.map((f) => this.figs.box(f.id)).concat(this.ink.strokes.map((s) => this.ink.box(s))).filter(Boolean);
      if (!bs.length) return;
      const b = SG.Ink.unionAll(bs), k = Math.max((top ? 0.2 : 3) / cam.scale, Math.min(top || 3, (W * 0.86) / Math.max(1, b[2] - b[0]), (H * 0.74) / Math.max(1, b[3] - b[1])));
      const cx = cam.cx, cy = cam.cy;
      cam.scale *= k;
      cam.panX += -((b[0] + b[2]) / 2 - cx) * k - (cx - W / 2);
      cam.panY += -((b[1] + b[3]) / 2 - cy) * k - (cy - H / 2);
      this.render();
    }
    /** 用左侧工具画好一个模板后：只有一个图形时适应窗口；多个图形时给新的图形找个空位 */
    afterTemplate(id, own) {
      const f = this.figs.multi && this.S.fig(this.S.figOf(id));
      if (this.figs.list.length < 2) {
        if (this.ink.strokes.length) this.ink.keepScreen(() => this.fit(this.ink.ai.freeRect(new Set()))); // 有字迹：放在空处，字迹不动
        else this.fit();
        return;
      }
      if (own && f) { this.ink.ai.placeBeside(f, new Set()); this.figs.flash(f.id); } else this.reveal([id]);
      this.render();
    }
    /** 对象在屏幕上的范围 */
    screenBox(ids) {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const o of ids.map((i) => this.S.map.get(i))) {
        if (!o || !o.v || o.err) continue;
        const cam = this.figs.camOf(o.id);
        for (const p of this.ui.samples(o)) { const s = cam.project(p); b[0] = Math.min(b[0], s[0]); b[1] = Math.min(b[1], s[1]); b[2] = Math.max(b[2], s[0]); b[3] = Math.max(b[3], s[1]); }
      }
      return isFinite(b[0]) ? b : null;
    }
    /** 对象（的中心）在屏幕里看得见吗 */
    onScreen(b) { const x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2; return x > 10 && y > 10 && x < this.canvas.clientWidth - 10 && y < this.canvas.clientHeight - 10; }
    /** 对象在屏幕外时，把画面移过去 */
    reveal(ids) {
      this.figs.settle();
      const b = this.screenBox(ids);
      if (!b || this.onScreen(b)) return;
      this.cam.panX += this.canvas.clientWidth / 2 - (b[0] + b[2]) / 2;
      this.cam.panY += this.canvas.clientHeight / 2 - (b[1] + b[3]) / 2;
      const f = this.S.figOf(ids[0]);
      if (f) this.figs.flash(f);
      this.render();
      this.autosave();
    }
    /** 适应 / 对准：把画布上的全部东西（图形、截面图、文字、字迹）放到屏幕中间，都看得见 */
    gather() {
      if (this.figs.list.length > 1) for (let i = 0; i < 3; i++) { this.fitPage(200); this.draw(); } // 一次到位：缩得再小也放得回来
      else if (this.S.objects.some((o) => o.v && !o.hidden && o.type !== 'param')) this.fit();
      const cam = this.cam, W = this.canvas.clientWidth, H = this.canvas.clientHeight, vc = document.getElementById('viewctl');
      const res = vc && !vc.classList.contains('closed') && vc.offsetWidth && W > 500 ? vc.offsetWidth + 16 : 0, mx = Math.min(40, W * 0.06), R = [mx, Math.min(64, H * 0.1), W - res - mx, H - Math.min(64, H * 0.1)];
      const isText = (id) => { const o = this.S.map.get(id); return o && (o.type === 'point' || o.type === 'measure' || o.type === 'mark' || o.type === 'flat'); };
      for (let i = 0; i < 4; i++) { // 字的大小不随缩放变，多量几次
        this.ink.settle();
        if (SG.TextUI) SG.TextUI.settle(this);
        this.draw();
        // 每项 [基准 x, y, 左, 上, 右, 下]：基准随缩放走，四边离基准的距离里，图形随缩放、字的大小不变（fix）
        const hard = [this.screenBox(this.S.objects.filter((o) => !o.hidden).map((o) => o.id))].concat(this.ink.strokes.map((s) => this.ink.box(s))).filter((b) => b && b.every(isFinite));
        const soft = this.dl.hits.labels.filter((l) => isText(l.id)).map((l) => { const c = (this.S.map.get(l.of || l.id) || {}).type === 'point', x = c ? l.x + l.w / 2 : l.x, y = l.y + l.h / 2; return [x, y, l.x - x, -l.h / 2, l.x + l.w - x, l.h / 2]; });
        if (!hard.length && !soft.length) break;
        const cx = cam.cx, cy = cam.cy, span = (k) => SG.Ink.unionAll(hard.map((b) => [(b[0] - cx) * k, (b[1] - cy) * k, (b[2] - cx) * k, (b[3] - cy) * k]).concat(soft.map(([x, y, l, t, r, d]) => [(x - cx) * k + l, (y - cy) * k + t, (x - cx) * k + r, (y - cy) * k + d])));
        const b = span(1), rw = R[2] - R[0], rh = R[3] - R[1], big = Math.max(b[2] - b[0], b[3] - b[1]);
        if (b[0] + cx >= R[0] - 1 && b[1] + cy >= R[1] - 1 && b[2] + cx <= R[2] + 1 && b[3] + cy <= R[3] + 1 && (i || this.S.objects.length)) break;
        let k = this.S.objects.length || big > 150 ? 1 : 240 / Math.max(1, big);
        const ok = (q) => { const u = span(q); return u[2] - u[0] <= rw && u[3] - u[1] <= rh; };
        if (!ok(k)) { let lo = Math.min(k, 0.2 / cam.scale), hi = k; for (let n = 0; n < 40; n++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; } k = lo; }
        const u = span(k);
        cam.scale *= k;
        cam.panX += (R[0] + R[2]) / 2 - cx - (u[0] + u[2]) / 2;
        cam.panY += (R[1] + R[3]) / 2 - cy - (u[1] + u[3]) / 2;
      }
      this.render();
      this.autosave();
    }
    /** 根据场景内容调整视野 */
    fit(rect) {
      if (!rect && this.figs.list.length > 1) { this.fitPage(); return; }
      this.figs.settle();
      this.S.recompute();
      let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      const add = (p, r) => { r = r || 0; for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], p[i] - r); max[i] = Math.max(max[i], p[i] + r); } };
      this.eachExtent(this.S.objects.filter((o) => !(this.S.fig(this.S.figOf(o.id)) || {}).flat), add);
      if (!isFinite(min[0])) { min = [-2, -2, 0]; max = [2, 2, 2]; }
      if (rect) { // 放进屏幕上指定的区域
        const W = this.canvas.clientWidth, H = this.canvas.clientHeight;
        this.cam.setSize(rect.w, rect.h);
        this.cam.fit(min, max, 0.8);
        this.cam.setSize(W, H);
        this.cam.panX = rect.x + rect.w / 2 - W / 2;
        this.cam.panY = rect.y + rect.h / 2 - H / 2;
        this.render();
        return;
      }
      // 右下角的视角控制器展开时，让出它所占的宽度，避免图形被挡住
      const W = this.canvas.clientWidth, H = this.canvas.clientHeight;
      const vc = document.getElementById('viewctl');
      const res = vc && !vc.classList.contains('closed') && vc.offsetWidth && W > 500 ? vc.offsetWidth + 16 : 0;
      this.cam.setSize(W - res, H);
      this.cam.fit(min, max);
      this.cam.setSize(W, H);
      this.cam.panX = -res / 2;
      this.render();
    }

    /** 拖动旋转时是否锁定方向（未设置时：触屏设备默认开启） */
    rotLockOn() {
      if (this.view.rotLock != null) return !!this.view.rotLock;
      return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    }
    /**
     * 规范俯仰角：默认可以翻过头顶连续转（取值折回 (-180°, 180°]，越过 ±90° 后图形上下颠倒）；
     * 打开"保持 z 轴朝上"时限制在 ±89.9°。
     */
    fixEl(el) {
      if (this.view.upright) return Math.max(-89.9, Math.min(89.9, el));
      el = ((el % 360) + 360) % 360;
      return el > 180 ? el - 360 : el;
    }
    /** 按角度旋转视角：dAz 绕竖直轴（正值 = 图形向左转），dEl 俯仰（正值 = 看到更多顶面） */
    rotateView(dAz, dEl) {
      if (!this.figs.turnable()) return;
      const cam = this.cam, now = Date.now(), all = this.figs.others();
      if (now - (this._turnT || 0) > 700) this.figs.flash(all.map((f) => f.id).concat((this.figs.cur() || {}).id || [])); // 开始转：闪一下，看清转的是哪个
      this._turnT = now;
      const turn = (p) => {
        if (p.mode === 'oblique') p.yaw -= dAz;
        else { p.az = (((p.az + dAz) % 360) + 540) % 360 - 180; p.el = this.fixEl(p.el + (dEl || 0)); }
        return p;
      };
      turn(cam);
      for (const f of all) f.view = turn(Object.assign({}, f.view));
      cam.update();
      this.render();
      this.emit('camera');
      this.autosave();
    }
    /** 直接设置视角（不改变缩放与位置） */
    setAngles(az, el) {
      if (!this.figs.turnable()) return;
      const cam = this.cam;
      if (cam.mode === 'oblique') { cam.mode = 'ortho'; this.emit('viewmode'); }
      const set = (p) => { if (az != null) p.az = ((az % 360) + 540) % 360 - 180; if (el != null) p.el = this.fixEl(el); return p; };
      set(cam);
      for (const f of this.figs.others()) f.view = set(Object.assign({}, f.view, { mode: 'ortho' }));
      cam.update();
      this.render();
      this.emit('camera');
      this.autosave();
    }

    /**
     * 设置视角基准面：ref 为平面 / 多边形 id 或三点数组；null 恢复为 xOy 底面。
     * 切换时保持画面不动，只改变之后旋转所参照的"地面"。
     */
    setViewBase(ref) {
      if (ref != null) this.figs.touch(Array.isArray(ref) ? ref[0] : ref); // 基准面各图形各设各的
      if (!this.figs.turnable()) return;
      const cam = this.cam;
      let base = null;
      if (ref != null) {
        this.S.recompute();
        const pl = this.S.ctx.plane(ref);
        let n = V.norm(pl.n);
        // 法向取当前看到的那一侧为"上"（几乎侧对着看时，取屏幕上方一侧）
        const up = V.dot(n, cam.a2), fw = V.dot(n, cam.F);
        if (Math.abs(fw) > 0.1 ? fw < 0 : up < 0) n = V.neg(n);
        let e1 = V.sub(pl.u, V.scale(n, V.dot(pl.u, n)));
        e1 = V.norm(e1);
        const e2 = V.cross(n, e1);
        let label;
        if (Array.isArray(ref)) label = '平面 ' + ref.map((id) => (this.S.map.get(id) || {}).name || '?').join('');
        else { const o = this.S.map.get(ref); label = (o && o.type === 'polygon' ? '平面 ' : '') + this.S.displayName(o); }
        base = { e1, e2, n, label };
      }
      const F = cam.F.slice(), right = cam.a1.slice();
      if (cam.mode === 'oblique') { cam.mode = 'ortho'; this.emit('viewmode'); }
      cam.base = base;
      const a = cam.anglesFor(F, right);
      cam.az = a.az; cam.el = this.fixEl(a.el);
      cam.update();
      this.render();
      this.emit('camera');
      this.emit('viewbase');
      this.autosave();
    }
    viewBaseLabel() { return this.cam.base ? this.cam.base.label || '自定义平面' : '底面 xOy'; }

    setView(az, el) {
      if (!this.figs.turnable()) return;
      for (const f of this.figs.others()) f.view = { mode: 'ortho', az, el, yaw: 0, base: null };
      this.cam.mode = 'ortho';
      if (this.cam.base) { this.cam.base = null; this.emit('viewbase'); }
      this.cam.az = az; this.cam.el = el;
      this.cam.update();
      if (this.figs.list.length < 2) this.fit(); else { this.figs.flash(); this.autosave(); }
      this.emit('viewmode');
    }

    // ------------------------------------------------------------ 导出
    exportDL() {
      this.figs.settle();
      const dl = this.buildDL(true, {});
      if (this.ink && this.view.exportInk !== false) this.ink.addTo(dl);
      if (this.board && this.board.use(true)) this.board.mapDL(dl);
      return dl;
    }
    exportCanvas(scale) {
      scale = scale || 3;
      const dl = this.exportDL();
      const tmp = document.createElement('canvas');
      const box = SG.HUD ? SG.HUD.addToExport(this, dl, SG.Export.measure(dl)) : SG.Export.measure(dl);
      const m = 16;
      tmp.width = Math.ceil((box.w + 2 * m) * scale);
      tmp.height = Math.ceil((box.h + 2 * m) * scale);
      const ctx = tmp.getContext('2d');
      ctx.setTransform(scale, 0, 0, scale, (-box.x + m) * scale, (-box.y + m) * scale);
      ctx.fillStyle = this.board ? this.board.bg(true) : '#fff';
      ctx.fillRect(box.x - m, box.y - m, box.w + 2 * m, box.h + 2 * m);
      SG.Backend.draw(ctx, dl);
      return tmp;
    }
    exportPNG() {
      this.exportCanvas(3).toBlob((b) => UI.download(this.baseName() + '.png', b));
    }
    exportSVG() {
      const dl = this.exportDL();
      const box = SG.HUD ? SG.HUD.addToExport(this, dl, SG.Export.measure(dl)) : SG.Export.measure(dl);
      const m = 16;
      const svg = SG.Backend.toSVG(dl, { x: box.x - m, y: box.y - m, w: box.w + 2 * m, h: box.h + 2 * m }, this.board ? this.board.bg(true) : '#fff');
      UI.download(this.baseName() + '.svg', svg, 'image/svg+xml');
    }
    copyPNG() {
      this.exportCanvas(3).toBlob(async (b) => {
        if (UI.isNative()) { UI.download(this.baseName() + '.png', b); return; } // APK 中改为分享图片
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
          UI.toast('图片已复制，可直接粘贴到 Word / PPT 中', 'ok');
        } catch (e) { UI.toast('复制失败：浏览器不允许访问剪贴板，请改用导出 PNG', 'err'); }
      });
    }
    // ------------------------------------------------------------ 左上角浮动面板
    hudHas(kind, id) { return this.hud.items.some((x) => x.kind === kind && x.id === id); }
    hudToggle(kind, id, on) {
      const has = this.hudHas(kind, id);
      if (on == null) on = !has;
      if (on && !has) this.hud.items.push({ kind, id });
      if (!on && has) this.hud.items = this.hud.items.filter((x) => !(x.kind === kind && x.id === id));
      this.hud.open = true;
      this.emit('hud');
      this.autosave();
    }
    setControls(list) {
      this.controls = list;
      const ids = new Set(list.map((c) => c.id));
      this.hud.items = this.hud.items.filter((x) => x.kind !== 'ctl' || ids.has(x.id));
      this.emit('controls');
      this.emit('hud');
      this.autosave();
    }

    /** 当前题目（从题目新建时生成）：题目信息、控制面板、示意图视角等 */
    setProblem(p, silent) {
      this.problem = p;
      if (p && !p.state) p.state = {};
      this.emit('problem', silent);
      if (!silent) this.autosave();
    }
    problemJSON() {
      if (!this.problem) return null;
      const p = Object.assign({}, this.problem);
      delete p.images;
      delete p.runtime;
      return JSON.parse(JSON.stringify(p));
    }

    fileData() {
      this.figs.stash();
      return { scene: this.S.toJSON(), cam: this.cam.toJSON(), work: this.work, problem: this.problemJSON(), controls: this.controls, hud: this.hud, ink: this.ink ? this.ink.toJSON() : undefined };
    }
    /** 文件名（不含扩展名）：上次保存时填的名称，否则用题目标题 */
    baseName() {
      const pb = this.problem && this.problem.info;
      const n = this.fileName || (pb && pb.title) || '立体几何';
      return n.replace(/[\\/:*?"<>|]/g, '_').trim() || '立体几何';
    }
    async saveFile() {
      const r = await UI.form('保存', [{ key: 'n', label: '文件名', value: this.baseName() }], '保存');
      if (!r) return;
      this.fileName = (r.n || '').replace(/\.json$/i, '').trim() || null;
      UI.download(this.baseName() + '.json', JSON.stringify(this.fileData(), null, 1), 'application/json');
    }
    loadData(data, keepUndo) {
      const snap = this.snapshot();
      this.docNo = (this.docNo || 0) + 1; // 换了一张图：还没回答完的 AI 不会画到新图上
      if (SG.Archive) SG.Archive.setArc(this, null);
      try {
        const sc = data.scene || data;
        if (!sc.objects) throw new Error('文件格式不正确');
        this.S.load(sc);
        if (this.ui) this.ui.dirs.clear();
        this.markSeen();
        this.S.recompute();
        if (data.cam) this.cam.load(data.cam);
        this.work = data.work || { kind: 'xy', h: 0 };
        if (this.figs.adopt() && this.figs.repair()) UI.toast('已把误归在一起的图形拆开，现在各转各的', 'ok');
        if (this.ink) this.ink.load(data.ink);
        this.controls = Array.isArray(data.controls) ? data.controls : [];
        this.hud = data.hud && Array.isArray(data.hud.items) ? data.hud : { items: [] };
        this.setProblem(data.problem || null, true);
        this.emit('controls');
        this.emit('hud');
        if (keepUndo !== false) this.pushUndo(snap);
        this.sel = [];
        this.afterChange();
        this.emit('viewmode');
        this.emit('work');
      } catch (e) {
        this.restore(snap);
        UI.toast('打开失败：' + e.message, 'err');
      }
    }
  }

  SG.App = App;
  SG.PROVIDERS = PROVIDERS;
  SG.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
})(globalThis.SG = globalThis.SG || {});
