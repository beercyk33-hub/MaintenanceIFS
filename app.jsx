// สภาพอากาศวันนี้ (เขตสายไหม กทม.) จาก Open-Meteo — ไม่ต้องใช้ API key, รีเฟรชทุก 15 นาที
function HeaderWeather() {
  const KEY = 'mifs.weather.v1';
  const [w, setW] = React.useState(() => { try { const o = JSON.parse(localStorage.getItem(KEY)); return o && Date.now() - o.at < 3600000 ? o : null; } catch (e) { return null; } });
  React.useEffect(() => {
    let dead = false;
    const load = () => {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=13.92&longitude=100.65&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FBangkok&forecast_days=1';
      const aq = 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=13.92&longitude=100.65&current=pm2_5&timezone=Asia%2FBangkok';
      Promise.all([fetch(url).then(r => r.json()), fetch(aq).then(r => r.json()).catch(() => null)]).then(([j, a]) => {
        if (dead || !j || !j.current) return;
        const o = { at: Date.now(), t: j.current.temperature_2m, feel: j.current.apparent_temperature, rh: j.current.relative_humidity_2m, code: j.current.weather_code, wind: j.current.wind_speed_10m,
          max: j.daily && j.daily.temperature_2m_max && j.daily.temperature_2m_max[0], min: j.daily && j.daily.temperature_2m_min && j.daily.temperature_2m_min[0], rain: j.daily && j.daily.precipitation_probability_max && j.daily.precipitation_probability_max[0], pm: a && a.current ? a.current.pm2_5 : null };
        try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {}
        setW(o);
      }).catch(() => {});
    };
    load();
    const t = setInterval(load, 15 * 60 * 1000);
    return () => { dead = true; clearInterval(t); };
  }, []);
  if (!w) return null;
  const c = w.code;
  const [ico, txt] = c === 0 ? ['☀️', 'แจ่มใส'] : c === 1 ? ['🌤️', 'ท้องฟ้าโปร่ง'] : c === 2 ? ['⛅', 'มีเมฆบางส่วน'] : c === 3 ? ['☁️', 'มีเมฆมาก']
    : (c === 45 || c === 48) ? ['🌫️', 'หมอก'] : (c >= 51 && c <= 57) ? ['🌦️', 'ฝนปรอย'] : (c >= 61 && c <= 67) ? ['🌧️', 'ฝนตก'] : (c >= 80 && c <= 82) ? ['🌧️', 'ฝนฟ้าคะนองเป็นช่วง']
    : (c >= 95) ? ['⛈️', 'พายุฝนฟ้าคะนอง'] : ['🌡️', 'สภาพอากาศ'];
  const r0 = (x) => (x == null ? '-' : Math.round(x));
  return (
    <div className="glass-soft" title={'สภาพอากาศวันนี้ เขตสายไหม กทม. · รู้สึกเหมือน ' + r0(w.feel) + '°C · ต่ำสุด/สูงสุด ' + r0(w.min) + '/' + r0(w.max) + '°C'}
         style={{ borderRadius: 14, padding: '6px 12px', lineHeight: 1.25, display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ fontSize: '1.6rem' }}>{ico}</span>
      <div>
        <div style={{ fontSize: '0.95rem', fontWeight: 800 }}>{r0(w.t)}°C <span style={{ fontWeight: 500, fontSize: '0.78rem', color: 'var(--ink-dim)' }}>{txt}</span></div>
        <div style={{ fontSize: '0.7rem', color: 'var(--ink-dim)' }}>ชื้น {r0(w.rh)}% · ฝน {r0(w.rain)}% · ลม {r0(w.wind)} กม./ชม.</div>
        {w.pm != null && (() => { const p = w.pm; const lv = p <= 15 ? ['#1f8fd6', 'ดีมาก'] : p <= 25 ? ['#1fa463', 'ดี'] : p <= 37.5 ? ['#c79200', 'ปานกลาง'] : p <= 75 ? ['#e07a00', 'เริ่มมีผลต่อสุขภาพ'] : ['#d6335a', 'มีผลต่อสุขภาพ']; return <div style={{ fontSize: '0.72rem', fontWeight: 700, color: lv[0] }}>PM2.5 {Math.round(p)} µg/m³ · {lv[1]}</div>; })()}
      </div>
    </div>
  );
}

// วันที่และเวลาปัจจุบัน (แถบด้านบน) — อัพเดททุกวินาที
function HeaderClock() {
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const dateTxt = now.toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const timeTxt = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  return (
    <div className="glass-soft" style={{ borderRadius: 14, padding: '6px 14px', lineHeight: 1.25, textAlign: 'right' }}>
      <div style={{ fontSize: '0.74rem', color: 'var(--ink-dim)' }}>{dateTxt}</div>
      <div className="num" style={{ fontSize: '1.15rem', fontWeight: 800, letterSpacing: '0.02em' }}>{timeTxt} น.</div>
    </div>
  );
}

// ปุ่มสลับโหมดหน้าจอ ดาร์ก / ไลท์ (จำค่าไว้ในเครื่อง)
function ThemeToggleBtn() {
  const [t, setT] = React.useState(() => { try { return localStorage.getItem('mifs.theme') === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; } });
  const flip = () => {
    const n = t === 'light' ? 'dark' : 'light';
    setT(n);
    try { localStorage.setItem('mifs.theme', n); } catch (e) {}
    if (n === 'light') document.documentElement.setAttribute('data-theme', 'light'); else document.documentElement.removeAttribute('data-theme');
  };
  return (
    <button className="btn btn-ghost btn-sm" onClick={flip} title="สลับโหมดหน้าจอ ดาร์ก / ไลท์">
      {t === 'light' ? '🌙 ดาร์ก' : '☀️ ไลท์'}
    </button>
  );
}

