// ประวัติเครื่องจักร — page-machine-history.jsx
// 3-level navigation: Areas → Machines → Detail. Every level has a back button.
function PageMachineHistory({ db, setDb, nav }) {
  const [selectedArea, setSelectedArea] = React.useState(null);
  const [selectedMachineId, setSelectedMachineId] = React.useState(null);
  const [q, setQ] = React.useState('');

  // Deep link from "รายการเครื่องจักร" → "ดูประวัติ": jump straight to the detail.
  React.useEffect(() => {
    const focusId = localStorage.getItem('mifs.history.focus');
    if (!focusId) return;
    localStorage.removeItem('mifs.history.focus');
    const m = db.machines.find(x => x.id === focusId);
    if (m) {
      setSelectedArea(m.area);
      setSelectedMachineId(focusId);
    }
  }, []);

  const selectedMachine = db.machines.find(x => x.id === selectedMachineId);

  // Level 3 — Machine detail
  if (selectedMachineId && selectedMachine) {
    return (
      <MachineHistoryDetail
        machine={selectedMachine}
        db={db}
        onBack={() => setSelectedMachineId(null)}
      />
    );
  }

  // Level 2 — Machines in the selected area
  if (selectedArea) {
    return (
      <MachineAreaList
        area={selectedArea}
        db={db}
        q={q}
        setQ={setQ}
        onBack={() => { setSelectedArea(null); setQ(''); }}
        onPick={(id) => setSelectedMachineId(id)}
      />
    );
  }

  // Level 1 — Areas overview
  return <AreaOverview db={db} onPick={setSelectedArea} />;
}

