// ตัวแทนบริการของ Google (Sheets, Cache, Properties, Lock, Drive, Utilities) บน SQLite ของ Durable Object
// ชีต = ก้อนละ 50 แถว (JSON) ในตาราง cells เพราะ Cloudflare คิดโควตาตามจำนวนแถวที่อ่าน/เขียน
// อ่านครั้งแรกแล้วจำในหน่วยความจำ · เขียนเฉพาะก้อนที่เปลี่ยน
import { createHash, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';

const PACK = 50, packOf = id => Math.floor(id / PACK);
export class Store {
  constructor(sql) {
    this.sql = sql; this.tabs = new Map(); this.undo = null; this.read = 0; this.written = 0;
    this.q(`CREATE TABLE IF NOT EXISTS cells (tab TEXT, id INTEGER, v TEXT, PRIMARY KEY (tab, id)) WITHOUT ROWID`);
    this.q(`CREATE TABLE IF NOT EXISTS tabs (name TEXT PRIMARY KEY) WITHOUT ROWID`);
    this.q(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID`);
    this.q(`CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, folder TEXT, name TEXT, mime TEXT, public INTEGER, data BLOB) WITHOUT ROWID`);
    this.reset();
  }
  q(s, ...b) { const c = this.sql.exec(s, ...b), r = c.toArray(); this.read += c.rowsRead; this.written += c.rowsWritten; return r; }
  /** ทิ้งข้อมูลในหน่วยความจำ แล้วอ่านใหม่จากฐานข้อมูล */
  reset() { this.tabs.clear(); this.undo = null; this.props = null; this.names = new Set(this.q('SELECT name FROM tabs').map(r => r.name)); this.fileOps = []; this.dirtyProps = new Set(); }
  kv() { return this.props || (this.props = new Map(this.q('SELECT k, v FROM kv').map(r => [r.k, r.v]))); }
  tab(name) {
    if (!this.names.has(name)) return null;
    let t = this.tabs.get(name);
    if (!t) { const rows = this.q('SELECT id, v FROM cells WHERE tab = ? ORDER BY id', name).flatMap(r => JSON.parse(r.v).map(([id, v]) => ({ id, v }))); this.tabs.set(name, t = new Sheet(this, name, rows)); }
    return t;
  }
  create(name) { this.names.add(name); const t = new Sheet(this, name, []); t.isNew = true; this.tabs.set(name, t); this.log(() => { this.names.delete(name); this.tabs.delete(name); }); return t; }
  /** รหัสรูปสาธารณะที่เก็บไว้ที่นี่ */
  publicIds() { return this.pub || (this.pub = new Set(this.q('SELECT id FROM files WHERE public = 1').map(r => r.id))); }
  log(fn) { if (this.undo) this.undo.push(fn); }
  /** ทำทั้งก้อน: พลาดกลางทาง = ย้อนกลับทั้งหมด */
  tx(fn) {
    const outer = this.undo; this.undo = [];
    try { const r = fn(); if (outer) outer.push(...this.undo); this.undo = outer; return r; }
    catch (e) { const u = this.undo; this.undo = null; for (let i = u.length - 1; i >= 0; i--) u[i](); this.undo = outer; throw e; }
  }
  /** สำเนาทุกแท็บ (ไม่รวม session) เป็น JSON */
  snapshot() { const tabs = {}; for (const n of this.names) if (n !== 'Sessions') tabs[n] = this.tab(n).rows.map(r => r.v); return JSON.stringify({ at: new Date().toISOString(), tabs }); }
  /** บันทึกแถวที่เปลี่ยนลงฐานข้อมูล */
  flush() {
    for (const t of this.tabs.values()) {
      if (t.isNew) { this.q('INSERT OR IGNORE INTO tabs (name) VALUES (?)', t.name); t.isNew = false; }
      const packs = new Set([...t.gone].map(packOf)); for (const r of t.dirty) packs.add(packOf(r.id));
      for (const p of packs) {
        const out = []; for (let i = t.from(p * PACK); i < t.rows.length && t.rows[i].id < (p + 1) * PACK; i++) out.push([t.rows[i].id, t.rows[i].v]);
        if (out.length) this.q('INSERT INTO cells (tab, id, v) VALUES (?, ?, ?) ON CONFLICT (tab, id) DO UPDATE SET v = excluded.v', t.name, p, JSON.stringify(out));
        else this.q('DELETE FROM cells WHERE tab = ? AND id = ?', t.name, p);
      }
      t.gone.clear(); t.dirty.clear();
    }
    for (const k of this.dirtyProps) { const v = this.kv().get(k); if (v === undefined) this.q('DELETE FROM kv WHERE k = ?', k); else this.q('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', k, v); }
    this.dirtyProps.clear();
    for (const op of this.fileOps) this.q(...op);
    if (this.fileOps.length) this.pub = null;
    this.fileOps = [];
  }
}

const cell = x => { x = x === undefined || x === null ? '' : x; return typeof x === 'string' && x[0] === "'" ? x.slice(1) : x; };
class Sheet {
  constructor(st, name, rows) { this.st = st; this.name = name; this.rows = rows; this.dirty = new Set(); this.gone = new Set(); this.max = rows.reduce((m, r) => Math.max(m, r.id), 0); }
  /** ตำแหน่งแถวแรกที่ id >= x (แถวเรียงตาม id เสมอ) */
  from(x) { let a = 0, b = this.rows.length; while (a < b) { const m = (a + b) >> 1; if (this.rows[m].id < x) a = m + 1; else b = m; } return a; }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { let n = 0; for (const r of this.rows) if (r.v.length > n) n = r.v.length; return n; }
  getMaxRows() { return Math.max(1, this.rows.length); }
  getMaxColumns() { return Math.max(1, this.getLastColumn()); }
  setFrozenRows() { return this; }
  getRange(r, c, h = 1, w = 1) { return new Range(this, r, c, h, w); }
  getDataRange() { return new Range(this, 1, 1, Math.max(1, this.rows.length), Math.max(1, this.getLastColumn())); }
  set(i, from, vals) {
    while (this.rows.length <= i) { const n = { id: ++this.max, v: [] }; this.rows.push(n); this.dirty.add(n); this.st.log(() => { this.rows.splice(this.rows.indexOf(n), 1); this.dirty.delete(n); }); }
    const row = this.rows[i]; let next = null;
    vals.forEach((x, j) => { x = cell(x); const k = from + j; if ((row.v[k] ?? '') !== x) { next = next || row.v.slice(); while (next.length < k) next.push(''); next[k] = x; } });
    if (!next) return;
    const old = row.v, was = this.dirty.has(row); row.v = next; this.dirty.add(row);
    this.st.log(() => { row.v = old; if (!was) this.dirty.delete(row); });
  }
  appendRow(v) { this.set(this.rows.length, 0, v); return this; }
  deleteRow(n) { this.deleteRows(n, 1); }
  deleteRows(n, k) {
    const out = this.rows.splice(n - 1, k), d = out.filter(r => this.dirty.has(r));
    out.forEach(r => { this.gone.add(r.id); this.dirty.delete(r); });
    this.st.log(() => { this.rows.splice(n - 1, 0, ...out); out.forEach(r => this.gone.delete(r.id)); d.forEach(r => this.dirty.add(r)); });
  }
}
class Range {
  constructor(s, r, c, h, w) { this.s = s; this.r = r; this.c = c; this.h = h; this.w = w; }
  getValues() { const o = []; for (let i = 0; i < this.h; i++) { const v = this.s.rows[this.r - 1 + i]?.v || [], a = new Array(this.w); for (let j = 0; j < this.w; j++) a[j] = v[this.c - 1 + j] ?? ''; o.push(a); } return o; }
  getValue() { return this.getValues()[0][0]; }
  setValues(v) { v.forEach((row, i) => this.s.set(this.r - 1 + i, this.c - 1, row)); return this; }
  setValue(v) { return this.setValues([[v]]); }
  clearContent() { return this.setValues(Array.from({ length: this.h }, () => new Array(this.w).fill(''))); }
  setNumberFormat() { return this; }
}

class Blob_ { constructor(b, mime, name) { this.b = b; this.mime = mime; this.name = name; } getBytes() { return this.b; } getContentType() { return this.mime; } getName() { return this.name; } }

/** เรียกบริการภายนอกจากโค้ดแบบ sync: รอบแรกจดคำขอแล้วหยุด → worker ย้อนข้อมูล ไปรอคำตอบ → รันใหม่โดยได้คำตอบทันที */
const HOSTS = /^https:\/\/([\w-]+\.)*(iship\.cloud|omise\.co|line\.me|line\.biz|line-apps\.com|myshop\.com|amazonaws\.com|googleapis\.com|googleusercontent\.com|digitaloceanspaces\.com)(:443)?\//i;
export class External {
  constructor(mock, store) { this.mock = mock; this.store = store; this.done = []; this.begin(); }
  begin() { this.i = 0; this.trash = []; this.pending = null; }
  fetch(url, opt) {
    if (this.pending) throw new Error('pending');
    const method = String(opt.method || 'get').toUpperCase(), i = this.i++, d = this.done[i];
    if (d) { if (d.backup) throw new Error('ลำดับการเชื่อมต่อเปลี่ยน ลองใหม่อีกครั้ง'); if (d.url !== url || d.method !== method) throw new Error('ลำดับการเชื่อมต่อเปลี่ยน ลองใหม่อีกครั้ง'); if (d.error) throw new Error(d.error); return d.res; }   // ไม่ส่งซ้ำ
    if (!HOSTS.test(url)) { let h = ''; try { h = new URL(url).hostname; } catch (e) {} throw new Error('ไม่อนุญาตให้ต่อไปที่ ' + h); }
    this.pending = { url, method, opt }; throw new Error('pending');
  }
  /** ส่งสำเนาฐานข้อมูลไปเก็บอีกที่ ก่อนบันทึกว่าสำรองแล้ว */
  backup(name, snapshot) {
    if (this.pending) throw new Error('pending');
    const d = this.done[this.i++]; if (d) { if (!d.backup) throw new Error('ลำดับการเชื่อมต่อเปลี่ยน ลองใหม่อีกครั้ง'); if (d.error) throw new Error(d.error); return d.id; }
    this.pending = { backup: true, name, data: snapshot() }; throw new Error('pending');
  }
  async resolve() {
    if (this.pending.backup) {
      const d = { backup: true, id: 'cfbk' + randomUUID().replace(/-/g, '') };
      try { await this.store.put(d.id, this.pending.name, this.pending.data); } catch (e) { console.error('backup', e); d.error = 'เก็บไฟล์สำรองไม่สำเร็จ'; }
      this.done.push(d); return;
    }
    const { url, method, opt } = this.pending, headers = new Headers(opt.headers || {}), d = { url, method }; let body;
    if (opt.payload !== undefined && method !== 'GET') { if (typeof opt.payload === 'string') { body = opt.payload; headers.set('content-type', opt.contentType || 'application/x-www-form-urlencoded'); } else body = new URLSearchParams(opt.payload); }
    try {
      const r = await fetch(this.mock ? this.mock + url.replace(/^https:\/\/[^/]+/, '') : url, { method, headers, body, redirect: opt.followRedirects === false ? 'manual' : 'follow', signal: AbortSignal.timeout(30000) });
      const buf = Buffer.from(await r.arrayBuffer()), h = Object.fromEntries(r.headers);
      d.res = { getResponseCode: () => r.status, getContentText: () => buf.toString('utf8'), getContent: () => buf, getHeaders: () => h };
    } catch (e) { d.error = e && e.name === 'TimeoutError' ? 'รอคำตอบนานเกินไป' : 'เชื่อมต่อไม่ได้';
      if (method === 'POST' && /create_order|charges/.test(url)) d.error += ' — รายการอาจสำเร็จไปแล้ว ตรวจในเว็บของผู้ให้บริการก่อนกดซ้ำ'; }
    this.done.push(d);
  }
}

export const IMAGES = 'MayProtein POS Images';
export function makeGas(st, host) {
  const cm = new Map();
  const cache = {
    get: k => { const e = cm.get(k); if (!e) return null; if (e.x < Date.now()) { cm.delete(k); return null; } return e.v; },
    put: (k, v, s) => { cm.set(k, { v: String(v), x: Date.now() + (s || 600) * 1000 }); },
    remove: k => { cm.delete(k); }, removeAll: a => a.forEach(k => cm.delete(k)),
    getAll: a => Object.fromEntries(a.map(k => [k, cache.get(k)]).filter(e => e[1] !== null)),
    putAll: (o, s) => Object.entries(o).forEach(([k, v]) => cache.put(k, v, s)), clear: () => cm.clear(), snap: () => new Map(cm), restore: m => { cm.clear(); m.forEach((v, k) => cm.set(k, v)); }
  };
  const setP = (k, v) => { const m = st.kv(), had = m.has(k), old = m.get(k); if (v === undefined) m.delete(k); else m.set(k, String(v)); st.dirtyProps.add(k); st.log(() => { if (had) m.set(k, old); else m.delete(k); }); };
  const props = {
    getProperty: k => st.kv().get(k) ?? null, setProperty: (k, v) => { setP(k, v); return props; }, setProperties: o => { Object.entries(o).forEach(([k, v]) => setP(k, v)); return props; },
    deleteProperty: k => { setP(k); return props; }, getProperties: () => Object.fromEntries(st.kv())
  };
  const book = { getSheetByName: n => st.tab(n), insertSheet: n => st.create(n), getSpreadsheetTimeZone: () => 'Asia/Bangkok', getId: () => 'cloudflare', getName: () => 'MayProtein POS' };
  const later = what => { throw new Error('☁️ เวอร์ชันทดสอบ Cloudflare ยังไม่รองรับ' + what); };
  const it = a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
  const op = (...a) => { st.fileOps.push(a); st.log(() => { const i = st.fileOps.indexOf(a); if (i >= 0) st.fileOps.splice(i, 1); }); };
  const file = (id, folder, blob) => ({
    getId: () => id, getName: () => (blob ? blob.name : ''), getUrl: () => 'https://drive.google.com/file/d/' + id + '/view',
    setTrashed: () => op('DELETE FROM files WHERE id = ?', id), setName: n => op('UPDATE files SET name = ? WHERE id = ?', n, id), setSharing: () => op('UPDATE files SET public = 1 WHERE id = ?', id),
    getParents: () => it([dir(folder)]),
    getBlob: () => { if (blob) return blob; const r = st.q('SELECT mime, name, data FROM files WHERE id = ?', id)[0]; if (!r) throw new Error('ไม่พบไฟล์'); return new Blob_(Buffer.from(r.data), r.mime, r.name); }
  });
  /** รูปเดิมใน Drive ที่แชร์สาธารณะ (โลโก้ / QR / รูปสินค้า): ดึงครั้งแรกแล้วเก็บไว้ที่นี่ · รูปส่วนตัว (สลิป) ดึงไม่ได้ ต้องย้ายจากหน้า import */
  const remote = id => ({ getId: () => id, getName: () => '', setTrashed() {}, setName() {}, setSharing() {}, getParents: () => it([dir(IMAGES)]), getBlob: () => {
    const no = () => later('รูปนี้ — ยังไม่ได้ย้ายมาจาก Google Drive');
    if (!/^[\w-]{20,80}$/.test(id)) no();
    const r = host.ext.fetch('https://lh3.googleusercontent.com/d/' + id + '=w1600', {}), mime = String(r.getHeaders()['content-type'] || '').split(';')[0], b = r.getContent();
    if (r.getResponseCode() !== 200 || !/^image\/(png|jpeg|webp)$/.test(mime) || !b.length || b.length > 5e6) no();
    op('INSERT OR REPLACE INTO files (id, folder, name, mime, public, data) VALUES (?, ?, ?, ?, 1, ?)', id, IMAGES, '', mime, new Uint8Array(b).buffer);
    return new Blob_(b, mime, '');
  } });
  const dir = name => ({ getId: () => 'dir:' + name, getName: () => name, getUrl: () => '', createFile: b => {
    const id = 'cf' + randomUUID().replace(/-/g, '');
    op('INSERT INTO files (id, folder, name, mime, public, data) VALUES (?, ?, ?, ?, 0, ?)', id, name, b.name || '', b.mime || '', new Uint8Array(b.b).buffer);
    return file(id, name, b);
  } });
  const DriveApp = {
    Access: {}, Permission: {}, getFoldersByName: n => it([dir(n)]), createFolder: dir,
    getFileById: id => {
      if (id === 'cloudflare') return { getId: () => id, getName: () => 'MayProtein POS', makeCopy: n => { const b = host.ext.backup(n, () => st.snapshot()); return { getId: () => b, setDescription() {} }; } };
      if (/^cfbk[0-9a-f]{32}$/.test(id)) return { setTrashed: () => { host.ext.trash.push(id); } };
      const r = st.q('SELECT folder FROM files WHERE id = ?', id)[0]; if (!r) return /^cf/.test(id) ? (() => { throw new Error('ไม่พบไฟล์'); })() : remote(id); return file(id, r.folder); }
  };
  const Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' }, getUuid: () => randomUUID(), sleep() {},
    computeDigest: (a, t) => [...createHash(a).update(t).digest()].map(x => x > 127 ? x - 256 : x),
    base64Encode: b => Buffer.from(b).toString('base64'), base64Decode: s => Buffer.from(s, 'base64'), newBlob: (b, m, n) => new Blob_(b, m, n),
    formatDate: (d, tz, f) => { const x = new Date(d.getTime() + (/UTC|GMT$/.test(tz) ? 0 : 7) * 36e5).toISOString(), p = { yyyy: x.slice(0, 4), MM: x.slice(5, 7), dd: x.slice(8, 10), HH: x.slice(11, 13), mm: x.slice(14, 16), ss: x.slice(17, 19), H: String(+x.slice(11, 13)) }; return f.replace(/yyyy|MM|dd|HH|mm|ss|H/g, k => p[k]); }
  };
  return { cache, G: {
    POS_ENV: host.env.POS_ENV === 'production' ? 'production' : 'staging', ScriptApp: { getProjectTriggers: () => [{ getHandlerFunction: () => 'cron' }] },
    /** ด่านพัสดุจริงบนเว็บทดสอบ: ส่งได้เฉพาะมาสเตอร์ ในช่วงที่เปิด ไม่เกิน 5 ครั้ง · ยกเลิกได้เฉพาะพัสดุที่สร้างจากเว็บนี้ (ยกเลิกได้แม้หมดช่วงแล้ว) */
    __shipGate: (kind, p, user, status) => {
      if (host.env.POS_ENV === 'production') return;
      const ids = JSON.parse(props.getProperty('cf_ship_test') || '[]'), id = String(p.bill_id || '');
      if (kind === 'cancel') { if (status === 'created' && !ids.includes(id)) throw new Error('🧪 เว็บทดสอบ: พัสดุนี้ไม่ได้สร้างจากเว็บนี้ ยกเลิกที่ระบบจริง'); return; }
      if (!(Date.now() < Date.parse(host.env.SHIP_TEST_UNTIL || ''))) throw new Error('🧪 เว็บทดสอบ: การสร้างพัสดุจริงถูกปิดไว้');
      if (user.role !== 'master') throw new Error('🧪 เว็บทดสอบ: สร้างพัสดุจริงได้เฉพาะมาสเตอร์');
      if (ids.length >= 5) throw new Error('🧪 เว็บทดสอบ: ลองส่งครบ 5 ครั้งแล้ว');
      props.setProperty('cf_ship_test', JSON.stringify([...ids, id]));
    }, __tx: fn => st.tx(fn), DriveApp, Utilities,
    SpreadsheetApp: { getActiveSpreadsheet: () => book, flush() {} }, CacheService: { getScriptCache: () => cache }, PropertiesService: { getScriptProperties: () => props },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) }, Logger: { log() {} },
    UrlFetchApp: { fetch: (url, opt) => host.ext.fetch(String(url), opt || {}) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) }
  } };
}
