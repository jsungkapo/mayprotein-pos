/* MayProtein POS — วาดใบเสร็จ (กว้างแบบกระดาษ 80 มม.) เป็นรูป เพื่อแชร์/บันทึก/พิมพ์
 * Receipt.render(bill, settings) → canvas · Receipt.blob(canvas) → PNG
 * ข้อมูลร้านมาจากหน้า ตั้งค่า → ใบเสร็จ (receipt_*) */
(function () {
  const S = 2;                 // ความคมชัด (2 เท่า)
  const W = 400;               // ความกว้าง (หน่วย css px) ≈ กระดาษ 80 มม.
  const PAD = 22;
  const FONT = '"Sarabun","Thonburi","Leelawadee UI","Tahoma","Loma",sans-serif';
  const MLABEL = { cash: 'เงินสด', transfer: 'โอนเงิน', promptpay: 'โอนเงิน (QR)', card: 'บัตรเครดิต/เดบิต' };
  const money = n => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function thaiStamp(s) {
    const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    return m ? `${+m[3]}/${+m[2]}/${+m[1] + 543} ${m[4]}:${m[5]} น.` : String(s || '');
  }

  /** แบ่งคำภาษาไทยด้วย Intl.Segmenter (ถ้ามี) เพื่อตัดบรรทัดไม่ให้ขาดกลางคำ */
  function tokens(s) {
    if (window.Intl && Intl.Segmenter) return Array.from(new Intl.Segmenter('th', { granularity: 'word' }).segment(s), x => x.segment);
    return s.split(/(\s+)/);
  }
  function wrap(ctx, text, maxW) {
    const out = [];
    String(text || '').split(/\n/).forEach(para => {
      let line = '';
      tokens(para).forEach(t => {
        if (ctx.measureText(line + t).width <= maxW) { line += t; return; }
        if (line.trim()) out.push(line.trim());
        line = '';
        // คำยาวกว่าบรรทัด → ตัดทีละตัวอักษร
        for (const ch of t) { if (ctx.measureText(line + ch).width > maxW && line) { out.push(line); line = ''; } line += ch; }
      });
      out.push(line.trim());
    });
    return out;
  }

  function loadImg(src) {
    return new Promise(res => {
      if (!src) return res(null);
      const im = new Image();
      im.onload = () => res(im); im.onerror = () => res(null);
      im.src = src;
    });
  }
  async function imgData(url) {
    if (!url) return '';
    if (url.startsWith('data:')) return url;
    try { return await POS.imageData(url); } catch (e) { return ''; }
  }

  /** รายการที่จะวาด (คำนวณความสูงก่อน แล้ววาดจริง) */
  function layout(ctx, b, st, imgs) {
    const ops = [];
    let y = PAD;
    const inner = W - PAD * 2;
    const font = (size, bold) => `${bold ? 700 : 400} ${size}px ${FONT}`;
    const text = (s, size, opt) => {
      opt = opt || {};
      ctx.font = font(size, opt.bold);
      const lines = opt.nowrap ? [String(s)] : wrap(ctx, s, opt.w || inner);
      lines.forEach(l => { y += size * 1.35; ops.push({ t: 'text', s: l, x: opt.align === 'center' ? W / 2 : opt.align === 'right' ? W - PAD : (opt.x || PAD), y, size, bold: opt.bold, align: opt.align || 'left', color: opt.color }); });
    };
    const pair = (l, r, size, opt) => {
      opt = opt || {};
      ctx.font = font(size, opt.bold);
      const rw = ctx.measureText(r).width;
      const lines = wrap(ctx, l, inner - rw - 12 - (opt.indent || 0));
      lines.forEach((ln, i) => {
        y += size * 1.35;
        ops.push({ t: 'text', s: ln, x: PAD + (opt.indent || 0), y, size, bold: opt.bold, color: opt.color });
        if (i === 0 && r) ops.push({ t: 'text', s: r, x: W - PAD, y, size, bold: opt.bold, align: 'right', color: opt.color });
      });
    };
    const gap = h => { y += h; };
    const dash = () => { y += 10; ops.push({ t: 'dash', y }); y += 4; };

    // หัวใบเสร็จ
    if (imgs.logo) {
      const h = 64, w = Math.min(inner, imgs.logo.width * h / imgs.logo.height);
      ops.push({ t: 'img', im: imgs.logo, x: (W - w) / 2, y, w, h }); y += h + 4;
    }
    text(st.receipt_name || st.shop_name || 'MayProtein', 20, { bold: true, align: 'center' });
    if (st.receipt_address) text(st.receipt_address, 13, { align: 'center', color: '#444' });
    if (st.receipt_phone) text('โทร ' + st.receipt_phone, 13, { align: 'center', color: '#444' });
    if (st.receipt_tax_id) text('เลขประจำตัวผู้เสียภาษี ' + st.receipt_tax_id, 13, { align: 'center', color: '#444' });
    gap(8);
    text(st.receipt_title || 'ใบเสร็จรับเงิน', 17, { bold: true, align: 'center' });
    gap(4);
    pair('เลขที่ ' + b.bill_id, thaiStamp(b.datetime), 13);
    if (b.event_name) pair('งาน ' + b.event_name, '', 13, { color: '#444' });
    pair('พนักงาน ' + (b.staff || ''), '', 13, { color: '#444' });
    dash();

    // รายการสินค้า
    const heads = (b.items || []).filter(i => !i.slot);
    heads.forEach(it => {
      pair(it.item_name, money(it.line_total), 15);
      const unit = it.qty ? it.line_total / it.qty : 0;
      text(`${it.qty} × ${money(unit)}`, 12, { color: '#666', x: PAD + 10 });
      if (it.package_id) {
        const comps = b.items.filter(x => x.slot && x.package_set_no === it.package_set_no);
        const agg = {};
        comps.forEach(c => { const n = String(c.item_name).replace(/^May Protein /, ''); agg[n] = (agg[n] || 0) + c.qty / (it.qty || 1); });
        const s = Object.keys(agg).map(n => n + ' ×' + agg[n]).join(', ');
        if (s) text('• ' + s, 12, { color: '#666', x: PAD + 10, w: inner - 10 });
      }
      gap(3);
    });
    dash();
    const pcs = heads.reduce((a, i) => a + Number(i.qty || 0), 0);
    pair(`รวม (${pcs} ชิ้น)`, money(b.subtotal), 14);
    if (Number(b.discount_amount)) pair('ส่วนลด' + (b.discount_type === 'percent' ? ' ' + b.discount_value + '%' : ''), '-' + money(b.discount_amount), 14);
    if (Number(b.aff_discount_amount)) pair('ส่วนลดผู้แนะนำ ' + (b.aff_code || '') + ' ' + b.aff_discount_pct + '%', '-' + money(b.aff_discount_amount), 14);
    if (Number(b.member_discount_amount)) pair('ส่วนลดสมาชิก ' + b.member_discount_pct + '%', '-' + money(b.member_discount_amount), 14);
    if (Number(b.points_discount)) pair('แลก ' + b.points_redeemed + ' แต้ม', '-' + money(b.points_discount), 14);
    if (Number(b.shipping_fee)) pair('ค่าจัดส่ง', '+' + money(b.shipping_fee), 14);
    gap(2);
    pair('ยอดสุทธิ', money(b.total) + ' บาท', 20, { bold: true });
    pair('ชำระโดย', (MLABEL[b.payment_method] || String(b.payment_method || '')) + (b.card_ref ? ' · ' + b.card_ref : ''), 14, { color: '#444' });
    if (b.note) text('หมายเหตุ: ' + b.note, 13, { color: '#444' });
    if (b.member_id) text(`สมาชิก: ${b.member_name || b.member_id} · ได้ ${b.points_earned || 0} แต้ม` + (b.points_balance !== undefined && b.points_balance !== '' ? ` · คงเหลือ ${Number(b.points_balance).toLocaleString()} แต้ม` : ''), 13, { color: '#444' });
    if (b.status === 'cancelled') { gap(6); text('*** บิลนี้ถูกยกเลิกแล้ว ***', 16, { bold: true, align: 'center', color: '#d93636' }); if (b.cancel_reason) text('สาเหตุ: ' + b.cancel_reason, 12, { align: 'center', color: '#d93636' }); }

    // ท้ายใบเสร็จ
    if (st.receipt_footer || imgs.qr) dash();
    if (st.receipt_footer) { gap(4); text(st.receipt_footer, 14, { align: 'center' }); }
    if (imgs.qr) {
      gap(10);
      const s = 150;
      ops.push({ t: 'img', im: imgs.qr, x: (W - s) / 2, y, w: s, h: s * imgs.qr.height / imgs.qr.width });
      y += s * imgs.qr.height / imgs.qr.width;
      if (st.receipt_qr_label) text(st.receipt_qr_label, 13, { align: 'center', color: '#444' });
    }
    gap(PAD);
    return { ops, h: Math.ceil(y), cancelled: b.status === 'cancelled' };
  }

  async function render(bill, settings) {
    const st = settings || {};
    try { if (document.fonts) await Promise.race([Promise.all([document.fonts.load(`700 20px Sarabun`), document.fonts.load(`400 14px Sarabun`)]), new Promise(r => setTimeout(r, 2500))]); } catch (e) {}
    const qrUrl = st.receipt_qr === 'payment' ? st.promptpay_qr_image_url : st.receipt_qr === 'custom' ? st.receipt_qr_url : '';
    const [logo, qr] = await Promise.all([
      st.receipt_logo === 'off' ? null : imgData(st.logo_url).then(loadImg),
      imgData(qrUrl).then(loadImg)
    ]);
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const L = layout(ctx, bill, st, { logo, qr });
    c.width = W * S; c.height = L.h * S;
    ctx.scale(S, S);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, L.h);
    ctx.textBaseline = 'alphabetic';
    L.ops.forEach(o => {
      if (o.t === 'text') {
        ctx.font = `${o.bold ? 700 : 400} ${o.size}px ${FONT}`;
        ctx.fillStyle = o.color || '#111'; ctx.textAlign = o.align || 'left';
        ctx.fillText(o.s, o.x, o.y - o.size * 0.28);
      } else if (o.t === 'dash') {
        ctx.strokeStyle = '#999'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(PAD, o.y); ctx.lineTo(W - PAD, o.y); ctx.stroke(); ctx.setLineDash([]);
      } else if (o.t === 'img') {
        ctx.drawImage(o.im, o.x, o.y, o.w, o.h);
      }
    });
    if (L.cancelled) {
      ctx.save(); ctx.translate(W / 2, L.h / 2); ctx.rotate(-0.4);
      ctx.font = `700 64px ${FONT}`; ctx.fillStyle = 'rgba(217,54,54,.18)'; ctx.textAlign = 'center'; ctx.fillText('ยกเลิก', 0, 20);
      ctx.restore();
    }
    return c;
  }

  function blob(canvas) { return new Promise(r => canvas.toBlob(r, 'image/png')); }

  /** ตัวอย่างบิลสำหรับหน้าตั้งค่า */
  const SAMPLE = {
    bill_id: 'EX202611250012', datetime: '2026-11-25 14:30', event_name: 'ตัวอย่างงาน', staff: 'พนักงาน', payment_method: 'transfer',
    subtotal: 1240, discount_type: 'baht', discount_value: 40, discount_amount: 40, total: 1200, note: '',
    items: [
      { item_name: 'May Protein รสช็อกโกแลต', qty: 2, line_total: 380 },
      { item_name: 'เซต 7 ซอง', qty: 1, line_total: 860, package_id: 'PK1', package_set_no: 1 },
      { item_name: 'May Protein พีช', qty: 1, slot: 'ติดเซต', package_set_no: 1 },
      { item_name: 'May Protein ช็อกโกแลต', qty: 3, slot: 'เลือก', package_set_no: 1 },
      { item_name: 'May Protein ชาไทย', qty: 3, slot: 'เลือก', package_set_no: 1 }
    ]
  };


  /* ---------------- ใบเสร็จรับเงิน / ใบกำกับภาษี เต็มรูป A5 (PDF) ---------------- */
  const NUMW = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
  const POSW = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
  function readInt(n) {
    n = String(n).replace(/^0+/, '');
    if (!n) return '';
    if (n.length > 6) return readInt(n.slice(0, -6)) + 'ล้าน' + readInt(n.slice(-6));
    let out = '';
    const len = n.length;
    for (let i = 0; i < len; i++) {
      const d = +n[i], pos = len - i - 1;
      if (!d) continue;
      if (pos === 0 && d === 1 && len > 1) out += 'เอ็ด';
      else if (pos === 1 && d === 2) out += 'ยี่';
      else if (pos === 1 && d === 1) out += '';
      else out += NUMW[d];
      out += POSW[pos];
    }
    return out;
  }
  /** จำนวนเงินเป็นตัวอักษร เช่น 380 → สามร้อยแปดสิบบาทถ้วน */
  function bahtText(x) {
    const v = Math.round(Math.abs(+x || 0) * 100);
    const baht = Math.floor(v / 100), sat = v % 100;
    let s = (baht ? readInt(baht) + 'บาท' : (sat ? '' : 'ศูนย์บาท'));
    s += sat ? readInt(sat) + 'สตางค์' : 'ถ้วน';
    return s;
  }
  const A5_ADDR = '2/3 อาคารเดอะแกรนด์ ชั้น จี ซอย มหาดเล็กหลวง 2 แขวงลุมพินี เขตปทุมวัน จังหวัด กรุงเทพมหานคร';
  const A5_DEFAULT_ADDR = st => String((st && st.receipt_address) || A5_ADDR).replace(/^ที่อยู่\s*/, '').replace(/\s*\n\s*/g, ' ').trim();
  const isPaidTransfer = m => m === 'transfer' || m === 'promptpay';

  /**
   * renderA5(bill, settings, customer) → [canvas ต้นฉบับ, canvas สำเนา]
   * settings: receipt_name, receipt_branch, receipt_address, receipt_phone, receipt_tax_id, receipt_vat ('on' = ใบกำกับภาษี), receipt_cashier, receipt_signer, logo_url
   * customer: { name, address, tax_id, branch }
   */
  async function renderA5(b, st, cu) {
    st = st || {}; cu = Object.assign({}, cu || {});
    // ไม่ได้กรอก → ชื่อ "ลูกค้า" + ที่อยู่ของร้าน (ถ้าร้านไม่ได้ตั้ง ใช้ที่อยู่ 2/3 อาคารเดอะแกรนด์)
    if (!cu.name) cu.name = 'ลูกค้า';
    if (!cu.address) cu.address = A5_DEFAULT_ADDR(st);
    const K = window.PdfKit;
    await K.fonts();
    const logo = await imgData(st.receipt_a5_logo_url || (st.receipt_logo === 'off' ? '' : st.logo_url)).then(loadImg);
    const vat = st.receipt_vat === 'on';
    const company = st.receipt_name || st.shop_name || '';
    const title = vat ? 'ใบเสร็จรับเงิน / ใบกำกับภาษี' : 'ใบเสร็จรับเงิน';
    const ORANGE = '#e8833a', GREEN = '#3c8f5a', BLUE = '#5b84c4', RED = '#c9302c';
    const m = String(b.datetime || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    const dateTxt = m ? `${m[3]} / ${m[2]} / ${+m[1] + 543}` : '';
    const total = +b.total || 0;
    const vatAmt = vat ? Math.round(total * 7 / 107 * 100) / 100 : 0;
    const heads = (b.items || []).filter(i => !i.slot);
    const wrapLines = (P, text, w, size) => {
      const out = []; let line = '';
      tokens(String(text || '').replace(/\s*\n\s*/g, ' ')).forEach(t => { if (P.width(line + t, size) > w && line.trim()) { out.push(line.trim()); line = ''; } line += t; });
      if (line.trim()) out.push(line.trim());
      return out;
    };
    /** ใส่ข้อความให้พอดีจำนวนบรรทัด: ลดขนาดตัวอักษรลงทีละนิด ถ้ายังไม่พอตัดท้าย */
    const fitLines = (P, text, w, size, maxLines, minSize) => {
      let sz = size, lines = wrapLines(P, text, w, sz);
      while (lines.length > maxLines && sz > minSize) { sz -= 0.5; lines = wrapLines(P, text, w, sz); }
      if (lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = P.fit(lines[maxLines - 1] + '…', w, sz); }
      return { lines, size: sz };
    };
    const draw = copyLabel => {
      const pg = K.newPage(148, 210), P = pg.P, c = pg.ctx, MM = K.MM;
      const box = (x1, y1, x2, y2, color, w, fill) => {
        if (fill) { c.fillStyle = fill; c.fillRect(x1 * MM, y1 * MM, (x2 - x1) * MM, (y2 - y1) * MM); }
        c.strokeStyle = color; c.lineWidth = (w || 0.45) * MM; c.setLineDash([]); c.strokeRect(x1 * MM, y1 * MM, (x2 - x1) * MM, (y2 - y1) * MM);
      };
      const ln = (x1, y1, x2, y2, color, w) => { c.strokeStyle = color; c.lineWidth = (w || 0.3) * MM; c.setLineDash([]); c.beginPath(); c.moveTo(x1 * MM, y1 * MM); c.lineTo(x2 * MM, y2 * MM); c.stroke(); };
      const dots = (x1, x2, y) => { c.strokeStyle = '#6a7fa8'; c.lineWidth = 0.2 * MM; c.setLineDash([0.35 * MM, 0.7 * MM]); c.beginPath(); c.moveTo(x1 * MM, y * MM); c.lineTo(x2 * MM, y * MM); c.stroke(); c.setLineDash([]); };
      const chk = (x, y, on) => { box(x, y - 2.6, x + 2.8, y + 0.2, '#333', 0.2); if (on) { c.strokeStyle = '#111'; c.lineWidth = 0.35 * MM; c.beginPath(); c.moveTo((x + 0.5) * MM, (y - 1.2) * MM); c.lineTo((x + 1.2) * MM, (y - 0.4) * MM); c.lineTo((x + 2.4) * MM, (y - 2.3) * MM); c.stroke(); } };
      const L = 8, R = 140;
      // ---- หัว: โลโก้ + ชื่อบริษัท + กล่องชื่อเอกสาร
      if (logo) { const r = Math.min(27 / logo.width, 15 / logo.height); const w = logo.width * r, h = logo.height * r; c.drawImage(logo, (L + 15 - w / 2) * MM, (17 - h / 2) * MM, w * MM, h * MM); }
      else { const f = fitLines(P, company, 27, 9, 2, 6.5); f.lines.forEach((t, i) => P.text(t, L + 15, 17.5 - (f.lines.length - 1) * 2 + i * 4.2, f.size, { align: 'center', bold: true })); }
      { const f = fitLines(P, company, 52, 11, 2, 8); const n = f.lines.length + (st.receipt_branch ? 1 : 0); let yy = 17.5 - (n - 1) * 2.3;
        f.lines.forEach(t => { P.text(t, L + 33, yy, f.size, { bold: true }); yy += 4.6; });
        if (st.receipt_branch) P.text(P.fit(`(${st.receipt_branch})`, 52, 9), L + 33, yy, 9); }
      box(94, 8, R, 24, ORANGE, 0.5);
      P.text(`(${copyLabel})`, 117, 14, 9.5, { align: 'center', bold: true });
      P.text(P.fit(title, 44, vat ? 9 : 10.5), 117, 20, vat ? 9 : 10.5, { align: 'center', bold: true });
      // ที่อยู่ร้าน
      let ay = 31;
      const addr = String(st.receipt_address || '').split(/\n/).map(x => x.trim()).filter(Boolean);
      const addrLines = [];
      P.font(8.5);
      addr.forEach(a => { let line = ''; tokens(a).forEach(t => { if (P.width(line + t, 8.5) > 128 && line) { addrLines.push(line.trim()); line = ''; } line += t; }); if (line.trim()) addrLines.push(line.trim()); });
      addrLines.slice(0, 2).forEach(a => { P.text((ay === 31 ? 'ที่อยู่ ' : '') + a, L + 1, ay, 8.5); ay += 4.2; });
      const tp = [st.receipt_tax_id ? 'เลขประจำตัวผู้เสียภาษีอากร ' + st.receipt_tax_id : '', st.receipt_phone ? 'โทร : ' + st.receipt_phone : ''].filter(Boolean).join(' / ');
      if (tp) P.text(P.fit(tp, 105, 8.5), L + 1, ay, 8.5);
      P.text('(เอกสารออกเป็นชุด)', R, 43, 7, { align: 'right', color: '#444' });
      // ---- กล่องลูกค้า + เลขที่/วันที่
      P.text('ชื่อลูกค้า / Customers:', L + 1.5, 51, 7.5); dots(L + 27, 97.5, 51.6);
      if (cu.name) P.text(P.fit(cu.name + (cu.branch ? ` (${cu.branch})` : ''), 62, 9.5), L + 28, 51, 9.5, { color: '#0b2a6b' });
      P.text('ที่อยู่ / Address:', L + 1.5, 57.5, 7.5); dots(L + 27, 97.5, 58.1); dots(L + 27, 97.5, 63.1);
      { const f = fitLines(P, cu.address, 62, 8.5, 2, 6.5); f.lines.forEach((a, i) => P.text(a, L + 28, 57.5 + i * 5, f.size, { color: '#0b2a6b' })); }
      P.text('เลขประจำตัวผู้เสียภาษี', L + 1.5, 68.2, 7.5); dots(L + 27, 97.5, 68.8);
      if (cu.tax_id) P.text(cu.tax_id, L + 28, 68.2, 9, { color: '#0b2a6b' });
      box(102, 46, R, 70, ORANGE, 0.5);
      P.text('เลขที่ / No.', 104, 51, 7.5); P.text(P.fit(b.bill_id, 34, 10), R - 1.5, 56, 10, { align: 'right', bold: true });
      P.text('วันที่ / Date', 104, 62, 7.5); P.text(dateTxt, R - 1.5, 67, 10, { align: 'right' });
      // ---- ตารางรายการ
      const T1 = 73, TH = 81, T2 = 150;
      const cols = [L, L + 12, L + 76, L + 92, L + 112, R];
      box(L, T1, R, T2, BLUE, 0.4);
      ln(L, TH, R, TH, BLUE, 0.35);
      for (let i = 1; i < cols.length - 1; i++) ln(cols[i], T1, cols[i], T2, BLUE, 0.3);
      [['ลำดับที่', 'Item'], ['รายการ', 'Description'], ['จำนวน', 'Quantity'], ['ราคา/หน่วย', 'Unit Price'], ['จำนวนเงิน', 'Amount']].forEach((h, i) => {
        const cx = (cols[i] + cols[i + 1]) / 2;
        P.text(h[0], cx, T1 + 3.6, 7.5, { align: 'center', bold: true }); P.text(h[1], cx, T1 + 7, 6.5, { align: 'center', color: '#444' });
      });
      let y = TH + 4.8, no = 0;
      const rowEnd = T2 - 12;
      heads.forEach(it => {
        if (y > rowEnd) return;
        const comps = it.package_id ? (b.items || []).filter(x => x.slot && x.package_set_no === it.package_set_no) : [];
        const unit = it.qty ? (+it.line_total || 0) / it.qty : 0;
        P.text(String(++no), (cols[0] + cols[1]) / 2, y, 8.5, { align: 'center' });
        P.text(P.fit(it.item_name, 62, 8.5), cols[1] + 1.5, y, 8.5);
        P.text(String(it.qty), (cols[2] + cols[3]) / 2, y, 8.5, { align: 'center' });
        P.text(money(unit), cols[4] - 1.5, y, 8.5, { align: 'right' });
        P.text(money(it.line_total), cols[5] - 1.5, y, 8.5, { align: 'right' });
        if (comps.length) { y += 3.6; P.text(P.fit(comps.map(x => x.item_name.replace(/^May Protein /, '') + ' ×' + (x.qty / (it.qty || 1))).join(', '), 62, 6.8), cols[1] + 3, y, 6.8, { color: '#555' }); }
        y += 5;
      });
      if (no < heads.length) P.text(`… และอีก ${heads.length - no} รายการ`, cols[1] + 1.5, y, 7.5, { color: '#555' });
      P.text('ค่าส่งสินค้า (EMS)', cols[1] + 1.5, T2 - 7, 8);
      P.text('ส่วนลด (DISCOUNT)', cols[1] + 1.5, T2 - 2.2, 8);
      const allDisc = (+b.discount_amount || 0) + (+b.aff_discount_amount || 0) + (+b.member_discount_amount || 0) + (+b.points_discount || 0);
      if (allDisc) P.text('-' + money(allDisc), cols[5] - 1.5, T2 - 2.2, 8.5, { align: 'right' });
      if (+b.shipping_fee) P.text(money(b.shipping_fee), cols[5] - 1.5, T2 - 7, 8.5, { align: 'right' });
      // ---- การชำระเงิน + ยอดรวม
      P.text('รายการรับชำระเงิน', L, 156, 8);
      chk(L + 25, 156, b.payment_method === 'cash'); P.text('เงินสด', L + 29, 156, 8);
      chk(L + 40, 156, isPaidTransfer(b.payment_method)); P.text('เงินโอน', L + 44, 156, 8);
      chk(L + 56, 156, b.payment_method === 'card'); P.text('บัตรเครดิต', L + 60, 156, 8);
      const TX = 86, TV = 116;
      const rows = vat ? [['ยอดเงินสุทธิ', '(Net Total)', total], ['ภาษีมูลค่าเพิ่ม', '( Vat 7% )', vatAmt], ['ราคาก่อนภาษีมูลค่าเพิ่ม', '(Amount Before Vat)', total - vatAmt]] : [['ยอดเงินสุทธิ', '(Net Total)', total]];
      let ty = T2;
      rows.forEach((r, i) => {
        const fill = i === rows.length - 1 && vat ? '#f6dede' : null;
        if (fill) { c.fillStyle = fill; c.fillRect(TX * MM, ty * MM, (TV - TX) * MM, 8 * MM); }
        box(TX, ty, R, ty + 8, BLUE, 0.35); ln(TV, ty, TV, ty + 8, BLUE, 0.35);
        P.text(r[0], (TX + TV) / 2, ty + 3.6, 7.5, { align: 'center' }); P.text(r[1], (TX + TV) / 2, ty + 6.8, 7, { align: 'center' });
        P.text(money(r[2]), R - 1.5, ty + 5.3, i === 0 ? 9.5 : 9, { align: 'right', bold: i === 0 });
        ty += 8;
      });
      // ---- ตัวอักษร
      const wy = Math.max(ty + 3, 176);
      P.text('ตัวอักษร', L + 2, wy + 4.6, 8.5, { color: BLUE });
      P.text(`( ${bahtText(total)} )`, (L + 18 + 112) / 2, wy + 4.7, 8.5, { align: 'center', bold: true });
      // ---- ลงชื่อ
      const sy = wy + 10, sh = 205 - sy;
      const sc = [L, 50, 84, R];
      box(L, sy, R, sy + sh, ORANGE, 0.45); ln(sc[1], sy, sc[1], sy + sh, ORANGE, 0.45); ln(sc[2], sy, sc[2], sy + sh, ORANGE, 0.45);
      const ny = sy + sh - 6.5;
      [['ผู้รับสินค้า', ''], ['ผู้รับเงิน', st.receipt_cashier || b.staff || ''], ['ในนาม ' + company, st.receipt_signer || '']].forEach((s, i) => {
        const cx = (sc[i] + sc[i + 1]) / 2, w = sc[i + 1] - sc[i] - 3;
        P.text(P.fit(s[0], w, 8.5), cx, sy + 4.5, 8.5, { align: 'center', bold: true });
        if (s[1]) P.text(P.fit(s[1], w, 8.5), cx, ny - 0.8, 8.5, { align: 'center' });
        dots(sc[i] + 1, sc[i + 1] - 1, ny);
        P.text(i === 2 ? 'ผู้มีอำนาจลงนาม' : 'วันที่ ......................', i === 2 ? cx : sc[i] + 2, ny + 4, 7.5, { align: i === 2 ? 'center' : 'left' });
      });
      if (b.status === 'cancelled') { c.save(); c.translate(74 * MM, 110 * MM); c.rotate(-0.5); c.fillStyle = 'rgba(197,34,31,.15)'; c.font = `900 ${24 * MM}px sans-serif`; c.textAlign = 'center'; c.fillText('ยกเลิก', 0, 0); c.restore(); }
      return pg.canvas;
    };
    return [draw('ต้นฉบับ'), draw('สำเนา')];
  }

  window.Receipt = { render, blob, SAMPLE, money, renderA5, bahtText, a5DefaultAddress: A5_DEFAULT_ADDR };
})();
