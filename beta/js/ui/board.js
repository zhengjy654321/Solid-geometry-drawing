/*
 * 黑板模式：全屏、深色板面、只留讲课用得到的按钮。
 * 颜色只在显示时换算（保证和板面有足够对比度），图形与笔迹自身的颜色不改，退出后恢复原样；
 * 因此 AI 或用户以前设的任何颜色都能看清。
 */
(function (SG) {
  'use strict';
  const { UI } = SG;
  const { h } = UI;
  const DEF = { bg: '#1f4d3a', line: 'auto', label: 'auto', width: 1.3, font: 21, exportDark: false };
  const BGS = [['#1f4d3a', '墨绿'], ['#16382b', '深绿'], ['#1c2b3f', '藏青'], ['#23262b', '黑灰'], ['#f6f1e3', '米黄']];

  const cache = new Map();
  let probe;
  /** 任意颜色写法 → [r, g, b, a] */
  function parse(c) {
    if (cache.has(c)) return cache.get(c);
    probe = probe || document.createElement('canvas').getContext('2d');
    probe.fillStyle = '#000'; probe.fillStyle = c;
    const s = probe.fillStyle, m = /^#(..)(..)(..)$/.exec(s);
    const v = m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16), 1] : (s.match(/[\d.]+/g) || [0, 0, 0, 1]).map(Number);
    cache.set(c, v);
    return v;
  }
  const lum = ([r, g, b]) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const vivid = (p) => { const a = Math.max(...p), b = Math.min(...p), k = a - b || 1; return p.map((x) => ((x - b) / k) * 215 + 40); };
  const hex = (c) => '#' + c.slice(0, 3).map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');

  class Board {
    constructor(app, hooks) {
      this.app = app;
      this.hooks = hooks;
      this.on = false;
      this.memo = new Map();
      this.bar = h('div', { id: 'boardbar' });
      app.canvas.parentElement.appendChild(this.bar);
      const B = (label, title, fn) => h('button', { title, onclick: fn }, label);
      this.bar.append(
        B('↶', '撤销', () => app.undo()), B('↷', '重做', () => app.redo()), B('适应', '把内容放到屏幕中间', () => app.gather()), B('Aa', '显示 / 隐藏点的标签', () => app.emit('toggleLabels')),
        this.menuBtn = B('☰ 菜单', '新建、打开、保存、导出、视图、显示、设置、帮助……', () => this.menu()), B('⚙ 板面', '板面颜色、线条粗细、字号', () => this.settings()), B('✕ 退出黑板', '回到普通界面', () => this.set(false)));
      // 右侧贴边的一条标签：平时几乎不占地方，点一下打开对应的面板
      this.rail = h('div', { id: 'boardrail' }, [['props', '属性'], ['objects', '对象'], ['measures', '度量'], ['problem', '题目'], ['controls', '控件'], ['ai', 'AI']].map(([t, l]) => h('button', { 'data-t': t, title: '打开“' + l + '”面板', onclick: () => hooks.panel(t) }, l)));
      app.canvas.parentElement.appendChild(this.rail);
      document.addEventListener('pointerdown', (e) => {
        if (!document.body.classList.contains('board-menu') || e.target.closest('#topbar, #boardbar, #modal')) return;
        this.menu(false);
        if (e.target.tagName === 'CANVAS') { e.stopPropagation(); e.preventDefault(); } // 这一下只收起菜单，不写字、不选对象
      }, true);
      document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && this.on && this.fs) this.set(false); });
    }
    get cfg() { return Object.assign({}, DEF, this.app.settings.board || {}); }
    get dark() { return lum(parse(this.cfg.bg)) < 0.3; }
    lineColor() { const c = this.cfg.line; return c === 'auto' ? (this.dark ? '#ffffff' : '#1a1a1a') : c; }
    labelColor() { const c = this.cfg.label; return c === 'auto' ? (this.dark ? '#ffe28a' : '#1a1a1a') : c; }

    /** 把颜色换成在板面上看得清的颜色；role：line 线与点 / label 点名 / text 其他文字 / fill 填充 / grid 背景网格 */
    map(c, role) {
      if (!c) return c;
      const key = c + role;
      if (this.memo.has(key)) return this.memo.get(key);
      const bg = parse(this.cfg.bg), v = parse(c), dark = this.dark;
      const mx = Math.max(v[0], v[1], v[2]), mn = Math.min(v[0], v[1], v[2]), grey = mx - mn < 40;
      let out;
      if (role === 'grid' && (grey || v[3] < 1)) out = dark ? 'rgba(255,255,255,.2)' : 'rgba(0,0,0,.14)';
      else if (grey && role !== 'fill' && mx < 110) out = role === 'label' ? this.labelColor() : this.lineColor(); // 黑色系 → 板书的主色
      else {
        // 保持色相，向白（浅色板面则向黑）靠近，直到看得清
        const need = role === 'fill' ? 2.2 : role === 'text' || role === 'label' ? 5.5 : 4.5, to = dark ? 255 : 0;
        let p = v.slice(0, 3);
        if (!grey && contrast(p, bg) < need) p = vivid(p); // 先换成同色相里最鲜亮的，再按需要调浅（深）
        for (let k = 0; k < 40 && contrast(p, bg) < need; k++) p = p.map((x) => x + (to - x) * 0.05);
        out = hex(p);
      }
      this.memo.set(key, out);
      return out;
    }
    /** 换掉显示列表里的全部颜色 */
    mapDL(dl) {
      for (const layer of ['bg', 'fills', 'lines', 'marks', 'points', 'labels', 'over']) {
        for (const it of dl[layer] || []) {
          const line = layer === 'bg' ? 'grid' : 'line';
          if (it.k === 'path') it.color = this.map(it.color, line);
          else if (it.k === 'mesh') it.fill = this.map(it.fill, 'fill');
          else if (it.k === 'poly') it.fill = this.map(it.fill, layer === 'bg' ? 'line' : 'fill');
          else if (it.k === 'sphere') it.color = this.map(it.color, 'fill');
          else if (it.k === 'dot') { it.fill = this.map(it.fill, 'line'); it.stroke = this.map(it.stroke, 'line'); }
          else if (it.k === 'text') { it.color = this.map(it.color, layer === 'labels' && it.id && it.italic ? 'label' : 'text'); if (it.bg) it.bg = this.cfg.bg; }
        }
      }
      return dl;
    }
    /** 该次绘制是否用板面配色 */
    use(exportMode) { return this.on && (!exportMode || this.cfg.exportDark); }
    bg(exportMode) { return this.use(exportMode) ? this.cfg.bg : '#fff'; }

    /** 顶栏的全部功能收在"菜单"里，点开才显示 */
    menu(on) {
      const v = document.body.classList.toggle('board-menu', on);
      this.menuBtn.classList.toggle('on', v);
    }
    set(on) {
      if (on === this.on) return;
      this.menu(false);
      const app = this.app, vc = app._vc, el = document.documentElement;
      this.on = on;
      document.body.classList.toggle('board', on);
      if (on) {
        this.back = { side: this.hooks.sideShown(), vc: vc.open, pen: app.ink.on };
        this.hooks.setPanel(false, true);
        vc.open = false; vc.applyOpen();
        this.fs = false;
        if (el.requestFullscreen) {
          el.requestFullscreen().then(() => {
            this.fs = true;
            // 支持的浏览器中，短按 Esc 不会退出全屏（长按才退出）
            if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(['Escape']).catch(() => {});
          }).catch(() => {});
        }
        app.ink.syncBar(); // 不换工具：原来在用什么就还用什么，画笔工具条摆在下面随时可点
      } else {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
        this.hooks.setPanel(this.back.side, true);
        vc.open = this.back.vc; vc.applyOpen();
        if (!this.back.pen) app.ink.setOn(false);
      }
      this.refresh();
      app.emit('board', on);
    }
    refresh() {
      this.memo.clear();
      this.app.canvas.parentElement.style.background = this.on ? this.cfg.bg : '';
      document.body.style.background = this.on ? this.cfg.bg : '';
      document.body.classList.toggle('board-dark', this.on && this.dark);
      this.app.ink.syncBar();
      this.app.render();
    }
    save(k, v) { this.app.settings.board = Object.assign(this.cfg, { [k]: v }); this.app.saveSettings(); this.refresh(); }
    settings() {
      const c = this.cfg, body = h('div', { class: 'bd-set' });
      const color = (k, cur, list) => h('span', { class: 'bd-cs' },
        list.map(([v, l]) => h('button', { class: 'sw' + (c[k] === v ? ' on' : ''), title: l, style: v === 'auto' ? {} : { background: v }, onclick: () => { this.save(k, v); redo(); } }, v === 'auto' ? '自动' : '')),
        h('input', { type: 'color', title: '自定义颜色', value: hex(parse(cur)), onchange: (e) => { this.save(k, e.target.value); redo(); } }));
      const row = (l, ...x) => h('div', { class: 'bd-row' }, h('label', null, l), ...x);
      const range = (k, min, max, step) => h('input', { type: 'range', min, max, step, value: c[k], oninput: (e) => this.save(k, +e.target.value) });
      const redo = () => { Object.assign(c, this.cfg); fill(); };
      const fill = () => {
        body.innerHTML = '';
        body.append(
          row('板面颜色', color('bg', c.bg, BGS)),
          row('图形线条', color('line', this.lineColor(), [['auto', '自动'], ['#ffffff', '白'], ['#fff3bf', '浅黄'], ['#a5f3c4', '浅绿'], ['#a5d8ff', '浅蓝']])),
          row('字母标签', color('label', this.labelColor(), [['auto', '自动'], ['#ffffff', '白'], ['#ffe28a', '黄'], ['#ffc9a3', '橙'], ['#a5d8ff', '浅蓝']])),
          row('线条粗细', range('width', 0.8, 3, 0.1)), row('字母大小', range('font', 14, 40, 1)),
          h('label', { class: 'bd-chk' }, h('input', { type: 'checkbox', checked: c.exportDark, onchange: (e) => this.save('exportDark', e.target.checked) }), ' 导出图片也用板面颜色（不勾选时导出白底黑线，适合打印）'),
          h('div', { class: 'note' }, '其他颜色（自己设的、AI 设的）会自动调亮到看得清；退出黑板后恢复原来的颜色。'),
          h('div', { class: 'btnrow' }, h('button', { class: 'btn', onclick: () => { this.app.settings.board = Object.assign({}, DEF); this.app.saveSettings(); this.refresh(); redo(); } }, '恢复默认')));
      };
      fill();
      UI.modal('板面设置', body, [{ label: '完成', primary: true, value: null }]);
    }
  }
  Board.contrast = (a, b) => contrast(parse(a), parse(b));
  SG.Board = Board;
})(globalThis.SG = globalThis.SG || {});
