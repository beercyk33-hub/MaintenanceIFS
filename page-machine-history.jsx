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
    .sort((a, b) => String(a.machineId).localeCompare(String(b.machineId)) || String(b.date || '').localeCompare(String(a.date || '')))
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
async function MHExportPDF(db, machineIds, title, fileName) {
  if (!window.html2canvas || !window.jspdf) { toast('error', 'ไลบรารี PDF ไม่พร้อม'); return; }
  const rows = MHRows(db, machineIds);
  if (!rows.length) { toast('warning', 'ไม่มีข้อมูลการซ่อมให้ส่งออก'); return; }
  const cols = MHColumns();
  const esc = (t) => String(t === undefined || t === null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/\n/g, '<br/>');
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;background:#fff;color:#111;font-family:Sarabun,"Noto Sans Thai",sans-serif;font-size:13px;line-height:1.45;';
  let html = '<div style="padding:24px 28px 8px"><div style="font-size:20px;font-weight:700">' + esc(title) + '</div><div style="color:#555">พิมพ์เมื่อ ' + esc(new Date().toLocaleString('th-TH')) + ' · ทั้งหมด ' + rows.length + ' ใบงาน</div></div>';
  let lastMachine = null;
  rows.forEach(({ r, h }) => {
    let block = '<div style="padding:6px 28px">';
    if (r.machineId !== lastMachine) {
      block += '<div style="margin-top:8px;padding:6px 10px;background:#e8f0fe;border-left:4px solid #2a5bd7;font-weight:700">' + esc(r.machineId) + ' · ' + esc(r.machineName) + ' (' + esc(r.area) + ')</div>';
      lastMachine = r.machineId;
    }
    block += '<table style="width:100%;border-collapse:collapse;margin-top:6px"><tr><td colspan="2" style="background:#f3f4f6;padding:4px 8px;font-weight:700;border:1px solid #d1d5db">ใบงาน ' + esc(r.id) + ' · ' + esc(r.date || '') + ' · ' + esc(r.status || '') + '</td></tr>';
    cols.forEach(([label, fn]) => {
      if (label === 'รหัสเครื่องจักร' || label === 'ชื่อเครื่องจักร' || label === 'พื้นที่' || label === 'ใบงาน') return;
      const val = fn(r, h);
      if (val === undefined || val === null || val === '') return;
      block += '<tr><td style="width:170px;padding:3px 8px;border:1px solid #e5e7eb;color:#444;vertical-align:top">' + esc(label) + '</td><td style="padding:3px 8px;border:1px solid #e5e7eb;vertical-align:top">' + esc(val) + '</td></tr>';
    });
    block += '</table></div>';
    html += block;
  });
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const pageW = 210, pageH = 297, margin = 8, w = pageW - margin * 2;
    let y = margin;
    for (const el of Array.from(wrap.children)) {
      const canvas = await window.html2canvas(el, { scale: 2, backgroundColor: '#ffffff', useCORS: true });
      let h = canvas.height * w / canvas.width;
      let ww = w;
      const maxH = pageH - margin * 2;
      if (h > maxH) { ww = w * maxH / h; h = maxH; }
      if (y + h > pageH - margin && y > margin) { pdf.addPage(); y = margin; }
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', margin, y, ww, h);
      y += h;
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
