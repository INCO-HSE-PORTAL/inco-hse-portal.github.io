/* INCO HSE Portal – hosted version (static website + Firebase Auth + Cloud Firestore)
 * Settings: config.js · Access rules: firestore.rules · Guide: README.md
 * Sections below: helpers, projects, workbook schema, state, parsing, metrics, data access,
 * navigation, charts, dashboard views, users, settings, upload/approve, Excel files, HSEMS,
 * sign-in and live updates. */
{
'use strict';
const CFG = window.HSE_CONFIG || {};
let YEAR = CFG.defaultYear || new Date().getFullYear();
const M = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = v => (Math.round(v || 0)).toLocaleString('en-US');
const fmt2 = v => v == null ? '–' : (+v).toFixed(2);
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const toD = s => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dLabel = s => { const d = toD(s); return d ? `${String(d.getDate()).padStart(2,'0')}-${M[d.getMonth()]}-${d.getFullYear()}` : '–'; };
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const dtLabel = iso => { if (!iso) return '–'; const d = new Date(iso); return `${dLabel(isoDay(d))} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; };
const mi = s => s ? Number(s.slice(5, 7)) - 1 : -1;
const dim = (y, m) => new Date(y, m + 1, 0).getDate();

/* ---------- projects (the list lives in the database; config.js seeds it on first setup) ---------- */
let PROJECTS = [];            // active projects as [id, code, type 'p'|'w'], in display order
const PCODE = {}, PID = {};   // id -> code, normalised code -> id (archived projects included)
function rebuildProjects() {
  const all = Object.entries(S.projects).filter(([, p]) => p && p.code);
  PROJECTS = all.filter(([, p]) => !p.archived)
    .sort((a, b) => (a[1].order ?? 999) - (b[1].order ?? 999) || a[1].code.localeCompare(b[1].code, 'en', {numeric:true}))
    .map(([id, p]) => [id, p.code, p.type === 'w' ? 'w' : 'p']);
  Object.keys(PCODE).forEach(k => delete PCODE[k]); Object.keys(PID).forEach(k => delete PID[k]);
  all.forEach(([id, p]) => { PCODE[id] = p.code; PID[norm(p.code)] = id; });
}
const TEAM0 = {managers:0, engineers:0, officers:0, admin:0, ptwc:0};
const proj = pid => {
  const s = S.projects[pid] || {};
  return {name:'[Project name – to be provided]', client:'', epc:'', manager:'[Name]', ...s, team:{...TEAM0, ...(s.team || {})}, code:PCODE[pid] || pid, type:s.type === 'w' ? 'w' : 'p'};
};
const company = () => ({corpManager:'[Name]', trfrTarget:5, ltifrTarget:0, base:1000000, deadlineDay:CFG.defaultDeadlineDay || 5, ...S.company, year:YEAR});
const firstPid = () => PROJECTS[0]?.[0] || null;
const activeP = () => PROJECTS;
/* monthly upload deadline: month M is due on day N of month M+1 (N set in Settings) */
function dueInfo(pid) {
  const C = company(), t = today(), exp = t.getFullYear() > YEAR ? 11 : t.getMonth() - 1;
  if (exp < 0) return null;
  const due = new Date(YEAR, exp + 1, C.deadlineDay), app = S.appStatus[pid]?.lastMonth ?? -1, sub = S.subStatus[pid];
  if (app >= exp) return {k:'ok', txt:`${M[exp]} data approved`, bg:'#C0DD97', fg:'#173404', ic:'ti-circle-check'};
  if (sub?.status === 'submitted' && (sub.lastMonth ?? -1) >= exp) return {k:'wait', txt:`${M[exp]} submitted · awaiting approval`, bg:'#FAC775', fg:'#412402', ic:'ti-clock'};
  if (t > due) return {k:'late', txt:`${M[exp]} overdue · was due ${dLabel(isoDay(due))}`, bg:'#F7C1C1', fg:'#501313', ic:'ti-alarm'};
  return {k:'due', txt:`${M[exp]} due by ${dLabel(isoDay(due))}`, bg:'#B5D4F4', fg:'#042C53', ic:'ti-calendar-due'};
}
const dueChip = pid => { const d = dueInfo(pid); return d ? `<span class="chip" style="background:${d.bg};color:${d.fg}"><i class="ti ${d.ic}" aria-hidden="true"></i>Monthly upload: ${esc(d.txt)}</span>` : ''; };

/* ---------- workbook schema ---------- */
const L = {
  ObsType:['Positive','Unsafe Act','Unsafe Condition'], TrType:['HSE Induction','Internal','External'],
  SubAppr:['Submitted','Approved'], MeetType:['Welfare Committee','HSE Performance with Site Management','Internal HSE Meeting'],
  InspType:['Senior Management','Camp','Focused'], IntExt:['Internal','Cross Area','External'], OpenClosed:['Open','Closed'], YesNo:['Yes','No'],
  ApprType:['Appreciation Issued','Recognition from Client'], ErtRole:['ERT Leader','Fire Warden','First Aider','Rescue Team','Spill Response'],
  DrillStatus:['Planned','Conducted','Missed'],
  IncType:['Fatality','Lost Time Injury (LTI)','Restricted Workday Case (RWC)','Medical Treatment Case (MTC)','First Aid Case (FAC)','Occupational Illness','Heat Illness','Serious Dangerous Occurrence','Vehicle / Traffic Incident','Security Breach','Fire Incident','Equipment / Property Damage','Environmental Incident']};
const SCHEMA = {
  Manpower:{sheet:'HSE Snapshot', date:'m', req:['m'], cols:[['m','Month','date'],['dir','INCO Direct Employees','num'],['ind','INCO Indirect Employees','num'],['sdir','Subcontractor Direct Employees','num'],['sind','Subcontractor Indirect Employees','num'],['wd','Worked Days','num'],['hse','HSE Staff on Site','num'],['nh','Normal Hours','num'],['ot','Overtime Hours','num']]},
  Monthly:{sheet:'Monthly Figures', date:'m', req:['m'], cols:[['m','Month','date'],['nm','Near Miss Reports','num'],['esc','HSE Escalations','num'],['cmp','HSE Campaigns','num'],['tbt','Toolbox Talk Sessions','num'],['lhs','Legal H&S Compliance','YesNo'],['len','Legal Environmental Compliance','YesNo']]},
  Waste:{sheet:'Waste', date:'m', req:['m'], cols:[['m','Month','date'],['gw','General Waste (kg)','num'],['fw','Food Waste (kg)','num'],['mw','Metal Waste (kg)','num'],['ww','Wooden Waste (kg)','num'],['pw','Paper and Cardboard (kg)','num'],['plw','Plastic Waste (kg)','num'],['hs','Hazardous Waste Solid (kg)','num'],['hl','Hazardous Waste Liquid (kg)','num'],['rc','Recycled / Diverted (kg)','num']]},
  Observations:{sheet:'Observations', date:'d', req:['d','t'], cols:[['d','Date','date'],['t','Observation Type','ObsType'],['c','Category','text'],['a','Area','text'],['x','Description','text'],['s','Status','OpenClosed'],['by','Observed By','text']]},
  Trainings:{sheet:'Trainings', date:'d', req:['d','t'], cols:[['d','Date','date'],['t','Training Type','TrType'],['ti','Training Title','text'],['pr','Trainer / Provider','text'],['n','No. of Attendees','num'],['h','Duration (hrs)','num']]},
  Incidents:{sheet:'Incidents', date:'d', req:['d','t'], cols:[['d','Date','date'],['t','Incident Type','IncType'],['ref','Incident Ref','text'],['loc','Location','text'],['x','Description','text'],['dl','Days Lost','num'],['s','Status','OpenClosed']]},
  RiskAssessments:{sheet:'Risk Assessments', date:'d', req:['d'], cols:[['ref','RA Ref','text'],['ti','RA Title','text'],['d','Date Submitted','date'],['s','Status','SubAppr'],['da','Date Approved','date']]},
  Meetings:{sheet:'Meetings', date:'d', req:['d','t'], cols:[['d','Date','date'],['t','Meeting Type','MeetType'],['ch','Chaired By','text'],['n','No. of Attendees','num'],['ref','MOM Ref','text']]},
  Documents:{sheet:'Documents', date:'d', req:['d'], cols:[['ref','Doc Ref','text'],['ti','Document Title','text'],['ty','Document Type','text'],['d','Date Submitted','date'],['s','Status','SubAppr'],['da','Date Approved','date']]},
  Inspections:{sheet:'Inspections', date:'d', req:['d','t'], cols:[['d','Date','date'],['t','Inspection Type','InspType'],['a','Area','text'],['by','Inspected By','text'],['ref','Report Ref','text']]},
  Audits:{sheet:'Audits', date:'d', req:['d','t'], cols:[['d','Date','date'],['t','Audit Type','IntExt'],['by','Audited By','text'],['nf','No. of Findings','num'],['s','Status','OpenClosed'],['dc','Date Closed','date']]},
  Appreciation:{sheet:'Appreciation', date:'d', req:['d','t'], cols:[['d','Date','date'],['t','Type','ApprType'],['rc','Recipient','text'],['rs','Reason','text']]},
  ERT:{sheet:'ERT', date:null, req:['nm'], cols:[['nm','Name','text'],['sid','Staff ID','text'],['ro','ERT Role','ErtRole'],['sh','Shift','text'],['ex','Certificate Expiry','date']]},
  MockDrills:{sheet:'Mock Drills', date:'d', req:['d'], cols:[['d','Planned Date','date'],['t','Drill Type','text'],['a','Area','text'],['s','Status','DrillStatus'],['ad','Actual Date','date'],['n','Participants','num'],['rt','Response Time (min)','num']]}};
const KEYS = Object.keys(SCHEMA);
const MONTHLY = ['Manpower','Monthly','Waste'];
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/* ---------- state ---------- */
const S = {mode:'loading', db:null, auth:null, me:{id:null, uid:null, name:'', title:''}, role:'none', myPid:null,
  previewAs:null, view:'home', pid:null, company:{}, projects:{}, users:{}, subStatus:{}, appStatus:{}, cache:{},
  org:null, photos:{}, docs:[], activity:[], lastExport:null, loginMsg:''};
const viewRole = () => S.previewAs ? 'project' : S.role;
const viewPid = () => S.previewAs || S.myPid;
const isCorp = () => viewRole() === 'corp';

/* ---------- toast ---------- */
let tT; const toast = (msg, ms = 3800) => { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(tT); tT = setTimeout(() => t.hidden = true, ms); };

/* ---------- parse workbook ---------- */
function cellDate(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') { const p = XLSX.SSF.parse_date_code(v); return p ? `${p.y}-${String(p.m).padStart(2,'0')}-${String(p.d).padStart(2,'0')}` : null; }
  const s = String(v).trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
  if ((m = s.match(/^(\d{1,2})[-\/ ]([A-Za-z]{3})[A-Za-z]*[-\/ ](\d{4})$/))) { const k = M.findIndex(x => x.toLowerCase() === m[2].toLowerCase()); if (k >= 0) return `${m[3]}-${String(k+1).padStart(2,'0')}-${m[1].padStart(2,'0')}`; }
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  if ((m = s.match(/^([A-Za-z]{3})[A-Za-z]*[-\/ ](\d{4})$/))) { const k = M.findIndex(x => x.toLowerCase() === m[1].toLowerCase()); if (k >= 0) return `${m[2]}-${String(k+1).padStart(2,'0')}-01`; }
  return 'bad';
}
function parseWorkbook(buf, pid) {
  const wb = XLSX.read(buf, {type:'array'});
  const out = {sheets:{}, counts:{}, warnings:[], errors:[], fileProject:'', fileYear:YEAR};
  const ins = wb.Sheets['Instructions'];
  const ver = String(ins?.['C4']?.v ?? '').trim();
  if (!ins || !/^v3/i.test(ver)) { out.errors.push('This is not the official INCO HSE template (v3). Download the protected template from the portal, copy your rows into it, and upload that file.'); return out; }
  if (ins) {
    out.fileProject = String(ins['C5']?.v ?? '').trim();
    const y = Number(ins['C6']?.v); if (y) out.fileYear = y;
  }
  if (out.fileProject && PID[norm(out.fileProject)] && PID[norm(out.fileProject)] !== pid)
    out.errors.push(`This file is for "${out.fileProject}", but you are uploading to ${PCODE[pid]}. Choose the right file or change cell C5 on the Instructions tab.`);
  if (out.fileYear !== YEAR) out.errors.push(`This file is for ${out.fileYear}. The portal is set to ${YEAR} (Corporate can change the year in Settings).`);
  let found = 0;
  for (const key of KEYS) {
    const sc = SCHEMA[key], ws = wb.Sheets[sc.sheet];
    if (!ws) { out.warnings.push(`Tab "${sc.sheet}" not found – skipped.`); out.sheets[key] = []; out.counts[key] = 0; continue; }
    found++;
    const grid = XLSX.utils.sheet_to_json(ws, {header:1, raw:true, defval:null, blankrows:true});
    const hi = grid.findIndex(r => r && r.some(c => norm(c) === norm(sc.cols[0][1])));
    if (hi < 0) { out.warnings.push(`Tab "${sc.sheet}": header row not found – skipped.`); out.sheets[key] = []; out.counts[key] = 0; continue; }
    const hdr = grid[hi].map(norm);
    const idx = sc.cols.map(c => hdr.indexOf(norm(c[1])));
    sc.cols.forEach((c, j) => { if (idx[j] < 0) out.warnings.push(`Tab "${sc.sheet}": column "${c[1]}" missing.`); });
    const rows = [];
    for (let r = hi + 1; r < grid.length; r++) {
      const g = grid[r]; if (!g) continue;
      const o = {}; let any = false;
      sc.cols.forEach(([k, h, type], j) => {
        let v = idx[j] >= 0 ? g[idx[j]] : null;
        if (v === '' || v == null) return;
        any = true;
        if (type === 'date') { const d = cellDate(v); if (d === 'bad') { out.warnings.push(`${sc.sheet} row ${r+1}: "${v}" is not a date.`); return; } o[k] = d; }
        else if (type === 'num') { const n = Number(v); if (isNaN(n)) { out.warnings.push(`${sc.sheet} row ${r+1}: "${v}" in ${h} is not a number.`); return; } o[k] = n; }
        else if (type === 'text') o[k] = String(v).trim().slice(0, 300);
        else { const s = String(v).trim(); const hit = L[type].find(x => norm(x) === norm(s)); if (!hit) out.warnings.push(`${sc.sheet} row ${r+1}: "${s}" is not a valid ${h}.`); o[k] = hit || s; }
      });
      if (!any) continue;
      const miss = sc.req.filter(k => !o[k]);
      if (miss.length) { out.warnings.push(`${sc.sheet} row ${r+1}: missing ${miss.map(k => sc.cols.find(c => c[0] === k)[1]).join(', ')} – row skipped.`); continue; }
      if (sc.date && o[sc.date] && Number(o[sc.date].slice(0, 4)) !== YEAR) { out.warnings.push(`${sc.sheet} row ${r+1}: date ${dLabel(o[sc.date])} is not in ${YEAR} – row skipped.`); continue; }
      if (key === 'Incidents' && o.t === 'Lost Time Injury (LTI)' && !o.dl) out.warnings.push(`Incidents row ${r+1}: LTI without Days Lost.`);
      if (sc.date && key !== 'MockDrills' && o[sc.date] && toD(o[sc.date]) > today()) out.warnings.push(`${sc.sheet} row ${r+1}: date ${dLabel(o[sc.date])} is in the future.`);
      rows.push(o);
    }
    out.sheets[key] = rows; out.counts[key] = rows.length;
  }
  if (!found) out.errors.push('This does not look like the INCO HSE workbook. Download the template from the portal and use that.');
  out.lastMonth = (out.sheets.Manpower || []).reduce((a, x) => Math.max(a, mi(x.m)), -1);
  return out;
}

/* ---------- compute ---------- */
const INC = [['fat','Fatality','Fatalities','#501313','ti-skull'],['lti','Lost Time Injury (LTI)','LTI','#A32D2D','ti-bandage'],['rwc','Restricted Workday Case (RWC)','RWC','#D85A30','ti-wheelchair'],
  ['mtc','Medical Treatment Case (MTC)','MTC','#BA7517','ti-stethoscope'],['fac','First Aid Case (FAC)','First aid cases','#EF9F27','ti-first-aid-kit'],['occ','Occupational Illness','Occupational illness','#993556','ti-virus'],
  ['heat','Heat Illness','Heat illness','#D85A30','ti-temperature-sun'],['sdo','Serious Dangerous Occurrence','Serious dangerous occ.','#A32D2D','ti-alert-triangle'],['veh','Vehicle / Traffic Incident','Vehicle / traffic','#185FA5','ti-car-crash'],
  ['sec','Security Breach','Security breach','#534AB7','ti-shield-x'],['fire','Fire Incident','Fire','#D85A30','ti-flame'],['eqp','Equipment / Property Damage','Equipment / property','#5E5E5E','ti-hammer'],['env','Environmental Incident','Environmental','#3B6D11','ti-leaf']];
const INCK = Object.fromEntries(INC.map(i => [i[1], i[0]]));
function compute(sh, pid) {
  const C = company(), P = pid ? proj(pid) : {openingSafe:0};
  const r = k => (sh && sh[k]) || [];
  const mp = Array.from({length:12}, () => null);
  r('Manpower').forEach(x => { const i = mi(x.m); if (i >= 0) mp[i] = {dir:x.dir || 0, ind:x.ind || 0, own:(x.dir || 0) + (x.ind || 0) + (x.own || 0), sdir:x.sdir || 0, sind:x.sind || 0, sub:(x.sdir || 0) + (x.sind || 0) + (x.sub || 0), wd:x.wd || 0, hse:x.hse || 0, mh:(x.nh || 0) + (x.ot || 0)}; });
  let last = -1; mp.forEach((x, i) => { if (x) last = i; });
  const mh = mp.map(x => x ? x.mh : 0), totalMH = mh.reduce((a, b) => a + b, 0);
  const cur = last >= 0 ? mp[last] : null;
  const inc = {}; INC.forEach(i => inc[i[0]] = {m:Array(12).fill(0), rec:[]});
  let lastLTI = null, lwd = 0;
  r('Incidents').forEach(x => { const k = INCK[x.t]; if (!k) return; const i = mi(x.d); inc[k].m[i]++; inc[k].rec.push(x);
    if (k === 'fat' || k === 'lti') { if (!lastLTI || x.d > lastLTI) lastLTI = x.d; } if (k === 'lti') lwd += x.dl || 0; });
  INC.forEach(i => inc[i[0]].rec.sort((a, b) => a.d < b.d ? -1 : 1));
  const recM = M.map((_, i) => ['fat','lti','rwc','mtc'].reduce((s, k) => s + inc[k].m[i], 0));
  const ltiM = M.map((_, i) => inc.fat.m[i] + inc.lti.m[i]);
  const rate = (arr, i) => mh[i] > 0 ? arr[i] * C.base / mh[i] : (i <= last ? 0 : null);
  const ytd = arr => M.map((_, i) => { if (i > last) return null; const h = mh.slice(0, i + 1).reduce((a, b) => a + b, 0); return h ? arr.slice(0, i + 1).reduce((a, b) => a + b, 0) * C.base / h : 0; });
  const safe = safeAfter(mp, lastLTI, P.openingSafe || 0);
  const ref = lastLTI || P.lastLTI || null;
  const per = (n, i) => mh[i] > 0 ? n * C.base / mh[i] : null;
  const ytdOf = v => totalMH ? v * C.base / totalMH : 0;
  const incT = k => inc[k].m.reduce((a, b) => a + b, 0);
  const rates = {trcf:ytdOf(recM.reduce((a, b) => a + b, 0)), ltifr:ytdOf(ltiM.reduce((a, b) => a + b, 0)), ltisr:ytdOf(lwd), occ:ytdOf(incT('occ')), heat:ytdOf(incT('heat'))};
  const byM = (k) => { const a = Array(12).fill(null); r(k).forEach(x => { const i = mi(x.m); if (i >= 0) a[i] = x; }); return a; };
  return {mp, mh, last, totalMH, rates, kpi:byM('Monthly'), waste:byM('Waste'), wd:mp.reduce((s, x) => s + (x ? x.wd : 0), 0), hse:cur ? cur.hse : 0, sdir:cur ? cur.sdir : 0, sind:cur ? cur.sind : 0, dir:cur ? cur.dir : 0, ind:cur ? cur.ind : 0, own:cur ? cur.own : 0, sub:cur ? cur.sub : 0, manpower:cur ? cur.own + cur.sub : 0, monthMH:cur ? cur.mh : 0,
    inc, lastLTI:ref, lwd, recM, ltiM, safe, days:ref ? Math.round((today() - toD(ref)) / 864e5) : null,
    trfrM:M.map((_, i) => i > last ? null : rate(recM, i)), ltifrM:M.map((_, i) => i > last ? null : rate(ltiM, i)), trfrY:ytd(recM), ltifrY:ytd(ltiM),
    rows:sh || {}};
}
function safeAfter(mp, lti, opening) {
  if (!lti) return opening + mp.reduce((s, x) => s + (x ? x.mh : 0), 0);
  const d = toD(lti), k = d.getMonth(); let s = 0;
  mp.forEach((x, i) => { if (!x) return; if (i > k) s += x.mh; else if (i === k) s += x.mh * (dim(YEAR, k) - d.getDate()) / dim(YEAR, k); });
  return Math.round(s);
}
function companyModel() {
  const per = PROJECTS.map(p => ({pid:p[0], m:compute(S.cache['app:' + p[0]], p[0])}));
  const withData = per.filter(x => x.m.last >= 0);
  const lti = withData.map(x => x.m.lastLTI).filter(Boolean).sort().pop() || null;
  const safe = lti ? withData.reduce((s, x) => s + safeAfter(x.m.mp, lti, 0), 0) : withData.reduce((s, x) => s + x.m.safe, 0);
  const sumC = f => withData.reduce((s, x) => s + f(x.m), 0);
  const team = {...TEAM0}; PROJECTS.forEach(p => { const t = proj(p[0]).team; Object.keys(team).forEach(k => team[k] += +t[k] || 0); });
  return {per, n:withData.length, manpower:withData.reduce((s, x) => s + x.m.manpower, 0), own:withData.reduce((s, x) => s + x.m.own, 0), sub:withData.reduce((s, x) => s + x.m.sub, 0),
    totalMH:withData.reduce((s, x) => s + x.m.totalMH, 0), hse:sumC(m => m.hse), wd:sumC(m => m.wd), safe, lastLTI:lti, days:lti ? Math.round((today() - toD(lti)) / 864e5) : null, team};
}

/* ---------- data access ----------
 * subs/{pid}_{year}      = latest file uploaded by the project (status doc) + sheets/{tab}[~n] row chunks
 * approved/{pid}_{year}  = the copy Corporate approved; only this counts in dashboards and exports */
const sk = pid => `${pid}_${YEAR}`;
const ROOT = kind => kind === 'sub' ? 'subs' : 'approved';
const sheetDoc = (kind, pid, k, i) => S.db.doc(`${ROOT(kind)}/${sk(pid)}/sheets/${k}${i ? '~' + i : ''}`);
const bytes = v => new TextEncoder().encode(JSON.stringify(v)).length;
async function loadSheets(kind, pid) {
  const key = kind + ':' + pid, st = (kind === 'sub' ? S.subStatus : S.appStatus)[pid];
  if (!st) { S.cache[key] = null; return; }
  const want = kind === 'app' && S.wantFullApp !== 'all' && !S.wantFullApp?.[pid] ? ['Manpower','Incidents'] : KEYS;
  const ver = `${st.at}|${st.approvedAt || ''}`;
  const out = S.cache[key] && S.cache[key]._v === ver ? S.cache[key] : {_v:ver};
  await Promise.all(want.filter(k => !out[k]).map(async k => {
    const rows = [];
    try { for (let i = 0; i < (st.parts?.[k] ?? 1); i++) { const s = await sheetDoc(kind, pid, k, i).get(); if (s.exists) rows.push(...(s.data().rows || [])); } }
    catch (e) { console.warn('read', kind, pid, k, e.code || e); }
    out[k] = rows;
  }));
  S.cache[key] = out;
}
/* Saves all tabs plus the status doc. Each tab is split into chunks below Firestore's 1 MB document limit;
 * everything goes in as few atomic batches as possible, status last. Returns the saved status. */
async function writeSheets(kind, pid, sheets, status) {
  const ops = [], parts = {};
  for (const k of KEYS) {
    const ch = [[]]; let size = 0;
    for (const r of sheets[k] || []) { const n = bytes(r) + 8; if (size + n > 600000 && ch[ch.length - 1].length) { ch.push([]); size = 0; } ch[ch.length - 1].push(r); size += n; }
    parts[k] = ch.length; ch.forEach((rows, i) => ops.push([sheetDoc(kind, pid, k, i), {rows}, size]));
  }
  const st = {...status, parts};
  ops.push([S.db.doc(`${ROOT(kind)}/${sk(pid)}`), st]);
  let b = S.db.batch(), tot = 0, n = 0;
  for (const [ref, data] of ops) {
    const sz = bytes(data);
    if (n && (tot + sz > 8e6 || n >= 450)) { await b.commit(); b = S.db.batch(); tot = 0; n = 0; }
    b.set(ref, data); tot += sz; n++;
  }
  await b.commit();
  return st;
}
/* Files (original uploads, HSEMS documents) are kept in Firestore as base64 parts, because the free
 * Firebase plan has no file storage. blobs/{id} = details, blobs/{id}/parts/{n} = data. Max ~10 MB. */
const PART = 700000;
async function saveBlob(blob, name, kind, pid) {
  const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
  const n = Math.max(1, Math.ceil(b64.length / PART)), ref = S.db.collection('blobs').doc();
  await ref.set({name:String(name).slice(0, 160), size:blob.size, type:blob.type || 'application/octet-stream', n, kind, pid:pid || '', by:S.me.id, at:firebase.firestore.FieldValue.serverTimestamp()});
  for (let i = 0; i < n; i++) await ref.collection('parts').doc(String(i)).set({d:b64.slice(i * PART, (i + 1) * PART)});
  return ref.id;
}
async function loadBlob(id) {
  const meta = await S.db.doc('blobs/' + id).get(); if (!meta.exists) throw new Error('missing file');
  const m = meta.data(), parts = await Promise.all(Array.from({length:m.n}, (_, i) => S.db.doc(`blobs/${id}/parts/${i}`).get()));
  const bin = atob(parts.map(p => p.data().d).join('')), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return {name:m.name, blob:new Blob([u8], {type:m.type})};
}
async function deleteBlob(id) {
  const m = await S.db.doc('blobs/' + id).get(); if (!m.exists) return;
  for (let i = 0; i < (m.data().n || 1); i++) await S.db.doc(`blobs/${id}/parts/${i}`).delete();
  await S.db.doc('blobs/' + id).delete();
}

/* ---------- navigation ---------- */
function renderNav() {
  const r = viewRole(), corp = r === 'corp', pub = S.view.startsWith('pub-');
  let h = '';
  if (corp) h += `<a href="#" class="nv ${S.view === 'corp' ? 'on' : ''}" data-v="corp"><i class="ti ti-layout-dashboard" aria-hidden="true"></i>Corporate overview</a>`;
  if (r === 'corp' || r === 'project') {
    h += `<a href="#" class="nv ${S.view === 'home' ? 'on' : ''}" data-v="home" data-p="${esc(corp ? (S.pid || firstPid()) : viewPid())}"><i class="ti ti-building-factory-2" aria-hidden="true"></i>${corp ? 'Projects' : 'My project'}</a><div class="sub">`;
    const list = corp ? [...PROJECTS.filter(p => p[2] === 'p'), ...PROJECTS.filter(p => p[2] === 'w')] : PROJECTS.filter(p => p[0] === viewPid());
    if (corp) h += `<div class="gl">Projects</div>`;
    list.forEach((p, i) => { if (corp && p[2] === 'w' && list[i - 1]?.[2] !== 'w') h += `<div class="gl">Workshops</div>`;
      const st = S.subStatus[p[0]]; const dot = corp && st && st.status === 'submitted' ? '<span class="new">New</span>' : '';
      h += `<a href="#" class="nv ${S.view === 'home' && S.pid === p[0] ? 'cur' : ''}" data-v="home" data-p="${p[0]}">${esc(p[1])}${dot}</a>`; });
    h += `</div><a href="#" class="nv ${pub ? 'on' : ''}" data-v="pub-flash"><i class="ti ti-speakerphone" aria-hidden="true"></i>Publications<span class="new">New</span></a>`;
    if (pub) h += `<div class="sub">${[['pub-flash','HSE flash alerts'],['pub-moments','HSE moments'],['pub-campaigns','HSE campaigns']].map(x => `<a href="#" class="nv ${S.view === x[0] ? 'cur' : ''}" data-v="${x[0]}">${x[1]}</a>`).join('')}</div>`;
    const hs = S.view.startsWith('hsems');
    h += `<a href="#" class="nv ${hs ? 'on' : ''}" data-v="hsems-0"><i class="ti ti-books" aria-hidden="true"></i>INCO HSEMS</a>`;
    if (hs) h += `<div class="sub">${HSEMS.map((f, i) => `<a href="#" class="nv ${S.view === 'hsems-' + i ? 'cur' : ''}" data-v="hsems-${i}">${i + 1}. ${esc(f)}</a>`).join('')}</div>`;
    h += `<a class="nv" data-act="template"><i class="ti ti-file-spreadsheet" aria-hidden="true"></i>Excel template</a>`;
  }
  if (corp && !S.previewAs) {
    h += `<a href="#" class="nv ${S.view === 'users' ? 'on' : ''}" data-v="users"><i class="ti ti-users" aria-hidden="true"></i>Users and logins</a>`;
    h += `<a href="#" class="nv ${S.view === 'activity' ? 'on' : ''}" data-v="activity"><i class="ti ti-history" aria-hidden="true"></i>Activity log</a>`;
    h += `<a href="#" class="nv ${S.view === 'settings' ? 'on' : ''}" data-v="settings"><i class="ti ti-settings" aria-hidden="true"></i>Settings</a>`;
  }
  $('nav').innerHTML = h;
}
$('nav').addEventListener('click', e => {
  const a = e.target.closest('.nv'); if (!a) return; e.preventDefault();
  if (a.dataset.act === 'template') return downloadTemplate();
  go(a.dataset.v, a.dataset.p);
});
async function go(v, p) {
  S.view = v || 'home';
  if (v === 'home') S.pid = isCorp() ? (p || S.pid || firstPid()) : viewPid();
  render(); window.scrollTo(0, 0);
}

/* ---------- top bars ---------- */
function renderTop() {
  $('conn').innerHTML = EMU ? `<i class="ti ti-flask" aria-hidden="true"></i> Local test copy (emulator) · ${YEAR}` : `<i class="ti ti-cloud-check" aria-hidden="true"></i> Live · saved online · reporting year ${YEAR}`;
  if (S.role === 'corp') {
    $('demoBar').innerHTML = `<div class="demo"><span><i class="ti ti-eye" aria-hidden="true"></i> <b>Corporate preview.</b> See the portal exactly as a project user sees it.</span>
      <label class="note" style="display:flex;gap:6px;align-items:center">View as <select id="pvSel" aria-label="View as"><option value="">Corporate HSE (you)</option>${PROJECTS.map(p => `<option value="${p[0]}" ${S.previewAs === p[0] ? 'selected' : ''}>${esc(p[1])} user</option>`).join('')}</select></label></div>`;
    $('pvSel').onchange = e => { S.previewAs = e.target.value || null; S.view = S.previewAs ? 'home' : 'corp'; S.pid = S.previewAs || firstPid(); S.showSub = false; render(); };
  } else $('demoBar').innerHTML = '';
  const r = viewRole();
  const role = r === 'corp' ? (S.me.title || 'Corporate HSE') : `${S.previewAs ? 'Project HSE' : S.me.title || 'Project HSE'} · ${PCODE[viewPid()]}`;
  const acc = r === 'corp' ? `Access: all ${PROJECTS.length} projects · edit, approve, publish` : `Access: ${PCODE[viewPid()]} only · view, download template, upload`;
  $('who').innerHTML = `<span class="who"><span class="av2"><i class="ti ti-user" aria-hidden="true"></i></span><span><b>${esc(S.me.id)}${S.previewAs ? ' (preview)' : ''}</b><span class="note">${esc(role)} · ${esc(acc)}</span></span><button data-act="pw" title="Change password" aria-label="Change password"><i class="ti ti-key" aria-hidden="true"></i></button><button data-act="logout"><i class="ti ti-logout" aria-hidden="true"></i>Sign out</button></span>`;
}
$('who').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b) return;
  if (b.dataset.act === 'logout') S.auth.signOut();
  if (b.dataset.act === 'pw') changePw(); });
function changePw() {
  openModal('Change your password', 'ti-key', '#0A2540', `<form class="form" id="fPw" style="grid-template-columns:1fr"><label>Current password<input name="o" type="password" required></label><label>New password (at least 8 characters)<input name="n" type="password" minlength="8" required></label><p class="note" id="pwE" style="margin:0"></p><div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" data-m="c">Cancel</button><button class="pri" type="submit">Save password</button></div></form>`);
  $('mB').querySelector('[data-m="c"]').onclick = closeModal;
  $('fPw').onsubmit = async e => { e.preventDefault(); const u = S.auth.currentUser, btn = e.target.querySelector('.pri'); btn.disabled = true;
    try { await u.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(u.email, e.target.o.value)); await u.updatePassword(e.target.n.value);
      logAct('Changed own password'); closeModal(); toast('Password changed.'); }
    catch (er) { btn.disabled = false; $('pwE').textContent = /wrong-password|invalid-credential|invalid-login/.test(er.code || '') ? 'Current password is not correct.' : /weak-password/.test(er.code || '') ? 'Choose a stronger password (at least 8 characters).' : /too-many/.test(er.code || '') ? 'Too many attempts. Wait a few minutes.' : 'The password was not changed. Try again.'; } };
}

