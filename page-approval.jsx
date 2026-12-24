// Approval workflow for repair requests — strictly in sequence:
//   แผนกแจ้ง → แอดมินมอบหมายช่าง → ช่างประเมิน → QA ประเมินความเสี่ยง → Safety ประเมินความเสี่ยง → ช่างซ่อม
// A step can only be taken once every earlier step is approved. Any rejection → request status = ถูกปฏิเสธ.
// All 4 approved → request status moves to รอรับงาน (ready to assign technician).
// Legacy data without an approvals object is treated as fully approved so old
// records don't suddenly block downstream pages.

// ---- Constants ----
const GOLDEN_RULES = [
  '1. ขอ Permit to Work ก่อนเริ่มงาน เมื่อจำเป็น',
  '2. ตัดแยกพลังงานก่อนทำงาน (Lockout / Tagout / Tryout)',
  '3. ตรวจ gas / บรรยากาศ ก่อนเข้าพื้นที่อับอากาศ',
  '4. ป้องกันการตกจากที่สูง (Body harness, ราวกั้น)',
  '5. ใส่อุปกรณ์ป้องกันส่วนบุคคล (PPE) ครบตามที่กำหนด',
  '6. ห้ามยืน / เดินใต้สิ่งของที่ถูกยกแขวน',
  '7. ตรวจสอบและแยกพลังงานไฟฟ้าก่อนแตะอุปกรณ์',
  '8. วางแผนการยก / ใช้รถยก โดยมีผู้ส่งสัญญาณ',
  '9. ห้ามทำงานภายใต้อิทธิพลของแอลกอฮอล์ / สารเสพติด',
  '10. รายงานเหตุการณ์ผิดปกติ / near-miss ทันที',
];

const APPROVAL_ROLES = [
  { key: 'qaRisk',      label: 'QA ประเมินความเสี่ยง', short: 'QA', accent: '#8b3aa7' },
  { key: 'safety',      label: 'Safety (10 Golden Rules)', short: 'Safety', accent: '#a04a00' },
  { key: 'qaApprove',   label: 'QA อนุมัติซ่อม', short: 'อนุมัติซ่อม', accent: '#1f9d6b' },
];

// Risk-assessment topics, taken from the paper form EN-Rec.119-9
// (contamination prevention and follow-up during repair / installation / maintenance).
const RISK_NATURE = [
  { v: 'A', label: 'A  เสี่ยงต่อการปนเปื้อนต่อผลิตภัณฑ์ / ทำให้เกิดความเสียหายต่อผลิตภัณฑ์' },
  { v: 'B', label: 'B  เสี่ยงต่อความปลอดภัยของผู้ปฏิบัติงาน' },
];
const PHYSICAL_OPTS = ['ปิดกั้นพื้นที่ที่ทำการซ่อม', 'ปิดคลุมพื้นที่โดยรอบ', 'เคลื่อนย้ายวัตถุดิบที่อยู่ในพื้นที่ที่มีความเสี่ยง (Finish good, อุปกรณ์, เครื่องมือ)', 'ไม่มีความเสี่ยงด้านกายภาพ'];
const CHEMICAL_OPTS = ['สี', 'จารบี', 'น้ำมันเครื่อง', 'น้ำมันเกียร์', 'สารเคมีอื่นๆ', 'ไม่มีการใช้สารเคมี'];
const PERSONNEL_OPTS = ['แต่งกายถูกสุขลักษณะ GMP (เสื้อคลุม, Hair net, Cover shoe, Mask)', 'ไม่สวมใส่เครื่องประดับลงพื้นที่ผลิต (สร้อย, แหวน, นาฬิกา, ต่างหู, สายสิญจน์)'];
const NONE_OPTS = ['ไม่มีความเสี่ยงด้านกายภาพ', 'ไม่มีการใช้สารเคมี'];   // exclusive choices
const FIX_WHEN = ['แก้ไขทันที', 'หลังการซ่อม'];

const RISK_LEVELS = [
  { value: 'L', label: 'ต่ำ (Low)', bg: '#e6f4ea', fg: '#0a6e2c' },
  { value: 'M', label: 'ปานกลาง (Medium)', bg: '#fdebd5', fg: '#a04a00' },
  { value: 'H', label: 'สูง (High)', bg: '#fde2e7', fg: '#b3173f' },
];

// ---- Helpers ----
function emptyApprovals() {
  return {
    qaRisk:      { status: 'pending', name: '', date: '', note: '', riskLevel: '' },
    safety:      { status: 'pending', name: '', date: '', note: '', goldenRules: Array(10).fill(false) },
    qaApprove:   { status: 'pending', name: '', date: '', note: '' },
  };
}

// Legacy records (no .approvals or .approvals.legacy) are implicitly fully approved.
function isLegacy(r) {
  return !r || !r.approvals || r.approvals.legacy === true;
}
// Sequence helpers (order of APPROVAL_ROLES is the order of approval).
function stepStatus(r, key) {
  const raw = (r && r.approvals && r.approvals[key] && r.approvals[key].status) || '';
  if (raw) return raw;
  // ใบงานที่ผ่าน QA + Safety ไปแล้วก่อนมีขั้น 'QA อนุมัติซ่อม' ถือว่าขั้นนี้ผ่าน (ไม่ให้งานเดิมที่รอรับงานอยู่ย้อนกลับ)
  if (key === 'qaApprove' && r && r.approvals && r.approvals.safety && r.approvals.safety.status === 'approved' && r.status !== 'รออนุมัติ' && r.status !== 'ถูกปฏิเสธ') return 'approved';
  return 'pending';
}
// The role that must act before key is still pending (null = it is key's turn).
function blockingRole(r, key) {
  if (isLegacy(r)) return null;
  // QA ประเมิน กับ Safety ประเมิน: ใครก่อนก็ได้ (ไม่รอกัน) — ส่วน 'QA อนุมัติซ่อม' ต้องรอทั้งสองขั้นผ่านก่อน
  if (key !== 'qaApprove') return null;
  for (const role of APPROVAL_ROLES) {
    if (role.key === key) return null;
    if (stepStatus(r, role.key) !== 'approved') return role;
  }
  return null;
}
// The next role whose turn it is (first one not yet approved), or null when all approved.
function nextApprovalRole(r) {
  if (isLegacy(r)) return null;
  return APPROVAL_ROLES.find(role => stepStatus(r, role.key) !== 'approved') || null;
}
// Short lines describing what the approver assessed (shown in the timeline).
function assessLines(key, slot) {
  const a = (slot && slot.assess) || {};
  const out = [];
  const j = (x) => (Array.isArray(x) ? x.join(', ') : '');
  if (key === 'deptManager' && a.riskNature && a.riskNature.length) out.push('ลักษณะความเสี่ยง: ' + a.riskNature.join(', '));
  if (key === 'qaRisk') {
    if (a.physical && a.physical.length) out.push('กายภาพ: ' + j(a.physical));
    if (a.chemical && a.chemical.length) out.push('เคมี: ' + j(a.chemical) + (a.chemicalOther ? ' (' + a.chemicalOther + ')' : ''));
    if (a.personnel && a.personnel.length) out.push('บุคคล: ' + j(a.personnel));
    if (a.found) out.push('เหตุการณ์ที่อาจก่อการปนเปื้อน: ' + a.found + (a.detail ? ' — ' + a.detail : ''));
    if (a.fixWhen || a.fixMethod) out.push('การแก้ไข: ' + [a.fixWhen, a.fixMethod].filter(Boolean).join(' · '));
    if (a.golden) out.push('10 Golden Rules: ' + a.golden);
  }
  if (key === 'safety') {
    if (a.needed) out.push('ประเมินความเสี่ยงต่อผู้ปฏิบัติงาน: ' + a.needed);
    if (a.found) out.push('เหตุการณ์ที่อาจไม่ปลอดภัย: ' + a.found + (a.detail ? ' — ' + a.detail : ''));
    if (a.fixWhen || a.fixMethod) out.push('การแก้ไข: ' + [a.fixWhen, a.fixMethod].filter(Boolean).join(' · '));
  }
  return out;
}
function isFullyApproved(r) {
  if (isLegacy(r)) return true;
  return APPROVAL_ROLES.every(role => stepStatus(r, role.key) === 'approved');
}
function isRejected(r) {
  if (isLegacy(r)) return false;
  return APPROVAL_ROLES.some(role => stepStatus(r, role.key) === 'rejected');
}
// โฟลว์ใหม่: แจ้งซ่อม → แอดมินมอบหมาย → ช่างประเมิน (assessedAt) → QA → Safety อนุมัติ → ช่างซ่อม
// ใบงานจะอยู่ในขั้น "รออนุมัติ" ที่ QA/Safety ได้ก็ต่อเมื่อช่างประเมินและส่งมาแล้วเท่านั้น
function awaitingApproval(r) {
  return !!r && r.status === 'รออนุมัติ' && !!r.assessedAt && !isFullyApproved(r) && !isRejected(r);
}
function approvalProgress(r) {
  if (isLegacy(r)) return { approved: APPROVAL_ROLES.length, total: APPROVAL_ROLES.length, pending: 0, rejected: 0 };
  let approved = 0, rejected = 0, pending = 0;
  for (const role of APPROVAL_ROLES) {
    const s = stepStatus(r, role.key);
    if (s === 'approved') approved++;
    else if (s === 'rejected') rejected++;
    else pending++;
  }
  return { approved, total: APPROVAL_ROLES.length, pending, rejected };
}

