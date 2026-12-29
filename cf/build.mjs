// สร้างไฟล์สำหรับ Cloudflare จากโค้ด POS เดิม (ไม่แก้ไฟล์เดิม): node cf/build.mjs
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const CF = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.dirname(CF), PUB = path.join(CF, 'public'), PROD = process.env.CF_ENV === 'production';
let gs = fs.readFileSync(path.join(ROOT, 'apps-script/Code.gs'), 'utf8');
// ตัวแปรที่จำต่อคำขอ (Apps Script เริ่มใหม่ทุกคำขอ แต่ที่นี่ไม่) ต้องล้างใน fresh() ด้านล่าง
const memo = [...gs.matchAll(/^let (\w+)/gm)].map(m => m[1]).sort().join();
if (memo !== 'CTX_,ISHIP_LAST_,SESS_,SHOP_MEMO,WH_MEMO') throw new Error('มีตัวแปรระดับไฟล์ใหม่ใน Code.gs เพิ่มใน fresh() ก่อน: ' + memo);
const once = (a, b) => { if (gs.split(a).length !== 2) throw new Error('Code.gs เปลี่ยนไป หาจุดแก้ไม่เจอ: ' + a); gs = gs.replace(a, () => b); };
// งานในล็อกที่ล้มเหลว = ย้อนข้อมูลกลับทั้งก้อน (ของเดิมบน Sheets ทำไม่ได้)
once('try { return fn(); }\n  catch (e) { if (onError) onError(e); throw e; }', 'try { return __tx(fn); }\n  catch (e) { if (onError) onError(e); throw e; }');
// พัสดุจริงบนเว็บทดสอบ: เปิดเป็นช่วงเวลา (SHIP_TEST_UNTIL) และแยกเลขอ้างอิงจากระบบจริง
once("stagingBlock_('การสร้างพัสดุจริงใน iShip');", "__shipGate('send', p, user, '');");
once("stagingBlock_('การยกเลิกพัสดุใน iShip');", "__shipGate('cancel', p, user, str_((shipRow_(str_(p.bill_id)) || {}).status));");
once('custom_order_id: billId,', "custom_order_id: (IS_STAGING_ ? 'CFTEST-' : '') + billId,");
once("str_(r.remark) || ('บิล ' + billId)", "((IS_STAGING_ ? 'ทดสอบระบบ ' : '') + (str_(r.remark) || 'บิล ' + billId))");
fs.writeFileSync(path.join(CF, 'src/backend.gen.js'), `// สร้างโดย cf/build.mjs — อย่าแก้มือ\nexport function createBackend(G) {\nconst { SpreadsheetApp, CacheService, PropertiesService, LockService, ContentService, Logger, UrlFetchApp, DriveApp, ScriptApp, Utilities, __tx, __shipGate, POS_ENV } = G;\n${gs}\nreturn { doGet, doPost, cron, readTable: readTable_, auth: auth_, isMaster: isMaster_, ensureSetup: ensureSetup_, SCHEMA, fresh: () => { WH_MEMO = SHOP_MEMO = ISHIP_LAST_ = SESS_ = null; CTX_ = 'pos'; } };\n}\n`);
fs.rmSync(PUB, { recursive: true, force: true }); fs.mkdirSync(path.join(PUB, 'icons'), { recursive: true });
for (const f of fs.readdirSync(ROOT)) if (/\.(html|css|js)$/.test(f) && f !== 'config.js') fs.copyFileSync(path.join(ROOT, f), path.join(PUB, f));
const ICONS = path.join(ROOT, PROD ? 'icons' : 'next/icons');   // เว็บจริง = ไอคอนชมพูเดิม · เว็บทดสอบ = น้ำเงิน
for (const f of fs.readdirSync(ICONS)) fs.copyFileSync(path.join(ICONS, f), path.join(PUB, 'icons', f));
fs.writeFileSync(path.join(PUB, 'config.js'), PROD ? "window.POS_CONFIG = { API_URL: location.origin + '/api' };\ntry { localStorage.removeItem('pos_api_url'); } catch (e) {}\n" : "window.POS_CONFIG = { API_URL: location.origin + '/api' };\ntry { localStorage.removeItem('pos_api_url'); } catch (e) {}\ndocument.documentElement.style.setProperty('--pink', '#e8710a');\n// โลโก้ MayProtein สีน้ำเงิน เหมือนหน้า next (ไฟล์ในเว็บเอง ไม่ต้องรอ Google Drive)\n(function () { const st = document.createElement('style'); st.textContent = 'header.top img#logo{content:url(/icons/icon-192.png?v=cf1);display:block!important}'; (document.head || document.documentElement).appendChild(st); })();\ndocument.addEventListener('DOMContentLoaded', () => { document.title = '☁️ ' + document.title; });\n");
// รูปเมฆ ☁️ บอกว่าเป็นเว็บ Cloudflare (แท็บ หัวหน้าจอ หน้าล็อกอิน) ให้ต่างจากเว็บเดิมบน GitHub
fs.appendFileSync(path.join(PUB, 'config.js'), "(function () { const st = document.createElement('style'); st.textContent = 'header.top .brand::before,.login-logo h1::before{content:\"☁️ \"}'; (document.head || document.documentElement).appendChild(st); document.addEventListener('DOMContentLoaded', () => { if (!document.title.startsWith('☁️')) document.title = '☁️ ' + document.title; }); })();\n");
// แถบโควตา Cloudflare ในหลังบ้าน (เฉพาะมาสเตอร์)
fs.copyFileSync(path.join(CF, 'src/quota.js'), path.join(PUB, 'quota.js'));
{ const f = path.join(PUB, 'admin.html'), h = fs.readFileSync(f, 'utf8'); if (!h.includes('</body>')) throw new Error('admin.html'); fs.writeFileSync(f, h.replace(/<\/body>(?![\s\S]*<\/body>)/, '<script src="quota.js"></script></body>')); }
fs.copyFileSync(path.join(CF, 'src/import.html'), path.join(PUB, 'import.html')); fs.copyFileSync(path.join(CF, 'src/backup.html'), path.join(PUB, 'backup.html')); fs.copyFileSync(path.join(CF, 'node_modules/xlsx/dist/xlsx.full.min.js'), path.join(PUB, 'xlsx.full.min.js'));
for (const n of ['index.html', 'admin.html', 'member.html']) { const f = path.join(PUB, n); if (fs.existsSync(f)) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/(icons\/[\w-]+\.png)\?v=\w+/g, '$1?v=cf1').replace(/(apple-mobile-web-app-title" content=")(?!☁️)/, '$1☁️ ')); }
const sw = path.join(PUB, 'sw.js'); fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replaceAll('mayprotein-pos-v', 'mayprotein-cf-v'));
const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')); if (PROD) { m.name = '☁️ ' + m.name; m.short_name = '☁️ ' + m.short_name; }
if (!PROD) { m.name += ' (Cloudflare)'; m.short_name += ' CF'; m.theme_color = '#e8710a'; }
fs.writeFileSync(path.join(PUB, 'manifest.json'), JSON.stringify(m, null, 2));
console.log('build ok', PROD ? 'PRODUCTION' : 'test');
