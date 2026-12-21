// ใบแจ้งซ่อม / แจ้งดำเนินการ — follows the company's paper form (En-Rec.101-17) block by block.
// Page 1 is the form itself (fixed A4); photos, if any, go on the following page(s).
// Printable: html2canvas + jsPDF rasterise the sheet into an A4 PDF.

// <img> for the printable sheet. Google Drive's drive.google.com URLs send no CORS headers, which breaks
// both display (crossOrigin) and the html2canvas PDF export, so try the lh3.googleusercontent.com form first.
function sheetImgCandidates(p) {
  const list = [];
  const m = String(p.url || '').match(/(?:[?&]id=|\/file\/d\/|googleusercontent\.com\/d\/)([a-zA-Z0-9_-]{15,})/);
  if (m) {
    list.push('https://lh3.googleusercontent.com/d/' + m[1] + '=w1600');
    list.push('https://lh3.googleusercontent.com/d/' + m[1]);
  }
  if (p.dataUrl) list.push(p.dataUrl);
  if (p.url && !m) list.push(p.url);
  return list;
}
function SheetImg({ photo, style }) {
  const cands = React.useMemo(() => sheetImgCandidates(photo), [photo.url, photo.dataUrl]);
  const [i, setI] = React.useState(0);
  if (i >= cands.length) return null;
  return <img src={cands[i]} alt={photo.name || ''} crossOrigin="anonymous"
              onError={() => setI(n => n + 1)} style={style} />;
}

