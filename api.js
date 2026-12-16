// Google Apps Script connector
// SHEET_ID provided by user; calls go through Apps Script Web App URL.
(function () {
  const DEFAULT_ENDPOINT = 'https://script.google.com/macros/s/AKfycbzsna97LcJIVdjBn7OOPoRQUON4PclEZWF8M9rq1UyZ02FIVDqx2JntHHh5kJUXsR5_lQ/exec';
  const DEFAULT_SHEET_ID = '1fA1Zi81Pf1o8RNZxPxojbqIwv1Yq6L_FcEg07sIcJFE';

  // Bump CFG_VER when DEFAULT_ENDPOINT / DEFAULT_SHEET_ID change so every browser
  // drops its old per-browser override and switches to the new defaults.
  const CFG_VER = '2';
  try {
    if (localStorage.getItem('mifs.cfgver') !== CFG_VER) {
      if (localStorage.getItem('mifs.cfgver') !== null) {
        localStorage.removeItem('mifs.endpoint');
        localStorage.removeItem('mifs.sheetId');
      }
      localStorage.setItem('mifs.cfgver', CFG_VER);
    }
  } catch (e) {}

  const Api = {
    endpoint: localStorage.getItem('mifs.endpoint') || DEFAULT_ENDPOINT,
    sheetId:  localStorage.getItem('mifs.sheetId')  || DEFAULT_SHEET_ID,

    setEndpoint(url) {
      this.endpoint = url;
      localStorage.setItem('mifs.endpoint', url);
    },
    setSheetId(id) {
      this.sheetId = id;
      localStorage.setItem('mifs.sheetId', id);
    },

    // Build a JSONP-style request URL with a callback name.
    // Apps Script doGet that returns ContentService.createTextOutput(JSON.stringify(...))
    // with .setMimeType(JSON) works via fetch *if* CORS is permitted (it is for /macros/s/.../exec).
    // We use fetch first; on failure (CORS or net) we fall back to JSONP <script> injection
    // which only works if the doGet has been adapted to support callback. As a final fallback
    // we return a deterministic error so the UI can show offline mode.
    async _get(params) {
      const qs = new URLSearchParams({ sheetId: this.sheetId, ...params }).toString();
      const url = this.endpoint + '?' + qs;
      try {
        const res = await fetch(url, { method: 'GET', redirect: 'follow' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        try { return JSON.parse(text); }
        catch { return { ok: true, raw: text }; }
      } catch (e) {
        return { ok: false, error: String(e && e.message || e) };
      }
    },

    async _post(action, payload) {
      const url = this.endpoint;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // text/plain avoids preflight
          body: JSON.stringify({ sheetId: this.sheetId, action, payload, actorSub: (() => { try { return localStorage.getItem('mifs.push.sub') || ''; } catch (e) { return ''; } })() }),
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        try { return JSON.parse(text); }
        catch { return { ok: true, raw: text }; }
      } catch (e) {
        return { ok: false, error: String(e && e.message || e) };
      }
    },

    ping() { return this._get({ action: 'ping' }); },
    version() { return this._get({ action: 'ver' }); },
    init() { return this._get({ action: 'init' }); },
    list(sheet) { return this._get({ action: 'list', sheet }); },
    append(sheet, row) { return this._post('append', { sheet, row }); },
    update(sheet, key, keyField, row) { return this._post('update', { sheet, key, keyField, row }); },
    remove(sheet, key, keyField) { return this._post('remove', { sheet, key, keyField }); },
    bulkPut(sheet, rows) { return this._post('bulkPut', { sheet, rows }); },
    upsertMany(sheet, keyField, rows) { return this._post('upsertMany', { sheet, keyField, rows }); },
    removeMany(sheet, keyField, keys) { return this._post('removeMany', { sheet, keyField, keys }); },

    // Upload a single image (data URL). Returns { ok, url } from Apps Script.
    // The Apps Script writes the image to a Drive folder and returns a viewable URL.
    async uploadImage({ dataUrl, name, folder }) {
      return this._post('uploadImage', { dataUrl, name, folder });
    },

    // Convenience: upload an array of photo objects ({ id, name, dataUrl }), returns array with url filled in.
    // Failed uploads keep their dataUrl so the UI still works.
    async uploadPhotos(photos, folder) {
      if (!photos || !photos.length) return [];
      const out = [];
      for (const p of photos) {
        if (p.url) { out.push(p); continue; }
        if (!p.dataUrl) { out.push(p); continue; }
        const r = await this.uploadImage({ dataUrl: p.dataUrl, name: p.name || (p.id + '.jpg'), folder });
        if (r && r.ok && r.url) {
          out.push({ id: p.id, name: p.name, url: r.url });
        } else {
          // keep base64 fallback
          out.push(p);
        }
      }
      return out;
    },
  };

  window.Api = Api;
})();

// Local storage backed datastore. Acts as the source of truth in the browser.
// The cloud sync (Api.*) is a write-through layer; data stays usable offline.
(function () {
  const KEY = 'mifs.db.v1';
  // Bump when seed data (machines / sample repairs / sample PM) needs to roll out
  // to existing browsers. Migration preserves user-created records (non-seed IDs).
  const SEED_VERSION = 5;
  // Previous default company values — migration only overwrites if the user hasn't
  // customised the name themselves (i.e. it still matches one of these).
  const LEGACY_COMPANIES = [
    'บริษัท ไอเอฟเอส แมนูแฟคเจอริ่ง จำกัด',
  ];
  // Previous default technician names. If the user's technicians array still
  // matches one of these snapshots exactly, the migration replaces it with the
  // current default. Otherwise the user-customised list is left alone.
  const LEGACY_TECHNICIAN_SETS = [
    ['นายสมชาย ใจดี', 'นายประยุทธ ช่างเก่ง', 'นายวินัย รักงาน', 'นายธนา สู้งาน'],
  ];

  function defaultDb() {
    const machines = (window.MACHINES_SEED || []).map(m => ({
      id: m.id,
      name: m.name,
      area: m.area,
      location: m.location || '',
      vendor: m.vendor || '',
      year: m.year || '',
      brand: '',
      serial: '',
      installDate: m.year ? (parseInt(m.year) > 2400 ? (parseInt(m.year) - 543) + '-01-01' : m.year + '-01-01') : '',
      status: 'ใช้งานปกติ',
      note: m.note || '',
    }));
    return {
      seedVersion: SEED_VERSION,
      settings: {
        systemName: 'Maintenance IFS',
        company: 'บริษัท อินดัสเทรียล ฟู้ด ซัพพลาย จำกัด',
        department: 'ฝ่ายซ่อมบำรุง',
        owner: 'Narongsak C.',
      },
      machines,
      repairRequests: seedRepairs(machines),
      repairHistory: [],
      pmPlans: seedPm(machines),
      pmRecords: [],
      users: [
        { username: 'admin',   password: '1234', name: 'Administrator',    role: 'Admin' },
        { username: 'maint',   password: '1234', name: 'ช่างซ่อมบำรุง',   role: 'Maintenance' },
        { username: 'manager', password: '1234', name: 'ผู้จัดการแผนก',    role: 'DeptManager' },
        { username: 'qa',      password: '1234', name: 'QA Officer',        role: 'QA' },
        { username: 'safety',  password: '1234', name: 'Safety Officer',    role: 'Safety' },
        { username: 'coo',     password: '1234', name: 'COO',               role: 'COO' },
      ],
      technicians: [
        { id: 't1', name: 'นายณรงค์ศักดิ์',   phone: '081-111-1111', skills: ['ไฟฟ้า', 'PLC'],            areas: ['PRP', 'PRC'] },
        { id: 't2', name: 'นายเฉลิมเกียรติ', phone: '081-222-2222', skills: ['เครื่องกล', 'ระบบลม'],      areas: ['PRB', 'UHT'] },
        { id: 't3', name: 'นายปุณณวิชญ์',    phone: '081-333-3333', skills: ['ระบบน้ำ', 'หม้อต้ม'],       areas: ['Eng', 'Env'] },
        { id: 't4', name: 'นายปิยวุฒิ',      phone: '081-444-4444', skills: ['อิเล็กทรอนิกส์', 'เซ็นเซอร์'], areas: ['QC', 'WH'] },
      ],
    };
  }

  function seedRepairs(machines) {
    if (!machines.length) return [];
    const pick = (i) => machines[i % machines.length];
    const today = new Date();
    const fmt = (d) => d.toISOString().slice(0, 10);
    const ago = (days) => { const d = new Date(today); d.setDate(d.getDate() - days); return fmt(d); };
    const symptoms = [
      'มอเตอร์ส่งเสียงดังผิดปกติ',
      'น้ำมันรั่วจากซีล',
      'สายพานหย่อน',
      'ไฟไม่เข้าตู้คอนโทรล',
      'อุณหภูมิขึ้นไม่ถึงค่าที่ตั้ง',
      'เซ็นเซอร์จับชิ้นงานไม่ทำงาน',
      'PLC แสดง Error E-12',
      'ปั๊มน้ำเปิดแล้วไม่หมุน',
    ];
    const urgencies = ['ต่ำ', 'ปานกลาง', 'สูง', 'ฉุกเฉิน'];
    const statuses = ['รอรับงาน', 'กำลังดำเนินการ', 'รออะไหล่', 'ซ่อมเสร็จ', 'ซ่อมเสร็จ'];
    const reporters = ['คุณสมศักดิ์', 'คุณวิภา', 'คุณธีรพงษ์', 'คุณกุลธิดา', 'คุณเอกชัย'];
    // Create repairs spread across all machines and areas
    const repairs = [];
    const areas = {};
    // First pass: create repairs while ensuring area coverage
    for (let i = 0; i < 25; i++) {
      const machineIndex = Math.floor((i * machines.length) / 25);
      const m = machines[machineIndex] || pick(i);
      areas[m.area] = (areas[m.area] || 0) + 1;
      repairs.push({
        id: 'RR-' + String(1000 + i),
        date: ago(i * 2),
        time: ['08:30', '10:15', '13:45', '15:20'][i % 4],
        machineId: m.id,
        machineName: m.name,
        area: m.area,
        reporter: reporters[i % reporters.length],
        symptom: symptoms[i % symptoms.length],
        urgency: urgencies[i % urgencies.length],
        status: statuses[i % statuses.length],
        assignee: ['นายณรงค์ศักดิ์','นายเฉลิมเกียรติ','นายปุณณวิชญ์','นายปิยวุฒิ'][i % 4],
        note: '',
      });
    }
    // Second pass: add repairs for any areas that don't have coverage yet
    const allAreas = [...new Set(machines.map(m => m.area))];
    for (const area of allAreas) {
      if (!areas[area]) {
        // Find a machine from this area
        const m = machines.find(x => x.area === area);
        if (m) {
          const i = repairs.length;
          repairs.push({
            id: 'RR-' + String(1000 + i),
            date: ago(i * 2),
            time: ['08:30', '10:15', '13:45', '15:20'][i % 4],
            machineId: m.id,
            machineName: m.name,
            area: m.area,
            reporter: reporters[i % reporters.length],
            symptom: symptoms[i % symptoms.length],
            urgency: urgencies[i % urgencies.length],
            status: statuses[i % statuses.length],
            assignee: ['นายณรงค์ศักดิ์','นายเฉลิมเกียรติ','นายปุณณวิชญ์','นายปิยวุฒิ'][i % 4],
            note: '',
          });
        }
      }
    }
    return repairs;
  }

  function seedPm(machines) {
    if (!machines.length) return [];
    const today = new Date();
    const fmt = (d) => d.toISOString().slice(0, 10);
    const shift = (d, days) => { const x = new Date(d); x.setDate(x.getDate() + days); return x; };
    const freqs = ['รายเดือน', 'ราย 3 เดือน', 'ราย 6 เดือน', 'รายปี', 'รายสัปดาห์'];
    const days  = { 'รายวัน': 1, 'รายสัปดาห์': 7, 'รายเดือน': 30, 'ราย 3 เดือน': 90, 'ราย 6 เดือน': 180, 'รายปี': 365 };
    const items = [
      'ตรวจเช็คน้ำมันหล่อลื่น',
      'ทำความสะอาดและตรวจสายพาน',
      'เช็คไส้กรอง',
      'ตรวจเซ็นเซอร์ + คาลิเบรต',
      'อัดจารบีตลับลูกปืน',
      'ทดสอบระบบเซฟตี้',
    ];
    return machines.slice(0, 40).map((m, i) => {
      const freq = freqs[i % freqs.length];
      const last = shift(today, -days[freq] + (i % 7));
      const next = shift(last, days[freq]);
      return {
        id: 'PM-' + String(2000 + i),
        machineId: m.id,
        machineName: m.name,
        item: items[i % items.length],
        frequency: freq,
        lastDate: fmt(last),
        nextDate: fmt(next),
        assignee: ['นายณรงค์ศักดิ์','นายเฉลิมเกียรติ','นายปุณณวิชญ์','นายปิยวุฒิ'][i % 4],
        status: 'รอตรวจสอบ',
      };
    });
  }

  // Seed IDs follow fixed patterns (RR-1000+, PM-2000+); user-created records use
  // timestamp-based suffixes. Used by migration to drop only seed rows.
  const isSeedRepair = (r) => /^RR-10\d{2}$/.test(r && r.id || '');
  const isSeedPm     = (p) => /^PM-20\d{2}$/.test(p && p.id || '');

  function migrate(db) {
    if ((db.seedVersion || 1) >= SEED_VERSION) return db;
    const fresh = defaultDb();
    const userRepairs = (db.repairRequests || []).filter(r => !isSeedRepair(r));
    const userPm      = (db.pmPlans || []).filter(p => !isSeedPm(p));
    db.seedVersion    = SEED_VERSION;
    db.machines       = fresh.machines;
    db.repairRequests = [...fresh.repairRequests, ...userRepairs];
    db.pmPlans        = [...fresh.pmPlans, ...userPm];
    if (db.settings && LEGACY_COMPANIES.includes(db.settings.company)) {
      db.settings.company = fresh.settings.company;
    }
    const techNames = (db.technicians || []).map(t => t.name);
    const matchesLegacy = LEGACY_TECHNICIAN_SETS.some(set =>
      set.length === techNames.length && set.every((n, i) => n === techNames[i]));
    if (matchesLegacy) db.technicians = fresh.technicians;
    // Top-up users: keep custom accounts the admin added; backfill the four
    // approver roles + maint if they're missing.
    const usernames = new Set((db.users || []).map(u => u.username));
    db.users = [...(db.users || [])];
    for (const u of fresh.users) {
      if (!usernames.has(u.username)) db.users.push(u);
    }
    return db;
  }

  const DB = {
    load() {
      try {
        const raw = localStorage.getItem(KEY);
        if (!raw) {
          const d = defaultDb();
          localStorage.setItem(KEY, JSON.stringify(d));
          return d;
        }
        const db = migrate(JSON.parse(raw));
        localStorage.setItem(KEY, JSON.stringify(db));
        return db;
      } catch (e) {
        const d = defaultDb();
        localStorage.setItem(KEY, JSON.stringify(d));
        return d;
      }
    },
    save(db) { localStorage.setItem(KEY, JSON.stringify(db)); },
    reset() { localStorage.removeItem(KEY); return this.load(); },
  };

  window.DB = DB;
})();


// ---------------------------------------------------------------------------
// Cloud sync engine.
// The browser copy (localStorage) stays the working copy. Every change is
// diffed, queued, and written to Google Sheet per record (upsert / remove).
// Other devices pick the changes up with pull(). Each Sheet row keeps readable
// columns plus a "_json" column holding the exact record, so nothing (numbers,
// nested approvals, photos) is lost on the round trip.
// ---------------------------------------------------------------------------
(function () {
  const COLLECTIONS = [
    { key: 'repairRequests', sheet: 'RepairRequests', newestFirst: true },
    { key: 'repairHistory',  sheet: 'RepairHistory',  newestFirst: true },
    { key: 'pmRecords',      sheet: 'PMRecords',      newestFirst: true },
    { key: 'machines',       sheet: 'Machines', splitBy: (m) => 'Machines_' + (String((m && m.area) || 'Other').replace(/[^A-Za-z0-9\u0E00-\u0E7F_-]+/g, '_').slice(0, 40) || 'Other') },
    { key: 'pmPlans',        sheet: 'PMPlan' },
    { key: 'technicians',    sheet: 'Technicians' },
  ];
  const SETTINGS = { key: 'settings', sheet: 'Settings' };
  const QKEY = 'mifs.syncq.v1';
  const ADOPT_KEY = 'mifs.adopted';
  const BATCH = 40;

  // Which sheet tab a record lives in (machines are split by area).
  const sheetOf = (c, rec) => (c.splitBy ? c.splitBy(rec) : c.sheet);

  // One readable tab with a row per repair job: request + photos, repair record
  // + photos, and approvals. It is an export (one-way); the database tabs
  // RepairRequests / RepairHistory stay the source the app reads from.
  const VIEW = { key: 'repairView', sheet: 'ใบแจ้งซ่อม', keyField: 'เลขที่ใบงาน' };
  const VIEW_ROLES = [
    { key: 'deptManager', label: 'ผู้จัดการแผนก' },
    { key: 'qaRisk', label: 'QA ประเมินความเสี่ยง' },
    { key: 'safety', label: 'Safety' },
    { key: 'coo', label: 'COO' },
  ];
  const APPROVAL_TH = { pending: 'รออนุมัติ', approved: 'อนุมัติ', rejected: 'ไม่อนุมัติ' };
  const photoUrls = (list) => (Array.isArray(list) ? list : []).map(p => (p && p.url) || '').filter(Boolean);
  function buildViewRow(db, id) {
    const req = (db.repairRequests || []).find(r => r && String(r.id) === String(id));
    if (!req) return null;
    const hists = (db.repairHistory || []).filter(h => h && String(h.requestId) === String(id));
    const h = hists[0] || {};     // newest record first
    const rp = photoUrls(req.photos), hp = photoUrls(h.photos);
    const roles = VIEW_ROLES;
    const ap = req.approvals || {};
    const legacy = !req.approvals || ap.legacy === true;
    const row = {
      'เลขที่ใบงาน': String(req.id),
      'วันที่แจ้ง': req.date || '', 'เวลา': req.time || '',
      'ประเภทงาน': ({ machine: 'เครื่องจักร', equipment: 'อุปกรณ์', area: 'พื้นที่', other: 'อื่นๆ' })[req.targetType || 'machine'] || '',
      'พื้นที่': req.area || '', 'รหัสเครื่อง': req.machineId || '', 'ชื่อเครื่อง': req.machineName || '',
      'ผู้แจ้ง': req.reporter || '', 'อาการ/ปัญหา': req.symptom || '',
      'ความเร่งด่วน': req.urgency || '', 'สถานะ': req.status || '',
      'หน่วยงาน/แผนกผู้แจ้ง': req.department || '',
      'ผลกระทบ': [].concat(req.impacts || [], req.impactOther ? ['(' + req.impactOther + ')'] : []).join(', '),
      'แนวทางซ่อมที่เสนอ': [].concat(req.repairMethods || [], req.repairOutside ? ['(' + req.repairOutside + ')'] : []).join(', '),
      'LOCKOUT-TAGOUT': req.lockout || '',
      'ต้นเหตุ (ผู้แจ้ง)': req.cause || '',
      'ผู้รับงาน': req.assignee || '', 'หมายเหตุ': req.note || '',
      'รูปแนบแจ้งซ่อม (จำนวน)': rp.length, 'รูปแนบแจ้งซ่อม (ลิงก์)': rp.join('\n'),
    };
    for (const role of roles) {
      const s = ap[role.key] || {};
      row[role.label + ' - สถานะ'] = legacy ? 'อนุมัติ (ข้อมูลเดิม)' : (APPROVAL_TH[s.status || 'pending'] || s.status || '');
      row[role.label + ' - ผู้อนุมัติ'] = s.name || '';
      row[role.label + ' - วันที่'] = s.date || '';
      row[role.label + ' - หมายเหตุ'] = s.note || '';
      if (role.key === 'qaRisk') row['QA ระดับความเสี่ยง'] = s.riskLevel || '';
    }
    Object.assign(row, {
      'เลขที่บันทึกซ่อม': h.id || '', 'จำนวนครั้งที่บันทึกซ่อม': hists.length,
      'วันที่เริ่มซ่อม': h.startDate || '', 'วันที่ซ่อมเสร็จ': h.endDate || '',
      'เวลาเริ่มซ่อม': h.startTime || '', 'เวลาซ่อมเสร็จ': h.endTime || '',
      'การป้องกันการเกิดซ้ำ': h.prevention || '',
      'รายละเอียดงานซ่อม': h.detail || '', 'สาเหตุ': h.cause || '', 'วิธีแก้ไข': h.solution || '',
      'อะไหล่ที่ใช้': h.parts || '', 'ค่าใช้จ่าย': h.cost === undefined || h.cost === null ? '' : h.cost,
      'ช่างผู้ซ่อม': h.technician || '', 'ผลการทดสอบ': h.testResult || '', 'สถานะเครื่องหลังซ่อม': h.afterStatus || '',
      'รูปแนบแก้ไข (จำนวน)': hp.length, 'รูปแนบแก้ไข (ลิงก์)': hp.join('\n'),
      'อัปเดตล่าสุด': new Date().toISOString(),
    });
    return row;
  }
  // Request ids whose view row must be rewritten after prev -> next.
  function viewIds(prev, next) {
    const ids = new Set();
    const diff = (a, b, idOf) => {
      const am = new Map((a || []).filter(r => r && r.id != null).map(r => [String(r.id), r]));
      const bm = new Map((b || []).filter(r => r && r.id != null).map(r => [String(r.id), r]));
      for (const [k, r] of bm) { const p = am.get(k); if (!p || (p !== r && JSON.stringify(p) !== JSON.stringify(r))) ids.add(idOf(r)); }
      for (const [k, r] of am) if (!bm.has(k)) ids.add(idOf(r));
    };
    if (prev.repairRequests !== next.repairRequests) diff(prev.repairRequests, next.repairRequests, r => String(r.id));
    if (prev.repairHistory !== next.repairHistory) diff(prev.repairHistory, next.repairHistory, h => String(h.requestId || ''));
    ids.delete('');
    return ids;
  }

  const isDemo = (key, r) =>
    (key === 'repairRequests' && /^RR-10\d{2}$/.test(String(r && r.id || ''))) ||
    (key === 'pmPlans'        && /^PM-20\d{2}$/.test(String(r && r.id || '')));

  // ----- record <-> sheet row -----
  const cap = (s) => (s.length > 4000 ? s.slice(0, 4000) : s);
  function clean(rec) {
    const o = { ...rec };
    if (Array.isArray(o.photos)) {   // never store base64 in the sheet
      o.photos = o.photos.map(p => (p && typeof p === 'object')
        ? { id: p.id, name: p.name, ...(p.url ? { url: p.url } : {}) } : p);
    }
    return o;
  }
  function toRow(rec, id) {
    const o = clean(rec);
    const row = { id: String(id != null ? id : o.id) };
    for (const k of Object.keys(o)) {
      if (k === 'id') continue;
      const v = o[k];
      if (v === null || v === undefined) row[k] = '';
      else if (k === 'photos' && Array.isArray(v)) row[k] = v.map(p => p && p.url).filter(Boolean).join(', ');
      else if (typeof v === 'object') row[k] = cap(JSON.stringify(v));
      else row[k] = typeof v === 'string' ? cap(v) : v;
    }
    let json = JSON.stringify(o);
    if (json.length > 45000) { const { photos, ...rest } = o; json = JSON.stringify(rest); }
    row._json = json;
    row._updatedAt = new Date().toISOString();
    return row;
  }
  const pad = (n) => String(n).padStart(2, '0');
  function legacyRow(row) {            // rows written by the old version (no _json)
    const o = {};
    for (const k of Object.keys(row)) {
      if (k.charAt(0) === '_') continue;
      let v = row[k];
      if (v == null) v = '';
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) && /date/i.test(k)) {
        const d = new Date(v);
        if (!isNaN(d)) v = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      }
      o[k] = v;
    }
    if (typeof o.photos === 'string') {
      o.photos = o.photos ? o.photos.split(/,\s*/).filter(Boolean).map((u, i) => ({ id: 'p' + i, name: 'photo' + (i + 1), url: u })) : [];
    }
    if (typeof o.approvals === 'string' && o.approvals) { try { o.approvals = JSON.parse(o.approvals); } catch (e) {} }
    return o;
  }
  function fromRow(row) {
    let o = null;
    if (row && typeof row._json === 'string' && row._json) { try { o = JSON.parse(row._json); } catch (e) {} }
    if (!o) o = legacyRow(row);
    if (o.id == null || o.id === '') o.id = String(row.id);
    return o;
  }

  // ----- queue -----
  let q = {};
  try { q = JSON.parse(localStorage.getItem(QKEY) || '{}') || {}; } catch (e) { q = {}; }
  let ver = 0, timer = null, flushing = false;
  const listeners = [];
  const persist = () => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch (e) {} };
  const emit = () => listeners.forEach(f => { try { f(Cloud.status()); } catch (e) {} });
  function setQ(coll, id, op, sheet) {
    const sh = sheet || coll.sheet;
    q[sh + '|' + id] = { sheet: sh, key: coll.key, id: String(id), op, v: ++ver };
  }
  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => { Cloud.flush(); }, ms == null ? 1500 : ms);
  }

  const state = { initFor: null, lastError: '', lastOkAt: '' };
  const cfgKey = () => window.Api.endpoint + '|' + window.Api.sheetId;

  const Cloud = {
    latest: null,
    state,
    onChange(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; },
    pending() { return Object.keys(q).length; },
    status() { return { pending: Object.keys(q).length, initialized: state.initFor === cfgKey(), lastError: state.lastError, lastOkAt: state.lastOkAt }; },

    // Called with (prevDb, nextDb) on every local change.
    track(prev, next) {
      this.latest = next;
      let n = 0;
      for (const c of COLLECTIONS) {
        if (prev[c.key] === next[c.key]) continue;
        const pm = new Map(), nm = new Map();
        for (const r of prev[c.key] || []) if (r && r.id != null) pm.set(String(r.id), r);
        for (const r of next[c.key] || []) if (r && r.id != null) nm.set(String(r.id), r);
        for (const [id, r] of nm) {
          const p = pm.get(id);
          if (!p) { setQ(c, id, 'upsert', sheetOf(c, r)); n++; continue; }
          if (p !== r && JSON.stringify(p) !== JSON.stringify(r)) {
            const ns = sheetOf(c, r), os = sheetOf(c, p);
            if (ns !== os) setQ(c, id, 'remove', os);      // moved to another area tab
            setQ(c, id, 'upsert', ns); n++;
          }
        }
        for (const [id, r] of pm) if (!nm.has(id)) { setQ(c, id, 'remove', sheetOf(c, r)); n++; }
      }
      for (const id of viewIds(prev, next)) {
        const exists = (next.repairRequests || []).some(r => r && String(r.id) === id);
        if (exists) { if (!isDemo('repairRequests', { id })) { setQ(VIEW, id, 'upsert', VIEW.sheet); n++; } }
        else { setQ(VIEW, id, 'remove', VIEW.sheet); n++; }
      }
      if (prev.settings !== next.settings && JSON.stringify(prev.settings) !== JSON.stringify(next.settings)) {
        setQ(SETTINGS, 'main', 'upsert'); n++;
      }
      if (n) { persist(); emit(); schedule(); }
    },

    async checkInit() {
      if (state.initFor === cfgKey()) return true;
      const r = await window.Api.list('Settings');
      if (r && r.ok && Array.isArray(r.data) && r.data.some(x => String(x.id) === 'main')) {
        state.initFor = cfgKey();
        return true;
      }
      return false;
    },

    // Send queued changes. Waits until the sheet has been initialised once.
    async flush() {
      if (flushing) return;
      flushing = true;
      try {
        const entries = Object.values(q);
        if (!entries.length) return;
        if (!(await this.checkInit())) { state.lastError = ''; emit(); return; }
        const db = this.latest || window.DB.load();
        const bySheet = {};
        for (const e of entries) (bySheet[e.sheet] = bySheet[e.sheet] || []).push(e);
        let failed = false;
        for (const sheet of Object.keys(bySheet)) {
          const list = bySheet[sheet];
          const ups = [], rms = [];
          for (const e of list) {
            if (e.op === 'remove') { rms.push(e); continue; }
            const rec = e.key === 'settings' ? db.settings
              : e.key === VIEW.key ? buildViewRow(db, e.id)
              : (db[e.key] || []).find(r => r && String(r.id) === e.id);
            if (rec) ups.push({ e, row: e.key === VIEW.key ? rec : toRow(rec, e.id) });
            else if (q[sheet + '|' + e.id] && q[sheet + '|' + e.id].v === e.v) delete q[sheet + '|' + e.id];
          }
          for (let i = 0; i < ups.length; i += BATCH) {
            const chunk = ups.slice(i, i + BATCH);
            const r = await window.Api.upsertMany(sheet, sheet === VIEW.sheet ? VIEW.keyField : 'id', chunk.map(x => x.row));
            if (r && r.ok) chunk.forEach(x => { const cur = q[sheet + '|' + x.e.id]; if (cur && cur.v === x.e.v) delete q[sheet + '|' + x.e.id]; });
            else { failed = true; state.lastError = (r && r.error) || 'ส่งข้อมูลไม่สำเร็จ'; break; }
          }
          for (let i = 0; i < rms.length && !failed; i += 200) {
            const chunk = rms.slice(i, i + 200);
            const r = await window.Api.removeMany(sheet, sheet === VIEW.sheet ? VIEW.keyField : 'id', chunk.map(x => x.id));
            if (r && r.ok) chunk.forEach(x => { const cur = q[sheet + '|' + x.id]; if (cur && cur.v === x.v) delete q[sheet + '|' + x.id]; });
            else { failed = true; state.lastError = (r && r.error) || 'ลบข้อมูลไม่สำเร็จ'; }
          }
          if (failed) break;
        }
        if (!failed) { state.lastError = ''; state.lastOkAt = new Date().toISOString(); }
        persist(); emit();
        if (failed || Object.keys(q).length) schedule(failed ? 30000 : 1500);
      } finally { flushing = false; }
    },

    // First-time setup: write the whole local database to the sheet.
    async pushAll(db, opts) {
      opts = opts || {};
      const total = COLLECTIONS.reduce((n, c) => n + (db[c.key] || []).length, 0) + 1;
      let done = 0;
      const tick = () => opts.onProgress && opts.onProgress(done, total);
      for (const c of COLLECTIONS) {
        let recs = (db[c.key] || []).filter(r => r && r.id != null && (opts.includeDemo || !isDemo(c.key, r)));
        if (c.newestFirst) recs = recs.slice().reverse();     // sheet keeps oldest → newest
        const groups = {};
        for (const rec of recs) (groups[sheetOf(c, rec)] = groups[sheetOf(c, rec)] || []).push(rec);
        for (const sheet of Object.keys(groups)) {
          const list = groups[sheet];
          for (let i = 0; i < list.length; i += BATCH) {
            const chunk = list.slice(i, i + BATCH);
            const r = await window.Api.upsertMany(sheet, 'id', chunk.map(x => toRow(x)));
            if (!(r && r.ok)) return { ok: false, error: (r && r.error) || 'อัปโหลดไม่สำเร็จ (' + sheet + ')' };
            done += chunk.length; tick();
          }
        }
      }
      {
        const reqs = (db.repairRequests || []).filter(r => r && r.id != null && (opts.includeDemo || !isDemo('repairRequests', r))).slice().reverse();
        for (let i = 0; i < reqs.length; i += BATCH) {
          const rows = reqs.slice(i, i + BATCH).map(r => buildViewRow(db, r.id)).filter(Boolean);
          const r = await window.Api.upsertMany(VIEW.sheet, VIEW.keyField, rows);
          if (!(r && r.ok)) return { ok: false, error: (r && r.error) || 'อัปโหลดไม่สำเร็จ (' + VIEW.sheet + ')' };
        }
      }
      // The settings row is written last: it marks the sheet as initialised.
      const sr = await window.Api.upsertMany('Settings', 'id', [toRow(db.settings || {}, 'main')]);
      if (!(sr && sr.ok)) return { ok: false, error: (sr && sr.error) || 'บันทึกการตั้งค่าไม่สำเร็จ' };
      done++; tick();
      q = {}; persist();
      state.initFor = cfgKey();
      try { localStorage.setItem(ADOPT_KEY, cfgKey()); } catch (e) {}
      emit();
      return { ok: true };
    },

    async pull(opts) {
      opts = opts || {};
      const r = await window.Api.init();
      if (!(r && r.ok && r.data)) return { ok: false, error: (r && r.error) || 'ดึงข้อมูลไม่สำเร็จ' };
      const initialized = (r.data.Settings || []).some(x => String(x.id) === 'main');
      if (initialized) state.initFor = cfgKey();
      if (!initialized && !opts.force) return { ok: true, initialized: false };
      return { ok: true, initialized, data: r.data };
    },

    // Fold cloud rows into a local db and return the new db.
    //  union=true  → import: keep everything local, add/replace by id (no deletes)
    //  union=false → the sheet is the truth, except for changes still in the queue
    merge(db, data, opts) {
      opts = opts || {};
      const next = { ...db };
      const adopted = (() => { try { return localStorage.getItem(ADOPT_KEY) === cfgKey(); } catch (e) { return true; } })();
      for (const c of COLLECTIONS) {
        const local = db[c.key] || [];
        let cloud = (data[c.sheet] || []).filter(x => x && x.id !== '' && x.id != null).map(fromRow);
        if (c.newestFirst) cloud.reverse();
        const cloudIds = new Set(cloud.map(r => String(r.id)));
        const localMap = new Map(local.filter(r => r && r.id != null).map(r => [String(r.id), r]));
        if (opts.union) {
          const merged = local.map(r => (r && r.id != null && cloudIds.has(String(r.id))) ? cloud.find(x => String(x.id) === String(r.id)) : r);
          const added = cloud.filter(r => !localMap.has(String(r.id)));
          next[c.key] = c.newestFirst ? [...added, ...merged] : [...merged, ...added];
          continue;
        }
        const pidx = new Map();
        for (const e of Object.values(q)) if (e.key === c.key) { const cur = pidx.get(e.id); if (!cur || e.op === 'upsert') pidx.set(e.id, e); }
        const pend = (id) => pidx.get(String(id));
        let res = cloud
          .filter(r => !(pend(r.id) && pend(r.id).op === 'remove'))
          .map(r => (pend(r.id) && pend(r.id).op === 'upsert' && localMap.has(String(r.id))) ? localMap.get(String(r.id)) : r);
        const extras = local.filter(r => {
          if (!r || r.id == null || cloudIds.has(String(r.id))) return false;
          const p = pend(r.id);
          if (p && p.op === 'upsert') return true;                 // not sent yet
          if (!adopted && !isDemo(c.key, r)) { setQ(c, r.id, 'upsert', sheetOf(c, r)); return true; }  // first sync on this device
          return false;
        });
        res = c.newestFirst ? [...extras, ...res] : [...res, ...extras];
        next[c.key] = res;
      }
      const sRow = (data.Settings || []).find(x => String(x.id) === 'main');
      if (sRow && !(q['Settings|main'])) { const { id: _id, ...sv } = fromRow(sRow); next.settings = { ...(db.settings || {}), ...sv }; }
      try {
        const flag = cfgKey() + '|view1';
        if (!opts.union && localStorage.getItem('mifs.viewbf') !== flag) {
          for (const r of next.repairRequests || []) if (r && r.id != null && !isDemo('repairRequests', r)) setQ(VIEW, r.id, 'upsert', VIEW.sheet);
          localStorage.setItem('mifs.viewbf', flag);
        }
      } catch (e) {}
      if (!opts.union && !adopted) { try { localStorage.setItem(ADOPT_KEY, cfgKey()); } catch (e) {} }
      persist(); emit();
      if (Object.keys(q).length) schedule(500);
      return next;
    },
  };

  window.Cloud = Cloud;
  window.addEventListener('online', () => Cloud.flush());
  setInterval(() => { if (Object.keys(q).length) Cloud.flush(); }, 30000);
})();
