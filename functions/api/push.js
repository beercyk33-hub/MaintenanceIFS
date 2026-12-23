// Web Push sender for Cloudflare Pages Functions (WebCrypto only, no npm).
// Ported from netlify/functions/push.mjs — same behaviour, same message rules.
//
//   GET  /api/push   -> { ok, configured, publicKey }   (the app uses this to subscribe)
//   POST /api/push   -> body { actorSub, events:[{kind,id,st?,k?}] }
//
// Secret (Cloudflare Pages -> Settings -> Variables and Secrets):  VAPID_PRIVATE  (base64url, 32 bytes)
// Optional: VAPID_PUBLIC (defaults to the public key already used by the app), SITE_URL, VAPID_SUBJECT, APPS_URL, SHEET_ID.
// Subscriptions live in the Google Sheet tab "PushSubs".
const DEFAULT_PUBLIC = 'BJgGrrw7HMUyiT4Fr4O0e62ONvzkIBFOMFVCAhmFuAtN8Lt9EEAYWT5JgnZTPRC7NxWT_LbdnpACtR9z0Lf3H9I';
let APPS_URL, SHEET_ID, SITE, SUBJECT;
function initEnv(env, req) {
  APPS_URL = env.APPS_URL || 'https://script.google.com/macros/s/AKfycbzsna97LcJIVdjBn7OOPoRQUON4PclEZWF8M9rq1UyZ02FIVDqx2JntHHh5kJUXsR5_lQ/exec';
  SHEET_ID = env.SHEET_ID || '1fA1Zi81Pf1o8RNZxPxojbqIwv1Yq6L_FcEg07sIcJFE';
  SITE = env.SITE_URL || (new URL(req.url).origin + '/');
  SUBJECT = env.VAPID_SUBJECT || SITE;
}
const FRESH_MS = 30 * 60 * 1000;           // a change older than this is not announced
const MAX_SENDS = 40;                      // Workers free plan: 50 subrequests per call (sheet reads use a few)
const APPR = { qaRisk: 'QA', safety: 'Safety', qaApprove: 'QA อนุมัติซ่อม' };
const NEXT = { qaRisk: 'Safety', safety: 'QA' };   // QA / Safety ประเมินก่อน-หลังก็ได้
function bothAssessed(row) {
  let ap = {};
  try { ap = JSON.parse(row.approvals || '{}') || {}; } catch (e) {}
  return !!(ap.qaRisk && ap.qaRisk.status === 'approved' && ap.safety && ap.safety.status === 'approved');
}   // approval order (QA -> Safety)

const te = new TextEncoder();
const b64u = (buf) => { const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = (s) => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };

/* ------------------------------------------------------------------ VAPID */
async function vapidKeys(privateB64u, publicB64u) {
  const d = unb64u(privateB64u);
  if (d.length !== 32) throw new Error('VAPID_PRIVATE must be 32 bytes (base64url)');
  const pub = unb64u(publicB64u);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID_PUBLIC must be a 65-byte uncompressed P-256 key');
  const key = await crypto.subtle.importKey('jwk',
    { kty: 'EC', crv: 'P-256', d: b64u(d), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return { publicKey: b64u(pub), key, jwt: new Map() };
}

async function vapidHeader(endpoint, keys) {
  const aud = new URL(endpoint).origin;
  let tok = keys.jwt.get(aud);                      // one signature per push service per call (saves CPU)
  if (!tok) {
    const head = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const claims = b64u(te.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT })));
    const data = head + '.' + claims;
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.key, te.encode(data)));   // already IEEE P1363 (r||s)
    tok = data + '.' + b64u(sig);
    keys.jwt.set(aud, tok);
  }
  return 'vapid t=' + tok + ', k=' + keys.publicKey;
}

/* ------------------------------------------- RFC 8291 payload encryption */
async function hkdf(ikm, salt, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
let EPH = null;   // one ephemeral ECDH key pair per call
async function encryptPayload(sub, payload) {
  const uaPublic = unb64u(sub.p256dh);
  const authSecret = unb64u(sub.auth);
  if (!EPH) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    EPH = { priv: kp.privateKey, pub: new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)) };
  }
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, EPH.priv, 256));
  const keyInfo = concat(te.encode('WebPush: info\0'), uaPublic, EPH.pub);
  const ikm = await hkdf(shared, authSecret, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(ikm, salt, te.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(te.encode(payload), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]);        // record size 4096 (big endian)
  return concat(salt, rs, new Uint8Array([EPH.pub.length]), EPH.pub, ct);
}

async function sendOne(sub, payload, keys) {
  const t0 = Date.now();
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(sub.endpoint, keys),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body: await encryptPayload(sub, payload),
  });
  console.log('push', new URL(sub.endpoint).host, res.status, (Date.now() - t0) + 'ms');
  return res.status;
}

