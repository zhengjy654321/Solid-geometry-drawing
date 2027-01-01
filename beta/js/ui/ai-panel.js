/*
 * AI 助手面板（作图 / 对话模式、对话记录）+ 设置对话框。
 */
(function (SG) {
  'use strict';
  const { UI } = SG;
  const { h } = UI;

  const TIPS = {
    draw: [
      '取 PC 的中点 E，连接 BE、DE',
      '作出二面角 P-BC-A 的平面角',
      '作出过 E、F、G 三点的截面',
      '做一个滑动条，控制 E 在 PC 上的位置',
    ],
    chat: [
      '这道题的思路是什么？',
      '当前图中 AC1 与平面 A1BD 有什么关系？',
      '二面角的平面角一般怎么找？',
      '帮我检查一下这个截面画得对不对',
    ],
  };
  const MAX_CHATS = 40;
  let seq = 0;
  const newId = () => 'chat' + Date.now().toString(36) + (seq++);

  /**
   * AI 助手面板。
   * 作图模式：AI 输出作图指令（以及可选的控件），程序执行；对话模式：只交流，AI 能看到当前图形，但不作图。
   * 对话记录保存在本机浏览器（localStorage 的 sg.chats）。
   */
  class AIPanel {
    constructor(app) {
      this.app = app;
      this.pane = document.getElementById('pane-ai');
      this.runs = new Map(); // 正在回答的：对话 id → { ctrl, el, … }，切到别的对话也继续
      this.showList = false;
      const st = UI.LS.get('sg.chats', null) || {};
      this.chats = Array.isArray(st.list) ? st.list : [];
      this.curId = st.cur && this.chats.some((c) => c.id === st.cur) ? st.cur : null;
      this.build();
      app.on('problem', () => this.syncProblem());
    }
    get cfg() { return this.app.settings.ai; }
    get chat() { return this.chats.find((c) => c.id === this.curId) || null; }
    get busy() { const r = this.runs.get(this.curId); return r ? r.ctrl : null; }
    get mode() { return this.cfg.mode === 'chat' ? 'chat' : 'draw'; }

    saveChats() {
      // 只保留最近的记录，避免超出浏览器存储上限
      this.chats.sort((a, b) => b.time - a.time);
      this.chats = this.chats.slice(0, MAX_CHATS);
      for (const c of this.chats) { c.items = c.items.slice(-200); c.hist = c.hist.slice(-60); }
      UI.LS.set('sg.chats', { cur: this.curId, list: this.chats });
    }
    ensureChat() {
      let c = this.chat;
      if (!c) {
        c = { id: newId(), title: '', time: Date.now(), items: [], hist: [] };
        this.chats.unshift(c);
        this.curId = c.id;
      }
      return c;
    }

    // ---------------------------------------------------------- 界面
    build() {
      const p = this.pane;
      p.innerHTML = '';
      const cfg = this.cfg;
      const seg = (opts, cur, onPick) => {
        const btns = opts.map(([v, l, tip]) => { const b = h('button', { class: v === cur ? 'on' : '', title: tip || '', onclick: () => { for (const x of btns) x.classList.toggle('on', x === b); onPick(v); } }, l); b.dataset.v = v; return b; });
        return h('div', { class: 'sw' }, btns);
      };
      this.swMode = seg([['draw', '作图', 'AI 根据你的要求在图中作图'], ['chat', '对话', '只和 AI 交流，AI 能看到当前图形，但不会作图']], this.mode, (v) => this.setMode(v));
      this.swThink = seg([['0', '关闭思考'], ['1', '开启思考']], cfg.think ? '1' : '0', (v) => this.setThink(v === '1'));
      this.modelSel = SG.ModelUI.select(this.app, cfg.think ? cfg.modelThink : cfg.modelFast, {
        onChange: () => {
          const m = this.modelSel.get();
          if (!m) return;
          if (this.boardOn() && !this.canSee(m)) { // 附带板书时只能用看图模型
            this.syncBoard();
            UI.toast('这个模型看不了图片，附带板书时先用 ' + this.modelSel.info().label + '。想用它请先取消勾选“附带板书”', 'err');
            return;
          }
          if (this.cfg.think) this.cfg.modelThink = m; else this.cfg.modelFast = m;
          this.app.saveSettings();
          this.syncThink();
        },
      });
      this.effSel = SG.ModelUI.effortSelect('deepseek', cfg.effort, (v) => { this.cfg.effort = v; this.app.saveSettings(); });
      this.btnList = h('button', { class: 'btn', title: '对话记录', onclick: () => this.toggleList() }, '记录');
      this.btnCmd = h('button', { class: 'btn', title: '手动输入 / 粘贴作图指令', onclick: () => this.manual() }, '指令');
      p.appendChild(h('div', { class: 'ai-head' },
        this.swMode,
        h('span', { style: { flex: 1 } }),
        h('button', { class: 'btn', title: '开启新对话（当前对话会保存在记录中）', onclick: () => this.newChat() }, '新对话'),
        this.btnList, this.btnCmd));
      this.log = h('div', { class: 'ai-log' });
      this.list = h('div', { class: 'ai-list', style: { display: 'none' } });
      p.appendChild(this.log);
      p.appendChild(this.list);
      this.tips = h('div', { class: 'ai-tips' });
      p.appendChild(this.tips);
      this.input = h('textarea');
      this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.send(); } });
      this.sendBtn = h('button', { class: 'btn primary', onclick: () => this.send() }, '发送');
      this.chkProblem = h('input', { type: 'checkbox', checked: cfg.attachProblem !== false });
      this.chkProblem.addEventListener('change', () => { this.cfg.attachProblem = this.chkProblem.checked; this.app.saveSettings(); });
      this.problemLbl = h('label', { class: 'ai-chk', title: '把当前题目（题目信息与控制面板）一并发送给 AI' }, this.chkProblem, h('span', null, '附带当前题目'));
      this.chkBoard = h('input', { type: 'checkbox' });
      this.chkBoard.addEventListener('change', () => this.syncBoard(true));
      this.boardLbl = h('label', { class: 'ai-chk', title: '把当前画面（图形、手写的板书和批注）作为图片一起发给 AI，只有能看图的模型可用' }, this.chkBoard, h('span', null, '附带板书'));
      this.figRow = h('div', { class: 'ai-figs' });
      this.targets = null; // 正在问的图形：null 为自动（当前图形），否则为选定的图形 id
      this.app.on('draw', () => this.syncFigs());
      this.hint = h('span', { class: 'grow' });
      // 底部只占两行：输入框、一排按钮；不常动的（思考、附带）收在"思考 ▾"弹层里，往上弹出，不挤聊天记录
      this.more = h('div', { class: 'ai-more' }, h('div', { class: 'ai-more-r' }, this.swThink, this.effSel), this.problemLbl, this.boardLbl, this.hint);
      this.moreBtn = h('button', { class: 'btn ai-more-btn', title: '思考强度、附带题目、附带板书', onclick: () => this.more.classList.toggle('open') });
      document.addEventListener('pointerdown', (e) => { if (!this.more.contains(e.target) && !this.moreBtn.contains(e.target)) this.more.classList.remove('open'); }, true);
      for (const c of [this.chkProblem, this.chkBoard]) c.addEventListener('change', () => this.syncMore());
      this.effSel.addEventListener('change', () => this.syncMore());
      p.appendChild(h('div', { class: 'ai-input' }, h('div', { class: 'ai-composer' }, this.figRow, this.input,
        h('div', { class: 'ai-model' }, this.modelSel.el, this.moreBtn, this.more, this.sendBtn))));
      this.updateModel();
      this.syncMode();
      this.syncProblem();
      this.syncFigs();
      this.renderLog();
    }
    syncMode() {
      const chat = this.mode === 'chat';
      this.input.placeholder = chat ? '讨论这道题或当前图形……' : '描述辅助线、截面、控件……';
      this.input.title = (chat ? '例如：为什么 AC1 ⊥ 平面 A1BD？' : '例如：过 BD 作与底面 ABCD 成 60° 的平面') + '（Ctrl+Enter 发送）';
      this.hint.textContent = chat ? '对话模式：AI 能看到当前图形，但不会作图' : '会把当前图形（以及选中的对象）一并发送给 AI';
      this.btnCmd.style.display = chat ? 'none' : '';
      this.pane.classList.toggle('chat-mode', chat);
      this.tips.innerHTML = '';
      for (const t of TIPS[this.mode]) this.tips.appendChild(h('button', { onclick: () => { this.input.value = t; this.input.focus(); } }, t));
    }
    // ---------------------------------------------------------- 附带板书
    boardOn() { return !!(this.chkBoard && this.chkBoard.checked); }
    /** 该模型能不能看图（DeepSeek 只有 Flash 能看；MiniMax M4 都能看；其他接口不作限制） */
    canSee(m) { const f = SG.Keys.find(this.cfg, m); return !!f && f.see; }
    syncBoard(tell) {
      const cur = this.cfg.think ? this.cfg.modelThink : this.cfg.modelFast;
      const f = SG.Keys.pick(this.cfg, cur, this.boardOn());
      const bad = this.boardOn() && !!SG.Keys.find(this.cfg, cur) && !this.canSee(cur);
      this.modelSel.set(f ? f.ref : cur); // 只是临时换，取消勾选后换回原来的
      if (bad && tell) UI.toast('原来选的模型看不了图片，附带板书时先换成 ' + f.label);
      this.syncThink();
    }
    // ---------------------------------------------------------- 正在问哪个图形
    figIds() {
      const F = this.app.figs;
      if (!F.multi) return [];
      const t = (this.targets || []).filter((id) => this.app.S.fig(id));
      if (t.length) return t;
      const c = F.cur(), g = c && F.source(c.id); // 正在看截面图时，问的是它的原图
      return g ? [g.id] : [];
    }
    syncFigs() {
      const F = this.app.figs, S = this.app.S;
      if (this.targets && !this.targets.some((id) => S.fig(id))) this.targets = null;
      const on = this.figIds(), key = JSON.stringify([!!this.targets, on, S.objects.length, S.figs.map((f) => [f.id, !!f.pin])]);
      if (key === this._figKey) return;
      this._figKey = key;
      const row = this.figRow;
      row.innerHTML = '';
      row.append(h('span', { class: 'lb' }, '正在问：'));
      if (!S.objects.length) { row.append(h('span', { class: 'lb' }, '（画布是空的）')); return; }
      if (!F.multi || F.list.filter((f) => !f.flat).length < 2) { row.append(h('span', { class: 'one' }, (F.multi ? F.name((F.list.find((f) => !f.flat) || F.list[0]).id) : F.nameOf(S.objects)))); return; }
      const chip = (label, active, title, fn) => h('button', { class: active ? 'on' : '', title, onclick: fn }, label);
      row.append(chip('自动', !this.targets, '跟着你最近操作的图形走', () => { this.targets = null; this.flashFigs(this.figIds()); this.syncFigs(); }));
      F.list.forEach((f, i) => f.flat || row.append(chip((on.includes(f.id) ? '✓ ' : '') + '图' + (i + 1) + ' ' + F.name(f.id) + (f.pin ? ' 🔒' : ''), on.includes(f.id), '点一下选上 / 去掉，可以选多个', () => {
        const t = new Set(this.targets || []);
        if (t.has(f.id)) t.delete(f.id); else t.add(f.id);
        this.targets = t.size ? S.figs.filter((x) => t.has(x.id)).map((x) => x.id) : null;
        this.flashFigs(this.figIds());
        this.syncFigs();
      })));
      row.append(chip('全选', on.length === F.list.filter((f) => !f.flat).length, '同时问全部图形', () => { this.targets = F.list.filter((f) => !f.flat).map((f) => f.id); this.flashFigs(this.targets); this.syncFigs(); }));
    }
    /** 在画布上闪一下选中的图形 */
    flashFigs(ids) {
      const app = this.app, hl = (app.pickHL = ids.flatMap((id) => app.figs.objects(id)).filter((o) => o.type !== 'polygon').map((o) => o.id));
      app.render();
      clearTimeout(this._ff);
      this._ff = setTimeout(() => { if (app.pickHL === hl) { app.pickHL = []; app.render(); } }, 900);
    }
    syncProblem() {
      const has = !!(this.app.problem && this.app.problem.info);
      this.chkProblem.disabled = !has;
      this.problemLbl.classList.toggle('off', !has);
      this.syncMore();
      this.problemLbl.title = has ? '把当前题目（题目信息与控制面板）一并发送给 AI' : '当前没有题目（可在"新建 → 从题目新建"中创建）';
    }
    setMode(v) {
      this.cfg.mode = v;
      this.app.saveSettings();
      this.syncMode();
    }
    setThink(v) {
      this.cfg.think = v;
      this.app.saveSettings();
      this.updateModel();
    }
    /** 设置变化后刷新模型选择 */
    updateModel() {
      const cfg = this.cfg;
      if (this.chkBoard) this.syncBoard(); else { this.modelSel.set(cfg.think ? cfg.modelThink : cfg.modelFast); this.syncThink(); }
    }
    /** 所选模型始终思考（MiniMax M4）：不显示开关 */
    always() { const f = this.modelSel.info(); return !!(f && SG.ModelUI.caps(f.provider).always); }
    syncThink() {
      const cfg = this.cfg, f = this.modelSel.info(), on = cfg.think || this.always();
      for (const b of this.swThink.children) b.classList.toggle('on', b.dataset.v === (cfg.think ? '1' : '0'));
      this.swThink.style.display = this.always() ? 'none' : '';
      this.effSel.setProvider(f && f.provider, cfg.effort);
      this.effSel.disabled = !on;
      this.syncMore();
      this.effSel.title = on ? '思考强度：越高想得越久、越仔细，也更慢、更贵' : '开启思考后才能选择思考强度';
    }

    /** 弹层按钮上写明现在的状态，不点开也知道 */
    syncMore() {
      if (!this.moreBtn) return;
      const on = this.cfg.think || this.always(), o = this.effSel.selectedOptions[0];
      const t = [on ? '思考' + (o ? ' ' + o.textContent.replace('思考强度：', '').replace(/[（(].*/, '') : '') : '不思考'];
      if (this.chkProblem.checked && !this.chkProblem.disabled) t.push('题目');
      if (this.chkBoard.checked) t.push('板书');
      this.moreBtn.textContent = t.join(' · ') + ' ▾';
    }

    add(cls, ...kids) {
      const el = h('div', { class: 'msg ' + cls }, ...kids);
      this.log.appendChild(el);
      this.log.scrollTop = this.log.scrollHeight;
      return el;
    }
    sys(content) { return this.add('sys', content); }
    welcome() {
      if (!SG.Keys.has(this.cfg)) {
        this.sys(h('div', null, '使用 AI 助手前，请先在 ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); openSettings(this.app, 'ai'); } }, '设置'), ' 中填写 API Key（默认使用 DeepSeek 接口）。API Key 只保存在你自己的浏览器里。'));
      } else {
        this.sys('作图模式：描述你需要的辅助作图或控件，AI 会生成指令并自动画出来（Ctrl+Z 可撤销）。\n对话模式：和 AI 讨论题目，AI 能看到当前图形，但不会作图。');
      }
    }

    /** 重新显示当前对话 */
    renderLog() {
      this.log.innerHTML = '';
      const c = this.chat;
      if (c) delete c.unread;
      this.syncRuns();
      if (!c || !c.items.length) { this.welcome(); return; }
      for (const it of c.items) {
        if (it.k === 'user') this.add('user', it.text);
        else if (it.k === 'ai') { const body = h('div'); this.add('ai', body); this.renderAI(it, body); }
        else this.sys(it.text);
      }
      const r = this.runs.get(c.id); // 还没答完：接着显示
      if (r) { this.log.appendChild(r.el); r.live.flush(); this.log.scrollTop = this.log.scrollHeight; }
    }
    /** 发送按钮、“记录”上的小点 */
    syncRuns() {
      this.sendBtn.textContent = this.busy ? '停止' : '发送';
      const other = [...this.runs.keys()].some((id) => id !== this.curId), un = this.chats.some((c) => c.unread && c.id !== this.curId);
      this.btnList.classList.toggle('run', other && !un); this.btnList.classList.toggle('unread', un);
      this.btnList.title = un ? '对话记录：有回答好了的' : other ? '对话记录：还有对话正在回答' : '对话记录';
      if (this.showList) this.renderList();
    }
    stopChat(id) { const r = this.runs.get(id); if (r) r.ctrl.abort(); }
    /** AI 回复的显示（实时与重新打开记录时共用）；fix 为"让 AI 修正"的回调（仅实时） */
    renderAI(it, body, fix) {
      body.innerHTML = '';
      if (it.think) body.appendChild(h('details', null, h('summary', null, '思考过程'), h('div', { class: 'think' }, it.think)));
      if (it.mode === 'chat') { body.appendChild(SG.MD.el(it.text || '', 'chat-text')); return; }
      if (it.parseErr) {
        body.appendChild(h('div', { class: 'res-err' }, '无法解析 AI 的回复：' + it.parseErr));
        body.appendChild(h('details', null, h('summary', null, '原始回复'), h('pre', null, it.raw || '')));
        if (fix) body.appendChild(h('div', { class: 'btnrow' }, h('button', { onclick: () => fix('你上一次的回复不是合法的 JSON（' + it.parseErr + '），请严格按照要求的 JSON 格式重新输出。') }, '让 AI 重新输出')));
        return;
      }
      if (it.text) body.appendChild(SG.MD.el(it.text));
      if (it.thought) body.appendChild(h('details', null, h('summary', null, '作图思路'), SG.MD.el(it.thought)));
      const cmds = it.cmds || [];
      if (cmds.length) body.appendChild(h('details', null, h('summary', null, '作图指令（' + cmds.length + ' 条）'), h('pre', null, JSON.stringify(cmds, null, 1))));
      if (it.ctls && it.ctls.length) body.appendChild(h('details', null, h('summary', null, '控件（' + it.ctls.length + ' 个）'), h('pre', null, JSON.stringify(it.ctls, null, 1))));
      if (it.wait) body.appendChild(h('div', null, h('div', { class: 'note' }, '回答的时候画布已经换成了别的图，所以没有自动画。'), h('div', { class: 'btnrow' }, h('button', { class: 'primary', onclick: () => { const n = this.handleReply(it.wait, it.think); delete it.wait; Object.assign(it, n); this.saveChats(); this.renderLog(); } }, '画到现在的画布上'))));
      if (it.ok) body.appendChild(h('div', { class: 'res-ok' }, it.ok));
      if (it.ctlOk) {
        body.appendChild(h('div', { class: 'res-ok' }, it.ctlOk, ' ',
          h('a', { href: '#', onclick: (e) => { e.preventDefault(); this.app.emit('openTab', 'controls'); } }, '查看')));
      }
      if (it.err) {
        body.appendChild(h('div', { class: 'res-err' }, '✗ ' + it.err + '（已全部回滚）'));
        if (fix) body.appendChild(h('div', { class: 'btnrow' }, h('button', { class: 'primary', onclick: () => fix('你给出的指令执行出错：' + it.err + '\n请修正后重新给出完整的指令列表（当前图形见上方，之前的指令都没有执行）。') }, '把错误发给 AI 修正')));
      }
    }

    // ---------------------------------------------------------- 对话记录
    newChat() {
      const c = this.chat;
      if (c && !c.items.length) this.chats = this.chats.filter((x) => x !== c);
      this.curId = null;
      this.saveChats();
      this.closeList();
      this.renderLog();
      this.input.focus();
    }
    openChat(id) {
      this.curId = id;
      this.saveChats();
      this.closeList();
      this.renderLog();
    }
    deleteChat(id) {
      this.stopChat(id);
      this.chats = this.chats.filter((c) => c.id !== id);
      if (this.curId === id) { this.curId = null; this.renderLog(); }
      this.saveChats();
      this.renderList();
    }
    async clearChats() {
      const ok = await UI.modal('清空对话记录', h('div', null, '确定删除全部 ' + this.chats.length + ' 条对话记录吗？此操作不能撤销。'), [{ label: '取消', value: false }, { label: '全部删除', primary: true, value: true }]);
      if (!ok) return;
      for (const id of this.runs.keys()) this.stopChat(id);
      this.chats = [];
      this.curId = null;
      this.saveChats();
      this.renderList();
      this.renderLog();
    }
    toggleList() { if (this.showList) this.closeList(); else this.openList(); }
    openList() {
      this.showList = true;
      this.btnList.classList.add('on');
      this.log.style.display = 'none';
      this.list.style.display = '';
      this.renderList();
    }
    closeList() {
      this.showList = false;
      this.btnList.classList.remove('on');
      this.log.style.display = '';
      this.list.style.display = 'none';
    }
    renderList() {
      const L = this.list;
      L.innerHTML = '';
      const list = this.chats.filter((c) => c.items.length).sort((a, b) => b.time - a.time);
      L.appendChild(h('div', { class: 'ai-list-head' }, h('b', null, '对话记录（' + list.length + '）'), h('span', { style: { flex: 1 } }),
        list.length ? h('button', { class: 'btn danger', onclick: () => this.clearChats() }, '清空全部') : null,
        h('button', { class: 'btn', onclick: () => this.closeList() }, '返回')));
      if (!list.length) { L.appendChild(h('div', { class: 'empty' }, '还没有对话记录')); return; }
      const fmt = (t) => { const d = new Date(t), p = (n) => String(n).padStart(2, '0'); return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
      for (const c of list) {
        const n = c.items.filter((x) => x.k === 'user').length;
        L.appendChild(h('div', { class: 'ai-chat' + (c.id === this.curId ? ' cur' : ''), onclick: () => this.openChat(c.id) },
          h('div', { class: 'ai-chat-t' }, c.title || '（无标题）'),
          h('div', { class: 'ai-chat-m' }, fmt(c.time) + ' · ' + n + ' 条提问', this.runs.has(c.id) ? h('span', { class: 'ai-run' }, '正在回答…') : c.unread ? h('span', { class: 'ai-new' }, '回答好了') : null),
          h('button', { class: 'ai-chat-x', title: '删除这条记录', onclick: (e) => { e.stopPropagation(); this.deleteChat(c.id); } }, '✕')));
      }
    }

    // ---------------------------------------------------------- 发送
    async send(text, fixOf, chat) { // chat：在哪个对话里发（自动重画时用），默认当前对话
      if (!chat && this.busy) { this.busy.abort(); return; } // 按钮此时是“停止”，输入框空着也要能停
      text = (text || this.input.value).trim();
      if (!text) return;
      const cfg = this.cfg, app = this.app;
      if (!SG.Keys.has(cfg)) { this.welcome(); openSettings(app, 'ai'); return; }
      const board = this.boardOn(), figs = this.figIds();
      const model = this.modelSel.get() || (cfg.think ? cfg.modelThink : cfg.modelFast);
      if (!model) { UI.toast('请先选择模型', 'err'); return; }
      if (board && !this.canSee(model)) { UI.toast('这个模型看不了图片，请换一个能看图的，或取消“附带板书”', 'err'); return; }
      if (this.showList && !chat) this.closeList();
      const mode = chat ? 'draw' : this.mode;
      const c = chat || this.ensureChat(), here = () => this.curId === c.id;
      if (!c.items.length) this.log.innerHTML = '';
      if (!fixOf) {
        this.input.value = '';
        this.add('user', text);
        c.items.push({ k: 'user', text });
        if (!c.title) c.title = text.replace(/\s+/g, ' ').slice(0, 30);
      }
      const request = fixOf ? text + '\n原始要求：' + fixOf : text;
      const withProblem = this.chkProblem.checked && !!(app.problem && app.problem.info);
      const userMsg = SG.AIPrompt.buildUserMessage(app, request, { problem: withProblem, chat: mode === 'chat', figs, board });
      const content = board ? [{ type: 'text', text: userMsg }, { type: 'image_url', image_url: { url: app.ink.ai.viewImage() } }] : userMsg;
      const keep = Math.max(0, (cfg.history || 6) * 2);
      const system = mode === 'chat' ? SG.AIPrompt.CHAT_PROMPT : SG.AIPrompt.SYSTEM_PROMPT + SG.AIPrompt.CONTROLS_PROMPT;
      const messages = [{ role: 'system', content: system }].concat(c.hist.slice(-keep), [{ role: 'user', content }]);
      const think = h('div', { class: 'think' });
      const det = h('details', { open: true }, h('summary', null, '思考过程'), think);
      const body = h('div', null, '…');
      const el = h('div', { class: 'msg ai' }, det, body);
      if (here()) { this.log.appendChild(el); this.log.scrollTop = this.log.scrollHeight; }
      det.style.display = 'none';
      const live = UI.stream(think);
      det.addEventListener('toggle', () => live.flush());
      const ctrl = new AbortController();
      const run = { ctrl, el, live }, doc = app.docNo;
      this.runs.set(c.id, run);
      this.saveChats();
      this.syncRuns();
      const over = () => { if (this.runs.get(c.id) === run) this.runs.delete(c.id); this.syncRuns(); };
      const t0 = Date.now();
      let res, mdLatest = '', mdTimer = null, mdGap = 300, said = 0;
      const bottom = () => this.log.scrollTop + this.log.clientHeight >= this.log.scrollHeight - 60; // 用户往上翻看时不拉回去
      try {
        res = await SG.Keys.chat(app, model, {
          think: cfg.think || this.always(), effort: cfg.effort, messages, signal: ctrl.signal,
          onDelta: ({ content, reasoning }) => {
            // 字来得很快：都攒着，隔一会儿显示一次，不拖慢画布
            if (reasoning) { if (det.style.display) det.style.display = ''; live.set(reasoning); }
            if (mode === 'chat' && content) {
              // 边生成边显示：限制刷新频率，每次把已收到的全部内容重新渲染
              mdLatest = content;
              if (!mdTimer) mdTimer = setTimeout(() => { mdTimer = null; const t1 = performance.now(), stick = bottom(); body.className = 'md chat-text'; body.innerHTML = SG.MD.render(mdLatest); if (stick) this.log.scrollTop = 1e7; mdGap = Math.max(300, (performance.now() - t1) * 12); }, mdGap); // 回答越长隔得越久
            } else if (Date.now() - said > 400) {
              said = Date.now();
              const stick = bottom();
              body.textContent = content ? '正在生成作图指令…（' + content.length + ' 字）' : '思考中…（' + Math.round((said - t0) / 1000) + ' 秒）';
              if (stick) this.log.scrollTop = 1e7;
            }
          },
        });
      } catch (e) {
        clearTimeout(mdTimer); mdTimer = 1; // 阻止之后的渲染
        over();
        body.className = '';
        if (e.name === 'AbortError') { body.textContent = '已停止。'; return; }
        if (!here()) { c.items.push({ k: 'sys', text: '请求失败：' + e.message }); c.unread = true; this.saveChats(); this.syncRuns(); UI.toast('“' + (c.title || '对话') + '”请求失败', 'err'); return; }
        body.innerHTML = '';
        body.appendChild(h('span', { class: 'res-err' }, '请求失败：' + e.message));
        return;
      }
      clearTimeout(mdTimer); mdTimer = 1;
      over();
      body.className = '';
      if (!this.chats.includes(c)) return; // 这个对话已经删掉了
      det.remove();
      const ctx = withProblem ? '（当时的题目与图形已省略）\n' : '（当时的图形已省略）\n';
      c.hist.push({ role: 'user', content: ctx + request }, { role: 'assistant', content: res.content });
      c.time = Date.now();
      const it = mode === 'chat'
        ? { k: 'ai', mode: 'chat', text: res.content, think: res.reasoning || '' }
        : doc !== app.docNo ? this.holdReply(res.content, res.reasoning) // 画布已经换成别的图了：先不画
        : this.handleReply(res.content, res.reasoning, figs[0], fixOf ? null : text + (withProblem && !app.S.objects.length ? '\n' + SG.Problem.infoText(app.problem.info) : ''));
      c.items.push(it);
      if (!here() && !it.auto) { c.unread = true; UI.toast('“' + (c.title || '对话') + '”' + (it.wait ? '回答好了，画布已经换了，没有自动画' : it.ok ? '回答好了，已经画到图上' : '回答好了'), 'ok', 4000); }
      this.saveChats();
      this.syncRuns();
      const base = fixOf || text;
      this.renderAI(it, body, (msg) => this.send(msg, base));
      if (it.auto) { // 画法不合要求：自动让它重画一次
        body.appendChild(h('div', { class: 'note' }, '画法不合要求，正在自动让 AI 重画…'));
        this.send('你给出的图不合要求：' + it.err + '\n画布仍然是空的，请重新给出完整的指令。', base, c);
      }
      if (here()) this.log.scrollTop = this.log.scrollHeight;
    }
    /** 回答到了，但画布已经换成别的图：只记下来，由用户决定画不画 */
    holdReply(content, reasoning) {
      const it = { k: 'ai', mode: 'draw', think: reasoning || '' };
      try { const d = SG.AIPrompt.parseReply(content); it.text = d.message || ''; it.thought = d.thought || ''; it.cmds = d.commands || []; it.ctls = d.controls || []; if (it.cmds.length || it.ctls.length) it.wait = content; } catch (e) { it.parseErr = e.message; it.raw = content; }
      return it;
    }

    /** 作图模式：解析并执行 AI 的回复，返回要保存的记录 */
    handleReply(content, reasoning, fig, ask) { // ask：第一次回答时的要求原文，用来检查新画的题
      const app = this.app;
      const it = { k: 'ai', mode: 'draw', think: reasoning || '' };
      let data;
      try { data = SG.AIPrompt.parseReply(content); }
      catch (e) { it.parseErr = e.message; it.raw = content; return it; }
      it.text = data.message || '';
      it.thought = data.thought || '';
      let made = [];
      const cmds = (it.cmds = Array.isArray(data.commands) ? data.commands : []);
      const ctls = (it.ctls = Array.isArray(data.controls) ? data.controls : []);
      const empty = !app.S.objects.some((o) => o.type !== 'param');
      if (cmds.length) {
        try {
          const r = SG.AIPrompt.execute(app, cmds, fig);
          made = r.created;
          const bad = ask != null && empty ? SG.AIPrompt.fakeSolid(app) || SG.Problem.motionByControls(app, ask, ctls) || SG.Params.verify(app, data.checks, ask) : '';
          if (bad) { app.undo(true); app.redoStack = []; it.err = bad; it.auto = true; return it; }
          it.ok = '✓ 已执行 ' + cmds.length + ' 条指令，新建 ' + r.created.length + ' 个对象。（Ctrl+Z 可撤销）';
          const sel = r.created.filter((id) => { const o = app.S.map.get(id); return o && (o.type === 'point' || o.type === 'plane' || o.type === 'sphere'); });
          if (sel.length) app.select(sel);
        } catch (e) { it.err = e.message; return it; }
      }
      for (const o of SG.Params.loose(app.S, ctls.concat(app.controls), fig)) if (made.includes(o.id)) ctls.push({ type: 'slider', label: o.def.label || o.name, target: o.name, key: 'val', min: o.def.min, max: o.def.max, pin: true }); // 新加的参数自动配上滑动条
      if (ctls.length) {
        const r = SG.Controls.addAI(app, ctls, fig);
        if (r) it.ctlOk = '✓ 已添加 ' + r.n + ' 个控件到"控制"分区' + (r.pins ? '，其中 ' + r.pins + ' 个已显示在画布左上角' : '') + '。';
      }
      return it;
    }

    manual() {
      const ta = h('textarea', { rows: 12, style: { width: '100%', fontFamily: 'monospace', fontSize: '12px' }, placeholder: '[{"op":"midpoint","name":"M","a":"A","b":"B"}, {"op":"segment","a":"M","b":"C"}]' });
      const copy = h('button', { class: 'btn', onclick: () => { navigator.clipboard.writeText('【当前图形】\n```json\n' + JSON.stringify(SG.AIPrompt.describeScene(this.app)) + '\n```').then(() => UI.toast('已复制当前图形，可粘贴给 AI', 'ok'), () => UI.toast('复制失败', 'err')); } }, '复制当前图形');
      const body = h('div', null, h('div', { class: 'note' }, '可以粘贴 AI 输出的 JSON（整个对象或 commands 数组）。指令格式见“?”中下载的说明文件。'), h('div', { class: 'btnrow' }, copy), ta);
      UI.modal('执行作图指令', body, [{ label: '取消', value: null }, {
        label: '执行', primary: true, onClick: () => {
          try {
            const raw = ta.value.trim();
            let d = raw.startsWith('[') ? JSON.parse(raw) : SG.AIPrompt.parseReply(raw);
            const ctls = Array.isArray(d) ? [] : d.controls || [];
            if (!Array.isArray(d)) d = d.commands || (d.op ? [d] : []);
            if (d.length) SG.AIPrompt.execute(this.app, d);
            const list = SG.Controls.normalizeAI(ctls);
            if (list.length) {
              const pins = list.filter((x) => x.pin).map((x) => x.id);
              for (const x of list) delete x.pin;
              this.app.setControls(this.app.controls.concat(list));
              for (const id of pins) this.app.hudToggle('ctl', id, true);
            }
            UI.toast('已执行 ' + d.length + ' 条指令' + (list.length ? '，添加 ' + list.length + ' 个控件' : ''), 'ok');
            return true;
          } catch (e) { UI.toast(e.message, 'err', 6000); return false; }
        },
      }]);
    }
  }

  // ------------------------------------------------------------ 设置
  const NOTES = {
    deepseek: 'Flash 快且便宜，能看图；Pro 更强、更贵，看不了图。',
    minimax: 'M4 能看图，始终思考、不能关闭，思考强度分五档。M4 极速版更快，价格是普通版的 2 倍，只对按量付费的 Key 开放。国内站和国际站的 Key 不通用，要和站点一致。',
    deepseekqw: '要用千问AI平台北京地域的 Key，并先在它的模型市场里开通这两个模型。和 DeepSeek 官网是同一版模型，价格也相同，只有 Pro 的缓存命中价比官网贵。已经添加过千问的 MiniMax 时，Key 可以留空，会用同一个。',
    minimaxqw: '要用千问AI平台北京地域的 Key，并先在它的模型市场里开通 MiniMax-M4。M4 能看图，始终思考、不能关闭；没有极速版。',
    openai: '要用的模型名写在上面，用逗号隔开。',
    custom: '任何 OpenAI 兼容的接口都可以，要用的模型名写在上面，用逗号隔开。',
  };
  /** 设置里的"密钥"一栏：可以添加多个，添加、修改、删除立即生效 */
  function keysBox(app) {
    const ai = app.settings.ai, K = SG.Keys, el = h('div', { class: 'keys' });
    let edit = null, form = null; // edit：正在填写的密钥（新的没有 id）
    const changed = () => { app.saveSettings(); app.emit('settings'); };
    const save = () => {
      const v = form && form.read();
      if (v && !v.apiKey && !(edit && edit.id) && form.touched()) { const s = K.sibling(ai, v.provider); if (s) v.apiKey = s.apiKey; }
      if (!v || (!v.apiKey && !(edit && edit.id) && v.provider !== 'custom')) return null;
      if (!v.apiKey && edit.id) v.apiKey = edit.apiKey; // 留空：不改
      if (!v.baseUrl) return UI.toast('请填写接口地址', 'err'), false;
      if (!SG.ModelUI.caps(v.provider).list && !v.models.length) return UI.toast('请填写要用的模型名', 'err'), false;
      if (edit.id) Object.assign(ai.keys.find((k) => k.id === edit.id), v); else K.add(ai, v);
      const nm = SG.PROVIDERS[v.provider].label, isNew = !edit.id;
      edit = null; form = null;
      changed(); render();
      UI.toast(isNew ? '已添加 ' + nm + '，所有选模型的地方都能选它了' : '密钥已修改', 'ok');
      return true;
    };
    const open = (k) => {
      edit = k || { provider: 'deepseek', name: '', apiKey: '', models: [] };
      const f = (l, ...x) => h('div', { class: 'field' }, h('label', null, l), ...x);
      const prov = h('select', null, Object.entries(SG.PROVIDERS).map(([v, p]) => h('option', { value: v, selected: v === edit.provider }, p.label)));
      const base = h('input', { type: 'text', value: edit.baseUrl || SG.PROVIDERS[edit.provider].baseUrl });
      const site = h('select', { onchange: () => { if (site.value) base.value = site.value; } }), siteRow = f('站点', site);
      const key = h('input', { type: 'password', class: 'k-key', placeholder: edit.id ? '不改就留空' : 'sk-...', autocomplete: 'off' });
      const name = h('input', { type: 'text', value: edit.name || '', placeholder: '选填，如"学校的"' });
      const models = h('input', { type: 'text', value: (edit.models || []).join(', '), placeholder: '如 gpt-5, gpt-4.1' }), modelRow = f('模型名', models);
      const note = h('div', { class: 'note' }), res = h('span', { class: 'note' });
      const sync = () => {
        const p = SG.PROVIDERS[prov.value], c = SG.ModelUI.caps(prov.value);
        site.innerHTML = '';
        for (const [v, l] of p.sites || []) site.appendChild(h('option', { value: v }, l));
        site.value = base.value;
        siteRow.style.display = p.sites ? '' : 'none';
        modelRow.style.display = c.list ? 'none' : '';
        key.placeholder = edit.id ? '不改就留空' : K.sibling(ai, prov.value) ? '留空：用已添加的千问 Key' : 'sk-...';
        note.textContent = (c.list ? '添加后可以选：' + c.list.map(([, l]) => l).join('、') + '。' : '') + (NOTES[prov.value] || '');
      };
      prov.addEventListener('change', () => { const p = SG.PROVIDERS[prov.value]; base.value = p.baseUrl; models.value = [...new Set([p.modelThink, p.modelFast])].filter(Boolean).join(', '); res.textContent = ''; sync(); });
      base.addEventListener('input', () => { site.value = base.value; });
      let picked = false; prov.addEventListener('change', () => { picked = true; });
      form = { touched: () => picked, read: () => ({ provider: prov.value, baseUrl: base.value.trim(), apiKey: key.value.trim(), name: name.value.trim(), models: SG.ModelUI.caps(prov.value).list ? edit.provider === prov.value ? edit.models || [] : [] : models.value.split(/[,，]/).map((x) => x.trim()).filter(Boolean) }) };
      const test = h('button', { class: 'btn', onclick: async () => {
        const v = form.read(), c = SG.ModelUI.caps(v.provider);
        res.textContent = '测试中…';
        try {
          const r = await SG.AIClient.chat({ baseUrl: v.baseUrl, apiKey: v.apiKey || edit.apiKey || (K.sibling(ai, v.provider) || {}).apiKey || '', model: c.list ? c.list[0][0] : v.models[0], provider: v.provider, think: false, effort: 'low', messages: [{ role: 'user', content: '只回复两个字：成功' }] });
          res.textContent = '✓ 连接成功：' + r.content.slice(0, 20);
        } catch (e) { res.textContent = '✗ ' + e.message; }
      } }, '测试连接');
      sync();
      form.el = h('div', { class: 'key-form' }, f('接口', prov), siteRow, f('接口地址', base),
        f('API Key', key, h('button', { class: 'btn eye off', title: '显示 / 隐藏', onclick: (e) => { key.type = key.type === 'password' ? 'text' : 'password'; e.currentTarget.classList.toggle('off', key.type === 'password'); } }, '👁')), modelRow, f('备注名', name), note,
        h('div', { class: 'btnrow' }, h('button', { class: 'btn primary', onclick: () => { if (save() === null) UI.toast('请填写 API Key', 'err'); } }, edit.id ? '保存修改' : '添加'), test,
          K.has(ai) ? h('button', { class: 'btn', onclick: () => { edit = null; form = null; render(); } }, '取消') : null, res));
      form.key = key;
      render();
    };
    const render = () => {
      el.innerHTML = '';
      const ks = K.list(ai);
      for (const k of ks) {
        if (edit && edit.id === k.id) { el.appendChild(form.el); continue; }
        const del = h('button', { class: 'btn danger', onclick: () => {
          if (del.textContent === '删除') { del.textContent = '确认删除'; setTimeout(() => { del.textContent = '删除'; }, 3000); return; }
          ai.keys = ai.keys.filter((x) => x !== k); changed(); if (!K.has(ai) && !form) open(); else render();
        } }, '删除');
        el.appendChild(h('div', { class: 'key-item' }, h('b', null, SG.PROVIDERS[k.provider] ? SG.PROVIDERS[k.provider].label : k.provider),
          h('span', { class: 'note' }, k.act ? '激活密码，有效期至 ' + new Date(k.keyExpire).toLocaleDateString() : (k.name ? k.name + ' · ' : '') + '…' + String(k.apiKey).slice(-4)),
          k.act ? null : h('button', { class: 'btn', onclick: () => open(k) }, '修改'), del));
      }
      if (form && !edit.id) el.appendChild(form.el);
      else if (!form) el.appendChild(h('button', { class: 'btn key-add', onclick: () => open() }, '＋ 添加密钥'));
    };
    if (K.has(ai)) render(); else open();
    return { el, render: () => { if (form && !edit.id && !form.read().apiKey) { edit = null; form = null; } render(); }, save, focus: () => form && form.key.focus() };
  }
  function openSettings(app, focus) {
    const s = app.settings;
    const ai = s.ai, K = SG.Keys;
    const v = app.view;
    const keys = keysBox(app);
    const mThinkSel = SG.ModelUI.select(app, ai.modelThink), mFastSel = SG.ModelUI.select(app, ai.modelFast);
    const hist = h('input', { type: 'number', value: ai.history, min: 0, max: 20 });
    const effort = SG.ModelUI.effortSelect('minimax', ai.effort, null, ''); // 五档；模型没有的档位会自动换成最接近的
    const effRow = h('div', { class: 'field' }, h('label', null, '思考强度'), effort);
    // ---- 激活密码：输入正确的密码即可解出内置的 API Key（7 天有效）
    const actPw = h('input', { type: 'password', placeholder: '激活密码', autocomplete: 'off' });
    const actRes = h('span', { class: 'note' });
    const fmtDay = (t) => new Date(t).toLocaleDateString();
    const showAct = () => { const k = K.list(ai).find((x) => x.act); actRes.textContent = k ? '✓ 已激活，有效期至 ' + fmtDay(k.keyExpire) : ''; };
    showAct();
    const doAct = async () => {
      if (!actPw.value) { actRes.textContent = '请输入激活密码'; return; }
      actRes.textContent = '验证中…';
      try { await SG.Vault.activate(app, actPw.value); actPw.value = ''; app.emit('settings'); keys.render(); showAct(); }
      catch (e) { actRes.textContent = '✗ ' + e.message; }
    };
    actPw.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); doAct(); } });
    const actRow = h('div', { class: 'field' }, h('label', null, '激活密码'), actPw,
      h('button', { class: 'btn', onclick: doAct }, '激活'),
      h('button', { class: 'btn', title: '清除激活得到的 Key', onclick: () => { SG.Vault.clear(app); app.emit('settings'); keys.render(); actRes.textContent = '已清除'; } }, '清除'));
    // ---- 高级调试：连续点击 7 次才展开（激活密码、生成激活码）
    const gKey = h('input', { type: 'password', placeholder: 'API Key（sk-…）' });
    const gPw = h('input', { type: 'password', placeholder: '激活密码（建议 12 位以上）' });
    const gPw2 = h('input', { type: 'password', placeholder: '再输入一次密码' });
    const gOut = h('textarea', { rows: 3, readonly: true, style: { width: '100%', fontFamily: 'monospace', fontSize: '12px' } });
    const gMsg = h('span', { class: 'note' });
    const gen = async () => {
      if (!gKey.value.trim() || !gPw.value) { gMsg.textContent = '请填写 Key 和密码'; return; }
      if (gPw.value !== gPw2.value) { gMsg.textContent = '两次密码不一致'; return; }
      gMsg.textContent = '生成中…';
      const code = await SG.Vault.encrypt(gKey.value.trim(), gPw.value);
      await SG.Vault.decrypt(code, gPw.value); // 自检
      gOut.value = code;
      gMsg.textContent = '✓ 已生成。把这串激活码发给开发者放进网站；Key 本身不要发。';
    };
    const advBody = h('div', { class: 'adv-body', style: { display: 'none' } },
      actRow, h('div', { style: { margin: '0 0 10px 96px' } }, actRes),
      h('div', { class: 'note' }, '生成激活码：在本机用密码加密 API Key，Key 不会发送到任何地方。'),
      h('div', { class: 'field' }, h('label', null, 'API Key'), gKey),
      h('div', { class: 'field' }, h('label', null, '密码'), gPw),
      h('div', { class: 'field' }, h('label', null, '确认密码'), gPw2),
      h('div', { class: 'btnrow' }, h('button', { class: 'btn primary', onclick: gen }, '生成激活码'),
        h('button', { class: 'btn', onclick: () => { if (gOut.value) navigator.clipboard.writeText(gOut.value).then(() => { gMsg.textContent = '✓ 已复制'; }); } }, '复制'), gMsg),
      gOut);
    let taps = 0, tapT = 0;
    const advHead = h('div', { class: 'adv-head', onclick: () => {
      const now = Date.now();
      taps = now - tapT < 1500 ? taps + 1 : 1;
      tapT = now;
      if (taps >= 7) advBody.style.display = '';
    } }, '▸ 高级调试');
    const fsz = h('input', { type: 'number', value: v.fontSize, min: 10, max: 30 });
    const lsc = h('input', { type: 'number', value: v.lineScale, min: 0.5, max: 3, step: 0.1 });
    const hid = h('select', null, [['dashed', '画成虚线（教材画法）'], ['hide', '不画'], ['solid', '画成实线']].map(([k, l]) => h('option', { value: k, selected: v.hiddenMode === k }, l)));
    const snap = h('input', { type: 'checkbox', checked: v.snapGrid });
    const snapStep = h('input', { type: 'number', value: v.snapStep, min: 0.05, step: 0.05 });
    const gridStep = h('input', { type: 'number', value: v.gridStep, min: 0.1, step: 0.1 });
    const labelNew = h('input', { type: 'checkbox', checked: v.labelNew });
    const dots = h('input', { type: 'checkbox', checked: v.showDots !== false });
    const f = (label, ...kids) => h('div', { class: 'field' }, h('label', null, label), ...kids);
    const body = h('div', null,
      h('h4', { style: { margin: '6px 0' } }, 'AI 辅助作图'),
      h('div', { class: 'note' }, '密钥可以添加多个，添加后它的模型会出现在所有能选模型的地方。密钥只保存在本机浏览器中，直接发送到对应的接口。'),
      keys.el,
      f('开启思考时用', mThinkSel.el), f('关闭思考时用', mFastSel.el), effRow, f('记忆轮数', hist),
      advHead, advBody,
      h('h4', { style: { margin: '14px 0 6px' } }, '显示与绘图'),
      h('details', { class: 'tp-det' }, h('summary', null, '工具用完一次后自动退出（可以逐个或批量设置）'), SG.ToolPrefs.body(app)),
      f('标签字号', fsz), f('线宽倍数', lsc), f('被遮挡的线', hid),
      f('吸附网格', snap, h('span', { class: 'note' }, '步长'), snapStep),
      f('网格间距', gridStep), f('新建点显示标签', labelNew), f('显示顶点圆点', dots));
    UI.modal('设置', body, [{ label: '取消', value: null }, {
      label: '保存', primary: true, onClick: () => {
        if (keys.save() === false) return false; // 填了一半的密钥一起存上
        Object.assign(ai, { modelThink: mThinkSel.get(), modelFast: mFastSel.get(), effort: effort.value, history: +hist.value || 0 });
        Object.assign(v, { fontSize: +fsz.value || 17, lineScale: +lsc.value || 1, hiddenMode: hid.value, snapGrid: snap.checked, snapStep: +snapStep.value || 0.5, gridStep: +gridStep.value || 1, labelNew: labelNew.checked, showDots: dots.checked });
        app.saveSettings();
        app.render();
        app.emit('settings');
        UI.toast('设置已保存', 'ok');
        return true;
      },
    }]);
    if (focus === 'ai') setTimeout(() => keys.focus(), 60);
  }

  SG.AIPanel = AIPanel;
  SG.openSettings = openSettings;
})(globalThis.SG = globalThis.SG || {});
