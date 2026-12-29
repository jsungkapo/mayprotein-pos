# MayProtein POS บน Cloudflare (ทดสอบ — ยังไม่ deploy)

รันโค้ดเดิม `apps-script/Code.gs` ทั้งไฟล์บน Cloudflare โดยไม่แก้ไฟล์เดิม แก้ฟีเจอร์ที่เดียวได้ทั้งสองระบบ

- `src/worker.js` Worker + Durable Object เดียว (SQLite) ทำทีละคำขอ → ไม่มีบันทึกชนกัน
- `src/gas.js` ตัวแทนบริการ Google (Sheets/Cache/Lock/Drive) บน SQLite · เก็บ 50 แถวต่อก้อนเพื่อประหยัดโควตา
- `build.mjs` สร้าง `public/` และ `src/backend.gen.js` จากโค้ดหลัก
- `npm test` ทดสอบบน workerd จำลองในเครื่อง
- โควตาเต็ม/เขียนไม่ได้ → ตอบ `busy` → หน้าขายเก็บบิลใน IndexedDB แล้วส่งเอง
- สมัครคนแรกและนำเข้าข้อมูล (`/api/import`) ต้องมี secret `SETUP_CODE` (8 ตัวขึ้นไป)

บริการภายนอก (iShip / Omise / LINE): รันโค้ด → ย้อนข้อมูล → รอคำตอบ → รันใหม่ (External ใน gas.js) · สร้าง/ยกเลิกพัสดุจริงถูกปิด (POS_ENV=staging)

ยังไม่รองรับ: รูป/สลิปเดิมใน Drive, สำรองข้อมูล/cron
ข้อห้าม: ห้ามแตะ Worker/D1 ของระบบเช็คอิน (`cliniccheck`, `clinic-checkin-test`)

## Deploy
push branch `cf` → เว็บทดสอบ `mayprotein-pos-test` · push branch `cf-live` → เว็บจริง `mayprotein-pos` (Secrets: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, POS_SETUP_CODE) · หยุดเองถ้าเป็นบัญชีของระบบเช็คอิน
สำรอง: cron ทุก 10 นาที → วันละครั้ง (เฉพาะเว็บจริง) เก็บใน Durable Object แยก (PosBackup) โหลดเป็น Excel ที่ /backup.html · รูปไม่อยู่ในไฟล์สำรอง
นำเข้าข้อมูล: `/import.html` ใช้ไฟล์ .xlsx จากชีตทดสอบ
