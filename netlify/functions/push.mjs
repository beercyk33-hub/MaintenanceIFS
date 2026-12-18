// Web Push sender (no npm dependencies — uses Node's built-in crypto).
//
//   GET  /api/push   → { ok, configured, publicKey }   (the app uses this to subscribe)
//   POST /api/push   → body { actorSub, events:[{kind,id,st?,k?}] }   (called by the Apps Script after each change)
//
// Needs ONE environment variable on Netlify:  VAPID_PRIVATE  (base64url, 32 bytes).
// The function never trusts text from the browser: it re-reads the repair request from
// the Google Sheet, checks that the change really happened a moment ago, and builds
// the message itself. Subscriptions live in the sheet tab "PushSubs".
import crypto from 'node:crypto';

const APPS_URL = process.env.APPS_URL ||
  'https://script.google.com/macros/s/AKfycbzsna97LcJIVdjBn7OOPoRQUON4PclEZWF8M9rq1UyZ02FIVDqx2JntHHh5kJUXsR5_lQ/exec';
const SHEET_ID = process.env.SHEET_ID || '1fA1Zi81Pf1o8RNZxPxojbqIwv1Yq6L_FcEg07sIcJFE';
const SITE = process.env.SITE_URL || 'https://maintenance-ifs.netlify.app/';
const SUBJECT = process.env.VAPID_SUBJECT || SITE;       // a https:// URL or mailto: address
const FRESH_MS = 30 * 60 * 1000;           // a change older than this is not announced
const APPR = { qaRisk: 'QA', safety: 'Safety' };
const NEXT = { qaRisk: 'Safety' };   // approval order (QA → Safety)

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');

/* ------------------------------------------------------------------ VAPID */
export function vapidKeys(privateB64u) {
  const d = unb64u(privateB64u);
  if (d.length !== 32) throw new Error('VAPID_PRIVATE must be 32 bytes (base64url)');
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(d);
  const pub = ecdh.getPublicKey();                       // 65 bytes, uncompressed
  const keyObject = crypto.createPrivateKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', d: b64u(d), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
  });
  return { publicKey: b64u(pub), keyObject };
}

function vapidHeader(endpoint, keys) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT }));
  const data = head + '.' + claims;
  const sig = crypto.sign('sha256', Buffer.from(data), { key: keys.keyObject, dsaEncoding: 'ieee-p1363' });
  return 'vapid t=' + data + '.' + b64u(sig) + ', k=' + keys.publicKey;
}

/* ------------------------------------------- RFC 8291 payload encryption */
export function encryptPayload(sub, payload) {
  const uaPublic = unb64u(sub.p256dh);
  const authSecret = unb64u(sub.auth);
  const as = crypto.createECDH('prime256v1');
  as.generateKeys();
  const asPublic = as.getPublicKey();
  const shared = as.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const enc = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, enc]);
}

