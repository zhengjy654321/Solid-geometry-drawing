/*
 * 存档（历史记录）：题目和平时画的图都能存，保存在本机浏览器里。
 * 和顶栏的"保存"不同：那个是下载 .json 文件。
 * 每条：{ id, time, title, data, thumb, kind: 'save' 自己存的 | 'auto' 从题目新建时自动存的 }
 */
(function (SG) {
  'use strict';
  const { UI } = SG;
  const { h } = UI;
  const KEY = 'sg.problemHistory', AUTO_MAX = 15;
  const list = () => UI.LS.get(KEY, []).filter((x) => x && x.data);
  /** 写入；存不下时只清最旧的自动记录，自己存的不动。返回是否成功 */
  function put(l) {
    let n = 0;
    l = l.filter((x) => x.kind === 'save' || ++n <= AUTO_MAX);
    for (;;) {
      try { localStorage.setItem(UI.LS.key(KEY), JSON.stringify(l)); return true; } catch (e) { /* 满了 */ }
      let i = l.length - 1;
      while (i > 0 && l[i].kind === 'save') i--;
      if (i <= 0) return false;
      l = l.filter((_, k) => k !== i);
    }
  }
  /** 小图 */
  function thumb(app) {
    try {
      const s = SG.Export.shot(app, { range: 'all', ink: true }), k = Math.min(1.5, 220 / s.box.w, 150 / s.box.h);
      return SG.Export.paint(s, k, '#ffffff').toDataURL('image/png');
    } catch (e) { return ''; }
  }
  const empty = (app) => !app.S.objects.length && !app.ink.strokes.length;
  const hash = (s) => { let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; } return (a >>> 0).toString(36) + (b >>> 0).toString(36) + s.length; };
  /** 用来判断存档之后有没有再改过（转个视角不算） */
  const mark = (app) => { const d = app.fileData(), s = JSON.parse(JSON.stringify(d.scene)); delete s.figCur; for (const f of s.figs || []) { delete f.view; delete f.T; delete f.c; } return hash(JSON.stringify([s, d.controls, d.ink && d.ink.strokes, d.problem && d.problem.info])); };
  const setArc = (app, v) => { app._arc = v; UI.LS.set('sg.arc', v); }; // 刷新网页后也记得现在这张是哪条记录
  const clean = (app) => empty(app) || (app._arc && app._arc.mark === mark(app));
  function nextName() {
    const n = list().map((x) => /^图形 (\d+)$/.exec(x.title)).filter(Boolean).map((m) => +m[1]);
    return '图形 ' + (Math.max(0, ...n) + 1);
  }
  const defName = (app) => (app._arc && list().find((x) => x.id === app._arc.id) || {}).title || app.fileName || (app.problem && app.problem.info && app.problem.info.title) || nextName();
  /** 存一份；id 有值时更新那一条 */
  function save(app, title, kind, id) {
    const l = list(), old = id && l.find((x) => x.id === id);
    const it = { id: old ? old.id : 'ph' + Date.now().toString(36) + Math.floor(Math.random() * 1e3).toString(36), time: Date.now(), title: title || nextName(), data: app.fileData(), thumb: thumb(app), kind: kind === 'auto' ? 'auto' : 'save' };
    if (!put([it].concat(l.filter((x) => x !== old)))) return null;
    setArc(app, { id: it.id, mark: mark(app) });
    return it;
  }
  const full = () => UI.toast('浏览器的存储空间满了。请在“历史记录”里删掉一些，或用“保存”下载成文件', 'err', 7000);

  /** 点"存档" */
  async function ask(app) {
    if (empty(app)) { UI.toast('画布还是空的，没有东西可以存'); return false; }
    const old = app._arc && list().find((x) => x.id === app._arc.id);
    const inp = h('input', { type: 'text', value: defName(app), placeholder: nextName() });
    const go = (id) => () => { const it = save(app, inp.value.trim(), 'save', id); if (!it) { full(); return false; } UI.toast('已存档：' + it.title, 'ok'); return true; };
    const body = h('div', null, h('div', { class: 'field' }, h('label', { style: { width: '60px' } }, '名称'), inp), h('div', { class: 'note' }, '存在这台电脑的浏览器里，以后在“新建 → 历史记录”里打开。要发给别人或换电脑，请用“保存”下载文件。'));
    return !!(await UI.modal('存档', body, [{ label: '取消', value: null }].concat(old ? [{ label: '另存一份', onClick: go(null) }, { label: '更新原来的', primary: true, onClick: go(old.id) }] : [{ label: '存档', primary: true, onClick: go(null) }])));
  }
  /** 要换掉现在的图之前：没存过就问一句。返回 true 表示可以继续 */
  async function guard(app) {
    if (clean(app)) return true;
    const old = app._arc && list().find((x) => x.id === app._arc.id);
    const inp = h('input', { type: 'text', value: defName(app), placeholder: nextName() });
    const r = await UI.modal('现在的图要存档吗', h('div', null, h('div', { class: 'note', style: { marginBottom: '8px' } }, old ? '上次存档以后又改过。' : '这张图还没有存档。'), h('div', { class: 'field' }, h('label', { style: { width: '60px' } }, '名称'), inp)), [
      { label: '取消', value: null }, { label: '不存，继续', value: 'skip' },
      { label: '存档并继续', primary: true, onClick: () => { if (!save(app, inp.value.trim(), 'save', old && old.id)) { full(); return false; } return 'saved'; } }]);
    return !!r;
  }

  /** 历史记录窗口 */
  function open(app) {
    const box = h('div', { class: 'arc-list' });
    const fmt = (t) => { const d = new Date(t), p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
    const close = () => { const b = [...document.querySelectorAll('#modal .foot button')].pop(); if (b) b.click(); };
    const load = async (it) => {
      close();
      if (!(await guard(app))) return;
      app.loadData(it.data);
      setArc(app, { id: it.id, mark: mark(app) });
      UI.toast('已打开：' + it.title, 'ok');
    };
    const render = () => {
      const l = list();
      box.innerHTML = '';
      if (!l.length) { box.append(h('div', { class: 'note', style: { padding: '24px 0', textAlign: 'center', gridColumn: '1 / -1' } }, '还没有记录。点顶栏的“存档”可以把现在的图存进来；从题目新建的会自动存。')); return; }
      for (const it of l) {
        const name = h('b', { title: it.title }, it.title);
        const rename = (e) => {
          e.stopPropagation();
          const i = h('input', { type: 'text', value: it.title }), ok = () => { const v = i.value.trim(); if (v && v !== it.title) { const k = list(), x = k.find((y) => y.id === it.id); if (x) { x.title = v; put(k); } } render(); };
          i.addEventListener('click', (x) => x.stopPropagation());
          i.addEventListener('keydown', (x) => { if (x.key === 'Enter' || x.key === 'Escape') { x.stopPropagation(); x.preventDefault(); if (x.key === 'Escape') i.value = it.title; i.blur(); } });
          i.addEventListener('blur', ok);
          name.replaceWith(i); i.focus(); i.select();
        };
        const del = h('button', { class: 'btn danger', title: '删除这条记录' }, '✕');
        del.addEventListener('click', (e) => { e.stopPropagation(); if (del.textContent === '✕') { del.textContent = '确认删除'; setTimeout(() => { if (del.isConnected) del.textContent = '✕'; }, 2500); return; } put(list().filter((x) => x.id !== it.id)); render(); });
        box.append(h('div', { class: 'ph-item arc' }, h('div', { class: 'ph-main', onclick: () => load(it) }, it.thumb ? h('img', { src: it.thumb, alt: '' }) : h('div', { class: 'arc-no', html: '<svg viewBox="0 0 24 24">' + SG.Tools.ICONS.solid + '</svg>' }), name, h('small', null, fmt(it.time) + (it.data.problem ? ' · 题目' : ''))),
          h('div', { class: 'arc-b' }, h('button', { class: 'btn', title: '改名', onclick: rename }, '✎'), del)));
      }
    };
    render();
    const p = UI.modal('历史记录', h('div', null, h('div', { class: 'note' }, '单击打开。记录只存在这台设备的浏览器里，清除浏览器数据会一起清掉。'), box), [{ label: '关闭', value: null }]);
    document.querySelector('#modal .modal-box').classList.add('wide');
    return p;
  }

  SG.Archive = { list, setArc, save, ask, guard, open, clean, nextName };
})(globalThis.SG = globalThis.SG || {});
