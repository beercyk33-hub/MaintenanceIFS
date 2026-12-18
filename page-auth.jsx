// Authentication + role-based authorization helpers.
// Single source of truth for "who is logged in" plus the role → approval-step
// mapping used by the approval flow.

// Roles that exist in the system. The first 4 map 1-to-1 onto the approval steps.
const USER_ROLES = [
  { value: 'Admin',       label: 'Administrator',  approves: 'all' },
  { value: 'DeptManager', label: 'ผู้จัดการแผนก',  approves: 'deptManager' },
  { value: 'QA',          label: 'QA Officer',     approves: 'qaRisk' },
  { value: 'Safety',      label: 'Safety Officer', approves: 'safety' },
  { value: 'COO',         label: 'COO',            approves: 'coo' },
  { value: 'Maintenance', label: 'ช่างซ่อมบำรุง', approves: 'none' },
  { value: 'Reporter',    label: 'ผู้แจ้งซ่อม',     approves: 'none' },
];

const AUTH_KEY = 'mifs.currentUser';

function loadCurrentUser() {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function saveCurrentUser(u) {
  if (u) localStorage.setItem(AUTH_KEY, JSON.stringify(u));
  else localStorage.removeItem(AUTH_KEY);
}

// Can a user role approve a given approval step key?
function canApproveStep(user, stepKey) {
  if (!user) return false;
  const role = USER_ROLES.find(r => r.value === user.role);
  if (!role) return false;
  return role.approves === 'all' || role.approves === stepKey;
}
function allowedSteps(user) {
  if (!user) return [];
  const role = USER_ROLES.find(r => r.value === user.role);
  if (!role) return [];
  if (role.approves === 'all') return ['qaRisk', 'safety'];   // โฟลว์ใหม่: QA → Safety
  if (role.approves === 'none') return [];
  return ['qaRisk', 'safety'].includes(role.approves) ? [role.approves] : [];
}


// ---------------------------------------------------------------------------
// Self-registration + admin approval helpers
// ---------------------------------------------------------------------------
// Accounts that ship with the app. Cloud rows may never overwrite these and
// nobody may register with these names.
const BUILTIN_USERNAMES = ['admin', 'maint', 'manager', 'qa', 'safety', 'coo'];

// Account status: undefined/'approved' = can log in, 'pending' = waiting for
// an admin, 'rejected' = declined by an admin.
const USER_STATUS = {
  approved: { label: 'อนุมัติแล้ว',   tag: 'tag-good' },
  pending:  { label: 'รออนุมัติ',     tag: 'tag-warn' },
  rejected: { label: 'ไม่อนุมัติ',    tag: 'tag-bad'  },
};
const userStatus = (u) => (u && u.status) || 'approved';

// SHA-256(username + password). New accounts never store the plain password.
async function hashPassword(username, password) {
  if (!(window.crypto && window.crypto.subtle)) {
    throw new Error('เบราว์เซอร์นี้ไม่รองรับการเข้ารหัสรหัสผ่าน (ต้องเปิดผ่าน https)');
  }
  const data = new TextEncoder().encode('mifs:' + String(username).toLowerCase() + ':' + password);
  const buf = await window.crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  return 'sha256:' + hex;
}

async function verifyPassword(user, password) {
  if (user.passwordHash) {
    try { return user.passwordHash === await hashPassword(user.username, password); }
    catch { return false; }
  }
  return String(user.password) === password;   // legacy / seeded accounts
}

// The row shape stored in the "Users" Google Sheet (fixed key order so the
// sheet header is the same no matter which device writes first).
function userToRow(u) {
  return {
    username:     u.username,
    name:         u.name || '',
    department:   u.department || '',
    phone:        u.phone || '',
    role:         u.role || 'Reporter',
    status:       userStatus(u),
    passwordHash: u.passwordHash || '',
    createdAt:    u.createdAt || '',
    approvedBy:   u.approvedBy || '',
    approvedAt:   u.approvedAt || '',
  };
}

// Pull the Users sheet and fold it into the local list. Cloud wins for
// registered accounts; built-in accounts are never touched.
function mergeCloudUsers(local, rows) {
  const map = new Map((local || []).map(u => [u.username, u]));
  for (const r of rows || []) {
    const username = String(r.username || '').trim().toLowerCase();
    if (!username) continue;
    if (BUILTIN_USERNAMES.includes(username)) {   // บัญชีในตัว: รับเฉพาะรหัสผ่านที่ผู้ใช้เปลี่ยนเอง
      if (r.passwordHash && map.has(username)) { const b = { ...map.get(username), passwordHash: r.passwordHash, synced: true }; delete b.password; map.set(username, b); }
      continue;
    }
    const prev = map.get(username) || {};
    const next = {
      ...prev,
      username,
      name:       r.name || prev.name || username,
      department: r.department || '',
      phone:      r.phone ? String(r.phone) : '',
      role:       r.role || prev.role || 'Reporter',
      status:     r.status || 'approved',
      createdAt:  r.createdAt || prev.createdAt || '',
      approvedBy: r.approvedBy || '',
      approvedAt: r.approvedAt || '',
      synced:     true,
    };
    if (r.passwordHash) { next.passwordHash = r.passwordHash; delete next.password; }
    map.set(username, next);
  }
  // บัญชีที่เคยซิงก์แล้วแต่ไม่มีในชีตอีกต่อไป (เช่น ถูกเปลี่ยน Username) → เอาออกจากเครื่องนี้
  if ((rows || []).length > 0) {
    const inRows = new Set((rows || []).map(r => String(r.username || '').trim().toLowerCase()));
    for (const [k, u] of Array.from(map.entries())) {
      if (u && u.synced === true && !BUILTIN_USERNAMES.includes(k) && !inRows.has(k)) map.delete(k);
    }
  }
  return Array.from(map.values());
}

// Save one account to the sheet (update, or append if the row is missing).
// Returns true on success.
async function cloudSaveUser(user) {
  if (!window.Api) return false;
  const row = userToRow(user);
  const r = await window.Api.update('Users', row.username, 'username', row);
  if (r && r.ok && r.data === true) return true;
  if (r && r.ok) {                       // row not found → add it
    const a = await window.Api.append('Users', row);
    return !!(a && a.ok);
  }
  return false;
}

// Refresh local users from the sheet and push any local-only (unsynced)
// registrations. Returns the merged list, or null if the cloud is unreachable.
async function syncUsersFromCloud(localUsers) {
  if (!window.Api) return null;
  const r = await window.Api.list('Users');
  if (!(r && r.ok && Array.isArray(r.data))) return null;
  let merged = mergeCloudUsers(localUsers, r.data);
  const inCloud = new Set(r.data.map(x => String(x.username || '').toLowerCase()));
  for (const u of merged) {
    // ชีต Users บนคลาวด์ว่าง (เช่น ย้ายฐานข้อมูล) แต่เครื่องนี้มีบัญชีอยู่ → ส่งขึ้นชีตทั้งหมด เพื่อให้เครื่องอื่น/มือถือล็อกอินได้
    const cloudEmpty = r.data.length === 0 && !!u.passwordHash && !BUILTIN_USERNAMES.includes(u.username);
    if ((u.synced === false || cloudEmpty) && !inCloud.has(u.username)) {
      if (await cloudSaveUser(u)) merged = merged.map(x => x.username === u.username ? { ...x, synced: true } : x);
    }
  }
  return merged;
}

// ---- Visual: current-user chip (header) ----
const UserChip = ({ user, onClick }) => (
  <button onClick={onClick} className="btn btn-sm btn-ghost"
          title={user ? 'คลิกเพื่อออกจากระบบ' : 'คลิกเพื่อเข้าสู่ระบบ'}>
    <Icon name="user" size={14} />
    {user ? (
      <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.1 }}>
        <span style={{ fontSize: '0.82rem' }}>{user.name}</span>
        <span style={{ fontSize: '0.65rem', color: 'var(--ink-faint)', fontWeight: 500 }}>{user.role}</span>
      </span>
    ) : (
      <span>เข้าสู่ระบบ</span>
    )}
  </button>
);

