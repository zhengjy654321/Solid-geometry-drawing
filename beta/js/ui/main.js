/*
 * 启动与界面装配：工具栏、顶栏、工具选项条、面板刷新、帮助。
 */
(function (SG) {
  'use strict';
  const { UI } = SG;
  const { h } = UI;

  const app = new SG.App();
  SG.app = app; // 便于调试
  app.attach(document.getElementById('cv'));
  const ui = new SG.Interact(app);
  app.ui = ui;
  new SG.Joystick(app);
  app._vc = new SG.ViewCtl(app);
  app.ink = new SG.Ink(app, ui);
  app.board = new SG.Board(app, {
    setPanel: (show, temp) => setPanel(show, temp),
    sideShown: () => !document.body.classList.contains('side-hidden'),
    panel: (tab) => { setPanel(true, true); switchTab(tab); },
  });
  if (UI.isNative()) document.documentElement.classList.add('native');
  const aiPanel = new SG.AIPanel(app);
  const wizard = { current: null };
  new SG.ProblemUI.ProblemPanel(app, wizard);
  new SG.Controls.ControlsPanel(app);
  app.hudUI = new SG.HUD(app);
  const chkHud = document.getElementById('chkExportHud');
  chkHud.checked = app.view.exportHud !== false;
  chkHud.addEventListener('change', () => { app.view.exportHud = chkHud.checked; app.saveSettings(); });
  chkHud.addEventListener('click', (e) => e.stopPropagation());
  const chkInk = document.getElementById('chkExportInk');
  chkInk.checked = app.view.exportInk !== false;
  chkInk.addEventListener('change', () => { app.view.exportInk = chkInk.checked; app.saveSettings(); });
  chkInk.addEventListener('click', (e) => e.stopPropagation());

  // ------------------------------------------------------------ 工具栏与弹出菜单
  const toolbar = document.getElementById('toolbar');
  const flyout = document.getElementById('flyout');
  let flyCat = null;
  function buildToolbar() {
    // 菜单开着时先亮这一类；没选工具就关掉，会回到原来那个
    const isOn = (c) => !!(flyCat ? c.id === flyCat : app.ink.on ? c.id === 'pen' : c.tools.includes(ui.toolId) || (c.sub && c.sub.tools.includes(ui.toolId)));
    const had = [...toolbar.querySelectorAll('.cat')];
    if (had.length === SG.Tools.CATS.length) { had.forEach((b, i) => b.classList.toggle('active', isOn(SG.Tools.CATS[i]))); return; }
    toolbar.innerHTML = '';
    for (const c of SG.Tools.CATS) {
      const active = isOn(c);
      const b = h('button', { class: 'cat' + (active ? ' active' : '') + (c.tools.length === 1 && !c.sub ? ' single' : ''), title: c.label, html: '<svg viewBox="0 0 24 24">' + SG.Tools.ICONS[c.id] + '</svg><span>' + c.label + '</span>' });
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        // 选择：先切到选择；已经在选择时再点，展开圈选等更多方式
        if (c.id === 'select' && (app.ink.on || ui.toolId !== 'select')) { app.ink.setOn(false); ui.setTool('select'); closeFly(); return; }
        if (c.tools.length === 1 && !c.sub) { ui.setTool(c.tools[0]); closeFly(); return; }
        if (flyCat === c.id) { closeFly(); return; }
        openFly(c, b);
      });
      toolbar.appendChild(b);
    }
  }
  function toolBtn(id) {
    const t = SG.Tools.byId[id];
    return h('button', { class: 'tool' + (ui.toolId === id ? ' active' : ''), onclick: () => { closeFly(); ui.setTool(id); } }, SG.Tools.MINI[id.replace('tpl_', '')] && id.startsWith('tpl_') ? h('span', { class: 'mini', html: '<svg viewBox="0 0 24 24">' + SG.Tools.MINI[id.replace('tpl_', '')] + '</svg>' }) : null, h('div', null, h('b', null, t.label), t.desc ? h('small', null, t.desc) : null));
  }
  function openFly(c, btn) {
    flyCat = c.id;
    buildToolbar();
    flyout.innerHTML = '';
    flyout.appendChild(h('h4', null, c.label));
    const compact = c.id === 'shape2d' || c.id === 'solid';
    const box = h('div', { class: compact ? 'grid2' : '' }, c.tools.map(toolBtn));
    flyout.appendChild(box);
    if (c.sub) {
      flyout.appendChild(h('div', { class: 'sub' }, c.sub.title));
      flyout.appendChild(h('div', null, c.sub.tools.map(toolBtn)));
    }
    if (c.id === 'plane') {
      flyout.appendChild(h('div', { class: 'sub' }, '快速切换工作面（新建的点落在工作面上）'));
      flyout.appendChild(workButtons());
    }
    flyout.classList.remove('hidden');
    const r = btn.getBoundingClientRect(), mr = document.getElementById('main').getBoundingClientRect();
    flyout.style.top = Math.max(6, Math.min(r.top - mr.top, mr.height - flyout.offsetHeight - 6)) + 'px';
  }
  function closeFly() { const was = flyCat; flyCat = null; flyout.classList.add('hidden'); if (was) buildToolbar(); }
  document.addEventListener('click', (e) => { if (!flyout.contains(e.target)) closeFly(); for (const d of document.querySelectorAll('.dropdown.open')) if (!d.contains(e.target)) d.classList.remove('open'); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeFly(); });

  function workButtons() {
    return h('div', { class: 'btnrow' },
      h('button', { onclick: () => { app.setWork({ kind: 'xy', h: 0 }); closeFly(); } }, '底面 z=0'),
      h('button', {
        onclick: async () => {
          closeFly();
          const r = await UI.form('水平工作面', [{ key: 'h', label: '高度 z =', type: 'number', value: 2 }]);
          if (r) app.setWork({ kind: 'xy', h: r.h });
        },
      }, '水平面 z=h…'),
      h('button', { onclick: () => { app.setWork({ kind: 'xz', h: 0 }); closeFly(); } }, '正面 xOz'),
      h('button', { onclick: () => { app.setWork({ kind: 'yz', h: 0 }); closeFly(); } }, '侧面 yOz'),
      h('button', { onclick: () => { closeFly(); ui.setTool('setWork'); } }, '选择已有面 / 三点…'));
  }

  // ------------------------------------------------------------ 工具选项条
  const toolopts = document.getElementById('toolopts');
  function buildToolOpts() {
    toolopts.innerHTML = '';
    const t = ui.tool;
    if (t && ui.toolId !== 'select') {
      toolopts.appendChild(h('span', { class: 'tname' }, t.label));
      const o = ui.opts[ui.toolId] || {};
      for (const op of t.options || []) {
        if (t.ask && op.type === 'number') continue; // 选好后会弹窗来填
        let inp;
        if (op.type === 'check') inp = h('input', { type: 'checkbox', checked: !!o[op.key], onchange: (e) => { o[op.key] = e.target.checked; } });
        else if (op.type === 'select') inp = h('select', { onchange: (e) => { const v = op.options.find((x) => String(x.value) === e.target.value); o[op.key] = v ? v.value : e.target.value; } }, op.options.map((x) => h('option', { value: x.value, selected: String(x.value) === String(o[op.key]) }, x.label)));
        else if (op.type === 'seg') inp = h('span', { class: 'opt-seg' }, op.options.map((x) => h('button', { class: o[op.key] === x.value ? 'on' : '', title: x.title || '', onclick: () => { o[op.key] = x.value; if (t.onOption) t.onOption(app, o); buildToolOpts(); ui.updateStatus(); } }, x.label)));
        else if (op.type === 'color') inp = h('span', { class: 'opt-dots' }, SG.TextUI.COLORS.map((c) => h('button', { class: 'cdot' + (o[op.key] === c ? ' on' : ''), title: '颜色', style: { background: c }, onclick: () => { o[op.key] = c; if (t.onOption) t.onOption(app, o); buildToolOpts(); } })));
        else if (op.type === 'number') inp = h('input', { type: 'number', value: o[op.key], step: op.step || 'any', onchange: (e) => { const v = parseFloat(e.target.value); if (isFinite(v)) { o[op.key] = v; if (t.onOption) t.onOption(app, o); } } });
        else inp = h('input', { type: 'text', value: o[op.key], onchange: (e) => { o[op.key] = e.target.value; } });
        const kids = [h('span', null, op.label), inp];
        if (op.type === 'ratio') {
          for (const r of ['1/2', '1/3', '2/3', '1/4', '3/4']) kids.push(h('button', { class: o[op.key] === r ? 'on' : '', onclick: () => { o[op.key] = r; buildToolOpts(); } }, r));
        }
        toolopts.appendChild(h('div', { class: 'opt' }, kids));
      }
      if (ui.steps.length) toolopts.appendChild(h('div', { class: 'opt' }, h('button', { class: 'back', title: '选错了：退回上一步重新选（退格键，或撤销）', onclick: () => ui.stepBack() }, '↩ 上一步')));
      if (t.variadic) toolopts.appendChild(h('div', { class: 'opt' }, h('button', { onclick: () => ui.finishVariadic() }, '完成 (Enter)')));
      toolopts.appendChild(h('div', { class: 'opt' }, h('button', { onclick: () => ui.setTool('select') }, '退出工具 (Esc)')));
      if (ui.toolId !== 'inkAnchor') {
        const once = SG.ToolPrefs.isOnce(app, ui.toolId);
        toolopts.appendChild(h('div', { class: 'opt' },
          h('button', { class: 'once' + (once ? ' on' : ''), title: '这个工具用完一次之后：接着用，还是自动退出', onclick: () => SG.ToolPrefs.set(app, [ui.toolId], !once) }, once ? '用完：自动退出' : '用完：接着用'),
          h('button', { class: 'once-all', title: '批量设置哪些工具用完自动退出', onclick: () => SG.ToolPrefs.open(app) }, '⚙')));
      }
    }
    const wp = h('div', { class: 'opt wp dropdown' },
      h('span', { style: { color: 'var(--muted)' } }, '工作面：'),
      h('button', { class: 'dd-toggle', style: { border: 'none' } }, app.figs.tag() + app.workPlaneLabel() + ' ▾'),
      h('div', { class: 'dd-menu', style: { right: 0, left: 'auto' } }, workButtons()),
      // 工作面不是默认底面时会显示参考网格，这里可以直接开关（与"显示 → 工作面网格"是同一个设置）
      app.work.kind === 'xy' && !app.work.h ? null : h('button', { class: 'wgrid' + (app.view.workGrid ? ' on' : ''), title: '显示 / 隐藏工作面的参考网格（只影响显示，不影响画图）', onclick: () => { app.view.workGrid = !app.view.workGrid; app.saveSettings(); buildChecks(); buildToolOpts(); app.render(); } }, '网格：' + (app.view.workGrid ? '开' : '关')));
    toolopts.appendChild(wp);
  }

  // ------------------------------------------------------------ 顶栏
  const checks = document.getElementById('viewChecks');
  function buildChecks() {
    checks.innerHTML = '';
    const items = [['axes', '坐标轴'], ['axisNumbers', '坐标轴刻度数字'], ['ground', '底面网格'], ['grid3d', '立体网格（三个坐标面）'], ['coords', '显示点的坐标'], ['workGrid', '工作面网格'], ['figBox', '图形外框（选中、旋转时闪一下）'], ['showDots', '顶点圆点'], ['magnet', '拖动点时自动吸附到点、线']];
    for (const [k, label] of items) {
      checks.appendChild(h('label', null, h('input', { type: 'checkbox', checked: app.view[k] !== false && !!app.view[k], onchange: (e) => { app.view[k] = e.target.checked; app.saveSettings(); if (k === 'workGrid') buildToolOpts(); if (k === 'magnet') app.ui.setMagnet(e.target.checked); app.render(); } }), label));
    }
    checks.appendChild(h('div', { class: 'sep' }));
    checks.appendChild(h('div', { class: 'row', style: { color: 'var(--muted)' } }, '被遮挡的线：'));
    for (const [k, label] of [['dashed', '虚线'], ['hide', '隐藏'], ['solid', '实线']]) {
      checks.appendChild(h('label', null, h('input', { type: 'radio', name: 'hidmode', checked: app.view.hiddenMode === k, onchange: () => { app.view.hiddenMode = k; app.saveSettings(); app.render(); } }), label));
    }
  }
  app.on('magnet', () => buildChecks());
  /** 菜单超出屏幕右边时往左挪 */
  function fitMenu(dd) {
    const m = dd.querySelector('.dd-menu');
    m.style.marginLeft = m.style.left = '';
    if (getComputedStyle(m).position === 'fixed') { m.style.left = Math.max(8, Math.min(dd.getBoundingClientRect().left, window.innerWidth - m.offsetWidth - 8)) + 'px'; return; } // 顶栏能横着滑时，菜单按屏幕定位
    const over = dd.getBoundingClientRect().left + m.offsetWidth + 8 - window.innerWidth;
    if (over > 0) m.style.marginLeft = -over + 'px';
  }
  for (const dd of document.querySelectorAll('.dropdown')) {
    dd.addEventListener('click', (e) => {
      if (e.target.closest('.dd-toggle')) { e.stopPropagation(); const open = dd.classList.contains('open'); for (const d of document.querySelectorAll('.dropdown.open')) d.classList.remove('open'); if (!open) { dd.classList.add('open'); fitMenu(dd); } }
    });
  }
  toolopts.addEventListener('click', (e) => {
    const dd = e.target.closest('.dropdown');
    if (dd && e.target.closest('.dd-toggle')) { e.stopPropagation(); dd.classList.toggle('open'); }
  });

  const actions = {
    new: () => SG.ProblemUI.openNew(app, wizard),
    open: () => document.getElementById('fileInput').click(),
    save: () => app.saveFile(),
    archive: () => SG.Archive.ask(app),
    exportPNG: () => app.exportPNG(),
    exportSVG: () => app.exportSVG(),
    copyPNG: () => app.copyPNG(),
    exportHTML: () => SG.Export.open(app, 'html'),
    exportPDF: () => SG.Export.open(app, 'pdf'),
    exportTikz: () => SG.Export.open(app, 'tikz'),
    exportAnim: () => SG.Export.open(app, 'anim'),
    exportMore: () => SG.Export.open(app, 'png'),
    undo: () => app.undo(),
    redo: () => app.redo(),
    viewDefault: () => app.setView(32, 18),
    viewFront: () => app.setView(0, 0),
    viewSide: () => app.setView(90, 0),
    viewTop: () => app.setView(0, 89.9),
    viewOblique: () => {
      if (!app.figs.turnable()) return;
      app.cam.mode = app.cam.mode === 'oblique' ? 'ortho' : 'oblique';
      app.cam.yaw = 0;
      app.cam.update();
      if (app.figs.list.length < 2) app.fit(); else { app.figs.flash(); app.autosave(); }
      app.emit('viewmode');
    },
    fit: () => app.gather(),
    toggleLabels: () => app.emit('toggleLabels'),
    ai: () => { setPanel(true); switchTab('ai'); },
    togglePanel: () => setPanel(document.body.classList.contains('side-hidden')),
    settings: () => SG.openSettings(app),
    board: () => app.board.set(!app.board.on),
    help: () => showHelp(),
    zoomIn: () => ui.zoomAt(app.cam.w / 2, app.cam.h / 2, 1.25),
    zoomOut: () => ui.zoomAt(app.cam.w / 2, app.cam.h / 2, 0.8),
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const f = actions[b.dataset.act];
    if (f) { f(); const dd = b.closest('.dropdown'); if (dd) dd.classList.remove('open'); }
  });
  document.getElementById('fileInput').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = async () => { try { const d = JSON.parse(rd.result); if (!(await SG.Archive.guard(app))) return; app.loadData(d); app.fileName = f.name.replace(/\.json$/i, ''); app.fit(); UI.toast('已打开 ' + f.name, 'ok'); } catch (err) { UI.toast('文件无法解析：' + err.message, 'err'); } };
    rd.readAsText(f);
    e.target.value = '';
  });
  app.on('toggleLabels', () => {
    const pts = app.S.objects.filter((o) => o.type === 'point' && !o.hidden);
    if (!pts.length) return;
    const show = pts.some((o) => !o.style.label);
    app.change('标签', () => { for (const o of pts) o.style.label = show; });
    UI.toast(show ? '已显示所有点的标签' : '已隐藏所有点的标签');
  });

  // ------------------------------------------------------------ 右侧面板（窄屏时为抽屉）
  const narrow = () => window.innerWidth <= 1000;
  function setPanel(show, temp) {
    document.body.classList.toggle('side-hidden', !show);
    document.getElementById('btnPanel').classList.toggle('on', show);
    if (!narrow() && !temp && !app.board.on) UI.LS.set('sg.sideShown', show);
    app.render();
  }
  setPanel(narrow() ? false : UI.LS.get('sg.sideShown', true));

  // ------------------------------------------------------------ 标签页
  function switchTab(name) {
    const tabs = [...document.querySelectorAll('#side .tabs button[data-tab]')], at = (n) => tabs.findIndex((b) => b.dataset.tab === n);
    document.getElementById('side').dataset.dir = at(name) >= at(curTab()) ? 'r' : 'l'; // 内容从哪边滑进来
    for (const b of document.querySelectorAll('#side .tabs button')) b.classList.toggle('active', b.dataset.tab === name);
    for (const p of document.querySelectorAll('#side .pane')) p.classList.toggle('active', p.id === 'pane-' + name);
    refreshPanels();
    if (name === 'ai') setTimeout(() => aiPanel.input.focus(), 30);
  }
  const curTab = () => (document.querySelector('#side .tabs button.active') || {}).dataset.tab;
  for (const b of document.querySelectorAll('#side .tabs button[data-tab]')) b.addEventListener('click', () => switchTab(b.dataset.tab));

  function refreshPanels() {
    const t = curTab();
    if (t === 'props') SG.Panels.renderProps(app);
    if (t === 'objects') SG.Panels.renderObjects(app);
    if (t === 'measures') SG.Panels.renderMeasures(app);
  }

  // ------------------------------------------------------------ 事件
  const status = document.getElementById('status');
  app.on('status', (s) => { status.innerHTML = s; });
  app.on('select', () => {
    if (app.sel.length && curTab() === 'objects' && document.activeElement && !document.activeElement.closest('#side')) switchTab('props');
    refreshPanels();
    SG.Quick.render(app);
    ui.updateStatus();
  });
  app.on('change', () => { refreshPanels(); SG.Quick.render(app); buildToolOpts(); welcome(); });
  let liveT = 0;
  app.on('live', () => {
    const now = performance.now();
    if (now - liveT < 120) return;
    liveT = now;
    if (curTab() === 'measures') SG.Panels.renderMeasures(app);
  });
  app.ink.syncBar(); // 常驻的画笔工具条
  app.on('tool', () => { buildToolbar(); buildToolOpts(); SG.Quick.render(app); });
  app.on('pen', () => { buildToolbar(); SG.Quick.render(app); welcome(); });
  app.on('ink', () => welcome());
  app.on('picks', () => buildToolOpts());
  app.on('work', () => buildToolOpts());
  let figKey = '';
  app.on('change', () => { const k = app.figs.tag(); if (k !== figKey) { figKey = k; buildToolOpts(); } });
  app.on('viewmode', () => document.getElementById('btnOblique').classList.toggle('on', app.cam.mode === 'oblique'));
  app.on('measureCreated', (id) => { switchTab('measures'); app.select(id); });
  app.on('openProblemTab', () => { setPanel(true); switchTab('problem'); });
  app.on('openTab', (name) => { setPanel(true); switchTab(name); });
  app.on('settings', () => { buildChecks(); aiPanel.updateModel(); });

  // 空画布提示
  const stage = document.getElementById('stage');
  const hello = h('div', { class: 'hello' },
    h('div', { class: 'hello-pic', html: '<svg viewBox="0 0 24 24">' + SG.Tools.ICONS.solid + '</svg>' }),
    h('div', { class: 'hello-t' }, '开始画图'),
    h('div', null, '① 左侧 "立体" / "平面图形" 中选择常用图形，一键生成'),
    h('div', null, '② 或用 "面 → 多边形" 在底面上画出底面，再 "拉伸成柱 / 收成锥"'),
    h('div', null, '③ 选中对象后，画布下方会出现快捷操作；右上角 "AI 辅助" 可用文字描述作图，或和 AI 讨论题目'),
    h('div', null, '④ 有题目？点顶栏 "新建" → "从题目新建"，粘贴题目或上传图片，自动画图'));
  stage.appendChild(hello);
  function welcome() { hello.style.display = app.S.objects.length || app.ink.on || app.ink.strokes.length ? 'none' : ''; }

  // ------------------------------------------------------------ 帮助
  function showHelp() {
    const body = h('div', { class: 'help', html: `
      <h4>基本操作</h4>
      <ul>
        <li><b>旋转视角</b>：在空白处按住左键拖动，或按住右键拖动；<b>平移</b>：Shift + 拖动 或 中键拖动；<b>缩放</b>：滚轮。</li>
        <li><b>手机 / 平板</b>：单指拖动空白处旋转；<b>双指捏合缩放、双指拖动平移</b>。右上角"☰ 面板"可收起 / 打开右侧面板。</li>
        <li><b>视角控制器</b>（画布右下角）：单击坐标轴端点 x / y / z 就从该方向看（再点一次看反面）；<b>摇杆往哪推，图形就往哪转</b>（左右 = 绕竖直轴转，上下 = 前后翻）；◀ ▶ ▲ ▼ 每次转 15°，长按连续转；"转到背面"一键转 180°。"高级设置"里可直接输入角度、开关拖动方向锁定。</li>
        <li><b>选择</b>：单击对象；Shift + 单击 多选；双击立体的面选中整个立体。选中后画布下方会出现<b>快捷操作</b>。</li>
        <li><b>拖动动点</b>：蓝色的点是动点（线上的点、面上的点、定长动点……），可直接拖动，也可以用左下角的<b>摇杆</b>控制；自由点按住 Shift 拖动可沿法向上下移动；按住 Alt 不吸附。</li>
        <li><b>选错了</b>：工具做到一半，点上方"↩ 上一步"（或退格键、撤销）退回重选；同一位置有好几个对象时，点"⇣ 下一层"换一个，或长按 / 右键列出来选。</li>
        <li><b>工具用完后</b>：多数工具接着用，设工作面、拉伸、外接球这类一般只做一次的会自动退出；点上方的"用完：…"可以改，旁边的 ⚙ 可以批量设置（"设置"里也有）。</li>
        <li><b>撤销 / 重做</b>：Ctrl+Z / Ctrl+Y。<b>删除</b>：Delete。<b>标签</b>：L 键一键显示 / 隐藏所有点的名称。</li>
      </ul>
      <h4>画图的一般顺序</h4>
      <ol>
        <li>先画底面：用"平面图形"模板，或"面 → 多边形"在底面（工作面）上依次点出顶点（自动吸附网格）。</li>
        <li>再变成立体：单击选中平面图形、多边形或圆，下面的快捷操作里就有"拉伸成柱 / 收成锥 / 生成棱台"；也可以用"立体"菜单下半部分的同名工具，或用"点 → 垂直拉起点"作出锥顶再"收成锥（选择顶点）"。</li>
        <li>要在别的面上画图时，先切换<b>工作面</b>（工具选项条右侧，或"面 → 设为工作面"），新建的点都会落在工作面上；也可以直接在立体的面上单击建点。</li>
        <li>常用立体（正方体、棱柱、棱锥、棱台、鳖臑、堑堵、圆柱、圆锥……）可以一键生成，参数可随时修改。</li>
      </ol>
      <h4>常用功能</h4>
      <ul>
        <li><b>点</b>：线段上单击建点时，靠近中点 / 三等分点会自动吸附；"等分点"可输入任意比例如 2/5；动点可"锁定"为定点。</li>
        <li><b>截面</b>：选立体，再选三个点（如棱的中点），一键得到截面多边形。选中截面后点"取出截面图"，会把这个平面上的全部交线画成一张正对着你的平面图，默认跟着原图变，也可以锁定内容。<b>切开</b>：默认留下较大的一块，切完上方会出现提示，点一下可以改留另一块。<b>球</b>：外接球、内切球、棱切球一键生成；球的截面圆、球面与多面体表面的交线一键求出。</li>
        <li><b>翻折</b>：选择要折起的部分（面或三个点）和折痕，设置角度，拖动滑块观看翻折过程。</li>
        <li><b>度量</b>：长度、距离、异面直线所成角、线面角、二面角、面积、体积，自动给出精确值（如 √6/3）。在度量上点"修改为…"可以反向修改图形（如把二面角改成 50°）。</li>
        <li><b>轨迹</b>：对点开启"追踪轨迹"，拖动或用摇杆移动它就会留下轨迹；也可以在轨迹属性中"扫描生成完整轨迹"。</li>
        <li><b>消隐</b>：立体的面会遮挡后面的线，被挡住的部分自动画成虚线；自己用点搭的立体可选中顶点后"生成多面体"获得虚实效果。</li>
        <li><b>导出</b>：PNG / SVG（矢量，适合插入 Word）/ 复制到剪贴板。"斜二测"按钮切换为教材的斜二测画法。</li>
      </ul>
      <h4>多个图形放在一起</h4>
      <p>手放在哪个图形上（或附近）拖，就只转那个，其他的停在原来的角度；从空白处拖，转的是最近用过的那个，会有淡框闪一下。每个图形各有自己的角度、工作面和视角基准面，互不影响。选中一个点，点"设为旋转中心"，图形就绕它转。左侧工具新建立体时：先点中某个图形，新立体就和它是一个图形；先点一下空白处，新立体就单独成一个图形，放在眼前的空处。建好后上方有一条提示，几秒内可以一键改成另一种。选中几个图形后可以"合成一个图形"，反过来也可以"单独成一个图形"。想让它们一起转，在右下角"视角"里勾选"全部图形一起转"。</p>
      <h4>参数</h4>
      <p>右侧"控制"里点"＋ 添加参数"，加一个可以拖动的数，比如 x。选中图形，在属性的棱长、半径、坐标等框里填含它的算式（如 x/2、sqrt(4-x^2)、2sin(x)），拖动 x，它们就一起变。角度一律用度。参数也可以由别的参数算出来。文字里写 {参数:x} 会显示它的值。</p>
      <h4>从题目新建</h4>
      <p>顶栏"新建" → "从题目新建"：粘贴题目文字，或上传 / 粘贴题目截图（含示意图）。AI 识别后会让你确认、修改题目信息（数据、动点、题目要求等），提交后自动画图，并在右侧"题目"标签页生成本题专属的控制面板：动点滑块、AI 设计的演示按钮（播放动点运动、跳到最值位置、作辅助线……）、"与原图同视角"按钮。题目求最值时，AI 与程序会各算一次并显示是否一致；不一致时可"一键检查问题"让 AI 找出原因并修正。识别和画图可以分别选用不同的模型和思考强度。</p>
      <h4>文字与左上角面板</h4>
      <p>"文字"工具（<kbd>T</kbd>）：点一下就在那里写字，Enter 完成，Shift+Enter 换行。上方"写在"可以选：<b>跟随图形</b>——点在点、线、面上就挂在那里，点在空白处就挂到附近的点，图形转它跟着转；<b>平面上</b>——图形怎么转它都不动，只跟着画面平移、缩放。点已有的文字、点名可以直接改内容、颜色、字号或隐藏，按住可以挪。点"变量…"可以插入长度、角度等数值（如 ∠ABC = {ang:A,B,C}），随图形实时变化。用"选择"时单击文字会弹出菜单，可以添加到画布左上角的面板；平时按在文字上拖不会挪动它。右侧"控制"标签页可以新建滑动条、按钮、开关、文字等控件，点 📌 "上屏"后显示在左上角面板中（可折叠、拖动）。导出图片时可以选择是否附带面板中的文字。</p>
      <h4>画笔</h4>
      <p>左侧"画笔"：单指或笔直接书写，双指缩放、平移，笔迹会跟着走。讲完一题，点"移动"（M）把画面往上推，接着抄下一题就行，两道题的图各转各的。想旋转图形或选对象时，点工具条上的"选择"（V），再点"笔"（B）继续写。打开"跟随图形"后，写下的笔记会挂在附近的点或面上，跟着图形一起转；关闭时固定在屏幕上。"圈选"只会选中笔记，圈住后可以拖动、复制、删除、改颜色、开关跟随，或用"改挂到…"换一个点。橡皮有整笔擦、局部擦、圈选擦三种。<b>AI 笔</b>（A）：手写作图要求（如"过 A 作 BC 的垂线"），或手抄一道题，点"✦ 合成图形"，AI 认字后直接画出来；合成过的默认不重发，也可以圈选重发或全部重发。需要先在设置中填好 API Key。笔记随文件一起保存，导出图片时可以选择带不带。</p>
      <h4>黑板模式</h4>
      <p>顶栏"⛶ 黑板"：全屏、深绿板面、白色线条，画笔工具条直接显示在下方，适合大屏讲课。所有颜色会自动调到看得清，退出后恢复原色；右边缘的一条标签（属性、对象、度量、题目、控件、AI）点开就是对应的面板，✕ 收起；其余功能都在右上角"☰ 菜单"里。"⚙ 板面"可以换板面颜色、线条粗细、字母大小。<b>锁定图形</b>：讲完的题用"圈选"圈住（或点一下），点"🔒 锁定"，之后点不中、也转不动，防止误碰；点它左上角的 🔒 解锁。"圈选"圈住普通笔写的字，还可以"转为 AI 笔"。</p>
      <h4>存档与导出</h4>
      <p>顶栏"存档"：给现在的图起个名字存进历史记录，以后在"新建 → 历史记录"里打开、改名或删除；新建、打开别的图之前，没存过的会先问一句。"保存"是下载成文件，可以发给别人。"导出"里可以选：图片（透明、黑白、清晰度、只导出选中的）、SVG、PDF、TikZ、GIF / 视频（可以设定从几度转到几度、滑动条从多少到多少，也可以直接录下自己的操作），以及<b>可交互网页</b>——一个文件，对方没网也能转图、拖动点、看数据，但不能改；点右上角"编辑"会跳到这里接着改。</p>
      <h4>AI 助手</h4>
      <p>在"设置"中填好 API Key（默认 DeepSeek，也可以选 MiniMax 官网或千问AI平台上的 MiniMax），在右侧"AI 助手"中选择模式：<b>作图</b>——用文字描述作图要求，例如"过 BD 作与底面成 60° 的平面""做一个滑动条控制 E 的位置"，AI 返回的作图指令会被直接画出（控件放到"控制"标签页），不满意可撤销；<b>对话</b>——和 AI 讨论题目，AI 能看到当前图形但不会作图。勾选"附带当前题目"会把题目信息一并发送。"新对话"开始新的对话，"记录"中可以切换、删除以前的对话。</p>
      <h4>快捷键</h4>
      <p><kbd>V</kbd> 选择　<kbd>P</kbd> 点　<kbd>S</kbd> 线段　<kbd>G</kbd> 多边形　<kbd>M</kbd> 中点　<kbd>T</kbd> 文字　<kbd>B</kbd> 画笔（画笔中按 V 切到选择）　<kbd>F</kbd> 适应窗口　<kbd>L</kbd> 标签　<kbd>Enter</kbd> 完成多边形　<kbd>Esc</kbd> 取消</p>` });
    // 放在最上面，打开就能看到
    body.insertBefore(h('div', { class: 'help-dl' },
      h('button', { class: 'btn primary', onclick: downloadGuide }, '⬇ 下载 AI 指令说明（.md）'),
      h('span', { class: 'note' }, '不用 API 也能让 AI 作图：把文件发给任意网页版 AI，再把回复粘贴到"AI 助手 → 指令"中执行')), body.firstChild);
    UI.modal('使用说明', body, [{ label: '知道了', primary: true, value: null }]);
  }
  /** 给不用 API 的人：把作图指令说明下载为 md，发给任意网页版 AI，再把回复粘贴到"AI 助手 → 指令"中执行 */
  function downloadGuide() {
    const P = SG.AIPrompt;
    const head = '# 立体几何绘图器 · AI 作图指令说明\n\n' +
      '> 用法（不需要 API Key）：\n' +
      '> 1. 把本文件发给任意 AI（如网页版 DeepSeek、豆包、ChatGPT），再写上你的作图要求；如果图中已有图形，最好在绘图器的“AI 助手 → 指令”窗口中点“复制当前图形”，一并粘贴给 AI。\n' +
      '> 2. 把 AI 回复的 JSON（整段，或其中的 commands 数组）粘贴到“AI 助手 → 指令”窗口，点“执行”即可画出来；回复中的 controls（控件）会添加到“控制”标签页。\n\n';
    const conv = (t) => t.replace(/^# /gm, '## ');
    UI.download('立体几何绘图器-AI指令说明.md', head + conv(P.SYSTEM_PROMPT) + '\n' + conv(P.CONTROLS_PROMPT).trim() + '\n', 'text/markdown');
  }

  // ------------------------------------------------------------ 启动
  buildToolbar();
  buildToolOpts();
  buildChecks();
  const saved = UI.LS.get('sg.autosave', null);
  const arc = UI.LS.get('sg.arc', null);
  if (saved && saved.scene && saved.scene.objects && (saved.scene.objects.length || (saved.ink && saved.ink.strokes && saved.ink.strokes.length))) {
    app.loadData(saved, false);
    if (!saved.cam) app.fit();
    SG.Archive.setArc(app, arc);
  } else {
    app.S.recompute();
    app.fit();
  }
  app.emit('viewmode');
  refreshPanels();
  welcome();
  ui.updateStatus();
  SG.Motion.start(app);
  app.render();
  app.undoStore = new SG.UndoStore(app);
  app.undoStore.load(app.S.objects.length > 0 || app.ink.strokes.length > 0);
  SG.ExportHTML.receive(app).catch((e) => console.warn(e));
})(globalThis.SG = globalThis.SG || {});
