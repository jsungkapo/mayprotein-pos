/* MayProtein POS — จัดส่งพัสดุผ่าน iShip (หน้าขาย)
 * ตอนชำระเงิน: กด 🚚 จัดส่ง → เลือกผู้รับจากสมาชิก / กรอกใหม่ → น้ำหนักคิดจากสินค้าในตะกร้า → คิดค่าส่งจาก iShip ใส่ช่องค่าจัดส่งให้
 * รายการขาย: บิลที่มีค่าส่ง/ข้อมูลจัดส่ง → แก้ข้อมูล · ส่งเข้า iShip (ได้เลขพัสดุ) · พิมพ์ใบปะหน้าของ iShip · ดูสถานะ · ยกเลิกพัสดุ
 * ใช้ตัวแปรของ index.html: cat, cart, MEM, memSel, P, V, pkDef, itemName, calc, closeM, receiptHtml, RCB, today, renderBills */
const COURIER_NAME = { THP_eParcelX: 'ไปรษณีย์ไทย (EMS) X', THP_eParcelZ: 'ไปรษณีย์ไทย (EMS) Bulky', THP_eParcel: 'ไปรษณีย์ไทย', FlashExpressA: 'Flash Thunder', FlashLive: 'Flash Pro OK', JntExpress: 'J&T Express', KerryExpress: 'KEX Express', ShopeeExpress: 'SPX Express', BestExpress: 'Best Express', DHL: 'DHL eCommerce' };
const SHIP_STATUS = { draft: 'ยังไม่ส่งเข้า iShip', created: 'สร้างพัสดุแล้ว', cancelled: 'ยกเลิกแล้ว' };
let shipDraft = null;   // ข้อมูลจัดส่งของบิลที่กำลังขาย (ส่งไปพร้อม createSale)

function shipCfg() {
  const st = (cat && cat.settings) || {};
  let from = [];
  try { from = JSON.parse(st.ship_from || '[]'); } catch (e) {}
  const box = String(st.ship_box || '20x15x10').split(/[x×*, ]+/).map(Number);
  return { from: Array.isArray(from) ? from : [], courier: st.ship_courier || 'THP_eParcelX', box: { width: box[0] || 20, length: box[1] || 15, height: box[2] || 10 },
    pack_g: st.ship_pack_g === undefined || st.ship_pack_g === '' ? 100 : +st.ship_pack_g || 0 };
}
/** น้ำหนักต่อชิ้น (กรัม): ไซซ์/สีใช้ของสินค้าหลัก · กล่องที่ไม่ได้ใส่น้ำหนัก = น้ำหนักซอง × จำนวนในกล่อง */
function itemWeightG(id) {
  const v = V(id), p = P(v ? v.product_id : id);
  if (!p) return 0;
  if (+p.weight_g) return +p.weight_g;
  if (p.pack_of) { const c = P(p.pack_of); if (c && +c.weight_g) return c.weight_g * (p.pack_qty || 0); }
  return 0;
}
function weighItems(list) {   // [[id, qty]]
  let g = 0; const miss = new Set();
  list.forEach(([id, q]) => { const w = itemWeightG(id); if (!w) miss.add(itemName(id)); g += w * q; });
  return { g, miss: [...miss] };
}
function cartWeight() {
  const list = [];
  cart.forEach(l => {
    if (l.type !== 'package') return list.push([l.id, l.qty]);
    const sel = l.selections || {};
    if (sel.items) return sel.items.forEach(x => list.push([x.id, x.qty * l.qty]));
    const k = cat.packages.find(x => x.package_id === l.id);
    if (k) pkDef(k).fixed.forEach(f => list.push([f.id, f.qty * l.qty]));
    (sel.pool || []).forEach(x => list.push([x.id, x.qty * l.qty]));
  });
  return weighItems(list);
}
function billWeight(b) { return weighItems((b.items || []).filter(i => !(i.package_id && !i.slot)).map(i => [i.item_id, +i.qty || 0])); }
const kgOf = (g, packG) => Math.max(0.01, Math.ceil((g + packG) / 10) / 100);

