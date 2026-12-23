// ส่วนแอดมิน — page-admin.jsx
function PageAdmin({ db, setDb, nav }) {
  // ช่างซ่อมบำรุง + ผู้ใช้งาน(บทบาทช่าง) = ข้อมูลชุดเดียวกัน (ใช้ชื่อตามบัญชี)
  React.useEffect(() => {
    if (window.reconcileTechnicians && window.reconcileTechnicians(db)) setDb(prev => window.reconcileTechnicians(prev) || prev);
  }, [db.users, db.technicians]);
  const [tab, setTab] = React.useState('general');

  const pendingCount = (db.users || []).filter(u => u.status === 'pending').length;

  const tabs = [
    { key: 'general',     label: 'ข้อมูลทั่วไป',  icon: 'cog' },
    { key: 'machines',    label: 'เครื่องจักร',   icon: 'machine' },
    { key: 'technicians', label: 'ช่างซ่อมบำรุง', icon: 'user' },
    { key: 'owners',      label: 'เจ้าของพื้นที่', icon: 'user' },
    { key: 'pm',          label: 'รายการ PM',     icon: 'calendar' },
    { key: 'users',       label: 'ผู้ใช้งาน',     icon: 'shield' },
    { key: 'sync',        label: 'การเชื่อมต่อ', icon: 'link' },
    { key: 'notify',      label: 'ทดสอบแจ้งเตือน', icon: 'bell' },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card padding={false}>
        <div className="px-6 pt-6 pb-4 flex items-center gap-3 flex-wrap" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="rounded-2xl flex items-center justify-center"
               style={{ width: 44, height: 44, background: 'linear-gradient(135deg, rgba(108,140,255,0.25), rgba(56,224,255,0.25))', border:'1px solid rgba(108,140,255,0.4)', color:'#a8d2ff' }}>
            <Icon name="shield" size={22} />
          </div>
          <div>
            <div className="h1">ส่วนผู้ดูแลระบบ</div>
            <div style={{ fontSize: '0.86rem', color: 'var(--ink-dim)' }}>เข้าใช้งานในฐานะ Admin · จัดการการตั้งค่าและข้อมูลหลัก</div>
          </div>
        </div>
        <div className="px-6 py-3 flex gap-2 flex-wrap" style={{ borderBottom: '1px solid var(--line)' }}>
          {tabs.map(t => (
            <button key={t.key}
                    className={'btn btn-sm ' + (tab === t.key ? 'btn-primary' : 'btn-ghost')}
                    onClick={() => setTab(t.key)}>
              <Icon name={t.icon} size={14} /> {t.label}
              {t.key === 'users' && pendingCount > 0 && (
                <span className="tag tag-warn" style={{ padding: '0 7px', marginLeft: 2 }}>{pendingCount}</span>
              )}
            </button>
          ))}
        </div>
        <div className="p-6">
          {tab === 'general'     && <AdminGeneral db={db} setDb={setDb} />}
          {tab === 'machines'    && <AdminMachines db={db} setDb={setDb} nav={nav} />}
          {tab === 'technicians' && <AdminTechnicians db={db} setDb={setDb} />}
          {tab === 'owners'      && <AdminAreaOwners db={db} />}
          {tab === 'pm'          && <AdminPM db={db} setDb={setDb} />}
          {tab === 'users'       && <AdminUsers db={db} setDb={setDb} />}
          {tab === 'sync'        && <AdminSync db={db} setDb={setDb} />}
          {tab === 'notify'      && <AdminNotifyTest db={db} />}
        </div>
      </Card>
    </div>
  );
}

// ---- เจ้าของพื้นที่ (ผจก.แผนก/ผจก.) ที่ผู้ดูแลระบบกำหนด : ชีต AreaOwners (area, username, name, updatedAt) ----
window.AreaOwners = (() => {
  const KEY = 'mifs.areaOwners.v1';
  let map = {};
  try { map = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) {}
  const subs = new Set();
  const norm = (a) => String(a || '').trim().toLowerCase();
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(map)); } catch (e) {} subs.forEach(f => { try { f(); } catch (e) {} }); };
  const load = async () => {
    try {
      if (!window.Api) return false;
      const r = await window.Api.list('AreaOwners');
      if (r && r.ok && Array.isArray(r.data)) {
        const m = {};
        r.data.forEach(x => { if (x && x.area) m[norm(x.area)] = { area: String(x.area), username: String(x.username || ''), name: String(x.name || ''), writers: String(x.writers || '') }; });
        map = m; persist(); return true;
      }
    } catch (e) {}
    return false;
  };
  const get = (a) => map[norm(a)] || null;
  const set = async (area, user, writers) => {
    const prev = get(area) || {};
    const row = {
      area,
      username: user === undefined ? (prev.username || '') : (user ? user.username : ''),
      name: user === undefined ? (prev.name || '') : (user ? user.name : ''),
      writers: writers === undefined ? (prev.writers || '') : writers,
      updatedAt: new Date().toISOString(),
    };
    try {
      const r = await window.Api.update('AreaOwners', area, 'area', row);
      let ok = !!(r && r.ok);
      if (ok && r.data !== true) { const a = await window.Api.append('AreaOwners', row); ok = !!(a && a.ok); }
      if (ok) { map[norm(area)] = row; persist(); }
      return ok;
    } catch (e) { return false; }
  };
  load();
  setInterval(load, 60000);
  return { load, get, set, subscribe: (f) => { subs.add(f); return () => subs.delete(f); } };
})();

