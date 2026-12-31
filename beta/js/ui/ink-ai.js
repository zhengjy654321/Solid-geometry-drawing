/*
 * AI 笔：用画笔里的"AI 笔"写下作图要求（辅助线、一道题……），点"合成"后把字迹作为图片发给看图模型，
 * 按返回的作图指令画出来。写过的笔迹带 ai 标记；合成成功后标记 sent，默认不再重发。
 */
(function (SG) {
  'use strict';
  const { UI } = SG;
  const { h } = UI;

  const INK_PROMPT = `

# 七、手写输入（本次的要求写在图片里）
用户用手写笔在画布上写下了作图要求，以图片形式给出：图1 只有手写笔迹；图2（如果有）是同一时刻的画布截图：当前图形（标出了全部点的名称）加上手写笔迹，可以看出字写在哪里、线画在哪里。
请先认字，再判断属于哪种情况：
1. 对当前图形的作图要求（如"过 A 作 BC 的垂线""取 PC 中点 E 连 BE""作二面角的平面角"）→ mode 为 "add"，只输出新增 / 修改的指令。
2. 直接在图上画的草图（一条线、一个圈、一个点）→ 根据图2 中的位置判断它连接或指向哪些对象（靠近某个点、中点、棱时就取那个对象），用构造型指令作出，mode 为 "add"。
3. 手抄的一道题，或要求另外画一个独立的图形（如"旁边再画一个立方体"）→ mode 为 "new"，像在空白画布上一样从原点开始画出整个图形：不要引用当前图形中的对象，也不用考虑位置和避让（程序会保留原图，把新图自动放到字迹旁的空白处），直接使用题目中的名称，A、B、C 等与原图重复没有关系；包括题目中给出的点、线、动点；外层立体用真正的立体指令，并画出解题要用的参考线（见"新画一道题的图时"），但不需要写解题过程。当前画布为空时也用 "new"。
认字注意：手写可能潦草，结合立体几何常识与图中已有的点名来判断（如 1 与 l、O 与 0、B 与 8、⊥、∥、∠、下标）。
输出仍是一个 JSON 对象，在原有字段之外增加两个字段：
"read": "你认出的手写内容，逐字转写成文字（草图则简述画了什么）",
"mode": "add" 或 "new"
如果看不清或无法判断要画什么，commands 给空数组，并在 message 中说明哪里看不清、需要用户怎么改。`;


  class InkAI {
    constructor(ink) {
      this.ink = ink;
      this.app = ink.app;
      this.box = h('div', { id: 'aibox', class: 'hidden' });
      this.app.canvas.parentElement.appendChild(this.box);
      this.pill = h('button', { id: 'aipill', class: 'hidden', title: '展开 AI 笔的结果', onclick: () => this.fold(false) });
      this.app.canvas.parentElement.appendChild(this.pill);
    }
    /** 看图用的模型（所有密钥里能看图的都可以选） */
    info() { return SG.Keys.pick(this.app.settings.ai, this.ink.o.aiModel || 'deepseek-flash', true); }
    model() { return this.info().ref; }
    /** 思考强度的选项与当前值（随模型不同） */
    thinks() { const c = SG.ModelUI.caps(this.info().provider); return (c.always ? [] : [['off', '不思考（快）']]).concat(c.efforts.map(([v, l]) => [v, '思考强度：' + l])); }
    think() { const t = this.ink.o.aiThink; return this.thinks().some(([v]) => v === t) ? t : SG.ModelUI.effortFor(this.info().provider, t); }
    fresh() { return this.ink.strokes.filter((s) => s.ai && !s.sent); }
    all() { return this.ink.strokes.filter((s) => s.ai); }
    stop() { if (this.busy) this.busy.abort(); }

    // ------------------------------------------------------------ 图片
    /** 把给定范围画成图片；draw(ctx) 用屏幕坐标绘制。返回 { url, map(屏幕点 → 图片像素) } */
    shot(b, max, draw) {
      const m = 24, w = b[2] - b[0] + 2 * m, H = b[3] - b[1] + 2 * m;
      const k = Math.min(3, max / Math.max(w, H));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(H * k));
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.setTransform(k, 0, 0, k, (m - b[0]) * k, (m - b[1]) * k);
      ctx.lineCap = ctx.lineJoin = 'round';
      draw(ctx);
      return { url: cv.toDataURL('image/png'), map: (p) => [Math.round((p[0] - b[0] + m) * k), Math.round((p[1] - b[1] + m) * k)] };
    }
    union(list) { return SG.Ink.unionAll(list.map((s) => this.ink.box(s))); }
    /** 当前画面（图形 + 全部字迹）的截图，白底原色，点名全部标出 */
    viewImage() {
      const ink = this.ink, app = this.app, st = app.canvas, pts = app.S.objects.filter((o) => o.type === 'point' && !o.hidden && o.v), old = pts.map((o) => o.style.label);
      ink.settle();
      ink.raw = true;
      try {
        pts.forEach((o) => { o.style.label = true; });
        const dl = app.buildDL(true, {});
        return this.shot([0, 0, st.clientWidth, st.clientHeight], 1600, (ctx) => { SG.Backend.draw(ctx, dl); ink.strokes.forEach((s) => ink.stroke(ctx, s)); }).url;
      } finally { ink.raw = false; pts.forEach((o, i) => { o.style.label = old[i]; }); }
    }
    images(list) {
      this.ink.raw = true; // 发给 AI 的图片总是白底、原色
      try { return this.images0(list); } finally { this.ink.raw = false; }
    }
    images0(list) {
      const ink = this.ink, app = this.app, figs = app.figs;
      // 并排多个图形时，图2 只画要求所针对的那个
      const cam = figs.multi ? figs.camOf(figs.cur().id) : app.cam;
      const S = figs.multi ? Object.create(app.S, { objects: { writable: true, value: figs.objects(figs.cur().id) } }) : app.S;
      ink.settle();
      const ub = SG.Ink.unionAll, sb = this.union(list);
      const strokes = (ctx) => list.forEach((s) => ink.stroke(ctx, s));
      const out = { urls: [this.shot(sb, 1600, strokes).url], note: '' };
      if (!S.objects.some((o) => o.v && !o.hidden)) return out;
      // 图2：暂时显示全部点名
      const pts = S.objects.filter((o) => o.type === 'point' && !o.hidden && o.v && !o.err), old = pts.map((o) => o.style.label);
      let dl;
      try { pts.forEach((o) => { o.style.label = true; }); dl = SG.Renderer.build(S, cam, Object.assign(app.viewOptions(true), { lineScale: 1, fontSize: 17 }), {}); } finally { pts.forEach((o, i) => { o.style.label = old[i]; }); }
      const c = SG.Backend.contentBox(dl);
      const im = this.shot(ub([sb, [c.x, c.y, c.x + c.w, c.y + c.h]]), 1500, (ctx) => { SG.Backend.draw(ctx, dl); strokes(ctx); });
      out.urls.push(im.url);
      out.note = '图2 中各点的像素位置：' + pts.map((o) => o.name + '(' + im.map(cam.project(o.v)).join(',') + ')').join(' ');
      // 接近直线的长笔画多半是草图上的线：给出端点
      const lines = [];
      for (const s of list) {
        const q = ink.screen(s), a = q[0], z = q[q.length - 1], d = Math.hypot(z[0] - a[0], z[1] - a[1]);
        let len = 0;
        for (let i = 1; i < q.length; i++) len += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
        if (d > 60 && d / len > 0.95) lines.push('(' + im.map(a).join(',') + ')→(' + im.map(z).join(',') + ')');
      }
      if (lines.length) out.note += '\n接近直线的笔画（图2 像素）：' + lines.slice(0, 20).join(' ');
      return out;
    }

    // ------------------------------------------------------------ 发送
    /** 合成：把 list 这些笔迹发给 AI。fix 为用户改正后的文字 */
    async run(list, fix) {
      const app = this.app, ink = this.ink, ai = app.settings.ai;
      if (this.busy) { this.stop(); return; }
      if (!list.length) { UI.toast('先用 AI 笔写点什么'); return; }
      if (!SG.Keys.has(ai)) { SG.openSettings(app, 'ai'); UI.toast('请先在设置中添加密钥，或输入激活密码'); return; }
      const ids = new Set(list.map((s) => s.id));
      ink.settle();
      const figs = app.figs;
      if (figs.multi) { const g = figs.source(figs.nearest(this.union(list))); if (g) figs.setCur(g.id); } // 要求是写给最近的那个图形的
      const im = this.images(list);
      const P = SG.AIPrompt;
      const ask = (fix ? '用户已把手写内容改正为下面的文字，以此为准（图片仅供参考位置）：\n' + fix : '作图要求写在图片中，请认出来并完成。') + (im.note ? '\n\n' + im.note : '');
      const messages = [
        { role: 'system', content: P.SYSTEM_PROMPT + P.CONTROLS_PROMPT + INK_PROMPT },
        { role: 'user', content: [{ type: 'text', text: P.buildUserMessage(app, ask, { problem: true }) }].concat(im.urls.map((url) => ({ type: 'image_url', image_url: { url } }))) },
      ];
      const ctrl = new AbortController();
      const run = { ids, ink: ink.epoch0, fig: figs.active };
      this.busy = ctrl;
      ink.syncBar();
      const ui = this.open(true);
      ink.glow = ids;
      ink.schedule();
      setTimeout(() => { ink.glow = null; ink.schedule(); }, 700);
      const t0 = Date.now(), th = this.think(), model = this.model();
      let phase = '正在认字、想怎么画', got = 0;
      const tick = () => { this.say(ui, phase + '…（' + Math.round((Date.now() - t0) / 1000) + ' 秒' + (got ? '，已生成 ' + got + ' 字' : '') + '）'); };
      tick();
      const timer = setInterval(tick, 1000);
      try {
        for (let k = 0; ; k++) {
          let before = ui.text;
          if (before) before += '\n\n——— 重试 ———\n';
          const res = await SG.Keys.chat(app, model, {
            think: th !== 'off', effort: th, messages, signal: ctrl.signal,
            onDelta: ({ content, reasoning }) => {
              // 只记下文字，由 flush 每隔一会儿显示一次，避免写字时卡顿
              if (reasoning) { ui.text = before + reasoning; this.flush(ui); }
              if (content && !got) { phase = '正在写作图指令'; got = content.length; tick(); }
              got = content.length;
            },
          });
          if (ctrl.signal.aborted) throw Object.assign(new Error(), { name: 'AbortError' });
          let data;
          try {
            data = P.parseReply(res.content);
            await this.apply(data, run, k === 0);
            clearInterval(timer);
            this.done(ui, data, run);
            break;
          } catch (e) {
            if (e.cancelled || k >= 1) { if (data) e.read = data.read; throw e; }
            // 指令有误：把错误告诉 AI，自动重试一次
            phase = '画的时候出错了，正在让 AI 改正'; got = 0;
            messages.push({ role: 'assistant', content: res.content }, { role: 'user', content: '执行出错：' + e.message + '\n图形没有任何改变。请修正后重新输出完整的 JSON。' });
          }
        }
      } catch (e) {
        clearInterval(timer);
        ui.det.open = false;
        if (e.name === 'AbortError') this.say(ui, '已停止，图形没有改动。');
        else {
          ui.status.className = 'st err';
          this.say(ui, e.cancelled ? '已取消，图形没有改动。' : '没有合成成功：' + e.message);
          if (e.read) this.readRow(ui, e.read, run);
        }
      } finally {
        clearInterval(timer);
        this.busy = null;
        ui.stop.remove();
        ink.syncBar();
      }
    }

    /** 执行返回的指令（整体为一个撤销步骤） */
    async apply(data, run, strict) {
      const app = this.app, ink = this.ink, S = app.S;
      const cmds = Array.isArray(data.commands) ? data.commands : [];
      const ctls = Array.isArray(data.controls) ? data.controls : [];
      run.created = [];
      if (!cmds.length && !ctls.length) { run.none = true; return; }
      const isNew = !S.objects.length || data.mode === 'new';
      const beside = isNew && S.objects.length > 0;
      if (run.ink !== ink.epoch0) throw Object.assign(new Error('画布已换成别的文件'), { cancelled: true });
      if (run.fig) app.figs.setCur(run.fig);
      const snap = app.snapshot();
      let fig = null;
      try {
        if (beside) { // 保留原图，在旁边另画一个
          const b = app.figs.build(() => SG.AIPrompt.runAll(app, cmds));
          fig = b.fig;
          run.created = b.res.created;
        } else {
          run.created = SG.AIPrompt.execute(app, cmds).created;
          app.undoStack.pop();
        }
        const fake = strict && isNew ? SG.AIPrompt.fakeSolid(app, fig) || S.withScope(fig && fig.id, () => SG.Problem.motionByControls(app, data.read || '', ctls) || SG.Params.verify(app, data.checks, data.read, fig && fig.id)) : '';
        if (fake) throw new Error(fake);
      } catch (e) {
        app.restore(snap);
        app.afterChange();
        throw e;
      }
      app.pushUndo(snap);
      run.snap = snap;
      ink.strokes = ink.strokes.map((s) => (run.ids.has(s.id) ? Object.assign({}, s, { sent: 1 }) : s));
      if (isNew) {
        for (const id of run.created) { const o = S.map.get(id); if (o && o.type === 'point' && !o.hidden) o.style.label = true; }
        for (const o of S.objects) if (o.type === 'point' && !o.hidden && (!fig || S.figOf(o.id) === fig.id)) o.style.label = true;
        app.work = { kind: 'xy', h: 0 };
        S.recompute();
        if (fig) this.placeBeside(fig, run.ids);
        else {
          ink.keepScreen(() => {
            const cam = app.cam, turned = cam.mode !== 'ortho' || cam.base;
            cam.mode = 'ortho'; cam.base = null; cam.az = 32; cam.el = 18; cam.update();
            app.fit(this.freeRect(run.ids));
            if (turned) { app.emit('viewmode'); app.emit('viewbase'); }
          });
          for (const o of S.objects) if (o.type === 'flat') app.figs.placeFlat(o);
        }
        app.emit('work');
        app.emit('camera');
      }
      for (const o of SG.Params.loose(S, ctls, fig && fig.id)) if (run.created.includes(o.id)) ctls.push({ type: 'slider', label: o.def.label || o.name, target: o.name, key: 'val', min: o.def.min, max: o.def.max, pin: true });
      if (ctls.length) run.ctls = SG.Controls.addAI(app, ctls);
      app.afterChange();
      // 新画的对象亮几秒
      const hl = (app.pickHL = run.created.slice());
      setTimeout(() => { if (app.pickHL === hl) { app.pickHL = []; app.render(); } }, 2500);
      app.render();
    }

    /** 新图放到字迹旁的空位；放不下时整页缩小一点（字迹和其他图形留在原处） */
    placeBeside(fig, ids) {
      const app = this.app, ink = this.ink, cam = app.cam, S = app.S;
      // 没有空地时，把原有的图形缩小一些（各自留在原处）来腾地方
      let rect = null;
      for (let n = 0; n < 6 && !(rect = this.freeRect(ids, fig.id, true)); n++) ink.keepScreen(() => { cam.scale *= 0.8; });
      rect = rect || this.freeRect(ids, fig.id);
      const b = app.figs.box(fig.id), c = cam.project(SG.V.add(fig.c, fig.T)), k = cam.scale;
      const w = Math.max(b[2] - b[0], 1) / k, hh = Math.max(b[3] - b[1], 1) / k;
      const off = [((b[0] + b[2]) / 2 - c[0]) / k, ((b[1] + b[3]) / 2 - c[1]) / k];
      const most = Math.min((rect.w - 50) / w, (rect.h - 44) / hh), least = Math.min(most, 170 / Math.max(w, hh));
      let k1 = Math.min(most, Math.max(k, least));
      // 放大会连带其他图形一起变大（各绕自己的中心）：不能因此压到新图，它们之间不能互相压到，也不能撑出屏幕
      const st = app.canvas, W = st.clientWidth, H = st.clientHeight, floor = Math.min(most, 56 / Math.max(w, hh));
      const others = app.figs.centers().filter(([id]) => id !== fig.id).map(([id, p]) => [p, app.figs.box(id)]).filter(([, x]) => x);
      const lap = (a, c) => a[0] < c[2] && a[2] > c[0] && a[1] < c[3] && a[3] > c[1];
      const grow = ([p, x], r) => [p[0] + (x[0] - p[0]) * r, p[1] + (x[1] - p[1]) * r, p[0] + (x[2] - p[0]) * r, p[1] + (x[3] - p[1]) * r];
      const bad = (z) => others.some((o, i) => {
        const x = o[1], g = grow(o, z / k);
        const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2, u = (w * z) / 2 + 12, v = (hh * z) / 2 + 12;
        const hit = lap(g, [cx - u, cy - v, cx + u, cy + v]) || others.some((q, j) => j > i && !lap(x, q[1]) && lap(g, grow(q, z / k)));
        const inside = x[0] >= 0 && x[1] >= 0 && x[2] <= W && x[3] <= H;
        return hit || (inside && (g[0] < 0 || g[1] < 0 || g[2] > W || g[3] > H));
      });
      while (k1 > k && k1 > floor && bad(k1)) k1 = Math.max(k, floor, k1 * 0.93);
      if (Math.abs(k1 - k) > 1e-9) ink.keepScreen(() => { cam.scale = k1; });
      app.figs.keep([[fig.id, [rect.x + rect.w / 2 - off[0] * k1, rect.y + rect.h / 2 - off[1] * k1]]]);
      S.recompute();
    }

    /** 画布上避开字迹和各种面板的最大空白区域（优先放在字迹左边） */
    freeRect(ids, skipFig, strict) {
      const ink = this.ink, st = this.app.canvas.parentElement, W = st.clientWidth, H = st.clientHeight;
      let x1 = W - (this.app.board && this.app.board.on ? 50 : 10), y0 = 52, y1 = H - 50;
      const sr = st.getBoundingClientRect(), on = (e) => e && e.offsetWidth && !e.classList.contains('hidden');
      if (on(ink.bar)) { const r = ink.bar.getBoundingClientRect(), t = r.top - sr.top; if (t < H / 2) { y0 = r.bottom - sr.top + 8; y1 = H - 90; } else y1 = t - 8; }
      const vc = document.getElementById('viewctl');
      if (W > 500 && on(vc) && !vc.classList.contains('closed')) x1 = Math.min(x1, W - vc.offsetWidth - 18);
      if (W > 900 && on(this.box)) x1 = Math.min(x1, W - this.box.offsetWidth - 18);
      let d = 40, cl;
      do { cl = ink.clusters(ink.strokes.filter((s) => !s.a), d); d *= 1.6; } while (cl.length > 7);
      const obs = cl.map((c) => ({ b: [c.b[0] - 24, c.b[1] - 18, c.b[2] + 24, c.b[3] + 18], own: c.list.some((s) => ids.has(s.id)) }));
      // 已有的图形也要避开，离远一点
      const figs = this.app.figs;
      for (const f of figs.list) { const b = f.id !== skipFig && figs.box(f.id); if (b) obs.push({ b: [b[0] - 55, b[1] - 50, b[2] + 55, b[3] + 50] }); }
      const cut = (lo, hi, i) => [...new Set([lo, hi].concat(obs.flatMap((o) => [o.b[i], o.b[i + 2]]).filter((v) => v > lo && v < hi)))].sort((a, b) => a - b);
      const xs = cut(10, x1, 0), ys = cut(y0, y1, 1), own = obs.filter((o) => o.own);
      let best = null, bs = 0;
      for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) for (let k = 0; k < ys.length; k++) for (let l = k + 1; l < ys.length; l++) {
        const w = xs[j] - xs[i], hh = ys[l] - ys[k];
        const left = own.length && own.every((o) => xs[j] <= o.b[0] + 1);
        // 够大就行（380 像素以上不再加分），离字迹越近越好，优先左边
        const far = own.length ? Math.min(...own.map((o) => Math.hypot(Math.max(0, o.b[0] - xs[j], xs[i] - o.b[2]), Math.max(0, o.b[1] - ys[l], ys[k] - o.b[3])))) : 0;
        const sc = Math.min(w, hh * 1.15, 380) * (left ? 1.25 : 1) + Math.max(w, hh) * 0.01 - far * 0.5;
        if (sc <= bs || obs.some((o) => o.b[0] < xs[j] && o.b[2] > xs[i] && o.b[1] < ys[l] && o.b[3] > ys[k])) continue;
        bs = sc; best = { x: xs[i], y: ys[k], w, h: hh };
      }
      if (strict && (!best || Math.min(best.w, best.h) < Math.min(240, W * 0.4))) return null;
      if (!best || Math.min(best.w, best.h) < 90) { UI.toast('画布上空地不多了，新图可能会和字迹重叠，可以把字迹擦掉或移开'); return { x: 10, y: y0, w: x1 - 10, h: y1 - y0 }; }
      // 空位很大时只用靠近字迹的一块
      const o = own.length ? SG.Ink.unionAll(own.map((x) => x.b)) : null, w = Math.min(best.w, 480), hh = Math.min(best.h, 420);
      const put = (lo, len, size, a, z) => (lo + len <= a + 1 ? lo + len - size : lo >= z - 1 ? lo : Math.max(lo, Math.min(lo + len - size, (a + z - size) / 2)));
      return o ? { x: put(best.x, best.w, w, o[0], o[2]), y: put(best.y, best.h, hh, o[1], o[3]), w, h: hh } : best;
    }

    // ------------------------------------------------------------ 结果卡片
    open(running) {
      const status = h('div', { class: 'st' });
      const think = h('div', { class: 'think' });
      const det = h('details', { open: true, style: { display: 'none' } }, h('summary', null, '思考过程'), think);
      const more = h('div');
      const stop = h('button', { class: 'btn', onclick: () => this.stop() }, '停止');
      this.box.innerHTML = '';
      const hd = h('div', { class: 'hd', title: '按住可以拖动' }, h('b', null, '✦ AI 笔'), running ? stop : null, h('button', { class: 'x', title: '收起（内容不会丢，点“AI 笔”小标签再展开）', onclick: () => this.fold(true) }, '✕'));
      this.drag(hd);
      this.box.append(hd, status, det, more);
      const ui = (this.ui = { status, think, det, more, stop, text: '', live: UI.stream(think) });
      det.addEventListener('toggle', () => this.flush(ui, true));
      this.fold(false);
      return ui;
    }
    /** 收成一个小标签 / 重新展开；内容一直保留到下次合成 */
    fold(on) {
      this.box.classList.toggle('hidden', on);
      this.pill.classList.toggle('hidden', !on);
      if (!on && this.ui) this.flush(this.ui, true);
    }
    /** 状态文字：卡片和小标签上都显示 */
    say(ui, text) {
      ui.status.textContent = text;
      if (ui === this.ui) this.pill.textContent = '✦ AI 笔　' + (text.length > 22 ? text.slice(0, 22) + '…' : text) + '　▸';
    }
    /** 把思考文字显示出来：最多每 0.4 秒一次，只追加新增的部分；收起时不显示，展开时再补上 */
    flush(ui, now) {
      if (!ui.text) return;
      if (ui.det.style.display) ui.det.style.display = '';
      ui.live.set(ui.text);
      if (now) ui.live.flush();
    }
    /** 拖动卡片，免得挡住字迹 */
    drag(hd) {
      const box = this.box;
      hd.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        const st = box.parentElement, x = e.clientX - box.offsetLeft, y = e.clientY - box.offsetTop, w = box.offsetWidth;
        hd.setPointerCapture(e.pointerId);
        const mv = (m) => {
          box.style.width = w + 'px'; box.style.right = box.style.bottom = 'auto';
          box.style.left = Math.max(0, Math.min(st.clientWidth - w, m.clientX - x)) + 'px';
          box.style.top = Math.max(0, Math.min(st.clientHeight - 44, m.clientY - y)) + 'px';
        };
        const end = () => { hd.removeEventListener('pointermove', mv); };
        hd.addEventListener('pointermove', mv);
        hd.addEventListener('pointerup', end, { once: true });
        hd.addEventListener('pointercancel', end, { once: true });
      });
    }
    /** "认出的内容"：可以改字后重画 */
    readRow(ui, text, run) {
      const ta = h('textarea', { rows: Math.min(6, Math.ceil(text.length / 20) + 1) }, text);
      ta.value = text;
      const redo = h('button', { class: 'btn', onclick: () => {
        const list = this.ink.strokes.filter((s) => run.ids.has(s.id));
        if (!list.length) { UI.toast('这些字迹已经擦掉了，请重新写'); return; }
        if (!ta.value.trim()) return;
        if (run.snap && !this.undo(run)) return;
        this.run(this.ink.strokes.filter((s) => run.ids.has(s.id)), ta.value.trim());
      } }, '按改好的字重画');
      ui.more.append(h('div', { class: 'lb' }, '认出的内容（认错了可以直接改）'), ta, h('div', { class: 'btnrow' }, redo));
    }
    done(ui, data, run) {
      this.flush(ui, true);
      ui.det.open = false;
      const n = run.created.length;
      if (run.none) { ui.status.className = 'st err'; this.say(ui, '这次没有画图'); } else {
        ui.status.className = 'st ok';
        this.say(ui, '✓ 已合成' + (n ? '，新画了 ' + n + ' 个对象' : '') + (run.ctls ? '，新增 ' + run.ctls.n + ' 个控件（在"控制"标签页）' : ''));
      }
      if (data.message) ui.more.append(SG.MD.el(data.message));
      if (data.read) this.readRow(ui, data.read, run);
      if (!run.none) ui.more.append(h('div', { class: 'btnrow' }, this.app.figs.list.length > 1 && data.mode === 'new' ? h('button', { class: 'btn', title: '删掉画布上的其他图形（可以撤销）', onclick: (e) => { this.onlyThis(); e.target.remove(); } }, '只留这个新图') : null, h('button', { class: 'btn danger', onclick: (e) => { if (this.undo(run)) { ui.status.className = 'st'; this.say(ui, '已撤销这次合成，字迹还在，可以重新合成。'); e.target.remove(); } } }, '撤销这次合成')));
      // 卡片挡住了字迹：画好后自动收成小标签
      const x = this.box, l = this.ink.strokes.filter((s) => run.ids.has(s.id));
      if (!run.none && l.length) { const b = this.union(l); if (b[0] < x.offsetLeft + x.offsetWidth && b[2] > x.offsetLeft && b[1] < x.offsetTop + x.offsetHeight && b[3] > x.offsetTop) this.fold(true); }
    }
    onlyThis() {
      const app = this.app, S = app.S, f = app.figs.cur();
      app.change('只留这个图形', () => S.remove(S.objects.filter((o) => { const g = S.figOf(o.id); return g && g !== f.id; }).map((o) => o.id)));
    }
    /** 撤销某次合成：只有它是最近一步时才能直接撤销 */
    undo(run) {
      const U = this.app.undoStack;
      if (U[U.length - 1] !== run.snap) {
        if (!U.includes(run.snap)) { run.snap = null; return true; } // 已经用"撤销"退回去了
        UI.toast('合成之后又有别的改动，请先用"↶ 撤销"一步步退回');
        return false;
      }
      this.app.undo();
      run.snap = null;
      return true;
    }

    // ------------------------------------------------------------ 工具条
    row(B, sep, colors) {
      const ink = this.ink, o = ink.o, n = this.fresh().length, all = this.all();
      const cnt = o.aiAll ? all.length : n;
      const see = SG.Keys.options(this.app.settings.ai, true), cur = this.model();
      const md = see.length > 1 ? h('select', { class: 'ai-think ai-md', title: 'AI 笔用哪个模型（只列出能看图的）', onchange: (e) => { if (/-Highspeed/.test(e.target.value)) UI.toast('极速版的价格是普通版的 2 倍（输出速度约快 2~3 倍）', '', 5000); ink.set('aiModel', e.target.value); } }, see.map((x) => h('option', { value: x.ref, selected: x.ref === cur }, x.label))) : null;
      const th = h('select', { class: 'ai-think', title: '思考强度：越高想得越仔细，也更慢、更贵', onchange: (e) => ink.set('aiThink', e.target.value) }, this.thinks().map(([v, l]) => h('option', { value: v, selected: v === this.think() }, l)));
      return [
        colors(o.aiColor, (c) => ink.set('aiColor', c)), sep(), B('细', o.aiWidth === 0, () => ink.set('aiWidth', 0)), B('粗', o.aiWidth === 1, () => ink.set('aiWidth', 1)), sep(),
        this.goBtn(cnt, () => this.run(o.aiAll ? this.all() : this.fresh()), '✦ 合成图形' + (cnt ? '（' + cnt + ' 笔）' : '')),
        md, th,
        all.length > n ? [B('全部重发', o.aiAll, () => ink.set('aiAll', !o.aiAll), '打开：把 AI 笔写过的全部重新发送；关闭：只发新写的'),
          B('圈选重发', false, () => { ink.set('tool', 'lasso'); UI.toast('圈住要重发的字，再点"✦ 合成选中的"'); }, '圈出以前发过的字重新发送')] : [],
      ].flat().filter(Boolean);
    }
    goBtn(n, fn, label) {
      const b = h('button', { class: 'go', onclick: this.busy ? () => this.stop() : fn }, this.busy ? '■ 停止合成' : label);
      b.disabled = !n && !this.busy;
      return b;
    }
  }

  SG.InkAI = InkAI;
  SG.InkAI.INK_PROMPT = INK_PROMPT;
})(globalThis.SG = globalThis.SG || {});
