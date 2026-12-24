// In-app notifications: new repair requests, status changes, approvals, repair records.
//
// Works on *state differences*: a compact snapshot of the repair data is kept in
// localStorage. Whenever data arrives from the Google Sheet (another person's change)
// it is compared with the snapshot and every difference becomes a notification, so
// changes made while this device was closed are reported at the next start too.
// Changes made on this device are folded into the snapshot silently (you know what you did).
(function () {
  const LIST_KEY = 'mifs.notify.v1';
  const SNAP_KEY = 'mifs.notify.snap.v1';
  const MAX = 60;
  const APPR = { qaRisk: 'QA', safety: 'Safety' };
  const NEXT = { qaRisk: 'Safety' };   // approval order (QA → Safety)

  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  let list = load(LIST_KEY, []);
  const subs = new Set();
  const baseTitle = document.title;

  const unread = () => list.filter(n => !n.read).length;
  const updateTitle = () => { const n = unread(); document.title = (n ? '(' + n + ') ' : '') + baseTitle; };
  const emit = () => { save(LIST_KEY, list); subs.forEach(f => { try { f(list); } catch (e) {} }); updateTitle(); };

  function snapshotOf(db) {
    const reqs = {};
    for (const r of (db && db.repairRequests) || []) {
      if (!r || r.id == null) continue;
      const ap = {};
      for (const k of Object.keys(APPR)) ap[k] = (r.approvals && r.approvals[k] && r.approvals[k].status) || '';
      reqs[r.id] = { s: r.status || '', a: r.assignee || '', ap };
    }
    const hist = ((db && db.repairHistory) || []).filter(h => h && h.id != null).map(h => String(h.id));
    return { reqs, hist };
  }

  const strip = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ|Mr\.?|Mrs\.?|Ms\.?)\s*/i, '').trim();
  const firstWord = (x) => strip(x).split(/\s+/)[0];
  const sameName = (a, b) => !!a && !!b && (a === b || (firstWord(a) && firstWord(a) === firstWord(b)));
  // โฟลว์: แผนกแจ้ง → แอดมินมอบหมาย → ช่างประเมิน → QA → Safety → ช่างซ่อม
  // แจ้งเตือนเฉพาะคนที่ต้องทำขั้นต่อไป (แอดมินเห็นทุกเรื่อง) — ev.aud = { roles:[...], names:[...] }
  function forMe(ev) {
    const me = window.__currentUser;
    if (!me) return false;
    const a = ev.aud;
    if (!a) return true;
    // แอดมิน Eng / QA / Safety เห็นความเคลื่อนไหวของใบแจ้งซ่อมทุกเรื่อง
    if (!ev.strict && (me.role === 'Admin' || me.role === 'QA' || me.role === 'Safety')) return true;
    if (a.roles && a.roles.indexOf(me.role) >= 0) return true;
    // ผู้แจ้งซ่อม: แจ้งเตือนเฉพาะเรื่องของพื้นที่แผนกตัวเอง
    if (me.role === 'Reporter' && a.areas && window.__reporterAreas && a.areas.some(x => window.__reporterAreas.includes(x))) return true;
    return !!(a.names && a.names.some(n => sameName(n, me.name)));
  }

  // ช่างที่รับผิดชอบพื้นที่นั้น (ติ๊กพื้นที่ไว้ในข้อมูลช่าง) — ใบแจ้งซ่อมใหม่ของพื้นที่นี้เด้งไปหาช่างเหล่านี้โดยตรง
  function areaTechs(db, area) {
    if (!area) return [];
    return ((db && db.technicians) || []).filter(t => {
      if (!t || !t.name) return false;
      const a = Array.isArray(t.areas) ? t.areas : String(t.areas || '').split(',').map(x => x.trim());
      return a.includes(area);
    }).map(t => t.name);
  }

  function diff(prev, cur, db) {
    const ev = [];
    const reqById = new Map(((db && db.repairRequests) || []).filter(r => r && r.id != null).map(r => [String(r.id), r]));
    for (const id of Object.keys(cur.reqs)) {
      const c = cur.reqs[id], p = prev.reqs[id], r = reqById.get(String(id)) || {};
      const what = [r.machineId, r.machineName].filter(Boolean).join(' ');
      if (!p) {
        ev.push({
          type: 'new', reqId: id, aud: { roles: ['Admin'], names: r.assignee ? [r.assignee] : areaTechs(db, r.area), areas: [r.area] }, title: 'ใบแจ้งซ่อมใหม่ ' + id,
          text: what + (r.symptom ? ' · ' + r.symptom : '') + (r.urgency ? ' (' + r.urgency + ')' : '') + (r.assignee ? ' · รอช่าง ' + r.assignee + ' ประเมินหน้างาน' : ' · รอแอดมินมอบหมายช่าง'),
        });
        continue;
      }
      const safetyDone = p.ap.safety !== 'approved' && c.ap.safety === 'approved';
      if (p.s !== c.s) {
        if (c.s === 'รอประเมิน' || (c.s === 'รอรับงาน' && safetyDone)) {
          // แจ้งผ่านเหตุการณ์ "มอบหมายงาน" / "Safety อนุมัติ" แล้ว ไม่แจ้งซ้ำ
        } else if (c.s === 'รอตรวจรับงาน') {
          ev.push({ type: 'status', reqId: id, st: c.s, aud: { roles: ['Admin', 'QA', 'Safety'], names: c.a ? [c.a] : [], areas: [r.area] }, title: id + ' ซ่อมเสร็จ รอตรวจรับงาน',
            text: what + ' · ช่างซ่อมเสร็จแล้ว รอเจ้าของพื้นที่ / QA / Safety / ผจก.ซ่อมบำรุง ตรวจรับงาน แล้วจึงถึง COO' });
        } else if (p.s === 'รอตรวจรับงาน' && c.s === 'กำลังดำเนินการ') {
          ev.push({ type: 'status', reqId: id, st: c.s, aud: { roles: ['Admin'], names: c.a ? [c.a] : [], areas: [r.area] }, title: id + ' ตรวจรับไม่ผ่าน',
            text: what + ' · ตรวจรับไม่ผ่าน กรุณาแก้ไขแล้วปิดงานใหม่' });
        } else if (c.s === 'รออนุมัติ') {
          ev.push({ type: 'status', reqId: id, st: c.s, aud: { roles: ['QA'] }, title: id + ' รอ QA ประเมินความเสี่ยง',
            text: what + (c.a ? ' · ช่าง ' + c.a + ' ประเมินแล้ว' : '') + ' · รอประเมินความเสี่ยงและอนุมัติ' });
        } else {
          ev.push({ type: 'status', reqId: id, st: c.s,
            aud: (c.s === 'ถูกปฏิเสธ' || c.s === 'รอรับงาน') ? { names: [c.a], areas: [r.area] } : { roles: ['Admin'], areas: [r.area] },
            title: id + ' เปลี่ยนสถานะ', text: (p.s || '-') + ' → ' + (c.s || '-') });
        }
      }
      if (c.a && p.a !== c.a) {
        // โอนงานระหว่างช่าง (ปุ่ม "โอนงาน" ในสถานะงานช่าง) → แจ้งช่างที่รับต่อและช่างเดิม
        const tf = r.transfer && r.transfer.to === c.a ? r.transfer : null;
        ev.push({ type: 'assign', reqId: id, aud: { names: tf && tf.from ? [c.a, tf.from] : [c.a], areas: [r.area] },
          title: id + (tf ? ' โอนงานให้ ' : ' มอบหมายงานให้ ') + c.a,
          text: what + (tf ? ' · โอนจาก ' + (tf.from || '-') + (tf.by ? ' (โดย ' + tf.by + ')' : '') + ' ให้รับงานต่อ' : ' · ให้ตรวจเช็คและประเมินแนวทางซ่อม') });
      }
      for (const k of Object.keys(APPR)) {
        if (p.ap[k] !== c.ap[k] && (c.ap[k] === 'approved' || c.ap[k] === 'rejected')) {
          const ok = c.ap[k] === 'approved';
          const both = c.ap.qaRisk === 'approved' && c.ap.safety === 'approved';
          ev.push({ type: ok ? 'approve' : 'reject', reqId: id, k,
            aud: !ok ? { names: [c.a] } : (both ? { roles: ['COO'] } : (k === 'qaRisk' ? { roles: ['Safety'] } : { roles: ['QA'] })),
            title: id + ' · ' + APPR[k] + (ok ? ' อนุมัติแล้ว' : ' ไม่อนุมัติ'),
            text: what + (ok ? (both ? ' · QA และ Safety ประเมินครบแล้ว ส่งต่อให้ COO อนุมัติซ่อม' : ' · รอ ' + (k === 'qaRisk' ? 'Safety' : 'QA') + ' ประเมินความเสี่ยง') : ' · ให้ช่างแก้ไขแล้วส่งใหม่') });
        }
      }
    }
    const seen = new Set(prev.hist);
    for (const h of (db.repairHistory || [])) {
      if (!h || h.id == null || seen.has(String(h.id))) continue;
      ev.push({ type: 'record', reqId: h.requestId, aud: { roles: ['Admin'], areas: [((db.repairRequests || []).find(q => q && q.id === h.requestId) || {}).area].filter(Boolean) }, title: 'บันทึกการซ่อม ' + (h.requestId || ''), text: [h.technician && ('ช่าง: ' + h.technician), h.afterStatus].filter(Boolean).join(' · ') });
    }
    return ev;
  }

  // ---------------------------------------------------------------- งานค้างเกิน 1 วัน
  // งานที่สถานะไม่เปลี่ยนเกิน 24 ชม. → เตือนผู้รับผิดชอบขั้นตอนนั้น (ซ้ำวันละครั้งจนกว่าสถานะจะเปลี่ยน)
  const STALE_KEY = 'mifs.notify.stale.v1';
  const STALE_MS = 24 * 3600 * 1000;
  const STALE_DONE = ['ซ่อมเสร็จ', 'ยกเลิก'];
  const apSt = (r, k) => (r.approvals && r.approvals[k] && r.approvals[k].status) || '';
  function staleAud(r) {
    const area = r.area ? [r.area] : [];
    if (r.status === 'รออนุมัติ') {
      if (apSt(r, 'qaRisk') !== 'approved' && apSt(r, 'qaRisk') !== 'rejected') return { roles: ['QA', 'Admin'], areas: area, who: 'QA' };
      if (apSt(r, 'safety') !== 'approved' && apSt(r, 'safety') !== 'rejected') return { roles: ['Safety'], areas: area, who: 'Safety' };
      return { roles: ['COO'], areas: [], who: 'COO (อนุมัติซ่อม)' };
    }
    if (r.status === 'รอตรวจรับงาน') return { roles: ['QA', 'Safety'], names: r.assignee ? [r.assignee] : [], areas: area, who: 'ผู้แจ้ง / QA / Safety' };
    if (!r.assignee) return { roles: ['Admin'], areas: [], who: 'แอดมิน (ยังไม่ได้มอบหมายช่าง)' };
    return { names: [r.assignee], roles: [], areas: [], who: 'ช่าง ' + r.assignee };
  }
  function checkStale(db) {
    try {
      const me = window.__currentUser;
      const reqs = (db && db.repairRequests) || [];
      if (!me || !reqs.length) return;
      const st = load(STALE_KEY, {});
      const now = Date.now();
      const keep = {};
      const out = [];
      for (const r of reqs) {
        if (!r || r.id == null || STALE_DONE.indexOf(r.status) >= 0) continue;
        const sig = [r.status, r.assignee, apSt(r, 'qaRisk'), apSt(r, 'safety'), apSt(r, 'qaApprove')].join('|');
        let e = st[r.id];
        if (!e || e.sig !== sig) {
          let base = now;
          if (!e) {
            const d = Date.parse((r.date || '') + 'T' + (r.time || '00:00'));
            const a = Date.parse(r.assignedAt || '');
            const s2 = Date.parse(r.statusAt || '');
            base = Math.max(isNaN(d) ? 0 : d, isNaN(a) ? 0 : a, isNaN(s2) ? 0 : s2) || now;
          }
          e = { sig: sig, since: base, last: 0 };
        }
        keep[r.id] = e;
        if (now - e.since < STALE_MS || now - e.last < STALE_MS) continue;
        const aud = staleAud(r);
        if (!forMe({ aud: aud, strict: true })) continue;
        e.last = now;
        const days = Math.floor((now - e.since) / 86400000);
        const what = [r.machineId, r.machineName].filter(Boolean).join(' ');
        const label = r.status === 'รออนุมัติ' ? 'รอประเมินความเสี่ยง' : r.status;
        out.push({ type: 'stale', reqId: String(r.id), aud: aud, strict: true,
          title: r.id + ' ค้างเกิน ' + (days >= 1 ? days + ' วัน' : '1 วัน'),
          text: what + ' · สถานะ "' + label + '" ยังไม่เปลี่ยน · รอ ' + aud.who + ' ดำเนินการ' });
      }
      save(STALE_KEY, keep);
      if (out.length) {
        push(out);
        try {
          if (document.hidden && window.Notification && Notification.permission === 'granted' && navigator.serviceWorker) {
            navigator.serviceWorker.ready.then(reg => reg.showNotification(out.length === 1 ? out[0].title : 'มีงานค้างเกิน 1 วัน ' + out.length + ' รายการ', { body: out[0].text, tag: 'mifs-stale' })).catch(() => {});
          }
        } catch (x) {}
      }
    } catch (x) {}
  }

  function push(events) {
    events = (events || []).filter(forMe);
    if (!events.length) return;
    const now = Date.now();
    const items = events.map((e, i) => ({ id: now + '-' + i + '-' + Math.random().toString(36).slice(2, 6), ts: now, read: false, ...e }));
    list = [...items, ...list].slice(0, MAX);
    emit();
    popup(items);
  }

  function popup(items) {
    try {
      const S = window.Swal;
      if (!S || (S.isVisible && S.isVisible())) return;       // never replace a dialog the user is working in
      const one = items.length === 1;
      S.fire({
        toast: true, position: 'top-end', icon: 'info', showConfirmButton: false, timer: 10000, timerProgressBar: true,
        title: one ? items[0].title : 'มีการแจ้งเตือนใหม่ ' + items.length + ' รายการ',
        text: (one ? items[0].text : items.slice(0, 2).map(x => x.title).join(' · ') + (items.length > 2 ? ' …' : '')) + '  (แตะเพื่อดูรายละเอียด)',
        // tap the toast → open that request's details
        didOpen: (el) => {
          el.style.cursor = 'pointer';
          el.addEventListener('click', () => { try { S.close(); } catch (e) {} window.dispatchEvent(new window.CustomEvent('mifs:open-req', { detail: { id: one ? items[0].reqId : null } })); });
        },
      });
    } catch (e) {}
  }

  const Notify = {
    list: () => list,
    unread,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },

    // Data arrived from the sheet: report what differs from what this device last knew.
    process(db) {
      const cur = snapshotOf(db);
      const prev = load(SNAP_KEY, null);
      save(SNAP_KEY, cur);
      if (!prev) return;                                       // first run on this device: just remember
      push(diff(prev, cur, db));
      window.__lastDb = db; checkStale(db);
    },
    // Change made on this device: remember it, do not notify.
    // The changes are also handed to Push so people with the page closed get a phone/PC notification.
    silent(db) {
      const prev = load(SNAP_KEY, null);                       // no baseline yet → the first sheet pull sets it
      if (!prev) return;
      const cur = snapshotOf(db);
      save(SNAP_KEY, cur);
      window.__lastDb = db;
      if (window.Push) { try { const ev = diff(prev, cur, db); if (ev.length) window.Push.queue(ev); } catch (e) {} }
    },
    // Same as silent() but for data that is NOT an own change (union merge): remember only.
    quiet(db) { window.__lastDb = db; if (load(SNAP_KEY, null)) save(SNAP_KEY, snapshotOf(db)); },

    // Registrations waiting for approval (shown to administrators only).
    onUsers(oldUsers, newUsers) {
      const me = window.__currentUser;
      if (!me || me.role !== 'Admin') return;
      const known = new Set((oldUsers || []).map(u => String(u.username)));
      const fresh = (newUsers || []).filter(u => u && u.status === 'pending' && !known.has(String(u.username)));
      push(fresh.map(u => ({ type: 'user', reqId: null, title: 'ผู้สมัครใช้งานใหม่', text: (u.name || u.username) + ' · รออนุมัติ' })));
    },

    markRead(id) { const n = list.find(x => x.id === id); if (n && !n.read) { n.read = true; emit(); } },
    markAllRead() { if (list.some(n => !n.read)) { list = list.map(n => ({ ...n, read: true })); emit(); } },
    clear() { list = []; emit(); },
  };
  window.Notify = Notify;
  setTimeout(() => { if (window.__lastDb) checkStale(window.__lastDb); }, 20000);
  setInterval(() => { if (window.__lastDb) checkStale(window.__lastDb); }, 30 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && window.__lastDb) checkStale(window.__lastDb); });
  updateTitle();

  // ---------------------------------------------------------------- UI
  const ago = (ts) => {
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 45) return 'เมื่อสักครู่';
    if (s < 3600) return Math.round(s / 60) + ' นาทีที่แล้ว';
    if (s < 86400) return Math.round(s / 3600) + ' ชั่วโมงที่แล้ว';
    return new Date(ts).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  };
  const ICON = { new: ['plus', '#38e0ff'], status: ['history', '#ffd580'], assign: ['user', '#8ad6ff'], approve: ['check', '#34e3a5'], reject: ['close', '#ff7a8a'], record: ['wrench', '#c7a6ff'], user: ['user', '#ffd580'], stale: ['history', '#ff9f43'] };

  function NotificationBell({ onNav }) {
    const [items, setItems] = React.useState(() => Notify.list());
    const [open, setOpen] = React.useState(false);
    const [, tick] = React.useState(0);
    const box = React.useRef(null);
    const panel = React.useRef(null);

    const [ps, setPs] = React.useState('off');
    const [pbusy, setPbusy] = React.useState(false);
    const refreshPs = () => { if (window.Push) window.Push.state().then(setPs); };
    React.useEffect(() => { refreshPs(); if (window.Push) window.Push.sync(); }, [open]);
    React.useEffect(() => {
      const f = (e) => { const id = e && e.detail && e.detail.id; if (id) { try { localStorage.setItem('mifs.track.open', id); } catch (x) {} } if (onNav) onNav('repair-track'); window.dispatchEvent(new window.CustomEvent('mifs:show-req')); };
      window.addEventListener('mifs:open-req', f); return () => window.removeEventListener('mifs:open-req', f);
    }, []);
    // Cold start from a tapped notification: push.js left the request id behind; open it once the app is up.
    React.useEffect(() => {
      let id = null; try { id = localStorage.getItem('mifs.track.open'); } catch (x) {}
      if (!id) return;
      if (onNav) onNav('repair-track');
      const ts = [300, 1500, 4000].map(ms => setTimeout(() => window.dispatchEvent(new window.CustomEvent('mifs:show-req')), ms));
      return () => ts.forEach(clearTimeout);
    }, []);
    const togglePush = async () => {
      if (!window.Push || pbusy) return;
      setPbusy(true);
      try {
        if (ps === 'on') await window.Push.disable(); else await window.Push.enable();
      } catch (e) { window.Swal && window.Swal.fire({ icon: 'warning', title: 'เปิดแจ้งเตือนไม่สำเร็จ', text: String(e.message || e) }); }
      setPbusy(false); refreshPs();
    };
    React.useEffect(() => Notify.subscribe(l => setItems([...l])), []);
    React.useEffect(() => { const t = setInterval(() => tick(n => n + 1), 60000); return () => clearInterval(t); }, []);
    React.useEffect(() => {
      if (!open) return;
      const away = (e) => { if (box.current && !box.current.contains(e.target) && !(panel.current && panel.current.contains(e.target))) setOpen(false); };
      document.addEventListener('mousedown', away);
      return () => document.removeEventListener('mousedown', away);
    }, [open]);

    // The panel is drawn on <body> with fixed coordinates, so it always stays inside the screen (phones too).
    const place = () => {
      const r = box.current ? box.current.getBoundingClientRect() : { bottom: 56, right: window.innerWidth };
      const w = Math.min(window.innerWidth - 16, 390);
      return { position: 'fixed', top: r.bottom + 8, left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)), width: w };
    };
    const n = items.filter(x => !x.read).length;
    const go = (it) => {
      Notify.markRead(it.id); setOpen(false);
      if (it.type === 'user') { if (onNav) onNav('admin'); return; }
      if (it.reqId) { try { localStorage.setItem('mifs.track.open', it.reqId); } catch (x) {} }
      if (onNav) onNav('repair-track');
      window.dispatchEvent(new window.CustomEvent('mifs:show-req'));
    };
    const I = window.Icon || (() => null);

    return (
      <div ref={box} style={{ position: 'relative' }}>
        <button className="btn btn-ghost btn-sm" onClick={() => setOpen(o => !o)} aria-label="การแจ้งเตือน" title="การแจ้งเตือน" style={{ position: 'relative' }}>
          <I name="bell" size={17} />
          {n > 0 && (
            <span style={{ position: 'absolute', top: -6, right: -6, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9, background: '#ff4d6a', color: '#fff', fontSize: 11, fontWeight: 700, lineHeight: '18px', textAlign: 'center' }}>
              {n > 99 ? '99+' : n}
            </span>
          )}
        </button>
        {open && ReactDOM.createPortal(
          <div ref={panel} style={{ ...place(), maxHeight: '70vh', overflow: 'auto', zIndex: 1000, borderRadius: 16, background: 'rgba(10,20,50,0.98)', border: '1px solid var(--line)', boxShadow: '0 20px 50px -15px rgba(0,0,0,0.7)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderBottom: '1px solid var(--line)', position: 'sticky', top: 0, background: 'rgba(10,20,50,0.98)' }}>
              <b style={{ flex: 1 }}>การแจ้งเตือน{n > 0 ? ' (' + n + ' ใหม่)' : ''}</b>
              <button className="btn btn-ghost btn-sm" onClick={() => Notify.markAllRead()} disabled={!n}>อ่านทั้งหมด</button>
              <button className="btn btn-ghost btn-sm" onClick={() => Notify.clear()} disabled={!items.length}>ล้าง</button>
            </div>
            {ps !== 'unsupported' && (
              <div style={{ padding: '9px 14px', borderBottom: '1px solid var(--line)', fontSize: '0.8rem', color: 'var(--ink-dim)', display: 'flex', alignItems: 'center', gap: 8 }}>
                {ps === 'ios-install' && <span style={{ flex: 1 }}>บน iPhone/iPad: กดแชร์ → "เพิ่มลงในหน้าจอโฮม" แล้วเปิดจากไอคอนนั้น จึงจะเปิดแจ้งเตือนได้</span>}
                {ps === 'blocked' && <span style={{ flex: 1 }}>เบราว์เซอร์บล็อกการแจ้งเตือนไว้ — เปิดสิทธิ์ที่ไอคอนกุญแจข้างช่อง URL</span>}
                {(ps === 'on' || ps === 'off') && <>
                  <span style={{ flex: 1 }}>{ps === 'on' ? '🔔 เครื่องนี้รับแจ้งเตือนแม้ปิดเว็บ' : 'รับแจ้งเตือนแม้ปิดเว็บ'}</span>
                  <button className="btn btn-sm btn-ghost" onClick={togglePush} disabled={pbusy}>{pbusy ? '…' : ps === 'on' ? 'ปิด' : 'เปิด'}</button>
                </>}
              </div>
            )}
            {items.length === 0 && (
              <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--ink-faint)', fontSize: '0.9rem' }}>ยังไม่มีการแจ้งเตือน</div>
            )}
            {items.map(it => {
              const [ic, col] = ICON[it.type] || ICON.status;
              return (
                <div key={it.id} onClick={() => go(it)}
                     style={{ display: 'flex', gap: 10, padding: '10px 14px', cursor: 'pointer', borderBottom: '1px solid rgba(255,255,255,0.05)', background: it.read ? 'transparent' : 'rgba(56,224,255,0.07)' }}>
                  <span style={{ flex: 'none', width: 30, height: 30, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.06)', color: col }}>
                    <I name={ic} size={15} />
                  </span>
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span style={{ display: 'block', fontWeight: it.read ? 500 : 700, fontSize: '0.88rem' }}>{it.title}</span>
                    {it.text && <span style={{ display: 'block', fontSize: '0.8rem', color: 'var(--ink-dim)', overflowWrap: 'anywhere' }}>{it.text}</span>}
                    <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--ink-faint)', marginTop: 2 }}>{ago(it.ts)}</span>
                  </span>
                  {!it.read && <span style={{ flex: 'none', width: 8, height: 8, borderRadius: 4, background: '#38e0ff', marginTop: 6 }} />}
                </div>
              );
            })}
          </div>, document.body
        )}
      </div>
    );
  }
  window.NotificationBell = NotificationBell;
})();
