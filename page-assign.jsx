// รับเรื่องและมอบหมายงานช่าง — เฉพาะผู้ดูแลระบบ (แอดมิน Eng)
// โฟลว์: แผนกแจ้งซ่อม → (หน้านี้) แอดมินมอบหมายช่างตามพื้นที่ → ช่างประเมิน → QA/Safety อนุมัติ → ช่างซ่อมและบันทึกการซ่อม
// รวมข้อมูล "ช่างซ่อมบำรุง" (ตาราง Technicians) กับ "ผู้ใช้งาน" (บัญชีบทบาทช่าง) ให้เป็นชุดเดียวกัน
//  - จับคู่ด้วย username (หรือชื่อ/ชื่อแรกถ้ายังไม่เคยผูก) แล้วใช้ชื่อตามบัญชีผู้ใช้เป็นหลัก
//  - ช่างที่มีบัญชีแต่ยังไม่มีในตารางช่าง จะถูกเพิ่มให้ · ชื่อผู้รับผิดชอบในใบแจ้งซ่อมถูกเปลี่ยนตาม
// คืนค่า null ถ้าไม่มีอะไรต้องแก้ (ทำซ้ำได้ ไม่วน)
function reconcileTechnicians(db) {
  const strip = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ|Mr\.?|Mrs\.?|Ms\.?)\s*/i, '').trim();
  const first = (x) => strip(x).split(/\s+/)[0];
  const same = (a, b) => !!a && !!b && (a === b || (first(a) && first(a) === first(b)));
  const users = (db.users || []).filter(u => u && u.role === 'Maintenance' && (u.status || 'approved') === 'approved' && u.name);
  if (!users.length) return null;
  const techs = (db.technicians || []).map(t => ({ ...t }));
  const used = new Set();
  const renames = [];
  let changed = false;
  for (const u of users) {
    const uname = String(u.name).trim();
    let t = techs.find(x => x.username === u.username)
      || techs.find(x => !x.username && !used.has(x) && x.name && same(x.name, uname));
    if (t) {
      used.add(t);
      if (t.username !== u.username) { t.username = u.username; changed = true; }
      if (t.name !== uname) { renames.push([t.name, uname]); t.name = uname; changed = true; }
      if (!t.phone && u.phone) { t.phone = String(u.phone); changed = true; }
    } else {
      const nt = { id: 'T-' + u.username, name: uname, username: u.username, phone: u.phone ? String(u.phone) : '', skills: [], areas: [] };
      techs.push(nt); used.add(nt); changed = true;
    }
  }
  if (!changed) return null;
  let reqs = db.repairRequests || [];
  if (renames.length) {
    reqs = reqs.map(r => {
      if (!r || !r.assignee) return r;
      for (const [from, to] of renames) {
        if (r.assignee !== to && (r.assignee === from || same(r.assignee, from))) return { ...r, assignee: to };
      }
      return r;
    });
  }
  return { ...db, technicians: techs, repairRequests: reqs };
}
window.reconcileTechnicians = reconcileTechnicians;