function AdminAreaOwners({ db }) {
  const [, tick] = React.useState(0);
  const [busy, setBusy] = React.useState('');
  React.useEffect(() => {
    const un = window.AreaOwners.subscribe(() => tick(x => x + 1));
    window.AreaOwners.load();
    if (window.Sigs) window.Sigs.load(true).then(() => tick(x => x + 1));
    return un;
  }, []);
  const hasSig = (u) => !!(window.Sigs && (window.Sigs.byUser(u.username) || window.Sigs.byUser(String(u.username).toLowerCase())));
  // เลือกได้เฉพาะผู้ใช้งานที่ได้รับอนุมัติและมีลายเซ็นในระบบ
  const cands = (db.users || []).filter(u => u && u.username && (!u.status || u.status === 'approved') && hasSig(u));
  const mgrFirst = cands.slice().sort((a, b) => (b.role === 'DeptManager') - (a.role === 'DeptManager'));
  const areas = (() => {
    const l = [...(typeof AREAS !== 'undefined' ? AREAS : [])];
    for (const m of (db.machines || [])) if (m.area && !l.includes(m.area)) l.push(m.area);
    return l;
  })();
  const autoOf = (a) => (db.users || []).find(u => u && u.role === 'DeptManager' && (!u.status || u.status === 'approved') && ((window.deptAreas && window.deptAreas(u.department)) || []).some(x => String(x).toLowerCase() === String(a).toLowerCase()));
  const done = (ok, msg) => toast(ok ? 'success' : 'error', ok ? msg : 'บันทึกไปที่ Google Sheet ไม่สำเร็จ ลองใหม่อีกครั้ง');
  const changeMgr = async (area, username) => {
    const u = cands.find(x => x.username === username) || null;
    setBusy(area); const ok = await window.AreaOwners.set(area, u); setBusy('');
    done(ok, 'บันทึกผู้จัดการแผนกของ ' + area + ' เรียบร้อย');
  };
  const toggleWriter = async (area, username, curList) => {
    const next = curList.includes(username) ? curList.filter(x => x !== username) : [...curList, username];
    setBusy(area); const ok = await window.AreaOwners.set(area, undefined, next.join(',')); setBusy('');
    done(ok, 'บันทึกผู้เขียนใบแจ้งซ่อมของ ' + area + ' เรียบร้อย');
  };
  return (
    <div>
      <div style={{ color: 'var(--ink-dim)', fontSize: '0.9rem', lineHeight: 1.7, marginBottom: 12 }}>
        กำหนดของแต่ละพื้นที่/แผนก: <b>ผู้จัดการแผนก (เจ้าของพื้นที่)</b> ที่จะขึ้นลายเซ็นในใบแจ้งซ่อม และ <b>ผู้เขียนใบแจ้งซ่อม</b> ที่เลือกเป็นผู้แจ้งได้
        (เลือกได้เฉพาะผู้ใช้งานที่มีลายเซ็นในระบบ — {cands.length} คน) ถ้าไม่กำหนดผู้เขียน หน้าแจ้งซ่อมจะพิมพ์ชื่อเองได้ตามเดิม
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        {areas.map(a => {
          const cur = window.AreaOwners.get(a) || {};
          const auto = autoOf(a);
          const wl = String(cur.writers || '').split(',').map(x => x.trim()).filter(Boolean);
          return (
            <div key={a} style={{ border: '1px solid var(--line, rgba(255,255,255,0.15))', borderRadius: 12, padding: 12 }}>
              <div className="h2" style={{ marginBottom: 8 }}>พื้นที่ {a}</div>
              <Field label="ผู้จัดการแผนก (เจ้าของพื้นที่)">
                <select className="select" disabled={busy === a} value={cur.username || ''} onChange={e => changeMgr(a, e.target.value)}>
                  <option value="">{auto ? 'อัตโนมัติ: ' + auto.name : 'อัตโนมัติ (ยังไม่มีผู้จัดการแผนกนี้)'}</option>
                  {mgrFirst.map(u => <option key={u.username} value={u.username}>{u.name}{u.department ? ' (' + u.department + ')' : ''}</option>)}
                </select>
              </Field>
              <Field label={'ผู้เขียนใบแจ้งซ่อม (' + wl.length + ' คน)'}>
                <div className="flex gap-2 flex-wrap">
                  {cands.map(u => {
                    const on = wl.some(x => x.toLowerCase() === u.username.toLowerCase());
                    return (
                      <button type="button" key={u.username} disabled={busy === a}
                              className={'btn btn-sm ' + (on ? 'btn-primary' : 'btn-ghost')}
                              onClick={() => toggleWriter(a, u.username, wl)}>
                        {u.name}
                      </button>
                    );
                  })}
                </div>
              </Field>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AdminGeneral({ db, setDb }) {
  const [form, setForm] = React.useState(db.settings);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const save = () => {
    setDb(prev => ({ ...prev, settings: form }));
    toast('success', 'บันทึกการตั้งค่าเรียบร้อย');
  };
  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
      <Field label="ชื่อระบบ"><input className="input" value={form.systemName} onChange={e => set('systemName', e.target.value)} /></Field>
      <Field label="ชื่อบริษัท/โรงงาน"><input className="input" value={form.company} onChange={e => set('company', e.target.value)} /></Field>
      <Field label="ชื่อแผนก"><input className="input" value={form.department} onChange={e => set('department', e.target.value)} /></Field>
      <Field label="ผู้รับผิดชอบระบบ"><input className="input" value={form.owner} onChange={e => set('owner', e.target.value)} /></Field>
      <div style={{ gridColumn: '1/-1' }} className="flex justify-end">
        <button className="btn btn-primary" onClick={save}><Icon name="check" size={14} /> บันทึกข้อมูล</button>
      </div>
    </div>
  );
}

function AdminMachines({ db, setDb, nav }) {
  return (
    <div>
      <div className="flex items-center gap-3 mb-3">
        <div className="h2">จัดการเครื่องจักร</div>
        <div className="tag tag-info">{db.machines.length} เครื่อง</div>
        <div className="flex-1" />
        <button className="btn btn-ghost" onClick={() => nav('machines')}><Icon name="machine" size={14} /> ไปหน้ารายการเครื่องจักร</button>
      </div>
      <div style={{ color: 'var(--ink-dim)', fontSize: '0.9rem', lineHeight: 1.7 }}>
        จัดการเครื่องจักรทั้งเพิ่ม / แก้ไข / ลบ และดูประวัติได้ในหน้า <b>รายการเครื่องจักร</b><br/>
        ข้อมูลปัจจุบันถูก seed จากไฟล์ <code>Machine Profile.xlsx</code> ที่แนบมา ({db.machines.length} รายการ) — ปลอดภัยที่จะแก้ไข ระบบจะเก็บการเปลี่ยนแปลงไว้
      </div>
      <div className="grid gap-2 mt-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))' }}>
        {AREAS.filter(a => db.machines.some(m => m.area === a)).map(a => (
          <div key={a} className="glass-soft rounded-2xl p-3 flex items-center gap-3">
            <AreaBadge area={a} />
            <div>
              <div className="font-bold num text-lg">{db.machines.filter(m => m.area === a).length}</div>
              <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>เครื่อง</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function AdminPM({ db, setDb }) {
  return (
    <div>
      <div className="flex items-center gap-3 mb-3">
        <div className="h2">จัดการรายการ PM</div>
        <div className="tag tag-info">{db.pmPlans.length} รายการ</div>
        <div className="flex-1" />
      </div>
      <div style={{ color: 'var(--ink-dim)', fontSize: '0.9rem' }}>
        สำหรับเพิ่ม / แก้ไข / ลบ และบันทึกผลการ PM ใช้งานในหน้า <b>บำรุงรักษา (PM)</b>
      </div>
      <div className="tbl-wrap mt-3" style={{ maxHeight: 380 }}>
        <table className="tbl">
          <thead><tr><th>รหัส PM</th><th>เครื่องจักร</th><th>รายการตรวจ</th><th>ความถี่</th><th>PM ถัดไป</th><th>ผู้รับผิดชอบ</th></tr></thead>
          <tbody>
            {db.pmPlans.map(p => (
              <tr key={p.id}>
                <td className="num">{p.id}</td>
                <td>
                  <div className="font-semibold">{p.machineId}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>{p.machineName}</div>
                </td>
                <td>{p.item}</td>
                <td><span className="tag">{p.frequency}</span></td>
                <td className="num">{fmtDate(p.nextDate)}</td>
                <td>{p.assignee || '-'}</td>
              </tr>
            ))}
            {db.pmPlans.length === 0 && <tr><td colSpan={6}><Empty icon="calendar" title="ยังไม่มีรายการ PM" /></td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AdminUsers({ db, setDb }) {
  const ROLES = (window.USER_ROLES || []).map(r => r.value);
  const roleLabel = (v) => ((window.USER_ROLES || []).find(r => r.value === v) || {}).label || v;
  const users = db.users || [];
  const pending = users.filter(u => u.status === 'pending');
  const me = (window.__currentUser && window.__currentUser.username) || 'admin';
  const [roleSel, setRoleSel] = React.useState({});
  const [, setSigTick] = React.useState(0);
  React.useEffect(() => { if (window.Sigs) window.Sigs.load(true).then(() => setSigTick(x => x + 1)); }, []);
  const dutyChips = (un) => (window.Sigs ? window.Sigs.dutiesOf(un) : []).map(k => ((window.SIG_DUTIES || []).find(d => d.key === k) || {}).label).filter(Boolean);
  const editSig = async (u) => { try { await window.editUserSig(u); } finally { setSigTick(x => x + 1); } };

  // เปลี่ยน Username ของผู้ใช้อื่น: รหัสผ่านผูกกับ Username จึงต้องตั้งรหัสผ่านใหม่พร้อมกัน
  const renameUser = async (u, nu, patch) => {
    const old = String(u.username).toLowerCase();
    setBusy(true);
    try {
      const merged = { ...u, ...patch, username: nu };
      delete merged.password;
      if (u.synced !== false) {
        const okc = await window.cloudRenameUser(merged, old, nu, patch.passwordHash);
        if (!okc) { toast('error', 'เปลี่ยน Username ในระบบกลางไม่สำเร็จ จึงยังไม่ได้เปลี่ยน กรุณาลองอีกครั้ง'); return; }
        merged.synced = true;
        // บัญชีในตัว (qa, safety, coo ...) มีรหัสเริ่มต้น 1234 อยู่ในทุกเครื่อง จึงต้อง "ปิด" บัญชีเดิมในชีตกลาง ไม่ให้ใครล็อกอินด้วยชื่อเดิมได้อีก
        if (window.BUILTIN_USERNAMES.includes(old)) {
          let tomb = false;
          try {
            const rnd = Array.from(crypto.getRandomValues(new Uint8Array(12))).map(b => b.toString(16)).join('');
            tomb = await window.cloudSaveUser({ ...u, username: old, status: 'rejected', passwordHash: await window.hashPassword(old, rnd), approvedBy: me, approvedAt: new Date().toISOString() });
          } catch (e) {}
          if (!tomb) toast('warning', 'สร้างผู้ใช้ใหม่แล้ว แต่ปิดบัญชีเดิม (' + old + ') ไม่สำเร็จ บัญชีเดิมยังล็อกอินด้วยรหัส 1234 ได้ กรุณากด "ไม่อนุมัติ" บัญชีเดิมอีกครั้ง');
        }
      }
      try { if (window.Sigs) await window.Sigs.rename(old, nu); } catch (e) {}
      setDb(prev => ({
        ...prev,
        users: (prev.users || []).map(x => String(x.username).toLowerCase() === old ? merged : x),
        technicians: (prev.technicians || []).map(t => (t && String(t.username || '').toLowerCase() === old) ? { ...t, username: nu } : t),
      }));
      setSigTick(x => x + 1);
      toast('success', 'เปลี่ยน Username เป็น ' + nu + ' แล้ว ให้ผู้ใช้ล็อกอินใหม่ด้วยรหัสผ่านที่ตั้งให้');
    } finally { setBusy(false); }
  };
  const [busy, setBusy] = React.useState(false);

  const refresh = async (silent) => {
    const r = await window.Api.list('Users');
    if (r && r.ok && Array.isArray(r.data) && r.data.length === 0) {
      // ชีต Users บนคลาวด์ว่าง แต่เครื่องนี้มีบัญชี → ส่งขึ้นชีต เพื่อให้มือถือ/เครื่องอื่นล็อกอินได้
      let sent = 0;
      for (const u of ((window.DB && window.DB.load().users) || [])) {
        if (!u || !u.username || !u.passwordHash || window.BUILTIN_USERNAMES.includes(u.username)) continue;
        try { if (await window.cloudSaveUser(u)) sent++; } catch (e) {}
      }
      if (sent) {
        setDb(prev => ({ ...prev, users: (prev.users || []).map(x => (x.passwordHash && !window.BUILTIN_USERNAMES.includes(x.username)) ? { ...x, synced: true } : x) }));
        toast('success', 'ส่งบัญชีผู้ใช้ ' + sent + ' รายการขึ้น Google Sheet แล้ว');
      }
    }
    if (r && r.ok && Array.isArray(r.data)) {
      // functional update: merge into the *latest* list, never a stale copy
      setDb(prev => ({ ...prev, users: window.mergeCloudUsers(prev.users, r.data) }));
      if (!silent) toast('success', 'อัปเดตรายชื่อผู้ใช้แล้ว');
    } else if (!silent) {
      toast('warning', 'เชื่อมต่อ Google Sheet ไม่ได้ แสดงข้อมูลในเครื่อง');
    }
  };
  // Load new registrations when the tab opens, then poll while it is open.
  React.useEffect(() => {
    refresh(true);
    const t = setInterval(() => refresh(true), 30000);
    return () => clearInterval(t);
  }, []);

  // Apply a change to one user. Registered accounts are written to the Users
  // sheet first; if the account already lives in the sheet and the write fails
  // we stop, so a later refresh can't silently undo the change.
  const saveUser = async (username, patch) => {
    const cur = (db.users || []).find(x => x.username === username);
    if (!cur) return false;
    const next = { ...cur, ...patch };
    if (username !== 'admin') {
      const ok = await window.cloudSaveUser(next);
      if (!ok && cur.synced === true) { toast('error', 'บันทึกไป Google Sheet ไม่สำเร็จ ลองใหม่อีกครั้ง'); return false; }
      next.synced = ok;
    }
    setDb(prev => ({ ...prev, users: prev.users.map(x => x.username === username ? next : x) }));
    return true;
  };

  const approve = async (u) => {
    const role = roleSel[u.username] || u.role || 'Reporter';
    setBusy(true);
    const ok = await saveUser(u.username, { status: 'approved', role, approvedBy: me, approvedAt: new Date().toISOString() });
    setBusy(false);
    if (ok) toast('success', 'อนุมัติ ' + u.name + ' แล้ว');
  };

  const reject = async (u) => {
    if (!await confirmDialog('ไม่อนุมัติผู้ใช้นี้?', u.username + ' - ' + u.name, 'ไม่อนุมัติ')) return;
    setBusy(true);
    const ok = await saveUser(u.username, { status: 'rejected', approvedBy: me, approvedAt: new Date().toISOString() });
    setBusy(false);
    if (ok) toast('success', 'ไม่อนุมัติ ' + u.name);
  };

  // แผนก: ใช้กำหนดว่าผู้แจ้งซ่อมเห็นพื้นที่ไหน (PD = PRP PRC PRB UHT)
  const DEPTS = ['PD (ฝ่ายผลิต)', 'WH', 'QA/QC', 'HR', 'R&D', 'ACC', 'Office', 'ฝ่ายจัดซื้อ', 'Safety', 'ENV', 'Eng'];
  const deptOpts = (cur) => '<option value="">— ไม่ระบุ —</option>' + [...DEPTS, ...(cur && !DEPTS.includes(cur) ? [cur] : [])]
    .map(x => '<option value="' + x + '"' + (x === cur ? ' selected' : '') + '>' + x + '</option>').join('');
  const add = async () => {
    const r = await window.Swal.fire({
      title: 'เพิ่มผู้ใช้',
      html:
        '<input id="u-username" class="swal2-input" placeholder="Username"/>' +
        '<input id="u-name" class="swal2-input" placeholder="ชื่อ-สกุล"/>' +
        '<input id="u-password" type="password" class="swal2-input" placeholder="Password (อย่างน้อย 6 ตัว)"/>' +
        '<select id="u-role" class="swal2-select">' + ROLES.map(x => `<option value="${x}">${roleLabel(x)}</option>`).join('') + '</select>' +
        '<select id="u-dept" class="swal2-select">' + deptOpts('') + '</select>',
      showCancelButton: true, confirmButtonText: 'เพิ่ม', cancelButtonText: 'ยกเลิก',
      focusConfirm: false,
      preConfirm: () => {
        const un = document.getElementById('u-username').value.trim().toLowerCase();
        const n = document.getElementById('u-name').value.trim();
        const p = document.getElementById('u-password').value;
        const role = document.getElementById('u-role').value;
        if (!un || !n || !p) { window.Swal.showValidationMessage('กรอกข้อมูลให้ครบ'); return false; }
        if (!/^[a-z0-9_.]{4,20}$/.test(un)) { window.Swal.showValidationMessage('Username: อังกฤษ/ตัวเลข/_/. ยาว 4–20 ตัว'); return false; }
        if (p.length < 6) { window.Swal.showValidationMessage('รหัสผ่านอย่างน้อย 6 ตัวอักษร'); return false; }
        if ((db.users || []).some(x => String(x.username).toLowerCase() === un)) { window.Swal.showValidationMessage('Username นี้มีอยู่แล้ว'); return false; }
        return { username: un, name: n, password: p, role, department: document.getElementById('u-dept').value };
      }
    });
    if (!r.isConfirmed) return;
    const { password, ...rest } = r.value;
    const user = { ...rest, status: 'approved', createdAt: new Date().toISOString(), approvedBy: me,
                   approvedAt: new Date().toISOString(), passwordHash: await window.hashPassword(rest.username, password) };
    user.synced = await window.cloudSaveUser(user);
    setDb(prev => ({ ...prev, users: [...prev.users, user] }));
    toast(user.synced ? 'success' : 'warning', user.synced ? 'เพิ่มผู้ใช้สำเร็จ' : 'เพิ่มในเครื่องแล้ว (ยังไม่ซิงค์ Google Sheet)');
    if (window.editUserSig) { try { await editSig(user); } catch (e) {} }
  };

  const edit = async (u) => {
    const r = await window.Swal.fire({
      title: 'แก้ไขผู้ใช้',
      html:
        '<input id="u-username" class="swal2-input" placeholder="Username" value="' + String(u.username).replace(/"/g, '&quot;') + '"' + (u.username === 'admin' ? ' disabled title="บัญชี admin เปลี่ยน Username ไม่ได้"' : '') + '/>' +
        '<input id="u-name" class="swal2-input" placeholder="ชื่อ-สกุล" value="' + (u.name||'').replace(/"/g,'&quot;') + '"/>' +
        '<input id="u-password" type="password" class="swal2-input" placeholder="Password ใหม่ (ว่างไว้หากไม่เปลี่ยน)"/>' +
        '<select id="u-role" class="swal2-select">' + ROLES.map(x => `<option value="${x}" ${u.role===x?'selected':''}>${roleLabel(x)}</option>`).join('') + '</select>' +
        '<select id="u-dept" class="swal2-select">' + deptOpts(u.department || '') + '</select>',
      showCancelButton: true, confirmButtonText: 'บันทึก', cancelButtonText: 'ยกเลิก',
      focusConfirm: false,
      preConfirm: () => {
        const p = document.getElementById('u-password').value;
        if (p && p.length < 6) { window.Swal.showValidationMessage('รหัสผ่านอย่างน้อย 6 ตัวอักษร'); return false; }
        const nu = (document.getElementById('u-username').value || '').trim().toLowerCase();
        if (nu !== String(u.username).toLowerCase()) {
          if (u.username === 'admin') { window.Swal.showValidationMessage('บัญชี admin เปลี่ยน Username ไม่ได้'); return false; }
          if (u.username === me) { window.Swal.showValidationMessage('เปลี่ยน Username ของตัวเองที่เมนู "ตั้งค่าความเป็นส่วนตัว"'); return false; }
          if (!/^[a-z0-9_.]{4,20}$/.test(nu)) { window.Swal.showValidationMessage('Username: อังกฤษ/ตัวเลข/_/. ยาว 4–20 ตัว'); return false; }
          if (window.BUILTIN_USERNAMES.includes(nu) || (db.users || []).some(x => String(x.username).toLowerCase() === nu)) { window.Swal.showValidationMessage('Username นี้มีอยู่แล้ว'); return false; }
          if (!p) { window.Swal.showValidationMessage('เปลี่ยน Username ต้องตั้งรหัสผ่านใหม่ด้วย (รหัสผ่านผูกกับ Username)'); return false; }
        }
        return { username: nu, name: document.getElementById('u-name').value.trim(), password: p, role: document.getElementById('u-role').value, department: document.getElementById('u-dept').value };
      },
    });
    if (!r.isConfirmed) return;
    const patch = { name: r.value.name, role: r.value.role, department: r.value.department };
    if (r.value.password) {
      patch.passwordHash = await window.hashPassword(r.value.username || u.username, r.value.password);
      patch.password = undefined;
    }
    if (r.value.username && r.value.username !== String(u.username).toLowerCase()) { await renameUser(u, r.value.username, patch); return; }
    if (await saveUser(u.username, patch)) toast('success', 'แก้ไขสำเร็จ');
  };

  const remove = async (u) => {
    if (u.username === 'admin') { toast('warning', 'ห้ามลบบัญชี admin'); return; }
    if (!await confirmDialog('ลบผู้ใช้?', u.username + ' - ' + u.name, 'ลบ')) return;
    if (!window.BUILTIN_USERNAMES.includes(u.username) && u.synced !== false) {
      const r = await window.Api.remove('Users', u.username, 'username');
      if (!(r && r.ok)) { toast('error', 'ลบใน Google Sheet ไม่สำเร็จ ลองใหม่อีกครั้ง'); return; }
    }
    setDb(prev => ({ ...prev, users: prev.users.filter(x => x.username !== u.username) }));
    toast('success', 'ลบสำเร็จ');
  };

  const fmtDate = (iso) => { try { return new Date(iso).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return ''; } };

  return (
    <div>
      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <div className="h2">จัดการผู้ใช้งาน</div>
        <div className="tag tag-info">{users.length} ผู้ใช้</div>
        {pending.length > 0 && <div className="tag tag-warn">รออนุมัติ {pending.length}</div>}
        <div className="flex-1" />
        <button className="btn btn-ghost btn-sm" onClick={() => refresh(false)}><Icon name="link" size={13} /> รีเฟรช</button>
        <button className="btn btn-primary" onClick={add}><Icon name="plus" size={14} /> เพิ่มผู้ใช้</button>
      </div>

      {pending.length > 0 && (
        <div className="mb-4 rounded-2xl p-4" style={{ background: 'rgba(255,192,75,0.08)', border: '1px solid rgba(255,192,75,0.35)' }}>
          <div className="font-semibold mb-2" style={{ color: '#ffd580' }}>คำขอลงทะเบียนที่รออนุมัติ</div>
          <div className="flex flex-col gap-2">
            {pending.map(u => (
              <div key={u.username} className="glass-soft rounded-xl px-3 py-3 flex items-center gap-3 flex-wrap">
                <div style={{ minWidth: 180, flex: '1 1 220px' }}>
                  <div className="font-semibold">{u.name} <span style={{ color: 'var(--ink-faint)', fontWeight: 500 }}>({u.username})</span></div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
                    {[u.department, u.phone].filter(Boolean).join(' · ') || '—'}
                    {u.createdAt ? ' · สมัครเมื่อ ' + fmtDate(u.createdAt) : ''}
                  </div>
                </div>
                <select className="select" style={{ width: 190 }}
                        value={roleSel[u.username] || u.role || 'Reporter'}
                        onChange={e => setRoleSel(p => ({ ...p, [u.username]: e.target.value }))}>
                  {ROLES.map(x => <option key={x} value={x}>{roleLabel(x)}</option>)}
                </select>
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => approve(u)}>
                  <Icon name="check" size={13} /> อนุมัติ
                </button>
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => reject(u)}>
                  <Icon name="close" size={13} /> ไม่อนุมัติ
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Username</th><th>ชื่อ-สกุล</th><th>แผนก</th><th>สิทธิ์</th><th>สถานะ</th><th>ลายเซ็น / หน้าที่</th><th style={{ width: 200 }}></th></tr></thead>
          <tbody>
            {users.map(u => {
              const st = window.userStatus(u);
              return (
                <tr key={u.username}>
                  <td className="font-semibold">{u.username}</td>
                  <td>{u.name}{u.department ? <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>{u.department}</div> : null}</td>
                  <td>{u.department ? u.department : (u.role === 'Reporter' ? <span style={{ color: '#ffb35c', fontSize: '0.8rem' }}>ยังไม่ระบุ (เห็นทุกพื้นที่)</span> : <span style={{ color: 'var(--ink-faint)' }}>—</span>)}</td>
                  <td><span className="tag tag-info">{roleLabel(u.role)}</span></td>
                  <td><span className={'tag ' + window.USER_STATUS[st].tag}>{window.USER_STATUS[st].label}</span></td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {window.Sigs && window.Sigs.byUser(u.username) ? <span style={{ display: 'inline-block', background: '#fff', borderRadius: 4, padding: 2 }}><img src={window.Sigs.byUser(u.username)} alt="" style={{ height: 26, display: 'block' }} /></span> : <span style={{ color: 'var(--ink-faint)', fontSize: '0.78rem' }}>ยังไม่มีลายเซ็น</span>}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--ink-dim)', marginTop: 3 }}>{dutyChips(u.username).join(' · ') || 'หน้าที่: ทุกช่อง'}</div>
                  </td>
                  <td>
                    <div className="flex gap-1 justify-end">
                      {st === 'rejected' && (
                        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => approve(u)} title="อนุมัติ">
                          <Icon name="check" size={13} />
                        </button>
                      )}
                      <button className="btn btn-ghost btn-sm" onClick={() => editSig(u)} title="ลายเซ็น / หน้าที่">ลายเซ็น</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => edit(u)}><Icon name="edit" size={13} /></button>
                      <button className="btn btn-ghost btn-sm" onClick={() => remove(u)}><Icon name="trash" size={13} /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AdminTechnicians({ db, setDb }) {
  const COMMON_SKILLS = ['ไฟฟ้า', 'เครื่องกล', 'PLC', 'ระบบลม', 'ระบบน้ำ', 'หม้อต้ม', 'อิเล็กทรอนิกส์', 'เซ็นเซอร์', 'ช่างเชื่อม', 'ไฮดรอลิก', 'รีทอร์ท', 'ระบบทำความเย็น'];
  const [q, setQ] = React.useState('');
  const [areaFilter, setAreaFilter] = React.useState('ALL');

  // Normalize skills/areas to arrays (handles legacy data)
  const techs = db.technicians.map(t => ({
    ...t,
    skills: Array.isArray(t.skills) ? t.skills : (t.skills ? String(t.skills).split(',').map(s => s.trim()).filter(Boolean) : []),
    areas:  Array.isArray(t.areas)  ? t.areas  : (t.areas  ? String(t.areas ).split(',').map(s => s.trim()).filter(Boolean) : []),
  }));

  const filtered = React.useMemo(() => {
    let list = techs;
    if (areaFilter !== 'ALL') list = list.filter(t => t.areas.includes(areaFilter));
    if (q.trim()) {
      const k = q.trim().toLowerCase();
      list = list.filter(t =>
        (t.name || '').toLowerCase().includes(k) ||
        (t.phone || '').toLowerCase().includes(k) ||
        t.skills.some(s => s.toLowerCase().includes(k)) ||
        t.areas.some(a => a.toLowerCase().includes(k)));
    }
    return list;
  }, [techs, q, areaFilter]);

  const openEditor = async (existing) => {
    const skillsHtml = COMMON_SKILLS.map(s => {
      const checked = existing?.skills?.includes(s) ? 'checked' : '';
      return `<label class="chip"><input type="checkbox" value="${s}" ${checked}/><span>${s}</span></label>`;
    }).join('');
    const areasHtml = AREAS.map(a => {
      const checked = existing?.areas?.includes(a) ? 'checked' : '';
      return `<label class="chip"><input type="checkbox" value="${a}" ${checked}/><span>${a}</span></label>`;
    }).join('');
    const r = await window.Swal.fire({
      title: existing ? 'แก้ไขช่างซ่อมบำรุง' : 'เพิ่มช่างซ่อมบำรุง',
      width: 640,
      html: `
        <div style="text-align:left;display:grid;grid-template-columns:1fr 1fr;gap:.6rem">
          <div><label class="swl-l">ชื่อ-สกุล *</label>
            <input id="tx-name" class="swal2-input" value="${(existing?.name ?? '').replace(/"/g,'&quot;')}"/></div>
          <div><label class="swl-l">เบอร์โทร</label>
            <input id="tx-phone" class="swal2-input" value="${(existing?.phone ?? '').replace(/"/g,'&quot;')}"/></div>
          <div style="grid-column:1/-1">
            <label class="swl-l">ความถนัด <span style="color:var(--ink-faint);font-weight:500">(เลือกได้หลายอย่าง)</span></label>
            <div class="chips">${skillsHtml}</div>
            <input id="tx-skill-extra" class="swal2-input" placeholder="เพิ่มความถนัดอื่น (คั่นด้วยจุลภาค)"
                   value="${(existing?.skills || []).filter(s => !COMMON_SKILLS.includes(s)).join(', ').replace(/"/g,'&quot;')}"/>
          </div>
          <div style="grid-column:1/-1">
            <label class="swl-l">พื้นที่รับผิดชอบ</label>
            <div class="chips">${areasHtml}</div>
          </div>
        </div>
        <style>
          .swl-l{display:block;font-size:.74rem;color:var(--ink-faint);margin:.4rem 0 .25rem .15rem;font-weight:600}
          .swal2-input,.swal2-select,.swal2-textarea{margin:.1rem 0!important;width:100%!important;max-width:100%!important;}
          .chips{display:flex;flex-wrap:wrap;gap:.35rem;margin-bottom:.4rem}
          .chip{display:inline-flex;align-items:center;gap:.35rem;cursor:pointer;
                padding:.32rem .65rem;border-radius:999px;
                background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.14);
                color:var(--ink-dim);font-size:.82rem;font-weight:500;transition:all .15s}
          .chip:hover{border-color:rgba(56,224,255,0.5);color:#fff}
          .chip input{accent-color:#38e0ff;cursor:pointer}
          .chip:has(input:checked){background:linear-gradient(135deg,rgba(56,224,255,0.25),rgba(108,140,255,0.25));
                                   border-color:rgba(56,224,255,0.55);color:#fff}
        </style>`,
      showCancelButton: true,
      confirmButtonText: existing ? 'บันทึก' : 'เพิ่ม',
      cancelButtonText: 'ยกเลิก',
      focusConfirm: false,
      preConfirm: () => {
        const name = document.getElementById('tx-name').value.trim();
        if (!name) { window.Swal.showValidationMessage('กรุณากรอกชื่อ'); return false; }
        const phone = document.getElementById('tx-phone').value.trim();
        const chips = document.querySelectorAll('.swal2-popup .chip input[type="checkbox"]');
        const selected = { skills: [], areas: [] };
        // first half are skills (COMMON_SKILLS.length), then areas
        chips.forEach((c, i) => {
          const isSkill = i < COMMON_SKILLS.length;
          if (c.checked) (isSkill ? selected.skills : selected.areas).push(c.value);
        });
        const extra = document.getElementById('tx-skill-extra').value.split(',').map(s => s.trim()).filter(Boolean);
        selected.skills = [...selected.skills, ...extra];
        return { name, phone, ...selected };
      },
    });
    if (!r.isConfirmed) return;
    setDb(prev => {
      let technicians;
      if (existing) technicians = prev.technicians.map(t => t.id === existing.id ? { ...t, ...r.value } : t);
      else technicians = [...prev.technicians, { id: 't' + Date.now(), ...r.value }];
      return { ...prev, technicians };
    });
    toast('success', existing ? 'แก้ไขช่างเรียบร้อย' : 'เพิ่มช่างเรียบร้อย');
  };

  const remove = async (t) => {
    if (!await confirmDialog('ลบช่างซ่อมบำรุง?', t.name, 'ลบ')) return;
    setDb(prev => ({ ...prev, technicians: prev.technicians.filter(x => x.id !== t.id) }));
    toast('success', 'ลบเรียบร้อย');
  };

  // workload: how many active requests assigned to each
  const workload = React.useMemo(() => {
    const w = {};
    for (const r of db.repairRequests) {
      if (r.status === 'ซ่อมเสร็จ' || r.status === 'ยกเลิก') continue;
      if (r.assignee) w[r.assignee] = (w[r.assignee] || 0) + 1;
    }
    return w;
  }, [db.repairRequests]);

  return (
    <div>
      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <div className="h2">ช่างซ่อมบำรุง</div>
        <div className="tag tag-info">{techs.length} คน</div>
        <div className="flex-1" />
        <div style={{ minWidth: 200, flex: '1 1 180px', maxWidth: 300 }}>
          <SearchInput value={q} onChange={setQ} placeholder="ค้นหาชื่อ, ความถนัด, พื้นที่..." />
        </div>
        <select className="select" style={{ maxWidth: 180 }}
                value={areaFilter} onChange={e => setAreaFilter(e.target.value)}>
          <option value="ALL">ทุกพื้นที่</option>
          {AREAS.map(a => <option key={a}>{a}</option>)}
        </select>
        <button className="btn btn-primary" onClick={() => openEditor(null)}>
          <Icon name="plus" size={14} /> เพิ่มช่าง
        </button>
      </div>

      {filtered.length === 0 ? (
        <Empty icon="user" title="ไม่พบช่างซ่อมบำรุง" sub="กดปุ่ม 'เพิ่มช่าง' เพื่อเพิ่มข้อมูล" />
      ) : (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
          {filtered.map(t => {
            const load = workload[t.name] || 0;
            return (
              <div key={t.id} className="glass-soft rounded-2xl p-4 flex flex-col gap-3 transition-all"
                   style={{ borderColor: load > 0 ? 'rgba(56,224,255,0.35)' : '' }}>
                <div className="flex items-start gap-3">
                  <div className="rounded-2xl flex items-center justify-center"
                       style={{
                         width: 48, height: 48, flex: 'none',
                         background: 'linear-gradient(135deg, rgba(108,140,255,0.3), rgba(56,224,255,0.3))',
                         border: '1px solid rgba(108,140,255,0.4)',
                         fontWeight: 800, fontSize: '1.1rem', color: '#fff',
                       }}>
                    {t.name.replace(/^(นาย|นาง|นางสาว|น\.ส\.|ดร\.)\s*/, '').charAt(0) || 'T'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold truncate" style={{ fontSize: '1rem' }}>{t.name}</div>
                    <div className="flex items-center gap-1 mt-0.5" style={{ fontSize: '0.8rem', color: 'var(--ink-faint)' }}>
                      📞 {t.phone || '—'}
                    </div>
                    {t.username && <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>บัญชี: {t.username}</div>}
                  </div>
                  <div className="flex flex-col gap-1">
                    <button className="btn btn-ghost btn-sm" title="แก้ไข" onClick={() => openEditor(t)}>
                      <Icon name="edit" size={13} />
                    </button>
                    <button className="btn btn-ghost btn-sm" title="ลบ" onClick={() => remove(t)}>
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 4 }}>
                    ความถนัด
                  </div>
                  {t.skills.length === 0 ? <span style={{ color: 'var(--ink-faint)', fontSize: '0.82rem' }}>—</span> : (
                    <div className="flex flex-wrap gap-1">
                      {t.skills.map(s => (
                        <span key={s} className="tag" style={{
                          background: 'rgba(56,224,255,0.14)', borderColor: 'rgba(56,224,255,0.35)',
                          color: '#a8e8ff', padding: '0.18rem 0.55rem', fontSize: '0.72rem',
                        }}>{s}</span>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 4 }}>
                    พื้นที่รับผิดชอบ
                  </div>
                  {t.areas.length === 0 ? <span style={{ color: 'var(--ink-faint)', fontSize: '0.82rem' }}>ทุกพื้นที่</span> : (
                    <div className="flex flex-wrap gap-1">
                      {t.areas.map(a => <AreaBadge key={a} area={a} />)}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 mt-auto"
                     style={{ borderTop: '1px solid var(--line)' }}>
                  <span style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>งานที่ค้างอยู่</span>
                  <span className={'tag tag-' + (load > 3 ? 'bad' : load > 0 ? 'warn' : 'good')}>
                    {load} งาน
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AdminNotifyTest({ db }) {
  const SCEN = [
    { key: 'new',    label: 'ใบแจ้งซ่อมใหม่',                    ev: { kind: 'new' } },
    { key: 'assign', label: 'มอบหมายงานให้ช่าง',                 ev: { kind: 'assign' } },
    { key: 'wait',   label: 'รอ QA / Safety ประเมินความเสี่ยง',  ev: { kind: 'status', st: 'รออนุมัติ' } },
    { key: 'qa',     label: 'QA ประเมินแล้ว',                    ev: { kind: 'approve', k: 'qaRisk' } },
    { key: 'sf',     label: 'Safety ประเมินแล้ว',                ev: { kind: 'approve', k: 'safety' } },
    { key: 'qaap',   label: 'QA อนุมัติซ่อม',                    ev: { kind: 'approve', k: 'qaApprove' } },
    { key: 'recv',   label: 'รอรับงาน (QA อนุมัติแล้ว)',         ev: { kind: 'status', st: 'รอรับงาน' } },
    { key: 'accept', label: 'ซ่อมเสร็จ รอตรวจรับงาน',            ev: { kind: 'status', st: 'รอตรวจรับงาน' } },
    { key: 'rej',    label: 'ไม่อนุมัติ',                        ev: { kind: 'reject', k: 'qaRisk' } },
    { key: 'rec',    label: 'บันทึกการซ่อม',                     ev: { kind: 'record' } },
  ];
  const AREAS = ['PRP', 'PRC', 'PRB', 'UHT', 'OFFICE', 'WH', 'QC', 'HR', 'RD', 'ACC', 'SHE', 'Env', 'Eng'];
  const techs = (db.technicians || []).map(t => t && t.name).filter(Boolean);
  const [scen, setScen] = React.useState('new');
  const [area, setArea] = React.useState('PRP');
  const [assignee, setAssignee] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [res, setRes] = React.useState(null);
  const sc = SCEN.find(x => x.key === scen) || SCEN[0];
  const run = async (mode) => {
    if (mode === 'send') {
      const ok = await window.Swal.fire({ icon: 'warning', title: 'ส่งทดสอบถึงผู้รับจริง?', text: 'ผู้ใช้ที่เกี่ยวข้องจะได้รับแจ้งเตือนหัวข้อ [ทดสอบ] บนเครื่องจริง', showCancelButton: true, confirmButtonText: 'ส่ง', cancelButtonText: 'ยกเลิก' });
      if (!ok.isConfirmed) return;
    }
    setBusy(true); setRes(null);
    try {
      const r = await window.Push.test({ mode, ...sc.ev, area, assignee });
      setRes({ mode, ...r });
    } catch (e) { setRes({ ok: false, error: String(e.message || e) }); }
    setBusy(false);
  };
  const sel = { width: '100%' };
  return (
    <div className="flex flex-col gap-4">
      <div style={{ fontSize: '0.86rem', color: 'var(--ink-dim)' }}>
        จำลองเหตุการณ์ในใบแจ้งซ่อม เพื่อดูว่าใครจะได้รับแจ้งเตือน (ข้อความเป็นข้อความทดสอบ ไม่แตะข้อมูลใบแจ้งซ่อมจริง)
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div className="field"><label>เหตุการณ์</label>
          <select className="input" style={sel} value={scen} onChange={e => setScen(e.target.value)}>
            {SCEN.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select></div>
        <div className="field"><label>พื้นที่ / แผนกของใบแจ้งซ่อม</label>
          <select className="input" style={sel} value={area} onChange={e => setArea(e.target.value)}>
            {AREAS.map(a => <option key={a} value={a}>{a}</option>)}
          </select></div>
        <div className="field"><label>ช่างที่รับผิดชอบ (ถ้ามี)</label>
          <select className="input" style={sel} value={assignee} onChange={e => setAssignee(e.target.value)}>
            <option value="">— ไม่ระบุ —</option>
            {techs.map(t => <option key={t} value={t}>{t}</option>)}
          </select></div>
      </div>
      <div className="flex gap-2 flex-wrap">
        <button className="btn btn-ghost" disabled={busy} onClick={() => run('preview')}>ดูผู้รับ (ยังไม่ส่ง)</button>
        <button className="btn btn-ghost" disabled={busy} onClick={() => run('self')}>ส่งทดสอบมาที่เครื่องฉัน</button>
        <button className="btn btn-primary" disabled={busy} onClick={() => run('send')}>ส่งทดสอบถึงผู้รับจริง</button>
      </div>
      {busy && <div style={{ color: 'var(--ink-dim)' }}>กำลังดำเนินการ...</div>}
      {res && res.ok === false && <div className="glass-soft rounded-3xl p-3" style={{ color: '#ff9bb0' }}>ไม่สำเร็จ: {res.error || 'ไม่ทราบสาเหตุ'}</div>}
      {res && res.ok !== false && res.mode === 'preview' && (
        <div className="glass-soft rounded-3xl p-4 flex flex-col gap-2">
          <div style={{ fontWeight: 700 }}>{res.title}</div>
          <div style={{ fontSize: '0.86rem', color: 'var(--ink-dim)' }}>{res.body}</div>
          <div style={{ fontSize: '0.86rem' }}>ผู้รับ {(res.recips || []).length} เครื่อง{(res.recips || []).length === 0 ? ' (ไม่มีใครเปิดรับแจ้งเตือนตรงเงื่อนไขนี้)' : ''}</div>
          {(res.recips || []).map((x, i) => (
            <div key={i} style={{ fontSize: '0.85rem' }}>{x.username || '(ไม่มีชื่อ)'} · {x.role}{x.dept ? ' · ' + x.dept : ''}</div>
          ))}
        </div>
      )}
      {res && res.ok !== false && res.mode !== 'preview' && (
        <div className="glass-soft rounded-3xl p-4" style={{ fontSize: '0.9rem' }}>
          ส่งสำเร็จ {res.sent || 0} เครื่อง{res.mode === 'self' && !(res.sent > 0) ? ' · ไม่พบการสมัครรับแจ้งเตือนของบัญชีคุณ (เปิดแจ้งเตือนบนเครื่องนี้ก่อน)' : ''}
        </div>
      )}
    </div>
  );
}

function AdminSync({ db, setDb }) {
  const [endpoint, setEndpoint] = React.useState(window.Api.endpoint);
  const [sheetId, setSheetId] = React.useState(window.Api.sheetId);
  const [testing, setTesting] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState('');
  const [showScript, setShowScript] = React.useState(false);
  const [includeDemo, setIncludeDemo] = React.useState(false);
  const [st, setSt] = React.useState(() => window.Cloud.status());
  const [initState, setInitState] = React.useState('unknown');   // unknown | yes | no | error

  const checkInit = async () => {
    setInitState('unknown');
    try { setInitState((await window.Cloud.checkInit()) ? 'yes' : 'no'); }
    catch { setInitState('error'); }
  };
  React.useEffect(() => {
    checkInit();
    return window.Cloud.onChange(setSt);
  }, []);

  const save = () => {
    window.Api.setEndpoint(endpoint.trim());
    window.Api.setSheetId(sheetId.trim());
    toast('success', 'บันทึกการตั้งค่าการเชื่อมต่อแล้ว (เฉพาะเบราว์เซอร์นี้)');
    setBusy(true); setProgress('กำลังเชื่อมต่อและซิงค์...');
    Promise.resolve(window.__syncNow && window.__syncNow()).finally(() => { setBusy(false); setProgress(''); checkInit(); });
  };
  const test = async () => {
    setTesting(true);
    const r = await window.Api.ping();
    setTesting(false);
    if (r.ok && r.version >= 4) window.Swal.fire({ icon: 'success', title: 'เชื่อมต่อสำเร็จ', text: 'Google Sheet และ Apps Script (v4) พร้อมใช้งาน ระบบจะตั้งค่าและซิงค์ให้อัตโนมัติ (เครื่องจักรแยกแท็บตามพื้นที่)' });
    else if (r.ok) window.Swal.fire({ icon: 'warning', title: 'Apps Script ยังเป็นเวอร์ชันเก่า', text: 'เชื่อมต่อได้ แต่ต้องวางโค้ดใหม่ (ปุ่มแสดง Apps Script) แล้ว Deploy เป็นเวอร์ชันใหม่ก่อน (Deploy → Manage deployments → Edit → New version)' });
    else window.Swal.fire({ icon: 'warning', title: 'เชื่อมต่อไม่สำเร็จ', text: r.error || 'unknown error' });
    checkInit();
  };

  const pushAll = async () => {
    const ok = await confirmDialog(
      'อัปโหลดข้อมูลทั้งหมดขึ้น Google Sheet?',
      'ข้อมูลในเครื่องนี้ (เครื่องจักร ใบแจ้งซ่อม ประวัติซ่อม PM ช่าง ตั้งค่า) จะถูกเขียนลงชีตที่เชื่อมต่ออยู่ — ' + (includeDemo ? 'รวมข้อมูลตัวอย่าง' : 'ไม่รวมข้อมูลตัวอย่าง'),
      'อัปโหลด');
    if (!ok) return;
    setBusy(true); setProgress('กำลังเริ่ม...');
    const r = await window.Cloud.pushAll(db, { includeDemo, onProgress: (d, t) => setProgress('อัปโหลดแล้ว ' + d + ' / ' + t + ' รายการ') });
    setBusy(false); setProgress('');
    if (r.ok) { toast('success', 'อัปโหลดข้อมูลขึ้น Google Sheet เรียบร้อย'); checkInit(); }
    else window.Swal.fire({ icon: 'error', title: 'อัปโหลดไม่สำเร็จ', text: r.error + ' — ตรวจว่าได้วางโค้ด Apps Script ใหม่และ Deploy แล้ว' });
  };

  const importFromSheet = async () => {
    const ok = await confirmDialog(
      'นำเข้าข้อมูลจาก Google Sheet?',
      'จะอ่านทุกแท็บของชีตที่เชื่อมต่ออยู่ (รองรับข้อมูลรูปแบบเดิม) แล้วเพิ่ม/แทนที่ตามรหัส โดยไม่ลบข้อมูลในเครื่อง',
      'นำเข้า');
    if (!ok) return;
    setBusy(true); setProgress('กำลังดึงข้อมูล...');
    const r = await window.Cloud.pull({ force: true });
    setBusy(false); setProgress('');
    if (!(r.ok && r.data)) { window.Swal.fire({ icon: 'error', title: 'ดึงข้อมูลไม่สำเร็จ', text: r.error || '' }); return; }
    setDb(prev => window.Cloud.merge(prev, r.data, { union: true }));
    toast('success', 'นำเข้าข้อมูลเรียบร้อย');
  };

  const initLabel = { unknown: 'กำลังตรวจสอบ...', yes: 'Google Sheet เป็นฐานข้อมูล — ซิงค์อัตโนมัติทุก ~20 วินาที', no: 'ชีตนี้ยังว่าง — ระบบจะอัปโหลดข้อมูลให้อัตโนมัติเมื่อเปิดเว็บ (หรือกดปุ่มด้านล่าง)', error: 'เชื่อมต่อชีตไม่ได้' }[initState];
  const initTag = { unknown: 'tag-info', yes: 'tag-good', no: 'tag-warn', error: 'tag-bad' }[initState];

  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
      <div style={{ gridColumn: '1/-1' }} className="glass-soft rounded-2xl p-4 flex items-center gap-3 flex-wrap">
        <span className={'tag ' + initTag}>{initLabel}</span>
        {st.pending > 0 && <span className="tag tag-warn">รอส่งขึ้นชีต {st.pending} รายการ</span>}
        {st.lastError && <span className="tag tag-bad">ล่าสุด: {st.lastError}</span>}
        {st.lastOkAt && <span style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>ส่งสำเร็จล่าสุด {new Date(st.lastOkAt).toLocaleTimeString('th-TH')}</span>}
        <div className="flex-1" />
        <button className="btn btn-ghost btn-sm" onClick={() => window.Cloud.flush()}>ส่งที่ค้างตอนนี้</button>
      </div>

      <Field label="Apps Script Web App URL">
        <input className="input" value={endpoint} onChange={e => setEndpoint(e.target.value)} />
      </Field>
      <Field label="Google Sheet ID" hint="ส่วนที่อยู่ระหว่าง /d/ และ /edit ในลิงก์ของชีต">
        <input className="input" value={sheetId} onChange={e => setSheetId(e.target.value)} />
      </Field>
      <div style={{ gridColumn: '1/-1' }} className="flex gap-2 flex-wrap">
        <button className="btn btn-primary" onClick={save}><Icon name="check" size={14} /> บันทึก</button>
        <button className="btn btn-good" onClick={test} disabled={testing}>
          {testing ? '...' : <><Icon name="link" size={14} /> ทดสอบเชื่อมต่อ</>}
        </button>
        <button className="btn btn-ghost" onClick={() => setShowScript(s => !s)}>
          <Icon name="file" size={14} /> {showScript ? 'ซ่อน' : 'แสดง'} Apps Script (Code.gs)
        </button>
      </div>

      <div style={{ gridColumn: '1/-1' }} className="glass-soft rounded-2xl p-4">
        <div className="font-semibold mb-2">เครื่องมือเสริม (ปกติไม่ต้องใช้ — ระบบทำให้อัตโนมัติ)</div>
        <div className="flex gap-2 flex-wrap items-center">
          <button className="btn btn-primary" onClick={pushAll} disabled={busy}>
            <Icon name="upload" size={14} /> อัปโหลดข้อมูลทั้งหมดขึ้น Google Sheet
          </button>
          <label style={{ fontSize: '0.84rem', color: 'var(--ink-dim)' }} className="flex items-center gap-2">
            <input type="checkbox" checked={includeDemo} onChange={e => setIncludeDemo(e.target.checked)} /> รวมข้อมูลตัวอย่าง (RR-10xx / PM-20xx)
          </label>
          <div className="flex-1" />
          <button className="btn btn-ghost" onClick={importFromSheet} disabled={busy}>
            <Icon name="download" size={14} /> นำเข้าจาก Google Sheet
          </button>
        </div>
        {progress && <div style={{ marginTop: 8, fontSize: '0.84rem', color: '#a8d2ff' }}>{progress}</div>}
      </div>

      <div style={{ gridColumn: '1/-1', fontSize: '0.88rem', color: 'var(--ink-dim)', lineHeight: 1.7 }} className="glass-soft rounded-2xl p-4">
        <b>ตั้งค่า Google Sheet บัญชีใหม่:</b>
        <ol style={{ paddingLeft: 20, marginTop: 6 }}>
          <li>ล็อกอิน Google บัญชีใหม่ → สร้าง Google Sheet เปล่า แล้วคัดลอก Sheet ID จากลิงก์</li>
          <li>ใน Sheet เลือก Extensions → Apps Script → วางโค้ดจากปุ่ม "แสดง Apps Script" แทนที่ทั้งหมด แล้ว Save</li>
          <li>Deploy → New deployment → Type: <b>Web app</b> → Execute as: <b>Me</b> / Who has access: <b>Anyone</b> → Deploy (อนุญาตสิทธิ์ตามที่ขอ)</li>
          <li>คัดลอก Web app URL และ Sheet ID มาวางในช่องด้านบน กดบันทึก แล้วกดทดสอบเชื่อมต่อ</li>
          <li>เสร็จแล้ว — ระบบอัปโหลดข้อมูลตั้งต้นให้เองครั้งเดียว หลังจากนั้นทุกการบันทึกจะขึ้นชีตทันที และทุกเครื่องดึงข้อมูลล่าสุดจากชีตอัตโนมัติ</li>
        </ol>
        <div style={{ fontSize: '0.8rem', color: 'var(--ink-faint)', marginTop: 6 }}>
          ค่าที่บันทึกตรงนี้มีผลเฉพาะเบราว์เซอร์นี้ ถ้าต้องการให้ทุกเครื่องใช้ชีตใหม่พร้อมกัน ต้องแก้ค่าเริ่มต้นใน api.js
        </div>
      </div>
      {showScript && (
        <pre style={{
          gridColumn: '1/-1',
          maxHeight: 360, overflow: 'auto',
          background: 'rgba(0,0,0,0.4)', border: '1px solid var(--line)',
          padding: 16, borderRadius: 16, fontSize: 12, fontFamily: 'ui-monospace, monospace',
          color: '#cfe5ff', whiteSpace: 'pre',
        }}>{APPS_SCRIPT_CODE}</pre>
      )}
    </div>
  );
}

const APPS_SCRIPT_CODE = `// Maintenance IFS — Google Apps Script backend (v4)
// Deploy as Web app: Execute as Me, Who has access: Anyone.
// After pasting this code, use Deploy > Manage deployments > Edit > New version
// (or create a new deployment) so the changes go live.

const SHEETS = ['Settings','RepairRequests','RepairHistory','PMPlan','PMRecords','Technicians','Users','Summary'];
const DATA_SHEETS = ['Settings','RepairRequests','RepairHistory','PMPlan','PMRecords','Technicians'];
const ROOT_FOLDER = 'MaintenanceIFS';  // Drive folder for uploaded images

// A counter that changes on every write. Clients poll it (cheap) and only
// download the sheets when it has moved.
function getVer() { return PropertiesService.getScriptProperties().getProperty('ver') || '0'; }
function bumpVer() { PropertiesService.getScriptProperties().setProperty('ver', String(Date.now())); }
const WRITE_ACTIONS = { upsertMany: 1, removeMany: 1, append: 1, update: 1, remove: 1, bulkPut: 1 };

function doGet(e) {
  const p = e.parameter || {};
  const action = p.action || 'ping';
  try {
    if (action === 'ver') return out({ ok: true, ver: getVer() });
    ensureSheets(p.sheetId);
    if (action === 'ping') return out({ ok: true, ts: new Date().toISOString(), version: 4, ver: getVer() });
    if (action === 'init') return out({ ok: true, data: readAll(p.sheetId) });
    if (action === 'list') return out({ ok: true, data: readSheet(p.sheetId, p.sheet) });
    return out({ ok: false, error: 'unknown action' });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    const body = JSON.parse(e.postData.contents);
    ensureSheets(body.sheetId);
    const a = body.action, p = body.payload || {};
    let res;
    if (a === 'upsertMany')       res = { ok: true, data: upsertMany(body.sheetId, p.sheet, p.keyField, p.rows) };
    else if (a === 'removeMany')  res = { ok: true, data: removeMany(body.sheetId, p.sheet, p.keyField, p.keys) };
    else if (a === 'append')      res = { ok: true, data: appendRow(body.sheetId, p.sheet, p.row) };
    else if (a === 'update')      res = { ok: true, data: updateRow(body.sheetId, p.sheet, p.key, p.keyField, p.row) };
    else if (a === 'remove')      res = { ok: true, data: removeRow(body.sheetId, p.sheet, p.key, p.keyField) };
    else if (a === 'bulkPut')     res = { ok: true, data: bulkPut(body.sheetId, p.sheet, p.rows) };
    else if (a === 'uploadImage') res = uploadImage(p);
    else return out({ ok: false, error: 'unknown action' });
    if (WRITE_ACTIONS[a]) bumpVer();   // after the write, so readers never miss it
    return out(res);
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function ss(id) { return SpreadsheetApp.openById(id); }

function ensureSheets(id) {
  const s = ss(id);
  SHEETS.forEach(function (name) { if (!s.getSheetByName(name)) s.insertSheet(name); });
}

function readSheet(id, name) {
  const sh = ss(id).getSheetByName(name);
  if (!sh) return [];
  const v = sh.getDataRange().getValues();
  if (v.length < 2) return [];
  const head = v[0];
  return v.slice(1).map(function (r) {
    const o = {};
    head.forEach(function (h, i) { o[h] = r[i]; });
    return o;
  });
}

// Machines live in one tab per area: Machines_PRP, Machines_Eng, ... (an old
// single "Machines" tab is still read). All of them are returned as one list.
function readMachines(id) {
  const byId = {}, order = [];
  const add = function (rows) {
    rows.forEach(function (r) {
      const k = String(r.id);
      if (!(k in byId)) order.push(k);
      byId[k] = r;
    });
  };
  const sheets = ss(id).getSheets();
  sheets.forEach(function (s) { if (s.getName() === 'Machines') add(readSheet(id, 'Machines')); });   // legacy first
  sheets.forEach(function (s) { if (s.getName().indexOf('Machines_') === 0) add(readSheet(id, s.getName())); });
  return order.map(function (k) { return byId[k]; });
}

// Users is read separately (action=list) and never bundled into init.
function readAll(id) {
  const out = {};
  DATA_SHEETS.forEach(function (n) { out[n] = readSheet(id, n); });
  out.Machines = readMachines(id);
  return out;
}

// Get a tab by name; optionally create it (used for the per-area machine tabs).
function sheetFor(id, name, create) {
  const s = ss(id);
  let sh = s.getSheetByName(name);
  if (!sh && create) sh = s.insertSheet(name);
  return sh;
}

function headerOf(sh) {
  if (sh.getLastRow() < 1 || sh.getLastColumn() < 1) return [];
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  return (head.length === 1 && head[0] === '') ? [] : head;
}

// Insert or update many rows by key. Columns are added automatically, and
// cells are written as plain text so dates / ids are never auto-converted.
function upsertMany(id, name, keyField, rows) {
  if (!rows || !rows.length) return 0;
  const sh = sheetFor(id, name, true);
  let head = headerOf(sh);
  if (head.length === 0) head = [keyField];
  else if (head.indexOf(keyField) < 0) head.push(keyField);
  rows.forEach(function (r) {
    Object.keys(r).forEach(function (k) { if (head.indexOf(k) < 0) head.push(k); });
  });
  if (sh.getMaxColumns() < head.length) sh.insertColumnsAfter(sh.getMaxColumns(), head.length - sh.getMaxColumns());
  sh.getRange(1, 1, 1, head.length).setNumberFormat('@').setValues([head]);

  const keyCol = head.indexOf(keyField) + 1;
  const lastRow = sh.getLastRow();
  const existing = {};
  if (lastRow > 1) {
    sh.getRange(2, keyCol, lastRow - 1, 1).getValues().forEach(function (c, i) { existing[String(c[0])] = i + 2; });
  }

  const append = [];
  rows.forEach(function (r) {
    const arr = head.map(function (h) { const v = r[h]; return (v === undefined || v === null) ? '' : v; });
    const at = existing[String(r[keyField])];
    if (at) sh.getRange(at, 1, 1, head.length).setNumberFormat('@').setValues([arr]);
    else append.push(arr);
  });
  if (append.length) {
    const start = sh.getLastRow() + 1;
    const need = start + append.length - 1;
    if (sh.getMaxRows() < need) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
    sh.getRange(start, 1, append.length, head.length).setNumberFormat('@').setValues(append);
  }
  return rows.length;
}

function removeMany(id, name, keyField, keys) {
  if (!keys || !keys.length) return 0;
  const sh = sheetFor(id, name, false);
  if (!sh) return 0;
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const col = headerOf(sh).indexOf(keyField);
  if (col < 0) return 0;
  const set = {};
  keys.forEach(function (k) { set[String(k)] = true; });
  const vals = sh.getRange(2, col + 1, last - 1, 1).getValues();
  let n = 0;
  for (let i = vals.length - 1; i >= 0; i--) {
    if (set[String(vals[i][0])]) { sh.deleteRow(i + 2); n++; }
  }
  return n;
}

/* ---------- legacy single-row actions (kept for compatibility) ---------- */
function appendRow(id, name, row) {
  const sh = ss(id).getSheetByName(name);
  const head = headerOf(sh);
  if (head.length === 0) {
    const keys = Object.keys(row);
    sh.getRange(1, 1, 1, keys.length).setValues([keys]);
    sh.appendRow(keys.map(function (k) { return row[k] === undefined ? '' : row[k]; }));
  } else {
    sh.appendRow(head.map(function (h) { return row[h] === undefined ? '' : row[h]; }));
  }
  return true;
}

function bulkPut(id, name, rows) {
  if (!rows || !rows.length) return true;
  const sh = ss(id).getSheetByName(name);
  sh.clear();
  const keys = Object.keys(rows[0]);
  sh.getRange(1, 1, 1, keys.length).setValues([keys]);
  sh.getRange(2, 1, rows.length, keys.length).setValues(rows.map(function (r) {
    return keys.map(function (k) { return r[k] === undefined ? '' : r[k]; });
  }));
  return true;
}

function updateRow(id, name, key, keyField, patch) {
  const sh = ss(id).getSheetByName(name);
  const v = sh.getDataRange().getValues();
  const head = v[0]; const col = head.indexOf(keyField);
  if (col < 0) throw 'unknown keyField';
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][col]) === String(key)) {
      Object.keys(patch).forEach(function (k) {
        const c = head.indexOf(k);
        if (c >= 0) sh.getRange(i + 1, c + 1).setNumberFormat('@').setValue(patch[k]);
      });
      return true;
    }
  }
  return false;
}

function removeRow(id, name, key, keyField) {
  const sh = ss(id).getSheetByName(name);
  const v = sh.getDataRange().getValues();
  const head = v[0]; const col = head.indexOf(keyField);
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][col]) === String(key)) { sh.deleteRow(i + 1); return true; }
  }
  return false;
}

/* ---------- Image upload ---------- */
// Decodes a data: URL, writes to a Drive folder, returns a public view URL.
function uploadImage(payload) {
  const dataUrl = payload.dataUrl || '';
  const name = payload.name || ('img-' + Date.now() + '.jpg');
  const subfolder = payload.folder || 'misc';
  const m = dataUrl.match(/^data:(image[/][a-zA-Z+]+);base64,(.+)$/);
  if (!m) return { ok: false, error: 'bad dataUrl' };
  const bytes = Utilities.base64Decode(m[2]);
  const blob = Utilities.newBlob(bytes, m[1], name);
  const folder = ensureFolder(subfolder);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { ok: true, url: 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w2000', id: file.getId() };
}

// Ensures /MaintenanceIFS/<subfolder>/ exists; returns the leaf folder.
function ensureFolder(subPath) {
  const parts = (ROOT_FOLDER + '/' + (subPath || '')).split('/').filter(Boolean);
  let parent = DriveApp.getRootFolder();
  parts.forEach(function (name) {
    const it = parent.getFoldersByName(name);
    parent = it.hasNext() ? it.next() : parent.createFolder(name);
  });
  return parent;
}
`;

window.PageAdmin = PageAdmin;
