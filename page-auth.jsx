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
  if (stepKey === 'qaApprove') return user.role === 'COO';   // อนุมัติซ่อมเป็นของ COO (หลัง QA + Safety ประเมินครบ)
  return role.approves === 'all' || role.approves === stepKey;
}
function allowedSteps(user) {
  if (!user) return [];
  const role = USER_ROLES.find(r => r.value === user.role);
  if (!role) return [];
  if (user.role === 'COO') return ['qaApprove'];
  if (role.approves === 'all') return ['qaRisk', 'safety'];   // โฟลว์: QA + Safety ประเมิน → COO อนุมัติซ่อม
  if (role.approves === 'none') return [];
  if (role.approves === 'qaRisk') return ['qaRisk'];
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
      if (map.has(username)) {
        // รหัสผ่านที่เปลี่ยนแล้วใช้ได้ทุกบัญชีในตัว; ส่วนข้อมูลที่ผู้ดูแลแก้ไข (ชื่อ/สิทธิ์/แผนก/สถานะ เช่น ถูกปิดเมื่อเปลี่ยน Username) ใช้กับทุกบัญชียกเว้น admin
        const b = { ...map.get(username) };
        if (r.passwordHash) { b.passwordHash = r.passwordHash; delete b.password; b.synced = true; }
        if (username !== 'admin') {
          if (r.name) b.name = r.name;
          if (r.role) b.role = r.role;
          b.department = r.department || '';
          if (r.status) b.status = r.status;
        }
        map.set(username, b);
      }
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
          <datalist id="dept-opts">{['ฝ่ายผลิต (PRP PRC PRB UHT)', 'WH', 'QA/QC', 'HR', 'R&D', 'ACC', 'Office', 'ฝ่ายจัดซื้อ/ขนส่ง', 'Safety', 'ENV', 'Eng'].map(x => <option key={x} value={x} />)}</datalist>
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

/* ================= Signatures (ลายเซ็นผู้เกี่ยวข้อง) =================
   เก็บในชีต "Signatures" (username, name, img, updatedAt) โดย img เป็น PNG โปร่งใสขนาดเล็ก (data URL)
   ใช้แสดงในเอกสาร PDF ตามชื่อผู้อนุมัติ/ผู้ปฏิบัติงานจริง */
const SIG_SHEET = 'Signatures';
const SIG_LS = 'mifs.sigs.v2';
// หน้าที่ของผู้ใช้ — ใช้กำหนดว่าลายเซ็นของคนนั้นขึ้นช่องไหนในเอกสาร (ถ้าไม่ติ๊กเลย = ขึ้นได้ทุกช่องตามชื่อ)
const SIG_DUTIES = [
  { key: 'report', label: 'เขียนใบแจ้งซ่อม' },
  { key: 'assess', label: 'ประเมินใบแจ้งซ่อม' },
  { key: 'accept', label: 'ตรวจรับงานใบแจ้งซ่อม' },
];
window.SIG_DUTIES = SIG_DUTIES;
const Sigs = (() => {
  let map = {};   // username(lower) -> { username, name, img, duties:[], updatedAt }
  let loaded = false;
  let loading = null;
  try { const raw = localStorage.getItem(SIG_LS); if (raw) map = JSON.parse(raw) || {}; } catch (e) { map = {}; }
  const persist = () => { try { localStorage.setItem(SIG_LS, JSON.stringify(map)); } catch (e) {} };
  const strip = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ|Mr\.?|Mrs\.?|Ms\.?)\s*/i, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const parseDuties = (x) => String(x || '').split(',').map((d) => d.trim()).filter((d) => SIG_DUTIES.some((k) => k.key === d));
  const load = (force) => {
    if (loading) return loading;
    if (loaded && !force) return Promise.resolve(map);
    const p = (async () => {
      try {
        if (!window.Api) return map;
        const r = await window.Api.list(SIG_SHEET);
        if (r && r.ok && Array.isArray(r.data)) {
          const m = {};
          r.data.forEach((x) => {
            const u = String((x && x.username) || '').trim().toLowerCase();
            const img = String((x && x.img) || '');
            const duties = parseDuties(x && x.duties);
            const okImg = img.indexOf('data:image') === 0;
            if (u && (okImg || duties.length)) m[u] = { username: u, name: String(x.name || ''), img: okImg ? img : '', duties, updatedAt: String(x.updatedAt || '') };
          });
          map = m; loaded = true; persist();
        }
      } catch (e) {}
      return map;
    })();
    loading = p;
    p.then(() => { loading = null; }, () => { loading = null; });
    return p;
  };
  const all = () => Object.keys(map).map((k) => map[k]);
  const entry = (u) => map[String(u || '').trim().toLowerCase()] || null;
  const byUser = (u) => { const x = entry(u); return x ? x.img : ''; };
  const dutiesOf = (u) => { const x = entry(u); return x ? x.duties.slice() : []; };
  // หาลายเซ็นจากชื่อ; duties = รายการหน้าที่ที่ช่องนี้ยอมรับ (ถ้าผู้ใช้ตั้งหน้าที่ไว้และไม่ตรงกับช่อง จะไม่ขึ้น)
  const byName = (n, duties) => {
    const k = strip(n);
    if (!k) return '';
    const cand = all().filter((x) => x.img);
    let hit = cand.filter((x) => strip(x.name) === k);
    if (hit.length === 0) { const fw = k.split(' ')[0]; hit = cand.filter((x) => strip(x.name).split(' ')[0] === fw); }
    if (hit.length !== 1) return '';
    const e = hit[0];
    if (duties && duties.length && e.duties.length && !e.duties.some((d) => duties.indexOf(d) >= 0)) return '';
    return e.img;
  };
  const imgsFor = (nameStr, duties) => String(nameStr || '').split(/\s*\/\s*/).map((n) => byName(n, duties)).filter(Boolean);
  // patch: { img?: string, duties?: string[] } — ฟิลด์ที่ไม่ส่งมาจะคงค่าเดิม
  const saveEntry = async (username, name, patch) => {
    const k = String(username || '').trim().toLowerCase();
    if (!k || !window.Api) return false;
    const old = entry(k) || { img: '', duties: [] };
    const img = patch && patch.img != null ? patch.img : old.img;
    const duties = patch && patch.duties ? patch.duties.filter((d) => SIG_DUTIES.some((x) => x.key === d)) : old.duties;
    const row = { username: k, name: name || old.name || '', img, duties: duties.join(','), updatedAt: new Date().toISOString() };
    const r = await window.Api.upsertMany(SIG_SHEET, 'username', [row]);
    if (!(r && r.ok)) return false;
    map[k] = { username: k, name: row.name, img, duties, updatedAt: row.updatedAt }; persist();
    return true;
  };
  // ย้ายลายเซ็น/หน้าที่ไปใช้ Username ใหม่ (เมื่อผู้ดูแลเปลี่ยน Username ของผู้ใช้)
  const rename = async (oldU, newU) => {
    const ok0 = String(oldU || '').trim().toLowerCase(), nk = String(newU || '').trim().toLowerCase();
    const o = entry(ok0);
    if (!o || !nk || ok0 === nk) return true;
    const ok = await saveEntry(nk, o.name, { img: o.img, duties: o.duties });
    if (!ok) return false;
    try { await window.Api.removeMany(SIG_SHEET, 'username', [ok0]); } catch (e) {}
    delete map[ok0]; persist();
    return true;
  };
  return { load, byUser, byName, imgsFor, dutiesOf, saveEntry, rename, has: (u) => !!byUser(u) };
})();
window.Sigs = Sigs;