function AreaOverview({ db, onPick }) {
  const groups = React.useMemo(() => {
    const m = {};
    for (const x of db.machines) {
      if (!x.area) continue;
      m[x.area] = (m[x.area] || 0) + 1;
    }
    return Object.entries(m)
      .map(([area, count]) => ({ area, count }))
      .sort((a, b) => b.count - a.count);
  }, [db.machines]);

  return (
    <Card padding={false}>
      <div className="p-4 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="h2 flex items-center gap-2 mb-1"><Icon name="history" size={20} /> ประวัติเครื่องจักร</div>
          <div className="text-xs" style={{ color: 'var(--ink-dim)' }}>เลือกพื้นที่เพื่อดูรายการเครื่องจักร</div>
        </div>
        <MHExportButtons db={db} machineIds={null} title="ประวัติการซ่อมเครื่องจักรทั้งหมด" name="ประวัติเครื่องจักร-ทั้งหมด" />
      </div>
      <div style={{ borderTop: '1px solid var(--line)', padding: '1rem' }}>
        {groups.length === 0 ? (
          <Empty icon="machine" title="ยังไม่มีข้อมูลเครื่องจักร" />
        ) : (
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }}>
            {groups.map(g => (
              <div key={g.area} onClick={() => onPick(g.area)}
                   className="cursor-pointer p-4 rounded-xl transition-all hover:scale-105"
                   style={{ background: 'rgba(56,224,255,0.12)', border: '1px solid rgba(56,224,255,0.3)' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--ink-dim)', marginBottom: '0.5rem' }}>พื้นที่</div>
                <div className="flex items-center gap-2">
                  <AreaBadge area={g.area} />
                </div>
                <div style={{ fontSize: '0.85rem', color: 'var(--ink-dim)', marginTop: '0.5rem' }}>{g.count} เครื่อง</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

function MachineAreaList({ area, db, q, setQ, onBack, onPick }) {
  const list = React.useMemo(() => {
    const k = q.trim().toLowerCase();
    const base = db.machines.filter(m => m.area === area);
    if (!k) return base;
    return base.filter(m =>
      (m.id || '').toLowerCase().includes(k) || (m.name || '').toLowerCase().includes(k));
  }, [db.machines, area, q]);

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', flexDirection: 'column', background: 'linear-gradient(180deg, #02040d 0%, #050a23 18%, #061640 38%, #053b75 65%, #0a73b8 100%)' }}>
      {/* Sticky Header */}
      <div className="sticky top-0 z-10" style={{ background: 'rgba(8, 16, 44, 0.95)', borderBottom: '1px solid var(--line)', backdropFilter: 'blur(10px)' }}>
        <div className="px-4 py-3 flex items-center gap-3">
          <button onClick={onBack}
                  className="btn btn-ghost btn-sm flex items-center gap-1.5 flex-shrink-0"
                  title="กลับไปเลือกพื้นที่">
            <Icon name="close" size={18} />
            <span>กลับ</span>
          </button>
          <div className="flex-1 min-w-0">
            <div className="h3 truncate flex items-center gap-2"><AreaBadge area={area} /> เครื่องจักรในพื้นที่</div>
            <div className="text-xs" style={{ color: 'var(--ink-dim)' }}>{list.length} เครื่อง</div>
          </div>
          <MHExportButtons db={db} machineIds={db.machines.filter(m => m.area === area).map(m => m.id)} title={'ประวัติการซ่อม พื้นที่ ' + area} name={'ประวัติเครื่องจักร-พื้นที่-' + area} />
        </div>
      </div>

      {/* Scrollable Content */}
      <div style={{ flex: 1, overflow: 'auto', padding: '1rem' }}>
        <div style={{ marginBottom: '1rem' }}>
          <SearchInput value={q} onChange={setQ} placeholder="ค้นหารหัส/ชื่อ..." />
        </div>
        <Card padding={false}>
          {list.length === 0 ? (
            <div className="p-5"><Empty icon="search" title="ไม่พบเครื่องจักร" /></div>
          ) : (
            <div>
              {list.map(x => (
                <div key={x.id} onClick={() => onPick(x.id)}
                     className="cursor-pointer p-3 px-4 transition-colors hover:bg-white/[0.05]"
                     style={{ borderBottom: '1px solid var(--line)' }}>
                  <div className="flex items-center gap-2">
                    <AreaBadge area={x.area} />
                    <div className="font-semibold">{x.id}</div>
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--ink-dim)', marginTop: 2 }}>{x.name}</div>
                </div>
              ))}
            </div>
          )}
        </Card>
        <div style={{ height: 20 }} />
      </div>
    </div>
  );
}

function MachineHistoryDetail({ machine, db, onBack }) {
  const [tab, setTab] = React.useState('info');

  const repairs = db.repairRequests.filter(r => r.machineId === machine.id);
  const histories = db.repairHistory.filter(h => h.machineId === machine.id);
  const pmRecs = db.pmRecords.filter(p => p.machineId === machine.id);
  const totalCost = histories.reduce((s, h) => s + (parseFloat(h.cost) || 0), 0);

  const tabs = [
    { key: 'info', label: 'เครื่องจักร', icon: 'machine' },
    { key: 'repairs', label: `ประวัติการซ่อม (${repairs.length})`, icon: 'wrench' },
    { key: 'pm', label: `ประวัติ PM (${pmRecs.length})`, icon: 'calendar' },
  ];

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', flexDirection: 'column', background: 'linear-gradient(180deg, #02040d 0%, #050a23 18%, #061640 38%, #053b75 65%, #0a73b8 100%)' }}>
      {/* Sticky Header */}
      <div className="sticky top-0 z-10" style={{ background: 'rgba(8, 16, 44, 0.95)', borderBottom: '1px solid var(--line)', backdropFilter: 'blur(10px)' }}>
        <div className="px-4 py-3 flex items-center gap-3">
          <button onClick={onBack}
                  className="btn btn-ghost btn-sm flex items-center gap-1.5 flex-shrink-0"
                  title="กลับไปรายการเครื่องจักร">
            <Icon name="close" size={18} />
            <span>กลับ</span>
          </button>
          <div className="flex-1 min-w-0">
            <div className="h3 truncate">{machine.id}</div>
            <div className="text-xs" style={{ color: 'var(--ink-dim)', truncate: true }}>{machine.name}</div>
          </div>
          <MHExportButtons db={db} machineIds={[machine.id]} title={'ประวัติการซ่อม ' + machine.id + ' ' + (machine.name || '')} name={'ประวัติเครื่องจักร-' + machine.id} />
        </div>
      </div>

      {/* Scrollable Content */}
      <div style={{ flex: 1, overflow: 'auto', padding: '1rem' }}>
        <div className="flex flex-col gap-4">
          <Card>
            <div className="flex items-start gap-3 flex-wrap">
              <div className="rounded-2xl flex items-center justify-center flex-shrink-0"
                   style={{ width: 50, height: 50, background: 'linear-gradient(135deg, rgba(56,224,255,0.25), rgba(108,140,255,0.25))', border: '1px solid rgba(56,224,255,0.35)' }}>
                <Icon name="machine" size={24} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <AreaBadge area={machine.area} />
                  <StatusTag value={machine.status || 'ใช้งานปกติ'} />
                </div>
              </div>
            </div>
          </Card>

          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
            <KPI label="แจ้งซ่อม" value={repairs.length} icon="wrench" color="#ff5a7a" />
            <KPI label="ประวัติซ่อม" value={histories.length} icon="history" color="#6c8cff" />
            <KPI label="PM" value={pmRecs.length} icon="calendar" color="#34e3a5" />
            <KPI label="ค่าใช้จ่าย" value={totalCost.toLocaleString() + ' ฿'} icon="money" color="#ffc04b" />
          </div>

          <Card>
            <div className="flex gap-2 overflow-x-auto pb-2 mb-4" style={{ borderBottom: '1px solid var(--line)', scrollBehavior: 'smooth' }}>
              {tabs.map(t => (
                <button key={t.key}
                        onClick={() => setTab(t.key)}
                        className="flex items-center gap-1 px-3 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap flex-shrink-0"
                        style={{
                          color: tab === t.key ? 'var(--accent)' : 'var(--ink-dim)',
                          borderBottom: tab === t.key ? '2px solid var(--accent)' : 'none',
                          marginBottom: -1,
                        }}>
                  <Icon name={t.icon} size={14} />
                  <span className="hidden sm:inline">{t.label}</span>
                  <span className="sm:hidden">{t.key === 'info' ? 'รายละเอียด' : t.key === 'repairs' ? 'ซ่อม' : 'PM'}</span>
                </button>
              ))}
            </div>

            {tab === 'info' && (
              <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
                <DetailField label="ยี่ห้อ/รุ่น" value={machine.brand || '-'} />
                <DetailField label="Serial" value={machine.serial || '-'} />
                <DetailField label="ตำแหน่ง" value={machine.location || '-'} />
                <DetailField label="ผู้ขาย" value={machine.vendor || '-'} />
                <DetailField label="วันติดตั้ง" value={machine.installDate ? fmtDate(machine.installDate) : (machine.year || '-')} />
                <DetailField label="สถานะ" value={machine.status || 'ใช้งานปกติ'} />
              </div>
            )}

            {tab === 'repairs' && <MHLedgerTable machine={machine} rows={MHLedgerRows(db, machine.id)} />}

            {tab === 'repairs' && (
              repairs.length === 0 ? <Empty icon="wrench" title="ยังไม่มีงานแจ้งซ่อม" /> : (
                <div className="flex flex-col gap-3">
                  {repairs.map(r => {
                    const h = histories.find(x => x.requestId === r.id) || {};
                    const F = (label, value, span) => (value === undefined || value === null || value === '') ? null : (
                      <div style={span ? { gridColumn: '1/-1' } : undefined}><DetailField label={label} value={String(value)} /></div>
                    );
                    return (
                      <div key={r.id} className="glass-soft rounded-2xl p-4 flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-3 flex-wrap">
                          <div>
                            <div className="font-bold num">{r.id}</div>
                            <div style={{ fontSize: '0.8rem', color: 'var(--ink-faint)' }}>แจ้งเมื่อ {fmtDate(r.date)} {r.time || ''} · ผู้แจ้ง {r.reporter || '-'}</div>
                          </div>
                          <div className="flex gap-2 flex-wrap">
                            <StatusTag value={r.urgency} colorMap={URGENCY_COLORS} />
                            <StatusTag value={r.status} />
                          </div>
                        </div>
                        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                          {F('อาการเสีย', r.symptom, true)}
                          {F('ผู้รับผิดชอบ', r.assignee)}
                          {F('สถานะงานช่าง', r.workStatus)}
                          {F('คาดว่าจะแล้วเสร็จ', r.eta ? fmtDate(r.eta) : '')}
                          {F('แนวทางการซ่อม', MHJoin(r.techMethods))}
                          {F('ผู้รับเหมา', r.contractor)}
                          {F('รายละเอียดจากช่าง', r.techDetail, true)}
                          {h.id && <div style={{ gridColumn: '1/-1', fontWeight: 700, color: 'var(--accent)', marginTop: 4 }}>รายละเอียดการแก้ไข</div>}
                          {F('วันที่เริ่มซ่อม', h.startDate ? fmtDate(h.startDate) + (h.startTime ? ' ' + h.startTime : '') : '')}
                          {F('วันที่ซ่อมเสร็จ', h.endDate ? fmtDate(h.endDate) + (h.endTime ? ' ' + h.endTime : '') : '')}
                          {F('รายละเอียดการซ่อม', h.detail, true)}
                          {F('สาเหตุของปัญหา', h.cause, true)}
                          {F('วิธีแก้ไข', h.solution, true)}
                          {F('การป้องกันการเกิดซ้ำ', h.prevention, true)}
                          {F('อะไหล่ที่ใช้', h.parts)}
                          {F('ค่าใช้จ่าย', h.cost ? Number(h.cost).toLocaleString() + ' บาท' : '')}
                          {F('ผู้ดำเนินการซ่อม', h.technician)}
                          {F('สถานะหลังซ่อม', h.afterStatus)}
                          {F('ผลการทดสอบหลังซ่อม', h.testResult, true)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {tab === 'pm' && (
              pmRecs.length === 0 ? <Empty icon="calendar" title="ยังไม่มีบันทึก PM" /> : (
                <div className="tbl-wrap" style={{ maxHeight: 'none' }}>
                  <table className="tbl">
                    <thead><tr>
                      <th>วันที่</th><th>รายการ</th><th>ความถี่</th><th>ผู้ดำเนินการ</th><th>หมายเหตุ</th>
                    </tr></thead>
                    <tbody>
                      {pmRecs.map(r => (
                        <tr key={r.id}>
                          <td className="num">{fmtDate(r.doneDate)}</td>
                          <td>{r.item}</td>
                          <td><span className="tag">{r.frequency}</span></td>
                          <td>{r.doneBy || '-'}</td>
                          <td style={{ color: 'var(--ink-dim)' }}>{r.note || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </Card>

          <div style={{ height: 20 }} />
        </div>
      </div>
    </div>
  );
}

// ===== ส่งออกประวัติ (Excel / PDF) =====
function MHJoin(a) { return Array.isArray(a) ? a.join(', ') : (a || ''); }
function MHColumns() {
  return [
    ['รหัสเครื่องจักร', (r) => r.machineId], ['ชื่อเครื่องจักร', (r) => r.machineName], ['พื้นที่', (r) => r.area],
    ['ใบงาน', (r) => r.id], ['วันที่แจ้ง', (r) => r.date], ['เวลาแจ้ง', (r) => r.time], ['ผู้แจ้ง', (r) => r.reporter],
    ['อาการเสีย', (r) => r.symptom], ['ความเร่งด่วน', (r) => r.urgency], ['สถานะ', (r) => r.status],
    ['ผู้รับผิดชอบ', (r) => r.assignee], ['สถานะงานช่าง', (r) => r.workStatus], ['แนวทางการซ่อม', (r) => MHJoin(r.techMethods)],
    ['ผู้รับเหมา', (r) => r.contractor], ['วันที่คาดว่าจะแล้วเสร็จ', (r) => r.eta], ['รายละเอียดจากช่าง', (r) => r.techDetail],
    ['วันที่เริ่มซ่อม', (r, h) => h.startDate], ['วันที่ซ่อมเสร็จ', (r, h) => h.endDate],
    ['เวลาเริ่มซ่อม', (r, h) => h.startTime], ['เวลาซ่อมเสร็จ', (r, h) => h.endTime],
    ['รายละเอียดการซ่อม', (r, h) => h.detail], ['สาเหตุของปัญหา', (r, h) => h.cause],
    ['การป้องกันการเกิดซ้ำ', (r, h) => h.prevention], ['วิธีแก้ไข', (r, h) => h.solution],
    ['อะไหล่ที่ใช้', (r, h) => h.parts], ['ค่าใช้จ่าย (บาท)', (r, h) => h.cost],
    ['ผู้ดำเนินการซ่อม', (r, h) => h.technician], ['ผลการทดสอบหลังซ่อม', (r, h) => h.testResult],
    ['สถานะหลังซ่อม', (r, h) => h.afterStatus],
  ];
}
function MHRows(db, machineIds) {
  const set = machineIds ? new Set(machineIds) : null;
  const hist = db.repairHistory || [];
  return (db.repairRequests || [])
    .filter(r => r && (!set || set.has(r.machineId)))
    .slice()
    .sort((a, b) => String(a.machineId).localeCompare(String(b.machineId)) || String(a.date || '').localeCompare(String(b.date || '')))
    .map(r => ({ r, h: hist.find(x => x.requestId === r.id) || {} }));
}
function MHExportExcel(db, machineIds, fileName) {
  if (!window.XLSX) { toast('error', 'ไลบรารี Excel ไม่พร้อม'); return; }
  const rows = MHRows(db, machineIds);
  const cols = MHColumns();
  const set = machineIds ? new Set(machineIds) : null;
  const pm = (db.pmRecords || []).filter(p => !set || set.has(p.machineId));
  if (!rows.length && !pm.length) { toast('warning', 'ไม่มีข้อมูลให้ส่งออก'); return; }
  const wb = window.XLSX.utils.book_new();
  const data = rows.map(({ r, h }) => { const o = {}; cols.forEach(([label, fn]) => { const x = fn(r, h); o[label] = x === undefined || x === null ? '' : x; }); return o; });
  const ws = window.XLSX.utils.json_to_sheet(data.length ? data : [{}]);
  ws['!cols'] = cols.map(([label]) => ({ wch: /อาการ|รายละเอียด|สาเหตุ|วิธี|ป้องกัน|ทดสอบ/.test(label) ? 40 : 16 }));
  window.XLSX.utils.book_append_sheet(wb, ws, 'ประวัติการซ่อม');
  const pmData = pm.map(p => ({ 'รหัสเครื่องจักร': p.machineId, 'วันที่': p.doneDate, 'รายการ': p.item, 'ความถี่': p.frequency, 'ผู้ดำเนินการ': p.doneBy || '', 'หมายเหตุ': p.note || '' }));
  if (pmData.length) window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(pmData), 'ประวัติ PM');
  window.XLSX.writeFile(wb, fileName + '.xlsx');
  toast('success', 'ดาวน์โหลด Excel แล้ว');
}
// ===== ฟอร์ม EN-Rec.105-6 : ประวัติเครื่องจักร (เรียงตามวันที่ เก่า → ใหม่) =====
function MHDate(d) {
  if (!d) return '';
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(d);
  return m[3] + '/' + m[2] + '/' + String((parseInt(m[1], 10) + 543) % 100).padStart(2, '0');
}
function MHLedgerRows(db, machineId) {
  const out = [];
  const reqs = db.repairRequests || [];
  (db.repairHistory || []).filter(h => h.machineId === machineId).forEach(h => {
    const r = reqs.find(x => x.id === h.requestId) || {};
    const sol = String(h.solution || '').replace(/\s*\n+\s*/g, ' ').trim();
    out.push({ date: h.endDate || h.startDate || r.date || '', kind: 'repair', who: h.technician || r.assignee || '', desc: r.symptom || '', parts: sol || h.parts || '', ok: !h.afterStatus || h.afterStatus === 'ใช้งานได้', note: r.id || '' });
  });
  (db.pmRecords || []).filter(p => p.machineId === machineId).forEach(p => {
    out.push({ date: p.doneDate || '', kind: 'pm', who: p.doneBy || '', desc: 'PM: ' + (p.item || ''), parts: '', ok: true, note: p.note || '' });
  });
  return out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
function MHLedgerTable({ machine, rows }) {
  const bd = '1px solid rgba(255,255,255,0.28)';
  const th = { border: bd, padding: '6px 8px', textAlign: 'center', fontWeight: 700, fontSize: '0.8rem' };
  const td = { border: bd, padding: '6px 8px', fontSize: '0.82rem', verticalAlign: 'top' };
  const tick = (on) => on ? '✓' : '';
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontWeight: 800, textAlign: 'center', fontSize: '1.05rem', marginBottom: 6 }}>ประวัติเครื่องจักร <span style={{ fontSize: '0.7rem', fontWeight: 400, opacity: .6 }}>EN-Rec.105-6</span></div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.85rem', marginBottom: 8 }}>
        <span>ชื่อเครื่องจักร <b>{machine.name || ''}</b></span><span>รหัส <b>{machine.id}</b></span><span>สถานที่ตั้ง <b>{machine.area || ''}{machine.location ? ' · ' + machine.location : ''}</b></span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 760 }}>
          <thead>
            <tr>
              <th style={th} rowSpan={2}>วันที่/เดือน/ปี</th>
              <th style={th} colSpan={2}>รายการซ่อมบำรุง</th>
              <th style={th} rowSpan={2}>ผู้ปฏิบัติงาน</th>
              <th style={th} rowSpan={2}>อาการ / สาเหตุที่ผิดปกติ</th>
              <th style={th} rowSpan={2}>อะไหล่ที่เปลี่ยนหรือแก้ไข</th>
              <th style={th} colSpan={2}>ผลการทำงาน</th>
              <th style={th} rowSpan={2}>หมายเหตุ</th>
            </tr>
            <tr>
              <th style={th}>ซ่อมบำรุง</th><th style={th}>บำรุงรักษา</th><th style={th}>ปกติ</th><th style={th}>ไม่ปกติ</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td style={{ ...td, textAlign: 'center', opacity: .7 }} colSpan={9}>ยังไม่มีประวัติ</td></tr>}
            {rows.map((x, i) => (
              <tr key={i}>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{MHDate(x.date)}</td>
                <td style={{ ...td, textAlign: 'center' }}>{tick(x.kind === 'repair')}</td>
                <td style={{ ...td, textAlign: 'center' }}>{tick(x.kind === 'pm')}</td>
                <td style={td}>{x.who}</td>
                <td style={td}>{x.desc}</td>
                <td style={td}>{x.parts || '-'}</td>
                <td style={{ ...td, textAlign: 'center' }}>{tick(x.ok)}</td>
                <td style={{ ...td, textAlign: 'center' }}>{tick(!x.ok)}</td>
                <td style={td}>{x.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
// แบ่งหน้าตามความสูงจริงของแต่ละแถว (ข้อความยาวขึ้นหลายบรรทัด ไม่ตัดทิ้ง)
function MHEstLines(x) {
  const L = (t, n) => Math.max(1, Math.ceil(String(t || '').length / n));
  return Math.max(L(x.desc, 46), L(x.parts, 26), L(x.who, 15), L(x.note, 16), 1);
}
function MHPaginate(rows) {
  const BUDGET = 560, LINE = 15, PAD = 10, MINH = 27;
  const pages = [];
  let cur = [], used = 0;
  rows.forEach(x => {
    const h = Math.max(MINH, MHEstLines(x) * LINE + PAD);
    if (cur.length && used + h > BUDGET) { pages.push({ rows: cur, used }); cur = []; used = 0; }
    cur.push(x); used += h;
  });
  if (cur.length || !pages.length) pages.push({ rows: cur, used });
  return pages.map(p => ({ rows: p.rows, blank: Math.max(0, Math.floor((BUDGET - p.used) / MINH)) }));
}
// ลายเซ็นผู้ปฏิบัติงาน (ถ้ามี) แสดงต่อท้ายชื่อในบรรทัดเดียวกัน เพื่อไม่ให้แถวสูงขึ้นจนล้นหน้า
function MHSigImg(who) {
  try {
    const a = window.Sigs ? window.Sigs.imgsFor(who) : [];
    return a.length ? ' <img src="' + a[0] + '" style="height:15px;max-width:60px;object-fit:contain;vertical-align:middle"/>' : '';
  } catch (e) { return ''; }
}
function MHLedgerPageHtml(pg) {
  const esc = (t) => String(t === undefined || t === null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const m = pg.m, bd = '1px solid #222';
  const W = [78, 62, 62, 110, 310, 190, 50, 50, 135];
  const cell = (inner, extra) => '<td style="border:' + bd + ';padding:3px 5px;min-height:27px;font-size:11px;line-height:15px;word-break:break-word;overflow-wrap:anywhere;vertical-align:top;' + (extra || '') + '">' + inner + '</td>';
  const head = (t, extra) => '<th ' + (extra || '') + ' style="border:' + bd + ';padding:3px 4px;font-size:12px;font-weight:700;text-align:center">' + t + '</th>';
  const ck = 'text-align:center;font-weight:700;vertical-align:middle;';
  let body = '';
  pg.rows.forEach(x => {
    body += '<tr>' +
      cell(esc(MHDate(x.date))) +
      cell(x.kind === 'repair' ? '✓' : '', ck) +
      cell(x.kind === 'pm' ? '✓' : '', ck) +
      cell(esc(x.who) + MHSigImg(x.who)) +
      cell(esc(x.desc)) +
      cell(esc(x.parts)) +
      cell(x.ok ? '✓' : '', ck) +
      cell(!x.ok ? '✓' : '', ck) +
      cell(esc(x.note)) +
      '</tr>';
  });
  for (let i = 0; i < pg.blank; i++) body += '<tr>' + W.map(() => cell('&nbsp;', 'height:21px;')).join('') + '</tr>';
  return '<div style="width:1123px;height:794px;box-sizing:border-box;padding:26px 38px;background:#fff;color:#111;font-family:Sarabun,\'Noto Sans Thai\',sans-serif;overflow:hidden">' +
    '<div style="display:flex;justify-content:space-between;font-size:11px;line-height:1.3"><div><b>บริษัท อินดัสเทรียล ฟู้ด ซัพพลาย จำกัด</b><br/>INDUSTRIAL FOODS SUPPLY CO.,LTD</div><div>EN-Rec.105-6</div></div>' +
    '<div style="text-align:center;font-size:20px;font-weight:800;text-decoration:underline;margin:2px 0 8px">ประวัติเครื่องจักร</div>' +
    '<div style="font-size:13px;margin-bottom:3px">ชื่อเครื่องจักร <b>' + esc(m.name || '') + '</b> &nbsp;&nbsp;&nbsp; รหัส <b>' + esc(m.id) + '</b></div>' +
    '<div style="font-size:13px;margin-bottom:8px">สถานที่ตั้ง <b>' + esc((m.area || '') + (m.location ? ' · ' + m.location : '')) + '</b>' + (pg.n > 1 ? ' &nbsp;&nbsp; (หน้า ' + pg.p + '/' + pg.n + ')' : '') + '</div>' +
    '<table style="width:100%;border-collapse:collapse;table-layout:fixed"><colgroup>' + W.map(w => '<col style="width:' + w + 'px">').join('') + '</colgroup>' +
    '<thead><tr>' + head('วันที่/เดือน/ปี', 'rowspan="2"') + head('รายการซ่อมบำรุง', 'colspan="2"') + head('ผู้ปฏิบัติงาน', 'rowspan="2"') + head('อาการ / สาเหตุที่ผิดปกติ', 'rowspan="2"') + head('อะไหล่ที่เปลี่ยนหรือแก้ไข', 'rowspan="2"') + head('ผลการทำงาน', 'colspan="2"') + head('หมายเหตุ', 'rowspan="2"') + '</tr>' +
    '<tr>' + head('ซ่อมบำรุง') + head('บำรุงรักษา') + head('ปกติ') + head('ไม่ปกติ') + '</tr></thead>' +
    '<tbody>' + body + '</tbody></table></div>';
}
async function MHExportPDF(db, machineIds, title, fileName) {
  if (window.Sigs) { try { await window.Sigs.load(); } catch (e) {} }
  if (!window.html2canvas || !window.jspdf) { toast('error', 'ไลบรารี PDF ไม่พร้อม'); return; }
  const set = machineIds ? new Set(machineIds) : null;
  const machines = (db.machines || []).filter(m => !set || set.has(m.id)).map(m => ({ m, rows: MHLedgerRows(db, m.id) })).filter(x => x.rows.length);
  if (!machines.length) { toast('warning', 'ไม่มีข้อมูลประวัติให้ส่งออก'); return; }
  const pages = [];
  machines.forEach(({ m, rows }) => {
    const ps = MHPaginate(rows);
    ps.forEach((p, i) => pages.push({ m, rows: p.rows, blank: p.blank, p: i + 1, n: ps.length }));
  });
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;left:-20000px;top:0;';
  document.body.appendChild(wrap);
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
    for (let i = 0; i < pages.length; i++) {
      wrap.innerHTML = MHLedgerPageHtml(pages[i]);
      const canvas = await window.html2canvas(wrap.firstChild, { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false });
      if (i > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 297, 210);
    }
    pdf.save(fileName + '.pdf');
    toast('success', 'ดาวน์โหลด PDF แล้ว');
  } catch (e) {
    toast('error', 'สร้าง PDF ไม่สำเร็จ: ' + (e && e.message || e));
  } finally {
    wrap.remove();
  }
}
function MHExportButtons({ db, machineIds, title, name }) {
  const [busy, setBusy] = React.useState(false);
  return (
    <div className="flex gap-2 flex-shrink-0">
      <button className="btn btn-good btn-sm" onClick={() => MHExportExcel(db, machineIds, name)}>
        <Icon name="xls" size={14} /> Excel
      </button>
      <button className="btn btn-danger btn-sm" disabled={busy} onClick={async () => { setBusy(true); try { await MHExportPDF(db, machineIds, title, name); } finally { setBusy(false); } }}>
        <Icon name="pdf" size={14} /> {busy ? 'กำลังสร้าง…' : 'PDF'}
      </button>
    </div>
  );
}

window.PageMachineHistory = PageMachineHistory;
