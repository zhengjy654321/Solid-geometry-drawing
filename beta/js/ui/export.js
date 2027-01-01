/*
 * 导出：PNG（透明、清晰度、黑白、只导出选中）、SVG、PDF、TikZ、GIF / 视频。
 * 全部从"显示列表"（和屏幕上画的是同一份）生成，所以虚实线、颜色、标签和看到的一致。
 * 可交互网页见 export-html.js。
 */
(function (SG) {
  'use strict';
  const { UI, V } = SG;
  const { h } = UI;
  const B = SG.Backend;
  const LAYERS = ['bg', 'fills', 'lines', 'marks', 'points', 'labels'];
  const MARGIN = 16;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms || 0));

  // ================================================================ 颜色
  let probe;
  const colors = new Map();
  /** 任意颜色写法 → [r, g, b, a]（a 为 0～1） */
  function rgba(c) {
    if (colors.has(c)) return colors.get(c);
    probe = probe || document.createElement('canvas').getContext('2d');
    probe.fillStyle = '#000'; probe.fillStyle = c || '#000';
    const s = probe.fillStyle, m = /^#(..)(..)(..)$/.exec(s);
    const v = m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16), 1] : s.match(/[\d.]+/g).map(Number);
    colors.set(c, v);
    return v;
  }
  const lum = (c) => { const v = rgba(c); return (0.3 * v[0] + 0.59 * v[1] + 0.11 * v[2]) / 255; };
  const grey = (x) => { const k = Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0'); return '#' + k + k + k; };
  /** 黑白打印：线和字全黑，填充换成浅灰 */
  function toBW(dl) {
    const line = (c) => (lum(c) > 0.72 ? grey(170) : '#000000'), fill = (c) => (lum(c) > 0.97 ? '#ffffff' : grey(185 + 50 * lum(c)));
    for (const l of LAYERS) for (const it of dl[l]) {
      if (it.k === 'path') it.color = line(it.color);
      else if (it.k === 'poly' || it.k === 'mesh') it.fill = l === 'labels' || l === 'marks' ? fill(it.fill) : fill(it.fill);
      else if (it.k === 'sphere') it.color = '#b4b4b4';
      else if (it.k === 'dot') { if (it.fill) it.fill = lum(it.fill) > 0.9 ? '#ffffff' : '#000000'; if (it.stroke) it.stroke = '#000000'; }
      else if (it.k === 'text') it.color = '#000000';
    }
    return dl;
  }

  // ================================================================ 取画面
  const ptsOf = (S, o) => S.deps(o).filter((id) => (S.map.get(id) || {}).type === 'point');
  /** 连着两个点的线段 */
  const segOf = (S, a, b) => S.objects.find((x) => x.type === 'segment' && x.def.kind === 'twoPts' && (x.def.a === a && x.def.b === b || x.def.a === b && x.def.b === a));
  /** 一个对象要画完整，还需要哪些：端点、顶点、圆心、边 */
  function whole(S, o, ids) {
    ids.add(o.id);
    for (const k of ['verts', 'edges', 'faces']) for (const x of o[k] || []) ids.add(x);
    for (const x of S.objects) if (x.parent === o.id) ids.add(x.id);
    for (const x of ptsOf(S, o)) ids.add(x);
    const P = o.type === 'polygon' && Array.isArray(o.def.pts) ? o.def.pts : null;
    if (P) P.forEach((a, i) => { const e = segOf(S, a, P[(i + 1) % P.length]); if (e) ids.add(e.id); });
    if (o.type === 'measure' || o.type === 'mark') { const q = ptsOf(S, o); for (let i = 0; i + 1 < q.length; i++) { const e = segOf(S, q[i], q[i + 1]); if (e) ids.add(e.id); } for (const x of S.deps(o)) { const d = S.map.get(x); if (d && SG.LINE_TYPES.has(d.type)) whole(S, d, ids); } }
  }
  /** 依附在已选内容上的标注（度量、角标、文字）一起带上 */
  function notes(S, ids) { for (const x of S.objects) if ((x.type === 'measure' || x.type === 'mark') && !ids.has(x.id)) { const d = S.deps(x); if (d.length && d.every((i) => ids.has(i))) ids.add(x.id); } }
  /** 全部对象按"互相有关系"分成几块（一个立体连同它的截面、辅助线是一块） */
  function groups(S) {
    const up = new Map(S.objects.map((o) => [o.id, o.id])), root = (i) => { while (up.get(i) !== i) { up.set(i, up.get(up.get(i))); i = up.get(i); } return i; }, g = new Map();
    for (const o of S.objects) for (const d of S.deps(o).concat(o.parent || [])) { const q = S.map.get(d); if (q && q.type !== 'param' && o.type !== 'param' && o.type !== 'flat') up.set(root(o.id), root(d)); }
    for (const o of S.objects) { const r = root(o.id); if (!g.has(r)) g.set(r, []); g.get(r).push(o.id); }
    return [...g.values()];
  }
  const boxOf = (app, ids) => { const l = ids.filter((i) => { const o = app.S.map.get(i); return o && !o.hidden && o.type !== 'plane' && !(o.def.page); }); return l.length ? app.screenBox(l) : null; };
  /**
   * 要导出哪些对象。
   * sel：选中的，连同画完整所需的端点、边，以及依附在上面的标注；
   * fig：选中的东西所在的整个图形——和它有关系的全部；同一组里虽没有关系、但画面上叠在一起的（如立体里另画的球）也算，离得开的不算。
   */
  function pickSet(app, fig) {
    const S = app.S, ids = new Set();
    for (const id of app.sel) { const o = S.map.get(id); if (o) whole(S, o, ids); }
    if (fig) {
      const all = groups(S), use = new Set(all.filter((g) => g.some((i) => ids.has(i)))), figs = new Set(app.sel.map((i) => S.figOf(i)));
      const add = (g) => { use.add(g); g.forEach((i) => ids.add(i)); };
      [...use].forEach(add);
      const near = all.filter((g) => !use.has(g) && g.some((i) => figs.has(S.figOf(i)))).map((g) => [g, boxOf(app, g)]).filter(([, b]) => b);
      for (let go = true; go;) {
        go = false;
        const b = boxOf(app, [...ids]);
        if (!b) break;
        for (const q of near) { const [g, c] = q; if (use.has(g)) continue; const ox = Math.min(b[2], c[2]) - Math.max(b[0], c[0]), oy = Math.min(b[3], c[3]) - Math.max(b[1], c[1]), x = (c[0] + c[2]) / 2, y = (c[1] + c[3]) / 2; if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] || ox > 0 && oy > 0 && ox * oy >= 0.5 * Math.max(1, (c[2] - c[0]) * (c[3] - c[1]))) { add(g); go = true; } }
      }
    }
    notes(S, ids);
    const b = boxOf(app, [...ids]), cam = app.cam; // 写在平面上的文字：落在图上的才算
    if (b && fig) for (const o of S.objects) if (o.def.page) { const x = cam.cx + o.def.page[0] * cam.scale, y = cam.cy + o.def.page[1] * cam.scale; if (x >= b[0] - 12 && x <= b[2] + 12 && y >= b[1] - 12 && y <= b[3] + 12) ids.add(o.id); }
    return ids;
  }
  /** 只导出一部分时要带上的笔迹：挂在这些对象上的，或者写在图上的；整条笔记一起带，不会切开 */
  function inkFor(app, ids, box) {
    const k = app.ink, out = [];
    if (!k || !k.strokes.length) return out;
    for (const c of k.clusters(k.strokes, 18)) { const x = (c.b[0] + c.b[2]) / 2, y = (c.b[1] + c.b[3]) / 2; if (c.list.some((s) => s.a && ids.has(s.a.id)) || x >= box.x - 12 && x <= box.x + box.w + 12 && y >= box.y - 12 && y <= box.y + box.h + 12) out.push(...c.list); }
    return out;
  }
  /** 选中的多边形如果有边没有单独的线段，补画出来（例如只选了立体的一个面） */
  function outline(app, dl, sel) {
    const S = app.S;
    for (const id of sel) {
      const o = S.map.get(id);
      if (!o || o.type !== 'polygon' || !o.v || !o.v.pts || o.hidden) continue;
      const P = o.def.pts, c = app.figs.camOf(id), q = o.v.pts.map((p) => c.project(p));
      if (!Array.isArray(P) || P.length !== q.length) { dl.lines.push({ k: 'path', pts: q.concat([q[0]]), color: o.style.color || '#1a1a1a', width: 1.5, dash: null }); continue; }
      P.forEach((a, i) => { const j = (i + 1) % P.length, e = segOf(S, a, P[j]); if (!e || e.hidden) dl.lines.push({ k: 'path', pts: [q[i], q[j]], color: '#1a1a1a', width: 1.5, dash: null }); });
    }
  }
  /** 真正画出来量一遍，得到有内容的范围：线宽、字形、中文都按实际像素算，不会切掉半截 */
  function measure(dl) {
    const g = B.contentBox(dl), pad = 60, k = Math.min(1, 1800 / (Math.max(g.w, g.h) + 2 * pad)), W = Math.ceil((g.w + 2 * pad) * k), H = Math.ceil((g.h + 2 * pad) * k), cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d', { willReadFrequently: true });
    c.setTransform(k, 0, 0, k, (pad - g.x) * k, (pad - g.y) * k);
    B.draw(c, Object.assign({}, dl, { over: [], hits: null }));
    const d = new Uint32Array(c.getImageData(0, 0, W, H).data.buffer);
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (d[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    return x1 < 0 ? g : { x: x0 / k - pad + g.x, y: y0 / k - pad + g.y, w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k };
  }
  /**
   * 生成要导出的显示列表与范围。o: { range:'all'|'fig'|'sel', bw, ink, hud, board, zoom, box }
   * zoom：临时放大缩小图形（字号不变），TikZ 排版用。rough：不逐像素量（动画里每帧都要，用估的）。
   */
  function shot(app, o) {
    const S = app.S, all = S.objects, cam = app.cam, sc = cam.scale, part = o.range && o.range !== 'all' && app.sel.length;
    let dl;
    try {
      app.figs.settle();
      const ids = part && pickSet(app, o.range === 'fig');
      if (o.zoom) cam.scale = sc * o.zoom;
      if (part) S.objects = all.filter((x) => ids.has(x.id));
      dl = app.buildDL(true, {});
      if (part) {
        S.objects = all;
        for (const l of ['bg']) dl[l] = []; // 网格、坐标轴是整张画布的，只要一部分时不带
        outline(app, dl, app.sel);
        if (app.ink && o.ink) { const k = app.ink; k.settle(); const old = k.strokes, l = inkFor(app, ids, B.contentBox(dl)); k.strokes = l; try { k.addTo(dl); } finally { k.strokes = old; } }
      } else if (app.ink && o.ink) app.ink.addTo(dl);
    } finally { S.objects = all; cam.scale = sc; }
    if (o.board && app.board && app.board.use(true)) app.board.mapDL(dl);
    if (o.bw) toBW(dl);
    let box = o.box || (o.rough ? B.contentBox(dl) : measure(dl));
    if (o.hud && SG.HUD && !part) { const keep = app.view.exportHud; app.view.exportHud = true; try { box = SG.HUD.addToExport(app, dl, box); } finally { app.view.exportHud = keep; } }
    return { dl, box: { x: box.x - MARGIN, y: box.y - MARGIN, w: box.w + 2 * MARGIN, h: box.h + 2 * MARGIN } };
  }
  const bgOf = (app, o) => (o.clear ? null : o.board && app.board ? app.board.bg(true) : '#ffffff');
  /** 画到画布上；k 为放大倍数 */
  function paint(s, k, bg, cv) {
    cv = cv || document.createElement('canvas');
    cv.width = Math.max(1, Math.round(s.box.w * k)); cv.height = Math.max(1, Math.round(s.box.h * k));
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(k, 0, 0, k, -s.box.x * k, -s.box.y * k);
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(s.box.x, s.box.y, s.box.w, s.box.h); }
    else for (const it of s.dl.labels) if (it.bg) it.bg = null; // 透明背景时标签也不垫白底
    B.draw(ctx, Object.assign({}, s.dl, { over: [], hits: null }));
    return cv;
  }

  // ================================================================ TikZ
  const GREEK = { α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'varepsilon', ζ: 'zeta', η: 'eta', θ: 'theta', λ: 'lambda', μ: 'mu', ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', φ: 'varphi', χ: 'chi', ψ: 'psi', ω: 'omega', Γ: 'Gamma', Δ: 'Delta', Θ: 'Theta', Λ: 'Lambda', Π: 'Pi', Σ: 'Sigma', Φ: 'Phi', Ψ: 'Psi', Ω: 'Omega', '∠': 'angle', '△': 'triangle', '⊥': 'perp', '∥': 'parallel', '≈': 'approx', '≤': 'le', '≥': 'ge', '≠': 'ne', '×': 'times', '·': 'cdot', '±': 'pm', '∞': 'infty', '∈': 'in' };
  const HAN = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f“”‘’…—]+/;
  const esc = (s) => s.replace(/[\\{}$&#_%~^]/g, (c) => ({ '\\': '\\textbackslash{}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' }[c] || '\\' + c));
  function texMath(s) {
    if (/[a-z]{4,}/.test(s)) return '\\text{' + esc(s) + '}';
    s = s.replace(/[\\$&#%{}~_]/g, (c) => ({ '\\': '\\backslash ', '~': '\\sim ' }[c] || '\\' + c));
    s = s.replace(/√\(([^()]*)\)/g, '\\sqrt{$1}').replace(/√(\d+(?:\.\d+)?|[A-Za-z])/g, '\\sqrt{$1}').replace(/√/g, '\\surd ');
    s = s.replace(/[₀-₉]+/g, (t) => '_{' + [...t].map((c) => c.charCodeAt(0) - 0x2080).join('') + '}').replace(/[⁰¹²³⁴-⁹]+/g, (t) => '^{' + [...t].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)).join('') + '}');
    s = s.replace(/°/g, '^{\\circ}').replace(/[′']/g, '\\prime ').replace(/((?:\\prime )+)/g, '^{$1}').replace(/−/g, '-');
    return s.replace(/[^\x00-\x7f]/g, (c) => (GREEK[c] ? '\\' + GREEK[c] + ' ' : c));
  }
  /** 一段文字 → LaTeX：中文照排，其余放进数学模式 */
  function texText(parts) {
    let out = '', math = '';
    const flush = () => { if (math.trim()) out += '$' + math.trim() + '$'; else out += math; math = ''; };
    for (const p of parts) {
      if (p.sub) { math += (math ? '' : '{}') + '_{' + texMath(p.t) + '}'; continue; }
      for (const seg of p.t.split(new RegExp('(' + HAN.source + ')'))) { if (!seg) continue; if (HAN.test(seg)) { flush(); out += esc(seg); } else math += texMath(seg); }
    }
    flush();
    return out;
  }
  /** 去掉几乎在一条直线上的点 */
  function thin(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length), st = [[0, pts.length - 1]];
    keep[0] = keep[pts.length - 1] = 1;
    while (st.length) {
      const [a, b] = st.pop(), A = pts[a], C = pts[b], dx = C[0] - A[0], dy = C[1] - A[1], L = Math.hypot(dx, dy);
      let m = tol, at = -1;
      for (let i = a + 1; i < b; i++) { const d = L < 1e-9 ? Math.hypot(pts[i][0] - A[0], pts[i][1] - A[1]) : Math.abs((pts[i][0] - A[0]) * dy - (pts[i][1] - A[1]) * dx) / L; if (d > m) { m = d; at = i; } }
      if (at > 0) { keep[at] = 1; st.push([a, at], [at, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  /** o: { width 厘米, doc 完整文档, bw, range, ink } */
  function tikz(app, o) {
    const U = 0.0207; // 1 像素 = 0.0207 厘米：17 像素的字母正好是 10pt
    let k = 1, s = null;
    for (let i = 0; i < 4; i++) { // 图形缩放到要的宽度，字号和线宽不变
      s = shot(app, Object.assign({}, o, { zoom: k, hud: false, board: false }));
      const w = s.box.w - 2 * MARGIN, want = o.width / U;
      if (Math.abs(w - want) < 2) break;
      k = Math.max(0.02, Math.min(50, k * (want / Math.max(20, w))));
    }
    const { dl, box } = s, X = box.x + MARGIN, Y = box.y + box.h - MARGIN, names = new Map(), defs = [];
    const n3 = (x) => String(+x.toFixed(3)), P = (p) => '(' + n3((p[0] - X) * U) + ',' + n3((Y - p[1]) * U) + ')';
    const col = (c) => {
      const v = rgba(c), hex = v.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('').toUpperCase();
      if (hex === '000000') return 'black'; if (hex === 'FFFFFF') return 'white';
      if (!names.has(hex)) { names.set(hex, 'sg' + String.fromCharCode(65 + (names.size % 26)) + (names.size >= 26 ? Math.floor(names.size / 26) : '')); defs.push('\\definecolor{' + names.get(hex) + '}{HTML}{' + hex + '}'); }
      return names.get(hex);
    };
    const al = (it, c) => { const a = (it.alpha == null ? 1 : it.alpha) * rgba(c)[3]; return a < 0.995 ? ',opacity=' + +a.toFixed(2) : ''; };
    const line = (pts, close) => thin(pts, 0.12).map(P).join(' -- ') + (close ? ' -- cycle' : '');
    const body = [];
    for (const [layer, title] of [['bg', '网格与坐标轴'], ['fills', '面'], ['lines', '线（实线、虚线）'], ['marks', '标记'], ['points', '点'], ['labels', '文字']]) {
      if (!dl[layer].length) continue;
      body.push('  % ' + title);
      for (const it of dl[layer]) {
        if (it.k === 'path') { if (it.pts.length > 1) body.push('  \\draw[' + col(it.color) + ',line width=' + +(it.width * 0.45).toFixed(2) + 'pt' + (it.dash ? ',dash pattern=' + it.dash.map((d, i) => (i % 2 ? 'off ' : 'on ') + +(d * 0.5).toFixed(2) + 'pt').join(' ') : '') + al(it, it.color) + '] ' + line(it.pts) + ';'); }
        else if (it.k === 'poly') body.push('  \\fill[' + col(it.fill) + al(it, it.fill) + '] ' + line(it.pts, true) + ';');
        else if (it.k === 'mesh') body.push('  \\fill[' + col(it.fill) + al(it, it.fill) + '] ' + B.ccw(it).map((t) => t.map(P).join('--') + '--cycle').join('\n    ') + ';');
        else if (it.k === 'sphere') body.push('  \\begin{scope}', '    \\clip ' + line(it.pts, true) + ';', '    \\shade[ball color=' + col(it.color) + al(it, it.color) + '] ' + P([it.cx, it.cy]) + ' circle (' + n3(it.r * U) + ');', '  \\end{scope}');
        else if (it.k === 'dot') body.push('  \\' + (it.fill ? (it.stroke ? 'filldraw' : 'fill') : 'draw') + '[' + [it.fill ? 'fill=' + col(it.fill) : '', it.stroke ? 'draw=' + col(it.stroke) + ',line width=' + +((it.sw || 1) * 0.45).toFixed(2) + 'pt' : ''].filter(Boolean).join(',') + '] ' + P([it.x, it.y]) + ' circle (' + n3(it.r * U * 0.72) + ');');
        else if (it.k === 'text') {
          const pt = +(it.size * 10 / 17).toFixed(1);
          body.push('  \\node[inner sep=0pt' + (it.align === 'left' ? ',anchor=west' : it.align === 'right' ? ',anchor=east' : '') + (col(it.color) === 'black' ? '' : ',text=' + col(it.color)) + (Math.abs(pt - 10) > 0.3 ? ',font=\\fontsize{' + pt + '}{' + +(pt * 1.2).toFixed(1) + '}\\selectfont' : '') + '] at ' + P([it.x, it.y]) + ' {' + texText(it.parts) + '};');
        }
      }
    }
    const pic = defs.concat('\\begin{tikzpicture}[x=1cm,y=1cm,line cap=round,line join=round]', body, '\\end{tikzpicture}').join('\n');
    const S = app.S, xyz = S.objects.filter((x) => x.type === 'point' && x.name && x.v && !x.err && !x.hidden && (!o.range || o.range === 'all' || pickSet(app, o.range === 'fig').has(x.id)));
    const note = xyz.length ? '% 各点的空间坐标（备用）：\n' + xyz.map((x) => '%   ' + x.name + ' = (' + S.localPt(x).map((v) => +v.toFixed(4)).join(', ') + ')').join('\n') + '\n' : '';
    const han = HAN.test(pic.replace(/^ *%.*$/gm, ''));
    if (!o.doc) return '% 导言区需要：\\usepackage{tikz,amsmath}' + (han ? '，以及 \\usepackage{ctex}（含中文，用 XeLaTeX 编译）' : '') + '\n' + note + pic + '\n';
    return '% 用 ' + (han ? 'XeLaTeX' : 'pdfLaTeX 或 XeLaTeX') + ' 编译\n\\documentclass[tikz,border=4pt]{standalone}\n\\usepackage{amsmath}\n' + (han ? '\\usepackage{ctex}\n' : '') + '\\begin{document}\n' + note + pic + '\n\\end{document}\n';
  }

  // ================================================================ PDF
  async function deflate(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    const st = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(st).arrayBuffer());
  }
  const bin = (s) => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
  /** o: { paper: 'fit' | 'a4' | 'a4l' }；线条和字母是矢量，中文和特殊符号以高清图嵌入 */
  async function pdf(s, o, title) {
    const { dl, box } = s, objs = [], add = (head, data) => { objs.push({ head, data }); return objs.length; };
    const f = (x) => String(+x.toFixed(3)), rgb = (c) => rgba(c).slice(0, 3).map((x) => f(x / 255)).join(' ');
    const catalog = add(''), pages = add(''), page = add(''), body = add('');
    const fonts = { F1: add('<</Type/Font/Subtype/Type1/BaseFont/Times-Italic/Encoding/WinAnsiEncoding>>'), F2: add('<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>') };
    const gs = new Map(), sh = [], im = [], ops = [];
    const alpha = (a) => { a = +Math.max(0, Math.min(1, a)).toFixed(2); if (!gs.has(a)) gs.set(a, add('<</Type/ExtGState/ca ' + a + '/CA ' + a + '>>')); return '/G' + gs.get(a) + ' gs'; };
    const path = (pts) => pts.map((p, i) => f(p[0]) + ' ' + f(p[1]) + (i ? ' l' : ' m')).join('\n');
    const pen = document.createElement('canvas').getContext('2d');
    const textImage = async (it) => { // 中文等：画成 6 倍大小的透明图
      const K = 6, cv = document.createElement('canvas'), pad = 3;
      pen.font = B.font(it); const w = it.parts.reduce((t, p) => { pen.font = B.font(it, p.sub); return t + pen.measureText(p.t).width; }, 0), hh = it.size * 1.6;
      cv.width = Math.ceil((w + 2 * pad) * K); cv.height = Math.ceil(hh * K);
      const c = cv.getContext('2d'); c.scale(K, K);
      B.drawItem(c, Object.assign({}, it, { x: pad, y: hh / 2, align: 'left', color: '#000', bg: null }));
      const d = c.getImageData(0, 0, cv.width, cv.height).data, m = new Uint8Array(cv.width * cv.height);
      for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3];
      const z = await deflate(m), mask = add('<</Type/XObject/Subtype/Image/Width ' + cv.width + '/Height ' + cv.height + '/ColorSpace/DeviceGray/BitsPerComponent 8' + (z ? '/Filter/FlateDecode' : ''), z || m);
      const id = add('<</Type/XObject/Subtype/Image/Width 1/Height 1/ColorSpace/DeviceRGB/BitsPerComponent 8/SMask ' + mask + ' 0 R', new Uint8Array(rgba(it.color).slice(0, 3)));
      im.push(id);
      const x = (it.align === 'center' ? it.x - w / 2 : it.align === 'right' ? it.x - w : it.x) - pad, W = cv.width / K, H = cv.height / K;
      return { w, op: 'q ' + f(W) + ' 0 0 ' + f(-H) + ' ' + f(x) + ' ' + f(it.y + H / 2) + ' cm /I' + id + ' Do Q' };
    };
    if (o.bg) ops.push('q ' + rgb(o.bg) + ' rg ' + [box.x, box.y, box.w, box.h].map(f).join(' ') + ' re f Q');
    for (const l of LAYERS) for (const it of dl[l]) {
      const A = (c) => (it.alpha == null ? 1 : it.alpha) * rgba(c)[3];
      if (it.k === 'path') { if (it.pts.length > 1) ops.push('q ' + alpha(A(it.color)) + ' ' + rgb(it.color) + ' RG ' + f(it.width) + ' w [' + (it.dash || []).map(f).join(' ') + '] 0 d', path(thin(it.pts, 0.03)), 'S Q'); }
      else if (it.k === 'poly') ops.push('q ' + alpha(A(it.fill)) + ' ' + rgb(it.fill) + ' rg', path(it.pts), 'h f Q');
      else if (it.k === 'mesh') ops.push('q ' + alpha(A(it.fill)) + ' ' + rgb(it.fill) + ' rg', B.ccw(it).map((t) => path(t) + ' h').join('\n'), 'f Q');
      else if (it.k === 'sphere') {
        const st = B.sphereStops(it.color), fn = st.slice(1).map((b, i) => '<</FunctionType 2/Domain[0 1]/C0[' + rgb(st[i][1]) + ']/C1[' + rgb(b[1]) + ']/N 1>>').join('');
        const id = add('<</ShadingType 3/ColorSpace/DeviceRGB/Coords[' + [it.cx - it.r * 0.38, it.cy - it.r * 0.42, it.r * 0.04, it.cx, it.cy, it.r * 1.02].map(f).join(' ') + ']/Extend[true true]/Function<</FunctionType 3/Domain[0 1]/Functions[' + fn + ']/Bounds[' + st.slice(1, -1).map((x) => x[0]).join(' ') + ']/Encode[' + st.slice(1).map(() => '0 1').join(' ') + ']>>>>');
        sh.push(id);
        ops.push('q ' + alpha(it.alpha), path(it.pts), 'h W n /S' + id + ' sh Q');
      } else if (it.k === 'dot') {
        const k = 0.5523 * it.r, { x, y, r } = it, c = (...a) => a.map(f).join(' ') + ' c';
        ops.push('q ' + (it.fill ? rgb(it.fill) + ' rg ' : '') + (it.stroke ? rgb(it.stroke) + ' RG ' + f(it.sw || 1) + ' w ' : '') + f(x + r) + ' ' + f(y) + ' m', c(x + r, y + k, x + k, y + r, x, y + r), c(x - k, y + r, x - r, y + k, x - r, y), c(x - r, y - k, x - k, y - r, x, y - r), c(x + k, y - r, x + r, y - k, x + r, y), (it.fill && it.stroke ? 'B' : it.fill ? 'f' : 'S') + ' Q');
      } else if (it.k === 'text') {
        const plain = it.parts.every((p) => /^[\x20-\x7e]*$/.test(p.t)), fam = it.italic ? 'italic {}px "Times New Roman", Times, serif' : '{}px Helvetica, Arial, sans-serif';
        let w = 0, op;
        if (!plain) { const r = await textImage(it); w = r.w; op = r.op; }
        else {
          const ws = it.parts.map((p) => { pen.font = fam.replace('{}', it.size * (p.sub ? 0.66 : 1)); const m = pen.measureText(p.t).width; w += m; return m; });
          let x = it.align === 'center' ? it.x - w / 2 : it.align === 'right' ? it.x - w : it.x;
          const base = it.y + it.size * (it.italic ? 0.3 : 0.35), out = ['BT ' + rgb(it.color) + ' rg'];
          it.parts.forEach((p, i) => { out.push((it.italic ? '/F1 ' : '/F2 ') + f(it.size * (p.sub ? 0.66 : 1)) + ' Tf 1 0 0 -1 ' + f(x) + ' ' + f(base + (p.sub ? it.size * 0.2 : 0)) + ' Tm (' + p.t.replace(/[\\()]/g, '\\$&') + ') Tj'); x += ws[i]; });
          op = out.join('\n') + ' ET';
        }
        if (it.bg) ops.push('q ' + alpha(rgba(it.bg)[3]) + ' ' + rgb(it.bg) + ' rg ' + [(it.align === 'center' ? it.x - w / 2 : it.x) - 3, it.y - it.size * 0.62, w + 6, it.size * 1.3].map(f).join(' ') + ' re f Q');
        ops.push(op);
      }
    }
    let W = box.w * 0.75, H = box.h * 0.75, k = 0.75, x0 = 0, y0 = 0;
    if (o.paper !== 'fit') {
      [W, H] = o.paper === 'a4l' ? [841.89, 595.28] : [595.28, 841.89];
      k = Math.min((W - 100) / box.w, (H - 100) / box.h, 1.1); // 四周留白，图小时不硬撑满
      x0 = (W - box.w * k) / 2; y0 = o.paper === 'a4l' ? (H - box.h * k) / 2 : 50;
    }
    const src = bin('1 J 1 j ' + f(k) + ' 0 0 ' + f(-k) + ' ' + f(x0 - box.x * k) + ' ' + f(H - y0 + box.y * k) + ' cm\n' + ops.join('\n')), z = await deflate(src);
    objs[body - 1] = { head: '<<' + (z ? '/Filter/FlateDecode' : ''), data: z || src };
    objs[catalog - 1].head = '<</Type/Catalog/Pages ' + pages + ' 0 R>>';
    objs[pages - 1].head = '<</Type/Pages/Count 1/Kids[' + page + ' 0 R]>>';
    const dict = (l, p) => l.map((i) => '/' + p + i + ' ' + i + ' 0 R').join('');
    objs[page - 1].head = '<</Type/Page/Parent ' + pages + ' 0 R/MediaBox[0 0 ' + f(W) + ' ' + f(H) + ']/Contents ' + body + ' 0 R/Resources<</Font<</F1 ' + fonts.F1 + ' 0 R/F2 ' + fonts.F2 + ' 0 R>>/ExtGState<<' + dict([...gs.values()], 'G') + '>>/Shading<<' + dict(sh, 'S') + '>>/XObject<<' + dict(im, 'I') + '>>>>>>';
    const utf = 'FEFF' + [...(title || '')].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
    const info = add('<</Title<' + utf + '>/Producer(Sogeo)>>');
    const out = [bin('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n')], at = [];
    let len = out[0].length;
    const push = (u) => { out.push(u); len += u.length; };
    objs.forEach((b, i) => { at.push(len); push(bin((i + 1) + ' 0 obj\n' + b.head + (b.data ? '/Length ' + b.data.length + '>>\nstream\n' : ''))); if (b.data) { push(b.data); push(bin('\nendstream')); } push(bin('\nendobj\n')); });
    const x = len;
    push(bin('xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + at.map((a) => String(a).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<</Size ' + (objs.length + 1) + '/Root ' + catalog + ' 0 R/Info ' + info + ' 0 R>>\nstartxref\n' + x + '\n%%EOF\n'));
    return new Blob(out, { type: 'application/pdf' });
  }

  // ================================================================ GIF
  /** 256 色调色板（中位切分）；返回 { pal: [[r,g,b]…], lut } */
  function palette(list) {
    const cnt = new Map();
    for (const d of list) for (let i = 0; i < d.length; i += 4) { const k = ((d[i] >> 3) << 11) | ((d[i + 1] >> 2) << 5) | (d[i + 2] >> 3); cnt.set(k, (cnt.get(k) || 0) + 1); }
    const px = [...cnt].map(([k, n]) => [((k >> 11) & 31) * 255 / 31, ((k >> 5) & 63) * 255 / 63, (k & 31) * 255 / 31, Math.sqrt(n)]);
    const span = (b) => { let m = -1, ax = 0; for (let c = 0; c < 3; c++) { let lo = 256, hi = -1; for (const p of b) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; } if (hi - lo > m) { m = hi - lo; ax = c; } } return { b, m, ax }; };
    const bs = [span(px)];
    while (bs.length < 255) {
      let at = -1, best = 0;
      bs.forEach((x, i) => { const s = x.b.length > 1 ? x.m * Math.sqrt(x.b.reduce((t, p) => t + p[3], 0)) : 0; if (s > best) { best = s; at = i; } });
      if (at < 0) break;
      const { b, ax } = bs.splice(at, 1)[0]; b.sort((p, q) => p[ax] - q[ax]);
      let half = b.reduce((t, p) => t + p[3], 0) / 2, i = 0; while (i < b.length - 2 && (half -= b[i][3]) > 0) i++;
      bs.push(span(b.slice(0, i + 1)), span(b.slice(i + 1)));
    }
    const pal = bs.map(({ b }) => { const w = b.reduce((t, p) => t + p[3], 0); return [0, 1, 2].map((c) => Math.round(b.reduce((t, p) => t + p[c] * p[3], 0) / w)); });
    return { pal, lut: new Int16Array(65536).fill(-1) };
  }
  function indexed(d, P) {
    const { pal, lut } = P, out = new Uint8Array(d.length / 4);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      const k = ((d[i] >> 3) << 11) | ((d[i + 1] >> 2) << 5) | (d[i + 2] >> 3);
      if (lut[k] < 0) { const r = ((k >> 11) & 31) * 255 / 31, g = ((k >> 5) & 63) * 255 / 63, b = (k & 31) * 255 / 31; let m = 1e9; for (let c = 0; c < pal.length; c++) { const q = pal[c], e = (q[0] - r) ** 2 + (q[1] - g) ** 2 + (q[2] - b) ** 2; if (e < m) { m = e; lut[k] = c; } } }
      out[j] = lut[k];
    }
    return out;
  }
  function lzw(ix) {
    const out = [8]; let blk = [], acc = 0, nb = 0, size = 9, next = 258, dict = new Map();
    const put = (c) => { acc |= c << nb; nb += size; while (nb >= 8) { blk.push(acc & 255); acc >>>= 8; nb -= 8; if (blk.length === 255) { out.push(255); for (const b of blk) out.push(b); blk = []; } } };
    put(256);
    let cur = ix[0];
    for (let i = 1; i < ix.length; i++) {
      const k = cur * 256 + ix[i], n = dict.get(k);
      if (n !== undefined) { cur = n; continue; }
      put(cur);
      if (next < 4096) { if (next === 1 << size && size < 12) size++; dict.set(k, next++); } else { put(256); dict = new Map(); next = 258; size = 9; }
      cur = ix[i];
    }
    put(cur); put(257);
    if (nb) blk.push(acc & 255);
    if (blk.length) { out.push(blk.length); for (const b of blk) out.push(b); }
    out.push(0);
    return new Uint8Array(out);
  }
  class Gif {
    constructor(w, hh, P, delay) {
      this.w = w; this.h = hh; this.P = P; this.delay = delay; this.prev = null;
      const head = [71, 73, 70, 56, 57, 97, w & 255, w >> 8, hh & 255, hh >> 8, 0xf7, 0, 0];
      for (let i = 0; i < 256; i++) head.push(...(P.pal[i] || [0, 0, 0]));
      head.push(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0);
      this.out = [new Uint8Array(head)];
    }
    /** 与上一帧相同的像素写成透明，文件小很多 */
    frame(d, hold) {
      const ix = indexed(d, this.P), put = this.prev ? ix.map((c, i) => (c === this.prev[i] ? 255 : c)) : ix, t = this.delay + (hold || 0), { w, h: hh } = this;
      this.out.push(new Uint8Array([0x21, 0xf9, 4, 0x05, t & 255, t >> 8, 255, 0, 0x2c, 0, 0, 0, 0, w & 255, w >> 8, hh & 255, hh >> 8, 0]), lzw(put));
      this.prev = ix;
    }
    blob() { return new Blob(this.out.concat(new Uint8Array([0x3b])), { type: 'image/gif' }); }
  }

  // ================================================================ 动画
  /** 能动起来的东西：转动、俯仰，以及所有滑动条（题目的动点、控件、参数）。min / max 为可填的范围，from / to 为默认起止 */
  function motions(app) {
    const S = app.S, P = SG.Problem, cam = app.cam, seen = new Set(), obl = cam.mode === 'oblique', a0 = Math.round(obl ? cam.yaw : cam.az), e0 = Math.round(cam.el);
    const out = [{ id: 'spin', label: '左右转', unit: '°', from: a0, to: a0 + 360, now: obl ? cam.yaw : cam.az }];
    if (!obl) out.push({ id: 'tilt', label: '上下翻', unit: '°', from: e0, to: e0 < 45 ? 80 : 10, now: cam.el });
    const add = (prm, label) => { try { const r = P.resolveParam(app, prm), k = r.o.id + '|' + r.p.key; if (seen.has(k) || !(r.max > r.min)) return; seen.add(k); out.push({ id: k, label, r, min: r.min, max: r.max, from: r.min, to: r.max, unit: r.p.unit || r.o.def.unit || '' }); } catch (e) { /* 失效的略过 */ } };
    for (const p of (app.problem && app.problem.panel && app.problem.panel.params) || []) add(p, p.label || p.target);
    for (const c of app.controls) if (c.type === 'slider') add(c, c.label || c.target);
    for (const o of SG.Params ? SG.Params.all(S) : []) if (!o.def.expr) add({ target: o.name }, '参数 ' + o.name);
    for (const o of S.objects) if (o.type === 'point' && !o.locked && !o.hidden && o.def.kind === 'onLine') add({ target: o.name || o.id }, '动点 ' + (o.name || ''));
    return out;
  }
  /**
   * 选中的动作：o.moves = { id: { on, from, to } }（不写时用 o.motion 指定的一个）。
   * back：走到头再回来；整圈的转动不用回头，接着转就能循环。
   */
  function chosen(app, o) {
    const all = motions(app), mv = o.moves || { [o.motion || 'spin']: { on: true } };
    const l = all.filter((m) => mv[m.id] && mv[m.id].on).map((m) => { const c = mv[m.id], num = (v, d) => (isFinite(parseFloat(v)) ? parseFloat(v) : d), lim = (v) => (m.r ? Math.max(m.min, Math.min(m.max, v)) : v); const from = lim(num(c.from, m.from)), to = lim(num(c.to, m.to)); return Object.assign({}, m, { from, to, full: m.id === 'spin' && from !== to && Math.abs(to - from) % 360 < 1e-6 }); });
    if (!l.length) throw new Error('请至少勾选一个动作');
    return l;
  }
  /** 把画面临时摆到第 k 步（0～1），画完马上复原，不影响正在用的界面 */
  function withStep(app, ms, k, back, fn) {
    const S = app.S, cam = app.cam, P = SG.Problem, undo = [];
    try {
      for (const m of ms) {
        const t = back && !m.full ? (k < 0.5 ? 2 * k : 2 - 2 * k) : k, v = m.from + (m.to - m.from) * t;
        if (m.r) { const v0 = P.getP(app, m.r); undo.push(() => P.setP(app, m.r, v0)); P.setP(app, m.r, v); continue; }
        const pick = (q) => (m.id === 'tilt' ? 'el' : q.mode === 'oblique' ? 'yaw' : 'az'), key = pick(cam), a0 = cam[key], d = v - m.now;
        undo.push(() => { cam[key] = a0; }); cam[key] = a0 + d;
        for (const f of S.figs) if (f !== app.figs.cur() && f.view && !f.pin && !f.flat) { const w = f.view; undo.push(() => { f.view = w; }); f.view = Object.assign({}, w, { [pick(w)]: w[pick(w)] + d }); }
      }
      cam.update(); S.recompute();
      return fn();
    } finally { for (const f of undo.reverse()) f(); cam.update(); S.recompute(); app.figs.settle(); }
  }
  const join = (b, q) => (b ? { x0: Math.min(b.x0, q.x), y0: Math.min(b.y0, q.y), x1: Math.max(b.x1, q.x + q.w), y1: Math.max(b.y1, q.y + q.h) } : { x0: q.x, y0: q.y, x1: q.x + q.w, y1: q.y + q.h });
  const rect = (b) => ({ x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 });
  /** 左上角面板的文字画在图形范围 raw 的上方 */
  const withHud = (app, dl, raw, lines) => { const b = SG.HUD.addToExport({ view: { exportHud: true }, hudUI: { exportLines: () => lines } }, dl, raw); return { x: b.x - MARGIN, y: b.y - MARGIN, w: b.w + 2 * MARGIN, h: b.h + 2 * MARGIN }; };
  const grow = (b) => ({ x: b.x - MARGIN, y: b.y - MARGIN, w: b.w + 2 * MARGIN, h: b.h + 2 * MARGIN });

  /** 做成动图时只取前几秒 */
  const clip = (r, format) => (format === 'gif' && r.seconds > GIF_MAX ? Object.assign({}, r, { seconds: GIF_MAX, frames: r.frames.slice(0, Math.round(r.frames.length * GIF_MAX / r.seconds)) }) : r);
  /** 动画的画面来源：{ box, at(0～1) → {dl, box} }。录下来的用 o.rec，否则按选中的动作生成。图形范围先定好，画面和文字都不会跳 */
  function source(app, o) {
    const opt = Object.assign({}, o, { hud: false, box: null, rough: true });
    const lay = (get, n, hudOf) => {
      let raw = null, box = null;
      for (let i = 0; i < n; i++) { const b = B.contentBox(get(i / n)); raw = join(raw, b); }
      raw = rect(raw);
      box = grow(raw);
      if (o.hud) { let u = null; for (let i = 0; i < n; i++) { const l = hudOf(i / n); u = join(u, l.length ? withHud(app, { labels: [] }, raw, l) : box); } box = rect(u); }
      return { raw, box };
    };
    if (o.rec) {
      const F = o.rec.frames, pick = (t) => F[Math.min(F.length - 1, Math.floor(t * F.length))], W = o.rec.w, H = o.rec.h;
      const U = [...new Set(F)], at = (t) => U[Math.min(U.length - 1, Math.round(t * U.length))]; // 没动的时候各帧是同一份，不重复算
      const r = lay((t) => at(t).dl, U.length, (t) => at(t).lines), c = { x0: Math.max(-MARGIN, r.box.x), y0: Math.max(-MARGIN - 200, r.box.y), x1: Math.min(W + MARGIN, r.box.x + r.box.w), y1: Math.min(H + MARGIN, r.box.y + r.box.h) };
      const box = o.hud ? rect(c) : rect(Object.assign(c, { y0: Math.max(0, c.y0) }));
      return { box, at: (t) => { const f = pick(t), dl = Object.assign({}, f.dl, { labels: f.dl.labels.slice() }); if (o.hud && f.lines.length) withHud(app, dl, r.raw, f.lines); if (o.bw) toBW(dl); return { dl, box }; } };
    }
    const ms = chosen(app, o), back = o.back !== false, step = (t, fn) => withStep(app, ms, t, back, fn), lines = () => (o.hud && app.hudUI ? app.hudUI.exportLines() : []);
    const r = lay((t) => step(t, () => shot(app, opt).dl), 24, (t) => step(t, lines));
    return { box: r.box, ends: !back && !ms.every((m) => m.full), at: (t) => step(t, () => { const s = shot(app, opt), l = lines(); if (l.length) withHud(app, s.dl, r.raw, l); return { dl: s.dl, box: r.box }; }) };
  }
  const VIDEO = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const videoType = () => (typeof MediaRecorder === 'undefined' ? null : VIDEO.find((t) => MediaRecorder.isTypeSupported(t)) || null);
  /** o: { moves | motion | rec, back, seconds, fps, size, format:'gif'|'video', … }；tell(进度 0～1)，返回 { blob, ext } */
  async function animate(app, o, tell, signal) {
    const src = source(app, o), box = src.box, sec = o.rec ? o.rec.seconds : o.seconds, fps = o.fps || 20;
    const k = Math.min(4, o.size / Math.max(box.w, box.h)), bg = bgOf(app, Object.assign({}, o, { clear: false })), cv = document.createElement('canvas');
    const fixed = { x: box.x, y: box.y, w: 2 * Math.round(box.w * k / 2) / k, h: 2 * Math.round(box.h * k / 2) / k };
    const at = (t) => paint({ dl: src.at(t).dl, box: fixed }, k, bg, cv);
    const stop = () => { if (signal && signal.aborted) throw new DOMException('已取消', 'AbortError'); };
    if (o.format === 'gif') {
      const N = Math.max(2, Math.round(sec * fps)), T = (i) => (src.ends ? Math.min(i / (N - 1), 1) : i / N), grab = () => cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, samples = [];
      for (let i = 0; i < 6; i++) { at(i / 6); samples.push(grab()); }
      const gif = new Gif(cv.width, cv.height, palette(samples), Math.round(100 / fps));
      for (let i = 0; i < N; i++) { stop(); at(T(i)); gif.frame(grab(), i === N - 1 && (src.ends || o.rec) ? 80 : 0); tell((i + 1) / N); await sleep(); }
      return { blob: gif.blob(), ext: 'gif' };
    }
    const type = videoType();
    if (!type) throw new Error('这个浏览器不支持录视频，请改用 GIF');
    at(0);
    const st = cv.captureStream(30), rec = new MediaRecorder(st, { mimeType: type, videoBitsPerSecond: 8e6 }), parts = [];
    const end = new Promise((ok, no) => { rec.onstop = ok; rec.onerror = (e) => no(e.error || new Error('录制失败')); });
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    rec.start(200);
    const t0 = performance.now(), T = sec * 1000;
    try {
      for (;;) { stop(); const t = (performance.now() - t0) / T; if (t >= 1) break; at(t); tell(t); await new Promise((r) => requestAnimationFrame(r)); }
      at(src.ends || o.rec ? 1 : 0); await sleep(src.ends || o.rec ? 400 : 60);
    } finally { rec.stop(); await end; st.getTracks().forEach((x) => x.stop()); }
    return { blob: new Blob(parts, { type: type.split(';')[0] }), ext: type.includes('mp4') ? 'mp4' : 'webm' };
  }

  // ================================================================ 录下自己的操作
  /** 倒数 3 秒后开始，录到时间到或点“停止”。记下的是每一刻的图形，不是截屏，所以不会拍到菜单和鼠标。取消时返回 null */
  function record(app, seconds) {
    return new Promise((done) => {
      const stage = app.canvas.parentElement, FPS = 20, frames = [], txt = h('b'), dot = h('i', { class: 'rec-dot' });
      let t0 = 0, timer = 0, over = false, key = '', same = null;
      const end = (keep) => { if (over) return; over = true; clearInterval(timer); bar.remove(); big.remove(); document.body.classList.remove('recording'); done(keep && frames.length > 1 ? { frames, seconds: frames.length / FPS, w: app.canvas.clientWidth, h: app.canvas.clientHeight } : null); };
      const stopB = h('button', { class: 'btn primary', onclick: () => end(true) }, '■ 停止'), bar = h('div', { id: 'recbar' }, dot, txt, stopB, h('button', { class: 'btn', onclick: () => end(false) }, '取消')), big = h('div', { id: 'reccount' });
      stage.append(bar, big);
      const grab = () => {
        const ink = app.ink, old = ink.strokes, g = ink.g;
        try { if (g && g.kind === 'write' && g.s) ink.strokes = old.concat(g.s); const f = { dl: shot(app, { range: 'all', ink: true, board: true, rough: true }).dl, lines: app.hudUI ? app.hudUI.exportLines() : [] }, k = JSON.stringify([f.dl, f.lines]); if (k !== key) { key = k; same = f; } frames.push(same); } finally { ink.strokes = old; }
      };
      let n = 3;
      stopB.style.display = 'none';
      const count = () => { if (over) return; if (n > 0) { big.textContent = n--; big.style.animation = 'none'; void big.offsetWidth; big.style.animation = ''; txt.textContent = '准备…'; setTimeout(count, SG.Motion.calm() ? 300 : 800); return; } begin(); };
      const begin = () => {
        big.remove(); stopB.style.display = ''; document.body.classList.add('recording'); t0 = performance.now(); grab();
        timer = setInterval(() => {
          const t = (performance.now() - t0) / 1000;
          txt.textContent = '录制中 ' + Math.min(t, seconds).toFixed(1) + ' / ' + seconds + ' 秒';
          const want = Math.min(seconds, t) * FPS; // 机器忙漏了几拍时补上，时长才准
          if (frames.length < want) { grab(); while (frames.length < want - 1) frames.push(frames[frames.length - 1]); }
          if (t >= seconds) end(true);
        }, 1000 / FPS / 2);
      };
      count();
    });
  }

  // ================================================================ 导出窗口
  const KINDS = [['png', 'PNG 图片'], ['svg', 'SVG'], ['pdf', 'PDF'], ['tikz', 'TikZ'], ['anim', 'GIF / 视频'], ['html', '可交互网页']];
  const TELL = {
    png: '', svg: '矢量图，插入 Word、PPT 后放大也不糊。', pdf: '矢量，适合打印和发给别人。', tikz: 'LaTeX 里的画图代码，按现在看到的角度生成，虚线实线都在。',
    anim: '', html: '一个文件，双击就能打开，没网也行。对方能转图、拖动点和滑动条、看题目和数据，但不能改图。右上角可以跳到网页版继续编辑。',
  };
  const DEF = { kind: 'png', range: 'all', clear: false, scale: 3, bw: false, paper: 'fit', width: 7, doc: false, mode: 'move', back: true, format: 'gif', seconds: 4, limGif: 5, limVideo: 30, size: 640 };
  const GIF_MAX = 5; // 录下的操作做成动图时最多几秒（再长文件太大），视频可以到 1 分钟
  function open(app, kind) {
    const o = Object.assign({}, DEF, UI.LS.get('sg.export', {}));
    if (kind) o.kind = kind;
    o.range = app.sel.length ? o.range : 'all';
    const ms = motions(app), mv = (app._moves = app._moves || {});
    if (!ms.some((m) => mv[m.id] && mv[m.id].on)) mv.spin = Object.assign({}, mv.spin, { on: true });
    const isRec = () => o.kind === 'anim' && o.mode === 'rec';
    const opt = () => Object.assign({ ink: app.view.exportInk !== false, hud: app.view.exportHud !== false, board: true }, o, { clear: o.clear && o.kind === 'png', fps: 20, moves: mv, rec: isRec() && app._rec ? clip(app._rec, o.format) : null });
    const box = h('div', { class: 'ex-opts' }), view = h('div', { class: 'ex-view' }), tabs = h('div', { class: 'sw ex-tabs' }), msg = h('div', { class: 'note ex-msg' });
    let ctrl = null, timer = 0, play = 0;
    const save = () => UI.LS.set('sg.export', Object.assign({}, o));
    const set = (k, v, redraw) => { o[k] = v; save(); if (redraw) build(); show(); };
    const row = (label, ...x) => h('div', { class: 'field' }, h('label', null, label), ...x);
    const seg = (k, list, redraw) => h('div', { class: 'ex-seg' }, list.map(([v, l, tip]) => h('button', { class: o[k] === v ? 'on' : '', title: tip || '', onclick: (e) => { for (const b of e.target.parentNode.children) b.classList.toggle('on', b === e.target); set(k, v, redraw); } }, l)));
    const check = (label, on, fn) => h('label', { class: 'tx-chk' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => { fn(e.target.checked); show(); } }), label);
    const build = () => {
      tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === o.kind));
      box.innerHTML = '';
      const K = o.kind, img = K !== 'html' && K !== 'anim';
      const tip = TELL[K]; if (tip) box.append(h('div', { class: 'info' }, tip));
      if (img && app.sel.length) box.append(row('范围', seg('range', [['all', '全部'], ['fig', '选中的整个图形', '选中的东西所在的那一个图形，连同它的截面、辅助线和标注'], ['sel', '只要选中的', '只有选中的对象，连同它的端点、边和标注']])));
      if (K === 'png') box.append(row('清晰度', seg('scale', [[2, '2 倍'], [3, '3 倍'], [4, '4 倍'], [6, '6 倍']])), row('背景', seg('clear', [[false, '白色'], [true, '透明']])));
      if (img) box.append(row('颜色', seg('bw', [[false, '彩色'], [true, '黑白打印']])));
      if (K === 'pdf') box.append(row('纸张', seg('paper', [['fit', '按图的大小'], ['a4', 'A4 竖放'], ['a4l', 'A4 横放']])));
      if (K === 'tikz') box.append(row('图宽', h('input', { type: 'number', class: 'num', min: 2, max: 20, step: 0.5, value: o.width, onchange: (e) => { const v = parseFloat(e.target.value); set('width', isFinite(v) ? Math.max(2, Math.min(20, v)) : 7); e.target.value = o.width; } }), h('span', { class: 'unit' }, '厘米')), row('内容', seg('doc', [[false, '只要图', '贴进已有的文档'], [true, '完整文档', '单独就能编译']])));
      if (K === 'anim') {
        const vt = videoType();
        box.append(row('方式', seg('mode', [['move', '自动动起来'], ['rec', '录下我的操作']], true)));
        if (o.mode === 'move') {
          const list = h('div', { class: 'ex-moves' });
          for (const m of motions(app)) {
            const c = (mv[m.id] = Object.assign({ on: false }, mv[m.id])), f = (v) => +(+v).toFixed(3);
            const inp = (k) => h('input', { type: 'number', step: 'any', class: 'num', title: m.r ? '可以填 ' + f(m.min) + ' ～ ' + f(m.max) : '', value: f(c[k] != null ? c[k] : m[k]), onchange: (e) => { let v = parseFloat(e.target.value); if (!isFinite(v)) v = m[k]; if (m.r) v = Math.max(m.min, Math.min(m.max, v)); c[k] = v; e.target.value = f(v); show(); } });
            const rng = h('div', { class: 'ex-rng' }, '从', inp('from'), '到', inp('to'), m.unit); rng.style.display = c.on ? '' : 'none';
            list.append(h('div', { class: 'ex-mv' + (c.on ? ' on' : '') }, h('label', { class: 'tx-chk' }, h('input', { type: 'checkbox', checked: c.on, onchange: (e) => { c.on = e.target.checked; rng.style.display = c.on ? '' : 'none'; rng.parentNode.classList.toggle('on', c.on); show(); } }), m.label), rng));
          }
          box.append(row('动作', list), row('走法', seg('back', [[true, '来回'], [false, '只走一遍']])));
        } else box.append(row('最长', o.format === 'gif' ? seg('limGif', [[3, '3 秒'], [5, '5 秒']]) : seg('limVideo', [[10, '10 秒'], [30, '30 秒'], [60, '1 分钟']])), h('div', { class: 'note' }, app._rec ? (o.format === 'gif' && app._rec.seconds > GIF_MAX ? '录了 ' + app._rec.seconds.toFixed(0) + ' 秒，做成动图只取前 ' + GIF_MAX + ' 秒；要完整的请选视频。' : '左边是刚才录下的操作。不满意可以重录。') : '点“开始录制”后回到画板，倒数 3 秒开始。转图、拖点、拖滑动条、写字都会录下来，鼠标和菜单不会。'),
          app._rec ? h('div', { class: 'btnrow' }, h('button', { class: 'ex-again', onclick: () => startRec() }, '重新录制')) : null);
        box.append(
          row('格式', seg('format', [['gif', 'GIF'], ['video', '视频' + (vt ? '（' + (vt.includes('mp4') ? 'MP4' : 'WebM') + '）' : '')]], true)),
          o.mode === 'move' ? row('时长', seg('seconds', [[2, '2 秒'], [4, '4 秒'], [6, '6 秒'], [10, '10 秒']])) : '', row('大小', seg('size', [[480, '小'], [640, '中'], [960, '大'], [1280, '特大']])),
          h('div', { class: 'note' }, o.format === 'gif' ? 'GIF 会循环播放，能直接放进 PPT、微信。' : vt && vt.includes('mp4') ? '录视频时请停在这个页面，不要切走。' : '这个浏览器只能录成 WebM，PPT 可能放不了；要放 PPT 请选 GIF，或换新版 Chrome、Edge。'));
      }
      if (K !== 'html' && K !== 'tikz' && o.range === 'all') box.append(h('div', { class: 'ex-chk' }, check('附带左上角面板', app.view.exportHud !== false, (v) => { app.view.exportHud = v; app.saveSettings(); }), check('附带画笔笔记', app.view.exportInk !== false, (v) => { app.view.exportInk = v; app.saveSettings(); })));
      if (K === 'tikz') box.append(h('div', { class: 'btnrow' }, h('button', { class: 'ex-copy', onclick: () => navigator.clipboard.writeText(tikz(app, opt())).then(() => UI.toast('TikZ 代码已复制', 'ok'), () => UI.toast('浏览器不允许复制，请用“导出”下载', 'err')) }, '复制代码')));
    };
    const okBtn = () => document.querySelector('#modal .foot .primary'), label = () => { const b = okBtn(); if (b && !ctrl) b.textContent = isRec() && !app._rec ? '开始录制' : '导出'; };
    const startRec = async () => { const c = document.querySelector('#modal .foot button'); c.click(); const r = await record(app, o.format === 'gif' ? o.limGif : o.limVideo); if (r) app._rec = r; open(app, 'anim'); };
    const show = () => { label(); clearTimeout(timer); timer = setTimeout(preview, 60); };
    const preview = () => {
      view.innerHTML = ''; msg.textContent = ''; cancelAnimationFrame(play);
      if (!view.isConnected) return;
      try {
        if (o.kind === 'html') { view.append(h('div', { class: 'ex-web' }, h('b', null, app.baseName()), h('span', null, [app.problem ? '题目' : '', (app.problem && ((app.problem.panel || {}).params || []).length) || app.controls.length || (SG.Params && SG.Params.all(app.S).length) ? '滑动条、控件' : '', '图形与数据'].filter(Boolean).join(' · ')))); return; }
        if (o.kind === 'tikz') { view.append(h('pre', { class: 'ex-code' }, tikz(app, opt()))); return; }
        const p = opt();
        if (o.kind === 'anim') { // 直接放给你看
          if (isRec() && !p.rec) { view.append(h('div', { class: 'ex-web' }, h('i', { class: 'rec-dot big' }), h('span', null, '还没有录制'))); return; }
          const src = source(app, p), sec = p.rec ? p.rec.seconds : p.seconds, k = Math.min(2, 560 / src.box.w, 380 / src.box.h), cv = document.createElement('canvas'), t0 = performance.now(), bg = bgOf(app, p);
          view.append(cv); msg.textContent = (p.rec ? '录了 ' : '') + +sec.toFixed(1) + ' 秒';
          let last = -99;
          const tick = (t) => { if (!cv.isConnected || ctrl) return; if (t - last > 45) { last = t; const q = (Math.max(0, t - t0) / 1000) % (sec + (src.ends || p.rec ? 0.6 : 0)); paint(src.at(Math.min(1, q / sec)), k, bg, cv); } play = requestAnimationFrame(tick); };
          tick(t0); return;
        }
        const s = shot(app, p), k = Math.min(2, 640 / s.box.w, 400 / s.box.h);
        const cv = paint(s, k, bgOf(app, p)); cv.className = o.clear && o.kind === 'png' ? 'ex-clear' : '';
        view.append(cv);
        if (o.kind === 'png') msg.textContent = Math.round(s.box.w * o.scale) + ' × ' + Math.round(s.box.h * o.scale) + ' 像素';
      } catch (e) { view.append(h('div', { class: 'info err' }, '预览失败：' + e.message)); }
    };
    for (const [k, l] of KINDS) { const b = h('button', { onclick: () => { if (!ctrl) { o.kind = k; save(); build(); show(); } } }, l); b.dataset.k = k; tabs.append(b); }
    const go = async (close) => {
      if (ctrl) return;
      if (isRec() && !app._rec) { startRec(); return; }
      ctrl = new AbortController();
      const btn = document.querySelector('#modal .foot .primary'), name = app.baseName();
      btn.disabled = true;
      const tell = (t) => { btn.textContent = '正在生成 ' + Math.round(t * 100) + '%'; };
      try {
        btn.textContent = '正在生成…'; await sleep(30);
        await run(app, opt(), name, tell, ctrl.signal);
        ctrl = null; close(true);
      } catch (e) { ctrl = null; if (btn.isConnected) { btn.disabled = false; btn.textContent = '导出'; } if (e.name !== 'AbortError') UI.toast('导出失败：' + e.message, 'err', 6000); }
    };
    const p = UI.modal('导出', h('div', { class: 'ex' }, tabs, h('div', { class: 'ex-main' }, h('div', { class: 'ex-left' }, view, msg), box)), [{ label: '取消', value: null }, { label: '导出', primary: true, onClick: (close) => { go(close); return false; } }]);
    document.querySelector('#modal .modal-box').classList.add('wide');
    p.then(() => { clearTimeout(timer); cancelAnimationFrame(play); if (ctrl) ctrl.abort(); });
    build(); show();
    if (SG.Motion) SG.Motion.drop(tabs, 'button.on');
    return p;
  }
  /** 按选项导出并下载 */
  async function run(app, o, name, tell, signal) {
    if (o.kind === 'html') { await SG.ExportHTML.save(app, name); return; }
    if (o.kind === 'tikz') { UI.download(name + '.tex', tikz(app, o), 'text/x-tex'); return; }
    if (o.kind === 'anim') { const r = await animate(app, o, tell, signal); UI.download(name + '.' + r.ext, r.blob); return; }
    const s = shot(app, o), bg = bgOf(app, o);
    if (o.kind === 'svg') UI.download(name + '.svg', B.toSVG(s.dl, s.box, bg), 'image/svg+xml');
    else if (o.kind === 'pdf') UI.download(name + '.pdf', await pdf(s, Object.assign({ bg: bg === '#ffffff' ? null : bg }, o), name));
    else {
      const k = Math.min(o.scale, 16000 / Math.max(s.box.w, s.box.h)), b = await new Promise((r) => paint(s, k, bg).toBlob(r));
      if (!b) throw new Error('图太大了，请把清晰度调低一些');
      UI.download(name + '.png', b);
    }
  }

  SG.Export = { open, run, measure, pickSet, record, source, shot, paint, tikz, pdf, animate, motions, texText, videoType, DEF };
})(globalThis.SG = globalThis.SG || {});