// ---- Login dialog ----
// ช่องรหัสผ่านที่กด "ดู" เพื่อแสดงรหัสได้
const PwdInput = ({ value, onChange, placeholder, autoComplete }) => {
  const [show, setShow] = React.useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <input className="input" type={show ? 'text' : 'password'} value={value} onChange={onChange} placeholder={placeholder}
             autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false} style={{ paddingRight: 56 }} />
      <button type="button" onClick={() => setShow(x => !x)} aria-label={show ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
              style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--ink-dim)', fontWeight: 600, fontSize: '0.85rem' }}>
        {show ? 'ซ่อน' : 'ดู'}
      </button>
    </div>
  );
};

const LoginDialog = ({ users, onClose, onLogin, onUsersSync, onRegister, message }) => {
  const [u, setU] = React.useState('');
  const [p, setP] = React.useState('');
  const [err, setErr] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [mode, setMode] = React.useState('login');   // 'login' | 'register'
  const [notice, setNotice] = React.useState('');

  const submit = async (e) => {
    e && e.preventDefault();
    if (busy) return;
    setErr(''); setBusy(true);
    try {
      // Pick up approvals made on another device before checking.
      let list = users || [];
      const merged = await syncUsersFromCloud(list);
      if (merged) { list = merged; onUsersSync && onUsersSync(merged); }

      const name = u.trim().toLowerCase();
      const user = list.find(x => String(x.username).toLowerCase() === name);
      if (!user || !(await verifyPassword(user, p))) { setErr('Username หรือ Password ไม่ถูกต้อง'); return; }
      const st = userStatus(user);
      if (st === 'pending')  { setErr('บัญชีนี้ยังรอการอนุมัติจากผู้ดูแลระบบ'); return; }
      if (st === 'rejected') { setErr('บัญชีนี้ไม่ได้รับการอนุมัติ กรุณาติดต่อผู้ดูแลระบบ'); return; }
      onLogin({ username: user.username, name: user.name, role: user.role, loggedInAt: new Date().toISOString() });
    } finally { setBusy(false); }
  };

  if (mode === 'register') {
    return (
      <RegisterForm users={users} onUsersSync={onUsersSync} onRegister={onRegister}
                    onClose={onClose}
                    onBack={(msg) => { if (msg) setNotice(msg); setMode('login'); }} />
    );
  }

  return (
    <Modal open={true} onClose={onClose} title="เข้าสู่ระบบ" size="sm"
           footer={
             <>
               <button className="btn btn-ghost" onClick={onClose}>ยกเลิก</button>
               <button className="btn btn-primary" onClick={submit} disabled={busy}>
                 <Icon name="check" size={14} /> {busy ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบ'}
               </button>
             </>
           }>
      <form onSubmit={submit} className="flex flex-col gap-3">
        {notice && (
          <div className="rounded-xl px-3 py-2" style={{
            background: 'rgba(52,227,165,0.12)', border: '1px solid rgba(52,227,165,0.4)',
            fontSize: '0.85rem',
          }}>{notice}</div>
        )}
        {message && (
          <div className="rounded-xl px-3 py-2" style={{
            background: 'rgba(108,140,255,0.12)', border: '1px solid rgba(108,140,255,0.35)',
            fontSize: '0.85rem',
          }}>{message}</div>
        )}
        <Field label="Username" required>
          <input className="input" value={u} onChange={e => setU(e.target.value)} autoFocus placeholder="ชื่อผู้ใช้" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </Field>
        <Field label="Password" required>
          <PwdInput value={p} onChange={e => setP(e.target.value)} placeholder="รหัสผ่าน" />
        </Field>
        {err && <div style={{ color: '#ff8aa1', fontSize: '0.85rem' }}>{err}</div>}
        <button type="submit" style={{ display: 'none' }} />
        <div className="glass-soft rounded-xl px-3 py-2 flex items-center justify-between gap-2" style={{ fontSize: '0.85rem' }}>
          <span style={{ color: 'var(--ink-dim)' }}>ยังไม่มีบัญชี?</span>
          <button type="button" className="btn btn-sm" onClick={() => { setErr(''); setNotice(''); setMode('register'); }}>
            <Icon name="plus" size={13} /> ลงทะเบียนใช้งาน
          </button>
        </div>
        <div className="glass-soft rounded-xl px-3 py-2" style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>ทดสอบ — บัญชีตัวอย่าง</div>
          <div>admin / manager / qa / safety / coo / maint · รหัส 1234</div>
        </div>
      </form>
    </Modal>
  );
};

// ---- Registration form (shown inside the login dialog) ----
const RegisterForm = ({ users, onUsersSync, onRegister, onClose, onBack }) => {
  const [f, setF] = React.useState({ username: '', name: '', department: '', phone: '', password: '', confirm: '' });
  const [err, setErr] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const set = (k) => (e) => setF(prev => ({ ...prev, [k]: e.target.value }));

  const submit = async (e) => {
    e && e.preventDefault();
    if (busy) return;
    setErr('');
    const username = f.username.trim().toLowerCase();
    const name = f.name.trim();
    if (!/^[a-z0-9_.]{4,20}$/.test(username)) { setErr('Username ต้องเป็นตัวอักษรอังกฤษ ตัวเลข _ หรือ . ยาว 4–20 ตัว'); return; }
    if (!name) { setErr('กรุณากรอกชื่อ-สกุล'); return; }
    if (f.password.length < 6) { setErr('รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร'); return; }
    if (f.password !== f.confirm) { setErr('รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน'); return; }

    setBusy(true);
    try {
      // Check against the latest list (including other devices) first.
      let list = users || [];
      const merged = await syncUsersFromCloud(list);
      if (merged) { list = merged; onUsersSync && onUsersSync(merged); }
      if (BUILTIN_USERNAMES.includes(username) || list.some(x => String(x.username).toLowerCase() === username)) {
        setErr('Username นี้ถูกใช้แล้ว กรุณาเลือกชื่ออื่น'); return;
      }

      const user = {
        username, name,
        department: f.department.trim(),
        phone: f.phone.trim(),
        role: 'Reporter',
        status: 'pending',
        passwordHash: await hashPassword(username, f.password),
        createdAt: new Date().toISOString(),
        synced: false,
      };
      const ok = await cloudSaveUser(user);
      user.synced = ok;
      onRegister && onRegister(user);
      onBack(ok
        ? 'ส่งคำขอลงทะเบียนแล้ว กรุณารอผู้ดูแลระบบอนุมัติ จากนั้นจึงเข้าสู่ระบบได้'
        : 'บันทึกคำขอไว้ในเครื่องนี้แล้ว แต่ส่งไปยังระบบกลางไม่สำเร็จ ระบบจะลองส่งใหม่อัตโนมัติเมื่อเชื่อมต่อได้ — หากผู้ดูแลยังไม่เห็นคำขอ กรุณาแจ้งผู้ดูแลระบบ');
    } catch (ex) {
      setErr(String(ex && ex.message || ex));
    } finally { setBusy(false); }
  };

  return (
    <Modal open={true} onClose={onClose} title="ลงทะเบียนใช้งาน" size="sm"
           footer={
             <>
               <button className="btn btn-ghost" onClick={() => onBack()} disabled={busy}>กลับ</button>
               <button className="btn btn-primary" onClick={submit} disabled={busy}>
                 <Icon name="check" size={14} /> {busy ? 'กำลังส่ง...' : 'ส่งคำขอ'}
               </button>
             </>
           }>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="glass-soft rounded-xl px-3 py-2" style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>
          หลังส่งคำขอ ผู้ดูแลระบบจะตรวจสอบและกำหนดสิทธิ์ให้ ต้องได้รับอนุมัติก่อนจึงจะเข้าสู่ระบบได้
        </div>
        <Field label="ชื่อ-สกุล" required>
          <input className="input" value={f.name} onChange={set('name')} autoFocus placeholder="เช่น สมชาย ใจดี" />
        </Field>
        <Field label="Username" required hint="อังกฤษ/ตัวเลข/_/. ยาว 4–20 ตัว">
          <input className="input" value={f.username} onChange={set('username')} placeholder="ชื่อผู้ใช้" autoComplete="off" />
        </Field>
        <Field label="แผนก / ตำแหน่ง">
          <input className="input" list="dept-opts" value={f.department} onChange={set('department')} placeholder="เลือกหรือพิมพ์ เช่น ฝ่ายผลิต" />
          <datalist id="dept-opts">{['ฝ่ายผลิต (PRP PRC PRB UHT)', 'WH', 'QA/QC', 'HR', 'R&D', 'ACC', 'Office', 'Safety', 'ENV', 'Eng'].map(x => <option key={x} value={x} />)}</datalist>
        </Field>
        <Field label="เบอร์โทร">
          <input className="input" value={f.phone} onChange={set('phone')} placeholder="08x-xxx-xxxx" inputMode="tel" />
        </Field>
        <Field label="Password" required hint="อย่างน้อย 6 ตัวอักษร">
          <PwdInput value={f.password} onChange={set('password')} autoComplete="new-password" />
        </Field>
        <Field label="ยืนยัน Password" required>
          <PwdInput value={f.confirm} onChange={set('confirm')} autoComplete="new-password" />
        </Field>
        {err && <div style={{ color: '#ff8aa1', fontSize: '0.85rem' }}>{err}</div>}
        <button type="submit" style={{ display: 'none' }} />
      </form>
    </Modal>
  );
};

Object.assign(window, {
  USER_ROLES, AUTH_KEY,
  loadCurrentUser, saveCurrentUser,
  canApproveStep, allowedSteps,
  UserChip, LoginDialog, RegisterForm,
  BUILTIN_USERNAMES, USER_STATUS, userStatus,
  hashPassword, verifyPassword, userToRow,
  mergeCloudUsers, cloudSaveUser, syncUsersFromCloud,
});


// ---- เปลี่ยนรหัสผ่านของตัวเอง (เมนู "ตั้งค่าความเป็นส่วนตัว") ----
// บันทึกขึ้นชีต Users ก่อน แล้วค่อยเปลี่ยนในเครื่อง (ถ้าชีตไม่สำเร็จจะไม่เปลี่ยน เพราะรอบ sync ถัดไปจะดึงรหัสเก่ากลับมา)
// แถวซ้ำของ username เดียวกันในชีตจะถูกจัดให้เหลือแถวเดียวที่เป็นรหัสใหม่
async function cloudSetPassword(user, hash) {
  if (!window.Api) return false;
  const u = { ...user, passwordHash: hash };
  const key = String(u.username || '').trim().toLowerCase();
  const rowsOf = async () => {
    const r = await window.Api.list('Users');
    const d = r && r.ok ? (r.data || r.rows) : null;
    if (!Array.isArray(d)) return null;
    return d.filter(x => String(x.username || '').trim().toLowerCase() === key);
  };
  if (!(await cloudSaveUser(u))) return false;
  let rows = await rowsOf();
  if (!rows) return false;
  if (rows.length > 0 && rows.every(x => x.passwordHash === hash)) return true;
  for (let i = 0; i < 6 && rows && rows.length; i++) {
    await window.Api.remove('Users', rows[0].username, 'username');
    rows = await rowsOf();
  }
  if (!rows || rows.length) return false;
  const a = await window.Api.append('Users', userToRow(u));
  if (!(a && a.ok)) return false;
  rows = await rowsOf();
  return !!rows && rows.length > 0 && rows.every(x => x.passwordHash === hash);
}

// เปลี่ยน Username: เพิ่มแถวใหม่ก่อน แล้วค่อยลบแถวเก่า (ไม่ให้บัญชีหายระหว่างทาง ถ้าลบเก่าไม่ได้จะถอนแถวใหม่กลับ)
async function cloudRenameUser(user, oldKey, newKey, hash) {
  if (!window.Api) return false;
  const nu = { ...user, username: newKey, passwordHash: hash };
  const rowsOf = async (k) => {
    const r = await window.Api.list('Users');
    const d = r && r.ok ? (r.data || r.rows) : null;
    if (!Array.isArray(d)) return null;
    return d.filter(x => String(x.username || '').trim().toLowerCase() === k);
  };
  const a = await window.Api.append('Users', userToRow(nu));
  if (!(a && a.ok)) return false;
  const ins = await rowsOf(newKey);
  if (!ins || ins.length < 1) return false;
  let old = await rowsOf(oldKey);
  for (let i = 0; i < 6 && old && old.length; i++) {
    await window.Api.remove('Users', old[0].username, 'username');
    old = await rowsOf(oldKey);
  }
  if (!old || old.length) {
    for (let i = 0; i < 3; i++) await window.Api.remove('Users', newKey, 'username');
    return false;
  }
  return true;
}

const PageSettings = ({ db, setDb, currentUser, requestLogin }) => {
  const [f2, setF2] = React.useState({ name: '', cur: '' });
  const [msg2, setMsg2] = React.useState(null);
  const [f, setF] = React.useState({ cur: '', next: '', confirm: '' });
  const [msg, setMsg] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  if (!currentUser) {
    return (
      <Card>
        <div className="h1" style={{ marginBottom: 8 }}>ตั้งค่าความเป็นส่วนตัว</div>
        <div style={{ color: 'var(--ink-dim)', marginBottom: 12 }}>กรุณาเข้าสู่ระบบก่อน</div>
        <button className="btn btn-primary" onClick={() => requestLogin && requestLogin('')}>เข้าสู่ระบบ</button>
      </Card>
    );
  }
  const uname = String(currentUser.username || '').toLowerCase();
  const me = (db.users || []).find(x => x && String(x.username).toLowerCase() === uname) || currentUser;
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setMsg(null); };
  const submit = async () => {
    if (busy) return;
    if (!f.cur) { setMsg({ ok: false, text: 'กรอกรหัสผ่านปัจจุบัน' }); return; }
    if (f.next.length < 6) { setMsg({ ok: false, text: 'รหัสผ่านใหม่ต้องยาวอย่างน้อย 6 ตัวอักษร' }); return; }
    if (f.next !== f.confirm) { setMsg({ ok: false, text: 'รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน' }); return; }
    if (f.next === f.cur) { setMsg({ ok: false, text: 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม' }); return; }
    setBusy(true);
    try {
      if (!(await verifyPassword(me, f.cur))) { setMsg({ ok: false, text: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' }); return; }
      const hash = await hashPassword(uname, f.next);
      const ok = await cloudSetPassword(me, hash);
      if (!ok) { setMsg({ ok: false, text: 'บันทึกขึ้นระบบกลางไม่สำเร็จ จึงยังไม่ได้เปลี่ยนรหัสผ่าน กรุณาตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง' }); return; }
      setDb(prev => ({ ...prev, users: (prev.users || []).map(x => {
        if (!x || String(x.username).toLowerCase() !== uname) return x;
        const n = { ...x, passwordHash: hash, synced: true }; delete n.password; return n;
      }) }));
      setF({ cur: '', next: '', confirm: '' });
      setMsg({ ok: true, text: 'เปลี่ยนรหัสผ่านเรียบร้อย ครั้งต่อไปให้เข้าสู่ระบบด้วยรหัสผ่านใหม่ (ทุกเครื่อง)' });
    } catch (e) {
      setMsg({ ok: false, text: 'เกิดข้อผิดพลาด: ' + (e && e.message ? e.message : e) });
    } finally { setBusy(false); }
  };
  const submitName = async () => {
    if (busy) return;
    const nu = f2.name.trim().toLowerCase();
    const bad = (text) => setMsg2({ ok: false, text });
    if (BUILTIN_USERNAMES.includes(uname)) { bad('บัญชีระบบ (' + uname + ') ไม่สามารถเปลี่ยน Username ได้'); return; }
    if (!/^[a-z0-9_.]{4,20}$/.test(nu)) { bad('Username ต้องเป็นตัวอักษรอังกฤษ ตัวเลข _ หรือ . ยาว 4–20 ตัว'); return; }
    if (nu === uname) { bad('Username ใหม่ซ้ำกับของเดิม'); return; }
    if (BUILTIN_USERNAMES.includes(nu) || (db.users || []).some(x => x && String(x.username).toLowerCase() === nu)) { bad('Username นี้ถูกใช้แล้ว กรุณาเลือกชื่ออื่น'); return; }
    if (!f2.cur) { bad('กรอกรหัสผ่านปัจจุบันเพื่อยืนยัน'); return; }
    setBusy(true);
    try {
      if (!(await verifyPassword(me, f2.cur))) { bad('รหัสผ่านปัจจุบันไม่ถูกต้อง'); return; }
      const lr = await window.Api.list('Users');
      const rowsAll = lr && lr.ok ? (lr.data || lr.rows) : null;
      if (!Array.isArray(rowsAll)) { bad('ตรวจสอบ Username กับระบบกลางไม่ได้ กรุณาลองอีกครั้ง'); return; }
      if (rowsAll.some(x => String(x.username || '').trim().toLowerCase() === nu)) { bad('Username นี้ถูกใช้แล้ว กรุณาเลือกชื่ออื่น'); return; }
      const hash = await hashPassword(nu, f2.cur);   // รหัสผ่านผูกกับ Username จึงต้องเข้ารหัสใหม่
      const ok = await cloudRenameUser(me, uname, nu, hash);
      if (!ok) { bad('บันทึกขึ้นระบบกลางไม่สำเร็จ จึงยังไม่ได้เปลี่ยน Username กรุณาลองอีกครั้ง'); return; }
      setDb(prev => ({
        ...prev,
        users: (prev.users || []).map(x => {
          if (!x || String(x.username).toLowerCase() !== uname) return x;
          const n = { ...x, username: nu, passwordHash: hash, synced: true }; delete n.password; return n;
        }),
        technicians: (prev.technicians || []).map(t => (t && String(t.username || '').toLowerCase() === uname) ? { ...t, username: nu } : t),
      }));
      try { window.saveCurrentUser && window.saveCurrentUser({ ...currentUser, username: nu }); } catch (e) {}
      setF2({ name: '', cur: '' });
      setMsg2({ ok: true, text: 'เปลี่ยน Username เป็น ' + nu + ' เรียบร้อย กำลังโหลดหน้าใหม่... ครั้งต่อไปให้เข้าสู่ระบบด้วย Username ใหม่' });
      setTimeout(async () => { try { if (window.Cloud && window.Cloud.flush) await window.Cloud.flush(); } catch (e) {} location.reload(); }, 1500);
    } catch (e) {
      bad('เกิดข้อผิดพลาด: ' + (e && e.message ? e.message : e));
    } finally { setBusy(false); }
  };
  const row = (k, v) => (
    <div style={{ display: 'flex', gap: 12, padding: '.35rem 0', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
      <div style={{ width: 110, color: 'var(--ink-faint)', fontSize: '.82rem' }}>{k}</div>
      <div style={{ fontWeight: 600 }}>{v || '-'}</div>
    </div>
  );
  return (
    <div className="flex flex-col gap-4" style={{ maxWidth: 560 }}>
      <Card>
        <div className="h1 flex items-center gap-2" style={{ marginBottom: 10 }}><Icon name="user" size={20} /> ตั้งค่าความเป็นส่วนตัว</div>
        {row('ชื่อ-สกุล', me.name)}
        {row('Username', me.username)}
        {row('แผนก', me.department)}
        {row('สิทธิ์', me.role)}
      </Card>
      <Card>
        <div className="h2" style={{ marginBottom: 10, fontWeight: 700 }}>เปลี่ยน Username</div>
        {BUILTIN_USERNAMES.includes(uname) ? (
          <div style={{ color: 'var(--ink-dim)', fontSize: '.9rem' }}>บัญชีระบบ ({uname}) ไม่สามารถเปลี่ยน Username ได้</div>
        ) : (
          <div className="flex flex-col gap-3">
            <div><label className="label">Username ใหม่ (a-z 0-9 _ . ยาว 4–20 ตัว)</label>
              <input className="input" value={f2.name} onChange={(e) => { setF2({ ...f2, name: e.target.value }); setMsg2(null); }} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={uname} /></div>
            <div><label className="label">รหัสผ่านปัจจุบัน (เพื่อยืนยัน)</label>
              <PwdInput value={f2.cur} onChange={(e) => { setF2({ ...f2, cur: e.target.value }); setMsg2(null); }} autoComplete="current-password" /></div>
            {msg2 && <div style={{ color: msg2.ok ? '#34e3a5' : '#ff7a8a', fontSize: '.9rem' }}>{msg2.text}</div>}
            <div><button className="btn btn-primary" onClick={submitName} disabled={busy}>{busy ? 'กำลังบันทึก...' : 'เปลี่ยน Username'}</button></div>
          </div>
        )}
      </Card>
      <Card>
        <div className="h2" style={{ marginBottom: 10, fontWeight: 700 }}>เปลี่ยนรหัสผ่าน</div>
        <div className="flex flex-col gap-3">
          <div><label className="label">รหัสผ่านปัจจุบัน</label><PwdInput value={f.cur} onChange={set('cur')} autoComplete="current-password" /></div>
          <div><label className="label">รหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร)</label><PwdInput value={f.next} onChange={set('next')} autoComplete="new-password" /></div>
          <div><label className="label">ยืนยันรหัสผ่านใหม่</label><PwdInput value={f.confirm} onChange={set('confirm')} autoComplete="new-password" /></div>
          {msg && <div style={{ color: msg.ok ? '#34e3a5' : '#ff7a8a', fontSize: '.9rem' }}>{msg.text}</div>}
          <div><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'กำลังบันทึก...' : 'เปลี่ยนรหัสผ่าน'}</button></div>
        </div>
      </Card>
    </div>
  );
};
window.PageSettings = PageSettings;
window.cloudSetPassword = cloudSetPassword;
window.cloudRenameUser = cloudRenameUser;
