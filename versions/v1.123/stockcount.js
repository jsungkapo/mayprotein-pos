/* MayProtein POS — ใบสรุปการนับสต็อก (A4) ใช้ PdfKit จาก requisition.js
 * rec = { count_id, datetime, note, staff, checked, matched, short_items, short_qty, over_items, over_qty, not_counted,
 *         items: [{ id, name, sku, unit, cat, cost, system, counted, diff }] } */
(function () {
  const num = n => Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
  const signed = n => (n > 0 ? '+' : '') + num(n);

  async function renderPages(rec, opt) {
    opt = opt || {};
    const K = window.PdfKit;
    await K.fonts();
    const pages = [];
    let pg, P, y;
    const L = 15, R = 195, BOTTOM = 276;
    const fill = (x1, y1, x2, y2, color) => { pg.ctx.fillStyle = color; pg.ctx.fillRect(x1 * K.MM, y1 * K.MM, (x2 - x1) * K.MM, (y2 - y1) * K.MM); };
    const date = String(rec.datetime || '');

    const newPage = () => {
      pg = K.newPage(); P = pg.P; pages.push(pg);
      P.text(opt.shop || 'MayProtein', L, 14, 10, { color: '#888' });
      P.text('ใบสรุปการนับสต็อก', 105, 22, 18, { align: 'center', bold: true });
      P.text(`เลขที่ ${rec.count_id}`, R, 14, 10.5, { align: 'right', bold: true });
      P.text(`${rec.warehouse_name ? 'คลัง ' + rec.warehouse_name + ' · ' : ''}วันที่นับ ${K.thaiDate(date.slice(0, 10))} เวลา ${date.slice(11, 16)} น. · ผู้นับ ${rec.staff || '-'}`, 105, 30, 12, { align: 'center' });
      if (rec.note) P.text('หมายเหตุ: ' + P.fit(rec.note, 170, 12), 105, 36.5, 12, { align: 'center', color: '#0b3d91' });
      P.line(L, 40, R, 40, 0.3);
      y = 48;
    };
    const ensure = h => { if (y + h > BOTTOM) newPage(); };
    const heading = t => { ensure(18); y += 2; P.text(t, L, y, 13, { bold: true }); y += 4; };

    const table = (cols, rows, o) => {
      o = o || {};
      const rh = 7;
      const xs = [L]; cols.forEach(c => xs.push(xs[xs.length - 1] + c.w));
      const head = () => {
        fill(L, y, R, y + rh, '#f1f2f5');
        cols.forEach((c, i) => P.text(c.label, c.align === 'right' ? xs[i + 1] - 2 : xs[i] + 2, y + 4.9, 10, { bold: true, align: c.align === 'right' ? 'right' : 'left' }));
        P.line(L, y, R, y, 0.3); P.line(L, y + rh, R, y + rh, 0.3);
        y += rh;
      };
      ensure(rh * 2 + 2); head();
      if (!rows.length) { P.text('— ไม่มี —', L + 2, y + 5, 10.5, { color: '#999' }); y += rh; }
      rows.forEach(r => {
        if (y + rh > BOTTOM) { newPage(); head(); }
        if (r.bg) fill(L, y, R, y + rh, r.bg);
        if (r.span) { P.text(r.span, L + 2, y + 4.9, 10, { bold: true, color: '#444' }); y += rh; P.line(L, y, R, y, 0.12); return; }  // หัวหมวด เต็มแถว
        r.cells.forEach((v, i) => {
          const c = cols[i];
          const s = c.align === 'right' ? String(v) : P.fit(String(v), c.w - 4, 10);
          P.text(s, c.align === 'right' ? xs[i + 1] - 2 : xs[i] + 2, y + 4.9, 10, { bold: !!(r.bold || (c.boldCol && v !== '')), align: c.align === 'right' ? 'right' : 'left', color: c.colorOf ? c.colorOf(r) : '#111' });
        });
        y += rh;
        P.line(L, y, R, y, 0.12);
      });
      y += 6;
    };

    newPage();

    // กล่องตัวเลขสรุป
    const value = rec.items.reduce((t, l) => t + l.diff * (l.cost || 0), 0);
    const kpis = [
      ['นับแล้ว', `${num(rec.checked)} รายการ`, '#f4f5f7', '#111'],
      ['ตรงกับระบบ', `${num(rec.matched)} รายการ`, '#e8f6ec', '#137333'],
      ['ขาด', `${num(rec.short_items)} รายการ (${num(rec.short_qty)})`, '#fdecea', '#c5221f'],
      ['เกิน', `${num(rec.over_items)} รายการ (${signed(rec.over_qty)})`, '#fff4e0', '#b06000']
    ];
    const bw = (R - L - 3 * 3) / 4;
    kpis.forEach(([k, v, bg, col], i) => {
      const x = L + i * (bw + 3);
      fill(x, y, x + bw, y + 17, bg);
      P.text(k, x + 3, y + 6, 9.5, { color: '#555' });
      P.text(v, x + 3, y + 13.5, 12, { bold: true, color: col, max: bw - 5 });
    });
    y += 22;
    const extra = [];
    if (rec.not_counted) extra.push(`ยังไม่ได้นับ ${num(rec.not_counted)} รายการ (สต็อกในระบบไม่เปลี่ยน)`);
    if (value) extra.push(`มูลค่าส่วนต่างตามราคาทุน ${value > 0 ? '+' : '-'}${num(Math.abs(value))} บาท`);
    if (extra.length) { P.text(extra.join(' · '), L, y, 10.5, { color: '#555' }); y += 7; }
    y += 2;

    const diffs = rec.items.filter(l => l.diff).sort((a, b) => a.diff - b.diff);
    heading(`รายการที่ไม่ตรง (ปรับสต็อกตามที่นับได้แล้ว) · ${diffs.length} รายการ`);
    const dcol = r => r.diff < 0 ? '#c5221f' : r.diff > 0 ? '#b06000' : '#111';
    table(
      [{ label: 'สินค้า', w: 74 }, { label: 'SKU', w: 24 }, { label: 'ในระบบ', w: 18, align: 'right' }, { label: 'นับได้', w: 18, align: 'right' },
       { label: 'ส่วนต่าง', w: 21, align: 'right', colorOf: r => dcol(r.l) }, { label: 'มูลค่าทุน', w: 25, align: 'right', colorOf: r => dcol(r.l) }],
      diffs.map(l => ({ l, cells: [l.name, l.sku || '-', num(l.system), num(l.counted), signed(l.diff), l.cost ? signed(l.diff * l.cost) : '-'] }))
    );

    // สินค้าแบบกล่อง: รวมเทียบเป็นหน่วยย่อย (กล่อง × จำนวนบรรจุ + ชิ้นที่แยกอยู่)
    const packs = opt.packs || {};
    const byId = {}; rec.items.forEach(l => { byId[l.id] = l; });
    const groups = {};
    rec.items.forEach(l => { const pk = packs[l.id]; if (pk) (groups[pk.of] = groups[pk.of] || []).push(l); });
    const eqRows = Object.keys(groups).map(cid => {
      const child = byId[cid], boxes = groups[cid];
      const sys = (child ? child.system : 0) + boxes.reduce((t, b) => t + b.system * packs[b.id].qty, 0);
      const cnt = (child ? child.counted : 0) + boxes.reduce((t, b) => t + b.counted * packs[b.id].qty, 0);
      const unit = (child && child.unit) || packs[boxes[0].id].unit || 'ชิ้น';
      const detail = boxes.map(b => `${num(b.counted)} กล่อง×${packs[b.id].qty}`).join(' + ') + ` + ${child ? num(child.counted) : '?'} ${unit}`;
      return { l: { diff: cnt - sys }, cells: [(child ? child.name : packs[boxes[0].id].name) + (child ? '' : ' (ไม่ได้นับหน่วยย่อย)'), detail, num(sys), num(cnt), cnt - sys ? signed(cnt - sys) : '✓'] };
    });
    if (eqRows.length) {
      heading('รวมเทียบเป็นหน่วยย่อย (กล่อง + ชิ้นที่แยก)');
      table([{ label: 'สินค้า', w: 62 }, { label: 'นับได้ (กล่อง + ชิ้น)', w: 54 }, { label: 'ในระบบ', w: 20, align: 'right' }, { label: 'นับได้', w: 20, align: 'right' },
        { label: 'ส่วนต่าง', w: 24, align: 'right', colorOf: r => dcol(r.l) }], eqRows);
    }

    heading(`รายการที่นับทั้งหมด · ${rec.items.length} รายการ`);
    const all = rec.items.slice().sort((a, b) => (a.cat || '').localeCompare(b.cat || '', 'th') || a.name.localeCompare(b.name, 'th'));
    const rows = [];
    let lastCat = null, no = 0;
    all.forEach(l => {
      if (l.cat !== lastCat) { rows.push({ span: l.cat, bg: '#f7f7f9' }); lastCat = l.cat; }
      rows.push({ l, cells: [String(++no), l.name, num(l.system), num(l.counted), l.diff ? signed(l.diff) : '✓', l.unit || ''] });
    });
    table(
      [{ label: 'ลำดับ', w: 14 }, { label: 'สินค้า', w: 96 }, { label: 'ในระบบ', w: 18, align: 'right' }, { label: 'นับได้', w: 18, align: 'right' },
       { label: 'ผล', w: 16, align: 'right', colorOf: r => r.l ? (r.l.diff ? dcol(r.l) : '#137333') : '#111' }, { label: 'หน่วย', w: 18 }],
      rows
    );

    // ช่องลงชื่อ
    ensure(34);
    y += 8;
    [[L + 10, 'ผู้นับ', rec.staff || ''], [R - 75, 'ผู้ตรวจสอบ', '']].forEach(([x, label, name]) => {
      P.text('ลงชื่อ ..........................................................', x, y + 8, 11);
      P.text(`( ${name || '..........................................................'} )`, x + 32, y + 16, 11, { align: 'center' });
      P.text(label, x + 32, y + 23, 11, { align: 'center', color: '#555' });
    });

    pages.forEach((p, i) => p.P.text(`MayProtein POS · ${rec.count_id} · พิมพ์ ${opt.printedAt || ''} · หน้า ${i + 1}/${pages.length}`, 105, 290, 8.5, { align: 'center', color: '#999' }));
    return pages.map(p => p.canvas);
  }

  /** ใบนับสต็อก (พิมพ์ก่อนนับ): สต็อกในระบบ ณ ตอนพิมพ์ + ช่องว่างให้เขียนจำนวนที่นับได้
   *  items: [{ name, sku, cat, unit, stock, off }] · opt: { shop, note, at: 'YYYY-MM-DD HH:mm', by } */
  async function renderSheet(items, opt) {
    opt = opt || {};
    const K = window.PdfKit;
    await K.fonts();
    const pages = [];
    let pg, P, y;
    const L = 15, R = 195, BOTTOM = 270;
    const fill = (x1, y1, x2, y2, color) => { pg.ctx.fillStyle = color; pg.ctx.fillRect(x1 * K.MM, y1 * K.MM, (x2 - x1) * K.MM, (y2 - y1) * K.MM); };
    const at = String(opt.at || '');
    const cols = [{ label: 'ลำดับ', w: 13 }, { label: 'สินค้า', w: 75 }, { label: 'SKU', w: 26 }, { label: 'ในระบบ', w: 18, align: 'right' },
      { label: 'นับได้', w: 22, align: 'center' }, { label: 'หมายเหตุ', w: 26 }];
    const xs = [L]; cols.forEach(c => xs.push(xs[xs.length - 1] + c.w));
    const rh = 8.5;
    const head = () => {
      fill(L, y, R, y + 7, '#f1f2f5');
      cols.forEach((c, i) => P.text(c.label, c.align === 'right' ? xs[i + 1] - 2 : c.align === 'center' ? (xs[i] + xs[i + 1]) / 2 : xs[i] + 2, y + 4.9, 10, { bold: true, align: c.align || 'left' }));
      P.line(L, y, R, y, 0.3); P.line(L, y + 7, R, y + 7, 0.3);
      y += 7;
    };
    const newPage = () => {
      pg = K.newPage(); P = pg.P; pages.push(pg);
      P.text(opt.shop || 'MayProtein', L, 14, 10, { color: '#888' });
      P.text('ใบนับสต็อก', 105, 22, 18, { align: 'center', bold: true });
      P.text(`${opt.warehouse ? 'คลัง ' + opt.warehouse + ' · ' : ''}สต็อกในระบบ ณ ${K.thaiDate(at.slice(0, 10))} เวลา ${at.slice(11, 16)} น.`, 105, 30, 12, { align: 'center', bold: !!opt.warehouse });
      P.text(`วันที่นับ ....................................   ผู้นับ ..................................................`, 105, 37.5, 11.5, { align: 'center' });
      if (opt.note) P.text('หมายเหตุ: ' + P.fit(opt.note, 170, 11), 105, 44, 11, { align: 'center', color: '#0b3d91' });
      y = opt.note ? 50 : 45;
      head();
    };
    newPage();
    const sorted = items.slice().sort((a, b) => (a.cat || '').localeCompare(b.cat || '', 'th') || a.name.localeCompare(b.name, 'th'));
    let lastCat = null, no = 0;
    sorted.forEach(it => {
      if (it.cat !== lastCat) {
        if (y + rh * 2 > BOTTOM) newPage();
        fill(L, y, R, y + 7, '#f7f7f9'); P.text(it.cat || 'อื่นๆ', L + 2, y + 4.9, 10, { bold: true, color: '#444' });
        y += 7; P.line(L, y, R, y, 0.12); lastCat = it.cat;
      }
      if (y + rh > BOTTOM) newPage();
      const name = it.name + (it.off ? ' (ปิดขาย)' : '');
      const cells = [String(++no), P.fit(name, cols[1].w - 4, 10.5), P.fit(it.sku || '-', cols[2].w - 4, 10), Number(it.stock || 0).toLocaleString('th-TH'), '', ''];
      cells.forEach((v, i) => {
        const c = cols[i];
        if (v !== '') P.text(v, c.align === 'right' ? xs[i + 1] - 2 : xs[i] + 2, y + 5.8, i === 3 ? 11 : 10.5, { bold: i === 3, align: c.align === 'right' ? 'right' : 'left', color: it.off ? '#888' : '#111' });
      });
      // ช่องเขียนจำนวนที่นับได้
      pg.ctx.strokeStyle = '#9aa0a6'; pg.ctx.lineWidth = 0.25 * K.MM;
      pg.ctx.strokeRect((xs[4] + 2) * K.MM, (y + 1.2) * K.MM, (cols[4].w - 4) * K.MM, (rh - 2.4) * K.MM);
      y += rh;
      P.line(L, y, R, y, 0.12);
    });
    y += 5;
    const total = items.reduce((t, it) => t + Number(it.stock || 0), 0);
    if (y + 40 > 285) newPage();
    P.text(`รวม ${items.length} รายการ · สต็อกในระบบรวม ${total.toLocaleString('th-TH')} หน่วย`, L, y, 11, { color: '#555' });
    y += 10;
    [[L + 10, 'ผู้นับ'], [R - 75, 'ผู้ตรวจสอบ']].forEach(([x, label]) => {
      P.text('ลงชื่อ ..........................................................', x, y + 8, 11);
      P.text('( .......................................................... )', x + 32, y + 16, 11, { align: 'center' });
      P.text(label, x + 32, y + 23, 11, { align: 'center', color: '#555' });
    });
    pages.forEach((p, i) => p.P.text(`MayProtein POS · ใบนับสต็อก · พิมพ์ ${opt.printedAt || ''}${opt.by ? ' โดย ' + opt.by : ''} · หน้า ${i + 1}/${pages.length}`, 105, 290, 8.5, { align: 'center', color: '#999' }));
    return pages.map(p => p.canvas);
  }

  /** ใบเบิกสินค้าระหว่างคลัง: t = { transfer_id, created_at, doc_date, from_name, to_name, status, note, created_by, received_*, cancel_*, items:[{name,sku,unit,qty_sent,qty_recv}] } */
  async function renderTransfer(t, opt) {
    opt = opt || {};
    const K = window.PdfKit;
    await K.fonts();
    const pages = [];
    let pg, P, y;
    const L = 15, R = 195, BOTTOM = 262;
    const fill = (x1, y1, x2, y2, color) => { pg.ctx.fillStyle = color; pg.ctx.fillRect(x1 * K.MM, y1 * K.MM, (x2 - x1) * K.MM, (y2 - y1) * K.MM); };
    const recv = t.status === 'received';
    const cols = [{ label: 'ลำดับ', w: 13 }, { label: 'สินค้า', w: 75 }, { label: 'SKU', w: 26 }, { label: 'จำนวนส่ง', w: 22, align: 'right' },
      { label: 'จำนวนรับ', w: 22, align: 'right' }, { label: 'หน่วย', w: 22 }];
    const xs = [L]; cols.forEach(c => xs.push(xs[xs.length - 1] + c.w));
    const rh = 8.5;
    const head = () => {
      fill(L, y, R, y + 7, '#f1f2f5');
      cols.forEach((c, i) => P.text(c.label, c.align === 'right' ? xs[i + 1] - 2 : xs[i] + 2, y + 4.9, 10, { bold: true, align: c.align || 'left' }));
      P.line(L, y, R, y, 0.3); P.line(L, y + 7, R, y + 7, 0.3);
      y += 7;
    };
    const ST = { sent: 'กำลังส่ง · รอปลายทางยืนยันรับ', received: 'รับของแล้ว', cancelled: 'ยกเลิกแล้ว' };
    const newPage = () => {
      pg = K.newPage(); P = pg.P; pages.push(pg);
      P.text(opt.shop || 'MayProtein', L, 14, 10, { color: '#888' });
      P.text(`เลขที่ ${t.transfer_id}`, R, 14, 10.5, { align: 'right', bold: true });
      P.text('ใบเบิกสินค้าระหว่างคลัง', 105, 22, 18, { align: 'center', bold: true });
      P.text(`สถานะ: ${ST[t.status] || t.status}`, 105, 29, 11, { align: 'center', color: t.status === 'cancelled' ? '#c5221f' : recv ? '#137333' : '#b06000', bold: true });
      // จาก → ถึง
      fill(L, 34, 102, 50, '#f4f6f9'); fill(108, 34, R, 50, '#f4f6f9');
      P.text('จากคลัง (ต้นทาง)', L + 3, 39.5, 9.5, { color: '#666' }); P.text(P.fit(t.from_name, 82, 14), L + 3, 46.5, 14, { bold: true });
      P.text('→', 105, 45, 14, { align: 'center', bold: true, color: '#888' });
      P.text('ไปคลัง (ปลายทาง)', 111, 39.5, 9.5, { color: '#666' }); P.text(P.fit(t.to_name, 82, 14), 111, 46.5, 14, { bold: true });
      const d = String(t.doc_date || t.created_at || '').slice(0, 10);
      P.text(`วันที่ ${K.thaiDate(d)} · สร้างโดย ${t.created_by || '-'} เวลา ${String(t.created_at || '').slice(11, 16)} น.`, L, 57, 11);
      let yy = 57;
      if (recv) { yy += 6; P.text(`รับของโดย ${t.received_by} · ${String(t.received_at).slice(0, 16)}${t.receive_note ? ' · ' + t.receive_note : ''}`, L, yy, 11, { color: '#137333' }); }
      if (t.status === 'cancelled') { yy += 6; P.text(P.fit(`ยกเลิกโดย ${t.cancelled_by} · ${String(t.cancelled_at).slice(0, 16)} · เหตุผล: ${t.cancel_reason}`, 180, 11), L, yy, 11, { color: '#c5221f' }); }
      if (t.note) { yy += 6; P.text('หมายเหตุ: ' + P.fit(t.note, 165, 11), L, yy, 11, { color: '#0b3d91' }); }
      y = yy + 6;
      head();
    };
    newPage();
    let no = 0, sent = 0, got = 0;
    t.items.forEach(i => {
      if (y + rh > BOTTOM) { newPage(); }
      const short = recv && +i.qty_recv < +i.qty_sent;
      if (short) fill(L, y, R, y + rh, '#fdecea');
      const cells = [String(++no), P.fit(i.name, cols[1].w - 4, 10.5), P.fit(i.sku || '-', cols[2].w - 4, 10), num(i.qty_sent), recv ? num(i.qty_recv) : '', i.unit || ''];
      cells.forEach((v, k) => { if (v !== '') P.text(v, cols[k].align === 'right' ? xs[k + 1] - 2 : xs[k] + 2, y + 5.8, k >= 3 && k <= 4 ? 11 : 10.5, { bold: k === 3 || k === 4, align: cols[k].align === 'right' ? 'right' : 'left', color: k === 4 && short ? '#c5221f' : '#111' }); });
      if (!recv && t.status !== 'cancelled') { pg.ctx.strokeStyle = '#9aa0a6'; pg.ctx.lineWidth = 0.25 * K.MM; pg.ctx.strokeRect((xs[4] + 2) * K.MM, (y + 1.2) * K.MM, (cols[4].w - 4) * K.MM, (rh - 2.4) * K.MM); }
      sent += +i.qty_sent || 0; got += +i.qty_recv || 0;
      y += rh; P.line(L, y, R, y, 0.12);
    });
    y += 5;
    P.text(`รวม ${t.items.length} รายการ · ส่ง ${num(sent)}${recv ? ` · รับ ${num(got)}${got < sent ? ` · ขาดระหว่างทาง ${num(sent - got)}` : ''}` : ''}`, L, y, 11, { color: recv && got < sent ? '#c5221f' : '#555', bold: recv && got < sent });
    // ลงชื่อ 3 ช่อง
    if (y + 40 > 285) newPage();
    y = Math.max(y + 12, 240);
    [[L, 'ผู้ส่ง', t.created_by], [L + 62, 'ผู้รับ', recv ? t.received_by : ''], [L + 124, 'ผู้อนุมัติ', '']].forEach(([x, label, name]) => {
      P.text('ลงชื่อ ....................................', x, y + 8, 11);
      P.text(`( ${name || '....................................'} )`, x + 28, y + 16, 11, { align: 'center' });
      P.text(label, x + 28, y + 23, 11, { align: 'center', color: '#555' });
    });
    if (t.status === 'cancelled') pages.forEach(p => { const c = p.ctx; c.save(); c.translate(105 * K.MM, 150 * K.MM); c.rotate(-0.5); c.fillStyle = 'rgba(197,34,31,.12)'; c.font = `900 ${60 * K.MM / 3}px sans-serif`; c.textAlign = 'center'; c.fillText('ยกเลิก', 0, 0); c.restore(); });
    pages.forEach((p, i) => p.P.text(`MayProtein POS · ใบเบิกระหว่างคลัง ${t.transfer_id} · พิมพ์ ${opt.printedAt || ''}${opt.by ? ' โดย ' + opt.by : ''} · หน้า ${i + 1}/${pages.length}`, 105, 290, 8.5, { align: 'center', color: '#999' }));
    return pages.map(p => p.canvas);
  }

  /** ใบรับสินค้าเข้าคลัง (ซื้อเข้า): g = { gr_id, doc_date, created_at, created_by, warehouse_name, supplier, bill_no, bill_date, items:[{name,sku,unit,qty,unit_cost,total,lot_no,exp_date}], subtotal, discount, vat, total, note, status, cancel_* } */
  async function renderPurchase(g, opt) {
    opt = opt || {};
    const K = window.PdfKit;
    await K.fonts();
    const pages = [];
    let pg, P, y;
    const L = 15, R = 195, BOTTOM = 250;
    const fill = (x1, y1, x2, y2, color) => { pg.ctx.fillStyle = color; pg.ctx.fillRect(x1 * K.MM, y1 * K.MM, (x2 - x1) * K.MM, (y2 - y1) * K.MM); };
    const m2 = n => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dmy = d => d ? d.split('-').reverse().join('/') : '-';
    const cols = [{ label: '#', w: 8 }, { label: 'สินค้า', w: 62 }, { label: 'Lot / EXP', w: 34 }, { label: 'จำนวน', w: 18, align: 'right' },
      { label: 'ราคา/หน่วย', w: 26, align: 'right' }, { label: 'รวม (บาท)', w: 32, align: 'right' }];
    const xs = [L]; cols.forEach(c => xs.push(xs[xs.length - 1] + c.w));
    const rh = 10;
    const head = () => {
      fill(L, y, R, y + 7, '#f1f2f5');
      cols.forEach((c, i) => P.text(c.label, c.align === 'right' ? xs[i + 1] - 2 : xs[i] + 2, y + 4.9, 10, { bold: true, align: c.align || 'left' }));
      P.line(L, y, R, y, 0.3); P.line(L, y + 7, R, y + 7, 0.3);
      y += 7;
    };
    const newPage = () => {
      pg = K.newPage(); P = pg.P; pages.push(pg);
      P.text(opt.shop || 'MayProtein', L, 14, 10, { color: '#888' });
      P.text(`เลขที่ ${g.gr_id}`, R, 14, 10.5, { align: 'right', bold: true });
      P.text('ใบรับสินค้าเข้าคลัง', 105, 22, 18, { align: 'center', bold: true });
      P.text('(ซื้อเข้า)', 105, 28.5, 11, { align: 'center', color: '#666' });
      // กล่องข้อมูล
      fill(L, 33, 102, 55, '#f4f6f9'); fill(108, 33, R, 55, '#f4f6f9');
      P.text('ผู้ขาย / ซัพพลายเออร์', L + 3, 38.5, 9.5, { color: '#666' });
      P.text(P.fit(g.supplier || '-', 82, 13), L + 3, 45, 13, { bold: true });
      P.text(`เลขที่บิล ${g.bill_no || '-'} · ลงวันที่ ${dmy(g.bill_date)}`, L + 3, 51.5, 10.5);
      P.text('รับเข้าคลัง', 111, 38.5, 9.5, { color: '#666' });
      P.text(P.fit(g.warehouse_name || '-', 80, 13), 111, 45, 13, { bold: true });
      P.text(`วันที่รับของ ${K.thaiDate(g.doc_date || String(g.created_at).slice(0, 10))}`, 111, 51.5, 10.5);
      let yy = 60;
      if (g.status === 'cancelled') { P.text(P.fit(`ยกเลิกแล้วโดย ${g.cancelled_by} · ${String(g.cancelled_at).slice(0, 16)} · เหตุผล: ${g.cancel_reason}`, 180, 11), L, yy, 11, { color: '#c5221f', bold: true }); yy += 6; }
      y = yy;
      head();
    };
    newPage();
    let no = 0;
    g.items.forEach(i => {
      if (y + rh > BOTTOM) newPage();
      const e = i.exp_date ? 'EXP ' + dmy(i.exp_date) : '';
      P.text(String(++no), xs[0] + 2, y + 6, 10.5);
      P.text(P.fit(i.name, cols[1].w - 4, 10.5), xs[1] + 2, y + 4.6, 10.5);
      P.text(P.fit((i.sku || '') + (i.unit ? ' · ' + i.unit : ''), cols[1].w - 4, 8.5), xs[1] + 2, y + 8.6, 8.5, { color: '#777' });
      if (i.lot_no) P.text(P.fit('Lot ' + i.lot_no, cols[2].w - 4, 9.5), xs[2] + 2, y + 4.6, 9.5);
      if (e) P.text(e, xs[2] + 2, y + (i.lot_no ? 8.6 : 6), 9.5, { color: '#555' });
      P.text(num(i.qty), xs[4] - 2, y + 6, 11, { align: 'right', bold: true });
      P.text(m2(i.unit_cost), xs[5] - 2, y + 6, 10.5, { align: 'right' });
      P.text(m2(i.total), xs[6] - 2, y + 6, 10.5, { align: 'right', bold: true });
      y += rh; P.line(L, y, R, y, 0.12);
    });
    // สรุปยอด
    if (y + 34 > BOTTOM + 20) newPage();
    y += 4;
    const qty = g.items.reduce((t, i) => t + (+i.qty || 0), 0);
    P.text(`รวม ${g.items.length} รายการ · ${num(qty)} หน่วย`, L, y + 4, 10.5, { color: '#555' });
    const rowT = (k, v, bold) => { P.text(k, R - 40, y + 4, bold ? 12 : 10.5, { align: 'right', bold, color: bold ? '#111' : '#555' }); P.text(v, R - 2, y + 4, bold ? 12 : 10.5, { align: 'right', bold }); y += bold ? 7 : 5.5; };
    rowT('รวมเป็นเงิน', m2(g.subtotal));
    if (g.discount) rowT('ส่วนลด', '-' + m2(g.discount));
    if (g.vat) rowT('ภาษีมูลค่าเพิ่ม', m2(g.vat));
    P.line(R - 70, y, R, y, 0.3); y += 1.5;
    rowT('ยอดสุทธิ (บาท)', m2(g.total), true);
    if (g.note) { y += 2; P.text('หมายเหตุ: ' + P.fit(g.note, 170, 10.5), L, y + 4, 10.5, { color: '#0b3d91' }); y += 7; }
    // ลงชื่อ
    y = Math.max(y + 10, 250);
    if (y + 26 > 285) { newPage(); y = 240; }
    [[L, 'ผู้ดำเนินการ', g.created_by], [L + 62, 'ผู้รับดำเนินการ', ''], [L + 124, 'พยาน', '']].forEach(([x, label, name]) => {
      P.text('ลงชื่อ ....................................', x, y + 8, 11);
      P.text(`( ${name || '....................................'} )`, x + 28, y + 16, 11, { align: 'center' });
      P.text(label, x + 28, y + 23, 11, { align: 'center', color: '#555' });
    });
    if (g.status === 'cancelled') pages.forEach(p => { const c = p.ctx; c.save(); c.translate(105 * K.MM, 150 * K.MM); c.rotate(-0.5); c.fillStyle = 'rgba(197,34,31,.12)'; c.font = `900 ${60 * K.MM / 3}px sans-serif`; c.textAlign = 'center'; c.fillText('ยกเลิก', 0, 0); c.restore(); });
    pages.forEach((p, i) => p.P.text(`MayProtein POS · ใบรับสินค้า ${g.gr_id} · พิมพ์ ${opt.printedAt || ''}${opt.by ? ' โดย ' + opt.by : ''} · หน้า ${i + 1}/${pages.length}`, 105, 290, 8.5, { align: 'center', color: '#999' }));
    return pages.map(p => p.canvas);
  }

  /** ใบนำสินค้าออก: g = { issue_id, doc_date, warehouse_name, purpose, campaign, requester, approver, created_by, items:[{name,sku,unit,qty,unit_cost,total_cost,lot_no,note}], total_cost, note, status } */
  async function renderIssue(g, opt) {
    opt = opt || {};
    const K = window.PdfKit;
    await K.fonts();
    const pages = [];
    let pg, P, y;
    const L = 15, R = 195, BOTTOM = 250;
    const fill = (x1, y1, x2, y2, color) => { pg.ctx.fillStyle = color; pg.ctx.fillRect(x1 * K.MM, y1 * K.MM, (x2 - x1) * K.MM, (y2 - y1) * K.MM); };
    const m2 = n => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const cols = [{ label: '#', w: 8 }, { label: 'สินค้า', w: 70 }, { label: 'Lot', w: 26 }, { label: 'จำนวน', w: 18, align: 'right' },
      { label: 'ทุน/หน่วย', w: 26, align: 'right' }, { label: 'มูลค่าทุน', w: 32, align: 'right' }];
    const xs = [L]; cols.forEach(c => xs.push(xs[xs.length - 1] + c.w));
    const rh = 10;
    const head = () => {
      fill(L, y, R, y + 7, '#f1f2f5');
      cols.forEach((c, i) => P.text(c.label, c.align === 'right' ? xs[i + 1] - 2 : xs[i] + 2, y + 4.9, 10, { bold: true, align: c.align || 'left' }));
      P.line(L, y, R, y, 0.3); P.line(L, y + 7, R, y + 7, 0.3);
      y += 7;
    };
    const newPage = () => {
      pg = K.newPage(); P = pg.P; pages.push(pg);
      P.text(opt.shop || 'MayProtein', L, 14, 10, { color: '#888' });
      P.text(`เลขที่ ${g.issue_id}`, R, 14, 10.5, { align: 'right', bold: true });
      P.text('ใบนำสินค้าออก', 105, 22, 18, { align: 'center', bold: true });
      P.text('(นำออกจากสต็อก — ไม่ได้ขาย)', 105, 28.5, 11, { align: 'center', color: '#666' });
      fill(L, 33, 102, 55, '#f4f6f9'); fill(108, 33, R, 55, '#f4f6f9');
      P.text('วัตถุประสงค์', L + 3, 38.5, 9.5, { color: '#666' });
      P.text(P.fit(g.purpose || '-', 82, 13), L + 3, 45, 13, { bold: true });
      P.text(P.fit(g.campaign ? 'งาน / แคมเปญ: ' + g.campaign : '', 82, 10.5), L + 3, 51.5, 10.5);
      P.text('เบิกจากคลัง', 111, 38.5, 9.5, { color: '#666' });
      P.text(P.fit(g.warehouse_name || '-', 80, 13), 111, 45, 13, { bold: true });
      P.text(`วันที่เบิก ${K.thaiDate(g.doc_date || String(g.created_at).slice(0, 10))}`, 111, 51.5, 10.5);
      let yy = 60;
      if (g.status === 'cancelled') { P.text(P.fit(`ยกเลิกแล้วโดย ${g.cancelled_by} · ${String(g.cancelled_at).slice(0, 16)} · เหตุผล: ${g.cancel_reason}`, 180, 11), L, yy, 11, { color: '#c5221f', bold: true }); yy += 6; }
      y = yy;
      head();
    };
    newPage();
    let no = 0;
    g.items.forEach(i => {
      if (y + rh > BOTTOM) newPage();
      P.text(String(++no), xs[0] + 2, y + 6, 10.5);
      P.text(P.fit(i.name, cols[1].w - 4, 10.5), xs[1] + 2, y + 4.6, 10.5);
      P.text(P.fit([i.sku, i.unit, i.note].filter(Boolean).join(' · '), cols[1].w - 4, 8.5), xs[1] + 2, y + 8.6, 8.5, { color: '#777' });
      if (i.lot_no) P.text(P.fit(i.lot_no, cols[2].w - 4, 9.5), xs[2] + 2, y + 6, 9.5);
      P.text(num(i.qty), xs[4] - 2, y + 6, 11, { align: 'right', bold: true });
      P.text(m2(i.unit_cost), xs[5] - 2, y + 6, 10.5, { align: 'right' });
      P.text(m2(i.total_cost), xs[6] - 2, y + 6, 10.5, { align: 'right', bold: true });
      y += rh; P.line(L, y, R, y, 0.12);
    });
    if (y + 20 > BOTTOM + 20) newPage();
    y += 4;
    const qty = g.items.reduce((t, i) => t + (+i.qty || 0), 0);
    P.text(`รวม ${g.items.length} รายการ · ${num(qty)} หน่วย`, L, y + 4, 10.5, { color: '#555' });
    P.text('มูลค่ารวมตามต้นทุน (บาท)', R - 40, y + 4, 12, { align: 'right', bold: true });
    P.text(m2(g.total_cost), R - 2, y + 4, 12, { align: 'right', bold: true });
    y += 8;
    if (g.note) { y += 2; P.text('หมายเหตุ: ' + P.fit(g.note, 170, 10.5), L, y + 4, 10.5, { color: '#0b3d91' }); y += 7; }
    y = Math.max(y + 10, 250);
    if (y + 26 > 285) { newPage(); y = 240; }
    [[L, 'ผู้เบิก', g.requester], [L + 62, 'ผู้อนุมัติ', g.approver], [L + 124, 'ผู้จ่ายของ', g.created_by]].forEach(([x, label, name]) => {
      P.text('ลงชื่อ ....................................', x, y + 8, 11);
      P.text(`( ${name || '....................................'} )`, x + 28, y + 16, 11, { align: 'center' });
      P.text(label, x + 28, y + 23, 11, { align: 'center', color: '#555' });
    });
    if (g.status === 'cancelled') pages.forEach(p => { const c = p.ctx; c.save(); c.translate(105 * K.MM, 150 * K.MM); c.rotate(-0.5); c.fillStyle = 'rgba(197,34,31,.12)'; c.font = `900 ${60 * K.MM / 3}px sans-serif`; c.textAlign = 'center'; c.fillText('ยกเลิก', 0, 0); c.restore(); });
    pages.forEach((p, i) => p.P.text(`MayProtein POS · ใบนำสินค้าออก ${g.issue_id} · พิมพ์ ${opt.printedAt || ''}${opt.by ? ' โดย ' + opt.by : ''} · หน้า ${i + 1}/${pages.length}`, 105, 290, 8.5, { align: 'center', color: '#999' }));
    return pages.map(p => p.canvas);
  }

  /**
   * ใบสรุปสต็อก ณ วันที่: d = stockSummary (date, warehouses, rows, lots)
   * opt: { qty: แสดงจำนวน, lot: แสดง lot/EXP, value: แสดงมูลค่าทุน, hideZero, shop, by, printedAt }
   */
  async function renderStockSummary(d, opt) {
    opt = opt || {};
    const K = window.PdfKit;
    await K.fonts();
    const pages = [];
    let pg, P, y;
    const fill = (x1, y1, x2, y2, color) => { pg.ctx.fillStyle = color; pg.ctx.fillRect(x1 * K.MM, y1 * K.MM, (x2 - x1) * K.MM, (y2 - y1) * K.MM); };
    const m2 = n => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    const dmy = v => v ? v.split('-').reverse().join('/') : '';
    const today = d.today || '';
    const expColor = e => { if (!e) return '#555'; const days = (new Date(e) - new Date(today)) / 864e5; return days < 0 ? '#c5221f' : days < 183 ? '#c5221f' : days < 365 ? '#d97706' : '#137333'; };
    const whs = d.warehouses;
    const multi = whs.length > 1;
    const rows = d.rows.filter(r => !opt.hideZero || Math.abs(r.total) > 0.0001 || (opt.lot && (d.lots[r.id] || []).length && !opt.qty));
    // คอลัมน์ — คลังเยอะจนแนวตั้งไม่พอ → แนวนอน (A4 297×210) และหดคอลัมน์คลังให้พอดี
    const nW = multi && opt.qty ? whs.length : 0, NAME_MIN = 52;
    const cols = [{ k: 'no', label: '#', w: 7 }, { k: 'name', label: 'สินค้า', w: 0 }];
    if (opt.lot) cols.push({ k: 'lot', label: 'Lot / วันหมดอายุ', w: 38 });
    if (opt.qty) {
      if (multi) whs.forEach(w => cols.push({ k: 'w:' + w.warehouse_id, label: w.name, w: 17, align: 'right', wh: true }));
      cols.push({ k: 'total', label: multi ? 'รวม' : 'คงเหลือ', w: multi ? 17 : 22, align: 'right' });
    }
    if (opt.value) cols.push({ k: 'value', label: 'มูลค่าทุน', w: 24, align: 'right' });
    if (opt.count) cols.push({ k: 'count', label: 'นับได้', w: 22, align: 'right' });
    const need = cols.reduce((t, c) => t + c.w, 0) + NAME_MIN;
    const land = need > 186;
    const PW = land ? 297 : 210, PH = land ? 210 : 297, CX = PW / 2, L = 12, R = PW - 12, BOTTOM = PH - 15;
    if (need > R - L && nW) {   // แนวนอนยังไม่พอ → หดคอลัมน์คลัง (ขั้นต่ำ 11 มม.) แล้วค่อยหด lot
      const lotC = cols.find(c => c.k === 'lot'); if (lotC) lotC.w = 32;
      const other = cols.reduce((t, c) => t + (c.wh ? 0 : c.w), 0) + NAME_MIN;
      const ww = Math.max(11, Math.min(17, (R - L - other) / nW));
      cols.forEach(c => { if (c.wh) c.w = ww; });
    }
    const fixed = cols.reduce((t, c) => t + c.w, 0);
    cols[1].w = Math.max(40, R - L - fixed);
    // ชื่อคลังยาว → หัวคอลัมน์ 2 บรรทัด
    const split2 = (s, w, size) => {
      if (P.fit(s, w, size) === s) return [s];
      const sp = s.split(' '); let best = null;
      for (let k = 1; k < sp.length; k++) { const a = sp.slice(0, k).join(' '), b = sp.slice(k).join(' '); if (P.fit(a, w, size) === a) best = [a, P.fit(b, w, size)]; }
      if (best) return best;
      const a = P.fit(s, w, size).replace(/…$/, ''); return [a, P.fit(s.slice(a.length), w, size)];
    };
    const HH = nW ? 11 : 8;
    const xs = [L]; cols.forEach(c => xs.push(xs[xs.length - 1] + c.w));
    const head = () => {
      fill(L, y, R, y + HH, '#f1f2f5');
      cols.forEach((c, i) => {
        const x = c.align === 'right' ? xs[i + 1] - 1.5 : xs[i] + 1.5, sz = c.wh ? 7.5 : 8.5;
        const ln = c.wh ? split2(c.label, c.w - 2, sz) : [P.fit(c.label, c.w - 2, sz)];
        ln.forEach((t, k) => P.text(t, x, y + (ln.length > 1 ? 4.4 + k * 3.6 : HH / 2 + 1.3), sz, { bold: true, align: c.align || 'left' }));
      });
      P.line(L, y, R, y, 0.3); P.line(L, y + HH, R, y + HH, 0.3);
      y += HH;
    };
    const newPage = () => {
      pg = K.newPage(PW, PH); P = pg.P; pages.push(pg);
      P.text(opt.shop || 'MayProtein', L, 13, 10, { color: '#888' });
      P.text(opt.count ? 'ใบนับสต็อก' : 'สรุปสต็อกคงเหลือ', CX, 21, 17, { align: 'center', bold: true });
      P.text(`ณ วันที่ ${K.thaiDate(d.date)}${d.date === today ? (opt.printedAt ? ' · ' + String(opt.printedAt).split(' ').slice(-1)[0] : ' (ปัจจุบัน)') : ' · สิ้นวัน'}`, CX, 27.5, 11, { align: 'center' });
      if (multi) { P.text(P.fit(whs.length > 4 ? `สรุปรวม ${whs.length} คลัง` : 'สรุปรวมทุกคลัง (' + whs.map(w => w.name).join(', ') + ')', R - L, 11), CX, 34, 11, { align: 'center', bold: true, color: '#1a4f8a' }); y = 39; }
      else { fill(L, 30.5, R, 39, '#e8f0fb'); P.text(P.fit('คลัง: ' + ((whs[0] || {}).name || '-') + (opt.whPart ? '   (' + opt.whPart + ')' : ''), R - L - 6, 13), CX, 36.6, 13, { align: 'center', bold: true, color: '#1a4f8a' }); y = 42; }
      head();
    };
    P = K.newPage(10, 10).P;   // painter ชั่วคราวไว้วัดความกว้างหัวคอลัมน์
    newPage();
    let no = 0, cat = null, sumQty = 0, sumVal = 0;
    rows.forEach(r => {
      const lots = opt.lot ? (d.lots[r.id] || []) : [];
      const rh = Math.max(9, lots.length > 1 ? 4.5 + lots.length * 3.8 : 9);
      if (r.cat !== cat) {
        if (y + 7 + rh > BOTTOM) newPage();
        cat = r.cat; P.text(cat || 'ไม่มีหมวดหมู่', L + 1, y + 5, 9.5, { bold: true, color: '#0b3d91' }); y += 7;
      }
      if (y + rh > BOTTOM) newPage();
      const neg = r.total < 0, zero = Math.abs(r.total) < 0.0001;
      cols.forEach((c, i) => {
        const x = c.align === 'right' ? xs[i + 1] - 1.5 : xs[i] + 1.5;
        if (c.k === 'no') P.text(String(++no), x, y + 5.6, 9);
        else if (c.k === 'name') { P.text(P.fit(r.name, c.w - 3, 9.5), x, y + 4.4, 9.5, { color: zero && opt.qty ? '#999' : '#111' }); P.text(P.fit([r.sku, r.unit].filter(Boolean).join(' · ') + (r.active ? '' : ' · ปิดขาย'), c.w - 3, 7.5), x, y + 7.8, 7.5, { color: '#888' }); }
        else if (c.k === 'lot') { if (!lots.length) P.text('-', x, y + 5.6, 8.5, { color: '#aaa' }); lots.slice(0, 4).forEach((l, j) => P.text(P.fit((l.lot_no ? 'Lot ' + l.lot_no + ' · ' : '') + (l.exp_date ? 'EXP ' + dmy(l.exp_date) : 'ไม่ระบุ EXP'), c.w - 2, 8), x, y + 4.4 + j * 3.8, 8, { color: expColor(l.exp_date) })); }
        else if (c.k.startsWith('w:')) { const n = r.qty[c.k.slice(2)] || 0; P.text(n ? m2(n) : '-', x, y + 5.6, 9.5, { align: 'right', color: n < 0 ? '#c5221f' : n ? '#111' : '#aaa' }); }
        else if (c.k === 'total') P.text(m2(r.total), x, y + 5.6, 10, { align: 'right', bold: true, color: neg ? '#c5221f' : zero ? '#aaa' : '#111' });
        else if (c.k === 'value') P.text(m2(r.total * (r.cost || 0)), x, y + 5.6, 9, { align: 'right', color: '#333' });
        else if (c.k === 'count') { pg.ctx.strokeStyle = '#999'; pg.ctx.lineWidth = 0.25 * K.MM; pg.ctx.strokeRect((xs[i] + 2) * K.MM, (y + 1.2) * K.MM, (c.w - 4) * K.MM, (rh - 2.4) * K.MM); }
      });
      cols.forEach(c => { if (c.wh) c.sum = (c.sum || 0) + (r.qty[c.k.slice(2)] || 0); });
      sumQty += r.total; sumVal += r.total * (r.cost || 0);
      y += rh; P.line(L, y, R, y, 0.1);
    });
    if (y + 12 > BOTTOM) newPage();
    y += 3;
    P.text(`รวม ${rows.length} รายการ`, L + 1, y + 5, 10, { bold: true });
    cols.forEach((c, i) => { if (c.wh) P.text(m2(c.sum || 0), xs[i + 1] - 1.5, y + 5, 9.5, { align: 'right', bold: true, color: '#333' }); });
    if (opt.qty) P.text((nW ? '' : 'รวม ') + m2(sumQty) + (nW ? '' : ' ชิ้น'), xs[cols.findIndex(c => c.k === 'total') + 1] - 1.5, y + 5, 10, { align: 'right', bold: true });
    if (opt.value) P.text(m2(sumVal) + ' ฿', R - 1.5, y + 5, 10, { align: 'right', bold: true });
    y += 9;
    if (d.transit && d.transit.length) {
      P.text(`ระหว่างส่ง (ส่งแล้ว ปลายทางยังไม่รับ — ไม่รวมในยอดด้านบน) รวม ${m2(d.transit.reduce((a, t) => a + t.qty, 0))} ชิ้น`, L + 1, y + 4, 9.5, { bold: true, color: '#b06000' }); y += 6;
      d.transit.forEach(t => { if (y + 5 > BOTTOM) { newPage(); } P.text(P.fit(`${t.transfer_id} · ${t.from} → ${t.to} · ${t.items}`, R - L - 4, 8.5), L + 3, y + 4, 8.5, { color: '#555' }); y += 5; });
      y += 3;
    }
    if (opt.count) { if (y + 30 > BOTTOM) newPage(); y += 4; [[L, 'ผู้นับ'], [L + (R - L) / 3, 'ผู้ตรวจสอบ'], [L + (R - L) * 2 / 3, 'วันที่นับ']].forEach(([x, l]) => { P.text('................................................', x, y + 12, 10); P.text(l, x + 28, y + 18, 10, { align: 'center', color: '#555' }); }); y += 24; }
    if (opt.lot) P.text('สี EXP: แดง = หมดอายุแล้ว / เหลือไม่ถึง 6 เดือน · ส้ม = ไม่ถึง 1 ปี · เขียว = เกิน 1 ปี · lot ที่แสดงเป็น lot ที่ใช้งานอยู่ตอนพิมพ์', L + 1, y + 3, 7.5, { color: '#777' });
    pages.forEach((p, i) => p.P.text(`MayProtein POS · สรุปสต็อก ณ ${dmy(d.date)} · พิมพ์ ${opt.printedAt || ''}${opt.by ? ' โดย ' + opt.by : ''} · หน้า ${i + 1}/${pages.length}`, CX, PH - 6, 8, { align: 'center', color: '#999' }));
    return pages.map(p => p.canvas);
  }

  /** แยกหน้าทีละคลัง (หัวเอกสารบอกชื่อคลัง) + หน้าสรุปรวมทุกคลังท้ายเล่ม (opt.sumPage) */
  async function renderStockByWh(d, opt) {
    const whs = d.warehouses || [], out = [];
    for (let i = 0; i < whs.length; i++) {
      const w = whs[i], id = w.warehouse_id;
      const sub = Object.assign({}, d, { warehouses: [w],
        rows: d.rows.map(r => { const q = (r.qty || {})[id] || 0; return Object.assign({}, r, { qty: { [id]: q }, total: q }); }),
        transit: (d.transit || []).filter(t => t.from === w.name || t.to === w.name) });
      out.push(...await renderStockSummary(sub, Object.assign({}, opt, { whPart: whs.length > 1 ? `คลังที่ ${i + 1}/${whs.length}` : '' })));
    }
    if (opt.sumPage && whs.length > 1) out.push(...await renderStockSummary(d, Object.assign({}, opt, { count: false })));
    return out;
  }


  /** ใบปรับยอดสต็อก (ADJ) · a = cleanAdjust_ { adj_id, created_at, warehouse_name, reason, note, created_by, status, items: [{ name, sku, unit, cost, before, after, delta, lot, closed }] } */
  async function renderAdjust(a, opt) {
    opt = opt || {};
    const K = window.PdfKit;
    await K.fonts();
    const pages = [];
    let pg, P, y;
    const L = 15, R = 195, BOTTOM = 262;
    const fill = (x1, y1, x2, y2, color) => { pg.ctx.fillStyle = color; pg.ctx.fillRect(x1 * K.MM, y1 * K.MM, (x2 - x1) * K.MM, (y2 - y1) * K.MM); };
    const dt = String(a.created_at || '');
    const ed = d => d ? d.split('-').reverse().join('/') : '';
    const lotTxt = l => l ? [(l.lot_no || '(ไม่มีเลข)'), l.exp_date ? 'EXP ' + ed(l.exp_date) : ''].filter(Boolean).join(' ') : '—';
    const cols = [{ label: '#', w: 9 }, { label: 'สินค้า', w: 64 }, { label: 'เดิม', w: 17, align: 'right' }, { label: 'ใหม่', w: 17, align: 'right' },
      { label: 'ส่วนต่าง', w: 19, align: 'right' }, { label: 'Lot / วันหมดอายุ', w: 54 }];
    const xs = [L]; cols.forEach(c => xs.push(xs[xs.length - 1] + c.w));
    const head = () => {
      fill(L, y, R, y + 7, '#f1f2f5');
      cols.forEach((c, i) => P.text(c.label, c.align === 'right' ? xs[i + 1] - 2 : xs[i] + 2, y + 4.9, 10, { bold: true, align: c.align || 'left' }));
      P.line(L, y, R, y, 0.3); P.line(L, y + 7, R, y + 7, 0.3);
      y += 7;
    };
    const newPage = () => {
      pg = K.newPage(); P = pg.P; pages.push(pg);
      P.text(opt.shop || 'MayProtein', L, 14, 10, { color: '#888' });
      P.text(`เลขที่ ${a.adj_id}`, R, 14, 10.5, { align: 'right', bold: true });
      P.text('ใบปรับยอดสต็อก', 105, 22, 18, { align: 'center', bold: true });
      P.text(`คลัง ${a.warehouse_name || '-'} · ${K.thaiDate(dt.slice(0, 10))} เวลา ${dt.slice(11, 16)} น. · ผู้ปรับ ${a.created_by || '-'}`, 105, 29.5, 11.5, { align: 'center' });
      P.text(P.fit('เหตุผล: ' + (a.reason || '-') + (a.note ? ' · ' + a.note : ''), 175, 11.5), 105, 36, 11.5, { align: 'center', color: '#0b3d91' });
      let yy = 42;
      if (a.status === 'cancelled') { P.text(P.fit(`ยกเลิกแล้วโดย ${a.cancelled_by} · ${String(a.cancelled_at).slice(0, 16)} · เหตุผล: ${a.cancel_reason} (คืนจำนวนและ lot เดิมแล้ว)`, 180, 11), 105, yy, 11, { align: 'center', color: '#c5221f', bold: true }); yy += 6; }
      P.line(L, yy, R, yy, 0.3);
      y = yy + 5;
      head();
    };
    newPage();
    const items = a.items.slice().sort((x, z) => (x.cat || '').localeCompare(z.cat || '', 'th') || x.name.localeCompare(z.name, 'th'));
    let no = 0;
    items.forEach(i => {
      const lotLines = [];
      if (i.lot) lotLines.push((i.lot.action === 'new' ? 'ใหม่: ' : '') + (i.lot.before ? lotTxt(i.lot.before) + ' → ' : '') + lotTxt(i.lot.after));
      (i.closed || []).forEach(c => lotLines.push('ใช้หมด: ' + lotTxt(c)));
      const rh = Math.max(10, 4 + lotLines.length * 4.6);
      if (y + rh > BOTTOM) newPage();
      P.text(String(++no), xs[0] + 2, y + 6, 10);
      P.text(P.fit(i.name, cols[1].w - 4, 10.5), xs[1] + 2, y + 4.6, 10.5);
      P.text(P.fit([i.sku, i.unit].filter(Boolean).join(' · '), cols[1].w - 4, 8.5), xs[1] + 2, y + 8.6, 8.5, { color: '#777' });
      if (i.delta) {
        const col = i.delta < 0 ? '#c5221f' : '#137333';
        P.text(num(i.before), xs[3] - 2, y + 6, 10.5, { align: 'right' });
        P.text(num(i.after), xs[4] - 2, y + 6, 11, { align: 'right', bold: true });
        P.text(signed(i.delta), xs[5] - 2, y + 6, 10.5, { align: 'right', bold: true, color: col });
      } else P.text('ไม่เปลี่ยน (' + num(i.before) + ')', xs[5] - 2, y + 6, 9, { align: 'right', color: '#888' });
      lotLines.forEach((t, k) => P.text(P.fit(t, cols[5].w - 4, 9), xs[5] + 2, y + 5 + k * 4.6, 9, { color: /^ใช้หมด/.test(t) ? '#888' : '#111' }));
      y += rh; P.line(L, y, R, y, 0.12);
    });
    y += 5;
    if (y + 12 > BOTTOM + 20) newPage();
    const moved = a.items.filter(i => i.delta);
    const plus = moved.reduce((t, i) => t + Math.max(i.delta, 0), 0), minus = moved.reduce((t, i) => t + Math.min(i.delta, 0), 0);
    const val = moved.reduce((t, i) => t + i.delta * (i.cost || 0), 0);
    P.text(`รวม ${a.items.length} รายการ · ปรับจำนวน ${moved.length} (เพิ่ม ${signed(plus)} · ลด ${num(minus)}) · แก้ lot ${a.items.filter(i => i.lot || (i.closed || []).length).length}`, L, y + 3, 10.5, { color: '#555' });
    P.text(`มูลค่าส่วนต่างตามทุน ${val >= 0 ? '+' : '-'}${Number(Math.abs(val)).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท`, R, y + 10, 11, { align: 'right', bold: true });
    y = Math.max(y + 18, 250);
    if (y + 26 > 285) { newPage(); y = 240; }
    [[L, 'ผู้ปรับยอด', a.created_by], [L + 62, 'ผู้ตรวจนับ', ''], [L + 124, 'ผู้อนุมัติ', '']].forEach(([x, label, name]) => {
      P.text('ลงชื่อ .......................................', x, y + 8, 10.5);
      P.text(`( ${name || '.......................................'} )`, x + 28, y + 15, 10.5, { align: 'center' });
      P.text(label, x + 28, y + 21, 10.5, { align: 'center', color: '#555' });
    });
    pages.forEach((p, i) => p.P.text(`MayProtein POS · ${a.adj_id} · พิมพ์ ${opt.printedAt || ''} · หน้า ${i + 1}/${pages.length}`, 105, 290, 8.5, { align: 'center', color: '#999' }));
    return pages.map(p => p.canvas);
  }

  window.StockCountDoc = {
    renderStockByWh,
    renderStockSummary,
    renderAdjust,
    adjustName: a => `ใบปรับยอด-${a.adj_id}-${String(a.warehouse_name || '').slice(0, 20)}.pdf`.replace(/[\\/:*?"<>|]/g, ''),
    renderIssue,
    issueName: g => `ใบนำสินค้าออก-${g.issue_id}-${String(g.purpose || '').replace(/ \/ /g, '-')}.pdf`.replace(/[\\/:*?"<>|]/g, ''),
    renderPurchase,
    purchaseName: g => `ใบรับสินค้า-${g.gr_id}-${String(g.supplier || '').slice(0, 24)}.pdf`.replace(/[\\/:*?"<>|]/g, ''),
    renderTransfer,
    transferName: t => `ใบเบิกระหว่างคลัง-${t.transfer_id}-${String(t.from_name || '').slice(0, 20)}-${String(t.to_name || '').slice(0, 20)}.pdf`.replace(/[\\/:*?"<>|]/g, ''),
    renderSheet,
    sheetName: at => `ใบนับสต็อก-${String(at || '').slice(0, 10)}.pdf`,
    renderPages,
    async pdf(rec, opt) { return window.PdfKit.buildPdf(await renderPages(rec, opt)); },
    fileName: rec => `นับสต็อก-${rec.count_id}-${String(rec.datetime || '').slice(0, 10)}.pdf`
  };
})();