/** แยกที่อยู่ไทยแบบคร่าวๆ: บ้านเลขที่ … ต./แขวง … อ./เขต … จ. … 12345 */
const TH_PROV = 'กรุงเทพมหานคร กระบี่ กาญจนบุรี กาฬสินธุ์ กำแพงเพชร ขอนแก่น จันทบุรี ฉะเชิงเทรา ชลบุรี ชัยนาท ชัยภูมิ ชุมพร เชียงราย เชียงใหม่ ตรัง ตราด ตาก นครนายก นครปฐม นครพนม นครราชสีมา นครศรีธรรมราช นครสวรรค์ นนทบุรี นราธิวาส น่าน บึงกาฬ บุรีรัมย์ ปทุมธานี ประจวบคีรีขันธ์ ปราจีนบุรี ปัตตานี พระนครศรีอยุธยา พะเยา พังงา พัทลุง พิจิตร พิษณุโลก เพชรบุรี เพชรบูรณ์ แพร่ ภูเก็ต มหาสารคาม มุกดาหาร แม่ฮ่องสอน ยโสธร ยะลา ร้อยเอ็ด ระนอง ระยอง ราชบุรี ลพบุรี ลำปาง ลำพูน เลย ศรีสะเกษ สกลนคร สงขลา สตูล สมุทรปราการ สมุทรสงคราม สมุทรสาคร สระแก้ว สระบุรี สิงห์บุรี สุโขทัย สุพรรณบุรี สุราษฎร์ธานี สุรินทร์ หนองคาย หนองบัวลำภู อ่างทอง อำนาจเจริญ อุดรธานี อุตรดิตถ์ อุทัยธานี อุบลราชธานี'.split(' ');
/**
 * แยกข้อความที่ลูกค้าส่งมา (หลายบรรทัดหรือบรรทัดเดียว) → ชื่อ เบอร์ ที่อยู่ ตำบล/แขวง อำเภอ/เขต จังหวัด รหัสไปรษณีย์
 * เช่น "คุณ อ๋อย\n081-5388537\nที่อยู่ 288/109 ซ.6\nThe Grand\nบางนา-วงแหวน\nแขวงดอกไม้\nเขตประเวศ\nกทม.10250"
 */
