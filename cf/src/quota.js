// แสดงการใช้โควตาฟรีของ Cloudflare วันนี้ (เริ่มใหม่ 7 โมงเช้า)
(function () {
  const show = async () => {
    if (!window.POS || !POS.token() || !POS.isMaster || !POS.isMaster()) return;
    let r; try { r = await POS.call('cfUsage', {}, { timeout: 15000 }); } catch (e) { return; }
    const u = r.usage, L = r.limits, row = [['เรียกเซิร์ฟเวอร์', 'requests'], ['อ่านข้อมูล', 'rows_read'], ['เขียนข้อมูล', 'rows_written']].map(([t, k]) => [t, u[k], L[k], u[k] / L[k] * 100]);
    const max = Math.max(...row.map(x => x[3])), f = n => Number(n).toLocaleString(), c = max >= 80 ? '#c5221f' : max >= 50 ? '#b26a00' : '#137333', p = x => x < 0.1 ? '<0.1%' : x.toFixed(1) + '%';
    let el = document.getElementById('cfQuota');
    if (!el) { el = document.createElement('details'); el.id = 'cfQuota'; el.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:40;background:#fff;border:1px solid #ddd;border-radius:12px;padding:8px 12px;font-size:13px;box-shadow:0 2px 10px #0002;max-width:300px'; document.body.appendChild(el); }
    el.innerHTML = `<summary style="cursor:pointer;color:${c};font-weight:700">☁️ โควตาฟรีวันนี้ ${p(max)}</summary><table style="margin-top:6px;border-spacing:0 3px">${row.map(x => `<tr><td>${x[0]}</td><td style="text-align:right;padding-left:12px">${f(x[1])} / ${f(x[2])}</td><td style="text-align:right;padding-left:10px"><b>${p(x[3])}</b></td></tr>`).join('')}</table><small style="color:#777">เริ่มนับใหม่ 7 โมงเช้า · ข้อมูล ${(r.db_bytes / 1e6).toFixed(1)} MB จาก 5 GB${u.last ? '<br>เมื่อวาน: เรียก ' + f(u.last.requests) + ' · อ่าน ' + f(u.last.rows_read) + ' · เขียน ' + f(u.last.rows_written) : ''}</small>`;
  };
  setTimeout(show, 2500); setInterval(() => { if (!document.hidden) show(); }, 300000);
})();