/* ---------- charts ---------- */
let charts = [];
const dk = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
function donut(cv, labels, data, colors, cb) {
  if (!window.Chart || !cv) return null;
  const c = new Chart(cv, {type:'doughnut', data:{labels, datasets:[{data, backgroundColor:colors, borderWidth:3, borderColor:dk() ? '#142030' : '#fff', hoverOffset:6}]},
    options:{responsive:true, maintainAspectRatio:false, cutout:'68%', plugins:{legend:{display:false}, tooltip:{callbacks:{label:x => { const t = x.dataset.data.reduce((s, v) => s + v, 0); return `${x.label}: ${fmt(x.raw)}${cb || ''} (${pct(x.raw, t)}%)`; }}}}}});
  charts.push(c); return c;
}
function zone(cv, mo, yt, target, label) {
  if (!window.Chart || !cv) return;
  const tx = getComputedStyle(document.body).color, gr = dk() ? '#3A4C63' : '#C9D1DB', sf = dk() ? '#142030' : '#fff';
  const mx = Math.max(target * 1.6, ...mo.filter(v => v != null), ...yt.filter(v => v != null), 0.5);
  const zp = {id:'z', beforeDraw(c) { const {ctx:x, chartArea:a, scales:{y}} = c; const t = y.getPixelForValue(target); x.save(); x.fillStyle = 'rgba(220,60,61,.22)'; x.fillRect(a.left, a.top, a.width, t - a.top); x.fillStyle = 'rgba(29,158,117,.24)'; x.fillRect(a.left, t, a.width, a.bottom - t); x.restore(); },
    afterDatasetsDraw(c) { const {ctx:x, chartArea:a, scales:{y}} = c; const t = y.getPixelForValue(target); x.save(); x.strokeStyle = '#A32D2D'; x.lineWidth = 2.5; x.setLineDash([8, 5]); x.beginPath(); x.moveTo(a.left, t); x.lineTo(a.right, t); x.stroke();
      x.setLineDash([]); const lb = `Target ${(+target).toFixed(2)}`; x.font = '600 12px Hanken Grotesk, system-ui'; const w = x.measureText(lb).width + 12; x.fillStyle = '#A32D2D'; x.fillRect(a.right - w, t - 20, w, 18); x.fillStyle = '#fff'; x.fillText(lb, a.right - w + 6, t - 7); x.restore(); }};
  charts.push(new Chart(cv, {type:'line', data:{labels:M, datasets:[
    {label:'Year to date', data:yt, borderColor:'#0A2540', backgroundColor:'#0A2540', borderWidth:3.5, pointRadius:5, pointBorderColor:sf, pointBorderWidth:2, tension:.25},
    {label:'Monthly', data:mo, borderColor:'#E85D25', backgroundColor:'#E85D25', borderWidth:2.5, pointRadius:4, pointBorderColor:sf, pointBorderWidth:1.5}]},
    options:{responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false}, plugins:{legend:{position:'bottom', labels:{boxWidth:12, color:tx, font:{weight:'600'}}}, tooltip:{callbacks:{label:x => x.raw == null ? null : `${x.dataset.label}: ${(+x.raw).toFixed(2)}`}}},
      scales:{x:{grid:{display:false}, border:{color:tx}, ticks:{color:tx, autoSkip:false, maxRotation:0, font:{weight:'600'}}}, y:{min:0, max:Math.ceil(mx * 1.15 * 10) / 10, grid:{color:gr, lineWidth:1}, border:{color:tx}, ticks:{color:tx, callback:v => v.toFixed(1), font:{weight:'600'}}}}}, plugins:[zp]}));
}