async function sendOne(sub, payload, keys) {
  const t0 = Date.now();
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: vapidHeader(sub.endpoint, keys),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body: encryptPayload(sub, payload),
  });
  console.log('push', new URL(sub.endpoint).host, res.status, (Date.now() - t0) + 'ms');   // visible in Netlify → Functions → push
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
export function buildMessage(ev, row) {
  const id = String(row.id);
  const what = [row.machineId, row.machineName].filter(Boolean).join(' ');
  const sym = row.symptom ? ' · ' + String(row.symptom).slice(0, 60) : '';
  switch (ev.kind) {
    case 'new':    return { title: 'ใบแจ้งซ่อมใหม่ ' + id, body: what + sym + (row.urgency ? ' (' + row.urgency + ')' : '') + (row.assignee ? ' · รอช่าง ' + row.assignee + ' ประเมินหน้างาน' : ' · รอแอดมินมอบหมายช่าง') };
    case 'status':
      if (ev.st === 'รออนุมัติ') return { title: id + ' รอ QA ประเมินความเสี่ยง', body: what + (row.assignee ? ' · ช่าง ' + row.assignee + ' ประเมินแล้ว' : '') + ' · รอประเมินความเสี่ยงและอนุมัติ' };
      if (ev.st === 'รอตรวจรับงาน') return { title: id + ' ซ่อมเสร็จ รอตรวจรับงาน', body: what + ' · ช่างซ่อมเสร็จแล้ว รอผู้แจ้งซ่อม / QA / Safety ตรวจรับงาน' };
      return { title: id + ' เปลี่ยนสถานะ', body: (what ? what + ' → ' : '') + (row.status || '') };
    case 'assign': return { title: id + ' มอบหมายงานให้ ' + (row.assignee || '-'), body: what + ' · ให้ตรวจเช็คและประเมินแนวทางซ่อม' };
    case 'approve': return { title: id + ' · ' + APPR[ev.k] + ' อนุมัติแล้ว', body: what + (NEXT[ev.k] ? ' · ส่งต่อให้ ' + NEXT[ev.k] + ' ประเมิน/อนุมัติ' : ' · อนุมัติครบแล้ว ช่างเข้าซ่อมและบันทึกการซ่อมได้') };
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
  [/wh|คลัง|warehouse/, ['WH']],
  [/qa|qc|คุณภาพ|quality/, ['QC', 'QA']],
  [/hr|บุคคล/, ['HR']],
  [/r&d|rnd|rd|วิจัย/, ['RD']],
  [/acc|บัญชี|account/, ['ACC']],
  [/office|ออฟฟิศ|สำนักงาน/, ['OFFICE', 'Office']],
  [/safety|saf|she|ความปลอดภัย/, ['SHE', 'Saf']],
  [/env|สิ่งแวดล้อม/, ['Env']],
  [/eng|วิศวกรรม|ซ่อมบำรุง/, ['Eng']],
];
export function deptAreas(dept) {
  const d = String(dept || '').toLowerCase().replace(/\s+/g, '');
  if (!d) return null;
  for (const [re, areas] of AREA_RULES) if (re.test(d)) return areas;
  return null;
}
export function audienceOf(ev, row) {
  const a = row.assignee || '';
  const ar = [String(row.area || '')].filter(Boolean);
  switch (ev.kind) {
    case 'assign': return { roles: ['Admin'], names: [a], areas: ar };
    case 'status':
      if (ev.st === 'รออนุมัติ') return { roles: ['Admin', 'QA'] };
      if (ev.st === 'รอตรวจรับงาน') return { roles: ['Admin', 'QA', 'Safety'], names: [a], areas: ar };
      if (ev.st === 'ถูกปฏิเสธ' || ev.st === 'รอรับงาน') return { roles: ['Admin'], names: [a], areas: ar };
      return { roles: ['Admin'], areas: ar };
    case 'approve': return ev.k === 'qaRisk' ? { roles: ['Admin', 'Safety'] } : { roles: ['Admin'], names: [a] };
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

export default async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  let keys = null;
  try { if (process.env.VAPID_PRIVATE) keys = vapidKeys(process.env.VAPID_PRIVATE.trim()); } catch (e) { return json({ ok: false, configured: false, error: String(e.message) }); }

  if (req.method === 'GET') return json({ ok: true, configured: !!keys, publicKey: keys ? keys.publicKey : null });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  if (!keys) return json({ ok: false, configured: false, error: 'VAPID_PRIVATE not set' });

  let body;
  try { body = await req.json(); } catch (e) { return json({ ok: false, error: 'bad json' }, 400); }
  const actorSub = String(body.actorSub || '');          // the device that made the change does not need to be told
  const events = (Array.isArray(body.events) ? body.events : []).slice(0, 6);
  if (!events.length) return json({ ok: true, sent: 0 });

  const [reqRows, subRows] = await Promise.all([sheetList('RepairRequests'), sheetList('PushSubs')]);
  const byId = new Map(reqRows.map(r => [String(r.id), r]));
  const msgs = [];
  const safetyDone = new Set(events.filter(e => e && e.kind === 'approve' && e.k === 'safety').map(e => String(e.id)));
  for (const ev of events) {
    const row = byId.get(String(ev && ev.id));
    if (!checkEvent(ev, row)) continue;
    // เหตุการณ์ "มอบหมาย" / "Safety อนุมัติ" แจ้งไปแล้ว ไม่แจ้งสถานะซ้ำ
    if (ev.kind === 'status' && (ev.st === 'รอประเมิน' || (ev.st === 'รอรับงาน' && safetyDone.has(String(ev.id))))) continue;
    const m = buildMessage(ev, row);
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
  if (msgs.some(m => m.aud && ((m.aud.names && m.aud.names.some(Boolean)) || (m.aud.areas && m.aud.areas.length)))) {
    try { for (const u of await sheetList('Users')) { const k = String(u.username || '').toLowerCase(); nameOf.set(k, String(u.name || '')); deptOf.set(k, String(u.department || '')); } } catch (e) {}
  }
  const pick = (m) => targets.filter(s => s.role === 'Admin' || s.role === 'QA' || s.role === 'Safety'
    || ((m.aud && m.aud.roles) || []).includes(s.role)
    || ((m.aud && m.aud.names) || []).some(n => sameName(n, nameOf.get(String(s.username || '').toLowerCase())))
    || (s.role === 'Reporter' && ((m.aud && m.aud.areas) || []).some(x => (deptAreas(deptOf.get(String(s.username || '').toLowerCase())) || []).includes(x))));

  const dead = [];
  let sent = 0;
  for (const m of msgs) {
    const payload = JSON.stringify({ title: m.title, body: m.body, tag: 'req-' + m.reqId, url: SITE, reqId: m.reqId });
    await Promise.all(pick(m).map(async (s) => {
      try {
        const st = await sendOne(s, payload, keys);
        if (st === 404 || st === 410) dead.push(String(s.id));
        else if (st >= 200 && st < 300) sent++;
      } catch (e) {}
    }));
  }
  await sheetRemove('PushSubs', [...new Set(dead)]);
  return json({ ok: true, sent, events: msgs.length, subs: targets.length, removed: dead.length });
};