// Main app shell, header, sidebar, and route mounting.
const { useState: _us, useEffect: _ue, useMemo: _um, useRef: _ur } = React;

function useStickyState(key, initial) {
  const [v, setV] = React.useState(() => {
    try {
      const r = localStorage.getItem(key);
      return r ? JSON.parse(r) : initial;
    } catch { return initial; }
  });
  React.useEffect(() => { localStorage.setItem(key, JSON.stringify(v)); }, [key, v]);
  return [v, setV];
}

// Global DB context
const DBContext = React.createContext(null);
const useDB = () => React.useContext(DBContext);

// ช่างซ่อมบำรุงเห็นเฉพาะเมนูเหล่านี้ (รายการเครื่องจักร/ติดตามงานซ่อม ดูได้อย่างเดียว)
const TECH_MENU = ['mywork', 'myreq', 'dashboard', 'machines', 'repair-track', 'history', 'pm', 'verify', 'techstatus', 'settings'];
// ผู้แจ้งซ่อม (Reporter) เห็นเฉพาะเมนูเหล่านี้ และเห็นข้อมูลเฉพาะพื้นที่ของแผนกตัวเอง
const REPORTER_MENU = ['repair-new', 'myreq', 'dashboard', 'history', 'repair-track', 'machines', 'settings'];
// แผนก -> พื้นที่ (area) ที่เห็นได้  (คืน null = ไม่รู้จักแผนก → ไม่จำกัด)
function deptAreas(dept) {
  const d = String(dept || '').toLowerCase().replace(/\s+/g, '');
  if (!d) return null;
  if (/ผลิต|production|prp|prc|prb|uht|(^|[^a-z])pd([^a-z]|$)/.test(d)) return ['PRP', 'PRC', 'PRB', 'UHT'];
  if (/จัดซื้อ|purchas|(^|[^a-z])pur([^a-z]|$)/.test(d)) return ['จัดซื้อ/ขนส่ง'];
  if (/wh|คลัง|warehouse/.test(d)) return ['WH'];
  if (/qa|qc|คุณภาพ|quality/.test(d)) return ['QC', 'QA', 'QC Line', 'QC Lab micro', 'QC WH'];
  if (/hr|บุคคล/.test(d)) return ['HR'];
  if (/r&d|rnd|rd|วิจัย/.test(d)) return ['RD'];
  if (/acc|บัญชี|account/.test(d)) return ['ACC'];
  if (/office|ออฟฟิศ|สำนักงาน/.test(d)) return ['OFFICE', 'Office'];
  if (/safety|saf|she|ความปลอดภัย/.test(d)) return ['SHE', 'Saf'];
  if (/env|สิ่งแวดล้อม/.test(d)) return ['Env'];
  if (/eng|วิศวกรรม|ซ่อมบำรุง/.test(d)) return ['Eng'];
  return null;
}
window.deptAreas = deptAreas;
// พื้นที่ที่ช่าง (Maintenance) รับผิดชอบ จากข้อมูลช่าง — ใช้จำกัดหน้า PM
function techAreasOf(user, db) {
  if (!user || user.role !== 'Maintenance') return null;
  const first = (x) => String(x || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ)\s*/, '').trim().split(/\s+/)[0] || '';
  const list = (db && db.technicians) || [];
  const t = list.find(x => x && x.username && String(x.username).toLowerCase() === String(user.username || '').toLowerCase())
    || list.find(x => x && first(x.name) && first(x.name) === first(user.name));
  if (!t) return null;
  const a = Array.isArray(t.areas) ? t.areas : String(t.areas || '').split(',').map(x => x.trim()).filter(Boolean);
  if (!a.length) return null;
  const up = a.map(x => String(x).toUpperCase().replace(/^SAF$/, 'SHE'));
  const real = [...new Set((db.machines || []).map(m => m.area).filter(x => x && up.includes(String(x).toUpperCase())))];
  return real.length ? real : null;
}
function reporterAreas(user, db) {
  if (!user || (user.role !== 'Reporter' && user.role !== 'DeptManager')) return null;
  let dept = user.department;
  if (!dept && db && db.users) { const u = db.users.find(x => x && x.username === user.username); dept = u && u.department; }
  const a = deptAreas(dept);
  // ผู้จัดการแผนกซ่อมบำรุง (Eng) เห็นทุกพื้นที่; แผนกอื่นเห็นเฉพาะพื้นที่ของแผนกตัวเอง
  if (user.role === 'DeptManager' && a && a.length === 1 && a[0] === 'Eng') return null;
  return a;
}
function scopeDb(db, areas) {
  if (!areas) return db;
  const machines = (db.machines || []).filter(m => areas.includes(m.area));
  const ids = new Set(machines.map(m => m.id));
  const repairRequests = (db.repairRequests || []).filter(r => areas.includes(r.area) || ids.has(r.machineId));
  const rids = new Set(repairRequests.map(r => r.id));
  return {
    ...db, machines, repairRequests,
    repairHistory: (db.repairHistory || []).filter(h => ids.has(h.machineId) || rids.has(h.requestId)),
    pmRecords: (db.pmRecords || []).filter(x => ids.has(x.machineId)),
    pmPlans: (db.pmPlans || []).filter(x => ids.has(x.machineId)),
  };
}
const NAV = [
  { key: 'mywork',       label: 'งานของฉัน',          icon: 'user',     roles: ['Maintenance'] },
  { key: 'myreview',     label: 'งานของฉัน',          icon: 'user',     reviewer: true },
  { key: 'dashboard',    label: 'Dashboard',          icon: 'dashboard' },
  { key: 'machines',     label: 'รายการเครื่องจักร', icon: 'machine'   },
  { key: 'repair-new',   label: 'เขียนใบแจ้งซ่อม',    icon: 'wrench'    },
  { key: 'repair-track', label: 'ติดตามงานซ่อม',     icon: 'bell'      },
  { key: 'myreq',        label: 'ใบแจ้งซ่อมของฉัน',   icon: 'wrench'    },
  { key: 'cooapprove',   label: 'รายการที่ต้องอนุมัติ', icon: 'check',    roles: ['COO'] },
  { key: 'qa-approve',   label: 'อนุมัติซ่อม',        icon: 'check',    roles: ['QA', 'Admin'] },
  { key: 'verify',       label: 'ทวนสอบงานซ่อม',      icon: 'check',    users: ['tech1'] },
  { key: 'techstatus',   label: 'สถานะงานช่าง',       icon: 'user',     adminOnly: true, engOnly: true, alsoUsers: ['tech1', 'tech2', 'tech3'] },
  { key: 'pm',           label: 'บำรุงรักษา (PM)',   icon: 'calendar', hideFor: ['pd_manager', 'wh_manager'] },
  { key: 'history',      label: 'ประวัติเครื่องจักร', icon: 'history'   },
  { key: 'reports',      label: 'รายงาน & สถิติ',     icon: 'chart'     },
  { key: 'iot',          label: 'เซ็นเซอร์ IoT',       icon: 'bolt', hideFor: ['pd_manager'] },
  { key: 'settings',     label: 'ตั้งค่าความเป็นส่วนตัว', icon: 'user'   },
  { key: 'admin',        label: 'ส่วนผู้ดูแลระบบ',    icon: 'shield', hideFor: ['pd_manager', 'wh_manager'] },
];