// แปลงรูป/ลายเซ็นให้เป็น PNG โปร่งใส (หมึกน้ำเงินเข้ม) ตัดขอบเปล่า และจำกัดขนาดไม่ให้เกินเซลล์ของชีต
const sigProcess = (src) => new Promise((resolve, reject) => {
  const im = new Image();
  im.onload = () => {
    try {
      let maxW = 420, maxH = 160, out = '';
      for (let attempt = 0; attempt < 5; attempt++) {
        const sc = Math.min(1, maxW / im.width, maxH / im.height);
        const w = Math.max(1, Math.round(im.width * sc)), h = Math.max(1, Math.round(im.height * sc));
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const cx = cv.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
        cx.drawImage(im, 0, 0, w, h);
        const d = cx.getImageData(0, 0, w, h), p = d.data;
        let minX = w, minY = h, maxX = -1, maxY = -1;
        for (let i = 0; i < p.length; i += 4) {
          const lum = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
          let a = Math.max(0, Math.min(1, (225 - lum) / 110));
          if (a < 0.12) a = 0;
          p[i] = 15; p[i + 1] = 25; p[i + 2] = 70; p[i + 3] = Math.round(a * 255);
          if (a > 0.15) {
            const px = (i / 4) % w, py = Math.floor((i / 4) / w);
            if (px < minX) minX = px; if (px > maxX) maxX = px;
            if (py < minY) minY = py; if (py > maxY) maxY = py;
          }
        }
        if (maxX < 0) { reject(new Error('ไม่พบลายเซ็นในรูป')); return; }
        cx.putImageData(d, 0, 0);
        const m = 4, x0 = Math.max(0, minX - m), y0 = Math.max(0, minY - m);
        const cw = Math.min(w, maxX + m + 1) - x0, ch = Math.min(h, maxY + m + 1) - y0;
        const c2 = document.createElement('canvas'); c2.width = cw; c2.height = ch;
        c2.getContext('2d').drawImage(cv, x0, y0, cw, ch, 0, 0, cw, ch);
        out = c2.toDataURL('image/png');
        if (out.length <= 42000) break;
        maxW = Math.round(maxW * 0.7); maxH = Math.round(maxH * 0.7);
      }
      if (out.length > 45000) reject(new Error('รูปซับซ้อนเกินไป ลองเซ็นบนกระดาษขาวด้วยปากกาสีเข้มแล้วถ่ายใหม่')); else resolve(out);
    } catch (e) { reject(e); }
  };
  im.onerror = () => reject(new Error('อ่านรูปไม่ได้'));
  im.src = src;
});
window.sigProcess = sigProcess;

