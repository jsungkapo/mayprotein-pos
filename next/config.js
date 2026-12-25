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
// ธีมเวอร์ชันทดสอบ: หน้าขายสีเหลือง · หลังบ้านสีส้ม (ไม่ให้สับสนกับระบบจริง)
(function () {
  const adm = /\/admin(\.html)?\/?$/.test(location.pathname);
  const c = adm ? { p: '#ef7d00', soft: '#ffe9d1', bg: '#fff6ec', on: '#fff' } : { p: '#f2b705', soft: '#fff4c7', bg: '#fffbea', on: '#2b2200' };
  const css = `html:root{--pink:${c.p}!important;--pink-soft:${c.soft}!important;--bg:${c.bg}!important}
    header.top,header.top a,header.top .back,header.top button{color:${c.on}!important}
    .btn:not(.line):not(.g):not(.danger){color:${c.on}!important}
    header.top{background:${c.p}!important}
    header.top .who button{background:#fff3!important;color:${c.on}!important;border-color:#fff6!important}
    #loginScreen .login-logo .mark{background:${c.p}!important}
    #side .shead b{color:${c.p}!important}
    .home .bolt{background:${c.soft}!important}
    img#logo{content:url(icons/icon-192.png?stg=2)}
    #testRibbon:not(.bad){background:#1e5bc6!important;color:#fff!important}`;
  const st = document.createElement('style'); st.id = 'stgTheme'; st.textContent = css;
  (document.head || document.documentElement).appendChild(st);
  const setMeta = () => { let m = document.querySelector('meta[name=theme-color]'); if (m) m.content = c.p; };
  setMeta(); document.addEventListener('DOMContentLoaded', () => { document.head.appendChild(st); setMeta(); });
})();
