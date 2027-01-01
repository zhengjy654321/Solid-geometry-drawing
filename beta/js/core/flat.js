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

  /** 截面图取自哪里，写给人看的 */
  function srcName(S, def) {
    if (Array.isArray(def.ref)) return '平面 ' + def.ref.map((i) => S.displayName(S.map.get(i))).join('');
    const o = S.map.get(def.ref);
    if (!o) return '';
    const p = o.parent && S.map.get(o.parent), nm = S.displayName(o);
    return ({ plane: '平面 ', circle: '圆 ' }[o.type] || (o.isSection ? '截面 ' : '面 ')) + nm + (p ? '（' + S.displayName(p) + ' 的面）' : '');
  }
  /** 原图里落在这个平面上的文字、度量 */
  function notesOn(S, objs, on, pl) {
    const flatOn = (id) => {
      const o = S.map.get(id), v = o && o.v;
      if (!v) return false;
      if (o.type === 'point') return on(v);
      if (SG.LINE_TYPES.has(o.type)) return on(v.a) && on(v.b);
      if (o.type === 'circle') return on(v.c) && V.len(V.cross(v.n, pl.n)) < 1e-6;
      if (o.type === 'sphere') return on(v.c);
      if (o.type === 'polygon') return v.pts.every(on);
      return false;
    };
    const out = [];
    for (const o of objs) {
      const st = o.style || {};
      try {
        if (o.type === 'mark' && o.def.kind === 'text') {
          if (o.def.page || !o.v.p || !on(o.v.p) || !S.deps(o).every(flatOn)) continue;
          const t = SG.TextVars ? S.withScope(S.figOf(o.id), () => SG.TextVars.render(S, o.def.text)) : o.def.text;
          out.push({ id: o.id, p: o.v.p, t: String(t), c: st.color, s: st.fontSize });
        } else if (o.type === 'measure') {
          if (!st.show || !o.v.at || !S.deps(o).every(flatOn) || (o.def.kind === 'mSphere' && (o.def.what || 'r') !== 'r')) continue;
          const f = SG.Measure.format(o.v);
          out.push({ id: o.id, p: V.addScaled(o.v.at, pl.n, pl.d - V.dot(pl.n, o.v.at)), t: (st.showName === false ? '' : S.displayName(o) + ' = ') + (o.v.unit !== 'angle' && f.exact ? f.exact : f.main), c: st.color, m: 1 });
        }
      } catch (e) { /* 这一条写不出来就不带 */ }
    }
    return out;
  }
  /** 给每个圆选半径画在哪个方向：已经有从圆心到圆上的线段就用它，否则挑离别的点、线最远的方向 */
  function radii(cs, segs, dots) {
    const used = [];
    return cs.map((c) => {
      const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]), C = [c.x, c.y], e = 1e-4 * c.r;
      let a = null;
      for (const [p, q] of segs) { const t = d(p, C) < e ? q : d(q, C) < e ? p : null; if (t && Math.abs(d(t, C) - c.r) < e) { a = Math.atan2(t[1] - c.y, t[0] - c.x); break; } }
      const had = a != null;
      if (!had) {
        const toSeg = (p, [s, q]) => { const l = d(s, q), t = Math.max(0, Math.min(1, ((p[0] - s[0]) * (q[0] - s[0]) + (p[1] - s[1]) * (q[1] - s[1])) / (l * l || 1))); return d(p, [s[0] + t * (q[0] - s[0]), s[1] + t * (q[1] - s[1])]); };
        let best = -1;
        for (let i = 0; i < 24; i++) {
          const g = ((i * 15 + 30) * Math.PI) / 180, at = (k) => [c.x + k * c.r * Math.cos(g), c.y + k * c.r * Math.sin(g)], P = [at(0.5), at(0.75), at(1)];
          const s = Math.min(0.45 * c.r, ...P.flatMap((p) => dots.filter((q) => d(q, C) > e).map((q) => d(p, q)).concat(segs.map((l) => toSeg(p, l)), used.map((q) => d(p, q)))));
          if (s > best + 1e-6) { best = s; a = g; }
        }
      }
      used.push([c.x + 0.5 * c.r * Math.cos(a), c.y + 0.5 * c.r * Math.sin(a)]);
      return Object.assign({ a, had: had || undefined }, c);
    });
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
    const rounds = []; // 图上的圆：圆心、半径
    const round = (c, r) => { if (r > eps * 10 && !rounds.some((x) => V.dist(x.c, c) < eps * 10 && Math.abs(x.r - r) < eps * 10)) rounds.push({ c, r }); };
    const circle = (c, r, st) => { round(c, r); const u = V.anyPerp(pl.n), w = V.cross(pl.n, u); line(Array.from({ length: 181 }, (_, i) => { const a = (TAU * (i % 180)) / 180; return V.add(c, V.add(V.scale(u, r * Math.cos(a)), V.scale(w, r * Math.sin(a)))); }), st); };
    const BODY = { c: '#1a1a1a', w: 1.7 };
    let region = null;
    for (const o of objs) {
      const v = o.v, st = o.style || {};
      if (o.type === 'solid' && v.curved) { const m = curvedMesh(v.curved); for (const l of slice(m.P, m.T, pl, size)) line(l, BODY);
        const q = v.curved, z = V.dot(q.n, V.sub(V.addScaled(q.c0, pl.n, -off(q.c0)), q.c0)); // 垂直于轴的截面是圆
        if (V.len(V.cross(V.norm(q.n), pl.n)) < 1e-7 && z > -eps && z < q.h + eps) round(V.addScaled(q.c0, q.n, z), q.r1 + ((q.r2 - q.r1) * z) / q.h);
      }
      else if (o.type === 'surface') { for (const l of slice(v.P, v.T, pl, size)) line(l, { c: st.color || '#1a1a1a', w: 1.7 }); }
      else if (o.type === 'sphere') { const d = off(v.c); if (Math.abs(d) < v.r - eps) circle(V.addScaled(v.c, pl.n, -d), Math.sqrt(v.r * v.r - d * d), { c: '#1a1a1a', w: 1.5 }); }
      else if (o.type === 'circle') { if (on(v.c) && V.len(V.cross(v.n, pl.n)) < 1e-6) circle(v.c, v.r, { c: st.color || '#1a1a1a', w: 1.4 }); }
      else if (o.type === 'curve') { for (const r of v.runs) if (r.every(on)) line(r, { c: st.color || '#1a1a1a', w: 1.4 }); }
      else if (SG.LINE_TYPES.has(o.type)) { if (on(v.a) && on(v.b)) line([v.a, v.b], { c: st.color || '#1a1a1a', w: o.parent ? 1.7 : 1.3, dash: st.dash === 'dashed' }); }
      else if (o.type === 'point') { if (on(v)) dots.push({ p: v, name: o.name || '', id: o.id }); }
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
    const o0 = V.add(V.addScaled(c0, pl.n, -off(c0)), V.add(V.scale(rt, mx), V.scale(up, my))); // 图的中心在原图里的位置
    return {
      f: { o: o0, x: rt, y: up }, src: srcName(S, def),
      notes: notesOn(S, objs, on, pl).map((t) => { const q = fin(t.p); return { x: q[0], y: q[1], id: t.id, t: t.t, c: t.c, s: t.s, m: t.m }; }),
      rounds: radii(rounds.map((c) => { const q = fin(c.c); return { x: q[0], y: q[1], r: c.r }; }), lines.filter((l) => l.pts.length === 2).map((l) => l.pts.map(fin)), dots.map((d) => fin(d.p))),
      lines: lines.map((l) => ({ p: l.pts.map(fin), c: l.c, w: l.w, dash: l.dash || undefined })),
      fills: fills.map((f) => ({ p: f.pts.map(fin), c: f.c, a: f.a })),
      dots: dots.map((d) => { const q = fin(d.p); return { x: q[0], y: q[1], name: d.name, id: d.id }; }),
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
    const fs = view.fontSize || 17, c = at([0, 0]), boxes = [];
    const wid = (s, z) => [...s.replace(/[_^{}]/g, '')].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.56) * z, 0);
    /** 在 (x, y) 旁边找一处不压着别的字的地方写 */
    const u = (Math.hypot(at([1, 0])[0] - c[0], at([1, 0])[1] - c[1]) || 1) / k, moved = (id) => id && o.def.shift && o.def.shift[id]; // 单独挪过的字
    const write = (x, y, text, z, st, near, mv) => {
      const L = String(text).split('\n'), w = Math.max(...L.map((t) => wid(t, z))), H = z * 1.4 * L.length, g = near || 7;
      const cost = ([X, Y]) => boxes.reduce((s, b) => s + Math.max(0, Math.min(X + w, b[2]) - Math.max(X, b[0])) * Math.max(0, Math.min(Y + H, b[3]) - Math.max(Y, b[1])), 0);
      const [X, Y] = mv ? [x + mv[0] * u, y + mv[1] * u - z * 0.7] : [[x + g, y - g - H], [x + g, y + g], [x - g - w, y - g - H], [x - g - w, y + g], [x - w / 2, y - 2 * g - H], [x - w / 2, y + 2 * g], [x + g, y - 2 * g - 2 * H], [x + g, y + 2 * g + H]].map((p) => [p, cost(p)]).reduce((m, p) => (p[1] < m[1] - 0.5 ? p : m))[0];
      boxes.push([X, Y, X + w, Y + H]);
      L.forEach((t, i) => dl.labels.push(Object.assign({ k: 'text', x: X, y: Y + z * 0.7 + i * z * 1.4, parts: SG.Renderer.parseText(t || ' '), size: z, align: 'left', id: o.id }, st)));
    };
    for (const d of data.dots) {
      const q = at([d.x, d.y]);
      if (view.showDots !== false) dl.points.push({ k: 'dot', x: q[0], y: q[1], r: 3, fill: color || '#1a1a1a' });
      if (!d.name || o.style.label === false) continue;
      let dx = q[0] - c[0], dy = q[1] - c[1];
      const l = Math.hypot(dx, dy);
      if (l < 6) { dx = 0.7; dy = 0.7; } else { dx /= l; dy /= l; }
      const mv = moved(d.id), lx = mv ? q[0] + mv[0] * u : q[0] + dx * fs * 0.85, ly = mv ? q[1] + mv[1] * u : q[1] + dy * fs * 0.85;
      boxes.push([lx - wid(d.name, fs) / 2, ly - fs * 0.6, lx + wid(d.name, fs) / 2, ly + fs * 0.6]);
      dl.labels.push({ k: 'text', x: lx, y: ly, parts: SG.Renderer.parseText(d.name), size: fs, color: '#1a1a1a', italic: true, align: 'center', id: o.id, of: d.id, nohit: !d.id });
    }
    if (o.def.radii) for (const r of data.rounds || []) {
      const p = at([r.x, r.y]), q = at([r.x + r.r * Math.cos(r.a), r.y + r.r * Math.sin(r.a)]);
      if (!r.had) dl.lines.push({ k: 'path', pts: [p, q], color: color || '#1f6fd1', width: 1.3 * lw, dash: null, z: 1 });
      if (!data.dots.some((d) => Math.hypot(d.x - r.x, d.y - r.y) < 1e-4 * r.r)) dl.points.push({ k: 'dot', x: p[0], y: p[1], r: 2.4, fill: color || '#1f6fd1' });
      write((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 'r = ' + num(r.r), fs - 2, { color: '#1f6fd1', nohit: true }, 4);
    }
    if (o.def.notes !== false) for (const t of data.notes || []) { const p = at([t.x, t.y]); write(p[0], p[1], t.t, t.m ? 13 : t.s || fs - 2, { color: t.c || '#1a1a1a', of: t.id, nohit: !t.id }, 0, moved(t.id)); }
    if (o.def.cap && source(o)) { const t = '取自 ' + source(o), z = fs - 3, p = at([0, -h]); let y = p[1] + z * 1.9; for (const b of boxes) if (b[3] > y - z && b[1] < y + z) y = b[3] + z; dl.labels.push({ k: 'text', x: p[0], y, parts: SG.Renderer.parseText(t), size: z, color: '#5a6b80', align: 'center', id: o.id, nohit: true }); }
  }
  /** 把截面图上的一个字（原图里的点名、文字、度量 id）挪到屏幕 (x, y)；只动这张截面图，原图不动 */
  function moveLabel(o, id, x, y, cam) {
    const d = o.v.data, t = d.dots.find((i) => i.id === id) || (d.notes || []).find((i) => i.id === id), at = (a, b) => cam.project([o.v.pos[0] + a, o.v.pos[1] + b, o.v.pos[2]]);
    if (!t) return;
    const p = at(o.v.k * t.x, o.v.k * t.y), z = at(0, 0), e = at(1, 0), u = Math.hypot(e[0] - z[0], e[1] - z[1]) || 1, r = (v) => Math.round(v * 1e4) / 1e4;
    o.def.shift = Object.assign({}, o.def.shift, { [id]: [r((x - p[0]) / u), r((y - p[1]) / u)] });
  }
  /** 半径写成精确值（认得出来时），否则两位小数 */
  function num(x) { const e = SG.Exact.recognize(x), d = SG.Exact.fmtNum(x, 2); return e && e.length <= 8 ? e : d; }
  const source = (o) => (o.v && o.v.data.src) || '';
  /** 这张图的轮廓在原图里的位置：{ id 原图中的对象, lines, fills }；原图已删掉时为 null */
  function origin(S, o) {
    const id = Array.isArray(o.def.ref) ? o.def.ref[0] : o.def.ref;
    if (!S.map.has(id) || !o.v) return null;
    let d = o.v.data;
    if (!d.f) { try { d = compute(S, o.def); } catch (e) { return null; } } // 以前存的、内容锁定的图
    const P = ([x, y]) => V.add(d.f.o, V.add(V.scale(d.f.x, x), V.scale(d.f.y, y)));
    return { id, lines: d.lines.filter((l) => l.w >= 1.5).map((l) => l.p.map(P)), fills: d.fills.map((f) => f.p.map(P)) };
  }

  SG.Flat = { compute, draw, moveLabel, source, origin, num, nodes, corners, scale };
})(globalThis.SG = globalThis.SG || {});