// กล่องตั้งค่าลายเซ็น + หน้าที่ของผู้ใช้: คืน { img: string|null (null = ไม่เปลี่ยน), duties: string[] } หรือ null ถ้ายกเลิก
const openSigDialog = async (u) => {
  const st = { upload: null, dirty: false };
  const cur = Sigs.dutiesOf(u.username);
  const curImg = Sigs.byUser(u.username);
  const html = '<div style="text-align:left">'
    + '<div style="font-weight:700;font-size:.9rem;margin-bottom:4px">หน้าที่ (ใช้กำหนดช่องลายเซ็นในเอกสาร)</div>'
    + SIG_DUTIES.map((d) => '<label style="display:flex;gap:8px;align-items:center;font-size:.88rem;margin:3px 0"><input type="checkbox" class="sigDuty" value="' + d.key + '"' + (cur.indexOf(d.key) >= 0 ? ' checked' : '') + '> ' + d.label + '</label>').join('')
    + '<div style="font-size:.74rem;color:#999;margin-bottom:10px">ถ้าไม่ติ๊กเลย ลายเซ็นจะขึ้นได้ทุกช่องตามชื่อ</div>'
    + '<div style="font-weight:700;font-size:.9rem;margin-bottom:4px">ลายเซ็น' + (curImg ? ' <span style="font-weight:400;color:#999">(มีอยู่แล้ว เซ็นใหม่เพื่อแทนที่)</span>' : '') + '</div>'
    + (curImg ? '<div style="background:#fff;border-radius:6px;padding:3px;display:inline-block;margin-bottom:6px"><img src="' + curImg + '" style="height:40px;display:block"></div>' : '')
    + '<div style="font-size:.82rem;margin-bottom:6px">เซ็นในกรอบด้วยนิ้วหรือเมาส์ หรือกด "อัปโหลดรูป" (พื้นหลังขาวจะถูกลบให้อัตโนมัติ)</div>'
    + '<canvas id="sigPad" width="420" height="160" style="width:100%;max-width:420px;height:auto;background:#fff;border:1px dashed #888;border-radius:8px;touch-action:none;display:block"></canvas>'
    + '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">'
    + '<button type="button" id="sigClear" class="swal2-styled swal2-cancel" style="margin:0">ล้าง</button>'
    + '<label class="swal2-styled" style="margin:0;cursor:pointer;background:#3a4a7a;color:#fff">อัปโหลดรูป<input id="sigFile" type="file" accept="image/*" style="display:none"></label>'
    + '</div></div>';
  const res = await window.Swal.fire({
    title: 'ลายเซ็น / หน้าที่: ' + (u.name || u.username),
    html,
    showCancelButton: true,
    confirmButtonText: 'บันทึก',
    cancelButtonText: 'ยกเลิก',
    didOpen: () => {
      const cv = document.getElementById('sigPad'); const cx = cv.getContext('2d');
      const blank = () => { cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.strokeStyle = '#0f1946'; cx.fillStyle = '#0f1946'; cx.lineWidth = 3; cx.lineCap = 'round'; cx.lineJoin = 'round'; };
      blank();
      let drawing = false, last = null;
      const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height }; };
      cv.addEventListener('pointerdown', (e) => {
        if (st.upload) { st.upload = null; blank(); }
        drawing = true; last = pos(e); st.dirty = true;
        try { cv.setPointerCapture(e.pointerId); } catch (x) {}
        cx.beginPath(); cx.arc(last.x, last.y, 1.5, 0, 6.3); cx.fill(); e.preventDefault();
      });
      cv.addEventListener('pointermove', (e) => {
        if (!drawing) return;
        const p = pos(e); cx.beginPath(); cx.moveTo(last.x, last.y); cx.lineTo(p.x, p.y); cx.stroke(); last = p; e.preventDefault();
      });
      const end = () => { drawing = false; };
      cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
      document.getElementById('sigClear').addEventListener('click', () => { st.upload = null; st.dirty = false; blank(); });
      document.getElementById('sigFile').addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        const fr = new FileReader();
        fr.onload = async () => {
          try {
            const out = await sigProcess(String(fr.result));
            st.upload = out; st.dirty = false; blank();
            const im = new Image();
            im.onload = () => { const sc = Math.min(1, (cv.width - 20) / im.width, (cv.height - 20) / im.height); const w = im.width * sc, h = im.height * sc; cx.drawImage(im, (cv.width - w) / 2, (cv.height - h) / 2, w, h); };
            im.src = out;
          } catch (err) { window.Swal.showValidationMessage(String(err && err.message ? err.message : err)); }
        };
        fr.readAsDataURL(f);
      });
    },
    preConfirm: async () => {
      const duties = Array.prototype.slice.call(document.querySelectorAll('.sigDuty')).filter((x) => x.checked).map((x) => x.value);
      let img = null;
      if (st.upload) img = st.upload;
      else if (st.dirty) {
        try { img = await sigProcess(document.getElementById('sigPad').toDataURL('image/png')); }
        catch (err) { window.Swal.showValidationMessage(String(err && err.message ? err.message : err)); return false; }
      }
      return { img, duties };
    },
  });
  return res && res.isConfirmed ? res.value : null;
};
window.openSigDialog = openSigDialog;

