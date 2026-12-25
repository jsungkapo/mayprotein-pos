// Network-first: ใช้ไฟล์ล่าสุดจากเว็บเสมอ ถ้าเน็ตหลุดค่อยใช้ไฟล์ที่เก็บไว้ (เปิดแอปตอนไม่มีเน็ตได้)
const CACHE = 'mayprotein-stg-v7';
const CORE = ['./', 'index.html', 'admin.html', 'styles.css', 'config.js', 'api.js', 'offline.js', 'requisition.js', 'stockcount.js', 'report.js', 'reportdash.js', 'receipt.js', 'ship.js', 'version.js', 'manifest.json', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

// Cloudflare Pages เปลี่ยน /admin.html → /admin (redirect) และเบราว์เซอร์ไม่ยอมเปิดหน้าจากคำตอบที่ผ่าน redirect → สร้างคำตอบใหม่
const clean = res => !res.redirected ? Promise.resolve(res)
  : res.blob().then(b => new Response(b, { status: res.status, statusText: res.statusText, headers: res.headers }));

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(u =>
    fetch(new Request(u, { cache: 'reload' })).then(clean).then(r => r.ok ? c.put(u, r) : null).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('mayprotein-stg-v') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (new URL(req.url).pathname.includes('/next/')) return; // เวอร์ชันทดสอบมี service worker ของตัวเอง
  e.respondWith(
    // no-cache: ถามเซิร์ฟเวอร์ทุกครั้งว่าไฟล์เปลี่ยนไหม (ไม่ใช้ไฟล์เก่าจากแคชของเบราว์เซอร์)
    // (หน้า navigate สร้าง Request ใหม่จาก url เพราะใส่ option กับ Request แบบ navigate ตรงๆ ไม่ได้)
    fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(clean).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })
      .then(r => r || (req.mode === 'navigate' && /\/admin\/?$/.test(new URL(req.url).pathname) ? caches.match('admin.html') : undefined)).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined)))
  );
});
