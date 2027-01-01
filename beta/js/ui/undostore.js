/*
 * 撤销记录存到本机（IndexedDB）：刷新网页、自动更新、关掉再打开之后，还能接着撤销。
 * 每一步单独存一条；字迹按"笔"去重，不会越存越大。存不了（隐私模式等）时照旧只在内存里。
 */
(function (SG) {
  'use strict';
  const { UI } = SG;
  const KEEP = 200, NAME = (window.SG_PREFIX || 'sg.') + 'undo';
  const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const INK = /"inkV":(\d+)\}$/;

  class UndoStore {
    constructor(app) {
      this.app = app;
      this.ids = new Map();       // 快照文字 → 编号
      this.pens = new WeakMap();  // 一笔 → 编号
      this.seen = new Set();      // 已经写进去的键
      this.n = Date.now();
      this.chain = Promise.resolve();
      for (const e of ['change', 'ink']) app.on(e, () => this.later());
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.flush(); });
      window.addEventListener('pagehide', () => this.flush());
    }
    async open() {
      if (this.db) return this.db;
      const r = indexedDB.open(NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      return (this.db = await req(r));
    }
    later() { if (!this.ready) return; clearTimeout(this.t); this.t = setTimeout(() => this.flush(), 500); }
    flush() { if (!this.ready) return this.chain; clearTimeout(this.t); return (this.chain = this.chain.then(() => this.save()).catch((e) => console.warn('撤销记录没有存上', e))); }
    async save() {
      const app = this.app, U = app.undoStack.slice(-KEEP), list = [], put = [], live = new Set(['list']);
      for (const s of U) {
        let id = this.ids.get(s);
        if (!id) { id = 'u' + this.n++; this.ids.set(s, id); }
        live.add(id);
        const m = INK.exec(s), v = m && app.ink && app.ink.versions[+m[1]];
        const pens = v ? v.strokes.map((k) => { let q = this.pens.get(k); if (!q) { q = 's' + this.n++; this.pens.set(k, q); } live.add(q); if (!this.seen.has(q)) { this.seen.add(q); put.push([q, k]); } return q; }) : null;
        if (!this.seen.has(id)) { this.seen.add(id); put.push([id, s]); }
        list.push({ id, pens, target: v ? v.target.slice() : null });
      }
      const db = await this.open(), tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv');
      for (const [k, v] of put) st.put(v, k);
      for (const k of [...this.seen]) if (!live.has(k)) { st.delete(k); this.seen.delete(k); }
      for (const [s, id] of this.ids) if (!live.has(id)) this.ids.delete(s);
      st.put(list, 'list');
      await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error); });
    }
    /** 打开网页时：接上次的撤销记录。has：有没有上次自动保存的图 */
    async load(has) {
      try {
        const db = await this.open(), st = db.transaction('kv', has ? 'readonly' : 'readwrite').objectStore('kv');
        if (!has) { st.clear(); return; }
        const list = (await req(st.get('list'))) || [], keys = [...new Set(list.flatMap((x) => [x.id].concat(x.pens || [])))];
        const s2 = db.transaction('kv').objectStore('kv'), got = new Map(await Promise.all(keys.map((k) => req(s2.get(k)).then((v) => [k, v])))), ink = this.app.ink, out = [];
        for (const k of await req(db.transaction('kv').objectStore('kv').getAllKeys())) if (k !== 'list') this.seen.add(k); // 多余的下次存的时候清掉
        for (const x of list) {
          let s = got.get(x.id);
          if (typeof s !== 'string') continue;
          if (ink && x.pens) { ink.versions.push({ strokes: x.pens.map((p) => got.get(p)).filter(Boolean), target: x.target, epoch: ink.epoch }); s = s.replace(INK, '"inkV":' + (ink.versions.length - 1) + '}'); }
          out.push(s);
        }
        if (ink && out.length) ink.version(); // 现在的字迹仍是最新一版
        this.app.undoStack = out.concat(this.app.undoStack);
      } catch (e) { console.warn('读不到上次的撤销记录', e); } finally { this.ready = true; if (has) this.later(); }
    }
  }
  SG.UndoStore = UndoStore;
})(globalThis.SG = globalThis.SG || {});
