// ติดตามสถานะงานซ่อม — page-repair-tracking.jsx
// Two-level layout: a grid of status cards as the entry view; click one to drill
// into the list of requests with that status. All actions (approve, edit, close,
// detail, form-sheet) live on the drill-down page.

function PageRepairTracking({ db, setDb, nav, currentUser, requestLogin }) {
  // ช่างซ่อมบำรุง: ดูได้อย่างเดียว (ทำงานจากเมนู "งานของฉัน")
  const ro = !!currentUser && currentUser.role === 'Maintenance';
  const ro2 = ro || (!!currentUser && currentUser.role === 'Reporter'); // ผู้แจ้งซ่อม: ดูได้อย่างเดียว (แจ้งใหม่ได้)
  const [selectedStatus, setSelectedStatus] = React.useState(null);
  const [q, setQ] = React.useState('');
  const [detail, setDetail] = React.useState(null);
  const [formSheet, setFormSheet] = React.useState(null);
  const [approving, setApproving] = React.useState(null);

  // Opened from a notification (bell or phone push): show that request's detail right away.
  const openPending = React.useCallback(() => {
    let id = null; try { id = localStorage.getItem('mifs.track.open'); } catch (e) {}
    if (!id) return;
    const r = (db.repairRequests || []).find(x => String(x.id) === String(id));
    if (r) { try { localStorage.removeItem('mifs.track.open'); } catch (e) {} setDetail(r); }
  }, [db]);
  React.useEffect(() => { openPending(); }, [openPending]);
  React.useEffect(() => { window.addEventListener('mifs:show-req', openPending); return () => window.removeEventListener('mifs:show-req', openPending); }, [openPending]);

  // Status definitions with colour theme + icon.
  const STATUSES = [
    { key: 'รอประเมิน',       icon: 'user',     accent: '#8ad6ff', tint: 'rgba(138,214,255,0.14)', border: 'rgba(138,214,255,0.34)', desc: 'มอบหมายช่างแล้ว รอช่างตรวจเช็คและประเมินแนวทางซ่อม' },
    { key: 'รออนุมัติ',       icon: 'bell',     accent: '#6c8cff', tint: 'rgba(108,140,255,0.14)', border: 'rgba(108,140,255,0.34)', desc: 'ช่างประเมินแล้ว รอ QA/Safety ประเมินความเสี่ยง', hidden: true },
    { key: 'รอ QA ประเมิน',     icon: 'bell',     accent: '#6c8cff', tint: 'rgba(108,140,255,0.14)', border: 'rgba(108,140,255,0.34)', desc: 'ช่างประเมินแล้ว รอ QA ประเมินความเสี่ยง (ใบที่ QA ยังไม่ประเมิน)', virtual: true, role: 'qaRisk' },
    { key: 'รอ Safety ประเมิน', icon: 'bell',     accent: '#c28bff', tint: 'rgba(194,139,255,0.14)', border: 'rgba(194,139,255,0.34)', desc: 'ช่างประเมินแล้ว รอ Safety ประเมินความเสี่ยง (ใบที่ Safety ยังไม่ประเมิน)', virtual: true, role: 'safety' },
    { key: 'รออนุมัติซ่อม',   icon: 'check',    accent: '#1f9d6b', tint: 'rgba(31,157,107,0.14)',  border: 'rgba(31,157,107,0.36)',  desc: 'QA/Safety ประเมินความเสี่ยงครบแล้ว รออนุมัติซ่อม', virtual: true },
    { key: 'ถูกปฏิเสธ',       icon: 'close',    accent: '#ff5a7a', tint: 'rgba(255,90,122,0.14)',  border: 'rgba(255,90,122,0.34)',  desc: 'ปฏิเสธจากผู้อนุมัติคนใดคนหนึ่ง' },
    { key: 'รอรับงาน',        icon: 'bell',     accent: '#ffc04b', tint: 'rgba(255,192,75,0.14)',  border: 'rgba(255,192,75,0.34)',  desc: 'QA/Safety อนุมัติแล้ว รอช่างเข้าซ่อม' },
    { key: 'กำลังดำเนินการ',  icon: 'bolt',     accent: '#6cb8ff', tint: 'rgba(108,184,255,0.14)', border: 'rgba(108,184,255,0.34)', desc: 'ช่างกำลังซ่อมอยู่' },
    { key: 'รออะไหล่',        icon: 'calendar', accent: '#ff9e4b', tint: 'rgba(255,158,75,0.14)',  border: 'rgba(255,158,75,0.34)',  desc: 'รออะไหล่/รอผู้รับจ้างภายนอก' },
    { key: 'รอตรวจรับงาน',   icon: 'check',    accent: '#b48cff', tint: 'rgba(180,140,255,0.14)', border: 'rgba(180,140,255,0.34)', desc: 'ช่างซ่อมเสร็จแล้ว รอเจ้าของพื้นที่ / QA / Safety / ผจก.ซ่อมบำรุง ตรวจรับ แล้วจึงถึง COO' },
    { key: 'ซ่อมเสร็จ',       icon: 'check',    accent: '#34e3a5', tint: 'rgba(52,227,165,0.14)',  border: 'rgba(52,227,165,0.34)',  desc: 'งานปิดสมบูรณ์ มีบันทึกการซ่อม' },
    { key: 'ยกเลิก',          icon: 'close',    accent: '#9ab0d6', tint: 'rgba(154,176,214,0.10)', border: 'rgba(154,176,214,0.30)', desc: 'ยกเลิกใบงาน ไม่ดำเนินการต่อ' },
  ];
  const STATUS_KEYS = STATUSES.filter(s => !s.virtual).map(s => s.key);
  // ไม่มีสถานะ "รอมอบหมาย" แล้ว — ใบเก่าที่ค้างสถานะนี้นับเป็น "รอช่างประเมินหน้างาน"
  const normSt = (st) => (st === 'รอมอบหมาย' ? 'รอประเมิน' : st);
  // กลุ่มสถานะที่แสดงในการ์ด: ใบที่อยู่ขั้น "รออนุมัติ" และ QA + Safety ประเมินความเสี่ยงครบแล้ว → การ์ด "รออนุมัติซ่อม"
  const stOf = (r) => {
    const k = STATUS_KEYS.includes(normSt(r.status)) ? normSt(r.status) : 'รอรับงาน';
    if (k === 'รออนุมัติ' && window.nextApprovalRole) { const n = window.nextApprovalRole(r); if (n && n.key === 'qaApprove') return 'รออนุมัติซ่อม'; }
    return k;
  };
  // ใบที่อยู่ขั้นประเมินความเสี่ยงและ QA / Safety ยังไม่ประเมิน (ใบเดียวอาจรอทั้งสองฝ่าย จึงนับในทั้ง 2 การ์ด)
  const riskPending = (r, role) => {
    if (stOf(r) !== 'รออนุมัติ' || (window.isLegacy && window.isLegacy(r))) return false;
    const a = (r.approvals && !r.approvals.legacy) ? r.approvals : {};
    return ((a[role] && a[role].status) || 'pending') === 'pending';
  };
  const inBucket = (r, key) => (key === 'รอ QA ประเมิน' ? riskPending(r, 'qaRisk') : key === 'รอ Safety ประเมิน' ? riskPending(r, 'safety') : stOf(r) === key);
  // ตรวจรับงานแล้ว (ในส่วนของฉัน) → งานหายจากรายการรอตรวจรับงานของคนนั้น
  const doneByMe = (r) => false && !!currentUser && currentUser.role !== 'COO' &&   /* แสดงใบรอตรวจรับทุกใบ (ไม่ซ่อนใบที่ตรวจรับในส่วนของตัวเองแล้ว) */ r.status === 'รอตรวจรับงาน' && (window.isAcceptUser ? window.isAcceptUser(currentUser) : ['QA', 'Safety', 'Reporter'].includes(currentUser.role)) && !!window.acceptSlots && window.acceptSlots(currentUser, r).length === 0;

  // Counts per status (incl. legacy records with unknown status falling back to "รอรับงาน")
  const counts = React.useMemo(() => {
    const c = Object.fromEntries(STATUSES.map(s => [s.key, 0]));
    for (const r of db.repairRequests) {
      if (doneByMe(r)) continue;
      c[stOf(r)]++;
      if (riskPending(r, 'qaRisk')) c['รอ QA ประเมิน']++;
      if (riskPending(r, 'safety')) c['รอ Safety ประเมิน']++;
    }
    return c;
  }, [db.repairRequests, currentUser]);

  // === Approval submit handler (shared by detail/list views) ===
  const onApprovalSubmit = (roleKey, slot) => {
    if (!approving) return;
    const next = window.applyApproval(approving, roleKey, slot);
    setDb(prev => ({
      ...prev,
      repairRequests: prev.repairRequests.map(r => r.id === next.id ? next : r),
    }));
    toast('success', slot.status === 'approved' ? 'อนุมัติเรียบร้อย' : 'บันทึกการปฏิเสธแล้ว');
    setApproving(slot.status === 'rejected' || window.isFullyApproved(next) ? null : next);
  };

  const updateStatus = async (r) => {
    const newStatus = await window.Swal.fire({
      title: 'เปลี่ยนสถานะงาน',
      input: 'select',
      inputOptions: Object.fromEntries(STATUS_KEYS.map(s => [s, s])),
      inputValue: r.status,
      showCancelButton: true,
      confirmButtonText: 'อัปเดต', cancelButtonText: 'ยกเลิก',
    });
    if (!newStatus.isConfirmed) return;
    setDb(prev => ({
      ...prev,
      repairRequests: prev.repairRequests.map(x => x.id === r.id ? { ...x, status: newStatus.value } : x),
    }));
    toast('success', 'อัปเดตสถานะแล้ว');
  };

  // ตรวจรับงานหลังช่างซ่อมเสร็จ (ผู้แจ้งซ่อม / QA / Safety)
  const liveOf = (d) => (d && (db.repairRequests || []).find(x => x.id === d.id)) || d;
  const doAccept = async (r) => {
    if (!currentUser) { requestLogin && requestLogin('กรุณาเข้าสู่ระบบเพื่อตรวจรับงาน'); return; }
    const slots = window.acceptSlots(currentUser, r);
    if (!slots.length) { toast('warning', 'คุณไม่มีสิทธิ์ตรวจรับงานนี้ หรือตรวจรับไปแล้ว'); return; }
    const esc = (t) => String(t == null ? '' : t).replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
    const hasRep = slots.some(x => x.key === 'reporter');
    const pick = () => {
      const slot = (document.getElementById('acc-slot') || {}).value || slots[0].key;
      const g = (id) => !!(document.getElementById(id) || {}).checked;
      return { slot, note: ((document.getElementById('acc-note') || {}).value || '').trim(),
        checks: slot === 'reporter' ? { clean: g('acc-c1'), noTools: g('acc-c2'), normal: g('acc-c3'), other: ((document.getElementById('acc-c4') || {}).value || '').trim() } : null };
    };
    const checkHtml = hasRep ? '<div style="margin-top:10px;padding:8px 10px;border:1px solid rgba(255,255,255,.2);border-radius:8px;font-size:0.88rem"><b>การตรวจรับงาน (ผู้แจ้ง / เจ้าของพื้นที่)</b>' +
      '<label style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" id="acc-c1" style="width:18px;height:18px"> พื้นที่สะอาด</label>' +
      '<label style="display:flex;gap:8px;align-items:center;margin-top:4px"><input type="checkbox" id="acc-c2" style="width:18px;height:18px"> ไม่มีเครื่องมือตกค้าง</label>' +
      '<label style="display:flex;gap:8px;align-items:center;margin-top:4px"><input type="checkbox" id="acc-c3" style="width:18px;height:18px"> เครื่องจักร/อุปกรณ์ใช้งานได้ปกติ</label>' +
      '<div style="margin-top:6px">อื่นๆ <input id="acc-c4" class="swal2-input" style="margin:4px 0 0;width:100%;height:2.2em;font-size:0.9rem" placeholder="ระบุ (ถ้ามี)"></div></div>' : '';
    const arr = (x) => Array.isArray(x) ? x.join(', ') : x;
    const dt = (x) => { if (!x) return ''; const d = new Date(x); return isNaN(d) ? String(x) : d.toLocaleString('th-TH'); };
    const rows = [
      ['เครื่องจักร', [r.machineId, r.machineName].filter(Boolean).join(' ')],
      ['พื้นที่', r.area], ['ผู้แจ้ง', r.reporter], ['วันที่แจ้ง', dt(r.createdAt || r.date || r.reportedAt)],
      ['อาการ', r.symptom], ['ความเร่งด่วน', r.urgency], ['ช่างผู้รับผิดชอบ', r.assignee],
      ['สาเหตุ', r.cause || r.rootCause], ['แนวทางซ่อม', arr(r.techMethods) || r.repairPlan],
      ['ช่างภายนอก', r.contractor], ['รายละเอียดการซ่อม', r.repairNote || r.closeNote || r.workDone || r.note],
      ['ปิดงานเมื่อ', dt(r.repairedAt)],
    ].filter(x => x[1]);
    const detailHtml = '<table style="width:100%;font-size:0.85rem;text-align:left;border-collapse:collapse;margin-bottom:8px">' + rows.map(x => '<tr><td style="padding:3px 8px 3px 0;opacity:.65;white-space:nowrap;vertical-align:top">' + x[0] + '</td><td style="padding:3px 0">' + esc(x[1]) + '</td></tr>').join('') + '</table>';
    const res = await window.Swal.fire({
      title: 'ตรวจรับงาน ' + r.id, width: 640,
      html: '<div style="text-align:left;font-size:0.9rem"><b>' + esc(r.machineId + ' ' + (r.machineName || '')) + ' — ช่างซ่อมเสร็จแล้ว กรุณาตรวจรับงาน</b>' +
        (slots.length > 1 ? '<div style="margin-top:8px">ตรวจรับในนาม</div><select id="acc-slot" class="swal2-select" style="margin:4px 0;width:100%">' + slots.map(x => '<option value="' + x.key + '">' + x.label + '</option>').join('') + '</select>' : '') +
        '</div>' + checkHtml + '<textarea id="acc-note" class="swal2-textarea" placeholder="หมายเหตุ (ถ้าไม่ผ่านต้องระบุเหตุผล)"></textarea>',
      showDenyButton: true, showCancelButton: true,
      confirmButtonText: 'ผ่าน — ตรวจรับงาน', denyButtonText: 'ไม่ผ่าน — ส่งกลับให้ช่าง', cancelButtonText: 'ปิด',
      preConfirm: () => { const p = pick(); if (p.checks && !(p.checks.clean && p.checks.noTools && p.checks.normal)) { window.Swal.showValidationMessage('กรุณาติ๊กตรวจรับให้ครบ: พื้นที่สะอาด / ไม่มีเครื่องมือตกค้าง / ใช้งานได้ปกติ (ถ้าไม่ผ่านให้กด ไม่ผ่าน)'); return false; } return p; },
      preDeny: () => { const p = pick(); if (!p.note) { window.Swal.showValidationMessage('กรุณาระบุเหตุผลที่ไม่ผ่าน'); return false; } return p; },
    });
    if (!res.isConfirmed && !res.isDenied) return;
    const ok = !!res.isConfirmed;
    const val = res.value;
    setDb(prev => ({
      ...prev,
      repairRequests: prev.repairRequests.map(x => x.id === r.id ? window.applyAcceptance(x, val.slot, ok, val.note, currentUser, ok ? val.checks : null) : x),
    }));
    setDetail(null);
    toast(ok ? 'success' : 'warning', ok ? 'ตรวจรับงาน ' + r.id + ' แล้ว' : 'ส่ง ' + r.id + ' กลับให้ช่างแก้ไข');
  };

  const closeWork = async (r) => {
    if (!await confirmDialog('ปิดงานซ่อม?', r.id + ' ' + r.machineId + ' - จะถูกตั้งสถานะเป็น "รอตรวจรับงาน" (เจ้าของพื้นที่ / QA / Safety / ผจก.ซ่อมบำรุง ตรวจรับ แล้วจึงถึง COO)', 'ปิดงาน')) return;
    setDb(prev => ({
      ...prev,
      repairRequests: prev.repairRequests.map(x => x.id === r.id ? window.startAcceptance(x) : x),
    }));
    toast('success', 'ปิดงานเรียบร้อย');
  };

  // ชื่อการ์ดที่แสดง + ข้อมูล "กำลังรออะไร" สำหรับงานที่อยู่ระหว่างดำเนินการ
  // รอใครตรวจรับงาน กี่ใบ (แสดงในการ์ด "รอตรวจรับงาน")
  const accWait = (() => {
    const L = (db.repairRequests || []).filter(r => r && r.status === 'รอตรวจรับงาน');
    return (window.ACCEPT_ROLES || []).map(x => ({
      label: x.short,
      n: L.filter(r => { const a = (r.acceptance || {})[x.key]; if (a && a.status === 'accepted') return false; return x.key === 'coo' ? !!(window.cooCloseReady && window.cooCloseReady(r)) : true; }).length,
    })).filter(x => x.n > 0);
  })();
  window.__trkLabel = (k) => (k === 'กำลังดำเนินการ' ? 'อยู่ระหว่างดำเนินการ' : window.statusLabel(k));
  const waitInfo = (r) => {
    if (r.status === 'รอตรวจรับงาน') {
      const a = r.acceptance || {};
      const pend = (window.ACCEPT_ROLES || []).filter(x => !(a[x.key] && a[x.key].status === 'accepted'));
      const ready = window.cooCloseReady && window.cooCloseReady(r);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, whiteSpace: 'nowrap', minWidth: 190 }}>
          {pend.length === 0 && <span style={{ color: '#34e3a5', fontWeight: 700, fontSize: '0.8rem' }}>ตรวจรับครบแล้ว</span>}
          {pend.map(x => (<span key={x.key} style={{ color: x.key === 'coo' && !ready ? 'var(--ink-faint)' : '#b48cff', fontWeight: 700, fontSize: '0.8rem' }}>● รอ {x.short} ตรวจรับ{x.key === 'coo' && !ready ? ' (หลังขั้นอื่นครบ)' : ''}</span>))}
          {(window.ACCEPT_ROLES || []).filter(x => a[x.key] && a[x.key].status === 'accepted').map(x => (<span key={x.key} style={{ fontSize: '0.72rem', color: 'var(--ink-faint)' }}>✓ {x.short}: {a[x.key].name || ''}</span>))}
        </div>
      );
    }
    const items = [];
    const meths = Array.isArray(r.techMethods) ? r.techMethods : [];
    if (r.contractStatus) items.push({ c: '#c28bff', t: 'ผู้รับเหมา: ' + r.contractStatus });
    if (r.workStatus) items.push({ c: '#6cb8ff', t: 'ช่าง: ' + r.workStatus });
    if (r.status === 'รออะไหล่' && r.workStatus !== 'รอของ') items.push({ c: '#ff9e4b', t: 'รอของ / อะไหล่' });
    if (!items.length) items.push({ c: '#34e3a5', t: meths.includes('ส่งภายนอก') ? 'ส่งซ่อมภายนอก' : 'ช่างกำลังซ่อม' });
    let eta = '';
    if (r.eta) { const d = Math.round((new Date(String(r.eta).slice(0, 10) + 'T00:00:00') - new Date(new Date().toDateString())) / 86400000); if (!isNaN(d)) eta = 'คาดเสร็จ ' + String(r.eta).slice(0, 10).split('-').reverse().map((x, i) => (i === 2 ? String(+x + 543) : x)).join('-') + (d < 0 ? ' (เกิน ' + (-d) + ' วัน)' : d === 0 ? ' (วันนี้)' : ' (อีก ' + d + ' วัน)'); }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, whiteSpace: 'nowrap', minWidth: 190 }}>
        {items.map((x, i) => (<span key={i} style={{ color: x.c, fontWeight: 700, fontSize: '0.8rem' }}>● {x.t}</span>))}
        {eta && <span style={{ fontSize: '0.72rem', color: 'var(--ink-faint)' }}>{eta}</span>}
      </div>
    );
  };
  const showWait = selectedStatus === 'กำลังดำเนินการ' || selectedStatus === 'รออะไหล่' || selectedStatus === 'รอตรวจรับงาน';

  // === Drill-down view: list for one status ===
  if (selectedStatus) {
    const def = STATUSES.find(s => s.key === selectedStatus) || STATUSES[0];
    const list = (() => {
      let l = db.repairRequests.filter(r => !doneByMe(r)).filter(r => inBucket(r, selectedStatus));
      if (q.trim()) {
        const k = q.trim().toLowerCase();
        l = l.filter(r =>
          (r.id || '').toLowerCase().includes(k) ||
          (r.machineId || '').toLowerCase().includes(k) ||
          (r.machineName || '').toLowerCase().includes(k) ||
          (r.reporter || '').toLowerCase().includes(k) ||
          (r.symptom || '').toLowerCase().includes(k));
      }
      return l.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    })();

    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', flexDirection: 'column', background: 'linear-gradient(180deg, #02040d 0%, #050a23 18%, #061640 38%, #053b75 65%, #0a73b8 100%)' }}>
        {/* Sticky header */}
        <div className="sticky top-0 z-10" style={{ background: 'rgba(8, 16, 44, 0.95)', borderBottom: '1px solid var(--line)', backdropFilter: 'blur(10px)' }}>
          <div className="px-4 py-3 flex items-center gap-3 flex-wrap">
            <button className="btn btn-ghost btn-sm flex items-center gap-1.5 flex-shrink-0"
                    onClick={() => { setSelectedStatus(null); setQ(''); }}
                    title="กลับไปเลือกสถานะ">
              <Icon name="close" size={18} /><span>กลับ</span>
            </button>
            <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
              <div className="rounded-xl flex items-center justify-center"
                   style={{ width: 36, height: 36, background: def.tint, border: '1px solid ' + def.border, color: def.accent }}>
                <Icon name={def.icon} size={18} />
              </div>
              <div className="min-w-0">
                <div className="h3 truncate">งานสถานะ "{window.__trkLabel(def.key)}"</div>
                <div className="text-xs" style={{ color: 'var(--ink-dim)' }}>{list.length} รายการ</div>
              </div>
            </div>
            <div style={{ minWidth: 200, flex: '1 1 200px', maxWidth: 320 }}>
              <SearchInput value={q} onChange={setQ} placeholder="ค้นหา..." />
            </div>
            {!ro && (<button className="btn btn-primary btn-sm" onClick={() => nav('repair-new')}>
              <Icon name="plus" size={13} /> แจ้งใหม่
            </button>)}
          </div>
        </div>

        {/* Scrollable list */}
        <div style={{ flex: 1, overflow: 'auto', padding: '1rem' }}>
          <Card padding={false}>
            {list.length === 0 ? (
              <div className="p-5"><Empty icon="wrench" title="ไม่พบงานซ่อมในสถานะนี้" /></div>
            ) : (
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr>
                    <th>เลขใบงาน</th>
                    <th>วันที่/เวลา</th>
                    <th>เครื่องจักร</th>
                    <th>ผู้แจ้ง</th>
                    <th>อาการ</th>
                    <th>ความเร่งด่วน</th>
                    <th>อนุมัติ</th>
                    <th>ผู้รับผิดชอบ</th>
                    {showWait && <th style={{ whiteSpace: 'nowrap', minWidth: 200 }}>{selectedStatus === 'รอตรวจรับงาน' ? 'รอใครตรวจรับ' : 'กำลังรออะไร'}</th>}
                    <th style={{ width: 180 }}></th>
                  </tr></thead>
                  <tbody>
                    {list.map(r => (
                      <tr key={r.id} style={{ cursor: 'pointer' }} onClick={(e) => { if (e.target.closest('button, a, input, select')) return; setDetail(r); }}>
                        <td className="font-semibold num">{r.id}</td>
                        <td className="num" style={{ whiteSpace: 'nowrap' }}>
                          {fmtDate(r.date)} <span style={{ color: 'var(--ink-faint)' }}>{r.time}</span>
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <AreaBadge area={r.area} />
                            <div>
                              <div className="font-semibold flex items-center gap-1.5">
                                {r.machineId}
                                {r.photos && r.photos.length > 0 && (
                                  <span title={r.photos.length + ' รูป'}
                                        style={{ display: 'inline-flex', alignItems: 'center', gap: 2,
                                                 color: '#8ad6ff', fontSize: '0.72rem', fontWeight: 600 }}>
                                    <Icon name="file" size={11} />{r.photos.length}
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: '0.76rem', color: 'var(--ink-faint)' }}>{r.machineName}</div>
                            </div>
                          </div>
                        </td>
                        <td>{r.reporter}</td>
                        <td style={{ maxWidth: 240 }}>{r.symptom}</td>
                        <td><StatusTag value={r.urgency} colorMap={URGENCY_COLORS} /></td>
                        <td>{window.ApprovalDots ? <window.ApprovalDots request={r} /> : null}</td>
                        <td style={showWait ? { whiteSpace: 'nowrap' } : undefined}>{r.assignee || <span style={{ color: 'var(--ink-faint)' }}>—</span>}</td>
                        {showWait && <td style={{ whiteSpace: 'nowrap' }}>{waitInfo(r)}</td>}
                        <td>
                          <div className="flex gap-1 justify-end">
                            <button className="btn btn-ghost btn-sm" title="รายละเอียด" onClick={() => setDetail(r)}>
                              <Icon name="eye" size={13} />
                            </button>
                            {window.awaitingApproval(r) && !ro2 && (
                              <button className="btn btn-sm"
                                      title={currentUser ? 'อนุมัติ' : 'เข้าสู่ระบบเพื่ออนุมัติ'}
                                      onClick={() => {
                                        if (!currentUser && requestLogin) requestLogin('กรุณาเข้าสู่ระบบเพื่ออนุมัติงาน');
                                        else setApproving(r);
                                      }}
                                      style={{ background: '#6c8cff', color: '#fff', border: 'none' }}>
                                <Icon name="check" size={13} />
                              </button>
                            )}
                            {false && window.acceptSlots && window.acceptSlots(currentUser, r).length > 0 && (
                              <button className="btn btn-sm" title="ตรวจรับงาน (เปิดรายละเอียด)" onClick={() => setDetail(r)} style={{ background: '#b48cff', color: '#fff', border: 'none' }}>
                                <Icon name="check" size={13} />
                              </button>
                            )}
                            {!ro2 && r.status !== 'รอตรวจรับงาน' && (<button className="btn btn-ghost btn-sm" title="แก้ไขสถานะ" onClick={() => updateStatus(r)}>
                              <Icon name="edit" size={13} />
                            </button>)}
                            {r.status !== 'ซ่อมเสร็จ' && r.status !== 'ยกเลิก' && r.status !== 'ถูกปฏิเสธ' && r.status !== 'รอตรวจรับงาน' && window.isFullyApproved(r) && !ro2 && (
                              <button className="btn btn-good btn-sm" title="ปิดงาน" onClick={() => closeWork(r)}>
                                <Icon name="check" size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <div style={{ height: 20 }} />
        </div>

        {/* Modals + Sheets */}
        <Modal open={!!detail} onClose={() => setDetail(null)}
               title={'รายละเอียดงานซ่อม ' + (detail?.id || '')}
               footer={
                 <>
                   <button className="btn btn-ghost" onClick={() => setDetail(null)}>ปิด</button>
                   {detail && !!setDb && (() => { const hs = (db.repairHistory || []).filter(x => x.requestId === detail.id); return hs.length > 0 && window.canEditRepairHistory(currentUser, hs[0]); })() && (<button className="btn btn-primary" onClick={() => window.dispatchEvent(new window.CustomEvent('mifs:edit-history', { detail: { reqId: detail.id } }))}><Icon name="edit" size={14} /> แก้ไขข้อมูลการซ่อม</button>)}
                   {detail && window.acceptSlots && window.acceptSlots(currentUser, liveOf(detail)).length > 0 && (<button className="btn btn-primary" onClick={() => doAccept(liveOf(detail))}><Icon name="check" size={14} /> ตรวจรับงาน</button>)}
                 {detail && window.CooDecideButtons && <window.CooDecideButtons r={liveOf(detail)} currentUser={currentUser} setDb={setDb} onDone={() => setDetail(null)} />}
                   {detail && window.ApprovalDialog && window.awaitingApproval && window.awaitingApproval(liveOf(detail)) && ((window.nextApprovalRole && window.nextApprovalRole(liveOf(detail)) || {}).key !== 'qaApprove') && ((window.isQaUser && window.isQaUser(currentUser)) || (window.isSafetyUser && window.isSafetyUser(currentUser))) && (<button className="btn btn-primary" onClick={() => { const d = liveOf(detail); setDetail(null); setApproving(d); }}><Icon name="check" size={14} /> ประเมินความเสี่ยง / อนุมัติ</button>)}
                   {detail && window.canVerify && window.canVerify(currentUser) && !liveOf(detail).verify && ['รอตรวจรับงาน','ซ่อมเสร็จ'].includes(liveOf(detail).status) && (<button className="btn btn-primary" onClick={() => window.verifyJob(liveOf(detail), currentUser, setDb)}><Icon name="check" size={14} /> ทวนสอบงานซ่อม</button>)}
                   <button className="btn" onClick={() => { const d = detail; setDetail(null); setFormSheet(d); }}>
                     <Icon name="file" size={14} /> ใบแจ้งซ่อม (PDF)
                   </button>
                 </>
               }>
          {detail && <RepairDetail r={liveOf(detail)} db={db} setDb={setDb} currentUser={currentUser} />}
        </Modal>

        {formSheet && window.RepairFormSheet && (
          <window.RepairFormSheet
            request={formSheet}
            history={db.repairHistory.find(h => h.requestId === formSheet.id)}
            onClose={() => setFormSheet(null)} setDb={setDb} currentUser={currentUser}
          />
        )}

        {approving && window.ApprovalDialog && (
          <window.ApprovalDialog
            request={approving}
            currentUser={currentUser}
            onClose={() => setApproving(null)}
            onSubmit={onApprovalSubmit}
          />
        )}
      </div>
    );
  }

  // === Overview view: grid of status cards ===
  const total = db.repairRequests.length;
  return (
    <Card padding={false}>
      <div className="p-5 flex flex-wrap items-center gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
        <div className="rounded-2xl flex items-center justify-center"
             style={{ width: 44, height: 44, background: 'linear-gradient(135deg, rgba(108,140,255,0.25), rgba(56,224,255,0.25))', border:'1px solid rgba(108,140,255,0.4)', color:'#8ad6ff' }}>
          <Icon name="bell" size={22} />
        </div>
        <div>
          <div className="h1">ติดตามสถานะงานซ่อม</div>
          <div style={{ fontSize: '0.86rem', color: 'var(--ink-dim)' }}>เลือกสถานะเพื่อดูรายการใบแจ้งซ่อม · ทั้งหมด {total} รายการ</div>
        </div>
        <div className="flex-1" />
        {!ro && (<button className="btn btn-primary btn-sm" onClick={() => nav('repair-new')}>
          <Icon name="plus" size={13} /> แจ้งใหม่
        </button>)}
      </div>

      <div className="p-5">
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
          {STATUSES.filter(s => !s.hidden).map(s => {
            const n = counts[s.key] || 0;
            const muted = n === 0;
            return (
              <div key={s.key}
                   onClick={() => { setSelectedStatus(s.key); setQ(''); }}
                   className="cursor-pointer rounded-2xl p-4 transition-all"
                   style={{
                     background: s.tint, border: '1px solid ' + s.border,
                     opacity: muted ? 0.55 : 1,
                     transform: 'translateY(0)',
                   }}
                   onMouseOver={e => e.currentTarget.style.transform = 'translateY(-2px)'}
                   onMouseOut={e => e.currentTarget.style.transform = 'translateY(0)'}>
                <div className="flex items-center justify-between gap-2">
                  <div className="rounded-xl flex items-center justify-center"
                       style={{ width: 36, height: 36, background: 'rgba(255,255,255,0.08)', color: s.accent }}>
                    <Icon name={s.icon} size={18} />
                  </div>
                  <div style={{ fontSize: '2rem', fontWeight: 800, color: s.accent, lineHeight: 1 }}>{n}</div>
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.98rem', marginTop: 10 }}>{window.__trkLabel(s.key)}</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--ink-dim)', marginTop: 4, lineHeight: 1.4 }}>{s.desc}</div>
                {s.key === 'รอตรวจรับงาน' && accWait.length > 0 && (
                  <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {accWait.map(x => (<div key={x.label} style={{ fontSize: '0.78rem', fontWeight: 700, color: s.accent }}>รอ {x.label} ตรวจรับ {x.n} ใบ</div>))}
                  </div>
                )}
                <div className="flex items-center gap-1 mt-3" style={{ fontSize: '0.74rem', color: s.accent, fontWeight: 600 }}>
                  ดูรายการ <Icon name="arrow-right" size={12} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick recent strip below */}
      <div className="p-5 pt-0">
        <div className="flex items-center justify-between mb-3">
          <div className="h3">ใบแจ้งซ่อมล่าสุด</div>
          <button className="btn btn-sm btn-ghost" onClick={() => setSelectedStatus(STATUS_KEYS[0])}>
            ดูทั้งหมด <Icon name="arrow-right" size={12} />
          </button>
        </div>
        <div className="flex flex-col gap-2">
          {db.repairRequests.slice(0, 5).map(r => (
            <div key={r.id} className="glass-soft rounded-xl p-3 flex items-center gap-3 cursor-pointer hover:bg-white/[0.05]"
                 onClick={() => setDetail(r)}>
              <div className="font-semibold num">{r.id}</div>
              <AreaBadge area={r.area} />
              <div className="flex-1 min-w-0">
                <div className="font-semibold truncate">{r.machineId} · {r.machineName}</div>
                <div className="truncate" style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>{r.symptom}</div>
              </div>
              <StatusTag value={r.status || 'รอรับงาน'} />
              {window.ApprovalDots && <window.ApprovalDots request={r} />}
            </div>
          ))}
          {db.repairRequests.length === 0 && <Empty icon="wrench" title="ยังไม่มีงานซ่อม" />}
        </div>
      </div>

      {/* Modals reused on the overview too (recent strip → detail) */}
      <Modal open={!!detail} onClose={() => setDetail(null)}
             title={'รายละเอียดงานซ่อม ' + (detail?.id || '')}
             footer={
               <>
                 <button className="btn btn-ghost" onClick={() => setDetail(null)}>ปิด</button>
                 {detail && window.acceptSlots && window.acceptSlots(currentUser, liveOf(detail)).length > 0 && (<button className="btn btn-primary" onClick={() => doAccept(liveOf(detail))}><Icon name="check" size={14} /> ตรวจรับงาน</button>)}
                 {detail && window.CooDecideButtons && <window.CooDecideButtons r={liveOf(detail)} currentUser={currentUser} setDb={setDb} onDone={() => setDetail(null)} />}
                 {detail && window.ApprovalDialog && window.awaitingApproval && window.awaitingApproval(liveOf(detail)) && ((window.nextApprovalRole && window.nextApprovalRole(liveOf(detail)) || {}).key !== 'qaApprove') && ((window.isQaUser && window.isQaUser(currentUser)) || (window.isSafetyUser && window.isSafetyUser(currentUser))) && (<button className="btn btn-primary" onClick={() => { const d = liveOf(detail); setDetail(null); setApproving(d); }}><Icon name="check" size={14} /> ประเมินความเสี่ยง / อนุมัติ</button>)}
                   {detail && window.canVerify && window.canVerify(currentUser) && !liveOf(detail).verify && ['รอตรวจรับงาน','ซ่อมเสร็จ'].includes(liveOf(detail).status) && (<button className="btn btn-primary" onClick={() => window.verifyJob(liveOf(detail), currentUser, setDb)}><Icon name="check" size={14} /> ทวนสอบงานซ่อม</button>)}
                   <button className="btn" onClick={() => { const d = detail; setDetail(null); setFormSheet(d); }}>
                   <Icon name="file" size={14} /> ใบแจ้งซ่อม (PDF)
                 </button>
               </>
             }>
        {detail && <RepairDetail r={liveOf(detail)} db={db} setDb={setDb} currentUser={currentUser} />}
      </Modal>

      {formSheet && window.RepairFormSheet && (
        <window.RepairFormSheet
          request={formSheet}
          history={db.repairHistory.find(h => h.requestId === formSheet.id)}
          onClose={() => setFormSheet(null)} setDb={setDb} currentUser={currentUser}
        />
      )}

      {approving && window.ApprovalDialog && (
        <window.ApprovalDialog
          request={approving}
          currentUser={currentUser}
          onClose={() => setApproving(null)}
          onSubmit={onApprovalSubmit}
        />
      )}
    </Card>
  );
}

// แก้ไขข้อมูลการซ่อม (ช่างเจ้าของงาน / แอดมิน) — กดแก้ไข → ปรับค่า → กดบันทึก
window.canEditRepairHistory = (u, h) => {
  const fw = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ)\s*/, '').split(/\s+/)[0];
  return !!u && !!h && (u.role === 'Admin' || (u.role === 'Maintenance' && !!fw(u.name) && fw(u.name) === fw(h.technician)));
};
function RepairHistoryItem({ h, canEdit, setDb, latest }) {
  const [edit, setEdit] = React.useState(false);
  const boxRef = React.useRef(null);
  React.useEffect(() => {
    const on = (e) => { if (latest && canEdit && e.detail && e.detail.reqId === h.requestId) { open(); setTimeout(() => { try { boxRef.current && boxRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (x) {} }, 100); } };
    window.addEventListener('mifs:edit-history', on);
    return () => window.removeEventListener('mifs:edit-history', on);
  });
  const [f, setF] = React.useState({});
  const AFTER = ['ใช้งานได้', 'ต้องติดตาม', 'ต้องหยุดเครื่อง'];
  const KEYS = ['startDate', 'endDate', 'startTime', 'endTime', 'cause', 'solution', 'parts', 'cost', 'detail', 'testResult', 'prevention', 'afterStatus'];
  const open = () => { const o = {}; KEYS.forEach(k => { o[k] = h[k] == null ? '' : h[k]; }); if (!o.afterStatus) o.afterStatus = 'ใช้งานได้'; setF(o); setEdit(true); };
  const note = (icon, title) => { try { window.Swal.fire({ toast: true, position: 'top-end', icon: icon, title: title, showConfirmButton: false, timer: 2200 }); } catch (e) {} };
  const save = () => {
    if (!f.startDate || !f.endDate) { note('warning', 'กรุณาระบุวันที่เริ่มและวันที่เสร็จ'); return; }
    if (String(f.endDate) < String(f.startDate)) { note('warning', 'วันที่เสร็จต้องไม่ก่อนวันที่เริ่ม'); return; }
    const patch = {}; KEYS.forEach(k => { patch[k] = f[k]; });
    setDb(prev => ({ ...prev, repairHistory: (prev.repairHistory || []).map(x => x.id === h.id ? { ...x, ...patch } : x) }));
    setEdit(false);
    note('success', 'บันทึกการแก้ไขข้อมูลการซ่อมแล้ว');
  };
  const fld = (label, k, type, wide) => (
    <label style={{ display: 'block', gridColumn: wide ? '1/-1' : undefined }}>
      <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 3 }}>{label}</div>
      {type === 'area'
        ? <textarea className="input" rows={2} value={f[k] || ''} onChange={e => setF(o => ({ ...o, [k]: e.target.value }))} />
        : <input className="input" type={type || 'text'} value={f[k] || ''} onChange={e => setF(o => ({ ...o, [k]: e.target.value }))} />}
    </label>
  );
  if (edit) {
    return (
      <div className="glass-soft rounded-xl p-3" ref={boxRef}>
        <div className="font-semibold mb-2">แก้ไขข้อมูลการซ่อม · โดย {h.technician}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          {fld('วันที่เริ่ม', 'startDate', 'date')}
          {fld('เวลาเริ่ม', 'startTime', 'time')}
          {fld('วันที่เสร็จ', 'endDate', 'date')}
          {fld('เวลาเสร็จ', 'endTime', 'time')}
          {fld('สาเหตุ', 'cause', 'area', true)}
          {fld('วิธีการแก้ไข', 'solution', 'area', true)}
          {fld('อะไหล่ที่ใช้', 'parts', 'text')}
          {fld('ค่าใช้จ่าย (บาท)', 'cost', 'number')}
          {fld('รายละเอียด', 'detail', 'area', true)}
          {fld('ผลการทดสอบหลังซ่อม', 'testResult', 'area', true)}
          {fld('การป้องกันไม่ให้เกิดซ้ำ', 'prevention', 'area', true)}
          <label style={{ display: 'block' }}>
            <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 3 }}>สถานะหลังซ่อม</div>
            <select className="select" value={f.afterStatus} onChange={e => setF(o => ({ ...o, afterStatus: e.target.value }))}>
              {AFTER.map(x => <option key={x}>{x}</option>)}
            </select>
          </label>
        </div>
        <div className="flex gap-2 mt-3">
          <button className="btn btn-primary" onClick={save}><Icon name="check" size={14} /> บันทึก</button>
          <button className="btn btn-ghost" onClick={() => setEdit(false)}>ยกเลิก</button>
        </div>
      </div>
    );
  }
  return (
    <div className="glass-soft rounded-xl p-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="font-semibold">{fmtDate(h.startDate)} – {fmtDate(h.endDate)}</div>
        <div className="flex items-center gap-2">
          <StatusTag value={h.afterStatus} />
          {canEdit && <button className="btn btn-ghost btn-sm" onClick={open}><Icon name="edit" size={13} /> แก้ไข</button>}
        </div>
      </div>
      <div style={{ fontSize: '0.85rem', color: 'var(--ink-dim)', marginTop: 4 }}>
        <b>วิธีการแก้ไข:</b> {h.solution || '-'} · <b>อะไหล่:</b> {h.parts || '-'} · <b>ค่าใช้จ่าย:</b> {Number(h.cost || 0).toLocaleString()} บาท
      </div>
      <div style={{ fontSize: '0.78rem', color: 'var(--ink-faint)', marginTop: 4 }}>โดย: {h.technician}</div>
      {h.photos && h.photos.length > 0 && (
        <div className="mt-2"><PhotoGallery photos={h.photos} thumb={64} /></div>
      )}
    </div>
  );
}

function RepairDetail({ r, db, setDb, currentUser }) {
  const history = db.repairHistory.filter(h => h.requestId === r.id);
  const fw = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ)\s*/, '').split(/\s+/)[0];
  const canEditHist = (h) => !!setDb && !!currentUser && (currentUser.role === 'Admin' || (currentUser.role === 'Maintenance' && !!fw(currentUser.name) && fw(currentUser.name) === fw(h.technician)));
  const machineHistory = db.repairRequests.filter(x => x.machineId === r.machineId && x.id !== r.id).slice(0, 5);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
        <TrackDetailField label="เลขใบงาน" value={r.id} />
        <TrackDetailField label="วันที่/เวลาแจ้ง" value={fmtDate(r.date) + ' ' + r.time} />
        <TrackDetailField label="ผู้แจ้งซ่อม" value={r.reporter} />
        <TrackDetailField label="พื้นที่" value={r.area} />
        <TrackDetailField label="ความเร่งด่วน" value={<StatusTag value={r.urgency} colorMap={URGENCY_COLORS} />} />
        <TrackDetailField label="สถานะ" value={<StatusTag value={r.status} />} />
        <TrackDetailField label="ประเภทงาน" value={({ machine: 'เครื่องจักร', equipment: 'อุปกรณ์', area: 'พื้นที่', other: 'อื่นๆ' })[r.targetType || 'machine'] || 'เครื่องจักร'} />
        <TrackDetailField label="แผนกผู้แจ้ง" value={r.department || '-'} />
        <TrackDetailField label="ผู้รับผิดชอบงาน" value={r.assignee || 'ยังไม่มอบหมาย'} />
        {r.repairDecision && <TrackDetailField label="ช่างประเมินว่า" value={r.repairDecision} />}
        {r.status === 'รอตรวจรับงาน' && <TrackDetailField label="ตรวจรับงาน" value={window.ACCEPT_ROLES.map(x => x.short + ' ' + ((((r.acceptance || {})[x.key]) || {}).status === 'accepted' ? '✓' : 'รอ')).join(' · ')} />}
        {r.acceptReject && r.status !== 'ซ่อมเสร็จ' && <TrackDetailField label="ตรวจรับไม่ผ่านล่าสุด" value={r.acceptReject.by + (r.acceptReject.name ? ' (' + r.acceptReject.name + ')' : '') + ': ' + (r.acceptReject.note || '-')} />}
        {r.contractStatus && <TrackDetailField label="สถานะช่างภายนอก" value={r.contractStatus + (r.siteVisitDate ? ' · เข้าดูหน้างาน ' + fmtDate(r.siteVisitDate) : '')} />}
        {r.techMethods && r.techMethods.length > 0 && <TrackDetailField label="แนวทางการซ่อม" value={r.techMethods.join(', ') + (r.contractor ? ' (ผู้รับเหมา: ' + r.contractor + ')' : '')} />}
        {r.eta && <TrackDetailField label="คาดว่าจะแล้วเสร็จ" value={fmtDate(r.eta)} />}
      </div>
      <div className="glass-soft rounded-2xl p-4">
        <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', fontWeight: 600 }}>{({ machine: 'เครื่องจักร', equipment: 'อุปกรณ์', area: 'พื้นที่', other: 'อื่นๆ' })[r.targetType || 'machine'] || 'เครื่องจักร'}</div>
        <div className="font-bold text-lg">{r.machineId}</div>
        <div style={{ color: 'var(--ink-dim)' }}>{r.machineName}</div>
      </div>
      <div>
        <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 6 }}>อาการเสีย</div>
        <div className="glass-soft rounded-xl p-3" style={{ minHeight: 60 }}>{r.symptom}</div>
      </div>
      {r.note && (
        <div>
          <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 6 }}>หมายเหตุ</div>
          <div className="glass-soft rounded-xl p-3">{r.note}</div>
        </div>
      )}

      {(() => {
        const chips = (arr, extra) => (arr || []).map(v => (
          <span key={v} className="tag" style={{ padding: '0.15rem 0.55rem' }}>{v}{extra && extra[v] ? ': ' + extra[v] : ''}</span>
        ));
        const lbl = { fontSize: '0.74rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 6 };
        const impacts = r.impacts || [], methods = r.repairMethods || [];
        const hasAny = impacts.length || r.cause || methods.length || r.repairOther || r.lockout;
        if (!hasAny) return null;
        return (
          <div className="glass-soft rounded-2xl p-4 flex flex-col gap-3">
            <div className="h3">รายละเอียดการแจ้งซ่อม</div>
            {impacts.length > 0 && (
              <div><div style={lbl}>ผลกระทบ</div>
                <div className="flex gap-2 flex-wrap">{chips(impacts, { 'อื่นๆ': r.impactOther })}</div></div>
            )}
            {r.cause && (
              <div><div style={lbl}>สาเหตุ</div><div>{r.cause}</div></div>
            )}
            {(methods.length > 0 || r.repairOther) && (
              <div><div style={lbl}>วิธีซ่อมที่กำหนด</div>
                <div className="flex gap-2 flex-wrap">{chips(methods, { 'ส่งภายนอก': r.repairOutside })}</div>
                {r.repairOther && <div style={{ marginTop: 6 }}>{r.repairOther}</div>}</div>
            )}
            {r.lockout && (
              <div><div style={lbl}>Lockout / Tagout</div><div>{r.lockout}</div></div>
            )}
          </div>
        );
      })()}

      {r.photos && r.photos.length > 0 && (
        <div>
          <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 6 }} className="flex items-center gap-1">
            <Icon name="file" size={13} /> ภาพประกอบการแจ้งซ่อม ({r.photos.length})
          </div>
          <PhotoGallery photos={r.photos} thumb={88} />
        </div>
      )}

      {window.ApprovalTimeline && (
        <div>
          <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 6 }} className="flex items-center gap-1">
            <Icon name="check" size={13} /> สถานะการอนุมัติ
          </div>
          <window.ApprovalTimeline request={r} />
        </div>
      )}

      {history.length > 0 && (
        <div>
          <div className="h3 mb-2 flex items-center gap-2"><Icon name="history" size={16} /> ประวัติการซ่อมของใบงานนี้</div>
          <div className="flex flex-col gap-2">
            {history.map((h, i) => <RepairHistoryItem key={h.id} h={h} setDb={setDb} latest={i === 0} canEdit={canEditHist(h)} />)}
          </div>
        </div>
      )}

      {(r.status === 'รอตรวจรับงาน' || (r.acceptance && r.status === 'ซ่อมเสร็จ')) && window.ACCEPT_ROLES && (
        <div>
          <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 6 }} className="flex items-center gap-1">
            <Icon name="check" size={13} /> สถานะการตรวจรับงาน
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
            {window.ACCEPT_ROLES.map(x => {
              const a = (r.acceptance || {})[x.key] || {};
              const done = a.status === 'accepted';
              return (
                <div key={x.key} style={{ border: '1px solid var(--line, rgba(255,255,255,.12))', borderRadius: 10, padding: '8px 10px', fontSize: '0.8rem' }}>
                  <div style={{ fontWeight: 600 }}>{x.label}</div>
                  <div style={{ color: done ? '#3ddc97' : '#f5b84a', fontWeight: 600 }}>{done ? '✓ ตรวจรับแล้ว' : 'รอตรวจรับ'}</div>
                  {done && a.name && <div style={{ opacity: .8 }}>{a.name}</div>}
                  {done && a.at && <div style={{ opacity: .6 }}>{new Date(a.at).toLocaleString('th-TH')}</div>}
                  {done && a.note && <div style={{ opacity: .8 }}>{a.note}</div>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {false && machineHistory.length > 0 && (   /* ซ่อนรายการงานอื่นของเครื่อง — แสดงเฉพาะข้อมูลของใบนี้ */
        <div>
          <div className="h3 mb-2 flex items-center gap-2"><Icon name="machine" size={16} /> งานอื่นของเครื่อง {r.machineId}</div>
          <div className="flex flex-col gap-2">
            {machineHistory.map(h => (
              <div key={h.id} className="glass-soft rounded-xl p-3 flex items-center justify-between flex-wrap gap-2">
                <div>
                  <div className="font-semibold">{h.id} – {h.symptom}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>{fmtDate(h.date)}</div>
                </div>
                <StatusTag value={h.status} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function TrackDetailField({ label, value }) {
  return (
    <div>
      <div style={{ fontSize: '0.72rem', color: 'var(--ink-faint)', fontWeight: 600 }}>{label}</div>
      <div className="font-semibold" style={{ marginTop: 2 }}>{value}</div>
    </div>
  );
}

window.PageRepairTracking = PageRepairTracking;
