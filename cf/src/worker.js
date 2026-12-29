// MayProtein POS บน Cloudflare: Worker รับคำขอ → Durable Object เดียว (ทำทีละคำขอ ไม่มีบันทึกชนกัน) รันโค้ด POS เดิม
import { DurableObject } from 'cloudflare:workers';
import { createBackend } from './backend.gen.js';
import { Store, makeGas, External } from './gas.js';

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
        const r = this.st.q('SELECT mime, data FROM files WHERE id = ? AND public = 1', url.pathname.slice(5))[0]; this.count();
        return r ? new Response(r.data, { headers: { 'content-type': r.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } }) : new Response('not found', { status: 404 });
      }
      if (request.method === 'GET') return json(this.be.doGet().text);
      let req = {}; try { req = JSON.parse(body) || {}; } catch (e) { return json({ ok: false, error: 'bad_request' }); }
      if (url.pathname === '/api/import') return json(this.import(req, decodeURIComponent(request.headers.get('x-setup-code') || '')));
      let out;
      const noUsers = !this.st.names.has('Users') || this.be.readTable('Users').length === 0;
      if (req.action === 'register' && noUsers && !this.codeOk(String((req.payload || {}).setup_code || ''))) out = JSON.stringify({ ok: false, error: 'ระบบยังไม่ได้ตั้งค่าผู้ใช้คนแรก' });
      else if (req.action === 'cfUsage') out = this.usage(req);
      else if (/^ship(Send|Cancel)$/.test(req.action) && this.busy.has(lock = 'ship:' + String((req.payload || {}).bill_id))) { lock = ''; out = JSON.stringify({ ok: false, error: 'กำลังส่งบิลนี้ไป iShip อยู่ รอสักครู่' }); }
      else {
        if (lock) this.busy.add(lock);
        const ext = new External(this.env.TEST_HOOKS === '1' ? this.env.TEST_EXT : '');
        for (;;) {
          this.boot(); this.ext = ext; ext.begin(); this.be.fresh();
          const snap = this.cache.snap();
          try { out = this.st.tx(() => { const t = this.be.doPost({ postData: { contents: body } }).text; if (ext.pending) throw ext; return t; }); break; }
          catch (e) { if (e !== ext) throw e; this.cache.restore(snap); }
          if (ext.done.length >= 25) { out = JSON.stringify({ ok: false, error: 'เรียกบริการภายนอกหลายครั้งเกินไป' }); break; }
          await ext.resolve();   // ระหว่างรอ เครื่องอื่นขายได้ตามปกติ เพราะข้อมูลถูกย้อนกลับแล้ว
        }
      }
      const w = this.st.written; this.commit(); this.count(this.st.written > w);
      return json(out.replace(/https:\/\/lh3\.googleusercontent\.com\/d\/(cf[0-9a-f]{32})=w\d+/g, '/img/$1'));
    } catch (e) {
      // เขียนไม่ได้ (เช่น โควตาฟรีเต็ม) → ทิ้งของในหน่วยความจำ ตอบ busy ให้หน้าขายเก็บบิลไว้ส่งใหม่เอง
      console.error('POS', e && e.stack || e);
      this.be = null;
      return json({ ok: false, error: 'busy' });
    } finally { if (lock) this.busy.delete(lock); }
  }
  codeOk(c) { return !!this.env.SETUP_CODE && this.env.SETUP_CODE.length >= SETUP_CODE_MIN && c === this.env.SETUP_CODE; }
  usage(req) {
    try { const u = this.be.auth(req.token); if (!this.be.isMaster(u)) throw new Error('เฉพาะมาสเตอร์เท่านั้น'); this.count(); return JSON.stringify({ ok: true, usage: this.use, limits: LIMITS, db_bytes: this.ctx.storage.sql.databaseSize }); }
    catch (e) { return JSON.stringify({ ok: false, error: e.message }); }
  }
  /** นำเข้าข้อมูลทั้งแท็บจากชีตทดสอบ { tabs: { Products: [[หัว...],[...]] } } — ทับแท็บเดิม */
  import(req, code) {
    if (!this.codeOk(code || '')) return { ok: false, error: 'forbidden' };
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
}

export default {
  async fetch(request, env) {
    const p = new URL(request.url).pathname;
    if (p !== '/api' && p !== '/api/import' && !p.startsWith('/img/')) return env.ASSETS.fetch(request);
    if (+request.headers.get('content-length') > 12e6) return json({ ok: false, error: 'ข้อมูลใหญ่เกินไป' }, 413);
    try { return await env.POS_DB.get(env.POS_DB.idFromName('main'), { locationHint: 'apac' }).fetch(request); }
    catch (e) { console.error('DO', e); return json({ ok: false, error: 'busy' }); }   // โควตาเต็มจนเปิดฐานข้อมูลไม่ได้
  }
};