/* ---------- company overview ---------- */
const MILES = [250e3, 500e3, 1e6, 2e6, 5e6, 10e6, 20e6];
const mLabel = v => v >= 1e6 ? (v / 1e6) + 'M' : (v / 1e3) + 'K';
function heroHTML(id, safe, days, lti, label) {
  const next = MILES.find(v => v > safe) || safe * 2;
  return `<div class="hero"><div class="sweep" aria-hidden="true"></div>
  <div class="ring"><span class="halo" aria-hidden="true"></span><svg viewBox="0 0 132 132" aria-hidden="true"><circle cx="66" cy="66" r="56" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="10"/><circle class="arc" cx="66" cy="66" r="56" fill="none" stroke="#E85D25" stroke-width="10" stroke-linecap="round" stroke-dasharray="351.9" stroke-dashoffset="351.9"/></svg>
  <div class="c"><i class="ti ti-shield-check sh" aria-hidden="true"></i><span class="pc" style="font-size:13px;font-weight:600">0%</span><span style="font-size:10px;color:#B5C2CF">to ${mLabel(next)}</span></div></div>
  <div><div class="lbl">${esc(label)}</div><div class="num" data-count="${Math.round(safe)}" data-next="${next}" id="${id}">${fmt(safe)}</div>
  <div class="lbl">Next milestone <b style="color:#fff;font-weight:600">${fmt(next)}</b> · ${fmt(next - safe)} to go</div>
  <div class="lti"><i class="ti ti-calendar-check" aria-hidden="true"></i>${days == null ? `No LTI recorded in ${YEAR}` : `${fmt(days)} days since last LTI · ${dLabel(lti)}`}</div>
  <div class="ms">${MILES.slice(0, 6).map(v => `<span class="${v <= safe ? 'done' : v === next ? 'next' : ''}">${mLabel(v)}</span>`).join('')}</div></div></div>`;
}
function animateHeroes() {
  document.querySelectorAll('.hero').forEach(h => {
    const n = h.querySelector('.num'), arc = h.querySelector('.arc'), pc = h.querySelector('.pc');
    const T = +n.dataset.count, N = +n.dataset.next, C = 351.9;
    const show = p => { const v = Math.round(T * p); n.textContent = fmt(v); pc.textContent = pct(v, N) + '%'; arc.setAttribute('stroke-dashoffset', (C * (1 - v / N)).toFixed(1)); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return show(1);
    const t0 = performance.now(), e = x => 1 - Math.pow(1 - x, 3), st = t => { const p = Math.min(1, (t - t0) / 2200); show(e(p)); if (p < 1) requestAnimationFrame(st); };
    requestAnimationFrame(st);
  });
}
function companyHTML(cm) {
  const C = company(), t = cm.team;
  return `<h2 class="h2">Company HSE overview <span class="note">All projects · approved data · ${YEAR}</span></h2>
  <section class="kp">${heroHTML('hC', cm.safe, cm.days, cm.lastLTI, 'Company safe manhours without LTI')}
  <div class="box"><div class="l"><i class="ti ti-users" aria-hidden="true"></i>Total manpower</div><div class="v">${fmt(cm.manpower)}</div><div class="s">Own ${fmt(cm.own)} · Subcontractor ${fmt(cm.sub)}</div><div class="s">${cm.n} of ${PROJECTS.length} projects reporting</div></div>
  <div class="box"><div class="l"><i class="ti ti-clock-hour-4" aria-hidden="true"></i>Total manhours</div><div class="v">${fmt(cm.totalMH)}</div><div class="s">${YEAR} to date</div></div>
  <div class="box"><div class="l"><i class="ti ti-users-group" aria-hidden="true"></i>Company HSE team</div><div style="font-size:13px;margin-top:6px">Lead by: <b style="font-weight:600">Corp HSE Manager</b><br><span class="note">${esc(C.corpManager)}</span></div>
  <div class="tm"><div><span>HSE managers</span><b>${t.managers}</b></div><div><span>HSE engineers</span><b>${t.engineers}</b></div><div><span>HSE officers</span><b>${t.officers}</b></div><div><span>HSE admin / doc controllers</span><b>${t.admin}</b></div><div><span>PTW coordinators</span><b>${t.ptwc}</b></div></div></div></section>`;
}

/* ---------- project page ---------- */
function bannerHTML(pid) {
  const P = proj(pid), st = S.subStatus[pid], corp = isCorp();
  const parties = P.type === 'w' ? `<div class="pty"><span class="k">Type</span><b>Internal workshop · ${esc(P.loc || '')}</b></div>`
    : `<div class="pty"><span class="k">Client</span><span class="lg2"><i class="ti ti-photo" aria-hidden="true"></i>Logo</span><b>${esc(P.client || '[Client]')}</b></div><div class="pty"><span class="k">EPC</span><span class="lg2"><i class="ti ti-photo" aria-hidden="true"></i>Logo</span><b>${esc(P.epc || '[EPC]')}</b></div>`;
  let chip = `<span class="chip" style="background:#E1E6ED;color:#13202E"><i class="ti ti-file-off" aria-hidden="true"></i>No data uploaded for ${YEAR}</span>`;
  if (st?.status === 'submitted') chip = corp ? `<span class="chip" style="background:#FAC775;color:#412402"><i class="ti ti-clock" aria-hidden="true"></i>Submitted ${dLabel(st.at?.slice(0,10))} · awaiting your approval</span>` : `<span class="chip" style="background:#B5D4F4;color:#042C53"><i class="ti ti-send" aria-hidden="true"></i>Submitted ${dLabel(st.at?.slice(0,10))} · awaiting Corporate approval</span>`;
  if (st?.status === 'approved') chip = `<span class="chip" style="background:#C0DD97;color:#173404"><i class="ti ti-circle-check" aria-hidden="true"></i>Approved by Corporate ${dLabel((st.approvedAt || st.at || '').slice(0,10))}</span>`;
  if (st?.status === 'returned') chip = `<span class="chip" style="background:#F7C1C1;color:#501313"><i class="ti ti-arrow-back-up" aria-hidden="true"></i>Returned by Corporate${st.note ? ': ' + esc(st.note) : ''}</span>`;
  const canUp = corp || viewPid() === pid;
  const acts = `${canUp ? `<button data-act="template"><i class="ti ti-download" aria-hidden="true"></i>Download template</button><button class="acc" data-act="upload"><i class="ti ti-upload" aria-hidden="true"></i>Upload Excel</button>` : ''}
    ${corp && st ? `<button data-act="origfile"><i class="ti ti-file-download" aria-hidden="true"></i>Download uploaded file</button>` : ''}
    ${corp && st?.status === 'submitted' ? `<button class="ok" data-act="approve"><i class="ti ti-check" aria-hidden="true"></i>Approve</button><button data-act="return"><i class="ti ti-arrow-back-up" aria-hidden="true"></i>Return</button>` : ''}`;
  chip += dueChip(pid);
  if (corp && st?.status === 'submitted') chip += `<span class="seg" role="group" aria-label="Figures shown"><button data-act="showapp" class="${S.showSub ? '' : 'on'}">Approved figures</button><button data-act="showsub" class="${S.showSub ? 'on' : ''}">Preview submitted file</button></span>`;
  return `<section class="ban"><img src="logo_icon.png" alt="">
  <div style="flex:1;min-width:220px"><div class="ps">${esc(P.code)}</div><div class="pn">${esc(P.name)}</div><div class="ps">Project HSE Manager: ${esc(P.manager)}${st?.file ? ' · last file: ' + esc(st.file) : ''}</div>
  <div class="stbar">${chip}${acts}</div></div><div class="pts">${parties}</div></section>`;
}
function projectKP(pid, m) {
  const P = proj(pid), t = P.team, lm = m.last >= 0 ? `${M[m.last]} ${YEAR}` : '–';
  return `<h2 class="h2">HSE dashboard <span class="note">${esc(P.code)} · latest month ${lm}</span></h2><section class="kp">
  ${heroHTML('hP', m.safe, m.days, m.lastLTI, 'Project safe manhours without LTI')}
  <div class="box"><div class="l"><i class="ti ti-users" aria-hidden="true"></i>Total manpower</div><div class="v">${fmt(m.manpower)}</div><div class="s">Own ${fmt(m.own)} · Subcontractor ${fmt(m.sub)}</div></div>
  <div class="box"><div class="l"><i class="ti ti-clock-hour-4" aria-hidden="true"></i>Total manhours</div><div class="v">${fmt(m.totalMH)}</div><div class="s">+${fmt(m.monthMH)} in ${lm}</div></div>
  <div class="box"><div class="l"><i class="ti ti-users-group" aria-hidden="true"></i>Project team</div><div style="font-size:13px;margin-top:6px">Lead by: <b style="font-weight:600">HSE Manager</b><br><span class="note">${esc(P.manager)}</span></div>
  <div class="tm"><div><span>HSE engineers</span><b>${t.engineers}</b></div><div><span>HSE officers</span><b>${t.officers}</b></div><div><span>HSE admin / doc controllers</span><b>${t.admin}</b></div><div><span>PTW coordinators</span><b>${t.ptwc}</b></div></div></div></section>`;
}
const orgCodes = () => ['Corporate', ...PROJECTS.map(p => p[1])];
const pkey = n => String(n || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 80);
const PHOTO_OK = /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/;
function orgNode(p, cls = '', extra = '') {
  const vac = !p.nm || /^tba$/i.test(p.nm), ph = !vac && S.photos[pkey(p.nm)];
  const av = ph && PHOTO_OK.test(ph) ? `<img src="${ph}" alt="">` : `<i class="ti ${cls === 'top' ? 'ti-user-shield' : vac ? 'ti-user-question' : 'ti-user'}" aria-hidden="true"></i>`;
  const edit = isCorp() && !vac ? ` data-ph="${esc(p.nm)}" title="Change photo" role="button" tabindex="0"` : '';
  return `<div class="nd ${cls} ${vac ? 'vac' : ''}"><span class="av"${edit}>${av}</span><b>${esc(vac ? 'Vacant (TBA)' : p.nm)}</b><span>${esc(p.po)}</span>${p.ph && !/^tba$/i.test(p.ph) ? `<span class="ph2"><i class="ti ti-phone" aria-hidden="true"></i>${esc(p.ph)}</span>` : ''}${extra}</div>`;
}
function teamHTML(head, team, title) {
  const groups = {}; team.forEach(p => { const k = p.po.toUpperCase(); (groups[k] = groups[k] || []).push(p); });
  const vac = team.filter(p => !p.nm || /^tba$/i.test(p.nm)).length;
  return `<div class="teamhd"><b>${esc(title)}</b><span class="note">${team.length} people${vac ? ` · ${vac} vacant` : ''} · reporting to ${esc(head.nm)}</span></div>
  <div class="teamgrid">${Object.entries(groups).map(([k, ps]) => `<div class="tgrp"><div class="tgt">${esc(ps[0].po)} <span class="q">${ps.length}</span></div>${ps.map(p => orgNode(p)).join('')}</div>`).join('')}</div>`;
}
function orgHTML(pid) {
  const corp = isCorp(), people = S.org?.people, company = pid === null;
  const upl = corp ? `<div class="stbar" style="justify-content:center;margin:0 0 12px"><button class="acc" data-act="orgup"><i class="ti ti-upload" aria-hidden="true"></i>Upload org chart (Excel)</button>${S.org ? `<button data-act="photoup"><i class="ti ti-photo-up" aria-hidden="true"></i>Upload photos</button>` : ''}<span class="note">${S.org ? `Last updated ${dLabel((S.org.at || '').slice(0, 10))} · ${esc(S.org.file || '')}` : 'Use the org chart list file (ORG-v1).'}</span></div>` : '';
  let body = '';
  if (!people || !people.length) body = `<div class="empty" style="margin:0 16px 16px">${corp ? 'No org chart uploaded yet. Upload the org chart list file to draw the chart.' : 'The organization chart has not been published yet.'}</div>`;
  else {
    const top = people.filter(p => p.pp === 'Corporate'), gm = top.find(p => !p.rt) || top[0], chm = top.find(p => p !== gm) || gm;
    const kids = n => people.filter(p => p.rt === n.nm && p !== n);
    if (company) {
      const heads = kids(chm).filter(p => p.pp !== 'Corporate'), ctys = [...new Set(heads.map(p => p.cy || 'Other'))];
      body = `<div class="tree"><ul><li>${orgNode(gm, 'top')}<ul><li>${orgNode(chm, 'top')}<ul>${ctys.map(c => `<li><div class="cty">${esc(c)}</div><ul>${heads.filter(h => (h.cy || 'Other') === c).map(h => { const t = kids(h); return `<li>${t.length ? `<button class="ndb" data-team="${esc(h.nm)}" aria-label="Show team of ${esc(h.nm)}">${orgNode(h, 'head', `<span class="pj">${esc(h.pp)}${h.cl ? ' · ' + esc(h.cl) : ''}</span><span class="q">${t.length} team <i class="ti ti-chevron-down" aria-hidden="true"></i></span>`)}</button>` : orgNode(h, 'head', `<span class="pj">${esc(h.pp)}</span>`)}</li>`; }).join('')}</ul></li>`).join('')}</ul></li></ul></li></ul></div>
      <div id="orgTeam" class="teampanel"><p class="note" style="text-align:center;margin:0">Click a project manager's box to see the full project team.</p></div>`;
    } else {
      const code = PCODE[pid], mine = people.filter(p => p.pp === code), heads = mine.filter(p => !mine.some(q => q.nm === p.rt));
      if (!mine.length) body = `<div class="tree"><ul><li>${orgNode(gm, 'top')}<ul><li>${orgNode(chm, 'top')}</li></ul></li></ul></div><div class="empty" style="margin:0 16px 16px">No one is listed for ${esc(code)} in the org chart yet.</div>`;
      else body = `<div class="tree"><ul><li>${orgNode(gm, 'top')}<ul><li>${orgNode(chm, 'top')}<ul>${heads.map(h => `<li>${orgNode(h, 'head', `<span class="pj">${esc(h.pp)}${h.cl ? ' · ' + esc(h.cl) : ''}</span>`)}</li>`).join('')}</ul></li></ul></li></ul></div>`
        + heads.map(h => { const t = mine.filter(p => p !== h && p.rt === h.nm); return t.length ? `<div class="teampanel">${teamHTML(h, t, `${code} team`)}</div>` : ''; }).join('');
    }
  }
  return `<section class="org" id="org"><button class="orgtg" aria-expanded="false"><span class="ob"><i class="ti ti-hierarchy-3" aria-hidden="true"></i></span><span>HSE organization chart${company ? ' · company' : ' · ' + esc(PCODE[pid])}<span class="note" style="display:block;font-weight:400">Click to expand</span></span><i class="ti ti-chevron-down chev" aria-hidden="true"></i></button>
  <div class="wrap"><div>${upl}${body}</div></div></section>`;
}
function wireOrg() {
  const org = $('org'); if (!org) return;
  const tg = org.querySelector('.orgtg');
  tg.onclick = () => { const o = org.classList.toggle('open'); tg.setAttribute('aria-expanded', o); tg.querySelector('.note').textContent = o ? 'Click to collapse' : 'Click to expand'; };
  org.addEventListener('click', e => { const a = e.target.closest('[data-ph]'); if (!a) return; e.stopPropagation(); e.preventDefault(); S.onePhoto = a.dataset.ph; $('filePhotos').value = ''; $('filePhotos').multiple = false; $('filePhotos').click(); }, true);
  org.addEventListener('keydown', e => { const a = e.target.closest('[data-ph]'); if (a && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); a.click(); } });
  org.querySelectorAll('[data-team]').forEach(b => b.onclick = () => {
    const people = S.org.people, h = people.find(p => p.nm === b.dataset.team), t = people.filter(p => p.rt === h.nm && p !== h);
    org.querySelectorAll('[data-team]').forEach(x => x.classList.toggle('sel', x === b));
    $('orgTeam').innerHTML = teamHTML(h, t, `${h.pp}${h.cl ? ' · ' + h.cl : ''}`); $('orgTeam').scrollIntoView({behavior:'smooth', block:'nearest'});
  });
}
function parseOrg(buf) {
  const wb = XLSX.read(buf, {type:'array'}), out = {people:[], warnings:[], errors:[]};
  const ws = wb.Sheets['Org Chart'] || wb.Sheets[wb.SheetNames[0]];
  const grid = XLSX.utils.sheet_to_json(ws, {header:1, raw:false, defval:null, blankrows:true});
  const hi = grid.findIndex(r => r && r.some(c => norm(c) === 'name') && r.some(c => norm(c) === 'reportsto'));
  if (hi < 0) { out.errors.push('This is not the org chart list file. It needs columns Country, Portal Project, Client, Position, Name, Phone and Reports To. Use the list file (ORG-v1), not the drawn chart.'); return out; }
  const h = grid[hi].map(norm), col = n => h.indexOf(n);
  const C = {cy:col('country'), pp:col('portalproject'), cl:col('client'), po:col('position'), nm:col('name'), ph:col('phone'), rt:col('reportsto')};
  for (let r = hi + 1; r < grid.length; r++) {
    const g = grid[r]; if (!g) continue;
    const v = k => C[k] >= 0 && g[C[k]] != null ? String(g[C[k]]).trim().slice(0, 120) : '';
    if (!v('nm') && !v('po')) continue;
    const pp = v('pp'), hit = orgCodes().find(c => norm(c) === norm(pp));
    if (!hit) out.warnings.push(`Row ${r + 1}: Portal Project "${pp || '(blank)'}" is not one of the portal projects.`);
    out.people.push({cy:v('cy'), pp:hit || pp || 'Unassigned', cl:v('cl'), po:v('po') || 'Position not given', nm:v('nm'), ph:v('ph'), rt:v('rt')});
  }
  const names = new Set(out.people.map(p => p.nm));
  out.people.forEach(p => { if (p.rt && !names.has(p.rt)) out.warnings.push(`${p.nm || 'Row'}: Reports To "${p.rt}" is not a name in the list.`); });
  if (!out.people.some(p => p.pp === 'Corporate')) out.errors.push('No Corporate rows found (General Manager and Corporate HSE Manager).');
  if (!out.people.length) out.errors.push('No people found in the file.');
  return out;
}
$('fileOrg').onchange = async () => {
  const f = $('fileOrg').files[0]; if (!f) return;
  if (!window.XLSX) return toast('The Excel reader did not load. Reload and try again.');
  try {
    const res = parseOrg(await f.arrayBuffer());
    const by = {}; res.people.forEach(p => by[p.pp] = (by[p.pp] || 0) + 1);
    openModal('Org chart upload check', 'ti-hierarchy-3', '#0A2540', `<p style="margin:0 0 10px"><b>${esc(f.name)}</b> · ${res.people.length} people</p>
      ${res.errors.length ? `<div class="err">${res.errors.map(esc).join('<br>')}</div>` : ''}
      <div class="scroll"><table class="tbl"><thead><tr><th>Portal project</th><th class="n">People</th></tr></thead><tbody>${Object.entries(by).map(([k, n]) => `<tr><td>${esc(k)}</td><td class="n">${n}</td></tr>`).join('')}</tbody></table></div>
      ${res.warnings.length ? `<div class="warn"><b>${res.warnings.length} warning${res.warnings.length > 1 ? 's' : ''}</b><ul style="margin:6px 0 0;padding-left:18px">${res.warnings.slice(0, 12).map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : '<p class="note">No problems found.</p>'}
      <p class="note">This replaces the org chart for everyone. Names, positions and phone numbers are shown to everyone who can open the portal.</p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button data-m="c">Cancel</button>${res.errors.length ? '' : '<button class="acc" data-m="s"><i class="ti ti-check" aria-hidden="true"></i>Publish org chart</button>'}</div>`);
    $('mB').querySelector('[data-m="c"]').onclick = closeModal;
    const s = $('mB').querySelector('[data-m="s"]'); if (s) s.onclick = async () => {
      s.disabled = true; const doc = {people:res.people, at:new Date().toISOString(), file:f.name.slice(0, 120)};
      try { await S.db.doc('org/current').set(doc); S.org = doc; logAct('Published org chart', '', `${res.people.length} people`); closeModal(); toast('Org chart published.'); await render(); const o = $('org'); if (o && !o.classList.contains('open')) o.querySelector('.orgtg').click(); }
      catch (er) { s.disabled = false; $('mB').insertAdjacentHTML('afterbegin', '<div class="err" style="margin-bottom:10px">The org chart did not save. Only Corporate can publish it.</div>'); }
    };
  } catch (e) { toast('This file could not be read.'); }
};

/* category card builder */
const rowH = (r, T, extra = '') => `<div class="rw"><div class="rt"><span class="ico" style="background:${r.c}"><i class="ti ${r.i}" aria-hidden="true"></i></span><span>${esc(r.n)}${r.s ? `<span class="sb">${esc(r.s)}</span>` : ''}</span><span class="val"><b>${fmt(r.v)}</b>${extra}</span><span class="p">${pct(r.v, T)}%</span></div><div class="trk"><div style="width:${T ? r.v / T * 100 : 0}%;background:${r.c}"></div></div></div>`;
function cardHTML(o) {
  const T = o.rows.reduce((s, r) => s + r.v, 0);
  if (!o.n0 && !T) return `<article class="card"><div class="ch"><span class="t"><span class="n">${o.n}</span>${esc(o.t)}</span></div><div class="empty">No ${esc(o.t.toLowerCase())} data yet. Upload the workbook to fill this card.</div></article>`;
  return `<article class="card" id="cat${o.n}"><div class="ch"><span class="t"><span class="n">${o.n}</span>${esc(o.t)}</span></div>
  <div class="body"><div><div class="totl" style="background:${o.tc[0]};color:${o.tc[1]}"><i class="ti ${o.ic}" aria-hidden="true"></i><div><div class="k">${esc(o.tl)}</div><div class="v">${fmt(o.total ?? T)}</div></div>${o.d ? `<span class="d" style="background:${o.tc[2]}">${esc(o.d)}</span>` : ''}</div>
  <div style="display:grid;gap:12px">${o.rowsHTML || o.rows.map(r => rowH(r, T, r.x || '')).join('')}</div>
  <div class="mini">${o.mini.map(x => `<div><span>${esc(x[0])}</span><b>${esc(x[1])}</b></div>`).join('')}</div></div>
  <div class="arr"><i class="ti ti-arrow-right" aria-hidden="true"></i></div>
  <div>${o.sw ? `<div class="sw"><button class="on" data-m="s">Sessions</button><button data-m="h">Hours</button></div>` : ''}
  <div class="dn"><canvas role="img" aria-label="${esc(o.t)} split"></canvas><div class="mid"><b>${esc(o.center ? o.center[0] : fmt(T))}</b><span>${esc(o.center ? o.center[1] : 'total')}</span></div></div><div class="lg"></div></div></div></article>`;
}
function wireCard(o) {
  const el = $('cat' + o.n); if (!el) return;
  const pie = o.pie || o.rows.map(r => [r.n, r.v, r.c]);
  const lg = el.querySelector('.lg'), setLg = d => { const t = d.reduce((s, v) => s + v, 0); lg.innerHTML = pie.map((p, i) => `<span><i style="background:${p[2]}"></i>${esc(p[3] || p[0])} ${pct(d[i], t)}%</span>`).join(''); };
  const data = pie.map(p => p[1]); setLg(data);
  const ch = donut(el.querySelector('canvas'), pie.map(p => p[0]), data, pie.map(p => p[2]));
  if (o.sw && ch) { const mid = el.querySelector('.mid'); el.querySelectorAll('.sw button').forEach(b => b.onclick = () => { const h = b.dataset.m === 'h'; el.querySelectorAll('.sw button').forEach(x => x.classList.toggle('on', x === b)); const d = o.rows.map(r => h ? Math.round(r.h) : r.v); ch.data.datasets[0].data = d; ch.update(); setLg(d); mid.querySelector('b').textContent = fmt(d.reduce((s, v) => s + v, 0)); mid.querySelector('span').textContent = h ? 'man-hours' : 'sessions'; }); }
}
function categories(m) {
  const R = k => m.rows[k] || [], lm = m.last, inLM = x => mi(x) === lm;
  const lastD = arr => arr.length ? dLabel(arr.map(x => x.d).sort().pop()) : '–';
  const cnt = (arr, k, v) => arr.filter(x => x[k] === v).length;
  const plus = arr => lm >= 0 ? `+${arr.filter(x => inLM(x.d)).length} in ${M[lm]}` : '';
  const BL = ['#E6F1FB','#0C447C','#B5D4F4'];
  const o = {};
  const tr = R('Trainings'), ty = t => tr.filter(x => x.t === t), hrs = a => a.reduce((s, x) => s + (x.n || 0) * (x.h || 0), 0), att = a => a.reduce((s, x) => s + (x.n || 0), 0);
  const trows = [['HSE induction','HSE Induction','#1D9E75','ti-id-badge-2'],['Internal trainings','Internal','#534AB7','ti-building'],['External trainings','External','#D4537E','ti-certificate']].map(a => { const L2 = ty(a[1]); return {n:a[0], v:L2.length, h:hrs(L2), c:a[2], i:a[3], s:a[1] === 'HSE Induction' ? `${fmt(att(L2))} persons inducted` : '', x:` <span class="sb">${fmt(hrs(L2))} hrs</span>`}; });
  o.tr = {n:'3.2', t:'HSE awareness, training and competence', ic:'ti-school', tl:'Total HSE trainings', tc:BL, d:plus(tr), sw:true, rows:trows,
    mini:[['Persons inducted', fmt(att(ty('HSE Induction')))],['Total attendees', fmt(att(tr))],['Training man-hours', fmt(hrs(tr))]], center:null};
  const ins = R('Inspections');
  o.ins = {n:'3.3', t:'Inspections', ic:'ti-clipboard-check', tl:'Total inspections', tc:BL, d:plus(ins), rows:[{n:'Senior management inspections', v:cnt(ins,'t','Senior Management'), c:'#534AB7', i:'ti-user-star'},{n:'Camp inspections', v:cnt(ins,'t','Camp'), c:'#1D9E75', i:'ti-home-check'},{n:'Focused inspections', v:cnt(ins,'t','Focused'), c:'#D85A30', i:'ti-focus-2'}], mini:[['This month', String(ins.filter(x => inLM(x.d)).length)],['Last inspection', lastD(ins)]]};
  const me = R('Meetings');
  o.me = {n:'3.4', t:'Meetings', ic:'ti-users-group', tl:'Total meetings held', tc:BL, d:plus(me), rows:[{n:"Workers' welfare committee", v:cnt(me,'t','Welfare Committee'), c:'#1D9E75', i:'ti-heart-handshake'},{n:'HSE performance with site management', v:cnt(me,'t','HSE Performance with Site Management'), c:'#534AB7', i:'ti-presentation-analytics'},{n:'Internal HSE meetings', v:cnt(me,'t','Internal HSE Meeting'), c:'#D4537E', i:'ti-messages'}], mini:[['Total attendees', fmt(att(me))],['Last meeting', lastD(me)]]};
  const au = R('Audits'), at = ['Internal','Cross Area','External'], ar = at.map(t => { const a = au.filter(x => x.t === t); return {t, v:a.length, cl:a.filter(x => x.s === 'Closed').length}; });
  const auCl = ar.reduce((s, a) => s + a.cl, 0), aCol = ['#534AB7','#185FA5','#D4537E'], aIc = ['ti-building','ti-arrows-exchange','ti-world-search'];
  o.au = {n:'3.5', t:'Audits', ic:'ti-report-search', tl:'Total audits', tc:BL, d:plus(au),
    rows:ar.map(a => ({n:a.t, v:a.v})),
    rowsHTML:ar.map((a, i) => `<div class="rw"><div class="rt"><span class="ico" style="background:${aCol[i]}"><i class="ti ${aIc[i]}" aria-hidden="true"></i></span><span>${a.t} audits</span><span class="val"><span class="tag" style="background:#E1F5EE;color:#085041">${a.cl} closed</span> <span class="tag" style="background:#FAEEDA;color:#633806">${a.v - a.cl} open</span> <b>${a.v}</b></span></div><div class="trk"><div style="width:${a.v ? a.cl / a.v * 100 : 0}%;background:#1D9E75"></div><div style="width:${a.v ? (a.v - a.cl) / a.v * 100 : 0}%;background:#EF9F27"></div></div></div>`).join(''),
    pie:[['Closed', auCl, '#1D9E75'],['Open', au.length - auCl, '#EF9F27']], center:[String(au.length - auCl), 'open'], mini:[['Closure rate', pct(auCl, au.length) + '%'],['Last audit', lastD(au)]]};
  const ap = R('Appreciation'), cl = ap.filter(x => x.t === 'Recognition from Client');
  o.ap = {n:'3.6', t:'HSE rewards and recognitions', ic:'ti-award', tl:'Total rewards and recognitions', tc:['#FAEEDA','#633806','#FAC775'], d:plus(ap), rows:[{n:'People given rewards (HSE promotion)', v:cnt(ap,'t','Appreciation Issued'), c:'#BA7517', i:'ti-certificate'},{n:'Recognitions received from client', v:cl.length, c:'#185FA5', i:'ti-trophy'}], mini:[['This month', String(ap.filter(x => inLM(x.d)).length)],['Last client recognition', lastD(cl)]]};
  const ra = R('RiskAssessments'), raA = cnt(ra,'s','Approved');
  o.ra = {n:'5.1', t:'Risk assessments', ic:'ti-file-analytics', tl:'Total submitted', tc:BL, d:plus(ra), rows:[{n:'Approved', v:raA, c:'#1D9E75', i:'ti-circle-check'},{n:'Pending approval', v:ra.length - raA, c:'#EF9F27', i:'ti-hourglass'}], mini:[['Approval rate', pct(raA, ra.length) + '%'],['Submitted this month', String(ra.filter(x => inLM(x.d)).length)]], center:[`${raA} / ${ra.length}`, 'approved']};
  const dc = R('Documents'), dcA = cnt(dc,'s','Approved');
  o.dc = {n:'5.2', t:'HSE documents and plans', ic:'ti-files', tl:'Total submitted', tc:BL, d:plus(dc), rows:[{n:'Approved', v:dcA, c:'#1D9E75', i:'ti-circle-check'},{n:'Pending approval', v:dc.length - dcA, c:'#EF9F27', i:'ti-hourglass'}], mini:[['Approval rate', pct(dcA, dc.length) + '%'],['Submitted this month', String(dc.filter(x => inLM(x.d)).length)]], center:[`${dcA} / ${dc.length}`, 'approved']};
  return o;
}
/* monthly series for the leading-indicator board */
function leadingSeries(m) {
  const R = k => m.rows[k] || [];
  const byD = (arr, f, v = () => 1, key = 'd') => { const a = Array(12).fill(0); arr.filter(f).forEach(x => { const i = mi(x[key]); if (i >= 0) a[i] += v(x); }); return a; };
  const kp = f => m.kpi.map(x => x ? (x[f] || 0) : 0);
  const T = R('Trainings'), I = R('Inspections'), Me = R('Meetings');
  return [
    ['Senior management HSE inspections', 'ti-user-star', '#534AB7', byD(I, x => x.t === 'Senior Management')],
    ['Near miss reports', 'ti-alert-triangle', '#EF9F27', kp('nm')],
    ['Positive observations', 'ti-thumb-up', '#1D9E75', byD(R('Observations'), x => x.t === 'Positive')],
    ['Total HSE escalations', 'ti-arrow-big-up-lines', '#A32D2D', kp('esc')],
    ['Internal / cross area audits', 'ti-report-search', '#185FA5', byD(R('Audits'), x => x.t === 'Internal' || x.t === 'Cross Area')],
    ['HSE awareness, training and competence', 'ti-school', '#534AB7', byD(T, x => x.t === 'Internal' || x.t === 'External')],
    ['HSE campaigns', 'ti-flag', '#E85D25', kp('cmp')],
    ["Workers' welfare committees", 'ti-heart-handshake', '#1D9E75', byD(Me, x => x.t === 'Welfare Committee')],
    ['HSE performance meetings with site management', 'ti-presentation-analytics', '#534AB7', byD(Me, x => x.t === 'HSE Performance with Site Management')],
    ['Emergency drills conducted', 'ti-urgent', '#A32D2D', byD(R('MockDrills'), x => x.s === 'Conducted', () => 1, 'ad')],
    ['People given rewards (HSE promotion)', 'ti-award', '#BA7517', byD(R('Appreciation'), x => x.t === 'Appreciation Issued')],
    ['Toolbox talk sessions', 'ti-speakerphone', '#185FA5', kp('tbt')],
    ['Camp inspections conducted', 'ti-home-check', '#1D9E75', byD(I, x => x.t === 'Camp')],
    ['People received HSE induction', 'ti-id-badge-2', '#1D9E75', byD(T, x => x.t === 'HSE Induction', x => x.n || 0)],
    ['Man-hours spent in HSE training', 'ti-clock-hour-4', '#D4537E', byD(T, () => true, x => (x.n || 0) * (x.h || 0))]];
}
const spark = (arr, last, c) => { const mx = Math.max(1, ...arr); return `<span class="spk" aria-hidden="true">${arr.map((v, i) => `<i style="height:${v ? Math.max(10, v / mx * 100) : 4}%;background:${i > last ? 'var(--line)' : c};opacity:${i === last ? 1 : .55}"></i>`).join('')}</span>`; };
function snapshotHTML(m) {
  if (m.last < 0) return `<article class="card wide"><div class="empty">No HSE snapshot data yet.</div></article>`;
  const lm = `${M[m.last]} ${YEAR}`, ratio = m.hse ? Math.round(m.manpower / m.hse) : null;
  const t = (ic, c, l, v, s) => `<div class="st"><span class="ico" style="background:${c}"><i class="ti ${ic}" aria-hidden="true"></i></span><div><span class="l">${l}</span><b>${v}</b><span class="note">${s}</span></div></div>`;
  return `<article class="card wide" id="snap"><div class="ch"><span class="t"><span class="n">1</span>HSE snapshot</span><span class="note">Latest month ${lm}</span></div>
  <div class="sts">${t('ti-users', '#185FA5', 'Employees (INCO direct and indirect)', fmt(m.own), `Direct ${fmt(m.dir)} · indirect ${fmt(m.ind)}`)}
  ${t('ti-users-group', '#534AB7', 'INCO subcontractor employees', fmt(m.sub), `Direct ${fmt(m.sdir)} · indirect ${fmt(m.sind)}`)}
  ${t('ti-calendar-stats', '#1D9E75', 'Total worked days', fmt(m.wd), `${YEAR} to date`)}
  ${t('ti-helmet', '#E85D25', 'HSE staff on site', fmt(m.hse), ratio ? `1 HSE staff per ${ratio} workers` : 'ratio –')}
  ${t('ti-clock-hour-4', '#0A2540', 'Total man-hours worked', fmt(m.totalMH), `+${fmt(m.monthMH)} in ${lm}`)}
  ${t('ti-shield-check', '#3B6D11', 'Total safe man-hours achieved', fmt(m.safe), m.lastLTI ? `since last LTI ${dLabel(m.lastLTI)}` : `no LTI in ${YEAR}`)}</div>
  <div class="fig" style="height:230px;margin-top:14px"><canvas id="snapC" role="img" aria-label="Manpower and man-hours by month"></canvas></div></article>`;
}
function complianceHTML(m) {
  const row = (f, label) => `<div class="cpl"><span>${label}</span><div class="mo">${M.map((mm, i) => { const v = m.kpi[i]?.[f]; const st = v === 'Yes' ? ['#E1F5EE','#085041','ti-check'] : v === 'No' ? ['#FCEBEB','#791F1F','ti-x'] : ['var(--soft)','var(--mut)','ti-minus'];
    return `<div title="${mm}: ${v || 'not reported'}" style="background:${st[0]};color:${st[1]}">${mm}<b><i class="ti ${st[2]}" aria-hidden="true"></i></b></div>`; }).join('')}</div></div>`;
  const no = f => m.kpi.filter(x => x?.[f] === 'No').length;
  return `<article class="card wide"><div class="ch"><span class="t"><span class="n">2.2</span>Compliance with legal requirements</span><span class="note">Yes / No each month · ${no('lhs') + no('len')} non-compliant month${no('lhs') + no('len') === 1 ? '' : 's'}</span></div>
  ${row('lhs', 'Legal health and safety requirements')}${row('len', 'Legal environmental requirements')}
  <div class="lg" style="justify-content:flex-start;margin-top:8px"><span><i style="background:#1D9E75"></i>Compliant</span><span><i style="background:#E24B4A"></i>Not compliant</span><span><i style="background:var(--line)"></i>Not reported</span></div></article>`;
}
function ratesHTML(m) {
  const C = company(), r = m.rates;
  const k = (l, sub, v, tgt) => `<div class="rt2"><span class="l">${l}</span><b>${fmt2(v)}</b><span class="note">${sub}${tgt != null ? ` · target ${fmt2(tgt)}` : ''}</span></div>`;
  return `<article class="card wide" id="rates"><div class="ch"><span class="t"><span class="n">2.3</span>Frequency and severity rates</span><span class="note">Year to date · per ${fmt(C.base)} man-hours · calculated automatically</span></div>
  <div class="rts">${k('Total reported case frequency (TRCF)', 'Fatality + LTI + RWC + MTC', r.trcf, C.trfrTarget)}${k('Lost time injury frequency rate (LTIFR)', 'Fatality + LTI', r.ltifr, C.ltifrTarget)}${k('Lost time injury severity rate (LTISR)', 'Lost work days', r.ltisr)}${k('Occupational illness rate', 'Occupational illness cases', r.occ)}${k('Heat illness rate', 'Heat illness cases', r.heat)}</div>
  <div class="zc"><div><div class="hd"><div><div class="h3" style="margin:0">TRCF by month</div><span class="note">Green = within target · red = over target</span></div><div><b>${fmt2(r.trcf)}</b><span class="note">YTD</span></div></div><div class="fig"><canvas id="z1" role="img" aria-label="TRCF by month"></canvas></div></div>
  <div><div class="hd"><div><div class="h3" style="margin:0">LTIFR by month</div><span class="note">Target ${fmt2(C.ltifrTarget)}</span></div><div><b>${fmt2(r.ltifr)}</b><span class="note">YTD</span></div></div><div class="fig"><canvas id="z2" role="img" aria-label="LTIFR by month"></canvas></div></div></div></article>`;
}
function leadingHTML(m, L) {
  const lm = m.last;
  return `<article class="card wide" id="lead"><div class="ch"><span class="t"><span class="n">3.1</span>Leading indicator board</span><span class="note">${YEAR} to date · ${lm >= 0 ? M[lm] : 'latest month'} shown bold · click a tile for its monthly history</span></div>
  <div class="inds">${L.map((x, i) => { const tot = x[3].reduce((a, b) => a + b, 0); return `<button class="ind" data-li="${i}"><span class="ico" style="background:${x[2]}"><i class="ti ${x[1]}" aria-hidden="true"></i></span><span class="nm">${esc(x[0])}</span><b>${fmt(tot)}</b><span class="note">${lm >= 0 ? `${M[lm]}: ${fmt(x[3][lm])}` : ''}</span>${spark(x[3], lm, x[2])}</button>`; }).join('')}</div></article>`;
}
const WASTE = [['gw','General waste','#5E5E5E'],['fw','Food waste','#BA7517'],['mw','Metal waste','#185FA5'],['ww','Wooden waste','#8C5A2B'],['pw','Paper and cardboard','#1D9E75'],['plw','Plastic waste','#534AB7'],['hs','Hazardous waste (solid)','#A32D2D'],['hl','Hazardous waste (liquid)','#E24B4A']];
function wasteHTML(m) {
  const tot = k => m.waste.reduce((s, x) => s + (x ? x[k] || 0 : 0), 0);
  const all = WASTE.reduce((s, w) => s + tot(w[0]), 0), rc = tot('rc'), hz = tot('hs') + tot('hl');
  if (!all) return `<article class="card wide"><div class="ch"><span class="t"><span class="n">4</span>Waste management</span></div><div class="empty">No waste data yet.</div></article>`;
  return `<article class="card wide" id="waste"><div class="ch"><span class="t"><span class="n">4</span>Waste management</span><span class="note">kg · ${YEAR} to date</span></div>
  <div class="ik"><div style="background:#EEF2F7;color:#13202E"><span>Total waste generated</span><b>${fmt(all)}</b><small>kg</small></div>
  <div style="background:#E1F5EE;color:#085041"><span>Recycled through waste diversion</span><b>${fmt(rc)}</b><small>kg</small></div>
  <div style="background:#EAF3DE;color:#27500A"><span>Diversion rate</span><b>${pct(rc, all)}%</b><small>recycled ÷ total waste</small></div>
  <div style="background:#FCEBEB;color:#791F1F"><span>Hazardous waste</span><b>${fmt(hz)}</b><small>kg · solid ${fmt(tot('hs'))} · liquid ${fmt(tot('hl'))}</small></div></div>
  <div class="wst"><div><div class="dn"><canvas id="wD" role="img" aria-label="Waste by type"></canvas><div class="mid"><b>${fmt(all / 1000)}</b><span>tonnes</span></div></div>
  <div class="lg">${WASTE.map(w => `<span><i style="background:${w[2]}"></i>${w[1]} ${pct(tot(w[0]), all)}%</span>`).join('')}</div></div>
  <div class="fig" style="height:260px"><canvas id="wM" role="img" aria-label="Waste by month and type"></canvas></div></div></article>`;
}
function stackChart(cv, sets, line) {
  if (!window.Chart || !cv) return;
  const tx = getComputedStyle(document.body).color, gr = dk() ? '#243346' : '#E1E6ED';
  const ds = sets.map(s => ({type:'bar', label:s[0], data:s[1], backgroundColor:s[2], stack:'a', yAxisID:'y', borderRadius:2}));
  if (line) ds.push({type:'line', label:line[0], data:line[1], borderColor:line[2], backgroundColor:line[2], yAxisID:'y2', tension:.3, pointRadius:3, borderWidth:2.5});
  charts.push(new Chart(cv, {data:{labels:M, datasets:ds}, options:{responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
    plugins:{legend:{position:'bottom', labels:{boxWidth:12, color:tx}}, tooltip:{callbacks:{label:x => x.raw == null ? null : `${x.dataset.label}: ${fmt(x.raw)}`}}},
    scales:{x:{stacked:true, grid:{display:false}, ticks:{color:tx}}, y:{stacked:true, grid:{color:gr}, ticks:{color:tx, callback:v => fmt(v)}},
      ...(line ? {y2:{position:'right', grid:{display:false}, ticks:{color:tx, callback:v => v >= 1000 ? fmt(v / 1000) + 'k' : v}}} : {})}}}));
}
function seriesPopup(title, icon, color, arr, last, unit) {
  const tot = arr.reduce((a, b) => a + b, 0), mx = Math.max(1, ...arr), pk = Math.max(...arr);
  openModal(`${title} · ${YEAR}`, icon, color, `<div class="mt"><div><span>Total ${YEAR}</span><b>${fmt(tot)}</b></div><div><span>${last >= 0 ? M[last] : 'Latest month'}</span><b>${last >= 0 ? fmt(arr[last]) : 0}</b></div><div><span>Highest month</span><b>${tot ? M.filter((_, i) => arr[i] === pk).join(', ') : '–'}</b></div></div>
  <div class="mbar">${arr.map((v, i) => `<div title="${M[i]}: ${fmt(v)}">${v ? fmt(v) : ''}<i style="height:${v ? Math.max(8, v / mx * 120) : 2}px;background:${v ? color : 'var(--line)'}${i > last ? ';opacity:.35' : ''}"></i></div>`).join('')}</div><div class="mlab">${M.map(x => `<span>${x}</span>`).join('')}</div>
  <p class="note" style="margin:10px 0 0">${arr.map((v, i) => `${M[i]} ${fmt(v)}`).join(' · ')}${unit ? ' · ' + unit : ''}</p>`);
}
function incidentsHTML(m) {
  const C = company(), I = k => m.inc[k].m.reduce((a, b) => a + b, 0);
  const has = INC.some(i => I(i[0])) || m.last >= 0;
  if (!has) return `<article class="card wide"><div class="ch"><span class="t"><span class="n">2.1</span>Incidents</span></div><div class="empty">No incident or manhour data yet.</div></article>`;
  const ty = m.rates.trcf, ly = m.rates.ltifr, rec = ['fat','lti','rwc','mtc'].reduce((s, k) => s + I(k), 0);
  const lv = (k, w, bg, fg) => { const d = INC.find(i => i[0] === k); return `<button class="lv" data-k="${k}" style="width:${w}%;background:${bg};color:${fg}"><span>${d[2]}</span><b>${I(k)}</b><i class="ti ti-chevron-right" aria-hidden="true"></i></button>`; };
  const tb = k => { const d = INC.find(i => i[0] === k); return `<button data-k="${k}"><i class="ti ${d[4]}" aria-hidden="true" style="color:${d[3]}"></i>${d[2]}<b>${I(k)}</b></button>`; };
  return `<article class="card wide" id="inc"><div class="ch"><span class="t"><span class="n">2.1</span>Incidents</span><span class="note">Rates per ${fmt(C.base)} manhours</span></div>
  <div class="ik"><div style="background:#EAF3DE;color:#27500A"><span>Days since last LTI</span><b>${m.days == null ? '–' : fmt(m.days)}</b><small>${m.lastLTI ? 'Last LTI ' + dLabel(m.lastLTI) : 'No LTI in ' + YEAR}</small></div>
  <div style="background:#FAECE7;color:#712B13"><span>Lost work days (LWD)</span><b>${fmt(m.lwd)}</b><small>from ${I('lti')} LTI</small></div>
  <div style="background:#E6F1FB;color:#0C447C"><span>LTIFR</span><b>${fmt2(ly)}</b><small>year to date · target ${fmt2(C.ltifrTarget)}</small></div>
  <div style="background:#E6F1FB;color:#0C447C"><span>TRCF</span><b>${fmt2(ty)}</b><small>year to date · target ${fmt2(C.trfrTarget)}</small></div></div>
  <div class="i3"><div><p class="h3"><i class="ti ti-first-aid-kit" aria-hidden="true"></i>Injury pyramid</p>${lv('fat', 34, '#501313', '#fff')}${lv('lti', 48, '#A32D2D', '#fff')}${lv('rwc', 62, '#D85A30', '#fff')}${lv('mtc', 78, '#EF9F27', '#412402')}${lv('fac', 96, '#FAC775', '#412402')}
  <p class="note" style="text-align:center;margin:6px 0 0">Recordable (Fatality + LTI + RWC + MTC) = ${rec} · click any level for its history</p></div>
  <div><p class="h3"><i class="ti ti-heartbeat" aria-hidden="true"></i>Health</p><div class="tl" style="margin-bottom:12px">${tb('occ')}${tb('heat')}</div>
  <p class="h3"><i class="ti ti-alert-octagon" aria-hidden="true"></i>Other events</p><div class="tl">${['sdo','veh','sec','fire','eqp','env'].map(tb).join('')}</div></div></div>
  </article>`;
}
function emergencyHTML(m) {
  const ert = m.rows.ERT || [], dr = (m.rows.MockDrills || []).slice().sort((a, b) => a.d < b.d ? -1 : 1);
  if (!ert.length && !dr.length) return `<article class="card wide"><div class="ch"><span class="t"><span class="n">5.3</span>Emergency response team and drills</span></div><div class="empty">No ERT list or drill schedule yet.</div></article>`;
  const roles = [['ERT leaders','ERT Leader','#791F1F','ti-crown'],['Fire wardens','Fire Warden','#E24B4A','ti-flame'],['First aiders','First Aider','#1D9E75','ti-first-aid-kit'],['Rescue team','Rescue Team','#185FA5','ti-lifebuoy'],['Spill response','Spill Response','#BA7517','ti-droplet']].map(r => ({n:r[0], v:ert.filter(x => x.ro === r[1]).length, c:r[2], i:r[3]}));
  const lim = new Date(today().getTime() + 30 * 864e5), exp = ert.filter(x => x.ex && toD(x.ex) <= lim).length;
  const day = ert.filter(x => x.sh === 'Day').length, night = ert.filter(x => x.sh === 'Night').length;
  const done = dr.filter(x => x.s === 'Conducted'), miss = dr.filter(x => x.s === 'Missed').length;
  const avg = done.filter(x => x.rt).length ? done.reduce((s, x) => s + (x.rt || 0), 0) / done.filter(x => x.rt).length : null;
  const next = dr.find(x => x.s === 'Planned' && toD(x.d) >= today());
  const days = next ? Math.round((toD(next.d) - today()) / 864e5) : null;
  const strip = M.map((mm, i) => { const d = dr.filter(x => mi(x.d) === i); const s = d.find(x => x.s === 'Missed') ? 'm' : d.find(x => x.s === 'Conducted') ? 'd' : d.length ? 'u' : '';
    const st = {d:['#E1F5EE','#085041','ti-check'], m:['#FCEBEB','#791F1F','ti-x'], u:['#E85D25','#fff','ti-clock'], '':['var(--soft)','var(--mut)','ti-minus']}[s];
    return `<div title="${mm}: ${esc(d.map(x => x.t + ' – ' + x.s).join(', ') || 'no drill')}" style="background:${st[0]};color:${st[1]}">${mm}<b><i class="ti ${st[2]}" aria-hidden="true"></i></b></div>`; }).join('');
  return `<article class="card wide" id="emg"><div class="ch"><span class="t"><span class="n">5.3</span>Emergency response team and drills</span></div><div class="em">
  <div><p class="h3"><i class="ti ti-users" aria-hidden="true"></i>Emergency response team</p><div class="body" style="grid-template-columns:minmax(0,1.4fr) 34px minmax(0,1fr)"><div>
  <div class="totl" style="background:#FCEBEB;color:#791F1F"><i class="ti ti-urgent" aria-hidden="true"></i><div><div class="k">Total ERT members</div><div class="v">${ert.length}</div></div>${m.manpower ? `<span class="d" style="background:#F7C1C1">1 per ${Math.round(m.manpower / Math.max(1, ert.length))} workers</span>` : ''}</div>
  <div style="display:grid;gap:10px">${roles.map(r => rowH(r, ert.length)).join('')}</div>
  <div class="mini"><div><span>Certificates expiring in 30 days</span><b style="color:#BA7517">${exp}</b></div><div><span>Day · night shift</span><b>${day} · ${night}</b></div></div></div>
  <div class="arr"><i class="ti ti-arrow-right" aria-hidden="true"></i></div><div><div class="dn"><canvas id="ertD" role="img" aria-label="ERT members by role"></canvas><div class="mid"><b>${ert.length}</b><span>members</span></div></div>
  <div class="lg">${roles.map(r => `<span><i style="background:${r.c}"></i>${r.n} ${r.v}</span>`).join('')}</div></div></div></div>
  <div><p class="h3"><i class="ti ti-calendar-event" aria-hidden="true"></i>Mock drill schedule ${YEAR}</p>
  ${next ? `<div class="nx"><div class="cd"><b>${days}</b><span style="font-size:11px">days</span></div><div><div style="font-size:12px;color:#B5C2CF">Next drill</div><div style="font-size:17px;font-weight:600">${esc(next.t || 'Drill')}</div><div style="font-size:13px;color:#B5C2CF">${dLabel(next.d)}${next.a ? ' · ' + esc(next.a) : ''}</div></div></div>` : `<div class="empty">No upcoming drill planned.</div>`}
  <div class="pv"><div><span>Planned</span><b>${dr.length}</b></div><div><span>Conducted</span><b>${done.length}</b></div><div><span>Missed</span><b style="color:#A32D2D">${miss}</b></div><div><span>Avg response</span><b>${avg == null ? '–' : avg.toFixed(1) + ' min'}</b></div></div>
  <div class="mo">${strip}</div><div class="lg" style="justify-content:flex-start;margin-top:8px"><span><i style="background:#1D9E75"></i>Conducted</span><span><i style="background:#E24B4A"></i>Missed</span><span><i style="background:#E85D25"></i>Planned</span></div></div></div></article>`;
}

/* ---------- combined (all projects) ---------- */
function mergeSheets(list) {
  const out = {}; KEYS.forEach(k => out[k] = []);
  const mp = {};
  list.forEach(({pid, sh}) => { if (!sh) return; const code = PCODE[pid];
    KEYS.forEach(k => { if (MONTHLY.includes(k)) return; (sh[k] || []).forEach(x => out[k].push({...x, p:code})); });
    MONTHLY.forEach(k => (sh[k] || []).forEach(x => { const key = (x.m || '').slice(0, 7); if (!key) return; const a = (mp[k] = mp[k] || {})[key] || (mp[k][key] = {m:key + '-01'});
      Object.entries(x).forEach(([f, v]) => { if (f === 'm') return; if (typeof v === 'number') a[f] = (a[f] || 0) + v; else if (v === 'No' || !a[f]) a[f] = v; }); })); });
  MONTHLY.forEach(k => out[k] = Object.values(mp[k] || {}));
  return out;
}
function catsSection(m, title, note) {
  const c = categories(m), L = leadingSeries(m);
  const grp = (n, t, sub, inner) => `<h2 class="h2 grp"><span class="gn">${n}</span>${esc(t)} <span class="note">${esc(sub)}</span></h2><section class="grid">${inner}</section>`;
  const html = `<div class="secnote note">${esc(title)} · ${esc(note)}</div>`
    + grp(1, 'HSE snapshot', 'workforce and man-hours', snapshotHTML(m))
    + grp(2, 'Lagging indicators', 'incidents, compliance and rates', incidentsHTML(m) + complianceHTML(m) + ratesHTML(m))
    + grp(3, 'Leading indicators', 'proactive HSE activities', leadingHTML(m, L) + [c.tr, c.ins, c.me, c.au, c.ap].map(cardHTML).join(''))
    + grp(4, 'Waste management', 'all waste in kg', wasteHTML(m))
    + grp(5, 'Documents and emergency preparedness', 'risk assessments, HSE documents and ERT', cardHTML(c.ra) + cardHTML(c.dc) + emergencyHTML(m));
  const wire = () => {
    [c.tr, c.ins, c.me, c.au, c.ap, c.ra, c.dc].forEach(wireCard);
    if ($('z1')) { zone($('z1'), m.trfrM, m.trfrY, company().trfrTarget); zone($('z2'), m.ltifrM, m.ltifrY, company().ltifrTarget); }
    if ($('ertD')) { const ert = m.rows.ERT || []; const rs = [['ERT Leader','#791F1F'],['Fire Warden','#E24B4A'],['First Aider','#1D9E75'],['Rescue Team','#185FA5'],['Spill Response','#BA7517']]; donut($('ertD'), rs.map(r => r[0]), rs.map(r => ert.filter(x => x.ro === r[0]).length), rs.map(r => r[1])); }
    if ($('snapC')) stackChart($('snapC'), [['INCO direct', m.mp.map(x => x ? x.dir : null), '#185FA5'], ['INCO indirect', m.mp.map(x => x ? x.ind : null), '#85B7EB'], ['Subcontractor direct', m.mp.map(x => x ? x.sdir : null), '#534AB7'], ['Subcontractor indirect', m.mp.map(x => x ? x.sind : null), '#AFA9EC']], ['Man-hours (right axis)', m.mh.map((v, i) => i > m.last ? null : v), '#E85D25']);
    if ($('wD')) { const tot = k => m.waste.reduce((s, x) => s + (x ? x[k] || 0 : 0), 0); donut($('wD'), WASTE.map(w => w[1]), WASTE.map(w => tot(w[0])), WASTE.map(w => w[2]), ' kg'); }
    if ($('wM')) stackChart($('wM'), WASTE.map(w => [w[1], m.waste.map(x => x ? x[w[0]] || 0 : null), w[2]]), ['Recycled (right axis)', m.waste.map(x => x ? x.rc || 0 : null), '#1D9E75']);
    document.querySelectorAll('#inc [data-k]').forEach(b => b.onclick = () => incPopup(m, b.dataset.k, b));
    document.querySelectorAll('#lead [data-li]').forEach(b => b.onclick = () => { const x = L[+b.dataset.li]; seriesPopup(x[0], x[1], x[2], x[3], m.last, /man-hours/i.test(x[0]) ? 'training man-hours' : ''); });
  };
  return {html, wire};
}

/* ---------- views ---------- */
async function viewHome() {
  const pid = isCorp() ? (S.pid && PCODE[S.pid] ? S.pid : firstPid()) : viewPid(); S.pid = pid;
  if (!pid) { $('view').innerHTML = `<div class="center"><h1>No projects yet</h1><p class="note">Add projects in Settings.</p></div>`; return; }
  S.wantFullApp = {[pid]:true};
  await Promise.all([loadSheets('sub', pid), ...(isCorp() ? PROJECTS.map(p => loadSheets('app', p[0])) : [loadSheets('app', pid)])]);
  const preview = isCorp() && S.showSub && S.subStatus[pid]?.status === 'submitted';
  const sh = preview ? S.cache['sub:' + pid] : S.cache['app:' + pid];
  const m = compute(sh, pid), cm = companyModel();
  const cs = catsSection(m, 'HSE categories', `${proj(pid).code} · ${YEAR} to date`);
  $('view').innerHTML = (isCorp() ? companyHTML(cm) : '') + `<h2 class="h2">${esc(proj(pid).code)} <span class="note">${preview ? 'PREVIEW of the submitted file · not yet approved, not counted anywhere' : 'approved figures only'}</span></h2>` + bannerHTML(pid) + projectKP(pid, m) + orgHTML(pid) + cs.html;
  cs.wire(); wireOrg();
  animateHeroes();
}
async function viewCorp() {
  S.wantFullApp = 'all';
  await Promise.all(PROJECTS.map(p => loadSheets('app', p[0])));
  const cm = companyModel();
  const all = compute(mergeSheets(PROJECTS.map(p => ({pid:p[0], sh:S.cache['app:' + p[0]]}))), null);
  all.safe = cm.safe; all.lastLTI = cm.lastLTI; all.days = cm.days;
  const cs = catsSection(all, 'Company HSE categories', `All ${PROJECTS.length} projects and workshops · approved data · ${YEAR} to date · ${cm.n} reporting`);
  const rows = cm.per.map(x => { const st = S.subStatus[x.pid], P = proj(x.pid), m = x.m;
    const stc = !st ? '<span class="tag" style="background:#E1E6ED;color:#13202E">Not submitted</span>' : st.status === 'submitted' ? '<span class="tag" style="background:#FAC775;color:#412402">Awaiting approval</span>' : st.status === 'approved' ? '<span class="tag" style="background:#C0DD97;color:#173404">Approved</span>' : '<span class="tag" style="background:#F7C1C1;color:#501313">Returned</span>';
    const rec = ['fat','lti','rwc','mtc'].reduce((s, k) => s + m.inc[k].m.reduce((a, b) => a + b, 0), 0);
    return `<tr class="click" data-p="${x.pid}"><td><b style="font-weight:600">${esc(P.code)}</b><div class="note">${esc(P.name)}</div></td><td>${P.type === 'w' ? 'Internal workshop' : esc((P.client || '[Client]') + ' · ' + (P.epc || '[EPC]'))}</td><td>${stc}</td>
    <td class="n">${m.last >= 0 ? fmt(m.manpower) : '–'}</td><td class="n">${m.last >= 0 ? fmt(m.totalMH) : '–'}</td><td class="n">${m.last >= 0 ? fmt(m.safe) : '–'}</td><td class="n">${m.last >= 0 ? rec : '–'}</td><td class="n">${m.last >= 0 ? fmt2(m.rates.trcf) : '–'}</td><td>${(() => { const d = dueInfo(x.pid); return d ? `<span class="tag" style="background:${d.bg};color:${d.fg}">${esc(d.txt)}</span>` : ''; })()}</td><td class="n"><span class="tag" style="background:var(--navy);color:#fff">Open <i class="ti ti-chevron-right" aria-hidden="true"></i></span></td></tr>`; }).join('');
  const pend = PROJECTS.filter(p => S.subStatus[p[0]]?.status === 'submitted');
  const late = activeP().filter(p => dueInfo(p[0])?.k === 'late');
  const le = S.lastExport;
  const exp = `<div class="cum"><div><b style="font-weight:600"><i class="ti ti-database-plus" aria-hidden="true"></i> Cumulative storage file</b><div class="note">Combines every project's <b>approved</b> ${YEAR} data into one Excel file for storage and backup. Pending or returned uploads are left out.${le ? ` Last cumulated ${dtLabel(le.at)} by ${esc(le.by)} (${le.n} projects).` : ''}</div></div><button class="acc" data-act="export"><i class="ti ti-file-export" aria-hidden="true"></i>Cumulate &amp; add data</button></div>`
    + (late.length ? `<div class="err" style="margin-top:12px"><b>${late.length} project${late.length > 1 ? 's have' : ' has'} not uploaded on time:</b> ${late.map(p => `<a href="#" data-p="${p[0]}" style="color:inherit;font-weight:600">${esc(p[1])}</a>`).join(', ')} · deadline is day ${company().deadlineDay} of each month (change it in Settings).</div>` : '');
  $('view').innerHTML = companyHTML(cm) + exp + orgHTML(null) + (pend.length ? `<div class="warn" style="margin-top:14px"><b>${pend.length} submission${pend.length > 1 ? 's' : ''} awaiting your approval:</b> ${pend.map(p => `<a href="#" data-p="${p[0]}" style="color:inherit;font-weight:600">${esc(p[1])}</a>`).join(', ')}</div>` : '')
    + cs.html
    + `<h2 class="h2">Projects and workshops <span class="note">Click a project to open its own dashboard · approved figures</span></h2><div class="card scroll"><table class="tbl"><thead><tr><th>Project</th><th>Client · EPC</th><th>${YEAR} data</th><th class="n">Manpower</th><th class="n">Manhours</th><th class="n">Safe manhours</th><th class="n">Recordables</th><th class="n">TRCF YTD</th><th>Monthly upload (due day ${company().deadlineDay})</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
  cs.wire(); wireOrg();
  $('view').querySelectorAll('[data-p]').forEach(r => r.addEventListener('click', e => { e.preventDefault(); go('home', r.dataset.p); }));
  animateHeroes();
}
/* ---------- users and logins ----------
 * Each person signs in with a username. Behind it is a Firebase Auth account "<username>@<loginDomain>".
 * users/{uid} holds role and project; logins/{username} points the username to the current account.
 * A browser cannot set another person's password, so "Reset password" makes a fresh account for the same
 * username (<username>.rN@...), switches the username to it and switches the old account off. */
let AUTH2 = null;
function authAdmin() {
  if (!AUTH2) { AUTH2 = firebase.initializeApp(CFG.firebase, 'userAdmin').auth(); if (EMU) AUTH2.useEmulator(EMU.auth); AUTH2.setPersistence(firebase.auth.Auth.Persistence.NONE); }
  return AUTH2;
}
const loginEmail = (u, n) => `${u}${n ? '.r' + n : ''}@${CFG.loginDomain || 'hse-portal.local'}`;
const USER_RX = /^[a-z0-9][a-z0-9._-]{2,39}$/;
function newPw() {
  const a = 'abcdefghjkmnpqrstuvwxyz', r = crypto.getRandomValues(new Uint32Array(8));
  return 'Hse-' + [0, 1, 2, 3].map(i => a[r[i] % a.length]).join('') + '-' + (1000 + r[4] % 9000);
}
/* creates the sign-in account without signing the current Corporate user out */
async function newAuthAccount(u, from, pw) {
  for (let n = from; n < from + 20; n++) {
    try { const c = await authAdmin().createUserWithEmailAndPassword(loginEmail(u, n), pw); const uid = c.user.uid; await authAdmin().signOut(); return {uid, email:loginEmail(u, n), n}; }
    catch (e) { if (e.code !== 'auth/email-already-in-use') throw e; }
  }
  throw new Error('no free sign-in name');
}
function viewUsers() {
  const us = Object.entries(S.users).filter(([, a]) => !a.replacedBy && a.username)
    .sort((a, b) => (a[1].role === b[1].role ? 0 : a[1].role === 'corp' ? -1 : 1) || a[1].username.localeCompare(b[1].username));
  const opts = sel => PROJECTS.map(p => `<option value="${p[0]}" ${p[0] === sel ? 'selected' : ''}>${esc(p[1])}</option>`).join('');
  $('view').innerHTML = `<div class="ph"><h1>Users and logins</h1><span class="note">Only Corporate sees this page.</span></div>
  <div class="card"><p class="h3"><i class="ti ti-user-plus" aria-hidden="true"></i>Add a user</p>
  <form class="form" id="fAdd"><label>Username<input name="u" required pattern="[a-z0-9][a-z0-9._\\-]{2,39}" placeholder="e.g. ini436.manager" title="lower-case letters, numbers, dots, at least 3 characters"></label><label>Full name<input name="n" required maxlength="80"></label>
  <label>Role<select name="r"><option value="project">Project HSE (own project only)</option><option value="corp">Corporate HSE (all projects, approve)</option></select></label><label>Project<select name="pid">${opts('')}</select></label>
  <label>Job title<input name="t" maxlength="60" placeholder="Project HSE Manager"></label><div style="display:flex;align-items:end"><button class="pri" type="submit"><i class="ti ti-user-plus" aria-hidden="true"></i>Create login</button></div></form>
  <p class="note" style="margin:8px 0 0">The portal creates a starting password. Give it to the person; they change it after signing in (key button at the top).</p></div>
  <div class="card" style="margin-top:14px"><p class="h3"><i class="ti ti-users" aria-hidden="true"></i>Logins (${us.length})</p><div class="scroll"><table class="tbl"><thead><tr><th>Username</th><th>Name</th><th>Role</th><th>Project</th><th>Status</th><th></th></tr></thead><tbody>
  ${us.map(([uid, a]) => `<tr><td><b style="font-weight:600">${esc(a.username)}</b></td><td>${esc(a.name)}<div class="note">${esc(a.title || '')}</div></td><td>${a.role === 'corp' ? 'Corporate HSE' : 'Project HSE'}</td><td>${a.role === 'corp' ? 'All projects' : esc(PCODE[a.pid] || a.pid)}</td>
  <td>${a.active === false ? '<span class="tag" style="background:#F7C1C1;color:#501313">Disabled</span>' : '<span class="tag" style="background:#C0DD97;color:#173404">Active</span>'}</td>
  <td style="white-space:nowrap">${uid === S.me.uid ? '<span class="note">you</span>' : `<button data-rs="${esc(uid)}"><i class="ti ti-key" aria-hidden="true"></i>Reset password</button> <button data-off="${esc(uid)}">${a.active === false ? 'Enable' : 'Disable'}</button>`}</td></tr>`).join('')}</tbody></table></div>
  <p class="note">When someone leaves, press <b>Disable</b>: they can't sign in any more, and everything they uploaded stays in the history.</p></div>`;
  const V = $('view');
  const showPw = (u, pw) => { openModal('Login details to give the user', 'ti-key', '#0A2540', `<p style="margin:0 0 8px">Send these to the person privately (for example by WhatsApp or in person).</p><div class="mt"><div><span>Username</span><b style="font-size:18px">${esc(u)}</b></div><div><span>Starting password</span><b style="font-size:18px">${esc(pw)}</b></div></div><p class="note">This password is shown only once. They should change it after the first sign-in (key button at the top).</p><div style="display:flex;justify-content:flex-end"><button class="pri" data-m="c">Done</button></div>`); $('mB').querySelector('[data-m="c"]').onclick = () => { closeModal(); viewUsers(); }; };
  const fail = (er, btn) => { if (btn) btn.disabled = false; console.error(er); toast(er.code === 'permission-denied' ? 'Not allowed. Only active Corporate users can manage logins.' : /operation-not-allowed/.test(er.code || '') ? 'Email/Password sign-in is not switched on in Firebase (see the setup guide, step 3).' : 'That did not save. Check your connection and try again.', 6000); };
  $('fAdd').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target), u = f.get('u').trim().toLowerCase(), btn = e.target.querySelector('.pri');
    if (!USER_RX.test(u)) return toast('Username: lower-case letters, numbers and dots only, at least 3 characters.');
    btn.disabled = true;
    try {
      if ((await S.db.doc('logins/' + u).get()).exists) { btn.disabled = false; return toast('That username is already taken.'); }
      const role = f.get('r') === 'corp' ? 'corp' : 'project', pw = newPw(), acc = await newAuthAccount(u, 0, pw);
      const d = {username:u, name:f.get('n').trim(), role, pid:role === 'corp' ? null : f.get('pid'), title:f.get('t').trim() || (role === 'corp' ? 'Corporate HSE' : 'Project HSE'), active:true, email:acc.email, resets:acc.n, createdBy:S.me.id, createdAt:firebase.firestore.FieldValue.serverTimestamp()};
      const b = S.db.batch(); b.set(S.db.doc('users/' + acc.uid), d); b.set(S.db.doc('logins/' + u), {email:acc.email, uid:acc.uid}); await b.commit();
      logAct('Created login', d.pid, `${u} · ${role === 'corp' ? 'Corporate' : PCODE[d.pid]}`); showPw(u, pw);
    } catch (er) { fail(er, btn); } };
  V.querySelectorAll('[data-rs]').forEach(btn => btn.onclick = async () => { const old = S.users[btn.dataset.rs], oldUid = btn.dataset.rs; btn.disabled = true;
    try {
      const pw = newPw(), acc = await newAuthAccount(old.username, (old.resets || 0) + 1, pw);
      const {replacedBy, ...keep} = old;
      const b = S.db.batch();
      b.set(S.db.doc('users/' + acc.uid), {...keep, email:acc.email, resets:acc.n, active:old.active !== false, createdBy:S.me.id, createdAt:firebase.firestore.FieldValue.serverTimestamp()});
      b.update(S.db.doc('users/' + oldUid), {active:false, replacedBy:acc.uid});
      b.set(S.db.doc('logins/' + old.username), {email:acc.email, uid:acc.uid});
      await b.commit(); logAct('Reset password', old.pid, old.username); showPw(old.username, pw);
    } catch (er) { fail(er, btn); } });
  V.querySelectorAll('[data-off]').forEach(btn => btn.onclick = async () => { const a = S.users[btn.dataset.off]; btn.disabled = true;
    try { await S.db.doc('users/' + btn.dataset.off).update({active:a.active === false}); logAct(a.active === false ? 'Enabled login' : 'Disabled login', a.pid, a.username); }
    catch (er) { fail(er, btn); } });
}
function viewActivity() {
  const L = S.activity || [];
  $('view').innerHTML = `<div class="ph"><h1>Activity log</h1><span class="note">Every upload, approval, return, settings change and login change. Entries can't be edited or deleted. Latest 500 shown.</span></div>
  <div class="card scroll"><table class="tbl"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Project</th><th>Details</th></tr></thead><tbody>
  ${L.map(x => `<tr><td style="white-space:nowrap">${dtLabel(x.at?.toDate ? x.at.toDate().toISOString() : x.at)}</td><td>${esc(x.who)}</td><td>${esc(x.act)}</td><td>${esc(PCODE[x.pid] || x.pid || '–')}</td><td class="note">${esc(x.det)}</td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">Nothing logged yet.</div></td></tr>'}</tbody></table></div>`;
}
function viewSettings() {
  const C = company();
  $('view').innerHTML = `<div class="ph"><h1>Settings</h1><span class="note">Only Corporate sees this page.</span></div>
  <div class="card"><p class="h3"><i class="ti ti-building" aria-hidden="true"></i>Company</p><form class="form" id="fCo">
  <label>Corporate HSE Manager<input name="corpManager" value="${esc(C.corpManager)}"></label>
  <label>TRCF target<input name="trfrTarget" type="number" step="0.01" min="0" value="${C.trfrTarget}"></label>
  <label>LTIFR target<input name="ltifrTarget" type="number" step="0.01" min="0" value="${C.ltifrTarget}"></label>
  <label>Rate base (man-hours)<select name="base"><option value="200000" ${C.base == 200000 ? 'selected' : ''}>200,000</option><option value="1000000" ${C.base == 1000000 ? 'selected' : ''}>1,000,000</option></select></label>
  <label>Monthly upload deadline (day of next month)<input name="deadlineDay" type="number" min="1" max="28" step="1" value="${C.deadlineDay}"></label>
  <label>Reporting year<input name="year" type="number" min="2020" max="2100" step="1" value="${YEAR}"></label>
  <div style="display:flex;align-items:end"><button class="pri" type="submit"><i class="ti ti-device-floppy" aria-hidden="true"></i>Save company</button></div></form></div>
  <p class="note" style="margin:8px 0 0">Changing the reporting year switches every dashboard to that year. Data of other years stays saved; set the year back to see it.</p></div>
  <div class="card" style="margin-top:14px"><p class="h3"><i class="ti ti-building-factory-2" aria-hidden="true"></i>Projects</p><label class="note" style="display:grid;gap:4px;max-width:320px">Project to edit<select id="selP">${Object.entries(S.projects).filter(([, p]) => p.code).sort((a, b) => (a[1].order ?? 999) - (b[1].order ?? 999)).map(([id, p]) => `<option value="${id}">${esc(p.code)}${p.archived ? ' (archived)' : ''}</option>`).join('')}</select></label><form class="form" id="fPr" style="margin-top:12px"></form>
  <details style="margin-top:12px"><summary class="note" style="cursor:pointer"><b>Add a new project or workshop</b></summary><form class="form" id="fNewP" style="margin-top:10px"><label>Project code<input name="code" required maxlength="30" placeholder="INI450"></label><label>Type<select name="type"><option value="p">Project</option><option value="w">Internal workshop</option></select></label><label>Project name<input name="name" maxlength="120"></label><div style="display:flex;align-items:end"><button class="pri" type="submit"><i class="ti ti-plus" aria-hidden="true"></i>Add</button></div></form></details></div>
  <div class="card" style="margin-top:14px"><p class="h3"><i class="ti ti-flask" aria-hidden="true"></i>Demo tools</p><p class="note" style="margin:0 0 10px">For the IT demo only. Sample data is made-up and uses the sample project list. Delete it before real use.</p>
  <div class="stbar"><button data-demo="load"><i class="ti ti-database-import" aria-hidden="true"></i>Load sample data for ${YEAR}</button><button data-demo="clear"><i class="ti ti-trash" aria-hidden="true"></i>Delete all project data for ${YEAR}</button></div></div>
  <div class="card" style="margin-top:14px"><p class="h3"><i class="ti ti-database-export" aria-hidden="true"></i>Full backup</p><p class="note" style="margin:0 0 10px">Downloads everything in the portal database (settings, projects, users list, uploads, approvals, documents list, activity) as one JSON file, for backup or for moving the portal to company IT. Document files themselves are not included; use HSEMS to download them.</p><button data-demo="backup"><i class="ti ti-download" aria-hidden="true"></i>Download full backup (JSON)</button></div>`;
  const fillP = pid => { const P = proj(pid), t = P.team;
    $('fPr').innerHTML = `<label>Project name<input name="name" value="${esc(P.name)}"></label>${P.type === 'w' ? `<label>Location<input name="loc" value="${esc(P.loc || '')}"></label>` : `<label>Client<input name="client" value="${esc(P.client || '')}"></label><label>EPC<input name="epc" value="${esc(P.epc || '')}"></label>`}
    <label>Project HSE Manager<input name="manager" value="${esc(P.manager)}"></label>
    ${[['managers','HSE managers'],['engineers','HSE engineers'],['officers','HSE officers'],['admin','HSE admin / doc controllers'],['ptwc','PTW coordinators']].map(k => `<label>${k[1]}<input name="t_${k[0]}" type="number" min="0" step="1" value="${t[k[0]]}"></label>`).join('')}
    <label>Safe manhours brought forward from before ${YEAR}<input name="openingSafe" type="number" min="0" step="1" value="${P.openingSafe || 0}"></label>
    <label>Last LTI before ${YEAR} (if none in ${YEAR})<input name="lastLTI" type="date" value="${esc(P.lastLTI || '')}"></label>
    <label>Display order<input name="order" type="number" min="0" step="1" value="${S.projects[pid]?.order ?? 0}"></label>
    <label style="flex-direction:row;align-items:center;gap:8px;display:flex"><input name="archived" type="checkbox" ${S.projects[pid]?.archived ? 'checked' : ''} style="width:auto"> Archived (project finished; hidden from menus, data kept)</label>
    <div style="display:flex;align-items:end"><button class="pri" type="submit"><i class="ti ti-device-floppy" aria-hidden="true"></i>Save project</button></div>`; };
  if ($('selP').value) fillP($('selP').value); $('selP').onchange = e => fillP(e.target.value);
  $('fNewP').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target), code = f.get('code').trim(), id = code.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (!id) return toast('Enter a project code.'); if (S.projects[id]) return toast('That project already exists.');
    const order = Math.max(0, ...Object.values(S.projects).map(p => p.order || 0)) + 1;
    try { await S.db.doc('projects/' + id).set({code, type:f.get('type') === 'w' ? 'w' : 'p', name:f.get('name').trim() || '[Project name – to be provided]', manager:'[Name]', team:{...TEAM0}, order, archived:false}); logAct('Added project', id, code); toast(`${code} added.`); }
    catch (er) { toast('Could not add the project.'); } };
  $('view').querySelectorAll('[data-demo]').forEach(b => b.onclick = () => demoTool(b.dataset.demo, b));
  $('fCo').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); const d = {corpManager:f.get('corpManager').trim() || '[Name]', trfrTarget:+f.get('trfrTarget') || 0, ltifrTarget:+f.get('ltifrTarget') || 0, base:+f.get('base'), deadlineDay:Math.min(28, Math.max(1, Math.round(+f.get('deadlineDay') || 5))), year:Math.min(2100, Math.max(2020, Math.round(+f.get('year') || YEAR)))};
    try { await S.db.doc('config/company').set(d); logAct('Changed settings', '', `Year ${d.year} · deadline day ${d.deadlineDay} · targets TRCF ${d.trfrTarget}, LTIFR ${d.ltifrTarget} · base ${fmt(d.base)}`); toast('Company settings saved.'); } catch (er) { toast('Could not save settings.'); } };
  $('fPr').onsubmit = async e => { e.preventDefault(); const pid = $('selP').value, f = new FormData(e.target);
    const d = {name:f.get('name').trim(), manager:f.get('manager').trim() || '[Name]', openingSafe:+f.get('openingSafe') || 0, lastLTI:f.get('lastLTI') || '', team:{}, order:Math.max(0, Math.round(+f.get('order') || 0)), archived:f.get('archived') === 'on'};
    ['client','epc','loc'].forEach(k => { if (f.has(k)) d[k] = f.get(k).trim(); });
    ['managers','engineers','officers','admin','ptwc'].forEach(k => d.team[k] = Math.max(0, Math.round(+f.get('t_' + k) || 0)));
    try { await S.db.doc('projects/' + pid).set(d, {merge:true}); logAct(d.archived ? 'Edited project details (archived)' : 'Edited project details', pid, d.name); toast(`${PCODE[pid]} saved.`); } catch (er) { toast('Could not save project.'); } };
}
const PUB = {
  'pub-flash':{t:'HSE flash alerts', ic:'ti-alert-triangle', bg:'#A32D2D', cur:['FA-2026-14','10-Dec-2026','Dropped object from scaffold platform','A spanner fell about 6 m from a scaffold working platform into a barricaded area. No one was injured.',['Tether all hand tools when working at height','Keep toe boards and debris netting complete','Barricade and sign drop zones','Report every dropped object as a near miss']], arch:[['FA-2026-13','Hand caught in rotating drill chuck','21-Nov-2026'],['FA-2026-12','Forklift contact with racking','02-Nov-2026'],['FA-2026-11','Heat exhaustion during afternoon shift','14-Sep-2026']]},
  'pub-moments':{t:'HSE moments', ic:'ti-hand-stop', bg:'#185FA5', cur:['HM-2026-48','08-Dec-2026','Hand safety: keep hands out of the line of fire','A five-minute talk for toolbox meetings this week.',['Pause before you place your hand','Use push sticks and tools, not fingers','Wear the right glove for the task','Never remove machine guards']], arch:[['HM-2026-47','Housekeeping saves lives','01-Dec-2026'],['HM-2026-46','Safe use of ladders','24-Nov-2026']]},
  'pub-campaigns':{t:'HSE campaigns', ic:'ti-flag', bg:'#E85D25', cur:['CMP-2026-12','01–31 Dec 2026','December campaign: Safe hands, safe lives','A month-long campaign across all projects with toolbox talks, posters, glove inspections and an award.',['Week 1: launch and posters','Week 2: glove and tool inspection','Week 3: hand-safety toolbox talks','Week 4: awards']], arch:[['CMP-2026-11','Road safety month','Nov 2026'],['CMP-2026-08','Beat the heat','Jun–Sep 2026']]}};