/* ------------------------------------------------------------------ sheet */
async function sheetList(sheet) {
  const u = APPS_URL + '?' + new URLSearchParams({ sheetId: SHEET_ID, action: 'list', sheet });
  const r = await fetch(u, { redirect: 'follow' });
  const j = await r.json();
  return j && j.ok && Array.isArray(j.data) ? j.data : [];
}
async function sheetRemove(sheet, keys) {
  if (!keys.length) return;
  try {
    await fetch(APPS_URL, {
      method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ sheetId: SHEET_ID, action: 'removeMany', payload: { sheet, keyField: 'id', keys } }),
    });
  } catch (e) {}
}

/* ---------------------------------------------------------------- message */
function buildMessage(ev, row) {
  const id = String(row.id);
  const what = [row.machineId, row.machineName].filter(Boolean).join(' ');
  const sym = row.symptom ? ' · ' + String(row.symptom).slice(0, 60) : '';
  switch (ev.kind) {
    case 'new':    return { title: 'ใบแจ้งซ่อมใหม่ ' + id, body: what + sym + (row.urgency ? ' (' + row.urgency + ')' : '') + (row.assignee ? ' · รอช่าง ' + row.assignee + ' ประเมินหน้างาน' : ' · รอแอดมินมอบหมายช่าง') };
    case 'status':
      if (ev.st === 'รออนุมัติ') return { title: id + ' รอ QA / Safety ประเมินความเสี่ยง', body: what + (row.assignee ? ' · ช่าง ' + row.assignee + ' ประเมินแล้ว' : '') + ' · รอประเมินความเสี่ยงและอนุมัติ' };
      if (ev.st === 'รอรับงาน') return { title: id + ' QA อนุมัติซ่อมแล้ว', body: what + (row.assignee ? ' · ช่าง ' + row.assignee : '') + ' · เข้าซ่อมและบันทึกการซ่อมได้' };
      if (ev.st === 'รอตรวจรับงาน') return { title: id + ' ซ่อมเสร็จ รอตรวจรับงาน', body: what + ' · ช่างซ่อมเสร็จแล้ว รอผู้แจ้งซ่อม / QA / Safety ตรวจรับงาน' };
      return { title: id + ' เปลี่ยนสถานะ', body: (what ? what + ' → ' : '') + (row.status || '') };
    case 'assign': {
      let tf = null;
      try { const t = typeof row.transfer === 'string' ? JSON.parse(row.transfer) : row.transfer; if (t && t.to === row.assignee) tf = t; } catch (e) {}
      if (tf) return { title: id + ' โอนงานให้ ' + (row.assignee || '-'), body: what + ' · โอนจาก ' + (tf.from || '-') + (tf.by ? ' (โดย ' + tf.by + ')' : '') + ' ให้รับงานต่อ' };
      return { title: id + ' มอบหมายงานให้ ' + (row.assignee || '-'), body: what + ' · ให้ตรวจเช็คและประเมินแนวทางซ่อม' };
    }
    case 'approve': return { title: id + ' · ' + APPR[ev.k] + ' อนุมัติแล้ว', body: what + (ev.k !== 'qaApprove' && bothAssessed(row) ? ' · ประเมินครบแล้ว ส่งต่อให้ QA กดอนุมัติซ่อม' : NEXT[ev.k] ? ' · รอ ' + NEXT[ev.k] + ' ประเมิน' : ' · อนุมัติครบแล้ว ช่างเข้าซ่อมและบันทึกการซ่อมได้') };
    case 'reject': return { title: id + ' · ' + APPR[ev.k] + ' ไม่อนุมัติ', body: what + ' · ให้ช่างแก้ไขแล้วส่งใหม่' };
    case 'record': return { title: 'บันทึกการซ่อม ' + id, body: what };
    default: return null;
  }
}
// ใครควรได้รับแจ้ง (Admin ได้ทุกเรื่อง): แจ้งใหม่ → แอดมิน, มอบหมาย → ช่าง, ช่างประเมินแล้ว → QA, QA อนุมัติ → Safety, Safety อนุมัติ/ปฏิเสธ → ช่าง
const strip = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ|Mr\.?|Mrs\.?|Ms\.?)\s*/i, '').trim();
const firstWord = (x) => strip(x).split(/\s+/)[0];
const sameName = (a, b) => !!a && !!b && (a === b || (firstWord(a) && firstWord(a) === firstWord(b)));
const AREA_RULES = [
  [/ผลิต|production|prp|prc|prb|uht|(^|[^a-z])pd([^a-z]|$)/, ['PRP', 'PRC', 'PRB', 'UHT']],
  [/จัดซื้อ|purchas|(^|[^a-z])pur([^a-z]|$)/, ['จัดซื้อ/ขนส่ง']],
  [/wh|คลัง|warehouse/, ['WH']],
  [/qa|qc|คุณภาพ|quality/, ['QC', 'QA', 'QC Line', 'QC Lab micro', 'QC WH']],
  [/hr|บุคคล/, ['HR']],
  [/r&d|rnd|rd|วิจัย/, ['RD']],
  [/acc|บัญชี|account/, ['ACC']],
  [/office|ออฟฟิศ|สำนักงาน/, ['OFFICE', 'Office']],
  [/safety|saf|she|ความปลอดภัย/, ['SHE', 'Saf']],
  [/env|สิ่งแวดล้อม/, ['Env']],
  [/eng|วิศวกรรม|ซ่อมบำรุง/, ['Eng']],
];
function deptAreas(dept) {
  const d = String(dept || '').toLowerCase().replace(/\s+/g, '');
  if (!d) return null;
  for (const [re, areas] of AREA_RULES) if (re.test(d)) return areas;
  return null;
}
function audienceOf(ev, row) {
  const a = row.assignee || '';
  const ar = [String(row.area || '')].filter(Boolean);
  switch (ev.kind) {
    case 'assign': return { roles: ['Admin'], names: [a], areas: ar };
    case 'status':
      if (ev.st === 'รออนุมัติ') return { roles: ['Admin', 'QA', 'Safety'] };
      if (ev.st === 'รอตรวจรับงาน') return { roles: ['Admin', 'QA', 'Safety'], names: [a], areas: ar };
      if (ev.st === 'ถูกปฏิเสธ' || ev.st === 'รอรับงาน') return { roles: ['Admin'], names: [a], areas: ar };
      return { roles: ['Admin'], areas: ar };
    case 'approve':
      if (ev.k === 'qaApprove') return { roles: ['Admin'], names: [a] };
      return bothAssessed(row) ? { roles: ['Admin', 'QA'] } : { roles: ['Admin', ev.k === 'qaRisk' ? 'Safety' : 'QA'] };
    case 'reject': return { roles: ['Admin'], names: [a] };
    default: return { roles: ['Admin'], areas: ar };
  }
}
function checkEvent(ev, row) {
  if (!ev || typeof ev.id !== 'string' || !row) return false;
  const fresh = Date.now() - new Date(row._updatedAt).getTime() < FRESH_MS;
  if (!fresh) return false;
  if (ev.kind === 'status') return String(row.status) === String(ev.st);
  if (ev.kind === 'approve' || ev.kind === 'reject') return Object.hasOwn(APPR, ev.k);
  return ['new', 'assign', 'record'].includes(ev.kind);
}

