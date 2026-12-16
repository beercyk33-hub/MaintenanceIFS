// งานที่ได้รับมอบหมาย — ช่างแต่ละคนเห็นเฉพาะงานของตัวเอง (Admin เลือกดูแทนช่างได้)
function PageMyJobs({ db, setDb, nav, currentUser, requestLogin }) {
  const role = currentUser && currentUser.role;
  const isAdmin = role === 'Admin';
  const techNames = (db.technicians || []).map(t => t && t.name).filter(Boolean);
  const uname = currentUser ? String(currentUser.name || '').trim() : '';
  const mine = uname
    ? (techNames.find(n => n === uname) || techNames.find(n => uname.includes(n) || n.includes(uname)) || '')
    : '';
  const [viewAs, setViewAs] = React.useState('');
  const me = isAdmin ? (viewAs || mine || techNames[0] || '') : mine;

  if (!currentUser || (role !== 'Maintenance' && !isAdmin)) {
    return (
      <Card title="งานที่ได้รับมอบหมาย">
        <Empty icon="shield" title="เฉพาะช่างซ่อมบำรุง" sub="กรุณาเข้าสู่ระบบด้วยบัญชีช่าง" />
        {!currentUser && requestLogin && (
          <div className="flex justify-center">
            <button className="btn btn-primary" onClick={() => requestLogin('กรุณาเข้าสู่ระบบด้วยบัญชีช่าง')}>
              <Icon name="user" size={14} /> เข้าสู่ระบบ
            </button>
          </div>
        )}
      </Card>
    );
  }

  const reqs = (db.repairRequests || []).filter(r => r && r.assignee === me && window.isFullyApproved(r));
  const open = (st) => reqs.filter(r => r.status === st);
  const done = reqs.filter(r => r.status === 'ซ่อมเสร็จ').slice(-10).reverse();

  const setStatus = (r, status) => {
    const now = new Date().toISOString();
    setDb(prev => ({
      ...prev,
      repairRequests: prev.repairRequests.map(x => x.id === r.id
        ? { ...x, status, ...(status === 'กำลังดำเนินการ' && !x.startedAt ? { startedAt: now } : {}) }
        : x),
    }));
    toast('success', r.id + ' → ' + status);
  };
  const openDetail = (r) => {
    try { localStorage.setItem('mifs.track.open', r.id); } catch (e) {}
    nav('repair-track');
  };

  const row = (r) => (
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
        พื้นที่ {r.area || '-'} · ผู้แจ้ง {r.reporter || '-'} · แจ้งเมื่อ {fmtDate(r.date)} {r.time || ''}
      </div>
      <div className="flex gap-2 flex-wrap">
        {r.status === 'รอรับงาน' && (
          <button className="btn btn-primary btn-sm" onClick={() => setStatus(r, 'กำลังดำเนินการ')}>
            <Icon name="check" size={14} /> รับงาน / เริ่มซ่อม
          </button>
        )}
        {r.status === 'กำลังดำเนินการ' && (
          <button className="btn btn-ghost btn-sm" onClick={() => setStatus(r, 'รออะไหล่')}>รออะไหล่</button>
        )}
        {r.status === 'รออะไหล่' && (
          <button className="btn btn-primary btn-sm" onClick={() => setStatus(r, 'กำลังดำเนินการ')}>
            <Icon name="check" size={14} /> ได้อะไหล่แล้ว ดำเนินการต่อ
          </button>
        )}
        <button className="btn btn-ghost btn-sm" onClick={() => openDetail(r)}>
          <Icon name="eye" size={14} /> รายละเอียด
        </button>
      </div>
    </div>
  );

  const section = (title, list, emptyText) => (
    <Card title={title + ' (' + list.length + ')'}>
      {list.length === 0
        ? <div style={{ color: 'var(--ink-faint)' }}>{emptyText}</div>
        : <div className="flex flex-col gap-3">{list.map(row)}</div>}
    </Card>
  );

  return (
    <div className="flex flex-col gap-4">
      <Card title={isAdmin ? 'งานที่ได้รับมอบหมาย (ดูแทนช่าง)' : 'งานที่ได้รับมอบหมายของฉัน'}
            action={isAdmin ? (
              <select className="select" value={me} onChange={e => setViewAs(e.target.value)}>
                {techNames.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            ) : null}>
        {!me ? (
          <div style={{ color: 'var(--ink-dim)' }}>
            ยังไม่พบช่างที่ตรงกับชื่อบัญชีนี้ — ให้ Admin ตั้ง "ชื่อ-สกุล" ของผู้ใช้ให้ตรงกับชื่อช่างในระบบ
            ({techNames.join(', ') || 'ยังไม่มีช่าง'})
          </div>
        ) : (
          <div className="flex gap-2 flex-wrap">
            <span className="tag">ช่าง: {me}</span>
            <span className="tag">รอรับงาน {open('รอรับงาน').length}</span>
            <span className="tag">กำลังดำเนินการ {open('กำลังดำเนินการ').length}</span>
            <span className="tag">รออะไหล่ {open('รออะไหล่').length}</span>
          </div>
        )}
      </Card>
      {me && section('รอรับงาน', open('รอรับงาน'), 'ไม่มีงานใหม่')}
      {me && section('กำลังดำเนินการ', open('กำลังดำเนินการ'), 'ไม่มีงานที่กำลังทำ')}
      {me && section('รออะไหล่', open('รออะไหล่'), 'ไม่มีงานรออะไหล่')}
      {me && section('ซ่อมเสร็จล่าสุด', done, 'ยังไม่มีงานที่เสร็จ')}
    </div>
  );
}

window.PageMyJobs = PageMyJobs;
