/**
 * MayProtein POS — Google Apps Script backend
 *
 * วิธีติดตั้ง: ดู SETUP.md ใน repo
 * วางไฟล์นี้ใน Apps Script ที่ผูกกับ Google Sheets ฐานข้อมูล (ส่วนขยาย → Apps Script)
 * แล้ว Deploy เป็น Web app (Execute as: Me, Who has access: Anyone)
 */

const SERVER_VERSION = '1.129'; // ตั้งโดย tools/release.py
const SESS_GRACE_MIN = 3; // เซิร์ฟเวอร์หมดเวลาช้ากว่าหน้าเว็บ 3 นาที → หน้าเว็บล็อกก่อนเสมอ (ไม่เด้งกลางการขาย)
const MAX_LOGIN_FAILS = 5;
const LOCK_MINUTES = 5;
const IMAGE_FOLDER = 'MayProtein POS Images';
const SLIP_FOLDER = 'MayProtein POS Slips'; // รูปสลิปเก็บแบบส่วนตัว (ไม่แชร์ลิงก์)
const PURCHASE_FOLDER = 'MayProtein POS Purchase Bills'; // รูปบิลซื้อ (ส่วนตัว)
const BUG_FOLDER = 'MayProtein POS Bug Reports'; // รูปแนบรายงานปัญหา (ส่วนตัว)
const BUG_STATUS = ['ใหม่', 'กำลังแก้', 'แก้แล้ว', 'ไม่แก้'];

const SCHEMA = {
  Products: ['product_id', 'sku', 'name', 'category', 'subcategory', 'unit', 'price', 'cost', 'has_variants', 'stock_qty', 'description', 'image_url', 'active', 'pack_of', 'pack_qty', 'sort_order', 'weight_g'],
  Variants: ['variant_id', 'product_id', 'sku', 'size', 'color', 'price', 'cost', 'stock_qty', 'image_url', 'active'],
  Issues: ['issue_id', 'created_at', 'doc_date', 'warehouse_id', 'purpose', 'campaign', 'requester', 'approver', 'total_cost', 'note', 'status', 'created_by', 'cancelled_at', 'cancelled_by', 'cancel_reason', 'items_json'],
  Purchases: ['gr_id', 'created_at', 'doc_date', 'warehouse_id', 'supplier', 'bill_no', 'bill_date', 'subtotal', 'discount', 'vat', 'total', 'note', 'bill_file', 'status', 'created_by', 'cancelled_at', 'cancelled_by', 'cancel_reason', 'items_json'],
  Lots: ['lot_id', 'item_id', 'lot_no', 'exp_date', 'note', 'status', 'created_at', 'created_by', 'source'],
  Shops: ['shop_id', 'label', 'active', 'sort', 'data_json', 'created_at'],
  Warehouses: ['warehouse_id', 'name', 'type', 'note', 'active', 'sort', 'created_at', 'shop_id', 'pos_sell'],
  Stock: ['warehouse_id', 'item_id', 'qty', 'updated_at'],
  Transfers: ['transfer_id', 'created_at', 'doc_date', 'from_wh', 'to_wh', 'status', 'note', 'created_by', 'received_at', 'received_by', 'receive_note', 'cancelled_at', 'cancelled_by', 'cancel_reason', 'items_json'],
  Adjusts: ['adj_id', 'created_at', 'warehouse_id', 'reason', 'note', 'status', 'created_by', 'lines', 'qty_in', 'qty_out', 'value_diff', 'lot_changes', 'cancelled_at', 'cancelled_by', 'cancel_reason', 'items_json'],
  StockCounts: ['count_id', 'datetime', 'note', 'staff', 'checked', 'matched', 'short_items', 'short_qty', 'over_items', 'over_qty', 'not_counted', 'items_json', 'warehouse_id'],
  BugReports: ['report_id', 'created_at', 'user_id', 'username', 'display_name', 'title', 'detail', 'images', 'app_version', 'device', 'status', 'resolution', 'updated_at', 'updated_by'],
  Packages: ['package_id', 'name', 'price', 'description', 'image_url', 'active', 'total_qty', 'lock_fixed', 'sort_order'],
  PackageSlots: ['package_id', 'slot', 'qty', 'allowed_items', 'lines', 'kind'],
  StockIn: ['stockin_id', 'datetime', 'event_name', 'item_id', 'qty', 'note', 'staff', 'warehouse_id', 'ref'],
  Sales: ['bill_id', 'datetime', 'event_name', 'subtotal', 'discount_type', 'discount_value', 'discount_amount', 'total', 'payment_method', 'note', 'staff', 'client_id', 'slip_url', 'status', 'cancelled_at', 'cancelled_by', 'cancel_reason', 'warehouse_id', 'shop_id', 'customer_name', 'customer_address', 'customer_tax_id', 'customer_branch', 'member_id', 'member_name', 'member_discount_pct', 'member_discount_amount', 'points_redeemed', 'points_discount', 'points_earned', 'channel', 'ext_order_no', 'shipping_fee', 'pay_ref', 'card_ref', 'aff_id', 'aff_code', 'aff_name', 'aff_discount_pct', 'aff_discount_amount', 'aff_commission_pct', 'aff_commission', 'aff_payout_id'],
  LineLinkReqs: ['req_id', 'created_at', 'line_uid', 'line_name', 'phone', 'member_id', 'status', 'resolved_at', 'resolved_by'],
  Affiliates: ['aff_id', 'code', 'name', 'phone', 'payout_info', 'commission_pct', 'discount_pct', 'active', 'note', 'created_at', 'created_by', 'updated_at'],
  AffPayouts: ['payout_id', 'created_at', 'aff_id', 'aff_name', 'bills', 'sales', 'amount', 'date_from', 'date_to', 'note', 'paid_by'],
  ChannelMap: ['channel', 'ext_key', 'ext_name', 'item_id', 'qty_mult', 'updated_at'],
  ChannelOrders: ['channel', 'order_no', 'status', 'bill_id', 'order_date', 'total', 'note', 'items_json', 'updated_at'],
  Members: ['member_id', 'created_at', 'name', 'phone', 'birthday', 'line_id', 'address', 'tax_id', 'branch', 'tags', 'note', 'points', 'total_spent', 'visits', 'last_visit', 'tier', 'active', 'created_by', 'updated_at', 'line_uid', 'line_name', 'line_linked_at', 'addr_line', 'addr_sub', 'addr_dist', 'addr_prov', 'addr_zip'],
  WhCodes: ['code_id', 'code', 'created_at', 'expires_ms', 'issued_by', 'status', 'used_at', 'used_by', 'from_wh', 'to_wh'],
  PointsLog: ['pt_id', 'datetime', 'member_id', 'bill_id', 'type', 'points', 'balance', 'note', 'staff'],
  SaleItems: ['bill_id', 'line_no', 'item_id', 'item_name', 'qty', 'unit_price', 'line_total', 'package_id', 'package_set_no', 'slot'],
  Shipments: ['ship_id', 'bill_id', 'created_at', 'updated_at', 'status', 'from_id', 'dst_name', 'dst_phone', 'dst_address', 'dst_district', 'dst_amphure', 'dst_province', 'dst_zipcode', 'member_id', 'weight_kg', 'width', 'length', 'height', 'courier_code', 'quote_price', 'tracking', 'ref', 'iship_id', 'remark', 'error', 'created_by', 'sent_by', 'sent_at', 'cancel_reason', 'cancelled_by', 'cancelled_at'],
  Backups: ['backup_id', 'created_at', 'kind', 'file_id', 'name', 'by', 'note', 'status'],
  Settings: ['key', 'value'],
  Users: ['user_id', 'username', 'display_name', 'pin_hash', 'salt', 'role', 'status', 'created_at',
    'email', 'title_th', 'title_en', 'first_th', 'last_th', 'first_en', 'last_en', 'phone', 'license_no', 'birth_date', 'gender', 'national_id', 'profile_updated_at'],
  Sessions: ['token', 'user_id', 'expires_at'],
  Logs: ['datetime', 'user', 'action', 'target_type', 'target_id', 'target_name', 'details'],
  Requisitions: ['req_id', 'created_at', 'doc_date', 'department', 'activity', 'requester', 'items_json', 'note', 'created_by', 'warehouse_id']
};

const DEFAULT_SETTINGS = {
  shop_name: 'MayProtein',
  current_event: '',
  promptpay_qr_image_url: '',
  logo_url: '',
  categories: 'อาหารเสริม,เสื้อผ้า,อุปกรณ์',
  subcategories: 'โปรตีน,พรีเวิร์กเอาต์,More',
  units: 'ซอง,ชิ้น',
  department: 'Protein',
  aff_on: 'on',
  aff_commission_pct: '10',
  aff_discount_pct: '5',
  receipt_name: '',
  receipt_address: '',
  receipt_phone: '',
  receipt_tax_id: '',
  receipt_footer: 'ขอบคุณที่อุดหนุนค่ะ',
  receipt_logo: 'on',
  receipt_qr: 'none',
  receipt_qr_url: '',
  receipt_qr_label: '',
  // ระบบสมาชิก: ทุก crm_point_baht บาท (ยอดสุทธิ) = 1 แต้ม · crm_redeem_points แต้ม แลกส่วนลด crm_redeem_baht บาท · ระดับตามยอดซื้อสะสม
  // หน้าสมาชิกบน LINE (LIFF): LIFF ID + Channel ID ของ LINE Login channel (ไม่ใช่รหัสลับ)
  liff_id: '',
  line_login_channel_id: '',
  crm_point_baht: '100',
  crm_redeem_points: '10',
  crm_redeem_baht: '50',
  crm_tiers: '[{"name":"Member","min":0,"discount":0},{"name":"Silver","min":5000,"discount":5},{"name":"Gold","min":15000,"discount":10}]',
  // ล็อกหน้าจออัตโนมัติ (ดู sessionPolicy_) · idle = นาทีที่ไม่ได้ใช้งาน · max = ชั่วโมงสูงสุดต่อการเข้าสู่ระบบ 1 ครั้ง
  sess_lock_on: '0', // 1 = เปิดล็อกหน้าจอ/หมดเวลา · 0 = ปิด (session 30 วันแบบเดิม) — ปิดไว้ตั้งแต่ v1.119
  sess_idle_pos: '60',
  sess_idle_admin: '30',
  sess_idle_master: '15',
  sess_max_seller: '12',
  sess_max_admin: '8',
  sess_max_master: '4'
};

/* ---------------- HTTP ---------------- */

function doGet() {
  return json_({ ok: true, app: 'MayProtein POS API', version: SERVER_VERSION });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'bad_request' });
  }
  try {
    SESS_ = null;
    const res = route_(req);
    const out = Object.assign({ ok: true }, res || {});
    if (SESS_ && !out.session) out.session = SESS_; // เวลาล็อกหน้าจอ/หมดอายุล่าสุด แนบไปทุกคำตอบ
    return json_(out);
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

const PUBLIC_ACTIONS = { register: register_, login: login_, mbConfig: mbConfig_, mbMe: mbMe_, mbRegister: mbRegister_, mbUnlink: mbUnlink_, mbRequestLink: mbRequestLink_, mbCancelLink: mbCancelLink_ };
const USER_ACTIONS = { me: me_, ping: ping_, logout: logout_, getCatalog: getCatalog_, createSale: createSale_, getImage: getImage_, todaySales: todaySales_, cancelBill: cancelBill_, shipQuote: shipQuote_, shipGet: shipGet_, shipSave: shipSave_, shipSend: shipSend_, shipLabel: shipLabel_, shipCancel: shipCancel_, shipTrack: shipTrack_, omiseQr: omiseQr_, omiseStatus: omiseStatus_, submitBug: submitBug_, getMyProfile: getMyProfile_, saveMyProfile: saveMyProfile_, changeMyPin: changeMyPin_, unpackBox: unpackBox_, verifyWhCode: verifyWhCode_, logWhChange: logWhChange_, setBillCustomer: setBillCustomer_, getBillSlip: getBillSlip_, membersLite: membersLite_, affLite: affLite_, saveMember: saveMember_, setMemberPhone: setMemberPhone_, listMembers: listMembers_, getMember: getMember_, peekLineCode: peekLineCode_, linkMemberLine: linkMemberLine_ };
const ADMIN_ACTIONS = {
  shipList: shipList_, saveCategories: saveCategories_, affList: affList_, affSave: affSave_, affReport: affReport_, affPay: affPay_, affCancelPayout: affCancelPayout_,
  stockSummary: stockSummary_,
  saveOrder: saveOrder_,
  getAdminData: getAdminData_, updateUser: updateUser_, forceLogout: forceLogout_,
  saveProduct: saveProduct_, saveVariant: saveVariant_, savePackage: savePackage_,
  deleteProduct: deleteProduct_, deleteVariant: deleteVariant_, deletePackage: deletePackage_,
  uploadImage: uploadImage_, stockCount: stockCount_,
  createRequisition: createRequisition_, listRequisitions: listRequisitions_, getSlip: getSlip_,
  setProductsActive: setProductsActive_, setPackagesActive: setPackagesActive_, updateProducts: updateProducts_, listStockCounts: listStockCounts_,
  saveLot: saveLot_, unlinkMemberLine: unlinkMemberLine_, listLinkRequests: listLinkRequests_, resolveLinkRequest: resolveLinkRequest_, adjustPoints: adjustPoints_, createIssue: createIssue_, listIssues: listIssues_, docHistory: docHistory_, cancelIssue: cancelIssue_, createPurchase: createPurchase_, listPurchases: listPurchases_, cancelPurchase: cancelPurchase_, getPurchaseBill: getPurchaseBill_, saveWarehouse: saveWarehouse_, reorderWarehouses: reorderWarehouses_, createTransfer: createTransfer_, receiveTransfer: receiveTransfer_, cancelTransfer: cancelTransfer_, listTransfers: listTransfers_
};
// เฉพาะ master (สิทธิ์สูงสุด): ตั้งค่าระบบ + ปรับสต็อกรายการเดียว
const MASTER_ACTIONS = { createAdjust: createAdjust_, cancelAdjust: cancelAdjust_, listAdjusts: listAdjusts_, getLogs: getLogs_, lineConfig: lineConfig_, lineSaveConfig: lineSaveConfig_, lineTest: lineTest_, lineSync: lineSync_, lineProducts: lineProducts_, saveChannelMap: saveChannelMap_, currentWhCode: currentWhCode_, newWhCode: newWhCode_, saveShop: saveShop_, saveSettings: saveSettings_, addStock: addStock_, backupStatus: backupStatus_, shipConfig: shipConfig_, shipSaveConfig: shipSaveConfig_, shipCouriers: shipCouriers_, omiseConfig: omiseConfig_, omiseSaveConfig: omiseSaveConfig_, backupNow: backupNow_, backupSaveConfig: backupSaveConfig_, backupInstallCron: backupInstallCron_, listBugs: listBugs_, updateBug: updateBug_, getBugImage: getBugImage_ };

/** สิทธิ์: master > admin > seller */
function isAdmin_(u) { return !!u && (u.role === 'admin' || u.role === 'master'); }
function isMaster_(u) { return !!u && u.role === 'master'; }
const ROLE_LABEL = { master: 'มาสเตอร์', admin: 'แอดมิน', seller: 'พนักงานขาย' };

/** ระบบเดิมยังไม่มี master → ตั้งแอดมินคนแรก (แถวบนสุดในชีต Users) เป็น master อัตโนมัติ ครั้งเดียว */
function ensureMaster_() {
  const cache = CacheService.getScriptCache();
  if (cache.get('master_ok_v1')) return;
  withLock_(function () {
    const users = readTable_('Users');
    if (!users.some(function (u) { return u.role === 'master'; })) {
      const first = users.filter(function (u) { return u.role === 'admin' && u.status === 'active'; })[0];
      if (first) {
        updateRow_('Users', first._row, { role: 'master' });
        cache.remove('usr_' + first.user_id);
        log_(first, 'แก้ไข', 'พนักงาน', first.user_id, first.display_name, 'สิทธิ์: มาสเตอร์ (ตั้งอัตโนมัติ — แอดมินคนแรก)');
      }
    }
    cache.put('master_ok_v1', '1', 21600);
  });
}

function route_(req) {
  ensureSetup_();
  const action = req.action;
  const p = req.payload || {};
  CTX_ = req.ctx === 'admin' ? 'admin' : 'pos';
  if (PUBLIC_ACTIONS[action]) return PUBLIC_ACTIONS[action](p);
  ensureMaster_();
  migrateBillIds_();
  ensureWarehouses_();
  ensureShops_();
  const user = auth_(req.token);
  if (USER_ACTIONS[action]) return USER_ACTIONS[action](p, user, req.token);
  if (ADMIN_ACTIONS[action]) {
    if (!isAdmin_(user)) throw new Error('forbidden');
    return ADMIN_ACTIONS[action](p, user);
  }
  if (MASTER_ACTIONS[action]) {
    if (!isMaster_(user)) throw new Error('เฉพาะมาสเตอร์เท่านั้น');
    return MASTER_ACTIONS[action](p, user);
  }
  throw new Error('unknown_action');
}

/* ---------------- Sheet helpers ---------------- */

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }
function tz_() { return ss_().getSpreadsheetTimeZone() || 'Asia/Bangkok'; }
function sh_(name) { return ss_().getSheetByName(name); }
function now_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm:ss'); }
function today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }
function key_(h) { return String(h).trim().split(/[\s(]/)[0]; }
function bool_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }
function num_(v) { const n = Number(v); return isFinite(n) ? n : 0; }
function str_(v) { return v === null || v === undefined ? '' : String(v).trim(); }
function pad_(n, w) { return String(n).padStart(w, '0'); }

function norm_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd HH:mm:ss');
  return v;
}

function ensureSetup_() {
  const cache = CacheService.getScriptCache();
  if (cache.get('setup_ok_n25')) return;
  const book = ss_();
  Object.keys(SCHEMA).forEach(function (name) {
    let s = book.getSheetByName(name);
    if (!s) {
      s = book.insertSheet(name);
      s.getRange(1, 1, 1, SCHEMA[name].length).setValues([SCHEMA[name]]);
      s.setFrozenRows(1);
    } else {
      const lastCol = Math.max(s.getLastColumn(), 1);
      const have = s.getRange(1, 1, 1, lastCol).getValues()[0].map(key_).filter(String);
      const missing = SCHEMA[name].filter(function (h) { return have.indexOf(h) < 0; });
      if (missing.length) s.getRange(1, have.length + 1, 1, missing.length).setValues([missing]);
    }
  });
  ['Users', 'Sessions'].forEach(function (n) {
    const s = sh_(n);
    s.getRange(1, 1, s.getMaxRows(), s.getMaxColumns()).setNumberFormat('@');
  });
  // คอลัมน์ค่าเป็นข้อความ (เบอร์โทร / เลขภาษี ไม่ให้เลข 0 หน้าหาย)
  const st = sh_('Settings');
  st.getRange(1, 2, st.getMaxRows(), 1).setNumberFormat('@');
  // คอลัมน์เบอร์โทร / เลขภาษี / เลขบัตร ทุกชีต = ข้อความ (กันเลข 0 หน้าหายตอนบันทึกใหม่)
  Object.keys(SCHEMA).forEach(function (n) {
    if (!SCHEMA[n].some(function (h) { return /phone|tax_id|national_id/.test(h); })) return;
    const s = sh_(n), hdr = s.getRange(1, 1, 1, Math.max(s.getLastColumn(), 1)).getValues()[0].map(key_);
    hdr.forEach(function (h, i) { if (/phone|tax_id|national_id/.test(h)) s.getRange(1, i + 1, s.getMaxRows(), 1).setNumberFormat('@'); });
  });
  // ล็อกไว้ กันหลายเครื่องเพิ่มค่าเริ่มต้นซ้ำพร้อมกัน
  withLock_(function () {
    if (cache.get('setup_ok_n25')) return;
    const have = {};
    readTable_('Settings').forEach(function (r) { if (r.key) have[r.key] = true; });
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
      if (!have[k]) appendRow_('Settings', { key: k, value: DEFAULT_SETTINGS[k] });
    });
    cache.put('setup_ok_n25', '1', 21600);
  });
}

function headers_(name) {
  const s = sh_(name);
  return s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(key_);
}

function readTable_(name) {
  const s = sh_(name);
  const values = s.getDataRange().getValues();
  if (values.length < 2) return [];
  const hs = values[0].map(key_);
  return values.slice(1).map(function (r, i) {
    const o = { _row: i + 2 };
    hs.forEach(function (h, j) { if (h) o[h] = norm_(r[j]); });
    return o;
  }).filter(function (o) {
    return hs.some(function (h) { return h && o[h] !== ''; });
  });
}

/** ข้อความที่เป็นตัวเลขขึ้นต้นด้วย 0 (เบอร์โทร) หรือตัวเลขยาว (เลขภาษี/เลขบัญชี) → ใส่ ' นำหน้า ให้ชีตเก็บเป็นข้อความ ไม่ตัด 0 / ไม่เป็นเลขยกกำลัง */
function keepText_(v) {
  if (typeof v !== 'string') return v;
  return /^0\d+$/.test(v) || /^\d{12,}$/.test(v) || /^\+\d+$/.test(v) ? "'" + v : v;
}
function rowFrom_(hs, obj, base) {
  return hs.map(function (h, j) {
    if (h && Object.prototype.hasOwnProperty.call(obj, h)) return keepText_(obj[h]);
    return base ? keepText_(base[j]) : '';
  });
}

function appendRow_(name, obj) {
  sh_(name).appendRow(rowFrom_(headers_(name), obj));
}

function appendRows_(name, objs) {
  if (!objs.length) return;
  const s = sh_(name);
  const hs = headers_(name);
  const rows = objs.map(function (o) { return rowFrom_(hs, o); });
  s.getRange(s.getLastRow() + 1, 1, rows.length, hs.length).setValues(rows);
}

function updateRow_(name, row, obj) {
  const s = sh_(name);
  const hs = headers_(name);
  const range = s.getRange(row, 1, 1, hs.length);
  const base = range.getValues()[0];
  range.setValues([rowFrom_(hs, obj, base)]);
}

function nextId_(rows, field, prefix, width) {
  let max = 0;
  rows.forEach(function (r) {
    const m = String(r[field] || '').match(new RegExp('^' + prefix + '(\\d+)$'));
    if (m) max = Math.max(max, Number(m[1]));
  });
  return prefix + pad_(max + 1, width);
}

function withLock_(fn, onError) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(20000); }
  catch (e) { if (onError) onError(e); throw new Error('busy'); } // คิวยาว (เครื่องอื่นกำลังบันทึก) → หน้าขายเก็บบิลไว้ส่งใหม่อัตโนมัติ
  try { return fn(); }
  catch (e) { if (onError) onError(e); throw e; }
  finally { lock.releaseLock(); }
}

function settingsMap_() {
  const o = {};
  // ถ้ามีคีย์ซ้ำ ใช้แถวแรกที่มีค่า (แถวว่างที่ซ้ำไม่ทับค่าที่กรอกไว้)
  readTable_('Settings').forEach(function (r) { if (r.key && (!(r.key in o) || (o[r.key] === '' && str_(r.value) !== ''))) o[r.key] = str_(r.value); });
  return o;
}

/* ---------------- Activity log ---------------- */

const LABELS = {
  name: 'ชื่อ', sku: 'SKU', category: 'หมวดหมู่', subcategory: 'หมวดย่อย', unit: 'หน่วย', price: 'ราคา', cost: 'ต้นทุน', lot_no: 'เลข lot', exp_date: 'วันหมดอายุ', status: 'สถานะ',
  description: 'คำอธิบาย', total_qty: 'จำนวนชิ้นทั้งหมด', lock_fixed: 'ล็อกสินค้าติดแพ็กเกจ', size: 'ไซซ์', color: 'สี', shop_name: 'ชื่อร้าน', current_event: 'ชื่องาน',
  categories: 'หมวดหมู่', subcategories: 'หมวดย่อย', units: 'หน่วย', promptpay_qr_image_url: 'รูป QR', logo_url: 'โลโก้', department: 'แผนก',
  receipt_name: 'ชื่อบนใบเสร็จ', receipt_address: 'ที่อยู่', receipt_phone: 'เบอร์โทร', receipt_tax_id: 'เลขประจำตัวผู้เสียภาษี',
  receipt_footer: 'ข้อความท้ายใบเสร็จ', receipt_logo: 'โลโก้บนใบเสร็จ', receipt_qr: 'QR ท้ายใบเสร็จ', receipt_qr_url: 'รูป QR ท้ายใบเสร็จ', receipt_qr_label: 'คำอธิบาย QR',
  sess_idle_pos: 'ล็อกหน้าขาย (นาที)', sess_idle_admin: 'ล็อกหลังบ้าน-แอดมิน (นาที)', sess_idle_master: 'ล็อกหลังบ้าน-มาสเตอร์ (นาที)',
  sess_max_seller: 'เข้าสู่ระบบสูงสุด-พนักงานขาย (ชม.)', sess_max_admin: 'เข้าสู่ระบบสูงสุด-แอดมิน (ชม.)', sess_max_master: 'เข้าสู่ระบบสูงสุด-มาสเตอร์ (ชม.)'
};

/** สรุปว่าค่าไหนเปลี่ยนจากอะไรเป็นอะไร (oldRow = null แปลว่าสร้างใหม่) */
function diff_(oldRow, obj) {
  const skip = ['product_id', 'variant_id', 'package_id', 'has_variants', 'stock_qty'];
  const out = [];
  Object.keys(obj).forEach(function (k) {
    if (skip.indexOf(k) >= 0) return;
    let a = oldRow ? oldRow[k] : '';
    const b = obj[k];
    if (typeof b === 'boolean') a = oldRow ? bool_(a) : null;
    if (oldRow && String(a === undefined ? '' : a) === String(b)) return;
    if (k === 'image_url' || k === 'promptpay_qr_image_url' || k === 'logo_url') {
      if (!oldRow && !b) return;
      out.push((LABELS[k] || 'รูป') + ': ' + (b ? (a ? 'เปลี่ยนรูป' : 'เพิ่มรูป') : 'ลบรูป'));
      return;
    }
    if (k === 'active') { if (oldRow || !b) out.push(b ? 'เปิดขาย' : 'ปิดขาย'); return; }
    if (!oldRow && (b === '' || b === null)) return;
    out.push((LABELS[k] || k) + ': ' + (oldRow ? (a === '' ? '-' : a) + ' → ' : '') + (b === '' || b === null ? '-' : b));
  });
  return out.join(' · ');
}

function log_(user, action, type, id, name, details) {
  try {
    appendRow_('Logs', {
      datetime: now_(), user: user ? str_(user.display_name) + ' (@' + str_(user.username) + ')' : '',
      action: action, target_type: type, target_id: id || '', target_name: name || '', details: details || ''
    });
  } catch (e) { /* log ไม่ได้ก็ไม่ให้งานหลักล้ม */ }
}

function getLogs_(p) {
  const limit = Math.min(2000, Math.max(1, num_(p.limit) || 500));
  const rows = readTable_('Logs');
  return {
    logs: rows.slice(-limit).reverse().map(function (r) {
      return { datetime: str_(r.datetime), user: str_(r.user), action: str_(r.action), target_type: str_(r.target_type), target_id: str_(r.target_id), target_name: str_(r.target_name), details: str_(r.details) };
    }),
    total: rows.length
  };
}

/* ---------------- Auth ---------------- */

function hash_(pin, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function publicUser_(u) {
  return { user_id: u.user_id, username: u.username, display_name: u.display_name, role: u.role, status: u.status };
}

function register_(p) {
  const username = str_(p.username).toLowerCase();
  const display = str_(p.display_name);
  const pin = str_(p.pin);
  if (!/^[a-z0-9._-]{3,20}$/.test(username)) throw new Error('ชื่อผู้ใช้ต้องเป็นภาษาอังกฤษ ตัวเลข หรือ . _ - ยาว 3–20 ตัว');
  if (!display) throw new Error('กรุณาใส่ชื่อที่แสดง');
  if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN ต้องเป็นตัวเลข 4–6 หลัก');
  return withLock_(function () {
    const users = readTable_('Users');
    if (users.some(function (u) { return str_(u.username).toLowerCase() === username; })) throw new Error('ชื่อผู้ใช้นี้ถูกใช้แล้ว');
    const first = users.length === 0;
    const salt = Utilities.getUuid();
    const user = {
      user_id: nextId_(users, 'user_id', 'U', 3), username: username, display_name: display,
      pin_hash: hash_(pin, salt), salt: salt,
      role: first ? 'master' : 'seller', status: first ? 'active' : 'pending', created_at: now_()
    };
    appendRow_('Users', user);
    log_(user, 'สมัคร', 'พนักงาน', user.user_id, display, first ? 'เป็นมาสเตอร์ (ผู้ใช้คนแรก)' : 'รออนุมัติ');
    return { user: publicUser_(user) };
  });
}

function login_(p) {
  const username = str_(p.username).toLowerCase();
  const pin = str_(p.pin);
  const cache = CacheService.getScriptCache();
  const failKey = 'fail_' + username;
  const fails = num_(cache.get(failKey));
  if (fails >= MAX_LOGIN_FAILS) throw new Error('ใส่ PIN ผิดหลายครั้ง กรุณารอ ' + LOCK_MINUTES + ' นาที');
  const u = readTable_('Users').filter(function (x) { return str_(x.username).toLowerCase() === username; })[0];
  if (!u || hash_(pin, str_(u.salt)) !== str_(u.pin_hash)) {
    cache.put(failKey, String(fails + 1), LOCK_MINUTES * 60);
    throw new Error('ชื่อผู้ใช้หรือ PIN ไม่ถูกต้อง');
  }
  cache.remove(failKey);
  if (u.status === 'pending') throw new Error('บัญชีนี้รอแอดมินอนุมัติ');
  if (u.status !== 'active') throw new Error('บัญชีนี้ถูกปิดใช้งาน');
  const token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  const pol = sessionPolicy_(u.role, CTX_);
  const expires = Date.now() + pol.max_min * 60000;
  withLock_(function () {
    pruneSessions_();
    appendRow_('Sessions', { token: token, user_id: u.user_id, expires_at: String(expires) });
  });
  cache.put('tk2_' + token, JSON.stringify({ u: u.user_id, exp: expires }), 3600);
  touchSession_(token, pol);
  // ปลดล็อกหน้าจอ = เข้าสู่ระบบด้วย PIN อีกครั้ง (ไม่บันทึกซ้ำทุกครั้งให้ประวัติรก — แยกคำว่า ปลดล็อก)
  log_(u, p.unlock ? 'ปลดล็อก' : 'เข้าสู่ระบบ', 'พนักงาน', u.user_id, u.display_name, p.unlock ? 'ปลดล็อกหน้าจอ (' + (p.unlock === 'expired' ? 'ครบเวลา' : 'ไม่ได้ใช้งาน') + ')' : '');
  return { token: token, user: publicUser_(u), session: sessionOut_(pol, expires) };
}

/* ---------- เวลาเข้าสู่ระบบ / ล็อกหน้าจออัตโนมัติ ----------
 * idle  = ไม่ได้ใช้งานกี่นาทีแล้วล็อก (ตามหน้า: หน้าขาย / หลังบ้าน และสิทธิ์) — นับที่เซิร์ฟเวอร์ด้วย CacheService seen_<token>
 * max   = เข้าสู่ระบบ 1 ครั้งใช้ได้นานสุดกี่ชั่วโมง (ตามสิทธิ์) — expires_at ในชีต Sessions
 * หมดเวลา → error session_idle / session_expired → หน้าเว็บขึ้นหน้าล็อก ใส่ PIN แล้วทำต่อได้ (ตะกร้าไม่หาย)
 * ปิดบัญชี / บังคับออก → error unauthorized → ออกจากระบบทันที */
let CTX_ = 'pos';
let SESS_ = null;
function sessionPolicy_(role, ctx) {
  const cache = CacheService.getScriptCache();
  let s = null;
  const c = cache.get('sess_pol');
  if (c) s = JSON.parse(c);
  else {
    const m = settingsMap_();
    s = {};
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) { if (/^sess_/.test(k)) s[k] = num_(m[k]) || num_(DEFAULT_SETTINGS[k]); });
    cache.put('sess_pol', JSON.stringify(s), 600);
  }
  if (!s.sess_lock_on) return { ctx: ctx, on: false, idle_min: 0, max_min: 30 * 1440 }; // ปิดระบบล็อก: ไม่นับเวลาไม่ได้ใช้งาน · อยู่ได้ 30 วัน
  const idle = ctx === 'admin' ? (role === 'master' ? s.sess_idle_master : s.sess_idle_admin) : s.sess_idle_pos;
  const maxH = role === 'master' ? s.sess_max_master : role === 'admin' ? s.sess_max_admin : s.sess_max_seller;
  return { ctx: ctx, on: true, idle_min: Math.min(Math.max(idle, 1), 340), max_min: Math.round(Math.min(Math.max(maxH, 1), 720) * 60) };
}
function sessionOut_(pol, expires) { return { ctx: pol.ctx, idle_min: pol.idle_min, expires_at: expires }; }
function touchSession_(token, pol) {
  if (!pol.on) return;
  CacheService.getScriptCache().put('seen_' + token, '1', (pol.idle_min + SESS_GRACE_MIN) * 60);
}
function forgetToken_(token) { CacheService.getScriptCache().removeAll(['tk2_' + token, 'seen_' + token]); }
/** ลบแถว Sessions ที่หมดอายุ (ทุก ~6 ชม. ตอนมีคนเข้าสู่ระบบ) · เรียกใน withLock_ */
function pruneSessions_() {
  const cache = CacheService.getScriptCache();
  if (cache.get('sess_pruned')) return;
  const s = sh_('Sessions'), last = s.getLastRow();
  if (last > 1) {
    const hs = headers_('Sessions'), ie = hs.indexOf('expires_at');
    const vals = s.getRange(2, 1, last - 1, hs.length).getValues();
    const keep = vals.filter(function (r) { return r[0] !== '' && num_(r[ie]) >= Date.now(); });
    if (keep.length < vals.length) {
      s.getRange(2, 1, last - 1, hs.length).clearContent();
      if (keep.length) s.getRange(2, 1, keep.length, hs.length).setValues(keep);
    }
  }
  cache.put('sess_pruned', '1', 21600);
}

function auth_(token) {
  if (!token) throw new Error('unauthorized');
  const cache = CacheService.getScriptCache();
  let userId = null, exp = 0, legacy = false;
  const tc = cache.get('tk2_' + token);
  if (tc) { const t = JSON.parse(tc); userId = t.u; exp = t.exp; }
  else {
    const s = readTable_('Sessions').filter(function (r) { return r.token === token; })[0];
    if (!s) throw new Error('unauthorized');
    userId = s.user_id; exp = num_(s.expires_at);
    // session เดิมก่อนมีระบบล็อก (อายุ 30 วัน) → ตัดเหลือตามสิทธิ์นับจากตอนนี้ และไม่ล็อกทันทีหลังอัปเดต
    const lu = readTable_('Users').filter(function (x) { return x.user_id === userId; })[0];
    const lpol = sessionPolicy_(lu ? lu.role : 'seller', CTX_);
    // ปิดระบบล็อก: session ที่ยังไม่หมดอายุแต่ถูกตัดสั้นไว้ (ตอนเปิดล็อก) → ต่อเป็น 30 วันเหมือนเดิม
    if (!lpol.on && exp >= Date.now() && exp - Date.now() < 29 * 86400000) {
      exp = Date.now() + lpol.max_min * 60000;
      withLock_(function () {
        const s2 = readTable_('Sessions').filter(function (r) { return r.token === token; })[0];
        if (s2) updateRow_('Sessions', s2._row, { expires_at: String(exp) });
      });
    }
    if (lpol.on && exp - Date.now() > 24 * 86400000) {
      legacy = true;
      exp = Date.now() + lpol.max_min * 60000;
      withLock_(function () { // อ่านแถวใหม่ในล็อก กันแถวเลื่อนจาก pruneSessions_/ออกจากระบบพร้อมกัน
        const s2 = readTable_('Sessions').filter(function (r) { return r.token === token; })[0];
        if (s2) updateRow_('Sessions', s2._row, { expires_at: String(exp) });
      });
    }
    if (exp >= Date.now()) cache.put('tk2_' + token, JSON.stringify({ u: userId, exp: exp }), 3600);
  }
  if (exp < Date.now()) { forgetToken_(token); throw new Error('session_expired'); }
  if (!legacy && !cache.get('seen_' + token) && sessionPolicy_('seller', CTX_).on) throw new Error('session_idle');
  let u = null;
  const cached = cache.get('usr_' + userId);
  if (cached) u = JSON.parse(cached);
  else {
    u = readTable_('Users').filter(function (x) { return x.user_id === userId; })[0];
    if (u) cache.put('usr_' + userId, JSON.stringify(u), 600);
  }
  if (!u || u.status !== 'active') throw new Error('unauthorized');
  const pol = sessionPolicy_(u.role, CTX_);
  touchSession_(token, pol);
  SESS_ = sessionOut_(pol, exp);
  return u;
}

/** ping: หน้าเว็บเรียกเมื่อผู้ใช้ยังใช้งานอยู่แต่ไม่ได้คุยกับเซิร์ฟเวอร์ ~2 นาที (นับเวลาไม่ได้ใช้งานใหม่) */
function ping_() { return {}; }

/** บังคับออกจากระบบทุกเครื่อง (เช่น พนักงานลาออก / โทรศัพท์หาย) — แอดมินทำกับมาสเตอร์ไม่ได้ */
function forceLogout_(p, admin) {
  const u = readTable_('Users').filter(function (x) { return x.user_id === str_(p.user_id); })[0];
  if (!u) throw new Error('ไม่พบผู้ใช้');
  if (u.role === 'master' && !isMaster_(admin)) throw new Error('บังคับออกบัญชีมาสเตอร์ได้เฉพาะมาสเตอร์');
  if (u.user_id === admin.user_id) throw new Error('ใช้ปุ่มออกจากระบบของตัวเองแทน');
  const n = withLock_(function () { return revokeSessions_(u.user_id); });
  log_(admin, 'แก้ไข', 'พนักงาน', u.user_id, u.display_name, 'บังคับออกจากระบบทุกเครื่อง (' + n + ' เครื่อง)');
  return { revoked: n };
}

/** เซิร์ฟเวอร์ทดสอบ: Loader.gs ของสำเนาชีตตั้ง var POS_ENV = 'staging' (ดู next/STAGING.md) */
const IS_STAGING_ = typeof POS_ENV !== 'undefined' && POS_ENV === 'staging';
function stagingBlock_(what) { if (IS_STAGING_) throw new Error('🧪 เซิร์ฟเวอร์ทดสอบ: ' + what + ' ถูกปิดไว้ กันกระทบของจริง'); }
function me_(p, user) { return { user: publicUser_(user), server_version: SERVER_VERSION, env: IS_STAGING_ ? 'staging' : 'production' }; }

/* ---------- โปรไฟล์ของตัวเอง + เปลี่ยน PIN (ทุกสิทธิ์) ---------- */
const PROFILE_FIELDS = ['email', 'title_th', 'title_en', 'first_th', 'last_th', 'first_en', 'last_en', 'phone', 'license_no', 'birth_date', 'gender', 'national_id'];
function myRow_(user) {
  const u = readTable_('Users').filter(function (x) { return x.user_id === user.user_id; })[0];
  if (!u) throw new Error('ไม่พบผู้ใช้');
  return u;
}
function profileOut_(u) {
  const o = { user_id: u.user_id, username: str_(u.username), display_name: str_(u.display_name), role: str_(u.role), profile_updated_at: str_(u.profile_updated_at) };
  PROFILE_FIELDS.forEach(function (k) { o[k] = k === 'birth_date' ? (dateStr_(u[k]) || str_(u[k])) : k === 'phone' ? normPhone_(u[k]) : str_(u[k]); });
  return o;
}
function getMyProfile_(p, user) { return { profile: profileOut_(myRow_(user)) }; }
function saveMyProfile_(p, user) {
  const patch = {};
  PROFILE_FIELDS.forEach(function (k) { if (p[k] !== undefined) patch[k] = str_(p[k]).slice(0, 120); });
  const display = str_(p.display_name);
  if (p.display_name !== undefined) { if (!display) throw new Error('กรุณาใส่ชื่อที่แสดง'); patch.display_name = display.slice(0, 60); }
  if (patch.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.email)) throw new Error('อีเมลไม่ถูกต้อง');
  if (patch.phone !== undefined) { patch.phone = patch.phone.replace(/[^\d+]/g, ''); if (patch.phone && !/^\+?\d{9,12}$/.test(patch.phone)) throw new Error('เบอร์โทรไม่ถูกต้อง'); }
  if (patch.national_id !== undefined) {
    patch.national_id = patch.national_id.replace(/\D/g, '');
    if (patch.national_id && !/^\d{13}$/.test(patch.national_id)) throw new Error('เลขบัตรประชาชนต้องมี 13 หลัก');
  }
  if (patch.birth_date) { patch.birth_date = dateStr_(patch.birth_date); if (!/^\d{4}-\d{2}-\d{2}$/.test(patch.birth_date) || patch.birth_date > today_()) throw new Error('วันเกิดไม่ถูกต้อง'); }
  return withLock_(function () {
    const u = myRow_(user);
    patch.profile_updated_at = now_();
    updateRow_('Users', u._row, patch);
    CacheService.getScriptCache().remove('usr_' + u.user_id);
    log_(user, 'แก้ไข', 'พนักงาน', u.user_id, patch.display_name || u.display_name, 'แก้โปรไฟล์ตัวเอง');
    const nu = Object.assign({}, u, patch);
    return { profile: profileOut_(nu), user: publicUser_(nu) };
  });
}
function changeMyPin_(p, user) {
  const oldPin = str_(p.old_pin), pin = str_(p.new_pin);
  if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN ใหม่ต้องเป็นตัวเลข 4–6 หลัก');
  if (pin === oldPin) throw new Error('PIN ใหม่ต้องไม่ซ้ำกับ PIN เดิม');
  const cache = CacheService.getScriptCache(), failKey = 'pinchg_' + user.user_id;
  const fails = num_(cache.get(failKey));
  if (fails >= MAX_LOGIN_FAILS) throw new Error('ใส่ PIN เดิมผิดหลายครั้ง กรุณารอ ' + LOCK_MINUTES + ' นาที');
  return withLock_(function () {
    const u = myRow_(user);
    if (hash_(oldPin, str_(u.salt)) !== str_(u.pin_hash)) { cache.put(failKey, String(fails + 1), LOCK_MINUTES * 60); throw new Error('PIN เดิมไม่ถูกต้อง'); }
    cache.remove(failKey);
    const salt = Utilities.getUuid();
    updateRow_('Users', u._row, { salt: salt, pin_hash: hash_(pin, salt) });
    cache.remove('usr_' + u.user_id);
    log_(user, 'แก้ไข', 'พนักงาน', u.user_id, u.display_name, 'เปลี่ยน PIN ตัวเอง');
    return {};
  });
}

function logout_(p, user, token) {
  forgetToken_(token);
  withLock_(function () {
    const s = readTable_('Sessions').filter(function (r) { return r.token === token; })[0];
    if (s) sh_('Sessions').deleteRow(s._row);
  });
  SESS_ = null;
  return {};
}

/* ---------------- Catalog ---------------- */

function cleanProduct_(r, admin) {
  const o = {
    product_id: str_(r.product_id), sku: str_(r.sku), name: str_(r.name), category: str_(r.category),
    subcategory: str_(r.subcategory), unit: str_(r.unit), price: num_(r.price),
    has_variants: bool_(r.has_variants), stock_qty: num_(r.stock_qty), description: str_(r.description),
    image_url: str_(r.image_url), active: bool_(r.active), pack_of: str_(r.pack_of), pack_qty: str_(r.pack_of) ? num_(r.pack_qty) : 0,
    weight_g: r.weight_g === '' || r.weight_g === undefined ? 0 : num_(r.weight_g)
  };
  if (admin) o.cost = num_(r.cost);
  return o;
}

function cleanVariant_(r, admin) {
  const o = {
    variant_id: str_(r.variant_id), product_id: str_(r.product_id), sku: str_(r.sku), size: str_(r.size),
    color: str_(r.color), price: r.price === '' ? null : num_(r.price), stock_qty: num_(r.stock_qty),
    image_url: str_(r.image_url), active: bool_(r.active)
  };
  if (admin) o.cost = r.cost === '' ? null : num_(r.cost);
  return o;
}

function loadPackagesRaw_() {
  const slots = readTable_('PackageSlots');
  return bySortOrder_(readTable_('Packages')).map(function (r) {
    return {
      package_id: str_(r.package_id), name: str_(r.name), price: num_(r.price), description: str_(r.description),
      image_url: str_(r.image_url), active: bool_(r.active), total_qty: Math.max(0, num_(r.total_qty)), lock_fixed: bool_(r.lock_fixed),
      slots: slots.filter(function (s) { return str_(s.package_id) === str_(r.package_id); }).map(function (s) {
        return {
          slot: str_(s.slot), kind: str_(s.kind), qty: s.qty === '' ? 0 : Math.max(0, num_(s.qty)), lines: Math.max(1, num_(s.lines) || 1),
          items: str_(s.allowed_items).split(',').map(function (x) { return x.trim(); }).filter(String)
        };
      })
    };
  });
}

/**
 * แพ็กเกจแบบใหม่: fixed = สินค้าติดแพ็กเกจ [{id, qty}] · pool = สินค้าที่ให้เลือกเองหน้าร้าน · total = จำนวนชิ้นทั้งหมด
 * แพ็กเกจแบบเก่า (ช่อง A/B/C) จะถูกแปลง: สินค้าทุกช่องรวมเป็น pool, total = total_qty หรือผลรวมจำนวนของแต่ละช่อง
 */
function packageDef_(k) {
  const typed = k.slots.some(function (s) { return s.kind === 'fixed' || s.kind === 'pool'; });
  const fixed = [], pool = [];
  if (typed) {
    k.slots.forEach(function (s) {
      if (s.kind === 'fixed' && s.items[0] && s.qty > 0) fixed.push({ id: s.items[0], qty: s.qty });
      if (s.kind === 'pool') s.items.forEach(function (i) { if (pool.indexOf(i) < 0) pool.push(i); });
    });
  } else {
    k.slots.forEach(function (s) { s.items.forEach(function (i) { if (pool.indexOf(i) < 0) pool.push(i); }); });
  }
  const fixedQty = fixed.reduce(function (a, f) { return a + f.qty; }, 0);
  let total = k.total_qty || 0;
  if (!total && !typed) total = k.slots.reduce(function (a, s) { return a + (s.qty || 0); }, 0);
  if (!total && !pool.length) total = fixedQty;
  return { fixed: fixed, pool: pool, total: total, choose: Math.max(0, total - fixedQty) };
}

function loadPackages_() {
  return loadPackagesRaw_().map(function (k) {
    const d = packageDef_(k);
    k.fixed = d.fixed; k.pool = d.pool; k.total = d.total; k.choose = d.choose;
    return k;
  });
}

/** เรียงตาม sort_order ที่จัดไว้ (ยังไม่เคยจัด = ต่อท้าย ตามลำดับในชีต) */
function bySortOrder_(rows) {
  return rows.map(function (r, i) { return { r: r, k: str_(r.sort_order) === '' ? 1e9 + i : num_(r.sort_order) * 1e4 + i }; })
    .sort(function (a, b) { return a.k - b.k; }).map(function (x) { return x.r; });
}
/** บันทึกลำดับการแสดง: { kind: 'product' | 'package', ids: [...] } */
function saveOrder_(p, user) {
  const sheet = p.kind === 'package' ? 'Packages' : 'Products', idCol = p.kind === 'package' ? 'package_id' : 'product_id';
  const seen = {};
  let ids = (p.ids || []).map(str_).filter(function (id) { if (!id || seen[id]) return false; seen[id] = true; return true; });
  return withLock_(function () {
    const rows = readTable_(sheet);
    const known = {}; rows.forEach(function (r) { known[str_(r[idCol])] = true; });
    ids = ids.filter(function (id) { return known[id]; });
    const ordered = bySortOrder_(rows).map(function (r) { return str_(r[idCol]); });
    // ids ที่ส่งมา (อาจเป็นแค่บางส่วน เช่น หมวดเดียว) แทนที่ตำแหน่งเดิมของกลุ่มนั้น
    const set = {}; ids.forEach(function (id) { set[id] = true; });
    let k = 0;
    const final = ordered.map(function (id) { return set[id] ? ids[k++] : id; });
    const pos = {}; final.forEach(function (id, i) { pos[id] = i + 1; });
    const s = sh_(sheet), col = headers_(sheet).indexOf('sort_order') + 1, n = s.getLastRow() - 1;
    if (col < 1 || n < 1) return { ok: true };
    const vals = s.getRange(2, col, n, 1).getValues();
    rows.forEach(function (r) { vals[r._row - 2][0] = pos[str_(r[idCol])] || ''; });
    s.getRange(2, col, n, 1).setValues(vals);
    catalogChanged_();
    log_(user, 'จัดลำดับ', p.kind === 'package' ? 'แพ็กเกจ' : 'สินค้า', '', '', 'จัดลำดับการแสดง ' + ids.length + ' รายการ');
    return { ok: true, order: final };
  });
}

function catalog_(admin) {
  const products = bySortOrder_(readTable_('Products')).map(function (r) { return cleanProduct_(r, admin); });
  const variants = readTable_('Variants').map(function (r) { return cleanVariant_(r, admin); });
  const packages = loadPackages_();
  const warehouses = loadWarehouses_();
  const stock = stockMap_(); // { W01: { P001: 53, ... }, ... }
  // สินค้าแบบกล่อง (รวมที่ปิดขาย) ใช้เทียบหน่วยย่อยในรายงาน + แกะกล่องที่หน้าขาย
  const byId = {}; products.forEach(function (p) { byId[p.product_id] = p; });
  const packs = {};
  products.forEach(function (p) { if (p.pack_of && byId[p.pack_of]) packs[p.product_id] = { of: p.pack_of, qty: p.pack_qty, name: byId[p.pack_of].name, unit: byId[p.pack_of].unit, box_name: p.name }; });
  if (!admin) {
    return { packs: packs,
      products: products.filter(function (p) { return p.active; }),
      variants: variants.filter(function (v) { return v.active; }),
      packages: packages.filter(function (k) { return k.active; }),
      warehouses: warehouses.filter(function (w) { return w.active; }), stock: stock, default_warehouse: defaultWarehouse_(warehouses),
      shops: loadShops_().filter(function (x) { return x.active; }), lots: loadLots_(true),
      settings: settingsMap_(), affiliates: affLiteList_()
    };
  }
  return { packs: packs, products: products, variants: variants, packages: packages, warehouses: warehouses, stock: stock, default_warehouse: defaultWarehouse_(warehouses), shops: loadShops_(), lots: loadLots_(false), settings: settingsMap_() };
}

/* แคชค่าใหญ่ (> 100KB ต่อคีย์ของ CacheService) แบ่งเป็นชิ้น ~30,000 ตัวอักษร (ภาษาไทย 3 ไบต์/ตัว ยังไม่เกิน 100KB) */
const BIG_CHUNK = 30000;
function getBig_(key) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get(key + '#n'));
  if (!n) return null;
  const keys = []; for (let i = 0; i < n; i++) keys.push(key + '#' + i);
  const got = cache.getAll(keys);
  let out = '';
  for (let i = 0; i < n; i++) { const v = got[key + '#' + i]; if (v == null) return null; out += v; }
  try { return JSON.parse(out); } catch (e) { return null; }
}
function putBig_(key, obj, ttl) {
  const cache = CacheService.getScriptCache();
  const str = JSON.stringify(obj), parts = {};
  let n = 0;
  for (let i = 0; i < str.length; i += BIG_CHUNK) parts[key + '#' + (n++)] = str.slice(i, i + BIG_CHUNK);
  if (n > 40) return false; // ใหญ่ผิดปกติ (> ~1.2MB) ไม่แคช
  try { cache.putAll(parts, ttl); cache.put(key + '#n', String(n), ttl); return true; } catch (e) { return false; }
}
const CAT_KEYS = ['cat_admin_v6', 'cat_user_v6'];
/** แคชแคตตาล็อก 10 นาที · cat_ver กันแคชเก่าทับ: สร้างใหม่ระหว่างที่มีการขาย → ไม่บันทึกแคช */
function cachedCatalog_(admin) {
  const cache = CacheService.getScriptCache();
  const key = CAT_KEYS[admin ? 0 : 1];
  const hit = getBig_(key);
  if (hit) return hit;
  const v0 = cache.get('cat_ver') || '';
  const data = catalog_(admin);
  if ((cache.get('cat_ver') || '') === v0) putBig_(key, data, 600);
  return data;
}
function bumpCatVer_() { CacheService.getScriptCache().put('cat_ver', String(Date.now()) + Math.random(), 21600); }
function catalogChanged_() {
  const cache = CacheService.getScriptCache();
  cache.removeAll(CAT_KEYS.map(function (k) { return k + '#n'; }));
  bumpCatVer_();
}
/** ขาย / รับเข้า / ย้ายสต็อก: แก้ตัวเลขสต็อกในแคชแคตตาล็อกตรงๆ (ไม่ล้างแคช → ทุกเครื่องไม่ต้องอ่านชีตใหม่ทั้งหมด)
 *  tot = { item_id: สต็อกรวม } · whq = { 'W01|P001': คงเหลือคลังนั้น } */
function patchCatalogStock_(tot, whq) {
  CAT_KEYS.forEach(function (key) {
    const d = getBig_(key);
    if (!d) return;
    (d.products || []).forEach(function (x) { if (tot[x.product_id] !== undefined) x.stock_qty = tot[x.product_id]; });
    (d.variants || []).forEach(function (x) { if (tot[x.variant_id] !== undefined) x.stock_qty = tot[x.variant_id]; });
    d.stock = d.stock || {};
    Object.keys(whq).forEach(function (k) {
      const parts = k.split('|'), w = parts[0], id = parts[1], q = whq[k];
      if (q) (d.stock[w] = d.stock[w] || {})[id] = q;
      else if (d.stock[w]) delete d.stock[w][id];
    });
    if (!putBig_(key, d, 600)) CacheService.getScriptCache().remove(key + '#n');
  });
  bumpCatVer_();
}

function getCatalog_() { return cachedCatalog_(false); }

/* ---------------- Stock ---------------- */

/**
 * ดัชนีสต็อก: it.stock = สต็อกรวมทุกคลัง (เขียนลง Products/Variants.stock_qty)
 * สต็อกแต่ละคลังอยู่ในชีต Stock — changeStock_ คืนค่าคงเหลือของคลังนั้น
 * wh = คลังตั้งต้นของการทำรายการนี้ (ไม่ใส่ = คลังหลักที่ตั้งไว้)
 */
function stockIndex_(wh) {
  const idx = {};
  const ws = {};
  readTable_('Stock').forEach(function (r) { ws[str_(r.warehouse_id) + '|' + str_(r.item_id)] = { row: r._row, qty: num_(r.qty) }; });
  Object.defineProperty(idx, '_m', { value: { wh: str_(wh) || defaultWarehouse_(), ws: ws, cur: {}, dirty: {} }, enumerable: false });
  readTable_('Products').forEach(function (r) {
    idx[str_(r.product_id)] = { sheet: 'Products', row: r._row, stock: num_(r.stock_qty), name: str_(r.name), has_variants: bool_(r.has_variants), product: r };
  });
  readTable_('Variants').forEach(function (r) {
    const parent = idx[str_(r.product_id)];
    const label = [str_(r.size), str_(r.color)].filter(String).join('/');
    idx[str_(r.variant_id)] = {
      sheet: 'Variants', row: r._row, stock: num_(r.stock_qty),
      name: (parent ? parent.name : '') + (label ? ' ' + label : ''),
      price: r.price === '' ? (parent ? num_(parent.product.price) : 0) : num_(r.price),
      variant: r
    };
  });
  return idx;
}

function whQty_(idx, wh, itemId) {
  const m = idx._m, k = (wh || m.wh) + '|' + itemId;
  return m.cur[k] !== undefined ? m.cur[k] : m.ws[k] ? m.ws[k].qty : 0;
}
function changeStock_(idx, itemId, delta, wh) {
  const it = idx[itemId];
  if (!it) throw new Error('ไม่พบสินค้า ' + itemId);
  if (it.has_variants) throw new Error('สินค้า ' + it.name + ' ต้องเลือกไซซ์/สี');
  const m = idx._m;
  wh = str_(wh) || m.wh;
  if (!wh) throw new Error('ยังไม่มีคลังสินค้า');
  const k = wh + '|' + itemId;
  m.cur[k] = whQty_(idx, wh, itemId) + delta;
  m.dirty[k] = true;
  if (it.before === undefined) it.before = it.stock;
  it.stock += delta;
  it.dirty = true;
  return m.cur[k];
}

/**
 * เขียนสต็อกที่เปลี่ยนลงชีตครั้งเดียวต่อชีต (เร็วกว่าเขียนทีละช่อง)
 * สินค้าที่สต็อกเพิ่งหมด (จากมากกว่า 0 เหลือ 0 หรือติดลบ) จะถูกปิดขายอัตโนมัติ — เปิดใหม่ได้ที่หลังบ้าน
 * คืนรายชื่อสินค้าที่ถูกปิดขาย
 */
function flushStock_(idx, user) {
  const hidden = [], patchTot = {}, patchWh = {};
  const hasBox = {};   // สินค้าหน่วยย่อยที่ยังมีกล่องเหลือ → ไม่ปิดขายอัตโนมัติ (แกะกล่องขายต่อได้)
  Object.keys(idx).forEach(function (k) { const it = idx[k]; if (it.sheet === 'Products' && str_(it.product.pack_of) && it.stock > 0) hasBox[str_(it.product.pack_of)] = true; });
  ['Products', 'Variants'].forEach(function (name) {
    const dirty = Object.keys(idx).map(function (k) { return idx[k]; }).filter(function (it) { return it.dirty && it.sheet === name; });
    if (!dirty.length) return;
    const s = sh_(name);
    const hs = headers_(name);
    const col = hs.indexOf('stock_qty') + 1;
    const actCol = hs.indexOf('active') + 1;
    const n = s.getLastRow() - 1;
    if (col < 1 || n < 1) return;
    const range = s.getRange(2, col, n, 1);
    const vals = range.getValues();
    const soldOut = [];
    dirty.forEach(function (it) {
      vals[it.row - 2][0] = it.stock; it.dirty = false;
      patchTot[str_(it.sheet === 'Products' ? it.product.product_id : it.variant.variant_id)] = it.stock;
      if (it.before > 0 && it.stock <= 0 && !(it.sheet === 'Products' && hasBox[str_(it.product.product_id)])) soldOut.push(it);
      it.before = undefined;
    });
    range.setValues(vals);
    if (soldOut.length && actCol > 0) {
      const ar = s.getRange(2, actCol, n, 1);
      const av = ar.getValues();
      soldOut.forEach(function (it) {
        if (!bool_(av[it.row - 2][0])) return;
        av[it.row - 2][0] = false;
        hidden.push(it);
      });
      ar.setValues(av);
    }
  });
  // สต็อกรายคลัง: แก้แถวเดิม + เพิ่มแถวใหม่
  const m = idx._m;
  const keys = Object.keys(m.dirty);
  if (keys.length) {
    const s = sh_('Stock'), hs = headers_('Stock'), qc = hs.indexOf('qty') + 1, uc = hs.indexOf('updated_at') + 1, n = s.getLastRow() - 1;
    const when = now_(), add = [];
    let qv = null, uv = null;
    if (n > 0) { qv = s.getRange(2, qc, n, 1).getValues(); uv = s.getRange(2, uc, n, 1).getValues(); }
    keys.forEach(function (k) {
      const parts = k.split('|');
      patchWh[k] = m.cur[k];
      if (m.ws[k] && qv) { qv[m.ws[k].row - 2][0] = m.cur[k]; uv[m.ws[k].row - 2][0] = when; m.ws[k].qty = m.cur[k]; }
      else add.push({ warehouse_id: parts[0], item_id: parts[1], qty: m.cur[k], updated_at: when });
    });
    if (qv) { s.getRange(2, qc, n, 1).setValues(qv); s.getRange(2, uc, n, 1).setValues(uv); }
    if (add.length) appendRows_('Stock', add);
    m.dirty = {};
    if (add.length) { m.ws = {}; readTable_('Stock').forEach(function (r) { m.ws[str_(r.warehouse_id) + '|' + str_(r.item_id)] = { row: r._row, qty: num_(r.qty) }; }); m.cur = {}; }
  }
  hidden.forEach(function (it) { log_(user, 'ปิดขายอัตโนมัติ', 'สินค้า', '', it.name, 'สินค้าหมด (สต็อกเหลือ ' + it.stock + ') · เปิดขายใหม่ได้ที่หลังบ้าน'); });
  if (hidden.length) catalogChanged_(); // ปิดขายสินค้า → รายการสินค้าเปลี่ยน ล้างแคชทั้งหมด
  else if (Object.keys(patchTot).length || Object.keys(patchWh).length) patchCatalogStock_(patchTot, patchWh);
  return hidden.map(function (it) { return it.name; });
}

function addStock_(p, user) {
  const itemId = str_(p.item_id);
  const qty = Math.round(num_(p.qty));
  if (!itemId || !qty) throw new Error('กรุณาเลือกสินค้าและใส่จำนวน');
  const wh = validWh_(p.warehouse_id);
  return withLock_(function () {
    const idx = stockIndex_(wh);
    const stock = changeStock_(idx, itemId, qty);
    const autoHidden = flushStock_(idx, user);
    appendRow_('StockIn', {
      stockin_id: nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4), datetime: now_(),
      event_name: str_(p.event_name), item_id: itemId, qty: qty, note: str_(p.note), staff: user.display_name, warehouse_id: wh
    });
    log_(user, qty > 0 ? 'เพิ่มสต็อก' : 'ลดสต็อก', 'สต็อก', itemId, idx[itemId].name,
      whName_(wh) + ' ' + (qty > 0 ? '+' : '') + qty + ' → คงเหลือ ' + stock + (p.note ? ' · ' + str_(p.note) : '') + (p.event_name ? ' · งาน ' + str_(p.event_name) : ''));
    return { item_id: itemId, warehouse_id: wh, stock_qty: stock, auto_hidden: autoHidden };
  });
}

/* ---------------- Sales ---------------- */

function createSale_(p, user) {
  const lines = p.lines || [];
  if (!lines.length) throw new Error('ไม่มีสินค้าในตะกร้า');
  const method = str_(p.payment_method);
  if (['cash', 'transfer', 'promptpay', 'card'].indexOf(method) < 0) throw new Error('วิธีชำระเงินไม่ถูกต้อง'); // promptpay = แบบเดิม นับรวมเป็นโอน · card = รูดบัตรที่เครื่อง EDC

  const clientId = str_(p.client_id);
  const cache = CacheService.getScriptCache();
  if (clientId && cache.get('cid_' + clientId)) return { bill: billOf_(cache.get('cid_' + clientId)) }; // ส่งซ้ำ (เน็ตหลุดตอนรอผล)
  // รูปสลิป: อัปโหลดไป Drive ก่อนเข้าคิว (ช้า 1–3 วินาที ไม่ให้เครื่องอื่นต้องรอ) — อัปไม่ได้ = ไม่ขาย
  let slipFile = null;
  if (p.slip_data) {
    const bytes = Utilities.base64Decode(str_(p.slip_data));
    if (bytes.length > 4 * 1024 * 1024) throw new Error('รูปสลิปใหญ่เกิน 4MB');
    slipFile = folder_(SLIP_FOLDER).createFile(Utilities.newBlob(bytes, 'image/jpeg', 'slip-' + (clientId || 'x') + '-' + Date.now() + '.jpg'));
  }
  const out = withLock_(function () {
    // อ่านเฉพาะ 3 คอลัมน์ที่ใช้ (เลขบิล / กันส่งซ้ำ / QR Omise) แทนทั้งตาราง — เร็วขึ้นมากเมื่อบิลเยอะ
    const soldAt0 = saleTime_(p);
    const sales = readCols_('Sales', ['bill_id', 'client_id', 'pay_ref']);
    if (clientId) {
      const dup = sales.filter(function (s) { return str_(s.client_id) === clientId; })[0];
      if (dup) return { bill: billOf_(dup.bill_id), dup: true };
    }
    const wh = validWh_(p.warehouse_id);
    const idx = stockIndex_(wh);
    const packages = {};
    loadPackages_().forEach(function (k) { packages[k.package_id] = k; });

    const items = [];
    const deductions = [];
    let subtotal = 0, fullPrice = 0;   // fullPrice = สินค้าราคาเต็ม (ไม่ใช่แพ็กเกจ/โปร) → ฐานของส่วนลด/ค่าแนะนำผู้แนะนำ
    let setNo = 0;

    lines.forEach(function (ln) {
      const qty = Math.round(num_(ln.qty));
      if (qty <= 0) return;
      if (ln.type === 'package') {
        const k = packages[str_(ln.id)];
        if (!k || !k.active) throw new Error('ไม่พบแพ็กเกจ ' + ln.id);
        setNo += 1;
        items.push({ item_id: k.package_id, item_name: k.name, qty: qty, unit_price: k.price, line_total: k.price * qty, package_id: k.package_id, package_set_no: setNo, slot: '' });
        subtotal += k.price * qty;
        // แบบใหม่ selections.items = ทุกชิ้นในเซต (สินค้าติดแพ็กเกจเป็นแค่ค่าเริ่มต้น หน้าร้านแก้ได้)
        //   เลือกได้จาก สินค้าติดแพ็กเกจ + pool · รวมต้องครบจำนวนชิ้นทั้งหมดพอดี
        // แบบเก่า selections.pool (บิลออฟไลน์ที่ค้างจากเวอร์ชันก่อน) = สินค้าติดแพ็กเกจใส่ให้อัตโนมัติ + ที่เลือกจาก pool
        const merged = {};
        const isNew = Array.isArray(ln.selections && ln.selections.items);
        const picks = isNew ? ln.selections.items : Array.isArray(ln.selections && ln.selections.pool) ? ln.selections.pool : [];
        picks.forEach(function (x) {
          const pid = str_(x && x.id), q = Math.round(num_(x && x.qty));
          if (pid && q > 0) merged[pid] = (merged[pid] || 0) + q;
        });
        const fixedIds = k.fixed.map(function (f) { return f.id; });
        let pieces = 0;
        // ล็อกไว้ (ตั้งที่หลังบ้าน): ต้องมีสินค้าติดแพ็กเกจครบตามที่ตั้ง ห้ามเปลี่ยน/ลบ
        if (isNew && k.lock_fixed) k.fixed.forEach(function (f) {
          if ((merged[f.id] || 0) < f.qty) throw new Error(k.name + ': สินค้าติดแพ็กเกจถูกล็อกไว้ ต้องมี ' + ((idx[f.id] || {}).name || f.id) + ' ×' + f.qty);
        });
        if (isNew) Object.keys(merged).forEach(function (chosen) {
          if (k.pool.indexOf(chosen) < 0 && fixedIds.indexOf(chosen) < 0) throw new Error('สินค้าที่เลือกไม่อยู่ในแพ็กเกจ ' + k.name);
          const it = idx[chosen];
          if (!it) throw new Error('ไม่พบสินค้า ' + chosen);
          items.push({ item_id: chosen, item_name: it.name, qty: qty * merged[chosen], unit_price: 0, line_total: 0, package_id: k.package_id, package_set_no: setNo, slot: fixedIds.indexOf(chosen) >= 0 ? 'ติดเซต' : 'เลือก' });
          deductions.push([chosen, qty * merged[chosen]]);
          pieces += merged[chosen];
        });
        if (!isNew) k.fixed.forEach(function (f) {
          const it = idx[f.id];
          if (!it) throw new Error('ไม่พบสินค้าที่ติดแพ็กเกจ ' + k.name);
          items.push({ item_id: f.id, item_name: it.name, qty: qty * f.qty, unit_price: 0, line_total: 0, package_id: k.package_id, package_set_no: setNo, slot: 'ติดเซต' });
          deductions.push([f.id, qty * f.qty]);
          pieces += f.qty;
        });
        if (!isNew) Object.keys(merged).forEach(function (chosen) {
          if (k.pool.indexOf(chosen) < 0) throw new Error('สินค้าที่เลือกไม่อยู่ในแพ็กเกจ ' + k.name);
          const it = idx[chosen];
          if (!it) throw new Error('ไม่พบสินค้า ' + chosen);
          items.push({ item_id: chosen, item_name: it.name, qty: qty * merged[chosen], unit_price: 0, line_total: 0, package_id: k.package_id, package_set_no: setNo, slot: 'เลือก' });
          deductions.push([chosen, qty * merged[chosen]]);
          pieces += merged[chosen];
        });
        if (k.total > 0 && pieces !== k.total) throw new Error(k.name + ' ต้องมีสินค้ารวม ' + k.total + ' ชิ้น (ตอนนี้ ' + pieces + ')');
        if (!pieces) throw new Error('ยังไม่ได้เลือกสินค้าใน ' + k.name);
      } else {
        const id = str_(ln.id);
        const it = idx[id];
        if (!it) throw new Error('ไม่พบสินค้า ' + id);
        const parentRow = it.sheet === 'Variants' ? (idx[str_(it.variant.product_id)] || {}).product : null;
        const active = it.sheet === 'Products' ? bool_(it.product.active) : bool_(it.variant.active) && (!parentRow || bool_(parentRow.active));
        // บิลที่ขายตอนออฟไลน์ ขายไปแล้วจริง จึงรับไว้แม้สินค้าถูกปิดขายระหว่างนั้น
        if (!active && !p.offline) throw new Error(it.name + ' ปิดขายอยู่ (เช่น สินค้าหมด) — เปิดขายได้ที่หลังบ้าน');
        const price = it.sheet === 'Variants' ? it.price : num_(it.product.price);
        items.push({ item_id: id, item_name: it.name, qty: qty, unit_price: price, line_total: price * qty, package_id: '', package_set_no: '', slot: '' });
        subtotal += price * qty; fullPrice += price * qty;
        deductions.push([id, qty]);
      }
    });
    if (!items.length) throw new Error('ไม่มีสินค้าในตะกร้า');

    // ใช้รหัสผู้แนะนำ → ใส่ส่วนลดท้ายบิลไม่ได้
    if (str_(p.aff_code).trim() && num_(p.discount_value) > 0 && !p.offline) throw new Error('ใช้รหัสผู้แนะนำแล้ว ใส่ส่วนลดท้ายบิลไม่ได้');
    const dType = str_(p.discount_type) === 'percent' ? 'percent' : 'baht';
    const dValue = str_(p.aff_code).trim() ? 0 : Math.max(0, num_(p.discount_value));
    let dAmount = dType === 'percent' ? subtotal * Math.min(dValue, 100) / 100 : dValue;
    dAmount = Math.min(subtotal, Math.round(dAmount * 100) / 100);
    // สมาชิก: ส่วนลดตามระดับ + แลกแต้ม + แต้มที่ได้
    // ผู้แนะนำ (affiliate): ลูกค้าได้ส่วนลด % ก่อนส่วนลดสมาชิก · ผู้แนะนำได้ค่าแนะนำ % ของยอดสินค้าสุทธิ
    const aff = affForSale_(p, fullPrice);
    const mem = memberForSale_(p, subtotal, dAmount + aff.amount, user);
    const goods = Math.round((subtotal - dAmount - aff.amount - mem.member_discount_amount - mem.points_discount) * 100) / 100;
    // ค่าจัดส่ง: บวกท้ายบิล (ไม่ได้ส่วนลด ไม่นับแต้มสมาชิก)
    const shipFee = Math.min(100000, Math.max(0, Math.round(num_(p.shipping_fee) * 100) / 100));
    const total = Math.round((goods + shipFee) * 100) / 100;
    mem.points_earned = mem.member && !mem.no_phone ? Math.floor(goods / mem.cfg.point_baht) : 0;

    // เลขบิล EX + ปีเดือนวันที่ขาย + ลำดับ 4 หลัก (เริ่ม 0001 ใหม่ทุกวัน)
    const soldAt = soldAt0;
    const billId = newBillId_(sales, soldAt);

    // คลังที่ปิดไม่ให้หน้าขายเลือก → ขายไม่ได้ (บิลออฟไลน์ที่ขายไปแล้วรับไว้)
    if (!p.offline && !(loadWarehouses_().filter(function (w) { return w.warehouse_id === wh; })[0] || {}).pos_sell) throw new Error(whName_(wh) + ' ไม่เปิดให้ขายจากหน้าขาย — เลือกคลังใหม่ที่เมนู ☰');
    // สต็อกในคลังที่ขายต้องพอ (บิลออฟไลน์ที่ขายไปแล้วจริง ส่งขึ้นทีหลัง → รับไว้แม้ติดลบ)
    if (!p.offline) {
      const need = {};
      deductions.forEach(function (d) { need[d[0]] = (need[d[0]] || 0) + d[1]; });
      const short = Object.keys(need).filter(function (id) { return whQty_(idx, wh, id) < need[id]; });
      if (short.length) throw new Error('สต็อกใน' + whName_(wh) + 'ไม่พอ: ' + short.map(function (id) { return (idx[id] ? idx[id].name : id) + ' (เหลือ ' + Math.max(0, whQty_(idx, wh, id)) + ' ต้องการ ' + need[id] + ')'; }).join(', '));
    }

    // จ่ายด้วย QR ของ Omise: ต้องจ่ายสำเร็จ ยอดตรง และยังไม่เคยใช้กับบิลอื่น
    let payRef = '';
    if (str_(p.omise_charge_id)) {
      const ch = omiseCharge_(str_(p.omise_charge_id));
      if (ch.status !== 'successful') throw new Error('QR นี้ยังไม่ได้รับเงิน (' + ch.status + ')');
      if (Math.round(total * 100) !== ch.amount) throw new Error('ยอดที่ลูกค้าจ่าย (' + (ch.amount / 100) + ' ฿) ไม่ตรงกับยอดบิล (' + total + ' ฿)');
      if (sales.some(function (s) { return str_(s.pay_ref) === ch.id; })) throw new Error('QR นี้ถูกใช้กับบิลอื่นแล้ว');
      payRef = ch.id;
    }

    // รูปสลิป (ถ้ามี) — บันทึกก่อนตัดสต็อก ถ้าบันทึกรูปไม่ได้จะไม่ขาย
    const slipUrl = slipFile ? 'https://drive.google.com/file/d/' + slipFile.getId() + '/view' : '';

    deductions.forEach(function (d) { changeStock_(idx, d[0], -d[1]); });
    const autoHidden = flushStock_(idx, user);

    const bill = {
      bill_id: billId, datetime: soldAt, event_name: str_(p.event_name), subtotal: subtotal,
      discount_type: dType, discount_value: dValue, discount_amount: dAmount, total: total, shipping_fee: shipFee || '',
      payment_method: method, note: str_(p.note), staff: user.display_name, client_id: clientId, slip_url: slipUrl, warehouse_id: wh, pay_ref: payRef, card_ref: method === 'card' ? str_(p.card_ref).slice(0, 30) : '',
      // บริษัทที่ออกบิล: ที่เครื่องเลือก (ถ้าใช้ได้) ไม่งั้นใช้บริษัทเดิมของคลัง (เครื่องรุ่นเก่า)
      shop_id: (function () {
        const want = str_(p.shop_id), act = loadShops_().filter(function (x) { return x.active; });
        if (want && act.some(function (x) { return x.shop_id === want; })) return want;
        const legacy = (loadWarehouses_().filter(function (w) { return w.warehouse_id === wh; })[0] || {}).shop_id || '';
        return legacy || (act[0] || {}).shop_id || '';
      })()
    };
    if (aff.r) Object.assign(bill, { aff_id: str_(aff.r.aff_id), aff_code: str_(aff.r.code), aff_name: str_(aff.r.name), aff_discount_pct: aff.discount_pct, aff_discount_amount: aff.amount,
      aff_commission_pct: aff.commission_pct, aff_commission: Math.round((fullPrice - aff.amount) * aff.commission_pct) / 100 });
    if (mem.member) {
      Object.assign(bill, { member_id: mem.member.member_id, member_name: mem.member.name, member_discount_pct: mem.member_discount_pct, member_discount_amount: mem.member_discount_amount,
        points_redeemed: mem.points_redeemed, points_discount: mem.points_discount, points_earned: mem.points_earned });
      bill.points_balance = applyMemberSale_(mem.member, bill, user, 1);
    }
    appendRow_('Sales', bill);
    if (p.shipping && typeof p.shipping === 'object' && str_(p.shipping.dst_name)) bill.ship = shipPublic_(shipUpsert_(billId, p.shipping, user, null));
    appendRows_('SaleItems', items.map(function (it, i) { return Object.assign({ bill_id: billId, line_no: i + 1 }, it); }));
    log_(user, 'ขาย', 'บิล', billId, '', 'ยอด ' + total + ' ฿ · ' + ({ cash: 'เงินสด', transfer: 'โอน', promptpay: 'โอน (QR)', card: 'บัตร' })[method] + (method === 'card' && str_(p.card_ref) ? ' (' + str_(p.card_ref).slice(0, 30) + ')' : '') +
      (dAmount ? ' · ส่วนลด ' + dAmount + ' ฿' : '') + (aff.r ? ' · ผู้แนะนำ ' + str_(aff.r.code) + ' ' + str_(aff.r.name) + (aff.amount ? ' ลด ' + aff.amount + ' ฿' : '') + ' ค่าแนะนำ ' + bill.aff_commission + ' ฿' : '') + (shipFee ? ' · ค่าส่ง ' + shipFee + ' ฿' : '') + (slipUrl ? ' · มีรูปสลิป' : '') + (payRef ? ' · QR Omise ' + payRef : '') + (p.offline ? ' · ขายตอนออฟไลน์ ส่งขึ้นภายหลัง' : '') +
      (mem.member ? ' · สมาชิก ' + mem.member.name + (mem.member_discount_amount ? ' ลด ' + mem.member_discount_pct + '%' : '') + (mem.points_redeemed ? ' แลก ' + mem.points_redeemed + ' แต้ม' : '') + ' +' + mem.points_earned + ' แต้ม' : '') + ' · ' + whName_(wh) + ' · ' + items.filter(function (i) { return !i.slot; }).map(function (i) { return i.item_name + ' ×' + i.qty; }).join(', '));
    delete bill.client_id;
    bill.items = items;
    if (mem.member) bill.member_tier = mem.member.tier;
    return { bill: bill, auto_hidden: autoHidden };
  }, function () { if (slipFile) try { slipFile.setTrashed(true); } catch (e) {} }); // ขายไม่สำเร็จ → ทิ้งรูปที่อัปไว้
  if (clientId && !out.dup) cache.put('cid_' + clientId, out.bill.bill_id, 21600);
  if (slipFile) try { if (out.dup) slipFile.setTrashed(true); else slipFile.setName(out.bill.bill_id + '-slip-' + Date.now() + '.jpg'); } catch (e) {}
  delete out.dup;
  return out;
}

/** อ่านเฉพาะบางคอลัมน์ของทั้งตาราง (มี _row) — ใช้แทน readTable_ เมื่อชีตใหญ่แต่ต้องการไม่กี่ช่อง */
function readCols_(name, cols) {
  const s = sh_(name), last = s.getLastRow();
  if (last < 2) return [];
  const hs = headers_(name), n = last - 1;
  const data = cols.map(function (c) { const i = hs.indexOf(c); return i < 0 ? null : s.getRange(2, i + 1, n, 1).getValues(); });
  const out = [];
  for (let r = 0; r < n; r++) {
    const o = { _row: r + 2 };
    let any = false;
    cols.forEach(function (c, k) { const v = data[k] ? norm_(data[k][r][0]) : ''; o[c] = v; if (v !== '') any = true; });
    if (any) out.push(o);
  }
  return out;
}

/** เวลาขาย: บิลออฟไลน์ใช้เวลาที่ขายจริงในเครื่อง (ถ้าสมเหตุสมผล) ไม่งั้นใช้เวลาตอนบันทึก */
/** เลขบิลแบบ EXYYYYMMDDXXXX — EX = ขายออกบูธ, วันที่ = วันที่ขาย, XXXX = ลำดับบิลของวันนั้น */
const BILL_PREFIX = 'EX';
function newBillId_(sales, datetime, prefix) {
  const day = (prefix || BILL_PREFIX) + str_(datetime).slice(0, 10).replace(/-/g, '');
  let max = 0;
  sales.forEach(function (r) {
    const id = str_(r.bill_id);
    if (id.length === day.length + 4 && id.indexOf(day) === 0) max = Math.max(max, Number(id.slice(day.length)) || 0);
  });
  return day + pad_(max + 1, 4);
}

/**
 * เปลี่ยนเลขบิลเก่า (B0001…) เป็นแบบใหม่ ครั้งเดียว: สำรองไฟล์ชีตก่อน แล้วเรียงตามเวลาขายในแต่ละวัน
 * แก้ใน Sales, SaleItems, หมายเหตุ StockIn (คืนสต็อกจากยกเลิกบิล) และ Logs
 */
function migrateBillIds_() {
  const props = PropertiesService.getScriptProperties();
  const cache = CacheService.getScriptCache();
  if (cache.get('billids_ok_v1') || props.getProperty('billids_ex_v1')) { cache.put('billids_ok_v1', '1', 21600); return; }
  withLock_(function () {
    if (props.getProperty('billids_ex_v1')) return;
    const sales = readTable_('Sales');
    const isNew = function (id) { return new RegExp('^' + BILL_PREFIX + '\\d{12}$').test(id); };
    const old = sales.filter(function (r) { return str_(r.bill_id) && !isNew(str_(r.bill_id)); });
    if (old.length) {
      // สำรองไฟล์ทั้งชีตก่อนแก้
      const file = DriveApp.getFileById(ss_().getId());
      const backup = file.makeCopy(file.getName() + ' — สำรองก่อนเปลี่ยนเลขบิล ' + now_());
      const num = function (id) { const m = String(id).match(/(\d+)$/); return m ? Number(m[1]) : 0; };
      old.sort(function (a, b) { return str_(a.datetime) < str_(b.datetime) ? -1 : str_(a.datetime) > str_(b.datetime) ? 1 : num(a.bill_id) - num(b.bill_id); });
      const map = {};
      const taken = sales.filter(function (r) { return isNew(str_(r.bill_id)); });
      old.forEach(function (r) {
        const id = newBillId_(taken, str_(r.datetime));
        map[str_(r.bill_id)] = id;
        taken.push({ bill_id: id });
      });
      const col = function (name, field, fn) {
        const sh = sh_(name), hs = headers_(name), c = hs.indexOf(field) + 1, n = sh.getLastRow() - 1;
        if (c < 1 || n < 1) return;
        const rg = sh.getRange(2, c, n, 1), vals = rg.getValues();
        let changed = false;
        vals.forEach(function (v) { const nv = fn(v[0]); if (nv !== v[0]) { v[0] = nv; changed = true; } });
        if (changed) rg.setValues(vals);
      };
      const swap = function (v) { const k = str_(v); return map[k] !== undefined ? map[k] : v; };
      col('Sales', 'bill_id', swap);
      col('SaleItems', 'bill_id', swap);
      col('StockIn', 'note', function (v) { return String(v).replace(/(ยกเลิกบิล )(\S+)/, function (m, a, id) { return map[id] ? a + map[id] : m; }); });
      const lh = headers_('Logs'), tt = lh.indexOf('target_type'), ti = lh.indexOf('target_id');
      const ls = sh_('Logs'), ln = ls.getLastRow() - 1;
      if (tt >= 0 && ti >= 0 && ln > 0) {
        const rg = ls.getRange(2, 1, ln, lh.length), vals = rg.getValues();
        let changed = false;
        vals.forEach(function (r) { if (r[tt] === 'บิล' && map[str_(r[ti])]) { r[ti] = map[str_(r[ti])]; changed = true; } });
        if (changed) rg.setValues(vals);
      }
      log_({ display_name: 'ระบบ', username: 'system' }, 'แก้ไข', 'บิล', '', 'เปลี่ยนเลขบิล',
        'เปลี่ยนเลขบิลเป็นแบบ ' + BILL_PREFIX + 'YYYYMMDDXXXX ' + old.length + ' บิล · สำรองไฟล์ไว้ที่ "' + backup.getName() + '" · ' +
        Object.keys(map).slice(0, 300).map(function (k) { return k + '→' + map[k]; }).join(', ') + (old.length > 300 ? ' …' : ''));
    }
    props.setProperty('billids_ex_v1', now_());
  });
  cache.put('billids_ok_v1', '1', 21600);
}

function saleTime_(p) {
  const t = str_(p.sold_at);
  if (!p.offline || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(t)) return now_();
  const nowStr = now_();
  const monthAgo = Utilities.formatDate(new Date(Date.now() - 30 * 86400000), tz_(), 'yyyy-MM-dd HH:mm:ss');
  return t <= nowStr && t >= monthAgo ? t : nowStr;
}

function billOf_(billId) {
  const s = readTable_('Sales').filter(function (r) { return r.bill_id === billId; })[0];
  const items = readTable_('SaleItems').filter(function (r) { return r.bill_id === billId; });
  return Object.assign(cleanSale_(s), { items: items.map(cleanItem_) });
}

function cleanSale_(r) {
  return {
    bill_id: str_(r.bill_id), datetime: str_(r.datetime), event_name: str_(r.event_name), subtotal: num_(r.subtotal),
    discount_type: str_(r.discount_type), discount_value: num_(r.discount_value), discount_amount: num_(r.discount_amount),
    total: num_(r.total), payment_method: str_(r.payment_method), card_ref: str_(r.card_ref), note: str_(r.note), staff: str_(r.staff),
    slip_url: str_(r.slip_url), status: str_(r.status) || 'paid', cancelled_at: str_(r.cancelled_at),
    cancelled_by: str_(r.cancelled_by), cancel_reason: str_(r.cancel_reason), warehouse_id: str_(r.warehouse_id), shop_id: str_(r.shop_id),
    customer_name: str_(r.customer_name), customer_address: str_(r.customer_address), customer_tax_id: normTax_(r.customer_tax_id), customer_branch: str_(r.customer_branch),
    member_id: str_(r.member_id), member_name: str_(r.member_name), member_discount_pct: num_(r.member_discount_pct), member_discount_amount: num_(r.member_discount_amount),
    points_redeemed: num_(r.points_redeemed), points_discount: num_(r.points_discount), points_earned: num_(r.points_earned),
    channel: str_(r.channel), ext_order_no: str_(r.ext_order_no), shipping_fee: num_(r.shipping_fee), pay_ref: str_(r.pay_ref),
    aff_id: str_(r.aff_id), aff_code: str_(r.aff_code), aff_name: str_(r.aff_name), aff_discount_pct: num_(r.aff_discount_pct), aff_discount_amount: num_(r.aff_discount_amount),
    aff_commission_pct: num_(r.aff_commission_pct), aff_commission: num_(r.aff_commission), aff_payout_id: str_(r.aff_payout_id)
  };
}

function cleanItem_(r) {
  return {
    item_id: str_(r.item_id), item_name: str_(r.item_name), qty: num_(r.qty), unit_price: num_(r.unit_price),
    line_total: num_(r.line_total), package_id: str_(r.package_id), package_set_no: r.package_set_no === '' ? '' : num_(r.package_set_no), slot: str_(r.slot)
  };
}

/** บิลตามช่วงวันที่ (from–to รวมทั้งสองวัน รูปแบบ yyyy-MM-dd) ถ้าไม่ระบุ = วันนี้ */
function todaySales_(p, user) {
  // พนักงานขายดูได้เฉพาะบิลของวันนี้ (ไว้ยกเลิกบิล) แอดมินเลือกช่วงวันที่ได้
  const admin = isAdmin_(user);
  const from = admin ? (str_(p.from) || str_(p.date) || today_()) : today_();
  const to = admin ? (str_(p.to) || from) : from;
  if (to < from) throw new Error('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
  const day = from;
  const bills = readTable_('Sales').filter(function (r) { const d = str_(r.datetime).slice(0, 10); return d >= from && d <= to; }).map(cleanSale_);
  const ids = {};
  bills.forEach(function (b) { b.items = []; ids[b.bill_id] = b; });
  readTable_('SaleItems').forEach(function (r) { if (ids[r.bill_id]) ids[r.bill_id].items.push(cleanItem_(r)); });
  readTable_('Shipments').forEach(function (r) { if (ids[str_(r.bill_id)]) ids[str_(r.bill_id)].ship = shipPublic_(r); });
  bills.reverse();
  return { date: day, from: from, to: to, bills: bills };
}

/** ใส่ข้อมูลลูกค้าในบิล (ใช้กับใบเสร็จเต็มรูป A5): { bill_id, customer_name, customer_address, customer_tax_id, customer_branch } */
function setBillCustomer_(p, user) {
  const billId = str_(p.bill_id);
  const taxId = str_(p.customer_tax_id).replace(/[\s-]/g, '');
  if (taxId && !/^\d{13}$/.test(taxId)) throw new Error('เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก');
  return withLock_(function () {
    const r = readTable_('Sales').filter(function (x) { return str_(x.bill_id) === billId; })[0];
    if (!r) throw new Error('ไม่พบบิล ' + billId);
    const patch = { customer_name: str_(p.customer_name), customer_address: str_(p.customer_address), customer_tax_id: taxId, customer_branch: str_(p.customer_branch) };
    const before = { customer_name: str_(r.customer_name), customer_address: str_(r.customer_address), customer_tax_id: str_(r.customer_tax_id), customer_branch: str_(r.customer_branch) };
    if (JSON.stringify(before) !== JSON.stringify(patch)) {
      updateRow_('Sales', r._row, patch);
      log_(user, 'แก้ไข', 'บิล', billId, patch.customer_name || '-', 'ข้อมูลลูกค้าในใบเสร็จเต็มรูป' + (patch.customer_tax_id ? ' · เลขภาษี ' + patch.customer_tax_id : ''));
    }
    return { bill: cleanSale_(Object.assign({}, r, patch)) };
  });
}

/**
 * ยกเลิกบิล: ต้องพิมพ์ชื่อผู้ใช้ของตัวเองยืนยัน + ใส่เหตุผล
 * คืนสินค้าเข้าสต็อกทุกรายการ (รวมสินค้าในแพ็กเกจ) และบันทึกสถานะ/เหตุผลไว้ในบิล
 */
function cancelBill_(p, user) {
  const billId = str_(p.bill_id);
  const reason = str_(p.reason);
  if (str_(p.username).toLowerCase() !== str_(user.username).toLowerCase()) throw new Error('ชื่อผู้ใช้ไม่ตรงกับบัญชีที่เข้าสู่ระบบอยู่');
  if (!reason) throw new Error('กรุณาใส่สาเหตุที่ยกเลิก');
  return withLock_(function () { return cancelBillCore_(billId, reason, user, false); });
}
/** ยกเลิกบิล + คืนสต็อก (เรียกใน lock) · system = ระบบยกเลิกเอง เช่น ออเดอร์ LINE ถูกยกเลิก */
function cancelBillCore_(billId, reason, user, system) {
  {
    const bill = readTable_('Sales').filter(function (r) { return str_(r.bill_id) === billId; })[0];
    if (!bill) throw new Error('ไม่พบบิล ' + billId);
    if (str_(bill.status) === 'cancelled') { if (system) return null; throw new Error('บิลนี้ถูกยกเลิกไปแล้ว'); }
    if (!system && !isAdmin_(user) && str_(bill.datetime).slice(0, 10) !== today_()) throw new Error('พนักงานขายยกเลิกได้เฉพาะบิลของวันนี้');
    const items = readTable_('SaleItems').filter(function (r) { return str_(r.bill_id) === billId; });
    const wh = str_(bill.warehouse_id) || defaultWarehouse_();
    const idx = stockIndex_(wh);
    const back = {};
    items.forEach(function (r) {
      if (str_(r.package_id) && !str_(r.slot)) return; // แถวหัวแพ็กเกจ ไม่ใช่สินค้าจริง
      const id = str_(r.item_id);
      if (!idx[id] || idx[id].has_variants) return;     // สินค้าถูกลบไปแล้ว
      back[id] = (back[id] || 0) + num_(r.qty);
    });
    const ids = Object.keys(back);
    ids.forEach(function (id) { changeStock_(idx, id, back[id]); });
    if (ids.length) {
      flushStock_(idx, user);
      const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
      const when = now_();
      appendRows_('StockIn', ids.map(function (id, i) {
        return { stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: str_(bill.event_name), item_id: id, qty: back[id], note: 'คืนสต็อกจากยกเลิกบิล ' + billId + ' · ' + reason, staff: user.display_name, warehouse_id: wh, ref: billId };
      }));
    }
    const patch = { status: 'cancelled', cancelled_at: now_(), cancelled_by: user.display_name, cancel_reason: reason };
    if (str_(bill.member_id)) {
      const m = readTable_('Members').filter(function (x) { return str_(x.member_id) === str_(bill.member_id); })[0];
      if (m) applyMemberSale_(m, cleanSale_(bill), user, -1, reason);
    }
    updateRow_('Sales', bill._row, patch);
    log_(user, 'ยกเลิกบิล', 'บิล', billId, '', 'สาเหตุ: ' + reason + ' · ยอด ' + num_(bill.total) + ' ฿ · คืนสต็อก ' +
      (ids.map(function (id) { return idx[id].name + ' +' + back[id]; }).join(', ') || '-'));
    return { bill: Object.assign(cleanSale_(Object.assign({}, bill, patch)), { items: items.map(cleanItem_) }) };
  }
}

/** ส่งรูปสลิปของบิลกลับมาเป็น base64 ให้แอดมินดูในแอปได้ (ไฟล์ใน Drive ไม่ได้แชร์สาธารณะ) */
/** รูปสลิปสำหรับแนบท้ายใบเสร็จ A5 — แอดมินได้ทุกบิล · พนักงานขายได้เฉพาะบิลของวันนี้ */
function getBillSlip_(p, user) {
  if (!isAdmin_(user)) {
    const bill = readTable_('Sales').filter(function (r) { return str_(r.bill_id) === str_(p.bill_id); })[0];
    if (!bill || str_(bill.datetime).slice(0, 10) !== now_().slice(0, 10)) throw new Error('ดูสลิปย้อนหลังได้เฉพาะแอดมิน');
  }
  return getSlip_(p);
}
function getSlip_(p) {
  const bill = readTable_('Sales').filter(function (r) { return str_(r.bill_id) === str_(p.bill_id); })[0];
  if (!bill) throw new Error('ไม่พบบิล');
  const m = str_(bill.slip_url).match(/\/d\/([^/]+)/);
  if (!m) throw new Error('บิลนี้ไม่มีรูปสลิป');
  let blob;
  try { blob = DriveApp.getFileById(m[1]).getBlob(); }
  catch (e) { throw new Error('เปิดไฟล์สลิปใน Drive ไม่ได้: ' + (e && e.message ? e.message : e)); }
  return { bill_id: str_(bill.bill_id), mime: blob.getContentType() || 'image/jpeg', data: Utilities.base64Encode(blob.getBytes()), url: str_(bill.slip_url) };
}

/** ส่งรูปสินค้า/รูป QR (เฉพาะไฟล์ในโฟลเดอร์รูปของระบบ) กลับเป็น base64 — ใช้เมื่อเปิดลิงก์สาธารณะของ Drive ไม่ได้ */
function getImage_(p) {
  const m = str_(p.url).match(/\/d\/([\w-]{20,})|[?&]id=([\w-]{20,})/);
  if (!m) throw new Error('ลิงก์รูปไม่ถูกต้อง');
  const file = DriveApp.getFileById(m[1] || m[2]);
  const folderId = imageFolder_().getId();
  let inFolder = false;
  const parents = file.getParents();
  while (parents.hasNext()) if (parents.next().getId() === folderId) inFolder = true;
  if (!inFolder) throw new Error('ไม่อนุญาตให้เปิดไฟล์นี้');
  const blob = file.getBlob();
  return { mime: blob.getContentType() || 'image/png', data: Utilities.base64Encode(blob.getBytes()) };
}

/* ---------------- Admin ---------------- */

function getAdminData_() {
  const data = JSON.parse(JSON.stringify(cachedCatalog_(true)));
  data.users = readTable_('Users').map(function (u) { return Object.assign(publicUser_(u), { first_th: str_(u.first_th), last_th: str_(u.last_th), phone: normPhone_(u.phone) }); });
  data.server_version = SERVER_VERSION;
  return data;
}

function updateUser_(p, admin) {
  return withLock_(function () {
    const u = readTable_('Users').filter(function (x) { return x.user_id === str_(p.user_id); })[0];
    if (!u) throw new Error('ไม่พบผู้ใช้');
    const patch = {};
    // แอดมินแก้บัญชีของมาสเตอร์ไม่ได้ และตั้งใครเป็นมาสเตอร์ไม่ได้
    if (u.role === 'master' && !isMaster_(admin)) throw new Error('แก้ไขบัญชีมาสเตอร์ได้เฉพาะมาสเตอร์');
    if (p.role) {
      if (['master', 'admin', 'seller'].indexOf(p.role) < 0) throw new Error('role ไม่ถูกต้อง');
      if (p.role === 'master' && !isMaster_(admin)) throw new Error('ตั้งเป็นมาสเตอร์ได้เฉพาะมาสเตอร์');
      if (u.user_id === admin.user_id && p.role !== admin.role) throw new Error('เปลี่ยนสิทธิ์ของตัวเองไม่ได้');
      patch.role = p.role;
    }
    if (p.status) {
      if (['active', 'pending', 'disabled'].indexOf(p.status) < 0) throw new Error('สถานะไม่ถูกต้อง');
      if (u.user_id === admin.user_id && p.status !== 'active') throw new Error('ปิดบัญชีตัวเองไม่ได้');
      patch.status = p.status;
    }
    // ชื่อ / สกุล / เบอร์โทร ของพนักงาน (แอดมินแก้ให้ได้)
    if (p.first_th !== undefined) patch.first_th = str_(p.first_th).trim().slice(0, 60);
    if (p.last_th !== undefined) patch.last_th = str_(p.last_th).trim().slice(0, 60);
    if (p.phone !== undefined) { patch.phone = str_(p.phone).replace(/[^\d+]/g, ''); if (patch.phone && !/^\+?\d{9,12}$/.test(patch.phone)) throw new Error('เบอร์โทรไม่ถูกต้อง'); }
    if (p.first_th !== undefined || p.last_th !== undefined || p.phone !== undefined) patch.profile_updated_at = now_();
    if (p.pin) {
      if (!/^\d{4,6}$/.test(str_(p.pin))) throw new Error('PIN ต้องเป็นตัวเลข 4–6 หลัก');
      patch.salt = Utilities.getUuid();
      patch.pin_hash = hash_(str_(p.pin), patch.salt);
    }
    updateRow_('Users', u._row, patch);
    CacheService.getScriptCache().remove('usr_' + u.user_id);
    if ((patch.status && patch.status !== 'active') || (patch.pin_hash && u.user_id !== admin.user_id)) revokeSessions_(u.user_id); // รีเซ็ต PIN = ออกจากระบบทุกเครื่อง
    const what = [];
    if (patch.role && patch.role !== u.role) what.push('สิทธิ์: ' + (ROLE_LABEL[patch.role] || patch.role));
    if (patch.status && patch.status !== u.status) what.push(patch.status === 'active' ? (u.status === 'pending' ? 'อนุมัติ' : 'เปิดบัญชี') : patch.status === 'disabled' ? (u.status === 'pending' ? 'ไม่อนุมัติ' : 'ปิดบัญชี') : patch.status);
    if (patch.pin_hash) what.push('รีเซ็ต PIN');
    ['first_th', 'last_th', 'phone'].forEach(function (k) { if (patch[k] !== undefined && patch[k] !== str_(u[k]).replace(/^'/, '')) what.push({ first_th: 'ชื่อ', last_th: 'สกุล', phone: 'เบอร์' }[k] + ': ' + (str_(u[k]) || '-') + ' → ' + (patch[k] || '-')); });
    if (what.length) log_(admin, 'แก้ไข', 'พนักงาน', u.user_id, u.display_name, what.join(' · '));
    const nu = Object.assign({}, u, patch);
    return { user: Object.assign(publicUser_(nu), { first_th: str_(nu.first_th), last_th: str_(nu.last_th), phone: normPhone_(nu.phone) }) };
  });
}

function revokeSessions_(userId) {
  const s = sh_('Sessions');
  const rows = readTable_('Sessions').filter(function (r) { return r.user_id === userId; });
  rows.reverse().forEach(function (r) {
    forgetToken_(r.token);
    s.deleteRow(r._row);
  });
  return rows.length;
}

/** เปิด/ปิดขายสินค้าหลายรายการพร้อมกัน: { ids: [product_id...], active: true/false } */
/** เปิดขาย / ซ่อนแพ็กเกจหลายอันพร้อมกัน { ids, active } */
function setPackagesActive_(p, user) {
  const ids = (p.ids || []).map(str_).filter(String);
  if (!ids.length) throw new Error('ยังไม่ได้เลือกแพ็กเกจ');
  const active = p.active === true || String(p.active) === 'true';
  return withLock_(function () {
    const want = {}; ids.forEach(function (id) { want[id] = true; });
    const changed = readTable_('Packages').filter(function (r) { return want[str_(r.package_id)] && bool_(r.active) !== active; });
    changed.forEach(function (r) { updateRow_('Packages', r._row, { active: active }); });
    if (changed.length) {
      catalogChanged_();
      log_(user, 'แก้ไข', 'แพ็กเกจ', changed.map(function (r) { return r.package_id; }).join(','), changed.length + ' รายการ', (active ? 'เปิดขาย: ' : 'ซ่อน: ') + changed.map(function (r) { return r.name; }).join(', '));
    }
    return { changed: changed.length };
  });
}
function setProductsActive_(p, user) {
  const ids = (p.ids || []).map(str_).filter(String);
  if (!ids.length) throw new Error('ยังไม่ได้เลือกสินค้า');
  const active = p.active === true || String(p.active) === 'true';
  return withLock_(function () {
    const want = {};
    ids.forEach(function (id) { want[id] = true; });
    const rows = readTable_('Products').filter(function (r) { return want[str_(r.product_id)]; });
    if (!rows.length) throw new Error('ไม่พบสินค้า');
    const changed = rows.filter(function (r) { return bool_(r.active) !== active; });
    changed.forEach(function (r) { updateRow_('Products', r._row, { active: active }); });
    if (changed.length) {
      catalogChanged_();
      log_(user, 'แก้ไข', 'สินค้า', changed.map(function (r) { return r.product_id; }).join(','),
        changed.length + ' รายการ', (active ? 'เปิดขาย: ' : 'ปิดขาย: ') + changed.map(function (r) { return r.name; }).join(', '));
    }
    return { changed: changed.length, ids: changed.map(function (r) { return str_(r.product_id); }) };
  });
}

function saveProduct_(p, user) {
  const name = str_(p.name);
  if (!name) throw new Error('กรุณาใส่ชื่อสินค้า');
  return withLock_(function () {
    const rows = readTable_('Products');
    const sku = str_(p.sku);
    const id = str_(p.product_id);
    if (sku && rows.some(function (r) { return str_(r.sku) === sku && str_(r.product_id) !== id; })) throw new Error('SKU นี้ถูกใช้แล้ว');
    const obj = {
      sku: sku, name: name, category: str_(p.category), subcategory: str_(p.subcategory), unit: str_(p.unit),
      price: num_(p.price), cost: num_(p.cost), description: str_(p.description), image_url: str_(p.image_url),
      active: p.active !== false, pack_of: str_(p.pack_of), pack_qty: str_(p.pack_of) ? Math.round(num_(p.pack_qty)) : ''
    };
    // น้ำหนักต่อชิ้น (กรัม) ไว้คำนวณค่าส่ง · เครื่องรุ่นเก่าที่ไม่ส่งมา = ไม่แตะค่าเดิม
    if (p.weight_g !== undefined) obj.weight_g = num_(p.weight_g) > 0 ? Math.round(num_(p.weight_g) * 10) / 10 : '';
    // สินค้าแบบกล่อง/แพ็ก: บรรจุสินค้าหน่วยย่อย (สินค้าธรรมดาที่ไม่มีไซซ์/สี และไม่ใช่กล่องเอง) กี่ชิ้น
    if (obj.pack_of) {
      const child = rows.filter(function (x) { return str_(x.product_id) === obj.pack_of; })[0];
      if (!child) throw new Error('ไม่พบสินค้าหน่วยย่อยที่บรรจุ');
      if (obj.pack_of === id) throw new Error('สินค้าบรรจุตัวเองไม่ได้');
      if (bool_(child.has_variants)) throw new Error('สินค้าหน่วยย่อยต้องไม่มีไซซ์/สี');
      if (str_(child.pack_of)) throw new Error(str_(child.name) + ' เป็นสินค้าแบบกล่องอยู่แล้ว เลือกสินค้าหน่วยย่อยแทน');
      if (id && rows.some(function (x) { return str_(x.pack_of) === id; })) throw new Error('สินค้านี้ถูกใช้เป็นหน่วยย่อยของกล่องอื่นอยู่ จึงเป็นกล่องไม่ได้');
      if (!(obj.pack_qty >= 2)) throw new Error('จำนวนที่บรรจุต้องตั้งแต่ 2 ขึ้นไป');
    }
    if (id) {
      const r = rows.filter(function (x) { return str_(x.product_id) === id; })[0];
      if (!r) throw new Error('ไม่พบสินค้า');
      updateRow_('Products', r._row, obj);
      catalogChanged_();
      const d = diff_(r, obj);
      if (d) log_(user, 'แก้ไข', 'สินค้า', id, name, d);
      return { product_id: id };
    }
    obj.product_id = nextId_(rows, 'product_id', 'P', 3);
    obj.has_variants = false;
    obj.stock_qty = 0;
    appendRow_('Products', obj);
    catalogChanged_();
    log_(user, 'เพิ่ม', 'สินค้า', obj.product_id, name, diff_(null, obj));
    return { product_id: obj.product_id };
  });
}

function saveVariant_(p, user) {
  return withLock_(function () {
    const productId = str_(p.product_id);
    const prod = readTable_('Products').filter(function (x) { return str_(x.product_id) === productId; })[0];
    if (!prod) throw new Error('ไม่พบสินค้าหลัก');
    const rows = readTable_('Variants');
    const id = str_(p.variant_id);
    const obj = {
      product_id: productId, sku: str_(p.sku), size: str_(p.size), color: str_(p.color),
      price: p.price === '' || p.price === null || p.price === undefined ? '' : num_(p.price),
      cost: p.cost === '' || p.cost === null || p.cost === undefined ? '' : num_(p.cost),
      image_url: str_(p.image_url), active: p.active !== false
    };
    if (!obj.size && !obj.color) throw new Error('กรุณาใส่ไซซ์หรือสี');
    if (obj.sku && rows.some(function (r) { return str_(r.sku) === obj.sku && str_(r.variant_id) !== id; })) throw new Error('SKU นี้ถูกใช้แล้ว');
    let vid = id;
    const label = str_(prod.name) + ' ' + [obj.size, obj.color].filter(String).join('/');
    if (id) {
      const r = rows.filter(function (x) { return str_(x.variant_id) === id; })[0];
      if (!r) throw new Error('ไม่พบตัวเลือก');
      updateRow_('Variants', r._row, obj);
      const d = diff_(r, obj);
      if (d) log_(user, 'แก้ไข', 'ไซซ์/สี', id, label, d);
    } else {
      vid = nextId_(rows, 'variant_id', 'V', 3);
      obj.variant_id = vid;
      obj.stock_qty = 0;
      appendRow_('Variants', obj);
      log_(user, 'เพิ่ม', 'ไซซ์/สี', vid, label, diff_(null, obj));
    }
    if (!bool_(prod.has_variants)) updateRow_('Products', prod._row, { has_variants: true });
    catalogChanged_();
    return { variant_id: vid };
  });
}

function savePackage_(p, user) {
  const name = str_(p.name);
  if (!name) throw new Error('กรุณาใส่ชื่อแพ็กเกจ');
  const totalQty = Math.max(0, Math.round(num_(p.total_qty)));
  if (!totalQty) throw new Error('กรุณาใส่จำนวนชิ้นทั้งหมดในแพ็กเกจ');
  const fixedMap = {};
  (p.fixed || []).forEach(function (f) {
    const id = str_(f && f.id), q = Math.round(num_(f && f.qty));
    if (id && q > 0) fixedMap[id] = (fixedMap[id] || 0) + q;
  });
  const fixed = Object.keys(fixedMap).map(function (id) { return { id: id, qty: fixedMap[id] }; });
  const pool = (p.pool || []).map(str_).filter(String).filter(function (v, i, a) { return a.indexOf(v) === i; });
  const fixedQty = fixed.reduce(function (a, f) { return a + f.qty; }, 0);
  if (fixedQty > totalQty) throw new Error('สินค้าติดแพ็กเกจ (' + fixedQty + ' ชิ้น) มากกว่าจำนวนชิ้นทั้งหมด (' + totalQty + ')');
  if (fixedQty < totalQty && !pool.length) throw new Error('ต้องให้ลูกค้าเลือกเองอีก ' + (totalQty - fixedQty) + ' ชิ้น กรุณาติ๊กสินค้าที่ให้เลือกอย่างน้อย 1 รายการ');
  if (!fixed.length && !pool.length) throw new Error('แพ็กเกจต้องมีสินค้าอย่างน้อย 1 ชิ้น');
  return withLock_(function () {
    const idx = stockIndex_();
    fixed.concat(pool.map(function (i) { return { id: i }; })).forEach(function (f) { if (!idx[f.id]) throw new Error('ไม่พบสินค้า ' + f.id); });
    const rows = readTable_('Packages');
    let id = str_(p.package_id);
    const obj = { name: name, price: num_(p.price), description: str_(p.description), image_url: str_(p.image_url), active: p.active !== false, total_qty: totalQty, lock_fixed: p.lock_fixed === true };
    const nm = function (i) { return idx[i] ? idx[i].name : i; };
    const contents = function (fx, pl) { return 'ติดแพ็กเกจ: ' + (fx.map(function (f) { return nm(f.id) + '×' + f.qty; }).join(', ') || '-') + ' · ให้เลือก: ' + (pl.map(nm).join(', ') || '-'); };
    let logDetail;
    if (id) {
      const r = rows.filter(function (x) { return str_(x.package_id) === id; })[0];
      if (!r) throw new Error('ไม่พบแพ็กเกจ');
      const old = loadPackages_().filter(function (k) { return k.package_id === id; })[0];
      updateRow_('Packages', r._row, obj);
      const d = [diff_(r, obj)];
      if (old && contents(old.fixed, old.pool) !== contents(fixed, pool)) d.push(contents(old.fixed, old.pool) + ' → ' + contents(fixed, pool));
      logDetail = ['แก้ไข', d.filter(String).join(' · ')];
    } else {
      id = nextId_(rows, 'package_id', 'PK', 3);
      obj.package_id = id;
      appendRow_('Packages', obj);
      logDetail = ['เพิ่ม', [diff_(null, obj), contents(fixed, pool)].filter(String).join(' · ')];
    }
    if (logDetail[1]) log_(user, logDetail[0], 'แพ็กเกจ', id, name, logDetail[1]);
    const s = sh_('PackageSlots');
    readTable_('PackageSlots').filter(function (r) { return str_(r.package_id) === id; }).reverse().forEach(function (r) { s.deleteRow(r._row); });
    appendRows_('PackageSlots', fixed.map(function (f) { return { package_id: id, slot: 'ติดเซต', kind: 'fixed', qty: f.qty, allowed_items: f.id, lines: 1 }; })
      .concat(pool.length ? [{ package_id: id, slot: 'เลือก', kind: 'pool', qty: 0, allowed_items: pool.join(','), lines: 1 }] : []));
    catalogChanged_();
    return { package_id: id };
  });
}

/** จัดการหมวด/หมวดย่อย (แอดมิน): { categories: [..], subcategories: [..], renames: { category: {เก่า: ใหม่}, subcategory: {...} } }
 *  ใหม่ = '' → สินค้าที่ใช้ชื่อเก่าจะไม่มีหมวด · เปลี่ยนชื่อ = แก้ในสินค้าทุกตัวที่ใช้ */
function saveCategories_(p, user) {
  const clean = function (a) { const out = []; (a || []).forEach(function (x) { x = str_(x).replace(/,/g, ' ').trim(); if (x && out.indexOf(x) < 0) out.push(x); }); return out; };
  const cats = clean(p.categories), subs = clean(p.subcategories);
  const rn = p.renames || {};
  return withLock_(function () {
    const rows = readTable_('Products');
    let changed = 0;
    rows.forEach(function (r) {
      const o = {};
      ['category', 'subcategory'].forEach(function (k) {
        const m = rn[k] || {}, cur = str_(r[k]);
        if (cur && Object.prototype.hasOwnProperty.call(m, cur)) o[k] = str_(m[cur]).replace(/,/g, ' ').trim();
      });
      if (Object.keys(o).length && diff_(r, o)) { updateRow_('Products', r._row, o); changed++; }
    });
    const st = readTable_('Settings'), before = settingsMap_();
    const put = function (k, v) { const rs = st.filter(function (x) { return x.key === k; }); if (rs.length) rs.forEach(function (r) { updateRow_('Settings', r._row, { value: v }); }); else appendRow_('Settings', { key: k, value: v }); };
    put('categories', cats.join(',')); put('subcategories', subs.join(','));
    catalogChanged_();
    const ren = ['category', 'subcategory'].map(function (k) { return Object.keys(rn[k] || {}).map(function (a) { return a + ' → ' + (str_(rn[k][a]) || '(ไม่มีหมวด)'); }).join(', '); }).filter(String).join(' · ');
    log_(user, 'แก้ไข', 'ตั้งค่า', '', 'หมวดสินค้า', 'หมวด: ' + str_(before.categories) + ' → ' + cats.join(',') + ' | หมวดย่อย: ' + str_(before.subcategories) + ' → ' + subs.join(',') + (ren ? ' | เปลี่ยนในสินค้า: ' + ren + ' (' + changed + ' รายการ)' : ''));
    return { settings: settingsMap_(), changed: changed };
  });
}
function saveSettings_(p, user) {
  const allowed = Object.keys(DEFAULT_SETTINGS);
  Object.keys(p || {}).forEach(function (k) {
    if (!/^sess_(idle|max)_/.test(k)) return;
    const v = Number(p[k]), idle = /^sess_idle_/.test(k);
    if (!(v > 0) || (idle && (v < 1 || v > 340 || v % 1)) || (!idle && v > 720)) throw new Error(idle ? 'เวลาไม่ได้ใช้งานต้องเป็น 1–340 นาที' : 'เวลาเข้าสู่ระบบสูงสุดต้องไม่เกิน 720 ชั่วโมง');
  });
  return withLock_(function () {
    const rows = readTable_('Settings');
    const before = settingsMap_();
    const changed = {};
    Object.keys(p || {}).forEach(function (k) { if (allowed.indexOf(k) >= 0 && str_(before[k]) !== str_(p[k])) changed[k] = str_(p[k]); });
    const d = diff_(before, changed);
    if (d) log_(user, 'แก้ไข', 'ตั้งค่า', '', '', d);
    Object.keys(p || {}).forEach(function (k) {
      if (allowed.indexOf(k) < 0) return;
      const rs = rows.filter(function (x) { return x.key === k; });
      if (rs.length) rs.forEach(function (r) { updateRow_('Settings', r._row, { value: str_(p[k]) }); });
      else appendRow_('Settings', { key: k, value: str_(p[k]) });
    });
    CacheService.getScriptCache().remove('sess_pol');
    if ('sess_lock_on' in (p || {})) log_(user, 'แก้ไข', 'ตั้งค่า', 'sess_lock_on', 'ล็อกหน้าจออัตโนมัติ', str_(p.sess_lock_on) === '1' ? 'เปิด' : 'ปิด');
    catalogChanged_();
    return { settings: settingsMap_() };
  });
}

/* ---------------- Requisitions (ใบเบิก) ---------------- */

/**
 * items: [{ item_id (ว่าง = รายการพิมพ์เอง ไม่ตัด/เพิ่มสต็อก), name, unit, qty_req, qty_recv, note }]
 * สินค้าในระบบจะเพิ่มสต็อกตาม "จำนวนที่ได้รับ" (ถ้าไม่ใส่ ใช้ "จำนวนขอเบิก")
 */
function createRequisition_(p, user) {
  const raw = (p.items || []).filter(function (it) { return it && (str_(it.item_id) || str_(it.name)); });
  if (!raw.length) throw new Error('ใบเบิกต้องมีอย่างน้อย 1 รายการ');
  const activity = str_(p.activity);
  if (!activity) throw new Error('กรุณาใส่ชื่อกิจกรรม / งาน');
  const wh = validWh_(p.warehouse_id);
  return withLock_(function () {
    const idx = stockIndex_(wh);
    const items = raw.map(function (it) {
      const id = str_(it.item_id);
      const o = {
        item_id: id, name: str_(it.name), unit: str_(it.unit),
        qty_req: it.qty_req === '' || it.qty_req === null || it.qty_req === undefined ? '' : Math.round(num_(it.qty_req)),
        qty_recv: it.qty_recv === '' || it.qty_recv === null || it.qty_recv === undefined ? '' : Math.round(num_(it.qty_recv)),
        note: str_(it.note)
      };
      if (id) {
        const s = idx[id];
        if (!s) throw new Error('ไม่พบสินค้า ' + id);
        if (s.has_variants) throw new Error('สินค้า ' + s.name + ' ต้องเลือกไซซ์/สี');
        o.name = s.name;
        if (!o.unit) o.unit = s.sheet === 'Products' ? str_(s.product.unit) : '';
        o.qty_in = o.qty_recv !== '' ? o.qty_recv : num_(o.qty_req);
        if (o.qty_in < 0) throw new Error('จำนวนต้องไม่ติดลบ');
      }
      return o;
    });
    const reqId = nextId_(readTable_('Requisitions'), 'req_id', 'RQ', 4);
    const when = now_();
    const stockRows = [];
    items.forEach(function (o) {
      if (!o.item_id || !o.qty_in) return;
      o.stock_after = changeStock_(idx, o.item_id, o.qty_in);
      stockRows.push(o);
    });
    if (stockRows.length) {
      flushStock_(idx, user);
      const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
      appendRows_('StockIn', stockRows.map(function (o, i) {
        return { stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: activity, item_id: o.item_id, qty: o.qty_in, note: 'ใบเบิก ' + reqId + (o.note ? ' · ' + o.note : ''), staff: user.display_name, warehouse_id: wh, ref: reqId };
      }));
    }
    const req = {
      req_id: reqId, created_at: when, doc_date: str_(p.doc_date) || today_(), department: str_(p.department),
      activity: activity, requester: str_(p.requester) || user.display_name, note: str_(p.note), created_by: user.display_name, warehouse_id: wh
    };
    appendRow_('Requisitions', Object.assign({}, req, { items_json: JSON.stringify(items) }));
    // lot / วันหมดอายุ ที่กรอกในใบเบิก → บันทึกเป็น lot ของสินค้า
    (p.items || []).forEach(function (o) { if (str_(o.lot_no) || str_(o.exp_date)) upsertLot_({ item_id: o.item_id, lot_no: o.lot_no, exp_date: o.exp_date, source: reqId }, user); });
    req.warehouse_name = whName_(wh);
    log_(user, 'เบิกสินค้า', 'ใบเบิก', reqId, activity, 'เข้า' + whName_(wh) + ' · ' + items.map(function (o) {
      return o.name + ' ' + (o.qty_recv !== '' ? o.qty_recv : o.qty_req) + (o.unit ? ' ' + o.unit : '');
    }).join(', '));
    req.items = items;
    return { requisition: req };
  });
}

function listRequisitions_(p) {
  const rows = readTable_('Requisitions');
  return {
    requisitions: rows.slice(-Math.min(500, num_(p.limit) || 100)).reverse().map(function (r) {
      let items = [];
      try { items = JSON.parse(str_(r.items_json) || '[]'); } catch (e) {}
      return {
        req_id: str_(r.req_id), created_at: str_(r.created_at), doc_date: str_(r.doc_date).slice(0, 10), department: str_(r.department),
        activity: str_(r.activity), requester: str_(r.requester), note: str_(r.note), created_by: str_(r.created_by), items: items,
        warehouse_id: str_(r.warehouse_id), warehouse_name: r.warehouse_id ? whName_(str_(r.warehouse_id)) : ''
      };
    })
  };
}

/* ---------------- Delete ---------------- */

/** เอาสินค้าที่ถูกลบออกจากช่องของทุกแพ็กเกจ คืนชื่อแพ็กเกจที่ได้รับผลกระทบ */
function scrubSlots_(ids) {
  const names = {};
  readTable_('Packages').forEach(function (k) { names[str_(k.package_id)] = str_(k.name); });
  const affected = [];
  readTable_('PackageSlots').forEach(function (r) {
    const items = str_(r.allowed_items).split(',').map(function (x) { return x.trim(); }).filter(String);
    const keep = items.filter(function (x) { return ids.indexOf(x) < 0; });
    if (keep.length === items.length) return;
    updateRow_('PackageSlots', r._row, { allowed_items: keep.join(',') });
    const n = names[str_(r.package_id)] || str_(r.package_id);
    if (affected.indexOf(n) < 0) affected.push(n);
  });
  return affected;
}

function deleteProduct_(p, user) {
  return withLock_(function () {
    const id = str_(p.product_id);
    const r = readTable_('Products').filter(function (x) { return str_(x.product_id) === id; })[0];
    if (!r) throw new Error('ไม่พบสินค้า');
    const vars = readTable_('Variants').filter(function (v) { return str_(v.product_id) === id; });
    const vs = sh_('Variants');
    vars.slice().reverse().forEach(function (v) { vs.deleteRow(v._row); });
    sh_('Products').deleteRow(r._row);
    const affected = scrubSlots_([id].concat(vars.map(function (v) { return str_(v.variant_id); })));
    catalogChanged_();
    const stock = bool_(r.has_variants) ? vars.reduce(function (a, v) { return a + num_(v.stock_qty); }, 0) : num_(r.stock_qty);
    log_(user, 'ลบ', 'สินค้า', id, str_(r.name), [
      r.sku ? 'SKU ' + r.sku : '', 'ราคา ' + num_(r.price), 'สต็อกตอนลบ ' + stock,
      vars.length ? 'ไซซ์/สี ' + vars.map(function (v) { return [str_(v.size), str_(v.color)].filter(String).join('/'); }).join(', ') : '',
      affected.length ? 'เอาออกจากแพ็กเกจ ' + affected.join(', ') : ''
    ].filter(String).join(' · '));
    return { deleted: id, packages: affected };
  });
}

function deleteVariant_(p, user) {
  return withLock_(function () {
    const id = str_(p.variant_id);
    const r = readTable_('Variants').filter(function (x) { return str_(x.variant_id) === id; })[0];
    if (!r) throw new Error('ไม่พบตัวเลือก');
    sh_('Variants').deleteRow(r._row);
    const prod = readTable_('Products').filter(function (x) { return str_(x.product_id) === str_(r.product_id); })[0];
    const left = readTable_('Variants').filter(function (v) { return str_(v.product_id) === str_(r.product_id); }).length;
    if (prod && !left) updateRow_('Products', prod._row, { has_variants: false, stock_qty: 0 });
    const affected = scrubSlots_([id]);
    catalogChanged_();
    log_(user, 'ลบ', 'ไซซ์/สี', id, (prod ? str_(prod.name) + ' ' : '') + [str_(r.size), str_(r.color)].filter(String).join('/'),
      [r.sku ? 'SKU ' + r.sku : '', 'สต็อกตอนลบ ' + num_(r.stock_qty), affected.length ? 'เอาออกจากแพ็กเกจ ' + affected.join(', ') : ''].filter(String).join(' · '));
    return { deleted: id, packages: affected };
  });
}

function deletePackage_(p, user) {
  return withLock_(function () {
    const id = str_(p.package_id);
    const r = readTable_('Packages').filter(function (x) { return str_(x.package_id) === id; })[0];
    if (!r) throw new Error('ไม่พบแพ็กเกจ');
    const s = sh_('PackageSlots');
    readTable_('PackageSlots').filter(function (x) { return str_(x.package_id) === id; }).reverse().forEach(function (x) { s.deleteRow(x._row); });
    sh_('Packages').deleteRow(r._row);
    catalogChanged_();
    log_(user, 'ลบ', 'แพ็กเกจ', id, str_(r.name), 'ราคา ' + num_(r.price));
    return { deleted: id };
  });
}

/* ---------------- Stock count ---------------- */

/**
 * counts: [{ item_id, system_qty (สต็อกในระบบตอนเริ่มนับ), counted }]
 * ปรับสต็อกตามส่วนต่าง (นับได้ − ระบบตอนนับ) ถ้าระหว่างนับมีการขาย ยอดขายนั้นจะยังถูกหักอยู่
 */
function stockCount_(p, user) {
  const counts = (p.counts || []).filter(function (c) { return c && c.item_id !== undefined && c.counted !== '' && c.counted !== null; });
  if (!counts.length) throw new Error('ยังไม่ได้นับสินค้ารายการไหนเลย');
  const wh = validWh_(p.warehouse_id);
  return withLock_(function () {
    const idx = stockIndex_(wh);
    const adjusted = [];
    let matched = 0;
    const lines = []; // ทุกรายการที่นับ (เก็บเป็นเอกสารสรุปการนับ)
    counts.forEach(function (c) {
      const id = str_(c.item_id);
      const it = idx[id];
      if (!it || it.has_variants) return;
      const counted = Math.round(num_(c.counted));
      const delta = counted - Math.round(num_(c.system_qty));
      const prod = it.product || (idx[str_(it.variant.product_id)] || {}).product || {};
      lines.push({ id: id, name: it.name, sku: str_((it.variant || it.product || {}).sku), unit: str_(prod.unit), cat: str_(prod.category) || 'อื่นๆ',
        cost: num_(prod.cost), system: Math.round(num_(c.system_qty)), counted: counted, diff: delta });
      if (!delta) { matched++; return; }
      const after = changeStock_(idx, id, delta);
      adjusted.push({ item_id: id, name: it.name, system_qty: num_(c.system_qty), counted: counted, delta: delta, stock_qty: after });
    });
    if (adjusted.length) {
      flushStock_(idx, user);
      const base = Number((nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4)).slice(1));
      const when = now_();
      appendRows_('StockIn', adjusted.map(function (a, i) {
        return {
          stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: str_(p.event_name), item_id: a.item_id, qty: a.delta,
          note: 'นับสต็อก: ระบบ ' + a.system_qty + ' นับได้ ' + a.counted + (p.note ? ' · ' + str_(p.note) : ''), staff: user.display_name, warehouse_id: wh
        };
      }));
    }
    // บันทึกใบสรุปการนับ
    const short = lines.filter(function (l) { return l.diff < 0; }), over = lines.filter(function (l) { return l.diff > 0; });
    const sum = function (a) { return a.reduce(function (t, l) { return t + l.diff; }, 0); };
    const rec = {
      count_id: nextId_(readTable_('StockCounts'), 'count_id', 'SC', 4), datetime: now_(), note: str_(p.note), staff: user.display_name,
      checked: lines.length, matched: matched, short_items: short.length, short_qty: sum(short), over_items: over.length, over_qty: sum(over),
      not_counted: Math.max(0, Math.round(num_(p.total_items)) - lines.length), items_json: JSON.stringify(lines), warehouse_id: wh
    };
    appendRow_('StockCounts', rec);
    log_(user, 'นับสต็อก', 'สต็อก', rec.count_id, str_(p.note), whName_(wh) + ' · นับ ' + counts.length + ' รายการ · ตรง ' + matched + ' · ปรับ ' + adjusted.length +
      (adjusted.length ? ' — ' + adjusted.map(function (a) { return a.name + ' ' + a.system_qty + '→' + a.counted; }).join(', ') : ''));
    return { checked: counts.length, matched: matched, adjusted: adjusted, count: cleanCount_(rec) };
  });
}

function cleanCount_(r) {
  let items = [];
  try { items = JSON.parse(str_(r.items_json) || '[]'); } catch (e) {}
  return {
    count_id: str_(r.count_id), datetime: str_(r.datetime), note: str_(r.note), staff: str_(r.staff), checked: num_(r.checked), matched: num_(r.matched),
    short_items: num_(r.short_items), short_qty: num_(r.short_qty), over_items: num_(r.over_items), over_qty: num_(r.over_qty), not_counted: num_(r.not_counted), items: items,
    warehouse_id: str_(r.warehouse_id), warehouse_name: whName_(str_(r.warehouse_id))
  };
}
/** ประวัติการนับสต็อก (ล่าสุดก่อน 30 ครั้ง) */
function listStockCounts_() {
  return { counts: readTable_('StockCounts').slice(-30).reverse().map(cleanCount_) };
}

/* ---------------- ใบปรับยอดสต็อก (ADJ) — มาสเตอร์เท่านั้น ----------------
 * ปรับหลายรายการในคลังเดียวพร้อมกัน: จำนวน (ตั้งเป็นยอดใหม่) + lot / วันหมดอายุ — ใช้ตอนตั้งยอดยกมาก่อนเริ่มใช้จริง หรือปรับใหญ่
 * items: [{ item_id, system_qty (ยอดที่เห็นตอนกรอก), qty (ยอดใหม่, ว่าง = ไม่เปลี่ยน), lot: { lot_id (แก้ lot เดิม) | ว่าง = เพิ่ม lot ใหม่, lot_no, exp_date } }]
 * ยอดในระบบเปลี่ยนระหว่างกรอก → error STALE: (ส่ง force = true เพื่อยืนยันตั้งเป็นยอดที่กรอก)
 * close_other_lots = ติ๊ก "lot อื่นของสินค้าที่แก้ lot = ใช้หมดแล้ว"
 * ทุกบรรทัดเก็บค่าก่อน/หลัง (จำนวนและ lot) → ยกเลิกใบได้ คืนค่าเดิม */
function cleanAdjust_(r) {
  let items = [];
  try { items = JSON.parse(str_(r.items_json) || '[]'); } catch (e) {}
  return { adj_id: str_(r.adj_id), created_at: str_(r.created_at), warehouse_id: str_(r.warehouse_id), warehouse_name: whName_(str_(r.warehouse_id)), reason: str_(r.reason), note: str_(r.note),
    status: str_(r.status) || 'done', created_by: str_(r.created_by), lines: num_(r.lines), qty_in: num_(r.qty_in), qty_out: num_(r.qty_out), value_diff: num_(r.value_diff), lot_changes: num_(r.lot_changes),
    cancelled_at: str_(r.cancelled_at), cancelled_by: str_(r.cancelled_by), cancel_reason: str_(r.cancel_reason), items: items };
}
function listAdjusts_() { return { adjusts: readTable_('Adjusts').slice(-60).reverse().map(cleanAdjust_) }; }
function createAdjust_(p, user) {
  const wh = validWh_(p.warehouse_id);
  const reason = str_(p.reason);
  if (!reason) throw new Error('กรุณาใส่เหตุผลการปรับยอด');
  const blank = function (v) { return v === '' || v === null || v === undefined; };
  const seen = {};
  const raw = (p.items || []).map(function (x) {
    const id = str_(x.item_id);
    if (!id) return null;
    if (seen[id]) throw new Error('มีสินค้าซ้ำในใบ: ' + id);
    seen[id] = true;
    const o = { item_id: id, sys: blank(x.system_qty) ? null : Math.round(num_(x.system_qty)), qty: blank(x.qty) ? null : Number(x.qty), lot: null };
    if (o.qty !== null && !(o.qty >= 0 && o.qty % 1 === 0 && o.qty <= 1e7)) throw new Error('จำนวนต้องเป็นจำนวนเต็ม 0 ขึ้นไป (' + id + ')');
    if (x.lot && (str_(x.lot.lot_no) || str_(x.lot.exp_date) || str_(x.lot.lot_id))) o.lot = { lot_id: str_(x.lot.lot_id), lot_no: str_(x.lot.lot_no).slice(0, 40), exp_date: checkExp_(x.lot.exp_date) };
    return o.qty !== null || o.lot ? o : null;
  }).filter(Boolean);
  if (!raw.length) throw new Error('ยังไม่มีรายการที่ปรับ');
  return withLock_(function () {
    const idx = stockIndex_(wh);
    raw.forEach(function (x) {
      const it = idx[x.item_id];
      if (!it) throw new Error('ไม่พบสินค้า ' + x.item_id);
      if (it.has_variants) throw new Error(it.name + ': ปรับที่ไซซ์/สีแต่ละตัว');
    });
    const stale = raw.filter(function (x) { return x.qty !== null && x.sys !== null && whQty_(idx, wh, x.item_id) !== x.sys; });
    if (stale.length && !p.force) throw new Error('STALE:ยอดในระบบเปลี่ยนระหว่างกรอก ' + stale.length + ' รายการ: ' + stale.slice(0, 8).map(function (x) { return idx[x.item_id].name + ' (ตอนกรอก ' + x.sys + ' ตอนนี้ ' + whQty_(idx, wh, x.item_id) + ')'; }).join(', '));
    const lots = readTable_('Lots');
    const adjId = nextId_(readTable_('Adjusts'), 'adj_id', 'ADJ', 4);
    let lotSeq = Number(nextId_(lots, 'lot_id', 'L', 4).slice(1));
    const lotPatch = [], lotNew = [], lines = [], when = now_();
    const lotOut = function (r) { return { lot_id: str_(r.lot_id), lot_no: str_(r.lot_no), exp_date: dateStr_(r.exp_date), status: str_(r.status) || 'active' }; };
    raw.forEach(function (x) {
      const it = idx[x.item_id];
      const prod = it.product || (idx[str_(it.variant.product_id)] || {}).product || {};
      const cur = whQty_(idx, wh, x.item_id);
      const line = { item_id: x.item_id, name: it.name, sku: str_((it.variant || it.product || {}).sku), unit: str_(prod.unit), cat: str_(prod.category) || 'อื่นๆ', cost: num_(prod.cost),
        before: cur, after: cur, delta: 0 };
      if (x.qty !== null && x.qty !== cur) { line.delta = x.qty - cur; line.after = changeStock_(idx, x.item_id, line.delta, wh); }
      if (x.lot) {
        const mine = lots.filter(function (r) { return str_(r.item_id) === x.item_id; });
        let target = x.lot.lot_id ? mine.filter(function (r) { return str_(r.lot_id) === x.lot.lot_id; })[0] : null;
        if (x.lot.lot_id && !target) throw new Error(it.name + ': ไม่พบ lot เดิม (มีคนแก้ไปแล้ว?) โหลดหน้าใหม่แล้วลองอีกครั้ง');
        if (!target && x.lot.lot_no) target = mine.filter(function (r) { return str_(r.lot_no) === x.lot.lot_no; })[0] || null; // เลข lot ซ้ำของเดิม = แก้ lot นั้น
        let keepId;
        if (target) {
          const b = lotOut(target), a = { lot_no: x.lot.lot_no, exp_date: x.lot.exp_date, status: 'active' };
          keepId = b.lot_id;
          if (b.lot_no !== a.lot_no || b.exp_date !== a.exp_date || b.status !== 'active') {
            lotPatch.push({ row: target._row, patch: a });
            line.lot = { action: 'edit', lot_id: b.lot_id, before: b, after: a };
          }
        } else {
          keepId = 'L' + pad_(lotSeq++, 4);
          lotNew.push({ lot_id: keepId, item_id: x.item_id, lot_no: x.lot.lot_no, exp_date: x.lot.exp_date, note: '', status: 'active', created_at: when, created_by: user.display_name, source: adjId });
          line.lot = { action: 'new', lot_id: keepId, after: { lot_no: x.lot.lot_no, exp_date: x.lot.exp_date } };
        }
        if (p.close_other_lots) {
          const others = mine.filter(function (r) { return str_(r.lot_id) !== keepId && (str_(r.status) || 'active') === 'active'; });
          if (others.length) {
            others.forEach(function (r) { lotPatch.push({ row: r._row, patch: { status: 'done' } }); });
            line.closed = others.map(lotOut);
          }
        }
      }
      if (line.delta || line.lot || line.closed) lines.push(line);
    });
    if (!lines.length) throw new Error('ไม่มีอะไรเปลี่ยน — จำนวนและ lot ตรงกับในระบบอยู่แล้ว');
    const moved = lines.filter(function (l) { return l.delta; });
    const autoHidden = moved.length ? flushStock_(idx, user) : [];
    if (moved.length) {
      const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
      appendRows_('StockIn', moved.map(function (l, i) {
        return { stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: '', item_id: l.item_id, qty: l.delta,
          note: 'ปรับยอด ' + adjId + ' · ' + reason + ' · ' + l.before + ' → ' + l.after, staff: user.display_name, warehouse_id: wh, ref: adjId };
      }));
    }
    lotPatch.forEach(function (u) { updateRow_('Lots', u.row, u.patch); });
    if (lotNew.length) appendRows_('Lots', lotNew);
    const qin = moved.reduce(function (t, l) { return t + Math.max(l.delta, 0); }, 0), qout = moved.reduce(function (t, l) { return t + Math.min(l.delta, 0); }, 0);
    const value = Math.round(moved.reduce(function (t, l) { return t + l.delta * l.cost; }, 0) * 100) / 100;
    const lotN = lines.filter(function (l) { return l.lot || l.closed; }).length;
    const rec = { adj_id: adjId, created_at: when, warehouse_id: wh, reason: reason, note: str_(p.note), status: 'done', created_by: user.display_name,
      lines: lines.length, qty_in: qin, qty_out: qout, value_diff: value, lot_changes: lotN, items_json: JSON.stringify(lines) };
    appendRow_('Adjusts', rec);
    log_(user, 'ปรับยอด', 'สต็อก', adjId, reason, whName_(wh) + ' · ' + lines.length + ' รายการ (จำนวน ' + moved.length + ', lot ' + lotN + ')' + (stale.length ? ' · ยืนยันทับยอดที่เปลี่ยนระหว่างกรอก ' + stale.length : '') + ' — ' +
      lines.slice(0, 40).map(function (l) { return l.name + (l.delta ? ' ' + l.before + '→' + l.after : '') + (l.lot ? ' lot ' + (l.lot.after.lot_no || '-') + ' EXP ' + (l.lot.after.exp_date || '-') : ''); }).join(', ') + (lines.length > 40 ? ' …' : ''));
    catalogChanged_();
    return { adjust: cleanAdjust_(rec), auto_hidden: autoHidden, lots: loadLots_(false) };
  });
}
/** ยกเลิกใบปรับยอด: คืนจำนวน (−delta) และ lot กลับเป็นค่าก่อนปรับ */
function cancelAdjust_(p, user) {
  const reason = str_(p.reason);
  if (!reason) throw new Error('กรุณาใส่เหตุผลที่ยกเลิก');
  return withLock_(function () {
    const r = readTable_('Adjusts').filter(function (x) { return str_(x.adj_id) === str_(p.adj_id); })[0];
    if (!r) throw new Error('ไม่พบใบปรับยอด');
    if (str_(r.status) === 'cancelled') throw new Error('ใบนี้ถูกยกเลิกไปแล้ว');
    const g = cleanAdjust_(r), wh = g.warehouse_id, when = now_();
    const idx = stockIndex_(wh);
    const moved = g.items.filter(function (l) { return l.delta && idx[l.item_id]; });
    const neg = [];
    moved.forEach(function (l) { const a = changeStock_(idx, l.item_id, -l.delta, wh); if (a < 0) neg.push(l.name + ' (' + a + ')'); });
    if (neg.length && !p.force) throw new Error('NEG:ยกเลิกแล้วสต็อกจะติดลบ: ' + neg.join(', '));
    if (moved.length) {
      flushStock_(idx, user);
      const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
      appendRows_('StockIn', moved.map(function (l, i) {
        return { stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: '', item_id: l.item_id, qty: -l.delta, note: 'ยกเลิกใบปรับยอด ' + g.adj_id + ' · ' + reason, staff: user.display_name, warehouse_id: wh, ref: g.adj_id };
      }));
    }
    const lots = readTable_('Lots'), row = function (id) { return (lots.filter(function (x) { return str_(x.lot_id) === id; })[0] || {})._row; };
    g.items.forEach(function (l) {
      if (l.lot && l.lot.action === 'edit' && row(l.lot.lot_id)) updateRow_('Lots', row(l.lot.lot_id), { lot_no: l.lot.before.lot_no, exp_date: l.lot.before.exp_date, status: l.lot.before.status });
      if (l.lot && l.lot.action === 'new' && row(l.lot.lot_id)) updateRow_('Lots', row(l.lot.lot_id), { status: 'done' });
      (l.closed || []).forEach(function (c) { if (row(c.lot_id)) updateRow_('Lots', row(c.lot_id), { status: c.status || 'active' }); });
    });
    const patch = { status: 'cancelled', cancelled_at: when, cancelled_by: user.display_name, cancel_reason: reason };
    updateRow_('Adjusts', r._row, patch);
    log_(user, 'ยกเลิก', 'ใบปรับยอด', g.adj_id, g.reason, 'คืนยอดและ lot เดิม · ' + whName_(wh) + ' · ' + reason + (neg.length ? ' · สต็อกติดลบ: ' + neg.join(', ') : ''));
    catalogChanged_();
    return { adjust: cleanAdjust_(Object.assign({}, r, patch)), lots: loadLots_(false) };
  });
}

/* ---------------- Warehouses (คลังสินค้า) ---------------- */

const WH_TYPES = { main: 'คลังหลัก', store: 'หน้าร้าน', event: 'ออกบูธ', other: 'อื่นๆ' };

let WH_MEMO = null; // อ่านชีตคลังครั้งเดียวต่อคำขอ
function loadWarehouses_() {
  if (WH_MEMO) return WH_MEMO;
  return WH_MEMO = readTable_('Warehouses').map(function (r) {
    return { warehouse_id: str_(r.warehouse_id), name: str_(r.name), type: str_(r.type) || 'other', note: str_(r.note), active: bool_(r.active), sort: num_(r.sort), shop_id: str_(r.shop_id),
      pos_sell: str_(r.pos_sell) === '' ? true : bool_(r.pos_sell) };   // หน้าขาย (POS) เลือกขายจากคลังนี้ได้ไหม (ค่าเดิม = ได้)
  }).sort(function (a, b) { return a.sort - b.sort || (a.warehouse_id < b.warehouse_id ? -1 : 1); });
}
function defaultWarehouse_(list) {
  list = list || loadWarehouses_();
  const set = str_(settingsMap_().default_warehouse);
  const act = list.filter(function (w) { return w.active; });
  if (set && act.some(function (w) { return w.warehouse_id === set; })) return set;
  return act.length ? act[0].warehouse_id : '';
}
function validWh_(id) {
  id = str_(id) || defaultWarehouse_();
  const w = loadWarehouses_().filter(function (x) { return x.warehouse_id === id; })[0];
  if (!w) throw new Error('ไม่พบคลัง ' + id);
  if (!w.active) throw new Error('คลัง ' + w.name + ' ปิดใช้งานอยู่');
  return id;
}
function whName_(id) {
  const w = loadWarehouses_().filter(function (x) { return x.warehouse_id === str_(id); })[0];
  return w ? w.name : str_(id);
}
/** { W01: { P001: 53 } } เฉพาะรายการที่ไม่เป็น 0 */
function stockMap_() {
  const out = {};
  readTable_('Stock').forEach(function (r) {
    const q = num_(r.qty);
    if (!q) return;
    const w = str_(r.warehouse_id);
    (out[w] = out[w] || {})[str_(r.item_id)] = q;
  });
  return out;
}

/** ครั้งแรก: สร้าง "คลังออกบูธ" แล้วย้ายสต็อกเดิมทั้งหมดเข้าคลังนี้ */
function ensureWarehouses_() {
  const cache = CacheService.getScriptCache();
  if (cache.get('wh_ok_v1')) return;
  withLock_(function () {
    if (!readTable_('Warehouses').length) {
      const when = now_();
      // สำรองไฟล์ชีตทั้งไฟล์ก่อนเริ่มระบบหลายคลัง (ย้อนกลับได้)
      let backupName = '';
      try { const f = DriveApp.getFileById(ss_().getId()); backupName = f.makeCopy(f.getName() + ' — สำรองก่อนเริ่มระบบหลายคลัง ' + when).getName(); } catch (e) { backupName = 'สำรองไม่สำเร็จ: ' + e.message; }
      appendRow_('Warehouses', { warehouse_id: 'W01', name: 'คลังออกบูธ', type: 'event', note: 'สต็อกเดิมก่อนเริ่มระบบหลายคลัง', active: true, sort: 1, created_at: when });
      const rows = [];
      readTable_('Products').forEach(function (r) { if (!bool_(r.has_variants) && num_(r.stock_qty)) rows.push({ warehouse_id: 'W01', item_id: str_(r.product_id), qty: num_(r.stock_qty), updated_at: when }); });
      readTable_('Variants').forEach(function (r) { if (num_(r.stock_qty)) rows.push({ warehouse_id: 'W01', item_id: str_(r.variant_id), qty: num_(r.stock_qty), updated_at: when }); });
      if (!readTable_('Stock').length) appendRows_('Stock', rows);
      const st = readTable_('Settings').filter(function (r) { return r.key === 'default_warehouse'; })[0];
      if (st) updateRow_('Settings', st._row, { value: 'W01' }); else appendRow_('Settings', { key: 'default_warehouse', value: 'W01' });
      WH_MEMO = null;
      log_({ display_name: 'ระบบ', username: 'system' }, 'เพิ่ม', 'คลัง', 'W01', 'คลังออกบูธ', 'เริ่มระบบหลายคลัง: ย้ายสต็อกเดิม ' + rows.length + ' รายการเข้าคลังออกบูธ · สำรองไฟล์ "' + backupName + '"');
      catalogChanged_();
    }
    cache.put('wh_ok_v1', '1', 21600);
  });
}

/** เพิ่ม/แก้คลัง: { warehouse_id?, name, type, note, active, sort, make_default } */
function saveWarehouse_(p, user) {
  const name = str_(p.name);
  if (!name) throw new Error('กรุณาใส่ชื่อคลัง');
  const type = WH_TYPES[str_(p.type)] ? str_(p.type) : 'other';
  return withLock_(function () {
    const rows = readTable_('Warehouses');
    if (rows.some(function (r) { return str_(r.name) === name && str_(r.warehouse_id) !== str_(p.warehouse_id); })) throw new Error('มีคลังชื่อนี้อยู่แล้ว');
    let id = str_(p.warehouse_id), old = null;
    const active = p.active !== false;
    if (id) {
      old = rows.filter(function (r) { return str_(r.warehouse_id) === id; })[0];
      if (!old) throw new Error('ไม่พบคลัง');
      if (!active && bool_(old.active)) {
        const left = Object.keys(stockMap_()[id] || {}).length;
        if (left) throw new Error('ยังมีสินค้าในคลังนี้ ' + left + ' รายการ นำออกหรือเบิกไปคลังอื่นให้หมดก่อนปิดคลัง');
        if (readTable_('Transfers').some(function (t) { return str_(t.status) === 'sent' && (str_(t.from_wh) === id || str_(t.to_wh) === id); })) throw new Error('มีใบเบิกระหว่างคลังที่ยังไม่รับของของคลังนี้');
      }
      const obj = { name: name, type: type, note: str_(p.note), active: active, sort: p.sort === undefined ? old.sort : num_(p.sort) };
      // เปิด/ปิด "ให้หน้าขายเลือกคลังนี้" — มาสเตอร์เท่านั้น
      const oldPos = str_(old.pos_sell) === '' ? true : bool_(old.pos_sell);
      if (p.pos_sell !== undefined && !!p.pos_sell !== oldPos) { if (!isMaster_(user)) throw new Error('เปิด/ปิดการขายจากหน้าขาย (POS) ของคลัง ทำได้เฉพาะมาสเตอร์'); obj.pos_sell = !!p.pos_sell; }
      if (p.shop_id !== undefined) obj.shop_id = validShop_(p.shop_id);
      updateRow_('Warehouses', old._row, obj);
      const d = diff_(old, obj);
      log_(user, 'แก้ไข', 'คลัง', id, name, d || 'บันทึกโดยไม่มีการเปลี่ยนแปลง');
    } else {
      id = nextId_(rows, 'warehouse_id', 'W', 2);
      const maxSort = rows.reduce(function (m, r) { return Math.max(m, num_(r.sort)); }, 0);
      appendRow_('Warehouses', { warehouse_id: id, name: name, type: type, note: str_(p.note), active: true, sort: maxSort + 1, created_at: now_(), shop_id: validShop_(p.shop_id), pos_sell: isMaster_(user) ? p.pos_sell !== false : false });   // แอดมินสร้างคลังใหม่ = ยังไม่เปิดให้หน้าขาย จนมาสเตอร์เปิด
      log_(user, 'เพิ่ม', 'คลัง', id, name, WH_TYPES[type]);
    }
    if (p.make_default) {
      const st = readTable_('Settings').filter(function (r) { return r.key === 'default_warehouse'; })[0];
      if (st) updateRow_('Settings', st._row, { value: id }); else appendRow_('Settings', { key: 'default_warehouse', value: id });
    }
    WH_MEMO = null;
    catalogChanged_();
    return { warehouses: loadWarehouses_(), default_warehouse: defaultWarehouse_() };
  });
}

/** เรียงคลังใหม่ (ลากสลับคอลัมน์บนบอร์ด): { order: ['W02', 'W01', ...] } */
function reorderWarehouses_(p, user) {
  const order = (p.order || []).map(str_);
  return withLock_(function () {
    readTable_('Warehouses').forEach(function (r) {
      const i = order.indexOf(str_(r.warehouse_id));
      if (i >= 0 && num_(r.sort) !== i + 1) updateRow_('Warehouses', r._row, { sort: i + 1 });
    });
    WH_MEMO = null;
    catalogChanged_();
    return { warehouses: loadWarehouses_() };
  });
}

/* ---------------- LINE Shopping (MyShop) — ดึงออเดอร์อัตโนมัติ → บิล + ตัดสต็อก ----------------
 * API: https://developers-oaplus.line.biz/myshop/v1 (header X-API-KEY) · กุญแจเก็บใน Script Properties (LINE_SHOP_KEY) ไม่อยู่ในชีต
 * ทุก 10 นาที (cron ใน Loader.gs) หรือกด "ดึงตอนนี้" · ออเดอร์ที่ชำระแล้ว → บิล LN… ช่องทาง LINE ตัดสต็อกจากคลังที่ตั้ง
 * สินค้าใน LINE ต้องจับคู่กับสินค้าในระบบก่อน (ChannelMap) · ออเดอร์ที่ถูกยกเลิกทีหลัง → ยกเลิกบิล คืนสต็อก */
const LINE_API = 'https://developers-oaplus.line.biz/myshop/v1';
const LINE_USER = { user_id: 'SYS', username: 'line', display_name: 'LINE Shopping', role: 'admin' };
function lineKey_() { return PropertiesService.getScriptProperties().getProperty('LINE_SHOP_KEY') || ''; }
function lineCall_(path, query) {
  const key = lineKey_();
  if (!key) throw new Error('ยังไม่ได้ใส่ API Key ของ LINE Shopping');
  const qs = Object.keys(query || {}).filter(function (k) { return query[k] !== '' && query[k] !== undefined; })
    .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(query[k]); }).join('&');
  const res = UrlFetchApp.fetch(LINE_API + path + (qs ? '?' + qs : ''), { method: 'get', muteHttpExceptions: true, headers: { 'X-API-KEY': key, 'User-Agent': 'MayProtein-POS' } });
  const code = res.getResponseCode(), text = res.getContentText();
  if (code === 401 || code === 403) throw new Error('LINE ปฏิเสธ API Key (' + code + ') — ตรวจสอบกุญแจอีกครั้ง');
  if (code >= 300) throw new Error('LINE ตอบกลับ ' + code + ': ' + text.slice(0, 200));
  try { return JSON.parse(text); } catch (e) { throw new Error('อ่านข้อมูลจาก LINE ไม่ได้: ' + text.slice(0, 120)); }
}
/** หา array ของรายการในคำตอบ (รองรับหลายรูปแบบ: [..], {data:[..]}, {data:{content:[..]}}, {orders:[..]} ...) */
function lineList_(r) {
  if (Array.isArray(r)) return r;
  const keys = ['data', 'content', 'orders', 'products', 'items', 'list', 'result', 'results'];
  for (let i = 0; i < keys.length; i++) {
    const v = r && r[keys[i]];
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') { const inner = lineList_(v); if (inner.length) return inner; }
  }
  return [];
}
const pick_ = function (o, keys) { for (let i = 0; i < keys.length; i++) { const v = o && o[keys[i]]; if (v !== undefined && v !== null && v !== '') return v; } return ''; };
/** แปลงออเดอร์ของ LINE เป็นรูปแบบกลาง */
/** หา array รายการสินค้าในออเดอร์ (ชื่อ key ไม่แน่นอน → ลองชื่อที่รู้จัก แล้วค้นหา array ที่มีจำนวนสินค้า ลึก 2 ชั้น) */
function lineItemsRaw_(o, depth) {
  const known = pick_(o, ['orderItems', 'items', 'products', 'orderProducts', 'lineItems', 'orderDetails', 'orderLines', 'skus']);
  if (Array.isArray(known) && known.length) return known;
  const isItem = function (x) { return x && typeof x === 'object' && ['quantity', 'qty', 'amount', 'count'].some(function (k) { return x[k] !== undefined; }) && ['name', 'productName', 'title', 'sku', 'productId', 'variantId', 'id'].some(function (k) { return x[k] !== undefined; }); };
  const keys = Object.keys(o || {});
  for (let i = 0; i < keys.length; i++) { const v = o[keys[i]]; if (Array.isArray(v) && v.length && isItem(v[0])) return v; }
  if ((depth || 0) < 2) for (let i = 0; i < keys.length; i++) {
    const v = o[keys[i]];
    if (v && typeof v === 'object' && !Array.isArray(v)) { const r = lineItemsRaw_(v, (depth || 0) + 1); if (r.length) return r; }
    if (Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object' && !isItem(v[0])) {   // เช่น shipments: [{ items: [...] }]
      const all = []; v.forEach(function (x) { all.push.apply(all, lineItemsRaw_(x, (depth || 0) + 1)); }); if (all.length) return all;
    }
  }
  return [];
}
function lineOrder_(o) {
  const items = lineItemsRaw_(o).map(function (it) {
    const qty = num_(pick_(it, ['quantity', 'qty', 'amount', 'count'])) || 1;
    const price = num_(pick_(it, ['pricePerUnit', 'unitPrice', 'price', 'salePrice', 'discountedPrice']));
    const total = num_(pick_(it, ['totalPrice', 'total', 'subtotal', 'lineTotal'])) || price * qty;
    return { ext_id: str_(pick_(it, ['variantId', 'productVariantId', 'skuId', 'productId', 'id'])), sku: str_(pick_(it, ['sku', 'variantSku', 'productSku', 'barcode'])),
      name: str_(pick_(it, ['name', 'productName', 'title'])) + (pick_(it, ['variantName', 'optionName', 'variant']) ? ' ' + str_(pick_(it, ['variantName', 'optionName', 'variant'])) : ''), qty: qty, price: qty ? total / qty : price, total: total };
  });
  const status = str_(pick_(o, ['orderStatus', 'status', 'state'])).toUpperCase();
  const pay = str_(pick_(o, ['paymentStatus', 'paymentState', 'payment_status'])).toUpperCase();
  const cancelled = /CANCEL|REFUND|VOID|EXPIRE/.test(status + ' ' + pay);
  // ระวัง "UNPAID" มีคำว่า PAID อยู่ข้างใน → เช็กสถานะยังไม่จ่ายก่อน
  const unpaid = /UNPAID|NOT_?PAID|PENDING|WAIT|AWAIT|NEW/.test(pay) || /UNPAID|PENDING_?PAY|WAIT.*PAY|AWAIT.*PAY/.test(status);
  const paid = !cancelled && !unpaid && (/\bPAID|SUCCESS|COMPLETE|CONFIRM/.test(pay) || /READY|SHIP|DELIVER|COMPLETE|\bPAID/.test(status));
  return {
    no: str_(pick_(o, ['orderNumber', 'orderNo', 'order_no', 'orderId', 'id'])), status: status, pay: pay, paid: paid, cancelled: cancelled,
    created: str_(pick_(o, ['checkoutAt', 'paidAt', 'createdAt', 'orderDate', 'created_at', 'createdDate'])),
    total: num_(pick_(o, ['totalPrice', 'total', 'grandTotal', 'netTotal'])), shipping: num_(pick_(o, ['shippingPrice', 'shippingFee', 'deliveryFee', 'shipping'])),
    discount: num_(pick_(o, ['discountAmount', 'discount', 'totalDiscount'])), customer: str_(pick_(o, ['customerName', 'recipientName', 'buyerName'])) || str_(pick_(pick_(o, ['shippingAddress', 'customer']) || {}, ['name', 'recipientName'])),
    items: items
  };
}
/** เวลาจาก LINE (ISO / epoch) → yyyy-MM-dd HH:mm:ss เวลาไทย */
function lineTime_(t, orderNo) {
  // ไม่มีวันที่จาก LINE → ใช้วันที่จากเลขออเดอร์ (ขึ้นต้น YYYYMMDD) แทน "ตอนนี้" กันออเดอร์เก่าถูกนับเป็นวันนี้
  const fromNo = function () { const m = String(orderNo || '').match(/^(20\d{2})(\d{2})(\d{2})/); return m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? m[1] + '-' + m[2] + '-' + m[3] + ' 00:00:00' : now_(); };
  if (!t) return fromNo();
  const d = /^\d{10,13}$/.test(t) ? new Date(Number(t) * (t.length === 10 ? 1000 : 1)) : new Date(t);
  return isNaN(d.getTime()) ? fromNo() : Utilities.formatDate(d, tz_(), 'yyyy-MM-dd HH:mm:ss');
}
function lineSettings_() {
  const s = settingsMap_();
  return { enabled: s.line_enabled === 'on', wh: str_(s.line_wh), last_sync: str_(s.line_last_sync), last_result: str_(s.line_last_result), since: str_(s.line_since) };
}
function setSettingsRaw_(o) {
  const rows = readTable_('Settings');
  Object.keys(o).forEach(function (k) {
    const r = rows.filter(function (x) { return x.key === k; })[0];
    if (r) updateRow_('Settings', r._row, { value: str_(o[k]) }); else appendRow_('Settings', { key: k, value: str_(o[k]) });
  });
}
/** หน้าตั้งค่า (master) */
function lineConfig_() {
  const st = lineSettings_();
  const orders = readTable_('ChannelOrders').filter(function (r) { return str_(r.channel) === 'LINE'; }).slice(-40).reverse().map(function (r) {
    return { order_no: str_(r.order_no), status: str_(r.status), bill_id: str_(r.bill_id), order_date: str_(r.order_date), total: num_(r.total), note: str_(r.note), updated_at: str_(r.updated_at) };
  });
  const k = lineKey_();
  return Object.assign(st, { has_key: !!k, key_hint: k ? '••••' + k.slice(-4) : '', orders: orders, waiting: orders.filter(function (o) { return o.status === 'wait_map'; }).length });
}
function lineSaveConfig_(p, user) {
  const props = PropertiesService.getScriptProperties();
  if (p.api_key !== undefined && str_(p.api_key)) props.setProperty('LINE_SHOP_KEY', str_(p.api_key).trim());
  if (p.remove_key) props.deleteProperty('LINE_SHOP_KEY');
  const o = {};
  if (p.enabled !== undefined) o.line_enabled = p.enabled ? 'on' : 'off';
  if (p.wh !== undefined) o.line_wh = validWh_(p.wh);
  if (p.since !== undefined) o.line_since = dateStr_(p.since);
  // ครั้งแรก: นับเฉพาะออเดอร์ตั้งแต่วันนี้ (ไม่ย้อนไปตัดสต็อกออเดอร์เก่า)
  if (!o.line_since && !lineSettings_().since) o.line_since = today_();
  withLock_(function () { setSettingsRaw_(o); });
  log_(user, 'แก้ไข', 'ตั้งค่า', '', 'LINE Shopping', [p.api_key ? 'ใส่ API Key ใหม่' : '', p.remove_key ? 'ลบ API Key' : '', o.line_enabled ? 'ดึงอัตโนมัติ: ' + o.line_enabled : '', o.line_wh ? 'คลัง: ' + whName_(o.line_wh) : '', o.line_since ? 'เริ่มนับตั้งแต่ ' + o.line_since : ''].filter(Boolean).join(' · '));
  return lineConfig_();
}
/** ทดสอบ: ดึงออเดอร์ล่าสุด 3 รายการ → นับ + โครงสร้างข้อมูล (ซ่อนข้อมูลลูกค้า) */
function lineTest_() {
  const r = lineCall_('/orders', { page: 1, perPage: 3 });
  const list = lineList_(r);
  const mask = function (o, depth) {
    if (Array.isArray(o)) return o.slice(0, 2).map(function (x) { return mask(x, depth + 1); });
    if (o && typeof o === 'object') { const out = {}; Object.keys(o).forEach(function (k) { out[k] = /name|phone|address|email|tel|recipient|customer|buyer/i.test(k) && typeof o[k] !== 'object' ? '***' : mask(o[k], depth + 1); }); return out; }
    return o;
  };
  return { count: list.length, top_keys: r && typeof r === 'object' && !Array.isArray(r) ? Object.keys(r) : [], sample: list[0] ? mask(list[0], 0) : null, parsed: list.slice(0, 3).map(lineOrder_) };
}
/** สินค้าใน LINE + การจับคู่ที่มี */
function lineProducts_() {
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const list = lineList_(lineCall_('/products', { page: page, perPage: 100 }));
    list.forEach(function (p) {
      const vs = pick_(p, ['variants', 'productVariants', 'skus']) || [];
      const base = { name: str_(pick_(p, ['name', 'productName', 'title'])), ext_id: str_(pick_(p, ['id', 'productId'])), sku: str_(pick_(p, ['sku', 'productSku'])) };
      if (vs.length) vs.forEach(function (v) { out.push({ ext_id: str_(pick_(v, ['id', 'variantId'])) || base.ext_id, sku: str_(pick_(v, ['sku', 'variantSku'])), name: base.name + (pick_(v, ['name', 'variantName', 'optionName']) ? ' ' + str_(pick_(v, ['name', 'variantName', 'optionName'])) : '') }); });
      else out.push(base);
    });
    if (list.length < 100) break;
  }
  // สินค้าในออเดอร์ที่ค้าง "รอจับคู่" → ให้หน้าจับคู่ขึ้นสีแดงไว้บนสุด (รวมสินค้าที่ถูกลบออกจาก LINE แล้ว)
  const pending = {}, noItems = [];
  readTable_('ChannelOrders').forEach(function (r) {
    if (str_(r.channel) !== 'LINE' || str_(r.status) !== 'wait_map') return;
    let its = []; try { its = JSON.parse(str_(r.items_json) || '[]'); } catch (e) {}
    if (!its.length) { noItems.push(str_(r.order_no)); return; }
    its.forEach(function (it) {
      const k = str_(it.ext_id) || ('sku:' + str_(it.sku));
      const x = pending[k] || (pending[k] = { ext_id: str_(it.ext_id), sku: str_(it.sku), name: str_(it.name), orders: [] });
      if (x.orders.indexOf(str_(r.order_no)) < 0) x.orders.push(str_(r.order_no));
    });
  });
  return { products: out, map: channelMap_('LINE'), pending: Object.keys(pending).map(function (k) { return pending[k]; }), no_items: noItems };
}
function channelMap_(ch) {
  return readTable_('ChannelMap').filter(function (r) { return str_(r.channel) === ch; }).map(function (r) {
    return { ext_key: str_(r.ext_key), ext_name: str_(r.ext_name), item_id: str_(r.item_id), qty_mult: num_(r.qty_mult) || 1 };
  });
}
/** บันทึกการจับคู่: { maps: [{ ext_key, ext_name, item_id, qty_mult }] } (item_id ว่าง = ลบ) */
function saveChannelMap_(p, user) {
  return withLock_(function () {
    const rows = readTable_('ChannelMap');
    let n = 0;
    (p.maps || []).forEach(function (m) {
      const key = str_(m.ext_key); if (!key) return;
      const r = rows.filter(function (x) { return str_(x.channel) === 'LINE' && str_(x.ext_key) === key; })[0];
      const data = { channel: 'LINE', ext_key: key, ext_name: str_(m.ext_name), item_id: str_(m.item_id), qty_mult: Math.max(1, Math.round(num_(m.qty_mult) || 1)), updated_at: now_() };
      if (r) updateRow_('ChannelMap', r._row, data); else { appendRow_('ChannelMap', data); rows.push(data); }
      n++;
    });
    log_(user, 'แก้ไข', 'ตั้งค่า', '', 'LINE Shopping', 'จับคู่สินค้า ' + n + ' รายการ');
    return { map: channelMap_('LINE') };
  });
}
/** สินค้าในออเดอร์ → สินค้าในระบบ: จับคู่ที่ตั้งไว้ (ext_id / sku) หรือ SKU ตรงกับ SKU ในระบบ */
const LINE_SKIP = '__skip';   // จับคู่เป็น "ไม่ใช้แล้ว / ไม่ตัดสต็อก" → นับยอดขายแต่ไม่ตัดสต็อก
function lineResolve_(it, map, skuIdx) {
  const m = map.filter(function (x) { return x.item_id && (x.ext_key === it.ext_id || (it.sku && x.ext_key === 'sku:' + it.sku)); })[0];
  if (m && m.item_id === LINE_SKIP) return { skip: true, mult: 1 };
  if (m) return { item_id: m.item_id, mult: m.qty_mult };
  if (it.sku && skuIdx[it.sku.toLowerCase()]) return { item_id: skuIdx[it.sku.toLowerCase()], mult: 1 };
  return null;
}
/** ดึงออเดอร์ + สร้างบิล (cron / ปุ่มดึงตอนนี้) */
function lineSync_(p, user) {
  user = user || LINE_USER;
  const st = lineSettings_();
  const wh = st.wh || defaultWarehouse_();
  const res = { fetched: 0, created: 0, cancelled: 0, waiting: 0, skipped: 0, errors: [] };
  // ดึงหลายหน้า (ล่าสุดก่อน) จนเจอแต่ออเดอร์ที่จัดการไปแล้ว
  const orders = [];
  for (let page = 1; page <= 5; page++) {
    const list = lineList_(lineCall_('/orders', { page: page, perPage: 50 })).map(lineOrder_).filter(function (o) { return o.no; });
    orders.push.apply(orders, list);
    if (list.length < 50) break;
  }
  res.fetched = orders.length;
  const since = st.since;   // ไม่ย้อนตัดสต็อกออเดอร์เก่าก่อนวันที่เริ่มใช้
  withLock_(function () {
    const known = {};
    readTable_('ChannelOrders').forEach(function (r) { if (str_(r.channel) === 'LINE') known[str_(r.order_no)] = r; });
    const map = channelMap_('LINE');
    const skuIdx = {};
    readTable_('Products').forEach(function (r) { if (str_(r.sku) && !bool_(r.has_variants)) skuIdx[str_(r.sku).toLowerCase()] = str_(r.product_id); });
    readTable_('Variants').forEach(function (r) { if (str_(r.sku)) skuIdx[str_(r.sku).toLowerCase()] = str_(r.variant_id); });
    orders.slice().reverse().forEach(function (o) {
      try {
        const when = lineTime_(o.created, o.no);
        const k = known[o.no];
        if (k && str_(k.status) === 'created') {
          if (o.cancelled && str_(k.bill_id)) {
            const r = cancelBillCore_(str_(k.bill_id), 'ออเดอร์ LINE ถูกยกเลิก (' + (o.status || o.pay) + ')', user, true);
            updateRow_('ChannelOrders', k._row, { status: 'cancelled', updated_at: now_(), note: 'ยกเลิกบิล ' + str_(k.bill_id) + ' คืนสต็อกแล้ว' });
            if (r) res.cancelled++;
          }
          return;
        }
        // เทียบแค่วันที่ (since อาจมีเวลาต่อท้าย) — ออเดอร์ที่ถูกข้ามผิดเพราะเทียบผิดแบบเดิม จะถูกนำมาทำใหม่
        const sinceD = String(since || '').slice(0, 10);
        if (k && str_(k.status) === 'cancelled') return;
        if (k && str_(k.status) === 'ignored' && (!sinceD || when.slice(0, 10) < sinceD || !/ก่อนวันที่เริ่มใช้/.test(str_(k.note)))) return;
        if (sinceD && when.slice(0, 10) < sinceD) { if (!k) { appendRow_('ChannelOrders', { channel: 'LINE', order_no: o.no, status: 'ignored', order_date: when, total: o.total, note: 'ก่อนวันที่เริ่มใช้ (' + since + ')', updated_at: now_() }); } res.skipped++; return; }
        if (o.cancelled || !o.paid) {   // ยังไม่จ่าย / ยกเลิกก่อนสร้างบิล → ข้าม (ถ้ายังไม่จ่าย รอรอบหน้า)
          if (o.cancelled && !k) appendRow_('ChannelOrders', { channel: 'LINE', order_no: o.no, status: 'cancelled', order_date: when, total: o.total, note: 'ยกเลิกก่อนชำระเงิน', updated_at: now_() });
          res.skipped++; return;
        }
        if (!o.items.length) {   // รายการย่อจากหน้า list ไม่มีสินค้า → ดึงรายละเอียดออเดอร์
          try { const d = lineCall_('/orders/' + encodeURIComponent(o.no)); const dd = (d && !Array.isArray(d) && d.data && typeof d.data === 'object' && !Array.isArray(d.data)) ? d.data : d; o.items = lineOrder_(dd).items; if (!o.items.length) o.rawKeys = Object.keys(dd || {}).join(','); }
          catch (e) { o.rawKeys = 'detail error: ' + (e.message || e); }
        }
        const lines = [], miss = [];
        o.items.forEach(function (it) { const r = lineResolve_(it, map, skuIdx); if (r) lines.push({ it: it, item_id: r.skip ? '' : r.item_id, mult: r.mult, skip: !!r.skip }); else miss.push(it.name || it.sku || it.ext_id); });
        if (miss.length || !lines.length) {
          const data = { channel: 'LINE', order_no: o.no, status: 'wait_map', order_date: when, total: o.total, note: o.items.length ? 'ยังไม่ได้จับคู่: ' + miss.join(', ') : 'อ่านรายการสินค้าจาก LINE ไม่ได้' + (o.rawKeys ? ' (' + String(o.rawKeys).slice(0, 300) + ')' : ''), items_json: JSON.stringify(o.items), updated_at: now_() };
          if (k) updateRow_('ChannelOrders', k._row, data); else appendRow_('ChannelOrders', data);
          res.waiting++; return;
        }
        const bill = createExternalSale_({ channel: 'LINE', order_no: o.no, when: when, wh: wh, lines: lines, shipping: o.shipping, discount: o.discount, order_total: o.total, customer: o.customer }, user);
        const data = { channel: 'LINE', order_no: o.no, status: 'created', bill_id: bill.bill_id, order_date: when, total: bill.total, note: '', items_json: JSON.stringify(o.items), updated_at: now_() };
        if (k) updateRow_('ChannelOrders', k._row, data); else appendRow_('ChannelOrders', data);
        res.created++;
      } catch (e) { res.errors.push(o.no + ': ' + (e && e.message ? e.message : e)); }
    });
    setSettingsRaw_({ line_last_sync: now_(), line_last_result: 'ดึง ' + res.fetched + ' · สร้างบิล ' + res.created + (res.cancelled ? ' · ยกเลิก ' + res.cancelled : '') + (res.waiting ? ' · รอจับคู่ ' + res.waiting : '') + (res.errors.length ? ' · ผิดพลาด ' + res.errors.length : '') });
  });
  if (res.created || res.cancelled || res.errors.length) log_(user, 'ดึงออเดอร์', 'LINE Shopping', '', '', 'สร้างบิล ' + res.created + ' · ยกเลิก ' + res.cancelled + ' · รอจับคู่สินค้า ' + res.waiting + (res.errors.length ? ' · ผิดพลาด: ' + res.errors.slice(0, 3).join(' | ') : ''));
  return res;
}
/** สร้างบิลจากออเดอร์ภายนอก (ราคาตามออเดอร์ ไม่ใช่ราคาในระบบ) — เรียกใน lock */
function createExternalSale_(o, user) {
  const idx = stockIndex_(o.wh);
  const items = [];
  let sub = 0;
  o.lines.forEach(function (l) {
    if (l.skip) {   // ไม่ตัดสต็อก แต่ยังนับเป็นยอดขาย
      const t = Math.round(l.it.total * 100) / 100, q = l.it.qty;
      items.push({ item_id: '', item_name: (l.it.name || l.it.sku || 'สินค้า LINE') + ' (ไม่ตัดสต็อก)', qty: q, unit_price: q ? Math.round(t / q * 100) / 100 : 0, line_total: t, package_id: '', package_set_no: '', slot: '' });
      sub += t; return;
    }
    const it = idx[l.item_id];
    if (!it) throw new Error('ไม่พบสินค้า ' + l.item_id);
    const qty = l.it.qty * l.mult;
    const lineTotal = Math.round(l.it.total * 100) / 100;
    items.push({ item_id: l.item_id, item_name: it.name, qty: qty, unit_price: qty ? Math.round(lineTotal / qty * 100) / 100 : 0, line_total: lineTotal, package_id: '', package_set_no: '', slot: '' });
    sub += lineTotal;
    changeStock_(idx, l.item_id, -qty, o.wh);
  });
  sub = Math.round(sub * 100) / 100;
  // ราคาจาก LINE บางทีเป็นราคาเต็ม (ก่อนโปร) → ปรับให้ตรงยอดที่ลูกค้าจ่ายจริง (ยอดออเดอร์ − ค่าส่ง)
  const ship = Math.max(0, Math.round(num_(o.shipping) * 100) / 100);
  const goodsNet = num_(o.order_total) > 0 ? Math.round((num_(o.order_total) - ship) * 100) / 100 : 0;
  if (goodsNet > 0 && !(o.discount > 0) && Math.abs(sub - goodsNet) > 0.01 && sub > 0) {
    const f = goodsNet / sub; let acc = 0;
    items.forEach(function (it, i) {
      it.line_total = i === items.length - 1 ? Math.round((goodsNet - acc) * 100) / 100 : Math.round(it.line_total * f * 100) / 100;
      acc += it.line_total; it.unit_price = it.qty ? Math.round(it.line_total / it.qty * 100) / 100 : 0;
    });
    sub = goodsNet;
  }
  const autoHidden = flushStock_(idx, user);
  const disc = Math.min(sub, Math.max(0, o.discount || 0));
  const total = Math.round((sub - disc + ship) * 100) / 100;
  const sales = readTable_('Sales');
  const billId = newBillId_(sales, o.when, 'LN');
  const bill = { bill_id: billId, datetime: o.when, event_name: '', subtotal: sub, discount_type: 'baht', discount_value: disc, discount_amount: disc, total: total, payment_method: 'transfer',
    note: o.channel + ' #' + o.order_no, shipping_fee: ship || '', staff: user.display_name, client_id: o.channel + ':' + o.order_no, warehouse_id: o.wh,
    shop_id: (loadWarehouses_().filter(function (w) { return w.warehouse_id === o.wh; })[0] || {}).shop_id || '', customer_name: o.customer || '', channel: o.channel, ext_order_no: o.order_no };
  appendRow_('Sales', bill);
  appendRows_('SaleItems', items.map(function (it, i) { return Object.assign({ bill_id: billId, line_no: i + 1 }, it); }));
  log_(user, 'ขาย', 'บิล', billId, o.channel, 'ออเดอร์ ' + o.channel + ' #' + o.order_no + ' · ยอด ' + total + ' ฿ · ' + whName_(o.wh) + ' · ' + items.map(function (i) { return i.item_name + ' ×' + i.qty; }).join(', ') + (autoHidden.length ? ' · ปิดขายอัตโนมัติ: ' + autoHidden.join(', ') : ''));
  return bill;
}
/** ตั้งเวลาดึงอัตโนมัติทุก 10 นาที (เรียกจาก setup ใน editor — ต้องมีสิทธิ์ ScriptApp) */
function installCron_() {
  if (typeof ScriptApp === 'undefined') return 'ไม่มี ScriptApp';
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'cron'; });
  if (!has) ScriptApp.newTrigger('cron').timeBased().everyMinutes(10).create();
  return has ? 'มีอยู่แล้ว' : 'สร้างแล้ว';
}
/** ทำงานทุก 10 นาที (Loader.gs → cron) */
function cron() {
  ensureSetup_();
  try { autoBackup_(); } catch (e) { withLock_(function () { setSettingsRaw_({ backup_last_error: now_() + ' · ' + (e && e.message ? e.message : e) }); }); }
  const st = lineSettings_();
  if (st.enabled && lineKey_()) {
    try { lineSync_({}, LINE_USER); }
    catch (e) { withLock_(function () { setSettingsRaw_({ line_last_sync: now_(), line_last_result: 'ผิดพลาด: ' + (e && e.message ? e.message : e) }); }); }
  }
}

/* ---------------- รหัสอนุญาตเปลี่ยนคลังที่ขาย (master ออกให้ · ใช้ครั้งเดียว · หมดอายุ 5 นาที) ---------------- */
const WH_CODE_MIN = 5;
function whCodeOut_(rows) {
  const now = Date.now();
  const act = rows.filter(function (r) { return str_(r.status) === 'active' && num_(r.expires_ms) > now; }).pop();
  const hist = rows.filter(function (r) { return str_(r.status) === 'used'; }).slice(-15).reverse().map(function (r) {
    return { code_id: str_(r.code_id), used_at: str_(r.used_at), used_by: str_(r.used_by), issued_by: str_(r.issued_by), from: whName_(str_(r.from_wh)), to: whName_(str_(r.to_wh)) };
  });
  return { code: act ? str_(act.code) : '', code_id: act ? str_(act.code_id) : '', expires_ms: act ? num_(act.expires_ms) : 0, server_ms: now, history: hist };
}
function issueWhCode_(rows, user) {
  rows.filter(function (r) { return str_(r.status) === 'active'; }).forEach(function (r) { updateRow_('WhCodes', r._row, { status: 'replaced' }); r.status = 'replaced'; });
  const code = String(100000 + Math.floor(Math.random() * 900000));
  const rec = { code_id: nextId_(rows, 'code_id', 'WC', 5), code: code, created_at: now_(), expires_ms: Date.now() + WH_CODE_MIN * 60000, issued_by: user.display_name, status: 'active' };
  appendRow_('WhCodes', rec);
  rows.push(rec);
}
/** master เปิดดูรหัส: ใช้รหัสที่ยังไม่หมดอายุ ถ้าไม่มี ออกใหม่ */
function currentWhCode_(p, user) {
  return withLock_(function () {
    const rows = readTable_('WhCodes');
    const now = Date.now();
    if (!rows.some(function (r) { return str_(r.status) === 'active' && num_(r.expires_ms) > now; })) issueWhCode_(rows, user);
    return whCodeOut_(rows);
  });
}
function newWhCode_(p, user) {
  return withLock_(function () { const rows = readTable_('WhCodes'); issueWhCode_(rows, user); return whCodeOut_(rows); });
}
/** หน้าขายใส่รหัส → ใช้แล้วทิ้ง · ผิดเกิน 5 ครั้ง ล็อก 15 นาที */
function verifyWhCode_(p, user) {
  const cache = CacheService.getScriptCache();
  const fk = 'whfail_' + str_(user.username).toLowerCase();
  const fails = num_(cache.get(fk));
  if (fails >= 5) throw new Error('ใส่รหัสผิดหลายครั้ง ล็อกไว้ 15 นาที');
  const code = str_(p.code).replace(/\D/g, '');
  return withLock_(function () {
    const now = Date.now();
    const r = readTable_('WhCodes').filter(function (x) { return str_(x.status) === 'active' && str_(x.code) === code && num_(x.expires_ms) > now; })[0];
    if (!r) {
      cache.put(fk, String(fails + 1), 900);
      log_(user, 'รหัสผิด', 'เปลี่ยนคลัง', '', '', 'ใส่รหัสอนุญาตผิด (ครั้งที่ ' + (fails + 1) + ')');
      throw new Error('รหัสไม่ถูกต้องหรือหมดอายุแล้ว' + (fails + 1 >= 5 ? ' — ล็อกไว้ 15 นาที' : ' (ลองได้อีก ' + (4 - fails) + ' ครั้ง)'));
    }
    updateRow_('WhCodes', r._row, { status: 'used', used_at: now_(), used_by: user.display_name });
    cache.remove(fk);
    cache.put('whgrant_' + str_(r.code_id), str_(user.username).toLowerCase(), 900);
    return { grant: str_(r.code_id) };
  });
}
/** บันทึกว่าเปลี่ยนคลังจากไหนไปไหน (แอดมิน / master ไม่ต้องมีรหัส · พนักงานขายต้องมีรหัสอนุญาต) */
function logWhChange_(p, user) {
  const from = str_(p.from), to = str_(p.to), grant = str_(p.grant);
  const free = isMaster_(user) || str_(user.role) === 'admin';
  if (!free) {
    const cache = CacheService.getScriptCache();
    if (!grant || cache.get('whgrant_' + grant) !== str_(user.username).toLowerCase()) throw new Error('ไม่มีสิทธิ์เปลี่ยนคลัง — ขอรหัสอนุญาตใหม่');
    withLock_(function () {
      const r = readTable_('WhCodes').filter(function (x) { return str_(x.code_id) === grant; })[0];
      if (r) updateRow_('WhCodes', r._row, { from_wh: from, to_wh: to });
    });
  }
  const shopName = function (id) { return (loadShops_().filter(function (x) { return x.shop_id === id; })[0] || {}).label || '-'; };
  log_(user, 'เปลี่ยนคลัง', 'จุดขาย', to, whName_(to), 'คลัง ' + (whName_(from) || '-') + ' → ' + whName_(to) +
    (str_(p.shop_to) && str_(p.shop_to) !== str_(p.shop_from) ? ' · บริษัท ' + shopName(str_(p.shop_from)) + ' → ' + shopName(str_(p.shop_to)) : '') + (grant ? ' · รหัส ' + grant : ' · ' + (ROLE_LABEL[user.role] || user.role)));
  return { ok: true };
}

/* ---------------- สรุปสต็อก ณ วันที่เลือก ----------------
 * สต็อกตอนนี้ (ชีต Stock) ย้อนรายการที่เกิด "หลังสิ้นวันที่เลือก" กลับ:
 *   StockIn (รับเข้า/นำสินค้าออก/ย้าย/นับ/ปรับ/แกะกล่อง/คืนสต็อกตอนยกเลิกบิล) และ SaleItems ของบิลขาย (รวมบิลที่ยกเลิก — การคืนอยู่ใน StockIn แล้ว)
 *   แถวเก่าก่อนมีหลายคลัง (warehouse_id ว่าง) = คลังแรกที่ระบบสร้าง */
function stockSummary_(p) {
  const date = dateStr_(p.date) || today_();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('วันที่ไม่ถูกต้อง');
  const end = date + ' 23:59:59';
  const whs = loadWarehouses_();
  const legacy = (whs.slice().sort(function (a, b) { return a.warehouse_id < b.warehouse_id ? -1 : 1; })[0] || {}).warehouse_id || '';
  // คลังที่ต้องการ: warehouse_ids (หลายคลัง) หรือ warehouse_id (คลังเดียว) · ว่าง = ทุกคลัง
  const wantSet = {}; (p.warehouse_ids || (p.warehouse_id ? [p.warehouse_id] : [])).forEach(function (x) { if (str_(x)) wantSet[str_(x)] = true; });
  const wantAny = Object.keys(wantSet).length > 0;
  const wantWh = wantAny ? 'x' : '';
  const stock = stockMap_();
  const q = {};   // q[wh][item] = จำนวน ณ วันที่เลือก
  Object.keys(stock).forEach(function (w) { q[w] = Object.assign({}, stock[w]); });
  const add = function (w, id, n) { w = w || legacy; (q[w] = q[w] || {})[id] = (q[w][id] || 0) + n; };
  if (date < today_() || p.force) {
    readTable_('StockIn').forEach(function (r) { if (str_(r.datetime) > end) add(str_(r.warehouse_id), str_(r.item_id), -num_(r.qty)); });
    const bills = {};
    readTable_('Sales').forEach(function (r) { if (str_(r.datetime) > end) bills[str_(r.bill_id)] = str_(r.warehouse_id); });
    readTable_('SaleItems').forEach(function (r) { const b = str_(r.bill_id); if (b in bills) add(bills[b], str_(r.item_id), num_(r.qty)); });
  }
  // รายการสินค้า (สินค้าธรรมดา + ไซซ์/สี) ตามลำดับที่จัดไว้
  const items = [];
  const prods = bySortOrder_(readTable_('Products')), vars = readTable_('Variants');
  prods.forEach(function (r) {
    const base = { cat: str_(r.category), unit: str_(r.unit), price: num_(r.price), cost: num_(r.cost), active: bool_(r.active) };
    if (bool_(r.has_variants)) vars.filter(function (v) { return str_(v.product_id) === str_(r.product_id); }).forEach(function (v) {
      items.push(Object.assign({}, base, { id: str_(v.variant_id), name: str_(r.name) + ' ' + [str_(v.size), str_(v.color)].filter(Boolean).join(' / '), sku: str_(v.sku), price: num_(v.price) || base.price }));
    });
    else items.push(Object.assign({}, base, { id: str_(r.product_id), name: str_(r.name), sku: str_(r.sku) }));
  });
  const list = whs.filter(function (w) { return wantAny ? !!wantSet[w.warehouse_id] : (w.active || Object.keys(q[w.warehouse_id] || {}).some(function (k) { return q[w.warehouse_id][k]; })); });
  const rows = items.map(function (it) {
    const by = {}; let tot = 0;
    list.forEach(function (w) { const n = Math.round(((q[w.warehouse_id] || {})[it.id] || 0) * 1000) / 1000; by[w.warehouse_id] = n; tot += n; });
    return Object.assign(it, { qty: by, total: tot });
  });
  const lots = {};
  loadLots_(true).forEach(function (l) { (lots[l.item_id] = lots[l.item_id] || []).push({ lot_no: l.lot_no, exp_date: l.exp_date }); });
  // ของที่ส่งย้ายแล้วแต่ปลายทางยังไม่รับ ณ วันนั้น (ไม่อยู่ในคลังไหน)
  const transit = [];
  readTable_('Transfers').forEach(function (t) {
    if (str_(t.created_at) > end) return;
    if (str_(t.status) === 'received' && str_(t.received_at) <= end) return;
    if (str_(t.status) === 'cancelled' && str_(t.cancelled_at) <= end) return;
    if (wantAny && !wantSet[str_(t.from_wh)] && !wantSet[str_(t.to_wh)]) return;
    let its = []; try { its = JSON.parse(str_(t.items_json) || '[]'); } catch (e) {}
    transit.push({ transfer_id: str_(t.transfer_id), from: whName_(str_(t.from_wh)), to: whName_(str_(t.to_wh)), items: its.map(function (o) { return o.name + ' ×' + num_(o.qty_sent); }).join(', '), qty: its.reduce(function (a, o) { return a + num_(o.qty_sent); }, 0) });
  });
  return { transit: transit, date: date, today: today_(), warehouses: list.map(function (w) { return { warehouse_id: w.warehouse_id, name: w.name }; }), rows: rows, lots: lots };
}

/* ---------------- แกะกล่อง (สินค้าแบบกล่อง → หน่วยย่อย) ----------------
 * { warehouse_id, box_id, boxes } → กล่อง −boxes, หน่วยย่อย +boxes×pack_qty ในคลังเดียวกัน (พนักงานขายทำได้) */
function unpackBox_(p, user) {
  const n = Math.max(1, Math.round(num_(p.boxes) || 1));
  const wh = validWh_(p.warehouse_id);
  return withLock_(function () {
    const idx = stockIndex_(wh);
    const box = idx[str_(p.box_id)];
    if (!box || box.sheet !== 'Products' || !str_(box.product.pack_of)) throw new Error('สินค้านี้ไม่ใช่สินค้าแบบกล่อง');
    const childId = str_(box.product.pack_of), per = num_(box.product.pack_qty);
    const child = idx[childId];
    if (!child || per < 1) throw new Error('ตั้งค่าสินค้าหน่วยย่อยของกล่องไม่ถูกต้อง');
    const have = whQty_(idx, wh, box.product.product_id);
    if (have < n) throw new Error(box.name + ' ใน' + whName_(wh) + 'มี ' + have + ' กล่อง ไม่พอแกะ ' + n + ' กล่อง');
    const boxLeft = changeStock_(idx, str_(box.product.product_id), -n, wh);
    const childNow = changeStock_(idx, childId, n * per, wh);
    flushStock_(idx, user);
    const when = now_();
    const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
    const note = 'แกะกล่อง ' + box.name + ' ' + n + ' กล่อง → ' + child.name + ' ' + (n * per);
    appendRows_('StockIn', [
      { stockin_id: 'S' + pad_(base, 4), datetime: when, event_name: str_(p.event_name), item_id: str_(box.product.product_id), qty: -n, note: note, staff: user.display_name, warehouse_id: wh, ref: 'แกะกล่อง' },
      { stockin_id: 'S' + pad_(base + 1, 4), datetime: when, event_name: str_(p.event_name), item_id: childId, qty: n * per, note: note, staff: user.display_name, warehouse_id: wh, ref: 'แกะกล่อง' }
    ]);
    // หน่วยย่อยที่เคยถูกปิดขาย (ของหมด) → เปิดขายอีกครั้ง
    let activated = false;
    if (!bool_(child.product.active)) { updateRow_('Products', child.row, { active: true }); activated = true; }
    catalogChanged_();
    log_(user, 'แกะกล่อง', 'สต็อก', str_(box.product.product_id), box.name, note + ' · ' + whName_(wh) + (activated ? ' · เปิดขาย ' + child.name : ''));
    return { box_id: str_(box.product.product_id), box_qty: boxLeft, child_id: childId, child_qty: childNow, added: n * per, activated: activated };
  });
}

/* ---------------- Members (ระบบสมาชิก CRM) ----------------
 * ฐานสมาชิกใช้ร่วมทุกร้าน · หาได้จากชื่อหรือเบอร์ · แต้มจากยอดสุทธิ · ระดับตามยอดซื้อสะสม (ส่วนลด % ต่อบิล) */
function crmCfg_() {
  const st = settingsMap_();
  const g = function (k) { return str_(st[k]) !== '' ? st[k] : DEFAULT_SETTINGS[k]; };
  let tiers = [];
  try { tiers = JSON.parse(g('crm_tiers')); } catch (e) {}
  if (!Array.isArray(tiers) || !tiers.length) tiers = JSON.parse(DEFAULT_SETTINGS.crm_tiers);
  tiers = tiers.map(function (t) { return { name: str_(t.name) || 'Member', min: Math.max(0, num_(t.min)), discount: Math.min(100, Math.max(0, num_(t.discount))) }; })
    .sort(function (a, b) { return a.min - b.min; });
  return { point_baht: Math.max(1, num_(g('crm_point_baht'))), redeem_points: Math.max(1, Math.round(num_(g('crm_redeem_points')))), redeem_baht: Math.max(0, num_(g('crm_redeem_baht'))), tiers: tiers };
}
function tierOf_(spent, cfg) {
  let t = cfg.tiers[0];
  cfg.tiers.forEach(function (x) { if (spent >= x.min) t = x; });
  return t;
}
/* เบอร์โทร / เลขภาษีที่ Sheets เคยแปลงเป็นตัวเลขจนเลข 0 หน้าหาย → เติมกลับตอนอ่าน */
const normPhone_ = function (v) { const d = str_(v).replace(/\D/g, ''); return (d.length === 9 && /^[689]/.test(d)) || (d.length === 8 && /^[2-7]/.test(d)) ? '0' + d : d; };
const normTax_ = function (v) { const d = str_(v).replace(/[\s-]/g, ''); return /^\d{12}$/.test(d) ? '0' + d : str_(v); };
function cleanMember_(r, cfg) {
  const spent = num_(r.total_spent);
  const t = tierOf_(spent, cfg || crmCfg_());
  return {
    member_id: str_(r.member_id), created_at: str_(r.created_at), name: str_(r.name), phone: normPhone_(r.phone), birthday: dateStr_(r.birthday) || str_(r.birthday),
    line_id: str_(r.line_id), address: str_(r.address), addr_line: str_(r.addr_line), addr_sub: str_(r.addr_sub), addr_dist: str_(r.addr_dist), addr_prov: str_(r.addr_prov), addr_zip: str_(r.addr_zip).replace(/^'/, ''), tax_id: normTax_(r.tax_id), branch: str_(r.branch), tags: str_(r.tags), note: str_(r.note),
    points: num_(r.points), total_spent: spent, visits: num_(r.visits), last_visit: str_(r.last_visit), tier: t.name, discount: t.discount,
    active: r.active === '' || r.active === undefined ? true : bool_(r.active), created_by: str_(r.created_by), updated_at: str_(r.updated_at),
    line_linked: !!str_(r.line_uid), line_name: str_(r.line_name), line_linked_at: str_(r.line_linked_at)
  };
}
/** รายชื่อแบบย่อสำหรับหน้าขาย (เก็บในเครื่อง ค้นได้ตอนออฟไลน์) */
function membersLite_() {
  const cfg = crmCfg_();
  return { cfg: cfg, members: readTable_('Members').map(function (r) { return cleanMember_(r, cfg); }).filter(function (m) { return m.active; }).map(function (m) {
    return { member_id: m.member_id, name: m.name, phone: m.phone, birthday: m.birthday, tier: m.tier, discount: m.discount, points: m.points, address: m.address, tax_id: m.tax_id, branch: m.branch };
  }) };
}
function listMembers_() {
  const cfg = crmCfg_();
  return { cfg: cfg, members: readTable_('Members').map(function (r) { return cleanMember_(r, cfg); }) };
}
/** สมัคร / แก้ไขสมาชิก (พนักงานขายสมัครและแก้ข้อมูลได้ · แต้มแก้ผ่าน adjustPoints เท่านั้น) */
function saveMember_(p, user) {
  const name = str_(p.name), phone = normPhone_(p.phone);
  if (!name) throw new Error('กรุณาใส่ชื่อสมาชิก');
  // เบอร์โทรไม่บังคับ (ลูกค้ายังไม่ให้เบอร์ = เก็บชื่อไว้ก่อน) แต่ยังใช้สิทธิ์สมาชิกไม่ได้จนกว่าจะใส่เบอร์ — ดู memberForSale_
  if (str_(p.phone) && (phone.length < 9 || phone.length > 10)) throw new Error('เบอร์โทรต้องเป็นตัวเลข 9–10 หลัก');
  const taxId = str_(p.tax_id).replace(/[\s-]/g, '');
  if (taxId && !/^\d{13}$/.test(taxId)) throw new Error('เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก');
  const bday = str_(p.birthday);
  if (bday && !/^\d{4}-\d{2}-\d{2}$/.test(bday)) throw new Error('วันเกิดไม่ถูกต้อง');
  return withLock_(function () {
    const rows = readTable_('Members');
    const id = str_(p.member_id);
    const dup = phone && rows.filter(function (r) { return normPhone_(r.phone) === phone && str_(r.member_id) !== id; })[0];
    if (dup) throw new Error('เบอร์ ' + phone + ' เป็นสมาชิกอยู่แล้ว (' + str_(dup.name) + ')');
    // ที่อยู่แยกช่อง (เลขที่/ซอย/ถนน · ตำบล/แขวง · อำเภอ/เขต · จังหวัด · รหัสไปรษณีย์) → ประกอบเป็น address บรรทัดเดียวไว้ใช้ในใบเสร็จ
    const AP = ['addr_line', 'addr_sub', 'addr_dist', 'addr_prov', 'addr_zip'], parts = {};
    const hasParts = AP.some(function (k) { return p[k] !== undefined; });
    if (hasParts) {
      AP.forEach(function (k) { parts[k] = str_(p[k]).replace(/\s+/g, ' ').trim(); });
      parts.addr_zip = parts.addr_zip.replace(/\D/g, '').slice(0, 5);
      const bkk = /กรุงเทพ/.test(parts.addr_prov);
      p.address = [parts.addr_line, parts.addr_sub && (bkk ? 'แขวง' : 'ต.') + parts.addr_sub, parts.addr_dist && (bkk ? 'เขต' : 'อ.') + parts.addr_dist, parts.addr_prov && (bkk ? '' : 'จ.') + parts.addr_prov, parts.addr_zip].filter(String).join(' ');
    }
    const data = Object.assign({ name: name, phone: phone, birthday: bday, line_id: str_(p.line_id), address: str_(p.address), tax_id: taxId, branch: str_(p.branch),
      tags: str_(p.tags).split(',').map(function (x) { return x.trim(); }).filter(Boolean).join(', '), note: str_(p.note), updated_at: now_() }, parts);
    if (p.active !== undefined && isAdmin_(user)) data.active = !!p.active;
    if (id) {
      const r = rows.filter(function (x) { return str_(x.member_id) === id; })[0];
      if (!r) throw new Error('ไม่พบสมาชิก');
      const before = cleanMember_(r);
      updateRow_('Members', r._row, data);
      const d = diff_({ name: before.name, phone: before.phone, birthday: before.birthday, line_id: before.line_id, address: before.address, tax_id: before.tax_id, branch: before.branch, tags: before.tags, note: before.note },
        { name: data.name, phone: data.phone, birthday: data.birthday, line_id: data.line_id, address: data.address, tax_id: data.tax_id, branch: data.branch, tags: data.tags, note: data.note });
      if (d || data.active !== undefined && data.active !== before.active) log_(user, 'แก้ไข', 'สมาชิก', id, name, (d || '') + (data.active !== undefined && data.active !== before.active ? ' · ' + (data.active ? 'เปิดใช้' : 'ปิดใช้') : ''));
      return { member: cleanMember_(Object.assign({}, r, data)) };
    }
    const rec = Object.assign({ member_id: nextId_(rows, 'member_id', 'M', 5), created_at: now_(), points: 0, total_spent: 0, visits: 0, last_visit: '', active: true, created_by: user.display_name }, data);
    appendRow_('Members', rec);
    log_(user, 'สมัคร', 'สมาชิก', rec.member_id, name, phone ? 'เบอร์ ' + phone : 'ยังไม่มีเบอร์ (ยังใช้สิทธิ์สมาชิกไม่ได้)');
    return { member: cleanMember_(rec) };
  });
}
/** ใส่เบอร์ให้สมาชิกที่ยังไม่มีเบอร์ (จากหน้าขาย) — แก้เฉพาะเบอร์ ข้อมูลอื่นไม่เปลี่ยน · เบอร์เดิมมีแล้วแก้ที่หลังบ้าน */
function setMemberPhone_(p, user) {
  const phone = normPhone_(p.phone), id = str_(p.member_id);
  if (phone.length < 9 || phone.length > 10) throw new Error('เบอร์โทรต้องเป็นตัวเลข 9–10 หลัก');
  return withLock_(function () {
    const rows = readTable_('Members');
    const r = rows.filter(function (x) { return str_(x.member_id) === id; })[0];
    if (!r) throw new Error('ไม่พบสมาชิก');
    const had = normPhone_(r.phone);
    if (had && had !== phone) throw new Error('สมาชิกนี้มีเบอร์แล้ว — แก้เบอร์ได้ที่หลังบ้าน');
    const dup = rows.filter(function (x) { return normPhone_(x.phone) === phone && str_(x.member_id) !== id; })[0];
    if (dup) throw new Error('เบอร์ ' + phone + ' เป็นสมาชิกอยู่แล้ว (' + str_(dup.name) + ')');
    if (!had) {
      updateRow_('Members', r._row, { phone: phone, updated_at: now_() });
      log_(user, 'แก้ไข', 'สมาชิก', id, str_(r.name), 'ใส่เบอร์ ' + phone + ' (เริ่มใช้สิทธิ์สมาชิกได้)');
    }
    return { member: cleanMember_(Object.assign({}, r, { phone: phone })) };
  });
}
function getMember_(p) {
  const cfg = crmCfg_();
  const r = readTable_('Members').filter(function (x) { return str_(x.member_id) === str_(p.member_id); })[0];
  if (!r) throw new Error('ไม่พบสมาชิก');
  const bills = readTable_('Sales').filter(function (x) { return str_(x.member_id) === str_(p.member_id); }).map(cleanSale_).reverse().slice(0, 100);
  const log = readTable_('PointsLog').filter(function (x) { return str_(x.member_id) === str_(p.member_id); }).reverse().slice(0, 100)
    .map(function (x) { return { datetime: str_(x.datetime), bill_id: str_(x.bill_id), type: str_(x.type), points: num_(x.points), balance: num_(x.balance), note: str_(x.note), staff: str_(x.staff) }; });
  return { member: cleanMember_(r, cfg), bills: bills, log: log, cfg: cfg };
}
function pointsLog_(memberId, billId, type, pts, balance, note, user) {
  const rows = readTable_('PointsLog');
  appendRow_('PointsLog', { pt_id: nextId_(rows, 'pt_id', 'PT', 6), datetime: now_(), member_id: memberId, bill_id: billId, type: type, points: pts, balance: balance, note: note, staff: user.display_name });
}
/* ---------- หน้าสมาชิกฝั่งลูกค้า (เปิดใน LINE ผ่าน LIFF) ----------
 * ทุกคำขอแนบ id_token ของ LINE → ตรวจกับ LINE (oauth2/v2.1/verify) ได้ sub = LINE user id ที่ปลอมไม่ได้
 * เชื่อมบัญชี: ลูกค้าเห็นรหัส 6 หลักในหน้า LINE → บอกพนักงาน → พนักงานกรอกในข้อมูลสมาชิก (เห็นตัวลูกค้าจริง) */
const MB_SYS_USER = { user_id: '', username: 'line', display_name: 'LINE (ลูกค้า)' };
function mbConfig_() {
  const st = settingsMap_();
  return { liff_id: str_(st.liff_id), shop_name: str_(st.shop_name) || 'MayProtein', ready: !!(str_(st.liff_id) && str_(st.line_login_channel_id)) };
}
function lineVerify_(idToken) {
  idToken = str_(idToken);
  if (!idToken) throw new Error('line_login_required');
  const st = settingsMap_(), ch = str_(st.line_login_channel_id);
  if (!ch) throw new Error('ร้านยังไม่ได้ตั้งค่าหน้าสมาชิก LINE');
  const cache = CacheService.getScriptCache();
  const key = 'lv_' + hash_(idToken, 'lv').slice(0, 40);
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', { method: 'post', muteHttpExceptions: true, payload: { id_token: idToken, client_id: ch } });
  let j = {}; try { j = JSON.parse(res.getContentText()); } catch (e) {}
  if (res.getResponseCode() !== 200 || !j.sub) throw new Error('line_login_required');
  const who = { uid: str_(j.sub), name: str_(j.name), picture: str_(j.picture) };
  cache.put(key, JSON.stringify(who), 300);
  return who;
}
function memberByUid_(uid) {
  return readTable_('Members').filter(function (r) { return str_(r.line_uid) === uid && (r.active === '' || r.active === undefined || bool_(r.active)); })[0];
}
function mbCard_(r) {
  const cfg = crmCfg_(), m = cleanMember_(r, cfg);
  const i = cfg.tiers.map(function (t) { return t.name; }).indexOf(m.tier);
  const next = cfg.tiers[i + 1] || null;
  const log = readTable_('PointsLog').filter(function (x) { return str_(x.member_id) === m.member_id; }).reverse().slice(0, 30)
    .map(function (x) { return { datetime: str_(x.datetime), type: str_(x.type), points: num_(x.points), balance: num_(x.balance), note: str_(x.type) === 'adjust' ? '' : str_(x.note) }; });
  const ph = m.phone;
  return {
    member: { member_id: m.member_id, name: m.name, phone: ph ? ph.slice(0, 3) + '-xxx-' + ph.slice(-4) : '', points: m.points, total_spent: m.total_spent, tier: m.tier, discount: m.discount,
      visits: m.visits, created_at: m.created_at, next_tier: next ? { name: next.name, min: next.min, discount: next.discount, need: Math.max(0, next.min - m.total_spent) } : null,
      tier_floor: cfg.tiers[i] ? cfg.tiers[i].min : 0 },
    cfg: { point_baht: cfg.point_baht, redeem_points: cfg.redeem_points, redeem_baht: cfg.redeem_baht, tiers: cfg.tiers },
    log: log
  };
}
/** รหัสเชื่อมบัญชี 6 หลัก (อายุ 10 นาที) — ลูกค้าบอกพนักงาน → พนักงานกรอกในข้อมูลสมาชิกเพื่อเชื่อม */
const MB_CODE_TTL = 600;
function mbLinkCode_(who) {
  const c = CacheService.getScriptCache();
  let code = c.get('mbu_' + who.uid);
  if (code && c.get('mbc_' + code)) return code;
  for (let k = 0; k < 20; k++) {
    code = String(100000 + Math.floor(Math.random() * 900000));
    if (!c.get('mbc_' + code)) break;
  }
  c.put('mbc_' + code, JSON.stringify({ uid: who.uid, name: who.name }), MB_CODE_TTL);
  c.put('mbu_' + who.uid, code, MB_CODE_TTL);
  return code;
}
function mbMe_(p) {
  const who = lineVerify_(p.id_token);
  const r = memberByUid_(who.uid);
  if (!r) {
    const q = pendingLinkReq_(who.uid);
    return { linked: false, line: { name: who.name, picture: who.picture }, pending: q ? { phone: maskPhone_(q.phone), at: str_(q.created_at) } : null };
  }
  return Object.assign({ linked: true, line: { name: who.name, picture: who.picture } }, mbCard_(r));
}
/* ---------- เชื่อมบัตรสมาชิกเดิมกับ LINE แบบส่งคำขอ: ลูกค้าใส่เบอร์ → แอดมินกดอนุมัติในหลังบ้าน (ไม่ต้องกรอกรหัส) ---------- */
function maskPhone_(ph) { ph = normPhone_(ph); return ph ? ph.slice(0, 3) + '-xxx-' + ph.slice(-4) : ''; }
function pendingLinkReq_(uid) { return readTable_('LineLinkReqs').filter(function (q) { return str_(q.line_uid) === uid && str_(q.status) === 'pending'; }).pop() || null; }
function mbRequestLink_(p) {
  const who = lineVerify_(p.id_token);
  if (memberByUid_(who.uid)) throw new Error('LINE นี้เชื่อมกับบัตรสมาชิกอยู่แล้ว');
  const phone = normPhone_(p.phone);
  if (phone.length < 9 || phone.length > 10) throw new Error('ใส่เบอร์โทรให้ถูกต้อง');
  const c = CacheService.getScriptCache(), k = 'mblr_' + who.uid;
  if (num_(c.get(k)) >= 5) throw new Error('ส่งคำขอหลายครั้งเกินไป กรุณาติดต่อร้าน');
  c.put(k, String(num_(c.get(k)) + 1), 24 * 3600);
  return withLock_(function () {
    const m = readTable_('Members').filter(function (r) { return normPhone_(r.phone) === phone; })[0];
    if (!m) throw new Error('ไม่พบสมาชิกเบอร์นี้ — สมัครใหม่ได้เลย');
    readTable_('LineLinkReqs').forEach(function (q) { if (str_(q.line_uid) === who.uid && str_(q.status) === 'pending') updateRow_('LineLinkReqs', q._row, { status: 'replaced', resolved_at: now_() }); });
    const n = readTable_('LineLinkReqs').length + 1;
    appendRow_('LineLinkReqs', { req_id: 'LR' + pad_(n, 4), created_at: now_(), line_uid: who.uid, line_name: who.name, phone: phone, member_id: str_(m.member_id), status: 'pending' });
    return { linked: false, pending: { phone: maskPhone_(phone), at: now_() } };
  });
}
function mbCancelLink_(p) {
  const who = lineVerify_(p.id_token);
  return withLock_(function () {
    readTable_('LineLinkReqs').forEach(function (q) { if (str_(q.line_uid) === who.uid && str_(q.status) === 'pending') updateRow_('LineLinkReqs', q._row, { status: 'cancelled', resolved_at: now_() }); });
    return { linked: false, pending: null };
  });
}
/** หลังบ้าน: คำขอเชื่อม LINE ที่รออนุมัติ */
function listLinkRequests_() {
  const mem = {}; readTable_('Members').forEach(function (m) { mem[str_(m.member_id)] = m; });
  return { requests: readTable_('LineLinkReqs').filter(function (q) { return str_(q.status) === 'pending'; }).map(function (q) {
    const m = mem[str_(q.member_id)] || {};
    return { req_id: str_(q.req_id), created_at: str_(q.created_at), line_name: str_(q.line_name), phone: normPhone_(q.phone), member_id: str_(q.member_id), member_name: str_(m.name), member_line: str_(m.line_name), points: num_(m.points) };
  }).reverse() };
}
function resolveLinkRequest_(p, user) {
  return withLock_(function () {
    const q = readTable_('LineLinkReqs').filter(function (x) { return str_(x.req_id) === str_(p.req_id); })[0];
    if (!q || str_(q.status) !== 'pending') throw new Error('คำขอนี้ถูกจัดการไปแล้ว');
    if (!p.approve) {
      updateRow_('LineLinkReqs', q._row, { status: 'rejected', resolved_at: now_(), resolved_by: user.display_name });
      log_(user, 'ปฏิเสธ', 'สมาชิก', str_(q.member_id), str_(q.line_name), 'คำขอเชื่อม LINE ' + str_(q.req_id));
      return listLinkRequests_();
    }
    const rows = readTable_('Members');
    const r = rows.filter(function (m) { return str_(m.member_id) === str_(q.member_id); })[0];
    if (!r) throw new Error('ไม่พบสมาชิก');
    const uid = str_(q.line_uid);
    const other = rows.filter(function (m) { return str_(m.line_uid) === uid && str_(m.member_id) !== str_(r.member_id); })[0];
    if (other) updateRow_('Members', other._row, { line_uid: '', line_name: '', line_linked_at: '' });
    updateRow_('Members', r._row, { line_uid: uid, line_name: str_(q.line_name), line_linked_at: now_() });
    updateRow_('LineLinkReqs', q._row, { status: 'approved', resolved_at: now_(), resolved_by: user.display_name });
    log_(user, 'เชื่อม LINE', 'สมาชิก', str_(r.member_id), str_(r.name), 'อนุมัติคำขอ ' + str_(q.req_id) + ' · LINE: ' + str_(q.line_name) + (other ? ' (ย้ายจาก ' + str_(other.member_id) + ')' : ''));
    return listLinkRequests_();
  });
}
function codeKeyFail_(user) { return 'mbcf_' + str_(user.user_id || user.username); }
function readLinkCode_(code, user) {
  const c = CacheService.getScriptCache(), fk = codeKeyFail_(user);
  if (num_(c.get(fk)) >= 10) throw new Error('กรอกรหัสผิดหลายครั้ง กรุณารอ 15 นาที');
  code = str_(code).replace(/\D/g, '');
  const hit = code.length === 6 ? c.get('mbc_' + code) : null;
  if (!hit) { c.put(fk, String(num_(c.get(fk)) + 1), 15 * 60); throw new Error('รหัสไม่ถูกต้องหรือหมดอายุ ให้ลูกค้าเปิดหน้าสมาชิกใน LINE ใหม่เพื่อรับรหัสล่าสุด'); }
  return { code: code, who: JSON.parse(hit) };
}
/** พนักงาน: ตรวจรหัส → ได้ชื่อ LINE ไว้ยืนยันกับลูกค้า */
function peekLineCode_(p, user) {
  const x = readLinkCode_(p.code, user);
  const r = memberByUid_(x.who.uid);
  return { line_name: x.who.name, already: r ? { member_id: str_(r.member_id), name: str_(r.name) } : null };
}
/** พนักงาน: เชื่อม LINE (จากรหัส) เข้ากับสมาชิก */
function linkMemberLine_(p, user) {
  return withLock_(function () {
    const x = readLinkCode_(p.code, user);
    const rows = readTable_('Members');
    const r = rows.filter(function (m) { return str_(m.member_id) === str_(p.member_id); })[0];
    if (!r) throw new Error('ไม่พบสมาชิก');
    const other = rows.filter(function (m) { return str_(m.line_uid) === x.who.uid && str_(m.member_id) !== str_(r.member_id); })[0];
    if (other) updateRow_('Members', other._row, { line_uid: '', line_name: '', line_linked_at: '' });   // ย้ายจากบัตรเดิม
    const patch = { line_uid: x.who.uid, line_name: x.who.name, line_linked_at: now_() };
    updateRow_('Members', r._row, patch);
    const c = CacheService.getScriptCache(); c.remove('mbc_' + x.code); c.remove('mbu_' + x.who.uid); c.remove(codeKeyFail_(user));
    log_(user, 'เชื่อม LINE', 'สมาชิก', str_(r.member_id), str_(r.name), 'LINE: ' + x.who.name + (other ? ' (ย้ายจาก ' + str_(other.member_id) + ')' : ''));
    return { member: cleanMember_(Object.assign({}, r, patch)) };
  });
}
function mbRegister_(p) {
  const who = lineVerify_(p.id_token);
  if (memberByUid_(who.uid)) throw new Error('LINE นี้เชื่อมกับบัตรสมาชิกอยู่แล้ว');
  const bd = str_(p.birthday);
  if (bd && (!/^\d{4}-\d{2}-\d{2}$/.test(bd) || bd > today_())) throw new Error('วันเกิดไม่ถูกต้อง');
  const c = CacheService.getScriptCache(), kR = 'mbr_' + who.uid;
  if (num_(c.get(kR)) >= 3) throw new Error('สมัครหลายครั้งเกินไป กรุณาติดต่อร้าน');
  c.put(kR, String(num_(c.get(kR)) + 1), 24 * 3600);
  const ph = normPhone_(p.phone);
  if (ph.length < 9 || ph.length > 10) throw new Error('ใส่เบอร์โทรให้ถูกต้อง'); // สมัครเองผ่าน LINE ยังบังคับเบอร์
  let res;
  try { res = saveMember_({ name: p.name, phone: p.phone, birthday: bd, line_id: '', tags: 'สมัครผ่าน LINE' }, MB_SYS_USER); }
  catch (e) { if (/เป็นสมาชิกอยู่แล้ว/.test(e.message)) throw new Error('เบอร์นี้เป็นสมาชิกอยู่แล้ว — กดปุ่ม "ขอเชื่อมบัตรเดิม" แล้วรอร้านยืนยัน'); throw e; }
  return withLock_(function () {
    const r = readTable_('Members').filter(function (x) { return str_(x.member_id) === res.member.member_id; })[0];
    updateRow_('Members', r._row, { line_uid: who.uid, line_name: who.name, line_linked_at: now_() });
    return Object.assign({ linked: true }, mbCard_(Object.assign({}, r, { line_uid: who.uid })));
  });
}
function mbUnlink_(p) {
  const who = lineVerify_(p.id_token);
  return withLock_(function () {
    const r = memberByUid_(who.uid);
    if (!r) return { linked: false };
    updateRow_('Members', r._row, { line_uid: '', line_name: '', line_linked_at: '' });
    log_(MB_SYS_USER, 'ยกเลิกเชื่อม LINE', 'สมาชิก', str_(r.member_id), str_(r.name), 'ลูกค้ายกเลิกเอง');
    return { linked: false };
  });
}
/** แอดมินยกเลิกการเชื่อม LINE ของสมาชิก (เช่น ลูกค้าเปลี่ยนเครื่อง/บัญชี LINE) */
function unlinkMemberLine_(p, user) {
  return withLock_(function () {
    const r = readTable_('Members').filter(function (x) { return str_(x.member_id) === str_(p.member_id); })[0];
    if (!r) throw new Error('ไม่พบสมาชิก');
    updateRow_('Members', r._row, { line_uid: '', line_name: '', line_linked_at: '' });
    log_(user, 'ยกเลิกเชื่อม LINE', 'สมาชิก', str_(r.member_id), str_(r.name), '');
    return { member: cleanMember_(Object.assign({}, r, { line_uid: '', line_name: '', line_linked_at: '' })) };
  });
}

/** ปรับแต้มเอง (แอดมิน): { member_id, points (+/-), reason } */
function adjustPoints_(p, user) {
  const pts = Math.round(num_(p.points)), reason = str_(p.reason);
  if (!pts) throw new Error('ใส่จำนวนแต้ม (+ เพิ่ม / - ลด)');
  if (!reason) throw new Error('กรุณาใส่เหตุผล');
  return withLock_(function () {
    const r = readTable_('Members').filter(function (x) { return str_(x.member_id) === str_(p.member_id); })[0];
    if (!r) throw new Error('ไม่พบสมาชิก');
    const bal = num_(r.points) + pts;
    updateRow_('Members', r._row, { points: bal, updated_at: now_() });
    pointsLog_(str_(r.member_id), '', 'adjust', pts, bal, reason, user);
    log_(user, 'ปรับแต้ม', 'สมาชิก', str_(r.member_id), str_(r.name), (pts > 0 ? '+' : '') + pts + ' แต้ม → คงเหลือ ' + bal + ' · ' + reason);
    return { member: cleanMember_(Object.assign({}, r, { points: bal })) };
  });
}
/** ตรวจสมาชิกในบิล + คิดส่วนลดระดับ + แลกแต้ม (เรียกใน lock ของ createSale) */
/* ---------------- Affiliate (ผู้แนะนำ) ----------------
 * ใช้กับสินค้าราคาเต็มเท่านั้น (แพ็กเกจ/โปรไม่ร่วม) · ใช้แล้วใส่ส่วนลดท้ายบิลไม่ได้
 * ลูกค้าได้ส่วนลด aff_discount_pct % ของสินค้าราคาเต็ม · ผู้แนะนำได้ค่าแนะนำ aff_commission_pct % ของ (สินค้าราคาเต็ม − ส่วนลดผู้แนะนำ)
 * % ตั้งรวมที่ Settings · ตั้งรายคนได้ (ช่องว่าง = ใช้ค่ารวม) · บิลที่ยกเลิกไม่นับค่าแนะนำ · จ่ายแล้วบันทึกใน AffPayouts */
function affCfg_(st) {
  st = st || settingsMap_();
  return { on: str_(st.aff_on) !== 'off', commission: Math.max(0, Math.min(100, num_(st.aff_commission_pct))), discount: Math.max(0, Math.min(100, num_(st.aff_discount_pct))) };
}
function affPct_(own, def) { return str_(own) === '' ? def : Math.max(0, Math.min(100, num_(own))); }
function affOut_(r, cfg) {
  return { aff_id: str_(r.aff_id), code: str_(r.code), name: str_(r.name), phone: normPhone_(r.phone), payout_info: str_(r.payout_info), note: str_(r.note),
    own_commission: str_(r.commission_pct), own_discount: str_(r.discount_pct),
    commission_pct: affPct_(r.commission_pct, cfg.commission), discount_pct: affPct_(r.discount_pct, cfg.discount),
    active: str_(r.active) === '' ? true : bool_(r.active), created_at: str_(r.created_at) };
}
/** หน้าขาย: รหัส + ชื่อ + % ส่วนลด (ไม่ส่งเบอร์/บัญชี/ค่าแนะนำ) */
function affLiteList_() {
  const cfg = affCfg_();
  if (!cfg.on) return [];
  return readTable_('Affiliates').map(function (r) { return affOut_(r, cfg); }).filter(function (a) { return a.active && a.code; })
    .map(function (a) { return { aff_id: a.aff_id, code: a.code, name: a.name, discount_pct: a.discount_pct }; });
}
function affLite_() { return { affiliates: affLiteList_(), on: affCfg_().on }; }
function affForSale_(p, base) {
  const out = { r: null, amount: 0, discount_pct: 0, commission_pct: 0 };
  const code = str_(p.aff_code).trim().toUpperCase();
  if (!code) return out;
  const cfg = affCfg_();
  if (!cfg.on) { if (p.offline) return out; throw new Error('ระบบผู้แนะนำปิดอยู่'); }
  const r = readTable_('Affiliates').filter(function (x) { return str_(x.code).toUpperCase() === code; })[0];
  if (!r) { if (p.offline) return out; throw new Error('ไม่พบรหัสผู้แนะนำ ' + code); }
  const a = affOut_(r, cfg);
  if (!a.active && !p.offline) throw new Error('รหัสผู้แนะนำ ' + code + ' ปิดใช้งานอยู่');
  if (!(base > 0) && !p.offline) throw new Error('รหัสผู้แนะนำใช้ได้กับสินค้าราคาเต็มเท่านั้น (แพ็กเกจ/โปรโมชันไม่ร่วม) — บิลนี้ไม่มีสินค้าราคาเต็ม');
  out.r = r; out.discount_pct = a.discount_pct; out.commission_pct = a.commission_pct;
  const left = Math.max(0, base);
  out.amount = Math.min(left, Math.round(left * a.discount_pct) / 100);
  return out;
}
function affList_() {
  const cfg = affCfg_();
  const stats = {};
  readTable_('Sales').forEach(function (s) {
    const id = str_(s.aff_id); if (!id || str_(s.status) === 'cancelled') return;
    const x = stats[id] || (stats[id] = { bills: 0, sales: 0, commission: 0, unpaid: 0, last: '' });
    x.bills++; x.sales += num_(s.total) - num_(s.shipping_fee); x.commission += num_(s.aff_commission);
    if (!str_(s.aff_payout_id)) x.unpaid += num_(s.aff_commission);
    if (str_(s.datetime) > x.last) x.last = str_(s.datetime);
  });
  const r2 = function (v) { return Math.round(v * 100) / 100; };
  return { cfg: cfg, affiliates: readTable_('Affiliates').map(function (r) {
    const a = affOut_(r, cfg), x = stats[a.aff_id] || { bills: 0, sales: 0, commission: 0, unpaid: 0, last: '' };
    return Object.assign(a, { bills: x.bills, sales: r2(x.sales), commission: r2(x.commission), unpaid: r2(x.unpaid), last_sale: x.last });
  }), payouts: readTable_('AffPayouts').map(function (r) {
    return { payout_id: str_(r.payout_id), created_at: str_(r.created_at), aff_id: str_(r.aff_id), aff_name: str_(r.aff_name), bills: num_(r.bills), sales: num_(r.sales), amount: num_(r.amount), date_from: str_(r.date_from), date_to: str_(r.date_to), note: str_(r.note), paid_by: str_(r.paid_by) };
  }).reverse() };
}
function affSave_(p, user) {
  return withLock_(function () {
    const rows = readTable_('Affiliates');
    const id = str_(p.aff_id);
    const r = id ? rows.filter(function (x) { return str_(x.aff_id) === id; })[0] : null;
    if (id && !r) throw new Error('ไม่พบผู้แนะนำ ' + id);
    const name = str_(p.name).trim();
    if (!name) throw new Error('ใส่ชื่อผู้แนะนำ');
    let code = str_(p.code).trim().toUpperCase().replace(/\s+/g, '');
    if (code && !/^[A-Z0-9_-]{2,20}$/.test(code)) throw new Error('รหัสใช้ได้เฉพาะ A-Z 0-9 _ - ยาว 2-20 ตัว');
    const pct = function (v, label) { if (str_(v) === '') return ''; const n = num_(v); if (!(n >= 0 && n <= 100)) throw new Error(label + ' ต้องอยู่ระหว่าง 0-100'); return String(n); };
    const data = { name: name, phone: str_(p.phone), payout_info: str_(p.payout_info), note: str_(p.note),
      commission_pct: pct(p.commission_pct, '% ค่าแนะนำ'), discount_pct: pct(p.discount_pct, '% ส่วนลดลูกค้า'), active: p.active === false ? 'FALSE' : 'TRUE', updated_at: now_() };
    let newId = id;
    if (!r) {
      let max = 0; rows.forEach(function (x) { const m = str_(x.aff_id).match(/(\d+)$/); if (m) max = Math.max(max, +m[1]); });
      newId = 'AF' + pad_(max + 1, 4);
      if (!code) code = 'AF' + pad_(max + 1, 3);
    }
    if (!code) code = str_(r.code);
    if (rows.some(function (x) { return str_(x.code).toUpperCase() === code && str_(x.aff_id) !== newId; })) throw new Error('รหัส ' + code + ' ถูกใช้แล้ว');
    data.code = code;
    if (r) { updateRow_('Affiliates', r._row, data); log_(user, 'แก้ไข', 'ผู้แนะนำ', newId, name, diff_(r, data) || 'แก้ไข'); }
    else { appendRow_('Affiliates', Object.assign({ aff_id: newId, created_at: now_(), created_by: user.display_name }, data)); log_(user, 'เพิ่ม', 'ผู้แนะนำ', newId, name, 'รหัส ' + code); }
    catalogChanged_();
    return affList_();
  });
}
/** สรุปค่าแนะนำตามช่วงวันที่: { from, to, aff_id? } → รายคน + รายการบิล */
function affReport_(p) {
  const from = str_(p.from) || '0000', to = str_(p.to) || '9999';
  const bills = readTable_('Sales').filter(function (s) {
    const d = str_(s.datetime).slice(0, 10);
    return str_(s.aff_id) && str_(s.status) !== 'cancelled' && d >= from && d <= to && (!p.aff_id || str_(s.aff_id) === str_(p.aff_id));
  }).map(function (s) { return { bill_id: str_(s.bill_id), datetime: str_(s.datetime), aff_id: str_(s.aff_id), aff_code: str_(s.aff_code), aff_name: str_(s.aff_name), total: num_(s.total), sales: Math.round((num_(s.total) - num_(s.shipping_fee)) * 100) / 100, discount: num_(s.aff_discount_amount), commission_pct: num_(s.aff_commission_pct), commission: num_(s.aff_commission), payout_id: str_(s.aff_payout_id), staff: str_(s.staff), member_name: str_(s.member_name) || str_(s.customer_name) }; });
  return { bills: bills };
}
/** บันทึกว่าจ่ายค่าแนะนำแล้ว: { aff_id, bill_ids, note } */
function affPay_(p, user) {
  return withLock_(function () {
    const aff = readTable_('Affiliates').filter(function (x) { return str_(x.aff_id) === str_(p.aff_id); })[0];
    if (!aff) throw new Error('ไม่พบผู้แนะนำ');
    const want = {}; (p.bill_ids || []).forEach(function (b) { want[str_(b)] = 1; });
    const sales = readTable_('Sales').filter(function (s) { return want[str_(s.bill_id)] && str_(s.aff_id) === str_(aff.aff_id) && str_(s.status) !== 'cancelled' && !str_(s.aff_payout_id); });
    if (!sales.length) throw new Error('ไม่มีบิลค้างจ่าย');
    const pays = readTable_('AffPayouts');
    let max = 0; pays.forEach(function (x) { const m = str_(x.payout_id).match(/(\d+)$/); if (m) max = Math.max(max, +m[1]); });
    const pid = 'AP' + pad_(max + 1, 4);
    let amt = 0, sum = 0, dmin = '9999', dmax = '';
    sales.forEach(function (s) { amt += num_(s.aff_commission); sum += num_(s.total) - num_(s.shipping_fee); const d = str_(s.datetime).slice(0, 10); if (d < dmin) dmin = d; if (d > dmax) dmax = d; updateRow_('Sales', s._row, { aff_payout_id: pid }); });
    amt = Math.round(amt * 100) / 100;
    appendRow_('AffPayouts', { payout_id: pid, created_at: now_(), aff_id: str_(aff.aff_id), aff_name: str_(aff.name), bills: sales.length, sales: Math.round(sum * 100) / 100, amount: amt, date_from: dmin, date_to: dmax, note: str_(p.note), paid_by: user.display_name });
    log_(user, 'จ่ายค่าแนะนำ', 'ผู้แนะนำ', str_(aff.aff_id), str_(aff.name), pid + ' · ' + sales.length + ' บิล · ' + amt + ' ฿' + (p.note ? ' · ' + str_(p.note) : ''));
    return affList_();
  });
}
function affCancelPayout_(p, user) {
  return withLock_(function () {
    const pr = readTable_('AffPayouts').filter(function (x) { return str_(x.payout_id) === str_(p.payout_id); })[0];
    if (!pr) throw new Error('ไม่พบรายการจ่าย');
    if (/^ยกเลิก/.test(str_(pr.note))) throw new Error('ยกเลิกไปแล้ว');
    readTable_('Sales').forEach(function (s) { if (str_(s.aff_payout_id) === str_(pr.payout_id)) updateRow_('Sales', s._row, { aff_payout_id: '' }); });
    updateRow_('AffPayouts', pr._row, { note: 'ยกเลิก ' + now_() + ' โดย ' + user.display_name + (str_(pr.note) ? ' · ' + str_(pr.note) : ''), amount: 0 });
    log_(user, 'ยกเลิก', 'ผู้แนะนำ', str_(pr.aff_id), str_(pr.aff_name), 'ยกเลิกการจ่าย ' + str_(pr.payout_id));
    return affList_();
  });
}
function memberForSale_(p, subtotal, dAmount, user) {
  const out = { member: null, member_discount_pct: 0, member_discount_amount: 0, points_redeemed: 0, points_discount: 0, cfg: null };
  const id = str_(p.member_id);
  if (!id) return out;
  const r = readTable_('Members').filter(function (x) { return str_(x.member_id) === id; })[0];
  if (!r) { if (p.offline) return out; throw new Error('ไม่พบสมาชิก ' + id); }
  const cfg = crmCfg_();
  out.cfg = cfg; out.member = r;
  r.tier = tierOf_(num_(r.total_spent), cfg).name;
  // ยังไม่มีเบอร์ = ผูกชื่อกับบิล (เก็บยอดซื้อ) แต่ไม่ได้ส่วนลด ไม่ได้แต้ม แลกแต้มไม่ได้
  out.no_phone = !normPhone_(r.phone);
  if (out.no_phone) {
    if (num_(p.redeem_points) > 0) throw new Error('สมาชิกนี้ยังไม่มีเบอร์โทร — ใส่เบอร์ก่อนจึงแลกแต้มได้');
    return out;
  }
  let left = Math.max(0, subtotal - dAmount);
  if (p.member_discount) {
    const pct = tierOf_(num_(r.total_spent), cfg).discount;
    if (pct > 0) { out.member_discount_pct = pct; out.member_discount_amount = Math.min(left, Math.round(left * pct) / 100); left -= out.member_discount_amount; }
  }
  const want = Math.max(0, Math.round(num_(p.redeem_points)));
  if (want) {
    if (want % cfg.redeem_points) throw new Error('แลกแต้มได้ทีละ ' + cfg.redeem_points + ' แต้ม');
    if (want > num_(r.points)) throw new Error('แต้มไม่พอ (มี ' + num_(r.points) + ' แต้ม)');
    const baht = want / cfg.redeem_points * cfg.redeem_baht;
    if (baht > left + 0.001) throw new Error('ส่วนลดจากแต้มเกินยอดที่ต้องจ่าย');
    out.points_redeemed = want; out.points_discount = Math.round(baht * 100) / 100;
  }
  return out;
}
/** บันทึกผลของบิลต่อสมาชิก: sign 1 = ขาย, -1 = ยกเลิกบิล (คืนแต้มที่แลก/หักแต้มที่ได้) → คืนแต้มคงเหลือ */
function applyMemberSale_(r, bill, user, sign, reason) {
  const earned = num_(bill.points_earned), used = num_(bill.points_redeemed);
  let bal = num_(r.points);
  const patch = { total_spent: Math.max(0, Math.round((num_(r.total_spent) + sign * num_(bill.total)) * 100) / 100), visits: Math.max(0, num_(r.visits) + sign), updated_at: now_() };
  if (sign > 0) {
    patch.last_visit = str_(bill.datetime);
    if (used) { bal -= used; pointsLog_(str_(r.member_id), bill.bill_id, 'redeem', -used, bal, 'แลกส่วนลด ' + num_(bill.points_discount) + ' บาท', user); }
    if (earned) { bal += earned; pointsLog_(str_(r.member_id), bill.bill_id, 'earn', earned, bal, 'ยอด ' + num_(bill.total) + ' บาท', user); }
  } else {
    if (earned) { bal -= earned; pointsLog_(str_(r.member_id), bill.bill_id, 'cancel', -earned, bal, 'ยกเลิกบิล · ' + (reason || ''), user); }
    if (used) { bal += used; pointsLog_(str_(r.member_id), bill.bill_id, 'cancel', used, bal, 'คืนแต้มที่แลก (ยกเลิกบิล)', user); }
  }
  patch.points = bal;
  updateRow_('Members', r._row, patch);
  return bal;
}

/* ---------------- Issues (ใบนำสินค้าออก) ----------------
 * เบิกของออกจากคลังไปใช้โดยไม่ได้ขาย: การตลาด ของแถม ใช้ภายใน ชำรุด/หมดอายุ → หักสต็อก + มูลค่าตามต้นทุน */
const ISSUE_PURPOSES = ['การตลาด', 'ของแถม / ของรางวัล', 'ใช้ภายใน', 'ชำรุด / หมดอายุ', 'อื่นๆ'];
function cleanIssue_(r) {
  let items = [];
  try { items = JSON.parse(str_(r.items_json) || '[]'); } catch (e) {}
  return {
    issue_id: str_(r.issue_id), created_at: str_(r.created_at), doc_date: dateStr_(r.doc_date), warehouse_id: str_(r.warehouse_id), warehouse_name: whName_(str_(r.warehouse_id)),
    purpose: str_(r.purpose), campaign: str_(r.campaign), requester: str_(r.requester), approver: str_(r.approver), total_cost: num_(r.total_cost), note: str_(r.note),
    status: str_(r.status) || 'issued', created_by: str_(r.created_by), cancelled_at: str_(r.cancelled_at), cancelled_by: str_(r.cancelled_by), cancel_reason: str_(r.cancel_reason), items: items
  };
}
/** p = { warehouse_id, doc_date, purpose, campaign, requester, approver, note, allow_negative, items: [{ item_id, qty, lot_no, note }] } */
function createIssue_(p, user) {
  const wh = validWh_(p.warehouse_id);
  const purpose = str_(p.purpose);
  if (!purpose) throw new Error('กรุณาเลือกวัตถุประสงค์');
  const lines = (p.items || []).map(function (x) { return { item_id: str_(x.item_id), qty: Math.round(num_(x.qty)), lot_no: str_(x.lot_no), note: str_(x.note) }; }).filter(function (x) { return x.item_id; });
  if (!lines.length) throw new Error('ใบเบิกต้องมีอย่างน้อย 1 รายการ');
  if (lines.some(function (x) { return x.qty <= 0; })) throw new Error('จำนวนต้องมากกว่า 0 ทุกบรรทัด');
  return withLock_(function () {
    const idx = stockIndex_(wh);
    const want = {};
    lines.forEach(function (x) { if (!idx[x.item_id]) throw new Error('ไม่พบสินค้า ' + x.item_id); want[x.item_id] = (want[x.item_id] || 0) + x.qty; });
    const short = Object.keys(want).filter(function (id) { return whQty_(idx, wh, id) < want[id]; });
    if (short.length && !p.allow_negative) throw new Error('SHORT:สต็อกใน' + whName_(wh) + 'ไม่พอ: ' + short.map(function (id) { return idx[id].name + ' (มี ' + whQty_(idx, wh, id) + ' จะเบิก ' + want[id] + ')'; }).join(', '));
    const isId = nextId_(readTable_('Issues'), 'issue_id', 'IS', 4);
    const when = now_();
    let totalCost = 0;
    const items = lines.map(function (x) {
      const it = idx[x.item_id];
      const prod = it.product || (idx[str_(it.variant.product_id)] || {}).product || {};
      const cost = num_(prod.cost), tc = Math.round(cost * x.qty * 100) / 100;
      totalCost += tc;
      const after = changeStock_(idx, x.item_id, -x.qty, wh);
      return { item_id: x.item_id, name: it.name, sku: str_((it.variant || it.product || {}).sku), unit: str_(prod.unit), qty: x.qty, unit_cost: cost, total_cost: tc, lot_no: x.lot_no, note: x.note, stock_after: after };
    });
    totalCost = Math.round(totalCost * 100) / 100;
    const autoHidden = flushStock_(idx, user);
    const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
    appendRows_('StockIn', items.map(function (o, i) {
      return { stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: str_(p.campaign), item_id: o.item_id, qty: -o.qty,
        note: 'นำสินค้าออก ' + isId + ' · ' + purpose + (p.campaign ? ' · ' + str_(p.campaign) : '') + (o.lot_no ? ' · Lot ' + o.lot_no : ''), staff: user.display_name, warehouse_id: wh, ref: isId };
    }));
    const rec = { issue_id: isId, created_at: when, doc_date: dateStr_(p.doc_date) || today_(), warehouse_id: wh, purpose: purpose, campaign: str_(p.campaign), requester: str_(p.requester) || user.display_name,
      approver: str_(p.approver), total_cost: totalCost, note: str_(p.note), status: 'issued', created_by: user.display_name, items_json: JSON.stringify(items) };
    appendRow_('Issues', rec);
    log_(user, 'นำสินค้าออก', 'ใบนำสินค้าออก', isId, purpose + (rec.campaign ? ' · ' + rec.campaign : ''), 'จาก' + whName_(wh) + ' · ' +
      items.map(function (o) { return o.name + ' -' + o.qty; }).join(', ') + ' · มูลค่าทุน ' + totalCost + ' บาท' + (short.length ? ' · เบิกเกินสต็อก' : ''));
    return { issue: cleanIssue_(rec), auto_hidden: autoHidden };
  });
}
/** ประวัติเอกสารคลัง (ใบเบิกระหว่างคลัง · ใบรับเข้า · ใบนำสินค้าออก) ตามช่วงวันที่ — { from, to } (YYYY-MM-DD) ไม่จำกัดจำนวน */
function docHistory_(p) {
  const from = str_(p.from) || '0000', to = str_(p.to) || '9999';
  const inR = function (d) { d = String(d || '').slice(0, 10); return d >= from && d <= to; };
  const whs = loadWarehouses_();
  return {
    transfers: readTable_('Transfers').map(function (r) { return cleanTransfer_(r, whs); }).filter(function (t) { return inR(t.created_at); }).reverse(),
    purchases: readTable_('Purchases').map(cleanPurchase_).filter(function (g) { return inR(g.doc_date || g.created_at); }).reverse(),
    issues: readTable_('Issues').map(cleanIssue_).filter(function (g) { return inR(g.doc_date || g.created_at); }).reverse()
  };
}
function listIssues_() {
  const rows = readTable_('Issues');
  const camp = {};
  rows.forEach(function (r) { const c = str_(r.campaign); if (c) camp[c] = true; });
  return { issues: rows.slice(-80).reverse().map(cleanIssue_), purposes: ISSUE_PURPOSES, campaigns: Object.keys(camp).sort() };
}
/** ยกเลิกใบนำสินค้าออก (ลงผิด) — คืนสต็อกเข้าคลังเดิม: { issue_id, reason } */
function cancelIssue_(p, user) {
  const reason = str_(p.reason);
  if (!reason) throw new Error('กรุณาใส่เหตุผลที่ยกเลิก');
  return withLock_(function () {
    const r = readTable_('Issues').filter(function (x) { return str_(x.issue_id) === str_(p.issue_id); })[0];
    if (!r) throw new Error('ไม่พบใบเบิก');
    if (str_(r.status) === 'cancelled') throw new Error('ใบนี้ถูกยกเลิกไปแล้ว');
    const g = cleanIssue_(r);
    const idx = stockIndex_(g.warehouse_id);
    g.items.forEach(function (o) { if (idx[o.item_id]) changeStock_(idx, o.item_id, o.qty, g.warehouse_id); });
    flushStock_(idx, user);
    const when = now_();
    const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
    appendRows_('StockIn', g.items.map(function (o, i) {
      return { stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: '', item_id: o.item_id, qty: o.qty, note: 'ยกเลิกใบเบิก ' + g.issue_id + ' · ' + reason, staff: user.display_name, warehouse_id: g.warehouse_id, ref: g.issue_id };
    }));
    const patch = { status: 'cancelled', cancelled_at: when, cancelled_by: user.display_name, cancel_reason: reason };
    updateRow_('Issues', r._row, patch);
    log_(user, 'ยกเลิก', 'ใบเบิก', g.issue_id, g.purpose, 'คืนสต็อกเข้า' + g.warehouse_name + ' · ' + reason);
    return { issue: cleanIssue_(Object.assign({}, r, patch)) };
  });
}

/* ---------------- Purchases (ใบรับสินค้าเข้าคลัง — ซื้อเข้า) ----------------
 * ซื้อจากใคร บิลเลขที่ไหน วันไหน สินค้าอะไร จำนวน ราคาทุน lot/EXP → เพิ่มสต็อกเข้าคลังที่เลือก */
function cleanPurchase_(r) {
  let items = [];
  try { items = JSON.parse(str_(r.items_json) || '[]'); } catch (e) {}
  return {
    gr_id: str_(r.gr_id), created_at: str_(r.created_at), doc_date: dateStr_(r.doc_date), warehouse_id: str_(r.warehouse_id), warehouse_name: whName_(str_(r.warehouse_id)),
    supplier: str_(r.supplier), bill_no: str_(r.bill_no), bill_date: dateStr_(r.bill_date), subtotal: num_(r.subtotal), discount: num_(r.discount), vat: num_(r.vat), total: num_(r.total),
    note: str_(r.note), has_bill: !!str_(r.bill_file), status: str_(r.status) || 'received', created_by: str_(r.created_by),
    cancelled_at: str_(r.cancelled_at), cancelled_by: str_(r.cancelled_by), cancel_reason: str_(r.cancel_reason), items: items
  };
}
/**
 * p = { warehouse_id, supplier, bill_no, bill_date, doc_date, discount, vat, note, update_cost, bill_image (base64 jpeg),
 *       items: [{ item_id, qty, unit_cost, lot_no, exp_date }] }
 */
function createPurchase_(p, user) {
  const wh = validWh_(p.warehouse_id);
  const supplier = str_(p.supplier);
  if (!supplier) throw new Error('กรุณาใส่ชื่อผู้ขาย / ซัพพลายเออร์');
  const lines = (p.items || []).map(function (x) {
    return { item_id: str_(x.item_id), qty: Math.round(num_(x.qty)), unit_cost: Math.max(0, num_(x.unit_cost)), lot_no: str_(x.lot_no), exp_date: checkExp_(x.exp_date) };
  }).filter(function (x) { return x.item_id; });
  if (!lines.length) throw new Error('ใบรับสินค้าต้องมีอย่างน้อย 1 รายการ');
  const bad = lines.filter(function (x) { return x.qty <= 0; });
  if (bad.length) throw new Error('จำนวนต้องมากกว่า 0 ทุกบรรทัด');
  // รูปบิล (ถ้ามี) บันทึกก่อนเข้า lock
  let billFile = '';
  if (str_(p.bill_image)) {
    const bytes = Utilities.base64Decode(str_(p.bill_image));
    if (bytes.length > 6 * 1024 * 1024) throw new Error('รูปบิลใหญ่เกิน 6MB');
    billFile = folder_(PURCHASE_FOLDER).createFile(Utilities.newBlob(bytes, 'image/jpeg', 'bill-' + supplier.slice(0, 20) + '-' + str_(p.bill_no) + '-' + Date.now() + '.jpg')).getId();
  }
  return withLock_(function () {
    const idx = stockIndex_(wh);
    const grId = nextId_(readTable_('Purchases'), 'gr_id', 'GR', 4);
    const when = now_();
    let subtotal = 0;
    const items = lines.map(function (x) {
      const it = idx[x.item_id];
      if (!it) throw new Error('ไม่พบสินค้า ' + x.item_id);
      const prod = it.product || (idx[str_(it.variant.product_id)] || {}).product || {};
      const total = Math.round(x.qty * x.unit_cost * 100) / 100;
      subtotal += total;
      const after = changeStock_(idx, x.item_id, x.qty, wh);
      return { item_id: x.item_id, name: it.name, sku: str_((it.variant || it.product || {}).sku), unit: str_(prod.unit), qty: x.qty, unit_cost: x.unit_cost, total: total,
        lot_no: x.lot_no, exp_date: x.exp_date, stock_after: after, old_cost: num_(prod.cost) };
    });
    const autoHidden = flushStock_(idx, user);
    subtotal = Math.round(subtotal * 100) / 100;
    const discount = Math.max(0, num_(p.discount)), vat = Math.max(0, num_(p.vat));
    const total = Math.round((subtotal - discount + vat) * 100) / 100;
    const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
    appendRows_('StockIn', items.map(function (o, i) {
      return { stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: '', item_id: o.item_id, qty: o.qty,
        note: 'ซื้อเข้า ' + grId + ' · ' + supplier + (p.bill_no ? ' บิล ' + str_(p.bill_no) : '') + (o.lot_no ? ' · Lot ' + o.lot_no : ''), staff: user.display_name, warehouse_id: wh, ref: grId };
    }));
    // lot / EXP
    items.forEach(function (o) { if (o.lot_no || o.exp_date) upsertLot_({ item_id: o.item_id, lot_no: o.lot_no, exp_date: o.exp_date, source: grId }, user); });
    // อัปเดตต้นทุนสินค้าเป็นราคาที่ซื้อล่าสุด (เฉพาะสินค้าหลัก ไม่ใช่ตัวเลือกไซซ์/สี)
    const costChanged = [];
    if (p.update_cost) {
      const prods = readTable_('Products');
      items.forEach(function (o) {
        const r = prods.filter(function (x) { return str_(x.product_id) === o.item_id; })[0];
        if (r && o.unit_cost > 0 && num_(r.cost) !== o.unit_cost) { updateRow_('Products', r._row, { cost: o.unit_cost }); costChanged.push(o.name + ' ' + num_(r.cost) + '→' + o.unit_cost); }
      });
      if (costChanged.length) catalogChanged_();
    }
    const rec = { gr_id: grId, created_at: when, doc_date: dateStr_(p.doc_date) || today_(), warehouse_id: wh, supplier: supplier, bill_no: str_(p.bill_no), bill_date: dateStr_(p.bill_date),
      subtotal: subtotal, discount: discount, vat: vat, total: total, note: str_(p.note), bill_file: billFile, status: 'received', created_by: user.display_name, items_json: JSON.stringify(items) };
    appendRow_('Purchases', rec);
    log_(user, 'ซื้อเข้า', 'ใบรับสินค้า', grId, supplier + (rec.bill_no ? ' บิล ' + rec.bill_no : ''), 'เข้า' + whName_(wh) + ' · ' +
      items.map(function (o) { return o.name + ' +' + o.qty + (o.unit_cost ? ' @' + o.unit_cost : ''); }).join(', ') + ' · รวม ' + total + ' บาท' +
      (costChanged.length ? ' · ปรับต้นทุน: ' + costChanged.join(', ') : ''));
    return { purchase: cleanPurchase_(rec), auto_hidden: autoHidden, cost_changed: costChanged };
  });
}
function listPurchases_() {
  const rows = readTable_('Purchases');
  const sup = {};
  rows.forEach(function (r) { const s = str_(r.supplier); if (s) sup[s] = true; });
  return { purchases: rows.slice(-60).reverse().map(cleanPurchase_), suppliers: Object.keys(sup).sort() };
}
/** ยกเลิกใบรับสินค้า (ลงผิด) — หักสต็อกที่รับเข้าคืน: { gr_id, reason } */
function cancelPurchase_(p, user) {
  const reason = str_(p.reason);
  if (!reason) throw new Error('กรุณาใส่เหตุผลที่ยกเลิก');
  return withLock_(function () {
    const r = readTable_('Purchases').filter(function (x) { return str_(x.gr_id) === str_(p.gr_id); })[0];
    if (!r) throw new Error('ไม่พบใบรับสินค้า');
    if (str_(r.status) === 'cancelled') throw new Error('ใบนี้ถูกยกเลิกไปแล้ว');
    const g = cleanPurchase_(r);
    const idx = stockIndex_(g.warehouse_id);
    g.items.forEach(function (o) { if (idx[o.item_id]) changeStock_(idx, o.item_id, -o.qty, g.warehouse_id); });
    flushStock_(idx, user);
    const when = now_();
    const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
    appendRows_('StockIn', g.items.map(function (o, i) {
      return { stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: '', item_id: o.item_id, qty: -o.qty, note: 'ยกเลิกใบรับสินค้า ' + g.gr_id + ' · ' + reason, staff: user.display_name, warehouse_id: g.warehouse_id, ref: g.gr_id };
    }));
    const patch = { status: 'cancelled', cancelled_at: when, cancelled_by: user.display_name, cancel_reason: reason };
    updateRow_('Purchases', r._row, patch);
    log_(user, 'ยกเลิก', 'ใบรับสินค้า', g.gr_id, g.supplier, 'หักสต็อกคืนจาก' + g.warehouse_name + ' · ' + reason);
    return { purchase: cleanPurchase_(Object.assign({}, r, patch)) };
  });
}
function getPurchaseBill_(p) {
  const r = readTable_('Purchases').filter(function (x) { return str_(x.gr_id) === str_(p.gr_id); })[0];
  if (!r || !str_(r.bill_file)) throw new Error('ไม่มีรูปบิล');
  const blob = DriveApp.getFileById(str_(r.bill_file)).getBlob();
  return { mime: blob.getContentType() || 'image/jpeg', data: Utilities.base64Encode(blob.getBytes()) };
}

/* ---------------- Lots (lot + วันหมดอายุ ต่อสินค้า) ----------------
 * เก็บแค่เลข lot กับวันหมดอายุ (สต็อกยังนับรวมต่อสินค้า) · status: active = ยังมีของ, done = ใช้หมดแล้ว */
function cleanLot_(r) {
  return { lot_id: str_(r.lot_id), item_id: str_(r.item_id), lot_no: str_(r.lot_no), exp_date: dateStr_(r.exp_date), note: str_(r.note),
    status: str_(r.status) || 'active', created_at: str_(r.created_at), created_by: str_(r.created_by), source: str_(r.source) };
}
/** วันที่ในชีตอาจเป็น Date หรือข้อความ → 'YYYY-MM-DD' */
function dateStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  const t = str_(v);
  const m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : t;
}
function loadLots_(activeOnly) {
  return readTable_('Lots').map(cleanLot_).filter(function (l) { return !activeOnly || l.status === 'active'; })
    .sort(function (a, b) { return (a.exp_date || '9999') < (b.exp_date || '9999') ? -1 : 1; });
}
function checkExp_(d) {
  d = dateStr_(d);
  if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('วันหมดอายุไม่ถูกต้อง');
  if (d) { const t = new Date(d + 'T00:00:00Z'); if (isNaN(t) || t.toISOString().slice(0, 10) !== d) throw new Error('วันหมดอายุไม่ถูกต้อง: ' + d); }
  return d;
}
/** เพิ่ม lot หรืออัปเดตวันหมดอายุถ้ามี lot เลขเดียวกันของสินค้านี้อยู่แล้ว (ใช้ตอนรับของด้วยใบเบิก) */
function upsertLot_(o, user) {
  const item = str_(o.item_id), no = str_(o.lot_no), exp = checkExp_(o.exp_date);
  if (!item) return;
  const rows = readTable_('Lots');
  const ex = no ? rows.filter(function (r) { return str_(r.item_id) === item && str_(r.lot_no) === no; })[0] : null;
  if (ex) {
    const patch = { status: 'active' };
    if (exp) patch.exp_date = exp;
    updateRow_('Lots', ex._row, patch);
    return str_(ex.lot_id);
  }
  const id = nextId_(rows, 'lot_id', 'L', 4);
  appendRow_('Lots', { lot_id: id, item_id: item, lot_no: no, exp_date: exp, note: str_(o.note), status: 'active', created_at: now_(), created_by: user.display_name, source: str_(o.source) });
  log_(user, 'เพิ่ม', 'lot', id, itemNameSafe_(item), 'lot ' + (no || '-') + ' · หมดอายุ ' + (exp || '-') + (o.source ? ' · จาก ' + o.source : ''));
  return id;
}
function itemNameSafe_(id) {
  const p = readTable_('Products').filter(function (r) { return str_(r.product_id) === id; })[0];
  if (p) return str_(p.name);
  const v = readTable_('Variants').filter(function (r) { return str_(r.variant_id) === id; })[0];
  return v ? id : id;
}
/** เพิ่ม/แก้ lot: { lot_id?, item_id, lot_no, exp_date, note, status } */
function saveLot_(p, user) {
  const item = str_(p.item_id);
  if (!item) throw new Error('ไม่ได้เลือกสินค้า');
  if (!str_(p.lot_no) && !str_(p.exp_date)) throw new Error('ใส่เลข lot หรือวันหมดอายุอย่างน้อย 1 อย่าง');
  const exp = checkExp_(p.exp_date);
  const status = str_(p.status) === 'done' ? 'done' : 'active';
  return withLock_(function () {
    const rows = readTable_('Lots');
    if (str_(p.lot_id)) {
      const old = rows.filter(function (r) { return str_(r.lot_id) === str_(p.lot_id); })[0];
      if (!old) throw new Error('ไม่พบ lot');
      const obj = { lot_no: str_(p.lot_no), exp_date: exp, note: str_(p.note), status: status };
      const d = diff_(cleanLot_(old), obj);
      updateRow_('Lots', old._row, obj);
      log_(user, 'แก้ไข', 'lot', str_(old.lot_id), itemNameSafe_(item), d || 'บันทึกโดยไม่มีการเปลี่ยนแปลง');
    } else {
      if (str_(p.lot_no) && rows.some(function (r) { return str_(r.item_id) === item && str_(r.lot_no) === str_(p.lot_no); })) throw new Error('สินค้านี้มี lot ' + str_(p.lot_no) + ' อยู่แล้ว');
      const id = nextId_(rows, 'lot_id', 'L', 4);
      appendRow_('Lots', { lot_id: id, item_id: item, lot_no: str_(p.lot_no), exp_date: exp, note: str_(p.note), status: 'active', created_at: now_(), created_by: user.display_name, source: 'manual' });
      log_(user, 'เพิ่ม', 'lot', id, itemNameSafe_(item), 'lot ' + (str_(p.lot_no) || '-') + ' · หมดอายุ ' + (exp || '-'));
    }
    catalogChanged_();
    return { lots: loadLots_(false) };
  });
}

/* ---------------- Shops (ร้านค้า / บริษัท ต่อจุดขาย) ----------------
 * แต่ละร้าน = ชุดค่าที่ใช้แทนค่าตั้งค่ากลาง: ชื่อร้าน โลโก้ QR รับเงิน และข้อมูลใบเสร็จ
 * แต่ละคลัง/จุดขายเลือกร้านของตัวเอง (Warehouses.shop_id) → หน้าขายใช้ร้านของคลังที่ขาย */
const SHOP_KEYS = ['shop_name', 'logo_url', 'promptpay_qr_image_url', 'receipt_name', 'receipt_address', 'receipt_phone', 'receipt_tax_id',
  'receipt_branch', 'receipt_vat', 'receipt_cashier', 'receipt_signer', 'receipt_a5_logo_url', 'receipt_logo', 'receipt_footer', 'receipt_qr', 'receipt_qr_url', 'receipt_qr_label'];
let SHOP_MEMO = null;
function loadShops_() {
  if (SHOP_MEMO) return SHOP_MEMO;
  return SHOP_MEMO = readTable_('Shops').map(function (r) {
    let d = {};
    try { d = JSON.parse(str_(r.data_json) || '{}'); } catch (e) {}
    const o = { shop_id: str_(r.shop_id), label: str_(r.label), active: bool_(r.active), sort: num_(r.sort) };
    SHOP_KEYS.forEach(function (k) { o[k] = str_(d[k]); });
    return o;
  }).sort(function (a, b) { return a.sort - b.sort || (a.shop_id < b.shop_id ? -1 : 1); });
}
function validShop_(id) {
  const list = loadShops_();
  id = str_(id);
  if (id && list.some(function (x) { return x.shop_id === id && x.active; })) return id;
  if (id) throw new Error('ไม่พบร้านค้า ' + id);
  const first = list.filter(function (x) { return x.active; })[0];
  return first ? first.shop_id : '';
}

/** ครั้งแรก: สร้างร้านแรกจากค่าตั้งค่าเดิม แล้วผูกทุกคลังเข้ากับร้านนี้ */
function ensureShops_() {
  const cache = CacheService.getScriptCache();
  if (cache.get('shop_ok_v1')) return;
  withLock_(function () {
    if (!readTable_('Shops').length) {
      const st = settingsMap_(), d = {};
      SHOP_KEYS.forEach(function (k) { d[k] = str_(st[k]); });
      appendRow_('Shops', { shop_id: 'SH01', label: str_(st.receipt_name) || str_(st.shop_name) || 'ร้านหลัก', active: true, sort: 1, data_json: JSON.stringify(d), created_at: now_() });
      SHOP_MEMO = null;
      log_({ display_name: 'ระบบ', username: 'system' }, 'เพิ่ม', 'ร้านค้า', 'SH01', d.receipt_name || d.shop_name, 'สร้างจากการตั้งค่าเดิม');
    }
    readTable_('Warehouses').forEach(function (w) { if (!str_(w.shop_id)) updateRow_('Warehouses', w._row, { shop_id: validShop_('') }); });
    WH_MEMO = null;
    catalogChanged_();
    cache.put('shop_ok_v1', '1', 21600);
  });
}

/** เพิ่ม/แก้ร้าน: { shop_id?, label, active, data: {SHOP_KEYS}, warehouses: [คลังที่ใช้ร้านนี้] } */
function saveShop_(p, user) {
  const label = str_(p.label);
  if (!label) throw new Error('กรุณาใส่ชื่อเรียกร้าน / บริษัท');
  const d = {};
  SHOP_KEYS.forEach(function (k) { d[k] = str_((p.data || {})[k]); });
  return withLock_(function () {
    const rows = readTable_('Shops');
    if (rows.some(function (r) { return str_(r.label) === label && str_(r.shop_id) !== str_(p.shop_id); })) throw new Error('มีร้านชื่อนี้อยู่แล้ว');
    let id = str_(p.shop_id);
    const active = p.active !== false;
    if (id) {
      const old = rows.filter(function (r) { return str_(r.shop_id) === id; })[0];
      if (!old) throw new Error('ไม่พบร้านค้า');
      if (!active && readTable_('Warehouses').some(function (w) { return str_(w.shop_id) === id && bool_(w.active); })) throw new Error('ยังมีคลัง/จุดขายที่ใช้ร้านนี้อยู่ ย้ายไปใช้ร้านอื่นก่อนปิด');
      let od = {};
      try { od = JSON.parse(str_(old.data_json) || '{}'); } catch (e) {}
      updateRow_('Shops', old._row, { label: label, active: active, data_json: JSON.stringify(d) });
      const df = diff_(Object.assign({ label: str_(old.label) }, od), Object.assign({ label: label }, d));
      log_(user, 'แก้ไข', 'ร้านค้า', id, label, df || 'บันทึกโดยไม่มีการเปลี่ยนแปลง');
    } else {
      id = nextId_(rows, 'shop_id', 'SH', 2);
      appendRow_('Shops', { shop_id: id, label: label, active: true, sort: rows.length + 1, data_json: JSON.stringify(d), created_at: now_() });
      log_(user, 'เพิ่ม', 'ร้านค้า', id, label, d.receipt_name || d.shop_name || '');
    }
    SHOP_MEMO = null;
    // คลังแต่ละคลังใช้ร้านไหน: { W01: 'SH01' | '__this' } (มีผลกับบิลใหม่เท่านั้น — บิลเก่าเก็บ shop_id ของตัวเองไว้แล้ว)
    if (p.wh_map) {
      const shops = {}; loadShops_().forEach(function (s) { if (s.active) shops[s.shop_id] = s.label; });
      shops[id] = label;
      readTable_('Warehouses').forEach(function (w) {
        let to = str_(p.wh_map[str_(w.warehouse_id)]);
        if (to === '__this') to = id;
        if (to && shops[to] && str_(w.shop_id) !== to) {
          updateRow_('Warehouses', w._row, { shop_id: to });
          log_(user, 'แก้ไข', 'คลัง', str_(w.warehouse_id), str_(w.name), 'ใช้ร้าน: ' + (shops[str_(w.shop_id)] || '-') + ' → ' + shops[to]);
        }
      });
      WH_MEMO = null;
    }
    const want = (p.warehouses || []).map(str_);
    if (want.length) {
      readTable_('Warehouses').forEach(function (w) {
        if (want.indexOf(str_(w.warehouse_id)) >= 0 && str_(w.shop_id) !== id) {
          updateRow_('Warehouses', w._row, { shop_id: id });
          log_(user, 'แก้ไข', 'คลัง', str_(w.warehouse_id), str_(w.name), 'ใช้ร้าน: ' + label);
        }
      });
      WH_MEMO = null;
    }
    catalogChanged_();
    return { shops: loadShops_(), warehouses: loadWarehouses_() };
  });
}

/* ---------------- Transfers (ใบเบิกสินค้าระหว่างคลัง) ---------------- */

function cleanTransfer_(r, whs) {
  let items = [];
  try { items = JSON.parse(str_(r.items_json) || '[]'); } catch (e) {}
  const nm = function (id) { const w = whs.filter(function (x) { return x.warehouse_id === id; })[0]; return w ? w.name : id; };
  return {
    transfer_id: str_(r.transfer_id), created_at: str_(r.created_at), doc_date: str_(r.doc_date), from_wh: str_(r.from_wh), to_wh: str_(r.to_wh),
    from_name: nm(str_(r.from_wh)), to_name: nm(str_(r.to_wh)), status: str_(r.status), note: str_(r.note), created_by: str_(r.created_by),
    received_at: str_(r.received_at), received_by: str_(r.received_by), receive_note: str_(r.receive_note),
    cancelled_at: str_(r.cancelled_at), cancelled_by: str_(r.cancelled_by), cancel_reason: str_(r.cancel_reason), items: items
  };
}

/** สร้างใบเบิกระหว่างคลัง + ตัดสต็อกต้นทางทันที (สถานะ "กำลังส่ง"): { from_wh, to_wh, items: [{item_id, qty}], note, doc_date } */
function createTransfer_(p, user) {
  const from = validWh_(p.from_wh), to = validWh_(p.to_wh);
  if (from === to) throw new Error('คลังต้นทางกับปลายทางต้องไม่ใช่คลังเดียวกัน');
  const want = {};
  (p.items || []).forEach(function (x) { const id = str_(x && x.item_id), q = Math.round(num_(x && x.qty)); if (id && q > 0) want[id] = (want[id] || 0) + q; });
  const ids = Object.keys(want);
  if (!ids.length) throw new Error('ใบเบิกระหว่างคลังต้องมีอย่างน้อย 1 รายการ');
  return withLock_(function () {
    const idx = stockIndex_(from);
    const short = ids.filter(function (id) { return idx[id] && whQty_(idx, from, id) < want[id]; });
    if (short.length && !p.allow_negative) throw new Error('สต็อกต้นทางไม่พอ: ' + short.map(function (id) { return idx[id].name + ' (มี ' + whQty_(idx, from, id) + ' จะเบิก ' + want[id] + ')'; }).join(', '));
    const tid = nextId_(readTable_('Transfers'), 'transfer_id', 'TR', 4);
    const when = now_();
    const items = ids.map(function (id) {
      const it = idx[id];
      if (!it) throw new Error('ไม่พบสินค้า ' + id);
      const prod = it.product || (idx[str_(it.variant.product_id)] || {}).product || {};
      const left = changeStock_(idx, id, -want[id], from);
      return { item_id: id, name: it.name, sku: str_((it.variant || it.product || {}).sku), unit: str_(prod.unit), qty_sent: want[id], qty_recv: '', from_after: left };
    });
    flushStock_(idx, user);
    const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
    appendRows_('StockIn', items.map(function (o, i) {
      return { stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: '', item_id: o.item_id, qty: -o.qty_sent, note: 'เบิกไป ' + whName_(to) + ' (' + tid + ')', staff: user.display_name, warehouse_id: from, ref: tid };
    }));
    const rec = { transfer_id: tid, created_at: when, doc_date: str_(p.doc_date) || today_(), from_wh: from, to_wh: to, status: 'sent', note: str_(p.note), created_by: user.display_name, items_json: JSON.stringify(items) };
    appendRow_('Transfers', rec);
    log_(user, 'เบิกระหว่างคลัง', 'ใบเบิกระหว่างคลัง', tid, whName_(from) + ' → ' + whName_(to), 'ส่งแล้ว รอปลายทางยืนยันรับ · ' + items.map(function (o) { return o.name + ' ×' + o.qty_sent; }).join(', '));
    return { transfer: cleanTransfer_(rec, loadWarehouses_()) };
  });
}

/** ปลายทางยืนยันรับ: { transfer_id, items: [{item_id, qty_recv}], note } — ได้ไม่ครบใส่จำนวนจริง ส่วนต่างบันทึกเป็น "ขาดระหว่างทาง" */
function receiveTransfer_(p, user) {
  return withLock_(function () {
    const r = readTable_('Transfers').filter(function (x) { return str_(x.transfer_id) === str_(p.transfer_id); })[0];
    if (!r) throw new Error('ไม่พบใบเบิกระหว่างคลัง');
    if (str_(r.status) !== 'sent') throw new Error('ใบเบิกระหว่างคลังนี้' + (str_(r.status) === 'received' ? 'รับของไปแล้ว' : 'ถูกยกเลิกแล้ว'));
    const t = cleanTransfer_(r, loadWarehouses_());
    const got = {};
    (p.items || []).forEach(function (x) { if (x && str_(x.item_id)) got[str_(x.item_id)] = x.qty_recv; });
    const idx = stockIndex_(t.to_wh);
    const when = now_();
    const lost = [];
    t.items.forEach(function (o) {
      const v = got[o.item_id];
      o.qty_recv = v === undefined || v === '' || v === null ? o.qty_sent : Math.max(0, Math.round(num_(v)));
      if (o.qty_recv > o.qty_sent) throw new Error(o.name + ': รับได้มากกว่าที่ส่งมาไม่ได้ (ส่ง ' + o.qty_sent + ')');
      if (o.qty_recv < o.qty_sent) lost.push(o);
      if (idx[o.item_id] && o.qty_recv) o.to_after = changeStock_(idx, o.item_id, o.qty_recv, t.to_wh);
    });
    flushStock_(idx, user);
    const rows = t.items.filter(function (o) { return o.qty_recv; });
    const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
    appendRows_('StockIn', rows.map(function (o, i) {
      return { stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: '', item_id: o.item_id, qty: o.qty_recv, note: 'รับจาก ' + t.from_name + ' (' + t.transfer_id + ')' + (o.qty_recv < o.qty_sent ? ' · ขาด ' + (o.qty_sent - o.qty_recv) : ''), staff: user.display_name, warehouse_id: t.to_wh, ref: t.transfer_id };
    }));
    const patch = { status: 'received', received_at: when, received_by: user.display_name, receive_note: str_(p.note), items_json: JSON.stringify(t.items) };
    updateRow_('Transfers', r._row, patch);
    log_(user, 'รับสินค้า', 'ใบเบิกระหว่างคลัง', t.transfer_id, t.from_name + ' → ' + t.to_name, 'รับครบ ' + (t.items.length - lost.length) + ' รายการ' +
      (lost.length ? ' · ขาดระหว่างทาง: ' + lost.map(function (o) { return o.name + ' ' + (o.qty_sent - o.qty_recv); }).join(', ') : '') + (p.note ? ' · ' + str_(p.note) : ''));
    return { transfer: cleanTransfer_(Object.assign({}, r, patch), loadWarehouses_()) };
  });
}

/** ยกเลิกใบเบิกระหว่างคลังที่ยังไม่รับ — คืนสต็อกให้ต้นทาง: { transfer_id, reason } */
function cancelTransfer_(p, user) {
  const reason = str_(p.reason);
  if (!reason) throw new Error('กรุณาใส่เหตุผลที่ยกเลิก');
  return withLock_(function () {
    const r = readTable_('Transfers').filter(function (x) { return str_(x.transfer_id) === str_(p.transfer_id); })[0];
    if (!r) throw new Error('ไม่พบใบเบิกระหว่างคลัง');
    if (str_(r.status) !== 'sent') throw new Error('ยกเลิกได้เฉพาะใบเบิกระหว่างคลังที่ยังไม่รับของ');
    const t = cleanTransfer_(r, loadWarehouses_());
    const idx = stockIndex_(t.from_wh);
    t.items.forEach(function (o) { if (idx[o.item_id]) changeStock_(idx, o.item_id, o.qty_sent, t.from_wh); });
    flushStock_(idx, user);
    const when = now_();
    const base = Number(nextId_(readTable_('StockIn'), 'stockin_id', 'S', 4).slice(1));
    appendRows_('StockIn', t.items.map(function (o, i) {
      return { stockin_id: 'S' + pad_(base + i, 4), datetime: when, event_name: '', item_id: o.item_id, qty: o.qty_sent, note: 'ยกเลิกใบเบิกระหว่างคลัง ' + t.transfer_id + ' คืนต้นทาง · ' + reason, staff: user.display_name, warehouse_id: t.from_wh, ref: t.transfer_id };
    }));
    const patch = { status: 'cancelled', cancelled_at: when, cancelled_by: user.display_name, cancel_reason: reason };
    updateRow_('Transfers', r._row, patch);
    log_(user, 'ยกเลิก', 'ใบเบิกระหว่างคลัง', t.transfer_id, t.from_name + ' → ' + t.to_name, 'คืนสต็อกให้' + t.from_name + ' · ' + reason);
    return { transfer: cleanTransfer_(Object.assign({}, r, patch), loadWarehouses_()) };
  });
}

function listTransfers_() {
  const whs = loadWarehouses_();
  return { transfers: readTable_('Transfers').slice(-100).reverse().map(function (r) { return cleanTransfer_(r, whs); }) };
}

/* ---------------- Bug reports ---------------- */

/** ทุกคนส่งได้: { title, detail, images: [base64 jpeg ≤3], app_version, device } — ชื่อผู้ส่งใช้จากบัญชีที่ล็อกอิน */
function submitBug_(p, user) {
  const title = str_(p.title), detail = str_(p.detail);
  if (!title) throw new Error('กรุณาใส่หัวข้อ');
  if (!detail) throw new Error('กรุณาใส่รายละเอียด');
  if (title.length > 200 || detail.length > 5000) throw new Error('ข้อความยาวเกินไป');
  const imgs = (Array.isArray(p.images) ? p.images : []).slice(0, 3);
  // บันทึกรูปก่อน (นอก lock) ถ้ารูปใหญ่เกินจะไม่บันทึกรายงาน
  const ids = imgs.map(function (b64, i) {
    const bytes = Utilities.base64Decode(str_(b64));
    if (bytes.length > 4 * 1024 * 1024) throw new Error('รูปที่ ' + (i + 1) + ' ใหญ่เกิน 4MB');
    return folder_(BUG_FOLDER).createFile(Utilities.newBlob(bytes, 'image/jpeg', 'bug-' + Date.now() + '-' + (i + 1) + '.jpg')).getId();
  });
  return withLock_(function () {
    const rows = readTable_('BugReports');
    const r = {
      report_id: nextId_(rows, 'report_id', 'BR', 3), created_at: now_(), user_id: user.user_id, username: user.username,
      display_name: user.display_name, title: title, detail: detail, images: ids.join(','),
      app_version: str_(p.app_version).slice(0, 20), device: str_(p.device).slice(0, 200), status: 'ใหม่', resolution: '', updated_at: '', updated_by: ''
    };
    appendRow_('BugReports', r);
    log_(user, 'แจ้งปัญหา', 'รายงานปัญหา', r.report_id, title, (ids.length ? 'แนบรูป ' + ids.length + ' รูป' : ''));
    return { report_id: r.report_id };
  });
}

function cleanBug_(r) {
  return {
    report_id: str_(r.report_id), created_at: str_(r.created_at), username: str_(r.username), display_name: str_(r.display_name),
    title: str_(r.title), detail: str_(r.detail), images: str_(r.images).split(',').filter(String), app_version: str_(r.app_version),
    device: str_(r.device), status: str_(r.status) || 'ใหม่', resolution: str_(r.resolution), updated_at: str_(r.updated_at), updated_by: str_(r.updated_by)
  };
}

function listBugs_() {
  return { reports: readTable_('BugReports').map(cleanBug_).reverse() };
}

/** มาสเตอร์ปรับสถานะ + บันทึกว่าแก้อะไร: { report_id, status, resolution } */
function updateBug_(p, user) {
  return withLock_(function () {
    const r = readTable_('BugReports').filter(function (x) { return str_(x.report_id) === str_(p.report_id); })[0];
    if (!r) throw new Error('ไม่พบรายงาน');
    const patch = { updated_at: now_(), updated_by: user.display_name };
    if (p.status !== undefined) {
      if (BUG_STATUS.indexOf(str_(p.status)) < 0) throw new Error('สถานะไม่ถูกต้อง');
      patch.status = str_(p.status);
    }
    if (p.resolution !== undefined) patch.resolution = str_(p.resolution).slice(0, 2000);
    updateRow_('BugReports', r._row, patch);
    log_(user, 'แก้ไข', 'รายงานปัญหา', r.report_id, r.title, [patch.status && patch.status !== r.status ? 'สถานะ: ' + patch.status : '', patch.resolution ? 'บันทึก: ' + patch.resolution : ''].filter(String).join(' · '));
    return { report: cleanBug_(Object.assign({}, r, patch)) };
  });
}

/** รูปแนบรายงาน (เฉพาะไฟล์ที่อยู่ในรายงานจริง) */
function getBugImage_(p) {
  const id = str_(p.id);
  const ok = readTable_('BugReports').some(function (r) { return str_(r.images).split(',').indexOf(id) >= 0; });
  if (!id || !ok) throw new Error('ไม่พบรูป');
  const blob = DriveApp.getFileById(id).getBlob();
  return { mime: blob.getContentType() || 'image/jpeg', data: Utilities.base64Encode(blob.getBytes()) };
}

function folder_(name) {
  const it = DriveApp.getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.createFolder(name);
}

function imageFolder_() { return folder_(IMAGE_FOLDER); }

function uploadImage_(p) {
  const mime = str_(p.mime) || 'image/jpeg';
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) throw new Error('รองรับเฉพาะไฟล์รูป JPG/PNG/WEBP');
  const bytes = Utilities.base64Decode(str_(p.data));
  if (bytes.length > 5 * 1024 * 1024) throw new Error('รูปใหญ่เกิน 5MB');
  const blob = Utilities.newBlob(bytes, mime, (str_(p.name) || 'image') + '-' + Date.now());
  const file = imageFolder_().createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { url: 'https://lh3.googleusercontent.com/d/' + file.getId() + '=w600', file_id: file.getId() };
}

/** รันครั้งเดียวจาก editor เพื่อให้ Apps Script ขอสิทธิ์ Sheets + Drive และสร้างแท็บที่ขาด */
function setup() {
  CacheService.getScriptCache().remove('setup_ok_n25');
  ensureSetup_();
  imageFolder_();
  folder_(SLIP_FOLDER);
  try { Logger.log('ตั้งเวลาทำงานอัตโนมัติ (สำรองข้อมูล + LINE) ทุก 10 นาที: ' + installCron_()); } catch (e) { Logger.log('ตั้งเวลาไม่ได้: ' + e); }
  Logger.log('Setup done. Users so far: ' + readTable_('Users').length);
}

/* ---------------- สำรองฐานข้อมูล (คัดลอกไฟล์ชีตทั้งไฟล์ลงโฟลเดอร์ใน Drive) ----------------
 * อัตโนมัติ: cron ทุก 10 นาที → วันละครั้งหลัง backup_hour (เวลาไทย) · ครั้งแรกของเดือนเป็น "รายเดือน"
 * เก็บ: รายวัน backup_keep_daily (14) · รายเดือน backup_keep_monthly (12) · สำรองเอง backup_keep_manual (30)
 * ที่เกินจะย้ายไปถังขยะ Drive (กู้คืนได้ภายใน 30 วัน) · ไฟล์สำรองเปิดดูได้ทันที ไม่ต้องกู้ */
const BACKUP_FOLDER = 'MayProtein POS Backups';
const BACKUP_KIND = { daily: 'รายวัน', monthly: 'รายเดือน', manual: 'สำรองเอง' };
function backupCfg_() {
  const st = settingsMap_();
  const n = function (k, d) { const v = parseInt(st[k], 10); return isFinite(v) && v > 0 ? v : d; };
  return { enabled: st.backup_auto !== 'off', hour: Math.min(23, Math.max(0, st.backup_hour === undefined || st.backup_hour === '' ? 2 : parseInt(st.backup_hour, 10) || 0)),
    keep_daily: n('backup_keep_daily', 14), keep_monthly: n('backup_keep_monthly', 12), keep_manual: n('backup_keep_manual', 30),
    last_error: str_(st.backup_last_error) };
}
function backupFolder_() {
  const it = DriveApp.getFoldersByName(BACKUP_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(BACKUP_FOLDER);
}
function makeBackup_(kind, by, note) {
  const file = DriveApp.getFileById(ss_().getId());
  const when = now_();
  const name = 'สำรอง MayProtein POS — ' + BACKUP_KIND[kind] + ' ' + when.slice(0, 16) + (note ? ' — ' + note : '');
  const copy = file.makeCopy(name, backupFolder_());
  copy.setDescription('สำรองจาก "' + file.getName() + '" (' + file.getId() + ') · ' + BACKUP_KIND[kind] + ' · ' + when + ' · โดย ' + by);
  let rec;
  withLock_(function () {
    const rows = readTable_('Backups');
    rec = { backup_id: nextId_(rows, 'backup_id', 'BK', 5), created_at: when, kind: kind, file_id: copy.getId(), name: name, by: by, note: note || '', status: 'ok' };
    appendRow_('Backups', rec);
    if (kind !== 'manual') setSettingsRaw_({ backup_last_error: '' });
  });
  pruneBackups_();
  return rec;
}
function pruneBackups_() {
  const cfg = backupCfg_();
  const keep = { daily: cfg.keep_daily, monthly: cfg.keep_monthly, manual: cfg.keep_manual };
  const rows = readTable_('Backups').filter(function (r) { return str_(r.status) === 'ok'; });
  Object.keys(keep).forEach(function (k) {
    const list = rows.filter(function (r) { return str_(r.kind) === k; }).sort(function (a, b) { return str_(b.created_at) < str_(a.created_at) ? -1 : 1; });
    list.slice(keep[k]).forEach(function (r) {
      try { DriveApp.getFileById(str_(r.file_id)).setTrashed(true); } catch (e) {}
      updateRow_('Backups', r._row, { status: 'removed' });
    });
  });
}
/** เรียกจาก cron: ถ้าวันนี้ยังไม่ได้สำรองอัตโนมัติ และเลยเวลาที่ตั้งแล้ว → สำรอง */
function autoBackup_() {
  if (IS_STAGING_) return;   // เซิร์ฟเวอร์ทดสอบไม่สำรองอัตโนมัติ (กันไฟล์สำรองปนกับของจริง)
  const cfg = backupCfg_();
  if (!cfg.enabled) return null;
  const tz = tz_(), d = new Date();
  if (parseInt(Utilities.formatDate(d, tz, 'H'), 10) < cfg.hour) return null;
  const today = Utilities.formatDate(d, tz, 'yyyy-MM-dd'), month = today.slice(0, 7);
  const auto = readTable_('Backups').filter(function (r) { return str_(r.status) === 'ok' && (str_(r.kind) === 'daily' || str_(r.kind) === 'monthly'); });
  if (auto.some(function (r) { return str_(r.created_at).slice(0, 10) === today; })) return null;
  const hasMonth = auto.some(function (r) { return str_(r.kind) === 'monthly' && str_(r.created_at).slice(0, 7) === month; });
  return makeBackup_(hasMonth ? 'daily' : 'monthly', 'ระบบ (อัตโนมัติ)', '');
}
/** true = มีตัวตั้งเวลา · false = ยังไม่มี · null = ตรวจไม่ได้ (Loader.gs ในโปรเจกต์ยังเป็นรุ่นเก่า ยังไม่ได้ขอสิทธิ์ ScriptApp) */
function cronInstalled_() {
  try { return ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'cron'; }); } catch (e) { return null; }
}
function backupStatus_() {
  const cfg = backupCfg_();
  const rows = readTable_('Backups').filter(function (r) { return str_(r.status) === 'ok'; })
    .sort(function (a, b) { return str_(b.created_at) < str_(a.created_at) ? -1 : 1; });
  const lastAuto = rows.filter(function (r) { return str_(r.kind) !== 'manual'; })[0];
  const last = rows[0];
  let folderUrl = '';
  try { const it = DriveApp.getFoldersByName(BACKUP_FOLDER); if (it.hasNext()) folderUrl = it.next().getUrl(); } catch (e) {}
  return { config: cfg, cron: cronInstalled_(), folder_url: folderUrl, last_auto: lastAuto ? str_(lastAuto.created_at) : '', last_any: last ? str_(last.created_at) : '',
    backups: rows.slice(0, 60).map(function (r) { return { id: str_(r.backup_id), at: str_(r.created_at), kind: str_(r.kind), name: str_(r.name), by: str_(r.by), note: str_(r.note), url: 'https://docs.google.com/spreadsheets/d/' + str_(r.file_id) + '/edit' }; }) };
}
function backupNow_(p, user) {
  const note = str_(p.note).slice(0, 80);
  const rec = makeBackup_('manual', user.display_name, note);
  log_(user, 'สำรองข้อมูล', 'ฐานข้อมูล', rec.backup_id, rec.name, 'สำรองเอง' + (note ? ' · ' + note : ''));
  return backupStatus_();
}
function backupSaveConfig_(p, user) {
  const o = {};
  if ('enabled' in p) o.backup_auto = p.enabled ? 'on' : 'off';
  if ('hour' in p) o.backup_hour = String(Math.min(23, Math.max(0, parseInt(p.hour, 10) || 0)));
  ['keep_daily', 'keep_monthly', 'keep_manual'].forEach(function (k) { if (k in p) o['backup_' + k] = String(Math.min(365, Math.max(1, parseInt(p[k], 10) || 1))); });
  withLock_(function () { setSettingsRaw_(o); });
  log_(user, 'แก้ไข', 'ตั้งค่า', '', 'สำรองข้อมูล', JSON.stringify(o));
  pruneBackups_();
  return backupStatus_();
}
function backupInstallCron_(p, user) {
  let r;
  try { r = installCron_(); }
  catch (e) { r = 'ไม่สำเร็จ: ' + (e && e.message ? e.message : e); }
  log_(user, 'ตั้งค่า', 'ตั้งค่า', '', 'ตั้งเวลาทำงานอัตโนมัติ', r);
  const st = backupStatus_();
  st.install_result = r;
  return st;
}

/* ---------------- จัดส่งพัสดุผ่าน iShip (https://api-docs.iship.cloud) ----------------
 * กุญแจ (Bearer token) เก็บใน Script Properties: ISHIP_TOKEN — ไม่อยู่ในชีต ไม่ส่งออกไปหน้าเว็บ · ไม่เก็บรหัสผ่าน
 * ที่อยู่ผู้ส่ง: Settings ship_from (JSON [{id,name,phone,address,district,amphure,province,zipcode,default}])
 * ค่าอื่น: ship_courier (THP_eParcelX) · ship_box (กว้างxยาวxสูง ซม.) · ship_pack_g (น้ำหนักกล่อง/บับเบิล กรัม) · ship_category (ประเภทพัสดุ iShip)
 * บิลที่มีการจัดส่ง → ชีต Shipments (1 แถว/บิล): draft → created (มีเลขพัสดุ) → cancelled */
const ISHIP_BASE = 'https://app.iship.cloud/api';
function ishipToken_() { return PropertiesService.getScriptProperties().getProperty('ISHIP_TOKEN') || ''; }
function shipSettings_() {
  const st = settingsMap_();
  let from = [];
  try { from = JSON.parse(st.ship_from || '[]'); } catch (e) {}
  const box = String(st.ship_box || '20x15x10').split(/[x×*, ]+/).map(Number);
  return { from: Array.isArray(from) ? from : [], courier: str_(st.ship_courier) || 'THP_eParcelX', box: { width: box[0] || 20, length: box[1] || 15, height: box[2] || 10 },
    pack_g: st.ship_pack_g === undefined || st.ship_pack_g === '' ? 100 : num_(st.ship_pack_g), category_id: st.ship_category === undefined || st.ship_category === '' ? 1 : num_(st.ship_category) };
}
/** วิธีส่งกุญแจ: bearer (ตามเอกสาร) · plain (Authorization: <key>) · xapikey (X-API-KEY) · apikey (api-key) — ทดสอบการเชื่อมต่อจะหาให้เอง */
function ishipHeaders_(tok, mode) {
  if (mode === 'plain') return { Authorization: tok };
  if (mode === 'xapikey') return { 'X-API-KEY': tok };
  if (mode === 'apikey') return { 'api-key': tok, apikey: tok };
  return { Authorization: 'Bearer ' + tok };
}
let ISHIP_LAST_ = null;
function iship_(method, path, body, raw, modeOverride) {
  const tok = ishipToken_();
  if (!tok) throw new Error('ยังไม่ได้เชื่อมต่อ iShip — มาสเตอร์ตั้งค่าได้ที่ หลังบ้าน → จัดส่ง');
  const mode = modeOverride || PropertiesService.getScriptProperties().getProperty('ISHIP_AUTH') || 'bearer';
  const headers = ishipHeaders_(tok, mode);
  headers.Accept = raw ? 'application/pdf, application/json' : 'application/json';
  const opt = { method: method, muteHttpExceptions: true, headers: headers, followRedirects: false };
  if (body !== undefined && body !== null) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  let res;
  try { res = UrlFetchApp.fetch(ISHIP_BASE + path, opt); }
  catch (e) { ISHIP_LAST_ = { path: path, code: 0, body: String(e && e.message || e) }; throw new Error('ต่อเซิร์ฟเวอร์ iShip ไม่ได้: ' + (e && e.message ? e.message : e)); }
  const code = res.getResponseCode(), hd = res.getHeaders(), ct = String(hd['Content-Type'] || hd['content-type'] || '');
  if (raw && code < 300 && /pdf|octet/i.test(ct)) return { pdf: Utilities.base64Encode(res.getContent()) };
  const text = res.getContentText();
  ISHIP_LAST_ = { path: path, mode: mode, code: code, type: ct.split(';')[0], body: text.replace(/\s+/g, ' ').slice(0, 300), location: str_(hd.Location || hd.location) };
  let j = null;
  try { j = JSON.parse(text); } catch (e) {}
  const msg = j ? (j.message || j.msg || (j.errors ? JSON.stringify(j.errors) : '') || j.error || '') : '';
  if (code >= 300 && code < 400) throw new Error('iShip ส่งไปหน้าอื่น (' + code + ') — มักแปลว่ากุญแจไม่ถูกต้อง');
  if (!j && /html/i.test(ct)) throw new Error('iShip ตอบกลับเป็นหน้าเว็บ (' + code + ') ไม่ใช่ข้อมูล — กุญแจอาจไม่ถูกต้อง หรือเว็บ iShip บล็อกการเชื่อมต่อจาก Google');
  if (code === 401 || code === 403) throw new Error('iShip ไม่รับกุญแจ (' + code + (msg ? ': ' + msg : '') + ') — ตรวจกุญแจอีกครั้ง หรือเข้าสู่ระบบด้วยเบอร์ + รหัสผ่าน');
  if (code >= 300) throw new Error('iShip ตอบผิดพลาด (' + code + ')' + (msg ? ': ' + msg : ''));
  if (!j) throw new Error('iShip ตอบกลับไม่ใช่ข้อมูลที่อ่านได้');
  if (j.status === false || j.status === 0 && j.code !== '0000') throw new Error('iShip: ' + (msg || 'ทำรายการไม่สำเร็จ'));
  return j;
}
function shipFrom_(id) {
  const cfg = shipSettings_();
  const f = cfg.from.filter(function (x) { return x.id === id; })[0] || cfg.from.filter(function (x) { return x.default; })[0] || cfg.from[0];
  if (!f) throw new Error('ยังไม่ได้ตั้งที่อยู่ผู้ส่ง — มาสเตอร์ตั้งได้ที่ หลังบ้าน → ตั้งค่า → จัดส่ง iShip');
  return f;
}
function shipPublic_(r) {
  if (!r) return null;
  const o = {};
  SCHEMA.Shipments.forEach(function (k) { o[k] = str_(r[k]); });
  ['weight_kg', 'width', 'length', 'height', 'quote_price'].forEach(function (k) { o[k] = r[k] === '' || r[k] === undefined ? '' : num_(r[k]); });
  o.dst_phone = normPhone_(r.dst_phone);
  delete o.created_by;
  return o;
}
function shipClean_(p) {
  const o = {};
  ['from_id', 'dst_name', 'dst_phone', 'dst_address', 'dst_district', 'dst_amphure', 'dst_province', 'dst_zipcode', 'member_id', 'courier_code', 'remark'].forEach(function (k) { if (p[k] !== undefined) o[k] = str_(p[k]).trim(); });
  if (o.dst_phone !== undefined) o.dst_phone = o.dst_phone.replace(/[^\d]/g, '');
  if (o.dst_zipcode !== undefined) o.dst_zipcode = o.dst_zipcode.replace(/[^\d]/g, '');
  ['weight_kg', 'width', 'length', 'height', 'quote_price'].forEach(function (k) { if (p[k] !== undefined && p[k] !== '') o[k] = Math.max(0, num_(p[k])); });
  return o;
}
/** สร้าง/แก้แถวจัดส่งของบิล (ต้องอยู่ใน lock) */
function shipUpsert_(billId, p, user, row) {
  const data = shipClean_(p);
  const rows = readTable_('Shipments');
  const r = row || rows.filter(function (x) { return str_(x.bill_id) === billId && str_(x.status) !== 'cancelled'; })[0];
  if (r && str_(r.status) === 'created') throw new Error('พัสดุนี้ส่งเข้า iShip แล้ว (' + str_(r.tracking) + ') แก้ไม่ได้ — ยกเลิกพัสดุก่อนถ้าต้องการแก้');
  data.updated_at = now_();
  if (r) { updateRow_('Shipments', r._row, data); return Object.assign({}, r, data); }
  const cfg = shipSettings_();
  const rec = Object.assign({ ship_id: nextId_(rows, 'ship_id', 'SP', 5), bill_id: billId, created_at: now_(), status: 'draft', courier_code: cfg.courier,
    width: cfg.box.width, length: cfg.box.length, height: cfg.box.height, created_by: user.display_name }, data);
  if (!rec.courier_code) rec.courier_code = cfg.courier;
  appendRow_('Shipments', rec);
  return rec;
}
function shipRow_(billId) {
  const rows = readTable_('Shipments').filter(function (x) { return str_(x.bill_id) === billId; });
  return rows.filter(function (x) { return str_(x.status) !== 'cancelled'; })[0] || rows[rows.length - 1] || null;
}
function needShipFields_(s) {
  const miss = [['dst_name', 'ชื่อผู้รับ'], ['dst_phone', 'เบอร์ผู้รับ'], ['dst_address', 'ที่อยู่'], ['dst_district', 'ตำบล/แขวง'], ['dst_amphure', 'อำเภอ/เขต'], ['dst_province', 'จังหวัด'], ['dst_zipcode', 'รหัสไปรษณีย์']]
    .filter(function (k) { return !str_(s[k[0]]); }).map(function (k) { return k[1]; });
  if (miss.length) throw new Error('กรอกข้อมูลจัดส่งให้ครบ: ' + miss.join(', '));
  if (!/^\d{5}$/.test(str_(s.dst_zipcode))) throw new Error('รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก');
  if (!/^0\d{8,9}$/.test(normPhone_(s.dst_phone))) throw new Error('เบอร์ผู้รับไม่ถูกต้อง');
  if (!(num_(s.weight_kg) > 0)) throw new Error('ยังไม่มีน้ำหนักพัสดุ — ใส่น้ำหนักสินค้าในหลังบ้าน หรือกรอกน้ำหนักเอง');
}
/** เช็กราคาค่าส่ง: { from_id, dst_*, weight_kg, width, length, height, courier_code } → { price, total_price, remote_area } */
function shipQuote_(p, user) {
  try { return shipQuoteRaw_(p); }
  catch (e) { if (user) log_(user, 'คิดค่าส่ง', 'จัดส่ง', str_(p.bill_id), str_(p.dst_zipcode), 'ไม่สำเร็จ: ' + e.message + (ISHIP_LAST_ ? ' [' + ISHIP_LAST_.code + ' ' + ISHIP_LAST_.body.slice(0, 200) + ']' : '')); throw e; }
}
function shipQuoteRaw_(p) {
  const s = shipClean_(p), f = shipFrom_(s.from_id), cfg = shipSettings_();
  if (!/^\d{5}$/.test(str_(s.dst_zipcode))) throw new Error('ใส่รหัสไปรษณีย์ผู้รับ 5 หลักก่อน');
  if (!(num_(s.weight_kg) > 0)) throw new Error('ยังไม่มีน้ำหนักพัสดุ');
  const j = iship_('post', '/v2/check-price', {
    courier_code: s.courier_code || cfg.courier, src_zipcode: f.zipcode, src_province: f.province, src_amphure: f.amphure, src_district: f.district,
    dst_zipcode: s.dst_zipcode, dst_province: s.dst_province || '', dst_amphure: s.dst_amphure || '', dst_district: s.dst_district || '',
    weight: String(num_(s.weight_kg)), width: String(s.width || cfg.box.width), length: String(s.length || cfg.box.length), height: String(s.height || cfg.box.height)
  });
  const d = j.data && typeof j.data === 'object' && !Array.isArray(j.data) ? j.data : j;
  const total = num_(d.total_price !== undefined ? d.total_price : d.price);
  if (!(total > 0)) throw new Error('iShip ไม่ส่งราคากลับมา' + (j.message ? ': ' + j.message : '') + ' — ตรวจที่อยู่ปลายทางอีกครั้ง');
  return { price: num_(d.price), remote_area: num_(d.remote_area), total_price: total, courier_code: d.courier_code || s.courier_code || cfg.courier };
}
function shipGet_(p) {
  const r = shipRow_(str_(p.bill_id));
  return { ship: shipPublic_(r), config: shipPublicCfg_() };
}
function shipPublicCfg_() {
  const c = shipSettings_();
  return { from: c.from, courier: c.courier, box: c.box, pack_g: c.pack_g, connected: !!ishipToken_() };
}
function shipSave_(p, user) {
  const billId = str_(p.bill_id);
  return withLock_(function () {
    const bill = readTable_('Sales').filter(function (x) { return str_(x.bill_id) === billId; })[0];
    if (!bill) throw new Error('ไม่พบบิล ' + billId);
    if (str_(bill.status) === 'cancelled') throw new Error('บิลนี้ถูกยกเลิกแล้ว');
    const r = shipUpsert_(billId, p, user, null);
    log_(user, 'แก้ไข', 'จัดส่ง', billId, str_(r.dst_name), 'ข้อมูลจัดส่ง ' + [r.dst_amphure, r.dst_province, r.dst_zipcode].filter(Boolean).join(' ') + (r.weight_kg ? ' · ' + r.weight_kg + ' กก.' : ''));
    return { ship: shipPublic_(r) };
  });
}
/** ส่งเข้า iShip: สร้างออเดอร์ → เลขพัสดุ */
function shipSend_(p, user) {
  stagingBlock_('การสร้างพัสดุจริงใน iShip');
  const billId = str_(p.bill_id);
  if (p.dst_name !== undefined) shipSave_(p, user);
  const r = shipRow_(billId);
  if (!r) throw new Error('บิลนี้ยังไม่มีข้อมูลจัดส่ง');
  if (str_(r.status) === 'created') return { ship: shipPublic_(r) };
  needShipFields_(r);
  const bill = readTable_('Sales').filter(function (x) { return str_(x.bill_id) === billId; })[0];
  if (!bill || str_(bill.status) === 'cancelled') throw new Error('บิลนี้ถูกยกเลิกแล้ว');
  const f = shipFrom_(str_(r.from_id)), cfg = shipSettings_();
  const items = readTable_('SaleItems').filter(function (x) { return str_(x.bill_id) === billId && !str_(x.slot); });
  const body = {
    platform_name: 'MayProtein POS', courier_code: str_(r.courier_code) || cfg.courier, custom_order_id: billId,
    src_name: f.name, src_phone: str_(f.phone).replace(/[^\d]/g, ''), src_address: f.address, src_district: f.district, src_amphure: f.amphure, src_province: f.province, src_zipcode: f.zipcode,
    dst_name: str_(r.dst_name), dst_phone: normPhone_(r.dst_phone), dst_address: str_(r.dst_address), dst_district: str_(r.dst_district), dst_amphure: str_(r.dst_amphure), dst_province: str_(r.dst_province), dst_zipcode: str_(r.dst_zipcode),
    weight: num_(r.weight_kg), width: num_(r.width) || cfg.box.width, length: num_(r.length) || cfg.box.length, height: num_(r.height) || cfg.box.height,
    cod_amount: 0, category_id: cfg.category_id, remark: str_(r.remark) || ('บิล ' + billId),
    products: shipProducts_(items, r, cfg)
  };
  let j;
  try { j = iship_('post', '/create_order', body); }
  catch (e) { withLock_(function () { updateRow_('Shipments', shipRow_(billId)._row, { error: now_() + ' · ' + e.message, updated_at: now_() }); }); throw e; }
  const d = j.data || {};
  const track = str_(d.tracking_number || d.track_no || d.tracking);
  if (!track) throw new Error('iShip สร้างออเดอร์แล้วแต่ไม่ได้เลขพัสดุกลับมา — ตรวจในเว็บ iShip ก่อนกดส่งซ้ำ');
  return withLock_(function () {
    const row = shipRow_(billId);
    const patch = { status: 'created', tracking: track, ref: str_(d.ref || d.ref_code), iship_id: str_(d.id), error: '', sent_by: user.display_name, sent_at: now_(), updated_at: now_() };
    updateRow_('Shipments', row._row, patch);
    log_(user, 'จัดส่ง', 'จัดส่ง', billId, str_(row.dst_name), 'สร้างพัสดุ iShip ' + track + ' · ' + (str_(row.courier_code) || cfg.courier) + ' · ' + num_(row.weight_kg) + ' กก.');
    return { ship: shipPublic_(Object.assign({}, row, patch)) };
  });
}
/** ใบปะหน้า A6 ของ iShip (PDF) → base64 */
function shipLabel_(p) {
  const r = shipRow_(str_(p.bill_id));
  if (!r || !str_(r.tracking)) throw new Error('ยังไม่มีเลขพัสดุ — กดส่งเข้า iShip ก่อน');
  const out = iship_('get', '/download/pdf?tracks=' + encodeURIComponent(str_(r.tracking)), null, true);
  if (out.pdf) return { pdf: out.pdf, tracking: str_(r.tracking) };
  const d = out.data || out;
  const url = typeof d === 'string' ? d : str_(d.url || d.link || d.pdf || d.file);
  if (!/^https:\/\//.test(url)) throw new Error('iShip ไม่ส่งไฟล์ใบปะหน้ากลับมา');
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) throw new Error('ดาวน์โหลดใบปะหน้าไม่ได้ (' + res.getResponseCode() + ')');
  return { pdf: Utilities.base64Encode(res.getContent()), tracking: str_(r.tracking) };
}
function shipTrack_(p) {
  const r = shipRow_(str_(p.bill_id));
  if (!r || !str_(r.tracking)) throw new Error('ยังไม่มีเลขพัสดุ');
  const j = iship_('get', '/get_order/' + encodeURIComponent(str_(r.tracking)));
  const d = j.data || {};
  let traces = [];
  try { const t = iship_('post', '/traces', { track_no: str_(r.tracking) }); traces = Array.isArray(t.data) ? t.data : (t.data && (t.data.routes || t.data.traces)) || []; } catch (e) {}
  return { tracking: str_(r.tracking), status: str_(d.status_name || d.status), price: d.price !== undefined ? num_(d.price) : '', delivered_at: str_(d.delivered_at), pickedup_date: str_(d.pickedup_date),
    traces: traces.slice(0, 20).map(function (x) { return { at: str_(x.date || x.datetime || x.time || x.created_at || x.routedAt), text: str_(x.message || x.status_desc || x.desc || x.status || x.routeAction) }; }) };
}
/** ยกเลิกใน iShip: ต้องส่ง courier_code คู่กับ track_no · iShip อาจตอบสำเร็จทั้งที่ขนส่งไม่ยอม จึงอ่านสถานะกลับมายืนยัน */
function shipCancelRemote_(r) {
  const track = str_(r.tracking), get = function () { return iship_('get', '/get_order/' + encodeURIComponent(track)).data || {}; };
  const gone = function (o) { return num_(o.status) === 5 || !!str_(o.cancel_at); };   // 5 = ยกเลิก
  let o = {};
  try { o = get(); } catch (e) {}   // อ่านไม่ได้ = ใช้รหัสขนส่งที่บันทึกไว้
  if (gone(o)) return;              // ยกเลิกจากเว็บ iShip ไปแล้ว
  iship_('post', '/cancel_order', { courier_code: str_(o.courier_code) || str_(r.courier_code) || shipSettings_().courier, track_no: track });
  let after;
  try { after = get(); } catch (e) { throw new Error('ส่งคำสั่งยกเลิกแล้ว แต่ยังยืนยันสถานะไม่ได้ — รอสักครู่แล้วกดยกเลิกอีกครั้ง (' + e.message + ')'); }
  if (!gone(after)) throw new Error('iShip ยังไม่ยกเลิกพัสดุ ' + track + ' · สถานะ: ' + (str_(after.status_name) || str_(after.status) || 'ไม่ทราบ') + ' — รอสักครู่แล้วลองอีกครั้ง หรือตรวจในเว็บ iShip');
}
function shipCancel_(p, user) {
  stagingBlock_('การยกเลิกพัสดุใน iShip');
  const billId = str_(p.bill_id);
  const r = shipRow_(billId);
  if (!r) throw new Error('บิลนี้ไม่มีข้อมูลจัดส่ง');
  const reason = str_(p.reason).slice(0, 200), sent = str_(r.status) === 'created';
  if (sent && !reason) throw new Error('กรุณาใส่สาเหตุที่ยกเลิกพัสดุ (ถ้าไม่เห็นช่องใส่สาเหตุ ให้ปิดแอปแล้วเปิดใหม่)');
  if (sent) shipCancelRemote_(r);
  return withLock_(function () {
    const row = shipRow_(billId);
    const patch = { status: 'cancelled', cancel_reason: reason, cancelled_by: user.display_name, cancelled_at: now_(), updated_at: now_() };
    updateRow_('Shipments', row._row, patch);
    log_(user, 'ยกเลิก', 'จัดส่ง', billId, str_(row.dst_name), (str_(row.tracking) ? 'ยกเลิกพัสดุ iShip ' + str_(row.tracking) : 'ยกเลิกข้อมูลจัดส่ง') + ' · โดย ' + user.display_name + (reason ? ' · สาเหตุ: ' + reason : ''));
    return { ship: sent ? shipPublic_(Object.assign({}, row, patch)) : null };
  });
}
/** หลังบ้าน (มาสเตอร์/แอดมิน): ตั้งค่าการจัดส่ง */
function shipConfig_() {
  const t = ishipToken_();
  return Object.assign(shipPublicCfg_(), { key_hint: t ? '••••' + t.slice(-4) : '', category_id: shipSettings_().category_id });
}
function shipSaveConfig_(p, user) {
  if (!isMaster_(user)) throw new Error('เฉพาะมาสเตอร์');
  const props = PropertiesService.getScriptProperties();
  const notes = [];
  if (str_(p.token)) { props.setProperty('ISHIP_TOKEN', str_(p.token).trim()); notes.push('ตั้งกุญแจ iShip'); }
  if (str_(p.phone) && str_(p.password)) {
    // ขอกุญแจด้วยเบอร์ + รหัสผ่าน (ไม่เก็บรหัสผ่าน)
    const res = UrlFetchApp.fetch(ISHIP_BASE + '/auth/requestToken', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Accept: 'application/json' },
      payload: JSON.stringify({ phone: str_(p.phone).replace(/[^\d]/g, ''), password: str_(p.password) }) });
    let j = null; try { j = JSON.parse(res.getContentText()); } catch (e) {}
    const tok = j && j.data && j.data.accessToken;
    if (!tok) throw new Error('เข้าสู่ระบบ iShip ไม่สำเร็จ' + (j && (j.message || j.msg) ? ': ' + (j.message || j.msg) : ' (' + res.getResponseCode() + ')'));
    props.setProperty('ISHIP_TOKEN', tok); notes.push('เข้าสู่ระบบ iShip ด้วยเบอร์ ' + str_(p.phone).replace(/[^\d]/g, '').replace(/\d(?=\d{4})/g, '•'));
  }
  if (p.remove_key) { props.deleteProperty('ISHIP_TOKEN'); notes.push('ลบกุญแจ iShip'); }
  const o = {};
  if (Array.isArray(p.from)) {
    const seen = {};
    o.ship_from = JSON.stringify(p.from.map(function (f, i) {
      const x = { id: str_(f.id) || ('F' + (i + 1)), name: str_(f.name).trim(), phone: str_(f.phone).replace(/[^\d]/g, ''), address: str_(f.address).trim(), district: str_(f.district).trim(),
        amphure: str_(f.amphure).trim(), province: str_(f.province).trim(), zipcode: str_(f.zipcode).replace(/[^\d]/g, ''), default: !!f.default };
      if (!x.name || !x.address || !/^\d{5}$/.test(x.zipcode)) throw new Error('ที่อยู่ผู้ส่งลำดับ ' + (i + 1) + ': ต้องมีชื่อ ที่อยู่ และรหัสไปรษณีย์ 5 หลัก');
      while (seen[x.id]) x.id = 'F' + Math.floor(Math.random() * 9000 + 1000);
      seen[x.id] = 1;
      return x;
    }));
    notes.push('ที่อยู่ผู้ส่ง ' + p.from.length + ' ที่');
  }
  if (p.courier !== undefined) o.ship_courier = str_(p.courier).trim() || 'THP_eParcelX';
  if (p.box !== undefined) o.ship_box = [p.box.width, p.box.length, p.box.height].map(function (v) { return Math.max(1, Math.round(num_(v))); }).join('x');
  if (p.pack_g !== undefined) o.ship_pack_g = String(Math.max(0, Math.round(num_(p.pack_g))));
  if (p.category_id !== undefined) o.ship_category = String(Math.round(num_(p.category_id)));
  if (Object.keys(o).length) withLock_(function () { setSettingsRaw_(o); catalogChanged_(); });
  log_(user, 'ตั้งค่า', 'ตั้งค่า', '', 'จัดส่ง iShip', notes.concat(Object.keys(o).filter(function (k) { return k !== 'ship_from'; }).map(function (k) { return k + '=' + o[k]; })).join(' · '));
  return shipConfig_();
}
/** ทดสอบการเชื่อมต่อ: ดึงรายชื่อขนส่ง */
function shipCouriers_(p, user) {
  const props = PropertiesService.getScriptProperties();
  const cur = props.getProperty('ISHIP_AUTH') || 'bearer';
  const modes = [cur].concat(['bearer', 'plain', 'xapikey', 'apikey'].filter(function (m) { return m !== cur; }));
  const tried = [];
  for (let i = 0; i < modes.length; i++) {
    try {
      const j = iship_('get', '/courier_code', null, false, modes[i]);
      const list = (Array.isArray(j.data) ? j.data : []).map(function (c) { return { code: str_(c.code), name: str_(c.name) }; });
      if (!list.length) throw new Error('ไม่ได้รายชื่อขนส่งกลับมา');
      if (modes[i] !== cur) props.setProperty('ISHIP_AUTH', modes[i]);
      if (user) log_(user, 'ทดสอบ', 'ตั้งค่า', '', 'จัดส่ง iShip', 'เชื่อมต่อได้ (' + modes[i] + ') · ขนส่ง ' + list.length + ' เจ้า');
      return { couriers: list, auth: modes[i] };
    } catch (e) {
      tried.push(modes[i] + ': ' + e.message + (ISHIP_LAST_ ? ' [' + ISHIP_LAST_.code + ' ' + (ISHIP_LAST_.type || '') + ' ' + ISHIP_LAST_.body.slice(0, 160) + (ISHIP_LAST_.location ? ' → ' + ISHIP_LAST_.location : '') + ']' : ''));
      if (/ยังไม่ได้เชื่อมต่อ|ต่อเซิร์ฟเวอร์/.test(e.message)) break;
    }
  }
  if (user) log_(user, 'ทดสอบ', 'ตั้งค่า', '', 'จัดส่ง iShip', 'เชื่อมต่อไม่สำเร็จ · ' + tried.join(' | ').slice(0, 1500));
  throw new Error('เชื่อมต่อ iShip ไม่สำเร็จ: ' + tried[0]);
}
/** รายการพัสดุล่าสุด (หลังบ้าน) */
function shipList_() {
  const sales = {};
  readTable_('Sales').forEach(function (r) { sales[str_(r.bill_id)] = r; });
  return { ships: readTable_('Shipments').slice(-300).reverse().map(function (r) {
    const o = shipPublic_(r), b = sales[o.bill_id];
    o.bill_total = b ? num_(b.total) : ''; o.shipping_fee = b ? num_(b.shipping_fee) : 0;
    return o;
  }) };
}
/** รายการสินค้าในพัสดุ: iShip บังคับขนาด (ซม.) และน้ำหนัก (กก.) ต่อชิ้น — ใช้ขนาดกล่องของพัสดุ และน้ำหนักจากสินค้า (ไม่มี → เฉลี่ยจากน้ำหนักพัสดุ) */
function shipProducts_(items, r, cfg) {
  const wt = {};
  readTable_('Products').forEach(function (p) { wt[str_(p.product_id)] = { g: num_(p.weight_g), of: str_(p.pack_of), n: num_(p.pack_qty) }; });
  readTable_('Variants').forEach(function (v) { wt[str_(v.variant_id)] = wt[str_(v.product_id)] || { g: 0 }; });
  const grams = function (id) { const w = wt[id]; if (!w) return 0; if (w.g) return w.g; if (w.of && wt[w.of] && wt[w.of].g) return wt[w.of].g * (w.n || 0); return 0; };
  const totalQty = items.reduce(function (t, it) { return t + (num_(it.qty) || 0); }, 0) || 1;
  const avg = Math.max(0.01, Math.round(num_(r.weight_kg) / totalQty * 1000) / 1000);
  const L = String(num_(r.length) || cfg.box.length), W = String(num_(r.width) || cfg.box.width), H = String(num_(r.height) || cfg.box.height);
  return items.map(function (it) {
    const q = num_(it.qty) || 1, g = grams(str_(it.item_id));
    return { product_name: str_(it.item_name).slice(0, 100), product_length: L, product_width: W, product_height: H,
      product_weight: g ? Math.max(0.01, Math.round(g / 10) / 100) : avg, product_qty: q, product_color: '-', product_price: Math.round(num_(it.line_total) / q * 100) / 100 };
  });
}
/** แก้สินค้าหลายรายการพร้อมกัน: { rows: [{ product_id, name?, sku?, price?, cost?, weight_g?, category?, subcategory?, unit?, active? }] } — แก้เฉพาะช่องที่ส่งมา */
function updateProducts_(p, user) {
  const list = Array.isArray(p.rows) ? p.rows : [];
  if (!list.length) throw new Error('ไม่มีรายการที่แก้');
  if (list.length > 300) throw new Error('แก้ได้ครั้งละไม่เกิน 300 รายการ');
  const TEXT = ['name', 'sku', 'category', 'subcategory', 'unit'], NUM = ['price', 'cost'];
  return withLock_(function () {
    const rows = readTable_('Products');
    const byId = {};
    rows.forEach(function (r) { byId[str_(r.product_id)] = r; });
    const skuOwner = {};
    rows.forEach(function (r) { if (str_(r.sku)) skuOwner[str_(r.sku)] = str_(r.product_id); });
    readTable_('Variants').forEach(function (v) { if (str_(v.sku)) skuOwner[str_(v.sku)] = str_(v.variant_id); });
    const patches = [];
    list.forEach(function (x) {
      const id = str_(x.product_id), r = byId[id];
      if (!r) throw new Error('ไม่พบสินค้า ' + id);
      const o = {};
      TEXT.forEach(function (k) { if (x[k] !== undefined) o[k] = str_(x[k]).trim(); });
      NUM.forEach(function (k) { if (x[k] !== undefined && x[k] !== '') { const n = num_(x[k]); if (n < 0) throw new Error(str_(r.name) + ': ' + k + ' ติดลบไม่ได้'); o[k] = n; } });
      if (x.weight_g !== undefined) o.weight_g = num_(x.weight_g) > 0 ? Math.round(num_(x.weight_g) * 10) / 10 : '';
      if (x.active !== undefined) o.active = x.active === true || String(x.active) === 'true';
      if (o.name !== undefined && !o.name) throw new Error('ชื่อสินค้าห้ามว่าง (' + id + ')');
      if (o.sku) { if (skuOwner[o.sku] && skuOwner[o.sku] !== id) throw new Error('SKU ' + o.sku + ' ถูกใช้แล้ว'); skuOwner[o.sku] = id; }
      const d = diff_(r, o);
      if (d) patches.push({ r: r, o: o, d: d });
    });
    patches.forEach(function (x) { updateRow_('Products', x.r._row, x.o); });
    if (patches.length) {
      catalogChanged_();
      log_(user, 'แก้ไข', 'สินค้า', patches.map(function (x) { return str_(x.r.product_id); }).join(','), patches.length + ' รายการ (แก้พร้อมกัน)',
        patches.map(function (x) { return str_(x.r.name) + ': ' + x.d; }).join(' | ').slice(0, 2000));
    }
    return { changed: patches.length };
  });
}

/* ---------------- QR พร้อมเพย์ใส่ยอด + ยืนยันรับเงินอัตโนมัติ ผ่าน Omise (Opn Payments) ----------------
 * กุญแจลับ (skey_...) เก็บใน Script Properties: OMISE_SKEY · Settings.omise_on = 'on' เมื่อเชื่อมต่อแล้ว (หน้าขายใช้ดูว่าเปิดไหม)
 * หน้าขาย: omiseQr (สร้าง charge source=promptpay → รูป QR) → omiseStatus ทุก 3 วิ → successful → createSale พร้อม omise_charge_id (เซิร์ฟเวอร์ตรวจซ้ำ) */
const OMISE_API = 'https://api.omise.co';
function omiseKey_() { return PropertiesService.getScriptProperties().getProperty('OMISE_SKEY') || ''; }
function omise_(method, path, form) {
  const k = omiseKey_();
  if (!k) throw new Error('ยังไม่ได้เชื่อมต่อ Omise — มาสเตอร์ตั้งได้ที่ หลังบ้าน → ตั้งค่า → รับเงินผ่าน QR (Omise)');
  const opt = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(k + ':') } };
  if (form) opt.payload = form;
  let res;
  try { res = UrlFetchApp.fetch(OMISE_API + path, opt); } catch (e) { throw new Error('ต่อ Omise ไม่ได้: ' + (e && e.message ? e.message : e)); }
  let j = null;
  try { j = JSON.parse(res.getContentText()); } catch (e) {}
  if (!j) throw new Error('Omise ตอบกลับไม่ถูกต้อง (' + res.getResponseCode() + ')');
  if (j.object === 'error') throw new Error('Omise: ' + (j.message || j.code));
  return j;
}
function omiseCharge_(id) {
  if (!/^chrg_[\w]+$/.test(id)) throw new Error('รหัสรายการ Omise ไม่ถูกต้อง');
  const c = omise_('get', '/charges/' + id);
  return { id: c.id, status: str_(c.status), amount: num_(c.amount), paid: !!c.paid, expires_at: str_(c.expires_at), failure: str_(c.failure_message) };
}
/** สร้าง QR พร้อมเพย์ยอดตามบิล: { amount (บาท), client_id } */
function omiseQr_(p, user) {
  const amount = Math.round(num_(p.amount) * 100);
  if (!(amount >= 2000)) throw new Error('ยอดขั้นต่ำของ QR Omise คือ 20 บาท');
  const c = omise_('post', '/charges', { amount: String(amount), currency: 'thb', 'source[type]': 'promptpay',
    description: 'MayProtein POS · ' + user.display_name, 'metadata[client_id]': str_(p.client_id), 'metadata[staff]': user.display_name });
  const img = c.source && c.source.scannable_code && c.source.scannable_code.image;
  const uri = img && img.download_uri;
  if (!uri) throw new Error('Omise ไม่ส่งรูป QR กลับมา — ตรวจว่าเปิดรับ PromptPay ในบัญชี Omise แล้ว');
  // ดึงรูปมาเอง (ใช้กุญแจ) แล้วส่งเป็นรูปในตัว
  const res = UrlFetchApp.fetch(uri, { muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(omiseKey_() + ':') } });
  let qr = '';
  if (res.getResponseCode() < 300) {
    const ct = String(res.getHeaders()['Content-Type'] || res.getHeaders()['content-type'] || 'image/svg+xml').split(';')[0];
    qr = 'data:' + ct + ';base64,' + Utilities.base64Encode(res.getContent());
  }
  return { charge_id: c.id, amount: c.amount / 100, qr: qr, qr_url: qr ? '' : uri, expires_at: str_(c.expires_at), status: str_(c.status) };
}
function omiseStatus_(p) {
  const c = omiseCharge_(str_(p.charge_id));
  return { status: c.status, paid: c.status === 'successful', amount: c.amount / 100, failure: c.failure };
}
function omiseConfig_() {
  const k = omiseKey_();
  return { connected: !!k, test: /^skey_test_/.test(k), key_hint: k ? k.slice(0, 10) + '••••' + k.slice(-4) : '' };
}
function omiseSaveConfig_(p, user) {
  const props = PropertiesService.getScriptProperties();
  if (p.remove_key) {
    props.deleteProperty('OMISE_SKEY');
    withLock_(function () { setSettingsRaw_({ omise_on: '' }); catalogChanged_(); });
    log_(user, 'ตั้งค่า', 'ตั้งค่า', '', 'Omise', 'ตัดการเชื่อมต่อ');
    return omiseConfig_();
  }
  const k = str_(p.secret_key).trim();
  if (!/^skey_(test_)?[\w]+$/.test(k)) throw new Error('ต้องเป็น Secret key ที่ขึ้นต้นด้วย skey_ (ไม่ใช่ pkey_)');
  // ทดสอบกุญแจก่อนบันทึก: ดูบัญชี + ช่องทางรับเงิน
  const old = props.getProperty('OMISE_SKEY');
  props.setProperty('OMISE_SKEY', k);
  let acc, methods = [];
  try {
    acc = omise_('get', '/account');
    try { const cap = omise_('get', '/capability'); methods = (cap.payment_methods || []).map(function (m) { return str_(m.name); }); } catch (e) {}
  } catch (e) { if (old) props.setProperty('OMISE_SKEY', old); else props.deleteProperty('OMISE_SKEY'); throw e; }
  withLock_(function () { setSettingsRaw_({ omise_on: 'on' }); catalogChanged_(); });
  log_(user, 'ตั้งค่า', 'ตั้งค่า', '', 'Omise', 'เชื่อมต่อ ' + (/^skey_test_/.test(k) ? '(โหมดทดสอบ) ' : '') + str_(acc.email) + (methods.length ? ' · ' + methods.join(', ') : ''));
  return Object.assign(omiseConfig_(), { email: str_(acc.email), promptpay: methods.indexOf('promptpay') >= 0, methods: methods });
}