function viewPub() {
  const p = PUB[S.view], c = p.cur;
  $('view').innerHTML = `<div class="ph"><h1>${p.t}</h1>${isCorp() ? `<button class="pri" disabled title="Coming in the next version"><i class="ti ti-upload" aria-hidden="true"></i>Publish new (next version)</button>` : `<span class="note"><i class="ti ti-lock" aria-hidden="true"></i> Published by Corporate HSE · view only</span>`}</div>
  <article class="cur2"><div class="pic" style="background:${p.bg}"><span class="rf">${c[0]}</span><i class="ti ${p.ic}" aria-hidden="true"></i><span style="font-size:13px;opacity:.85">The published poster or PDF shows here</span></div>
  <div class="inf"><span class="chip" style="background:#FAECE7;color:#993C1D">Current · ${c[1]}</span><h2>${c[2]}</h2><p style="margin:0;color:var(--mut)">${c[3]}</p><ul>${c[4].map(x => `<li>${x}</li>`).join('')}</ul></div></article>
  <h2 class="h2">Previous issues</h2><div class="arch">${p.arch.map(a => `<div><b style="font-weight:600">${a[0]}</b><span>${a[1]}</span><span class="note">${a[2]}</span></div>`).join('')}</div><p class="note">Sample publications. Publishing from the portal comes in the next version.</p>`;
}
function viewConfigMissing(why) {
  $('app').classList.add('loggedout');
  $('view').innerHTML = `<div class="center"><img src="logo_icon.png" alt="" style="width:56px;border-radius:10px"><h1 style="margin:10px 0 4px">${esc(CFG.portalName || 'INCO HSE Portal')}</h1>
  <div class="card"><p><b>The portal is not connected to its database yet.</b></p><p class="note">${esc(why)}</p><p class="note">Open <b>config.js</b> and paste the Firebase settings, as shown in the setup guide (step 4).</p></div></div>`;
}
async function render() {
  charts.forEach(c => c.destroy()); charts = [];
  renderTop(); renderNav();
  const r = viewRole();
  if (S.mode === 'loading') return;
  if (S.mode === 'setup') return viewSetup();
  if (!S.me.id) return viewLogin();
  if (S.view === 'activity' && r === 'corp') return viewActivity();
  if (S.view === 'corp' && r === 'corp') return viewCorp();
  if (S.view === 'users' && r === 'corp') return viewUsers();
  if (S.view === 'settings' && r === 'corp') return viewSettings();
  if (S.view.startsWith('pub-')) return viewPub();
  if (S.view.startsWith('hsems-')) return viewHsems(+S.view.slice(6));
  return viewHome();
}