function RepairFormSheet({ request, history, onClose }) {
  const sheetRef = React.useRef(null);
  const [downloading, setDownloading] = React.useState(false);
  // Shrink the A4 sheet to fit narrow screens (zoom keeps the layout size right so it scrolls properly).
  const calcZoom = () => Math.min(1, Math.max(0.3, (window.innerWidth - 16) / 794));
  const [zoom, setZoom] = React.useState(calcZoom);
  const [capturing, setCapturing] = React.useState(false);
  const [, setSigTick] = React.useState(0);
  React.useEffect(() => { if (window.Sigs) window.Sigs.load().then(() => setSigTick(x => x + 1)); }, []);
  React.useEffect(() => {
    const on = () => setZoom(calcZoom());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);

  const r = request || {};
  const h = history || {};
  const closed = r.status === 'ซ่อมเสร็จ';

  const reqPhotos   = r.photos || [];
  const closePhotosAll = h.photos || [];
  // after-repair photos and the acceptance / sign-off blocks only appear once the request is closed
  const closePhotos = closed ? closePhotosAll : [];

  const FORM_CODE = 'En-Rec.101-17';
  const EFFECTIVE = 'Effective date : 16/11/2020_1/1';
  const fmtD = (s) => s ? new Date(s).toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' }) : '—';
  const fmtN = (s) => s ? new Date(s).toLocaleDateString('th-TH', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
  const fmtDS = (s) => s ? new Date(s).toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' }) : '—';

  // PDF download — capture and fit to A4, multi-page if needed.
  const downloadPdf = async () => {
    if (!sheetRef.current) return;
    if (!window.html2canvas || !window.jspdf) {
      window.Swal && window.Swal.fire({ icon: 'error', title: 'ไม่สามารถสร้าง PDF', text: 'ไลบรารีไม่พร้อมใช้งาน' });
      return;
    }
    setDownloading(true);
    try {
      // capture at full size, whatever zoom the screen is using
      setCapturing(true);
      await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      // each direct child of the sheet is one A4 page (page 1 = form, page 2 = photos)
      const pages = Array.from(sheetRef.current.children);
      let added = 0;
      for (const el of pages) {
        const canvas = await window.html2canvas(el, {
          scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false,
        });
        const cw = canvas.width, ch = canvas.height;
        if (!(cw > 0) || !(ch > 0)) continue;
        let w = pageW, h = pageW * ch / cw;
        if (h > pageH) { h = pageH; w = pageH * cw / ch; }   // never taller than A4
        if (added > 0) pdf.addPage();
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', (pageW - w) / 2, 0, w, h);
        added++;
      }
      if (!added) throw new Error('ไม่พบเนื้อหาใบแจ้งซ่อมสำหรับสร้าง PDF');
      pdf.save('ใบแจ้งซ่อม-' + (r.id || 'untitled') + '.pdf');
    } catch (e) {
      window.Swal && window.Swal.fire({ icon: 'error', title: 'สร้าง PDF ไม่สำเร็จ', text: String(e && e.message || e) });
    } finally {
      setCapturing(false);
      setDownloading(false);
    }
  };

  // === Paper-form building blocks (black on white, thin borders) ===
  const INK = '#111', LINE = '#222';
  const has = (arr, k) => Array.isArray(arr) && arr.includes(k);
  const impacts = r.impacts || [];
  const methods = r.repairMethods || [];
  const ap = (r.approvals && !r.approvals.legacy) ? r.approvals : {};
  const slot = (key) => ap[key] || {};
  const approved = (key) => slot(key).status === 'approved';
  const sig = (key) => approved(key) ? { name: slot(key).name, date: slot(key).date } : { name: '', date: '' };

  const Box = ({ on }) => (
    <span style={{
      display: 'inline-flex', width: 13, height: 13, border: '1.3px solid ' + INK, borderRadius: 2,
      alignItems: 'center', justifyContent: 'center', verticalAlign: 'middle', flexShrink: 0, background: '#fff',
    }}>
      {on && <svg width="10" height="10" viewBox="0 0 10 10"><polyline points="1.5,5.5 4,8 8.5,2" fill="none" stroke={INK} strokeWidth="1.8" /></svg>}
    </span>
  );
  const Check = ({ on, children, style }) => (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginRight: 14, ...style }}>
      <Box on={on} /><span>{children}</span>
    </span>
  );
  // value printed on a dotted line
  const Fill = ({ children, w, style }) => (
    <span style={{
      display: 'inline-block', minWidth: w || 60, borderBottom: '1px dotted #555', padding: '0 4px', textAlign: 'center',
      lineHeight: 1.25, ...style,
    }}>{children || ' '}</span>
  );
  // multi-line text over ruled lines
  const Lines = ({ text, rows = 2, style }) => (
    <div style={{
      lineHeight: '20px', minHeight: rows * 20, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
      backgroundImage: 'repeating-linear-gradient(to bottom, transparent 0, transparent 19px, #777 19px, #777 20px)',
      ...style,
    }}>{text || ''}</div>
  );
  const Row = ({ children, style }) => (
    <div style={{ padding: '4px 8px', borderBottom: '1px solid ' + LINE, ...style }}>{children}</div>
  );
  // photo attachment strip on page 1: 3 unframed slots (blank space when there is no photo)
  const PhotoStrip = ({ title, photos }) => (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontWeight: 600, fontSize: 10.5, marginBottom: 3 }}>
        {title}{photos.length > 3 ? <span style={{ fontWeight: 400 }}> (แสดง 3 จาก {photos.length} ภาพ · ดูทั้งหมดหน้า 2)</span> : null}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
        {[0, 1, 2].map(i => {
          const ph = photos[i];
          return (
            <div key={i} style={{ height: 92, overflow: 'hidden' }}>
              {ph && <SheetImg photo={ph} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'left top', display: 'block' }} />}
            </div>
          );
        })}
      </div>
    </div>
  );

  const PhotoGrid = ({ photos }) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
      {photos.map(p => (
        <div key={p.id} style={{ border: '1px solid #999', height: 150, background: '#fafafa' }}>
          <SheetImg photo={p} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        </div>
      ))}
    </div>
  );

  const urgent = r.urgency === 'สูง' || r.urgency === 'ฉุกเฉิน' || r.urgency === 'เร่งด่วน';
  const solutionText = [h.solution, h.detail && h.detail !== h.solution ? h.detail : '', h.parts ? 'อะไหล่: ' + h.parts : '']
    .filter(Boolean).join('\n');
  const requestCause = r.cause || h.cause || '';
  const safetyNeed = (ap.safety && ap.safety.assess && ap.safety.assess.needed) || '';   // chosen by Safety: จำเป็น / ไม่จำเป็น
  const qaGolden = (ap.qaRisk && ap.qaRisk.assess && ap.qaRisk.assess.golden) || '';   // chosen by QA: จำเป็น / ไม่จำเป็น
  const goldenNeeded = !!(ap.safety && Array.isArray(ap.safety.goldenRules) && ap.safety.goldenRules.some(Boolean));
  const cooRejected = slot('coo').status === 'rejected';
  const timeText = (d, t) => [d ? fmtN(d) : '', t || ''].filter(Boolean).join(' เวลา ');

  // ---- แบบฟอร์ม EN-Rec.227-5 (เครื่องมือและอุปกรณ์ที่นำเข้าซ่อม) แนบท้าย ----
  const tin = r.toolsIn || null;
  const tItems = (tin && tin.items) || [];
  const tExtra = (tin && tin.extra) || [];
  const tFind = (nm) => tItems.find(x => x.name === nm);
  const T_LEFT = ['ประแจเลื่อน 450mm.', 'ประแจเลื่อน 300 mm.', 'ประแจปากตาย No.6-24mm.', 'ประแจหกเหลี่ยม inch No.1/16" - 3/8"', 'ประแจหกเหลี่ยม mm. No. 1.5-10', 'ชุดไขควง', 'คีมล็อค', 'คีมตัดสายไฟ', 'คีมปากจิ้งจก', 'ชุดบล็อก No.10-24 mm.', 'ชุดดอกต๊าปเกลียว', 'ประแจปอนด์ 1/2"', 'คีมหนีบแหวนปากงอ 9"', 'คีมถ่างแหวน', 'บล็อกลม'];
  const T_FRAG = ['หน้ากากเชื่อม', 'หน้ากากเจีย', 'หลอดไฟ', 'คลิปบอร์ด'];
  const tb = '1px solid #222';
  const tBox = (on) => <span style={{ display: 'inline-block', width: 13, height: 13, border: '1.5px solid #222', textAlign: 'center', lineHeight: '11px', fontSize: 11, fontWeight: 800 }}>{on ? '✓' : ''}</span>;
  const tCell = (extra) => ({ border: tb, padding: '2px 5px', fontSize: 10.5, height: 21, ...(extra || {}) });
  const tHead = (extra) => ({ border: tb, padding: '3px 5px', fontSize: 11.5, fontWeight: 800, textAlign: 'center', ...(extra || {}) });
  const showTools = tin ? !tin.none : (closed || r.status === 'รอตรวจรับงาน');
  const toolRows = (names) => names.map(nm => {
    const it = tFind(nm);
    return (
      <tr key={nm}>
        <td style={tCell()}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{tBox(!!it)}{nm}</span></td>
        <td style={tCell({ textAlign: 'center', width: 60 })}>{it ? it.inQty : ''}</td>
        <td style={tCell()}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{tBox(!!(it && it.outQty))}{nm}</span></td>
        <td style={tCell({ textAlign: 'center', width: 60 })}>{it ? it.outQty : ''}</td>
      </tr>
    );
  });
  const acc = r.acceptance || {};
  const accR = acc.reporter || {}, accQ = acc.qa || {}, accS = acc.safety || {};
  const accDone = (x) => x.status === 'accepted';
  const rc = accR.checks || null;
  const showAcc = closed || r.status === 'รอตรวจรับงาน';
  const dOf = (x) => (x && x.at) ? String(x.at).slice(0, 10) : '';
  const qsNames = [accDone(accQ) ? accQ.name : '', accDone(accS) ? accS.name : ''].filter(Boolean).join(' / ');
  const signatures = [
    { role: 'ผู้แจ้ง',                  name: accDone(accR) ? accR.name : r.reporter, date: accDone(accR) ? dOf(accR) : r.date },
    { role: 'QA / Safety',              ...(qsNames ? { name: qsNames, date: dOf(accDone(accS) ? accS : accQ) } : (approved('safety') ? sig('safety') : sig('qaRisk'))) },
    { role: 'ช่างซ่อมบำรุง',            name: h.technician, date: closed ? h.endDate : '' },
    { role: 'ผจก.ซ่อมบำรุง/วิศวกรรม',   ...sig('deptManager') },
    { role: 'ผู้จัดการทั่วไป',          ...sig('coo') },
  ];
  // ลายเซ็นจริง (ถ้าผู้ดูแลเพิ่มไว้) — แสดงเฉพาะเมื่อมีชื่อผู้ลงนามจริง; ช่างจะขึ้นเมื่อซ่อมเสร็จแล้วเท่านั้น
  // ช่อง 'ผู้แจ้ง' รับผู้ที่มีหน้าที่เขียนใบแจ้งซ่อม/ตรวจรับงาน, ช่อง 'QA / Safety' รับผู้ที่มีหน้าที่ประเมิน/ตรวจรับงาน (ผู้ที่ไม่ได้ตั้งหน้าที่ไว้ขึ้นได้ทุกช่อง)
  const slotDuties = { 'ผู้แจ้ง': ['report', 'accept'], 'QA / Safety': ['assess', 'accept'] };
  signatures.forEach(s => { s.imgs = (window.Sigs && s.name && !(s.role === 'ช่างซ่อมบำรุง' && !closed)) ? window.Sigs.imgsFor(s.name, slotDuties[s.role] || null) : []; });
  const sigInline = (name, duties) => { const a = (window.Sigs && name) ? window.Sigs.imgsFor(name, duties || null) : []; return a.length ? <img src={a[0]} alt="" style={{ maxHeight: 26, verticalAlign: 'middle', marginLeft: 6 }} /> : null; };

  return ReactDOM.createPortal(
    <div style={{
      position: 'fixed', inset: 0, zIndex: 200,
      background: 'rgba(2,4,15,0.92)', display: 'flex', flexDirection: 'column',
    }}>
      {/* Dark toolbar */}
      <div style={{
        background: 'rgba(8,16,44,0.95)', borderBottom: '1px solid var(--line)',
        padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
        position: 'sticky', top: 0, zIndex: 10,
      }}>
        <button className="btn btn-ghost btn-sm" onClick={onClose}>
          <Icon name="close" size={16} /> ปิด
        </button>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, color: '#dbe6ff' }}>ใบแจ้งซ่อม / แจ้งดำเนินการ</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>{r.id} · {r.machineId}</div>
        </div>
        <button className="btn btn-primary btn-sm" disabled={downloading} onClick={downloadPdf}>
          <Icon name={downloading ? 'refresh' : 'download'} size={14} className={downloading ? 'animate-spin' : ''} />
          {downloading ? ' กำลังสร้าง PDF...' : ' ดาวน์โหลด PDF'}
        </button>
      </div>

      {/* Sheet area */}
      <div style={{ flex: 1, overflow: 'auto', padding: zoom < 1 ? '8px' : '20px', display: 'flex', justifyContent: 'center', WebkitOverflowScrolling: 'touch' }}>
        <div ref={sheetRef} style={{
          width: '210mm', flexShrink: 0, alignSelf: 'flex-start', background: '#fff', color: INK,
          fontFamily: '"Sarabun", "Noto Sans Thai", sans-serif', fontSize: 11.5, lineHeight: 1.35,
          boxShadow: '0 30px 60px -20px rgba(0,0,0,0.6)',
          zoom: capturing ? 1 : zoom,
        }}>
          {/* ================= PAGE 1 : THE FORM ================= */}
          <div style={{ height: '297mm', boxSizing: 'border-box', padding: '9mm 10mm 8mm', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, marginBottom: 2 }}>
              <div>
                <div style={{ fontWeight: 600 }}>บริษัท อินดัสเทรียล ฟู้ด ซัพพลาย จำกัด</div>
                <div>INDUSTRIAL FOODS SUPPLY CO.,LTD</div>
              </div>
              <div style={{ fontWeight: 600 }}>{FORM_CODE}</div>
            </div>

            <div style={{ border: '1.3px solid ' + LINE, flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div style={{ textAlign: 'center', fontWeight: 800, fontSize: 15, padding: '5px 0', borderBottom: '1px solid ' + LINE }}>
                ใบแจ้งซ่อม / แจ้งดำเนินการ
              </div>

              {/* หน่วยงาน / ไลน์ / เลขที่ */}
              <Row style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <span>หน่วยงาน/แผนก : <Fill w={150}>{r.department}</Fill></span>
                <span>ไลน์ : <Fill w={90}>{r.area}</Fill></span>
                <span style={{ marginLeft: 'auto' }}>หมายเลขใบแจ้งซ่อม <Fill w={100} style={{ fontWeight: 700 }}>{r.id}</Fill></span>
              </Row>

              {/* เครื่องจักร / อาการ */}
              <Row>
                <div style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
                  <span>เครื่องจักร/อุปกรณ์ : <Fill w={250}>{r.machineName}</Fill></span>
                  <span style={{ marginLeft: 'auto' }}>หมายเลข <Fill w={110}>{r.machineId}</Fill></span>
                </div>
                <div style={{ marginTop: 3 }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <span style={{ whiteSpace: 'nowrap', paddingLeft: 24 }}>อาการเสีย :</span>
                    <Lines text={r.symptom} rows={3} style={{ flex: 1 }} />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', justifyContent: 'flex-end', marginTop: 4 }}>
                  <span>ผู้แจ้ง : <Fill w={130}>{r.reporter}</Fill> (หัวหน้างาน)</span>
                  <span>วันที่ <Fill w={90}>{fmtN(r.date)}</Fill></span>
                </div>
              </Row>

              {/* ผลกระทบ */}
              <Row>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 0' }}>
                  <b style={{ marginRight: 14 }}>ผลกระทบ</b>
                  <Check on={has(impacts, 'Safety')}>Safety</Check>
                  <Check on={has(impacts, 'Quality')}>Quality</Check>
                  <Check on={has(impacts, 'Minor Stop')}>Minor Stop</Check>
                  <Check on={has(impacts, 'Breakdown')}>Breakdown</Check>
                  <Check on={has(impacts, 'อื่นๆ')}>อื่นๆ <Fill w={110}>{r.impactOther}</Fill></Check>
                </div>
                <div style={{ fontSize: 9.5, marginTop: 3, textAlign: 'center' }}>
                  ( 1. Minor flow  2. Lack of basic condition  3. Hard of reach  4. Sources of contaminate  5. Unnecessary item )
                </div>
              </Row>

              {/* ความเร่งด่วน (ผู้แจ้งเป็นคนเลือก) */}
              <Row>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 0' }}>
                  <b style={{ marginRight: 14 }}>ความเร่งด่วน</b>
                  <Check on={urgent}>เร่งด่วน</Check>
                  <Check on={!urgent}>ไม่เร่งด่วน</Check>
                  <span style={{ marginLeft: 18, display: 'inline-flex', alignItems: 'center' }}>
                    <span style={{ fontSize: 10, marginRight: 6 }}>ระดับ :</span>
                    <Check on={r.urgency === 'ต่ำ'}>ต่ำ</Check>
                    <Check on={r.urgency === 'ปานกลาง'}>ปานกลาง</Check>
                    <Check on={r.urgency === 'สูง'}>สูง</Check>
                    <Check on={r.urgency === 'ฉุกเฉิน'}>ฉุกเฉิน</Check>
                  </span>
                </div>
              </Row>

              {/* ต้นเหตุ */}
              <Row>
                <div style={{ display: 'flex', gap: 6 }}>
                  <span style={{ whiteSpace: 'nowrap' }}>ต้นเหตุ/สาเหตุของอาการเสีย :</span>
                  <Lines text={requestCause} rows={3} style={{ flex: 1 }} />
                </div>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', alignItems: 'baseline', marginTop: 4 }}>
                  <span>เจ้าของพื้นที่ : <Fill w={150}>{sig('deptManager').name}</Fill> (ผจก.แผนก/ผจก.)</span>
                </div>
                <div style={{ textAlign: 'right', marginTop: 2 }}>
                  วันที่ <Fill w={100}>{fmtN(sig('deptManager').date)}</Fill>
                </div>
              </Row>

              {/* ความเร่งด่วน / Golden rules / ความปลอดภัย / อนุมัติ */}
              <Row style={{ padding: '5px 8px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', rowGap: 6, alignItems: 'center' }}>
                  <b>10 GOLDEN RULES</b>
                  <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <Check on={qaGolden ? qaGolden === 'จำเป็น' : goldenNeeded}>จำเป็น</Check><Check on={qaGolden ? qaGolden === 'ไม่จำเป็น' : (approved('safety') && !goldenNeeded)}>ไม่จำเป็น</Check>
                    <span style={{ marginLeft: 8 }}>QA : <Fill w={110}>{sig('qaRisk').name}</Fill></span>
                    {slot('qaRisk').riskLevel && <span style={{ marginLeft: 6 }}>(ความเสี่ยง {slot('qaRisk').riskLevel})</span>}
                    <span style={{ marginLeft: 'auto' }}>วันที่ <Fill w={80}>{fmtN(sig('qaRisk').date)}</Fill></span>
                  </div>

                  <b>ความปลอดภัยในการทำงาน</b>
                  <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <Check on={safetyNeed ? safetyNeed === 'จำเป็น' : approved('safety')}>จำเป็น</Check><Check on={safetyNeed === 'ไม่จำเป็น'}>ไม่จำเป็น</Check>
                    <span style={{ marginLeft: 8 }}>Safety : <Fill w={110}>{sig('safety').name}</Fill></span>
                    <span style={{ marginLeft: 'auto' }}>วันที่ <Fill w={80}>{fmtN(sig('safety').date)}</Fill></span>
                  </div>

                  <span></span>
                  <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <Check on={approved('coo')}>อนุมัติซ่อม</Check><Check on={cooRejected}>ไม่อนุมัติซ่อม</Check>
                    <span style={{ marginLeft: 8 }}>ผู้อนุมัติ : <Fill w={110}>{slot('coo').status && slot('coo').status !== 'pending' ? slot('coo').name : ''}</Fill> (ผู้จัดการทั่วไป)</span>
                  </div>
                </div>
              </Row>

              {/* รายละเอียดการซ่อม */}
              <Row>
                <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', rowGap: 6, alignItems: 'center' }}>
                  <b>รายละเอียดการซ่อม</b>
                  <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <Check on={has(methods, 'ในพื้นที่')}>ในพื้นที่</Check>
                    <Check on={has(methods, 'Workshop')}>Workshop</Check>
                    <Check on={has(methods, 'ส่งภายนอก')}>ส่งภายนอก <Fill w={100}>{r.repairOutside}</Fill></Check>
                  </div>
                  <span></span>
                  <div>
                    <Check on={has(methods, 'เปลี่ยน Part')}>เปลี่ยน Part</Check>
                    <Check on={has(methods, 'ปรับแต่ง')}>ปรับแต่ง</Check>
                    <Check on={has(methods, 'Modify')}>Modify</Check>
                  </div>
                  <b>LOCKOUT-TAGOUT</b>
                  <div><Check on={r.lockout === 'จำเป็น'}>จำเป็น</Check><Check on={r.lockout === 'ไม่จำเป็น'}>ไม่จำเป็น</Check></div>
                  <span style={{ textAlign: 'right', paddingRight: 8 }}>อื่นๆ</span>
                  <Fill w={300} style={{ textAlign: 'left', display: 'block' }}>{r.repairOther}</Fill>
                </div>
              </Row>

              {/* ผลการซ่อม */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 8, padding: '8px', flex: 1, minHeight: 0 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ border: '1px solid ' + LINE, padding: '4px 6px', flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>รายการที่ซ่อมแก้ไข</div>
                    <Lines text={solutionText} rows={6} />
                  </div>
                  <div style={{ border: '1px solid ' + LINE, padding: '4px 6px' }}>
                    <div style={{ display: 'flex', gap: 12 }}>
                      <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>เวลาซ่อม</span><Fill w={110} style={{ fontSize: 10.5 }}>{timeText(h.startDate, h.startTime)}</Fill>
                      <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>เวลาซ่อมเสร็จ</span><Fill w={110} style={{ fontSize: 10.5 }}>{timeText(h.endDate, h.endTime)}</Fill>
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ border: '1px solid ' + LINE, padding: '4px 6px', flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>ต้นเหตุของปัญหา</div>
                    <Lines text={h.cause} rows={4} />
                  </div>
                  <div style={{ border: '1px solid ' + LINE, padding: '4px 6px', flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>การป้องกันการเกิดซ้ำ</div>
                    <Lines text={h.prevention} rows={4} />
                  </div>
                </div>
              </div>

              <div style={{ padding: '0 8px 4px', fontSize: 10 }}>
                หมายเหตุ : เวลาซ่อม, ต้นเหตุปัญหา, การป้องกันการเกิดซ้ำ ลงเฉพาะกรณีเครื่องจักร Critical เท่านั้น
                {r.note ? <span style={{ marginLeft: 8 }}>· {r.note}</span> : null}
              </div>

              {showAcc && (
                <>
                {/* การตรวจรับงาน */}
                <Row style={{ borderTop: '1px solid ' + LINE, borderBottom: '1px solid ' + LINE }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', alignItems: 'center', rowGap: 4 }}>
                    <div><b>การตรวจรับงาน</b><div style={{ fontSize: 10 }}>(ผู้แจ้ง)</div></div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 0' }}>
                      <Check on={rc ? !!rc.clean : closed}>พื้นที่สะอาด</Check>
                      <Check on={rc ? !!rc.noTools : closed}>ไม่มีเครื่องมือตกค้าง</Check>
                      <Check on={rc ? !!rc.normal : (closed && h.afterStatus === 'ใช้งานได้')}>เครื่องจักร/อุปกรณ์ใช้งานได้ปกติ</Check>
                    </div>
                    <span>{accDone(accR) ? <span style={{ fontSize: 10 }}>ผู้ตรวจรับ : {accR.name}</span> : null}</span>
                    <div><Check on={rc ? !!rc.other : false}>อื่นๆ <Fill w={260}>{rc ? (rc.other || '') : (closed && h.afterStatus && h.afterStatus !== 'ใช้งานได้' ? h.afterStatus : '')}</Fill></Check></div>
                  </div>
                </Row>

                {/* ตรวจสอบโดย */}
                <div style={{ padding: '4px 8px 6px' }}>
                  <div style={{ fontWeight: 700, marginBottom: 2 }}>ตรวจสอบโดย</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
                    {signatures.map((s, i) => (
                      <div key={i} style={{ textAlign: 'center', fontSize: 10.5 }}>
                        <div style={{ height: 44, borderBottom: '1px dotted #555', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 1 }}>{s.imgs.map((src, k) => <img key={k} src={src} alt="" style={{ maxHeight: Math.floor(26 / Math.max(1, s.imgs.length)), maxWidth: '100%', objectFit: 'contain' }} />)}<span>{s.name || ''}</span></div>
                        <div style={{ fontWeight: 600, marginTop: 2 }}>{s.role}</div>
                        <div style={{ fontSize: 9.5 }}>วันที่ <Fill w={62} style={{ fontSize: 9.5 }}>{fmtN(s.date)}</Fill></div>
                      </div>
                    ))}
                  </div>
                </div>
                </>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 8.5, marginTop: 3 }}>
              <span>{EFFECTIVE}</span>
              <span>สร้างโดยระบบ Maintenance IFS · {fmtDS(new Date().toISOString().slice(0, 10))}</span>
            </div>
          </div>

          {/* ================= PAGE 2 : PHOTOS (only when there are any) ================= */}
          {(reqPhotos.length > 0 || closePhotos.length > 0) && (
            <div style={{ minHeight: '297mm', boxSizing: 'border-box', padding: '12mm 10mm' }}>
              <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 2 }}>เอกสารแนบ : ภาพประกอบใบแจ้งซ่อม {r.id}</div>
              <div style={{ fontSize: 10.5, marginBottom: 10 }}>{r.machineId} · {r.machineName}</div>
              {reqPhotos.length > 0 && (
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>ภาพอาการเสีย (ตอนแจ้งซ่อม) · {reqPhotos.length} ภาพ</div>
                  <PhotoGrid photos={reqPhotos} />
                </div>
              )}
              {closePhotos.length > 0 && (
                <div>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>ภาพหลังการซ่อม (ตอนปิดงาน) · {closePhotos.length} ภาพ</div>
                  <PhotoGrid photos={closePhotos} />
                </div>
              )}
            </div>
          )}

          {/* ================= แนบท้าย : EN-Rec.227-5 ================= */}
          {showTools && (
            <div style={{ minHeight: '297mm', boxSizing: 'border-box', padding: '10mm 10mm', fontSize: 11 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, marginBottom: 4 }}>
                <div><b>บริษัท อินดัสเทรียล ฟู้ด ซัพพลาย จำกัด</b><br />INDUSTRIAL FOODS SUPPLY CO.,LTD</div>
                <div>EN-Rec.227-5</div>
              </div>
              <div style={{ textAlign: 'center', fontWeight: 800, fontSize: 14, marginBottom: 6 }}>แบบฟอร์มนำเครื่องมือและอุปกรณ์ที่นำเข้าซ่อม</div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 6, fontSize: 11 }}>
                <span>วันที่ <b>{fmtN(r.date)}</b></span>
                <span>พื้นที่ <b>{r.area || ''}</b></span>
                <span>PM/ซ่อม <b>ซ่อม ({r.id})</b></span>
                <span>ชื่อเครื่องจักร/อุปกรณ์ <b>{[r.machineId, r.machineName].filter(Boolean).join(' ')}</b></span>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <thead>
                  <tr>
                    <th style={tHead()}>เครื่องมือที่นำเข้า</th><th style={tHead({ width: 60 })}>จำนวน</th>
                    <th style={tHead()}>เครื่องมือนำออก</th><th style={tHead({ width: 60 })}>จำนวน</th>
                  </tr>
                </thead>
                <tbody>{toolRows(T_LEFT)}</tbody>
              </table>

              <div style={{ textAlign: 'center', fontWeight: 700, margin: '8px 0 3px' }}>เครื่องมือและอุปกรณ์อื่นๆ</div>
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <thead>
                  <tr>
                    <th style={tHead({ width: 50 })}>ลำดับที่</th><th style={tHead()}>เครื่องมือที่นำเข้า</th><th style={tHead({ width: 60 })}>จำนวน</th>
                    <th style={tHead()}>เครื่องมือนำออก</th><th style={tHead({ width: 60 })}>จำนวน</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: Math.max(4, tExtra.length) }).map((_, i) => {
                    const x = tExtra[i];
                    return (
                      <tr key={i}>
                        <td style={tCell({ textAlign: 'center' })}>{x ? i + 1 : ''}</td>
                        <td style={tCell()}>{x ? x.name : ''}</td>
                        <td style={tCell({ textAlign: 'center' })}>{x ? x.inQty : ''}</td>
                        <td style={tCell()}>{x && x.outQty ? x.name : ''}</td>
                        <td style={tCell({ textAlign: 'center' })}>{x ? x.outQty : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div style={{ textAlign: 'center', fontWeight: 700, margin: '8px 0 3px' }}>อุปกรณ์ที่แตกหักได้ เครื่องแก้วและพลาสติกแข็ง</div>
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <thead>
                  <tr>
                    <th style={tHead()}>เครื่องมือที่นำเข้า</th><th style={tHead({ width: 60 })}>จำนวน</th>
                    <th style={tHead()}>เครื่องมือนำออก</th><th style={tHead({ width: 60 })}>จำนวน</th>
                  </tr>
                </thead>
                <tbody>{toolRows(T_FRAG)}</tbody>
              </table>

              <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', gap: 16, fontSize: 10.5 }}>
                <div style={{ flex: 1 }}>
                  <div>หมายเหตุ : ......................................................................................</div>
                  <div style={{ marginTop: 18 }}>ผู้นำเข้า (ช่างซ่อมบำรุง) : <b>{h.technician || r.assignee || ''}</b>{sigInline(h.technician || r.assignee)}</div>
                  <div style={{ marginTop: 14 }}>ผู้ตรวจสอบ (เจ้าของพื้นที่) : <b>{(acc.reporter && acc.reporter.status === 'accepted') ? acc.reporter.name : ''}</b>{sigInline((acc.reporter && acc.reporter.status === 'accepted') ? acc.reporter.name : '', ['accept'])}</div>
                </div>
                <div style={{ width: 200 }}>
                  <div style={{ fontWeight: 800, textDecoration: 'underline', marginBottom: 4 }}>หมายเลขประจำกล่องช่าง</div>
                  <div>หมายเลข 1 นายเฉลิมเกียรติ</div>
                  <div>หมายเลข 2 นายปิยวุฒิ</div>
                  <div>หมายเลข 3 นายปุณณวิชญ์</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

window.RepairFormSheet = RepairFormSheet;
