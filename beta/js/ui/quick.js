/*
 * 快捷操作栏：根据当前选中的对象，自动列出可以进行的操作。
 * 例如选中两个点 → 连线 / 中点 / 测距离；选中立体 → 外接球 / 内切球 / 体积……
 */
(function (SG) {
  'use strict';
  const { UI, V } = SG;
  const { h } = UI;

  function actions(app) {
    const S = app.S, C = app.C;
    const sel = app.selected();
    const n = sel.length;
    // 圈中了锁定的图形：可以解锁
    const pin = (app.ui.pinSel || []).filter((id) => (S.fig(id) || {}).pin);
    const unlock = { label: '🔓 解锁', fn: () => { app.ui.pinSel = []; app.figs.setPin(pin, false); UI.toast('已解锁', 'ok'); } };
    if (!n) return pin.length ? [unlock] : [];
    const is = (t) => sel.filter((o) => (typeof t === 'string' ? o.type === t : t.has(o.type)));
    const pts = is('point'), lines = is(SG.LINE_TYPES), polys = is('polygon'), planes = is('plane'), sph = is('sphere'), circles = is('circle'), solidsSel = is('solid');
    const planeLike = sel.filter((o) => o.type === 'polygon' || o.type === 'plane');
    const solidOf = (o) => {
      if (o.type === 'solid') return o;
      const p = o.parent && S.map.get(o.parent);
      return p && p.type === 'solid' ? p : null;
    };
    const solids = [];
    for (const o of sel) { const s = solidOf(o); if (s && !solids.includes(s)) solids.push(s); }
    const ids = (arr) => arr.map((o) => o.id);
    const A = [];
    const add = (label, fn, cls) => A.push({ label, fn, cls });
    if (pin.length) A.push(unlock);
    const run = (label, fn, keepSel) => async () => {
      const r = await fn();
      if (r === null) return;
      const res = app.change(label, () => { let x = r; while (typeof x === 'function') x = x(); return x; });
      if (!keepSel && res && res !== true && S.map.has(res)) app.select(res);
    };
    const exec = (cmd) => () => () => C.exec(cmd).main;
    const measure = (type, items, extra) => run('度量', () => () => { const m = C.exec(Object.assign({ op: 'measure', type, items }, extra || {})).main; setTimeout(() => app.emit('measureCreated', m)); return m; });
    const ask = (title, fields) => UI.form(title, fields);
    const only = (k) => n === k;

    /** 能由选中的图形长成的立体：拉伸、收成锥、台 */
    const grow = (base) => { for (const g of generate(app, base)) add(g.label, g.fn); };

    // ------------------------------------------------ 只选了点
    if (pts.length === n) {
      const P = ids(pts);
      if (n === 1) {
        const o = pts[0];
        add('沿法向拉起…', run('拉起点', async () => {
          const r = await ask('垂直拉起点', [{ key: 'h', label: '高度', type: 'number', value: 2 }, { key: 'c', label: '连线', type: 'check', value: true }]);
          if (!r) return null;
          return () => { const id = C.exec({ op: 'pointAlongNormal', base: o.id, plane: SG.Tools.workRef(app), dist: r.h }).main; if (r.c) C.ensureSegment(o.id, id); return id; };
        }));
        add('定长动点…', () => { app.ui.setTool('fixedLen'); app.ui.toolClickPick(o.id); });
        const k = SG.Kinds[o.def.kind];
        if (k && k.draggable && o.def.kind !== 'free') add(o.locked ? '解锁（变为动点）' : '锁定（变为定点）', run('锁定', () => () => { o.locked = !o.locked; }, true));
        if (!['free', 'offset', 'solidVertex', 'folded'].includes(o.def.kind)) add('解除约束（可倾斜）', run('解除约束', exec({ op: 'release', target: o.id }), true));
        add('追踪轨迹', run('轨迹', () => exec({ op: 'trace', point: o.id })));
        add('以此为球心作球…', run('球', async () => {
          const r = await ask('球', [{ key: 'r', label: '半径', type: 'number', value: 1.5 }]);
          return r && exec({ op: 'sphere', center: o.id, radius: r.r });
        }));
      }
      if (n === 2) {
        add('连线段', run('线段', exec({ op: 'segment', a: P[0], b: P[1] })));
        add('直线', run('直线', exec({ op: 'line', a: P[0], b: P[1] })));
        add('中点', run('中点', exec({ op: 'midpoint', a: P[0], b: P[1] })));
        add('比例点…', run('比例点', async () => {
          const r = await ask('在线段上取点 P，使 ' + pts[0].name + 'P : ' + pts[0].name + pts[1].name + ' = t', [{ key: 't', label: 't（如 1/3）', type: 'text', value: '1/3' }]);
          return r && exec({ op: 'pointOnLine', a: P[0], b: P[1], t: SG.parseRatio(r.t) });
        }));
        add('测距离', measure('length', P));
        add('球（心 ' + pts[0].name + '，过 ' + pts[1].name + '）', run('球', exec({ op: 'sphere', center: P[0], through: P[1] })));
      }
      if (n === 3) {
        add('三角形面', run('三角形', exec({ op: 'polygon', points: P })));
        add('过三点作平面', run('平面', exec({ op: 'plane', points: P })));
        add('∠' + pts[0].name + pts[1].name + pts[2].name, measure('angle', P));
        add('直角标记', run('直角标记', exec({ op: 'rightAngle', points: P })));
        add('设为工作面', () => { app.setWork({ kind: 'ref', ref: P }); UI.toast('工作面：' + app.workPlaneLabel(), 'ok'); });
        add('三角形的心…', run('心', async () => {
          const r = await ask('三角形的心', [{ key: 't', label: '类型', type: 'select', value: 'centroid', options: [{ value: 'centroid', label: '重心' }, { value: 'circumcenter', label: '外心' }, { value: 'incenter', label: '内心' }, { value: 'orthocenter', label: '垂心' }] }]);
          return r && exec({ op: 'center', type: r.t, points: P });
        }));
        add('过三点的圆', run('圆', exec({ op: 'circle', points: P })));
        const all = S.objects.filter((o) => o.type === 'solid' && !o.curved && o.dim === 3);
        if (all.length === 1) add('截 ' + all[0].name, run('截面', exec({ op: 'section', solid: all[0].id, plane: P })));
      }
      if (n === 4) {
        add('二面角 ' + pts.map((o) => o.name).join('-').replace(/^(\w+)-(\w+)-(\w+)-/, '$1-$2$3-'), measure('dihedral', P));
        add('过四点的球', run('外接球', exec({ op: 'circumsphere', points: P })));
      }
      if (n >= 3 && SG.G.planePoly(pts.map((o) => o.v)) && pts.every((o) => Math.abs(SG.G.distPointPlane(o.v, SG.G.planePoly(pts.map((q) => q.v)))) < 1e-7)) grow(P); // 共面的几个点也能当底面
      if (n >= 4) {
        add('多边形面', run('多边形', exec({ op: 'polygon', points: P })));
        add('生成多面体（自动虚实）', run('多面体', exec({ op: 'hull', points: P })));
      }
    }

    // ------------------------------------------------ 线
    if (lines.length === n && n === 1) {
      const l = lines[0];
      add('中点', run('中点', exec({ op: 'midpoint', line: l.id })));
      add('三等分点', run('三等分点', () => () => { C.exec({ op: 'pointOnLine', line: l.id, t: 1 / 3 }); return C.exec({ op: 'pointOnLine', line: l.id, t: 2 / 3 }).main; }));
      add('线上动点', run('动点', exec({ op: 'pointOnLine', line: l.id, t: 0.5, locked: false })));
      add('测长度', measure('length', [l.id]));
      const next = { auto: 'dashed', dashed: 'solid', solid: 'auto' }[l.style.dash || 'auto'];
      add({ auto: '设为虚线', dashed: '设为实线', solid: '恢复自动虚实' }[l.style.dash || 'auto'], run('线型', () => () => { l.style.dash = next; }, true));
    }
    if (lines.length === n && n === 2) {
      add('所成角', measure('angleLines', ids(lines)));
      add('两线距离', measure('distLineLine', ids(lines)));
      add('交点', run('交点', exec({ op: 'intersection', line: lines[0].id, line2: lines[1].id })));
    }
    if (n === 2 && pts.length === 1 && lines.length === 1) {
      add('作垂线（垂足）', run('垂足', () => () => { const f = C.exec({ op: 'foot', point: pts[0].id, line: lines[0].id }).main; C.ensureSegment(pts[0].id, f); C.exec({ op: 'rightAngle', points: [pts[0].id, f, lines[0].def.a] }); return f; }));
      add('点到直线距离', measure('distPointLine', [pts[0].id, lines[0].id]));
      add('过点作平行线', run('平行线', () => () => { const q = C.exec({ op: 'pointByVector', base: pts[0].id, from: lines[0].def.a, to: lines[0].def.b, k: 1 }).main; C.ensureSegment(pts[0].id, q); return q; }));
      add('关于直线的对称点', run('对称点', exec({ op: 'reflect', point: pts[0].id, line: lines[0].id })));
      add('过点垂直于直线的平面', run('平面', exec({ op: 'plane', mode: 'perpToLine', point: pts[0].id, line: lines[0].id })));
    }
    if (n === 2 && pts.length === 1 && planeLike.length === 1) {
      const pl = planeLike[0].id;
      add('作垂线（投影）', run('投影', () => () => { const f = C.exec({ op: 'foot', point: pts[0].id, plane: pl }).main; C.ensureSegment(pts[0].id, f); return f; }));
      add('点到平面距离', measure('distPointPlane', [pts[0].id, pl]));
      add('过点作平行平面', run('平面', exec({ op: 'plane', mode: 'parallelToPlane', point: pts[0].id, plane: pl })));
      add('关于平面的对称点', run('对称点', exec({ op: 'reflect', point: pts[0].id, plane: pl })));
    }
    if (n === 2 && lines.length === 1 && planeLike.length === 1) {
      const pl = planeLike[0].id, l = lines[0].id;
      add('线面角', measure('angleLinePlane', [l, pl]));
      add('线面交点', run('交点', exec({ op: 'intersection', line: l, plane: pl })));
      add('过线作垂直平面', run('平面', exec({ op: 'plane', mode: 'throughLinePerpToPlane', line: l, plane: pl })));
      add('过线作成角平面…', run('平面', async () => {
        const r = await ask('过直线作与平面成定角的平面', [{ key: 'a', label: '角度（°）', type: 'number', value: 30 }, { key: 's', label: '方向', type: 'select', value: 1, options: [{ value: 1, label: '一侧' }, { value: -1, label: '另一侧' }] }]);
        return r && exec({ op: 'plane', mode: 'throughLineAngleToPlane', line: l, plane: pl, angle: r.a, side: +r.s });
      }));
      if (planeLike[0].type === 'polygon') add('沿此线翻折…', run('翻折', async () => {
        const r = await ask('翻折', [{ key: 'a', label: '旋转角（°）', type: 'number', value: 90 }, { key: 'f', label: '反向', type: 'check', value: false }]);
        return r && exec({ op: 'fold', face: pl, axis: l, angle: r.a, dir: r.f ? -1 : 1, view: app.cam.F });
      }));
    }
    if (planeLike.length === 2 && n === 2) add('二面角', measure('dihedral', ids(planeLike)));

    if (only(1) && solidsSel.length === 1 && sel[0].dim === 2 && (sel[0].faces || []).length) {
      grow(sel[0].faces[0]);
      add('面积', measure('area', [sel[0].faces[0]]));
      add('设为工作面', () => { app.setWork({ kind: 'ref', ref: sel[0].faces[0] }); UI.toast('工作面：' + app.workPlaneLabel(), 'ok'); });
    }

    // ------------------------------------------------ 多边形
    if (only(1) && polys.length === 1) {
      const p = polys[0];
      const host = solidOf(p), isFace = !!host && host.dim !== 2; // 从"平面图形"菜单建的也算平面图形，可以拉伸
      grow(p.id); // 立体的面也可以：朝外长出去
      add('面积', measure('area', [p.id]));
      add('设为工作面', () => { app.setWork({ kind: 'ref', ref: p.id }); UI.toast('工作面：' + app.workPlaneLabel(), 'ok'); });
      add('设为视角基准面', () => { app.setViewBase(p.id); UI.toast('视角基准面：' + app.viewBaseLabel() + '（右下角"视角"中可放平 / 正对 / 恢复）', 'ok', 4000); });
      add(p.style.fill ? '取消填充' : '填充颜色', run('填充', () => () => { p.style.fill = !p.style.fill; }, true));
      if (!isFace) add(p.style.occlude ? '取消遮挡' : '设为实体面（遮挡后面的线）', run('遮挡', () => () => { p.style.occlude = !p.style.occlude; }, true));
    }
    if (only(1) && planes.length === 1) {
      add('设为工作面', () => { app.setWork({ kind: 'ref', ref: planes[0].id }); UI.toast('工作面：' + app.workPlaneLabel(), 'ok'); });
    }

    // ------------------------------------------------ 立体
    if (solids.length === 1 && (n === 1 || solidsSel.length === 1 && n === 1)) {
      const so = solids[0];
      if (sel[0] !== so) add('选中整个 ' + so.name, () => app.select(so.id));
      if (so.dim !== 2) {
        add('外接球', run('外接球', exec({ op: 'circumsphere', solid: so.id })));
        add('内切球', run('内切球', exec({ op: 'insphere', solid: so.id })));
        if (!so.curved) add('棱切球', run('棱切球', exec({ op: 'midsphere', solid: so.id })));
        add('体积', measure('volume', [so.id]));
        add('表面积', measure('surface', [so.id]));
      }
    }
    if (n === 2 && solids.length >= 1 && planeLike.length >= 1) {
      const so = solids.find((s) => !planeLike.some((p) => solidOf(p) === s)) || solids[0];
      const pl = planeLike.find((p) => solidOf(p) !== so);
      if (pl) add('求截面', run('截面', exec({ op: 'section', solid: so.id, plane: pl.id })));
    }

    // ------------------------------------------------ 球、圆
    if (only(1) && sph.length === 1) {
      const s = sph[0];
      const modes = ['shaded', 'outline', 'wire'];
      const nm = { shaded: '立体', outline: '轮廓', wire: '经纬线' };
      const next = modes[(modes.indexOf(s.style.mode) + 1) % 3];
      add('显示为：' + nm[next], run('球的显示', () => () => { s.style.mode = next; }, true));
      add('半径', measure('sphere', [s.id], { what: 'r' }));
      add('表面积', measure('sphere', [s.id], { what: 'S' }));
      add('体积', measure('sphere', [s.id], { what: 'V' }));
    }
    if (n === 2 && sph.length === 1 && planeLike.length === 1) {
      add('截面圆', run('截面圆', exec({ op: 'sphereSection', sphere: sph[0].id, plane: planeLike[0].id, withCenter: true })));
    }
    if (sph.length === 1 && solids.length === 1 && n === 2 && !solids[0].curved) {
      add('球面与表面的交线', run('交线', exec({ op: 'sphereSolidIntersect', sphere: sph[0].id, solid: solids[0].id })));
    }
    if (only(1) && circles.length === 1) {
      grow(circles[0].id);
      add(circles[0].v && circles[0].v.clip ? '交线长' : '周长', measure('circle', [circles[0].id], { what: 'len' }));
      add('半径', measure('circle', [circles[0].id], { what: 'r' }));
      add('面积', measure('circle', [circles[0].id], { what: 'area' }));
      add('标出圆心', run('圆心', () => () => C.addPoint({ kind: 'circleCenter', circle: circles[0].id }, { name: S.freshName('O1') }).id));
    }

    // ------------------------------------------------ 通用
    const labelable = sel.filter((o) => ['point', 'plane', 'segment', 'line', 'ray', 'circle', 'sphere'].includes(o.type) || o.type === 'solid');
    if (labelable.length) {
      const allOn = labelable.every((o) => (o.type === 'solid' ? (o.verts || []).every((v) => S.map.get(v) && S.map.get(v).style.label) : o.style.label));
      add(allOn ? '隐藏标签' : '显示标签', run('标签', () => () => {
        for (const o of labelable) {
          if (o.type === 'solid') for (const v of o.verts || []) { const p = S.map.get(v); if (p) p.style.label = !allOn; }
          else o.style.label = !allOn;
        }
      }, true));
    }
    if (app.figs.multi) {
      const fs = [...new Set(sel.map((o) => S.figOf(o.id)).filter((f) => f && !S.fig(f).pin && !S.fig(f).flat))];
      if (fs.length > 1) add('合成一个图形（一起转）', run('合成一个图形', () => () => { app.figs.merge(fs); }, true));
      else if (fs.length === 1) {
        const part = app.figs.parts(fs[0]).filter((p) => p.some((o) => sel.includes(o)));
        if (part.length && part.flat().some((o) => o.type === 'solid' || o.type === 'polygon' || o.type === 'surface' || o.type === 'sphere') && part.flat().length < app.figs.objects(fs[0]).length) add('单独成一个图形（各转各的）', run('拆开图形', () => () => { app.figs.split(part.flat()); }, true));
      }
    }
    const takeRef = n === 1 && (sel[0].type === 'polygon' || sel[0].type === 'plane' || sel[0].type === 'circle' ? sel[0].id : sel[0].def.kind === 'cut' ? sel[0].def.plane : null);
    if (takeRef) add('取出截面图', () => app.figs.takeFlat(takeRef));
    if (n === 1 && sel[0].type === 'flat') {
      const o = sel[0];
      if (app.ui.resize === o.id) { // 正在调大小：只留相关的，免得挡住四角的圆点
        A.length = 0;
        add('✓ 大小调好了', () => app.ui.setResize(null));
        if ((o.def.k || 1) !== 1) add('恢复原大小', run('恢复大小', () => () => { SG.Flat.scale(S, o, 1); }, true));
        return A;
      }
      if (SG.Flat.origin(S, o)) add('在原图里指给我看', () => app.ui.showSource(o, true));
      if ((o.v.data.rounds || []).length) add(o.def.radii ? '不标半径' : '标出圆的半径', run('标半径', () => () => { o.def.radii = !o.def.radii; }, true));
      add(o.def.lock ? '🔗 跟着原图变' : '📌 锁定内容（原图变它不变）', run('截面图', () => () => { o.def.lock = !o.def.lock; }, true));
      add('⤢ 调整大小', () => app.ui.setResize(o.id));
      if ((o.def.k || 1) !== 1) add('恢复原大小', run('恢复大小', () => () => { SG.Flat.scale(S, o, 1); }, true));
      add(o.style.label === false ? '显示字母' : '隐藏字母', run('字母', () => () => { o.style.label = o.style.label === false; }, true));
    }
    if (n === 1 && sel[0].def.kind === 'text') add('改成跟随别的…', () => app.ui.startHang(sel[0].id));
    if (n === 1 && sel[0].def.kind === 'cut') add('换成另一侧', run('换一侧', () => () => { sel[0].def.side = -sel[0].def.side; }, true));
    if (n === 1 && sel[0].type === 'curve') add('曲线上的动点', run('动点', exec({ op: 'pointOnCurve', curve: sel[0].id, t: 0.3 })));
    if (n === 1 && sel[0].type === 'point') {
      const o = sel[0], f = S.fig(S.figOf(o.id)), on = f && f.pivot === o.id;
      add(on ? '恢复默认旋转中心' : '设为旋转中心', () => { app.figs.setPivot(on ? null : o.id); UI.toast(on ? '旋转中心已恢复为图形正中' : '现在这个图形绕点 ' + o.name + ' 旋转', 'ok'); });
    }
    add(n === 1 && sel[0].type === 'flat' ? '🔒 锁定位置' : '🔒 锁定', () => { app.figs.ensure(); const f = [...new Set(sel.map((o) => S.figOf(o.id)).filter(Boolean))]; app.figs.setPin(f, true); UI.toast('已锁定：点不中，也转不动。点图形左上角的 🔒 可以解锁', 'ok'); });
    add('隐藏', run('隐藏', () => () => { for (const o of sel) o.hidden = true; app.sel = []; }, true));
    add('删除', run('删除', () => () => { S.remove(ids(sel)); }, true), 'danger');
    return A;
  }

  /**
   * 由平面图形生成立体。base：多边形 / 平面图形 / 圆的 id，或几个共面的点。
   * 返回 [{ label, fn }]；不能当底面时返回空。快捷操作、属性面板共用。
   */
  function generate(app, base) {
    const S = app.S, C = app.C, o = Array.isArray(base) ? null : S.map.get(base);
    if (o && o.type === 'solid') return o.dim === 2 && (o.faces || []).length ? generate(app, o.faces[0]) : [];
    const H = { key: 'h', label: '高', type: 'number', value: 2 }, K = { key: 'k', label: '上底缩放比', type: 'number', value: 0.5 };
    const act = (label, title, fields, make) => ({ label, fn: async () => {
      const r = await UI.form(title, fields);
      if (!r) return;
      const id = app.change(title, () => C.exec(make(r)).main);
      if (id && id !== true) app.select(id);
    } });
    if (o && o.type === 'circle') {
      if (!o.v || o.v.clip) return [];
      const frame = () => { const v = o.v, n = v.n[2] < -1e-9 ? V.neg(v.n) : v.n, u = V.norm(v.u); return { o: v.c.slice(), u, v: V.cross(n, u), n: n.slice() }; }, r = () => o.v.r;
      return [act('拉伸成圆柱…', '圆柱', [H], (x) => ({ op: 'solid', shape: 'cylinder', params: { r: r(), h: x.h }, frame: frame() })),
        act('收成圆锥…', '圆锥', [H], (x) => ({ op: 'solid', shape: 'cone', params: { r: r(), h: x.h }, frame: frame() })),
        act('生成圆台…', '圆台', [H, K], (x) => ({ op: 'solid', shape: 'coneFrustum', params: { r1: r(), r2: r() * x.k, h: x.h }, frame: frame() }))];
    }
    if (o && !(o.type === 'polygon' && o.def.pts && o.v)) return [];
    const ex = (x) => Object.assign({ op: 'extrude', base, height: x.h }, o ? { sign: outSign(app, o) } : {});
    return [act('拉伸成柱…', '拉伸成直棱柱', [H], (x) => Object.assign(ex(x), { mode: 'prism' })),
      act('收成锥…', '生成棱锥（顶点在底面中心正上方）', [H], (x) => Object.assign(ex(x), { mode: 'pyramid' })),
      act('生成棱台…', '生成棱台', [H, K], (x) => Object.assign(ex(x), { mode: 'frustum', k: x.k }))];
  }
  /** 往哪边长：立体的面朝外；单独的图形朝上，竖着的朝向看的人 */
  function outSign(app, o) {
    const S = app.S, n = o.v.plane.n, host = o.parent && S.map.get(o.parent);
    if (host && host.type === 'solid' && host.dim !== 2 && (host.verts || []).length) {
      const ps = host.verts.map((i) => S.map.get(i)).filter((p) => p && p.v).map((p) => p.v), d = V.dot(V.sub(V.centroid(o.v.pts), V.centroid(ps)), n);
      if (Math.abs(d) > 1e-9) return d > 0 ? 1 : -1;
    }
    if (Math.abs(n[2]) > 1e-6) return n[2] > 0 ? 1 : -1;
    return V.dot(n, app.cam.F) >= 0 ? 1 : -1;
  }

  function render(app) {
    const bar = document.getElementById('quickbar');
    const busy = app.ui && (!['select', 'lassoSel'].includes(app.ui.toolId) || app.ui.picked.length || app.ui.partial.length || app.ui.drag);
    const acts = busy ? [] : actions(app);
    bar.innerHTML = '';
    if (!acts.length) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    bar.appendChild(h('span', { class: 'ttl' }, '快捷操作：'));
    for (const a of acts) bar.appendChild(h('button', { class: a.cls || '', onclick: () => a.fn() }, a.label));
  }

  SG.Quick = { actions, render, generate, outSign };
})(globalThis.SG = globalThis.SG || {});