function PageAssign({ db, setDb, nav, currentUser, requestLogin }) {
  const isAdmin = !!currentUser && currentUser.role === 'Admin';
  const strip = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ|Mr\.?|Mrs\.?|Ms\.?)\s*/i, '').trim();
  const first = (x) => strip(x).split(/\s+/)[0];
  const same = (a, b) => !!a && !!b && (a === b || (first(a) && first(a) === first(b)));
  const findTech = (list, name) => (list || []).find(t => t && t.name === name) || (list || []).find(t => t && same(t.name, name));

  // รายชื่อช่าง = ผู้ใช้ที่ลงทะเบียนบทบาท "ช่างซ่อมบำรุง" (ถ้ายังไม่มี ใช้ตารางช่างเดิม) พร้อมพื้นที่ที่รับผิดชอบ
  const regNames = Array.from(new Set((db.users || [])
    .filter(u => u && u.role === 'Maintenance' && (u.status || 'approved') === 'approved' && u.name)
    .map(u => String(u.name).trim())));
  const baseNames = regNames.length ? regNames : Array.from(new Set((db.technicians || []).map(t => t && t.name).filter(Boolean)));
  const cands = baseNames.map(n => {
    const t = findTech(db.technicians, n);
    return { name: n, areas: Array.isArray(t && t.areas) ? t.areas : [] };
  });
  const techs = cands.map(c => c.name);
  const [pick, setPick] = React.useState({});
  const [q, setQ] = React.useState('');
  // ผูกช่าง ↔ บัญชีผู้ใช้ให้เป็นข้อมูลชุดเดียวกัน (ทำเฉพาะเครื่องแอดมิน)
  React.useEffect(() => {
    if (!isAdmin) return;
    if (reconcileTechnicians(db)) setDb(prev => reconcileTechnicians(prev) || prev);
  }, [isAdmin, db.users, db.technicians]);

  if (!isAdmin) {
    return (
      <Card title="รับเรื่องและมอบหมายงานช่าง">
        <Empty icon="shield" title="เฉพาะผู้ดูแลระบบ (Admin)" sub="เมนูนี้ใช้รับใบแจ้งซ่อมจากแต่ละแผนกและมอบหมายให้ช่างตามพื้นที่" />
        {!currentUser && requestLogin && (
          <div className="flex justify-center">
            <button className="btn btn-primary" onClick={() => requestLogin('กรุณาเข้าสู่ระบบเป็นผู้ดูแลระบบ')}>
              <Icon name="user" size={14} /> เข้าสู่ระบบ
            </button>
          </div>
        )}
      </Card>
    );
  }

  const CLOSED = ['ซ่อมเสร็จ', 'ยกเลิก'];
  const active = (db.repairRequests || []).filter(r => r && !CLOSED.includes(r.status));
  const match = (r) => {
    const k = q.trim().toLowerCase();
    if (!k) return true;
    return [r.id, r.machineId, r.machineName, r.symptom, r.reporter, r.area, r.assignee].some(x => String(x || '').toLowerCase().includes(k));
  };
  const unassigned = active.filter(r => !r.assignee && match(r));
  const assigned = active.filter(r => r.assignee && match(r));
  const load = {};
  active.forEach(r => { if (r.assignee) load[r.assignee] = (load[r.assignee] || 0) + 1; });

  const allAreas = Array.from(new Set([
    ...(db.machines || []).map(m => m && m.area),
    ...(db.repairRequests || []).map(r => r && r.area),
  ].filter(Boolean))).sort();

  const PRE = ['รอมอบหมาย', 'รออนุมัติ', 'ถูกปฏิเสธ'];
  const assign = (r, name) => {
    if (!name) { toast('warning', 'กรุณาเลือกช่าง'); return; }
    setDb(prev => ({
      ...prev,
      repairRequests: prev.repairRequests.map(x => {
        if (x.id !== r.id) return x;
        const f = { ...x, assignee: name, assignedAt: new Date().toISOString() };
        // ยังไม่เคยผ่านการประเมินของช่าง → ส่งให้ช่างตรวจเช็คและประเมินแนวทางซ่อมก่อน
        if (!x.assessedAt && (!x.status || PRE.includes(x.status))) f.status = 'รอประเมิน';
        return f;
      }),
    }));
    setPick(p => { const n = { ...p }; delete n[r.id]; return n; });
    toast('success', 'มอบหมาย ' + r.id + ' ให้ ' + name + ' แล้ว');
  };

  const setAreas = (name, areas) => {
    setDb(prev => {
      const list = [...(prev.technicians || [])];
      const t = findTech(list, name);
      if (t) {
        const i = list.indexOf(t);
        list[i] = { ...t, areas };
      } else {
        const u = (prev.users || []).find(x => x && String(x.name || '').trim() === name);
        list.push({ id: 'T-' + (u ? u.username : name), name, username: u ? u.username : '', areas });
      }
      return { ...prev, technicians: list };
    });
  };
  const toggleArea = (c, a) => {
    const has = c.areas.includes(a);
    setAreas(c.name, has ? c.areas.filter(x => x !== a) : [...c.areas, a]);
  };

  const hasAccount = (n) => (db.users || []).some(u => u && u.role === 'Maintenance' && String(u.name || '').trim() === n);
  const missingTechs = (db.technicians || []).filter(t => t && t.name && !t.username && !hasAccount(t.name) && !(db.users || []).some(u => u && u.role === 'Maintenance' && same(u.name, t.name)));
  const createAccounts = async () => {
    if (!missingTechs.length) { toast('info', 'ช่างทุกคนมีบัญชีแล้ว'); return; }
    const used = new Set((db.users || []).map(u => String(u.username).toLowerCase()));
    const plan = missingTechs.map((t, i) => {
      let base = 'tech' + (String(t.id || '').replace(/\D/g, '') || (i + 1));
      let un = base, k = 2;
      while (used.has(un)) { un = base + '_' + k++; }
      used.add(un);
      return { username: un, name: t.name };
    });
    const r = await window.Swal.fire({
      title: 'สร้างบัญชีช่าง ' + plan.length + ' คน',
      html: '<div style="text-align:left;font-size:0.85rem;margin-bottom:8px">' + plan.map(p => p.username + ' = ' + p.name).join('<br/>') + '</div><input id="ta-pw" type="password" class="swal2-input" placeholder="ตั้งรหัสผ่านเริ่มต้น (อย่างน้อย 6 ตัว)"/>',
      showCancelButton: true,
      confirmButtonText: 'สร้างบัญชี',
      cancelButtonText: 'ยกเลิก',
      focusConfirm: false,
      preConfirm: () => {
        const p = document.getElementById('ta-pw').value;
        if (!p || p.length < 6) { window.Swal.showValidationMessage('รหัสผ่านอย่างน้อย 6 ตัวอักษร'); return false; }
        return p;
      },
    });
    if (!r.isConfirmed) return;
    const pw = r.value;
    const made = [];
    let allSynced = true;
    for (const p of plan) {
      const now = new Date().toISOString();
      const user = {
        username: p.username, name: p.name, role: 'Maintenance', status: 'approved',
        createdAt: now, approvedBy: currentUser.username || 'admin', approvedAt: now,
        passwordHash: await window.hashPassword(p.username, pw),
      };
      user.synced = await window.cloudSaveUser(user);
      if (!user.synced) allSynced = false;
      made.push(user);
    }
    setDb(prev => ({ ...prev, users: [...(prev.users || []), ...made] }));
    toast(allSynced ? 'success' : 'warning', 'สร้างบัญชีช่าง ' + made.length + ' คนแล้ว' + (allSynced ? '' : ' (บางส่วนยังไม่ซิงก์ Google Sheet)'));
  };
  const openDetail = (r) => {
    try { localStorage.setItem('mifs.track.open', r.id); } catch (e) {}
    nav('repair-track');
  };

  const renderRow = (r, current) => {
    const resp = cands.filter(c => !c.areas.length || c.areas.includes(r.area)).map(c => c.name);
    const others = cands.filter(c => c.areas.length && !c.areas.includes(r.area)).map(c => c.name);
    const suggest = !current && resp.length === 1 ? resp[0] : '';
    const chosen = pick[r.id] !== undefined ? pick[r.id] : (current || suggest);
    const opt = (n) => <option key={n} value={n}>{n}{load[n] ? ' (' + load[n] + ' งาน)' : ''}</option>;
    return (
      <div key={r.id} className="glass-soft rounded-2xl p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div style={{ minWidth: 0 }}>
            <div className="font-bold">{r.id} · {r.machineId}</div>
            <div style={{ color: 'var(--ink-dim)' }}>{r.machineName}</div>
          </div>
          <div className="flex gap-2 flex-wrap">
            <StatusTag value={r.urgency} colorMap={URGENCY_COLORS} />
            <StatusTag value={r.status} />
          </div>
        </div>
        <div>
          <div style={{ fontSize: '0.72rem', color: 'var(--ink-faint)', fontWeight: 600 }}>อาการเสีย</div>
          <div>{r.symptom || '-'}</div>
        </div>
        <div style={{ fontSize: '0.8rem', color: 'var(--ink-faint)' }}>
          พื้นที่ {r.area || '-'} · แผนก {r.department || '-'} · ผู้แจ้ง {r.reporter || '-'} · แจ้งเมื่อ {fmtDate(r.date)} {r.time || ''}
        </div>
        {(r.repairDecision || r.workStatus || (r.techMethods && r.techMethods.length) || r.eta || r.contractor || r.techDetail) && (
          <div className="flex flex-col gap-1">
            <div className="flex gap-2 flex-wrap">
              {r.repairDecision && <span className="tag">{r.repairDecision}</span>}
              {r.workStatus && <span className="tag">{r.workStatus}</span>}
              {(r.techMethods || []).map(m => <span key={m} className="tag">{m}</span>)}
              {r.contractor && <span className="tag">ผู้รับเหมา: {r.contractor}</span>}
              {r.eta && <span className="tag">คาดเสร็จ {fmtDate(r.eta)}</span>}
            </div>
            {r.techDetail && <div style={{ fontSize: '0.85rem', color: 'var(--ink-dim)' }}>{r.techDetail}</div>}
          </div>
        )}
        <div style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>
          {resp.length
            ? 'ช่างประจำพื้นที่ ' + (r.area || '-') + ': ' + resp.join(', ')
            : 'ยังไม่ได้กำหนดช่างประจำพื้นที่ ' + (r.area || '-') + ' (กำหนดได้ที่การ์ด "พื้นที่ที่ช่างรับผิดชอบ" ด้านล่าง)'}
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          <select className="select" style={{ flex: '1 1 180px', minWidth: 0 }} value={chosen}
                  onChange={e => setPick(p => ({ ...p, [r.id]: e.target.value }))}>
            <option value="">— เลือกช่าง —</option>
            {resp.length > 0 && <optgroup label={'ช่างประจำพื้นที่ ' + (r.area || '-')}>{resp.map(opt)}</optgroup>}
            {others.length > 0 && <optgroup label={resp.length ? 'ช่างพื้นที่อื่น' : 'ช่างทั้งหมด'}>{others.map(opt)}</optgroup>}
            {current && !techs.includes(current) && <option value={current}>{current}</option>}
          </select>
          <button className="btn btn-primary btn-sm" disabled={!chosen || chosen === current} onClick={() => assign(r, chosen)}>
            <Icon name="check" size={14} /> {current ? 'เปลี่ยนช่าง' : 'มอบหมาย'}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => openDetail(r)}>
            <Icon name="eye" size={14} /> รายละเอียด
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <Card title="รับเรื่องและมอบหมายงานช่าง"
            action={<input className="input" style={{ maxWidth: 220 }} placeholder="ค้นหา เลขใบงาน/เครื่อง/อาการ" value={q} onChange={e => setQ(e.target.value)} />}>
        <div style={{ color: 'var(--ink-dim)', fontSize: '0.85rem', marginBottom: 12 }}>
          ใบแจ้งซ่อมจากแต่ละแผนกเข้ามาที่นี่ → มอบหมายช่างตามพื้นที่ → ช่างตรวจเช็คและประเมินแนวทางซ่อม → QA/Safety ประเมินความเสี่ยงและอนุมัติ → ช่างซ่อมและบันทึกการซ่อม
        </div>
        <div className="flex gap-2 flex-wrap">
          <span className="tag">ยังไม่มีช่าง {active.filter(r => !r.assignee).length}</span>
          <span className="tag">มอบหมายแล้ว {active.filter(r => r.assignee).length}</span>
          {techs.map(n => <span key={n} className="tag" style={{ opacity: load[n] ? 1 : 0.6 }}>{n}: {load[n] || 0} งาน</span>)}
        </div>
      </Card>

      <Card title={'พื้นที่ที่ยังไม่มีช่างรับผิดชอบ — ต้องมอบหมายเอง (' + unassigned.length + ')'}>
        {unassigned.length === 0
          ? <Empty icon="check" title="ไม่มีงานที่ต้องมอบหมายเอง" sub="ใบแจ้งซ่อมใหม่จากแต่ละแผนกจะขึ้นที่นี่" />
          : <div className="flex flex-col gap-3">{unassigned.map(r => renderRow(r, ''))}</div>}
      </Card>

      <Card title={'มอบหมายแล้ว (' + assigned.length + ')'}>
        {assigned.length === 0
          ? <Empty icon="user" title="ยังไม่มีงานที่มอบหมาย" />
          : <div className="flex flex-col gap-3">{assigned.map(r => renderRow(r, r.assignee))}</div>}
      </Card>

      <Card title="พื้นที่ที่ช่างรับผิดชอบ">
        <div style={{ color: 'var(--ink-dim)', fontSize: '0.85rem', marginBottom: 12 }}>
          ติ๊กพื้นที่ที่ช่างแต่ละคนรับผิดชอบ (ไม่ติ๊กเลย = ทุกพื้นที่ · เป็นข้อมูลชุดเดียวกับ ผู้ดูแลระบบ > ช่างซ่อมบำรุง) — เมื่อมอบหมายงาน ระบบจะแสดงช่างประจำพื้นที่นั้นก่อน (ถ้ามีคนเดียวจะเลือกให้อัตโนมัติ)
        </div>
        {cands.length === 0 ? (
          <div style={{ color: 'var(--ink-faint)' }}>ยังไม่มีรายชื่อช่าง — ลงทะเบียนผู้ใช้บทบาท "ช่างซ่อมบำรุง" หรือสร้างบัญชีช่างด้านล่าง</div>
        ) : (
          <div className="flex flex-col gap-3">
            {cands.map(c => (
              <div key={c.name} className="glass-soft rounded-xl p-3">
                <div className="font-bold" style={{ marginBottom: 6 }}>{c.name}</div>
                <div className="flex gap-3 flex-wrap">
                  {allAreas.map(a => (
                    <label key={a} className="flex items-center gap-2" style={{ cursor: 'pointer' }}>
                      <input type="checkbox" checked={c.areas.includes(a)} onChange={() => toggleArea(c, a)} />
                      <span>{a}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="บัญชีผู้ใช้ของช่าง">
        <div style={{ color: 'var(--ink-dim)', fontSize: '0.85rem', marginBottom: 12 }}>
          ช่างแต่ละคนต้องมีบัญชีเพื่อเข้าดูเมนู "งานที่ได้รับมอบหมาย" ของตัวเอง
        </div>
        <div className="flex gap-2 flex-wrap" style={{ marginBottom: 12 }}>
          {(db.technicians || []).map(t => t && t.name ? (
            <span key={t.id || t.name} className="tag">{t.name}: {(t.username || hasAccount(t.name)) ? 'มีบัญชีแล้ว' : 'ยังไม่มีบัญชี'}</span>
          ) : null)}
        </div>
        <button className="btn btn-primary btn-sm" disabled={!missingTechs.length} onClick={createAccounts}>
          <Icon name="user" size={14} /> สร้างบัญชีให้ช่างที่ยังไม่มี ({missingTechs.length})
        </button>
      </Card>
    </div>
  );
}

window.PageAssign = PageAssign;

// ===== สถานะงานช่างแต่ละคน (เมนูสำหรับ Admin Eng) =====
const TS_STATUSES = ['รอประเมิน', 'รออนุมัติ', 'ถูกปฏิเสธ', 'รอรับงาน', 'กำลังดำเนินการ', 'รออะไหล่', 'รอตรวจรับงาน'];
const tsFirst = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ)\s*/, '').trim().split(/\s+/)[0] || '';
const tsSame = (a, b) => !!tsFirst(a) && tsFirst(a) === tsFirst(b);
const tsNorm = (st) => (st === 'รอมอบหมาย' ? 'รอประเมิน' : st);

function PageTechStatus({ db, setDb, nav, currentUser }) {
  const [filter, setFilter] = React.useState('');
  const open = (db.repairRequests || []).filter(r => r && TS_STATUSES.includes(tsNorm(r.status)));
  const techs = (db.technicians || []).filter(t => t && t.name);
  const jobsOf = (t) => open.filter(r => r.assignee && tsSame(r.assignee, t.name))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const rows = techs.map(t => ({ t, jobs: jobsOf(t) })).filter(x => x.jobs.length || x.t.username);
  const known = new Set(rows.flatMap(x => x.jobs.map(j => j.id)));
  const others = open.filter(r => !known.has(r.id));
  const total = {};
  TS_STATUSES.forEach(s => { total[s] = open.filter(r => tsNorm(r.status) === s).length; });
  const lbl = (s) => (window.statusLabel ? window.statusLabel(s) : s);
  const shown = (jobs) => (filter ? jobs.filter(j => tsNorm(j.status) === filter) : jobs);
  const areasOf = (t) => (Array.isArray(t.areas) ? t.areas : String(t.areas || '').split(',').map(x => x.trim()).filter(Boolean)).join(', ');

  // โอนงานให้ช่างคนอื่น: เปลี่ยนผู้รับผิดชอบ → งานไปอยู่กับช่างที่รับต่อ และระบบแจ้งเตือน "โอนงานให้" (ช่างที่รับต่อ + ช่างเดิม + แอดมิน)
  // สิทธิ์โอนงาน: ช่างโอนได้เฉพาะงานที่ตัวเองรับผิดชอบ (ตามบัญชีที่ล็อกอิน) — Admin โอนได้ทุกงาน
  const myTech = currentUser ? techs.find(t => t.username && String(t.username).toLowerCase() === String(currentUser.username || '').toLowerCase()) : null;
  const myName = (myTech && myTech.name) || (currentUser && currentUser.name) || '';
  const canTransfer = (r) => !!currentUser && (currentUser.role === 'Admin' || (!!myName && !!r.assignee && tsSame(r.assignee, myName)));
  const transfer = async (jobs) => {
    if (!jobs || !jobs.length) return;
    jobs = jobs.filter(canTransfer);
    if (!jobs.length) { toast('warning', 'โอนได้เฉพาะงานที่คุณรับผิดชอบ'); return; }
    const curName = jobs[0].assignee || '';
    const cands = techs.filter(t => !(curName && tsSame(curName, t.name)));
    if (!cands.length) { toast('warning', 'ไม่มีช่างคนอื่นให้โอนงาน'); return; }
    const openOf = (t) => open.filter(x => x.assignee && tsSame(x.assignee, t.name)).length;
    const opts = Object.fromEntries(cands.map(t => [t.name, t.name + ' (ค้าง ' + openOf(t) + ' ใบ)']));
    const res = await window.Swal.fire({
      title: jobs.length === 1 ? 'โอนงาน ' + jobs[0].id : 'โอนงานทั้งหมด ' + jobs.length + ' ใบ',
      text: curName ? 'จาก ' + curName + ' ไปยังช่างที่รับงานต่อ' : 'เลือกช่างที่จะรับงานนี้',
      input: 'select', inputOptions: opts, inputPlaceholder: 'เลือกช่างที่รับงานต่อ',
      showCancelButton: true, confirmButtonText: 'โอนงาน', cancelButtonText: 'ยกเลิก',
      inputValidator: (val) => (val ? undefined : 'กรุณาเลือกช่างที่รับงานต่อ'),
    });
    if (!res.isConfirmed || !res.value) return;
    const to = res.value;
    const by = (currentUser && (currentUser.name || currentUser.username)) || '';
    const now = new Date().toISOString();
    const ids = new Set(jobs.map(j => String(j.id)));
    setDb(prev => ({
      ...prev,
      repairRequests: (prev.repairRequests || []).map(x => {
        if (!x || !ids.has(String(x.id))) return x;
        const rec = { from: x.assignee || '', to, by, at: now };
        return { ...x, assignee: to, assignedAt: now, transfer: rec, transferLog: [...(Array.isArray(x.transferLog) ? x.transferLog : []), rec] };
      }),
    }));
    toast('success', 'โอนงาน ' + jobs.length + ' ใบ ให้ ' + to + ' แล้ว — ระบบแจ้งเตือนช่างที่รับงานต่อ');
  };

  const JobRow = ({ r }) => (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '8px 0', borderTop: '1px solid var(--line)' }}>
      <div className="font-semibold num" style={{ minWidth: 92 }}>{r.id}</div>
      <div style={{ flex: '1 1 220px', minWidth: 0 }}>
        <div style={{ fontSize: '0.88rem' }}>{[r.machineId, r.machineName].filter(Boolean).join(' ')}</div>
        <div style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>{r.symptom || '-'}</div>
      </div>
      <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>แจ้ง {fmtDate(r.date)}{r.eta ? ' · คาดเสร็จ ' + fmtDate(r.eta) : ''}</div>
      <StatusTag value={tsNorm(r.status)} />
      {setDb && canTransfer(r) && <button className="btn btn-sm btn-ghost" onClick={() => transfer([r])}>โอนงาน</button>}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="h2 flex items-center gap-2 mb-1"><Icon name="user" size={20} /> สถานะงานช่างแต่ละคน</div>
        <div className="text-xs mb-3" style={{ color: 'var(--ink-dim)' }}>งานที่ยังไม่เสร็จของช่างแต่ละคน แยกตามสถานะ (รวม {open.length} ใบ)</div>
        <div className="flex gap-2 flex-wrap">
          <button className={'btn btn-sm ' + (!filter ? 'btn-primary' : 'btn-ghost')} onClick={() => setFilter('')}>ทั้งหมด ({open.length})</button>
          {TS_STATUSES.map(s => (
            <button key={s} className={'btn btn-sm ' + (filter === s ? 'btn-primary' : 'btn-ghost')} onClick={() => setFilter(filter === s ? '' : s)}>{lbl(s)} ({total[s]})</button>
          ))}
        </div>
      </Card>

      {rows.map(({ t, jobs }) => {
        const list = shown(jobs);
        const byStatus = TS_STATUSES.map(s => [s, jobs.filter(j => tsNorm(j.status) === s).length]).filter(x => x[1] > 0);
        return (
          <Card key={t.id || t.name}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <div className="h3">{t.name}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>พื้นที่รับผิดชอบ: {areasOf(t) || '-'}</div>
              </div>
              <div className="flex items-center gap-2">
                <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>ค้าง {jobs.length} ใบ</div>
                {setDb && jobs.some(canTransfer) && <button className="btn btn-sm btn-ghost" onClick={() => transfer(jobs)}>โอนงานทั้งหมด</button>}
              </div>
            </div>
            <div className="flex gap-2 flex-wrap" style={{ margin: '8px 0' }}>
              {byStatus.length === 0 && <span style={{ fontSize: '0.82rem', color: 'var(--ink-faint)' }}>ไม่มีงานค้าง</span>}
              {byStatus.map(([s, n]) => <span key={s} className="flex items-center gap-1"><StatusTag value={s} /> <b>{n}</b></span>)}
            </div>
            {list.map(r => <JobRow key={r.id} r={r} />)}
            {filter && jobs.length > 0 && list.length === 0 && <div style={{ fontSize: '0.8rem', color: 'var(--ink-faint)' }}>ไม่มีงานในสถานะที่เลือก</div>}
          </Card>
        );
      })}

      {shown(others).length > 0 && (
        <Card>
          <div className="h3 mb-1">งานที่ยังไม่มีช่างรับผิดชอบ ({shown(others).length})</div>
          {shown(others).map(r => <JobRow key={r.id} r={r} />)}
        </Card>
      )}
    </div>
  );
}
window.PageTechStatus = PageTechStatus;
