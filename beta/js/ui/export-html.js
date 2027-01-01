/*
 * 导出可交互网页：把绘图、题目面板、控件的代码和这张图的数据装进一个 HTML 文件，没网也能打开。
 * 不含任何密钥、激活码、AI 接口代码；外壳见 viewer.js。
 * "黑板 / 批注 / AI 辅助 / 编辑"跳到网页版，并把图直接交过去（receive）。
 */
(function (SG) {
  'use strict';
  const { UI } = SG;
  const { h } = UI;
  const FILES = ['core/vec', 'core/exact', 'core/style', 'core/scene', 'core/solids', 'core/measure', 'core/commands', 'core/textvars', 'core/shapes', 'render/camera', 'render/renderer', 'render/backend', 'core/figs', 'core/flat', 'core/params',
    'ui/dom', '#stubs', 'ui/select', 'ui/app', 'ui/tools', 'ui/interact', 'ui/panels', 'ui/textui', 'ui/viewctl', 'ai/prompt', 'ai/problem', 'ui/actions', 'ui/controls', 'ui/hud', 'ui/problem-ui', 'ui/ink', 'ui/motion', 'ui/viewer'];
  const CSS = ['fonts', 'style', 'glass', 'viewer'], FONTS = ['icons', 'arrows', 'inter', 'sans-ui-400', 'sans-ui-600'];
  // 看图用不到的模块：换成空壳。设置不读也不写，互不影响
  const STUBS = "(function(SG){SG.viewOnly=true;SG.UI.LS.get=function(k,d){return d};SG.UI.LS.set=function(){};SG.Keys={list:function(){return[]},has:function(){return false}};SG.InkAI=function(){return new Proxy({},{get:function(){return function(){return null}}})};SG.Quick={render:function(){},actions:function(){return[]}}})(globalThis.SG);";

  const url = (p) => p + (window.SG_VER ? '?v=' + window.SG_VER : '');
  async function get(p, type) {
    let r;
    try { r = await fetch(url(p)); } catch (e) { r = null; }
    if (!r || !r.ok) throw new Error(/^http/.test(location.protocol) ? '读取程序文件失败，请检查网络后重试' : '请在网页版里导出（直接双击打开的本地页面读不到程序文件）');
    return type === 'b64' ? new Promise((ok) => r.blob().then((b) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1]); f.readAsDataURL(b); })) : r.text();
  }
  /** 给 AI 看的说明文字很长，看图用不到，去掉 */
  const strip = (s) => s.replace(/const ([A-Z_]+) = `(?:\\[\s\S]|[^`\\])*`;/g, "const $1 = '';");
  const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

  function data(app) {
    const d = JSON.parse(JSON.stringify(app.fileData())), v = {}, pb = app.problem;
    for (const k of ['axes', 'axisNumbers', 'ground', 'grid3d', 'coords', 'workGrid', 'showDots', 'hiddenMode', 'fontSize', 'lineScale', 'upright', 'gridStep', 'turnAll', 'magnet', 'snapGrid', 'snapStep']) if (app.view[k] !== undefined) v[k] = app.view[k];
    return { file: d, view: v, name: app.baseName(), logo: document.querySelector('#topbar .brand svg').outerHTML, fileName: app.fileName || null, images: ((pb && pb.images) || []).map((i) => i && i.dataUrl).filter(Boolean), home: /^http/.test(location.protocol) ? location.origin + location.pathname.replace(/index\.html$/, '') : 'https://zhengjy654321.github.io/Solid-geometry-drawing/beta/', size: [app.canvas.clientWidth, app.canvas.clientHeight] };
  }
  async function build(app) {
    const D = data(app);
    const [js, css, fonts] = await Promise.all([
      Promise.all(FILES.map(async (f) => (f === '#stubs' ? STUBS : safe(f.startsWith('ai/') ? strip(await get('js/' + f + '.js')) : await get('js/' + f + '.js'))))),
      Promise.all(CSS.map((f) => get('css/' + f + '.css'))),
      Promise.all(FONTS.map((f) => get('fonts/' + f + '.woff2', 'b64'))),
    ]);
    let style = css.join('\n').split('\n').filter((l) => !l.includes('sans-ext-')).join('\n');
    FONTS.forEach((f, i) => { style = style.split('../fonts/' + f + '.woff2').join('data:font/woff2;base64,' + fonts[i]); });
    const json = JSON.stringify(D).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));
    return '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + UI.esc(D.name) + '</title>\n<style>\n' + style.replace(/<\/style/gi, '<\\/style') + '\n</style>\n</head>\n<body class="viewer">\n' +
      '<noscript>请用浏览器打开，并允许运行脚本。</noscript>\n<script>window.SG_PREFIX="sgview.";window.SG_DATA=' + json + ';</script>\n' + js.map((s) => '<script>\n' + s + '\n</script>').join('\n') + '\n</body>\n</html>\n';
  }
  async function save(app, name) { UI.download(name + '.html', await build(app), 'text/html'); }

  // ================================================================ 网站这边：接收从文件带来的图
  const KEY = 'sgbeta.import';
  const unpack = async (s) => {
    const b = Uint8Array.from(atob(s.slice(1).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    return s[0] === 'z' ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(b);
  };
  /** 网址里带着图（图不大时），或由打开它的那个文件发过来（图大时） */
  async function receive(app) {
    const m = /^#open=(ai|edit|board|pen):(\w[\w-]*)?$/.exec(location.hash);
    const take = async (pack) => {
      try { sessionStorage.setItem(KEY, JSON.stringify(pack)); } catch (e) { /* 太大就不留底 */ }
      await accept(app, pack);
      sessionStorage.removeItem(KEY);
    };
    if (!m) { // 上次没确认完就刷新了（例如网页自动更新）
      let old = null;
      try { old = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { /* 忽略 */ }
      if (old) await take(old);
      return;
    }
    history.replaceState(null, '', location.pathname + location.search);
    if (m[2]) {
      try { await take({ tab: m[1], data: JSON.parse(await unpack(m[2])) }); } catch (e) { console.warn(e); UI.toast('带过来的图读不出来，请在那个文件里改用“下载 .json”', 'err', 6000); }
      return;
    }
    if (!window.opener) { UI.toast('没有收到图，请回到那个文件再点一次', 'err', 6000); return; }
    const from = window.opener;
    const got = (e) => { if (e.source !== from || !e.data || e.data.sogeo !== 'file' || !e.data.data) return; window.removeEventListener('message', got); clearTimeout(late); take({ tab: m[1], data: e.data.data }); };
    const late = setTimeout(() => { window.removeEventListener('message', got); UI.toast('没有收到图，请回到那个文件再点一次', 'err', 6000); }, 8000);
    window.addEventListener('message', got);
    from.postMessage({ sogeo: 'ready' }, '*'); // 只说"我好了"，不带任何内容
  }
  async function accept(app, { tab, data: d }) {
    if (!(await SG.Archive.guard(app))) return; // 画布上有没存过的图：先问要不要存档
    const f = d.file || d;
    app.loadData(f);
    if (!app.S.objects.length && ((f.scene || {}).objects || []).length) return; // 读不了时 loadData 已经提示
    app.fileName = d.fileName || null;
    if (app.problem && Array.isArray(d.images)) app.problem.images = d.images.filter((x) => /^data:image\//.test(x)).map((x, i) => ({ dataUrl: x, name: '图 ' + (i + 1) }));
    if (d.size) { const c = app.canvas, k = Math.min(c.clientWidth / d.size[0], c.clientHeight / d.size[1]); if (k > 0 && isFinite(k)) { app.cam.scale *= k; app.cam.panX *= k; app.cam.panY *= k; } }
    app.render(); app.autosave();
    if (tab === 'ai') app.emit('openTab', 'ai');
    else if (tab === 'board') app.board.set(true);
    else if (tab === 'pen') { app.ink.setOn(true); app.ink.set('tool', 'pen'); } else if (app.problem) app.emit('openProblemTab');
    UI.toast('已打开 ' + (d.name || '图形') + '，可以继续编辑了', 'ok');
  }

  SG.ExportHTML = { build, save, receive, data };
})(globalThis.SG = globalThis.SG || {});
