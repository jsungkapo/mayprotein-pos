/* MayProtein POS — รายงานยอดขายแบบละเอียด (หลังบ้าน → 📈 รายงาน)
 * ดึงบิลช่วงที่เลือก + ช่วงก่อนหน้าความยาวเท่ากัน (ไว้เทียบ) จาก todaySales แล้วคำนวณในเครื่อง
 * กลุ่มการขาย: LINE Shopping (บิลที่ดึงจาก LINE) · หน้าร้าน (คลังประเภท store) · ออกบูธ (event) · อื่นๆ
 * ใช้ตัวแปรของ admin.html: D, POS, esc, money, $ · ใช้ SalesReport (report.js) วาดกราฟ */
(function () {
  const GROUPS = { store: '🏪 หน้าร้าน', event: '🎪 ออกบูธ', LINE: '🟢 LINE Shopping', main: '🏭 คลังหลัก', other: '📦 อื่นๆ' };
  const R = { from: '', to: '', data: null, grp: '', sort: 'qty', showAll: false };
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
  const spanDays = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5) + 1;
  const pct = (a, b) => (!b ? (a ? null : 0) : (a - b) / b * 100);
  const delta = (a, b, money_) => {
    const p = pct(a, b);
    if (p === null) return '<small class="rd up">ใหม่</small>';
    if (Math.abs(p) < 0.05) return '<small class="rd">±0%</small>';
    return `<small class="rd ${p > 0 ? 'up' : 'down'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(p >= 100 ? 0 : 1)}%</small>`;
  };
  const whOf = id => (D.warehouses || []).find(w => w.warehouse_id === id) || null;
  function groupOf(b) {
    if (String(b.channel || '').trim()) return String(b.channel).trim();
    const w = whOf(b.warehouse_id);
    return w ? (GROUPS[w.type] ? w.type : 'other') : 'other';
  }
  const gLabel = k => GROUPS[k] || k;
  const P = id => (D.products || []).find(p => p.product_id === id) || null;
  const V = id => (D.variants || []).find(v => v.variant_id === id) || null;
  const catOf = id => { const v = V(id), p = P(v ? v.product_id : id); return p ? (p.category || 'ไม่ระบุหมวด') : 'ไม่ระบุหมวด'; };

  /** คำนวณทุกอย่างจากชุดบิล */
  function calc(bills) {
    const live = bills.filter(b => b.status !== 'cancelled');
    const o = { net: 0, bills: live.length, cancelled: bills.length - live.length, units: 0, disc: 0, ship: 0, cash: 0, transfer: 0,
      groups: {}, whs: {}, items: {}, pkgs: {}, cats: {}, staff: {}, hours: Array(24).fill(0), hoursAmt: Array(24).fill(0), days: {} };
    live.forEach(b => {
      const t = +b.total || 0, g = groupOf(b);
      o.net += t; o.disc += (+b.discount_amount || 0) + (+b.aff_discount_amount || 0) + (+b.member_discount_amount || 0) + (+b.points_discount || 0); o.ship += +b.shipping_fee || 0;
      if (b.payment_method === 'cash') o.cash += t; else o.transfer += t;
      const G = o.groups[g] || (o.groups[g] = { bills: 0, net: 0 }); G.bills++; G.net += t;
      const wk = g === 'LINE' || String(b.channel || '').trim() ? gLabel(g) : ((whOf(b.warehouse_id) || {}).name || b.warehouse_id || '-');
      const W = o.whs[wk] || (o.whs[wk] = { bills: 0, net: 0, g }); W.bills++; W.net += t;
      const S = o.staff[b.staff || '-'] || (o.staff[b.staff || '-'] = { bills: 0, net: 0 }); S.bills++; S.net += t;
      const h = +String(b.datetime).slice(11, 13) || 0; o.hours[h]++; o.hoursAmt[h] += t;
      const d = String(b.datetime).slice(0, 10); const Dd = o.days[d] || (o.days[d] = { date: d, net: 0, bills: 0, cash: 0, transfer: 0, items: {}, packages: {}, ch: {} }); Dd.net += t; Dd.bills++;
      (b.items || []).forEach(i => {
        const q = +i.qty || 0;
        if (i.package_id && !i.slot) { const k = o.pkgs[i.item_name] || (o.pkgs[i.item_name] = { qty: 0, rev: 0 }); k.qty += q; k.rev += +i.line_total || 0; return; }
        const key = i.item_id || i.item_name;
        const it = o.items[key] || (o.items[key] = { id: i.item_id, name: i.item_name, qty: 0, rev: 0, bills: new Set() });
        it.qty += q; it.rev += i.slot ? 0 : (+i.line_total || 0); it.bills.add(b.bill_id);
        o.units += q;
        const c = catOf(i.item_id), C = o.cats[c] || (o.cats[c] = { qty: 0, rev: 0 }); C.qty += q; C.rev += i.slot ? 0 : (+i.line_total || 0);
      });
    });
    o.avg = o.bills ? o.net / o.bills : 0;
    return o;
  }

  function quick(k) {
    const t = iso(new Date()), d = new Date();
    if (k === 'today') return [t, t];
    if (k === '7') return [addDays(t, -6), t];
    if (k === '30') return [addDays(t, -29), t];
    if (k === 'month') return [iso(new Date(d.getFullYear(), d.getMonth(), 1)), t];
    if (k === 'lmonth') return [iso(new Date(d.getFullYear(), d.getMonth() - 1, 1)), iso(new Date(d.getFullYear(), d.getMonth(), 0))];
    if (k === 'year') return [iso(new Date(d.getFullYear(), 0, 1)), t];
    return [t, t];
  }

  function shell() {
    const el = $('rpBody');
    if (el.dataset.ready) return;
    el.dataset.ready = '1';
    const [f, t] = quick('month');
    el.innerHTML = `
      <div class="box">
        <div class="row"><div><label>ตั้งแต่</label><input type="date" id="rpFrom" value="${f}"></div><div><label>ถึง</label><input type="date" id="rpTo" value="${t}"></div></div>
        <div class="pfil" id="rpQuick" style="margin-top:8px">${[['today', 'วันนี้'], ['7', '7 วัน'], ['30', '30 วัน'], ['month', 'เดือนนี้'], ['lmonth', 'เดือนก่อน'], ['year', 'ปีนี้']].map(([k, l]) => `<button type="button" data-q="${k}" class="${k === 'month' ? 'on' : ''}">${l}</button>`).join('')}</div>
        <button class="btn" id="rpGo" style="margin-top:6px">ดูรายงาน</button>
        <div class="hint" style="margin-top:4px">เทียบกับช่วงก่อนหน้าที่ยาวเท่ากันอัตโนมัติ · ไม่นับบิลที่ยกเลิก</div>
      </div>
      <div id="rpOut"></div>`;
    $('rpQuick').querySelectorAll('button').forEach(b => b.onclick = () => {
      const [a, z] = quick(b.dataset.q); $('rpFrom').value = a; $('rpTo').value = z;
      $('rpQuick').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); load();
    });
    $('rpGo').onclick = () => { $('rpQuick').querySelectorAll('button').forEach(x => x.classList.remove('on')); load(); };
  }

  async function load() {
    let from = $('rpFrom').value, to = $('rpTo').value || from;
    if (!from) return POS.toast('เลือกวันที่เริ่ม', true);
    if (to < from) [from, to] = [to, from];
    const n = spanDays(from, to);
    if (n > 400) return POS.toast('เลือกช่วงได้ไม่เกิน 400 วัน', true);
    const pFrom = addDays(from, -n), pTo = addDays(from, -1);
    $('rpOut').innerHTML = '<div class="loading"><span class="spin dark"></span>กำลังคำนวณ</div>';
    try {
      const r = await POS.call('todaySales', { from: pFrom, to }, { timeout: 90000 });
      R.from = from; R.to = to; R.pFrom = pFrom; R.pTo = pTo; R.data = r.bills || [];
      render();
    } catch (e) { $('rpOut').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }

  function render() {
    const inG = b => !R.grp || groupOf(b) === R.grp;
    const curAll = R.data.filter(b => String(b.datetime).slice(0, 10) >= R.from);
    const prvAll = R.data.filter(b => String(b.datetime).slice(0, 10) < R.from);
    const cur = calc(curAll.filter(inG)), prv = calc(prvAll.filter(inG));
    const curG = calc(curAll), prvG = calc(prvAll);
    const range = R.from === R.to ? PdfKit.thaiDate(R.from) : `${PdfKit.thaiDate(R.from)} – ${PdfKit.thaiDate(R.to)}`;
    const prange = R.pFrom === R.pTo ? PdfKit.thaiDate(R.pFrom) : `${PdfKit.thaiDate(R.pFrom)} – ${PdfKit.thaiDate(R.pTo)}`;
    const gkeys = Object.keys(curG.groups).concat(Object.keys(prvG.groups)).filter((k, i, a) => a.indexOf(k) === i)
      .sort((a, b) => (curG.groups[b] || { net: 0 }).net - (curG.groups[a] || { net: 0 }).net);

    // สินค้า: อันดับปัจจุบันเทียบอันดับช่วงก่อน
    const rank = (o, by) => Object.values(o.items).sort((a, b) => b[by] - a[by] || b.qty - a.qty);
    const curR = rank(cur, R.sort), prvR = rank(prv, R.sort);
    const prvPos = {}; prvR.forEach((x, i) => prvPos[x.id || x.name] = i + 1);
    const prvMap = {}; Object.values(prv.items).forEach(x => prvMap[x.id || x.name] = x);
    const shown = R.showAll ? curR : curR.slice(0, 20);
    const maxQ = Math.max(1, ...curR.map(x => x[R.sort]));
    const kpi = (label, v, a, b, sub) => `<div class="rk"><span>${label}</span><b>${v}</b>${delta(a, b)}${sub ? `<small>${sub}</small>` : ''}</div>`;
    const table = (head, rows, foot) => `<table class="rt"><tr>${head.map((h, i) => `<th class="${i ? 'n' : ''}">${h}</th>`).join('')}</tr>${rows.join('')}${foot || ''}</table>`;

    $('rpOut').innerHTML = `
      <div class="pfil" id="rpGrp" style="margin-bottom:6px">${[['', 'ทุกช่องทาง', curG.net]].concat(gkeys.map(k => [k, gLabel(k), (curG.groups[k] || { net: 0 }).net])).map(([k, l, v]) => `<button type="button" data-g="${esc(k)}" class="${k === R.grp ? 'on' : ''}">${esc(l)}<small>${money(Math.round(v))}</small></button>`).join('')}</div>
      <div class="hint">${esc(range)}${R.grp ? ' · ' + esc(gLabel(R.grp)) : ''} · เทียบ ${esc(prange)}</div>
      <div class="rkpi">
        ${kpi('ยอดขายสุทธิ', money(cur.net) + ' ฿', cur.net, prv.net, 'ช่วงก่อน ' + money(prv.net))}
        ${kpi('จำนวนบิล', cur.bills.toLocaleString(), cur.bills, prv.bills, cur.cancelled ? `ยกเลิก ${cur.cancelled}` : '')}
        ${kpi('เฉลี่ยต่อบิล', money(Math.round(cur.avg)) + ' ฿', cur.avg, prv.avg)}
        ${kpi('ชิ้นที่ขาย', cur.units.toLocaleString(), cur.units, prv.units)}
        ${kpi('ส่วนลดรวม', money(cur.disc) + ' ฿', cur.disc, prv.disc)}
        ${kpi('ค่าส่งที่เก็บ', money(cur.ship) + ' ฿', cur.ship, prv.ship)}
      </div>

      ${R.grp ? '' : `<div class="box"><b>ยอดขายตามช่องทาง</b>${table(['ช่องทาง', 'บิล', 'ยอดขาย', 'สัดส่วน', 'เทียบช่วงก่อน'],
        gkeys.map(k => { const c = curG.groups[k] || { bills: 0, net: 0 }, p = prvG.groups[k] || { net: 0 }; return `<tr><td><a onclick="RD.grp('${esc(k)}')">${esc(gLabel(k))}</a></td><td class="n">${c.bills}</td><td class="n"><b>${money(c.net)}</b></td><td class="n">${curG.net ? (c.net / curG.net * 100).toFixed(1) : 0}%<div class="rbar"><i style="width:${curG.net ? c.net / curG.net * 100 : 0}%"></i></div></td><td class="n">${delta(c.net, p.net)}</td></tr>`; }),
        `<tr class="tot"><td>รวมทุกช่องทาง</td><td class="n">${curG.bills}</td><td class="n">${money(curG.net)}</td><td class="n">100%</td><td class="n">${delta(curG.net, prvG.net)}</td></tr>`)}</div>`}

      <div class="box"><b>ยอดขายรายวัน</b><div id="rpBar" style="margin-top:8px"></div></div>

      <div class="box"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>สินค้าขายดี</b>
        <span class="pfil" style="padding:0">${[['qty', 'ตามจำนวน'], ['rev', 'ตามยอดเงิน']].map(([k, l]) => `<button type="button" onclick="RD.sort('${k}')" class="${R.sort === k ? 'on' : ''}">${l}</button>`).join('')}</span></div>
        <div class="hint">จำนวนรวมชิ้นที่อยู่ในแพ็กเกจ · ยอดเงินไม่รวมแพ็กเกจ (ดูตารางแพ็กเกจ) · อันดับเทียบช่วงก่อน</div>
        ${table(['#', 'สินค้า', 'จำนวน', 'ยอดเงิน', 'เทียบ'], shown.map((x, i) => {
          const k = x.id || x.name, pp = prvPos[k], pv = prvMap[k];
          const mv = !pp ? '<small class="rd up">ใหม่</small>' : pp === i + 1 ? '<small class="rd">–</small>' : `<small class="rd ${pp > i + 1 ? 'up' : 'down'}">${pp > i + 1 ? '▲' : '▼'}${Math.abs(pp - i - 1)}</small>`;
          return `<tr><td>${i + 1} ${mv}</td><td>${esc(x.name)}<div class="rbar"><i style="width:${x[R.sort] / maxQ * 100}%"></i></div></td><td class="n"><b>${x.qty.toLocaleString()}</b><br>${delta(x.qty, pv ? pv.qty : 0)}</td><td class="n">${money(x.rev)}</td><td class="n"><small>ก่อน ${pv ? pv.qty.toLocaleString() : 0}</small></td></tr>`;
        }))}
        ${curR.length > 20 ? `<button class="btn sm line" onclick="RD.all()" style="margin-top:6px">${R.showAll ? 'แสดง 20 อันดับ' : `ดูทั้งหมด ${curR.length} รายการ`}</button>` : ''}
        ${(() => { const gone = prvR.filter(x => !cur.items[x.id || x.name]).slice(0, 8); return gone.length ? `<div class="hint" style="margin-top:8px">ช่วงก่อนขายได้ แต่ช่วงนี้ไม่มีขาย: ${gone.map(x => esc(x.name) + ' (' + x.qty + ')').join(', ')}</div>` : ''; })()}
      </div>

      ${Object.keys(cur.pkgs).length ? `<div class="box"><b>แพ็กเกจ / เซต</b>${table(['แพ็กเกจ', 'เซต', 'ยอดเงิน'], Object.entries(cur.pkgs).sort((a, b) => b[1].qty - a[1].qty).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${v.qty}</td><td class="n">${money(v.rev)}</td></tr>`))}</div>` : ''}

      <div class="box"><b>ตามหมวดสินค้า</b>${table(['หมวด', 'ชิ้น', 'ยอดเงิน', 'เทียบ (ชิ้น)'], Object.entries(cur.cats).sort((a, b) => b[1].qty - a[1].qty).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${v.qty.toLocaleString()}</td><td class="n">${money(v.rev)}</td><td class="n">${delta(v.qty, (prv.cats[k] || { qty: 0 }).qty)}</td></tr>`))}</div>

      <div class="box"><b>ตามจุดขาย / คลัง</b>${table(['จุดขาย', 'บิล', 'ยอดขาย', 'เทียบ'], Object.entries(cur.whs).sort((a, b) => b[1].net - a[1].net).map(([k, v]) => `<tr><td>${esc(k)}<br><small style="color:#888">${esc(gLabel(v.g))}</small></td><td class="n">${v.bills}</td><td class="n"><b>${money(v.net)}</b></td><td class="n">${delta(v.net, (prv.whs[k] || { net: 0 }).net)}</td></tr>`))}</div>

      <div class="row" style="align-items:stretch;flex-wrap:wrap">
        <div class="box" style="flex:1;min-width:260px"><b>การชำระเงิน</b>${table(['วิธี', 'ยอด', '%'], [['💵 เงินสด', cur.cash], ['🏦 โอน / QR', cur.transfer]].map(([l, v]) => `<tr><td>${l}</td><td class="n">${money(v)}</td><td class="n">${cur.net ? (v / cur.net * 100).toFixed(1) : 0}%</td></tr>`))}</div>
        <div class="box" style="flex:1;min-width:260px"><b>ตามพนักงาน</b>${table(['พนักงาน', 'บิล', 'ยอด'], Object.entries(cur.staff).sort((a, b) => b[1].net - a[1].net).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${v.bills}</td><td class="n">${money(v.net)}</td></tr>`))}</div>
      </div>

      <div class="box"><b>ช่วงเวลาที่ขายดี</b><div class="hint">จำนวนบิลตามชั่วโมง</div>
        <div class="rhours">${cur.hours.map((n, h) => ({ n, h })).filter(x => x.n || (x.h >= 9 && x.h <= 20)).map(x => `<div title="${x.h}:00 · ${x.n} บิล · ${money(cur.hoursAmt[x.h])} ฿"><i style="height:${Math.max(2, x.n / Math.max(1, ...cur.hours) * 70)}px"></i><small>${x.h}</small></div>`).join('')}</div></div>

      <button class="btn line" onclick="RD.csv()">⬇️ ดาวน์โหลด CSV (สินค้าขายดี + ช่องทาง)</button>`;
    $('rpGrp').querySelectorAll('button').forEach(b => b.onclick = () => RD.grp(b.dataset.g));
    const w = $('rpBar').clientWidth || 340;
    const dayG = { days: Object.values(cur.days) };
    try { $('rpBar').replaceChildren(SalesReport.chartCanvas('bar', SalesReport.dayData(dayG, R.from, R.to), w)); } catch (e) { $('rpBar').textContent = ''; }
    R.last = { cur, curR, curG, gkeys };
  }

  function csv() {
    const L = R.last; if (!L) return;
    const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const out = [['รายงานยอดขาย', R.from, R.to, R.grp ? gLabel(R.grp) : 'ทุกช่องทาง'], [], ['ช่องทาง', 'บิล', 'ยอดขาย'],
      ...L.gkeys.map(k => [gLabel(k).replace(/^\S+\s/, ''), (L.curG.groups[k] || {}).bills || 0, (L.curG.groups[k] || {}).net || 0]), ['รวม', L.curG.bills, L.curG.net], [],
      ['อันดับ', 'รหัส', 'สินค้า', 'หมวด', 'จำนวน', 'ยอดเงิน (ไม่รวมแพ็กเกจ)'], ...L.curR.map((x, i) => [i + 1, x.id, x.name, catOf(x.id), x.qty, x.rev])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + out.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `mayprotein-report-${R.from}_${R.to}.csv`; document.body.appendChild(a); a.click(); a.remove();
  }

  window.RD = {
    open() { shell(); if (!R.data) load(); else render(); },
    grp(k) { R.grp = k; render(); },
    sort(k) { R.sort = k; render(); },
    all() { R.showAll = !R.showAll; render(); },
    csv
  };
})();