// เปิดกล่อง + บันทึกขึ้นชีต Signatures (ใช้ทั้งในหน้า "ลายเซ็น" และ "จัดการผู้ใช้งาน")
const editUserSig = async (u) => {
  await Sigs.load();
  const r = await openSigDialog(u);
  if (!r) return false;
  const ok = await Sigs.saveEntry(u.username, u.name || u.username, r);
  toast(ok ? 'success' : 'error', ok ? 'บันทึกลายเซ็น / หน้าที่แล้ว' : 'บันทึกขึ้นระบบกลางไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง');
  return ok;
};
window.editUserSig = editUserSig;

// หน้าเมนู "ลายเซ็น" (เฉพาะผู้ดูแล Eng)
const PageSignatures = ({ db }) => {
  const [, bump] = React.useState(0);
  const [q, setQ] = React.useState('');
  const [busy, setBusy] = React.useState('');
  React.useEffect(() => { Sigs.load(true).then(() => bump((x) => x + 1)); }, []);
  const roleLabel = (v) => { const r = USER_ROLES.find((x) => x.value === v); return r ? r.label : (v || ''); };
  const dutyLabel = (k) => { const d = SIG_DUTIES.find((x) => x.key === k); return d ? d.label : k; };
  const t = (q || '').trim().toLowerCase();
  const users = (db.users || [])
    .filter((u) => u && u.username && userStatus(u) === 'approved')
    .filter((u) => !t || String(u.username).toLowerCase().includes(t) || String(u.name || '').toLowerCase().includes(t) || String(u.department || '').toLowerCase().includes(t))
    .sort((a, b) => String(a.name || a.username).localeCompare(String(b.name || b.username), 'th'));
  const edit = async (u) => {
    setBusy(u.username);
    try { await editUserSig(u); bump((x) => x + 1); } finally { setBusy(''); }
  };
  const del = async (u) => {
    const r = await window.Swal.fire({ title: 'ลบลายเซ็นของ ' + (u.name || u.username) + '?', text: 'หน้าที่ที่ติ๊กไว้จะยังอยู่', icon: 'warning', showCancelButton: true, confirmButtonText: 'ลบ', cancelButtonText: 'ยกเลิก' });
    if (!r.isConfirmed) return;
    setBusy(u.username);
    try {
      const ok = await Sigs.saveEntry(u.username, u.name || u.username, { img: '' });
      bump((x) => x + 1);
      toast(ok ? 'success' : 'error', ok ? 'ลบลายเซ็นแล้ว' : 'บันทึกขึ้นระบบกลางไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง');
    } finally { setBusy(''); }
  };
  const withSig = users.filter((u) => Sigs.has(u.username)).length;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="h1" style={{ marginBottom: 4 }}>ลายเซ็นผู้เกี่ยวข้อง</div>
        <div style={{ color: 'var(--ink-dim)', fontSize: '0.88rem', marginBottom: 10 }}>
          เพิ่มลายเซ็นและกำหนดหน้าที่ของแต่ละคน เมื่อดาวน์โหลดเอกสารเป็น PDF ระบบจะใส่ลายเซ็นให้อัตโนมัติตามชื่อผู้ที่ลงนามจริงในแต่ละใบ และขึ้นเฉพาะช่องที่ตรงกับหน้าที่ (ใบแจ้งซ่อม, แบบฟอร์ม EN-Rec.227-5, ประวัติเครื่องจักร EN-Rec.105-6, รายงานสรุป) เมนูนี้อยู่ใน "จัดการผู้ใช้งาน" ของผู้ดูแลด้วย
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <input className="input" style={{ maxWidth: 280 }} placeholder="ค้นหาชื่อ / บัญชี / แผนก" value={q} onChange={(e) => setQ(e.target.value)} />
          <span style={{ fontSize: '0.85rem', color: 'var(--ink-dim)' }}>มีลายเซ็นแล้ว {withSig} / {users.length} คน</span>
        </div>
      </Card>
      <Card padding={false}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }}>
            <thead>
              <tr style={{ textAlign: 'left', fontSize: '0.8rem', color: 'var(--ink-dim)' }}>
                <th style={{ padding: '10px 12px' }}>ชื่อ</th>
                <th style={{ padding: '10px 12px' }}>บทบาท</th>
                <th style={{ padding: '10px 12px' }}>หน้าที่</th>
                <th style={{ padding: '10px 12px' }}>ลายเซ็น</th>
                <th style={{ padding: '10px 12px' }}></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const img = Sigs.byUser(u.username);
                const du = Sigs.dutiesOf(u.username);
                return (
                  <tr key={u.username} style={{ borderTop: '1px solid var(--line)' }}>
                    <td style={{ padding: '8px 12px' }}>
                      <div style={{ fontWeight: 600 }}>{u.name || u.username}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--ink-faint)' }}>{u.username}{u.department ? ' · ' + u.department : ''}</div>
                    </td>
                    <td style={{ padding: '8px 12px', fontSize: '0.85rem' }}>{roleLabel(u.role)}</td>
                    <td style={{ padding: '8px 12px', fontSize: '0.8rem' }}>
                      {du.length ? du.map((k) => <span key={k} className="tag tag-info" style={{ marginRight: 4, display: 'inline-block', marginBottom: 2 }}>{dutyLabel(k)}</span>) : <span style={{ color: 'var(--ink-faint)' }}>ทุกช่อง</span>}
                    </td>
                    <td style={{ padding: '8px 12px' }}>
                      {img
                        ? <span style={{ display: 'inline-block', background: '#fff', borderRadius: 6, padding: 3 }}><img src={img} alt="" style={{ height: 38, display: 'block' }} /></span>
                        : <span style={{ color: 'var(--ink-faint)', fontSize: '0.82rem' }}>ยังไม่มี</span>}
                    </td>
                    <td style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>
                      <button className="btn btn-primary btn-sm" disabled={busy === u.username} onClick={() => edit(u)}>{img ? 'แก้ไข' : 'เพิ่มลายเซ็น'}</button>
                      {img && <button className="btn btn-ghost btn-sm" style={{ marginLeft: 6 }} disabled={busy === u.username} onClick={() => del(u)}>ลบ</button>}
                    </td>
                  </tr>
                );
              })}
              {!users.length && <tr><td colSpan={5} style={{ padding: 16, color: 'var(--ink-dim)' }}>ไม่พบผู้ใช้</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
window.PageSignatures = PageSignatures;
