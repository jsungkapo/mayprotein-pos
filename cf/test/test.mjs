// ทดสอบบน workerd จริง (wrangler dev) : npm test
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import A from 'node:assert/strict'; import { createRequire } from 'node:module';
const PORT = 8791, U = `http://127.0.0.1:${PORT}`, DIR = '/tmp/cfstate'; fs.rmSync(DIR, { recursive: true, force: true });
import http from 'node:http'; const PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='; const seen = []; let slow = 0, gone = false, refuse = true;
const mockShip = http.createServer((q, r) => { let b = ''; q.on('data', x => b += x).on('end', async () => { seen.push([q.method, q.url, q.headers.authorization || '', b]); await sleep(slow);
  const j = o => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)); };
  if (q.url.startsWith('/d/')) { if (!q.url.startsWith('/d/1LOGO')) { r.statusCode = 403; return r.end('no'); } r.setHeader('content-type', 'image/png'); return r.end(Buffer.from(PX, 'base64')); }
  if (q.url === '/api/auth/requestToken') return j({ status: true, data: { accessToken: 'tok_FAKE1234' } });
  if (!/tok_FAKE1234/.test(q.headers.authorization || '')) { r.statusCode = 401; return j({ message: 'unauthorized' }); }
  if (q.url === '/api/courier_code') return j({ status: true, data: [{ code: 'THP_eParcelX', name: 'EMS X' }] });
  if (q.url === '/api/create_order') return j({ status: true, data: { tracking_number: 'EX' + seen.length + 'TH', id: 9 } });
  if (q.url === '/api/cancel_order') { const c = JSON.parse(b); if (!c.courier_code) return j({ status: false, code: '1004', message: 'ไม่พบข้อมูล รายการพัสดุ' }); if (!refuse) gone = true; return j({ status: true, code: 200, data: [] }); }
  if (q.url.startsWith('/api/get_order/')) return j({ status: true, data: { courier_code: 'THP_eParcelX', status: gone ? 5 : 1, status_name: gone ? 'ยกเลิก' : 'รอเข้ารับพัสดุ' } });
  if (q.url === '/api/v2/check-price') return j({ status: true, data: { total_price: 42 } }); r.statusCode = 404; j({}); }); }).listen(8799);