/* ---------- modal ---------- */
let lastFocus = null;
function openModal(title, icon, color, html) { lastFocus = document.activeElement; $('mT').textContent = title; $('mI').className = 'ti ' + icon; $('mH').style.background = color || 'var(--navy)'; $('mB').innerHTML = html; $('ov').hidden = false; $('mX').focus(); }
function closeModal() { $('ov').hidden = true; if (lastFocus) lastFocus.focus(); }
$('mX').onclick = closeModal; $('ov').onclick = e => { if (e.target === $('ov')) closeModal(); };
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('ov').hidden) closeModal(); });
function incPopup(m, k) {
  const d = INC.find(i => i[0] === k), arr = m.inc[k].m, tot = arr.reduce((a, b) => a + b, 0), mx = Math.max(1, ...arr), pk = Math.max(...arr);
  const peak = tot ? M.filter((_, i) => arr[i] === pk).join(', ') : '–', recs = m.inc[k].rec;
  openModal(`${d[1]} · ${YEAR}`, d[4], d[3], `<div class="mt"><div><span>Total ${YEAR}</span><b>${tot}</b></div><div><span>${m.last >= 0 ? M[m.last] : 'Latest month'}</span><b>${m.last >= 0 ? arr[m.last] : 0}</b></div><div><span>Highest month</span><b>${peak}</b></div></div>
  <div class="mbar">${arr.map((v, i) => `<div title="${M[i]}: ${v}">${v || ''}<i style="height:${v ? Math.max(8, v / mx * 120) : 2}px;background:${v ? d[3] : 'var(--line)'}${i > m.last ? ';opacity:.35' : ''}"></i></div>`).join('')}</div><div class="mlab">${M.map(x => `<span>${x}</span>`).join('')}</div>
  <p class="note" style="margin:10px 0 0">${arr.map((v, i) => `${M[i]} ${v}`).join(' · ')}</p>
  ${recs.length ? `<div class="mlist">${recs.map(r => `<div><b style="font-weight:600">${dLabel(r.d)}</b><span class="note">${esc([r.p, r.ref].filter(Boolean).join(' · '))}</span><span>${esc(r.x || '')}${r.dl ? ` · ${r.dl} days lost` : ''}</span>${r.s ? `<span class="tag" style="justify-self:start;background:${r.s === 'Closed' ? '#C0DD97' : '#FAC775'};color:${r.s === 'Closed' ? '#173404' : '#412402'}">Status: ${esc(r.s)}</span>` : '<span class="note">Status: not given</span>'}</div>`).join('')}</div>` : `<p style="margin:16px 0 0;padding:14px;border-radius:10px;background:#EAF3DE;color:#27500A;text-align:center"><i class="ti ti-circle-check" aria-hidden="true"></i> No cases recorded in ${YEAR}</p>`}`);
}

