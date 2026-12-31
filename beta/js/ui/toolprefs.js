/*
 * 工具用完一次之后：接着用还是自动退出，每个工具可以单独设置。
 * settings.once = { 工具 id: true 自动退出 / false 接着用 } 只记用户改过的，其余按 DEF。
 */
(function (SG) {
  'use strict';
  const { UI } = SG;
  const { h } = UI;

  /** 通常设定、生成一次就够的工具，默认用完就退出 */
  const DEF = new Set([
    'setWork', 'setViewBase',                                                                    // 设工作面、视角基准面
    'extrudePrism', 'extrudeOblique', 'extrudePyramid', 'pyramidApex', 'extrudeFrustum', 'hull', // 由底面生成立体
    'circumSphere', 'inSphere', 'midSphere', 'circum4', 'sphereSolid',                           // 一个立体只有一个的球
    'fold',                                                                                      // 翻折
    'takeFlat', 'cutKeep', 'revolveT', 'ruledCone', 'ruledCyl',                                              // 切开、旋转体、斜柱斜锥
    'm_mVolume', 'm_mSurface', 'm_mSphereR',                                                     // 体积、表面积、球半径
  ]);
  const isOnce = (app, id) => { const v = (app.settings.once || {})[id]; return v == null ? DEF.has(id) : !!v; };
  /** 可以设置的工具（按左侧分类，重复出现的只列一次） */
  function groups() {
    const seen = new Set(['select']), out = [];
    for (const c of SG.Tools.CATS) {
      const ids = c.tools.concat(c.sub ? c.sub.tools : []).filter((id) => { const t = SG.Tools.byId[id]; if (!t || t.action || seen.has(id)) return false; seen.add(id); return true; });
      if (ids.length) out.push({ label: c.label, ids });
    }
    return out;
  }
  function set(app, ids, on) {
    const o = (app.settings.once = Object.assign({}, app.settings.once));
    for (const id of ids) if (on === DEF.has(id)) delete o[id]; else o[id] = on;
    app.saveSettings();
    app.emit('picks');
  }
  /** 设置列表（勾选即保存） */
  function body(app) {
    const el = h('div', { class: 'tp' });
    const gs = groups(), all = gs.flatMap((g) => g.ids);
    const fill = () => {
      el.innerHTML = '';
      const n = all.filter((id) => isOnce(app, id)).length;
      const batch = (ids, on, label) => h('button', { class: 'btn', onclick: () => { set(app, ids, on); fill(); } }, label);
      el.append(h('div', { class: 'note' }, '勾上的工具用完一次就自动退出，回到“选择”；没勾的会一直开着，可以接着用。'),
        h('div', { class: 'btnrow' }, batch(all, true, '全选'), batch(all, false, '全不选'), h('button', { class: 'btn', onclick: () => { const on = all.filter((id) => isOnce(app, id)); set(app, all, true); set(app, on, false); fill(); } }, '反选'), h('button', { class: 'btn', onclick: () => { set(app, all.filter((id) => DEF.has(id)), true); set(app, all.filter((id) => !DEF.has(id)), false); fill(); } }, '恢复默认'), h('span', { class: 'note' }, '已勾选 ' + n + ' / ' + all.length)));
      for (const g of gs) {
        const k = g.ids.filter((id) => isOnce(app, id)).length;
        const head = h('input', { type: 'checkbox', checked: k === g.ids.length, onchange: (e) => { set(app, g.ids, e.target.checked); fill(); } });
        head.indeterminate = k > 0 && k < g.ids.length;
        el.append(h('div', { class: 'tp-g' }, h('label', { class: 'tp-h' }, head, ' ' + g.label + '（整组）'),
          h('div', { class: 'tp-l' }, g.ids.map((id) => h('label', null, h('input', { type: 'checkbox', checked: isOnce(app, id), onchange: (e) => { set(app, [id], e.target.checked); fill(); } }), ' ' + SG.Tools.byId[id].label)))));
      }
    };
    fill();
    return el;
  }
  function open(app) { UI.modal('工具用完后自动退出', body(app), [{ label: '完成', primary: true, value: null }]); }

  SG.ToolPrefs = { isOnce, set, groups, body, open };
})(globalThis.SG = globalThis.SG || {});