const Header = ({ db, conn, pending, onTest, onLoad, onNav, onMenu, sidebarCollapsed, currentUser, onUserClick }) => (
  <div className="glass rounded-3xl px-5 py-4 fade-in">
    <div className="flex items-center gap-3 flex-wrap">
      <button className="btn btn-ghost btn-sm" onClick={onMenu} aria-label="Toggle sidebar" title="Toggle sidebar">
        <Icon name={sidebarCollapsed ? "filter" : "close"} size={18} />
      </button>
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="rounded-2xl flex items-center justify-center"
             style={{
               width: 52, height: 52, flex: 'none',
               background: 'rgba(255,255,255,0.96)',
               border: '1px solid rgba(56,224,255,0.35)',
               boxShadow: '0 10px 30px -10px rgba(56,224,255,0.5)',
               overflow: 'hidden',
             }}>
          <img src="assets/logo.png" alt="IFS Maintenance" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <div style={{
              fontSize: 'clamp(1.4rem,2vw,1.85rem)', fontWeight: 800,
              background: 'linear-gradient(90deg, #ffffff 30%, #8ad6ff 100%)',
              WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
              letterSpacing: '-0.01em', lineHeight: 1,
            }}>{db.settings.systemName}</div>
            <ConnDot conn={conn} pending={pending} />
          </div>
          <div className="mt-1.5 flex items-center gap-x-4 gap-y-1 flex-wrap" style={{ fontSize: '0.82rem', color: 'var(--ink-dim)' }}>
            <span className="flex items-center gap-1.5"><Icon name="location" size={13} />{db.settings.company}</span>
            <span className="flex items-center gap-1.5"><Icon name="machine" size={13} />{db.settings.department}</span>
            <span className="flex items-center gap-1.5"><Icon name="user" size={13} />{db.settings.owner}</span>
          </div>
        </div>
      </div>
      <div className="app-toolbar flex items-center gap-2 flex-wrap">
        <ThemeToggleBtn />
        {window.NotificationBell && <window.NotificationBell onNav={onNav} />}
        {window.UserChip && <window.UserChip user={currentUser} onClick={onUserClick} />}
        <HeaderWeather />
        <HeaderClock />
      </div>
    </div>
  </div>
);

const ConnDot = ({ conn, pending }) => {
  const label = { online: 'Google Sheet: ออนไลน์', offline: 'ออฟไลน์ (ใช้ข้อมูลในเครื่อง)', loading: 'กำลังเชื่อมต่อ...' }[conn] || 'ไม่ทราบ';
  const cls   = { online: 'dot-good', offline: 'dot-bad', loading: 'dot-warn' }[conn] || 'dot-warn';
  return (
    <span className="tag" style={{ background: 'rgba(255,255,255,0.05)' }}>
      <span className={'dot ' + cls} />
      <span style={{ fontSize: '0.74rem' }}>{label}</span>
      {pending > 0 && <span style={{ fontSize: '0.7rem', color: '#ffd580', marginLeft: 6 }}>· รอส่ง {pending}</span>}
    </span>
  );
};