let proc; const sleep = ms => new Promise(r => setTimeout(r, ms));
let until = '', penv = 'staging';
async function up() { proc = spawn('npx', ['wrangler', 'dev', '--local', '--port', PORT, '--persist-to', DIR, '--var', 'SETUP_CODE:testcode123', '--var', 'TEST_HOOKS:1', '--var', 'SHIP_TEST_UNTIL:' + until, '--var', 'POS_ENV:' + penv, '--test-scheduled', '--var', 'TEST_EXT:http://127.0.0.1:8799', '--show-interactive-dev-session=false'], { detached: true, stdio: ['ignore', fs.openSync('/tmp/cfdev.log', 'a'), fs.openSync('/tmp/cfdev.log', 'a')] }); for (let i = 0; i < 80; i++) { try { if ((await fetch(U + '/api')).ok) return; } catch (e) {} await sleep(500); } throw new Error('dev ไม่ขึ้น'); }
async function down() { try { process.kill(-proc.pid, 'SIGTERM'); } catch (e) {} await sleep(2500); }
const raw = async (action, payload, token, h) => (await fetch(U + '/api', { method: 'POST', headers: { 'content-type': 'text/plain', ...h }, body: JSON.stringify({ action, payload: payload || {}, token, ctx: 'admin' }) })).json();
let T; const ok = async (a, p, t = T) => { const r = await raw(a, p, t); if (!r.ok) throw new Error(a + ': ' + r.error); return r; };
const pass = m => console.log('✓', m);
const med = a => a.sort((x, y) => x - y)[a.length >> 1];
try {
  await up();
  A.match((await raw('register', { username: 'evil', display_name: 'x', pin: '1234' })).error, /ผู้ใช้คนแรก/);
  await ok('register', { username: 'bank', display_name: 'Bank', pin: '1234', setup_code: 'testcode123' }); T = (await ok('login', { username: 'bank', pin: '1234' })).token;
  A.equal((await raw('getCatalog', {}, 'bad')).error, 'unauthorized'); pass('ล็อกอิน / คนแรกต้องมีรหัสตั้งค่า');
  await ok('saveProduct', { name: 'กล้วย', sku: '001', price: 100, cost: 1, unit: 'ซอง' });
  let c = await ok('getCatalog'); const wh = c.warehouses[0].warehouse_id, id = c.products[0].product_id; await ok('addStock', { item_id: id, qty: 20, warehouse_id: wh });
  const sale = (o, h) => raw('createSale', { lines: [{ type: 'item', id, qty: 1 }], payment_method: 'cash', warehouse_id: wh, client_id: 'c' + Math.random(), ...o }, T, h);
  const stock = async () => ((await ok('getCatalog')).stock[wh] || {})[id] || 0;
  let rs = await Promise.all(Array.from({ length: 40 }, () => sale())); let good = rs.filter(r => r.ok);
  A.equal(good.length, 20); A.equal(new Set(good.map(r => r.bill.bill_id)).size, 20); A.equal(await stock(), 0); pass('ขายพร้อมกัน 40 คำขอ สต็อก 20 → ขายได้ 20 เลขบิลไม่ซ้ำ เหลือ 0');
  await ok('cancelBill', { bill_id: good[0].bill.bill_id, username: 'bank', name: 'bank', confirm_name: 'bank', reason: 'ทดสอบ' }); A.equal(await stock(), 1); pass('ยกเลิกบิล → คืนสต็อก');
  await ok('addStock', { item_id: id, qty: 9, warehouse_id: wh }); await ok('saveProduct', { product_id: id, name: 'กล้วย', sku: '001', price: 100, cost: 1, unit: 'ซอง', active: true });   // สต็อกหมด = ระบบปิดขายเอง
  rs = await Promise.all(Array.from({ length: 5 }, () => sale({ client_id: 'same' }))); rs.forEach(r => A.ok(r.ok, r.error)); A.equal(new Set(rs.map(r => r.bill.bill_id)).size, 1); A.equal(await stock(), 9); pass('ส่งบิลเดิมซ้ำ 5 ครั้ง → บิลเดียว');
  A.equal((await sale({ client_id: 'q1' }, { 'x-test-fail': '1' })).error, 'busy'); A.equal(await stock(), 9); A.ok((await sale({ client_id: 'q1' })).ok); A.equal(await stock(), 8); pass('เขียนฐานข้อมูลไม่ได้ (โควตาเต็ม) → busy สต็อกไม่เพี้ยน ส่งใหม่ได้');
  const px = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const im = await ok('uploadImage', { mime: 'image/png', data: px, name: 'a' }); const g = await fetch(U + im.url); A.equal(g.status, 200); A.equal(Buffer.from(await g.arrayBuffer()).toString('base64'), px);
  const sl = await sale({ payment_method: 'transfer', slip_data: px }); A.ok(sl.ok, sl.error); const got = await ok('getSlip', { bill_id: sl.bill.bill_id }); A.equal(got.data, px);
  A.equal((await fetch(U + '/img/' + got.url.match(/cf[0-9a-f]{32}/)[0])).status, 404); pass('รูปสินค้าเปิดได้ · สลิปดูได้เฉพาะผ่านสิทธิ์');
  A.match(im.url, /^\/img\/d\/cf/); A.equal((await ok('getImage', { url: im.url })).data, px);   // ลิงก์ใหม่ใช้กับ getImage ได้ (โลโก้ / QR / ใบเสร็จ)
  const LG = 'https://lh3.googleusercontent.com/d/1LOGOaaaaaaaaaaaaaaaaaaaaaaaaaaaa=w600'; await ok('saveProduct', { name: 'มีรูป', sku: 'IMG', price: 1, cost: 1, unit: 'x', image_url: LG }); const urlOf = async () => (await ok('getCatalog')).products.find(p => p.sku === 'IMG').image_url; A.equal(await urlOf(), LG);
  A.equal((await ok('getImage', { url: LG })).data, px); const k1 = seen.length; A.equal((await ok('getImage', { url: LG })).data, px); A.equal(seen.length, k1); const lu = await urlOf(); A.match(lu, /^\/img\/d\/1LOGO/); A.equal((await fetch(U + lu)).status, 200); A.equal((await ok('getImage', { url: lu })).data, px);
  A.equal((await raw('getImage', { url: 'https://lh3.googleusercontent.com/d/1PRIVATEaaaaaaaaaaaaaaaaaaaaaaaa=w600' }, T)).ok, false); pass('โลโก้ / QR เดิมใน Drive: ดึงครั้งเดียวแล้วเก็บไว้ · รูปส่วนตัวไม่หลุด');
  const before = await ok('todaySales'); await down(); await up(); const after = await ok('todaySales'); A.deepEqual(after.bills, before.bills); A.equal(await stock(), 7); pass('ปิดเปิดเซิร์ฟเวอร์ → ข้อมูลครบ ยังล็อกอินอยู่');

  // iShip (เซิร์ฟเวอร์ปลอม)
  await ok('shipSaveConfig', { phone: '0812345678', password: 'x', from: [{ name: 'GHLS', phone: '021234567', address: '1', district: 'ลุมพินี', amphure: 'ปทุมวัน', province: 'กรุงเทพ', zipcode: '10330', default: true }] });
  A.equal((await ok('shipCouriers')).couriers[0].code, 'THP_eParcelX');
  const Q = { dst_name: 'ก', dst_zipcode: '10250', weight_kg: 1 }; const qt = await ok('shipQuote', Q); A.match(JSON.stringify(qt), /42/);
  const s0 = await stock(); slow = 1500; const n0 = seen.length, tq = performance.now(), pq = raw('shipQuote', Q, T); await sleep(300); const t1 = performance.now(), sx = await sale(); const dt = performance.now() - t1; A.ok(sx.ok, sx.error); A.ok(dt < 1000, 'ขายต้องไม่รอ iShip ' + dt);
  A.ok((await pq).ok); A.ok(performance.now() - tq > 1400); A.equal(await stock(), s0 - 1); slow = 0; A.equal(seen.length, n0 + 1); pass('iShip: ล็อกอิน / รายชื่อขนส่ง / ค่าส่ง · ส่งคำขอครั้งเดียว · ระหว่างรอเครื่องอื่นขายได้ (' + dt.toFixed(0) + 'ms)');
  const n1 = seen.length, mk1 = await raw('shipSend', { bill_id: sx.bill.bill_id, ...Q, dst_phone: '0812345678', dst_address: '1', dst_district: 'a', dst_amphure: 'b', dst_province: 'c' }, T); A.equal(mk1.ok, false); A.match(mk1.error, /ถูกปิดไว้/); A.equal(seen.length, n1); pass('สร้างพัสดุจริงถูกปิด ไม่มีคำขอออกไป');
  await down(); until = new Date(Date.now() + 6e5).toISOString(); await up(); slow = 600; const F = { ...Q, bill_id: sx.bill.bill_id, dst_phone: '0812345678', dst_address: '1', dst_district: 'a', dst_amphure: 'b', dst_province: 'c' }, cnt = u => seen.filter(x => x[1] === u).length;
  const two = await Promise.all([raw('shipSend', F, T), raw('shipSend', F, T)]); A.equal(two.filter(x => x.ok).length, 1, JSON.stringify(two)); A.equal(cnt('/api/create_order'), 1); A.match(seen.find(x => x[1] === '/api/create_order')[3], /CFTEST-EX/); A.match(two.find(x => x.ok).ship.tracking, /TH$/);
  A.match((await raw('shipSend', F, T)).error, /ส่งเข้า iShip แล้ว/); A.equal(cnt('/api/create_order'), 1); await down(); until = ''; await up();
  A.match((await raw('shipCancel', { bill_id: F.bill_id, reason: 'ทดสอบ' }, T)).error, /ยังไม่ยกเลิก.*รอเข้ารับ/); A.equal((await ok('shipGet', { bill_id: F.bill_id })).ship.status, 'created'); refuse = false;
  A.match((await raw('shipCancel', { bill_id: F.bill_id }, T)).error, /สาเหตุ/); const cx = await ok('shipCancel', { bill_id: F.bill_id, reason: 'ที่อยู่ผิด' }); A.equal(cx.ship.cancel_reason, 'ที่อยู่ผิด'); A.equal((await ok('todaySales')).bills.find(b => b.bill_id === F.bill_id).ship.cancelled_by, 'Bank'); A.equal(cnt('/api/cancel_order'), 2); A.equal((await raw('shipSend', F, T)).ok, false); A.equal(cnt('/api/create_order'), 1); slow = 0; pass('เปิดช่วงทดสอบ: กดส่งพร้อมกัน 2 เครื่อง → พัสดุเดียว · หมดช่วงแล้วยังยกเลิกได้ ส่งใหม่ไม่ได้');
  await sleep(100);

  // สำรองข้อมูล: กดเอง → เก็บคนละฐานข้อมูล อ่านกลับได้ · เว็บจริงสำรองเองทุกวัน
  let bk = await ok('backupNow', { note: 'ลอง' }); const bid = bk.backups[0].url.match(/^\/backup\.html\?id=(cfbk[0-9a-f]{32})$/)[1], bf = await ok('cfBackupGet', { id: bid }); A.ok(bf.backup.tabs.Sales.length > 20); A.ok(!bf.backup.tabs.Sessions); A.equal((await raw('cfBackupGet', { id: bid }, 'x')).ok, false); A.equal(bk.cron, true);
  A.equal((await fetch(U + '/__cron', { method: 'POST' })).status !== 200 || !(await (await fetch(U + '/__cron', { method: 'POST' })).text()).includes('"ok":true'), true);
  await down(); penv = 'production'; await up(); const cron = async () => A.equal((await fetch(U + '/__scheduled?cron=*/10+*+*+*+*')).status, 200);
  await ok('backupSaveConfig', { hour: 0, keep_manual: 1 }); await cron(); await cron(); bk = await ok('backupStatus'); A.equal(bk.backups.filter(b => b.kind !== 'manual').length, 1); await ok('backupNow', { note: '2' }); await sleep(300); A.equal((await raw('cfBackupGet', { id: bid }, T)).ok, false); pass('สำรองข้อมูล: กดเอง / อัตโนมัติวันละครั้ง / ลบชุดเก่า / คนนอกเปิดไม่ได้');
  // ย้ายไฟล์เดิม + นำเข้าทับ (มีสำเนาก่อน) + ล็อก
  const im3 = async (o, c = 'testcode123') => (await fetch(U + '/api/import', { method: 'POST', headers: { 'x-setup-code': c }, body: JSON.stringify(o) })).json(), Z = bf.backup.tabs, G1 = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123';
  Z.Sales.find(r => r[0] === sl.bill.bill_id)[Z.Sales[0].indexOf('slip_url')] = 'https://drive.google.com/file/d/' + G1 + '/view'; A.match((await im3({ begin: true })).backup, /^cfbk/); A.ok((await im3({ tabs: { Sales: Z.Sales } })).ok);
  A.match((await raw('getSlip', { bill_id: sl.bill.bill_id }, T)).error, /ยังไม่ได้ย้าย/); A.deepEqual((await im3({ missing: true })).files.map(f => f.id), [G1]); A.ok((await im3({ file: { id: G1, folder: 'slip', name: 'x', mime: 'image/png', data: px } })).ok); A.equal((await ok('getSlip', { bill_id: sl.bill.bill_id })).data, px); A.equal((await im3({ missing: true })).files.length, 0); A.equal((await fetch(U + '/img/' + G1)).status, 404);
  A.ok((await im3({ lock: true })).ok); A.match((await im3({ tabs: {} })).error, /ปิดการนำเข้า/); await down(); penv = 'staging'; await up(); pass('ย้ายสลิปเดิม / สำเนาก่อนนำเข้าทับ / ล็อกการนำเข้า');

  // เทียบกับโค้ดเดิมบนชีตจำลอง: ชุดคำสั่งเดียวกัน ผลต้องตรงกัน
  const mock = createRequire(import.meta.url)('./sheets-mock.cjs'); 
  const scenario = async call => { const o = []; const t0 = 'p' ; const x = async (a, p) => { const r = await call(a, p); o.push([a, r]); return r; };
    await x('saveProduct', { name: 'โกโก้', sku: '0099', price: 59.5, cost: 20, unit: 'ซอง' }); const cat = await call('getCatalog', {}), p = cat.products.find(z => z.sku === '0099').product_id, w = cat.warehouses[0].warehouse_id;
    await x('addStock', { item_id: p, qty: 30, warehouse_id: w }); const m = await x('saveMember', { name: 'เอ', phone: '0812345678' });
    const L = q => [{ type: 'item', id: p, qty: q }];
    const s1 = await x('createSale', { lines: L(3), payment_method: 'cash', warehouse_id: w, client_id: 'z1', discount_type: 'percent', discount_value: 10, shipping_fee: 50, member_id: m.member.member_id, member_discount: true, note: 'ทดสอบ' });
    await x('createSale', { lines: L(99), payment_method: 'cash', warehouse_id: w, client_id: 'z2' }); await x('cancelBill', { bill_id: s1.bill.bill_id, username: 'bank', name: 'bank', confirm_name: 'bank', reason: 'xxxx' });
    await x('createSale', { lines: L(2), payment_method: 'transfer', warehouse_id: w, client_id: 'z3', slip_data: px }); await x('listMembers', {}); await x('stockSummary', {}); await x('getAdminData', {});
    return JSON.stringify(o).replace(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/g, 'T').replace(/file\/d\/\w+/g, 'F').replace(/EX\d{12}/g, 'EX'); };
  await down(); fs.rmSync(DIR, { recursive: true, force: true }); await up();
  await ok('register', { username: 'bank', display_name: 'Bank', pin: '1234', setup_code: 'testcode123' }, ''); T = (await ok('login', { username: 'bank', pin: '1234' })).token;
  mock.call('register', { username: 'bank', display_name: 'Bank', pin: '1234' }); const mt = mock.call('login', { username: 'bank', pin: '1234' }, '', 'admin').token;
  const strip = r => { const { session, ...z } = r; return z; };
  const a1 = await scenario(async (a, p) => strip(await raw(a, p, T))), a2 = await scenario(async (a, p) => strip(mock.call(a, p, mt, 'admin')));
  if (a1 !== a2) { let i = 0; while (a1[i] === a2[i]) i++; console.log('✗ ต่างกันที่', '\nCF  ', a1.slice(Math.max(0, i - 150), i + 150), '\nเดิม', a2.slice(Math.max(0, i - 150), i + 150)); process.exitCode = 1; } else pass('ผลลัพธ์ตรงกับโค้ดเดิมบนชีตจำลอง (' + a1.length + ' ตัวอักษร)');

  // ข้อมูลเท่าใช้งาน 1 ปี: 300 สินค้า 10,000 บิล 30,000 รายการ
  const S = fs.readFileSync('src/backend.gen.js', 'utf8'), H = n => [...S.match(new RegExp('\\n  ' + n + ': \\[([^\\]]*)\\]'))[1].matchAll(/'(\w+)'/g)].map(z => z[1]);
  const mk = (n, rows) => { const h = H(n); return [h, ...rows.map(r => h.map(k => r[k] ?? ''))]; }, d = i => new Date(Date.UTC(2026, 0, 1) + i * 2.9e6).toISOString().slice(0, 19).replace('T', ' ');
  const P = Array.from({ length: 300 }, (_, i) => ({ product_id: 'P' + String(i + 1).padStart(3, '0'), sku: 'S' + i, name: 'สินค้า ' + i, price: 100, cost: 50, unit: 'ชิ้น', active: true, stock_qty: 9999 }));
  const W = (await ok('getCatalog')).warehouses[0].warehouse_id;
  const tabs = { Products: mk('Products', P), Stock: mk('Stock', P.map(p => ({ warehouse_id: W, item_id: p.product_id, qty: 9999 }))),
    Sales: mk('Sales', Array.from({ length: 10000 }, (_, i) => ({ bill_id: 'EX' + d(i).slice(0, 10).replace(/-/g, '') + String(i % 9999).padStart(4, '0'), datetime: d(i), subtotal: 300, total: 300, payment_method: 'cash', staff: 'Bank', client_id: 'old' + i, status: 'paid', warehouse_id: W }))) };
  tabs.SaleItems = mk('SaleItems', tabs.Sales.slice(1).flatMap((r, i) => [0, 1, 2].map(k => ({ bill_id: r[0], line_no: k + 1, item_id: P[(i + k) % 300].product_id, item_name: 'สินค้า', qty: 1, unit_price: 100, line_total: 100 }))));
  A.equal((await (await fetch(U + '/api/import', { method: 'POST', body: '{"tabs":{}}' })).json()).error, 'forbidden');
  const im2 = await (await fetch(U + '/api/import', { method: 'POST', headers: { 'x-setup-code': 'testcode123' }, body: JSON.stringify({ tabs }) })).json(); console.log('นำเข้า', JSON.stringify(im2));
  const u = async () => (await ok('cfUsage')).usage;
  const timed = async (name, f, n = 15) => { const u0 = await u(), t = []; for (let i = 0; i < n; i++) { const s = performance.now(); const r = await f(i); if (!r.ok) throw new Error(name + r.error); t.push(performance.now() - s); } const u1 = await u(); console.log(name.padEnd(24), 'กลาง', med([...t]).toFixed(0) + 'ms', 'ช้าสุด', Math.max(...t).toFixed(0) + 'ms', '| อ่าน/ครั้ง', Math.round((u1.rows_read - u0.rows_read) / n), 'เขียน/ครั้ง', ((u1.rows_written - u0.rows_written) / n).toFixed(1)); };
  const s3 = i => raw('createSale', { lines: [1, 2, 3].map(k => ({ type: 'item', id: P[(i + k) % 300].product_id, qty: 1 })), payment_method: 'cash', warehouse_id: W, client_id: 'n' + Math.random() }, T);
  await down(); await up(); let q = performance.now(); await ok('getCatalog'); console.log('เปิดหลังเซิร์ฟเวอร์หลับ: เช็กสต็อก', (performance.now() - q).toFixed(0) + 'ms'); q = performance.now(); A.ok((await s3(1)).ok); console.log('ขายบิลแรกหลังหลับ', (performance.now() - q).toFixed(0) + 'ms'); console.log('อ่านรวมหลังตื่น', (await u()).rows_read, 'แถว');
  await timed('เช็กสต็อก (getCatalog)', () => raw('getCatalog', {}, T)); await timed('ขาย 3 รายการ', s3); await timed('บิลวันนี้', () => raw('todaySales', {}, T)); await timed('รายงานทั้งปี', () => raw('todaySales', { from: '2026-01-01', to: '2026-12-31' }, T), 4);
  const st = performance.now(); rs = await Promise.all(Array.from({ length: 8 }, (_, i) => (async () => { const o = []; for (let k = 0; k < 5; k++) { const s = performance.now(); A.ok((await s3(i * 5 + k)).ok); o.push(performance.now() - s); } return o; })())); console.log('8 เครื่องขายพร้อมกัน 40 บิล', (performance.now() - st).toFixed(0) + 'ms', '· ช้าสุดต่อบิล', Math.max(...rs.flat()).toFixed(0) + 'ms');
  console.log('ขนาดฐานข้อมูล', ((await ok('cfUsage')).db_bytes / 1e6).toFixed(1), 'MB');
} catch (e) { console.error('✗', e); process.exitCode = 1; } finally { await down(); mockShip.close(); }
