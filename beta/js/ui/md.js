/*
 * AI 回复的 Markdown 显示：本地的 marked + DOMPurify（不联网），
 * 不带公式库，常见 LaTeX 写法转换成 Unicode 符号（√、∠、⊥、²……）。
 */
(function (SG) {
  'use strict';

  const SYM = {
    angle: '∠', perp: '⊥', parallel: '∥', triangle: '△', cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓',
    pi: 'π', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', theta: 'θ', lambda: 'λ', mu: 'μ', rho: 'ρ',
    sigma: 'σ', varphi: 'φ', phi: 'φ', omega: 'ω', varepsilon: 'ε', epsilon: 'ε', eta: 'η', tau: 'τ',
    leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', equiv: '≡', sim: '∼', cong: '≅', infty: '∞',
    in: '∈', notin: '∉', cap: '∩', cup: '∪', subset: '⊂', subseteq: '⊆', supset: '⊃', emptyset: '∅', varnothing: '∅',
    Rightarrow: '⇒', rightarrow: '→', to: '→', Leftrightarrow: '⇔', iff: '⇔', therefore: '∴', because: '∵',
    circ: '°', degree: '°', ldots: '…', cdots: '⋯', dots: '…', forall: '∀', exists: '∃', odot: '⊙', prime: '′',
    sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', ln: 'ln', max: 'max', min: 'min', lim: 'lim',
    ',': ' ', ';': ' ', ':': ' ', '!': '', quad: ' ', qquad: '  ', '{': '{', '}': '}', '%': '%', '\\': '\n',
  };
  const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', n: 'ⁿ', '(': '⁽', ')': '⁾' };
  const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', n: 'ₙ' };

  /** 读取 s[i] 开始的一个 {…} 参数（或单个字符），返回 [内容, 结束位置] */
  function arg(s, i) {
    while (s[i] === ' ') i++;
    if (s[i] === '\\') { const m = /^\\([a-zA-Z]+|.?)/.exec(s.slice(i)); return [m[0], i + m[0].length]; }
    if (s[i] !== '{') return [s[i] || '', i + 1];
    let d = 0, j = i;
    for (; j < s.length; j++) {
      if (s[j] === '{') d++;
      else if (s[j] === '}' && --d === 0) break;
    }
    return [s.slice(i + 1, j), j + 1];
  }
  const wrap = (x) => (/^[\w.√²³′]+$|^\(.*\)$/u.test(x) ? x : '(' + x + ')');
  const script = (x, map) => (x.split('').every((c) => map[c]) ? x.split('').map((c) => map[c]).join('') : null);

  /** 把一段 LaTeX 转成纯文本 */
  function tex(s) {
    let out = '';
    for (let i = 0; i < s.length;) {
      const c = s[i];
      if (c === '\\') {
        const m = /^\\([a-zA-Z]+|.?)/.exec(s.slice(i));
        const name = m[1];
        i += m[0].length;
        if (/^[a-zA-Z]/.test(name) && s[i] === ' ') i++; // 命令后的空格不显示
        if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
          const [a, j] = arg(s, i); const [b, k] = arg(s, j); i = k;
          const f = wrap(tex(a)) + '/' + wrap(tex(b));
          out += /^[\w(√\\]/.test(s.slice(k).trimStart()) ? '(' + f + ')' : f; // 后面紧跟字母时加括号
        } else if (name === 'sqrt') {
          let n = '';
          if (s[i] === '[') { const e = s.indexOf(']', i); n = s.slice(i + 1, e); i = e + 1; }
          const [a, j] = arg(s, i); i = j;
          const t = tex(a);
          out += (n ? script(n, SUP) || n : '') + '√' + (t.length > 1 && !/^\d+$/.test(t) ? '(' + t + ')' : t);
        } else if (name === 'vec' || name === 'overrightarrow') {
          const [a, j] = arg(s, i); i = j;
          out += tex(a) + '⃗';
        } else if (name === 'overline' || name === 'bar') {
          const [a, j] = arg(s, i); i = j;
          out += tex(a) + '̅';
        } else if (['text', 'mathrm', 'mathbf', 'mathit', 'operatorname', 'boldsymbol', 'textbf', 'mbox'].includes(name)) {
          const [a, j] = arg(s, i); i = j;
          out += tex(a);
        } else if (name === 'left' || name === 'right' || name === 'big' || name === 'Big' || name === 'displaystyle') {
          if (s[i] === '.') i++;
        } else if (name in SYM) out += SYM[name];
        else out += name;
      } else if (c === '^' || c === '_') {
        const [a, j] = arg(s, i + 1); i = j;
        const t = tex(a);
        if (c === '^' && t === '°') out += '°';
        else out += script(t, c === '^' ? SUP : SUB) || (c === '^' ? '^' + wrap(t) : '_' + wrap(t));
      } else if (c === '{' || c === '}') i++;
      else { out += c; i++; }
    }
    return out;
  }

  const balanced = (m) => (m.match(/{/g) || []).length === (m.match(/}/g) || []).length;

  /** 转换文字中的公式（代码段保持原样） */
  function math(text) {
    return text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/).map((part, k) => {
      if (k % 2) return part;
      return part
        .replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (m, a, b) => '\n\n' + tex(a || b).trim() + '\n\n')
        .replace(/\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)/g, (m, a, b) => tex(a || b))
        .replace(/\\(frac|dfrac|sqrt|angle|perp|parallel|triangle|cdot|times|pi|alpha|beta|theta|leq|geq|neq|approx|infty|Rightarrow|therefore|because|vec|overrightarrow)\b[^\s，。；、]*/g, (m) => (balanced(m) ? tex(m) : m));
    }).join('');
  }

  /** Markdown → 安全的 HTML */
  function render(text) {
    const src = math(String(text || ''));
    if (!globalThis.marked || !globalThis.DOMPurify) return SG.UI.esc(src).replace(/\n/g, '<br>');
    const html = globalThis.marked.parse(src, { gfm: true, breaks: true });
    return globalThis.DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'img', 'iframe', 'form', 'input'] });
  }

  /** 生成一个显示 Markdown 的元素 */
  function el(text, cls) {
    const d = document.createElement('div');
    d.className = 'md' + (cls ? ' ' + cls : '');
    d.innerHTML = render(text);
    return d;
  }

  SG.MD = { render, el, tex, math };
})(globalThis.SG = globalThis.SG || {});