// ---- Visual: small badge dots showing each role's status ----
const ApprovalDots = ({ request }) => {
  const legacy = isLegacy(request);
  return (
    <div className="flex items-center gap-1" title={legacy ? 'ข้อมูลก่อนเปิดระบบอนุมัติ' : 'สถานะอนุมัติ'}>
      {APPROVAL_ROLES.map(role => {
        const s = legacy ? 'approved' : (request.approvals[role.key]?.status || 'pending');
        const colors = {
          approved: { bg: '#34e3a5', border: '#34e3a5' },
          rejected: { bg: '#ff5a7a', border: '#ff5a7a' },
          pending:  { bg: 'transparent', border: 'rgba(255,255,255,0.3)' },
        }[s];
        return (
          <span key={role.key}
                title={role.short + ': ' + ({approved:'อนุมัติ',rejected:'ปฏิเสธ',pending:'รอ'}[s])}
                style={{
                  display: 'inline-block', width: 10, height: 10, borderRadius: 999,
                  background: colors.bg, border: '1.5px solid ' + colors.border,
                }} />
        );
      })}
    </div>
  );
};

// ---- Visual: full timeline (used in detail + form sheet) ----
const ApprovalTimeline = ({ request, light = false }) => {
  if (isLegacy(request)) {
    return (
      <div style={{
        padding: '8px 12px', borderRadius: 8,
        background: light ? '#f1f3f6' : 'rgba(255,255,255,0.04)',
        color: light ? '#7b8390' : 'var(--ink-dim)', fontSize: 12.5,
      }}>
        ข้อมูลก่อนเปิดระบบอนุมัติ — ถือว่าผ่านการอนุมัติแล้ว
      </div>
    );
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
      {APPROVAL_ROLES.map(role => {
        const slot = request.approvals[role.key] || {};
        const s = slot.status || 'pending';
        const chipBg = light
          ? ({ approved: '#d6f1e0', rejected: '#fde2e7', pending: '#f1f3f6' }[s])
          : ({ approved: 'rgba(52,227,165,0.15)', rejected: 'rgba(255,90,122,0.18)', pending: 'rgba(255,255,255,0.05)' }[s]);
        const chipFg = light
          ? ({ approved: '#0a6e2c', rejected: '#b3173f', pending: '#7b8390' }[s])
          : ({ approved: '#8af2c8', rejected: '#ffa1b3', pending: 'var(--ink-dim)' }[s]);
        return (
          <div key={role.key} style={{
            padding: '8px 10px', borderRadius: 8,
            background: light ? '#fff' : 'rgba(255,255,255,0.04)',
            border: '1px solid ' + (light ? '#e5e8ee' : 'rgba(255,255,255,0.1)'),
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <div style={{ fontSize: 10, fontWeight: 700, color: role.accent, letterSpacing: 0.4 }}>{role.short}</div>
              <span style={{
                padding: '1px 8px', borderRadius: 999, background: chipBg, color: chipFg,
                fontSize: 9.5, fontWeight: 700,
              }}>{ s === 'pending' && blockingRole(request, role.key) ? 'รอ ' + blockingRole(request, role.key).short + ' ก่อน' : {approved:'อนุมัติ', rejected:'ปฏิเสธ', pending:(nextApprovalRole(request) && nextApprovalRole(request).key === role.key ? 'ถึงคิวแล้ว' : 'รออนุมัติ')}[s] }</span>
            </div>
            <div style={{ fontSize: 12, fontWeight: 600, color: light ? '#1a1f2b' : 'var(--ink)' }}>
              {slot.name || '—'}
            </div>
            <div style={{ fontSize: 10.5, color: light ? '#7b8390' : 'var(--ink-faint)', marginTop: 2 }}>
              {slot.date ? fmtDate(slot.date) : ''}
              {role.key === 'qaRisk' && slot.riskLevel && <span style={{ marginLeft: 6 }}> · Risk: {slot.riskLevel}</span>}
            </div>
            {assessLines(role.key, slot).map((t, i) => (
              <div key={i} style={{ fontSize: 10.5, color: light ? '#3a3f48' : 'var(--ink-dim)', marginTop: 3 }}>{t}</div>
            ))}
            {slot.note && (
              <div style={{ fontSize: 10.5, color: light ? '#3a3f48' : 'var(--ink-dim)', marginTop: 4, fontStyle: 'italic' }}>
                "{slot.note}"
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

// ---- Summary of the repair request, shown at the top of the approval dialog so the approver
// does not have to open the detail page first. ----
const ApprovalRequestSummary = ({ request: r }) => {
  const lbl = { fontSize: '0.72rem', color: 'var(--ink-faint)', fontWeight: 600 };
  const F = ({ label, children }) => (
    <div><div style={lbl}>{label}</div><div className="font-semibold" style={{ marginTop: 2, wordBreak: 'break-word' }}>{children || '-'}</div></div>
  );
  const chips = (arr, extra) => (arr || []).map(v => (
    <span key={v} className="tag" style={{ padding: '0.15rem 0.55rem', marginRight: 6, marginBottom: 4, display: 'inline-block' }}>{v}{extra && extra[v] ? ': ' + extra[v] : ''}</span>
  ));
  const kind = ({ machine: 'เครื่องจักร', equipment: 'อุปกรณ์', area: 'พื้นที่', other: 'อื่นๆ' })[r.targetType || 'machine'] || 'เครื่องจักร';
  const impacts = r.impacts || [], methods = r.repairMethods || [];
  return (
    <details open className="glass-soft rounded-2xl p-3">
      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>ข้อมูลใบแจ้งซ่อม {r.id}</summary>
      <div className="flex flex-col gap-3" style={{ marginTop: 10 }}>
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
          <F label="วันที่/เวลาแจ้ง">{fmtDate(r.date) + ' ' + (r.time || '')}</F>
          <F label="ผู้แจ้งซ่อม">{r.reporter}</F>
          <F label="แผนกผู้แจ้ง">{r.department}</F>
          <F label="พื้นที่">{r.area}</F>
          <F label="ความเร่งด่วน">{r.urgency ? <StatusTag value={r.urgency} colorMap={URGENCY_COLORS} /> : null}</F>
          <F label="สถานะ">{r.status ? <StatusTag value={r.status} /> : null}</F>
        </div>
        <div>
          <div style={lbl}>{kind}</div>
          <div className="font-bold">{r.machineId}</div>
          <div style={{ color: 'var(--ink-dim)' }}>{r.machineName}</div>
        </div>
        <div><div style={lbl}>อาการเสีย</div><div style={{ marginTop: 2 }}>{r.symptom || '-'}</div></div>
        {r.note && <div><div style={lbl}>หมายเหตุ</div><div style={{ marginTop: 2 }}>{r.note}</div></div>}
        {impacts.length > 0 && <div><div style={lbl}>ผลกระทบ</div><div style={{ marginTop: 4 }}>{chips(impacts, { 'อื่นๆ': r.impactOther })}</div></div>}
        {r.cause && <div><div style={lbl}>สาเหตุ</div><div style={{ marginTop: 2 }}>{r.cause}</div></div>}
        {(methods.length > 0 || r.repairOther) && (
          <div><div style={lbl}>วิธีซ่อมที่กำหนด</div>
            <div style={{ marginTop: 4 }}>{chips(methods, { 'ส่งภายนอก': r.repairOutside })}</div>
            {r.repairOther && <div style={{ marginTop: 2 }}>{r.repairOther}</div>}</div>
        )}
        {r.lockout && <div><div style={lbl}>Lockout / Tagout</div><div style={{ marginTop: 2 }}>{r.lockout}</div></div>}
        {r.photos && r.photos.length > 0 && (
          <div><div style={lbl}>ภาพประกอบ ({r.photos.length})</div>
            <div style={{ marginTop: 4 }}><PhotoGallery photos={r.photos} thumb={72} /></div></div>
        )}
        {(r.assignee || r.repairDecision || (r.techMethods && r.techMethods.length) || r.eta || r.techDetail) && (
          <div className="glass-soft rounded-xl p-3 flex flex-col gap-2" style={{ border: '1px solid rgba(108,184,255,0.35)' }}>
            <div style={{ ...lbl, color: '#8ad6ff' }}>ผลการประเมินของช่าง</div>
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
              <F label="ช่างผู้รับผิดชอบ">{r.assignee}</F>
              <F label="ประเมินว่า">{r.repairDecision}</F>
              <F label="คาดว่าจะแล้วเสร็จ">{r.eta ? fmtDate(r.eta) : ''}</F>
              <F label="ผู้รับเหมา">{r.contractor}</F>
              {r.contractStatus ? <F label="สถานะช่างภายนอก">{r.contractStatus}</F> : null}
              {r.siteVisitDate ? <F label="เข้าดูหน้างาน">{fmtDate(r.siteVisitDate)}</F> : null}
            </div>
            <div><div style={lbl}>แนวทางการซ่อม</div><div style={{ marginTop: 4 }}>{(r.techMethods && r.techMethods.length) ? chips(r.techMethods) : '-'}</div></div>
            {r.techDetail && <div><div style={lbl}>รายละเอียด / ข้อสังเกตจากช่าง</div><div style={{ marginTop: 2 }}>{r.techDetail}</div></div>}
          </div>
        )}
        <div><div style={{ ...lbl, marginBottom: 6 }}>ผลการอนุมัติ / ประเมินของขั้นก่อนหน้า</div><ApprovalTimeline request={r} /></div>
      </div>
    </details>
  );
};

// ---- Dialog: approve / reject a single role ----
const ApprovalDialog = ({ request, onClose, onSubmit, currentUser }) => {
  // Restrict role choices to what the logged-in user can approve.
  // Admin sees all, no-one logged in sees none → dialog will tell them to log in.
  const allowed = window.allowedSteps ? window.allowedSteps(currentUser) : APPROVAL_ROLES.map(r => r.key);
  const firstAllowed = APPROVAL_ROLES.find(r => allowed.includes(r.key) && !blockingRole(request, r.key) && (request.approvals?.[r.key]?.status || 'pending') === 'pending')
                     || APPROVAL_ROLES.find(r => allowed.includes(r.key) && !blockingRole(request, r.key))
                     || APPROVAL_ROLES.find(r => allowed.includes(r.key));
  const emptyAssess = () => ({ riskNature: [], physical: [], chemical: [], chemicalOther: '', personnel: [], found: '', detail: '', fixWhen: '', fixMethod: '', golden: '', needed: '' });
  const loadAssess = (e) => ({ ...emptyAssess(), ...((e && e.assess) || {}) });
  const [roleKey, setRoleKey] = React.useState(firstAllowed?.key || APPROVAL_ROLES[0].key);

  const existing = (request.approvals && request.approvals[roleKey]) || {};
  const [form, setForm] = React.useState(() => ({
    name: existing.name || '',
    date: existing.date || today(),
    note: existing.note || '',
    riskLevel: existing.riskLevel || 'L',
    goldenRules: Array.isArray(existing.goldenRules) && existing.goldenRules.length === 10
      ? [...existing.goldenRules]
      : Array(10).fill(false),
    assess: loadAssess(existing),
  }));

  // Re-sync form when role changes — auto-fill name from the logged-in user.
  React.useEffect(() => {
    const e = (request.approvals && request.approvals[roleKey]) || {};
    setForm({
      name: e.name || (currentUser ? currentUser.name : ''),
      date: e.date || today(),
      note: e.note || '',
      riskLevel: e.riskLevel || 'L',
      goldenRules: Array.isArray(e.goldenRules) && e.goldenRules.length === 10 ? [...e.goldenRules] : Array(10).fill(false),
      assess: loadAssess(e),
    });
  }, [roleKey, request.id, currentUser?.username]);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setA = (k, v) => setForm(f => ({ ...f, assess: { ...f.assess, [k]: v } }));
  // toggle one checkbox in a list; the "ไม่มี…" choices are exclusive
  const toggleA = (k, opt) => setForm(f => {
    const cur = f.assess[k] || [];
    let next;
    if (cur.includes(opt)) next = cur.filter(x => x !== opt);
    else if (NONE_OPTS.includes(opt)) next = [opt];
    else next = [...cur.filter(x => !NONE_OPTS.includes(x)), opt];
    return { ...f, assess: { ...f.assess, [k]: next } };
  });

  const submit = (decision) => {
    const blocker = blockingRole(request, roleKey);
    if (blocker) {
      toast('warning', 'ต้องรอ ' + blocker.label + ' อนุมัติก่อน');
      return;
    }
    if (!form.name.trim()) {
      toast('warning', 'กรุณาระบุชื่อผู้อนุมัติ');
      return;
    }
    const A = form.assess;
    if (decision === 'approved' && roleKey === 'qaRisk') {
      if (!A.golden) {
        toast('warning', 'กรุณาเลือก จำเป็น / ไม่จำเป็น ก่อน');
        return;
      }
      if (A.golden === 'จำเป็น' && (!A.physical.length || !A.chemical.length || !A.personnel.length || !A.found)) {
        toast('warning', 'กรุณาประเมินให้ครบ: กายภาพ เคมี บุคคล และเหตุการณ์ที่อาจก่อการปนเปื้อน (พบ/ไม่พบ)');
        return;
      }
    }
    if (decision === 'approved' && roleKey === 'safety') {
      if (!A.needed) {
        toast('warning', 'กรุณาเลือก จำเป็น / ไม่จำเป็น ก่อน');
        return;
      }
      if (A.needed === 'จำเป็น' && !A.found) {
        toast('warning', 'กรุณาเลือกเหตุการณ์ที่อาจก่อให้เกิดความไม่ปลอดภัย (พบ/ไม่พบ)');
        return;
      }
    }
    const slot = {
      status: decision, name: form.name.trim(), date: form.date, note: form.note.trim(),
    };
    if (roleKey === 'qaRisk') slot.riskLevel = form.riskLevel;
    if (roleKey === 'safety') slot.goldenRules = A.needed === 'ไม่จำเป็น' ? Array(10).fill(false) : [...form.goldenRules];
    if (roleKey === 'deptManager') slot.assess = { riskNature: A.riskNature };
    if (roleKey === 'qaRisk' && A.golden === 'ไม่จำเป็น') slot.assess = { golden: A.golden, physical: [], chemical: [], chemicalOther: '', personnel: [], found: '', detail: '', fixWhen: '', fixMethod: '' };
    else if (roleKey === 'qaRisk') slot.assess = { physical: A.physical, chemical: A.chemical, chemicalOther: A.chemicalOther.trim(), personnel: A.personnel, found: A.found, detail: A.detail.trim(), fixWhen: A.fixWhen, fixMethod: A.fixMethod.trim(), golden: A.golden };
    if (roleKey === 'safety' && A.needed === 'ไม่จำเป็น') slot.assess = { needed: A.needed, found: '', detail: '', fixWhen: '', fixMethod: '' };
    else if (roleKey === 'safety') slot.assess = { needed: A.needed, found: A.found, detail: A.detail.trim(), fixWhen: A.fixWhen, fixMethod: A.fixMethod.trim() };
    onSubmit(roleKey, slot);
    if (decision === 'approved') {   // move on to the next step in the sequence (useful for admin, who can do every step)
      const i = APPROVAL_ROLES.findIndex(r => r.key === roleKey);
      const nx = APPROVAL_ROLES[i + 1];
      if (nx && allowed.includes(nx.key)) setRoleKey(nx.key);
    }
  };

  const role = APPROVAL_ROLES.find(r => r.key === roleKey);

  // If the logged-in user has no allowed steps → show a notice instead of the form.
  if (!currentUser || allowed.length === 0) {
    return (
      <Modal open={true} onClose={onClose} title={'อนุมัติงานซ่อม · ' + (request.id || '')}
             footer={<button className="btn btn-ghost" onClick={onClose}>ปิด</button>}>
        <div className="flex flex-col gap-3">
          <div className="rounded-xl px-4 py-3" style={{
            background: 'rgba(255,154,75,0.12)', border: '1px solid rgba(255,154,75,0.4)', color: '#ffd580',
          }}>
            {currentUser
              ? <>บัญชี <b>{currentUser.name}</b> ({currentUser.role}) ไม่มีสิทธิ์อนุมัติใบงานนี้</>
              : <>ต้องเข้าสู่ระบบเป็น QA/Safety ก่อนจึงอนุมัติได้</>}
          </div>
          {!currentUser && window.__requestLogin && (
            <button className="btn btn-primary" onClick={() => { onClose(); window.__requestLogin('กรุณาเข้าสู่ระบบเพื่ออนุมัติ'); }}>
              <Icon name="user" size={14} /> เข้าสู่ระบบ
            </button>
          )}
        </div>
      </Modal>
    );
  }

  const isLockedRole = (key) => !allowed.includes(key) || !!blockingRole(request, key);

  return (
    <Modal open={true} onClose={onClose}
           title={'อนุมัติงานซ่อม · ' + (request.id || '')}
           footer={
             <>
               <button className="btn btn-ghost" onClick={onClose}>ปิด</button>
               <button className="btn btn-danger" onClick={() => submit('rejected')}>
                 <Icon name="close" size={14} /> ปฏิเสธ
               </button>
               <button className="btn btn-good" onClick={() => submit('approved')}>
                 <Icon name="check" size={14} /> อนุมัติ
               </button>
             </>
           }>
      <div className="flex flex-col gap-4">
        <div className="rounded-xl px-3 py-2" style={{
          background: 'rgba(52,227,165,0.10)', border: '1px solid rgba(52,227,165,0.30)',
          fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: 8,
        }}>
          <Icon name="user" size={14} />
          <span>เข้าสู่ระบบในนาม <b>{currentUser.name}</b> · บทบาท {currentUser.role}</span>
        </div>
        <ApprovalRequestSummary request={request} />
        <div>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 6 }}>เลือกบทบาทที่อนุมัติ</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-dim)', marginBottom: 8 }}>
            ลำดับอนุมัติ (หลังช่างประเมินแนวทางซ่อมแล้ว): QA และ Safety ประเมินความเสี่ยง (ใครก่อนก็ได้) → QA อนุมัติซ่อม
            {nextApprovalRole(request) && <> · <b>ถึงคิว: {nextApprovalRole(request).label}</b></>}
          </div>
          <div className="flex gap-2 flex-wrap">
            {APPROVAL_ROLES.map(r => {
              const s = request.approvals?.[r.key]?.status || 'pending';
              const active = r.key === roleKey;
              const locked = isLockedRole(r.key);
              return (
                <button key={r.key} type="button"
                        disabled={locked}
                        onClick={() => !locked && setRoleKey(r.key)}
                        className="btn btn-sm"
                        title={!allowed.includes(r.key) ? 'บัญชีของคุณไม่มีสิทธิ์ขั้นนี้' : (blockingRole(request, r.key) ? 'ต้องรอ ' + blockingRole(request, r.key).label + ' ก่อน' : '')}
                        style={{
                          ...(active ? { background: r.accent, color: '#fff', border: 'none' } : {}),
                          ...(locked ? { opacity: 0.4, cursor: 'not-allowed' } : {}),
                        }}>
                  {r.short}
                  {s === 'approved' && <span style={{ marginLeft: 4 }}>✓</span>}
                  {s === 'rejected' && <span style={{ marginLeft: 4 }}>✕</span>}
                  {locked && <span style={{ marginLeft: 4 }}>🔒</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <Field label={'ชื่อ ' + role.label} required hint="ใช้ชื่อจากบัญชีที่เข้าระบบ — แก้ได้ถ้าจำเป็น">
            <input className="input" value={form.name} onChange={e => set('name', e.target.value)} placeholder="ชื่อ-สกุล" />
          </Field>
          <Field label="วันที่อนุมัติ">
            <input type="date" className="input" value={form.date} onChange={e => set('date', e.target.value)} />
          </Field>
        </div>

        {roleKey === 'deptManager' && (
          <Field label="1. ลักษณะความเสี่ยง (เลือกได้มากกว่า 1)">
            <div className="glass-soft rounded-xl p-3 flex flex-col gap-2">
              {RISK_NATURE.map(o => (
                <label key={o.v} className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.assess.riskNature.includes(o.v)}
                         onChange={() => toggleA('riskNature', o.v)} style={{ marginTop: 3, accentColor: '#34e3a5' }} />
                  <span style={{ fontSize: '0.85rem', lineHeight: 1.4 }}>{o.label}</span>
                </label>
              ))}
            </div>
          </Field>
        )}

        {roleKey === 'qaRisk' && (
          <div className="flex flex-col gap-4">
            <Field label="ต้องประเมินความเสี่ยง / 10 Golden Rules หรือไม่" required hint="เลือก 'ไม่จำเป็น' = ไม่ต้องกรอกข้อ 2–6 · เลือก 'จำเป็น' = ต้องประเมินให้ครบ">
              <div className="flex gap-2">
                {['จำเป็น', 'ไม่จำเป็น'].map(o => (
                  <button key={o} type="button" className="btn btn-sm" onClick={() => setA('golden', o)}
                          style={form.assess.golden === o ? { background: o === 'จำเป็น' ? '#b3173f' : '#0a6e2c', color: '#fff', border: 'none' } : {}}>
                    {form.assess.golden === o ? '☑ ' : '☐ '}{o}
                  </button>
                ))}
              </div>
            </Field>
            {form.assess.golden === 'จำเป็น' && (<>
            {[['2. การป้องกันการปนเปื้อนทางด้านกายภาพ', 'physical', PHYSICAL_OPTS],
              ['3. การป้องกันการปนเปื้อนทางด้านเคมี (มีการใช้สารเคมี)', 'chemical', CHEMICAL_OPTS],
              ['4. การป้องกันด้านบุคคล', 'personnel', PERSONNEL_OPTS]].map(([label, k, opts]) => (
              <Field key={k} label={label} required>
                <div className="glass-soft rounded-xl p-3 flex flex-col gap-2">
                  {opts.map(o => (
                    <label key={o} className="flex items-start gap-2 cursor-pointer">
                      <input type="checkbox" checked={form.assess[k].includes(o)} onChange={() => toggleA(k, o)}
                             style={{ marginTop: 3, accentColor: '#34e3a5' }} />
                      <span style={{ fontSize: '0.85rem', lineHeight: 1.4 }}>{o}</span>
                    </label>
                  ))}
                  {k === 'chemical' && form.assess.chemical.includes('สารเคมีอื่นๆ') && (
                    <input className="input" placeholder="ระบุสารเคมีอื่นๆ" value={form.assess.chemicalOther}
                           onChange={e => setA('chemicalOther', e.target.value)} />
                  )}
                </div>
              </Field>
            ))}
            <Field label="5. เหตุการณ์ที่อาจก่อให้เกิดการปนเปื้อนในระหว่างการซ่อม" required>
              <div className="flex gap-2 mb-2">
                {['พบ', 'ไม่พบ'].map(o => (
                  <button key={o} type="button" className="btn btn-sm" onClick={() => setA('found', o)}
                          style={form.assess.found === o ? { background: o === 'พบ' ? '#b3173f' : '#0a6e2c', color: '#fff', border: 'none' } : {}}>{o}</button>
                ))}
              </div>
              <textarea className="textarea" style={{ minHeight: 50 }} placeholder="รายละเอียดเหตุการณ์ที่พบ (ถ้ามี)"
                        value={form.assess.detail} onChange={e => setA('detail', e.target.value)} />
            </Field>
            <Field label="6. ตรวจสอบ / แก้ไขสิ่งที่พบ">
              <div className="flex gap-2 mb-2">
                {FIX_WHEN.map(o => (
                  <button key={o} type="button" className="btn btn-sm" onClick={() => setA('fixWhen', form.assess.fixWhen === o ? '' : o)}
                          style={form.assess.fixWhen === o ? { background: '#6c8cff', color: '#fff', border: 'none' } : {}}>{o}</button>
                ))}
              </div>
              <input className="input" placeholder="วิธีการแก้ไข" value={form.assess.fixMethod}
                     onChange={e => setA('fixMethod', e.target.value)} />
            </Field>
            </>)}
          </div>
        )}

        {roleKey === 'safety' && (
          <div className="flex flex-col gap-4">
            <Field label="ต้องประเมินความเสี่ยงต่อผู้ปฏิบัติงานหรือไม่" required hint="เลือก 'ไม่จำเป็น' = ไม่ต้องกรอกข้อ 5–6 และ 10 Golden Rules · เลือก 'จำเป็น' = ต้องประเมินให้ครบ">
              <div className="flex gap-2">
                {['จำเป็น', 'ไม่จำเป็น'].map(o => (
                  <button key={o} type="button" className="btn btn-sm" onClick={() => setA('needed', o)}
                          style={form.assess.needed === o ? { background: o === 'จำเป็น' ? '#b3173f' : '#0a6e2c', color: '#fff', border: 'none' } : {}}>
                    {form.assess.needed === o ? '☑ ' : '☐ '}{o}
                  </button>
                ))}
              </div>
            </Field>
            {form.assess.needed === 'จำเป็น' && (<>
            <Field label="5. เหตุการณ์ที่อาจก่อให้เกิดความไม่ปลอดภัยต่อผู้ปฏิบัติงาน" required>
              <div className="flex gap-2 mb-2">
                {['พบ', 'ไม่พบ'].map(o => (
                  <button key={o} type="button" className="btn btn-sm" onClick={() => setA('found', o)}
                          style={form.assess.found === o ? { background: o === 'พบ' ? '#b3173f' : '#0a6e2c', color: '#fff', border: 'none' } : {}}>{o}</button>
                ))}
              </div>
              <textarea className="textarea" style={{ minHeight: 50 }} placeholder="รายละเอียดเหตุการณ์ที่พบ (ถ้ามี)"
                        value={form.assess.detail} onChange={e => setA('detail', e.target.value)} />
            </Field>
            <Field label="6. ตรวจสอบ / แก้ไขสิ่งที่พบ">
              <div className="flex gap-2 mb-2">
                {FIX_WHEN.map(o => (
                  <button key={o} type="button" className="btn btn-sm" onClick={() => setA('fixWhen', form.assess.fixWhen === o ? '' : o)}
                          style={form.assess.fixWhen === o ? { background: '#6c8cff', color: '#fff', border: 'none' } : {}}>{o}</button>
                ))}
              </div>
              <input className="input" placeholder="วิธีการแก้ไข" value={form.assess.fixMethod}
                     onChange={e => setA('fixMethod', e.target.value)} />
            </Field>
            </>)}
          </div>
        )}

        {roleKey === 'qaRisk' && (
          <Field label="ระดับความเสี่ยง">
            <div className="flex gap-2">
              {RISK_LEVELS.map(r => (
                <button key={r.value} type="button"
                        onClick={() => set('riskLevel', r.value)}
                        className="btn btn-sm"
                        style={form.riskLevel === r.value ? { background: r.fg, color: '#fff', border: 'none' } : {}}>
                  {r.label}
                </button>
              ))}
            </div>
          </Field>
        )}

        {roleKey === 'safety' && form.assess.needed === 'จำเป็น' && (
          <Field label="ตรวจสอบ 10 Golden Rules">
            <div className="glass-soft rounded-xl p-3 flex flex-col gap-2" style={{ maxHeight: 240, overflowY: 'auto' }}>
              {GOLDEN_RULES.map((rule, i) => (
                <label key={i} className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.goldenRules[i]}
                         onChange={e => set('goldenRules', form.goldenRules.map((v, j) => j === i ? e.target.checked : v))}
                         style={{ marginTop: 3, accentColor: '#34e3a5' }} />
                  <span style={{ fontSize: '0.85rem', lineHeight: 1.4 }}>{rule}</span>
                </label>
              ))}
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', marginTop: 4 }}>
              ทำเครื่องหมายข้อที่เกี่ยวข้อง/ผ่านการตรวจสอบ
            </div>
          </Field>
        )}

        <Field label="หมายเหตุ (ไม่บังคับ)">
          <textarea className="textarea" value={form.note} onChange={e => set('note', e.target.value)}
                    placeholder="เงื่อนไข / ข้อสังเกต / เหตุผลที่ปฏิเสธ..." style={{ minHeight: 60 }} />
        </Field>
      </div>
    </Modal>
  );
};

// Apply an approval decision and compute the new request.status
// (called from page-repair-tracking.jsx).
function applyApproval(request, roleKey, slot) {
  const next = { ...request };
  next.approvals = {
    ...emptyApprovals(),
    ...(request.approvals && !request.approvals.legacy ? request.approvals : {}),
    [roleKey]: slot,
  };
  if (slot.status === 'rejected') {
    next.status = 'ถูกปฏิเสธ';
  } else if (isFullyApproved(next)) {
    // Only auto-advance if the request was still waiting for approvals
    if (request.status === 'รออนุมัติ' || request.status === 'ถูกปฏิเสธ') {
      next.status = 'รอรับงาน';
    }
  } else {
    if (request.status === 'ถูกปฏิเสธ' || !request.status) next.status = 'รออนุมัติ';
  }
  return next;
}

// ===== ตรวจรับงานหลังช่างซ่อมเสร็จ: ผู้แจ้งซ่อม / QA / Safety ต้องตรวจรับครบ จึงเป็น "ซ่อมเสร็จ" =====
const ACCEPT_ROLES = [
  { key: 'reporter', label: 'เจ้าของพื้นที่ / ผู้แจ้งซ่อม', short: 'เจ้าของพื้นที่' },
  { key: 'qa',       label: 'QA',          short: 'QA' },
  { key: 'safety',   label: 'Safety',      short: 'Safety' },
  { key: 'manager',  label: 'ผจก.ซ่อมบำรุง', short: 'ผจก.ซ่อมบำรุง' },
  { key: 'coo',      label: 'COO',         short: 'COO' },   // ตรวจรับเป็นขั้นสุดท้าย หลังขั้นอื่นครบ
];
const emptyAcceptance = () => ({ reporter: { status: 'pending' }, qa: { status: 'pending' }, safety: { status: 'pending' }, manager: { status: 'pending' }, coo: { status: 'pending' } });
function acceptanceProgress(r) {
  const a = (r && r.acceptance) || {};
  return { accepted: ACCEPT_ROLES.filter(x => a[x.key] && a[x.key].status === 'accepted').length, total: ACCEPT_ROLES.length };
}
// บัญชี QA / Safety จริงบางบัญชีตั้งบทบาทเป็น Admin แต่อยู่แผนก QA/QC หรือ Safety → นับเป็น QA / Safety ด้วย
const userDept = (u) => String((u && u.department) || (window.__deptOf && u ? window.__deptOf(u.username) : '') || '');
const isQaUser = (u) => !!u && (u.role === 'QA' || (u.role === 'Admin' && /qa|qc|คุณภาพ|quality/i.test(userDept(u))));
const isSafetyUser = (u) => !!u && (u.role === 'Safety' || (u.role === 'Admin' && /safety|she|ความปลอดภัย/i.test(userDept(u))));
const isAcceptUser = (u) => !!u && (u.role === 'Reporter' || isQaUser(u) || isSafetyUser(u) || u.role === 'COO' || (typeof canVerify === 'function' && canVerify(u)));
// ช่องตรวจรับที่ user คนนี้ทำได้ — เฉพาะผู้ที่ล็อกอินและเกี่ยวข้องเท่านั้น (ผู้แจ้งซ่อมของพื้นที่นั้น / QA / Safety)
function acceptSlots(user, r) {
  if (!user || !r || r.status !== 'รอตรวจรับงาน') return [];
  const a = r.acceptance || emptyAcceptance();
  const pend = ACCEPT_ROLES.filter(x => x.key !== 'coo' && !(a[x.key] && a[x.key].status === 'accepted'));   // COO ตรวจรับผ่านปุ่มของ COO หลังขั้นอื่นครบ
  const sn = (t) => String(t || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ)\s*/, '').split(/\s+/)[0];
  return pend.filter(x =>
    (x.key === 'manager' && typeof canVerify === 'function' && canVerify(user)) ||
    (x.key === 'qa' && isQaUser(user)) ||
    (x.key === 'safety' && isSafetyUser(user)) ||
    (x.key === 'reporter' && (
      (user.role === 'Reporter' && ((window.__reporterAreas && window.__reporterAreas.includes(r.area)) || (r.reporter && sn(r.reporter) === sn(user.name)))) ||
      // เจ้าของพื้นที่ที่ระบุในใบ / ผู้เขียนใบแจ้งซ่อมเอง (ทุกบทบาท) ตรวจรับได้
      (r.areaOwnerUser && String(r.areaOwnerUser).toLowerCase() === String(user.username || '').toLowerCase()) ||
      (r.reporter && sn(user.name) && sn(r.reporter) === sn(user.name)))));
}
function startAcceptance(x) {
  return { ...x, status: 'รอตรวจรับงาน', closedAt: new Date().toISOString(), acceptance: emptyAcceptance(), acceptReject: null };
}
function applyAcceptance(r, key, ok, note, user, checks) {
  const meta = ACCEPT_ROLES.find(x => x.key === key);
  const now = new Date().toISOString();
  if (!ok) return { ...r, status: 'กำลังดำเนินการ', acceptance: emptyAcceptance(), acceptReject: { by: meta.label, name: (user && user.name) || '', note: note || '', at: now } };
  const acc = { ...(r.acceptance || emptyAcceptance()), [key]: { status: 'accepted', name: (user && user.name) || '', note: note || '', at: now, ...(checks ? { checks } : {}) } };
  const all = ACCEPT_ROLES.every(x => acc[x.key] && acc[x.key].status === 'accepted');
  // ผจก.ซ่อมบำรุง ตรวจรับ → ลายเซ็นขึ้นในช่อง ผจก.ซ่อมบำรุง/วิศวกรรม ของใบแจ้งซ่อมด้วย
  const vf = (key === 'manager' && !r.verify && user) ? { verify: { by: user.username, name: user.name || '', at: now } } : {};
  return all ? { ...r, ...vf, acceptance: acc, status: 'ซ่อมเสร็จ', completedAt: now } : { ...r, ...vf, acceptance: acc };
}

// ---- เมนู 'อนุมัติซ่อม' สำหรับ QA : QA กดอนุมัติซ่อมหลัง QA + Safety ประเมินครบ แล้วงานจึงไปที่ช่าง ----
function PageQaApprove({ db, setDb, currentUser }) {
  const [approving, setApproving] = React.useState(null);
  const reqs = (db && db.repairRequests) || [];
  const pending = reqs.filter(r => awaitingApproval(r));
  const waiting = pending.filter(r => { const n = nextApprovalRole(r); return n && n.key === 'qaApprove'; });
  const earlier = pending.filter(r => { const n = nextApprovalRole(r); return n && n.key !== 'qaApprove'; });
  const recent = reqs.filter(r => r.approvals && r.approvals.qaApprove && r.approvals.qaApprove.status === 'approved')
    .sort((a, b) => String(b.approvals.qaApprove.date || '').localeCompare(String(a.approvals.qaApprove.date || ''))).slice(0, 10);
  const onSubmit = (roleKey, slot) => {
    if (!approving) return;
    const next = applyApproval(approving, roleKey, slot);
    setDb(prev => ({ ...prev, repairRequests: prev.repairRequests.map(r => r.id === next.id ? next : r) }));
    toast('success', slot.status === 'approved' ? 'อนุมัติเรียบร้อย' : 'บันทึกการปฏิเสธแล้ว');
    setApproving(slot.status === 'rejected' || isFullyApproved(next) ? null : next);
  };
  const open = (r) => { if (!currentUser) { window.__requestLogin && window.__requestLogin('กรุณาเข้าสู่ระบบเพื่ออนุมัติซ่อม'); return; } setApproving(r); };
  const Item = ({ r, action }) => (
    <div className="glass-soft rounded-xl p-3 flex flex-wrap items-center gap-3">
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontWeight: 700 }}>{r.id} · {r.machineId} {r.machineName}</div>
        <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>{r.symptom}</div>
        <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>ผู้แจ้ง {r.reporter || '-'} · พื้นที่ {r.area || '-'}{r.assignee ? ' · ช่าง ' + r.assignee : ''}</div>
      </div>
      <ApprovalDots request={r} />
      {action}
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="glass rounded-3xl p-5">
        <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>อนุมัติซ่อม (QA)</div>
        <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)', marginTop: 2 }}>เมื่อ QA และ Safety ประเมินความเสี่ยงครบแล้ว QA กดอนุมัติซ่อมที่นี่ จากนั้นระบบจะแจ้งช่างที่รับผิดชอบให้เข้าซ่อม</div>
      </div>
      <div className="glass rounded-3xl p-5 flex flex-col gap-2">
        <div style={{ fontWeight: 700 }}>รอ QA อนุมัติซ่อม <span className="tag tag-warn">{waiting.length}</span></div>
        {waiting.length === 0 && <div style={{ color: 'var(--ink-faint)', fontSize: '0.85rem' }}>ไม่มีใบงานที่รออนุมัติซ่อม</div>}
        {waiting.map(r => <Item key={r.id} r={r} action={<button className="btn btn-primary btn-sm" onClick={() => open(r)}>อนุมัติซ่อม</button>} />)}
      </div>
      {earlier.length > 0 && (
        <div className="glass rounded-3xl p-5 flex flex-col gap-2">
          <div style={{ fontWeight: 700 }}>ยังรอขั้นก่อนหน้า (QA / Safety ประเมินความเสี่ยง) <span className="tag">{earlier.length}</span></div>
          {earlier.map(r => <Item key={r.id} r={r} action={<span style={{ fontSize: '0.75rem', color: 'var(--ink-faint)' }}>รอ {(nextApprovalRole(r) || {}).label}</span>} />)}
        </div>
      )}
      {recent.length > 0 && (
        <div className="glass rounded-3xl p-5 flex flex-col gap-2">
          <div style={{ fontWeight: 700 }}>อนุมัติซ่อมแล้วล่าสุด</div>
          {recent.map(r => <Item key={r.id} r={r} action={<span style={{ fontSize: '0.75rem', color: '#34e3a5' }}>{r.approvals.qaApprove.name} · {r.approvals.qaApprove.date}</span>} />)}
        </div>
      )}
      {approving && <ApprovalDialog request={approving} currentUser={currentUser} onClose={() => setApproving(null)} onSubmit={onSubmit} />}
    </div>
  );
}

// ---- เมนู 'งานของฉัน' สำหรับ QA / Safety : รวมใบงานที่รอให้ฉันประเมินความเสี่ยง / อนุมัติ / ตรวจรับงาน ----
const isReviewer = (u) => !!u && (isQaUser(u) || isSafetyUser(u));
function reviewerTasks(db, u) {
  const reqs = (db && db.repairRequests) || [];
  const keys = [];
  if (isQaUser(u)) keys.push('qaRisk');   // อนุมัติซ่อมเป็นของ COO
  if (isSafetyUser(u)) keys.push('safety');
  const labelOf = (k) => (APPROVAL_ROLES.find(x => x.key === k) || {}).label || k;
  const risk = [], accept = [];
  reqs.forEach(r => {
    if (awaitingApproval(r)) {
      const k = keys.find(key => stepStatus(r, key) !== 'approved' && !blockingRole(r, key));
      if (k) risk.push({ r, key: k, label: labelOf(k) });
    }
    if (r.status === 'รอตรวจรับงาน' && acceptSlots(u, r).length > 0) accept.push({ r });
  });
  return { risk, accept };
}
// ---- เมนู 'ใบแจ้งซ่อมของฉัน' : ทุก User ดูใบแจ้งซ่อมที่ตัวเองเขียน ว่าอยู่สถานะไหนบ้าง (กดช่องจำนวนเพื่อดูรายละเอียด) ----
function PageMyRequests({ db, nav, currentUser, requestLogin }) {
  const [open, setOpen] = React.useState(null);
  if (!currentUser) {
    return (
      <Card title="ใบแจ้งซ่อมของฉัน">
        <Empty icon="shield" title="กรุณาเข้าสู่ระบบ" sub="เพื่อดูใบแจ้งซ่อมที่คุณเขียน" />
        {requestLogin && (<div className="flex justify-center"><button className="btn btn-primary" onClick={() => requestLogin('กรุณาเข้าสู่ระบบเพื่อดูใบแจ้งซ่อมของฉัน')}><Icon name="user" size={14} /> เข้าสู่ระบบ</button></div>)}
      </Card>
    );
  }
  const strip = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ|Mr\.?|Mrs\.?|Ms\.?)\s*/i, '').trim();
  const first = (x) => strip(x).split(/\s+/)[0];
  const me = String(currentUser.name || '').trim();
  const mine = (db.repairRequests || []).filter(r => r && r.reporter && (r.reporter === me || (first(r.reporter) && first(r.reporter) === first(me))))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id)));
  const GROUPS = [
    { k: 'assess', label: 'รอช่างประเมินหน้างาน', c: '#6cb8ff', hint: 'มอบหมายช่างแล้ว รอช่างตรวจเช็คและประเมิน' },
    { k: 'risk', label: 'รอ QA / Safety ประเมิน', c: '#c28bff', hint: 'ช่างประเมินแล้ว รอ QA / Safety ประเมินความเสี่ยง' },
    { k: 'approve', label: 'รออนุมัติซ่อม', c: '#1fa463', hint: 'ประเมินความเสี่ยงครบแล้ว รอ QA อนุมัติซ่อม' },
    { k: 'reject', label: 'ถูกปฏิเสธ', c: '#ff5a7a', hint: 'ถูกปฏิเสธจากผู้อนุมัติ' },
    { k: 'accept', label: 'รอรับงาน', c: '#ffc04b', hint: 'อนุมัติแล้ว รอช่างเข้าซ่อม' },
    { k: 'doing', label: 'อยู่ระหว่างดำเนินการ', c: '#6cb8ff', hint: 'ช่างกำลังซ่อม / รอผู้รับเหมา / รอ PO / รอใบเสนอราคา' },
    { k: 'parts', label: 'รออะไหล่', c: '#ff9e4b', hint: 'รออะไหล่ / ผู้รับเหมาภายนอก' },
    { k: 'wait', label: 'รอตรวจรับงาน', c: '#b48cff', hint: 'ช่างซ่อมเสร็จแล้ว รอตรวจรับงาน' },
    { k: 'done', label: 'ซ่อมเสร็จ', c: '#34e3a5', hint: 'งานปิดสมบูรณ์' },
    { k: 'cancel', label: 'ยกเลิก', c: '#9ab0d6', hint: 'ยกเลิกใบงาน' },
  ];
  const groupOf = (r) => {
    const st = r.status === 'รอมอบหมาย' ? 'รอประเมิน' : r.status;
    if (st === 'รอประเมิน') return 'assess';
    if (st === 'รออนุมัติ') { const n = window.nextApprovalRole ? window.nextApprovalRole(r) : null; return n && n.key === 'qaApprove' ? 'approve' : 'risk'; }
    if (st === 'ถูกปฏิเสธ') return 'reject';
    if (st === 'รอรับงาน') return 'accept';
    if (st === 'กำลังดำเนินการ') return 'doing';
    if (st === 'รออะไหล่') return 'parts';
    if (st === 'รอตรวจรับงาน') return 'wait';
    if (st === 'ซ่อมเสร็จ') return 'done';
    if (st === 'ยกเลิก') return 'cancel';
    return 'accept';
  };
  const by = {}; GROUPS.forEach(g => { by[g.k] = []; });
  mine.forEach(r => { by[groupOf(r)].push(r); });
  const waitTxt = (r) => {
    const p = [];
    if (r.contractStatus) p.push('ผู้รับเหมา: ' + r.contractStatus);
    if (r.workStatus) p.push('ช่าง: ' + r.workStatus);
    if (r.status === 'รออะไหล่' && r.workStatus !== 'รอของ') p.push('รอของ / อะไหล่');
    return p.join(' · ');
  };
  const openDetail = (r) => { try { localStorage.setItem('mifs.track.open', String(r.id)); } catch (e) {} if (nav) nav('repair-track'); };
  const cur = GROUPS.find(g => g.k === open);
  return (
    <div className="flex flex-col gap-4">
      <div className="glass rounded-3xl p-5">
        <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>ใบแจ้งซ่อมของฉัน</div>
        <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)', marginTop: 2 }}>ใบแจ้งซ่อมที่คุณเขียน · ทั้งหมด {mine.length} ใบ · กดช่องเพื่อดูรายละเอียด</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 12 }}>
        {GROUPS.map(g => (
          <button key={g.k} type="button" className="glass rounded-3xl p-4" onClick={() => setOpen(open === g.k ? null : g.k)}
                  style={{ textAlign: 'left', cursor: 'pointer', color: 'inherit', opacity: by[g.k].length ? 1 : 0.55, border: open === g.k ? '2px solid ' + g.c : '2px solid transparent' }}>
            <div style={{ fontSize: '2rem', fontWeight: 800, color: g.c, lineHeight: 1 }}>{by[g.k].length}</div>
            <div style={{ fontWeight: 700, marginTop: 8, fontSize: '0.92rem' }}>{g.label}</div>
          </button>
        ))}
      </div>
      {cur && (
        <div className="glass rounded-3xl p-5 flex flex-col gap-2">
          <div style={{ fontWeight: 700 }}>{cur.label} <span className="tag tag-warn">{by[cur.k].length}</span></div>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>{cur.hint}</div>
          {by[cur.k].length === 0 && <div style={{ color: 'var(--ink-faint)', fontSize: '0.85rem' }}>ไม่มีใบแจ้งซ่อมในสถานะนี้</div>}
          {by[cur.k].map(r => (
            <div key={r.id} className="glass-soft rounded-xl p-3" style={{ cursor: 'pointer' }} onClick={() => openDetail(r)} title="แตะเพื่อดูรายละเอียด">
              <div style={{ fontWeight: 700 }}>{r.id} · {r.machineId} {r.machineName}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>{r.symptom}</div>
              <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>แจ้ง {fmtDate(r.date)} {r.time || ''} · พื้นที่ {r.area || '-'} · ช่าง {r.assignee || 'ยังไม่มอบหมาย'}{r.eta ? ' · คาดเสร็จ ' + fmtDate(r.eta) : ''}</div>
              {waitTxt(r) && <div style={{ fontSize: '0.78rem', fontWeight: 700, color: cur.c }}>กำลังรอ: {waitTxt(r)}</div>}
              {r.status === 'รอตรวจรับงาน' && acceptSlots(currentUser, r).length > 0 && <div style={{ marginTop: 6 }}><button className="btn btn-primary btn-sm" onClick={(e) => { e.stopPropagation(); openDetail(r); }}><Icon name="check" size={14} /> ตรวจรับงาน</button></div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
window.PageMyRequests = PageMyRequests;

// ---- เมนู 'รายการที่ต้องอนุมัติ' สำหรับ COO : อนุมัติซ่อม / อนุมัติปิดงานซ่อม (กดช่องจำนวนเพื่อดูรายละเอียด) ----
// พร้อมให้ COO ตรวจรับปิดงานหรือยัง: เจ้าของพื้นที่ / QA / Safety / ผจก.ซ่อมบำรุง ตรวจรับครบก่อน
function cooCloseReady(r) {
  if (!r || r.status !== 'รอตรวจรับงาน') return false;
  const a = r.acceptance || {};
  return ACCEPT_ROLES.filter(x => x.key !== 'coo').every(x => a[x.key] && a[x.key].status === 'accepted') && !(a.coo && a.coo.status === 'accepted');
}
window.cooCloseReady = cooCloseReady;
// COO กดอนุมัติ / ไม่อนุมัติ (ไม่อนุมัติต้องระบุเหตุผล) — ใช้ในหน้ารายละเอียดใบแจ้งซ่อม
async function cooDecide(r, kind, ok, currentUser, setDb) {
  const Sw = window.Swal;
  const label = kind === 'repair' ? 'อนุมัติซ่อม' : 'อนุมัติปิดงานซ่อม';
  let note = '';
  if (ok) {
    const res = await Sw.fire({ title: label + '?', html: '<b>' + r.id + '</b> ' + (r.machineId || '') + ' ' + (r.machineName || ''), icon: 'question', showCancelButton: true, confirmButtonText: 'อนุมัติ', cancelButtonText: 'ยกเลิก' });
    if (!res.isConfirmed) return false;
  } else {
    const res = await Sw.fire({ title: 'ไม่อนุมัติ — ' + r.id, text: kind === 'repair' ? 'ใบนี้จะถูกปฏิเสธและส่งกลับ' : 'ใบนี้จะถูกส่งกลับให้ช่างดำเนินการต่อ', input: 'textarea', inputPlaceholder: 'ระบุเหตุผลที่ไม่อนุมัติ (จำเป็น)', showCancelButton: true, confirmButtonText: 'ยืนยันไม่อนุมัติ', cancelButtonText: 'ยกเลิก', confirmButtonColor: '#d6335a', inputValidator: (x) => (!x || !String(x).trim() ? 'กรุณาระบุเหตุผล' : undefined) });
    if (!res.isConfirmed) return false;
    note = String(res.value || '').trim();
  }
  const nowIso = new Date().toISOString();
  const me = (currentUser && currentUser.name) || 'COO';
  let next;
  if (kind === 'repair') {
    next = applyApproval(r, 'qaApprove', { status: ok ? 'approved' : 'rejected', name: me, date: nowIso.slice(0, 10), note, by: 'COO' });
  } else {
    next = applyAcceptance(r, 'coo', ok, note, currentUser);   // อนุมัติ = ตรวจรับขั้นสุดท้าย → ซ่อมเสร็จ / ไม่อนุมัติ = ส่งกลับช่าง พร้อมเหตุผล
  }
  setDb(prev => ({ ...prev, repairRequests: prev.repairRequests.map(x => x.id === next.id ? next : x) }));
  if (window.toast) window.toast('success', ok ? 'อนุมัติเรียบร้อย' : 'บันทึกการไม่อนุมัติแล้ว');
  return true;
}
// ปุ่ม อนุมัติ / ไม่อนุมัติ ของ COO ในหน้ารายละเอียดใบแจ้งซ่อม (แสดงเฉพาะ COO และเฉพาะใบที่รอ COO อนุมัติ)
function CooDecideButtons({ r, currentUser, setDb, onDone }) {
  if (!r || !currentUser || currentUser.role !== 'COO') return null;
  const n = r.status === 'รออนุมัติ' && window.nextApprovalRole ? window.nextApprovalRole(r) : null;
  const kind = (n && n.key === 'qaApprove') ? 'repair' : (cooCloseReady(r) ? 'close' : null);
  if (!kind) return null;
  const go = async (ok) => { const done = await cooDecide(r, kind, ok, currentUser, setDb); if (done && onDone) onDone(); };
  return (
    <>
      <button className="btn btn-primary" onClick={() => go(true)}><Icon name="check" size={14} /> {kind === 'repair' ? 'อนุมัติซ่อม' : 'อนุมัติปิดงานซ่อม'}</button>
      <button className="btn" style={{ background: '#d6335a', color: '#fff', border: 'none' }} onClick={() => go(false)}><Icon name="close" size={14} /> ไม่อนุมัติ</button>
    </>
  );
}
window.CooDecideButtons = CooDecideButtons;

function PageCooApprove({ db, nav, currentUser }) {
  const [open, setOpen] = React.useState(null);
  const reqs = (db && db.repairRequests) || [];
  const repairList = reqs.filter(r => r && r.status === 'รออนุมัติ' && window.nextApprovalRole && (() => { const n = window.nextApprovalRole(r); return n && n.key === 'qaApprove'; })());
  const closeList = reqs.filter(r => cooCloseReady(r));
  const BOXES = [
    { k: 'repair', label: 'อนุมัติซ่อม', c: '#1fa463', hint: 'QA และ Safety ประเมินความเสี่ยงครบแล้ว รอ COO อนุมัติซ่อม', list: repairList },
    { k: 'close', label: 'อนุมัติปิดงานซ่อม', c: '#b48cff', hint: 'เจ้าของพื้นที่ / QA / Safety / ผจก.ซ่อมบำรุง ตรวจรับครบแล้ว รอ COO ตรวจรับ', list: closeList },
  ];
  const openDetail = (r) => { try { localStorage.setItem('mifs.track.open', String(r.id)); } catch (e) {} if (nav) nav('repair-track'); };
  const cur = BOXES.find(b => b.k === open);
  const prog = (r) => { const p = window.acceptanceProgress ? window.acceptanceProgress(r) : null; return p ? 'ตรวจรับแล้ว ' + p.accepted + '/' + p.total : ''; };
  return (
    <div className="flex flex-col gap-4">
      <div className="glass rounded-3xl p-5">
        <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>รายการที่ต้องอนุมัติ</div>
        <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)', marginTop: 2 }}>อนุมัติซ่อม และ อนุมัติปิดงานซ่อม · กดช่องเพื่อดูรายการ แล้วกดที่ใบงานเพื่อดูรายละเอียดก่อนอนุมัติ</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        {BOXES.map(b => (
          <button key={b.k} type="button" className="glass rounded-3xl p-5" onClick={() => setOpen(open === b.k ? null : b.k)}
                  style={{ textAlign: 'left', cursor: 'pointer', color: 'inherit', border: open === b.k ? '2px solid ' + b.c : '2px solid transparent' }}>
            <div style={{ fontSize: '2.2rem', fontWeight: 800, color: b.c, lineHeight: 1 }}>{b.list.length}</div>
            <div style={{ fontWeight: 700, marginTop: 8 }}>{b.label}</div>
            <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', marginTop: 4 }}>{open === b.k ? 'แตะเพื่อซ่อนรายละเอียด' : 'แตะเพื่อดูรายละเอียด'}</div>
          </button>
        ))}
      </div>
      {cur && (
        <div className="glass rounded-3xl p-5 flex flex-col gap-2">
          <div style={{ fontWeight: 700 }}>{cur.label} <span className="tag tag-warn">{cur.list.length}</span></div>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>{cur.hint}</div>
          {cur.list.length === 0 && <div style={{ color: 'var(--ink-faint)', fontSize: '0.85rem' }}>ไม่มีรายการที่รออนุมัติ</div>}
          {cur.list.map(r => (
            <div key={r.id} className="glass-soft rounded-xl p-3" style={{ cursor: 'pointer' }} onClick={() => openDetail(r)} title="แตะเพื่อดูรายละเอียด">
              <div style={{ fontWeight: 700 }}>{r.id} · {r.machineId} {r.machineName}</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>{r.symptom}</div>
              <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>ผู้แจ้ง {r.reporter || '-'} · พื้นที่ {r.area || '-'}{r.assignee ? ' · ช่าง ' + r.assignee : ''}{cur.k === 'close' && prog(r) ? ' · ' + prog(r) : ''}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
window.PageCooApprove = PageCooApprove;

function PageReviewerWork({ db, setDb, currentUser, nav }) {
  const [approving, setApproving] = React.useState(null);
  const [openBox, setOpenBox] = React.useState(null);   // null | risk | approve | accept — กดช่องจำนวนเพื่อดูรายละเอียด
  const t = isReviewer(currentUser) ? reviewerTasks(db, currentUser) : { risk: [], accept: [] };
  const riskList = t.risk.filter(x => x.key !== 'qaApprove');
  const approveList = t.risk.filter(x => x.key === 'qaApprove');
  const openDetail = (r) => { try { localStorage.setItem('mifs.track.open', String(r.id)); } catch (e) {} if (nav) nav('repair-track'); };
  const onSubmit = (roleKey, slot) => {
    if (!approving) return;
    const next = applyApproval(approving, roleKey, slot);
    setDb(prev => ({ ...prev, repairRequests: prev.repairRequests.map(r => r.id === next.id ? next : r) }));
    toast('success', slot.status === 'approved' ? 'อนุมัติเรียบร้อย' : 'บันทึกการปฏิเสธแล้ว');
    setApproving(slot.status === 'rejected' || isFullyApproved(next) ? null : next);
  };
  const Item = ({ r, action, note }) => (
    <div className="glass-soft rounded-xl p-3 flex flex-wrap items-center gap-3" style={{ cursor: 'pointer' }} onClick={() => openDetail(r)} title="แตะเพื่อดูรายละเอียด">
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontWeight: 700 }}>{r.id} · {r.machineId} {r.machineName}</div>
        <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>{r.symptom}</div>
        <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>ผู้แจ้ง {r.reporter || '-'} · พื้นที่ {r.area || '-'}{r.assignee ? ' · ช่าง ' + r.assignee : ''}{note ? ' · ' + note : ''}</div>
      </div>
      {action}
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="glass rounded-3xl p-5">
        <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>งานของฉัน</div>
        <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)', marginTop: 2 }}>ใบงานที่รอให้คุณประเมินความเสี่ยง / อนุมัติ / ตรวจรับงาน · แตะที่แถวเพื่อดูรายละเอียด</div>
        {!isReviewer(currentUser) && <div style={{ marginTop: 8, color: '#ffc04b', fontSize: '0.85rem' }}>เมนูนี้สำหรับ QA / Safety</div>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        {[
          { k: 'risk', label: 'รอประเมินความเสี่ยง', n: riskList.length, c: '#ffc04b' },
          { k: 'accept', label: 'รอตรวจรับงาน', n: t.accept.length, c: '#b48cff' },
        ].map(b => (
          <button key={b.k} type="button" className="glass rounded-3xl p-5" onClick={() => setOpenBox(openBox === b.k ? null : b.k)}
                  style={{ textAlign: 'left', cursor: 'pointer', border: openBox === b.k ? '2px solid ' + b.c : '2px solid transparent', color: 'inherit' }}>
            <div style={{ fontSize: '2.2rem', fontWeight: 800, color: b.c, lineHeight: 1 }}>{b.n}</div>
            <div style={{ fontWeight: 700, marginTop: 8 }}>{b.label}</div>
            <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', marginTop: 4 }}>{openBox === b.k ? 'แตะเพื่อซ่อนรายละเอียด' : 'แตะเพื่อดูรายละเอียด'}</div>
          </button>
        ))}
      </div>
      {openBox === 'risk' && (
        <div className="glass rounded-3xl p-5 flex flex-col gap-2">
          <div style={{ fontWeight: 700 }}>รอประเมินความเสี่ยง <span className="tag tag-warn">{riskList.length}</span></div>
          {riskList.length === 0 && <div style={{ color: 'var(--ink-faint)', fontSize: '0.85rem' }}>ไม่มีใบงานที่รอคุณ</div>}
          {riskList.map(x => <Item key={x.r.id} r={x.r} note={'รอ ' + x.label} action={<button className="btn btn-primary btn-sm" onClick={(e) => { e.stopPropagation(); setApproving(x.r); }}><Icon name="check" size={14} /> ประเมิน</button>} />)}
        </div>
      )}
      {openBox === 'approve' && (
        <div className="glass rounded-3xl p-5 flex flex-col gap-2">
          <div style={{ fontWeight: 700 }}>รออนุมัติซ่อม <span className="tag tag-warn">{approveList.length}</span></div>
          {approveList.length === 0 && <div style={{ color: 'var(--ink-faint)', fontSize: '0.85rem' }}>ไม่มีใบงานที่รออนุมัติซ่อม</div>}
          {approveList.map(x => <Item key={x.r.id} r={x.r} note="QA ประเมินและ Safety ประเมินครบแล้ว" action={<button className="btn btn-primary btn-sm" onClick={(e) => { e.stopPropagation(); setApproving(x.r); }}><Icon name="check" size={14} /> อนุมัติซ่อม</button>} />)}
        </div>
      )}
      {openBox === 'accept' && (
        <div className="glass rounded-3xl p-5 flex flex-col gap-2">
          <div style={{ fontWeight: 700 }}>รอตรวจรับงาน <span className="tag tag-warn">{t.accept.length}</span></div>
          {t.accept.length === 0 && <div style={{ color: 'var(--ink-faint)', fontSize: '0.85rem' }}>ไม่มีใบงานที่รอตรวจรับ</div>}
          {t.accept.map(x => <Item key={x.r.id} r={x.r} note="แตะเพื่อเปิดแล้วกด ตรวจรับงาน" />)}
        </div>
      )}
      {approving && <ApprovalDialog request={approving} currentUser={currentUser} onClose={() => setApproving(null)} onSubmit={onSubmit} />}
    </div>
  );
}

// ---- เมนู 'ทวนสอบงานซ่อม' : ผู้ทวนสอบกดตรวจสอบหลังช่างปิดงาน → ลายเซ็นขึ้นในช่อง ผจก.ซ่อมบำรุง/วิศวกรรม ของใบแจ้งซ่อม ----
const VERIFY_USERS = ['tech1'];
const canVerify = (u) => !!u && VERIFY_USERS.includes(String(u.username || '').toLowerCase());
const VERIFY_OPEN = ['รอตรวจรับงาน', 'ซ่อมเสร็จ'];   // หลังช่างปิดงานแล้ว
async function verifyJob(r, currentUser, setDb) {
  if (!currentUser) { window.__requestLogin && window.__requestLogin('กรุณาเข้าสู่ระบบเพื่อทวนสอบงานซ่อม'); return; }
  if (!canVerify(currentUser)) { toast('warning', 'บัญชีนี้ไม่มีสิทธิ์ทวนสอบงานซ่อม'); return; }
  if (!VERIFY_OPEN.includes(r.status)) { toast('warning', 'ทวนสอบได้หลังช่างปิดงานแล้วเท่านั้น'); return; }
  const res = await window.Swal.fire({ icon: 'question', title: 'ทวนสอบงานซ่อม ' + r.id,
    text: 'ยืนยันว่าตรวจสอบงานซ่อมนี้แล้ว ลายเซ็นของคุณจะขึ้นในช่อง ผจก.ซ่อมบำรุง/วิศวกรรม ของใบแจ้งซ่อม',
    showCancelButton: true, confirmButtonText: 'ตรวจสอบแล้ว', cancelButtonText: 'ยกเลิก' });
  if (!res.isConfirmed) return;
  const v = { by: currentUser.username, name: currentUser.name || '', at: new Date().toISOString() };
  setDb(prev => ({ ...prev, repairRequests: prev.repairRequests.map(x => x.id === r.id ? { ...x, verify: v } : x) }));
  toast('success', 'ทวนสอบเรียบร้อย');
}
window.verifyJob = verifyJob;
function PageVerify({ db, setDb, currentUser, nav }) {
  const openDetail = (r) => { try { localStorage.setItem('mifs.track.open', String(r.id)); } catch (e) {} if (nav) nav('repair-track'); };
  const reqs = (db && db.repairRequests) || [];
  const mine = canVerify(currentUser);
  const closedOf = (r) => String(r.closedAt || r.completedAt || r.repairedAt || r._updatedAt || '');
  const pending = reqs.filter(r => VERIFY_OPEN.includes(r.status) && !r.verify).sort((a, b) => closedOf(b).localeCompare(closedOf(a)));
  const done = reqs.filter(r => r.verify).sort((a, b) => String(b.verify.at || '').localeCompare(String(a.verify.at || ''))).slice(0, 10);
  const doVerify = (r) => verifyJob(r, currentUser, setDb);
  const Item = ({ r, action }) => (
    <div className="glass-soft rounded-xl p-3 flex flex-wrap items-center gap-3" style={{ cursor: nav ? 'pointer' : 'default' }} onClick={() => openDetail(r)} title="แตะเพื่อดูรายละเอียด">
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontWeight: 700 }}>{r.id} · {r.machineId} {r.machineName}</div>
        <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>{r.symptom}</div>
        <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>พื้นที่ {r.area || '-'}{r.assignee ? ' · ช่าง ' + r.assignee : ''} · สถานะ {r.status}</div>
      </div>
      {action}
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="glass rounded-3xl p-5">
        <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>ทวนสอบงานซ่อม</div>
        <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)', marginTop: 2 }}>หลังช่างปิดงานแล้ว กด "ตรวจสอบแล้ว" ลายเซ็นของคุณจะขึ้นในช่อง ผจก.ซ่อมบำรุง/วิศวกรรม ของใบแจ้งซ่อม · แตะที่แถวเพื่อดูรายละเอียด</div>
        {!mine && <div style={{ marginTop: 8, color: '#ffc04b', fontSize: '0.85rem' }}>บัญชีนี้ดูรายการได้อย่างเดียว ไม่มีสิทธิ์กดทวนสอบ</div>}
      </div>
      <div className="glass rounded-3xl p-5 flex flex-col gap-2">
        <div style={{ fontWeight: 700 }}>รอทวนสอบ <span className="tag tag-warn">{pending.length}</span></div>
        {pending.length === 0 && <div style={{ color: 'var(--ink-faint)', fontSize: '0.85rem' }}>ไม่มีใบงานที่รอทวนสอบ</div>}
        {pending.map(r => <Item key={r.id} r={r} action={mine ? <button className="btn btn-primary btn-sm" onClick={(e) => { e.stopPropagation(); doVerify(r); }}><Icon name="check" size={14} /> ตรวจสอบแล้ว</button> : null} />)}
      </div>
      {done.length > 0 && (
        <div className="glass rounded-3xl p-5 flex flex-col gap-2">
          <div style={{ fontWeight: 700 }}>ทวนสอบแล้วล่าสุด</div>
          {done.map(r => <Item key={r.id} r={r} action={<span style={{ fontSize: '0.75rem', color: '#34e3a5' }}>{r.verify.name} · {String(r.verify.at || '').slice(0, 10)}</span>} />)}
        </div>
      )}
    </div>
  );
}

// Export to window globals
Object.assign(window, {
  PageQaApprove, PageVerify, canVerify, PageReviewerWork, isReviewer,
  ACCEPT_ROLES, emptyAcceptance, acceptanceProgress, acceptSlots, isAcceptUser, isQaUser, isSafetyUser, startAcceptance, applyAcceptance,
  GOLDEN_RULES, APPROVAL_ROLES, RISK_LEVELS, blockingRole, nextApprovalRole,
  emptyApprovals, isLegacy, isFullyApproved, isRejected, approvalProgress, awaitingApproval,
  ApprovalDots, ApprovalTimeline, ApprovalDialog, applyApproval,
});
