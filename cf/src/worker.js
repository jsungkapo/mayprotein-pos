// MayProtein POS บน Cloudflare: Worker รับคำขอ → Durable Object เดียว (ทำทีละคำขอ ไม่มีบันทึกชนกัน) รันโค้ด POS เดิม
import { DurableObject } from 'cloudflare:workers';
import { Buffer } from 'node:buffer';
import { createBackend } from './backend.gen.js';
import { Store, makeGas, External, IMAGES } from './gas.js';

const json = (o, status) => new Response(typeof o === 'string' ? o : JSON.stringify(o), { status: status || 200, headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' } });
const day = () => new Date().toISOString().slice(0, 10);   // โควตาเริ่มใหม่ 00:00 UTC = 7 โมงเช้าไทย
export const LIMITS = { requests: 100000, rows_read: 5000000, rows_written: 100000 };
const SETUP_CODE_MIN = 8;

export class PosDB extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.use = null; this.busy = new Set(); }
  boot() {
    if (this.be) return;
    this.st = new Store(this.ctx.storage.sql);
    const g = makeGas(this.st, this); this.cache = g.cache; this.be = createBackend(g.G);
  }
  commit() { this.ctx.storage.transactionSync(() => { if (this.failWrites) throw new Error('quota (จำลอง)'); this.st.flush(); }); }
  /** นับโควตาต่อวัน — เขียนลงฐานข้อมูลพร้อมงานที่เขียนอยู่แล้ว หรือทุก 50 คำขอ */
  count(wrote) {
    const kv = this.st.kv(), d = day();
    if (!this.use) { try { this.use = JSON.parse(kv.get('cf_usage') || '{}'); } catch (e) { this.use = {}; } }
    if (this.use.day !== d) this.use = { day: d, requests: 0, rows_read: 0, rows_written: 0, last: this.use.day ? { day: this.use.day, requests: this.use.requests, rows_read: this.use.rows_read, rows_written: this.use.rows_written } : null };
    const u = this.use; u.requests++; u.rows_read += this.st.read; u.rows_written += this.st.written; this.st.read = this.st.written = 0;
    if (wrote || u.requests % 50 === 0) { this.st.q('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', 'cf_usage', JSON.stringify(u)); }
  }
  async fetch(request) {
    const url = new URL(request.url), body = request.method === 'POST' ? await request.text() : '';
    let lock = '';
    // ไม่มี await ระหว่างอ่าน-เขียนข้อมูล → ทีละคำขอเสมอ (มีเฉพาะตอนรอบริการภายนอก ซึ่งย้อนข้อมูลกลับก่อน)
    if (this.env.TEST_HOOKS === '1') this.failWrites = request.headers.get('x-test-fail') === '1';   // ใช้เฉพาะชุดทดสอบ
    try {
      this.boot(); this.be.fresh();
      if (url.pathname.startsWith('/img/')) {
        const r = this.st.q('SELECT mime, data FROM files WHERE id = ? AND public = 1', url.pathname.slice(5).replace(/^d\//, ''))[0]; this.count();
        return r ? new Response(r.data, { headers: { 'content-type': r.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } }) : new Response('not found', { status: 404 });
      }
      if (url.pathname === '/__cron') { this.be.ensureSetup(); await this.run(() => this.be.cron()); this.save(); return json({ ok: true }); }   // เรียกจาก scheduled เท่านั้น (Worker ไม่ส่งต่อ path นี้จากภายนอก)
      if (request.method === 'GET') return json(this.be.doGet().text);
      let req = {}; try { req = JSON.parse(body) || {}; } catch (e) { return json({ ok: false, error: 'bad_request' }); }
      if (url.pathname === '/api/import') return json(await this.import(req, decodeURIComponent(request.headers.get('x-setup-code') || '')));
      let out;
      const noUsers = !this.st.names.has('Users') || this.be.readTable('Users').length === 0;
      if (req.action === 'register' && noUsers && !this.codeOk(String((req.payload || {}).setup_code || ''))) out = JSON.stringify({ ok: false, error: 'ระบบยังไม่ได้ตั้งค่าผู้ใช้คนแรก' });
      else if (req.action === 'cfUsage') out = this.usage(req);
      else if (req.action === 'cfBackupGet') {
        let u = null; try { u = this.be.auth(req.token); } catch (e) {}
        const id = String((req.payload || {}).id || '');
        if (!u || !this.be.isMaster(u)) out = JSON.stringify({ ok: false, error: 'เฉพาะมาสเตอร์เท่านั้น' });
        else { this.count(); const b = /^cfbk[0-9a-f]{32}$/.test(id) ? await this.backups().read(id) : null; return b ? new Response('{"ok":true,"name":' + JSON.stringify(b.name) + ',"backup":' + b.data + '}', { headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' } }) : json({ ok: false, error: 'ไม่พบไฟล์สำรอง' }); }
      }
      else if (/^ship(Send|Cancel)$/.test(req.action) && this.busy.has(lock = 'ship:' + String((req.payload || {}).bill_id))) { lock = ''; out = JSON.stringify({ ok: false, error: 'กำลังส่งบิลนี้ไป iShip อยู่ รอสักครู่' }); }
      else {
        if (lock) this.busy.add(lock);
        out = await this.run(() => this.be.doPost({ postData: { contents: body } }).text);
      }
      this.save();
      return json(out.replace(/https:\/\/docs\.google\.com\/spreadsheets\/d\/(cfbk[0-9a-f]{32})\/edit/g, '/backup.html?id=$1').replace(/https:\/\/lh3\.googleusercontent\.com\/d\/([\w-]{20,80})=w\d+/g, (m, id) => this.st.publicIds().has(id) ? '/img/d/' + id : m));
    } catch (e) {
      // เขียนไม่ได้ (เช่น โควตาฟรีเต็ม) → ทิ้งของในหน่วยความจำ ตอบ busy ให้หน้าขายเก็บบิลไว้ส่งใหม่เอง
      console.error('POS', e && e.stack || e);
      this.be = null;
      return json({ ok: false, error: 'busy' });
    } finally { if (lock) this.busy.delete(lock); }
  }
  save() { const w = this.st.written; this.commit(); this.count(this.st.written > w); const t = this.ext ? this.ext.trash.splice(0) : []; if (t.length) this.ctx.waitUntil(Promise.all(t.map(id => this.backups().del(id))).catch(e => console.error('trash', e))); }
  backups() { return this.env.POS_BACKUP.get(this.env.POS_BACKUP.idFromName('main'), { locationHint: 'apac' }); }
  /** รันโค้ด POS · ถ้าต้องรอบริการภายนอก: ย้อนข้อมูล → รอ → รันใหม่พร้อมคำตอบ (ระหว่างรอ เครื่องอื่นขายได้ตามปกติ) */
  async run(fn) {
    const ext = new External(this.env.TEST_HOOKS === '1' ? this.env.TEST_EXT : '', this.backups());
    for (;;) {
      this.boot(); this.ext = ext; ext.begin(); this.be.fresh();
      const snap = this.cache.snap();
      try { return this.st.tx(() => { const t = fn(); if (ext.pending) throw ext; return t; }); }
      catch (e) { if (e !== ext) throw e; this.cache.restore(snap); }
      if (ext.done.length >= 25) return JSON.stringify({ ok: false, error: 'เรียกบริการภายนอกหลายครั้งเกินไป' });
      await ext.resolve();
    }
  }
  codeOk(c) { return !!this.env.SETUP_CODE && this.env.SETUP_CODE.length >= SETUP_CODE_MIN && c === this.env.SETUP_CODE; }
  usage(req) {
    try { const u = this.be.auth(req.token); if (!this.be.isMaster(u)) throw new Error('เฉพาะมาสเตอร์เท่านั้น'); this.count(); return JSON.stringify({ ok: true, usage: this.use, limits: LIMITS, db_bytes: this.ctx.storage.sql.databaseSize }); }
    catch (e) { return JSON.stringify({ ok: false, error: e.message }); }
  }
  /** นำเข้าข้อมูลทั้งแท็บจากชีตทดสอบ { tabs: { Products: [[หัว...],[...]] } } — ทับแท็บเดิม */
  async import(req, code) {
    if (!this.codeOk(code || '')) return { ok: false, error: 'forbidden' };
    if (this.st.kv().get('cf_import_locked')) return { ok: false, error: 'ปิดการนำเข้าไว้แล้ว (ระบบใช้งานจริงอยู่)' };
    if (req.lock) { this.st.kv().set('cf_import_locked', new Date().toISOString()); this.st.dirtyProps.add('cf_import_locked'); this.save(); return { ok: true }; }
    if (req.missing) return { ok: true, files: this.missing() };
    if (req.file) {   // รูปเดิมจาก Google Drive (เก็บด้วยรหัสเดิม ลิงก์ในบิลจึงใช้ต่อได้ และไม่เปิดสาธารณะ)
      const f = req.file; if (!/^[\w-]{20,80}$/.test(f.id || '') || !/^image\/(jpeg|png|webp)$/.test(f.mime || '')) return { ok: false, error: 'ไฟล์ไม่ถูกต้อง' };
      this.st.fileOps.push(['INSERT OR REPLACE INTO files (id, folder, name, mime, public, data) VALUES (?, ?, ?, ?, ?, ?)', f.id, f.image ? IMAGES : String(f.folder || ''), String(f.name || ''), f.mime, f.image ? 1 : 0, new Uint8Array(Buffer.from(String(f.data), 'base64')).buffer]);
      this.save(); return { ok: true };
    }
    if (req.begin) {   // ก่อนทับข้อมูลเดิม เก็บสำเนาไว้ก่อน
      if (!this.st.names.has('Sales')) return { ok: true };
      const id = 'cfbk' + crypto.randomUUID().replace(/-/g, ''); await this.backups().put(id, 'ก่อนนำเข้าข้อมูล ' + new Date().toISOString(), this.st.snapshot()); return { ok: true, backup: id };
    }
    const n = {};
    for (const [name, rows] of Object.entries(req.tabs || {})) {
      if (!this.be.SCHEMA[name] || !Array.isArray(rows)) continue;
      const t = this.st.tab(name) || this.st.create(name);
      if (t.rows.length) t.deleteRows(1, t.rows.length);
      rows.forEach(r => t.appendRow(r)); n[name] = rows.length;
    }
    // เลขบิลในชีตเปลี่ยนเป็นแบบ EX แล้ว ไม่ต้องย้ายซ้ำ (ตัวย้ายต้องใช้ Google Drive)
    if (!this.st.kv().has('billids_ex_v1')) { this.st.kv().set('billids_ex_v1', 'import'); this.st.dirtyProps.add('billids_ex_v1'); }
    this.commit(); this.cache.clear(); this.be = null;
    return { ok: true, rows: n };
  }
  /** ไฟล์ใน Google Drive ที่ข้อมูลอ้างถึงแต่ยังไม่มีที่นี่ */
  missing() {
    const have = new Set(this.st.q('SELECT id FROM files').map(r => r.id)), out = [], T = n => this.st.names.has(n) ? this.be.readTable(n) : [];
    const add = (kind, key, id) => { if (id && !have.has(id)) { have.add(id); out.push({ kind, key: String(key), id }); } };
    T('Sales').forEach(r => add('slip', r.bill_id, (String(r.slip_url || '').match(/\/d\/([\w-]{20,})/) || [])[1]));
    T('Purchases').forEach(r => add('purchase', r.gr_id, String(r.bill_file || '')));
    T('BugReports').forEach(r => String(r.images || '').split(',').filter(Boolean).forEach(id => add('bug', id, id)));
    // รูปสินค้า โลโก้ QR (ลิงก์สาธารณะของ Drive)
    for (const n of ['Products', 'Variants', 'Packages', 'Shops', 'Settings']) for (const m of JSON.stringify(T(n)).matchAll(/https:\/\/lh3\.googleusercontent\.com\/d\/([\w-]{20,80})=w\d+/g)) add('image', m[0], m[1]);
    return out;
  }
}

/** ที่เก็บไฟล์สำรอง: ฐานข้อมูลแยกจากตัวหลัก · บีบอัด แบ่งก้อนละ 1 MB */
export class PosBackup extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.sql = ctx.storage.sql; this.sql.exec('CREATE TABLE IF NOT EXISTS parts (id TEXT, n INTEGER, name TEXT, data BLOB, PRIMARY KEY (id, n)) WITHOUT ROWID'); }
  async put(id, name, text) {
    const z = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    this.ctx.storage.transactionSync(() => { for (let i = 0; i * 1048576 < z.length; i++) this.sql.exec('INSERT INTO parts (id, n, name, data) VALUES (?, ?, ?, ?)', id, i, name, z.slice(i * 1048576, (i + 1) * 1048576).buffer); });
    if ((await this.read(id)).data !== text) throw new Error('ไฟล์สำรองอ่านกลับมาไม่ตรง');
  }
  async read(id) {
    const p = this.sql.exec('SELECT name, data FROM parts WHERE id = ? ORDER BY n', id).toArray(); if (!p.length) return null;
    return { name: p[0].name, data: await new Response(new Blob(p.map(x => x.data)).stream().pipeThrough(new DecompressionStream('gzip'))).text() };
  }
  del(id) { this.sql.exec('DELETE FROM parts WHERE id = ?', id); }
}

export default {
  async scheduled(event, env, ctx) { const r = await env.POS_DB.get(env.POS_DB.idFromName('main'), { locationHint: 'apac' }).fetch('https://pos/__cron', { method: 'POST' }); if (!(await r.json()).ok) throw new Error('cron ไม่สำเร็จ'); },
  async fetch(request, env) {
    const p = new URL(request.url).pathname;
    if (p !== '/api' && p !== '/api/import' && !p.startsWith('/img/')) return env.ASSETS.fetch(request);
    if (+request.headers.get('content-length') > 12e6) return json({ ok: false, error: 'ข้อมูลใหญ่เกินไป' }, 413);
    try { return await env.POS_DB.get(env.POS_DB.idFromName('main'), { locationHint: 'apac' }).fetch(request); }
    catch (e) { console.error('DO', e); return json({ ok: false, error: 'busy' }); }   // โควตาเต็มจนเปิดฐานข้อมูลไม่ได้
  }
};
