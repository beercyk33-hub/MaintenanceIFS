// รูปลายเซ็นจากชื่อ: จับคู่ตามชื่อก่อน ถ้าไม่เจอ (ชีทเก็บลายเซ็นตาม username เช่น 'QA Officer') ให้หาบัญชีผู้ใช้จากชื่อจริงแล้วใช้ลายเซ็นของบัญชีนั้น
window.__sigImgs = (nameStr, duties) => {
  const S = window.Sigs; if (!S) return [];
  return String(nameStr || '').split(/\s*\/\s*/).map(nm => {
    let img = S.imgsFor(nm, duties)[0];
    if (!img && window.__userByName) { const u = window.__userByName(nm); if (u && u.username) img = S.byUser(u.username); }
    return img;
  }).filter(Boolean);
};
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

function RepairFormSheet({ request, history, onClose, setDb, currentUser }) {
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
  const [cf, setCf] = React.useState(r.contamForm || {});
  const [cfOpen, setCfOpen] = React.useState(false);

  const reqPhotos   = r.photos || [];
  const closePhotosAll = h.photos || [];
  // after-repair photos and the acceptance / sign-off blocks only appear once the request is closed
  const closePhotos = closePhotosAll;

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
      lineHeight: 1.6, ...style,
    }}>{children || ' '}</span>
  );
  // ช่องชื่อผู้ลงนาม : ถ้ามีลายเซ็นในระบบให้แสดงเป็นลายเซ็นแทนชื่อ
  const SigFill = ({ name, w, duties }) => {
    const a = (window.Sigs && name) ? window.__sigImgs(name, duties || null) : [];
    return <Fill w={w} style={{ verticalAlign: 'bottom' }}>{a.length ? a.map((src, k) => <img key={k} src={src} alt="" style={{ maxHeight: 30, maxWidth: Math.floor((w || 100) / a.length), objectFit: 'contain', verticalAlign: 'bottom' }} />) : name}</Fill>;
  };
  // multi-line text over ruled lines
  const Lines = ({ text, rows = 2, style }) => (
    <div style={{
      lineHeight: '20px', minHeight: rows * 20, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
      backgroundImage: 'repeating-linear-gradient(to bottom, transparent 0, transparent 19px, #777 19px, #777 20px)',
      ...style,
    }}>{text || ''}</div>
  );
  const Row = ({ children, style }) => (
    <div style={{ padding: '4px 8px 6px', borderBottom: '1px solid ' + LINE, ...style }}>{children}</div>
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
  // ช่อง 'อนุมัติซ่อม' : เมื่อ QA กดอนุมัติซ่อม (qaApprove) ให้ขึ้นชื่อ/ลายเซ็น COO (ผู้จัดการทั่วไป)
  const cooRejected = slot('coo').status === 'rejected' || slot('qaApprove').status === 'rejected';
  // ใบงานที่ผ่านขั้นอนุมัติไปแล้ว (รอรับงาน/กำลังซ่อม/ปิดงาน ...) ถือว่าอนุมัติซ่อมแล้ว แม้ใบเก่าที่ไม่มีบันทึก qaApprove
  const PAST_APPROVAL = ['รอรับงาน', 'กำลังดำเนินการ', 'รออะไหล่', 'รอตรวจรับงาน', 'ซ่อมเสร็จ'];
  const passedApproval = PAST_APPROVAL.includes(r.status) && slot('coo').status !== 'rejected' && slot('qaApprove').status !== 'rejected';
  const repairApproved = approved('qaApprove') || approved('coo') || passedApproval;
  const cooSigName = approved('coo') ? slot('coo').name : (repairApproved ? ((window.__cooName && window.__cooName()) || '') : '');
  // เจ้าของพื้นที่ (ผจก.แผนกที่ดูแลพื้นที่) : ขึ้นลายเซ็นตั้งแต่บันทึกใบแจ้งซ่อม (วันที่ = วันที่แจ้ง)
  const areaMgr = window.__ownerFor ? window.__ownerFor(r.area, r.reporter, r.department) : (window.__areaManager ? window.__areaManager(r.area) : null);
  const pickedOwner = (r.areaOwnerChosen && r.areaOwner) ? r.areaOwner : (areaMgr ? areaMgr.name : (r.areaOwner || ''));
  const ownerName = approved('deptManager') ? slot('deptManager').name : pickedOwner;
  const ownerDate = approved('deptManager') ? slot('deptManager').date : (pickedOwner ? (r.date || '') : '');
  const cooSigDate = approved('coo') ? slot('coo').date : (approved('qaApprove') ? slot('qaApprove').date : (repairApproved ? (slot('safety').date || slot('qaRisk').date || '') : ''));
  const timeText = (d, t) => [d ? fmtN(d) : '', t || ''].filter(Boolean).join(' เวลา ');

  // ---- แบบฟอร์ม EN-Rec.227-5 (เครื่องมือและอุปกรณ์ที่นำเข้าซ่อม) แนบท้าย ----
  const tin = r.toolsIn || null;
  const tItems = (tin && tin.items) || [];
  const tExtra = (tin && tin.extra) || [];
  const tFind = (nm) => tItems.find(x => x.name === nm);
  const T_LEFT = ['ประแจเลื่อน 450mm.', 'ประแจเลื่อน 300 mm.', 'ประแจปากตาย No.6-24mm.', 'ประแจหกเหลี่ยม inch No.1/16" - 3/8"', 'ประแจหกเหลี่ยม mm. No. 1.5-10', 'ชุดไขควง', 'คีมล็อค', 'คีมตัดสายไฟ', 'คีมปากจิ้งจก', 'ชุดบล็อก No.10-24 mm.', 'ชุดดอกต๊าปเกลียว', 'ประแจปอนด์ 1/2"', 'คีมหนีบแหวนปากงอ 9"', 'คีมถ่างแหวน', 'บล็อกลม'];
  const T_FRAG = ['หน้ากากเชื่อม', 'หน้ากากเจีย', 'หลอดไฟ', 'คลิปบอร์ด'];
  const tb = '1px solid #222';
  const tBox = (on) => (
    <svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}>
      <rect x="0.75" y="0.75" width="11.5" height="11.5" fill="#fff" stroke="#222" strokeWidth="1.5" />
      {on && <path d="M2.6 6.9 L5.3 9.6 L10.5 2.9" fill="none" stroke="#222" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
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
  const accR = acc.reporter || {}, accQ = acc.qa || {}, accS = acc.safety || {}, accC = acc.coo || {};
  const accDone = (x) => x.status === 'accepted';
  const rc = accR.checks || null;
  const showAcc = closed || r.status === 'รอตรวจรับงาน';
  const dOf = (x) => (x && x.at) ? String(x.at).slice(0, 10) : '';
  const qsNames = [accDone(accQ) ? accQ.name : '', accDone(accS) ? accS.name : ''].filter(Boolean).join(' / ');
  // ---- ใบแนบ EN-Rec.119-9 : แนบเมื่อ QA ประเมินว่า 'พบ' เหตุการณ์ที่อาจก่อให้เกิดการปนเปื้อน ----
  const qaA = (ap.qaRisk && ap.qaRisk.assess) || {};
  const sfA = (ap.safety && ap.safety.assess) || {};
  const goldenOn = qaGolden ? qaGolden === 'จำเป็น' : goldenNeeded;   // ติ๊ก 10 GOLDEN RULES = จำเป็น
  const hasContam = goldenOn || qaA.found === 'พบ';
  const CF_CLEAN = ['ใช้น้ำล้างจนไม่มีสิ่งตกค้าง', 'ใช้ไม้กวาด', 'ใช้สเปรย์แอลกอฮอล์และเช็ดด้วยทิชชู'];
  const cfOwnerAcc = (r.acceptance && r.acceptance.reporter) || {};
  const CF_AREA = ['พื้นที่ที่ทำความสะอาดเรียบร้อยแล้ว', 'ไม่พบอุปกรณ์/เครื่องมือ ตกค้างในพื้นที่การผลิต', 'เครื่องจักร/อุปกรณ์ที่ทำการซ่อมสามารถใช้งานได้ปกติ', 'ไม่มีคราบสารเคมี,สารหล่อลื่นใดๆตกค้างในพื้นที่การผลิต'];
  const CF_BIO = ['CIP', 'SIP', 'สเปรย์แอลกอฮอล์', 'สารฆ่าเชื้อและทำความสะอาด', 'ฆ่าเชื้อโดยใช้น้ำร้อน'];
  const CF_PHY = ['ปิดกั้นพื้นที่ที่ทำการซ่อม', 'ปิดคลุมพื้นที่โดยรอบ', 'ไม่มีความเสี่ยงด้านกายภาพ', 'เคลื่อนย้ายวัตถุดิบที่อยู่ในพื้นที่ที่มีความเสี่ยง'];
  const cfHas = (k, v) => Array.isArray(cf[k]) && cf[k].includes(v);
  const cfToggle = (k, v) => setCf(p => { const a = Array.isArray(p[k]) ? p[k] : []; return { ...p, [k]: a.includes(v) ? a.filter(x => x !== v) : [...a, v] }; });
  const cfSave = () => {
    const next = { ...cf, savedAt: new Date().toISOString(), savedBy: (currentUser && (currentUser.name || currentUser.username)) || '' };
    setCf(next);
    if (setDb) setDb(prev => ({ ...prev, repairRequests: prev.repairRequests.map(x => x.id === r.id ? { ...x, contamForm: next } : x) }));
    setCfOpen(false);
  };
  const cSig = (name, duties) => (window.Sigs && name) ? window.__sigImgs(name, duties || null) : [];
  const cSigImg = (name, duties) => { const a = cSig(name, duties); return a.length ? <img src={a[0]} alt="" style={{ maxHeight: 26, maxWidth: 90, objectFit: 'contain', verticalAlign: 'middle', marginLeft: 4 }} /> : null; };
  const cfImgs = (list) => list.map(([n, d], i) => { const a = cSig(n, d); return a.length ? <img key={i} src={a[0]} alt="" style={{ maxHeight: 26, maxWidth: String(Math.floor(96 / list.length)) + '%', objectFit: 'contain' }} /> : null; });
  const cfSigBox = (label, list, grow) => (
    <div style={{ flex: grow || 1, minHeight: 40, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', padding: '0 4px 6px' }}>
      <div style={{ width: '96%', minHeight: 26, borderBottom: '1px dotted #555', display: 'flex', justifyContent: 'center', alignItems: 'flex-end', gap: 4 }}>{cfImgs(list)}</div>
      <div style={{ fontSize: 9.5, lineHeight: 1.5, marginTop: 2 }}>({label})</div>
    </div>
  );
  const cfRow = (left, right) => (
    <div style={{ display: 'flex', border: '1px solid #222', borderTop: 'none' }}>
      <div style={{ flex: 1, padding: '4px 8px', fontSize: 10.5, lineHeight: 1.8 }}>{left}</div>
      <div style={{ width: '27%', borderLeft: '1px solid #222', display: 'flex', flexDirection: 'column' }}>{right}</div>
    </div>
  );
  const cfDot = (txt, w) => <span style={{ display: 'inline-block', minWidth: w || 80, borderBottom: '1px dotted #555', padding: '0 4px', textAlign: 'center' }}>{txt || ' '}</span>;
  const cfDone = !!cf.approved;
  const cfRiskA = ((ap.deptManager && ap.deptManager.riskNature) || []).some(v => String(v).trim().charAt(0) === 'A');
  const cfRiskB = ((ap.deptManager && ap.deptManager.riskNature) || []).some(v => String(v).trim().charAt(0) === 'B');
  const cfQaName = approved('qaRisk') ? slot('qaRisk').name : '';
  const cfSfName = approved('safety') ? slot('safety').name : '';
  const cfDeptName = approved('deptManager') ? slot('deptManager').name : '';
  const cfQaL = [[cfQaName, ['assess']]];
  const cfOwnerName = cfOwnerAcc.status === 'accepted' ? cfOwnerAcc.name : (r.reporter || '');
  const cfBox = (on, label) => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginRight: 12, marginBottom: 2, lineHeight: 1.8 }}>{tBox(on)}<span>{label}</span></span>;
  const cfSec = (title, tag, children) => (
    <div style={{ border: '1px solid #222', borderTop: 'none', padding: '4px 8px', fontSize: 10.5 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{title}</b><span style={{ fontSize: 9.5, whiteSpace: 'nowrap' }}>{tag}</span></div>
      <div style={{ marginTop: 2 }}>{children}</div>
    </div>
  );
  const signatures = [
    { role: 'ผู้แจ้ง',                  name: accDone(accR) ? accR.name : r.reporter, date: accDone(accR) ? dOf(accR) : r.date },
    { role: 'QA / Safety',              ...(qsNames ? { name: qsNames, date: dOf(accDone(accS) ? accS : accQ) } : (approved('safety') ? sig('safety') : sig('qaRisk'))) },
    { role: 'ช่างซ่อมบำรุง',            name: h.technician || r.assignee || '', date: h.endDate || r.statusUpdatedAt || r.assignedAt || '' },
    { role: 'ผจก.ซ่อมบำรุง/วิศวกรรม',   name: r.verify ? (r.verify.name || '') : '', date: r.verify ? String(r.verify.at || '').slice(0, 10) : '' },
    { role: 'ผู้จัดการทั่วไป',          name: accDone(accC) ? accC.name : cooSigName, date: accDone(accC) ? dOf(accC) : cooSigDate },
  ];
  // ลายเซ็นจริง (ถ้าผู้ดูแลเพิ่มไว้) — แสดงเฉพาะเมื่อมีชื่อผู้ลงนามจริง; ช่างจะขึ้นเมื่อซ่อมเสร็จแล้วเท่านั้น
  // ช่อง 'ผู้แจ้ง' รับผู้ที่มีหน้าที่เขียนใบแจ้งซ่อม/ตรวจรับงาน, ช่อง 'QA / Safety' รับผู้ที่มีหน้าที่ประเมิน/ตรวจรับงาน (ผู้ที่ไม่ได้ตั้งหน้าที่ไว้ขึ้นได้ทุกช่อง)
  const slotDuties = { 'ผู้แจ้ง': ['report', 'accept'], 'QA / Safety': ['assess', 'accept'] };
  // แถว 'ตรวจสอบโดย' : ลายเซ็น/ชื่อ/วันที่ขึ้นหลังตรวจรับงานครบแล้ว (สถานะ 'ซ่อมเสร็จ') เท่านั้น ยกเว้นชื่อช่าง
  // ใครกดตรวจรับแล้ว ลายเซ็น + วันที่ของคนนั้นขึ้นทันที (ไม่ต้องรอซ่อมเสร็จ) — ช่องที่ยังไม่ตรวจรับเว้นว่างไว้
  const sigShown = (s) => closed || s.role === 'ช่างซ่อมบำรุง'
    || (s.role === 'ผู้แจ้ง' && accDone(accR))
    || (s.role === 'QA / Safety' && (accDone(accQ) || accDone(accS)))
    || (s.role === 'ผจก.ซ่อมบำรุง/วิศวกรรม' && !!r.verify)
    || (s.role === 'ผู้จัดการทั่วไป' && accDone(accC));
  signatures.forEach(s => { if (!sigShown(s)) { s.name = ''; s.date = ''; } });
  signatures.forEach(s => { s.imgs = (window.Sigs && s.name) ? window.__sigImgs(s.name, slotDuties[s.role] || null) : []; });
  const sigInline = (name, duties) => { const a = (window.Sigs && name) ? window.__sigImgs(name, duties || null) : []; return a.length ? <img src={a[0]} alt="" style={{ maxHeight: 26, verticalAlign: 'middle', marginLeft: 6 }} /> : null; };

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
        {hasContam && setDb && (
          <button className="btn btn-ghost btn-sm" onClick={() => setCfOpen(true)}>
            <Icon name="edit" size={14} /> กรอกใบแนบ EN-Rec.119-9
          </button>
        )}
        {cfOpen && (
          <div style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
            <div style={{ background: '#fff', color: '#111', borderRadius: 10, width: 'min(560px, 100%)', maxHeight: '92vh', overflow: 'auto', padding: 16, fontSize: 13 }}>
              <div style={{ fontWeight: 800, marginBottom: 2 }}>ใบแนบใบแจ้งซ่อม EN-Rec.119-9</div>
              <div style={{ fontSize: 11, color: '#555', marginBottom: 10 }}>ข้อ 1–6 ดึงจากผลประเมินของ QA / Safety อัตโนมัติ · กรอกข้อ 7–10 หลังซ่อมเสร็จ</div>
              {[['7. วิธีการทำความสะอาดหลังซ่อมเสร็จ', 'clean', CF_CLEAN], ['8. ตรวจสอบพื้นที่ / อุปกรณ์ / เครื่องจักร / เครื่องมือ', 'area', CF_AREA], ['9. การป้องกันด้านชีวภาพ', 'bio', CF_BIO]].map(([lb, k, opts]) => (
                <div key={k} style={{ marginBottom: 10 }}>
                  <div style={{ fontWeight: 700, marginBottom: 3 }}>{lb}</div>
                  {opts.map(o => (
                    <label key={o} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', marginBottom: 3, cursor: 'pointer' }}>
                      <input type="checkbox" checked={cfHas(k, o)} onChange={() => cfToggle(k, o)} style={{ marginTop: 3 }} /><span>{o}</span>
                    </label>
                  ))}
                  {k === 'clean' && (
                    <input value={cf[k + 'Other'] || ''} onChange={e => setCf(p => ({ ...p, [k + 'Other']: e.target.value }))} placeholder="อื่นๆ (ระบุ)" style={{ width: '100%', border: '1px solid #bbb', borderRadius: 6, padding: '4px 8px' }} />
                  )}
                </div>
              ))}
              <div style={{ marginBottom: 10 }}>
                <div style={{ fontWeight: 700, marginBottom: 3 }}>10. อนุมัติให้ใช้พื้นที่ อุปกรณ์ เครื่องจักรหลังจากการซ่อม</div>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
                  <input type="checkbox" checked={!!cf.approved} onChange={e => setCf(p => ({ ...p, approved: e.target.checked }))} /> อนุมัติให้ใช้งานได้
                </label>
                <input type="date" value={cf.approveDate || ''} onChange={e => setCf(p => ({ ...p, approveDate: e.target.value }))} style={{ marginTop: 4, border: '1px solid #bbb', borderRadius: 6, padding: '4px 8px' }} />
                <div style={{ fontSize: 11, color: '#555', marginTop: 4 }}>ลายเซ็นเจ้าของพื้นที่ / QA / Safety / ENG ดึงจากชื่อผู้ลงนามในใบแจ้งซ่อมและลายเซ็นที่ผู้ดูแลเพิ่มไว้</div>
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn btn-ghost btn-sm" style={{ color: '#111' }} onClick={() => setCfOpen(false)}>ยกเลิก</button>
                <button className="btn btn-primary btn-sm" onClick={cfSave}>บันทึก</button>
              </div>
            </div>
          </div>
        )}
        <button className="btn btn-primary btn-sm" disabled={downloading} onClick={downloadPdf}>
          <Icon name={downloading ? 'refresh' : 'download'} size={14} className={downloading ? 'animate-spin' : ''} />
          {downloading ? ' กำลังสร้าง PDF...' : ' ดาวน์โหลด PDF'}
        </button>
      </div>

      {/* Sheet area */}
      <div style={{ flex: 1, overflow: 'auto', padding: zoom < 1 ? '8px' : '20px', display: 'flex', justifyContent: 'center', WebkitOverflowScrolling: 'touch' }}>
        <div ref={sheetRef} style={{
          width: '210mm', flexShrink: 0, alignSelf: 'flex-start', background: '#fff', color: INK,
          fontFamily: '"Sarabun", "Noto Sans Thai", sans-serif', fontSize: 11.5, lineHeight: 1.55,
          boxShadow: '0 30px 60px -20px rgba(0,0,0,0.6)',
          zoom: capturing ? 1 : zoom,
        }}>
          {/* ================= PAGE 1 : THE FORM ================= */}
          <div style={{ height: '297mm', boxSizing: 'border-box', padding: '9mm 10mm 8mm', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, marginBottom: 6, lineHeight: 1.6 }}>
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
                  <span>ผู้แจ้ง : <SigFill w={130} name={r.reporter} duties={['report']} /> (หัวหน้างาน)</span>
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
                  <span>เจ้าของพื้นที่ : <SigFill w={150} name={ownerName} /> (ผจก.แผนก/ผจก.)</span>
                </div>
                <div style={{ textAlign: 'right', marginTop: 2 }}>
                  วันที่ <Fill w={100}>{fmtN(ownerDate)}</Fill>
                </div>
              </Row>

              {/* ความเร่งด่วน / Golden rules / ความปลอดภัย / อนุมัติ */}
              <Row style={{ padding: '5px 8px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', rowGap: 6, alignItems: 'center' }}>
                  <b>10 GOLDEN RULES</b>
                  <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <Check on={qaGolden ? qaGolden === 'จำเป็น' : goldenNeeded}>จำเป็น</Check><Check on={qaGolden ? qaGolden === 'ไม่จำเป็น' : (approved('safety') && !goldenNeeded)}>ไม่จำเป็น</Check>
                    <span style={{ marginLeft: 8 }}>QA : <SigFill w={110} name={sig('qaRisk').name} duties={['assess']} /></span>
                    {slot('qaRisk').riskLevel && <span style={{ marginLeft: 6 }}>(ความเสี่ยง {slot('qaRisk').riskLevel})</span>}
                    <span style={{ marginLeft: 'auto' }}>วันที่ <Fill w={80}>{fmtN(sig('qaRisk').date)}</Fill></span>
                  </div>

                  <b>ความปลอดภัยในการทำงาน</b>
                  <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <Check on={safetyNeed ? safetyNeed === 'จำเป็น' : approved('safety')}>จำเป็น</Check><Check on={safetyNeed === 'ไม่จำเป็น'}>ไม่จำเป็น</Check>
                    <span style={{ marginLeft: 8 }}>Safety : <SigFill w={110} name={sig('safety').name} duties={['assess']} /></span>
                    <span style={{ marginLeft: 'auto' }}>วันที่ <Fill w={80}>{fmtN(sig('safety').date)}</Fill></span>
                  </div>

                  <span></span>
                  <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <Check on={repairApproved}>อนุมัติซ่อม</Check><Check on={cooRejected}>ไม่อนุมัติซ่อม</Check>
                    <span style={{ marginLeft: 8 }}>ผู้อนุมัติ : <SigFill w={110} name={cooSigName} /> (ผู้จัดการทั่วไป)</span>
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
                        <div style={{ height: 44, borderBottom: '1px dotted #555', display: 'flex', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 4, paddingBottom: 1 }}>{s.imgs.length ? s.imgs.map((src, k) => <img key={k} src={src} alt="" style={{ maxHeight: 40, maxWidth: String(Math.floor(98 / s.imgs.length)) + '%', objectFit: 'contain' }} />) : <span>{s.name || ''}</span>}</div>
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

          {/* ================= แนบท้าย : EN-Rec.119-9 (เมื่อ 10 Golden Rules จำเป็น / QA พบความเสี่ยง) ================= */}
          {hasContam && (
            <div style={{ minHeight: '297mm', boxSizing: 'border-box', padding: '8mm 9mm', fontSize: 10.5 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div style={{ fontWeight: 700, fontSize: 11 }}>บริษัท อินดัสเทรียล ฟู้ด ซัพพลาย จำกัด<br /><span style={{ fontWeight: 400, fontSize: 9.5 }}>INDUSTRIAL FOODS SUPPLY CO.,LTD</span></div>
                <div style={{ fontSize: 9.5 }}>EN-Rec.119-9</div>
              </div>
              <div style={{ textAlign: 'center', fontWeight: 800, fontSize: 13, textDecoration: 'underline', margin: '4px 0 6px' }}>ระบบการป้องกันและตรวจติดตามสิ่งปนเปื้อน ระหว่างการแก้ไข , ติดตั้งหรือซ่อมบำรุง</div>

              <div style={{ border: '1px solid #222' }}>
                <div style={{ display: 'flex' }}>
                  <div style={{ flex: 1, padding: '4px 8px', lineHeight: 1.8 }}>
                    <div>1. ชื่องาน {cfDot(r.title || r.symptom || r.problem || r.description || r.machineName || '', 200)} พื้นที่ {cfDot(r.area || r.line || r.department || '', 70)} วันที่ {cfDot(fmtN(r.date), 70)}</div>
                    <div style={{ marginTop: 4 }}>ลักษณะความเสี่ยง &nbsp;{cfBox(cfRiskA, 'A เสี่ยงต่อการปนเปื้อนต่อผลิตภัณฑ์ / ทำให้เกิดความเสียหายต่อผลิตภัณฑ์')}</div>
                    <div style={{ marginLeft: 82 }}>{cfBox(cfRiskB, 'B เสี่ยงต่อความปลอดภัยของผู้ปฏิบัติงาน')}</div>
                  </div>
                  <div style={{ width: '27%', borderLeft: '1px solid #222', display: 'flex', flexDirection: 'column' }}>{cfSigBox('ผจก.แผนก/QA', [[cfDeptName, null], [cfQaName, ['assess']]])}</div>
                </div>
              </div>
              {cfRow((
                <div>
                  <div style={{ fontWeight: 700 }}>2. การป้องกันการปนเปื้อนทางด้านกายภาพ</div>
                  <div>{[CF_PHY[0], CF_PHY[1], CF_PHY[2]].map(o => <span key={o}>{cfBox(Array.isArray(qaA.physical) && qaA.physical.includes(o), o)}</span>)}</div>
                  <div>{cfBox(Array.isArray(qaA.physical) && qaA.physical.includes(CF_PHY[3]), 'เคลื่อนย้ายวัตถุดิบที่อยู่ในพื้นที่ที่มีความเสี่ยง ( Finish good, อุปกรณ์, เครื่องมือ )')}</div>
                </div>
              ), cfSigBox('QA', cfQaL))}
              {cfRow((
                <div>
                  <div style={{ fontWeight: 700 }}>3. การป้องกันการปนเปื้อนทางด้านเคมี (มีการใช้สารเคมี)</div>
                  <div>{['สี', 'จารบี', 'น้ำมันเครื่อง', 'น้ำมันเกียร์'].map(o => <span key={o}>{cfBox(Array.isArray(qaA.chemical) && qaA.chemical.includes(o), o)}</span>)}</div>
                  <div>{cfBox(Array.isArray(qaA.chemical) && qaA.chemical.includes('สารเคมีอื่นๆ'), 'สารเคมีอื่นๆ')}{cfDot(qaA.chemicalOther, 110)} {cfBox(Array.isArray(qaA.chemical) && qaA.chemical.includes('ไม่มีการใช้สารเคมี'), 'ไม่มีการใช้สารเคมี')}</div>
                </div>
              ), cfSigBox('ENG/QA', cfQaL))}
              {cfRow((
                <div>
                  <div style={{ fontWeight: 700 }}>4. การป้องกันด้านบุคคล</div>
                  <div style={{ display: 'flex', gap: 14 }}>
                    <div>{cfBox(Array.isArray(qaA.personnel) && qaA.personnel.includes('แต่งกายถูกสุขลักษณะ GMP (เสื้อคลุม, Hair net, Cover shoe, Mask)'), 'แต่งกายถูกสุขลักษณะ GMP')}<div style={{ marginLeft: 18 }}>( เสื้อคลุม, Hair net, Cover shoe, Mask )</div></div>
                    <div>{cfBox(Array.isArray(qaA.personnel) && qaA.personnel.includes('ไม่สวมใส่เครื่องประดับลงพื้นที่ผลิต (สร้อย, แหวน, นาฬิกา, ต่างหู, สายสิญจน์)'), 'ไม่สวมใส่เครื่องประดับลงพื้นที่ผลิต')}<div style={{ marginLeft: 18 }}>( สร้อย, แหวน, นาฬิกา, ต่างหู, สายสิญจน์ )</div></div>
                  </div>
                </div>
              ), cfSigBox('ENG/QA/Safety', [[cfQaName, ['assess']], [cfSfName, ['assess']]]))}
              {cfRow((
                <div>
                  <div>5. เหตุการณ์ที่อาจก่อให้เกิดการปนเปื้อนในระหว่างการซ่อม &nbsp;{cfBox(qaA.found === 'พบ', 'พบ')}{cfBox(qaA.found === 'ไม่พบ', 'ไม่พบ')}</div>
                  <div style={{ borderBottom: '1px dotted #555', minHeight: 16 }}>{qaA.detail || ''}</div>
                  <div style={{ marginTop: 3 }}>เหตุการณ์ที่อาจก่อให้เกิดความไม่ปลอดภัยต่อผู้ปฏิบัติงาน &nbsp;{cfBox(sfA.found === 'พบ', 'พบ')}{cfBox(sfA.found === 'ไม่พบ', 'ไม่พบ')}</div>
                  <div style={{ borderBottom: '1px dotted #555', minHeight: 16 }}>{sfA.detail || ''}</div>
                  <div style={{ marginTop: 3, fontSize: 9.5 }}>Remark : -ข้อ 5 - 6 ในกรณีปฏิบัติงานในวันหยุด ให้เจ้าหน้าที่ความปลอดภัยระดับหัวหน้างานตรวจสอบแทน ในช่อง Safety และ ช่างปฏิบัติงานเซ็นในช่อง QA/QC</div>
                </div>
              ), (<div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>{cfSigBox('QA/QC', cfQaL)}<div style={{ borderTop: '1px solid #222', flex: 1, display: 'flex', flexDirection: 'column' }}>{cfSigBox('Safety', [[cfSfName, ['assess']]])}</div></div>))}
              {cfRow((
                <div>
                  <div>6. ตรวจสอบ/แก้ไขสิ่งที่พบ &nbsp;{cfBox(qaA.fixWhen === 'แก้ไขทันที', 'แก้ไขทันที')}{cfBox(qaA.fixWhen === 'หลังการซ่อม', 'หลังการซ่อม')}</div>
                  <div style={{ borderBottom: '1px dotted #555', minHeight: 16 }}>วิธีการแก้ไข {qaA.fixMethod || ''}</div>
                  <div style={{ marginTop: 3 }}>ตรวจสอบ/แก้ไขสิ่งที่พบ &nbsp;{cfBox(sfA.fixWhen === 'แก้ไขทันที', 'แก้ไขทันที')}{cfBox(sfA.fixWhen === 'หลังการซ่อม', 'หลังการซ่อม')}</div>
                  <div style={{ borderBottom: '1px dotted #555', minHeight: 16 }}>วิธีการแก้ไข {sfA.fixMethod || ''}</div>
                </div>
              ), (<div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>{cfSigBox('QA/QC', cfQaL)}<div style={{ borderTop: '1px solid #222', flex: 1, display: 'flex', flexDirection: 'column' }}>{cfSigBox('Safety', [[cfSfName, ['assess']]])}</div></div>))}
              {cfRow((
                <div>
                  <div style={{ fontWeight: 700 }}>7. วิธีการทำความสะอาดหลังซ่อมเสร็จ</div>
                  <div>{cfBox(cfHas('clean', CF_CLEAN[0]), CF_CLEAN[0])}{cfBox(cfHas('clean', CF_CLEAN[1]), CF_CLEAN[1])}</div>
                  <div>{cfBox(cfHas('clean', CF_CLEAN[2]), CF_CLEAN[2])}{cfBox(!!cf.cleanOther, 'อื่นๆ')}{cfDot(cf.cleanOther, 110)}</div>
                </div>
              ), cfSigBox('ENG/QA/QC', cfDone ? [[h.technician || r.assignee, null], [cfQaName, ['assess']]] : []))}
              {cfRow((
                <div>
                  <div style={{ fontWeight: 700 }}>8. ตรวจสอบพื้นที่/อุปกรณ์/เครื่องจักร/เครื่องมือ</div>
                  {CF_AREA.map(o => <div key={o}>{cfBox(cfHas('area', o), o)}</div>)}
                </div>
              ), cfSigBox('หัวหน้างาน/QA/QC', cfDone ? [[cfOwnerName, ['accept']], [cfQaName, ['assess']]] : []))}
              {cfRow((
                <div>
                  <div style={{ fontWeight: 700 }}>9. การป้องกันด้านชีวภาพ</div>
                  <div>{['CIP', 'SIP', 'สเปรย์แอลกอฮอล์'].map(o => <span key={o}>{cfBox(cfHas('bio', o), o)}</span>)}</div>
                  <div>{['สารฆ่าเชื้อและทำความสะอาด', 'ฆ่าเชื้อโดยใช้น้ำร้อน'].map(o => <span key={o}>{cfBox(cfHas('bio', o), o)}</span>)}</div>
                </div>
              ), cfSigBox('หัวหน้างาน/QA/QC', cfDone ? [[cfOwnerName, ['accept']], [cfQaName, ['assess']]] : []))}
              <div style={{ display: 'flex', border: '1px solid #222', borderTop: 'none' }}>
                <div style={{ width: '30%', padding: '6px 8px', fontSize: 10.5 }}>10. อนุมัติให้ใช้พื้นที่, อุปกรณ์<br />&nbsp;&nbsp;&nbsp;&nbsp;เครื่องจักรหลังจากการซ่อม{cf.approveDate ? <div style={{ fontSize: 9.5, marginTop: 4 }}>วันที่ {fmtN(cf.approveDate)}</div> : null}</div>
                <div style={{ flex: 1, borderLeft: '1px solid #222', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, padding: '4px 6px', textAlign: 'center' }}>
                  {[['เจ้าของพื้นที่', cfOwnerName, ['accept']], ['QA/QC', cfQaName, ['assess']], ['Safety (B)', cfSfName, ['assess']], ['ENG', cfDeptName, null]].map(([role, nm, du]) => (
                    <div key={role} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
                      <div style={{ minHeight: 30, borderBottom: '1px dotted #555', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>{cfDone ? cfImgs([[nm, du]]) : null}</div>
                      <div style={{ fontSize: 10 }}>{role}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div style={{ marginTop: 6, fontSize: 9, display: 'flex', justifyContent: 'space-between' }}><span>Effective date : 17/10/25_1/1</span><span>\\QA\Driver\DCC\Rec_Plan_Checklist\EN\Rec\</span></div>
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
