// Web Push (notifications that arrive even when the page is closed).
// Browser side: registers the service worker, subscribes this device, stores the
// subscription in the sheet tab "PushSubs", and asks the server (/api/push) to send
// a push after a change made on this device has reached the sheet.
(function () {
  const API = (/\.(netlify\.app|pages\.dev)$/.test(location.hostname) || location.hostname === 'localhost' ? '' : 'https://maintenance-ifs.netlify.app') + '/api/push';
  const FLAG = 'mifs.push.on', OUTBOX = 'mifs.push.out.v1', OFFUNTIL = 'mifs.push.offuntil';
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  const b64uToBytes = (s) => { const p = '='.repeat((4 - s.length % 4) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  const bytesToB64u = (buf) => btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  async function subId(endpoint) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
    return Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  }

  async function config() {
    try { const r = await fetch(API, { cache: 'no-store' }); return await r.json(); } catch (e) { return { ok: false, configured: false }; }
  }
  const swReg = () => navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready);

  async function saveSub(sub) {
    const j = sub.toJSON();
    const me = window.__currentUser || {};
    const row = { id: await subId(sub.endpoint), endpoint: sub.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
                  username: me.username || '', role: me.role || '', ua: navigator.userAgent.slice(0, 120), _updatedAt: new Date().toISOString() };
    const r = await window.Api.upsertMany('PushSubs', 'id', [row]);
    if (!(r && r.ok)) throw new Error((r && r.error) || 'บันทึกการสมัครรับแจ้งเตือนไม่สำเร็จ');
    save('mifs.push.user', row.username);
    try { localStorage.setItem('mifs.push.sub', row.id); } catch (e) {}     // sent with every save so this device is not notified of its own change
    return row;
  }

  const Push = {
    supported,
    // → 'unsupported' | 'ios-install' | 'blocked' | 'on' | 'off'
    async state() {
      if (!supported()) return isIOS() && !standalone() ? 'ios-install' : 'unsupported';
      if (Notification.permission === 'denied') return 'blocked';
      if (Notification.permission !== 'granted' || !load(FLAG, false)) return 'off';
      try { const reg = await navigator.serviceWorker.getRegistration(); return reg && await reg.pushManager.getSubscription() ? 'on' : 'off'; } catch (e) { return 'off'; }
    },
    // Must be called from a click (permission prompt).
    async enable() {
      if (!supported()) throw new Error('เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือนแบบ Push');
      const cfg = await config();
      if (!cfg.configured || !cfg.publicKey) throw new Error('เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า Push (ผู้ดูแลต้องใส่ VAPID_PRIVATE ใน Netlify)');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('ยังไม่ได้อนุญาตการแจ้งเตือนในเบราว์เซอร์');
      const reg = await swReg();
      let sub = await reg.pushManager.getSubscription();
      if (sub) {                                           // key changed on the server → resubscribe
        const cur = sub.options && sub.options.applicationServerKey;
        if (cur && bytesToB64u(cur) !== cfg.publicKey) { await sub.unsubscribe(); sub = null; }
      }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(cfg.publicKey) });
      await saveSub(sub);
      save(FLAG, true);
      try { localStorage.removeItem(OFFUNTIL); } catch (e) {}
      return true;
    },
    async disable() {
      save(FLAG, false);
      try { localStorage.removeItem('mifs.push.sub'); } catch (e) {}
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = reg && await reg.pushManager.getSubscription();
        if (sub) { const id = await subId(sub.endpoint); await sub.unsubscribe(); await window.Api.removeMany('PushSubs', 'id', [id]); }
      } catch (e) {}
    },
    // Keep the stored row current (e.g. a different person logged in on this device).
    async sync() {
      if (!load(FLAG, false) || !supported() || Notification.permission !== 'granted') return;
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = reg && await reg.pushManager.getSubscription();
        const me = (window.__currentUser && window.__currentUser.username) || '';
        if (sub && load('mifs.push.user', null) !== me) await saveSub(sub);
      } catch (e) {}
    },

    // ผู้ดูแลระบบ: ทดสอบการแจ้งเตือน (mode = preview | self | send)
    async test(p) {
      const me = window.__currentUser || {};
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...p, test: true, actor: me.username || '' }) });
      return await r.json();
    },

    // Events from Notify (own changes). Sent once the sheet has them.
    // (The Apps Script now sends the push itself right after the sheet is written, so this does nothing.)
    queue(events) {
      return;
      const out = load(OUTBOX, []);
      for (const e of events || []) {
        if (!e || !e.reqId || e.type === 'user') continue;
        out.push({ kind: e.type, id: String(e.reqId), st: e.st, k: e.k, t: Date.now() });
      }
      save(OUTBOX, out.slice(-30));
      setTimeout(() => Push.flushOut(), 2500);
    },
    async flushOut() {
      if (Date.now() < load(OFFUNTIL, 0)) return;
      let out = load(OUTBOX, []).filter(e => Date.now() - e.t < 5 * 60 * 1000);
      if (!out.length) { save(OUTBOX, []); return; }
      const C = window.Cloud;
      if (C && C.pending && C.pending() > 0) return;       // wait until the sheet has the change
      save(OUTBOX, []);
      const me = window.__currentUser || {};
      try {
        const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ actor: me.username || '', events: out.map(({ kind, id, st, k }) => ({ kind, id, st, k })) }) });
        const j = await r.json();
        if (j && j.configured === false) save(OFFUNTIL, Date.now() + 3600 * 1000);   // not set up on the server: stop trying for a while
      } catch (e) {}
    },
  };
  window.Push = Push;

  const kick = () => { if (load(OUTBOX, []).length) Push.flushOut(); };
  const hook = () => { if (window.Cloud && window.Cloud.onChange) window.Cloud.onChange(kick); else setTimeout(hook, 1000); };
  hook();
  setInterval(kick, 15000);

  if (supported()) navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'open-req') window.dispatchEvent(new window.CustomEvent('mifs:open-req', { detail: { id: e.data.reqId } }));
  });
  // App was closed and opened by tapping a notification: ?req=<id>
  try {
    const q = new URLSearchParams(location.search).get('req');
    if (q) { localStorage.setItem('mifs.track.open', q); history.replaceState(null, '', location.pathname); }   // the app opens it as soon as it has started
  } catch (e) {}
  if (supported() && load(FLAG, false)) setTimeout(() => navigator.serviceWorker.register('sw.js').catch(() => {}), 3000);
})();
