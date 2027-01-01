/*
 * 文字：编辑对话框（可插入变量）、点击图中文字弹出的菜单、"文字"工具。
 */
(function (SG) {
  'use strict';
  const { UI } = SG;
  const { h } = UI;

  /** 文字编辑对话框。init: {text, color, size, show, pin, title}；返回 Promise<结果 | null> */
  function editText(app, init) {
    init = init || {};
    const S = app.S;
    const ta = h('textarea', { rows: 3, class: 'tx-area', placeholder: '输入文字，可插入变量，如：∠ABC = {ang:A,B,C}' }, init.text || '');
    const preview = h('div', { class: 'tx-preview' });
    const upd = () => { preview.textContent = '预览：' + SG.TextVars.render(S, ta.value); };
    ta.addEventListener('input', upd);
    const insert = (tok) => {
      const a = ta.selectionStart == null ? ta.value.length : ta.selectionStart, b = ta.selectionEnd == null ? a : ta.selectionEnd;
      ta.value = ta.value.slice(0, a) + tok + ta.value.slice(b);
      ta.focus();
      ta.selectionStart = ta.selectionEnd = a + tok.length;
      upd();
    };
    // 变量
    const cat = SG.TextVars.catalog(S);
    const groups = {};
    for (const c of cat) (groups[c.group] = groups[c.group] || []).push(c);
    const sel = h('select', { class: 'tx-sel' }, h('option', { value: '' }, '— 选择已有的度量、坐标、参数 —'),
      Object.entries(groups).map(([g, list]) => h('optgroup', { label: g }, list.map((c) => h('option', { value: c.token }, c.label)))));
    sel.addEventListener('change', () => { if (sel.value) insert(sel.value); sel.value = ''; });
    const ptsIn = h('input', { type: 'text', class: 'tx-pts', placeholder: '点名，如 A,B 或 ABC' });
    const exact = h('input', { type: 'checkbox', checked: false });
    const fmt = () => (exact.checked ? '|e' : '');
    const quick = (type, need) => () => {
      const ns = (ptsIn.value.includes(',') || ptsIn.value.includes('，') ? ptsIn.value.split(/[,，]/) : SG.splitNames(ptsIn.value)).map((s) => s.trim()).filter(Boolean);
      if (ns.length !== need) { UI.toast('请输入 ' + need + ' 个点的名称', 'err'); return; }
      insert('{' + type + ':' + ns.join(',') + fmt() + '}');
    };
    // 样式与位置
    const color = init.color || '#1a1a1a';
    let curColor = color;
    const sw = h('div', { class: 'swatches' }, SG.Style.PALETTE.map((c) => h('span', { style: { background: c, outline: c === color ? '2px solid #1f6fd1' : '' }, onclick: (e) => { curColor = c; for (const s of sw.children) s.style.outline = ''; e.target.style.outline = '2px solid #1f6fd1'; } })));
    const size = h('input', { type: 'number', value: init.size || 15, min: 8, max: 48, class: 'num' });
    const show = h('input', { type: 'checkbox', checked: init.show !== false });
    const pin = h('input', { type: 'checkbox', checked: !!init.pin });
    const body = h('div', { class: 'tx-dlg' },
      ta, preview,
      h('div', { class: 'tx-row' }, h('b', null, '插入变量'), sel),
      h('div', { class: 'tx-row' }, ptsIn,
        h('button', { class: 'btn', onclick: quick('len', 2) }, '插入长度'),
        h('button', { class: 'btn', onclick: quick('ang', 3) }, '插入角度'),
        h('label', { class: 'tx-chk' }, exact, '精确值')),
      h('div', { class: 'note' }, '变量写在 { } 中，会随图形实时变化：{len:A,B} 长度，{ang:A,B,C} ∠ABC，{坐标:A}，{度量:名称}，{面积:ABC}，{参数:M.t}。末尾加 |e 显示精确值（如 √6/3），|d3 保留 3 位小数。'),
      h('div', { class: 'tx-row' }, h('b', null, '颜色'), sw, h('b', null, '字号'), size),
      h('div', { class: 'tx-row' }, h('label', { class: 'tx-chk' }, show, '在图中显示'), h('label', { class: 'tx-chk' }, pin, '添加到左上角面板')));
    upd();
    return UI.modal(init.title || '文字', body, [{ label: '取消', value: null }, {
      label: '确定', primary: true,
      onClick: () => {
        if (!ta.value.trim()) { UI.toast('请输入文字', 'err'); return false; }
        return { text: ta.value, color: curColor, size: +size.value || 15, show: show.checked, pin: pin.checked };
      },
    }]);
  }

  // ================================================================ 文字放在哪
  const COLORS = ['#1a1a1a', '#e03131', '#1f6fd1', '#2b8a3e', '#f08c00', '#7048e8'];
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  /** 视野中心变了（适应窗口等）：把平面上的文字换算到新的中心，屏幕位置不变 */
  function settle(app) {
    const cam = app.cam, t1 = cam.target;
    for (const o of app.S.objects) {
      const d = o.def;
      if (d.kind !== 'text' || !d.page) continue;
      const t0 = d.tgt || t1, w = SG.V.sub(t0, t1), dx = SG.V.dot(cam.a1, w), dy = -SG.V.dot(cam.a2, w);
      if (Math.hypot(dx, dy) > 1e-9) { d.page = [d.page[0] + dx, d.page[1] + dy]; o.v = { page: d.page }; }
      if (!d.tgt || SG.V.dist(t0, t1) > 1e-12) d.tgt = t1.slice();
    }
  }
  const nameOf = (app, id) => { const o = app.S.map.get(id); return o ? (o.type === 'point' ? '点 ' : o.type === 'polygon' ? '面 ' : '') + app.S.displayName(o) : ''; };
  /** (x, y) 落在哪张截面图里 */
  const flatAt = (app, x, y) => app.S.objects.find((o) => { if (o.type !== 'flat' || !o.v || o.hidden || app.S.isPinned(o.id)) return false; const c = app.figs.camOf(o.id), q = SG.Flat.corners(o).map((p) => c.project(p)), X = q.map((p) => p[0]), Y = q.map((p) => p[1]); return x > Math.min(...X) - 14 && x < Math.max(...X) + 14 && y > Math.min(...Y) - 14 && y < Math.max(...Y) + 14; });
  /** 执行 placeAt 的结果：写在截面图上的要归到那张图 */
  const setPlace = (app, o, pl) => { const { fig, ...d } = pl; if (fig) o.fig = fig; else delete o.fig; Object.assign(o.def, { at: null, line: null, pos: null }, d); app.S._figMemo = null; };
  /** 屏幕上 (x, y) 处的文字该挂在哪里。follow：点 → 线 → 面 → 附近的点（和画笔"跟随图形"一样）；page：不挂 */
  function placeAt(app, x, y, mode, hh) {
    const cam = app.cam, k = cam.scale, S = app.S, page = () => ({ page: [r4((x - cam.cx) / k), r4((y - cam.cy) / k)], tgt: cam.target.slice() });
    if (mode === 'page') return page();
    if (hh && hh.point) return { at: hh.point };
    const fl = flatAt(app, x, y);
    if (fl) { const c = app.figs.camOf(fl.id), p = c.rayPlane(x - 6, y + 10, { o: fl.v.pos, n: c.F, d: SG.V.dot(c.F, fl.v.pos) }); if (p) return { pos: p, fig: S.figOf(fl.id) }; } // 写在截面图上：归这张图
    const lo = hh && hh.line && S.map.get(hh.line);
    if (lo && SG.LINE_TYPES.has(lo.type) && lo.v) {
      const c = app.figs.camOf(lo.id), a = c.project(lo.v.a), b = c.project(lo.v.b), q = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
      const t = q > 1e-6 ? ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / q : 0.5;
      return Object.assign({ line: lo.id }, Math.abs(t - 0.5) < 0.06 ? {} : { t: r4(Math.max(0, Math.min(1, t))) });
    }
    const f = hh && hh.face ? app.ink.faceAnchor(hh.face, x, y) : null;
    const a = f || app.ink.autoAnchor([x - 4, y - 4, x + 4, y + 4]);
    if (!a) return page(); // 画布上还没有图形
    if (a.u != null) return { on: { id: a.id, u: a.u, v: a.v }, off: [0, 0] };
    const p = app.figs.camOf(a.id).project(S.map.get(a.id).v);
    return { at: a.id, off: [r4((x - p[0]) / k), r4((y - p[1]) / k)] };
  }
  /** 文字现在画在屏幕的哪里（第一行左端的中间） */
  function spot(app, o) { const l = (app.dl && app.dl.labels || []).find((i) => i.id === o.id && i.k === 'text'); return l ? [l.x, l.y] : [app.cam.cx, app.cam.cy]; }
  /** 换一种放法，屏幕位置不变 */
  function hang(app, o, mode) {
    const [x, y] = spot(app, o), pl = placeAt(app, x, y, mode, null);
    for (const k of ['at', 'line', 't', 'on', 'off', 'pos', 'page', 'tgt']) delete o.def[k];
    setPlace(app, o, pl);
    delete o.style.labelOffset;
  }
  /** 改成跟随点中的东西（x, y 为点的位置），文字在画面上的位置不变。返回 { id 跟随的对象, run 执行 }；点的地方没有能挂的返回 null */
  function hangPlan(app, o, x, y) {
    const S = app.S, k = app.cam.scale, [sx, sy] = spot(app, o), cs = app.ui.candidates(x, y).filter((c) => c.id !== o.id && S.map.get(c.id).type !== 'mark');
    const put = (pl, root) => {
      for (const n of ['at', 'line', 't', 'on', 'off', 'pos', 'page', 'tgt']) delete o.def[n];
      delete o.style.labelOffset;
      if (root) o.fig = root; else delete o.fig;
      Object.assign(o.def, { at: null, line: null, pos: null }, pl);
      S._figMemo = null;
    };
    const off = (pl, id) => {
      const d = S.evalDef(Object.assign({ kind: 'text', at: null, line: null, pos: null }, pl)).p, b = app.figs.camOf(id).project(d);
      return { id, run: () => put(Object.assign(pl, { off: [r4((sx - b[0]) / k), r4((sy - b[1]) / k)] })) };
    };
    const nearPt = (fig) => (app.dl.hits.points || []).filter((p) => S.figOf(p.id) === fig).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    for (const c of cs) {
      const q = S.map.get(c.id), cam = app.figs.camOf(c.id);
      if (q.type === 'flat') { // 截面图：写在图上，挪动、缩放时跟着它
        const p = cam.rayPlane(sx - 6, sy + 10, { o: q.v.pos, n: cam.F, d: SG.V.dot(cam.F, q.v.pos) });
        if (!p) continue;
        return { id: q.id, run: () => put({ pos: p }, S.figOf(q.id)) };
      }
      let pl = null;
      if (q.type === 'point') pl = { at: q.id };
      else if (SG.LINE_TYPES.has(q.type)) pl = placeAt(app, x, y, 'follow', { line: q.id });
      else if (c.kind === 'face') { const f = app.ink.faceAnchor(q.id, x, y); if (f) pl = { on: f }; }
      if (!pl) { // 球、曲线等：挂到球心，或同一个图形里最近的点
        const ctr = q.def.center && S.map.get(q.def.center), np = nearPt(S.figOf(q.id));
        if (ctr && ctr.v) pl = { at: ctr.id }; else if (np) pl = { at: np.id }; else continue;
      }
      return off(pl, c.id);
    }
    // 圆柱侧面等点不中的地方：点在哪个图形的范围里，就挂到它最近的点上
    const inb = app.figs.list.filter((f) => !f.pin && !f.flat).map((f) => [f.id, app.figs.box(f.id)]).filter(([, q]) => q && x >= q[0] && x <= q[2] && y >= q[1] && y <= q[3]).sort((m, n) => (m[1][2] - m[1][0]) * (m[1][3] - m[1][1]) - (n[1][2] - n[1][0]) * (n[1][3] - n[1][1]));
    for (const [f] of inb) { const np = nearPt(f); if (np) return off({ at: np.id }, np.id); }
    return null;
  }
  /** 拖到 (x, y)：按缩放单位记位置的文字（平面上的、挂在附近的）；其余返回 false，用原来的办法 */
  function moveTo(app, o, x, y) {
    if (o.type !== 'mark' || o.def.kind !== 'text' || !(o.def.page || o.def.off)) return false;
    const cam = app.cam, k = cam.scale, b = o.def.page ? [cam.cx, cam.cy] : app.figs.camOf(o.id).project(o.v.p), q = [r4((x - b[0]) / k), r4((y - b[1]) / k)];
    if (o.def.page) { o.def.page = q; o.def.tgt = cam.target.slice(); o.v = { page: q }; } else o.def.off = q;
    delete o.style.labelOffset;
    return true;
  }
  /** 说明挂在哪里 */
  function where(app, o) {
    const d = o.def, ff = d.pos && !d.at && !d.line && !d.on && app.S.fig(d.fig || (o.id && app.S.figOf(o.id))), fo = ff && ff.flat && app.figs.objects(ff.id).find((i) => i.type === 'flat');
    if (fo) return '写在 ' + app.S.displayName(fo) + ' 上，跟着它挪动、缩放';
    return d.page ? '写在平面上，图形转它不转' : d.at ? '挂在' + nameOf(app, d.at) + ' 上，跟着图形转' : d.line ? '挂在' + nameOf(app, d.line) + ' 上，跟着图形转' : d.on ? '贴在' + nameOf(app, d.on.id) + ' 上，跟着图形转' : '固定在空间里，跟着图形转';
  }
  /** 文字工具里鼠标经过：返回 [要高亮的对象, 说明] */
  function hover(app, x, y, hh) {
    const S = app.S, mode = (app.ui.opts.text || {}).mode;
    if (hh.label && (!hh.point || hh.pointDist > 5)) { const o = S.map.get(hh.label); return [hh.label, (o.type === 'mark' ? '这段文字' : S.displayName(o)) + '：点一下修改，按住挪动']; }
    if (mode === 'page') return [null, '写在平面上，不跟着图形转'];
    const p = placeAt(app, x, y, 'follow', hh), id = p.at || p.line || (p.on && p.on.id) || null;
    return [id, where(app, { def: p })];
  }

  // ================================================================ 就地输入
  let box = null;
  const closeBox = () => { if (box) { const b = box; box = null; b.el.remove(); document.removeEventListener('pointerdown', b.out, true); } };
  /**
   * 在图上直接写。o: { x, y, value, color, size, mode（文字才有）, bold, bg, name（改的是点名等）, extra: [按钮], ok(值) }
   * Enter 完成，Shift+Enter 换行，Esc 取消，点别处也算完成
   */
  function inline(app, o) {
    closeBox();
    const st = { color: o.color, size: o.size, mode: o.mode, bold: !!o.bold, bg: !!o.bg }, stage = app.canvas.parentElement;
    return new Promise((done) => {
      const ta = h('textarea', { class: 'ti-in', rows: 1, placeholder: o.name ? '名称' : '写点什么…' }); ta.value = o.value || '';
      const look = () => { ta.style.color = st.color; ta.style.fontSize = Math.max(13, Math.min(30, st.size)) + 'px'; ta.style.fontWeight = st.bold ? 700 : 400; };
      const end = (v) => { if (!box || box.el !== el) return; closeBox(); app.canvas.focus && app.canvas.focus(); done(v); };
      const ok = () => { const t = ta.value.replace(/\s+$/, ''); end(t.trim() ? Object.assign({ text: t }, st) : null); };
      const tog = (label, k, title, cls) => { const b = h('button', { class: (cls || '') + (st[k] ? ' on' : ''), title, onclick: () => { st[k] = !st[k]; b.classList.toggle('on', st[k]); look(); ta.focus(); } }, label); return b; };
      const dots = COLORS.map((c) => h('button', { class: 'cdot' + (c === st.color ? ' on' : ''), title: '颜色', style: { background: c }, onclick: (e) => { st.color = c; for (const d of dots) d.classList.toggle('on', d === e.currentTarget); look(); ta.focus(); } }));
      const sz = h('b', { class: 'ti-sz' }, st.size), step = (d) => () => { st.size = Math.max(8, Math.min(48, st.size + d)); sz.textContent = st.size; look(); ta.focus(); };
      const seg = o.mode ? h('span', { class: 'opt-seg' }, [['follow', '跟随图形'], ['page', '平面上']].map(([v, l]) => h('button', { class: st.mode === v ? 'on' : '', onclick: (e) => { st.mode = v; for (const b of e.currentTarget.parentNode.children) b.classList.toggle('on', b === e.currentTarget); ta.focus(); } }, l))) : null;
      const row = h('div', { class: 'ti-row' }, dots, o.name ? null : [h('i', { class: 'ti-sep' }), h('button', { title: '小一点', onclick: step(-1) }, '－'), sz, h('button', { title: '大一点', onclick: step(1) }, '＋'), tog('B', 'bold', '粗体', 'ti-b'), tog('底', 'bg', '垫白底，压在线上也看得清')]);
      const row2 = h('div', { class: 'ti-row' }, seg, o.vars ? h('button', { title: '插入长度、角度等会跟着图形变的数值', onclick: () => { const v = Object.assign({ text: ta.value, vars: true }, st); end(v); } }, '变量…') : null, (o.extra || []).map(([l, fn, c]) => h('button', { class: c || '', onclick: () => { if (fn === 'hang') end(Object.assign({ text: ta.value, hang: true }, st)); else { end(null); fn(); } } }, l)), h('span', { style: { flex: 1 } }), h('button', { class: 'ti-ok', title: '完成 (Enter)', onclick: ok }, '✓ 完成'));
      const el = h('div', { id: 'txin' }, ta, row, row2);
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.isComposing) return; if (e.key === 'Enter' && !(e.shiftKey && !o.name)) { e.preventDefault(); ok(); } else if (e.key === 'Escape') { e.preventDefault(); end(null); } });
      const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
      ta.addEventListener('input', grow);
      look();
      stage.appendChild(el);
      const W = stage.clientWidth, H = stage.clientHeight, w = el.offsetWidth, hh = el.offsetHeight;
      el.style.left = Math.max(8, Math.min(W - w - 8, o.x - 12)) + 'px';
      el.style.top = (o.y - 20 + hh > H - 8 ? Math.max(8, H - hh - 8) : Math.max(8, o.y - 20)) + 'px';
      const out = (e) => { if (el.contains(e.target)) return; if (e.target.tagName === 'CANVAS') { e.stopPropagation(); e.preventDefault(); } ok(); }; // 这一下只算写完，不再另起一段
      box = { el, out };
      document.addEventListener('pointerdown', out, true);
      grow();
      ta.focus(); ta.select();
    });
  }
  const remember = (app, st) => { const t = app.ui.opts.text; if (!t) return; Object.assign(t, { mode: st.mode, size: st.size, color: st.color }); UI.LS.set('sg.textOpt', t); app.emit('picks'); };
  const styleTo = (o, r) => { o.style.color = r.color; o.style.fontSize = r.size; for (const k of ['bold', 'bg']) if (r[k]) o.style[k] = true; else delete o.style[k]; };

  /** 文字工具：在 (x, y) 写字。返回新文字的 id */
  async function write(app, x, y, hh, force) {
    if (hh.label && (!hh.point || hh.pointDist > 5)) { editHere(app, hh.label, hh.labelVia ? { p: [x, y], via: hh.labelVia } : null); return null; }
    const d = app.ui.opts.text || {}, p = hh.point && app.S.map.get(hh.point);
    const extra = p && p.name && !p.style.label ? [['显示点名 ' + p.name, () => app.change('标签', () => { p.style.label = true; })]] : [];
    let r = await inline(app, { x, y, color: d.color || COLORS[0], size: +d.size || 15, mode: force || d.mode || 'follow', vars: true, extra });
    if (!r) return null;
    if (!force) remember(app, r);
    if (r.vars) { const q = await editText(app, { title: '新建文字', text: r.text, color: r.color, size: r.size }); if (!q) return null; r = Object.assign(r, q); }
    const id = app.change('文字', () => {
      const pl = placeAt(app, x, y, r.mode, hh), o = app.S.map.get(app.C.exec({ op: 'text', text: r.text, place: { pos: [0, 0, 0] } }).main);
      delete o.def.pos; setPlace(app, o, pl);
      styleTo(o, r);
      if (r.show === false) o.hidden = true;
      return o.id;
    });
    if (id && r.pin) app.hudToggle('obj', id, true);
    return id;
  }
  /** 文字工具里点了已有的文字、点名、度量：就地改。返回 false 表示改不了（弹菜单） */
  function editHere(app, id, from) { // from：点的是截面图上同步过来的字 { p 位置, via 截面图 }，改的是原图里的那个
    const S = app.S, o = S.map.get(id), [x, y] = from ? from.p : o ? spot(app, o) : [0, 0], fl = from && S.map.get(from.via);
    if (!o) return false;
    if (fl && fl.def.lock) UI.toast('这张截面图的内容锁定了：改的是原图里的字，这里要解锁后才会跟着变', '', 5000);
    if (o.type === 'mark' && o.def.kind === 'text') {
      const was = o.def.page ? 'page' : 'follow';
      inline(app, { x, y, value: o.def.text, color: o.style.color, size: o.style.fontSize || 15, bold: o.style.bold, bg: o.style.bg, mode: was, vars: true, extra: [['跟随别的…', 'hang'], ['删除', () => app.change('删除', () => S.remove(o.id)), 'danger']] }).then(async (r) => {
        if (!r) return;
        if (r.hang) { if (!r.text.trim()) r.text = o.def.text; if (r.text !== o.def.text || r.color !== o.style.color || r.size !== (o.style.fontSize || 15)) app.change('编辑文字', () => { o.def.text = r.text; styleTo(o, r); }); app.ui.startHang(o.id); return; }
        if (r.vars) { const q = await editText(app, { title: '编辑文字', text: r.text, color: r.color, size: r.size, show: !o.hidden, pin: app.hudHas('obj', o.id) }); if (!q) return; Object.assign(r, q); app.hudToggle('obj', o.id, q.pin); }
        app.change('编辑文字', () => { if (r.mode !== was) hang(app, o, r.mode); o.def.text = r.text; styleTo(o, r); if (r.show != null) o.hidden = !r.show; });
      });
      return true;
    }
    if (!('label' in o.style) || !o.name) return false;
    const key = o.type === 'point' ? 'labelColor' : 'color';
    inline(app, { x: x - 6, y, value: o.name, name: true, color: o.style[key] || COLORS[0], size: 17, extra: [['隐藏标签', () => app.change('标签', () => { o.style.label = false; })]] }).then((r) => {
      if (!r) return;
      const nm = r.text.replace(/\s+/g, ''), c0 = o.style[key] || COLORS[0];
      if (nm === o.name && r.color === c0) return;
      app.change('修改标签', () => { if (nm !== o.name) app.C.setName(o, nm); if (r.color !== c0) o.style[key] = r.color; });
    });
    return true;
  }

  async function editExisting(app, o) {
    const r = await editText(app, { title: '编辑文字', text: o.def.text, color: o.style.color, size: o.style.fontSize, bold: o.style.bold, show: !o.hidden, pin: app.hudHas('obj', o.id) });
    if (!r) return;
    app.change('编辑文字', () => { o.def.text = r.text; o.style.color = r.color; o.style.fontSize = r.size; o.hidden = !r.show; });
    app.hudToggle('obj', o.id, r.pin);
  }

  /** 图中文字被点击时弹出的菜单 */
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  function labelMenu(app, id, x, y) {
    closeMenu();
    const S = app.S;
    const o = S.map.get(id);
    if (!o) return;
    const items = [];
    const add = (label, fn) => items.push(h('button', { onclick: () => { closeMenu(); fn(); } }, label));
    const inHud = app.hudHas('obj', o.id);
    if (o.type === 'mark' && o.def.kind === 'text') {
      add('编辑文字…', () => editExisting(app, o));
      add('改成跟随别的…', () => app.ui.startHang(o.id));
      add('在图中隐藏', () => app.change('隐藏', () => { o.hidden = true; }));
    } else if (o.type === 'measure') {
      add('在图中隐藏', () => app.change('隐藏', () => { o.style.show = false; }));
      add(o.style.showName === false ? '显示名称' : '只显示数值', () => app.change('显示', () => { o.style.showName = o.style.showName === false; }));
    } else {
      add('修改名称…', async () => {
        const r = await UI.form('修改名称', [{ key: 'n', label: '名称', value: o.name || '' }]);
        if (r && r.n.trim()) app.change('重命名', () => app.C.setName(o, r.n.trim()));
      });
      add('隐藏标签', () => app.change('标签', () => { o.style.label = false; }));
    }
    if (app.ui.toolId !== 'text') add('挪动位置', () => { app.ui.setTool('text'); UI.toast('现在可以按住文字、标签挪动；挪好后点“选择”退出', '', 4000); });
    add(inHud ? '从左上角面板移除' : '添加到左上角面板', () => app.hudToggle('obj', o.id));
    if (o.type === 'mark') add('删除', () => app.change('删除', () => S.remove(o.id)));
    menuEl = h('div', { class: 'tx-menu' }, h('div', { class: 'tx-menu-t' }, S.displayName(o)), items);
    document.body.appendChild(menuEl);
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = Math.min(x + 6, window.innerWidth - r.width - 8) + 'px';
    menuEl.style.top = Math.min(y + 6, window.innerHeight - r.height - 8) + 'px';
    setTimeout(() => {
      const off = (e) => { if (menuEl && !menuEl.contains(e.target)) { closeMenu(); document.removeEventListener('pointerdown', off, true); } };
      document.addEventListener('pointerdown', off, true);
    });
  }
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

  /** 某个对象在面板中显示的文字 */
  function objText(app, o) {
    const S = app.S;
    if (!o) return '';
    if (o.type === 'mark' && o.def.kind === 'text') return S.withScope(S.figOf(o.id), () => SG.TextVars.render(S, o.def.text));
    if (o.type === 'measure') { const f = SG.Measure.format(o.v); return S.displayName(o) + ' = ' + (o.v && o.v.unit !== 'angle' && f.exact ? f.exact : f.main) + (o.v && o.v.unit === 'angle' && f.exact ? '（' + f.exact + '）' : ''); }
    if (o.type === 'point' && o.v) return o.name + '(' + S.localPt(o).map((v) => SG.TextVars.fmtNum(v)).join(', ') + ')';
    if (SG.LINE_TYPES.has(o.type) && o.v) return S.displayName(o) + ' = ' + SG.TextVars.fmtNum(SG.V.dist(o.v.a, o.v.b));
    return S.displayName(o);
  }

  SG.TextUI = { COLORS, editText, editExisting, labelMenu, closeMenu, objText, settle, placeAt, hang, hangPlan, moveTo, where, hover, write, editHere, closeBox };
})(globalThis.SG = globalThis.SG || {});