/* ---------------------------------------------------------------- handler */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store',
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export async function onRequest(context) {
  const req = context.request, env = context.env;
  initEnv(env, req);
  EPH = null;
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  let keys = null;
  try { if (env.VAPID_PRIVATE) keys = await vapidKeys(env.VAPID_PRIVATE.trim(), (env.VAPID_PUBLIC || DEFAULT_PUBLIC).trim()); } catch (e) { return json({ ok: false, configured: false, error: String(e.message) }); }

  if (req.method === 'GET') return json({ ok: true, configured: !!keys, publicKey: keys ? keys.publicKey : null });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  if (!keys) return json({ ok: false, configured: false, error: 'VAPID_PRIVATE not set' });

  let body;
  try { body = await req.json(); } catch (e) { return json({ ok: false, error: 'bad json' }, 400); }
  const TEST = !!body.test;
  const actorSub = TEST ? '' : String(body.actorSub || '');          // the device that made the change does not need to be told
  const events = TEST ? [{ kind: String(body.kind || 'new'), st: String(body.st || ''), k: String(body.k || 'qaRisk'), id: 'TEST' }] : (Array.isArray(body.events) ? body.events : []).slice(0, 6);
  if (!events.length) return json({ ok: true, sent: 0 });

  const [reqRows, subRows] = await Promise.all([sheetList('RepairRequests'), sheetList('PushSubs')]);
  const byId = new Map(reqRows.map(r => [String(r.id), r]));
  const msgs = [];
  const safetyDone = new Set(events.filter(e => e && e.kind === 'approve' && e.k === 'safety').map(e => String(e.id)));
  for (const ev of events) {
    const row = TEST ? { id: 'TEST', area: String(body.area || ''), assignee: String(body.assignee || ''), machineId: 'ทดสอบ', machineName: 'ระบบแจ้งเตือน', symptom: 'ข้อความทดสอบ', status: String(body.st || ''), approvals: '{}', urgency: '' } : byId.get(String(ev && ev.id));
    if (!TEST && !checkEvent(ev, row)) continue;
    // เหตุการณ์ "มอบหมาย" / "Safety อนุมัติ" แจ้งไปแล้ว ไม่แจ้งสถานะซ้ำ
    if (ev.kind === 'status' && ev.st === 'รอประเมิน') continue;
    const m0 = buildMessage(ev, row);
    const m = m0 && TEST ? { ...m0, title: '[ทดสอบ] ' + m0.title } : m0;
    if (m) msgs.push({ ...m, reqId: String(row.id), kind: ev.kind, area: String(row.area || ''), assignee: String(row.assignee || ''), aud: audienceOf(ev, row) });
  }
  const targets = subRows.filter(s => s.endpoint && s.p256dh && s.auth && String(s.id) !== actorSub).slice(0, 300);
  if (!msgs.length || !targets.length) return json({ ok: true, sent: 0, events: msgs.length, subs: targets.length });
  // ใบแจ้งซ่อมใหม่ → แจ้งช่างที่รับผิดชอบพื้นที่นั้นโดยตรง (นอกจากแอดมิน)
  if (msgs.some(m => m.kind === 'new')) {
    let techRows = [];
    try { techRows = await sheetList('Technicians'); } catch (e) {}
    const techs = techRows.map(t => {
      let o = t || {};
      try { if (o._json) o = { ...o, ...JSON.parse(o._json) }; } catch (e) {}
      let a = o.areas;
      if (typeof a === 'string') { try { const j = JSON.parse(a); a = Array.isArray(j) ? j : a.split(','); } catch (e) { a = a.split(','); } }
      return { name: String(o.name || ''), areas: (Array.isArray(a) ? a : []).map(x => String(x).trim()).filter(Boolean) };
    });
    for (const m of msgs) {
      if (m.kind === 'new') m.aud = { roles: ['Admin'], names: m.assignee ? [m.assignee] : techs.filter(t => t.name && t.areas.includes(m.area)).map(t => t.name), areas: [m.area] };
    }
  }
  // ชื่อผู้ใช้ → ชื่อจริง (ไว้จับคู่กับช่างผู้รับผิดชอบ)
  const nameOf = new Map();
  const deptOf = new Map();
  const roleU = new Map();
  if (TEST || msgs.some(m => m.aud && ((m.aud.names && m.aud.names.some(Boolean)) || (m.aud.areas && m.aud.areas.length)))) {
    try { for (const u of await sheetList('Users')) { const k = String(u.username || '').toLowerCase(); nameOf.set(k, String(u.name || '')); deptOf.set(k, String(u.department || '')); roleU.set(k, String(u.role || '')); } } catch (e) {}
  }
  const pick = (m) => targets.filter(s => s.role === 'Admin'
    || ((m.aud && m.aud.roles) || []).includes(s.role)
    || ((m.aud && m.aud.names) || []).some(n => sameName(n, nameOf.get(String(s.username || '').toLowerCase())))
    || (['Reporter', 'DeptManager', 'QA', 'Safety'].includes(s.role) && ((m.aud && m.aud.areas) || []).some(x => (deptAreas(deptOf.get(String(s.username || '').toLowerCase())) || []).includes(x))));

  let OVERRIDE = null;
  if (TEST) {
    const me = String(body.actor || '').toLowerCase();
    if (roleU.get(me) !== 'Admin') return json({ ok: false, error: 'ต้องเป็น Admin เท่านั้น' }, 403);
    const m = msgs[0];
    if (!m) return json({ ok: false, error: 'สร้างข้อความทดสอบไม่ได้' });
    const mode = String(body.mode || 'preview');
    const list = mode === 'self' ? targets.filter(s => String(s.username || '').toLowerCase() === me) : pick(m);
    if (mode === 'preview') return json({ ok: true, mode, title: m.title, body: m.body, devices: list.length, recips: list.map(s => ({ username: String(s.username || ''), role: String(s.role || ''), dept: deptOf.get(String(s.username || '').toLowerCase()) || '' })) });
    msgs.length = 0; msgs.push(m); OVERRIDE = list;
  }
  const dead = [];
  let sent = 0, budget = MAX_SENDS;
  const stats = {};
  for (const m of msgs) {
    const payload = JSON.stringify({ title: m.title, body: m.body, tag: 'req-' + m.reqId, url: SITE, reqId: m.reqId });
    await Promise.all((OVERRIDE || pick(m)).slice(0, Math.max(0, budget)).map(async (s) => {
      budget--;
      try {
        const st = await sendOne(s, payload, keys).catch(e => { const k = 'err:' + String(e.message).slice(0, 80); stats[k] = (stats[k] || 0) + 1; return 0; });
        if (st === 404 || st === 410) dead.push(String(s.id));
        else if (st >= 200 && st < 300) sent++;
        stats[st] = (stats[st] || 0) + 1;
      } catch (e) {}
    }));
  }
  await sheetRemove('PushSubs', [...new Set(dead)]);
  return json({ ok: true, sent, events: msgs.length, subs: targets.length, removed: dead.length, stats });
}