const Sidebar = ({ route, onNav, mobileOpen, onCloseMobile, collapsed = false, currentUser }) => (
  <>
    {mobileOpen && (
      <div className="lg:hidden fixed inset-0 z-[70]" style={{ background: 'rgba(2,4,15,0.6)' }} onClick={onCloseMobile} />
    )}
    <aside className={'glass rounded-3xl p-3 sidebar-mobile ' + (mobileOpen ? 'open' : '')}
           style={{ width: collapsed ? '70px' : '240px', position: 'sticky', top: 16, alignSelf: 'flex-start', transition: 'width 0.25s ease', overflow: 'hidden' }}>
      <nav className="flex flex-col gap-1">
        {NAV.filter(n => (!n.adminOnly || (currentUser && currentUser.role === 'Admin') || (n.alsoUsers && currentUser && n.alsoUsers.includes(String(currentUser.username || '').toLowerCase()))) && (!n.engOnly || window.__engAdmin || (n.alsoUsers && currentUser && n.alsoUsers.includes(String(currentUser.username || '').toLowerCase()))) && (!n.roles || (currentUser && n.roles.includes(currentUser.role))) && (!n.users || (currentUser && n.users.includes(String(currentUser.username || '').toLowerCase()))) && !(n.hideFor && currentUser && n.hideFor.includes(String(currentUser.username || '').toLowerCase())) && (!n.reviewer || (currentUser && window.isReviewer && window.isReviewer(currentUser))) && !(currentUser && currentUser.role === 'Maintenance' && !TECH_MENU.includes(n.key)) && !(currentUser && currentUser.role === 'Reporter' && !REPORTER_MENU.includes(n.key)) && !(currentUser && currentUser.role === 'COO' && ['repair-new', 'myreq', 'pm', 'iot', 'admin'].includes(n.key))).map(n => (
          <div key={n.key}
               className={'nav-link ' + (route === n.key ? 'active' : '')}
               onClick={() => { onNav(n.key); onCloseMobile(); }}
               title={collapsed ? n.label : ''}
               style={{ justifyContent: collapsed ? 'center' : 'flex-start', transition: 'all 0.25s ease' }}>
            <Icon name={n.icon} size={17} style={{ flexShrink: 0 }} />
            {!collapsed && <span style={{ transition: 'opacity 0.25s ease' }}>{n.label}</span>}
          </div>
        ))}
      </nav>
      {!collapsed && (
        <div className="mt-3 pt-3 border-t" style={{ borderColor: 'var(--line)', transition: 'opacity 0.25s ease' }}>
          <div style={{ fontSize: '0.72rem', color: 'var(--ink-faint)', padding: '0 0.5rem' }}>
            เวอร์ชัน V.1 · ระบบซ่อมบำรุงออนไลน์
          </div>
        </div>
      )}
    </aside>
  </>
);

const Footer = () => (
  <div className="text-center py-6" style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}>
    © 2026 ผู้พัฒนา Narongsak C - V.1
  </div>
);

// Admin gate dialog — accepts any approved account with the Admin role.
async function adminLogin(users) {
  const r = await window.Swal.fire({
    title: 'เข้าสู่ระบบผู้ดูแล',
    html:
      '<input id="swl-u" class="swal2-input" placeholder="Username" autocomplete="off"/>' +
      '<input id="swl-p" type="password" class="swal2-input" placeholder="Password"/>',
    focusConfirm: false,
    confirmButtonText: 'เข้าสู่ระบบ',
    showCancelButton: true,
    cancelButtonText: 'ยกเลิก',
    preConfirm: async () => {
      const u = document.getElementById('swl-u').value.trim().toLowerCase();
      const p = document.getElementById('swl-p').value;
      const user = (users || []).find(x => String(x.username).toLowerCase() === u);
      const ok = user && user.role === 'Admin' && window.userStatus(user) === 'approved'
                 && await window.verifyPassword(user, p);
      if (!ok) {
        window.Swal.showValidationMessage('Username หรือ Password ไม่ถูกต้อง');
        return false;
      }
      return { u };
    }
  });
  return !!r.isConfirmed;
}

