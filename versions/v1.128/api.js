/* MayProtein POS — shared API client + login screen (ใช้ทั้ง index.html และ admin.html) */
(function () {
  const LS = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  const ERR = {
    unauthorized: 'กรุณาเข้าสู่ระบบใหม่',
    session_idle: 'ไม่ได้ใช้งานนานเกินกำหนด กรุณาใส่ PIN',
    busy: 'ระบบกำลังบันทึกรายการของเครื่องอื่นอยู่ ลองอีกครั้ง',
    session_expired: 'ครบเวลาเข้าสู่ระบบ กรุณาใส่ PIN',
    forbidden: 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้',
    NO_API: 'ยังไม่ได้ตั้งค่า URL ของเซิร์ฟเวอร์',
    NETWORK: 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจสอบอินเทอร์เน็ตหรือ URL ของเซิร์ฟเวอร์'
  };

  const adminRole = r => r === 'admin' || r === 'master';
  const POS = {
    apiUrl() { return LS.get('pos_api_url') || (window.POS_CONFIG && window.POS_CONFIG.API_URL) || ''; },
    token() { return LS.get('pos_token') || ''; },
    user() { try { return JSON.parse(LS.get('pos_user') || 'null'); } catch (e) { return null; } },
    // สิทธิ์: master (สูงสุด) > admin > seller
    isAdmin() { const u = this.user(); return !!u && (u.role === 'admin' || u.role === 'master'); },
    isMaster() { const u = this.user(); return !!u && u.role === 'master'; },
    roleLabel(r) { return { master: 'มาสเตอร์', admin: 'แอดมิน', seller: 'พนักงานขาย' }[r] || r; },
    saveSession(token, user) { LS.set('pos_token', token); LS.set('pos_user', JSON.stringify(user)); },
    clearSession() { ['pos_token', 'pos_user', 'pos_admin_cache', 'pos_locked', 'pos_sess_exp', 'pos_sess_pos', 'pos_sess_admin'].forEach(k => LS.del(k)); },
    ctx: /\/admin(\.html)?\/?$/.test(location.pathname) ? 'admin' : 'pos', // หน้าขาย / หลังบ้าน (เวลาล็อกหน้าจอต่างกัน)
    _lockP: null, _lastCall: 0,
    pref(k, v) { if (v === undefined) return LS.get('pos_pref_' + k); LS.set('pos_pref_' + k, v); },

    /** opts.timeout = มิลลิวินาที (ไม่ใส่ = ไม่จำกัด) · error ที่เกิดจากเน็ตจะมี e.network = true */
    async call(action, payload, opts) {
      opts = opts || {};
      // หน้าจอล็อกอยู่ → รอปลดล็อกก่อนค่อยส่ง (ไม่ใช้ token เก่าที่หมดเวลาแล้ว)
      if (this._lockP && !opts.noLock && action !== 'login' && action !== 'register') await this._lockP;
      const url = this.apiUrl();
      if (!url) throw new Error(ERR.NO_API);
      const netErr = () => { const e = new Error(ERR.NETWORK); e.network = true; return e; };
      if (navigator.onLine === false) throw netErr();
      let res, timer;
      const ctrl = window.AbortController ? new AbortController() : null;
      if (ctrl && opts.timeout) timer = setTimeout(() => ctrl.abort(), opts.timeout);
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action, payload: payload || {}, token: this.token(), ctx: this.ctx }),
          signal: ctrl ? ctrl.signal : undefined
        });
      } catch (e) { clearTimeout(timer); throw netErr(); }
      let j;
      try { j = await res.json(); } catch (e) { clearTimeout(timer); throw netErr(); }
      clearTimeout(timer);
      if (!j.ok) {
        // ไม่ได้ใช้งานนาน / ครบเวลา → ล็อกหน้าจอ ใส่ PIN แล้วส่งคำขอเดิมอีกครั้ง (ตะกร้า/งานที่ทำค้างไม่หาย)
        if ((j.error === 'session_idle' || j.error === 'session_expired') && !opts.noLock && !opts._retry && this.user()) {
          await this.lock(j.error === 'session_expired' ? 'expired' : 'idle');
          return this.call(action, payload, Object.assign({}, opts, { _retry: true }));
        }
        if (j.error === 'unauthorized') { this.clearSession(); setTimeout(() => location.reload(), 1200); }
        const er = new Error(ERR[j.error] || j.error || 'เกิดข้อผิดพลาด');
        er.code = j.error;
        if (j.error === 'busy') er.network = true; // คิวเต็มชั่วคราว: ทำเหมือนเน็ตหลุด (บิลเข้าคิวส่งใหม่ ไม่หาย · client_id กันซ้ำ)
        throw er;
      }
      this._lastCall = Date.now();
      if (j.session && j.session.ctx) { LS.set('pos_sess_' + j.session.ctx, JSON.stringify(j.session)); LS.set('pos_sess_exp', String(j.session.expires_at || '')); }
      return j;
    },

    async logout() {
      try { await this.call('logout', {}, { noLock: true, timeout: 8000 }); } catch (e) {}
      this.clearSession();
      location.reload();
    },

    /** ล็อกหน้าจอ: reason = idle (ไม่ได้ใช้งาน) | expired (ครบเวลาเข้าสู่ระบบ) · คืน Promise ที่จบเมื่อปลดล็อกด้วย PIN */
    lock(reason) {
      if (this._lockP) return this._lockP;
      const u = this.user();
      if (!u) { location.reload(); return new Promise(() => {}); }
      reason = reason === 'expired' ? 'expired' : 'idle';
      LS.set('pos_locked', reason);
      Idle.hideWarn();
      this._lockP = new Promise(res => { this._lockRes = res; });
      showLock(u, reason);
      return this._lockP;
    },
    _unlocked() {
      LS.del('pos_locked');
      LS.set('pos_last_act', String(Date.now()));
      const el = document.getElementById('lockScreen'); if (el) el.remove();
      const r = this._lockRes; this._lockP = null; this._lockRes = null;
      if (r) r();
    },

    toast(msg, isErr) {
      let t = document.getElementById('toast');
      if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
      t.textContent = msg;
      t.className = 'toast on' + (isErr ? ' err' : '');
      clearTimeout(t._h);
      t._h = setTimeout(() => { t.className = 'toast' + (isErr ? ' err' : ''); }, isErr ? 3500 : 2000);
    },

    esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    money(n) { return Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 }); },

    /** แสดงหน้าล็อกอินถ้ายังไม่ได้ล็อกอิน แล้วเรียก onReady(user) เมื่อพร้อม */
    requireLogin(onReady, opts) {
      opts = opts || {};
      const u = this.user();
      if (u && this.token()) {
        if (opts.adminOnly && !adminRole(u.role)) { showLogin('หน้านี้สำหรับแอดมินเท่านั้น', true); return; }
        Idle.start();
        onReady(u);
        this.call('me').then(r => {
          this.saveSession(this.token(), r.user);
          envCheck(r.env);
          // สิทธิ์เปลี่ยน (เช่น ถูกตั้งเป็นมาสเตอร์) → โหลดหน้าใหม่ให้เมนูตรงกับสิทธิ์
          if ((opts.adminOnly && !adminRole(r.user.role)) || r.user.role !== u.role) location.reload();
        }).catch(() => {});
        return;
      }
      showLogin('', false);

      function showLogin(msg, isErr) {
        let el = document.getElementById('loginScreen');
        if (!el) { el = document.createElement('div'); el.id = 'loginScreen'; document.body.appendChild(el); }
        let mode = 'login';
        const render = () => {
          const url = POS.apiUrl();
          el.innerHTML = `<div class="login-wrap">
            <div class="login-logo"><div class="mark">M</div><h1>MayProtein POS</h1><p>${opts.adminOnly ? 'หลังบ้าน (แอดมิน)' : 'ระบบขายหน้าร้าน'}</p></div>
            <div class="seg"><button data-m="login" class="${mode === 'login' ? 'on' : ''}">เข้าสู่ระบบ</button><button data-m="register" class="${mode === 'register' ? 'on' : ''}">สมัครพนักงานใหม่</button></div>
            <form id="lf" autocomplete="on">
              <label>ชื่อผู้ใช้ (ภาษาอังกฤษ)</label>
              <input id="lfUser" autocapitalize="none" autocorrect="off" autocomplete="username" required>
              ${mode === 'register' ? '<label>ชื่อที่แสดง</label><input id="lfName" placeholder="เช่น เมย์" required>' : ''}
              <label>PIN (ตัวเลข 4–6 หลัก)</label>
              <input id="lfPin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" required>
              ${mode === 'register' ? '<label>ยืนยัน PIN</label><input id="lfPin2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" required>' : ''}
              <br><br><button class="btn" id="lfBtn">${mode === 'login' ? 'เข้าสู่ระบบ' : 'สมัคร'}</button>
            </form>
            <div class="login-msg ${isErr ? 'err' : 'ok'}" id="lfMsg">${POS.esc(msg)}</div>
            ${mode === 'register' ? '<div class="login-foot">สมัครแล้วต้องรอแอดมินอนุมัติก่อนใช้งาน<br>(คนแรกที่สมัครจะเป็นแอดมินอัตโนมัติ)</div>' : ''}
            ${url ? '' : '<div class="login-foot"><a id="lfApi">⚠️ ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์ — แตะเพื่อตั้งค่า</a></div>'}
          </div>`;
          el.classList.add('on');
          el.querySelectorAll('.seg button').forEach(b => b.onclick = () => { mode = b.dataset.m; msg = ''; render(); });
          if (el.querySelector('#lfApi')) el.querySelector('#lfApi').onclick = () => {
            const v = prompt('วาง URL ของ Apps Script Web App (ลงท้ายด้วย /exec)', POS.apiUrl());
            if (v !== null) { if (v.trim()) LS.set('pos_api_url', v.trim()); else LS.del('pos_api_url'); render(); }
          };
          el.querySelector('#lf').onsubmit = async ev => {
            ev.preventDefault();
            const m = el.querySelector('#lfMsg');
            const btn = el.querySelector('#lfBtn');
            const username = el.querySelector('#lfUser').value.trim().toLowerCase();
            const pin = el.querySelector('#lfPin').value.trim();
            m.className = 'login-msg';
            if (mode === 'register' && pin !== el.querySelector('#lfPin2').value.trim()) { m.className = 'login-msg err'; m.textContent = 'PIN ทั้งสองช่องไม่ตรงกัน'; return; }
            btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
            try {
              if (mode === 'register') {
                const r = await POS.call('register', { username, pin, display_name: el.querySelector('#lfName').value.trim() });
                mode = 'login';
                if (r.user.status === 'active') { msg = 'สมัครสำเร็จ คุณเป็นมาสเตอร์ (ผู้ใช้คนแรก) เข้าสู่ระบบได้เลย'; }
                else { msg = 'สมัครสำเร็จ รอแอดมินอนุมัติแล้วค่อยเข้าสู่ระบบ'; }
                isErr = false; render();
                el.querySelector('#lfUser').value = username;
                return;
              }
              const r = await POS.call('login', { username, pin });
              if (opts.adminOnly && !adminRole(r.user.role)) throw new Error('หน้านี้สำหรับแอดมินเท่านั้น');
              POS.saveSession(r.token, r.user);
              LS.del('pos_locked'); LS.set('pos_last_act', String(Date.now()));
              el.classList.remove('on');
              Idle.start();
              onReady(r.user);
            } catch (e) {
              m.className = 'login-msg err'; m.textContent = e.message;
              btn.disabled = false; btn.textContent = mode === 'login' ? 'เข้าสู่ระบบ' : 'สมัคร';
            }
          };
        };
        render();
      }
    },

    /** ครอปรูปเป็นสี่เหลี่ยมจัตุรัสตรงกลาง ย่อเหลือ size px แล้วคืน base64 JPEG (ไม่มี prefix) */
    squareImage(file, size) {
      size = size || 600;
      return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          const s = Math.min(img.naturalWidth, img.naturalHeight);
          const c = document.createElement('canvas');
          c.width = c.height = Math.min(size, s);
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          resolve(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('อ่านไฟล์รูปไม่ได้')); };
        img.src = url;
      });
    },

    /** อ่านรูปตามสัดส่วนเดิม (สำหรับ QR) ย่อด้านยาวสุดเหลือ max px */
    scaledImage(file, max, transparent) {
      max = max || 1000;
      return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
          const c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
          const ctx = c.getContext('2d');
          if (!transparent) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
          ctx.drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          resolve(c.toDataURL('image/png').split(',')[1]);
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('อ่านไฟล์รูปไม่ได้')); };
        img.src = url;
      });
    },

    /** เปิดตัวเลือกไฟล์/กล้อง แล้วคืนไฟล์ หรือ null ถ้ากดยกเลิก (ต้องเรียกจากการกดปุ่มโดยตรง) */
    pickFile(input) {
      return new Promise(resolve => {
        input.value = '';
        let done = false;
        const finish = v => { if (done) return; done = true; window.removeEventListener('focus', onFocus); resolve(v); };
        // กดยกเลิก: เบราว์เซอร์ใหม่ยิง cancel · เบราว์เซอร์เก่าไม่มี → ดูจากหน้าเว็บกลับมาโฟกัสแล้วยังไม่มีไฟล์
        // (รอนาน 12 วิ: Android บางรุ่นกลับจากแอปกล้องแล้วส่งรูปช้า ถ้ารอสั้นรูปที่ถ่ายจะหาย)
        const hasCancel = 'oncancel' in input;
        const onFocus = () => setTimeout(() => { if (!input.files.length) finish(null); }, 12000);
        input.oncancel = () => finish(null);
        input.onchange = () => finish(input.files[0] || null);
        if (!hasCancel) window.addEventListener('focus', onFocus);
        input.click();
      });
    },

    /** เลือกรูป: มือถือ/แท็บเล็ตให้เลือก 📷 ถ่ายรูป หรือ 🖼️ เลือกจากคลังภาพ (บางเครื่องเปิดได้อย่างเดียวถ้าไม่แยกปุ่ม)
     *  คอม → เปิดหน้าต่างเลือกไฟล์ทันที · opts: { title, extra: [{ label, value }] } · คืน File | null | value ของปุ่ม extra */
    pickImage(opts) {
      opts = opts || {};
      const touch = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || navigator.maxTouchPoints > 0;
      const inp = camera => {
        const i = document.createElement('input');
        i.type = 'file'; i.accept = 'image/*'; i.style.display = 'none';
        if (camera) i.setAttribute('capture', 'environment');
        document.body.appendChild(i);
        return POS.pickFile(i).then(f => { i.remove(); return f; });
      };
      if (!touch && !(opts.extra || []).length) return inp(false);
      return new Promise(resolve => {
        const el = document.createElement('div');
        el.className = 'pick-sheet';
        const btns = [['cam', '📷 ถ่ายรูป'], ['gal', '🖼️ เลือกจากคลังภาพ']].concat((opts.extra || []).map((x, k) => ['x' + k, x.label]));
        el.innerHTML = `<div class="pick-box">${opts.title ? `<div class="pick-t">${POS.esc(opts.title)}</div>` : ''}${btns.map(b => `<button class="btn ${b[0][0] === 'x' ? 'line' : ''}" data-k="${b[0]}">${POS.esc(b[1])}</button>`).join('')}<button class="btn g" data-k="no">ยกเลิก</button></div>`;
        document.body.appendChild(el);
        const done = v => { el.remove(); resolve(v); };
        el.onclick = e => {
          if (e.target === el) return done(null);
          const k = e.target.closest('[data-k]') && e.target.closest('[data-k]').dataset.k;
          if (!k) return;
          if (k === 'no') return done(null);
          if (k[0] === 'x') return done(opts.extra[+k.slice(1)].value);
          el.remove();
          inp(k === 'cam').then(resolve); // เปิดจากการแตะปุ่มโดยตรง (เบราว์เซอร์อนุญาต)
        };
      });
    },

    /** ย่อรูปถ่าย (เช่น สลิป) ให้ด้านยาวไม่เกิน max px แล้วคืน base64 JPEG (ไม่มี prefix) */
    jpegImage(file, max, quality) {
      max = max || 1280;
      return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
          const c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          resolve(c.toDataURL('image/jpeg', quality || 0.7).split(',')[1]);
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('อ่านไฟล์รูปไม่ได้')); };
        img.src = url;
      });
    },

    /** รหัสไฟล์ Google Drive จากลิงก์รูป */
    driveId(url) { const m = String(url || '').match(/\/d\/([\w-]{20,})|[?&]id=([\w-]{20,})/); return m ? (m[1] || m[2]) : ''; },

    /** รูปจาก Drive โหลดไม่ขึ้น: ลองลิงก์แบบ thumbnail แทน ถ้ายังไม่ได้ก็ซ่อน (ใช้ใน onerror) */
    imgFix(img) {
      const id = POS.driveId(img.getAttribute('src'));
      if (id && !img.dataset.tried) { img.dataset.tried = '1'; img.src = 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1000'; return; }
      if (img.dataset.keep) return;
      img.style.visibility = 'hidden';
    },

    /**
     * ลากเพื่อจัดลำดับ (ใช้ได้ทั้งนิ้วและเมาส์ · รายการแนวตั้งหรือกริด)
     * box: กล่องที่มีรายการ · opt.item: selector ของรายการ (ต้องมี data-id) · opt.handle: selector ปุ่มจับ · opt.onEnd(ids)
     */
    sortable(box, opt) {
      const sel = opt.item, handle = opt.handle;
      box.querySelectorAll(handle).forEach(h => { h.style.touchAction = 'none'; h.style.cursor = 'grab'; });
      box.onpointerdown = e => {
        if (POS._sorting) return;   // ลากได้ทีละอัน
        const h = e.target.closest(handle);
        if (!h || !box.contains(h)) return;
        const el = h.closest(sel);
        if (!el) return;
        e.preventDefault(); e.stopPropagation();
        POS._sorting = true;
        const r = el.getBoundingClientRect();
        const ghost = el.cloneNode(true);
        ghost.style.cssText += `;position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;z-index:9999;pointer-events:none;opacity:.92;box-shadow:0 10px 28px #0004;transform:scale(1.03);transition:none`;
        document.body.appendChild(ghost);
        el.classList.add('sorting');
        const dx = e.clientX - r.left, dy = e.clientY - r.top;
        let lastY = e.clientY, raf = null;
        let scroller = opt.scroller;
        for (let n = box; !scroller && n && n !== document.body; n = n.parentElement) { const oy = getComputedStyle(n).overflowY; if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) scroller = n; }
        scroller = scroller || document.scrollingElement;
        const autoScroll = () => {
          const vh = window.innerHeight, edge = 70;
          const v = lastY < edge ? -(edge - lastY) / 4 : lastY > vh - edge ? (lastY - (vh - edge)) / 4 : 0;
          if (v) scroller.scrollTop += v;
          raf = requestAnimationFrame(autoScroll);
        };
        raf = requestAnimationFrame(autoScroll);
        const move = ev => {
          lastY = ev.clientY;
          ghost.style.left = (ev.clientX - dx) + 'px'; ghost.style.top = (ev.clientY - dy) + 'px';
          const under = document.elementFromPoint(ev.clientX, ev.clientY);
          const t = under && under.closest(sel);
          if (!box.contains(el)) return up();   // หน้าจอถูกวาดใหม่ระหว่างลาก → เลิกลาก
          if (!t || t === el || !box.contains(t)) return;
          if (opt.same && !opt.same(el, t)) return;
          const items = [...box.querySelectorAll(sel)];
          const after = items.indexOf(t) > items.indexOf(el);
          t.parentNode.insertBefore(el, after ? t.nextSibling : t);
        };
        const up = () => {
          cancelAnimationFrame(raf);
          document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
          ghost.remove(); el.classList.remove('sorting');
          POS._sorting = false;
          if (!box.contains(el)) return;
          const ids = [...new Set([...box.querySelectorAll(sel)].map(x => x.dataset.id).filter(Boolean))];
          if (opt.onEnd) opt.onEnd(ids);
        };
        document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
      };
    },

    /** พิมพ์เอกสาร (canvas ทีละหน้า ขนาด A4/A5 ตามรูป) ผ่านหน้าต่างพิมพ์ของเครื่อง */
    printPages(canvases) {
      const MM = (window.PdfKit && window.PdfKit.MM) || (200 / 25.4);
      const c0 = canvases[0];
      if (!c0) return;
      const w = Math.round(c0.width / MM), h = Math.round(c0.height / MM);
      const old = document.getElementById('posPrintFrame');
      if (old) old.remove();
      const f = document.createElement('iframe');
      f.id = 'posPrintFrame';
      f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
      document.body.appendChild(f);
      const d = f.contentWindow.document;
      d.open();
      d.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>พิมพ์</title><style>@page{size:${w}mm ${h}mm;margin:0}html,body{margin:0;padding:0}img{display:block;width:${w}mm;height:${h}mm;page-break-after:always;break-after:page}img:last-child{page-break-after:auto;break-after:auto}</style></head><body>` +
        canvases.map(c => {   // หน้าที่วางคนละแนวกับหน้าแรก (เช่น หน้าสรุปแนวนอน) → หมุน 90° ให้พิมพ์ลงกระดาษเดียวกันได้
          if ((c.width > c.height) !== (c0.width > c0.height)) { const r = document.createElement('canvas'); r.width = c.height; r.height = c.width; const x = r.getContext('2d'); x.translate(r.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0); c = r; }
          return `<img src="${c.toDataURL('image/jpeg', 0.92)}">`; }).join('') + '</body></html>');
      d.close();
      const imgs = [...d.images];
      Promise.all(imgs.map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; }))).then(() => {
        setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { POS.toast('พิมพ์ไม่ได้ — ดาวน์โหลด PDF แล้วพิมพ์แทน', true); } }, 150);
      });
    },

    /** โหลดรูปผ่านเซิร์ฟเวอร์ (ไม่พึ่งลิงก์สาธารณะของ Drive) แล้วจำไว้ในเครื่อง คืน data URI */
    async imageData(url) {
      if (!url) return '';
      const key = 'pos_img_' + POS.driveId(url);
      const hit = LS.get(key);
      if (hit) return hit;
      const r = await POS.call('getImage', { url });
      const data = 'data:' + r.mime + ';base64,' + r.data;
      LS.set(key, data);
      return data;
    },

    /** ให้เซิร์ฟเวอร์ดึงโค้ดล่าสุดจาก GitHub ทันที แล้วโหลดหน้าเว็บใหม่ (ไม่ต้องจำว่าต้องเติม ?refresh=1) */
    async updateSystem(btn) {
      const url = POS.apiUrl();
      if (!url) return POS.toast('ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์', true);
      if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin dark"></span> กำลังอัปเดต'; }
      let ok = false;
      try { const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'refresh=1&t=' + Date.now()); const j = await r.json(); ok = !!(j && j.refreshed); }
      catch (e) { try { await fetch(url + '?refresh=1&t=' + Date.now(), { mode: 'no-cors' }); ok = true; } catch (e2) {} }
      try { const regs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : []; await Promise.all(regs.map(r => r.update())); } catch (e) {}
      POS.toast(ok ? 'อัปเดตระบบเป็นเวอร์ชันล่าสุดแล้ว' : 'อัปเดตหน้าเว็บแล้ว (เซิร์ฟเวอร์จะอัปเดตเองภายใน 5–10 นาที)', !ok);
      setTimeout(() => location.reload(), 1200);
    },

    /** แสดงโลโก้ร้านที่มุมซ้ายบน (โหลดผ่านเซิร์ฟเวอร์แล้วจำไว้ในเครื่อง) */
    async showLogo(url) {
      const el = document.getElementById('logo');
      if (!el) return;
      if (!url) { el.style.display = 'none'; LS.del('pos_logo_src'); return; }
      const cached = LS.get('pos_logo_src');
      if (cached) { el.src = cached; el.style.display = ''; }
      try {
        const data = url.startsWith('data:') ? url : await POS.imageData(url);
        el.src = data; el.style.display = ''; LS.set('pos_logo_src', data);
      } catch (e) { if (!cached) el.style.display = 'none'; }
    },
    logoFromCache() {
      const el = document.getElementById('logo'), c = LS.get('pos_logo_src');
      if (el && c) { el.src = c; el.style.display = ''; }
    },

    /** ฟอร์มแจ้งปัญหา (ทุกสิทธิ์) หัวข้อ + รายละเอียด + รูปได้ 3 รูป · ชื่อผู้ส่ง = บัญชีที่ล็อกอิน · ทวนก่อนส่ง */
    /** โปรไฟล์ของฉัน + เปลี่ยน PIN — ใช้ได้ทุกสิทธิ์ ทั้งหน้าขายและหลังบ้าน */
    async openProfile() {
      const E = POS.esc;
      if (!document.getElementById('posProfCss')) document.head.insertAdjacentHTML('beforeend', `<style id="posProfCss">
        #posProf{align-items:center;z-index:70}#posProf .sheet{max-width:720px;border-radius:16px;max-height:92vh;display:flex;flex-direction:column;padding:0;overflow:hidden}
        #posProf .ph{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid #eef1f5}
        #posProf .ph h3{margin:0;color:#1f4f9a;font-size:19px}#posProf .ph button{border:0;background:#f1f4f8;border-radius:50%;width:34px;height:34px;font-size:16px;cursor:pointer}
        #posProf .pb{overflow-y:auto;padding:14px 18px;flex:1}
        #posProf .pcard{border:1px solid #e3e8ef;border-radius:14px;padding:14px 16px;margin-bottom:14px}
        #posProf .pt{display:flex;gap:12px;align-items:center;padding-bottom:12px;margin-bottom:12px;border-bottom:1px solid #eef1f5}
        #posProf .pt .n{width:30px;height:30px;border-radius:50%;background:#1f4f9a;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;flex:none;font-size:14px}
        #posProf .pt b{display:block;font-size:15px}#posProf .pt small{color:#7a8594;font-size:12.5px}
        #posProf .pg{display:grid;grid-template-columns:1fr 1fr;gap:10px 18px}
        #posProf .pg label{font-size:13px;font-weight:700;color:#3b4552;margin:0 0 4px;display:block}
        #posProf .pg input,#posProf .pg select{width:100%;box-sizing:border-box}
        #posProf input[readonly]{background:#e8ebef;color:#555}
        #posProf .pf{display:flex;gap:10px;padding:12px 18px;border-top:1px solid #eef1f5;background:#fff}
        #posProf .pf .btn{flex:1}
        @media (max-width:560px){#posProf .pg{grid-template-columns:1fr}#posProf .sheet{border-radius:16px 16px 0 0;align-self:flex-end}#posProf{align-items:flex-end}}
      </style>`);
      let el = document.getElementById('posProf');
      if (!el) { el = document.createElement('div'); el.id = 'posProf'; el.className = 'modal'; document.body.appendChild(el); }
      const close = () => el.classList.remove('on');
      el.innerHTML = '<div class="sheet"><div class="pb"><div class="loading"><span class="spin dark"></span> กำลังโหลด</div></div></div>';
      el.classList.add('on');
      el.onclick = e => { if (e.target === el) close(); };
      let p;
      try { p = (await POS.call('getMyProfile')).profile; } catch (e) { close(); return POS.toast(e.message, true); }
      const opt = (list, v) => list.map(x => `<option ${x === v ? 'selected' : ''}>${E(x)}</option>`).join('') + (v && !list.includes(v) ? `<option selected>${E(v)}</option>` : '');
      const f = (id, label, html) => `<div><label for="pf_${id}">${label}</label>${html}</div>`;
      const inp = (id, label, type, extra) => f(id, label, `<input id="pf_${id}" type="${type || 'text'}" value="${E(p[id] || '')}" ${extra || ''}>`);
      el.innerHTML = `<div class="sheet">
        <div class="ph"><h3>แก้ไขโปรไฟล์: ${E(p.username)}</h3><button type="button" data-x>✕</button></div>
        <div class="pb">
          <div class="pcard"><div class="pt"><span class="n">1</span><div><b>ข้อมูลส่วนตัว</b><small>ชื่อ-นามสกุล ข้อมูลยืนยันตัวตน และการติดต่อ</small></div></div>
            <div class="pg">
              ${f('username', 'ชื่อผู้ใช้', `<input id="pf_username" value="${E(p.username)}" readonly>`)}
              ${inp('email', 'อีเมล', 'email', 'autocomplete="email"')}
              ${inp('display_name', 'ชื่อที่แสดงในระบบ', 'text', 'maxlength="60"')}
              <div></div>
              ${f('title_th', 'คำนำหน้า (ไทย)', `<select id="pf_title_th"><option value="">-</option>${opt(['นาย', 'นาง', 'นางสาว', 'ดร.', 'นพ.', 'พญ.'], p.title_th)}</select>`)}
              ${f('title_en', 'Title (English)', `<select id="pf_title_en"><option value="">-</option>${opt(['Mr.', 'Mrs.', 'Ms.', 'Miss', 'Dr.'], p.title_en)}</select>`)}
              ${inp('first_th', 'ชื่อ (ไทย)')}${inp('last_th', 'นามสกุล (ไทย)')}
              ${inp('first_en', 'ชื่อ (อังกฤษ)')}${inp('last_en', 'นามสกุล (อังกฤษ)')}
              ${inp('phone', 'เบอร์โทรศัพท์', 'tel', 'inputmode="tel" autocomplete="tel"')}${inp('license_no', 'เลขที่ใบอนุญาต')}
              ${inp('birth_date', 'วันเกิด', 'date', `max="${new Date().toISOString().slice(0, 10)}"`)}
              ${f('gender', 'เพศ', `<select id="pf_gender"><option value="">-</option>${opt(['ชาย', 'หญิง', 'อื่นๆ', 'ไม่ระบุ'], p.gender)}</select>`)}
              ${inp('national_id', 'เลขบัตรประชาชน', 'text', 'inputmode="numeric" maxlength="17"')}
            </div></div>
          <div class="pcard"><div class="pt"><span class="n">2</span><div><b>เปลี่ยนรหัส (PIN)</b><small>ตัวเลข 4–6 หลัก · ใช้เข้าสู่ระบบครั้งต่อไป</small></div></div>
            <div class="pg">
              ${f('old_pin', 'PIN เดิม', '<input id="pf_old_pin" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password">')}<div></div>
              ${f('new_pin', 'PIN ใหม่', '<input id="pf_new_pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password">')}
              ${f('new_pin2', 'ยืนยัน PIN ใหม่', '<input id="pf_new_pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password">')}
            </div>
            <button type="button" class="btn line" id="pf_pinBtn" style="margin-top:12px">🔑 เปลี่ยน PIN</button></div>
        </div>
        <div class="pf"><button type="button" class="btn g" data-x>ปิด</button><button type="button" class="btn" id="pf_save">บันทึกโปรไฟล์</button></div></div>`;
      el.querySelectorAll('[data-x]').forEach(b => b.onclick = close);
      const $p = id => el.querySelector('#pf_' + id);
      $p('national_id').oninput = e => { const d = e.target.value.replace(/\D/g, '').slice(0, 13); e.target.value = [d.slice(0, 1), d.slice(1, 5), d.slice(5, 10), d.slice(10, 12), d.slice(12)].filter(Boolean).join('-'); };
      $p('national_id').oninput({ target: $p('national_id') });
      const busy = (b, on, t) => { b.disabled = on; if (on) { b.dataset.t = b.textContent; b.innerHTML = '<span class="spin"></span>'; } else b.textContent = t || b.dataset.t; };
      $p('save').onclick = async () => {
        const d = {}; ['email', 'display_name', 'title_th', 'title_en', 'first_th', 'last_th', 'first_en', 'last_en', 'phone', 'license_no', 'birth_date', 'gender', 'national_id'].forEach(k => d[k] = $p(k).value.trim());
        if (!d.display_name) return POS.toast('กรุณาใส่ชื่อที่แสดง', true);
        const nid = d.national_id.replace(/\D/g, '');
        if (nid && nid.length !== 13) return POS.toast('เลขบัตรประชาชนต้องมี 13 หลัก', true);
        const b = $p('save'); busy(b, true);
        try {
          const r = await POS.call('saveMyProfile', d);
          const u = POS.user(); if (u && r.user) { u.display_name = r.user.display_name; LS.set('pos_user', JSON.stringify(u)); }
          ['whoName'].forEach(id => { const x = document.getElementById(id); if (x && r.user) x.textContent = r.user.display_name; });
          busy(b, false); POS.toast('บันทึกโปรไฟล์แล้ว'); close();
        } catch (e) { busy(b, false); POS.toast(e.message, true); }
      };
      $p('pinBtn').onclick = async () => {
        const o = $p('old_pin').value, n = $p('new_pin').value, n2 = $p('new_pin2').value;
        if (!/^\d{4,6}$/.test(o)) return POS.toast('ใส่ PIN เดิม', true);
        if (!/^\d{4,6}$/.test(n)) return POS.toast('PIN ใหม่ต้องเป็นตัวเลข 4–6 หลัก', true);
        if (n !== n2) return POS.toast('PIN ใหม่ทั้ง 2 ช่องไม่ตรงกัน', true);
        const b = $p('pinBtn'); busy(b, true);
        try { await POS.call('changeMyPin', { old_pin: o, new_pin: n }); ['old_pin', 'new_pin', 'new_pin2'].forEach(k => $p(k).value = ''); busy(b, false); POS.toast('เปลี่ยน PIN แล้ว — ใช้ PIN ใหม่ตอนเข้าสู่ระบบครั้งต่อไป'); }
        catch (e) { busy(b, false); POS.toast(e.message, true); }
      };
    },

    bugReport() {
      const me = POS.user() || {};
      let m = document.getElementById('mBug');
      if (!m) {
        m = document.createElement('div'); m.className = 'modal'; m.id = 'mBug';
        m.innerHTML = '<div class="sheet" id="bugSheet"></div>';
        document.body.appendChild(m);
        const st = document.createElement('style');
        st.textContent = '#bugSheet .bimgs{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}#bugSheet .bimg{position:relative;width:88px;height:88px;border-radius:10px;overflow:hidden;background:#f2f2f4;flex:none}#bugSheet .bimg img{width:100%;height:100%;object-fit:cover}#bugSheet .bimg button{position:absolute;top:3px;right:3px;width:24px;height:24px;border-radius:50%;border:0;background:#000a;color:#fff;font-size:13px}#bugSheet .badd{width:88px;height:88px;border-radius:10px;border:2px dashed #ccc;background:#fff;font-size:13px;color:#888}#bugSheet .bwho{background:#f5f5f7;border-radius:10px;padding:10px;font-size:14px}#bugSheet .brev{background:#f8f8fa;border-radius:12px;padding:12px;font-size:14px;line-height:1.6;white-space:pre-wrap;word-break:break-word}#bugSheet .brev b{display:block;font-size:16px;margin-bottom:4px}#bugSheet textarea{min-height:110px}';
        document.head.appendChild(st);
      }
      const el = m.querySelector('#bugSheet');
      const f = { title: '', detail: '', imgs: [] }; // imgs: base64 jpeg
      const close = () => m.classList.remove('on');
      const who = `${POS.esc(me.display_name || '')} <small style="color:#888">@${POS.esc(me.username || '')}</small>`;
      const ver = (window.APP_VERSION || {}).version || '';
      const keep = () => { const t = el.querySelector('#bgT'), d = el.querySelector('#bgD'); if (t) f.title = t.value; if (d) f.detail = d.value; };
      const form = () => {
        el.innerHTML = `<h3>🐞 แจ้งปัญหา</h3>
          <label>ผู้แจ้ง</label><div class="bwho">${who}</div>
          <label>หัวข้อ *</label><input id="bgT" maxlength="200" placeholder="เช่น กดยืนยันการขายแล้วค้าง" value="${POS.esc(f.title)}">
          <label>รายละเอียด *</label><textarea id="bgD" maxlength="5000" placeholder="ทำอะไรอยู่ กดตรงไหน แล้วเกิดอะไรขึ้น">${POS.esc(f.detail)}</textarea>
          <label>รูปประกอบ (ไม่เกิน 3 รูป)</label>
          <div class="bimgs">${f.imgs.map((b, i) => `<div class="bimg"><img src="data:image/jpeg;base64,${b}"><button data-rm="${i}">✕</button></div>`).join('')}${f.imgs.length < 3 ? '<button class="badd" id="bgAdd">＋ เพิ่มรูป</button>' : ''}</div>
          <input type="file" id="bgFile" accept="image/*" multiple style="display:none">
          <br><button class="btn" id="bgNext">ถัดไป: ตรวจสอบก่อนส่ง</button><br><br><button class="btn g" id="bgX">ยกเลิก</button>`;
        el.querySelector('#bgX').onclick = close;
        el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { keep(); f.imgs.splice(+b.dataset.rm, 1); form(); });
        const add = el.querySelector('#bgAdd'), inp = el.querySelector('#bgFile');
        if (add) add.onclick = () => inp.click();
        inp.onchange = async () => {
          keep();
          const files = [...inp.files].slice(0, 3 - f.imgs.length);
          if (inp.files.length > files.length) POS.toast('แนบได้สูงสุด 3 รูป', true);
          for (const file of files) { try { f.imgs.push(await POS.jpegImage(file, 1280, 0.75)); } catch (e) { POS.toast(e.message, true); } }
          form();
        };
        el.querySelector('#bgNext').onclick = () => {
          keep();
          if (!f.title.trim()) return POS.toast('กรุณาใส่หัวข้อ', true);
          if (!f.detail.trim()) return POS.toast('กรุณาใส่รายละเอียด', true);
          review();
        };
      };
      const review = () => {
        el.innerHTML = `<h3>ตรวจสอบก่อนส่ง</h3>
          <div class="brev"><b>${POS.esc(f.title.trim())}</b>${POS.esc(f.detail.trim())}</div>
          ${f.imgs.length ? `<div class="bimgs">${f.imgs.map(b => `<div class="bimg"><img src="data:image/jpeg;base64,${b}"></div>`).join('')}</div>` : '<div class="hint" style="font-size:13px;color:#888;margin-top:8px">ไม่มีรูปแนบ</div>'}
          <div style="font-size:13px;color:#666;margin-top:10px">ผู้แจ้ง: ${who}${ver ? ' · เวอร์ชัน v' + POS.esc(ver) : ''}</div>
          <br><button class="btn" id="bgSend">📤 ยืนยันส่งรายงาน</button><br><br><button class="btn g" id="bgBack">กลับไปแก้</button>`;
        el.querySelector('#bgBack').onclick = form;
        const send = el.querySelector('#bgSend');
        send.onclick = async () => {
          send.disabled = true; send.innerHTML = '<span class="spin"></span> กำลังส่ง';
          try {
            const r = await POS.call('submitBug', { title: f.title.trim(), detail: f.detail.trim(), images: f.imgs, app_version: ver, device: navigator.userAgent }, { timeout: 60000 });
            el.innerHTML = `<h3>ส่งรายงานแล้ว ✓</h3><div class="brev">เลขที่ <b style="display:inline">${POS.esc(r.report_id)}</b>\nขอบคุณที่แจ้งปัญหา</div><br><button class="btn" id="bgDone">ปิด</button>`;
            el.querySelector('#bgDone').onclick = close;
          } catch (e) { POS.toast(e.network ? 'ส่งไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง' : e.message, true); send.disabled = false; send.textContent = '📤 ยืนยันส่งรายงาน'; }
        };
      };
      form();
      m.classList.add('on');
      el.scrollTop = 0;
    },

    uuid() {
      if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
      return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2);
    }
  };

  window.POS = POS;

  /* ---------- ล็อกหน้าจออัตโนมัติ ----------
   * นับเวลาไม่ได้ใช้งานจากการแตะ/พิมพ์ (ใช้ร่วมกันทุกแท็บใน localStorage pos_last_act)
   * เวลา idle / หมดอายุ มาจากเซิร์ฟเวอร์ (sessionPolicy_) แนบมากับทุกคำตอบ — ตั้งได้ที่หลังบ้าน → ตั้งค่า (มาสเตอร์)
   * ไม่มีเน็ต → ยังไม่ล็อก (ขายออฟไลน์ต่อได้) แล้วล็อกเมื่อเน็ตกลับมาถ้ายังเกินเวลา */
  const Idle = {
    started: false, lastW: 0, pinging: false, timer: null,
    limitMs() {
      let s = null; try { s = JSON.parse(LS.get('pos_sess_' + POS.ctx) || 'null'); } catch (e) {}
      return s && s.idle_min > 0 ? s.idle_min * 60000 : Infinity; // 0 / ไม่รู้ = ปิดล็อก (ตั้งค่า → 🔒)
    },
    start() {
      if (this.started) return; this.started = true;
      if (!LS.get('pos_last_act')) LS.set('pos_last_act', String(Date.now()));
      const act = () => this.act();
      ['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach(ev => window.addEventListener(ev, act, { capture: true, passive: true }));
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.check(); });
      window.addEventListener('online', () => this.check());
      // แท็บอื่นล็อก / ปลดล็อก → ตามกัน (ชื่อคีย์อาจมี prefix ของเวอร์ชันทดสอบ)
      window.addEventListener('storage', e => {
        if (!e.key || !/pos_locked$/.test(e.key)) return;
        if (e.newValue && !POS._lockP) POS.lock(e.newValue);
        else if (!e.newValue && POS._lockP) POS._unlocked();
      });
      this.timer = setInterval(() => this.check(), 1000);
      if (LS.get('pos_locked')) {
        POS.lock(LS.get('pos_locked'));
        // ค้างล็อกจากก่อนหน้า แต่ตอนนี้ปิดระบบล็อกแล้ว + token ยังใช้ได้ → ปลดให้เอง
        POS.call('ping', {}, { noLock: true, timeout: 15000 }).then(() => { if (!isFinite(this.limitMs()) && POS._lockP) POS._unlocked(); }).catch(() => {});
      } else this.check();
    },
    act() {
      if (POS._lockP || !POS.token()) return;
      const n = Date.now();
      if (n - this.lastW > 5000) { LS.set('pos_last_act', String(n)); this.lastW = n; }
      this.hideWarn();
      // ใช้งานอยู่แต่ไม่ได้คุยกับเซิร์ฟเวอร์ > 2 นาที → ping ให้เซิร์ฟเวอร์รู้ว่ายังใช้อยู่
      if (isFinite(this.limitMs()) && n - POS._lastCall > 120000 && navigator.onLine !== false && !this.pinging) {
        this.pinging = true; POS._lastCall = n;
        POS.call('ping', {}, { timeout: 15000 }).catch(() => {}).then(() => { this.pinging = false; });
      }
    },
    check() {
      if (POS._lockP || !POS.token()) return;
      const now = Date.now(), offline = navigator.onLine === false;
      const exp = +LS.get('pos_sess_exp') || 0;
      if (exp && now >= exp && !offline) { POS.lock('expired'); return; }
      const lim = this.limitMs(), left = (+LS.get('pos_last_act') || now) + lim - now;
      if (left <= 0) { this.hideWarn(); if (!offline) POS.lock('idle'); return; }
      if (left <= Math.min(60000, lim / 2)) this.showWarn(left); else this.hideWarn();
    },
    showWarn(left) {
      let d = document.getElementById('idleWarn');
      if (!d) {
        d = document.createElement('div'); d.id = 'idleWarn'; d.className = 'idle-warn';
        d.innerHTML = '⏳ ไม่ได้ใช้งาน — จะล็อกหน้าจอใน <b></b> <button class="btn sm" type="button">ใช้งานต่อ</button>';
        document.body.appendChild(d);
      }
      const sec = Math.ceil(left / 1000);
      d.querySelector('b').textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    },
    hideWarn() { const d = document.getElementById('idleWarn'); if (d) d.remove(); }
  };

  function fmtMin(m) { m = +m || 0; return m >= 60 && m % 60 === 0 ? (m / 60) + ' ชั่วโมง' : m + ' นาที'; }
  function showLock(u, reason) {
    let el = document.getElementById('lockScreen');
    if (el) el.remove();
    el = document.createElement('div'); el.id = 'lockScreen';
    const lim = Idle.limitMs();
    const why = reason === 'expired' ? 'ครบเวลาเข้าสู่ระบบแล้ว' : isFinite(lim) ? 'ไม่ได้ใช้งานเกิน ' + fmtMin(lim / 60000) : 'ไม่ได้ใช้งานนานเกินกำหนด';
    el.innerHTML = `<div class="lock-box">
      <div class="lock-ic">🔒</div>
      <h2>ล็อกหน้าจอแล้ว</h2>
      <div class="lock-why">${POS.esc(why)} — ใส่ PIN เพื่อใช้งานต่อ</div>
      <div class="lock-who"><b>${POS.esc(u.display_name)}</b><small>@${POS.esc(u.username || '')} · ${POS.esc(POS.roleLabel(u.role))}</small></div>
      <form id="lkF" autocomplete="on">
        <input type="text" autocomplete="username" value="${POS.esc(u.username || '')}" style="display:none" readonly>
        <input id="lkPin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="current-password" placeholder="PIN" required>
        <button class="btn" id="lkBtn">ปลดล็อก</button>
      </form>
      <div class="login-msg err" id="lkMsg"></div>
      <div class="lock-note">งานที่ทำค้างไว้ (เช่น ตะกร้าสินค้า) ยังอยู่ครบ</div>
      <a id="lkOther">เข้าสู่ระบบด้วยบัญชีอื่น</a>
    </div>`;
    document.body.appendChild(el);
    const pin = el.querySelector('#lkPin');
    setTimeout(() => { try { pin.focus(); } catch (e) {} }, 50);
    el.querySelector('#lkF').onsubmit = async ev => {
      ev.preventDefault();
      const btn = el.querySelector('#lkBtn'), m = el.querySelector('#lkMsg');
      m.textContent = ''; btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
      try {
        const r = await POS.call('login', { username: u.username, pin: pin.value.trim(), unlock: reason }, { noLock: true, timeout: 30000 });
        POS.saveSession(r.token, r.user);
        if (r.user.role !== u.role) { location.reload(); return; } // สิทธิ์เปลี่ยน → โหลดเมนูใหม่
        POS._unlocked();
      } catch (e) {
        m.textContent = e.network ? 'ไม่มีอินเทอร์เน็ต — ต่อเน็ตแล้วลองอีกครั้ง' : e.message;
        btn.disabled = false; btn.textContent = 'ปลดล็อก'; pin.value = ''; pin.focus();
      }
    };
    el.querySelector('#lkOther').onclick = () => {
      if (!confirm('ออกจากระบบแล้วเข้าด้วยบัญชีอื่น?\nงานที่ทำค้างไว้ในหน้านี้จะหายไป')) return;
      POS.clearSession(); location.reload();
    };
  }

  // ปลุกเซิร์ฟเวอร์ตั้งแต่เปิดหน้า (Apps Script ที่ไม่ได้ใช้สักพักจะตื่นช้า)
  try { const u = POS.apiUrl(); if (u) fetch(u, { mode: 'no-cors' }).catch(() => {}); } catch (e) {}
})();


/* เวอร์ชันทดสอบ (/next): แถบสีเหลืองทุกหน้า · ถ้าชี้ไปเซิร์ฟเวอร์จริงโดยไม่ตั้งใจ แถบเป็นสีแดง */
const IS_STAGING = (window.POS_CONFIG || {}).ENV === 'staging';
function envBar(text, bad) {
  const add = () => {
    let d = document.getElementById('testRibbon');
    if (!d) { d = document.createElement('div'); d.id = 'testRibbon'; document.body.appendChild(d); }
    d.textContent = text; d.className = bad ? 'bad' : '';
    d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;font:600 12px/1.6 system-ui,sans-serif;text-align:center;padding:2px 6px;pointer-events:none;opacity:.95;' + (bad ? 'background:#d32f2f;color:#fff;font-size:14px;padding:6px' : 'background:#ffd84d;color:#3a2e00');
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
}
function envCheck(env) {
  if (IS_STAGING && env && env !== 'staging') envBar('⚠️ หน้าทดสอบนี้ต่อกับเซิร์ฟเวอร์ "จริง" อยู่ — หยุดใช้ แล้วแก้ API_URL ใน next/config.js', true);
}
if (IS_STAGING) envBar('🧪 เวอร์ชันทดสอบ — ข้อมูลแยกจากระบบจริง');

/* ---------- แยกข้อความที่อยู่ / ข้อมูลติดต่อที่ลูกค้าส่งมา (ใช้ทั้งจัดส่ง iShip และสมัครสมาชิก) ---------- */
const TH_PROV = 'กรุงเทพมหานคร กระบี่ กาญจนบุรี กาฬสินธุ์ กำแพงเพชร ขอนแก่น จันทบุรี ฉะเชิงเทรา ชลบุรี ชัยนาท ชัยภูมิ ชุมพร เชียงราย เชียงใหม่ ตรัง ตราด ตาก นครนายก นครปฐม นครพนม นครราชสีมา นครศรีธรรมราช นครสวรรค์ นนทบุรี นราธิวาส น่าน บึงกาฬ บุรีรัมย์ ปทุมธานี ประจวบคีรีขันธ์ ปราจีนบุรี ปัตตานี พระนครศรีอยุธยา พะเยา พังงา พัทลุง พิจิตร พิษณุโลก เพชรบุรี เพชรบูรณ์ แพร่ ภูเก็ต มหาสารคาม มุกดาหาร แม่ฮ่องสอน ยโสธร ยะลา ร้อยเอ็ด ระนอง ระยอง ราชบุรี ลพบุรี ลำปาง ลำพูน เลย ศรีสะเกษ สกลนคร สงขลา สตูล สมุทรปราการ สมุทรสงคราม สมุทรสาคร สระแก้ว สระบุรี สิงห์บุรี สุโขทัย สุพรรณบุรี สุราษฎร์ธานี สุรินทร์ หนองคาย หนองบัวลำภู อ่างทอง อำนาจเจริญ อุดรธานี อุตรดิตถ์ อุทัยธานี อุบลราชธานี'.split(' ');
/**
 * แยกข้อความที่ลูกค้าส่งมา (หลายบรรทัดหรือบรรทัดเดียว) → ชื่อ เบอร์ ที่อยู่ ตำบล/แขวง อำเภอ/เขต จังหวัด รหัสไปรษณีย์
 * เช่น "คุณ อ๋อย\n081-5388537\nที่อยู่ 288/109 ซ.6\nThe Grand\nบางนา-วงแหวน\nแขวงดอกไม้\nเขตประเวศ\nกทม.10250"
 */
function parseThaiAddr(text, noName) {
  const o = { name: '', address: '', district: '', amphure: '', province: '', zipcode: '', phone: '' };
  let lines = String(text || '').replace(/\r/g, '').split('\n').map(x => x.trim()).filter(Boolean);
  // เบอร์โทร (มีขีด / เว้นวรรค / +66 ได้)
  const PH = /(?:\+?66[\s-]?|0)(?:\d[\s-]?){8,9}\d?/;
  for (let i = 0; i < lines.length && !o.phone; i++) {
    const m = lines[i].replace(/(โทร|tel|Tel|เบอร์|ติดต่อ)\.?\s*:?/g, ' ').match(PH);
    if (m) { let d = m[0].replace(/\D/g, ''); if (d.startsWith('66')) d = '0' + d.slice(2); if (/^0\d{8,9}$/.test(d)) { o.phone = d; lines[i] = lines[i].replace(m[0], ' ').replace(/(โทร|tel|Tel|เบอร์โทร|เบอร์|ติดต่อ)\.?\s*:?/g, ' ').trim(); } }
  }
  // ชื่อ: บรรทัดที่ขึ้นต้น คุณ/ชื่อ/ผู้รับ หรือบรรทัดแรกที่ไม่มีตัวเลขและไม่ใช่คำที่อยู่
  const ADDR_W = /(ที่อยู่|เลขที่|หมู่|ม\.|ซ\.|ซอย|ถ\.|ถนน|ตำบล|ต\.|แขวง|อำเภอ|อ\.|เขต|จังหวัด|จ\.|กทม|กรุงเทพ|หมู่บ้าน|คอนโด|อาคาร|ชั้น|ห้อง)/;
  let ni = noName ? -1 : lines.findIndex(l => /^(คุณ|ชื่อ|ผู้รับ|K\.|นาย|นาง|น\.ส\.|นางสาว)/i.test(l));
  if (!noName && ni < 0 && lines.length > 1) ni = lines.findIndex(l => l && !/\d/.test(l) && !ADDR_W.test(l) && !TH_PROV.some(p => l.includes(p)));
  if (ni >= 0 && (lines.length > 1 || /^(คุณ|ชื่อ|ผู้รับ)/.test(lines[ni]))) {
    o.name = lines[ni].replace(/^(ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*:?\s*/, '').trim();
    lines.splice(ni, 1);
  }
  // บรรทัดเดียว เช่น "สมหมาย ขายหมอน 12/34 แขวง…" → ข้อความก่อนตัวเลขแรกคือชื่อ
  if (!noName && !o.name && lines.length === 1) { const m = lines[0].match(/^([^\d]{2,40}?)\s+(?=\d)/); if (m && !ADDR_W.test(m[1])) { o.name = m[1].trim(); lines[0] = lines[0].slice(m[0].length); } }
  let t = ' ' + lines.join(' ').replace(/^\s*ที่อยู่\s*:?\s*/, ' ').replace(/\s*ที่อยู่\s*:?\s*/g, ' ') + ' ';
  const grab = re => { const m = t.match(re); if (!m) return ''; t = t.replace(m[0], ' '); return m[1].trim(); };
  o.zipcode = grab(/(?:^|\D)(\d{5})(?!\d)(?![\s\S]*\d{5})/);
  if (/กรุงเทพ|กทม/.test(t)) { o.province = 'กรุงเทพมหานคร'; t = t.replace(/(จังหวัด|จ\.)?\s*(กรุงเทพมหานคร|กรุงเทพฯ?|กทม\.?)/, ' '); }
  else {
    o.province = grab(/(?:จังหวัด|จ\.)\s*([^\s,]+)/);
    if (!o.province) { const p = TH_PROV.filter(p => t.includes(p)).sort((a, b) => t.lastIndexOf(b) - t.lastIndexOf(a))[0]; if (p) { o.province = p; t = t.replace(new RegExp('(.*)' + p), '$1 '); } }
  }
  if (o.province === 'อยุธยา') o.province = 'พระนครศรีอยุธยา';
  o.amphure = grab(/(?:อำเภอ|อ\.|เขต)\s*([^\s,]+)/);
  o.district = grab(/(?:ตำบล|ต\.|แขวง)\s*([^\s,]+)/);
  if (o.amphure === 'เมือง' && o.province && o.province !== 'กรุงเทพมหานคร') o.amphure = 'เมือง' + o.province;
  o.address = t.replace(/\s*,\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return o;
}
/** สำหรับฟอร์มสมาชิก: { name, phone, tax_id, address (บรรทัดเดียว พร้อมแขวง/เขต/จังหวัด/รหัสไปรษณีย์) } */
function parseContact(text) {
  let t = String(text || '');
  const tm = t.replace(/[\s-]/g, ' ').match(/(?:เลขประจำตัวผู้เสียภาษี|เลขผู้เสียภาษี|tax\s*id|เลขบัตร)?\s*:?\s*(\d[\d\s-]{11,20}\d)/i);
  let tax = '';
  if (tm) { const d = tm[1].replace(/\D/g, ''); if (d.length === 13) { tax = d; t = t.replace(tm[0].trim(), ' ').replace(/(เลขประจำตัวผู้เสียภาษี|เลขผู้เสียภาษี|tax\s*id)\s*:?/ig, ' '); } }
  const a = parseThaiAddr(t);
  const bkk = a.province === 'กรุงเทพมหานคร';
  const address = [a.address, a.district && (bkk ? 'แขวง' : 'ต.') + a.district, a.amphure && (bkk ? 'เขต' : 'อ.') + a.amphure, a.province && (bkk ? '' : 'จ.') + a.province, a.zipcode].filter(Boolean).join(' ');
  return { name: a.name, phone: a.phone, tax_id: tax, address: address, parts: a };
}
/* ---------- ช่องที่อยู่แยกส่วน (ใช้ร่วม: ฟอร์มสมาชิก หน้าขาย/หลังบ้าน) ---------- */
const ADDR_P = ['addr_line', 'addr_sub', 'addr_dist', 'addr_prov', 'addr_zip'];
const _ae = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** ที่อยู่ของสมาชิกแบบแยกช่อง — ถ้ายังไม่มี (ข้อมูลเก่า) แยกจาก address บรรทัดเดียวให้ */
function memberAddrParts(m) {
  m = m || {};
  if (ADDR_P.some(k => m[k])) return Object.fromEntries(ADDR_P.map(k => [k, m[k] || '']));
  if (!m.address) return { addr_line: '', addr_sub: '', addr_dist: '', addr_prov: '', addr_zip: '' };
  const a = parseThaiAddr(m.address, true);
  return { addr_line: a.address, addr_sub: a.district, addr_dist: a.amphure, addr_prov: a.province, addr_zip: a.zipcode };
}
/** แปลงผลจาก parseThaiAddr → ช่องที่อยู่สมาชิก */
const addrFromParsed = a => ({ addr_line: a.address || '', addr_sub: a.district || '', addr_dist: a.amphure || '', addr_prov: a.province || '', addr_zip: a.zipcode || '' });
function addrFormHtml(idp, a) {
  a = a || {};
  const f = (k, label, extra) => `<div><label>${label}</label><input id="${idp}_${k}" value="${_ae(a[k])}" ${extra || ''}></div>`;
  return `<label>ที่อยู่ (เลขที่ หมู่บ้าน ซอย ถนน)</label><input id="${idp}_addr_line" value="${_ae(a.addr_line)}">
    <div class="row">${f('addr_sub', 'ตำบล / แขวง')}${f('addr_dist', 'อำเภอ / เขต')}</div>
    <div class="row">${f('addr_prov', 'จังหวัด', `list="${idp}_provs"`)}<div style="flex:.6"><label>รหัสไปรษณีย์</label><input id="${idp}_addr_zip" inputmode="numeric" maxlength="5" value="${_ae(a.addr_zip)}"></div></div>
    <datalist id="${idp}_provs">${TH_PROV.map(p => `<option value="${p}">`).join('')}</datalist>`;
}
function addrRead(idp) { const o = {}; ADDR_P.forEach(k => { const el = document.getElementById(idp + '_' + k); o[k] = el ? el.value.trim() : ''; }); return o; }
function addrFill(idp, a) { ADDR_P.forEach(k => { const el = document.getElementById(idp + '_' + k); if (el && a[k]) el.value = a[k]; }); }
