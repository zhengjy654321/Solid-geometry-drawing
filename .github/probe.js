// 连到试用包的网页里，看它能不能读到官网，报什么错
const { execSync } = require('child_process'), WS = require('ws');
(async () => {
  const s = execSync("adb shell cat /proc/net/unix | grep -o 'webview_devtools_remote_[0-9]*' | sort -u | tail -1").toString().trim(); if (!s) { console.log('  没有调试口'); return; }
  execSync('adb forward tcp:9333 localabstract:' + s); const L = await (await fetch('http://127.0.0.1:9333/json')).json(), ws = new WS(L[0].webSocketDebuggerUrl); await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); });
  let n = 0; const wait = {}; ws.on('message', (m) => { const d = JSON.parse(m); if (d.id) wait[d.id](d.result); else if (/Network.loadingFailed|Log.entryAdded/.test(d.method)) console.log('  ', d.method, JSON.stringify(d.params).slice(0, 400)); });
  const send = (method, params) => new Promise((ok) => { wait[++n] = ok; ws.send(JSON.stringify({ id: n, method, params: params || {} })); });
  await send('Network.enable'); await send('Log.enable');
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); console.log('  ' + e.slice(0, 70) + ' →', JSON.stringify(r.exceptionDetails || r.result.value)); };
  await ev('location.href + " " + navigator.userAgent'); await ev('navigator.onLine'); await ev('JSON.stringify(window.SG_BUILD) + " " + SG.UI.isApp()'); await ev('SG.Notice.why ? SG.Notice.why() : ""');
  await ev('JSON.stringify(performance.getEntriesByType("resource").filter((e) => e.name.includes("notice.json")).map((e) => [Math.round(e.startTime), Math.round(e.duration), e.responseStatus, e.transferSize, Math.round(e.domainLookupEnd - e.domainLookupStart), Math.round(e.connectEnd - e.connectStart)])) + " 页面载入 " + Math.round(performance.getEntriesByType("navigation")[0].loadEventEnd)');
  await ev('String(localStorage.getItem("sogeo.notice")).slice(0, 90)');
  for (const u of ['https://sogeomath.github.io/notice.json', 'https://api.deepseek.com/', 'https://www.baidu.com/']) await ev('(async () => { const t = Date.now(); try { const r = await fetch("' + u + '", { mode: "' + (u.includes('sogeo') ? 'cors' : 'no-cors') + '" }); return r.type + " " + r.status + " " + (Date.now() - t) + "ms"; } catch (e) { return String(e) + " " + (Date.now() - t) + "ms"; } })()');
  ws.close();
})().catch((e) => console.log('  查不了：' + e.message));