/* ---------- upload / approve ---------- */
let pending = null;
$('view').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  if (a === 'template') downloadTemplate();
  if (a === 'upload') { $('file').value = ''; $('file').click(); }
  if (a === 'origfile') downloadOriginal(b);
  if (a === 'approve') approve();
  if (a === 'return') returnSub();
  if (a === 'export') exportAll(b);
  if (a === 'showsub' || a === 'showapp') { S.showSub = a === 'showsub'; render(); }
  if (a === 'orgup') { $('fileOrg').value = ''; $('fileOrg').click(); }
  if (a === 'photoup') { $('filePhotos').value = ''; $('filePhotos').multiple = true; S.onePhoto = null; $('filePhotos').click(); }
});
$('file').onchange = async () => {
  const f = $('file').files[0]; if (!f) return;
  if (!window.XLSX) return toast('The Excel reader did not load. Check your connection and reload.');
  const pid = S.pid;
  try {
    const res = parseWorkbook(await f.arrayBuffer(), pid); res.file = f.name.slice(0, 120); pending = {pid, res, blob:f, fileName:f.name};
    const total = Object.values(res.counts).reduce((a, b) => a + b, 0);
    openModal(`Upload check · ${PCODE[pid]}`, 'ti-file-spreadsheet', '#0A2540', `<p style="margin:0 0 10px"><b>${esc(res.file)}</b> · ${fmt(total)} rows read for ${YEAR}</p>
      ${res.errors.length ? `<div class="err">${res.errors.map(esc).join('<br>')}</div>` : ''}
      <div class="scroll"><table class="tbl"><thead><tr><th>Tab</th><th class="n">Rows</th></tr></thead><tbody>${KEYS.map(k => `<tr><td>${esc(SCHEMA[k].sheet)}</td><td class="n">${res.counts[k]}</td></tr>`).join('')}</tbody></table></div>
      ${res.warnings.length ? `<div class="warn"><b>${res.warnings.length} warning${res.warnings.length > 1 ? 's' : ''}</b> (the upload can still go ahead):<ul style="margin:6px 0 0;padding-left:18px">${res.warnings.slice(0, 15).map(w => `<li>${esc(w)}</li>`).join('')}</ul>${res.warnings.length > 15 ? `<span class="note">…and ${res.warnings.length - 15} more</span>` : ''}</div>` : '<p class="note">No problems found.</p>'}
      <p class="note">This replaces ${esc(PCODE[pid])}'s ${YEAR} data with this file. ${isCorp() ? 'As Corporate, your upload is approved straight away.' : 'Corporate will review and approve it.'}</p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button data-m="cancel">Cancel</button>${res.errors.length ? '' : `<button class="acc" data-m="go"><i class="ti ti-send" aria-hidden="true"></i>${isCorp() ? 'Save and approve' : 'Submit to Corporate'}</button>`}</div>`);
    $('mB').querySelector('[data-m="cancel"]').onclick = closeModal;
    const go2 = $('mB').querySelector('[data-m="go"]'); if (go2) go2.onclick = () => submitUpload(go2);
  } catch (er) { toast('This file could not be read. Make sure it is the INCO HSE workbook (.xlsx).'); }
};
async function submitUpload(btn) {
  const {pid, res} = pending; btn.disabled = true; btn.textContent = 'Saving…';
  const now = new Date().toISOString(), corp = isCorp();
  const st = {status:corp ? 'approved' : 'submitted', at:now, by:S.me.id, file:res.file, counts:res.counts, warnings:res.warnings.length, lastMonth:res.lastMonth, year:YEAR};
  try {
    try { st.fileBlob = await saveBlob(pending.blob, pending.fileName, 'upload', pid); } catch (e) { if (e.code === 'permission-denied') throw e; console.warn('original file not kept', e); }
    const ss = await writeSheets('sub', pid, res.sheets, corp ? {...st, approvedAt:now, approvedBy:S.me.id} : st);
    S.subStatus[pid] = ss;
    if (corp) S.appStatus[pid] = await writeSheets('app', pid, res.sheets, {...st, approvedAt:now, approvedBy:S.me.id});
    delete S.cache['sub:' + pid]; delete S.cache['app:' + pid];
    logAct(corp ? 'Uploaded and approved file' : 'Uploaded monthly file', pid, `${res.lastMonth >= 0 ? 'Jan–' + M[res.lastMonth] : 'no months'}${corp ? '' : ' · waiting for approval'}`);
    closeModal(); toast(corp ? `${PCODE[pid]} data saved and approved.` : `Submitted. Corporate HSE has been asked to approve ${PCODE[pid]}'s data.`); render();
  } catch (er) {
    btn.disabled = false; btn.textContent = 'Try again';
    $('mB').insertAdjacentHTML('afterbegin', `<div class="err" style="margin-bottom:10px">${er && er.code === 'permission-denied' ? 'You do not have permission to upload for this project. Ask Corporate HSE.' : er && er.code === 'resource-exhausted' ? 'The portal has reached its free daily limit. Try again tomorrow or tell Corporate HSE.' : 'The upload did not save. Check your connection and try again.'}</div>`);
  }
}
async function approve() {
  const pid = S.pid, st = S.subStatus[pid]; if (!st) return;
  await loadSheets('sub', pid); const sh = S.cache['sub:' + pid]; if (!sh) return toast('Could not read the submitted data.');
  const now = new Date().toISOString(), clean = {}; KEYS.forEach(k => clean[k] = sh[k] || []);
  try {
    const {parts, ...meta} = st;
    S.appStatus[pid] = await writeSheets('app', pid, clean, {...meta, status:'approved', approvedAt:now, approvedBy:S.me.id});
    await S.db.doc(`subs/${sk(pid)}`).update({status:'approved', approvedAt:now, approvedBy:S.me.id}); S.subStatus[pid] = {...st, status:'approved', approvedAt:now, approvedBy:S.me.id};
    delete S.cache['app:' + pid]; S.showSub = false; logAct('Approved upload', pid, st.lastMonth >= 0 ? 'Jan–' + M[st.lastMonth] : ''); toast(`${PCODE[pid]} approved. Company figures updated.`); render();
  } catch (er) { toast('Approval did not save. Only Corporate can approve.'); console.error(er); }
}
function returnSub() {
  const pid = S.pid;
  openModal(`Return ${PCODE[pid]} submission`, 'ti-arrow-back-up', '#A32D2D', `<label class="note" style="display:grid;gap:6px">Reason (shown to the project)<input id="retNote" maxlength="160" placeholder="December manhours missing"></label><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button data-m="c">Cancel</button><button class="pri" data-m="r">Return to project</button></div>`);
  $('mB').querySelector('[data-m="c"]').onclick = closeModal;
  $('mB').querySelector('[data-m="r"]').onclick = async () => { const upd = {status:'returned', note:$('retNote').value.trim().slice(0, 160), returnedAt:new Date().toISOString(), returnedBy:S.me.id}, ns = {...S.subStatus[pid], ...upd};
    try { await S.db.doc(`subs/${sk(pid)}`).update(upd); S.subStatus[pid] = ns; S.showSub = false; logAct('Returned upload', pid, ns.note); closeModal(); toast('Returned to the project.'); render(); } catch (er) { toast('Could not return the submission.'); } };
}
/* ---------- Excel files: template, original uploads, cumulative ---------- */
let TPL = null;
async function templateBytes() {
  if (TPL) return TPL;
  const r = await fetch(CFG.templateFile || 'INCO_HSE_Template.xlsx', {cache:'no-cache'}); if (!r.ok) throw new Error('template');
  return (TPL = new Uint8Array(await r.arrayBuffer()));
}
const xmlEsc = v => String(v).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
async function downloadTemplate() {
  try {
    const pid = S.pid || viewPid(), code = PCODE[pid] || '';
    const zip = await JSZip.loadAsync(await templateBytes()), f = 'xl/worksheets/sheet1.xml';
    let x = await zip.file(f).async('string');
    x = x.replace(/<c r="C5"([^>]*?)(\/>|>[\s\S]*?<\/c>)/, (m, at) => `<c r="C5"${at.replace(/\s*t="[^"]*"/, '')} t="inlineStr"><is><t>${xmlEsc(code)}</t></is></c>`)
         .replace(/(<c r="C6"[^>]*><v>)\d+(<\/v>)/, `$1${YEAR}$2`);
    zip.file(f, x);
    const blob = await zip.generateAsync({type:'blob', mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    await saveFile(`${code.replace(/\s+/g, '') || 'Project'}_HSE_${YEAR}.xlsx`, blob);
    toast(`Template for ${code} ${YEAR} downloaded. Fill it month by month and upload the same file.`);
  } catch (e) { if (!(e && e.code === 'declined')) toast('The template could not be downloaded here.'); }
}
/* Fill the template with rows. list = [{code, sh}]. Cumulative: one row per project, plus TOTAL rows for monthly tabs. */
async function buildBook(list, cumulative) {
  if (!window.ExcelJS) throw new Error('ExcelJS did not load');
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await templateBytes());
  const TOTAL = 'TOTAL – all projects';
  for (const key of KEYS) {
    const sc = SCHEMA[key], ws = wb.getWorksheet(sc.sheet); if (!ws) continue;
    const hdr = ws.getRow(3).values.map(norm), colOf = h => hdr.indexOf(norm(h));
    let rows = []; list.forEach(({code, sh}) => (sh?.[key] || []).forEach(x => rows.push({...x, _p:code})));
    if (cumulative && MONTHLY.includes(key)) {
      const by = {}; rows.forEach(x => { const k = (x.m || '').slice(0, 7); const t = by[k] || (by[k] = {m:k + '-01', _p:TOTAL});
        sc.cols.forEach(([f, , ty]) => { if (f === 'm') return; const v = x[f]; if (typeof v === 'number') t[f] = (t[f] || 0) + v; else if (v === 'No' || (v && !t[f])) t[f] = v; }); });
      rows = rows.concat(Object.values(by));
    }
    const dk = sc.date; rows.sort((a, b) => ((a[dk] || '') < (b[dk] || '') ? -1 : (a[dk] || '') > (b[dk] || '') ? 1 : 0) || (a._p === TOTAL) - (b._p === TOTAL) || a._p.localeCompare(b._p, 'en', {numeric:true}));
    const proto = ws.getRow(4), ncol = hdr.length - 1;
    rows.forEach((x, i) => {
      const r = 4 + i, row = ws.getRow(r);
      if (r > 1003) for (let c = 1; c <= ncol; c++) { const p = proto.getCell(c); row.getCell(c).style = JSON.parse(JSON.stringify(p.style || {})); if (p.formula) row.getCell(c).value = {formula:p.formula.replace(/([A-Z]+)4(?![0-9])/g, `$1${r}`)}; }
      row.getCell(1).value = x._p;
      sc.cols.forEach(([f, h, ty]) => { const c = colOf(h); if (c < 1 || x[f] == null || x[f] === '') return;
        row.getCell(c).value = ty === 'date' ? (() => { const [y, m, d] = x[f].split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); })() : x[f]; });
      if (x._p === TOTAL) for (let c = 1; c <= ncol; c++) row.getCell(c).font = {bold:true, size:10};
    });
  }
  const ins = wb.getWorksheet('Instructions');
  ins.getCell('C5').value = cumulative ? 'ALL PROJECTS – cumulative (approved data)' : list[0].code; ins.getCell('C6').value = YEAR;
  if (cumulative) {
    ins.getCell('B2').value = `Cumulative file created by the HSE Portal on ${dLabel(isoDay(new Date()))} · approved data of ${list.length} projects · same layout as the project workbook`;
    wb.worksheets.forEach(w => w.unprotect && w.unprotect());
    summarySheet(wb, list);
  }
  wb.calcProperties.fullCalcOnLoad = true;
  return new Blob([await wb.xlsx.writeBuffer()], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
function summarySheet(wb, list) {
  const ws = wb.addWorksheet('Cumulative Summary', {properties:{tabColor:{argb:'FFE85D25'}}, views:[{state:'frozen', xSplit:1, ySplit:4, showGridLines:false}]});
  ws.orderNo = -1;
  const C = company(), I = (m, k) => m.inc[k].m.reduce((a, b) => a + b, 0), R = (m, k) => m.rows[k] || [];
  const W = (m, k) => m.waste.reduce((s, x) => s + (x ? x[k] || 0 : 0), 0);
  const cols = [
    ['1 · HSE snapshot', [['INCO direct employees', m => m.dir], ['INCO indirect employees', m => m.ind], ['Subcontractor direct', m => m.sdir], ['Subcontractor indirect', m => m.sind], ['Worked days', m => m.wd], ['HSE staff on site', m => m.hse], ['Man-hours worked', m => m.totalMH], ['Safe man-hours', m => Math.round(m.safe)]]],
    ['2 · Lagging', [['Fatalities', m => I(m, 'fat')], ['LTI', m => I(m, 'lti')], ['LWD', m => m.lwd], ['RWC', m => I(m, 'rwc')], ['MTC', m => I(m, 'mtc')], ['FAC', m => I(m, 'fac')], ['Occupational illness', m => I(m, 'occ')], ['Heat illness', m => I(m, 'heat')], ['Serious dangerous occ.', m => I(m, 'sdo')], ['Vehicle / traffic', m => I(m, 'veh')], ['Security breach', m => I(m, 'sec')], ['Fire', m => I(m, 'fire')], ['Equipment / property', m => I(m, 'eqp')], ['Environmental', m => I(m, 'env')], ['Legal H&S non-compliant months', m => m.kpi.filter(x => x?.lhs === 'No').length], ['Legal env. non-compliant months', m => m.kpi.filter(x => x?.len === 'No').length], ['TRCF', m => +m.rates.trcf.toFixed(2)], ['LTIFR', m => +m.rates.ltifr.toFixed(2)], ['LTISR', m => +m.rates.ltisr.toFixed(2)], ['Occ. illness rate', m => +m.rates.occ.toFixed(2)], ['Heat illness rate', m => +m.rates.heat.toFixed(2)]]],
    ['3 · Leading', leadingSeries(compute(null, null)).map((x, i) => [x[0], m => leadingSeries(m)[i][3].reduce((a, b) => a + b, 0)])],
    ['4 · Waste (kg)', [...WASTE.map(w => [w[1], m => Math.round(W(m, w[0]))]), ['Recycled / diverted', m => Math.round(W(m, 'rc'))]]],
    ['5 · Documents & ERT', [['RAs submitted', m => R(m, 'RiskAssessments').length], ['RAs approved', m => R(m, 'RiskAssessments').filter(x => x.s === 'Approved').length], ['Documents submitted', m => R(m, 'Documents').length], ['Documents approved', m => R(m, 'Documents').filter(x => x.s === 'Approved').length], ['ERT members', m => R(m, 'ERT').length], ['Drills conducted', m => R(m, 'MockDrills').filter(x => x.s === 'Conducted').length]]]];
  const flat = cols.flatMap(g => g[1]);
  ws.getCell('A1').value = `INCO GROUP – CUMULATIVE HSE DATA ${YEAR}`; ws.getCell('A1').font = {bold:true, size:14, color:{argb:'FF0A2540'}};
  ws.getCell('A2').value = `Approved data only · rates per ${fmt(C.base)} man-hours · created ${dLabel(isoDay(new Date()))}`; ws.getCell('A2').font = {size:9, color:{argb:'FF595959'}};
  let c = 2; cols.forEach(([g, items]) => { ws.mergeCells(3, c, 3, c + items.length - 1); const h = ws.getCell(3, c); h.value = g; h.font = {bold:true, color:{argb:'FFFFFFFF'}}; h.fill = {type:'pattern', pattern:'solid', fgColor:{argb:'FFE85D25'}}; h.alignment = {horizontal:'center'}; c += items.length; });
  const hr = ws.getRow(4); hr.values = ['Project', ...flat.map(x => x[0])]; hr.height = 44;
  hr.eachCell(x => { x.font = {bold:true, color:{argb:'FFFFFFFF'}, size:10}; x.fill = {type:'pattern', pattern:'solid', fgColor:{argb:'FF0A2540'}}; x.alignment = {wrapText:true, vertical:'middle', horizontal:'center'}; });
  const models = list.map(({pid, code, sh}) => [code, compute(sh, pid)]);
  const all = compute(mergeSheets(list.map(x => ({pid:x.pid, sh:x.sh}))), null); const cm = companyModel(); all.safe = cm.safe;
  [...models, ['TOTAL – all projects', all]].forEach(([code, m], i) => { const row = ws.getRow(5 + i); row.values = [code, ...flat.map(x => x[1](m))];
    if (code.startsWith('TOTAL')) row.eachCell(x => { x.font = {bold:true}; x.fill = {type:'pattern', pattern:'solid', fgColor:{argb:'FFFFF4EE'}}; }); });
  ws.getColumn(1).width = 26; for (let k = 2; k <= flat.length + 1; k++) { ws.getColumn(k).width = 13; ws.getColumn(k).numFmt = '#,##0.##'; }
}
async function downloadOriginal(btn) {
  const pid = S.pid, st = S.subStatus[pid] || S.appStatus[pid], bid = S.subStatus[pid]?.fileBlob || S.appStatus[pid]?.fileBlob;
  try {
    btn.disabled = true;
    if (bid) { const f = await loadBlob(bid); await saveFile(f.name, f.blob); }
    else { btn.disabled = true; await loadSheets('sub', pid); const sh = S.cache['sub:' + pid] || S.cache['app:' + pid];
      await saveFile(st?.file || `${PCODE[pid].replace(/\s+/g, '')}_HSE_${YEAR}.xlsx`, await buildBook([{pid, code:PCODE[pid], sh}], false)); }
    logAct('Downloaded uploaded file', pid, st?.file || '');
  } catch (e) { if (!(e && e.code === 'declined')) toast('The file could not be prepared.'); }
  finally { btn.disabled = false; }
}
/* ---------- staff photos ---------- */
async function toThumb(blob) {
  const bmp = await createImageBitmap(blob), s = 120, c = document.createElement('canvas'); c.width = c.height = s;
  const k = Math.max(s / bmp.width, s / bmp.height), w = bmp.width * k, h = bmp.height * k;
  c.getContext('2d').drawImage(bmp, (s - w) / 2, Math.min(0, (s - h) * 0.35), w, h);
  return c.toDataURL('image/jpeg', 0.82);
}
$('filePhotos').onchange = async () => {
  const files = [...$('filePhotos').files]; if (!files.length) return;
  const one = S.onePhoto; S.onePhoto = null;
  let items = [];
  try {
    for (const f of files) {
      if (/\.zip$/i.test(f.name)) {
        if (!window.JSZip) { toast('The zip reader did not load. Unzip the photos and select the image files instead.'); return; }
        const z = await JSZip.loadAsync(f);
        for (const e of Object.values(z.files)) if (!e.dir && /\.(jpe?g|png|webp)$/i.test(e.name) && !/__MACOSX/.test(e.name)) items.push({name:e.name.split('/').pop(), blob:await e.async('blob')});
      } else if (/^image\//.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name)) items.push({name:f.name, blob:f});
    }
  } catch (e) { toast('These files could not be read.'); return; }
  if (!items.length) return toast('No photos found. Choose .jpg or .png files, or the photo zip.');
  const people = S.org?.people || [], byKey = {}; people.forEach(p => { if (p.nm && !/^tba$/i.test(p.nm)) byKey[pkey(p.nm)] = p.nm; });
  const matched = [], unmatched = [];
  for (const it of items) { const key = one ? pkey(one) : pkey(it.name.replace(/\.[^.]+$/, '')); if (byKey[key] || one) matched.push({...it, key, nm:one || byKey[key]}); else unmatched.push(it.name); if (one) break; }
  openModal(one ? `Photo for ${one}` : 'Photo upload check', 'ti-photo', '#0A2540', `<p style="margin:0 0 8px"><b>${matched.length}</b> photo${matched.length === 1 ? '' : 's'} matched to people in the org chart${unmatched.length ? `, <b>${unmatched.length}</b> not matched` : ''}.</p>
    ${unmatched.length ? `<div class="warn">Not matched (the file name must be the person's name as in the org chart): ${unmatched.slice(0, 20).map(esc).join(', ')}${unmatched.length > 20 ? '…' : ''}</div>` : ''}
    <p class="note">Photos are made small (120 × 120) and shown to everyone who can open the portal.</p><p class="note" id="phProg"></p>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button data-m="c">Cancel</button>${matched.length ? `<button class="acc" data-m="p"><i class="ti ti-check" aria-hidden="true"></i>Save ${matched.length} photo${matched.length === 1 ? '' : 's'}</button>` : ''}</div>`);
  $('mB').querySelector('[data-m="c"]').onclick = closeModal;
  const go = $('mB').querySelector('[data-m="p"]'); if (!go) return;
  go.onclick = async () => {
    go.disabled = true; let ok = 0, bad = 0;
    for (const m of matched) {
      try { const url = await toThumb(m.blob); await S.db.doc('orgphotos/' + m.key).set({img:url, at:new Date().toISOString()}); S.photos[m.key] = url; ok++; }
      catch (e) { bad++; if (e && e.code === 'permission-denied') break; }
      $('phProg').textContent = `Saved ${ok} of ${matched.length}…`;
    }
    closeModal(); toast(bad ? `${ok} photos saved, ${bad} failed. Only Corporate can save photos.` : `${ok} photo${ok === 1 ? '' : 's'} saved.`);
    const wasOpen = $('org')?.classList.contains('open'); await render(); if (wasOpen) $('org')?.querySelector('.orgtg').click();
  };
};

/* ---------- export all projects ---------- */
function exportAll(btn) {
  const inc = PROJECTS.filter(p => S.appStatus[p[0]]), pend = PROJECTS.filter(p => S.subStatus[p[0]]?.status === 'submitted'), none = PROJECTS.filter(p => !S.appStatus[p[0]]);
  openModal('Cumulate & add data', 'ti-database-plus', '#E85D25', `<p style="margin:0 0 10px">The file will combine the <b>approved</b> ${YEAR} data of <b>${inc.length}</b> project${inc.length === 1 ? '' : 's'}.</p>
    <div class="scroll"><table class="tbl"><thead><tr><th>Project</th><th>Included data</th></tr></thead><tbody>${PROJECTS.map(p => { const a = S.appStatus[p[0]]; return `<tr><td>${esc(p[1])}</td><td>${a ? `Approved ${dLabel((a.approvedAt || '').slice(0, 10))} · Jan–${M[a.lastMonth] ?? '?'}` : '<span class="note">No approved data · not included</span>'}${S.subStatus[p[0]]?.status === 'submitted' ? ' <span class="tag" style="background:#FAC775;color:#412402">newer upload waiting for approval</span>' : ''}</td></tr>`; }).join('')}</tbody></table></div>
    ${pend.length ? `<div class="warn">${pend.length} upload${pend.length > 1 ? 's are' : ' is'} waiting for approval. Approve first if you want ${pend.length > 1 ? 'them' : 'it'} included.</div>` : ''}
    <p class="note">Same layout as the project workbook: every tab with each project's rows (column A = Project) and TOTAL rows for the monthly tabs, plus a Cumulative Summary tab with one line per project and the company total.</p>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button data-m="c">Cancel</button><button class="acc" data-m="go"><i class="ti ti-download" aria-hidden="true"></i>Create and download</button></div>`);
  $('mB').querySelector('[data-m="c"]').onclick = closeModal;
  $('mB').querySelector('[data-m="go"]').onclick = e => buildCumulative(e.currentTarget, inc.length);
}
async function saveFile(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
async function buildCumulative(btn, nInc) {
  btn.disabled = true; const old = btn.innerHTML; btn.textContent = 'Preparing…';
  try {
    S.wantFullApp = 'all'; await Promise.all(PROJECTS.map(p => loadSheets('app', p[0])));
    const list = PROJECTS.filter(p => S.cache['app:' + p[0]]).map(p => ({pid:p[0], code:p[1], sh:S.cache['app:' + p[0]]}));
    const blob = await buildBook(list, true);
    const name = `INCO_HSE_Cumulative_${YEAR}_${isoDay(new Date())}.xlsx`;
    await saveFile(name, blob);
    S.lastExport = {at:new Date().toISOString(), by:S.me.id, n:nInc}; S.db.doc('config/lastExport').set(S.lastExport).catch(() => {}); logAct('Cumulated data (Excel)', '', `${nInc} approved projects · ${name}`);
    closeModal(); toast('Cumulative file created and downloaded.'); if (S.view === 'corp') render();
  } catch (e) { if (!(e && e.code === 'declined')) toast('The cumulative file did not complete. Try again.'); console.error(e); }
  finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = old; } }
}

/* ---------- sample data (design demo only – no real figures) ---------- */
function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
function sampleSheets(seed, k, upto, opt = {}) {
  const R = rng(seed), ri = (a, b) => a + Math.floor(R() * (b - a + 1)), sh = {}; KEYS.forEach(x => sh[x] = []);
  const day = (i, d) => `${YEAR}-${String(i + 1).padStart(2,'0')}-${String(Math.min(d, 28)).padStart(2,'0')}`;
  const mon = i => day(i, 1);
  for (let i = 0; i <= upto; i++) {
    const dir = Math.round(k * ri(110, 130)), ind = Math.round(k * ri(25, 35)), sdir = Math.round(k * ri(150, 190)), sind = Math.round(k * ri(25, 40)), sub = sdir + sind, wd = ri(25, 27), hse = Math.max(2, Math.round((dir + ind + sub) / ri(45, 55)));
    const tot = dir + ind + sub;
    sh.Manpower.push({m:mon(i), dir, ind, sdir, sind, wd, hse, nh:tot * wd * 8, ot:Math.round(tot * wd * 2 * 0.45)});
    sh.Monthly.push({m:mon(i), nm:ri(2, 7), esc:ri(0, 3), cmp:i % 3 === 0 ? 2 : 1, tbt:ri(20, 26), lhs:opt.nonComp === i ? 'No' : 'Yes', len:'Yes'});
    const w = v => Math.round(v * k * (0.85 + R() * 0.3));
    const wr = {m:mon(i), gw:w(1800), fw:w(950), mw:w(620), ww:w(430), pw:w(260), plw:w(210), hs:w(55), hl:w(35)}; wr.rc = Math.round((wr.mw + wr.ww + wr.pw + wr.plw) * (0.55 + R() * 0.2)); sh.Waste.push(wr);
    for (let n = ri(14, 26) * Math.ceil(k / 1.5); n--;) sh.Observations.push({d:day(i, ri(1, 28)), t:'Positive', c:'PPE', s:'Closed'});
    for (let n = 4; n--;) sh.Trainings.push({d:day(i, ri(1, 28)), t:'HSE Induction', ti:'Site HSE induction', n:Math.round(k * ri(6, 14)), h:2});
    for (let n = 3; n--;) sh.Trainings.push({d:day(i, ri(1, 28)), t:'Internal', ti:['Work at height','Fire safety','Heat stress','Manual handling'][ri(0, 3)], n:ri(12, 25), h:1.5});
    if (i % 2 === 0) sh.Trainings.push({d:day(i, ri(1, 28)), t:'External', ti:'Rigging and lifting', pr:'Approved provider', n:ri(4, 8), h:8});
    for (let n = 2; n--;) sh.Inspections.push({d:day(i, ri(1, 28)), t:'Senior Management'});
    for (let n = 4; n--;) sh.Inspections.push({d:day(i, ri(1, 28)), t:'Camp'});
    for (let n = 3; n--;) sh.Inspections.push({d:day(i, ri(1, 28)), t:'Focused'});
    sh.Meetings.push({d:day(i, 10), t:'Welfare Committee', n:ri(10, 16)}, {d:day(i, 20), t:'HSE Performance with Site Management', n:ri(8, 12)});
    for (let n = 4; n--;) sh.Meetings.push({d:day(i, 3 + n * 7), t:'Internal HSE Meeting', n:ri(5, 9)});
    sh.Audits.push({d:day(i, 15), t:'Internal', nf:ri(2, 6), s:i < upto - 1 ? 'Closed' : 'Open'});
    if (i % 2 === 1) sh.Audits.push({d:day(i, 22), t:'Cross Area', nf:ri(1, 4), s:i < upto - 1 ? 'Closed' : 'Open'});
    if (i % 3 === 2) sh.Audits.push({d:day(i, 25), t:'External', by:'Client', nf:ri(3, 8), s:i < upto - 2 ? 'Closed' : 'Open'});
    for (let n = ri(3, 6); n--;) sh.Appreciation.push({d:day(i, ri(1, 28)), t:'Appreciation Issued', rc:'Site worker', rs:'Safe behaviour'});
    if (i % 4 === 3) sh.Appreciation.push({d:day(i, 18), t:'Recognition from Client', rc:'Project team', rs:'HSE performance'});
    for (let n = ri(3, 5); n--;) sh.RiskAssessments.push({d:day(i, ri(1, 28)), ref:'RA', ti:'Activity RA', s:i < upto || n ? 'Approved' : 'Submitted'});
    for (let n = 2; n--;) sh.Documents.push({d:day(i, ri(1, 28)), ref:'DOC', ti:'HSE document', s:i < upto || n ? 'Approved' : 'Submitted'});
    const drill = ['Fire evacuation','First aid','Spill response','Confined space rescue'][i % 4];
    sh.MockDrills.push({d:day(i, 24), t:drill, a:'Main yard', s:opt.missed === i ? 'Missed' : 'Conducted', ad:opt.missed === i ? null : day(i, 24), n:ri(30, 80), rt:+(3 + R() * 3).toFixed(1)});
    if (R() < 0.5 * k) sh.Incidents.push({d:day(i, ri(1, 28)), t:'First Aid Case (FAC)', x:'Minor cut on hand, first aid given', s:i < upto ? 'Closed' : 'Open'});
    if (i === 6 || i === 7) sh.Incidents.push({d:day(i, 12), t:'Heat Illness', x:'Worker felt dizzy in afternoon heat, rested and recovered', s:'Closed'});
    if (i === 4) sh.Incidents.push({d:day(i, 9), t:'Equipment / Property Damage', x:'Forklift touched racking, minor damage', s:'Closed'});
    if (i === 8 && k > 1.5) sh.Incidents.push({d:day(i, 6), t:'Vehicle / Traffic Incident', x:'Pickup reversed into barrier', s:'Open'});
  }
  if (opt.lti != null) sh.Incidents.push({d:day(opt.lti, 14), t:'Lost Time Injury (LTI)', ref:'INC-LTI-01', x:'Hand injury during lifting, worker off work', dl:6, s:'Closed'});
  if (opt.mtc != null) sh.Incidents.push({d:day(opt.mtc, 20), t:'Medical Treatment Case (MTC)', ref:'INC-MTC-01', x:'Eye irritation, treated at clinic', s:opt.mtc >= upto - 1 ? 'Open' : 'Closed'});
  if (upto >= 10) sh.MockDrills.push({d:`${YEAR}-12-28`, t:'Fire evacuation', a:'Workshop', s:'Planned'});
  const roles = ['ERT Leader','Fire Warden','Fire Warden','First Aider','First Aider','First Aider','Rescue Team','Spill Response'];
  for (let n = Math.round(16 * Math.sqrt(k)); n--;) sh.ERT.push({nm:'ERT member ' + (n + 1), ro:roles[n % roles.length], sh:n % 3 ? 'Day' : 'Night', ex:n % 7 === 0 ? `${YEAR + 1}-01-10` : `${YEAR + 1}-08-30`});
  return sh;
}
/* Demo tools (Settings): load the made-up sample data into the database, delete a year's data, full backup. */
async function demoTool(what, btn) {
  if (what === 'backup') return backupAll(btn);
  const load = what === 'load';
  openModal(load ? 'Load sample data' : 'Delete project data', load ? 'ti-database-import' : 'ti-trash', load ? '#0A2540' : '#A32D2D',
    `<p style="margin:0">${load ? `This writes <b>made-up sample figures</b> for ${YEAR} into Dubai Workshop, INI445, INI434, INQ428, INI436, Duqm and Sohar (where these projects exist), replacing their ${YEAR} data. Use it for the demo only.` : `This deletes <b>all uploaded and approved data for ${YEAR}</b> for every project. Settings, users, documents and the activity log stay. This cannot be undone.`}</p>
    <p class="note" id="dProg"></p><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button data-m="c">Cancel</button><button class="pri" data-m="g">${load ? 'Load sample data' : 'Delete data'}</button></div>`);
  $('mB').querySelector('[data-m="c"]').onclick = closeModal;
  $('mB').querySelector('[data-m="g"]').onclick = async e => { e.currentTarget.disabled = true;
    try { if (load) await loadSampleLive(t => $('dProg').textContent = t); else await clearYear(t => $('dProg').textContent = t);
      logAct(load ? 'Loaded sample data' : 'Deleted project data', '', String(YEAR)); S.cache = {}; closeModal(); toast(load ? 'Sample data loaded.' : `${YEAR} project data deleted.`); render(); }
    catch (er) { console.error(er); $('dProg').textContent = 'Stopped: ' + (er.code === 'permission-denied' ? 'not allowed.' : 'connection problem. Try again.'); } };
}
async function loadSampleLive(prog) {
  const plan = [['Dubai_Workshop', 11, 1, 10, {mtc:2, nonComp:5}], ['INI445', 23, 2.4, 10, {lti:1, mtc:7, missed:3}], ['INI434', 37, 3, 10, {mtc:5}], ['INQ428', 41, 1.8, 10, {}], ['INI436', 53, 1.4, 9, {}], ['Duqm_Workshop', 61, 0.6, 10, {}], ['Sohar_Workshop', 71, 0.5, 8, {}]].filter(x => S.projects[x[0]]);
  const now = new Date().toISOString();
  for (const [pid, seed, k, upto, opt] of plan) {
    prog(`Writing ${PCODE[pid]}…`);
    const file = `${PCODE[pid].replace(/\s+/g, '')}_HSE_${YEAR}.xlsx`, base = {by:'sample data', file, year:YEAR, sample:true};
    if (pid === 'INI434') { // approved to Oct, Nov submitted and waiting for approval
      await writeSheets('app', pid, sampleSheets(seed, k, 9, opt), {...base, status:'approved', at:now, approvedAt:now, approvedBy:S.me.id, lastMonth:9});
      await writeSheets('sub', pid, sampleSheets(seed, k, 10, opt), {...base, status:'submitted', at:now, lastMonth:10});
      continue;
    }
    const sh = sampleSheets(seed, k, upto, opt), st = {...base, status:'approved', at:now, approvedAt:now, approvedBy:S.me.id, lastMonth:upto};
    await writeSheets('app', pid, sh, st); await writeSheets('sub', pid, sh, st);
  }
  const P = {Dubai_Workshop:{manager:'Sample Manager A', team:{managers:1, engineers:2, officers:4, admin:1, ptwc:3}}, INI445:{manager:'Sample Manager B', team:{managers:1, engineers:3, officers:9, admin:1, ptwc:4}},
    INI434:{name:'Sample Project INI434', manager:'Sample Manager C', team:{managers:1, engineers:3, officers:14, admin:2, ptwc:5}}, INQ428:{name:'Sample Project INQ428', manager:'Sample Manager D', team:{managers:1, engineers:2, officers:6, admin:1, ptwc:2}}};
  for (const [pid, d] of Object.entries(P)) if (S.projects[pid]) await S.db.doc('projects/' + pid).set(d, {merge:true});
}
async function clearYear(prog) {
  for (const root of ['subs', 'approved']) {
    const snap = await S.db.collection(root).get();
    for (const d of snap.docs.filter(d => d.id.endsWith('_' + YEAR))) {
      prog(`Deleting ${root}/${d.id}…`);
      const sh = await d.ref.collection('sheets').get();
      for (const x of sh.docs) await x.ref.delete();
      await d.ref.delete();
    }
  }
}
async function backupAll(btn) {
  btn.disabled = true; const out = {portal:CFG.portalName || 'INCO HSE Portal', exportedAt:new Date().toISOString(), exportedBy:S.me.id, collections:{}};
  const ser = v => v && typeof v.toDate === 'function' ? v.toDate().toISOString() : Array.isArray(v) ? v.map(ser) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ser(x)])) : v;
  try {
    for (const c of ['config', 'projects', 'users', 'hsems', 'org', 'activity', 'blobs']) { const s = await S.db.collection(c).get(); out.collections[c] = Object.fromEntries(s.docs.map(d => [d.id, ser(d.data())])); }
    for (const c of ['subs', 'approved']) { const s = await S.db.collection(c).get(); out.collections[c] = {};
      for (const d of s.docs) { const sh = await d.ref.collection('sheets').get(); out.collections[c][d.id] = {...ser(d.data()), sheets:Object.fromEntries(sh.docs.map(x => [x.id, x.data().rows]))}; } }
    await saveFile(`INCO_HSE_Portal_backup_${isoDay(new Date())}.json`, new Blob([JSON.stringify(out)], {type:'application/json'}));
    logAct('Downloaded full backup', '', ''); toast('Backup downloaded.');
  } catch (er) { console.error(er); toast('The backup did not complete.'); }
  finally { btn.disabled = false; }
}

/* ---------- INCO HSEMS document library (Corporate uploads, everyone views) ----------
 * hsems/{id} = {f folder 0-4, no, ti, rev, dt, by, link, file:{bid, name, size, type}} */
const HSEMS = ['INCO Policies', 'INCO HSE System Manual', 'INCO HSE Procedures', 'INCO SOPs', 'Safe Work Instructions'];
const fsize = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
function viewHsems(fi) {
  const corp = isCorp(), docs = S.docs || [];
  const mine = docs.filter(x => x.f === fi), cur = {}, old = [];
  mine.forEach(x => { const c = cur[x.no]; if (!c || +x.rev > +c.rev) { if (c) old.push(c); cur[x.no] = x; } else old.push(x); });
  const list = Object.values(cur).sort((a, b) => a.no.localeCompare(b.no, 'en', {numeric:true}));
  const row = (x, sup) => `<tr${sup ? ' class="sup"' : ''}><td><b style="font-weight:600">${esc(x.no)}</b></td><td>${esc(x.ti)}</td><td>Rev ${esc(x.rev)}${sup ? ' <span class="tag" style="background:#E1E6ED;color:#13202E">superseded</span>' : ''}</td><td>${dLabel(x.dt)}</td><td class="note">${x.file ? esc(fsize(x.file.size)) : x.link ? 'link' : '–'}</td>
    <td style="white-space:nowrap"><button data-dl="${esc(x.id)}"><i class="ti ti-download" aria-hidden="true"></i>${x.link ? 'Open' : 'Download'}</button>${corp ? ` <button data-del="${esc(x.id)}" aria-label="Remove ${esc(x.ti)}"><i class="ti ti-trash" aria-hidden="true"></i></button>` : ''}</td></tr>`;
  $('view').innerHTML = `<div class="ph"><h1>INCO HSEMS</h1>${corp ? '<span class="note">HSE management system documents · only Corporate can upload or remove</span>' : '<span class="note"><i class="ti ti-lock" aria-hidden="true"></i> Issued by Corporate HSE · view and download</span>'}</div>
  <div class="folders">${HSEMS.map((f, i) => { const n = new Set(docs.filter(x => x.f === i).map(x => x.no)).size; return `<button class="fold ${i === fi ? 'on' : ''}" data-f="${i}"><i class="ti ti-folder${i === fi ? '-open' : ''}" aria-hidden="true"></i><span><b>${i + 1}. ${esc(f)}</b><span class="note">${n} document${n === 1 ? '' : 's'}</span></span></button>`; }).join('')}</div>
  ${corp ? `<div class="card" style="margin-top:14px"><p class="h3"><i class="ti ti-upload" aria-hidden="true"></i>Upload to ${esc(HSEMS[fi])}</p>
  <form class="form" id="fDoc"><label>Document number<input name="no" required maxlength="40" placeholder="INCO-HSE-PR-05"></label><label>Title<input name="ti" required maxlength="120"></label>
  <label>Revision<input name="rev" required maxlength="6" value="1"></label><label>Issue date<input name="dt" type="date" required value="${isoDay(new Date())}"></label>
  <label>File (PDF, Word or Excel, up to 10 MB)<input name="file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx"></label><label>Or a link (e.g. SharePoint)<input name="link" type="url" placeholder="https://"></label>
  <div style="display:flex;align-items:end"><button class="pri" type="submit"><i class="ti ti-upload" aria-hidden="true"></i>Upload</button></div></form>
  <p class="note" id="docProg" style="margin:8px 0 0">Same document number with a higher revision replaces the current issue; older revisions stay below as superseded.</p></div>` : ''}
  <div class="card scroll" style="margin-top:14px"><p class="h3"><i class="ti ti-folder-open" aria-hidden="true"></i>${fi + 1}. ${esc(HSEMS[fi])} <span class="note" style="font-weight:400">current issues</span></p>
  ${list.length ? `<table class="tbl"><thead><tr><th>Doc no.</th><th>Title</th><th>Revision</th><th>Issued</th><th>Size</th><th></th></tr></thead><tbody>${list.map(x => row(x)).join('')}</tbody></table>` : '<div class="empty">No documents in this folder yet.</div>'}
  ${old.length ? `<details style="margin-top:10px"><summary class="note" style="cursor:pointer">Previous revisions (${old.length})</summary><table class="tbl"><tbody>${old.map(x => row(x, true)).join('')}</tbody></table></details>` : ''}</div>`;
  const V = $('view');
  V.querySelectorAll('[data-f]').forEach(b => b.onclick = () => go('hsems-' + b.dataset.f));
  V.querySelectorAll('[data-dl]').forEach(b => b.onclick = async () => { const x = docs.find(d => d.id === b.dataset.dl);
    if (x.link) { const a = document.createElement('a'); a.href = x.link; a.target = '_blank'; a.rel = 'noopener'; a.click(); return; }
    if (!x.file) return toast('This entry has no file.');
    b.disabled = true;
    try { const f = await loadBlob(x.file.bid); await saveFile(f.name, f.blob); logAct('Downloaded HSEMS document', '', `${x.no} Rev ${x.rev}`); }
    catch (e) { console.error(e); toast('The download did not start.'); } finally { b.disabled = false; } });
  V.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const x = docs.find(d => d.id === b.dataset.del);
    openModal('Remove document', 'ti-trash', '#A32D2D', `<p style="margin:0">Remove <b>${esc(x.no)} Rev ${esc(x.rev)} – ${esc(x.ti)}</b> from INCO HSEMS? Project users will no longer see it.</p><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button data-m="c">Cancel</button><button class="pri" data-m="r">Remove</button></div>`);
    $('mB').querySelector('[data-m="c"]').onclick = closeModal;
    $('mB').querySelector('[data-m="r"]').onclick = async e => { e.currentTarget.disabled = true;
      try { await S.db.doc('hsems/' + x.id).delete(); if (x.file) await deleteBlob(x.file.bid).catch(() => {}); logAct('Removed HSEMS document', '', `${x.no} Rev ${x.rev}`); closeModal(); }
      catch (er) { toast('Could not remove the document.'); } }; });
  const f = $('fDoc'); if (f) f.onsubmit = async e => { e.preventDefault(); const d = new FormData(f), file = f.file.files[0], link = d.get('link').trim(), btn = f.querySelector('.pri');
    if (!file && !link) return toast('Choose a file or paste a link.');
    if (file && file.size > 10 * 1048576) return toast('That file is over 10 MB. Use a SharePoint link instead.');
    if (link && !/^https:\/\//i.test(link)) return toast('The link must start with https://');
    const no = d.get('no').trim().toUpperCase(), rev = d.get('rev').trim();
    if (docs.some(x => x.no === no && x.rev === rev)) return toast(`${no} Rev ${rev} is already in the library.`);
    btn.disabled = true; $('docProg').textContent = 'Uploading…';
    try {
      const fileRef = file ? {bid:await saveBlob(file, file.name, 'hsems', ''), name:file.name.slice(0, 160), size:file.size, type:file.type || ''} : null;
      await S.db.collection('hsems').add({f:fi, no, ti:d.get('ti').trim(), rev, dt:d.get('dt'), by:S.me.id, file:fileRef, link:file ? '' : link, at:firebase.firestore.FieldValue.serverTimestamp()});
      logAct('Uploaded HSEMS document', '', `${HSEMS[fi]} · ${no} Rev ${rev}`); toast(`${no} Rev ${rev} added to ${HSEMS[fi]}.`);
    } catch (er) { console.error(er); btn.disabled = false; $('docProg').textContent = 'The upload did not save. Try again.'; } };
}

