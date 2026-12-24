// งานที่ได้รับมอบหมาย — ช่างแต่ละคนเห็นเฉพาะงานของตัวเอง (Admin เลือกดูแทนช่างได้)
// รับงาน → ลงสถานะ/รายละเอียด (กด "อัพเดทสถานะ" แล้วยืนยันจึงบันทึก) → ปิดใบแจ้งซ่อม (ฟอร์มเดียวกับบันทึกการซ่อม)
function PageMyJobs({ db, setDb, nav, currentUser, requestLogin, onlyId, asName }) {
  const role = currentUser && currentUser.role;
  const isAdmin = role === 'Admin';
  // รายชื่อช่าง = ผู้ใช้ที่ลงทะเบียนด้วยบทบาท "ช่างซ่อมบำรุง" (ถ้ายังไม่มี ใช้ตารางช่างเดิม)
  const regNames = (db.users || [])
    .filter(u => u && u.role === 'Maintenance' && (u.status || 'approved') === 'approved' && u.name)
    .map(u => String(u.name).trim());
  const techNames = Array.from(new Set(regNames.length ? regNames : (db.technicians || []).map(t => t && t.name).filter(Boolean)));
  const uname = currentUser ? String(currentUser.name || '').trim() : '';
  const strip = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ|Mr\.?|Mrs\.?|Ms\.?)\s*/i, '').trim();
  const first = (x) => strip(x).split(/\s+/)[0];
  const same = (a, b) => !!a && !!b && (a === b || (first(a) && first(a) === first(b)));
  const [viewAs, setViewAs] = React.useState('');
  const me = asName ? asName : (isAdmin ? (viewAs || techNames[0] || '') : uname);
  const [drafts, setDrafts] = React.useState({});
  const [closing, setClosing] = React.useState(null); // { r, form }
  const [saving, setSaving] = React.useState(false);

  const METHODS = ['ในพื้นที่', 'Workshop', 'ส่งภายนอก', 'เปลี่ยน Part', 'ปรับแต่ง', 'Modify'];
  const WSTAT = ['ประเมินหน้างาน', 'รอใบเสนอราคา', 'รอเปิด PO', 'รอของ'];
  const CSTAT = ['นัดดูหน้างาน', 'รอใบเสนอราคา', 'รอเปิด PO', 'รอเข้ามาดำเนินการ'];   // สถานะเมื่อซ่อมโดยช่างภายนอก
  const SELF_METHODS = METHODS.filter(m => m !== 'ส่งภายนอก');
  const DECISIONS = ['ซ่อมได้', 'ควรสั่งซื้อใหม่'];
  const AFTER = ['ใช้งานได้', 'ต้องติดตาม', 'ต้องหยุดเครื่อง'];

  // จากปุ่ม "ปิดงาน" ในหน้ารายละเอียดใบงาน (เดิมไปเมนูบันทึกการซ่อม) → เปิดฟอร์มปิดใบแจ้งซ่อมของใบนั้นเลย
  const focusRef = React.useRef('');
  React.useEffect(() => {
    let id = '';
    try { id = localStorage.getItem('mifs.record.focus') || ''; localStorage.removeItem('mifs.record.focus'); } catch (e) {}
    if (id) focusRef.current = id;
  }, []);
  React.useEffect(() => {
    const id = focusRef.current;
    if (!id || closing) return;
    const r = (db.repairRequests || []).find(x => x.id === id);
    if (r) { focusRef.current = ''; if (isAdmin && r.assignee) setViewAs(techNames.find(n => same(n, r.assignee)) || ''); openClose(r); }
  });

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

  const reqs = (db.repairRequests || []).filter(r => r && same(r.assignee, me) && (!onlyId || r.id === onlyId));
  const open = (st) => reqs.filter(r => r.status === st);
  const done = reqs.filter(r => r.status === 'ซ่อมเสร็จ').slice(-10).reverse();

  const patch = (r, fields) => {
    setDb(prev => ({
      ...prev,
      repairRequests: prev.repairRequests.map(x => x.id === r.id ? { ...x, ...fields } : x),
    }));
  };

  // ---- รับงาน ----
  const accept = (r) => {
    patch(r, { status: 'กำลังดำเนินการ', startedAt: r.startedAt || new Date().toISOString() });
    toast('success', 'รับงาน ' + r.id + ' แล้ว');
  };

  // ---- แบบร่างสถานะ/รายละเอียด (ยังไม่บันทึกจนกด อัพเดทสถานะ) ----
  const cur = (r) => ({
    workStatus: r.workStatus || '',
    techMethods: Array.isArray(r.techMethods) ? r.techMethods : [],
    contractor: r.contractor || '',
    techDetail: r.techDetail || '',
    eta: r.eta || '',
    repairDecision: r.repairDecision || '',
    siteVisitDate: r.siteVisitDate || '',
    contractStatus: r.contractStatus || '',
  });
  const dv = (r) => ({ ...cur(r), ...(drafts[r.id] || {}) });
  const isDirty = (r) => {
    const d = drafts[r.id]; if (!d) return false;
    const c = cur(r);
    return Object.keys(d).some(k => JSON.stringify(d[k]) !== JSON.stringify(c[k]));
  };
  const setD = (r, k, v) => setDrafts(p => ({ ...p, [r.id]: { ...(p[r.id] || {}), [k]: v } }));
  const toggleMethod = (r, m) => {
    const list = dv(r).techMethods;
    setD(r, 'techMethods', list.includes(m) ? list.filter(x => x !== m) : [...list, m]);
  };
  // ซ่อมเอง / ซ่อมโดยช่างภายนอก (ช่างภายนอก: ชื่อผู้รับเหมา + วันเข้าดูหน้างาน + สถานะ)
  const setWho = (r, who) => {
    const base = dv(r).techMethods.filter(m => m !== 'ส่งภายนอก');
    if (who === 'outside') { setD(r, 'techMethods', [...base, 'ส่งภายนอก']); if (!dv(r).contractStatus) setD(r, 'contractStatus', 'นัดดูหน้างาน'); }
    else { setD(r, 'techMethods', base); setD(r, 'contractor', ''); setD(r, 'siteVisitDate', ''); setD(r, 'contractStatus', ''); }
  };
  const whoBlock = (r, d) => {
    const outside = d.techMethods.includes('ส่งภายนอก');
    const lab = { fontSize: '0.72rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 6 };
    return (
      <div className="flex flex-col gap-3">
        <div>
          <div style={lab}>ซ่อมโดย</div>
          <div className="flex gap-2 flex-wrap">
            <button type="button" className={'btn btn-sm ' + (!outside ? 'btn-primary' : 'btn-ghost')} onClick={() => setWho(r, 'self')}>ซ่อมเอง</button>
            <button type="button" className={'btn btn-sm ' + (outside ? 'btn-primary' : 'btn-ghost')} onClick={() => setWho(r, 'outside')}>ซ่อมโดยช่างภายนอก</button>
          </div>
        </div>
        {!outside && (
          <div>
            <div style={lab}>วิธีซ่อม (เลือกได้หลายข้อ)</div>
            <div className="flex gap-3 flex-wrap">
              {SELF_METHODS.map(m => (
                <label key={m} className="flex items-center gap-2" style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={d.techMethods.includes(m)} onChange={() => toggleMethod(r, m)} />
                  <span>{m}</span>
                </label>
              ))}
            </div>
          </div>
        )}
        {outside && (
          <div className="flex flex-col gap-3 rounded-xl p-3" style={{ border: '1px solid rgba(255,255,255,0.12)' }}>
            <input className="input" placeholder="ชื่อผู้รับเหมา / บริษัท" value={d.contractor}
                   onChange={e => setD(r, 'contractor', e.target.value)} />
            <div>
              <div style={lab}>สถานะช่างภายนอก</div>
              <div className="flex gap-2 flex-wrap">
                {CSTAT.map(x => (
                  <button key={x} type="button" className={'btn btn-sm ' + (d.contractStatus === x ? 'btn-primary' : 'btn-ghost')}
                          onClick={() => setD(r, 'contractStatus', x)}>{x}</button>
                ))}
              </div>
            </div>
            <div>
              <label style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>วันที่ช่างภายนอกเข้ามาดูหน้างาน</label>
              <input type="date" className="input" style={{ maxWidth: 220, marginTop: 4 }} value={d.siteVisitDate}
                     onChange={e => setD(r, 'siteVisitDate', e.target.value)} />
            </div>
          </div>
        )}
      </div>
    );
  };
  const resetDraft = (r) => setDrafts(p => { const n = { ...p }; delete n[r.id]; return n; });

  const updateStatus = async (r) => {
    const d = dv(r);
    if (!d.workStatus && !d.techMethods.length && !d.techDetail.trim() && !d.eta) {
      toast('warning', 'กรุณาเลือกสถานะหรือกรอกรายละเอียดก่อน'); return;
    }
    const esc = (t) => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const lines = [
      ['ใบงาน', r.id + ' · ' + r.machineId],
      ['สถานะงาน', d.workStatus || '-'],
      ['แนวทางการซ่อม', d.techMethods.join(', ') || '-'],
      ...(d.techMethods.includes('ส่งภายนอก') ? [['ผู้รับเหมา', d.contractor || '-'], ['สถานะช่างภายนอก', d.contractStatus || '-'], ['เข้าดูหน้างาน', d.siteVisitDate ? fmtDate(d.siteVisitDate) : '-']] : []),
      ['รายละเอียด', d.techDetail.trim() || '-'],
      ['คาดว่าจะเสร็จ', d.eta ? fmtDate(d.eta) : '-'],
    ];
    const res = await window.Swal.fire({
      title: 'ยืนยันอัพเดทสถานะ?',
      html: '<div style="text-align:left;font-size:0.9rem">' + lines.map(l => '<div><b>' + l[0] + ':</b> ' + esc(l[1]) + '</div>').join('') + '</div>',
      icon: 'question', showCancelButton: true, confirmButtonText: 'ยืนยัน', cancelButtonText: 'ยกเลิก',
    });
    if (!res.isConfirmed) return;
    const fields = {
      workStatus: d.workStatus, techMethods: d.techMethods, techDetail: d.techDetail.trim(),
      eta: d.eta, contractor: d.techMethods.includes('ส่งภายนอก') ? d.contractor.trim() : '',
      siteVisitDate: d.techMethods.includes('ส่งภายนอก') ? d.siteVisitDate : '', contractStatus: d.techMethods.includes('ส่งภายนอก') ? d.contractStatus : '',
      statusUpdatedAt: new Date().toISOString(),
    };
    if (d.workStatus === 'รอของ') fields.status = 'รออะไหล่';
    else if (r.status === 'รออะไหล่') fields.status = 'กำลังดำเนินการ';
    patch(r, fields);
    resetDraft(r);
    toast('success', 'อัพเดทสถานะ ' + r.id + ' แล้ว');
  };

  // ---- ประเมินหน้างาน → ส่งให้ QA / Safety ประเมินความเสี่ยงและอนุมัติ ----
  const submitAssessment = async (r) => {
    const d = dv(r);
    const buy = d.repairDecision === 'ควรสั่งซื้อใหม่';
    if (!d.repairDecision) { toast('warning', 'กรุณาเลือกผลการประเมิน (ซ่อมได้ / ควรสั่งซื้อใหม่)'); return; }
    if (!buy && !d.techMethods.length) { toast('warning', 'กรุณาเลือกแนวทางการซ่อมอย่างน้อย 1 ข้อ'); return; }
    if (!d.eta) { toast('warning', 'กรุณาระบุวันที่คาดว่าจะแล้วเสร็จ'); return; }
    const outside = !buy && d.techMethods.includes('ส่งภายนอก');
    const esc = (t) => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const lines = [
      ['ใบงาน', r.id + ' · ' + r.machineId],
      ['ผลการประเมิน', d.repairDecision],
      ...(buy ? [] : [['แนวทางการซ่อม', d.techMethods.join(', ')]]),
      ...(outside ? [['ผู้รับเหมา', d.contractor || '-'], ['สถานะช่างภายนอก', d.contractStatus || '-'], ['เข้าดูหน้างาน', d.siteVisitDate ? fmtDate(d.siteVisitDate) : '-']] : []),
      ['รายละเอียด', d.techDetail.trim() || '-'],
      ['คาดว่าจะเสร็จ', fmtDate(d.eta)],
    ];
    const res = await window.Swal.fire({
      title: 'ยืนยันส่งให้ QA / Safety อนุมัติ?',
      html: '<div style="text-align:left;font-size:0.9rem">' + lines.map(l => '<div><b>' + l[0] + ':</b> ' + esc(l[1]) + '</div>').join('') + '</div>',
      icon: 'question', showCancelButton: true, confirmButtonText: 'ยืนยันและส่ง', cancelButtonText: 'ยกเลิก',
    });
    if (!res.isConfirmed) return;
    patch(r, {
      repairDecision: d.repairDecision, techMethods: buy ? [] : d.techMethods,
      contractor: outside ? d.contractor.trim() : '', siteVisitDate: outside ? d.siteVisitDate : '', contractStatus: outside ? d.contractStatus : '', techDetail: d.techDetail.trim(), eta: d.eta,
      assessedAt: new Date().toISOString(), assessedBy: me || '',
      status: 'รออนุมัติ',
      approvals: window.emptyApprovals ? window.emptyApprovals() : r.approvals,
    });
    resetDraft(r);
    toast('success', 'ส่ง ' + r.id + ' ให้ QA / Safety ประเมินความเสี่ยงและอนุมัติแล้ว');
  };

  // ---- เครื่องมือ/อุปกรณ์ที่นำเข้าซ่อม (ตามแบบฟอร์ม EN-Rec.227-5) ----
  const CLOSE_TOOLS = [
    'ประแจเลื่อน 450mm.', 'ประแจเลื่อน 300 mm.', 'ประแจปากตาย No.6-24mm.', 'ประแจหกเหลี่ยม inch No.1/16" - 3/8"', 'ประแจหกเหลี่ยม mm. No. 1.5-10',
    'ชุดไขควง', 'คีมล็อค', 'คีมตัดสายไฟ', 'คีมปากจิ้งจก', 'ชุดบล็อก No.10-24 mm.', 'ชุดดอกต๊าปเกลียว', 'ประแจปอนด์ 1/2"', 'คีมหนีบแหวนปากงอ 9"', 'คีมถ่างแหวน', 'บล็อกลม',
    'หน้ากากเชื่อม', 'หน้ากากเจีย', 'หลอดไฟ', 'คลิปบอร์ด',
  ];
  const TOOL_REQUIRED_AREAS = ['PRP', 'PRC', 'PRB', 'UHT', 'WH'];
  const toolRequired = (area) => TOOL_REQUIRED_AREAS.includes(String(area || '').trim().toUpperCase());
  const toolCount = (f) => Object.values(f.tools || {}).filter(t => t && t.on).length + (f.toolsExtra || []).filter(x => x && (x.name || '').trim()).length;
  const setExtra = (i, patch) => setClosing(c => c ? { ...c, form: { ...c.form, toolsExtra: (c.form.toolsExtra || []).map((x, j) => j === i ? { ...x, ...patch } : x) } } : c);
  const addExtra = () => setClosing(c => c ? { ...c, form: { ...c.form, toolsExtra: [...(c.form.toolsExtra || []), { name: '', inQty: '1', outQty: '' }] } } : c);
  const delExtra = (i) => setClosing(c => c ? { ...c, form: { ...c.form, toolsExtra: (c.form.toolsExtra || []).filter((_, j) => j !== i) } } : c);
  const addList = (key, blank) => setClosing(c => c ? { ...c, form: { ...c.form, [key]: [...(c.form[key] || []), blank] } } : c);
  const setList = (key, i, patch) => setClosing(c => c ? { ...c, form: { ...c.form, [key]: (c.form[key] || []).map((x, j) => j === i ? (typeof x === 'string' ? patch : { ...x, ...patch }) : x) } } : c);
  const delList = (key, i) => setClosing(c => c ? { ...c, form: { ...c.form, [key]: (c.form[key] || []).filter((_, j) => j !== i) } } : c);
  const setTool = (name, patch) => setClosing(c => c ? { ...c, form: { ...c.form, tools: { ...(c.form.tools || {}), [name]: { ...((c.form.tools || {})[name] || {}), ...patch } } } } : c);

  // ---- ปิดใบแจ้งซ่อม (หน้าตาเดียวกับบันทึกการซ่อม) ----
  function openClose(r) {
    setClosing({
      r,
      form: {
        id: 'RH-' + Date.now().toString().slice(-6), requestId: r.id,
        startDate: r.startedAt ? String(r.startedAt).slice(0, 10) : today(), endDate: today(),
        startTime: '', endTime: '', prevention: '',
        detail: r.techDetail || '', cause: '', solution: '', parts: '', cost: '',
        technician: me || '', testResult: '', afterStatus: 'ใช้งานได้', photos: [], tools: {}, toolsExtra: [], noTools: null, solutionsExtra: [], partsExtra: [],
      },
    });
  }
  const setF = (k, v) => setClosing(c => c ? { ...c, form: { ...c.form, [k]: v } } : c);

  const submitClose = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const { r, form } = closing;
    if (!form.solution.trim() || !form.technician.trim()) {
      toast('warning', 'กรุณากรอกวิธีแก้ไข และผู้ดำเนินการ'); return;
    }
    const skipTools = form.noTools === true;
    if (form.noTools === null || form.noTools === undefined) {
      toast('warning', 'กรุณาเลือก "มีเครื่องมือนำเข้า" หรือ "ไม่มีเครื่องมือนำเข้า" ก่อนปิดใบแจ้งซ่อม'); return;
    }
    if (skipTools && toolRequired(r.area)) {
      toast('warning', 'พื้นที่ไลน์ผลิต/คลังสินค้า ต้องแนบเครื่องมือ/อุปกรณ์ที่นำเข้าซ่อม — กรุณาเลือก "มีเครื่องมือนำเข้า"'); return;
    }
    if (!skipTools && toolCount(form) === 0) {
      toast('warning', 'กรุณาเลือกเครื่องมือ/อุปกรณ์ที่นำเข้าซ่อมอย่างน้อย 1 รายการ'); return;
    }
    const solTxt = [form.solution, ...(form.solutionsExtra || [])].join(' ');
    const hasParts = !!String(form.parts || '').trim() || (form.partsExtra || []).some(p => (p.name || '').trim());
    if (/เปลี่ยน/.test(solTxt) && !hasParts) {
      if (await confirmDialog('ยังไม่ได้ระบุอะไหล่', 'วิธีแก้ไขมีการเปลี่ยนอะไหล่ แต่ช่อง "อะไหล่ที่เปลี่ยน/ใช้" ยังว่างอยู่ — กด "กลับไปกรอกอะไหล่" เพื่อใส่ข้อมูล (จะแสดงในช่องอะไหล่ของประวัติเครื่องจักร) หรือกด ยกเลิก เพื่อปิดงานต่อโดยไม่ระบุอะไหล่', 'กลับไปกรอกอะไหล่')) return;
    }
    const ok = await confirmDialog('ยืนยันปิดใบแจ้งซ่อม?', r.id + ' · ' + r.machineId + ' — ตรวจสอบข้อมูลทั้งหมดแล้ว และเปลี่ยนสถานะเป็น "รอตรวจรับงาน" (ผู้แจ้งซ่อม / QA / Safety ตรวจรับต่อ)', 'ยืนยันปิดใบแจ้งซ่อม');
    if (!ok) return;
    setSaving(true);
    const solAll = [form.solution, ...(form.solutionsExtra || [])].map(x => String(x || '').trim()).filter(Boolean);
    const partAll = [form.parts, ...(form.partsExtra || []).map(p => (p.name || '').trim() ? (p.name.trim() + (p.qty ? ' x ' + p.qty : '')) : '')].map(x => String(x || '').trim()).filter(Boolean);
    let record = { ...form, solution: solAll.map((x, i) => solAll.length > 1 ? (i + 1) + '. ' + x : x).join('\n'), parts: partAll.join(', '), machineId: r.machineId || '', machineName: r.machineName || '' };
    delete record.solutionsExtra; delete record.partsExtra; delete record.tools; delete record.toolsExtra; delete record.noTools;
    setDb(prev => ({
      ...prev,
      repairHistory: [record, ...(prev.repairHistory || [])],
      repairRequests: prev.repairRequests.map(x => x.id === r.id ? window.startAcceptance({ ...x, toolsIn: skipTools ? { none: true, items: [], extra: [] } : { items: Object.entries(form.tools || {}).filter(e => e[1] && e[1].on).map(e => ({ name: e[0], inQty: e[1].inQty || '1', outQty: e[1].outQty || '' })), extra: (form.toolsExtra || []).filter(x => x && (x.name || '').trim()).map(x => ({ name: x.name.trim(), inQty: x.inQty || '1', outQty: x.outQty || '' })) } }) : x),
    }));
    if (form.photos && form.photos.length > 0) {
      window.Swal.fire({
        title: 'กำลังอัปโหลดรูปภาพ...',
        html: '<div style="color:var(--ink-dim)">บันทึก ' + form.photos.length + ' รูปไปยัง Google Drive</div>',
        didOpen: () => window.Swal.showLoading(), allowOutsideClick: false,
      });
      try {
        const uploaded = await window.Api.uploadPhotos(form.photos, 'MaintenanceIFS/RepairHistory');
        record = { ...record, photos: uploaded };
        setDb(prev => ({ ...prev, repairHistory: prev.repairHistory.map(h => h.id === record.id ? record : h) }));
      } catch (err) { /* keep base64 */ }
      window.Swal.close();
    }
    setSaving(false);
    setClosing(null);
    resetDraft(r);
    await window.Swal.fire({ icon: 'success', title: 'ปิดใบแจ้งซ่อมเรียบร้อย', timer: 1800, showConfirmButton: false });
  };

  const openDetail = (r) => {
    try { localStorage.setItem('mifs.track.open', r.id); } catch (e) {}
    nav('repair-track');
  };

  const row = (r) => {
    const d = dv(r);
    const dirty = isDirty(r);
    const editable = ['กำลังดำเนินการ', 'รออะไหล่'].includes(r.status);
    const assessing = ['รอประเมิน', 'ถูกปฏิเสธ'].includes(r.status);
    const waitingAppr = r.status === 'รออนุมัติ';
    const sm = { fontSize: '0.72rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 6 };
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
          พื้นที่ {r.area || '-'} · ผู้แจ้ง {r.reporter || '-'} · แจ้งเมื่อ {fmtDate(r.date)} {r.time || ''}
        </div>

        {assessing && (
          <div className="flex flex-col gap-3" style={{ borderTop: '1px solid var(--line, rgba(255,255,255,0.1))', paddingTop: 10 }}>
            <div style={{ fontSize: '0.84rem', color: '#8ad6ff' }}>ตรวจเช็คหน้างาน แล้วประเมินแนวทางการซ่อม — เมื่อกดส่ง ระบบจะแจ้งเตือน QA / Safety ให้ประเมินความเสี่ยงและอนุมัติ</div>
            {r.status === 'ถูกปฏิเสธ' && (
              <div className="rounded-xl px-3 py-2" style={{ background: 'rgba(255,90,122,0.12)', border: '1px solid rgba(255,90,122,0.4)', fontSize: '0.84rem' }}>
                <div className="font-bold">ไม่ผ่านการอนุมัติ — กรุณาแก้ไขแล้วส่งใหม่</div>
                {(window.APPROVAL_ROLES || []).filter(x => r.approvals && r.approvals[x.key] && r.approvals[x.key].status === 'rejected').map(x => (
                  <div key={x.key}>{x.short}: {r.approvals[x.key].note || '(ไม่ระบุเหตุผล)'}{r.approvals[x.key].name ? ' · ' + r.approvals[x.key].name : ''}</div>
                ))}
              </div>
            )}
            <div>
              <div style={sm}>ผลการประเมิน</div>
              <div className="flex gap-2 flex-wrap">
                {DECISIONS.map(x => (
                  <button key={x} className={'btn btn-sm ' + (d.repairDecision === x ? 'btn-primary' : 'btn-ghost')}
                          onClick={() => setD(r, 'repairDecision', x)}>{x}</button>
                ))}
              </div>
            </div>
            {d.repairDecision !== 'ควรสั่งซื้อใหม่' && whoBlock(r, d)}
            <textarea className="input" rows={3} placeholder={d.repairDecision === 'ควรสั่งซื้อใหม่' ? 'เหตุผลที่ควรสั่งซื้อใหม่ / รุ่นหรือราคาโดยประมาณ' : 'รายละเอียด / ผลตรวจเช็คหน้างาน / ข้อมูลใบเสนอราคา'}
                      value={d.techDetail} onChange={e => setD(r, 'techDetail', e.target.value)} />
            <div>
              <label style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>{d.repairDecision === 'ควรสั่งซื้อใหม่' ? 'วันที่คาดว่าจะได้รับของ / แล้วเสร็จ' : 'วันที่คาดว่าจะแล้วเสร็จ'}</label>
              <input type="date" className="input" style={{ maxWidth: 220, marginTop: 4 }}
                     value={d.eta} onChange={e => setD(r, 'eta', e.target.value)} />
            </div>
          </div>
        )}
        {r.acceptReject && (r.status === 'กำลังดำเนินการ' || r.status === 'รออะไหล่') && (
          <div className="rounded-xl px-3 py-2" style={{ background: 'rgba(255,90,122,0.12)', border: '1px solid rgba(255,90,122,0.4)', fontSize: '0.84rem' }}>
            <div className="font-bold">ตรวจรับไม่ผ่าน — กรุณาแก้ไขแล้วปิดงานใหม่</div>
            <div>{r.acceptReject.by}{r.acceptReject.name ? ' (' + r.acceptReject.name + ')' : ''}: {r.acceptReject.note || '-'}</div>
          </div>
        )}
        {waitingAppr && (
          <div className="rounded-xl px-3 py-2" style={{ background: 'rgba(108,140,255,0.12)', border: '1px solid rgba(108,140,255,0.4)', fontSize: '0.84rem' }}>
            <div className="font-bold">ส่ง QA / Safety แล้ว — รอประเมินความเสี่ยงและอนุมัติ{window.approvalProgress ? ' (' + window.approvalProgress(r).approved + '/' + window.approvalProgress(r).total + ')' : ''}</div>
            <div className="flex gap-2 flex-wrap" style={{ marginTop: 6 }}>
              {r.repairDecision && <span className="tag">{r.repairDecision}</span>}
              {(r.techMethods || []).map(m => <span key={m} className="tag">{m}</span>)}
              {r.contractor && <span className="tag">ผู้รับเหมา: {r.contractor}</span>}
              {r.contractStatus && <span className="tag">{r.contractStatus}</span>}
              {r.siteVisitDate && <span className="tag">เข้าดูหน้างาน {fmtDate(r.siteVisitDate)}</span>}
              {r.eta && <span className="tag">คาดเสร็จ {fmtDate(r.eta)}</span>}
            </div>
          </div>
        )}
        {r.status === 'รอรับงาน' && (
          <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>กด "รับงาน" ก่อน แล้วจึงลงสถานะและกรอกรายละเอียดการซ่อมได้</div>
        )}

        {editable && (
          <div className="flex flex-col gap-3" style={{ borderTop: '1px solid var(--line, rgba(255,255,255,0.1))', paddingTop: 10 }}>
            <div>
              <div style={{ fontSize: '0.72rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 6 }}>สถานะงาน</div>
              <div className="flex gap-2 flex-wrap">
                {WSTAT.map(w => (
                  <button key={w} className={'btn btn-sm ' + (d.workStatus === w ? 'btn-primary' : 'btn-ghost')}
                          onClick={() => setD(r, 'workStatus', d.workStatus === w ? '' : w)}>
                    {w}
                  </button>
                ))}
              </div>
            </div>
            {whoBlock(r, d)}
            <textarea className="input" rows={3} placeholder="รายละเอียด / ผลประเมินหน้างาน / ข้อมูลใบเสนอราคา"
                      value={d.techDetail} onChange={e => setD(r, 'techDetail', e.target.value)} />
            <div>
              <label style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>วันที่คาดว่าจะแล้วเสร็จ</label>
              <input type="date" className="input" style={{ maxWidth: 220, marginTop: 4 }}
                     value={d.eta} onChange={e => setD(r, 'eta', e.target.value)} />
            </div>
            {dirty && <div style={{ fontSize: '0.8rem', color: '#ffd580' }}>มีการแก้ไขที่ยังไม่ได้บันทึก — กด "อัพเดทสถานะ" เพื่อยืนยัน</div>}
          </div>
        )}

        <div className="flex gap-2 flex-wrap">
          {assessing && (
            <button className="btn btn-primary btn-sm" onClick={() => submitAssessment(r)}>
              <Icon name="check" size={14} /> บันทึกและส่งให้ QA / Safety
            </button>
          )}
          {assessing && isDirty(r) && (
            <button className="btn btn-ghost btn-sm" onClick={() => resetDraft(r)}>ยกเลิกการแก้ไข</button>
          )}
          {r.status === 'รอรับงาน' && (
            <button className="btn btn-primary btn-sm" onClick={() => accept(r)}>
              <Icon name="check" size={14} /> รับงาน / เริ่มซ่อม
            </button>
          )}
          {editable && (
            <button className="btn btn-primary btn-sm" onClick={() => updateStatus(r)}>
              <Icon name="check" size={14} /> อัพเดทสถานะ
            </button>
          )}
          {editable && dirty && (
            <button className="btn btn-ghost btn-sm" onClick={() => resetDraft(r)}>ยกเลิกการแก้ไข</button>
          )}
          {editable && (
            <button className="btn btn-ghost btn-sm" onClick={() => openClose(r)}>
              <Icon name="edit" size={14} /> ปิดใบแจ้งซ่อม
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={() => openDetail(r)}>
            <Icon name="eye" size={14} /> รายละเอียด
          </button>
        </div>
      </div>
    );
  };

  const section = (title, list, emptyText) => (onlyId && list.length === 0) ? null : (
    <Card title={title + ' (' + list.length + ')'}>
      {list.length === 0
        ? <div style={{ color: 'var(--ink-faint)' }}>{emptyText}</div>
        : <div className="flex flex-col gap-3">{list.map(row)}</div>}
    </Card>
  );

  const f = closing ? closing.form : null;
  const cr = closing ? closing.r : null;

  return (
    <div className="flex flex-col gap-4">
      {!onlyId && (
      <Card title={isAdmin ? 'งานที่ได้รับมอบหมาย (ดูแทนช่าง)' : 'งานที่ได้รับมอบหมายของฉัน'}
            action={isAdmin ? (
              <select className="select" value={me} onChange={e => setViewAs(e.target.value)}>
                {techNames.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            ) : null}>
        {!me ? (
          <div style={{ color: 'var(--ink-dim)' }}>ยังไม่มีรายชื่อช่าง — ลงทะเบียนผู้ใช้บทบาท "ช่างซ่อมบำรุง" ก่อน</div>
        ) : (
          <div className="flex gap-2 flex-wrap">
            <span className="tag">ช่าง: {me}</span>
            <span className="tag">รอประเมิน {open('รอประเมิน').length + open('ถูกปฏิเสธ').length}</span>
            <span className="tag">รออนุมัติ {open('รออนุมัติ').length}</span>
            <span className="tag">รอรับงาน {open('รอรับงาน').length}</span>
            <span className="tag">กำลังดำเนินการ {open('กำลังดำเนินการ').length}</span>
            <span className="tag">รออะไหล่ {open('รออะไหล่').length}</span>
            <span className="tag">รอตรวจรับ {open('รอตรวจรับงาน').length}</span>
          </div>
        )}
      </Card>
      )}
      {me && section('รอประเมิน / ต้องแก้ไข', [...open('รอประเมิน'), ...open('ถูกปฏิเสธ')], 'ไม่มีงานรอประเมิน')}
      {me && section('ส่ง QA / Safety แล้ว (รออนุมัติ)', open('รออนุมัติ'), 'ไม่มีงานที่รออนุมัติ')}
      {me && section('อนุมัติแล้ว รอรับงาน', open('รอรับงาน'), 'ไม่มีงานใหม่')}
      {me && section('กำลังดำเนินการ', open('กำลังดำเนินการ'), 'ไม่มีงานที่กำลังทำ')}
      {me && section('รออะไหล่', open('รออะไหล่'), 'ไม่มีงานรออะไหล่')}
      {me && section('ซ่อมเสร็จแล้ว — รอตรวจรับงาน (ผู้แจ้งซ่อม / QA / Safety)', open('รอตรวจรับงาน'), 'ไม่มีงานรอตรวจรับ')}
      {me && section('ซ่อมเสร็จล่าสุด', done, 'ยังไม่มีงานที่เสร็จ')}

      <Modal open={!!closing} onClose={() => { if (!saving) setClosing(null); }} title={cr ? 'ปิดใบแจ้งซ่อม ' + cr.id : ''}>
        {closing && (
          <form onSubmit={submitClose} className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <div style={{ gridColumn: '1/-1' }} className="glass-soft rounded-2xl p-3 flex items-center gap-3 flex-wrap">
              <AreaBadge area={cr.area} />
              <div className="font-bold">{cr.machineId}</div>
              <div style={{ color: 'var(--ink-dim)' }}>{cr.machineName}</div>
              <div className="flex-1" />
              <span style={{ fontSize: '0.84rem', color: 'var(--ink-dim)' }}>อาการ: {cr.symptom}</span>
            </div>

            <Field label="วันที่เริ่มซ่อม" required>
              <input type="date" className="input" value={f.startDate} onChange={e => setF('startDate', e.target.value)} required />
            </Field>
            <Field label="วันที่ซ่อมเสร็จ" required>
              <input type="date" className="input" value={f.endDate} onChange={e => setF('endDate', e.target.value)} required />
            </Field>
            <Field label="เวลาเริ่มซ่อม">
              <input type="time" className="input" value={f.startTime} onChange={e => setF('startTime', e.target.value)} />
            </Field>
            <Field label="เวลาซ่อมเสร็จ">
              <input type="time" className="input" value={f.endTime} onChange={e => setF('endTime', e.target.value)} />
            </Field>

            <div style={{ gridColumn: '1/-1', border: '1px solid rgba(255,255,255,.18)', borderRadius: 12, padding: '10px 12px' }}>
              <div style={{ fontWeight: 700, marginBottom: 2 }}>เครื่องมือ/อุปกรณ์ที่นำเข้าซ่อม <span style={{ color: '#ff6b81' }}>*</span></div>
              {toolRequired(closing.r.area) && <div style={{ fontSize: '0.78rem', opacity: .8, marginBottom: 4 }}>พื้นที่ไลน์ผลิต/คลังสินค้า ({closing.r.area}) ต้องแนบเครื่องมือที่นำเข้าซ่อม</div>}
              <div style={{ display: 'flex', gap: 8, margin: '4px 0 8px', flexWrap: 'wrap' }}>
                <button type="button" className={'btn btn-sm ' + (f.noTools === false ? 'btn-primary' : 'btn-ghost')} onClick={() => setF('noTools', false)}>มีเครื่องมือนำเข้า</button>
                <button type="button" className={'btn btn-sm ' + (f.noTools === true ? 'btn-primary' : 'btn-ghost')} onClick={() => setF('noTools', true)}>ไม่มีเครื่องมือนำเข้า</button>
              </div>
              {f.noTools === false && <div style={{ fontSize: '0.78rem', opacity: .7, marginBottom: 6 }}>เลือกอย่างน้อย 1 รายการ (ระบุจำนวนนำเข้า / นำออก) · เลือกแล้ว {toolCount(f)} รายการ</div>}
              {f.noTools === false && <>
              {CLOSE_TOOLS.map(n => {
                const t = (f.tools || {})[n] || {};
                return (
                  <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderTop: '1px solid rgba(255,255,255,.07)', flexWrap: 'wrap' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 180px', cursor: 'pointer' }}>
                      <input type="checkbox" checked={!!t.on} style={{ width: 20, height: 20 }} onChange={e => setTool(n, { on: e.target.checked, inQty: e.target.checked ? (t.inQty || '1') : '' })} />
                      <span>{n}</span>
                    </label>
                    {t.on && (
                      <>
                        <span style={{ fontSize: '0.78rem', opacity: .7 }}>นำเข้า</span>
                        <input className="input" inputMode="numeric" style={{ width: 60, padding: '4px 8px' }} value={t.inQty || ''} onChange={e => setTool(n, { inQty: e.target.value })} />
                        <span style={{ fontSize: '0.78rem', opacity: .7 }}>นำออก</span>
                        <input className="input" inputMode="numeric" style={{ width: 60, padding: '4px 8px' }} value={t.outQty || ''} onChange={e => setTool(n, { outQty: e.target.value })} />
                      </>
                    )}
                  </div>
                );
              })}
              <div style={{ marginTop: 8 }}>
                <div style={{ fontSize: '0.8rem', opacity: .8, marginBottom: 4 }}>เครื่องมือ/อุปกรณ์อื่นๆ (กด + เพื่อเพิ่ม)</div>
                {(f.toolsExtra || []).map((x, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
                    <input className="input" style={{ flex: '1 1 160px' }} value={x.name || ''} onChange={e => setExtra(i, { name: e.target.value })} placeholder="ชื่อเครื่องมือ/อุปกรณ์" />
                    <span style={{ fontSize: '0.78rem', opacity: .7 }}>เข้า</span>
                    <input className="input" inputMode="numeric" style={{ width: 56, padding: '4px 8px' }} value={x.inQty || ''} onChange={e => setExtra(i, { inQty: e.target.value })} />
                    <span style={{ fontSize: '0.78rem', opacity: .7 }}>ออก</span>
                    <input className="input" inputMode="numeric" style={{ width: 56, padding: '4px 8px' }} value={x.outQty || ''} onChange={e => setExtra(i, { outQty: e.target.value })} />
                    <button type="button" className="btn btn-ghost btn-sm" title="ลบ" onClick={() => delExtra(i)}>✕</button>
                  </div>
                ))}
                <button type="button" className="btn btn-sm" onClick={addExtra}>+ เพิ่มเครื่องมือ</button>
              </div>
              </>}
            </div>
            <div style={{ gridColumn: '1/-1' }}>
              <Field label="สาเหตุของปัญหา">
                <textarea className="textarea" value={f.cause} onChange={e => setF('cause', e.target.value)} />
              </Field>
            </div>
            <div style={{ gridColumn: '1/-1' }}>
              <Field label="การป้องกันการเกิดซ้ำ">
                <textarea className="textarea" value={f.prevention} onChange={e => setF('prevention', e.target.value)}
                          placeholder="สิ่งที่ทำเพื่อไม่ให้เกิดปัญหานี้ซ้ำ (เฉพาะเครื่องจักร Critical)..." />
              </Field>
            </div>
            <div style={{ gridColumn: '1/-1' }}>
              <Field label="วิธีแก้ไข" required>
                <textarea className="textarea" value={f.solution} onChange={e => setF('solution', e.target.value)} required />
              </Field>
              {(f.solutionsExtra || []).map((x, i) => (
                <div key={i} style={{ display: 'flex', gap: 6, marginTop: 6, alignItems: 'flex-start' }}>
                  <textarea className="textarea" style={{ flex: 1 }} value={x} placeholder={'วิธีแก้ไขข้อที่ ' + (i + 2)} onChange={e => setList('solutionsExtra', i, e.target.value)} />
                  <button type="button" className="btn btn-ghost btn-sm" title="ลบ" onClick={() => delList('solutionsExtra', i)}>✕</button>
                </div>
              ))}
              <button type="button" className="btn btn-sm" style={{ marginTop: 6 }} onClick={() => addList('solutionsExtra', '')}>+ เพิ่มวิธีแก้ไข</button>
            </div>

            <div style={{ gridColumn: '1/-1' }}>
              <Field label="อะไหล่ที่เปลี่ยน/ใช้ (ถ้ามี กรอกที่นี่)">
                <input className="input" value={f.parts} onChange={e => setF('parts', e.target.value)} placeholder="เช่น Bearing 6204 x 2" />
              </Field>
              {(f.partsExtra || []).map((p, i) => (
                <div key={i} style={{ display: 'flex', gap: 6, marginTop: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input className="input" style={{ flex: '1 1 160px' }} value={p.name || ''} placeholder="ชื่ออะไหล่" onChange={e => setList('partsExtra', i, { name: e.target.value })} />
                  <span style={{ fontSize: '0.78rem', opacity: .7 }}>จำนวน</span>
                  <input className="input" inputMode="numeric" style={{ width: 64, padding: '4px 8px' }} value={p.qty || ''} onChange={e => setList('partsExtra', i, { qty: e.target.value })} />
                  <button type="button" className="btn btn-ghost btn-sm" title="ลบ" onClick={() => delList('partsExtra', i)}>✕</button>
                </div>
              ))}
              <button type="button" className="btn btn-sm" style={{ marginTop: 6 }} onClick={() => addList('partsExtra', { name: '', qty: '1' })}>+ เพิ่มอะไหล่</button>
            </div>
            <Field label="ค่าใช้จ่าย (บาท)">
              <input type="number" min="0" className="input num" value={f.cost} onChange={e => setF('cost', e.target.value)} />
            </Field>

            <Field label="ผู้ดำเนินการซ่อม" required>
              <select className="select" value={f.technician} onChange={e => setF('technician', e.target.value)} required>
                <option value="">— เลือกช่าง —</option>
                {techNames.map(n => <option key={n} value={n}>{n}</option>)}
                {f.technician && !techNames.includes(f.technician) && <option value={f.technician}>{f.technician}</option>}
              </select>
            </Field>
            <Field label="สถานะหลังซ่อม">
              <select className="select" value={f.afterStatus} onChange={e => setF('afterStatus', e.target.value)}>
                {AFTER.map(s => <option key={s}>{s}</option>)}
              </select>
            </Field>

            <div style={{ gridColumn: '1/-1' }}>
              <Field label="ผลการทดสอบหลังซ่อม">
                <textarea className="textarea" value={f.testResult} onChange={e => setF('testResult', e.target.value)}
                          placeholder="ผลการทดสอบ, ค่าที่วัดได้, สิ่งที่ต้องเฝ้าระวัง..." />
              </Field>
            </div>

            <div style={{ gridColumn: '1/-1' }}>
              <PhotoUploader value={f.photos} onChange={(p) => setF('photos', p)}
                             label="แนบรูปหลังการซ่อม (Before / After)" max={8} />
            </div>

            <div style={{ gridColumn: '1/-1' }} className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => setClosing(null)}>ยกเลิก</button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Icon name={saving ? 'refresh' : 'check'} size={14} className={saving ? 'animate-spin' : ''} />
                {saving ? ' กำลังบันทึก...' : ' ยืนยันปิดใบแจ้งซ่อม'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

window.PageMyJobs = PageMyJobs;
