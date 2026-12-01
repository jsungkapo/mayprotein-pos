#!/usr/bin/env python3
"""
ออกเวอร์ชันใหม่ของ "เวอร์ชันทดสอบ" (/next) — ไม่แตะเวอร์ชันจริง
  python3 tools/release_next.py "สรุปสิ่งที่แก้"
เพิ่มเลข 2.0-test.N ใน next/version.js, เปลี่ยน ?v= ใน next/*.html และ SERVER_VERSION ใน next/apps-script/Code.gs
"""
import os, re, sys, datetime
ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'next')
note = ' '.join(sys.argv[1:]).strip() or 'อัปเดต'
vp = os.path.join(ROOT, 'version.js'); vs = open(vp, encoding='utf8').read()
cur = re.search(r"version: '2\.0-test\.(\d+)'", vs).group(1)
new = f"2.0-test.{int(cur) + 1}"
vs = vs.replace(f"version: '2.0-test.{cur}',", f"version: '{new}',", 1)
vs = vs.replace("history: [", "history: [\n    { version: '%s', date: '%s', note: %r }," % (new, datetime.date.today().isoformat(), note), 1)
open(vp, 'w', encoding='utf8').write(vs)
tag = new.replace('2.0-test.', '2t')
for f in ('index.html', 'admin.html'):
    p = os.path.join(ROOT, f); s = open(p, encoding='utf8').read()
    s = re.sub(r'(\.(?:js|css))\?v=[0-9a-z.]+', r'\1?v=' + tag, s)
    open(p, 'w', encoding='utf8').write(s)
cp = os.path.join(ROOT, 'apps-script', 'Code.gs'); cs = open(cp, encoding='utf8').read()
cs = re.sub(r"const SERVER_VERSION = '[^']*';", f"const SERVER_VERSION = '{new}';", cs)
open(cp, 'w', encoding='utf8').write(cs)
print('เวอร์ชันทดสอบ', new)