function App() {
  const [db, setDb] = React.useState(() => window.DB.load());
  const [route, setRoute] = useStickyState('mifs.route', 'dashboard');
  const [conn, setConn] = React.useState('offline');
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useStickyState('mifs.sidebar-collapsed', false);
  const [isMobile, setIsMobile] = React.useState(() => window.matchMedia('(max-width: 900px)').matches);
  const [adminUnlocked, setAdminUnlocked] = React.useState(false);
  const [currentUser, setCurrentUser] = React.useState(() => (window.loadCurrentUser ? window.loadCurrentUser() : null));
  const [loginOpen, setLoginOpen] = React.useState(false);
  const [loginMessage, setLoginMessage] = React.useState('');

  const login = (u) => { if (u && u.role === 'Maintenance') setRoute('mywork'); if (u && u.role === 'Reporter') setRoute('repair-new'); if (u && (u.role === 'QA' || u.role === 'Safety')) setRoute('myreview'); setCurrentUser(u); window.saveCurrentUser && window.saveCurrentUser(u); setLoginOpen(false); setLoginMessage(''); };
  const logout = () => { setCurrentUser(null); window.saveCurrentUser && window.saveCurrentUser(null); };
  const requestLogin = (msg) => { setLoginMessage(msg || ''); setLoginOpen(true); };

  // Registration / approval: users live in localStorage and are mirrored to
  // the "Users" Google Sheet so a registration made on one device can be
  // approved (and then used) on another.
  const applyUsers = (merged) => setDbAndSave(prev => ({ ...prev, users: merged }));
  const registerUser = (user) => setDbAndSave(prev => ({ ...prev, users: [...(prev.users || []), user] }));

  // Expose globally so any page/dialog can prompt login + check the user.
  React.useEffect(() => {
    window.__currentUser = currentUser;
    window.__requestLogin = requestLogin;
    // อัปเดตผู้ใช้ของเครื่องนี้ในตารางแจ้งเตือนทันทีที่ล็อกอิน (ไม่ต้องรอเปิดกระดิ่ง)
    if (currentUser && window.Push) { try { window.Push.sync(); } catch (e) {} }
  }, [currentUser]);

  React.useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const handler = (e) => setIsMobile(e.matches);
    mq.addEventListener ? mq.addEventListener('change', handler) : mq.addListener(handler);
    return () => {
      mq.removeEventListener ? mq.removeEventListener('change', handler) : mq.removeListener(handler);
    };
  }, []);

  // On mobile we force sidebar to expanded (so labels show in the horizontal strip).
  const effectiveCollapsed = isMobile ? false : sidebarCollapsed;

  // helpers exposed to pages
  const setDbAndSave = (updater) => {
    setDb(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      window.DB.save(next);
      if (window.Cloud && next !== prev) window.Cloud.track(prev, next);
      if (window.Notify && next !== prev) window.Notify.silent(next);     // own change: remember, don't notify
      return next;
    });
  };

  // ----- connectivity actions -----
  const testConn = async (silent) => {
    setConn('loading');
    const r = await window.Api.ping();
    if (r && r.ok) {
      setConn('online');
      if (!silent) toast('success', 'เชื่อมต่อ Google Sheet สำเร็จ');
    } else {
      setConn('offline');
      if (!silent) {
        window.Swal.fire({
          icon: 'warning',
          title: 'ไม่สามารถเชื่อมต่อ Google Sheet ได้',
          html: '<div style="text-align:left;font-size:.92rem;line-height:1.6">' +
                'ระบบจะใช้งานในโหมดออฟไลน์ (เก็บข้อมูลในเครื่อง) ได้ตามปกติ<br/><br/>' +
                '<b>หมายเหตุ:</b> Apps Script Web App ต้อง<br/>' +
                '• Deploy เป็น <code>Web app</code><br/>' +
                '• <code>Execute as: Me</code>, <code>Who has access: Anyone</code><br/>' +
                '• รองรับ action: <code>ping, init, list, append, update, remove, bulkPut</code><br/>' +
                '<small style="color:var(--ink-faint)">รายละเอียด error: ' + ((r && r.error) || 'unknown') + '</small></div>',
        });
      }
    }
  };

  // Merge sheet data into the local db without re-queuing it for upload.
  const applyCloud = (data, opts) => setDb(prev => {
    const next = window.Cloud.merge(prev, data, opts);
    // someone else's change → notify (also runs when nothing changed, to set the baseline on first start)
    if (window.Notify) window.Notify[opts && opts.union ? 'quiet' : 'process'](next);
    if (JSON.stringify(next) === JSON.stringify(prev)) return prev;
    window.DB.save(next);
    window.Cloud.latest = next;
    return next;
  });

  const loadFromCloud = async () => {
    setConn('loading');
    window.Swal.fire({ title: 'กำลังโหลดข้อมูล...', didOpen: () => window.Swal.showLoading(), allowOutsideClick: false });
    const r = await window.Cloud.pull();
    window.Swal.close();
    if (!r.ok) {
      setConn('offline');
      window.Swal.fire({
        icon: 'info', title: 'ใช้ข้อมูลในเครื่อง',
        text: 'ดึงข้อมูลจาก Google Sheet ไม่ได้ ระบบจะใช้ข้อมูลที่บันทึกไว้ในเครื่องแทน',
      });
      return;
    }
    setConn('online');
    if (!r.initialized) {
      window.Swal.fire({
        icon: 'info', title: 'Google Sheet นี้ยังไม่ได้ตั้งค่าเริ่มต้น',
        text: 'ไปที่ ส่วนผู้ดูแลระบบ → การเชื่อมต่อ แล้วกด "อัปโหลดข้อมูลทั้งหมดขึ้น Google Sheet" ก่อน',
      });
      return;
    }
    applyCloud(r.data);
    toast('success', 'ดึงข้อมูลจาก Google Sheet เรียบร้อย');
  };

  // Google Sheet is the database. Runs on start, every ~20 s, on focus and after
  // connection settings change. Asks the script for a tiny change counter first
  // and only downloads the sheets when something changed.
  const lastVer = React.useRef(null);
  const busyRef = React.useRef(false);

  // First device to connect to an empty sheet uploads the starting data.
  const autoInit = async () => {
    const p = await window.Api.ping();
    if (!(p && p.ok && p.version >= 4)) return false;        // old script: leave alone
    const r = await window.Cloud.pushAll(window.DB.load(), { includeDemo: false });
    if (r.ok) toast('success', 'ตั้งค่าฐานข้อมูล Google Sheet ให้อัตโนมัติแล้ว');
    return r.ok;
  };

  const autoPull = async (force) => {
    if (!window.Cloud || busyRef.current) return;
    if (document.hidden && !force) return;
    busyRef.current = true;
    try {
      const v = await window.Api.version();
      const ver = v && v.ok && v.ver != null ? String(v.ver) : null;
      if (!force && ver !== null && ver === lastVer.current) { setConn('online'); return; }   // nothing changed
      const r = await window.Cloud.pull();
      if (!r.ok) { setConn('offline'); return; }
      setConn('online');
      if (!r.initialized) {
        if (await autoInit()) lastVer.current = null;
        return;
      }
      if (r.data) applyCloud(r.data);
      if (window.syncUsersFromCloud) {
        const us = await window.syncUsersFromCloud(window.DB.load().users || []);
        if (us) { if (window.Notify) window.Notify.onUsers(window.DB.load().users || [], us); applyUsers(us); }
      }
      lastVer.current = ver;
      window.Cloud.flush();
    } finally { busyRef.current = false; }
  };
  window.__syncNow = () => { lastVer.current = null; return autoPull(true); };

  // ping silently on mount
  const [syncPending, setSyncPending] = React.useState(() => (window.Cloud ? window.Cloud.pending() : 0));
  React.useEffect(() => {
    if (!window.Cloud) return;
    const off = window.Cloud.onChange(st => setSyncPending(st.pending));
    autoPull(true);
    const timer = setInterval(() => autoPull(false), 20000);
    const vis = () => { if (!document.hidden) autoPull(false); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('focus', vis);
    return () => { off(); clearInterval(timer); document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', vis); };
  }, []);

  React.useEffect(() => {
    testConn(true);
  }, []);

  // admin gate
  React.useEffect(() => {
    if (route === 'admin' && !adminUnlocked) {
      adminLogin(db.users).then(ok => {
        if (ok) setAdminUnlocked(true);
        else setRoute('dashboard');
      });
    }
  }, [route]);

  // ----- page render -----
  // ช่างซ่อมบำรุงเปิดได้เฉพาะเมนูของช่าง — หน้าอื่นพาไป "งานของฉัน"
  const techBlocked = !!currentUser && currentUser.role === 'Maintenance' && !TECH_MENU.includes(route);
  const repBlocked = !!currentUser && currentUser.role === 'Reporter' && !REPORTER_MENU.includes(route);
  const repAreas = reporterAreas(currentUser, db);
  window.__reporterAreas = repAreas;
  // แผนกของผู้ใช้ (ตอนล็อกอินไม่ได้เก็บแผนกไว้ในเซสชัน) — ใช้ตรวจสิทธิ์ตรวจรับงานของ QA / Safety
  window.__deptOf = (un) => { const uu = (db.users || []).find(x => x && x.username === un); return (uu && uu.department) || ''; };
  // ชื่อ COO (ผู้จัดการทั่วไป) ที่อนุมัติใช้งานแล้ว — ใช้ใส่ช่อง 'อนุมัติซ่อม' ในใบแจ้งซ่อม PDF
  window.__cooName = () => { const us = (db.users || []).filter(x => x && x.role === 'COO'); const uu = us.find(x => !x.status || x.status === 'approved') || us[0]; return (uu && uu.name) || ''; };
  // หาผู้ใช้จากชื่อ (ลายเซ็นเก็บตาม username แต่ใบงานเก็บเป็นชื่อ) — ใช้จับคู่ลายเซ็นใน PDF
  window.__userByName = (nm) => {
    const k = String(nm || '').replace(/\s+/g, ''); if (!k) return null;
    const us = (db.users || []).filter(x => x && x.name);
    const exact = us.find(x => String(x.name).replace(/\s+/g, '') === k);
    if (exact) return exact;
    // ใบเก่าเก็บชื่อแค่ชื่อแรก (เช่น "ณัฐวัตร") → จับคู่ด้วยชื่อแรก ถ้าตรงคนเดียว (หรือมีลายเซ็นคนเดียว)
    const strip = (t) => String(t || '').trim().replace(/^(นางสาว|น\.ส\.|นาย|นาง|คุณ)\s*/, '').trim();
    const fw = (t) => strip(t).split(/\s+/)[0];
    const f = fw(nm); if (!f) return null;
    const m = us.filter(x => fw(x.name) === f);
    if (m.length === 1) return m[0];
    const sg = m.filter(x => window.Sigs && (window.Sigs.byUser(x.username) || window.Sigs.byUser(String(x.username).toLowerCase())));
    return sg.length === 1 ? sg[0] : null;
  };
  // ผู้จัดการแผนกที่ดูแลพื้นที่ (เจ้าของพื้นที่) — ใช้ใส่ช่อง 'เจ้าของพื้นที่' ในใบแจ้งซ่อม PDF
  window.__areaManager = (area) => { const ar = String(area || '').toLowerCase(); if (!ar) return null; const ao = window.AreaOwners && window.AreaOwners.get(ar); if (ao && ao.username) { const au = (db.users || []).find(x => x && String(x.username).toLowerCase() === ao.username.toLowerCase()); return au || { username: ao.username, name: ao.name }; } return (db.users || []).find(x => x && x.role === 'DeptManager' && (!x.status || x.status === 'approved') && (deptAreas(x.department) || []).some(a => String(a).toLowerCase() === ar)) || null; };
  // หัวหน้าแผนกของแผนกหนึ่ง (ผู้จัดการแผนก; แผนก Safety/QA ที่ไม่มีผู้จัดการให้ใช้ผู้ใช้บทบาท Safety/QA)
  window.__deptHead = (dept) => {
    const da = deptAreas(dept); if (!da) return null;
    const us = (db.users || []).filter(x => x && (!x.status || x.status === 'approved'));
    const same = (u) => (deptAreas(u.department) || []).some(a => da.some(b => String(a).toLowerCase() === String(b).toLowerCase()));
    let h = us.find(u => u.role === 'DeptManager' && same(u));
    if (h) return h;
    const d = String(dept).toLowerCase();
    if (/safety|saf|she|ความปลอดภัย/.test(d)) h = us.find(u => u.role === 'Safety');
    else if (/qa|qc|คุณภาพ|quality/.test(d)) h = us.find(u => u.role === 'QA');
    return h || null;
  };
  // เจ้าของพื้นที่อัตโนมัติ: ถ้าผู้เขียนเขียนให้พื้นที่ของแผนกอื่น (เช่น Safety เขียนให้ WH) → หัวหน้าแผนกของผู้เขียนเซ็น, ถ้าเขียนให้พื้นที่ตัวเอง → ผู้จัดการพื้นที่นั้น
  window.__ownerFor = (area, reporterName, deptText) => {
    const w = reporterName && window.__userByName ? window.__userByName(reporterName) : null;
    const dept = (w && (w.department || (window.__deptOf && window.__deptOf(w.username)))) || deptText || '';
    const wa = dept ? deptAreas(dept) : null;
    const ar = String(area || '').toLowerCase();
    // อ้างอิงตามที่ Admin กำหนดไว้ (แท็บ "เจ้าของพื้นที่"): ผู้เขียนถูกกำหนดเป็นผู้เขียนของพื้นที่ใด → ผู้จัดการของพื้นที่บ้านของผู้เขียนเป็นเจ้าของพื้นที่
    if (w && window.AreaOwners && window.AreaOwners.all) {
      const un = String(w.username).toLowerCase();
      const homes = Object.values(window.AreaOwners.all() || {}).filter(x => x && String(x.writers || '').split(',').map(t => t.trim().toLowerCase()).includes(un));
      if (homes.length) {
        if (homes.some(h => String(h.area).toLowerCase() === ar)) return window.__areaManager(area);
        const wal = (wa || []).map(x => String(x).toLowerCase());
        const home = homes.find(h => wal.includes(String(h.area).toLowerCase())) || homes[0];
        const m = window.__areaManager(home.area);
        if (m) return m;
      }
    }
    if (wa && ar && !wa.some(a => String(a).toLowerCase() === ar)) { const h = window.__deptHead(dept); if (h) return h; }
    return window.__areaManager(area);
  };
  window.__engAdmin = !!currentUser && currentUser.role === 'Admin' && (() => { let d = currentUser.department; if (!d) { const uu = (db.users || []).find(x => x && x.username === currentUser.username); d = uu && uu.department; } return !d || /eng|วิศวกรรม|ซ่อมบำรุง/i.test(String(d)); })();
  const viewDb = scopeDb(db, repAreas);
  const props = { db: viewDb, setDb: setDbAndSave, nav: setRoute, conn, currentUser, requestLogin };
  const techAr = route === 'pm' ? techAreasOf(currentUser, db) : null;
  const pmProps = techAr ? { ...props, db: scopeDb(db, techAr) } : props;
  let page = null;
  const navHidden = !!currentUser && NAV.some(n => n.key === route && n.hideFor && n.hideFor.includes(String(currentUser.username || '').toLowerCase()));
  switch (techBlocked ? 'mywork' : repBlocked ? 'repair-new' : navHidden ? 'dashboard' : route) {
    case 'dashboard':    page = <window.PageDashboard {...props} />; break;
    case 'machines':     page = <window.PageMachines {...props} />; break;
    case 'repair-new':   page = <window.PageRepairRequest {...props} />; break;
    case 'repair-track': page = <window.PageRepairTracking {...props} />; break;
    case 'repair-rec':   page = <window.PageMyJobs {...props} />; break; // เมนูบันทึกการซ่อมเดิมย้ายมาเป็น "ปิดใบแจ้งซ่อม" ในหน้างานที่ได้รับมอบหมาย
    case 'pm':           page = <window.PagePM {...pmProps} />; break;
    case 'settings':     page = <window.PageSettings {...props} />; break;
    case 'history':      page = <window.PageMachineHistory {...props} />; break;
    case 'reports':      page = <window.PageReports {...props} />; break;
    case 'iot':          page = <window.PageIoT {...props} />; break;
    case 'assign':       page = <window.PageAssign {...props} />; break;
    case 'techstatus':   page = (window.__engAdmin || ['tech1', 'tech2', 'tech3'].includes(String((currentUser && currentUser.username) || '').toLowerCase())) ? <window.PageTechStatus {...props} /> : <window.PageDashboard {...props} />; break;
    case 'signatures':   page = window.__engAdmin ? <window.PageSignatures {...props} /> : <window.PageDashboard {...props} />; break;
    case 'verify':       page = (window.PageVerify ? <window.PageVerify {...props} /> : <window.PageDashboard {...props} />); break;
    case 'qa-approve':   page = (window.PageQaApprove ? <window.PageQaApprove {...props} /> : <window.PageDashboard {...props} />); break;
    case 'myjobs':       page = <window.PageMyJobs {...props} />; break;
    case 'myreview':     page = (window.PageReviewerWork ? <window.PageReviewerWork {...props} /> : <window.PageDashboard {...props} />); break;
    case 'cooapprove':   page = (window.PageCooApprove ? <window.PageCooApprove {...props} /> : <window.PageDashboard {...props} />); break;
    case 'myreq':        page = (window.PageMyRequests ? <window.PageMyRequests {...props} /> : <window.PageDashboard {...props} />); break;
    case 'mywork':       page = <window.PageMyWork {...props} />; break;
    case 'admin':        page = adminUnlocked ? <window.PageAdmin {...props} /> : null; break;
    default: page = <window.PageDashboard {...props} />;
  }

  const sidebarWidth = effectiveCollapsed ? '70px' : '240px';

  return (
    <DBContext.Provider value={{ db, setDb: setDbAndSave }}>
      <div className="mx-auto px-2 sm:px-3 md:px-4 lg:px-6 py-2 sm:py-3 md:py-4 lg:py-6" style={{ maxWidth: '100vw', overflowX: 'hidden' }}>
        <Header db={db} conn={conn} pending={syncPending}
                onTest={() => testConn(false)} onLoad={loadFromCloud}
                onNav={setRoute} onMenu={() => setSidebarCollapsed(!sidebarCollapsed)}
                sidebarCollapsed={effectiveCollapsed}
                currentUser={currentUser}
                onUserClick={() => currentUser ? logout() : requestLogin('')} />
        {!currentUser ? (
          <div className="glass rounded-3xl p-8 mt-4 fade-in" style={{ textAlign: 'center', maxWidth: 520, margin: '24px auto 0' }}>
            <div style={{ fontWeight: 800, fontSize: '1.2rem' }}>กรุณาเข้าสู่ระบบ</div>
            <div style={{ color: 'var(--ink-dim)', margin: '8px 0 16px', fontSize: '0.9rem' }}>ต้องเข้าสู่ระบบก่อนจึงจะดูข้อมูลได้</div>
            <button className="btn btn-primary" onClick={() => requestLogin('')}>เข้าสู่ระบบ</button>
          </div>
        ) : (
        <div className="mt-2 sm:mt-3 md:mt-4 main-layout" style={{ '--sidebar-w': sidebarWidth }}>
          <div className="sidebar-cell" style={{ minWidth: 0, transition: 'width 0.25s ease' }}>
            <Sidebar route={route} onNav={setRoute} mobileOpen={false} onCloseMobile={() => {}} collapsed={effectiveCollapsed} currentUser={currentUser} />
          </div>
          <main style={{ minWidth: 0 }} key={route}>
            <div className="fade-in">{page}</div>
          </main>
        </div>
        )}
        <Footer />
      </div>
      {(loginOpen || !currentUser) && window.LoginDialog && (
        <window.LoginDialog
          users={db.users || []}
          message={loginMessage}
          onClose={() => { setLoginOpen(false); setLoginMessage(''); }}
          onLogin={login}
          onUsersSync={applyUsers}
          onRegister={registerUser}
        />
      )}
    </DBContext.Provider>
  );
}

// Expose
window.useDB = useDB;
window.DBContext = DBContext;
window.App = App;

// Mount immediately (Babel runs these scripts after DOMContentLoaded already fired)
(function mount() {
  const el = document.getElementById('root');
  if (!el) { setTimeout(mount, 30); return; }
  const root = ReactDOM.createRoot(el);
  // Show the real error on screen (instead of a blank page) if the app crashes while rendering.
  class Boundary extends React.Component {
    constructor(p) { super(p); this.state = { err: null }; }
    static getDerivedStateFromError(err) { return { err }; }
    componentDidCatch(err, info) { try { console.error(err, info && info.componentStack); } catch (e) {} }
    render() {
      if (!this.state.err) return this.props.children;
      const e = this.state.err;
      const stack = String((e && e.stack) || '').split('\n').slice(0, 2).join(' | ');
      const missing = ['PageDashboard','PageMachines','PageRepairRequest','PageRepairTracking','PageRepairRecord','PagePM','PageMachineHistory','PageReports','PageIoT','PageAdmin','NotificationBell','UserChip','LoginDialog'].filter(k => !window[k]);
      const diag = 'ขาด: ' + (missing.join(', ') || '-') + ' | โหลดไม่สำเร็จ: ' + ((window.__loadErrs || []).join(', ') || '-') + ' | ' + (window.__errs || []).slice(-3).join(' ; ');
      return (
        <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, textAlign: 'center', color: '#fff' }}>
          <div style={{ fontSize: '1.1rem', fontWeight: 700 }}>แอปเกิดข้อผิดพลาด</div>
          <div style={{ fontSize: '.8rem', opacity: .85, maxWidth: 520, wordBreak: 'break-word' }}>{String((e && e.message) || e)}</div>
          <div style={{ fontSize: '.65rem', opacity: .6, maxWidth: 520, wordBreak: 'break-word' }}>{stack}</div>
          <div style={{ fontSize: '.7rem', opacity: .85, maxWidth: 520, wordBreak: 'break-word' }}>{diag}</div>
          <button onClick={() => location.reload()} style={{ padding: '10px 22px', borderRadius: 12, border: 0, background: '#38e0ff', color: '#06203a', fontWeight: 700 }}>โหลดใหม่</button>
        </div>
      );
    }
  }
  root.render(<Boundary><App /></Boundary>);
})();
