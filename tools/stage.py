#!/usr/bin/env python3
"""
ขึ้นเวอร์ชันทดสอบ (/next) จาก branch dev — ระบบจริงไม่เปลี่ยน

  ขั้นตอนทำงาน (ดู next/STAGING.md):
    1. แก้โค้ดใน branch dev  → python3 tools/release.py "..." → commit → git push origin dev
    2. git checkout main && git pull  → python3 tools/stage.py dev  → commit "stage" → push main
       หน้าทดสอบ: https://jsungkapo.github.io/mayprotein-pos/next/  (เซิร์ฟเวอร์ทดสอบโหลดโค้ดใหม่เองใน ~5 นาที)
    3. ผู้ใช้ทดสอบผ่านแล้ว → git merge --no-ff dev (บน main) → push = ขึ้นระบบจริง

สิ่งที่ทำ: คัดลอกไฟล์จาก <ref> ไปไว้ใน next/ ยกเว้น next/config.js และ next/apps-script/Loader.gs (ตั้งค่าของเซิร์ฟเวอร์ทดสอบ)
  · sw.js ใช้ชื่อแคชแยก (mayprotein-stg-v…) ไม่ลบแคชของระบบจริง · manifest ชื่อมี (ทดสอบ)
"""
import json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
from release import FILES  # noqa: E402

KEEP_LOCAL = {'config.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'}   # ตั้งค่า + ไอคอนสีน้ำเงินของเวอร์ชันทดสอบ ไม่เขียนทับ
EXTRA = ['sw.js']


def show(ref, path):
    r = subprocess.run(['git', '-C', ROOT, 'show', f'{ref}:{path}'], capture_output=True)
    if r.returncode != 0:
        return None
    return r.stdout


def main():
    ref = sys.argv[1] if len(sys.argv) > 1 else 'dev'
    sha = subprocess.run(['git', '-C', ROOT, 'rev-parse', '--short', ref], capture_output=True, text=True).stdout.strip()
    if not sha:
        sys.exit(f'ไม่พบ {ref}')
    n = 0
    for path in FILES + EXTRA:
        if path in KEEP_LOCAL:
            continue
        data = show(ref, path)
        if data is None:
            print('ข้าม (ไม่มีใน', ref + '):', path); continue
        if path == 'sw.js':
            data = data.decode('utf8').replace('mayprotein-pos-v', 'mayprotein-stg-v').encode('utf8')
        if path.endswith('.html'):   # ไอคอนเวอร์ชันทดสอบ (น้ำเงิน) ใช้ URL ต่างจากของจริง กันเครื่องจำไอคอนเก่า
            data = re.sub(rb'(icons/[\w-]+\.png)\?v=\w+', rb'\1?v=stg2', data)
        if path == 'manifest.json':
            m = json.loads(data.decode('utf8'))
            for k in ('name', 'short_name'):
                if k in m and 'ทดสอบ' not in m[k]:
                    m[k] = m[k] + ' (ทดสอบ)'
            m['theme_color'] = '#f2b705'
            data = (json.dumps(m, ensure_ascii=False, indent=2) + '\n').encode('utf8')
        out = os.path.join(ROOT, 'next', path)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        old = open(out, 'rb').read() if os.path.exists(out) else None
        if old != data:
            open(out, 'wb').write(data); n += 1
    ver = show(ref, 'version.js') or b''
    v = ver.decode('utf8')
    v = json.loads(v[v.index('{'):v.rindex('}') + 1]).get('version', '?') if '{' in v else '?'
    open(os.path.join(ROOT, 'next', 'STAGED'), 'w').write(f'{ref} {sha} v{v}\n')
    print(f'ขึ้นเวอร์ชันทดสอบ v{v} จาก {ref} ({sha}) — เปลี่ยน {n} ไฟล์ใน next/')


if __name__ == '__main__':
    main()