/* ---------- activity log: every change is written with the server's time; nobody can edit or delete entries ---------- */
const logAct = (act, pid, det) => {
  if (!S.db || !S.me.uid) return;
  S.db.collection('activity').add({at:firebase.firestore.FieldValue.serverTimestamp(), uid:S.me.uid, who:S.me.id, act, pid:pid || '', det:String(det || '').slice(0, 300)}).catch(e => console.warn('activity log', e.code || e));
};

/* ---------- sign in ---------- */
function viewLogin(msg) {
  msg = msg || S.loginMsg; S.loginMsg = '';
  $('app').classList.add('loggedout');
  $('view').innerHTML = `<div class="login"><div class="card"><img src="${esc(CFG.logoIcon || 'logo_icon.png')}" alt="" style="width:52px;border-radius:10px"><h1>${esc(CFG.portalName || 'INCO HSE Portal')}</h1><p class="note" style="margin:0">Sign in with the username and password Corporate HSE gave you.</p>
  ${msg ? `<div class="err" style="margin-top:12px">${esc(msg)}</div>` : ''}
  <form id="fLogin"><label>Username<input name="u" autocomplete="username" required placeholder="e.g. dubai.manager" autocapitalize="none" spellcheck="false"></label><label>Password<input name="p" type="password" autocomplete="current-password" required></label>
  <button class="pri" type="submit" style="justify-content:center"><i class="ti ti-login-2" aria-hidden="true"></i>Sign in</button></form>
  <p class="note" style="margin:10px 0 0"><i class="ti ti-key" aria-hidden="true"></i> Forgot your password? Ask Corporate HSE to reset it from the Users page.</p></div></div>`;
  $('fLogin').onsubmit = async e => { e.preventDefault(); const u = e.target.u.value.trim().toLowerCase(), pw = e.target.p.value, btn = e.target.querySelector('.pri');
    if (!USER_RX.test(u)) return viewLogin('Username or password is not correct.');
    btn.disabled = true; btn.textContent = 'Signing in…';
    try { const l = await S.db.doc('logins/' + u).get(); if (!l.exists) throw {code:'auth/user-not-found'}; await S.auth.signInWithEmailAndPassword(l.data().email, pw); }
    catch (er) { viewLogin(/too-many/.test(er.code || '') ? 'Too many attempts. Wait a few minutes and try again.' : /network|unavailable/.test(er.code || '') ? 'No connection to the portal. Check your internet and try again.' : 'Username or password is not correct.'); } };
}
/* first run only: the first person creates the first Corporate login, which unlocks everything else */
function viewSetup(msg) {
  $('app').classList.add('loggedout');
  $('view').innerHTML = `<div class="login"><div class="card"><img src="${esc(CFG.logoIcon || 'logo_icon.png')}" alt="" style="width:52px;border-radius:10px"><h1>First-time setup</h1>
  <p class="note" style="margin:0">The portal database is empty. Create the first <b>Corporate HSE</b> login now. You can add everyone else afterwards from the Users page. This screen appears only once.</p>
  ${msg ? `<div class="err" style="margin-top:12px">${esc(msg)}</div>` : ''}
  <form id="fSetup"><label>Your username<input name="u" required value="corp.doccontroller" autocapitalize="none" spellcheck="false"></label><label>Your full name<input name="n" required maxlength="80"></label>
  <label>Job title<input name="t" maxlength="60" value="Corporate HSE Document Controller"></label>
  <label>Password (at least 8 characters)<input name="p" type="password" minlength="8" required autocomplete="new-password"></label><label>Password again<input name="p2" type="password" minlength="8" required autocomplete="new-password"></label>
  <button class="pri" type="submit" style="justify-content:center"><i class="ti ti-shield-check" aria-hidden="true"></i>Create Corporate login and set up the portal</button></form><p class="note" id="setProg"></p></div></div>`;
  $('fSetup').onsubmit = async e => { e.preventDefault(); const f = e.target, u = f.u.value.trim().toLowerCase(), btn = f.querySelector('.pri');
    if (!USER_RX.test(u)) return viewSetup('Username: lower-case letters, numbers and dots only, at least 3 characters.');
    if (f.p.value !== f.p2.value) return viewSetup('The two passwords are not the same.');
    btn.disabled = true; S.settingUp = true; const prog = t => $('setProg').textContent = t;
    try {
      prog('Creating your login…'); const email = loginEmail(u, 0); let cred;
      try { cred = await S.auth.createUserWithEmailAndPassword(email, f.p.value); }
      catch (er) { if (er.code !== 'auth/email-already-in-use') throw er; cred = await S.auth.signInWithEmailAndPassword(email, f.p.value); }
      const uid = cred.user.uid, ts = firebase.firestore.FieldValue.serverTimestamp();
      prog('Saving Corporate access…');
      const b = S.db.batch();
      b.set(S.db.doc('users/' + uid), {username:u, name:f.n.value.trim(), title:f.t.value.trim() || 'Corporate HSE', role:'corp', pid:null, active:true, email, resets:0, createdBy:u, createdAt:ts});
      b.set(S.db.doc('logins/' + u), {email, uid});
      b.set(S.db.doc('config/setup'), {by:uid, at:ts});
      await b.commit();
      prog('Adding company settings and the project list…');
      const b2 = S.db.batch();
      b2.set(S.db.doc('config/company'), {corpManager:'[Name]', trfrTarget:5, ltifrTarget:0, base:1000000, deadlineDay:CFG.defaultDeadlineDay || 5, year:CFG.defaultYear || new Date().getFullYear()});
      (CFG.projects || []).forEach((p, i) => { const {id, ...rest} = p; b2.set(S.db.doc('projects/' + id), {name:'[Project name – to be provided]', manager:'[Name]', team:{...TEAM0}, ...rest, type:p.type === 'w' ? 'w' : 'p', order:i + 1, archived:false}); });
      await b2.commit();
      S.me = {id:u, uid}; logAct('Portal set up', '', `First Corporate login: ${u}`);
      S.settingUp = false; onAuth(S.auth.currentUser);
    } catch (er) { S.settingUp = false; console.error(er); viewSetup(/operation-not-allowed/.test(er.code || '') ? 'Email/Password sign-in is not switched on in Firebase yet (setup guide, step 3).' : er.code === 'permission-denied' ? 'The portal was already set up by someone else, or the access rules are not published yet (setup guide, step 3).' : /weak-password/.test(er.code || '') ? 'Choose a stronger password.' : /wrong-password|invalid-credential|invalid-login/.test(er.code || '') ? 'This username was started before with a different password. Use that password.' : 'Setup did not finish: ' + (er.code || er.message)); }
  };
}

