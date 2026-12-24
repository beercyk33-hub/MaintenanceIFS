// งานของฉัน — หน้าหลักของช่าง: ภาพรวม / ใบแจ้งซ่อม / งาน PM
// กดแถวงานเพื่อดูรายละเอียด แล้วกด "ทำงานนี้" เพื่อประเมิน/รับงาน/อัพเดท/ปิดงาน (ใช้หน้าเดียวกับ งานที่ได้รับมอบหมาย)
function PageMyWork({ db, setDb, nav, currentUser, requestLogin }) {
  const role = currentUser && currentUser.role;
  const isAdmin = role === 'Admin';
  const strip = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ|Mr\.?|Mrs\.?|Ms\.?)\s*/i, '').trim();
  const first = (x) => strip(x).split(/\s+/)[0];
  const same = (a, b) => !!a && !!b && (a === b || (first(a) && first(a) === first(b)));
  const regNames = Array.from(new Set((db.users || [])
    .filter(u => u && u.role === 'Maintenance' && (u.status || 'approved') === 'approved' && u.name)
    .map(u => String(u.name).trim())));
  const techNames = regNames.length ? regNames : Array.from(new Set((db.technicians || []).map(t => t && t.name).filter(Boolean)));
  const [viewAs, setViewAs] = React.useState('');
  const [tab, setTab] = React.useState(null);          // null=หน้าแรก | all | repair | pm | assess | accept | doing
  const [detail, setDetail] = React.useState(null);     // { kind: 'repair' | 'pm', id }
  const [work, setWork] = React.useState(null);         // เลขใบงานที่กำลังทำ (แสดงหน้าทำงานเต็ม)
  const [pmForm, setPmForm] = React.useState(null);     // { p, doneDate, note }

  if (!currentUser || (role !== 'Maintenance' && !isAdmin)) {
    return (
      <Card title="งานของฉัน">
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

  const me = isAdmin ? (viewAs || techNames[0] || '') : String(currentUser.name || '').trim();
  const t0 = today();

  // ---------- ข้อมูลงานของฉัน ----------
  const reqs = (db.repairRequests || []).filter(r => r && same(r.assignee, me));
  const byUrgent = (a, b) => ((b.urgency === 'เร่งด่วน') - (a.urgency === 'เร่งด่วน')) || String(b.date || '').localeCompare(String(a.date || ''));
  const st = (s) => reqs.filter(r => r.status === s).sort(byUrgent);
  const assess = [...st('รอประเมิน'), ...st('ถูกปฏิเสธ')];
  const waitAppr = st('รออนุมัติ');
  const accept = st('รอรับงาน');
  const doing = st('กำลังดำเนินการ');
  const parts = st('รออะไหล่');
  const waitAccept = st('รอตรวจรับงาน');
  const doneReqs = reqs.filter(r => r.status === 'ซ่อมเสร็จ').slice(-10).reverse();

  const pmStat = (p) => (typeof computeStatus === 'function' ? computeStatus(p) : 'ยังไม่ถึงกำหนด');
  const pmAll = (db.pmPlans || []).filter(p => p && same(p.assignee, me)).map(p => ({ ...p, st: pmStat(p) }));
  const pmOrder = { 'เกินกำหนด': 0, 'ถึงกำหนด': 1, 'ยังไม่ถึงกำหนด': 2 };
  const pmSorted = [...pmAll].sort((a, b) => ((pmOrder[a.st] ?? 3) - (pmOrder[b.st] ?? 3)) || String(a.nextDate || '').localeCompare(String(b.nextDate || '')));
  const pmOver = pmSorted.filter(p => p.st === 'เกินกำหนด');
  const pmDue = pmSorted.filter(p => p.st === 'ถึงกำหนด');
  const pmLater = pmSorted.filter(p => p.st !== 'เกินกำหนด' && p.st !== 'ถึงกำหนด');
  const pmDone = (db.pmRecords || []).filter(x => x && same(x.doneBy, me)).slice(0, 8);

  // ใบแจ้งซ่อมที่อยู่ระหว่างดำเนินการ แยกตามสถานะที่ช่างอัพเดท (รอผู้รับเหมา / ใบเสนอราคา / PO / ของ)
  const liveReqs = reqs.filter(r => r.status === 'กำลังดำเนินการ' || r.status === 'รออะไหล่');
  const isOut = (r) => Array.isArray(r.techMethods) && r.techMethods.includes('ส่งภายนอก');
  const WAIT = [
    { key: 'site', label: 'รอผู้รับเหมาดูหน้างาน', color: '#8ad6ff', test: r => isOut(r) && r.contractStatus === 'นัดดูหน้างาน' },
    { key: 'quote', label: 'รอใบเสนอราคา', color: '#ffd580', test: r => r.workStatus === 'รอใบเสนอราคา' || (isOut(r) && r.contractStatus === 'รอใบเสนอราคา') },
    { key: 'po', label: 'รอเปิด PO', color: '#c7a6ff', test: r => r.workStatus === 'รอเปิด PO' || (isOut(r) && r.contractStatus === 'รอเปิด PO') },
    { key: 'goods', label: 'รอส่งของ', color: '#ff9e4b', test: r => r.workStatus === 'รอของ' || r.status === 'รออะไหล่' },
    { key: 'contractor', label: 'รอผู้รับเหมาเข้ามาดำเนินการ', color: '#6cb8ff', test: r => isOut(r) && r.contractStatus === 'รอเข้ามาดำเนินการ' },
  ];
  const waitOf = (key) => { const w = WAIT.find(x => x.key === key); return w ? liveReqs.filter(w.test).sort(byUrgent) : []; };
  // ใบแจ้งซ่อมที่ใกล้ถึง / เกินวันที่คาดว่าจะเสร็จ (ภายใน 3 วัน)
  const dayDiff = (r) => { if (!r.eta) return null; const d = Math.round((Date.parse(String(r.eta).slice(0, 10)) - Date.parse(t0)) / 86400000); return isNaN(d) ? null : d; };
  const dueOpen = reqs.filter(r => ['กำลังดำเนินการ', 'รออะไหล่', 'รอรับงาน'].includes(r.status) && dayDiff(r) !== null);
  const dueOver = dueOpen.filter(r => dayDiff(r) < 0).sort((a, b) => dayDiff(a) - dayDiff(b));
  const dueSoon = dueOpen.filter(r => dayDiff(r) >= 0 && dayDiff(r) <= 3).sort((a, b) => dayDiff(a) - dayDiff(b));
  const nowRepairs = [...assess, ...accept, ...doing];
  const nowPm = [...pmOver, ...pmDue];

  // ---------- ส่วนประกอบหน้าจอ ----------
  const HINT = {
    'รอประเมิน': ['ต้องตรวจเช็คและประเมินแนวทางซ่อม', '#8ad6ff'],
    'ถูกปฏิเสธ': ['ไม่ผ่านการอนุมัติ — แก้ไขแล้วส่งใหม่', '#ff7a8a'],
    'รออนุมัติ': ['ส่ง QA / Safety แล้ว — รออนุมัติ', '#9fb3ff'],
    'รอรับงาน': ['อนุมัติแล้ว — กดรับงานเพื่อเริ่มซ่อม', '#ffd580'],
    'กำลังดำเนินการ': ['กำลังซ่อม — อัพเดทสถานะ / ปิดใบแจ้งซ่อมได้', '#6cb8ff'],
    'รออะไหล่': ['รออะไหล่ / ผู้รับเหมา', '#ff9e4b'],
    'รอตรวจรับงาน': ['ซ่อมเสร็จแล้ว — รอผู้แจ้ง / QA / Safety ตรวจรับ', '#b48cff'],
    'ซ่อมเสร็จ': ['ซ่อมเสร็จแล้ว', '#34e3a5'],
  };
  const rowStyle = { width: '100%', textAlign: 'left', cursor: 'pointer', border: 'none', color: 'inherit', display: 'flex', alignItems: 'center', gap: 12 };
  const badge = (bg, name) => (
    <div style={{ width: 40, height: 40, borderRadius: 12, background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 auto' }}>
      <Icon name={name} size={18} />
    </div>
  );
  const repairRow = (r) => {
    const h = HINT[r.status];
    return (
      <button key={r.id} type="button" className="glass-soft rounded-2xl p-3" style={rowStyle} onClick={() => setDetail({ kind: 'repair', id: r.id })}>
        {badge('rgba(108,140,255,0.22)', 'wrench')}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="font-bold">{r.id} · {r.machineId}</div>
          <div style={{ color: 'var(--ink-dim)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.machineName}{r.symptom ? ' — ' + r.symptom : ''}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>พื้นที่ {r.area || '-'}{r.eta ? ' · คาดเสร็จ ' + fmtDate(r.eta) + (dayDiff(r) === null ? '' : dayDiff(r) < 0 ? ' (เกิน ' + (-dayDiff(r)) + ' วัน)' : dayDiff(r) === 0 ? ' (วันนี้)' : dayDiff(r) <= 3 ? ' (อีก ' + dayDiff(r) + ' วัน)' : '') : ' · แจ้ง ' + fmtDate(r.date)}</div>
          {h && <div style={{ fontSize: '0.8rem', fontWeight: 600, color: h[1] }}>{h[0]}</div>}
        </div>
        <div className="flex flex-col gap-1 items-end">
          <StatusTag value={r.status} />
          {r.urgency === 'เร่งด่วน' && <StatusTag value="เร่งด่วน" colorMap={URGENCY_COLORS} />}
        </div>
        <div style={{ fontSize: '1.4rem', color: 'var(--ink-faint)' }}>›</div>
      </button>
    );
  };
  const pmRow = (p) => {
    const days = p.nextDate ? daysBetween(p.nextDate, t0) : null;
    return (
      <button key={p.id} type="button" className="glass-soft rounded-2xl p-3" style={rowStyle} onClick={() => setDetail({ kind: 'pm', id: p.id })}>
        {badge('rgba(52,227,165,0.2)', 'calendar')}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="font-bold">{p.machineId} · {p.item}</div>
          <div style={{ color: 'var(--ink-dim)' }}>{p.machineName}{p.frequency ? ' · ' + p.frequency : ''}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>
            ครบกำหนด {fmtDate(p.nextDate)}{p.st === 'เกินกำหนด' && days != null ? ' (เกิน ' + Math.abs(days) + ' วัน)' : ''}
          </div>
        </div>
        <StatusTag value={p.st} />
        <div style={{ fontSize: '1.4rem', color: 'var(--ink-faint)' }}>›</div>
      </button>
    );
  };
  const group = (title, list, render, empty) => (
    <Card title={title + ' (' + list.length + ')'}>
      {list.length === 0
        ? <div style={{ color: 'var(--ink-faint)' }}>{empty}</div>
        : <div className="flex flex-col gap-2">{list.map(render)}</div>}
    </Card>
  );
  const tile = (label, n, color, onClick, sub) => (
    <button type="button" className="glass-soft rounded-2xl p-3" onClick={onClick}
            style={{ textAlign: 'left', cursor: 'pointer', border: 'none', color: 'inherit', borderTop: '3px solid ' + color }}>
      <div style={{ fontSize: '1.9rem', fontWeight: 800, color: n ? color : 'var(--ink-faint)', lineHeight: 1.1 }}>{n}</div>
      <div className="font-semibold">{label}</div>
      {sub && <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>{sub}</div>}
    </button>
  );
  const tabBtn = (key, label, n, sub) => (
    <button key={key} type="button" className="glass-soft rounded-2xl p-4" style={{ width: '100%', textAlign: 'left', cursor: 'pointer', border: 'none', color: 'inherit', display: 'flex', alignItems: 'center', gap: 12 }} onClick={() => setTab(key)}>
      <div style={{ flex: 1 }}>
        <div className="font-bold" style={{ fontSize: '1.05rem' }}>{label}{n ? ' (' + n + ')' : ''}</div>
        {sub && <div style={{ fontSize: '0.8rem', color: 'var(--ink-faint)' }}>{sub}</div>}
      </div>
      <div style={{ fontSize: '1.6rem', color: 'var(--ink-faint)' }}>›</div>
    </button>
  );
  const TITLES = { all: 'งานที่ต้องทำตอนนี้', repair: 'ใบแจ้งซ่อมทั้งหมดของฉัน', pm: 'งาน PM', assess: 'ต้องประเมิน / แก้ไข', accept: 'อนุมัติแล้ว รอรับงาน', doing: 'อยู่ระหว่างดำเนินการ / รออะไหล่', 'w:site': 'รอผู้รับเหมาดูหน้างาน', 'w:quote': 'รอใบเสนอราคา', 'w:po': 'รอเปิด PO', 'w:goods': 'รอส่งของ', 'w:contractor': 'รอผู้รับเหมาเข้ามาดำเนินการ', due: 'ใบแจ้งซ่อมใกล้ถึงกำหนด / เกินกำหนด' };

  // ---------- หน้าทำงานเต็มของใบงานหนึ่งใบ ----------
  if (work) {
    return (
      <div className="flex flex-col gap-3">
        <div><button className="btn btn-ghost btn-sm" onClick={() => setWork(null)}>← กลับไปรายการงานของฉัน</button></div>
        {window.PageMyJobs
          ? <window.PageMyJobs db={db} setDb={setDb} nav={nav} currentUser={currentUser} requestLogin={requestLogin} onlyId={work} asName={me} />
          : <Empty title="ไม่พบหน้าทำงาน" />}
      </div>
    );
  }

  // ---------- รายละเอียด / บันทึก PM ----------
  const dReq = detail && detail.kind === 'repair' ? (db.repairRequests || []).find(x => x.id === detail.id) : null;
  const dPm = detail && detail.kind === 'pm' ? pmAll.find(x => x.id === detail.id) : null;
  const dPmHist = dPm ? (db.pmRecords || []).filter(x => x && x.pmId === dPm.id).slice(0, 6) : [];
  const WORKLABEL = {
    'รอประเมิน': 'ประเมินและส่ง QA / Safety', 'ถูกปฏิเสธ': 'แก้ไขและส่งใหม่', 'รอรับงาน': 'รับงาน / เริ่มซ่อม',
    'กำลังดำเนินการ': 'อัพเดทสถานะ / ปิดใบแจ้งซ่อม', 'รออะไหล่': 'อัพเดทสถานะ / ปิดใบแจ้งซ่อม',
  };
  const F = ({ label, children }) => (
    <div><div style={{ fontSize: '0.72rem', color: 'var(--ink-faint)', fontWeight: 600 }}>{label}</div><div className="font-semibold">{children || '-'}</div></div>
  );

  const savePm = async () => {
    const { p, doneDate, note } = pmForm;
    if (!doneDate) { toast('warning', 'กรุณาระบุวันที่ทำ PM'); return; }
    const ok = await confirmDialog('ยืนยันบันทึกผลการทำ PM?', p.machineId + ' · ' + p.item, 'ยืนยัน');
    if (!ok) return;
    const freq = (typeof PM_FREQ !== 'undefined' && PM_FREQ[p.frequency]) || 30;
    const nd = new Date(doneDate); nd.setDate(nd.getDate() + freq);
    const nextDate = nd.toISOString().slice(0, 10);
    const record = {
      id: 'PMR-' + Date.now().toString().slice(-6), pmId: p.id, machineId: p.machineId, machineName: p.machineName,
      item: p.item, frequency: p.frequency, doneDate, doneBy: me, note: note.trim(),
    };
    setDb(prev => ({
      ...prev,
      pmRecords: [record, ...(prev.pmRecords || [])],
      pmPlans: (prev.pmPlans || []).map(x => x.id === p.id ? { ...x, lastDate: doneDate, nextDate, status: 'ดำเนินการแล้ว' } : x),
    }));
    setPmForm(null);
    toast('success', 'บันทึกผล PM เรียบร้อย');
  };

  return (
    <div className="flex flex-col gap-4">
      {!tab && <Card title={isAdmin ? 'งานของฉัน (ดูแทนช่าง)' : 'งานของฉัน'}
            action={isAdmin ? (
              <select className="select" value={me} onChange={e => setViewAs(e.target.value)}>
                {techNames.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            ) : null}>
        {!me ? (
          <div style={{ color: 'var(--ink-dim)' }}>ยังไม่มีรายชื่อช่าง — ลงทะเบียนผู้ใช้บทบาท "ช่างซ่อมบำรุง" ก่อน</div>
        ) : (
          <div className="flex flex-col gap-3">
            <div style={{ color: 'var(--ink-dim)' }}>สวัสดี <b>{me}</b> — วันนี้มีงานที่ต้องทำ {nowRepairs.length + nowPm.length} รายการ</div>
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
              {tile('ต้องประเมิน / แก้ไข', assess.length, '#8ad6ff', () => setTab('assess'), 'ใบแจ้งซ่อมใหม่ที่มอบหมายให้')}
              {tile('รอรับงาน', accept.length, '#ffd580', () => setTab('accept'), 'อนุมัติแล้ว พร้อมซ่อม')}
              {tile('อยู่ระหว่างดำเนินการ', doing.length + parts.length, '#6cb8ff', () => setTab('doing'), 'รวมรออะไหล่ ' + parts.length)}
              {tile('PM ถึง/เกินกำหนด', pmOver.length + pmDue.length, '#34e3a5', () => setTab('pm'), 'เกินกำหนด ' + pmOver.length)}
              {tile('ใบแจ้งซ่อมใกล้ถึงกำหนด', dueSoon.length + dueOver.length, '#ff7a8a', () => setTab('due'), 'เกินกำหนด ' + dueOver.length + ' · ภายใน 3 วัน ' + dueSoon.length)}
            </div>
            <div style={{ fontWeight: 700, marginTop: 4 }}>ใบแจ้งซ่อมระหว่างดำเนินการ <span style={{ fontWeight: 400, fontSize: '0.8rem', color: 'var(--ink-faint)' }}>(แยกตามสถานะที่ช่างอัพเดท)</span></div>
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
              {WAIT.map(w => <React.Fragment key={w.key}>{tile(w.label, waitOf(w.key).length, w.color, () => setTab('w:' + w.key))}</React.Fragment>)}
            </div>
            <div className="flex flex-col gap-2">
              {tabBtn('all', 'งานของฉัน', nowRepairs.length + nowPm.length, 'งานที่ต้องทำตอนนี้ (ใบแจ้งซ่อม + PM)')}
              {tabBtn('repair', 'ใบแจ้งซ่อม', reqs.filter(r => r.status !== 'ซ่อมเสร็จ' && r.status !== 'ยกเลิก').length, 'ใบแจ้งซ่อมที่ได้รับมอบหมาย แยกตามสถานะ')}
              {tabBtn('pm', 'งาน PM', pmAll.length, 'แผน PM ที่รับผิดชอบ และบันทึกผลการทำ PM')}
            </div>
          </div>
        )}
      </Card>}

      {me && tab && (
        <div className="flex items-center gap-3 flex-wrap">
          <button className="btn btn-ghost btn-sm" onClick={() => setTab(null)}>← กลับหน้างานของฉัน</button>
          <div className="font-bold" style={{ fontSize: '1.1rem' }}>{TITLES[tab]}</div>
        </div>
      )}

      {me && tab === 'assess' && group('ต้องประเมิน / แก้ไข', assess, repairRow, 'ไม่มีงานรอประเมิน')}
      {me && tab && tab.indexOf('w:') === 0 && group(TITLES[tab], waitOf(tab.slice(2)), repairRow, 'ไม่มีงานในสถานะนี้')}
      {me && tab === 'due' && (
        <>
          {group('เกินวันที่คาดว่าจะเสร็จ', dueOver, repairRow, 'ไม่มีใบแจ้งซ่อมที่เกินกำหนด')}
          {group('ใกล้ถึงกำหนด (ภายใน 3 วัน)', dueSoon, repairRow, 'ไม่มีใบแจ้งซ่อมที่ใกล้ถึงกำหนด')}
        </>
      )}
      {me && tab === 'accept' && group('อนุมัติแล้ว รอรับงาน', accept, repairRow, 'ไม่มีงานรอรับ')}
      {me && tab === 'doing' && (
        <>
          {group('กำลังดำเนินการ', doing, repairRow, 'ไม่มีงานที่กำลังซ่อม')}
          {group('รออะไหล่', parts, repairRow, 'ไม่มีงานรออะไหล่')}
        </>
      )}

      {me && tab === 'all' && (
        <>
          <Card title={'งานที่ต้องทำตอนนี้ (' + (nowRepairs.length + nowPm.length) + ')'}>
            {nowRepairs.length + nowPm.length === 0
              ? <Empty icon="check" title="ไม่มีงานค้าง" sub="งานใหม่ที่ได้รับมอบหมายจะเด้งแจ้งเตือนและขึ้นที่นี่" />
              : <div className="flex flex-col gap-2">{nowRepairs.map(repairRow)}{nowPm.map(pmRow)}</div>}
          </Card>
          {waitAppr.length + parts.length + waitAccept.length > 0 && group('รอผู้อื่น (อนุมัติ / อะไหล่ / ตรวจรับงาน)', [...waitAppr, ...waitAccept, ...parts], repairRow, '')}
          {group('ซ่อมเสร็จล่าสุด', doneReqs.slice(0, 5), repairRow, 'ยังไม่มีงานที่เสร็จ')}
        </>
      )}

      {me && tab === 'repair' && (
        <>
          {group('ต้องประเมิน / แก้ไข', assess, repairRow, 'ไม่มีงานรอประเมิน')}
          {group('ส่ง QA / Safety แล้ว (รออนุมัติ)', waitAppr, repairRow, 'ไม่มีงานที่รออนุมัติ')}
          {group('อนุมัติแล้ว รอรับงาน', accept, repairRow, 'ไม่มีงานใหม่')}
          {group('กำลังดำเนินการ', doing, repairRow, 'ไม่มีงานที่กำลังซ่อม')}
          {group('รออะไหล่', parts, repairRow, 'ไม่มีงานรออะไหล่')}
          {group('รอตรวจรับงาน', waitAccept, repairRow, 'ไม่มีงานรอตรวจรับ')}
          {group('ซ่อมเสร็จล่าสุด', doneReqs, repairRow, 'ยังไม่มีงานที่เสร็จ')}
        </>
      )}

      {me && tab === 'pm' && (
        <>
          {group('เกินกำหนด', pmOver, pmRow, 'ไม่มี PM ที่เกินกำหนด')}
          {group('ถึงกำหนด (ภายใน 3 วัน)', pmDue, pmRow, 'ไม่มี PM ที่ถึงกำหนด')}
          {group('ยังไม่ถึงกำหนด', pmLater, pmRow, 'ไม่มีรายการ PM ที่ได้รับมอบหมาย')}
          <Card title={'บันทึกการทำ PM ล่าสุด (' + pmDone.length + ')'}>
            {pmDone.length === 0
              ? <div style={{ color: 'var(--ink-faint)' }}>ยังไม่มีบันทึก</div>
              : <div className="flex flex-col gap-2">{pmDone.map(x => (
                <div key={x.id} className="glass-soft rounded-xl p-3">
                  <div className="font-semibold">{x.machineId} · {x.item}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--ink-faint)' }}>ทำเมื่อ {fmtDate(x.doneDate)}{x.note ? ' — ' + x.note : ''}</div>
                </div>
              ))}</div>}
          </Card>
        </>
      )}

      {/* รายละเอียดใบแจ้งซ่อม */}
      <Modal open={!!dReq} onClose={() => setDetail(null)} title={dReq ? 'ใบแจ้งซ่อม ' + dReq.id + ' · ' + dReq.machineId : ''}
             footer={dReq ? (
               <>
                 <button className="btn btn-ghost" onClick={() => setDetail(null)}>ปิด</button>
                 {WORKLABEL[dReq.status] && (
                   <button className="btn btn-primary" onClick={() => { setWork(dReq.id); setDetail(null); }}>
                     <Icon name="check" size={14} /> {WORKLABEL[dReq.status]}
                   </button>
                 )}
               </>
             ) : null}>
        {dReq && (typeof RepairDetail === 'function' ? <RepairDetail r={dReq} db={db} setDb={setDb} currentUser={currentUser} /> : (
          <div className="flex flex-col gap-2">
            <F label="อาการเสีย">{dReq.symptom}</F>
            <F label="พื้นที่">{dReq.area}</F>
            <F label="ผู้แจ้ง">{dReq.reporter}</F>
          </div>
        ))}
      </Modal>

      {/* รายละเอียดงาน PM */}
      <Modal open={!!dPm} onClose={() => setDetail(null)} title={dPm ? 'งาน PM · ' + dPm.machineId : ''}
             footer={dPm ? (
               <>
                 <button className="btn btn-ghost" onClick={() => setDetail(null)}>ปิด</button>
                 <button className="btn btn-primary" onClick={() => { setPmForm({ p: dPm, doneDate: today(), note: '' }); setDetail(null); }}>
                   <Icon name="check" size={14} /> บันทึกผลการทำ PM
                 </button>
               </>
             ) : null}>
        {dPm && (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
              <F label="เครื่องจักร">{dPm.machineId + ' ' + (dPm.machineName || '')}</F>
              <F label="รายการ PM">{dPm.item}</F>
              <F label="ความถี่">{dPm.frequency}</F>
              <F label="ทำล่าสุด">{dPm.lastDate ? fmtDate(dPm.lastDate) : ''}</F>
              <F label="ครบกำหนดถัดไป">{dPm.nextDate ? fmtDate(dPm.nextDate) : ''}</F>
              <F label="สถานะ"><StatusTag value={dPm.st} /></F>
              <F label="ผู้รับผิดชอบ">{dPm.assignee}</F>
            </div>
            <div>
              <div style={{ fontSize: '0.72rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 6 }}>ประวัติการทำ PM รายการนี้</div>
              {dPmHist.length === 0
                ? <div style={{ color: 'var(--ink-faint)' }}>ยังไม่มีประวัติ</div>
                : dPmHist.map(x => (
                  <div key={x.id} className="glass-soft rounded-xl p-2" style={{ marginBottom: 6 }}>
                    <div className="font-semibold">{fmtDate(x.doneDate)} · {x.doneBy || '-'}</div>
                    {x.note && <div style={{ fontSize: '0.85rem', color: 'var(--ink-dim)' }}>{x.note}</div>}
                  </div>
                ))}
            </div>
          </div>
        )}
      </Modal>

      {/* บันทึกผลการทำ PM */}
      <Modal open={!!pmForm} onClose={() => setPmForm(null)} title={pmForm ? 'บันทึกผลการทำ PM · ' + pmForm.p.machineId : ''}
             footer={pmForm ? (
               <>
                 <button className="btn btn-ghost" onClick={() => setPmForm(null)}>ยกเลิก</button>
                 <button className="btn btn-primary" onClick={savePm}><Icon name="check" size={14} /> บันทึก</button>
               </>
             ) : null}>
        {pmForm && (
          <div className="flex flex-col gap-3">
            <div className="font-semibold">{pmForm.p.machineId} · {pmForm.p.item}</div>
            <div>
              <label style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>วันที่ทำ PM</label>
              <input type="date" className="input" style={{ maxWidth: 220, marginTop: 4 }} value={pmForm.doneDate}
                     onChange={e => setPmForm(f => ({ ...f, doneDate: e.target.value }))} />
            </div>
            <div style={{ fontSize: '0.85rem', color: 'var(--ink-dim)' }}>ผู้ดำเนินการ: <b>{me}</b></div>
            <textarea className="input" rows={4} placeholder="ผลการตรวจ / สิ่งที่ดำเนินการ / หมายเหตุ" value={pmForm.note}
                      onChange={e => setPmForm(f => ({ ...f, note: e.target.value }))} />
          </div>
        )}
      </Modal>
    </div>
  );
}

window.PageMyWork = PageMyWork;
