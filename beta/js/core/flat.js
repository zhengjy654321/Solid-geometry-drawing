/*
 * 取出的截面图：把某个平面上的全部交线（立体、球、曲面被它截得的线，以及落在这个平面上的线段、圆、点）
 * 画成一张平面图，自成一个图形，正对屏幕、不能旋转。
 *   def = { kind:'flat', ref 平面, up 图中朝上的方向（空间向量）, sgn 从哪一侧看, pos 位置, lock 锁定内容, data 图的内容 }
 * 没有锁定时，每次重新计算后按原图更新 data；锁定或原图被删掉后保留最后的样子。
 */
(function (SG) {
  'use strict';
  const { V, G } = SG;
  const TAU = Math.PI * 2;

  SG.registerKind('flat', { type: 'flat', deps: () => [], eval: (d) => ({ pos: d.pos, k: d.k || 1, data: d.data || { lines: [], fills: [], dots: [], w: 0, h: 0 } }) });

  /** 去掉共线的多余点 */
  function simplify(p, tol) {
    if (p.length < 3) return p;
    const closed = V.dist(p[0], p[p.length - 1]) < tol;
    if (closed) { // 从离起点最远处断开，两半分别化简
      let k = 0, b = 0;
      p.forEach((q, i) => { const d = V.dist(q, p[0]); if (d > b) { b = d; k = i; } });
      if (!k) return p;
      return simplify(p.slice(0, k + 1), tol).concat(simplify(p.slice(k), tol).slice(1));
    }
    let k = 0, b = 0;
    for (let i = 1; i < p.length - 1; i++) { const d = G.distPointLine(p[i], p[0], p[p.length - 1]); if (d > b) { b = d; k = i; } }
    return b <= tol ? [p[0], p[p.length - 1]] : simplify(p.slice(0, k + 1), tol).concat(simplify(p.slice(k), tol).slice(1));
  }
  /** 三角网格被平面截得的折线。恰好有棱落在平面上时也算 */
  function slice(P, T, pl, size) {
    const eps = 1e-7 * size, s0 = P.map((p) => { const d = V.dot(pl.n, p) - pl.d; return Math.abs(d) < eps ? 0 : d; });
    const Q = [], segs = [];
    for (const z of [1, -1]) {
      const s = s0.map((d) => d || z * 1e-300);
      for (const t of T) {
        const on = [];
        for (let i = 0; i < 3; i++) { const a = t[i], b = t[(i + 1) % 3]; if (s[a] > 0 !== s[b] > 0) on.push(s0[a] === 0 ? P[a] : s0[b] === 0 ? P[b] : V.lerp(P[a], P[b], s0[a] / (s0[a] - s0[b]))); }
        if (on.length === 2 && V.dist(on[0], on[1]) > eps) segs.push([Q.push(on[0]) - 1, Q.push(on[1]) - 1]);
      }
    }
    return SG.Shapes.weld(segs, Q, size).map((l) => simplify(l, 3e-5 * size));
  }
  /** 圆柱、圆锥、圆台的细网格 */
  function curvedMesh(q) {
    const n = 360, P = [q.c0, V.addScaled(q.c0, q.n, q.h)], T = [], top = q.r2 > 1e-9;
    const ring = (z, r) => { const b = P.length; for (let i = 0; i < n; i++) { const a = (TAU * i) / n; P.push(V.add(V.addScaled(q.c0, q.n, z), V.add(V.scale(q.u, r * Math.cos(a)), V.scale(q.v, r * Math.sin(a))))); } return b; };
    const a = ring(0, q.r1), b = top ? ring(q.h, q.r2) : 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      T.push([0, a + i, a + j]);
      if (top) T.push([1, b + i, b + j], [a + i, a + j, b + j], [a + i, b + j, b + i]); else T.push([a + i, a + j, 1]);
    }
    return { P, T };
  }

  /** 平面 ref 上的全部图形，坐标以图的中心为原点（x 向右、y 向上） */
  function compute(S, def) {
    const first = Array.isArray(def.ref) ? def.ref[0] : def.ref;
    if (!S.map.has(first)) throw new Error('原来的平面已经删除');
    const pl = S.ctx.plane(def.ref), fig = S.figOf(first), multi = S.figs.length > 0;
    const hid = (o) => o.hidden || (o.parent && (S.map.get(o.parent) || {}).hidden);
    const objs = S.objects.filter((o) => o.v && !o.err && !hid(o) && o.type !== 'flat' && (!multi || S.figOf(o.id) === fig));
    // 尺寸：用来定误差
    const all = [];
    for (const o of objs) { if (o.type === 'point') all.push(o.v); if (o.type === 'sphere') all.push(V.add(o.v.c, [o.v.r, 0, 0]), V.add(o.v.c, [-o.v.r, 0, 0])); if (o.type === 'surface') all.push(...o.v.P); }
    if (!all.length) throw new Error('平面上没有可以取出的图形');
    const c0 = V.centroid(all), size = Math.max(1e-3, ...all.map((p) => V.dist(p, c0))) * 2, eps = 1e-6 * size;
    const off = (p) => V.dot(pl.n, p) - pl.d, on = (p) => Math.abs(off(p)) < eps;
    const lines = [], fills = [], dots = [], seen = new Map();
    const key = (p) => p.map((x) => Math.round(x / (eps * 20))).join();
    const line = (pts, st) => {
      if (pts.length < 2) return;
      if (pts.length === 2) { // 相邻的面共用的线只画一次
        if (V.dist(pts[0], pts[1]) < eps * 10) return;
        const k = [key(V.sub(pts[0], c0)), key(V.sub(pts[1], c0))].sort().join('|'), old = seen.get(k);
        if (old) { if (st.w > old.w) old.w = st.w; if (st.c && st.c !== '#1a1a1a') old.c = st.c; return; }
        const l = Object.assign({ pts }, st); seen.set(k, l); lines.push(l); return;
      }
      lines.push(Object.assign({ pts }, st));
    };
    const circle = (c, r, st) => { const u = V.anyPerp(pl.n), w = V.cross(pl.n, u); line(Array.from({ length: 181 }, (_, i) => { const a = (TAU * (i % 180)) / 180; return V.add(c, V.add(V.scale(u, r * Math.cos(a)), V.scale(w, r * Math.sin(a)))); }), st); };
    const BODY = { c: '#1a1a1a', w: 1.7 };
    let region = null;
    for (const o of objs) {
      const v = o.v, st = o.style || {};
      if (o.type === 'solid' && v.curved) { const m = curvedMesh(v.curved); for (const l of slice(m.P, m.T, pl, size)) line(l, BODY); }
      else if (o.type === 'surface') { for (const l of slice(v.P, v.T, pl, size)) line(l, { c: st.color || '#1a1a1a', w: 1.7 }); }
      else if (o.type === 'sphere') { const d = off(v.c); if (Math.abs(d) < v.r - eps) circle(V.addScaled(v.c, pl.n, -d), Math.sqrt(v.r * v.r - d * d), { c: '#1a1a1a', w: 1.5 }); }
      else if (o.type === 'circle') { if (on(v.c) && V.len(V.cross(v.n, pl.n)) < 1e-6) circle(v.c, v.r, { c: st.color || '#1a1a1a', w: 1.4 }); }
      else if (o.type === 'curve') { for (const r of v.runs) if (r.every(on)) line(r, { c: st.color || '#1a1a1a', w: 1.4 }); }
      else if (SG.LINE_TYPES.has(o.type)) { if (on(v.a) && on(v.b)) line([v.a, v.b], { c: st.color || '#1a1a1a', w: o.parent ? 1.7 : 1.3, dash: st.dash === 'dashed' }); }
      else if (o.type === 'point') { if (on(v)) dots.push({ p: v, name: o.name || '' }); }
      else if (o.type === 'polygon') {
        const P = v.pts;
        if (P.every(on)) {
          if (st.fill && (!region || o.isSection)) region = { pts: P, c: st.fillColor, a: st.fillOpacity };
          if (v.curve) { if (!objs.some((x) => x.type === 'solid' && x.id === o.def.solid)) line(simplify(P.concat([P[0]]), 3e-5 * size), BODY); }
          else P.forEach((p, i) => line([p, P[(i + 1) % P.length]], { c: '#1a1a1a', w: o.isSection || o.parent ? 1.7 : 1.3 }));
          continue;
        }
        const dir = V.cross(v.plane.n, pl.n);
        if (V.len(dir) < 1e-9) continue;
        const cut = [];
        P.forEach((a, i) => { const b = P[(i + 1) % P.length], x = off(a), y = off(b); if (Math.abs(x) < eps) cut.push(a); else if (Math.abs(y) >= eps && x > 0 !== y > 0) cut.push(V.lerp(a, b, x / (x - y))); });
        cut.sort((a, b) => V.dot(dir, a) - V.dot(dir, b));
        for (let i = 0; i + 1 < cut.length; i++) if (V.dist(cut[i], cut[i + 1]) > eps * 10 && G.pointInPolygon3(V.mid(cut[i], cut[i + 1]), P, v.plane)) line([cut[i], cut[i + 1]], { c: o.parent ? '#1a1a1a' : '#5a6b80', w: o.parent ? 1.7 : 1.2 });
      } else if (o.type === 'mark' && o.def.kind === 'rightAngle' && [v.a, v.o, v.b].every(on)) {
        const s = Math.min(size * 0.035, 0.3 * V.dist(v.a, v.o), 0.3 * V.dist(v.b, v.o)), a = V.scale(V.norm(V.sub(v.a, v.o)), s), b = V.scale(V.norm(V.sub(v.b, v.o)), s);
        line([V.add(v.o, a), V.add(V.add(v.o, a), b), V.add(v.o, b)], { c: st.color || '#1a1a1a', w: 1.1 });
      }
    }
    if (!lines.length) throw new Error('这个平面没有截到任何图形');
    // 图中的方向：up 投影到平面内为"上"，从 sgn 一侧看
    const n = V.scale(pl.n, def.sgn || 1);
    let up = V.sub(def.up, V.scale(n, V.dot(def.up, n)));
    if (V.len(up) < 1e-4) up = V.sub([0, 1, 0], V.scale(n, n[1]));
    if (V.len(up) < 1e-4) up = V.anyPerp(n);
    up = V.norm(up);
    const rt = V.cross(up, n);
    const to = (p) => [V.dot(rt, V.sub(p, c0)), V.dot(up, V.sub(p, c0))];
    if (!region) { // 没有现成的截面多边形：给最大的一圈立体截线填上淡色
      const area = (l) => { const q = l.pts.map(to); return Math.abs(q.reduce((s, a, i) => { const b = q[(i + 1) % q.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0)) / 2; };
      const l = lines.filter((x) => x.w === 1.7 && x.pts.length > 3 && V.dist(x.pts[0], x.pts[x.pts.length - 1]) < eps * 10).sort((a, b) => area(b) - area(a))[0];
      if (l) region = { pts: l.pts, c: '#f5a623', a: 0.2 };
    }
    if (region) fills.push(region);
    const xy = lines.flatMap((l) => l.pts.map(to)), X = xy.map((q) => q[0]), Y = xy.map((q) => q[1]);
    const x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const r = (x) => Math.round(x * 1e7) / 1e7, fin = (p) => { const q = to(p); return [r(q[0] - mx), r(q[1] - my)]; };
    return {
      lines: lines.map((l) => ({ p: l.pts.map(fin), c: l.c, w: l.w, dash: l.dash || undefined })),
      fills: fills.map((f) => ({ p: f.pts.map(fin), c: f.c, a: f.a })),
      dots: dots.map((d) => { const q = fin(d.p); return { x: q[0], y: q[1], name: d.name }; }),
      w: x1 - x0, h: y1 - y0,
    };
  }

  // 每次重新计算之后更新没有锁定的截面图
  const P = SG.Scene.prototype, base = P.recompute;
  P.recompute = function () {
    base.call(this);
    for (const o of this.objects) {
      if (o.type !== 'flat' || o.def.lock || !o.v) continue;
      try { o.def.data = compute(this, o.def); o.v.data = o.def.data; o.def.lost = undefined; } catch (e) { o.def.lost = e.message; }
    }
  };

  /** 图上可以吸附的位置：点、线段端点 */
  const nodes = (o) => o.v.data.dots.map((d) => [d.x, d.y]).concat(o.v.data.lines.filter((l) => l.p.length <= 8).flatMap((l) => l.p)).map(([x, y]) => [o.v.pos[0] + o.v.k * x, o.v.pos[1] + o.v.k * y, o.v.pos[2]]);
  /** 四个角 */
  const corners = (o) => { const { pos: p, data: d, k } = o.v; return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [p[0] + (a * k * d.w) / 2, p[1] + (b * k * d.h) / 2, p[2]]); };
  /** 单独放大缩小（1 为与原图一样大）；画在图上的点跟着一起缩放 */
  function scale(S, o, k) {
    k = Math.max(0.1, Math.min(10, k));
    const r = k / (o.def.k || 1), c = o.def.pos, f = (p) => p.map((x, i) => c[i] + (x - c[i]) * (i < 2 ? r : 1));
    for (const q of S.objects) {
      if (q.fig !== o.fig || q === o) continue;
      if (q.def.kind === 'free') [q.def.x, q.def.y, q.def.z] = f([q.def.x, q.def.y, q.def.z]);
      if (q.def.kind === 'text' && q.def.pos && !q.def.page) q.def.pos = f(q.def.pos);
    }
    o.def.k = k;
  }

  /** 画到显示列表里 */
  function draw(o, dl, P2, view, color) {
    const { pos, data, k } = o.v, at = ([x, y]) => P2([pos[0] + k * x, pos[1] + k * y, pos[2]]), lw = view.lineScale || 1;
    for (const f of data.fills) dl.fills.push({ k: 'poly', pts: f.p.map(at), fill: color || f.c, alpha: color ? 0.22 : f.a, z: -1e9 });
    for (const l of data.lines) {
      const pts = l.p.map(at);
      dl.lines.push({ k: 'path', pts, color: color || l.c, width: (l.w + (color ? 0.8 : 0)) * lw, dash: l.dash ? [5 * lw, 4 * lw] : null, z: 1 });
      dl.hits.lines.push({ id: o.id, pts });
    }
    const w = data.w / 2, h = data.h / 2;
    dl.hits.faces.push({ id: o.id, poly: [[-w, -h], [w, -h], [w, h], [-w, h]].map(at), z: -1e9 });
    const fs = view.fontSize || 17, c = at([0, 0]);
    for (const d of data.dots) {
      const q = at([d.x, d.y]);
      if (view.showDots !== false) dl.points.push({ k: 'dot', x: q[0], y: q[1], r: 3, fill: color || '#1a1a1a' });
      if (!d.name || o.style.label === false) continue;
      let dx = q[0] - c[0], dy = q[1] - c[1];
      const l = Math.hypot(dx, dy);
      if (l < 6) { dx = 0.7; dy = 0.7; } else { dx /= l; dy /= l; }
      dl.labels.push({ k: 'text', x: q[0] + dx * fs * 0.85, y: q[1] + dy * fs * 0.85, parts: SG.Renderer.parseText(d.name), size: fs, color: '#1a1a1a', italic: true, align: 'center', id: o.id });
    }
  }

  SG.Flat = { compute, draw, nodes, corners, scale };
})(globalThis.SG = globalThis.SG || {});
