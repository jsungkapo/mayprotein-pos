# 🧪 เซิร์ฟเวอร์ทดสอบ (staging) — ตั้งค่าครั้งเดียว

เวอร์ชันทดสอบใช้ **สำเนาชีต + Apps Script แยก** ทดสอบอะไรก็ไม่กระทบระบบจริง

| | ระบบจริง | ทดสอบ |
|---|---|---|
| หน้าขาย | jsungkapo.github.io/mayprotein-pos/ | jsungkapo.github.io/mayprotein-pos/**next/** |
| หลังบ้าน | …/admin.html | …/next/admin.html |
| ฐานข้อมูล | ชีตจริง | สำเนาชีต |
| โค้ดเซิร์ฟเวอร์ | apps-script/Code.gs | next/apps-script/Code.gs |

## ตั้งค่า (ทำครั้งเดียว)
1. เปิดชีตจริง → **ไฟล์ → ทำสำเนา** ตั้งชื่อ `MayProtein POS — ทดสอบ` (Apps Script ถูกคัดลอกไปด้วย)
2. ใน**สำเนา** → **ส่วนขยาย → Apps Script** → เปิด `Loader.gs` ลบทั้งหมด แล้ววางเนื้อหาจาก
   `next/apps-script/Loader.gs` (https://github.com/jsungkapo/mayprotein-pos/blob/main/next/apps-script/Loader.gs) → บันทึก
3. เลือกฟังก์ชัน **setup** → **Run** (อนุญาตสิทธิ์)
4. **การทำให้ใช้งานได้ → การทำให้ใช้งานได้รายการใหม่** → เว็บแอป · Execute as **Me** · Who has access **Anyone** → Deploy
5. คัดลอก URL `/exec` ส่งให้ Claude ใส่ใน `next/config.js`

## สิ่งที่ถูกปิดในเซิร์ฟเวอร์ทดสอบ
- สร้าง / ยกเลิกพัสดุจริงใน iShip (เช็กราคาได้)
- สำรองข้อมูลอัตโนมัติ
- ข้อมูลในเครื่อง (ล็อกอิน แคช บิลออฟไลน์) แยกจากระบบจริง

## ขั้นตอนทำงาน
1. แก้ใน branch `dev` → ขึ้นหน้าทดสอบ (`tools/stage.py`)
2. ผู้ใช้ทดสอบที่ /next/ → บอก "ขึ้นจริง"
3. รวม `dev` เข้า `main` → ระบบจริงอัปเดต

ไฟล์ `next/STAGED` บอกว่าหน้าทดสอบเป็นเวอร์ชันไหน