function parseThaiAddr(text, noName) {
  const o = { name: '', address: '', district: '', amphure: '', province: '', zipcode: '', phone: '' };
  let lines = String(text || '').replace(/\r/g, '').split('\n').map(x => x.trim()).filter(Boolean);
  // เบอร์โทร (มีขีด / เว้นวรรค / +66 ได้)
  const PH = /(?:\+?66[\s-]?|0)(?:\d[\s-]?){8,9}\d?/;
  for (let i = 0; i < lines.length && !o.phone; i++) {
    const m = lines[i].replace(/(โทร|tel|Tel|เบอร์|ติดต่อ)\.?\s*:?/g, ' ').match(PH);
    if (m) { let d = m[0].replace(/\D/g, ''); if (d.startsWith('66')) d = '0' + d.slice(2); if (/^0\d{8,9}$/.test(d)) { o.phone = d; lines[i] = lines[i].replace(m[0], ' ').replace(/(โทร|tel|Tel|เบอร์โทร|เบอร์|ติดต่อ)\.?\s*:?/g, ' ').trim(); } }
  }
  // ชื่อ: บรรทัดที่ขึ้นต้น คุณ/ชื่อ/ผู้รับ หรือบรรทัดแรกที่ไม่มีตัวเลขและไม่ใช่คำที่อยู่
  const ADDR_W = /(ที่อยู่|เลขที่|หมู่|ม\.|ซ\.|ซอย|ถ\.|ถนน|ตำบล|ต\.|แขวง|อำเภอ|อ\.|เขต|จังหวัด|จ\.|กทม|กรุงเทพ|หมู่บ้าน|คอนโด|อาคาร|ชั้น|ห้อง)/;
  let ni = noName ? -1 : lines.findIndex(l => /^(คุณ|ชื่อ|ผู้รับ|K\.|นาย|นาง|น\.ส\.|นางสาว)/i.test(l));
  if (!noName && ni < 0 && lines.length > 1) ni = lines.findIndex(l => l && !/\d/.test(l) && !ADDR_W.test(l) && !TH_PROV.some(p => l.includes(p)));
  if (ni >= 0 && (lines.length > 1 || /^(คุณ|ชื่อ|ผู้รับ)/.test(lines[ni]))) {
    o.name = lines[ni].replace(/^(ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*:?\s*/, '').trim();
    lines.splice(ni, 1);
  }
  // บรรทัดเดียว เช่น "สมหมาย ขายหมอน 12/34 แขวง…" → ข้อความก่อนตัวเลขแรกคือชื่อ
  if (!noName && !o.name && lines.length === 1) { const m = lines[0].match(/^([^\d]{2,40}?)\s+(?=\d)/); if (m && !ADDR_W.test(m[1])) { o.name = m[1].trim(); lines[0] = lines[0].slice(m[0].length); } }
  let t = ' ' + lines.join(' ').replace(/^\s*ที่อยู่\s*:?\s*/, ' ').replace(/\s*ที่อยู่\s*:?\s*/g, ' ') + ' ';
  const grab = re => { const m = t.match(re); if (!m) return ''; t = t.replace(m[0], ' '); return m[1].trim(); };
  o.zipcode = grab(/(?:^|\D)(\d{5})(?!\d)(?![\s\S]*\d{5})/);
  if (/กรุงเทพ|กทม/.test(t)) { o.province = 'กรุงเทพมหานคร'; t = t.replace(/(จังหวัด|จ\.)?\s*(กรุงเทพมหานคร|กรุงเทพฯ?|กทม\.?)/, ' '); }
  else {
    o.province = grab(/(?:จังหวัด|จ\.)\s*([^\s,]+)/);
    if (!o.province) { const p = TH_PROV.filter(p => t.includes(p)).sort((a, b) => t.lastIndexOf(b) - t.lastIndexOf(a))[0]; if (p) { o.province = p; t = t.replace(new RegExp('(.*)' + p), '$1 '); } }
  }
  if (o.province === 'อยุธยา') o.province = 'พระนครศรีอยุธยา';
  o.amphure = grab(/(?:อำเภอ|อ\.|เขต)\s*([^\s,]+)/);
  o.district = grab(/(?:ตำบล|ต\.|แขวง)\s*([^\s,]+)/);
  if (o.amphure === 'เมือง' && o.province && o.province !== 'กรุงเทพมหานคร') o.amphure = 'เมือง' + o.province;
  o.address = t.replace(/\s*,\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return o;
}
const addrLine = d => [d.dst_address, d.dst_district && (d.dst_province === 'กรุงเทพมหานคร' ? 'แขวง' : 'ต.') + d.dst_district, d.dst_amphure && (d.dst_province === 'กรุงเทพมหานคร' ? 'เขต' : 'อ.') + d.dst_amphure, d.dst_province && (d.dst_province === 'กรุงเทพมหานคร' ? '' : 'จ.') + d.dst_province, d.dst_zipcode].filter(Boolean).join(' ');

/* ---------- สรุปใต้ช่องค่าจัดส่ง (หน้าชำระเงิน) ---------- */
function renderShipSum() {
  const el = $('shipSum');
  if (!el) return;
  if (!shipDraft) { el.innerHTML = ''; return; }
  const d = shipDraft;
  el.innerHTML = `<div class="shipcard"><div style="flex:1;min-width:0"><b>📦 ${esc(d.dst_name)}</b> <small>${esc(fmtPhone(d.dst_phone))}</small><br><small>${esc(addrLine(d))}</small><br><small>${d.weight_kg} กก. · ${esc(COURIER_NAME[d.courier_code] || d.courier_code)}${d.quote_price ? ` · iShip ${money(d.quote_price)}฿` : ''}</small></div>
    <div style="display:flex;flex-direction:column;gap:4px"><button type="button" onclick="openShip('cart')">แก้ไข</button><button type="button" onclick="shipDraft=null;renderShipSum()">เอาออก</button></div></div>`;
}

/* ---------- ตัวแก้ข้อมูลจัดส่ง (ใช้ทั้งตอนขาย และจากรายการขาย) ---------- */
async function openShip(mode, billId) {
  const C = shipCfg();
  const el = $('shipSheet');
  let d, bill = null;
  if (mode === 'cart') {
    const w = cartWeight();
    d = Object.assign({ from_id: (C.from.find(f => f.default) || C.from[0] || {}).id || '', dst_name: '', dst_phone: '', dst_address: '', dst_district: '', dst_amphure: '', dst_province: '', dst_zipcode: '', member_id: '',
      courier_code: C.courier, width: C.box.width, length: C.box.length, height: C.box.height, remark: '', quote_price: '' }, shipDraft || {});
    if (!shipDraft && memSel) fillFromMember(d, memSel);
    d._auto = { g: w.g, miss: w.miss };
    if (!shipDraft || shipDraft._autoWeight) { d.weight_kg = kgOf(w.g, C.pack_g); d._autoWeight = true; }
  } else {
    bill = RCB[billId] || {};
    el.innerHTML = '<h3>🚚 จัดส่ง ' + esc(billId) + '</h3><div class="loading"><span class="spin dark"></span></div>';
    $('mShip').classList.add('on');
    let r;
    try { r = await POS.call('shipGet', { bill_id: billId }); }
    catch (e) { el.innerHTML = `<h3>🚚 จัดส่ง ${esc(billId)}</h3><div class="empty">${esc(e.network ? 'ต้องมีอินเทอร์เน็ต' : e.message)}</div><button class="btn g" onclick="closeM('mShip')">ปิด</button>`; return; }
    const w = billWeight(bill);
    d = r.ship && r.ship.status !== 'cancelled' ? Object.assign({}, r.ship) : { from_id: (C.from.find(f => f.default) || C.from[0] || {}).id || '', dst_name: bill.member_name || bill.customer_name || '', dst_phone: '', dst_address: '', dst_district: '', dst_amphure: '', dst_province: '', dst_zipcode: '', member_id: bill.member_id || '',
      courier_code: C.courier, width: C.box.width, length: C.box.length, height: C.box.height, remark: '', status: 'new', weight_kg: kgOf(w.g, C.pack_g) };
    if (d.status === 'new' && d.member_id) { const m = (MEM.members || []).find(x => x.member_id === d.member_id); if (m) fillFromMember(d, m); }
    d._auto = { g: w.g, miss: w.miss };
    d._connected = r.config && r.config.connected;
  }
  drawShip(mode, d, bill, C);
  $('mShip').classList.add('on');
}
function fillFromMember(d, m) {
  d.member_id = m.member_id; d.dst_name = m.name || d.dst_name; d.dst_phone = digits(m.phone) || d.dst_phone;
  if (m.address) { const a = parseThaiAddr(m.address, true); ['address', 'district', 'amphure', 'province', 'zipcode'].forEach(k => { if (a[k]) d['dst_' + k] = a[k]; }); }
}
function drawShip(mode, d, bill, C) {
  const el = $('shipSheet');
  const locked = d.status === 'created';
  const dis = locked ? 'disabled' : '';
  const f = (k, label, extra) => `<div><label>${label}</label><input id="sh_${k}" value="${esc(d['dst_' + k] || '')}" ${dis} ${extra || ''}></div>`;
  const auto = d._auto || { g: 0, miss: [] };
  el.innerHTML = `<h3>🚚 จัดส่งพัสดุ${bill ? ' · ' + esc(bill.bill_id) : ''}</h3>
    ${locked ? `<div class="shipok">✅ สร้างพัสดุใน iShip แล้ว<br>เลขพัสดุ <b style="font-size:18px;letter-spacing:.5px">${esc(d.tracking)}</b><br><small>${esc(COURIER_NAME[d.courier_code] || d.courier_code)} · ส่งโดย ${esc(d.sent_by || '')} ${esc(String(d.sent_at || '').slice(0, 16))}</small></div>
      <div class="row" style="margin:8px 0"><button class="btn" id="shLabel">🖨️ ใบปะหน้า iShip</button><button class="btn line" id="shTrack">📍 สถานะพัสดุ</button></div><div id="shTrackBox"></div>` : ''}
    ${d.error && !locked ? `<div class="hint" style="color:var(--bad)">ส่งไม่สำเร็จครั้งล่าสุด: ${esc(d.error)}</div>` : ''}
    ${locked ? '' : `<div class="shpaste"><label>📋 วางข้อความที่อยู่จากลูกค้า แล้วกดแยก</label><textarea id="shPaste" rows="5" placeholder="คุณ อ๋อย&#10;081-5388537&#10;288/109 ซ.6 The Grand บางนา-วงแหวน&#10;แขวงดอกไม้ เขตประเวศ&#10;กทม. 10250"></textarea><button class="btn" id="shParse" style="margin-top:6px">✨ แยกชื่อ เบอร์ ที่อยู่ ให้อัตโนมัติ</button></div>`}
    ${locked ? '' : `<label>ผู้รับ — ค้นจากสมาชิก</label><input id="shQ" placeholder="พิมพ์ชื่อ หรือเบอร์โทร" autocomplete="off"><div id="shRes"></div>`}
    <div class="row">${f('name', 'ชื่อผู้รับ *')}${f('phone', 'เบอร์โทร *', 'type="tel" inputmode="tel"')}</div>
    ${d.member_id ? `<div class="hint">👤 สมาชิก ${esc(d.member_id)}</div>` : locked ? '' : `<button class="btn sm line" id="shMem" style="margin-top:6px">+ บันทึกผู้รับนี้เป็นสมาชิก</button>`}
    <label>ที่อยู่ (เลขที่ หมู่บ้าน ซอย ถนน) *</label><input id="sh_address" value="${esc(d.dst_address || '')}" ${dis}>
    <div class="row">${f('district', 'ตำบล/แขวง *')}${f('amphure', 'อำเภอ/เขต *')}</div>
    <div class="row">${f('province', 'จังหวัด *')}<div style="flex:.6"><label>รหัสไปรษณีย์ *</label><input id="sh_zipcode" inputmode="numeric" maxlength="5" value="${esc(d.dst_zipcode || '')}" ${dis}></div></div>
    ${C.from.length > 1 ? `<label>ส่งจาก</label><select id="shFromSel" ${dis}>${C.from.map(x => `<option value="${esc(x.id)}" ${x.id === d.from_id ? 'selected' : ''}>${esc(x.name)} · ${esc(x.amphure || '')} ${esc(x.zipcode || '')}</option>`).join('')}</select>`
      : C.from.length ? `<div class="hint" style="margin-top:8px">ส่งจาก: ${esc(C.from[0].name)} · ${esc(C.from[0].amphure)} ${esc(C.from[0].zipcode)}</div>` : `<div class="hint" style="color:var(--bad);margin-top:8px">ยังไม่ได้ตั้งที่อยู่ผู้ส่ง (หลังบ้าน → ตั้งค่า → จัดส่ง iShip)</div>`}
    <div class="row"><div><label>น้ำหนักพัสดุ (กก.) *</label><input id="shKg" type="number" inputmode="decimal" step="0.01" value="${d.weight_kg || ''}" ${dis}></div><div><label>ขนส่ง</label><input value="${esc(COURIER_NAME[d.courier_code] || d.courier_code || '')}" disabled></div></div>
    <div class="hint">คำนวณจากสินค้า ${Math.round(auto.g).toLocaleString()} ก. + กล่อง ${C.pack_g} ก.${auto.miss.length ? ` · <span style="color:var(--bad)">ยังไม่มีน้ำหนัก: ${esc(auto.miss.join(', '))}</span>` : ''}</div>
    <details style="margin-top:6px"><summary style="cursor:pointer;color:var(--pink)">ขนาดกล่อง ${d.width}×${d.length}×${d.height} ซม. · หมายเหตุถึงขนส่ง</summary>
      <div class="row"><div><label>กว้าง</label><input id="shW" type="number" inputmode="numeric" value="${d.width}" ${dis}></div><div><label>ยาว</label><input id="shL" type="number" inputmode="numeric" value="${d.length}" ${dis}></div><div><label>สูง</label><input id="shH" type="number" inputmode="numeric" value="${d.height}" ${dis}></div></div>
      <label>หมายเหตุถึงขนส่ง</label><input id="shRemark" value="${esc(d.remark || '')}" ${dis} placeholder="เช่น ระวังแตก"></details>
    ${locked ? '' : `<div id="shQuote" class="shipq2">${d.quote_price ? `ค่าส่ง iShip <b>${money(d.quote_price)}฿</b>` : ''}</div><button class="btn line" id="shQuoteBtn" style="margin-top:6px">💰 คิดค่าส่ง</button>`}
    <br>${mode === 'cart' ? `<button class="btn" id="shUse">ใช้ข้อมูลจัดส่งนี้</button>`
      : locked ? `<button class="btn danger" id="shCancel">ยกเลิกพัสดุใน iShip</button>`
      : `<div class="row"><button class="btn line" id="shSaveB">💾 บันทึก</button><button class="btn" id="shSend">📦 ส่งเข้า iShip</button></div>${d.status === 'draft' ? `<br><button class="btn sm danger" id="shDrop">ลบข้อมูลจัดส่งของบิลนี้</button>` : ''}`}
    <br><br><button class="btn g" onclick="closeM('mShip')">${mode === 'cart' ? 'ยกเลิก' : 'ปิด'}</button>`;

  const keep = () => {
    if (locked) return d;
    ['name', 'phone', 'address', 'district', 'amphure', 'province', 'zipcode'].forEach(k => d['dst_' + k] = $('sh_' + k).value.trim());
    d.dst_phone = digits(d.dst_phone); d.dst_zipcode = digits(d.dst_zipcode);
    if ($('shFromSel')) d.from_id = $('shFromSel').value;
    const kg = Math.max(0, +$('shKg').value || 0);
    if (Math.abs(kg - (+d.weight_kg || 0)) > 0.0001) d._autoWeight = false;
    d.weight_kg = kg; d.width = +$('shW').value || 20; d.length = +$('shL').value || 15; d.height = +$('shH').value || 10; d.remark = $('shRemark').value.trim();
    return d;
  };
  const payload = () => { const x = keep(); const o = {}; ['from_id', 'dst_name', 'dst_phone', 'dst_address', 'dst_district', 'dst_amphure', 'dst_province', 'dst_zipcode', 'member_id', 'weight_kg', 'width', 'length', 'height', 'courier_code', 'remark', 'quote_price'].forEach(k => o[k] = x[k] ?? ''); return o; };
  const need = () => {
    const x = keep();
    const miss = [['dst_name', 'ชื่อผู้รับ'], ['dst_phone', 'เบอร์โทร'], ['dst_address', 'ที่อยู่'], ['dst_district', 'ตำบล/แขวง'], ['dst_amphure', 'อำเภอ/เขต'], ['dst_province', 'จังหวัด'], ['dst_zipcode', 'รหัสไปรษณีย์']].filter(k => !x[k[0]]).map(k => k[1]);
    if (miss.length) throw new Error('กรอกให้ครบ: ' + miss.join(', '));
    if (!/^\d{5}$/.test(x.dst_zipcode)) throw new Error('รหัสไปรษณีย์ต้องมี 5 หลัก');
    if (!/^0\d{8,9}$/.test(x.dst_phone)) throw new Error('เบอร์โทรผู้รับไม่ถูกต้อง');
    if (!(x.weight_kg > 0)) throw new Error('ใส่น้ำหนักพัสดุ');
  };
  const act = async (id, fn) => { const b = $(id); if (!b) return; const t = b.innerHTML; b.disabled = true; b.innerHTML = '<span class="spin"></span>'; try { await fn(); } catch (e) { POS.toast(e.network ? 'ต้องมีอินเทอร์เน็ต' : e.message, true); } if (document.body.contains(b)) { b.disabled = false; b.innerHTML = t; } };
  const redraw = () => drawShip(mode, d, bill, C);
  const setBillShip = ship => { if (!bill) return; bill.ship = ship; if (typeof today !== 'undefined' && today && today.bills) { const x = today.bills.find(y => y.bill_id === bill.bill_id); if (x) x.ship = ship; } if (typeof renderBills === 'function') try { renderBills(); } catch (e) {} };

  if (!locked) {
    const res = () => {
      const q = $('shQ').value.trim(), dg = digits(q), lq = q.toLowerCase();
      const list = !q ? [] : (MEM.members || []).filter(m => (dg.length >= 3 && digits(m.phone).includes(dg)) || (lq && String(m.name).toLowerCase().includes(lq))).slice(0, 8);
      $('shRes').innerHTML = list.map(m => `<div class="memrow" data-id="${esc(m.member_id)}"><div style="flex:1;min-width:0"><b>${esc(m.name)}</b><br><small>${esc(fmtPhone(m.phone))}${m.address ? ' · ' + esc(String(m.address).slice(0, 40)) : ' · ไม่มีที่อยู่'}</small></div></div>`).join('') || (q ? '<div class="hint">ไม่พบสมาชิก — กรอกข้อมูลผู้รับด้านล่าง แล้วกดบันทึกเป็นสมาชิกได้</div>' : '');
      $('shRes').querySelectorAll('.memrow').forEach(r => r.onclick = () => {
        keep(); const m = MEM.members.find(x => x.member_id === r.dataset.id);
        fillFromMember(d, m);
        if (mode === 'cart' && !memSel) { memSel = m; memDisc = true; redeemUnits = 0; calc(); }
        redraw();
      });
    };
    $('shQ').oninput = res;
    $('shParse').onclick = () => {
      const txt = $('shPaste').value; if (!txt.trim()) return POS.toast('วางข้อความที่อยู่ก่อน', true);
      keep(); const a = parseThaiAddr(txt);
      ['name', 'phone', 'address', 'district', 'amphure', 'province', 'zipcode'].forEach(k => { if (a[k]) d['dst_' + k] = a[k]; });
      if (a.name || a.phone) d.member_id = '';
      redraw();
      const miss = [['name', 'ชื่อ'], ['phone', 'เบอร์'], ['district', 'ตำบล/แขวง'], ['amphure', 'อำเภอ/เขต'], ['province', 'จังหวัด'], ['zipcode', 'รหัสไปรษณีย์']].filter(k => !a[k[0]]).map(k => k[1]);
      POS.toast(miss.length ? 'แยกแล้ว · หาไม่เจอ: ' + miss.join(', ') + ' — กรอกเพิ่มเอง' : 'แยกครบแล้ว ✓ ตรวจอีกครั้งก่อนส่ง', !!miss.length);
    };
    if ($('shMem')) $('shMem').onclick = () => act('shMem', async () => {
      keep();
      if (!d.dst_name || !d.dst_phone) throw new Error('ใส่ชื่อและเบอร์ผู้รับก่อน');
      const r = await POS.call('saveMember', { name: d.dst_name, phone: d.dst_phone, address: addrLine(d), tags: 'ลูกค้าจัดส่ง' });
      memUpsert(r.member); d.member_id = r.member.member_id;
      if (mode === 'cart' && !memSel) { memSel = MEM.members.find(m => m.member_id === r.member.member_id); memDisc = true; redeemUnits = 0; calc(); }
      POS.toast('บันทึกเป็นสมาชิกแล้ว · ' + r.member.member_id); redraw();
    });
    $('shQuoteBtn').onclick = () => act('shQuoteBtn', async () => {
      if (!/^\d{5}$/.test(keep().dst_zipcode)) throw new Error('ใส่รหัสไปรษณีย์ผู้รับก่อน');
      if (!(d.weight_kg > 0)) throw new Error('ใส่น้ำหนักพัสดุ');
      const q = await POS.call('shipQuote', payload(), { timeout: 30000 });
      d.quote_price = q.total_price;
      $('shQuote').innerHTML = `ค่าส่ง iShip <b>${money(q.total_price)}฿</b>${q.remote_area ? ` <small>(รวมพื้นที่ห่างไกล ${money(q.remote_area)}฿)</small>` : ''}${mode === 'cart' ? ' <small>· ใส่ในช่องค่าจัดส่งให้แล้ว</small>' : ''}`;
      if (mode === 'cart') { $('ship').value = q.total_price; calc(); }
    });
  }
  if (mode === 'cart') {
    $('shUse').onclick = () => { try { need(); } catch (e) { return POS.toast(e.message, true); } shipDraft = Object.assign({}, keep()); renderShipSum(); closeM('mShip'); if (!(+$('ship').value) && d.quote_price) { $('ship').value = d.quote_price; calc(); } };
    return;
  }
  if ($('shSaveB')) $('shSaveB').onclick = () => act('shSaveB', async () => { keep(); const r = await POS.call('shipSave', Object.assign({ bill_id: bill.bill_id }, payload())); Object.assign(d, r.ship); setBillShip(r.ship); POS.toast('บันทึกข้อมูลจัดส่งแล้ว'); redraw(); });
  if ($('shSend')) $('shSend').onclick = () => act('shSend', async () => {
    need();
    if (!confirm(`ส่งพัสดุเข้า iShip?\n${d.dst_name} · ${d.dst_zipcode} · ${d.weight_kg} กก.\nหลังส่งแล้วแก้ข้อมูลไม่ได้ (ต้องยกเลิกพัสดุก่อน)`)) return;
    const r = await POS.call('shipSend', Object.assign({ bill_id: bill.bill_id }, payload()), { timeout: 45000 });
    Object.assign(d, r.ship); setBillShip(r.ship); POS.toast('สร้างพัสดุแล้ว · ' + r.ship.tracking); redraw();
  });
  if ($('shDrop')) $('shDrop').onclick = () => act('shDrop', async () => { if (!confirm('ลบข้อมูลจัดส่งของบิลนี้?')) return; await POS.call('shipCancel', { bill_id: bill.bill_id }); setBillShip(null); closeM('mShip'); });
  if ($('shCancel')) $('shCancel').onclick = () => act('shCancel', async () => {
    if (!confirm(`ยกเลิกพัสดุ ${d.tracking} ใน iShip?\nใช้ได้เฉพาะพัสดุที่ขนส่งยังไม่มารับ`)) return;
    await POS.call('shipCancel', { bill_id: bill.bill_id }, { timeout: 30000 });
    setBillShip(null); POS.toast('ยกเลิกพัสดุแล้ว'); closeM('mShip');
  });
  if ($('shLabel')) $('shLabel').onclick = () => act('shLabel', async () => {
    const r = await POS.call('shipLabel', { bill_id: bill.bill_id }, { timeout: 45000 });
    const bin = atob(r.pdf), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const blob = new Blob([u8], { type: 'application/pdf' }), name = `ใบปะหน้า-${r.tracking}.pdf`, url = URL.createObjectURL(blob);
    // ปุ่มเปิดใหม่ (มือถือ: ต้องกดเองถึงจะแชร์/เปิดไฟล์ได้)
    $('shTrackBox').innerHTML = `<div class="shipok" style="background:#f3f7ff;border-color:#cfe0ff">ใบปะหน้าพร้อมแล้ว<div class="row" style="margin-top:6px"><a class="btn sm" href="${url}" target="_blank" rel="noopener">📄 เปิดใบปะหน้า</a><button class="btn sm line" id="shShareL">📤 แชร์ / บันทึก</button></div></div>`;
    $('shShareL').onclick = async () => {
      const file = new File([blob], name, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) {} }
      else { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
    };
  });
  if ($('shTrack')) $('shTrack').onclick = () => act('shTrack', async () => {
    const r = await POS.call('shipTrack', { bill_id: bill.bill_id }, { timeout: 30000 });
    $('shTrackBox').innerHTML = `<div class="shipok" style="background:#fff;border-color:#e4e4e4;text-align:left"><b>${esc(r.status || '-')}</b>${r.delivered_at ? ` · ส่งถึง ${esc(r.delivered_at)}` : ''}${r.traces.length ? '<br>' + r.traces.map(t => `<small>${esc(t.at)} · ${esc(t.text)}</small>`).join('<br>') : ''}</div>`;
  });
}
