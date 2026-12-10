// 🧪 เวอร์ชันทดสอบ (/next) — ใช้กับเซิร์ฟเวอร์ "ทดสอบ" ที่ผูกกับสำเนาชีตเท่านั้น ห้ามใส่ URL ของระบบจริง
// ไฟล์นี้ไม่ถูกเขียนทับตอน tools/stage.py (ดู next/STAGING.md)
window.POS_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbyCYr5joOPqFaQiUBp2hayCLrAYGZ3OGytxrqwmdfDn2qpQwFdGXXTwZyPgvKcDxuBV/exec',
  ENV: 'staging'
};
// โดเมนเดียวกับระบบจริง (jsungkapo.github.io) → แยกข้อมูลในเครื่อง (ล็อกอิน แคช บิลออฟไลน์) ไม่ให้ปนกัน
(function () {
  const P = 'stg:', S = Storage.prototype, g = S.getItem, s = S.setItem, r = S.removeItem;
  S.getItem = function (k) { return g.call(this, P + k); };
  S.setItem = function (k, v) { return s.call(this, P + k, v); };
  S.removeItem = function (k) { return r.call(this, P + k); };
  if (window.indexedDB) { const o = indexedDB.open.bind(indexedDB); indexedDB.open = function (n, v) { return v === undefined ? o('stg-' + n) : o('stg-' + n, v); }; }
})();