/* ---------- start-up and live updates ---------- */
const EMU = (CFG.useEmulator || /[?&]emulator\b/.test(location.search)) ? {auth:'http://127.0.0.1:9099', host:'127.0.0.1', port:8080} : null;
let rT; const rerender = () => { clearTimeout(rT); rT = setTimeout(() => { if (S.mode === 'live' && $('ov').hidden && !document.activeElement?.closest('form')) render(); }, 400); };
let UNSUB = [], STAT = [];
const stopListeners = () => { [...UNSUB, ...STAT].forEach(f => { try { f(); } catch (e) {} }); UNSUB = []; STAT = []; };
/* subscribe and resolve once the first snapshot (or an error) has arrived */
function listen(list, ref, fn) {
  return new Promise(res => { let first = true; const done = () => { if (first) { first = false; res(); } };
    list.push(ref.onSnapshot(s => { try { fn(s); } finally { done(); } }, er => { console.warn('listener', er.code || er); done(); })); });
}
const pidOf = id => id.slice(0, -(String(YEAR).length + 1));
function statusListeners() {
  STAT.forEach(f => f()); STAT = []; S.subStatus = {}; S.appStatus = {}; S.cache = {};
  const db = S.db, mine = id => id.endsWith('_' + YEAR);
  const apply = (map, s, isApp) => { let ch = false;
    s.docChanges().forEach(c => { const id = c.doc.id; if (!mine(id)) return; const pid = pidOf(id);
      if (c.type === 'removed') { delete map[pid]; ch = true; return; }
      const d = c.doc.data(), o = map[pid]; if (!o || o.at !== d.at || o.status !== d.status || o.approvedAt !== d.approvedAt) ch = true; map[pid] = d; if (isApp) delete S.cache['app:' + pid]; });
    if (ch) rerender(); };
  const applyDoc = (map, pid, s) => { const d = s.exists ? s.data() : null, o = map[pid]; if (d) map[pid] = d; else delete map[pid]; if (!o !== !d || (o && (o.at !== d.at || o.status !== d.status || o.approvedAt !== d.approvedAt))) rerender(); };
  if (S.role === 'corp') return Promise.all([listen(STAT, db.collection('subs'), s => apply(S.subStatus, s)), listen(STAT, db.collection('approved'), s => apply(S.appStatus, s, true))]);
  return Promise.all([listen(STAT, db.doc('subs/' + sk(S.myPid)), s => applyDoc(S.subStatus, S.myPid, s)), listen(STAT, db.doc('approved/' + sk(S.myPid)), s => applyDoc(S.appStatus, S.myPid, s))]);
}
async function startListeners() {
  const db = S.db, corp = S.role === 'corp';
  await Promise.all([
    listen(UNSUB, db.doc('config/company'), s => { const d = s.exists ? s.data() : {}; S.company = d; const y = d.year || CFG.defaultYear || YEAR;
      if (y !== YEAR) { YEAR = y; if (S.statusOn) statusListeners(); } rerender(); }),
    listen(UNSUB, db.collection('projects'), s => { S.projects = {}; s.docs.forEach(d => S.projects[d.id] = d.data()); rebuildProjects(); rerender(); }),
    listen(UNSUB, db.doc('users/' + S.me.uid), s => { if (!s.exists || s.data().active === false) { S.loginMsg = 'Your login has been switched off or replaced. Ask Corporate HSE.'; S.auth.signOut(); } }),
    listen(UNSUB, db.collection('hsems'), s => { S.docs = s.docs.map(d => ({id:d.id, ...d.data()})); if (S.view.startsWith('hsems')) rerender(); }),
    listen(UNSUB, db.doc('org/current'), s => { S.org = s.exists ? s.data() : null; rerender(); }),
    listen(UNSUB, db.collection('orgphotos'), s => { S.photos = {}; s.docs.forEach(d => S.photos[d.id] = d.data().img); rerender(); }),
    ...(corp ? [
      listen(UNSUB, db.collection('users'), s => { S.users = {}; s.docs.forEach(d => S.users[d.id] = d.data()); if (S.view === 'users') rerender(); }),
      listen(UNSUB, db.doc('config/lastExport'), s => { S.lastExport = s.exists ? s.data() : null; }),
      listen(UNSUB, db.collection('activity').orderBy('at', 'desc').limit(500), s => { S.activity = s.docs.map(d => d.data()); if (S.view === 'activity') rerender(); })] : [])
  ]);
  S.statusOn = true; await statusListeners();
}
async function onAuth(user) {
  if (S.settingUp) return;
  stopListeners(); S.statusOn = false;
  Object.assign(S, {me:{id:null, uid:null}, role:'none', myPid:null, previewAs:null, users:{}, subStatus:{}, appStatus:{}, cache:{}, docs:[], activity:[], showSub:false});
  if (!user) {
    S.mode = 'loading'; $('view').innerHTML = '<div class="empty">Loading the HSE portal…</div>';
    try { S.mode = (await S.db.doc('config/setup').get()).exists ? 'login' : 'setup'; }
    catch (e) { console.error(e); return viewConfigMissing(e.code === 'permission-denied' ? 'The database access rules are not published yet (setup guide, step 3).' : 'The database could not be reached: ' + (e.code || e.message)); }
    return render();
  }
  let d = null;
  try { const u = await S.db.doc('users/' + user.uid).get(); d = u.exists ? u.data() : null; } catch (e) { d = null; }
  if (!d || d.active === false || (d.role !== 'corp' && !d.pid)) { S.loginMsg = 'This login is not active. Ask Corporate HSE.'; return S.auth.signOut(); }
  S.me = {id:d.username, uid:user.uid, name:d.name, title:d.title}; S.role = d.role === 'corp' ? 'corp' : 'project'; S.myPid = S.role === 'corp' ? null : d.pid;
  S.mode = 'live'; $('view').innerHTML = '<div class="empty">Loading your data…</div>';
  await startListeners();
  S.view = S.role === 'corp' ? 'corp' : 'home'; S.pid = S.myPid || firstPid();
  $('app').classList.remove('loggedout'); render();
}
async function boot() {
  document.title = CFG.portalName || document.title;
  if (!window.firebase) return viewConfigMissing('The Firebase files in the lib folder did not load. Upload the whole lib folder to GitHub.');
  if (!CFG.firebase || /PASTE_|your-project-id/.test(CFG.firebase.apiKey + CFG.firebase.projectId + CFG.firebase.appId)) return viewConfigMissing('config.js still has the placeholder values.');
  firebase.initializeApp(CFG.firebase); S.auth = firebase.auth(); S.db = firebase.firestore();
  if (EMU) { S.auth.useEmulator(EMU.auth); S.db.useEmulator(EMU.host, EMU.port); }
  // closing the browser signs the person out (safer on shared site computers)
  try { await S.auth.setPersistence(firebase.auth.Auth.Persistence.SESSION); } catch (e) {}
  S.auth.onAuthStateChanged(onAuth);
}
boot();
}
