// Sogeo 电脑版：把画图器装进一个窗口。文件都在本机，不联网也能画图；AI 和官网链接才需要联网。
const { app, BrowserWindow, Menu, protocol, net, shell, session } = require('electron');
const path = require('path'), { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, 'www'), HOME = 'app://sogeo/index.html';
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
if (!app.requestSingleInstanceLock()) app.quit(); // 再点一次图标：回到已经开着的窗口
let win = null;
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const f = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url).pathname)));
    return f.startsWith(ROOT + path.sep) ? net.fetch(pathToFileURL(f).href) : new Response('', { status: 404 }); // 只给程序自己的文件
  });
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((wc, what, ok) => ok(['clipboard-read', 'clipboard-sanitized-write', 'fullscreen'].includes(what)));
  win = new BrowserWindow({ width: 1360, height: 860, minWidth: 420, minHeight: 480, show: false, backgroundColor: '#0b1530', title: 'Sogeo 立体几何绘图器', icon: path.join(__dirname, 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.on('page-title-updated', (e) => e.preventDefault());
  // 官网、教程这些网页，用电脑的默认浏览器打开
  const out = (u) => { if (/^https?:/.test(u)) shell.openExternal(u); };
  win.webContents.setWindowOpenHandler(({ url }) => { out(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith('app://sogeo/')) { e.preventDefault(); out(u); } });
  win.webContents.on('before-input-event', (e, k) => { if (k.type === 'keyDown' && k.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } });
  win.loadURL(HOME);
});
