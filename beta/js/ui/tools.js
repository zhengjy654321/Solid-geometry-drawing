/*
 * 工具定义：左侧工具栏的分类、每个工具需要用户依次选择的对象（inputs）、选项（options）以及执行动作（run）。
 *
 * inputs 的 type：
 *   point   —— 点（create:true 时可单击空白处 / 线上 / 面上直接新建）
 *   line    —— 线段/直线/射线，或依次单击两个点
 *   plane   —— 多边形/平面，或依次单击三个点
 *   polygon —— 多边形面        solid —— 立体（点它的面、棱、顶点均可）
 *   sphere  —— 球              circle —— 圆
 *   pl      —— 点或直线
 * variadic:true 表示可以连续选任意多个点（按 Enter / 双击 / 单击首点 完成）。
 */
(function (SG) {
  'use strict';
  const { V, UI } = SG;
  const { h } = UI;

  const byId = {};
  function tool(spec) { byId[spec.id] = spec; return spec.id; }

  const P = (label, create) => ({ type: 'point', create: create !== false, label });
  const Pe = (label) => ({ type: 'point', create: false, label });
  const L = (label) => ({ type: 'line', label });
  const PL = (label) => ({ type: 'plane', label });

  /** 当前工作面的平面引用（用于"沿法向"等）：返回 id / [ids] / null(=水平面) */
  function workRef(app) {
    const w = app.work;
    if (w.kind === 'ref') return w.ref;
    if (w.kind === 'xy') return null;
    // 竖直坐标面：创建一个隐藏的辅助平面作为引用
    const axis = w.kind;
    return app.C.axisPlane(axis, w.h || 0);
  }

  function finishPerp(app, P0, foot, o) {
    if (o.connect) app.C.ensureSegment(P0, foot);
    return foot;
  }

  // ============================================================ 选择
  tool({ id: 'select', label: '选择 / 拖动', icon: 'select', desc: '单击选中对象（Shift 多选），拖动动点；拖动空白处旋转视角', inputs: [] });

  // ============================================================ 点
  tool({ id: 'point', label: '点', desc: '在工作面、线段、面、圆、球面上单击直接建点（自动吸附，靠近中点/三等分点会吸附）', inputs: [P('单击放置点')], run: (app, a) => a[0] });
  tool({
    id: 'pointCoord', label: '坐标点', desc: '输入坐标 (x, y, z) 创建点', action: true,
    async activate(app) {
      const r = await UI.form('按坐标创建点', [
        { key: 'name', label: '名称（可空）', value: '' },
        { key: 'x', label: 'x', type: 'number', value: 0 }, { key: 'y', label: 'y', type: 'number', value: 0 }, { key: 'z', label: 'z', type: 'number', value: 0 },
      ]);
      if (!r) return;
      const id = app.change('坐标点', () => app.C.exec({ op: 'point', coord: [r.x, r.y, r.z], name: r.name || undefined }).main);
      if (id) app.select(id);
    },
  });
  tool({ id: 'midpoint', label: '中点', desc: '选择线段（或两个点），作中点', inputs: [L('选择线段或两点')], run: (app, a) => app.C.exec({ op: 'midpoint', line: a[0] }).main });
  tool({
    id: 'divide', label: '等分点 / 比例点', desc: '在线段上按比例取点：AP : AB = t（可输入 1/3、2:1 等）',
    inputs: [L('选择线段（先点的端点为起点 A）')],
    options: [{ key: 'ratio', label: 'AP:AB =', type: 'ratio', def: '1/3' }, { key: 'locked', label: '定点', type: 'check', def: true }],
    run: (app, a, o) => app.C.exec({ op: 'pointOnLine', line: a[0], t: SG.parseRatio(o.ratio), locked: o.locked }).main,
  });
  tool({
    id: 'dynOnLine', label: '线上动点', desc: '在线段上放一个可拖动的动点，可用摇杆控制、可追踪轨迹',
    inputs: [L('选择线段')],
    run: (app, a) => app.C.exec({ op: 'pointOnLine', line: a[0], t: 0.5, locked: false }).main,
  });
  tool({ id: 'intersectLL', label: '两线交点', desc: '两条共面直线的交点（延长线也可）', inputs: [L('第一条直线'), L('第二条直线')], run: (app, a) => app.C.exec({ op: 'intersection', line: a[0], line2: a[1] }).main });
  tool({
    id: 'intersectCurve', label: '交点（直线 / 圆 / 球面）', desc: '依次单击两个对象：直线与圆、直线与球面、两个圆、两条直线。有两个交点时两个都作出',
    inputs: [{ type: 'lcs', label: '第一个对象（直线 / 圆 / 球）' }, { type: 'lcs', label: '第二个对象（直线 / 圆 / 球）' }],
    run: (app, a) => {
      const S = app.S;
      const t = (r) => (Array.isArray(r) ? 'line' : SG.LINE_TYPES.has(S.map.get(r).type) ? 'line' : S.map.get(r).type);
      let [x, y] = a;
      if (t(x) !== 'line' && t(y) === 'line') [x, y] = [y, x];
      const tx = t(x), ty = t(y);
      if (tx === 'line' && ty === 'line') return app.C.exec({ op: 'intersection', line: x, line2: y }).main;
      if (tx === 'line' && ty === 'circle') return app.C.exec({ op: 'intersection', line: x, circle: y }).main;
      if (tx === 'line' && ty === 'sphere') return app.C.exec({ op: 'intersection', line: x, sphere: y }).main;
      if (tx === 'circle' && ty === 'circle') return app.C.exec({ op: 'intersection', circle: x, circle2: y }).main;
      throw new Error('暂不支持这两种对象求交点（可求：直线与直线 / 圆 / 球面，圆与圆）');
    },
  });
  tool({ id: 'intersectLP', label: '线面交点', desc: '直线与平面的交点', inputs: [L('选择直线'), PL('选择平面')], run: (app, a) => app.C.exec({ op: 'intersection', line: a[0], plane: a[1] }).main });
  tool({
    id: 'footLine', label: '垂线 / 垂足（点 → 直线）', desc: '过点作直线的垂线，得到垂足', inputs: [Pe('选择点'), L('选择直线')],
    options: [{ key: 'connect', label: '连线', type: 'check', def: true }, { key: 'mark', label: '直角标记', type: 'check', def: true }],
    run: (app, a, o) => {
      const f = app.C.exec({ op: 'foot', point: a[0], line: a[1] }).main;
      finishPerp(app, a[0], f, o);
      if (o.mark) { const ends = app.C.lineEnds(a[1]); app.C.exec({ op: 'rightAngle', points: [a[0], f, ends[0]] }); }
      return f;
    },
  });
  tool({
    id: 'footPlane', label: '垂线 / 投影（点 → 平面）', desc: '过点作平面的垂线，得到垂足（射影）', inputs: [Pe('选择点'), PL('选择平面')],
    options: [{ key: 'connect', label: '连线', type: 'check', def: true }, { key: 'mark', label: '直角标记', type: 'check', def: false }],
    run: (app, a, o) => {
      const f = app.C.exec({ op: 'foot', point: a[0], plane: a[1] }).main;
      finishPerp(app, a[0], f, o);
      if (o.mark) {
        const pl = app.S.ctx.plane(app.C.plane(a[1]));
        const anchor = (pl.anchors || []).find((p) => V.dist(p, app.S.ctx.pt(f)) > 1e-6);
        if (anchor) {
          const ids = Array.isArray(a[1]) ? a[1] : (app.S.map.get(a[1]).def.pts || []);
          const other = ids.find((id) => V.dist(app.S.ctx.pt(id), app.S.ctx.pt(f)) > 1e-6);
          if (other) app.C.exec({ op: 'rightAngle', points: [a[0], f, other] });
        }
      }
      return f;
    },
  });
  tool({
    id: 'reflect', label: '对称点（关于点 / 直线）', desc: '作点关于另一点或直线的对称点', inputs: [Pe('选择要对称的点'), { type: 'pl', label: '选择对称中心（点）或对称轴（直线）' }],
    run: (app, a) => {
      const o = app.S.map.get(Array.isArray(a[1]) ? null : a[1]);
      if (o && o.type === 'point') return app.C.exec({ op: 'reflect', point: a[0], center: a[1] }).main;
      return app.C.exec({ op: 'reflect', point: a[0], line: a[1] }).main;
    },
  });
  tool({ id: 'reflectPlane', label: '对称点（关于平面）', desc: '作点关于平面的对称点', inputs: [Pe('选择点'), PL('选择平面')], run: (app, a) => app.C.exec({ op: 'reflect', point: a[0], plane: a[1] }).main });
  tool({
    id: 'raise', label: '垂直拉起点', desc: '从一个点沿当前工作面的法向拉起（如作棱锥顶点 P，使 PA⊥底面）',
    inputs: [P('选择（或新建）底部的点')],
    options: [{ key: 'h', label: '高度', type: 'number', def: 2, step: 0.5 }, { key: 'connect', label: '连线', type: 'check', def: true }],
    run: (app, a, o) => {
      const ref = workRef(app);
      const id = app.C.exec({ op: 'pointAlongNormal', base: a[0], plane: ref, dist: o.h }).main;
      if (o.connect) app.C.ensureSegment(a[0], id);
      return id;
    },
  });
  tool({
    id: 'fixedLen', label: '定长动点', desc: '到定点距离为定长的动点。可限制在工作面内（圆周）或空间中（球面），用摇杆控制方向并描出轨迹',
    inputs: [P('选择定点（中心）')],
    options: [{ key: 'len', label: '定长', type: 'number', def: 2, step: 0.5 },
      { key: 'mode', label: '范围', type: 'select', def: 'plane', options: [{ value: 'plane', label: '平行于工作面' }, { value: 'yz', label: '平行于 yOz 面' }, { value: 'xz', label: '平行于 xOz 面' }, { value: 'xy', label: '平行于 xOy 面' }, { value: 'space', label: '在空间中' }] },
      { key: 'connect', label: '连线', type: 'check', def: true }, { key: 'trace', label: '记录轨迹', type: 'check', def: true }],
    run: (app, a, o) => {
      const axis = ['xy', 'yz', 'xz'].includes(o.mode);
      const plane = o.mode === 'plane' ? workRef(app) : axis ? app.C.axisPlane(o.mode) : null;
      const id = app.C.exec({ op: 'fixedLenPoint', anchor: a[0], len: o.len, mode: o.mode === 'space' ? 'space' : 'plane', plane, th: 0, ph: 0 }).main;
      if (o.connect) app.C.ensureSegment(a[0], id);
      if (o.trace) app.C.exec({ op: 'trace', point: id });
      return id;
    },
  });
  tool({
    id: 'centers', label: '三角形的心', desc: '重心 / 外心 / 内心 / 垂心', inputs: [Pe('第 1 个顶点'), Pe('第 2 个顶点'), Pe('第 3 个顶点')],
    options: [{ key: 'type', label: '类型', type: 'select', def: 'centroid', options: [{ value: 'centroid', label: '重心' }, { value: 'circumcenter', label: '外心' }, { value: 'incenter', label: '内心' }, { value: 'orthocenter', label: '垂心' }] }],
    run: (app, a, o) => app.C.exec({ op: 'center', type: o.type, points: a }).main,
  });

  // ============================================================ 线
  tool({ id: 'segment', label: '线段', desc: '依次单击两个点（空白处、线上、面上可直接新建点）', inputs: [P('起点'), P('终点')], run: (app, a) => app.C.exec({ op: 'segment', a: a[0], b: a[1] }).main });
  tool({ id: 'polyline', label: '连续线段', desc: '依次单击多个点，连成折线；Enter、双击或右键结束', variadic: 'open', inputs: [P('下一个点')] });
  tool({ id: 'lineInf', label: '直线', desc: '过两点的直线（两端延长）', inputs: [P('第一个点'), P('第二个点')], run: (app, a) => app.C.exec({ op: 'line', a: a[0], b: a[1] }).main });
  tool({ id: 'ray', label: '射线', desc: '从第一个点出发经过第二个点', inputs: [P('端点'), P('经过的点')], run: (app, a) => app.C.exec({ op: 'ray', a: a[0], b: a[1] }).main });
  tool({
    id: 'parallel', label: '过点作平行线', desc: '过点作已知直线的平行线段（长度为原线段的 k 倍）', inputs: [P('选择点'), L('选择直线')],
    options: [{ key: 'k', label: '长度倍数 k', type: 'number', def: 1, step: 0.5 }],
    run: (app, a, o) => {
      const [p1, p2] = app.C.lineEnds(a[1]);
      const q = app.C.exec({ op: 'pointByVector', base: a[0], from: p1, to: p2, k: o.k }).main;
      app.C.ensureSegment(a[0], q);
      return q;
    },
  });
  tool({
    id: 'extend', label: '延长线段', desc: '把线段 AB 沿 B 端延长 k·AB（先点的是 A）', inputs: [L('选择线段（或依次点 A、B）')],
    options: [{ key: 'k', label: '延长 k·AB, k =', type: 'number', def: 0.5, step: 0.25 }],
    run: (app, a, o) => {
      const [p1, p2] = app.C.lineEnds(a[0]);
      const q = app.C.exec({ op: 'pointOnLine', a: p1, b: p2, t: 1 + o.k, mode: 'line', locked: true }).main;
      app.C.ensureSegment(p2, q);
      return q;
    },
  });

  // ============================================================ 面
  tool({ id: 'polygon', label: '多边形', desc: '依次单击各顶点，单击第一个点闭合（或按 Enter）。常用于先画底面', variadic: 'closed', inputs: [P('下一个顶点')] });
  tool({ id: 'plane3', label: '平面（过三点）', desc: '过不共线三点作平面 α', inputs: [P('第 1 个点'), P('第 2 个点'), P('第 3 个点')], run: (app, a) => app.C.exec({ op: 'plane', points: a }).main });
  tool({
    id: 'planeAxis', label: '平行于坐标面的平面', desc: '快速添加与 xOy / xOz / yOz 平行的平面', action: true,
    async activate(app) {
      const r = await UI.form('平行于坐标面的平面', [
        { key: 'axis', label: '平行于', type: 'select', value: 'xy', options: [{ value: 'xy', label: 'xOy 面（水平面，z = 常数）' }, { value: 'xz', label: 'xOz 面（y = 常数）' }, { value: 'yz', label: 'yOz 面（x = 常数）' }] },
        { key: 'offset', label: '位置（常数）', type: 'number', value: 1 },
        { key: 'size', label: '显示大小', type: 'number', value: 2 },
      ]);
      if (!r) return;
      const id = app.change('平面', () => app.C.exec({ op: 'plane', mode: 'axis', axis: r.axis, offset: r.offset, size: r.size }).main);
      if (id) app.select(id);
    },
  });
  tool({ id: 'planePerpLine', label: '过点垂直于直线的平面', inputs: [P('选择点'), L('选择直线')], run: (app, a) => app.C.exec({ op: 'plane', mode: 'perpToLine', point: a[0], line: a[1] }).main });
  tool({ id: 'planeParallel', label: '过点平行于平面', inputs: [P('选择点'), PL('选择平面')], run: (app, a) => app.C.exec({ op: 'plane', mode: 'parallelToPlane', point: a[0], plane: a[1] }).main });
  tool({ id: 'planeLinePerp', label: '过直线垂直于平面', inputs: [L('选择直线'), PL('选择平面')], run: (app, a) => app.C.exec({ op: 'plane', mode: 'throughLinePerpToPlane', line: a[0], plane: a[1] }).main });
  tool({
    id: 'planeLineAngle', label: '过直线与平面成定角', desc: '过直线作与已知平面成指定二面角的平面', inputs: [L('选择直线'), PL('选择参考平面')],
    options: [{ key: 'angle', label: '角度', type: 'number', def: 30, step: 5 }, { key: 'side', label: '方向', type: 'select', def: 1, options: [{ value: 1, label: '一侧' }, { value: -1, label: '另一侧' }] }],
    run: (app, a, o) => app.C.exec({ op: 'plane', mode: 'throughLineAngleToPlane', line: a[0], plane: a[1], angle: o.angle, side: +o.side }).main,
  });
  tool({
    id: 'setViewBase', label: '设为视角基准面', desc: '选择一个面或三个点，之后旋转视角以它为"地面"（绕它的法线左右转、相对它上下翻）',
    inputs: [PL('选择作为视角基准的面（或三个点）')],
    run: (app, a) => { app.setViewBase(a[0]); UI.toast('视角基准面：' + app.viewBaseLabel(), 'ok'); return null; },
  });
  tool({
    id: 'setWork', label: '设为工作面', desc: '选择一个面或三个点作为工作面，之后新建的点都落在这个面上',
    inputs: [PL('选择面或三个点')],
    run: (app, a) => { app.setWork({ kind: 'ref', ref: a[0] }); UI.toast('工作面已切换为：' + app.workPlaneLabel(), 'ok'); return null; },
  });

  // ============================================================ 由底面生成立体
  tool({ id: 'extrudePrism', ask: true, label: '拉伸成柱（直棱柱）', desc: '选择底面多边形，沿法向拉伸成直棱柱', inputs: [{ type: 'polygon', label: '选择底面' }], options: [{ key: 'h', label: '高', type: 'number', def: 2, step: 0.5 }], run: (app, a, o) => app.C.exec({ op: 'extrude', base: a[0], mode: 'prism', height: o.h, sign: signFor(app, a[0]) }).main });
  tool({ id: 'extrudeOblique', label: '斜棱柱（指定 A₁）', desc: '选择底面，再选择第一个顶点对应的上底顶点', inputs: [{ type: 'polygon', label: '选择底面' }, P('选择 / 新建上底第一个顶点')], run: (app, a) => app.C.exec({ op: 'extrude', base: a[0], mode: 'prism', top: a[1] }).main });
  tool({ id: 'extrudePyramid', ask: true, label: '收成锥（顶点在中心上方）', desc: '选择底面，生成顶点在底面中心正上方的棱锥', inputs: [{ type: 'polygon', label: '选择底面' }], options: [{ key: 'h', label: '高', type: 'number', def: 2, step: 0.5 }], run: (app, a, o) => app.C.exec({ op: 'extrude', base: a[0], mode: 'pyramid', height: o.h, sign: signFor(app, a[0]) }).main });
  tool({ id: 'pyramidApex', label: '收成锥（选择顶点）', desc: '选择底面，再选择（或新建）锥顶', inputs: [{ type: 'polygon', label: '选择底面' }, P('选择锥顶')], run: (app, a) => app.C.exec({ op: 'extrude', base: a[0], mode: 'pyramid', apex: a[1] }).main });
  tool({ id: 'extrudeFrustum', ask: true, label: '生成棱台', desc: '选择底面，生成上底为底面缩小 k 倍的棱台', inputs: [{ type: 'polygon', label: '选择下底面' }], options: [{ key: 'h', label: '高', type: 'number', def: 2, step: 0.5 }, { key: 'k', label: '上底比例', type: 'number', def: 0.5, step: 0.1 }], run: (app, a, o) => app.C.exec({ op: 'extrude', base: a[0], mode: 'frustum', height: o.h, k: o.k, sign: signFor(app, a[0]) }).main });
  tool({ id: 'hull', label: '由点生成多面体', desc: '选择若干点（按 Enter 完成），自动生成凸多面体，被遮挡的棱自动变虚线', variadic: 'set', inputs: [Pe('选择顶点')] });

  function signFor(app, polyId) { const o = app.S.map.get(polyId); return o && o.v && o.type === 'polygon' ? SG.Quick.outSign(app, o) : 1; }

  // ============================================================ 球与圆
  tool({ id: 'sphereCR', ask: true, label: '球（指定球心）', desc: '以图里的某个点为球心（点空白处会新建一个点），再填半径', inputs: [P('选择 / 新建球心')], options: [{ key: 'r', label: '半径', type: 'number', def: 1.5, step: 0.5 }], run: (app, a, o) => app.C.exec({ op: 'sphere', center: a[0], radius: o.r }).main });
  tool({ id: 'sphereCP', label: '球（球心 + 球面上一点）', inputs: [P('球心'), P('球面上一点')], run: (app, a) => app.C.exec({ op: 'sphere', center: a[0], through: a[1] }).main });
  tool({ id: 'circumSphere', label: '外接球', desc: '选择一个立体，一键作出它的外接球', inputs: [{ type: 'solid', label: '选择立体' }], run: (app, a) => app.C.exec({ op: 'circumsphere', solid: a[0] }).main });
  tool({ id: 'inSphere', label: '内切球', desc: '与各面都相切的球（不存在时给出最大内含球并提示）', inputs: [{ type: 'solid', label: '选择立体' }], run: (app, a) => app.C.exec({ op: 'insphere', solid: a[0] }).main });
  tool({ id: 'midSphere', label: '棱切球', desc: '与各条棱都相切的球', inputs: [{ type: 'solid', label: '选择多面体' }], run: (app, a) => app.C.exec({ op: 'midsphere', solid: a[0] }).main });
  tool({ id: 'circum4', label: '过四点的球', desc: '如三棱锥的外接球：选择四个点', inputs: [Pe('第 1 点'), Pe('第 2 点'), Pe('第 3 点'), Pe('第 4 点')], run: (app, a) => app.C.exec({ op: 'circumsphere', points: a }).main });
  tool({ id: 'sphereSection', label: '球的截面圆', desc: '选择球和一个平面（或三个点），一键画出截面圆', inputs: [{ type: 'sphere', label: '选择球' }, PL('选择截面')], options: [{ key: 'center', label: '标出圆心', type: 'check', def: true }], run: (app, a, o) => app.C.exec({ op: 'sphereSection', sphere: a[0], plane: a[1], withCenter: o.center }).main });
  tool({ id: 'sphereSolid', label: '球面与多面体表面的交线', desc: '求球面与多面体各个面的交线（圆弧），并给出交线总长', inputs: [{ type: 'sphere', label: '选择球' }, { type: 'solid', label: '选择多面体' }], run: (app, a) => app.C.exec({ op: 'sphereSolidIntersect', sphere: a[0], solid: a[1] }).main });
  tool({
    id: 'circleCR', ask: true, label: '圆（指定圆心）', desc: '以图里的某个点为圆心，在当前工作面内作圆，再填半径', inputs: [P('选择 / 新建圆心')], options: [{ key: 'r', label: '半径', type: 'number', def: 1.5, step: 0.5 }],
    run: (app, a, o) => { const wp = app.workPlane(); return app.C.exec({ op: 'circle', center: a[0], radius: o.r, normal: wp.n, plane: app.work.kind === 'ref' ? app.work.ref : null }).main; },
  });
  tool({ id: 'circle3', label: '圆（过三点）', inputs: [P('第 1 点'), P('第 2 点'), P('第 3 点')], run: (app, a) => app.C.exec({ op: 'circle', points: a }).main });

  // ============================================================ 截面 / 折叠 / 变换
  tool({ id: 'section', label: '截面', desc: '选择立体，再选择截面（或依次点三个点，如三条棱的中点），自动求出截面多边形', inputs: [{ type: 'solid', label: '选择立体' }, PL('选择截面或三个点')], run: (app, a) => app.C.exec({ op: 'section', solid: a[0], plane: a[1] }).main });
  tool({
    id: 'fold', label: '翻折', desc: '先单击要折起的那部分面（或三个点确定的区域），再选折痕（直线或两点）。折痕是对角线时，单击位置所在的一侧被折起',
    inputs: [PL('选择要折起的面（或三点）'), L('选择折痕')],
    options: [{ key: 'angle', label: '旋转角', type: 'number', def: 90, step: 15 }, { key: 'flip', label: '反向', type: 'check', def: false }],
    run: (app, a, o, x) => app.C.exec({ op: 'fold', face: a[0], axis: a[1], angle: o.angle, dir: o.flip ? -1 : 1, view: app.cam.F, side: x && x.pos && x.pos[0] ? x.pos[0] : undefined }).main,
  });
  tool({ id: 'rotatePoint', label: '绕轴旋转点', desc: '点绕直线旋转一定角度得到新点', inputs: [Pe('选择点'), L('选择旋转轴')], options: [{ key: 'angle', label: '角度', type: 'number', def: 90, step: 15 }], run: (app, a, o) => app.C.exec({ op: 'rotatePoint', point: a[0], axis: a[1], angle: o.angle }).main });

  // ============================================================ 度量
  const MT = [
    ['mLength', 'length', '长度', [L('选择线段或两点')]],
    ['mDistPL', 'distPointLine', '点到直线距离', [Pe('选择点'), L('选择直线')]],
    ['mDistPP', 'distPointPlane', '点到平面距离', [Pe('选择点'), PL('选择平面')]],
    ['mDistLL', 'distLineLine', '异面直线距离', [L('第一条直线'), L('第二条直线')]],
    ['mAngle3', 'angle', '平面角 ∠ABC', [Pe('点 A'), Pe('顶点 B'), Pe('点 C')]],
    ['mAngleLL', 'angleLines', '异面直线所成角', [L('第一条直线'), L('第二条直线')]],
    ['mAngleLP', 'angleLinePlane', '线面角', [L('选择直线'), PL('选择平面')]],
    ['mDihedral', 'dihedral', '二面角（两个面）', [PL('第一个面'), PL('第二个面')]],
    ['mDihedral4', 'dihedral', '二面角 A-BC-D（四点）', [Pe('半平面上的点 A'), Pe('棱的端点 B'), Pe('棱的端点 C'), Pe('另一半平面上的点 D')]],
    ['mArea', 'area', '面积', [{ type: 'polygon', label: '选择多边形' }]],
    ['mVolume', 'volume', '体积', [{ type: 'solid', label: '选择立体' }]],
    ['mSurface', 'surface', '表面积', [{ type: 'solid', label: '选择立体' }]],
    ['mCircle', 'circle', '圆的周长 / 交线长', [{ type: 'circle', label: '选择圆' }]],
    ['mSphereR', 'sphere', '球的半径', [{ type: 'sphere', label: '选择球' }]],
  ];
  const measureTools = MT.map(([id, type, label, inputs]) => tool({
    id: 'm_' + id, label, inputs, measure: true,
    run: (app, a) => {
      const m = app.C.exec({ op: 'measure', type, items: a }).main;
      app.emit('measureCreated', m);
      return m;
    },
  }));

  // ============================================================ 标注 / 轨迹
  tool({ id: 'rightAngle', label: '直角标记', desc: '依次选 A、直角顶点 O、B', inputs: [Pe('点 A'), Pe('直角顶点'), Pe('点 B')], run: (app, a) => app.C.exec({ op: 'rightAngle', points: a }).main });
  tool({ id: 'angleMark', label: '角标记（圆弧）', desc: '依次选 A、顶点 O、B', inputs: [Pe('点 A'), Pe('角的顶点'), Pe('点 B')], options: [{ key: 'count', label: '弧数', type: 'select', def: 1, options: [{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }] }], run: (app, a, o) => app.C.exec({ op: 'angleMark', points: a, count: +o.count }).main });
  tool({ id: 'textMark', label: '文字标注', desc: '在点旁边添加文字', inputs: [P('选择位置（点）')], options: [{ key: 'text', label: '文字', type: 'text', def: '' }], run: (app, a, o) => app.C.exec({ op: 'text', at: a[0], text: o.text || '文字' }).main });
  tool({
    id: 'text', label: '文字', desc: '点一下就能写字：可以挂在点、线、面上跟着图形转，也可以写在平面上不转；点已有的文字、点名直接改，按住可以挪',
    inputs: [{ type: 'point', create: true, label: '点一下要写字的地方' }],
    options: [{ key: 'mode', label: '写在', type: 'seg', def: 'follow', options: [{ value: 'follow', label: '跟随图形', title: '挂在点、线、面上，跟着图形一起转' }, { value: 'page', label: '平面上', title: '写在屏幕这个平面上，图形转它不转' }] }, { key: 'size', label: '字号', type: 'number', def: 15, step: 1 }, { key: 'color', label: '颜色', type: 'color', def: '#1a1a1a' }],
    anchors: true,
    onOption: (app, o) => UI.LS.set('sg.textOpt', o),
    click: (app, ui, x, y, ev, over) => {
      const hh = (over && over.hits) || ui.hitAll(x, y);
      return SG.TextUI.write(app, x, y, hh, over && over.page ? 'page' : null);
    },
  });
  tool({ id: 'trace', label: '追踪轨迹', desc: '选择一个点，它移动时会留下轨迹线', inputs: [Pe('选择要追踪的点')], run: (app, a) => app.C.exec({ op: 'trace', point: a[0] }).main });

  // ============================================================ 模板
  const TPL3 = ['cube', 'cuboid', 'prism', 'pyramid', 'rectPyramid', 'frustum', 'tetra', 'corner', 'bienao', 'qiandu', 'cylinder', 'cone', 'coneFrustum'];
  const TPL2 = ['triEq', 'triRight', 'triIso', 'square', 'rect', 'regPoly', 'parallelogram', 'rhombus', 'trapezoid'];
  for (const k of TPL3.concat(TPL2)) {
    const t = SG.Solids.T[k];
    tool({ id: 'tpl_' + k, label: t.label, desc: t.desc || '', action: true, activate: (app) => openTemplate(app, k) });
  }
  tool({
    id: 'tpl_sphere', label: '球', desc: '填半径，直接新建', action: true,
    async activate(app) {
      const r = await UI.form('球', [{ key: 'r', label: '半径', type: 'number', value: 2 }, { key: 'mode', label: '显示方式', type: 'select', value: 'shaded', options: [{ value: 'shaded', label: '立体（明暗）' }, { value: 'outline', label: '轮廓 + 赤道' }, { value: 'wire', label: '经纬线' }] }]);
      if (!r) return;
      createNew(app, '球', () => {
        const wp = app.workPlane();
        const c = app.C.addPoint({ kind: 'free', x: wp.center[0], y: wp.center[1], z: wp.center[2] + (app.work.kind === 'xy' ? r.r : 0) }, { name: app.S.freshName('O') });
        c.style.label = true;
        const s = app.C.exec({ op: 'sphere', center: c.id, radius: r.r }).main;
        app.S.map.get(s).style.mode = r.mode;
        return s;
      });
    },
  });
  tool({
    id: 'tpl_circle', label: '圆', desc: '填半径，直接新建', action: true,
    async activate(app) {
      const r = await UI.form('圆（在当前工作面内）', [{ key: 'r', label: '半径', type: 'number', value: 1.5 }]);
      if (!r) return;
      createNew(app, '圆', () => {
        const wp = app.workPlane();
        const c = app.C.addPoint({ kind: 'free', x: wp.center[0], y: wp.center[1], z: wp.center[2] }, { name: app.S.freshName('O') });
        c.style.label = true;
        return app.C.exec({ op: 'circle', center: c.id, radius: r.r, normal: wp.n }).main;
      });
    },
  });

  /**
   * 新建一个完整的图形（立体、球、圆……）。归到哪里：
   *   新建前点中了某个图形里的东西（还选中着）→ 和它是一个图形（工作面设在看得见的面上时，就画在那个面上）；
   *   点了空白处、什么都没选中 → 单独成一个图形，放在眼前的空处。
   * 画好后出现一条提示，几秒内可以一键改成另一种。make 返回新对象的 id；force：{ join: 要合并到的图形 id | null }
   */
  function createNew(app, label, make, force) {
    const S = app.S, F = app.figs, had = S.objects.some((o) => o.type !== 'param');
    const picked = app.sel.filter((id) => id !== app.fresh && S.map.has(id) && !S.isPinned(id));
    const last = picked[picked.length - 1];
    if (!force && last) F.touch(last);
    const now = F.cur(), cur = now && F.source(now.id), home = had ? (cur ? cur.id : 'f1') : null; // 新建之前的当前图形
    const join = force ? !!force.join : (!!last && !(now && now.flat)) || !had; // 截面图是平面图，立体不能建在里面
    if (force && force.join) F.setCur(force.join);
    const w = app.work;
    if (join && w.kind === 'ref') {
      S.recompute();
      const b = app.screenBox([].concat(w.ref));
      if (!b || !app.onScreen(b)) { app.setWork({ kind: 'xy', h: 0 }); UI.toast('原来的工作面不在屏幕里，这次画在底面上', '', 3500); }
    }
    const id = app.change(label, () => {
      if (join) return F.multi ? F.local(make, F.cur().id) : make();
      return F.build(() => {
        const old = app.work;
        app.work = { kind: 'xy', h: 0 }; // 单独的图形从自己的底面开始，不受原来的工作面影响
        try { return make(); } finally { app.work = old; }
      }, true).res;
    });
    if (!id) return id;
    app.select(id);
    app.fresh = id;
    app.afterTemplate(id, !join);
    if (had) note(app, label, make, join, join ? (F.cur() || {}).id || 'f1' : home);
    return id;
  }

  /** 画布上方的提示条：说明刚才默认怎么处理的，点另一个就改；几秒后或有别的改动时自己消失。items: [{ label, on, fn, off 不能点的原因 }] */
  function noteBar(app, text, items) {
    let el = document.getElementById('newnote');
    if (!el) {
      el = h('div', { id: 'newnote' });
      app.canvas.parentElement.appendChild(el);
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      app.on('change', () => { if (el._top && app.undoStack[app.undoStack.length - 1] !== el._top) el._hide(); });
    }
    const U = app.undoStack, top = U[U.length - 1];
    const hide = (el._hide = () => { clearTimeout(el._t); el.classList.add('hidden'); });
    el.innerHTML = '';
    el.append(h('span', null, text), ...items.map((x) => h('button', {
      class: x.on ? 'on' : '', disabled: !!x.off, title: x.off || '', onclick: () => {
        if (x.on) return;
        if (U[U.length - 1] !== top) { hide(); UI.toast('后面又有别的改动，不能直接改了，可以先撤销'); return; }
        hide();
        app.undo(true);
        x.fn();
      },
    }, x.label)), h('button', { class: 'x', title: '关掉提示', onclick: hide }, '✕'));
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(hide, 8000);
    el._top = top;
  }
  /** 新建后的提示：建在哪里（改的时候撤销，再按另一种方式重画） */
  function note(app, label, make, join, home) {
    const F = app.figs, to = F.list.length > 1 && app.S.fig(home) ? F.no(home) : '原来的图形';
    const go = (j) => createNew(app, label, make, { join: j ? home : null });
    noteBar(app, join ? '已建在' + to + '里' : '已单独新建', [{ label: '单独', on: !join, fn: () => go(false) }, { label: '合并到' + to, on: join, off: (app.S.fig(home) || {}).pin ? '它锁定了，先解锁才能合并' : '', fn: () => go(true) }]);
  }
  /** 切开后的提示：留下的是哪一块 */
  function cutNote(app, args, o) {
    const c = app.C.lastCut;
    if (!c) return;
    const V3 = SG.V, names = (s) => c.verts.filter((v) => v.s * s > 1e-7).map((v) => v.name);
    const label = (s) => {
      const l = names(s);
      if (l.length) return '含 ' + l.slice(0, 3).join('、') + (l.length > 3 ? '… ' : ' ') + '的一块';
      const n = V3.scale(c.n, s), x = V3.dot(app.cam.a1, n), y = V3.dot(app.cam.a2, n);
      return Math.hypot(x, y) < 0.2 ? (V3.dot(app.cam.F, n) > 0 ? '靠前的一块' : '靠后的一块') : Math.abs(y) >= Math.abs(x) * 0.6 ? (y > 0 ? '上面的一块' : '下面的一块') : x > 0 ? '右边的一块' : '左边的一块';
    };
    const side = c.side, redo = (s) => {
      const id = app.change('切开', () => app.ui.valid(() => app.C.exec({ op: 'cut', target: args[0], plane: args[1], keep: s, cap: o.cap }).main));
      if (id) { app.select(id); cutNote(app, args, o); }
    };
    const both = [1, -1].map((s) => ({ label: label(s), on: s === side, fn: () => redo(s) }));
    noteBar(app, '切开后留下：', side === 1 ? both : both.reverse());
  }

  /** 模板参数对话框 */
  async function openTemplate(app, key) {
    const t = SG.Solids.T[key];
    const fields = t.params.map((p) => ({
      key: p.key, label: p.label, value: p.def,
      type: p.options ? 'select' : 'number',
      options: p.options ? p.options({ n: 4 }) : null,
    }));
    // 正 n 棱锥的顶点位置选项随 n 变化，这里先给出常用的两项
    if (key === 'pyramid') fields.find((f) => f.key === 'apex').options = [{ value: 'center', label: '底面中心正上方（正棱锥）' }, { value: 'v0', label: '第 1 个底面顶点正上方' }];
    fields.push({ key: '_label', label: '显示顶点标签', type: 'check', value: true });
    const extra = t.desc ? h('div', { class: 'info' }, t.desc) : null;
    const r = await UI.form((t.dim === 2 ? '平面图形：' : '立体：') + t.label, fields, '创建', extra);
    if (!r) return;
    const params = {};
    for (const p of t.params) params[p.key] = r[p.key];
    createNew(app, t.label, () => {
      const res = app.C.exec({ op: 'solid', shape: key, params, frame: placementFrame(app, t, params) });
      if (r._label) for (const vid of app.S.map.get(res.main).verts) app.S.map.get(vid).style.label = true;
      return res.main;
    });
  }

  /** 新图形放在哪里：工作面上；若与已有图形重叠则向右平移 */
  function placementFrame(app, t, params) {
    const wp = app.workPlane();
    let f;
    if (app.work.kind === 'xy') {
      f = { o: V.add([0, 0, app.work.h || 0], app.S.figs.length ? app.figs.T() : [0, 0, 0]), u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] };
      if (t.dim === 2) {
        // 平面图形：局部 x 轴朝屏幕右方，y 轴朝屏幕"上"（纵深方向）
        f.u = [0, 1, 0]; f.v = [-1, 0, 0];
      }
    } else {
      // 使图形的 x 轴尽量朝向屏幕右侧
      let u = V.sub(app.cam.a1, V.scale(wp.n, V.dot(app.cam.a1, wp.n)));
      if (V.len(u) < 1e-6) u = wp.u;
      u = V.norm(u);
      let n = wp.n;
      if (t.dim === 3 && V.dot(n, app.cam.F) < 0 && app.work.kind === 'ref') n = V.neg(n);
      const v = V.cross(n, u);
      f = { o: wp.center.slice(), u, v, n };
    }
    // 避免重叠
    const fig = app.figs.cur();
    const pts = app.S.objects.filter((o) => o.type === 'point' && o.v && (!fig || app.S.figOf(o.id) === fig.id)).map((o) => o.v);
    if (pts.length && app.work.kind === 'xy') {
      const b = t.build(params);
      const local = b.pts.map((p) => SG.Solids.toWorld(f, p));
      const minNew = Math.min(...local.map((p) => p[1]));
      const maxOld = Math.max(...pts.map((p) => p[1]));
      const ovX = Math.max(...local.map((p) => p[0])) >= Math.min(...pts.map((p) => p[0])) && Math.min(...local.map((p) => p[0])) <= Math.max(...pts.map((p) => p[0]));
      if (ovX && minNew <= maxOld) f.o[1] += maxOld - minNew + 1.5;
    }
    return f;
  }

  // ============================================================ 分类
  // ---------------------------------------------------------------- 通用图形
  tool({
    id: 'cutKeep', label: '切开，只留一侧', desc: '用平面切立体、球或曲面，只留一侧（半球、球冠、斜截的圆柱、切掉一角的正方体……）；可以接着再切',
    inputs: [{ type: 'cuttable' }, PL('选择切割平面（或三个点）')],
    options: [{ key: 'keep', label: '保留', type: 'select', def: 'big', options: [{ value: 'big', label: '较大的一块' }, { value: 'above', label: '上方 / 左后方' }, { value: 'below', label: '下方 / 右前方' }] }, { key: 'cap', label: '封上切面', type: 'check', def: true }],
    run: (app, a, o) => app.C.exec({ op: 'cut', target: a[0], plane: a[1], keep: o.keep, cap: o.cap }).main,
    after: cutNote,
  });
  tool({
    id: 'takeFlat', label: '取出截面', desc: '把一个平面上的全部交线、点取出来，画成一张正对着你的平面图；它不能旋转，可以拖动，默认跟着原图变，也可以锁定内容',
    inputs: [PL('选择截面、平面或面（也可以依次点三个点）')],
    run: (app, a) => app.figs.addFlat(a[0]).id,
    after: (app, a, o, id) => { app.figs.placeFlat(app.S.map.get(id)); app.fresh = id; },
  });
  tool({
    id: 'revolveT', label: '旋转体', desc: '多边形、圆或曲线绕一条直线旋转一周（或指定角度）', inputs: [{ type: 'loop', label: '选择要旋转的多边形、圆或曲线' }, L('选择旋转轴')],
    options: [{ key: 'ang', label: '角度', type: 'number', def: 360 }],
    run: (app, a, o) => { const x = app.S.map.get(a[0]); return app.C.exec(Object.assign({ op: 'revolve', axis: a[1], angle: o.ang }, x.type === 'polygon' ? { points: x.def.pts } : { curve: a[0] })).main; },
  });
  tool({ id: 'ruledCone', label: '斜圆锥 / 任意锥面', desc: '圆、曲线或多边形上每一点都连到一个顶点', inputs: [{ type: 'loop' }, P('选择顶点（可新建）')], run: (app, a) => app.C.exec({ op: 'ruled', from: a[0], apex: a[1] }).main });
  tool({ id: 'ruledCyl', label: '斜圆柱 / 任意柱面', desc: '把圆、曲线或多边形沿两点的方向平移，扫出柱面', inputs: [{ type: 'loop' }, P('平移的起点（如底面圆心）'), P('平移到哪里（如上底面圆心）')], run: (app, a) => app.C.exec({ op: 'ruled', from: a[0], vector: [a[1], a[2]] }).main });
  tool({
    id: 'arcT', label: '圆弧 / 扇形', desc: '依次选圆心、起点、终点方向', inputs: [P('选择圆心'), P('选择起点'), P('选择终点（只取方向）')],
    options: [{ key: 'fill', label: '画成', type: 'select', def: 'none', options: [{ value: 'none', label: '圆弧' }, { value: 'sector', label: '扇形' }, { value: 'segment', label: '弓形' }] }, { key: 'large', label: '另一侧的弧', type: 'check', def: false }],
    run: (app, a, o) => app.C.exec({ op: 'arc', center: a[0], from: a[1], to: a[2], fill: o.fill === 'none' ? null : o.fill, large: o.large }).main,
  });
  tool({ id: 'curvePt', label: '曲线上的动点', desc: '在曲线上放一个可以拖动的点', inputs: [{ type: 'curve' }], run: (app, a) => app.C.exec({ op: 'pointOnCurve', curve: a[0], t: 0.3 }).main });
  const formula = (id, label, desc, title, fields, note, make) => tool({
    id, label, desc, action: true,
    async activate(app) {
      const r = await UI.form(title, fields, '创建', h('div', { class: 'info' }, note));
      if (!r) return;
      createNew(app, label, () => app.C.exec(make(r)).main);
    },
  });
  formula('curveF', '曲线（公式）', '椭圆、抛物线、螺旋线……任意参数曲线', '参数曲线', [
    { key: 'x', label: 'x =', type: 'text', value: '2cos(t)' }, { key: 'y', label: 'y =', type: 'text', value: 'sin(t)' }, { key: 'z', label: 'z =', type: 'text', value: '0' },
    { key: 't0', label: 't 从', type: 'text', value: '0' }, { key: 't1', label: 't 到', type: 'text', value: '2pi' }],
    '用参数 t 写出坐标，角度用弧度。例：椭圆 2cos(t), sin(t), 0；螺旋线 cos(t), sin(t), t/4；抛物线 t, t^2, 0（t 从 -2 到 2）。', (r) => ({ op: 'curve', x: r.x, y: r.y, z: r.z, t: [r.t0, r.t1] }));
  formula('surfF', '曲面（公式）', '椭球、圆环、抛物面、马鞍面……任意参数曲面', '参数曲面', [
    { key: 'x', label: 'x =', type: 'text', value: 'u' }, { key: 'y', label: 'y =', type: 'text', value: 'v' }, { key: 'z', label: 'z =', type: 'text', value: '(u^2-v^2)/3' },
    { key: 'u0', label: 'u 从', type: 'text', value: '-2' }, { key: 'u1', label: 'u 到', type: 'text', value: '2' }, { key: 'v0', label: 'v 从', type: 'text', value: '-2' }, { key: 'v1', label: 'v 到', type: 'text', value: '2' }],
    '用参数 u、v 写出坐标，角度用弧度。例：圆环 (2+0.6cos(v))cos(u), (2+0.6cos(v))sin(u), 0.6sin(v)，u、v 都从 0 到 2pi；椭球 2cos(u)cos(v), sin(u)cos(v), sin(v)，u 从 0 到 2pi，v 从 -pi/2 到 pi/2。', (r) => ({ op: 'surface', x: r.x, y: r.y, z: r.z, u: [r.u0, r.u1], v: [r.v0, r.v1] }));

  // ---------------------------------------------------------------- 选择
  tool({
    id: 'lassoSel', label: '圈选', desc: '画一个圈，选中圈里的全部对象；圈住整个图形后可以锁定', inputs: [],
    options: [{ key: 'pt', label: '点', type: 'check', def: true }, { key: 'ln', label: '线、圆', type: 'check', def: true }, { key: 'fc', label: '面', type: 'check', def: true }, { key: 'sd', label: '立体、球', type: 'check', def: true }],
  });
  tool({ id: 'selAll', label: '全选', desc: '选中画布上的全部对象', action: true, activate: (app) => { app.ui.setTool('select'); app.select(app.S.objects.filter((o) => !o.hidden && o.v && app.ui.pickable(o.id)).map((o) => o.id)); } });
  tool({ id: 'pinAll', label: '🔒 全部锁定', desc: '防误碰：现有的图形都点不中、转不动，之后新画的图不受影响', action: true, activate: (app) => { if (!app.S.objects.length) return UI.toast('画布上还没有图形'); app.figs.ensure(); app.figs.setPin(app.figs.list.map((f) => f.id), true); UI.toast('已全部锁定', 'ok'); } });
  tool({ id: 'unpinAll', label: '🔓 全部解锁', desc: '锁定的图形都恢复成可以选中、旋转的', action: true, activate: (app) => { const l = app.figs.list.filter((f) => f.pin); if (!l.length) return UI.toast('没有锁定的图形'); app.figs.setPin(l.map((f) => f.id), false); UI.toast('已全部解锁', 'ok'); } });

  // 图标：淡色面 + 圆头线条，被挡住的线用虚线（和画出来的图形一致）
  const pic = (vis, hid, face, more) => (face ? '<path d="' + face + '" fill="currentColor" fill-opacity=".13"/>' : '') + (hid ? '<path d="' + hid + '" fill="none" stroke="currentColor" stroke-opacity=".6" stroke-width="1.2" stroke-dasharray="1.6 2.1" stroke-linecap="round"/>' : '') + '<path d="' + vis + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' + (more || '');
  const dot = (x, y, r) => '<circle cx="' + x + '" cy="' + y + '" r="' + (r || 1.9) + '" fill="currentColor"/>';
  const OVAL = 'a7.5 2.6 0 0 1 15 0', BALL = 'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0';
  const ICONS = {
    select: pic('M5.3 4.3l13.6 5.4c.8.3.8 1.4 0 1.7l-5.4 1.9-2 5.5c-.3.8-1.4.8-1.7 0L4.2 5.4c-.3-.7.4-1.4 1.1-1.1z', '', 'M5.3 4.3l13.6 5.4c.8.3.8 1.4 0 1.7l-5.4 1.9-2 5.5c-.3.8-1.4.8-1.7 0L4.2 5.4c-.3-.7.4-1.4 1.1-1.1z'),
    point: '<circle cx="12" cy="12" r="8" fill="currentColor" fill-opacity=".12"/>' + pic('M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3', '', '', dot(12, 12, 3)),
    line: pic('M5 18.5L19 5.5', '', '', dot(5, 18.5, 2.3) + dot(19, 5.5, 2.3)),
    plane: pic('M8.2 6.5h12.3L15.8 17.5H3.5z', '', 'M8.2 6.5h12.3L15.8 17.5H3.5z', dot(12, 12, 1.4)),
    shape2d: pic('M12 4.2l8.6 14.9H3.4z', '', 'M12 4.2l8.6 14.9H3.4z'),
    solid: pic('M4 8.5h11v11H4zM4 8.5l5-4.3h11l-5 4.3M20 4.2v11l-5 4.3', 'M9 4.2v11h11M9 15.2l-5 4.3', 'M4 8.5h11v11H4z'),
    sphere: pic(BALL + 'M3.5 12a8.5 2.9 0 0 0 17 0', 'M3.5 12a8.5 2.9 0 0 1 17 0', BALL, dot(12, 12, 1.2)),
    section: pic('M12 3l8 4.4v9.2L12 21l-8-4.4V7.4zM4 7.4l8 4.4 8-4.4M12 11.8V21', '', '', '<path d="M4 13.2l8-3.4 8 3.4-8 3.8z" fill="#f59f45" fill-opacity=".5" stroke="#c96a10" stroke-width="1.3" stroke-linejoin="round"/>'),
    measure: pic('M3.6 16.4L16.4 3.6a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2L7.6 20.4a1.4 1.4 0 0 1-2 0l-2-2a1.4 1.4 0 0 1 0-2zM7.4 12.6l1.9 1.9M10.3 9.7l2.7 2.7M13.2 6.8l1.9 1.9', '', 'M3.6 16.4L16.4 3.6l4 4L7.6 20.4z'),
    text: pic('M5 7.2V5h14v2.2M12 5v14M9.2 19h5.6'),
    mark: pic('M5 4v15h15M5 13.5h5.5V19', 'M9 8.5c4 .2 6.5 2.7 7 6.5', 'M5 13.5h5.5V19H5z', dot(9, 8.5, 1.5)),
  };
  /** 选图形的菜单里，每种图形的小图 */
  const MINI = {
    cube: ICONS.solid,
    cuboid: pic('M2.5 10h13v8h-13zM2.5 10l5.5-4.500h13L15.5 10M21 5.500v8L15.5 18', 'M8 5.500v8h13M8 13.500L2.5 18', 'M2.5 10h13v8h-13z'),
    prism: pic('M4 6.500l9 3 7-4.500zM4 6.500V17l9 3.500V9.500M13 20.500l7-4.500V5', 'M4 17l16-1', 'M4 6.500l9 3v11L4 17z'),
    pyramid: pic('M12 3L3 16l7 4.500L21 16zM12 3l-2 17.5', 'M3 16l11-4 7 4M12 3l2 9', 'M12 3L3 16l7 4.500z'),
    rectPyramid: pic('M9 3L4 19.500h11l5-5zM9 3l6 16.5', 'M9 3v11.500h11M9 14.500l-5 5', 'M9 3L4 19.500h11z'),
    frustum: pic('M8 6l5 2 4-2-5-2zM8 6L3 16l8 5 10-5-4-10M13 8l-2 13', 'M3 16l10-4 8 4M12 4l1 8', 'M8 6l5 2-2 13-8-5z'),
    tetra: pic('M11 3L3 17l10 4 8-6zM11 3l2 18', 'M3 17l18-2', 'M11 3L3 17l10 4z'),
    corner: pic('M9 3L3 20l18-4z', 'M9 14V3M9 14l-6 6M9 14l12 2', 'M9 3L3 20l18-4z'),
    bienao: pic('M5 3v13l8 5 8-7zM5 3l8 18', 'M5 16l16-2', 'M5 3v13l8 5z'),
    qiandu: pic('M3 9v10.500h10.500zM3 9l7.5-5L21 14.500l-7.5 5', 'M10.5 4v10.500H21M10.5 14.500L3 19.5', 'M3 9v10.500h10.500z'),
    cylinder: pic('M4.5 6a7.5 2.6 0 1 0 15 0a7.5 2.6 0 1 0-15 0M4.5 6v12a7.5 2.6 0 0 0 15 0V6', 'M4.5 18' + OVAL, 'M4.5 6a7.5 2.6 0 0 0 15 0v12a7.5 2.6 0 0 1-15 0z'),
    cone: pic('M12 3L4.5 18a7.5 2.6 0 0 0 15 0z', 'M4.5 18' + OVAL, 'M12 3L4.5 18a7.5 2.6 0 0 0 15 0z'),
    coneFrustum: pic('M8 5a4 1.5 0 1 0 8 0a4 1.5 0 1 0-8 0M8 5L4.5 18a7.5 2.6 0 0 0 15 0L16 5', 'M4.5 18' + OVAL, 'M8 5a4 1.5 0 0 0 8 0l3.5 13a7.5 2.6 0 0 1-15 0z'),
    sphere: ICONS.sphere,
    triEq: ICONS.shape2d,
    triRight: pic('M5 4v15.500h15.500zM5 16h3.500v3.5', '', 'M5 4v15.500h15.500z'),
    triIso: pic('M12 3l6.5 17h-13z', '', 'M12 3l6.5 17h-13z'),
    square: pic('M4.5 4.500h15v15h-15z', '', 'M4.5 4.500h15v15h-15z'),
    rect: pic('M3 7h18v10.500H3z', '', 'M3 7h18v10.500H3z'),
    regPoly: pic('M7.5 4.200h9L21 12l-4.5 7.800h-9L3 12z', '', 'M7.5 4.200h9L21 12l-4.5 7.800h-9L3 12z'),
    parallelogram: pic('M7.5 6h14l-5 12h-14z', '', 'M7.5 6h14l-5 12h-14z'),
    rhombus: pic('M12 3.500l7.5 8.5-7.5 8.500L4.5 12z', '', 'M12 3.500l7.5 8.5-7.5 8.500L4.5 12z'),
    trapezoid: pic('M8 6h8l5 12H3z', '', 'M8 6h8l5 12H3z'),
    circle: pic(BALL, '', BALL, dot(12, 12, 1.5)),
  };
  const CATS = [
    { id: 'select', label: '选择', tools: ['select', 'lassoSel', 'selAll', 'pinAll', 'unpinAll'] },
    { id: 'point', label: '点', tools: ['point', 'pointCoord', 'midpoint', 'divide', 'dynOnLine', 'intersectCurve', 'intersectLL', 'intersectLP', 'footLine', 'footPlane', 'raise', 'fixedLen', 'reflect', 'reflectPlane', 'centers'] },
    { id: 'line', label: '线', tools: ['segment', 'polyline', 'lineInf', 'ray', 'footLine', 'footPlane', 'parallel', 'extend'] },
    { id: 'plane', label: '面', tools: ['polygon', 'plane3', 'planeAxis', 'planePerpLine', 'planeParallel', 'planeLinePerp', 'planeLineAngle', 'setWork', 'setViewBase'] },
    { id: 'shape2d', label: '平面图形', tools: TPL2.map((k) => 'tpl_' + k).concat(['tpl_circle']) },
    { id: 'solid', label: '立体', tools: TPL3.map((k) => 'tpl_' + k).concat(['tpl_sphere']), sub: { title: '由底面生成（平面图形、多边形都能当底面）', tools: ['extrudePrism', 'extrudeOblique', 'extrudePyramid', 'pyramidApex', 'extrudeFrustum', 'hull'] } },
    { id: 'sphere', label: '球与圆', tools: ['tpl_sphere', 'tpl_circle', 'circumSphere', 'inSphere', 'midSphere', 'circum4', 'sphereSection', 'sphereSolid', 'sphereCR', 'sphereCP', 'circleCR', 'circle3'], sub: { title: '曲线与曲面', tools: ['arcT', 'curveF', 'curvePt', 'surfF', 'ruledCone', 'ruledCyl'] } },
    { id: 'section', label: '截面折叠', tools: ['section', 'takeFlat', 'cutKeep', 'revolveT', 'fold', 'rotatePoint'] },
    { id: 'measure', label: '度量', tools: measureTools },
    { id: 'mark', label: '标注轨迹', tools: ['rightAngle', 'angleMark', 'trace'] },
    { id: 'text', label: '文字', tools: ['text'] },
  ];

  SG.Tools = { byId, CATS, ICONS, MINI, openTemplate, workRef };
})(globalThis.SG = globalThis.SG || {});
