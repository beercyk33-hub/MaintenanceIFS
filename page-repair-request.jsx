// แจ้งซ่อมเครื่องจักร — page-repair-request.jsx
function PageRepairRequest({ db, setDb, nav }) {
  const empty = () => ({
    id: 'RR-' + Date.now().toString().slice(-6),
    date: today(),
    time: nowTime(),
    targetType: 'machine',
    machineId: '',
    machineName: '',
    area: 'PRP',
    reporter: '',
    symptom: '',
    urgency: 'ปานกลาง',
    status: 'รออนุมัติ',
    assignee: '',
    note: '',
    department: '',
    impacts: [],
    impactOther: '',
    cause: '',
    repairMethods: [],
    repairOutside: '',
    lockout: '',
    repairOther: '',
    photos: [],
    approvals: window.emptyApprovals ? window.emptyApprovals() : undefined,
  });

  const [form, setForm] = React.useState(empty);
  const [saving, setSaving] = React.useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const TARGETS = [
    { key: 'machine',   label: 'เครื่องจักร' },
    { key: 'equipment', label: 'อุปกรณ์' },
    { key: 'area',      label: 'พื้นที่' },
    { key: 'other',     label: 'อื่นๆ' },
  ];
  const target = form.targetType || 'machine';

  // Area list = standard areas + any area that machines actually use (e.g. SHE, ACC, OFFICE)
  const areaOptions = React.useMemo(() => {
    const list = [...AREAS];
    for (const m of db.machines) if (m.area && !list.includes(m.area)) list.push(m.area);
    return list;
  }, [db.machines]);
  // Machines of the chosen production line / area
  const areaMachines = React.useMemo(
    () => db.machines.filter(m => m.area === form.area).sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true })),
    [db.machines, form.area]
  );

  const toggle = (k, v) => setForm(f => {
    const cur = Array.isArray(f[k]) ? f[k] : [];
    return { ...f, [k]: cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v] };
  });
  const CheckItem = ({ field, value, label }) => (
    <label className="flex items-center gap-2" style={{ cursor: 'pointer', fontSize: '0.9rem' }}>
      <input type="checkbox" checked={(form[field] || []).includes(value)} onChange={() => toggle(field, value)} />
      <span>{label || value}</span>
    </label>
  );

  const pickTarget = (t) => setForm(f => ({ ...f, targetType: t, machineId: '', machineName: '' }));
  const pickArea = (a) => setForm(f => ({ ...f, area: a, ...(f.targetType === 'machine' ? { machineId: '', machineName: '' } : {}) }));
  const pickMachine = (id) => {
    const m = db.machines.find(x => x.id === id);
    setForm(f => ({ ...f, machineId: m ? m.id : '', machineName: m ? m.name : '' }));
  };

  const submit = async (e) => {
    e.preventDefault();
    const missing =
      !form.reporter || !form.symptom ||
      (target === 'machine' && (!form.machineId || !form.machineName)) ||
      (target !== 'machine' && !(form.machineName || '').trim());
    if (missing) {
      toast('warning', target === 'machine' ? 'กรุณาเลือกเครื่องจักรและกรอกข้อมูลที่จำเป็นให้ครบถ้วน' : 'กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน');
      return;
    }
    // Non-machine jobs still need a code so tracking / history keep working
    const code = (form.machineId || '').trim() ||
      (target === 'equipment' ? 'อุปกรณ์' : target === 'area' ? 'พื้นที่-' + form.area : 'อื่นๆ');
    setSaving(true);
    // 1) Save locally first so the UI is never blocked
    let record = { ...form, targetType: target, machineId: code, machineName: (form.machineName || '').trim() };
    setDb(prev => ({ ...prev, repairRequests: [record, ...prev.repairRequests] }));

    // 2) Try cloud upload (photos to Drive -> URLs, then append row)
    if (form.photos && form.photos.length > 0) {
      window.Swal.fire({
        title: 'กำลังอัปโหลดรูปภาพ...',
        html: `<div style="color:var(--ink-dim)">บันทึก ${form.photos.length} รูปไปยัง Google Drive</div>`,
        didOpen: () => window.Swal.showLoading(), allowOutsideClick: false,
      });
      try {
        const uploaded = await window.Api.uploadPhotos(form.photos, 'MaintenanceIFS/RepairRequests');
        record = { ...record, photos: uploaded };
        // patch local copy with returned URLs (drop base64 to save storage)
        setDb(prev => ({
          ...prev,
          repairRequests: prev.repairRequests.map(r => r.id === record.id ? record : r),
        }));
      } catch (err) { /* keep base64 fallback */ }
      window.Swal.close();
    }
    // Saved to Google Sheet automatically by the sync engine (api.js).

    setSaving(false);
    await window.Swal.fire({
      icon: 'success', title: 'บันทึกการแจ้งซ่อมเรียบร้อย',
      html: 'เลขที่ใบแจ้งซ่อม: <b>' + form.id + '</b>' +
            (form.photos?.length ? '<br/><small style="color:var(--ink-faint)">แนบรูป ' + form.photos.length + ' ภาพ</small>' : ''),
      timer: 2400, showConfirmButton: false,
    });
    setForm(empty());
  };

  const recent = React.useMemo(
    () => [...db.repairRequests].slice(0, 5),
    [db.repairRequests]
  );

  return (
    <div className="grid gap-4" style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)' }}>
      <Card padding={false}>
        <div className="px-6 pt-6 pb-4 flex items-center gap-3 flex-wrap" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="rounded-2xl flex items-center justify-center"
               style={{ width: 44, height: 44, background: 'linear-gradient(135deg, rgba(255,90,122,0.25), rgba(255,154,75,0.25))', border:'1px solid rgba(255,90,122,0.4)', color:'#ffa1b3' }}>
            <Icon name="wrench" size={22} />
          </div>
          <div>
            <div className="h1">เขียนใบแจ้งซ่อม</div>
            <div style={{ fontSize: '0.86rem', color: 'var(--ink-dim)' }}>เลือกประเภทงาน ไลน์ผลิต และรายการที่ต้องการซ่อม แล้วกรอกรายละเอียดเพื่อบันทึกเข้าระบบ</div>
          </div>
          <div className="flex-1" />
          <div className="tag tag-info">เลขใบงาน: <span className="num font-bold ml-1">{form.id}</span></div>
        </div>

        <form onSubmit={submit} className="p-6 grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <Field label="วันที่แจ้งซ่อม" required>
            <input type="date" className="input" value={form.date} onChange={e => set('date', e.target.value)} required />
          </Field>
          <Field label="เวลา" required>
            <input type="time" className="input" value={form.time} onChange={e => set('time', e.target.value)} required />
          </Field>

          <div style={{ gridColumn: '1/-1' }}>
            <Field label="ประเภทงานซ่อม" required>
              <div className="flex gap-2 flex-wrap">
                {TARGETS.map(t => (
                  <button type="button" key={t.key}
                          className={'btn btn-sm ' + (target === t.key ? 'btn-primary' : 'btn-ghost')}
                          onClick={() => pickTarget(t.key)}>
                    {t.label}
                  </button>
                ))}
              </div>
            </Field>
          </div>

          <Field label="ไลน์ผลิต/พื้นที่" required>
            <select className="select" value={form.area} onChange={e => pickArea(e.target.value)}>
              {areaOptions.map(a => <option key={a}>{a}</option>)}
            </select>
          </Field>

          {target === 'machine' && (
            <>
              <Field label={'เลือกเครื่องจักร (' + areaMachines.length + ' เครื่องใน ' + form.area + ')'} required>
                <select className="select" value={form.machineId} onChange={e => pickMachine(e.target.value)}>
                  <option value="">{areaMachines.length ? '— เลือกเครื่องจักร —' : '— ไม่มีเครื่องจักรในพื้นที่นี้ —'}</option>
                  {areaMachines.map(m => <option key={m.id} value={m.id}>{m.id} — {m.name}</option>)}
                </select>
              </Field>
              <Field label="หมายเลขเครื่องจักร" required>
                <input className="input" value={form.machineId} readOnly placeholder="เลือกเครื่องจักรก่อน" />
              </Field>
              <Field label="ชื่อเครื่องจักร" required>
                <input className="input" value={form.machineName} readOnly placeholder="เลือกเครื่องจักรก่อน" />
              </Field>
            </>
          )}
          {target === 'equipment' && (
            <>
              <Field label="ชื่ออุปกรณ์" required>
                <input className="input" value={form.machineName} onChange={e => set('machineName', e.target.value)} placeholder="เช่น รถยก, คอมเพรสเซอร์สำรอง" />
              </Field>
              <Field label="หมายเลข/รหัสอุปกรณ์">
                <input className="input" value={form.machineId} onChange={e => set('machineId', e.target.value)} placeholder="ถ้ามี" />
              </Field>
            </>
          )}
          {target === 'area' && (
            <Field label="ตำแหน่ง/จุดที่เกิดปัญหาในพื้นที่" required>
              <input className="input" value={form.machineName} onChange={e => set('machineName', e.target.value)} placeholder="เช่น พื้นทางเดินหน้าไลน์ 2, หลังคารั่ว" />
            </Field>
          )}
          {target === 'other' && (
            <Field label="รายการที่ต้องการซ่อม" required>
              <input className="input" value={form.machineName} onChange={e => set('machineName', e.target.value)} placeholder="ระบุสิ่งที่ต้องการซ่อม" />
            </Field>
          )}

          <Field label="ผู้แจ้งซ่อม" required>
            <input className="input" value={form.reporter} onChange={e => set('reporter', e.target.value)} placeholder="ชื่อ-สกุล" required />
          </Field>
          <Field label="หน่วยงาน/แผนกผู้แจ้ง">
            <input className="input" value={form.department} onChange={e => set('department', e.target.value)} placeholder="เช่น ผลิต PRP" />
          </Field>

          <div style={{ gridColumn: '1/-1' }}>
            <Field label="อาการเสีย" required>
              <textarea className="textarea" value={form.symptom} onChange={e => set('symptom', e.target.value)}
                        placeholder="อธิบายอาการ/สิ่งที่พบ..." required />
            </Field>
          </div>

          <div style={{ gridColumn: '1/-1' }}>
            <Field label="ต้นเหตุ/สาเหตุของอาการเสีย (ถ้าทราบ)">
              <textarea className="textarea" value={form.cause} onChange={e => set('cause', e.target.value)}
                        placeholder="สาเหตุที่คาดว่าทำให้เกิดอาการเสีย..." />
            </Field>
          </div>

          <div style={{ gridColumn: '1/-1' }}>
            <Field label="ผลกระทบ">
              <div className="flex flex-wrap gap-x-6 gap-y-2 items-center">
                {['Safety', 'Quality', 'Minor Stop', 'Breakdown'].map(v => <CheckItem key={v} field="impacts" value={v} />)}
                <CheckItem field="impacts" value="อื่นๆ" />
                {(form.impacts || []).includes('อื่นๆ') && (
                  <input className="input" style={{ maxWidth: 220 }} value={form.impactOther}
                         onChange={e => set('impactOther', e.target.value)} placeholder="ระบุผลกระทบอื่นๆ" />
                )}
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', marginTop: 4 }}>
                1.Minor flow · 2.Lack of basic condition · 3.Hard of reach · 4.Sources of contaminate · 5.Unnecessary item
              </div>
            </Field>
          </div>

          <div style={{ gridColumn: '1/-1' }}>
            <Field label="รายละเอียดการซ่อม (แนวทางที่เสนอ)">
              <div className="flex flex-wrap gap-x-6 gap-y-2 items-center">
                {['ในพื้นที่', 'Workshop', 'ส่งภายนอก', 'เปลี่ยน Part', 'ปรับแต่ง', 'Modify'].map(v => <CheckItem key={v} field="repairMethods" value={v} />)}
                {(form.repairMethods || []).includes('ส่งภายนอก') && (
                  <input className="input" style={{ maxWidth: 220 }} value={form.repairOutside}
                         onChange={e => set('repairOutside', e.target.value)} placeholder="ส่งซ่อมที่ไหน" />
                )}
              </div>
            </Field>
          </div>
          <Field label="LOCKOUT-TAGOUT">
            <select className="select" value={form.lockout} onChange={e => set('lockout', e.target.value)}>
              <option value="">— ยังไม่ระบุ —</option>
              <option>จำเป็น</option>
              <option>ไม่จำเป็น</option>
            </select>
          </Field>
          <Field label="รายละเอียดอื่นๆ ของการซ่อม">
            <input className="input" value={form.repairOther} onChange={e => set('repairOther', e.target.value)} />
          </Field>

          <Field label="ระดับความเร่งด่วน">
            <select className="select" value={form.urgency} onChange={e => set('urgency', e.target.value)}>
              {['ต่ำ','ปานกลาง','สูง','ฉุกเฉิน'].map(s => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="ผู้รับผิดชอบงานซ่อม (เสนอ)">
            <select className="select" value={form.assignee} onChange={e => set('assignee', e.target.value)}>
              <option value="">— ยังไม่ระบุ —</option>
              {db.technicians.map(t => <option key={t.id} value={t.name}>{t.name}</option>)}
            </select>
          </Field>
          <div className="rounded-xl px-4 py-3" style={{
            gridColumn: '1/-1',
            background: 'rgba(108,140,255,0.08)', border: '1px solid rgba(108,140,255,0.25)',
            display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.85rem',
          }}>
            <Icon name="bell" size={16} />
            <span>หลังบันทึก ใบงานจะเข้าสู่ขั้นรออนุมัติจาก <b>ผจก. · QA · Safety · COO</b> ก่อนจึงเริ่มซ่อมได้</span>
          </div>
          <div style={{ gridColumn: '1/-1' }}>
            <Field label="หมายเหตุ">
              <textarea className="textarea" value={form.note} onChange={e => set('note', e.target.value)} />
            </Field>
          </div>

          <div style={{ gridColumn: '1/-1' }}>
            <PhotoUploader value={form.photos} onChange={(p) => set('photos', p)}
                           label="แนบรูปภาพอาการเสีย" max={6} />
          </div>

          <div style={{ gridColumn: '1/-1' }} className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => setForm(empty())}>
              <Icon name="refresh" size={14} /> ล้างฟอร์ม
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Icon name={saving ? 'refresh' : 'check'} size={14} className={saving ? 'animate-spin' : ''} />
              {saving ? ' กำลังบันทึก...' : ' บันทึกข้อมูล'}
            </button>
          </div>
        </form>
      </Card>

      <div className="flex flex-col gap-4">
        <Card title="แจ้งล่าสุด"
              action={<button className="btn btn-sm btn-ghost" onClick={() => nav('repair-track')}>ทั้งหมด</button>}>
          {recent.length === 0 ? <Empty icon="wrench" title="ยังไม่มีงาน" /> : (
            <div className="flex flex-col gap-2">
              {recent.map(r => (
                <div key={r.id} className="glass-soft rounded-2xl p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold">{r.machineId}{r.machineName ? ' · ' + r.machineName : ''}</div>
                    <StatusTag value={r.status} />
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)', marginTop: 4 }}>{r.symptom}</div>
                  <div className="flex items-center gap-2 mt-2" style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>
                    <AreaBadge area={r.area} />
                    {r.targetType && r.targetType !== 'machine' && <span className="tag" style={{ padding: '0.1rem 0.4rem' }}>{({equipment:'อุปกรณ์',area:'พื้นที่',other:'อื่นๆ'})[r.targetType]}</span>}
                    <span>{fmtDate(r.date)} {r.time}</span>
                    {r.photos && r.photos.length > 0 && (
                      <span className="tag" style={{ padding: '0.1rem 0.4rem' }}>
                        <Icon name="file" size={11} /> {r.photos.length}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
window.PageRepairRequest = PageRepairRequest;
