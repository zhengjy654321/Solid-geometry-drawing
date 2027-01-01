/*
 * 下拉选择框：点开时不用系统自带的列表，换成和界面一致的玻璃菜单。
 * 原来的 <select> 仍是数据来源，选中后照常发出 input / change，其他代码不用改。
 */
(function (SG) {
  'use strict';
  const { h } = SG.UI;
  let cur = null;
  const label = (o) => { // “Flash（快、便宜）”：括号里的说明放到第二行
    const m = /^(.{2,}?)（(.+)）$/.exec(o.textContent.trim());
    return m ? [h('b', null, m[1]), h('small', null, m[2])] : [h('b', null, o.textContent)];
  };
  function close() {
    if (!cur) return;
    const { el, sel } = cur;
    cur = null;
    sel.classList.remove('dd-on');
    el.classList.add('out');
    setTimeout(() => el.remove(), 160);
  }
  function open(sel) {
    close();
    if (sel.disabled || !sel.options.length) return;
    const items = [], list = h('div', { class: 'ddl', role: 'listbox' });
    const item = (o) => {
      if (o.hidden) return;
      const b = h('div', { class: 'ddl-i' + (o.selected ? ' on' : '') + (o.disabled ? ' dis' : ''), role: 'option', title: o.title || '' }, h('span', null, label(o)));
      if (!o.disabled) { b.addEventListener('click', () => pick(o)); b.addEventListener('pointermove', () => hot(items.findIndex((x) => x.b === b))); items.push({ b, o }); }
      list.append(b);
    };
    for (const c of sel.children) { if (c.tagName === 'OPTGROUP') { list.append(h('div', { class: 'ddl-g' }, c.label)); for (const o of c.children) item(o); } else item(c); }
    const pick = (o) => { const ch = sel.value !== o.value; close(); sel.focus({ preventScroll: true }); if (ch) { sel.value = o.value; sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true })); } };
    let at = Math.max(0, items.findIndex((x) => x.o.selected));
    const hot = (i, scroll) => { if (i < 0 || i >= items.length) return; items.forEach((x, k) => x.b.classList.toggle('hot', k === i)); at = i; if (scroll) items[i].b.scrollIntoView({ block: 'nearest' }); };
    if (document.body.classList.contains('board-dark') && !sel.closest('#side, #modal')) list.classList.add('dark');
    document.body.append(list);
    const r = sel.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    list.style.minWidth = Math.max(r.width, 120) + 'px';
    list.style.maxWidth = Math.min(360, W - 16) + 'px';
    const below = H - r.bottom - 14, above = r.top - 14, hh = Math.min(list.scrollHeight + 2, 340), up = below < hh && above > below;
    list.style.maxHeight = Math.min(340, Math.max(90, up ? above : below)) + 'px';
    list.style.left = Math.max(8, Math.min(r.left, W - list.offsetWidth - 8)) + 'px';
    if (up) { list.style.bottom = H - r.top + 6 + 'px'; list.style.transformOrigin = '30% 100%'; } else { list.style.top = r.bottom + 6 + 'px'; list.style.transformOrigin = '30% 0'; }
    sel.classList.add('dd-on');
    cur = { el: list, sel, move: (d) => hot(Math.max(0, Math.min(items.length - 1, at + d)), true), edge: (e) => hot(e ? items.length - 1 : 0, true), enter: () => items[at] && pick(items[at].o) };
    hot(at, true);
    list.classList.add('in');
  }
  const target = (e) => (e.target.closest ? e.target.closest('select:not([multiple]):not([size])') : null);
  // 鼠标与安卓：拦住 mousedown；苹果设备：拦住 touchend
  document.addEventListener('mousedown', (e) => { const s = target(e); if (!s || e.button) return; e.preventDefault(); s.focus({ preventScroll: true }); if (cur && cur.sel === s) close(); else open(s); }, true);
  let tp = null;
  document.addEventListener('touchstart', (e) => { const t = e.touches[0]; tp = target(e) ? [t.clientX, t.clientY] : null; }, { capture: true, passive: true });
  document.addEventListener('touchend', (e) => { const s = target(e), t = e.changedTouches[0]; if (!s || !tp || Math.hypot(t.clientX - tp[0], t.clientY - tp[1]) > 10) return; e.preventDefault(); if (cur && cur.sel === s) close(); else open(s); }, { capture: true, passive: false });
  window.addEventListener('pointerdown', (e) => { if (cur && !cur.el.contains(e.target) && target(e) !== cur.sel) close(); }, true);
  window.addEventListener('wheel', (e) => { if (cur && !cur.el.contains(e.target)) close(); }, { capture: true, passive: true });
  window.addEventListener('resize', close);
  window.addEventListener('keydown', (e) => {
    const s = target(e);
    if (!cur) { if (s && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); open(s); } return; }
    const k = { ArrowDown: () => cur.move(1), ArrowUp: () => cur.move(-1), Home: () => cur.edge(0), End: () => cur.edge(1), Enter: () => cur.enter(), ' ': () => cur.enter(), Escape: close, Tab: close }[e.key];
    if (k) { if (e.key !== 'Tab') { e.preventDefault(); e.stopPropagation(); } k(); }
  }, true);
  SG.Select = { open, close };
})(globalThis.SG = globalThis.SG || {});
