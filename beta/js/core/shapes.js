/*
 * 通用图形：公式曲线 / 曲面、圆弧扇形、旋转体、直纹面、切割（只留一侧）、任意多面体。
 * 曲线 curve：v = { runs: [[点…]…], at(s∈[0,1]), closed, region }
 * 曲面 surface：v = { P 顶点, N 顶点法向, T 三角形, E 棱线（折线）, iso 参数网格线, size }
 * 全部随所依赖的点、线、面实时变化；曲面之间可以继续切割，因此半球、球冠、球瓣、斜截圆柱等都由基本操作组合得到。
 */
(function (SG) {
  'use strict';
  const { V, G } = SG;
  const reg = SG.registerKind;
  const D2R = Math.PI / 180, TAU = 2 * Math.PI;
  const refs = (r) => (r == null ? [] : Array.isArray(r) ? r : [r]).filter((x) => typeof x === 'string');

  // ================================================================ 公式
  const FN = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10, sign: Math.sign, floor: Math.floor, sind: (x) => Math.sin(x * D2R), cosd: (x) => Math.cos(x * D2R), tand: (x) => Math.tan(x * D2R), cotd: (x) => 1 / Math.tan(x * D2R), asind: (x) => Math.asin(x) / D2R, acosd: (x) => Math.acos(x) / D2R, atand: (x) => Math.atan(x) / D2R, min: Math.min, max: Math.max, pow: Math.pow, mod: (a, b) => ((a % b) + b) % b,
  };
  const cache = new Map();
  /** 编译算式为函数 f(env)；支持 + - * / ^、括号、常用函数、pi、e、变量，以及 2u、3(x+1) 这样的省略乘号 */
  function compile(src) {
    if (typeof src === 'number') return () => src;
    const s = String(src).replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\*\*/g, '^');
    if (cache.has(s)) return cache.get(s);
    const tk = s.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[A-Za-z_]\w*|[-+*/^(),]|\S/g) || [];
    let i = 0;
    const bad = (m) => { throw new Error('算式“' + src + '”有误：' + m); };
    const expr = () => { let a = term(); while (tk[i] === '+' || tk[i] === '-') { const op = tk[i++], l = a, r = term(); a = op === '+' ? (e) => l(e) + r(e) : (e) => l(e) - r(e); } return a; };
    const term = () => {
      let a = unary();
      for (;;) {
        const op = tk[i];
        if (op === '*' || op === '/') { i++; const l = a, r = unary(); a = op === '*' ? (e) => l(e) * r(e) : (e) => l(e) / r(e); }
        else if (op && (/^[A-Za-z_(]/.test(op) || /^[\d.]/.test(op))) { const l = a, r = power(); a = (e) => l(e) * r(e); }
        else return a;
      }
    };
    const unary = () => { if (tk[i] === '-') { i++; const r = unary(); return (e) => -r(e); } if (tk[i] === '+') { i++; return unary(); } return power(); };
    const power = () => { const a = atom(); if (tk[i] === '^') { i++; const b = unary(); return (e) => Math.pow(a(e), b(e)); } return a; };
    const atom = () => {
      const t = tk[i++];
      if (t == null) bad('不完整');
      if (/^[\d.]/.test(t)) { const v = parseFloat(t); return () => v; }
      if (t === '(') { const a = expr(); if (tk[i++] !== ')') bad('括号不配对'); return a; }
      if (/^[A-Za-z_]/.test(t)) {
        if (tk[i] === '(' && FN[t]) {
          i++;
          const as = [];
          if (tk[i] !== ')') { as.push(expr()); while (tk[i] === ',') { i++; as.push(expr()); } }
          if (tk[i++] !== ')') bad('括号不配对');
          const f = FN[t];
          return (e) => f(...as.map((a) => a(e)));
        }
        if (FN[t]) { const f = FN[t], a = power(); return (e) => f(a(e)); } // sin u
        if (t === 'pi') return () => Math.PI;
        return (e) => { if (Object.prototype.hasOwnProperty.call(e, t)) return +e[t]; if (t === 'e') return Math.E; throw new Error('算式“' + src + '”中有未知的量 ' + t); };
      }
      return bad('不认识 “' + t + '”');
    };
    const f = expr();
    if (i < tk.length) bad('多余的 “' + tk[i] + '”');
    if (cache.size > 2000) cache.clear();
    cache.set(s, f);
    return f;
  }
  const num = (x, env) => compile(x)(env || {});

  // ================================================================ 局部坐标系：origin 点、axis（两点或平面法向）作 z 轴、xdir 点确定 x 轴方向
  const frameDeps = (d) => refs(d.origin).concat(refs(d.axis)).concat(refs(d.xdir));
  function frameOf(d, c) {
    const o = d.origin ? c.pt(d.origin) : d.o || [0, 0, 0];
    let n = [0, 0, 1], u = [1, 0, 0];
    if (d.axis) {
      n = Array.isArray(d.axis) && d.axis.length === 2 ? V.sub(c.pt(d.axis[1]), c.pt(d.axis[0])) : c.plane(d.axis).n;
      if (V.len(n) < 1e-9) throw new Error('轴的两点重合');
      n = V.norm(n);
      u = G.niceBasis(n).u;
    }
    if (d.xdir) {
      let w = V.sub(c.pt(d.xdir), o);
      w = V.sub(w, V.scale(n, V.dot(w, n)));
      if (V.len(w) > 1e-9) u = V.norm(w);
    }
    const v = V.cross(n, u);
    return (x, y, z) => V.add(o, V.add(V.scale(u, x), V.add(V.scale(v, y), V.scale(n, z))));
  }
  const varParams = (d) => Object.keys(d.vars || {}).map((k) => ({ key: ['vars', k], label: k, step: 0.1 }));

  // ================================================================ 曲线
  function curveVal(runs, at, closed, region) {
    runs = runs.filter((r) => r.length > 1);
    if (!runs.length) throw new Error('曲线上没有有效的点');
    return { runs, at, closed: !!closed, region: region || null };
  }
  reg('curveF', {
    type: 'curve',
    deps: frameDeps,
    eval: (d, c) => {
      const F = frameOf(d, c), X = compile(d.x || 0), Y = compile(d.y || 0), Z = compile(d.z || 0);
      const env = Object.assign({}, d.vars), a = num(d.t0, env), b = num(d.t1, env);
      const at = (s) => { const e = Object.assign({}, env, { t: a + (b - a) * s }); return F(X(e), Y(e), Z(e)); };
      const n = Math.min(1200, Math.max(40, d.n || 160)), runs = [[]];
      for (let i = 0; i <= n; i++) { const p = at(i / n); if (p.every((x) => Math.abs(x) < 1e6)) runs[runs.length - 1].push(p); else if (runs[runs.length - 1].length) runs.push([]); }
      const r = runs[0], closed = runs.length === 1 && r.length > 2 && V.dist(r[0], r[r.length - 1]) < 1e-6 * (1 + V.len(r[0]));
      return curveVal(runs, at, closed, d.fill ? r : null);
    },
    params: (d) => varParams(d).concat([{ key: ['t0'], label: 't 起', step: 0.1 }, { key: ['t1'], label: 't 止', step: 0.1 }].filter((p) => typeof d[p.key[0]] === 'number')),
  });
  /** 圆弧：以 c 为圆心，从 a 起，到射线 cb 上；fill: sector 扇形 / segment 弓形 */
  reg('arc', {
    type: 'curve',
    deps: (d) => [d.c, d.a, d.b].concat(refs(d.plane)),
    eval: (d, c) => {
      const O = c.pt(d.c), A = c.pt(d.a), B = c.pt(d.b), r = V.dist(O, A);
      if (r < 1e-9) throw new Error('圆弧的端点与圆心重合');
      const u = V.norm(V.sub(A, O)), w = V.sub(B, O);
      let v = V.sub(w, V.scale(u, V.dot(w, u)));
      if (V.len(v) < 1e-9) { if (!d.plane) throw new Error('圆心与两端点共线，请指定圆弧所在平面'); v = V.cross(c.plane(d.plane).n, u); }
      v = V.norm(v);
      let ang = Math.atan2(V.dot(w, v), V.dot(w, u));
      if (ang < 0) ang += TAU;
      if (d.large) ang -= TAU;
      const at = (s) => V.add(O, V.add(V.scale(u, r * Math.cos(ang * s)), V.scale(v, r * Math.sin(ang * s))));
      const n = Math.max(16, Math.ceil((Math.abs(ang) / TAU) * 120)), pts = Array.from({ length: n + 1 }, (_, i) => at(i / n));
      const val = curveVal([pts], at, false, d.fill === 'sector' ? [O].concat(pts) : d.fill ? pts : null);
      if (d.fill === 'sector') val.runs.push([pts[pts.length - 1], O, pts[0]]);
      else if (d.fill) val.runs.push([pts[pts.length - 1], pts[0]]);
      return val;
    },
  });
  /** 曲线上的点：t 从 0（起点）到 1（终点） */
  reg('onCurve', {
    type: 'point',
    deps: (d) => [d.curve],
    eval: (d, c) => { const p = c.val(d.curve).at(Math.max(0, Math.min(1, d.t))); if (!p.every(isFinite)) throw new Error('该处没有定义'); return p; },
    params: () => [{ key: 't', label: '曲线上的位置 t', min: 0, max: 1, step: 0.005 }],
    draggable: true,
  });

  // ================================================================ 网格
  class Mesh {
    constructor() { this.P = []; this.N = []; this.T = []; this.E = []; this.iso = []; this.poles = []; }
    /** 加一片：rows[i][j] 为点；同一片内重合的点合并并取平均法向（光滑），不同片之间保留棱 */
    patch(rows) {
      const base = new Map(), id = [], sc = 1e-7 * (1 + Math.max(...rows.flat().map((p) => Math.abs(p[0]) + Math.abs(p[1]) + Math.abs(p[2]))));
      // 整行（列）缩成一点（锥尖、球极）时不合并，否则锥尖的轮廓会被抹圆
      const near = (a, b) => V.dist(a, b) < sc, nr = rows.length - 1, nc = rows[0].length - 1;
      const pr = rows.map((r) => r.every((p) => near(p, r[0]))), pc = rows[0].map((_, j) => rows.every((r) => near(r[j], rows[0][j])));
      const wj = rows.every((r) => near(r[0], r[nc])), wi = rows[0].every((p, j) => near(p, rows[nr][j]));
      const groups = new Map();
      const put = (p, i0, j0) => { let k = p.map((x) => Math.round(x / sc)).join(); if (pr[i0]) k += 'r' + (wj && j0 === nc ? 0 : j0); else if (pc[j0]) k += 'c' + (wi && i0 === nr ? 0 : i0); const pole = pr[i0] ? 'r' + i0 : pc[j0] ? 'c' + j0 : null; let i = base.get(k); if (i == null) { i = this.P.length; base.set(k, i); this.P.push(p); this.N.push([0, 0, 0]); if (pole) { let g = groups.get(pole); if (!g) { groups.set(pole, (g = [])); this.poles.push(g); } g.push(i); } } return i; };
      rows.forEach((r, i) => id.push(r.map((p, j) => put(p, i, j))));
      const tri = (a, b, c) => {
        if (a === b || b === c || a === c) return;
        const n = V.cross(V.sub(this.P[b], this.P[a]), V.sub(this.P[c], this.P[a]));
        if (V.len(n) < 1e-14) return;
        this.T.push([a, b, c]);
        for (const i of [a, b, c]) this.N[i] = V.add(this.N[i], n);
      };
      for (let i = 0; i + 1 < id.length; i++) for (let j = 0; j + 1 < id[i].length; j++) { const a = id[i][j], b = id[i + 1][j], c = id[i + 1][j + 1], e = id[i][j + 1]; tri(a, b, c); tri(a, c, e); }
      return this;
    }
    /** 平面区域（顶点依次给出，可以凹） */
    cap(loop) {
      const pts = loop.slice();
      if (pts.length > 1 && V.dist(pts[0], pts[pts.length - 1]) < 1e-9) pts.pop();
      const pl = G.planePoly(pts);
      if (!pl) return this;
      const q = pts.map((p) => [V.dot(V.sub(p, pl.o), pl.u), V.dot(V.sub(p, pl.o), pl.v)]), b = this.P.length;
      pts.forEach((p) => { this.P.push(p); this.N.push(pl.n); });
      for (const t of earcut(q)) this.T.push(t.map((i) => i + b));
      return this;
    }
    done() {
      if (!this.T.length) throw new Error('没有得到曲面（范围或位置可能不对）');
      this.N = this.N.map((n) => (V.len(n) > 1e-14 ? V.norm(n) : [0, 0, 1]));
      // 缩成一点处：法向相差很大是锥尖（轮廓线要一直画到尖上），否则是光滑的极点（取平均）
      const tip = [];
      for (const g of this.poles) {
        const m = g.reduce((a, i) => V.add(a, this.N[i]), [0, 0, 0]), l = V.len(m);
        if (l > 1e-9 && g.every((i) => V.dot(this.N[i], m) / l > 0.9)) g.forEach((i) => { this.N[i] = V.scale(m, 1 / l); }); else g.forEach((i) => { tip[i] = true; });
      }
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const p of this.P) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
      return { P: this.P, N: this.N, T: this.T, tip, E: this.E.filter((e) => e.length > 1), iso: this.iso, size: V.dist(lo, hi), cen: V.mid(lo, hi) };
    }
  }
  /** 简单多边形三角剖分（耳切法） */
  function earcut(q) {
    let area = 0;
    q.forEach((p, i) => { const r = q[(i + 1) % q.length]; area += p[0] * r[1] - r[0] * p[1]; });
    const idx = q.map((_, i) => i), out = [];
    if (area < 0) idx.reverse();
    const cr = (a, b, c) => (q[b][0] - q[a][0]) * (q[c][1] - q[a][1]) - (q[b][1] - q[a][1]) * (q[c][0] - q[a][0]);
    let guard = 0;
    while (idx.length > 3 && guard++ < 5000) {
      let ok = false;
      for (let i = 0; i < idx.length; i++) {
        const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length], k = cr(a, b, c);
        if (k < 0) continue;
        if (k > 1e-14 && idx.some((m) => m !== a && m !== b && m !== c && cr(a, b, m) > 0 && cr(b, c, m) > 0 && cr(c, a, m) > 0)) continue;
        if (k > 1e-14) out.push([a, b, c]);
        idx.splice(i, 1); ok = true;
        break;
      }
      if (!ok) idx.splice(0, 1);
    }
    if (idx.length === 3) out.push(idx.slice());
    return out;
  }
  const lineLen = (r) => r.reduce((s, p, i) => (i ? s + V.dist(p, r[i - 1]) : 0), 0);
  const col = (rows, j) => rows.map((r) => r[j]);
  /** 参数曲面的一片：加入边界棱与参数网格线 */
  function addPatch(m, rows, iso) {
    m.patch(rows);
    const nr = rows.length - 1, nc = rows[0].length - 1, big = 1e-6 * (1 + Math.max(lineLen(rows[0]), lineLen(col(rows, 0)), lineLen(rows[nr >> 1])));
    const same = (a, b) => a.every((p, i) => V.dist(p, b[i]) < big);
    const edge = (a) => { if (lineLen(a) > big * 10) m.E.push(a); };
    if (!same(rows[0], rows[nr])) { edge(rows[0]); edge(rows[nr]); }
    const c0 = col(rows, 0), c1 = col(rows, nc);
    if (!same(c0, c1)) { edge(c0); edge(c1); }
    if (iso) {
      for (let i = 1; i < 8; i++) { const k = Math.round((nr * i) / 8); if (k > 0 && k < nr) m.iso.push(rows[k]); }
      for (let j = 1; j < 8; j++) { const k = Math.round((nc * j) / 8); if (k > 0 && k < nc) m.iso.push(col(rows, k)); }
    }
  }

  // ================================================================ 曲面
  reg('surfF', {
    type: 'surface',
    deps: frameDeps,
    eval: (d, c) => {
      const F = frameOf(d, c), X = compile(d.x || 0), Y = compile(d.y || 0), Z = compile(d.z || 0), env = Object.assign({}, d.vars);
      const u0 = num(d.u[0], env), u1 = num(d.u[1], env), v0 = num(d.v[0], env), v1 = num(d.v[1], env), nu = Math.min(120, d.nu || 48), nv = Math.min(120, d.nv || 28);
      const rows = [];
      for (let i = 0; i <= nu; i++) {
        const row = [];
        for (let j = 0; j <= nv; j++) {
          const e = Object.assign({}, env, { u: u0 + ((u1 - u0) * i) / nu, v: v0 + ((v1 - v0) * j) / nv }), p = F(X(e), Y(e), Z(e));
          if (!p.every((x) => Math.abs(x) < 1e6)) throw new Error('曲面在 u=' + e.u.toFixed(2) + ', v=' + e.v.toFixed(2) + ' 处没有定义，请缩小参数范围');
          row.push(p);
        }
        rows.push(row);
      }
      const m = new Mesh();
      addPatch(m, rows, true);
      return m.done();
    },
    params: varParams,
  });
  /** 从线、圆、曲线、多边形取样；返回若干光滑段 [[点…]…] 及是否闭合 */
  function sampleRef(c, ref, n) {
    const o = c.scene.map.get(ref), v = c.val(ref);
    if (o.type === 'circle') return { parts: [Array.from({ length: n + 1 }, (_, i) => { const a = (TAU * i) / n; return V.add(v.c, V.add(V.scale(v.u, v.r * Math.cos(a)), V.scale(v.v, v.r * Math.sin(a)))); })], closed: true };
    if (o.type === 'curve') return { parts: [Array.from({ length: n + 1 }, (_, i) => v.at(i / n))], closed: v.closed };
    if (o.type === 'polygon') return { parts: v.pts.map((p, i) => [p, v.pts[(i + 1) % v.pts.length]]), closed: true };
    if (SG.LINE_TYPES.has(o.type)) return { parts: [[v.a, v.b]], closed: false };
    throw new Error('需要圆、曲线、线段或多边形');
  }
  /** 旋转体：平面图形（点列 pts 或曲线 curve）绕直线 ab 旋转 ang 度 */
  reg('revolve', {
    type: 'surface',
    deps: (d) => (d.pts || []).concat(refs(d.curve)).concat([d.a, d.b]),
    eval: (d, c) => {
      const A = c.pt(d.a), k = V.norm(V.sub(c.pt(d.b), A));
      if (V.len(k) < 0.5) throw new Error('旋转轴的两点重合');
      const ang = Math.max(-360, Math.min(360, d.ang)) * D2R, full = Math.abs(Math.abs(d.ang) - 360) < 1e-6, n = Math.max(8, Math.ceil(56 * Math.abs(ang) / TAU));
      const rot = (p, i) => V.rotate(p, A, k, (ang * i) / n), dist = (p) => { const w = V.sub(p, A); return V.len(V.sub(w, V.scale(k, V.dot(w, k)))); };
      let parts, closed;
      if (d.curve) { const s = sampleRef(c, d.curve, 40); parts = s.parts; closed = s.closed; }
      else { const P = d.pts.map((id) => c.pt(id)); closed = !!d.closed && P.length > 2; parts = P.map((p, i) => [p, P[(i + 1) % P.length]]).slice(0, closed ? P.length : P.length - 1); }
      const all = parts.flat(), eps = 1e-7 * (1 + Math.max(...all.map((p) => dist(p))));
      const m = new Mesh(), ends = [];
      for (const s of parts) {
        if (s.every((p) => dist(p) < eps)) continue;
        m.patch(Array.from({ length: n + 1 }, (_, i) => s.map((p) => rot(p, i))));
      }
      // 棱：各段端点转出的圆（光滑连接处不画）
      parts.forEach((s, i) => { const pv = parts[i - 1] || (closed ? parts[parts.length - 1] : null); if (!pv || V.dist(pv[pv.length - 1], s[0]) > eps || parts.length > 1) ends.push(s[0]); });
      if (!closed) ends.push(parts[parts.length - 1][parts[parts.length - 1].length - 1]);
      for (const p of ends) if (dist(p) > eps) m.E.push(Array.from({ length: n + 1 }, (_, i) => rot(p, i)));
      if (!full) {
        const prof = parts.reduce((a, s) => a.concat(a.length ? s.slice(1) : s), []);
        for (const i of [0, n]) { const q = prof.map((p) => rot(p, i)); m.E.push(q); if (closed) m.cap(q); }
      }
      return m.done();
    },
    params: () => [{ key: 'ang', label: '旋转角', min: 0, max: 360, step: 5, unit: '°' }],
  });
  /** 直纹面：from 上每一点连到 to（点 → 锥；向量 ab → 柱；另一条曲线 → 对应点相连） */
  reg('ruled', {
    type: 'surface',
    deps: (d) => [d.from].concat(refs(d.pt)).concat(refs(d.vec)).concat(refs(d.curve)),
    eval: (d, c) => {
      const n = 64, S = sampleRef(c, d.from, n), m = new Mesh();
      let top;
      if (d.pt) { const p = c.pt(d.pt); top = S.parts.map((s) => s.map(() => p)); }
      else if (d.vec) { const w = V.sub(c.pt(d.vec[1]), c.pt(d.vec[0])); top = S.parts.map((s) => s.map((p) => V.add(p, w))); }
      else {
        top = sampleRef(c, d.curve, n).parts;
        if (top.length !== S.parts.length || top.some((s, i) => s.length !== S.parts[i].length)) throw new Error('两条边的类型要一致（圆 / 曲线对圆 / 曲线，边数相同的多边形，线段对线段）');
        if (d.flip) top = top.map((s) => s.slice().reverse());
      }
      S.parts.forEach((s, i) => {
        const rows = [0, 0.25, 0.5, 0.75, 1].map((t) => s.map((p, j) => V.lerp(p, top[i][j], t)));
        m.patch(rows);
        m.E.push(rows[0]);
        if (!d.pt) m.E.push(rows[4]);
        if (S.parts.length > 1 || !S.closed) { m.E.push(col(rows, 0)); m.E.push(col(rows, s.length - 1)); }
      });
      if (S.closed && d.caps !== false) { const join = (ps) => ps.reduce((a, s) => a.concat(a.length ? s.slice(1) : s), []); m.cap(join(S.parts)); if (!d.pt) m.cap(join(top)); }
      return m.done();
    },
  });

  // ================================================================ 切割
  /** 任意可切割对象的网格 */
  function meshOf(c, id) {
    const o = c.scene.map.get(id), v = c.val(id);
    if (o.type === 'surface') return v;
    const m = new Mesh();
    if (o.type === 'sphere') {
      const nu = 56, nv = 28;
      m.patch(Array.from({ length: nu + 1 }, (_, i) => Array.from({ length: nv + 1 }, (_, j) => { const a = (TAU * (i % nu)) / nu, b = -Math.PI / 2 + (Math.PI * j) / nv, r = j === 0 || j === nv ? 0 : Math.cos(b); return V.add(v.c, [v.r * r * Math.cos(a), v.r * r * Math.sin(a), v.r * Math.sin(b)]); })));
      const r = m.done();
      return Object.assign(r, { N: r.P.map((p) => V.norm(V.sub(p, v.c))) });
    }
    if (o.type === 'solid' && v.curved) {
      const q = v.curved, n = 64, ring = (z, r) => Array.from({ length: n + 1 }, (_, i) => { const a = (TAU * (i % n)) / n; return V.add(V.addScaled(q.c0, q.n, z), V.add(V.scale(q.u, r * Math.cos(a)), V.scale(q.v, r * Math.sin(a)))); });
      const rows = Array.from({ length: 9 }, (_, i) => ring((q.h * i) / 8, q.r1 + ((q.r2 - q.r1) * i) / 8));
      m.patch(rows); m.cap(rows[0]); m.E.push(rows[0]);
      if (q.r2 > 1e-9) { m.cap(rows[8]); m.E.push(rows[8]); }
      return m.done();
    }
    throw new Error('这个对象不能切割');
  }
  reg('cut', {
    type: 'surface',
    deps: (d) => [d.src].concat(refs(d.plane)),
    eval: (d, c) => {
      const M = meshOf(c, d.src), pl = c.plane(d.plane), m = new Mesh();
      const s = M.P.map((p) => d.side * (V.dot(pl.n, p) - pl.d)), eps = 1e-9 * (1 + M.size);
      const map = new Map(), cutV = new Map(), segs = [];
      const tips = [];
      const keep = (i) => { if (!map.has(i)) { map.set(i, m.P.length); if (M.tip && M.tip[i]) tips[m.P.length] = true; m.P.push(M.P[i]); m.N.push(M.N[i]); } return map.get(i); };
      const mid = (i, j) => { const k = i < j ? i + '_' + j : j + '_' + i; if (!cutV.has(k)) { const t = s[i] / (s[i] - s[j]); cutV.set(k, m.P.length); m.P.push(V.lerp(M.P[i], M.P[j], t)); m.N.push(V.lerp(M.N[i], M.N[j], t)); } return cutV.get(k); };
      const inn = (i) => s[i] > eps;
      for (const t of M.T) {
        const poly = [], on = [];
        for (let k = 0; k < 3; k++) {
          const i = t[k], j = t[(k + 1) % 3];
          if (inn(i)) poly.push(keep(i));
          if (inn(i) !== inn(j)) { const q = mid(i, j); poly.push(q); on.push(q); }
        }
        for (let k = 1; k + 1 < poly.length; k++) m.T.push([poly[0], poly[k], poly[k + 1]]);
        if (on.length === 2) segs.push(on);
      }
      if (!m.T.length) throw new Error('这一侧什么都没有，请换另一侧或移动平面');
      const loops = weld(segs, m.P, M.size);
      const clip = (line) => {
        const out = [[]], sv = (p) => d.side * (V.dot(pl.n, p) - pl.d);
        for (let i = 0; i < line.length; i++) {
          const a = sv(line[i]);
          if (i) { const b = sv(line[i - 1]); if (a > eps !== b > eps) { out[out.length - 1].push(V.lerp(line[i - 1], line[i], b / (b - a))); if (a <= eps) out.push([]); } }
          if (a > eps) out[out.length - 1].push(line[i]);
        }
        return out.filter((x) => x.length > 1);
      };
      m.E = M.E.flatMap(clip).concat(loops);
      m.iso = M.iso.flatMap(clip);
      if (d.cap !== false) for (const l of loops) if (l.length > 3 && V.dist(l[0], l[l.length - 1]) < 1e-6 * (1 + M.size)) m.cap(l);
      return Object.assign(m.done(), { tip: tips });
    },
  });
  /** 合并位置相同的端点后再连成折线，返回点列 */
  function weld(segs, P, size) {
    const m = new Map(), h = 1e-6 * (1 + size), pos = [];
    const id = (i) => {
      const q = P[i].map((x) => Math.round(x / h));
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const k = (q[0] + a) + ',' + (q[1] + b) + ',' + (q[2] + c); if (m.has(k)) return m.get(k); }
      m.set(q.join(), pos.length); pos.push(P[i]);
      return pos.length - 1;
    };
    const seen = new Set(), out = [];
    for (const [a, b] of segs) { const i = id(a), j = id(b), k = i < j ? i + '_' + j : j + '_' + i; if (i !== j && !seen.has(k)) { seen.add(k); out.push([i, j]); } }
    return chain(out).map((l) => l.map((i) => pos[i]));
  }
  /** 把线段 [i,j] 首尾相连成折线（点号序列；闭合时首尾相同） */
  function chain(segs) {
    const adj = new Map(), used = new Set();
    segs.forEach(([a, b], k) => { for (const [x, y] of [[a, b], [b, a]]) { if (!adj.has(x)) adj.set(x, []); adj.get(x).push([y, k]); } });
    const out = [];
    const walk = (s) => { const l = [s]; let x = s; for (;;) { const nx = (adj.get(x) || []).find(([, k]) => !used.has(k)); if (!nx) return l; used.add(nx[1]); x = nx[0]; l.push(x); } };
    for (const [x, l] of adj) if (l.length !== 2 && l.some(([, k]) => !used.has(k))) { const w = walk(x); if (w.length > 1) out.push(w); }
    for (const [x, l] of adj) if (l.some(([, k]) => !used.has(k))) { const w = walk(x); if (w.length > 1) out.push(w); }
    return out;
  }
  /** 轮廓线：法向与视线垂直处（在三角形内线性插值，光滑） */
  function silhouette(v, F) {
    const s = v.N.map((n) => V.dot(n, F) || 1e-12), pt = new Map(), P = [], segs = [];
    const at = (i, j) => { const k = i < j ? i + '_' + j : j + '_' + i; if (!pt.has(k)) { pt.set(k, P.length); P.push(V.lerp(v.P[i], v.P[j], s[i] / (s[i] - s[j]))); } return pt.get(k); };
    for (const [a, b, c] of v.T) {
      const on = [], tp = v.tip && [a, b, c].find((i) => v.tip[i]);
      if (tp != null) { // 锥尖：由底边上的分界点直接连到尖
        const [i, j] = [a, b, c].filter((x) => x !== tp);
        if (s[i] > 0 !== s[j] > 0) { const e = at(i, j); segs.push([e, P.push(v.P[tp]) - 1]); }
        continue;
      }
      if (s[a] > 0 !== s[b] > 0) on.push(at(a, b));
      if (s[b] > 0 !== s[c] > 0) on.push(at(b, c));
      if (s[c] > 0 !== s[a] > 0) on.push(at(c, a));
      if (on.length === 2) segs.push(on);
    }
    return weld(segs, P, v.size).filter((l) => lineLen(l) > v.size * 0.01);
  }

  reg('polyh', { type: 'solid', deps: (d) => d.pts.slice(), eval: (d, c) => ({ pts: [], src: d.pts.map((id) => c.pt(id)) }) });

  // ================================================================ 指令
  const C = SG.Commands.prototype;
  const err = (m) => { throw new Error(m); };
  const named = function (self, o, c, pre) { if (c.name) self.setName(o, c.name); else o.name = self.S.freshName(pre + '1'); return o; };
  const expr = (x, dflt) => (x == null ? dflt : typeof x === 'number' ? x : String(x));
  const style = (o, c) => { for (const [k, t] of [['color', o.type === 'surface' ? 'fillColor' : 'color'], ['lineColor', 'color'], ['opacity', 'fillOpacity'], ['width', 'width'], ['dash', 'dash'], ['display', 'mode'], ['occlude', 'occlude']]) if (c[k] != null) o.style[t] = c[k]; return o; };
  C._frame = function (c) {
    const f = {};
    if (Array.isArray(c.origin) && typeof c.origin[0] === 'number') f.o = c.origin.map(Number);
    else if (c.origin != null) f.origin = this.point(c.origin);
    if (c.axis != null) f.axis = Array.isArray(c.axis) && c.axis.length === 2 ? c.axis.map((p) => this.point(p)) : (() => { try { const l = this.lineEnds(c.axis); return l; } catch (e) { return this.plane(c.axis); } })();
    if (c.xdir != null) f.xdir = this.point(c.xdir);
    if (c.vars) { f.vars = {}; for (const [k, v] of Object.entries(c.vars)) f.vars[k] = num(v); }
    return f;
  };
  C.op_curve = function (c) {
    const r = c.t || c.range || [0, 1];
    const def = Object.assign({ kind: 'curveF', x: expr(c.x, 0), y: expr(c.y, 0), z: expr(c.z, 0), t0: expr(r[0], 0), t1: expr(r[1], 1), fill: !!c.fill }, this._frame(c));
    if (c.n) def.n = +c.n;
    SG.Kinds.curveF.eval(def, this.S.ctx); // 先算一遍，公式有误时直接报错
    return style(named(this, this.S.add({ type: 'curve', def, name: null }), c, '曲线'), c);
  };
  C.op_arc = function (c) {
    const def = { kind: 'arc', c: this.point(c.center), a: this.point(c.from), b: this.point(c.to), large: !!c.large, fill: c.fill === true ? 'sector' : c.fill || null, plane: c.plane ? this.plane(c.plane) : null };
    return style(named(this, this.S.add({ type: 'curve', def, name: null }), c, def.fill === 'sector' ? '扇形' : '圆弧'), c);
  };
  C.op_pointOnCurve = function (c) {
    const o = this.obj(c.curve);
    if (o.type !== 'curve') err('"' + c.curve + '" 不是曲线');
    return this.addPoint({ kind: 'onCurve', curve: o.id, t: c.t == null ? 0.5 : +c.t }, Object.assign({}, c, { locked: c.locked != null ? !!c.locked : false }));
  };
  C.op_surface = function (c) {
    if (!Array.isArray(c.u) || !Array.isArray(c.v)) err('曲面需要给出 u、v 的范围');
    const def = Object.assign({ kind: 'surfF', x: expr(c.x, 0), y: expr(c.y, 0), z: expr(c.z, 0), u: c.u.map((x) => expr(x, 0)), v: c.v.map((x) => expr(x, 0)) }, this._frame(c));
    if (c.nu) def.nu = +c.nu;
    if (c.nv) def.nv = +c.nv;
    const v = SG.Kinds.surfF.eval(def, this.S.ctx), o = named(this, this.S.add({ type: 'surface', def, name: null }), c, '曲面');
    if (v.E.length > 1) o.style.mode = 'wire'; // 不封闭的曲面带上网格线才看得出形状
    return style(o, c);
  };
  C.op_revolve = function (c) {
    const [a, b] = this.lineEnds(c.axis), def = { kind: 'revolve', a, b, ang: c.angle == null ? 360 : +c.angle };
    const cur = c.curve != null ? this.obj(c.curve) : null;
    if (cur) def.curve = cur.id;
    else {
      def.pts = this.points(c.points || c.polygon || err('旋转体需要 points 或 curve'));
      def.closed = c.closed !== false && def.pts.length > 2;
    }
    return style(named(this, this.S.add({ type: 'surface', def, name: null }), c, '旋转体'), c);
  };
  C.op_ruled = function (c) {
    const ref = (r) => (Array.isArray(r) ? this.line(r) : this.obj(r).id);
    let from = ref(c.from);
    if (Array.isArray(from)) from = this.ensureSegment(from[0], from[1]).id;
    const def = { kind: 'ruled', from, caps: c.caps !== false };
    if (c.apex != null) def.pt = this.point(c.apex);
    else if (c.vector != null) {
      if (typeof c.vector[0] === 'number') err('vector 请写成两个点，如 ["O","O1"]');
      def.vec = this.lineEnds(c.vector);
    } else if (c.to != null) { let to = ref(c.to); if (Array.isArray(to)) to = this.ensureSegment(to[0], to[1]).id; def.curve = to; if (c.flip) def.flip = true; } else err('需要 apex（锥）、vector（柱）或 to（另一条边）');
    return style(named(this, this.S.add({ type: 'surface', def, name: null }), c, '曲面'), c);
  };
  /** 任意多面体：直接给出每个面的顶点，可以是凹的 */
  C.op_polyhedron = function (c) {
    if (!Array.isArray(c.faces) || c.faces.length < 4) err('多面体至少需要 4 个面');
    const faces = orient(c.faces.map((f) => this.points(f)));
    const ids = [...new Set(faces.flat())], S = this.S;
    const so = S.add({ type: 'solid', name: null, def: { kind: 'polyh', pts: ids, faces } });
    this._shell(so, faces, ids);
    so.name = null;
    if (c.name) this.setName(so, c.name); else so.name = S.freshName('多面体' + ids.map((id) => S.map.get(id).name).join(''));
    return so;
  };
  /** 给立体建立面、棱；已有的面、棱改归它所有 */
  C._shell = function (so, faces, ids) {
    so.faces = faces.map((f) => { const p = this.addPolygon(f, { parent: so.id }); p.parent = so.id; p.hidden = false; p.style.occlude = true; return p.id; });
    const ed = new Map();
    for (const f of faces) f.forEach((a, i) => { const b = f[(i + 1) % f.length]; ed.set([a, b].sort().join('|'), [a, b]); });
    so.edges = [...ed.values()].map(([a, b]) => { const e = this.ensureSegment(a, b); e.parent = so.id; e.hidden = false; return e.id; });
    so.verts = ids; so.dim = 3;
  };
  /** 让相邻面的绕向一致（用于算体积） */
  function orient(faces) {
    const out = faces.map((f) => f.slice()), done = new Set([0]), q = [0];
    const has = (f, a, b) => f.some((x, i) => x === a && f[(i + 1) % f.length] === b);
    while (q.length) {
      const f = out[q.shift()];
      f.forEach((a, i) => { const b = f[(i + 1) % f.length]; out.forEach((g, k) => { if (done.has(k) || g === f) return; if (has(g, a, b)) g.reverse(); else if (!has(g, b, a)) return; done.add(k); q.push(k); }); });
    }
    return out;
  }
  /** 用平面切开，只留一侧 */
  C.op_cut = function (c) {
    const S = this.S;
    let o = this.obj(c.target || c.solid);
    if (o.parent && S.map.get(o.parent)) o = S.map.get(o.parent);
    if (o.type === 'point' && o.def.kind === 'solidVertex') o = S.map.get(o.def.solid);
    if (!['solid', 'sphere', 'surface'].includes(o.type)) err('只能切割立体、球或曲面');
    S.recompute();
    const plane = this.plane(c.plane), pl = S.ctx.plane(plane);
    let side = 0;
    const k = c.keep;
    if (k === 1 || k === -1) side = k;
    else if (k == null || k === 'big') side = this._bigSide(o, pl);
    else if (k === 'above' || k === 'below') { side = (Math.abs(pl.n[2]) > 1e-9 ? Math.sign(pl.n[2]) : Math.abs(pl.n[0]) > 1e-9 ? -Math.sign(pl.n[0]) : Math.sign(pl.n[1])) * (k === 'below' ? -1 : 1); }
    else {
      const p = Array.isArray(k) && typeof k[0] === 'number' ? k.map(Number) : S.ctx.pt(this.point(k)), s = V.dot(pl.n, p) - pl.d;
      if (Math.abs(s) < 1e-7) err('keep 指定的点在切割平面上，分不清要留哪一侧');
      side = Math.sign(s);
    }
    const hide = c.hideOriginal !== false;
    this.lastCut = { side, n: pl.n, verts: (o.verts || []).filter((id) => o.type === 'solid' && !(o.v && o.v.curved) && S.map.get(id)).map((id) => ({ name: S.map.get(id).name, s: V.dot(pl.n, S.map.get(id).v) - pl.d })) };
    if (o.type === 'solid' && !o.curved && !(o.v && o.v.curved)) {
      const vs = o.verts || [], P = vs.map((id) => S.map.get(id).v), sd = P.map((p) => side * (V.dot(pl.n, p) - pl.d)), e = 1e-7 * (1 + Math.max(...P.map(V.len)));
      const h = G.convexHull(P);
      if (!h || new Set(h.faces.flat()).size < vs.length) err('凹多面体暂时不能直接切割，请先拆成几个凸的部分，或用 polyhedron 直接给出切后的各个面');
      if (!sd.some((x) => x > e)) err('这一侧什么都没有，请换另一侧');
      if (!sd.some((x) => x < -e)) err('平面没有切到这个立体');
      const sec = this.op_section({ solid: o.id, plane });
      const kept = vs.filter((id, i) => sd[i] > e), ids = [...new Set(kept.concat(sec.def.pts))];
      const hh = G.convexHull(ids.map((id) => S.ctx.pt(id)));
      if (!hh) err('切出来的部分太薄');
      const so = S.add({ type: 'solid', name: null, def: { kind: 'polyh', pts: ids } });
      so.style = Object.assign({}, o.style);
      this._shell(so, hh.faces.map((f) => f.map((i) => ids[i])), ids);
      so.name = null;
      if (c.name) this.setName(so, c.name); else so.name = S.freshName('多面体' + ids.map((id) => S.map.get(id).name).join(''));
      if (hide) { o.hidden = true; vs.forEach((id, i) => { if (sd[i] < -e) S.map.get(id).hidden = true; }); }
      return so;
    }
    const def = { kind: 'cut', src: o.id, plane, side, cap: c.cap !== false };
    SG.Kinds.cut.eval(def, S.ctx);
    const r = named(this, S.add({ type: 'surface', def, name: null }), c, o.type === 'sphere' ? '球的一部分' : '切割体');
    if (o.type === 'sphere') Object.assign(r.style, { fillColor: o.style.color, fillOpacity: o.style.opacity, occlude: !!o.style.occlude });
    else if (o.type === 'surface') r.style = Object.assign({}, o.style);
    if (hide) o.hidden = true;
    return style(r, c);
  };

  /** 较大的一块在平面的哪一侧；一样大时取上方（竖直平面取左后方） */
  C._bigSide = function (o, pl) {
    const up = Math.abs(pl.n[2]) > 1e-9 ? Math.sign(pl.n[2]) : Math.abs(pl.n[0]) > 1e-9 ? -Math.sign(pl.n[0]) : Math.sign(pl.n[1]);
    if (o.type === 'sphere') { const d = V.dot(pl.n, o.v.c) - pl.d; return Math.abs(d) < 1e-7 * o.v.r ? up : Math.sign(d); }
    let P, T;
    if (o.type === 'solid' && !(o.v && o.v.curved)) {
      P = (o.verts || []).map((id) => this.S.map.get(id).v);
      const h = G.convexHull(P);
      if (!h) return up;
      T = h.faces.flatMap((f) => f.slice(2).map((x, i) => [f[0], f[i + 1], x]));
    } else { const m = meshOf(this.S.ctx, o.id); P = m.P; T = m.T; }
    // 以内部一点为顶点拆成四面体，按平面切开后分别求体积
    const g = V.centroid(P), d = (p) => V.dot(pl.n, p) - pl.d, vol = [0, 0];
    const tet = (q) => Math.abs(V.dot(V.sub(q[1], q[0]), V.cross(V.sub(q[2], q[0]), V.sub(q[3], q[0])))) / 6;
    const part = (q) => { // 四面体在正侧的体积
      const a = q.filter((p) => d(p) > 0), b = q.filter((p) => d(p) <= 0), X = (p, r) => V.lerp(p, r, d(p) / (d(p) - d(r)));
      if (!a.length) return 0;
      if (!b.length) return tet(q);
      if (a.length === 1) return tet([a[0], X(a[0], b[0]), X(a[0], b[1]), X(a[0], b[2])]);
      if (b.length === 1) return tet(q) - tet([b[0], X(a[0], b[0]), X(a[1], b[0]), X(a[2], b[0])]);
      const [p, r] = a, [s, t] = b, ps = X(p, s), pt = X(p, t), rs = X(r, s), rt = X(r, t);
      return tet([p, ps, pt, rt]) + tet([p, ps, rs, rt]) + tet([p, r, rs, rt]);
    };
    for (const t of T) { const q = [g].concat(t.map((i) => P[i])), a = part(q); vol[0] += a; vol[1] += tet(q) - a; }
    return Math.abs(vol[0] - vol[1]) < 1e-3 * (vol[0] + vol[1]) ? up : vol[0] > vol[1] ? 1 : -1;
  };
  /** 取出截面：等图形画好后由 figs 处理 */
  C.op_takeSection = function (c) {
    const ref = this.plane(c.plane || c.section || err('请指定平面 plane'));
    (this.flats = this.flats || []).push({ ref, name: c.name, radii: !!c.radii });
    return null;
  };
  /** 在截面图里标出圆的半径（target 省略时为全部截面图；刚要求取出、还没画好的也算） */
  C.op_markRadii = function (c) {
    const on = c.show !== false, all = this.S.objects.filter((o) => o.type === 'flat'), wait = this.flats || [], t = c.target;
    const hit = all.filter((o) => !t || o.name === t || o.id === t), later = wait.filter((x) => !t || x.name === t);
    if (!hit.length && !later.length) err(t ? '没有截面图 ' + t : '还没有取出截面图，先用 takeSection');
    for (const o of hit) o.def.radii = on;
    for (const x of later) x.radii = on;
    return hit[0] || null;
  };

  SG.Shapes = { compile, num, silhouette, meshOf, orient, earcut, weld };
})(globalThis.SG = globalThis.SG || {});
