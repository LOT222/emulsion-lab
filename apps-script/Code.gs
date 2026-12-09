/**
 * Virtual Lab: การเตรียมยาอิมัลชัน — หลังบ้าน (Google Apps Script)
 * คณะเภสัชศาสตร์ มหาวิทยาลัยพะเยา
 *
 * ติดตั้ง: ดู README.md
 *   1) วางไฟล์นี้ใน Apps Script ที่ผูกกับ Google Sheet ใหม่ (Extensions > Apps Script)
 *   2) รันฟังก์ชัน setup() หนึ่งครั้ง (อนุญาตสิทธิ์ Drive/Sheets)
 *   3) Deploy > New deployment > Web app · Execute as: Me · Who has access: Anyone
 *   4) นำ URL ที่ลงท้าย /exec ไปใส่ใน index.html (EMLAB_API)
 */

const ROOT_NAME = 'Emulsion Lab (Virtual Lab data)';
const TOKEN_HOURS_STUDENT = 12;
const TOKEN_HOURS_TEACHER = 12;
const MAX_FAILS = 5, LOCK_MIN = 10;
const DEFAULT_TEACHER_PW = '1234';

/* ---------------- entry points ---------------- */
function doGet(e) {
  return out_({ ok: true, app: 'emulsion-lab', time: new Date().toISOString() });
}

function doPost(e) {
  let req = {};
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return out_({ ok: false, error: 'bad_json' }); }
  const fn = API[req.action];
  if (!fn) return out_({ ok: false, error: 'unknown_action' });
  try { return out_(Object.assign({ ok: true }, fn(req) || {})); }
  catch (err) {
    const msg = String(err && err.message || err);
    return out_({ ok: false, error: msg.indexOf('E:') === 0 ? msg.slice(2) : 'server_error', detail: msg.slice(0, 300) });
  }
}

const API = {
  /* ----- public ----- */
  cfg: function () { const c = cfgLoad_(); return { cfg: publicCfg_(c) }; },

  /* ----- students (ไม่แตะ Google Sheet ในเส้นทางที่นิสิตรอ: ใช้ Script Properties + Drive) ----- */
  login: function (r) {
    const sid = cleanSid_(r.sid), pin = String(r.pin || '');
    if (!sid) throw new Error('E:bad_sid');
    if (!/^\d{4,6}$/.test(pin)) throw new Error('E:bad_pin');
    const cache = CacheService.getScriptCache(), fk = 'fail_' + sid;
    const fails = Number(cache.get(fk) || 0);
    if (fails >= MAX_FAILS) throw new Error('E:locked');
    let s = stuGet_(sid), isNew = false;
    if (!s) {
      const name = String(r.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      if (name.length < 3) throw new Error('E:need_name');
      const salt = Utilities.getUuid().slice(0, 12);
      const l = LockService.getScriptLock(); if (!l.tryLock(15000)) throw new Error('E:busy');
      try {
        if (stuGet_(sid)) throw new Error('E:retry');
        s = { sid: sid, name: name, group: String(r.group || '').trim().slice(0, 30), h: hash_(salt + ':' + pin), salt: salt, c: Date.now(), l: Date.now(), n: 1, v: 0 };
        stuPut_(s);
      } finally { l.releaseLock(); }
      cache.put('stuDirty', '1', 21600);
      isNew = true;
    } else {
      if (hash_(s.salt + ':' + pin) !== s.h) {
        cache.put(fk, String(fails + 1), LOCK_MIN * 60);
        throw new Error(fails + 1 >= MAX_FAILS ? 'E:locked' : 'E:wrong_pin');
      }
      cache.remove(fk);
      s.l = Date.now(); s.n = (s.n || 0) + 1; stuPut_(s); cache.put('stuDirty', '1', 21600);
    }
    return { token: sign_({ r: 's', sid: sid }, TOKEN_HOURS_STUDENT), sid: sid, name: s.name, group: s.group, isNew: isNew };
  },

  loadWs: function (r) {
    const t = auth_(r, 's');
    const f = wsFile_(t.sid, false);
    if (!f) return { ws: null };
    return { ws: f.getBlob().getDataAsString(), t: Number(f.getDescription() || 0) };
  },

  saveWs: function (r) {
    const t = auth_(r, 's');
    const data = String(r.ws || '');
    if (data.length > 5 * 1024 * 1024) throw new Error('E:too_large');
    const f = wsFile_(t.sid, true);
    const prev = Number(f.getDescription() || 0), ts = Number(r.t || Date.now());
    if (prev && ts < prev && !r.force) return { stale: true, t: prev };
    f.setContent(data); f.setDescription(String(ts));
    return { t: ts };
  },

  /* ส่งคะแนน: เขียนเป็นไฟล์คิวใน Drive (ไม่ต้องรอคิว Sheet) ตัวตั้งเวลา flush() จะนำลง Sheet ทุก 1–5 นาที */
  submit: function (r) {
    const t = auth_(r, 's');
    const s = stuGet_(t.sid); if (!s) throw new Error('E:auth');
    s.v = (s.v || 0) + 1; stuPut_(s);
    const ver = s.v, now = new Date(), sub = r.sub || {};
    const stamp = Utilities.formatDate(now, 'Asia/Bangkok', 'yyyyMMdd-HHmmss');
    const fullF = folder_('submissions').createFile(Utilities.newBlob(String(r.full || ''), 'text/plain', t.sid + '_' + ver + '_' + stamp + '.ems'));
    const rec = { k: 'sub', sid: t.sid, name: s.name, group: s.group, at: now.toISOString(), ver: ver, full: fullF.getId(), sub: sub };
    folder_('queue').createFile(Utilities.newBlob(JSON.stringify(rec), 'application/json', 'q_' + now.getTime() + '_' + t.sid + '_s' + ver + '.json'));
    return { at: now.toISOString(), ver: ver };
  },

  submitPdf: function (r) {
    const t = auth_(r, 's'), ver = Number(r.ver || 0);
    if (!r.pdf) throw new Error('E:no_pdf');
    const s = stuGet_(t.sid); if (!s) throw new Error('E:auth');
    const bytes = Utilities.base64Decode(String(r.pdf));
    if (bytes.length > 20 * 1024 * 1024) throw new Error('E:pdf_too_large');
    const gName = (s.group || 'ไม่ระบุกลุ่ม').replace(/[\\/:*?"<>|]/g, '-');
    const dir = subFolder_(folder_('reports'), 'กลุ่ม ' + gName);
    const fname = t.sid + '_' + safe_(s.name) + '_ครั้งที่' + ver + '.pdf';
    const ex = dir.getFilesByName(fname); // ส่งซ้ำ (retry) ใช้ไฟล์เดิม
    const pf = ex.hasNext() ? ex.next() : dir.createFile(Utilities.newBlob(bytes, 'application/pdf', fname));
    const rec = { k: 'pdf', sid: t.sid, ver: ver, url: pf.getUrl(), at: new Date().toISOString() };
    folder_('queue').createFile(Utilities.newBlob(JSON.stringify(rec), 'application/json', 'q_' + Date.now() + '_' + t.sid + '_p' + ver + '.json'));
    return { pdf: true };
  },

  /* ----- teacher ----- */
  tLogin: function (r) {
    const cache = CacheService.getScriptCache(), fails = Number(cache.get('tfail') || 0);
    if (fails >= MAX_FAILS) throw new Error('E:locked');
    const c = cfgLoad_(), a = c.docs['auth/main'];
    const pw = String(r.pw || '');
    const ok = a && a.hash ? hash_(String(a.salt || '') + ':' + pw) === a.hash : pw === DEFAULT_TEACHER_PW;
    if (!ok) { cache.put('tfail', String(fails + 1), LOCK_MIN * 60); throw new Error('E:wrong_pw'); }
    cache.remove('tfail');
    return { token: sign_({ r: 't' }, TOKEN_HOURS_TEACHER), isDefault: !(a && a.hash) || !!a.isDefault };
  },
  tGet: function (r) { auth_(r, 't'); const c = cfgLoad_(); return { data: c.docs[String(r.path)] || null }; },
  tPut: function (r) {
    auth_(r, 't'); const p = String(r.path || '');
    if (!/^(cases\/[\w-]+|keys\/[\w-]+|settings\/(main|library)|auth\/main)$/.test(p)) throw new Error('E:bad_path');
    withLock_(function () { const c = cfgLoad_(); c.docs[p] = r.data; cfgSave_(c); });
    return {};
  },
  tDel: function (r) {
    auth_(r, 't'); const p = String(r.path || '');
    withLock_(function () { const c = cfgLoad_(); delete c.docs[p]; cfgSave_(c); });
    return {};
  },
  tSubs: function (r) {
    auth_(r, 't');
    try { flush(); } catch (e) {}
    const ix = indexLoad_();
    return { subs: Object.keys(ix).map(function (k) { return ix[k]; }) };
  },
  tSub: function (r) { auth_(r, 't'); return { full: DriveApp.getFileById(String(r.id)).getBlob().getDataAsString() }; },
  tPutSub: function (r) { // อาจารย์วาง "รหัสส่งงาน" แบบเดิม
    auth_(r, 't'); const s = r.sub || {}; const sid = cleanSid_(s.sid); if (!sid) throw new Error('E:bad_sid');
    withLock_(function () { const ix = indexLoad_(); ix[sid] = s; indexSave_(ix); });
    return {};
  },
  tResetPin: function (r) {
    auth_(r, 't'); const sid = cleanSid_(r.sid);
    if (!stuGet_(sid)) throw new Error('E:not_found');
    PropertiesService.getScriptProperties().deleteProperty('stu_' + sid);
    CacheService.getScriptCache().remove('fail_' + sid);
    return {};
  },
  tStudents: function (r) {
    auth_(r, 't');
    return { students: stuAll_().map(function (s) { return { sid: s.sid, name: s.name, group: s.group, first: new Date(s.c), last: new Date(s.l), n: s.n }; }) };
  },
  tPurgeTest: function (r) { // ลบข้อมูลทดสอบ (รหัสขึ้นต้นด้วย TEST-)
    auth_(r, 't');
    return purge_(function (sid) { return String(sid).indexOf('TEST-') === 0; }, 'TEST-', true);
  },
  tDeleteStudent: function (r) { // ลบนิสิต 1 คนและข้อมูลทั้งหมด (บัญชี งานค้าง รายงาน PDF แถวใน Sheet)
    auth_(r, 't'); const sid = cleanSid_(r.sid);
    if (!sid) throw new Error('E:bad_sid');
    CacheService.getScriptCache().remove('ws_' + sid);
    return purge_(function (x) { return String(x) === sid; }, sid + '_', false, sid);
  }
};


/* ลบข้อมูลของนิสิตที่ตรงเงื่อนไข: ไฟล์ใน Drive (ชื่อขึ้นต้น prefix) บัญชีใน Properties แถวใน Sheet และ index.json */
function purge_(isMatch, prefix, dropTestFolder, exactSid) {
  const ours = {}; ['workspaces', 'submissions', 'reports', 'queue'].forEach(function (k) { ours[folder_(k).getId()] = 1; });
  const rep = folder_('reports'), sf = rep.getFolders(); while (sf.hasNext()) ours[sf.next().getId()] = 1;
  let files = 0;
  const names = [prefix]; if (exactSid) names.push(exactSid + '.ws');
  names.forEach(function (nm) {
    const it = DriveApp.searchFiles('title contains "' + nm.replace(/"/g, '') + '" and trashed = false');
    while (it.hasNext()) {
      const f = it.next(), fn = f.getName();
      const hit = fn.indexOf(prefix) === 0 || fn === nm || (fn.indexOf('q_') === 0 && fn.indexOf('_' + (exactSid ? exactSid + '_' : 'TEST-')) > 0);
      if (!hit) continue;
      const ps = f.getParents(); let mine = false;
      while (ps.hasNext()) if (ours[ps.next().getId()]) mine = true;
      if (mine) { f.setTrashed(true); files++; }
    }
  });
  if (dropTestFolder) { const tf = rep.getFoldersByName('กลุ่ม TEST'); while (tf.hasNext()) tf.next().setTrashed(true); }
  let n = 0;
  const P = PropertiesService.getScriptProperties(), all = P.getProperties();
  Object.keys(all).forEach(function (k) { if (k.indexOf('stu_') === 0 && isMatch(k.slice(4))) { P.deleteProperty(k); n++; } });
  withLock_(function () {
    const ix = indexLoad_(); Object.keys(ix).forEach(function (k) { if (isMatch(k)) delete ix[k]; }); indexSave_(ix);
    [['Submissions', 1], ['Scores', 1]].forEach(function (x) {
      const sh = sheet_(x[0]), last = sh.getLastRow(); if (last < 2) return;
      const w = sh.getLastColumn(), v = sh.getRange(2, 1, last - 1, w).getValues();
      const keep = v.filter(function (row) { return !isMatch(row[x[1]]); });
      if (keep.length === v.length) return;
      n += v.length - keep.length;
      if (keep.length) sh.getRange(2, 1, keep.length, w).setValues(keep);
      sh.deleteRows(2 + keep.length, v.length - keep.length);
    });
    syncStudents_();
  });
  return { removedRows: n, removedFiles: files };
}

/* ---------------- flush: นำคิวลง Google Sheet เป็นชุด (ตัวตั้งเวลา + เมื่ออาจารย์เปิดห้อง) ---------------- */
function flush() {
  const l = LockService.getScriptLock(); if (!l.tryLock(5000)) return; // มีรอบอื่นทำอยู่
  try {
    const q = folder_('queue'), it = q.getFiles(), items = [];
    while (it.hasNext()) { const f = it.next(); try { items.push({ f: f, n: f.getName(), d: JSON.parse(f.getBlob().getDataAsString()) }); } catch (e) { f.setTrashed(true); } }
    const C = CacheService.getScriptCache();
    if (!items.length) { if (C.get('stuDirty')) { C.remove('stuDirty'); syncStudents_(); } return 0; }
    items.sort(function (a, b) { return a.n < b.n ? -1 : 1; });
    const ix = indexLoad_();
    const subSh = sheet_('Submissions'), subRows = [], pdfFix = {};
    const sc = sheet_('Scores'), scN = sc.getLastRow(), scV = scN > 1 ? sc.getRange(2, 1, scN - 1, 11).getValues() : [];
    const scPos = {}; scV.forEach(function (x, i) { scPos[String(x[0])] = i; });
    items.forEach(function (it) {
      const d = it.d;
      if (d.k === 'sub') {
        const cases = Array.isArray(d.sub.cases) ? d.sub.cases : [];
        (cases.length ? cases : [{ title: '(ไม่มีผลการทดลอง)' }]).forEach(function (c) {
          subRows.push([new Date(d.at), d.sid, d.name, d.group, c.title || '', c.batches || 0, c.tested || 0, num_(c.score), trTxt_(c.tr), num_(c.sA), num_(c.sB), d.ver, '']);
        });
        cases.forEach(function (c) {
          const key = d.sid + '|' + (c.k || c.title || '');
          const row = [key, d.sid, d.name, d.group, c.title || '', num_(c.score), c.tr === 'A' ? 1 : c.tr === 'B' ? 2 : '', num_(c.sA), num_(c.sB), new Date(d.at), ''];
          if (scPos[key] != null) scV[scPos[key]] = row; else { scPos[key] = scV.length; scV.push(row); }
        });
        // รวมรายการทดลอง: การทดลองที่ส่งครั้งนี้แทนของเดิม (ใช้งานล่าสุด) การทดลองอื่นที่เคยส่งยังอยู่
        const old = ix[d.sid] || {}, byK = {}, order = [];
        (old.cases || []).forEach(function (c) {
          const k = c.k || c.title; order.push(k);
          byK[k] = Object.assign({ at: old.at, ver: old.ver, full: old.full, pdf: old.pdf || '' }, c);
        });
        cases.forEach(function (c) {
          const k = c.k || c.title; if (!byK[k]) order.push(k);
          byK[k] = Object.assign({}, c, { at: d.at, ver: d.ver, full: d.full, pdf: '' });
        });
        ix[d.sid] = Object.assign({}, old, d.sub, { name: d.name, sid: d.sid, group: d.group, at: d.at, pdf: '', full: d.full, ver: d.ver,
          cases: order.map(function (k) { return byK[k]; }) });
      } else if (d.k === 'pdf') {
        pdfFix[d.sid + '|' + d.ver] = d.url;
        const e = ix[d.sid], ks = {};
        if (e) {
          if (Number(e.ver) === Number(d.ver)) e.pdf = d.url;
          (e.cases || []).forEach(function (c) { if (Number(c.ver) === Number(d.ver)) { c.pdf = d.url; ks[d.sid + '|' + (c.k || c.title || '')] = 1; } });
        }
        // ลิงก์ PDF เฉพาะการทดลองที่อยู่ในการส่งครั้งนั้น
        scV.forEach(function (x) { if (ks[String(x[0])]) x[10] = d.url; });
      }
    });
    // pdf link ของแถวที่เพิ่งเพิ่มในรอบนี้
    subRows.forEach(function (x) { const u = pdfFix[x[1] + '|' + x[11]]; if (u) x[12] = u; });
    if (subRows.length) subSh.getRange(subSh.getLastRow() + 1, 1, subRows.length, 13).setValues(subRows);
    // pdf link ของแถวที่ส่งในรอบก่อน ๆ
    const left = Object.keys(pdfFix).filter(function (k) { return !subRows.some(function (x) { return x[1] + '|' + x[11] === k; }); });
    if (left.length) {
      const n = subSh.getLastRow(), v = subSh.getRange(2, 1, n - 1, 13).getValues(); let ch = false;
      v.forEach(function (x) { const u = pdfFix[x[1] + '|' + x[11]]; if (u && !x[12]) { x[12] = u; ch = true; } });
      if (ch) subSh.getRange(2, 13, v.length, 1).setValues(v.map(function (x) { return [x[12]]; }));
    }
    if (scV.length) sc.getRange(2, 1, scV.length, 11).setValues(scV);
    indexSave_(ix);
    C.remove('stuDirty'); syncStudents_();
    items.forEach(function (it) { it.f.setTrashed(true); });
    return items.length;
  } finally { l.releaseLock(); }
}

/* ---------------- setup ---------------- */
function setup() {
  const ss = SpreadsheetApp.getActive();
  if (!ss) throw new Error('ให้เปิด Apps Script จากเมนู Extensions ของ Google Sheet');
  const P = PropertiesService.getScriptProperties();
  if (!P.getProperty('SECRET')) P.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());
  const heads = {
    Students: ['รหัสนิสิต', 'ชื่อ-นามสกุล', 'กลุ่ม', 'ลงทะเบียน', 'เข้าใช้ล่าสุด', 'จำนวนครั้งที่เข้า', 'ส่งงาน (ครั้ง)'],
    Submissions: ['เวลาส่ง', 'รหัสนิสิต', 'ชื่อ', 'กลุ่ม', 'การทดลอง', 'batch', 'QC ที่ทดสอบ', 'คะแนนรูบริก (%)', 'กรณีที่ใช้', 'กรณีที่ 1 (%)', 'กรณีที่ 2 (%)', 'ส่งครั้งที่', 'ลิงก์ PDF'],
    Scores: ['key', 'รหัสนิสิต', 'ชื่อ', 'กลุ่ม', 'การทดลอง', 'คะแนนรูบริก (%)', 'กรณีที่ใช้', 'กรณีที่ 1 (%)', 'กรณีที่ 2 (%)', 'ส่งล่าสุด', 'ลิงก์ PDF'],
  };
  Object.keys(heads).forEach(function (k) {
    let sh = ss.getSheetByName(k); if (!sh) sh = ss.insertSheet(k);
    const h = heads[k], cur = sh.getLastRow() ? sh.getRange(1, 1, 1, h.length).getValues()[0].join('|') : '';
    if (cur !== h.join('|')) { // ชีตใหม่ หรือรูปแบบรุ่นก่อน: ตั้งหัวตารางใหม่
      if (k === 'Students') sh.clear();
      sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold'); sh.setFrozenRows(1);
    }
  });
  const old = ss.getSheetByName('SubIndex'); if (old) ss.deleteSheet(old); // รุ่นก่อนใช้ชีตนี้ ตอนนี้ใช้ index.json
  ss.getSheetByName('Students').getRange('A:A').setNumberFormat('@');
  const s1 = ss.getSheetByName('Sheet1') || ss.getSheetByName('แผ่น1'); if (s1 && s1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s1);
  ['workspaces', 'submissions', 'reports', 'queue'].forEach(folder_);
  cfgLoad_(); indexLoad_();
  // ตัวตั้งเวลานำคิวลง Sheet ทุก 1 นาที
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'flush') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('flush').timeBased().everyMinutes(1).create();
  Logger.log('พร้อมใช้งาน · โฟลเดอร์: ' + root_().getUrl());
}

/** ใช้เมื่อต้องการตั้งรหัสอาจารย์จาก Apps Script โดยตรง: แก้ค่าแล้วรัน */
function setTeacherPassword() {
  const pw = 'เปลี่ยนเป็นรหัสใหม่';
  const salt = Utilities.getUuid();
  withLock_(function () { const c = cfgLoad_(); c.docs['auth/main'] = { hash: hash_(salt + ':' + pw), salt: salt, isDefault: false, updatedAt: new Date().toISOString() }; cfgSave_(c); });
}

/* ---------------- helpers ---------------- */
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function hash_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function b64u_(s) { return Utilities.base64EncodeWebSafe(s).replace(/=+$/, ''); }
function sign_(payload, hours) {
  payload.exp = Date.now() + hours * 3600 * 1000;
  const body = b64u_(JSON.stringify(payload));
  const sig = b64u_(Utilities.computeHmacSha256Signature(body, secret_()));
  return body + '.' + sig;
}
function auth_(r, role) {
  const tok = String(r.token || ''), i = tok.indexOf('.');
  if (i < 0) throw new Error('E:auth');
  const body = tok.slice(0, i), sig = tok.slice(i + 1);
  if (b64u_(Utilities.computeHmacSha256Signature(body, secret_())) !== sig) throw new Error('E:auth');
  const p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(body + '==='.slice((body.length + 3) % 4))).getDataAsString());
  if (p.exp < Date.now()) throw new Error('E:expired');
  if (role && p.r !== role) throw new Error('E:forbidden');
  return p;
}
function secret_() { const s = PropertiesService.getScriptProperties().getProperty('SECRET'); if (!s) throw new Error('E:not_setup'); return s; }
function withLock_(fn) { const l = LockService.getScriptLock(); if (!l.tryLock(30000)) throw new Error('E:busy'); try { return fn(); } finally { l.releaseLock(); } }
function cleanSid_(s) { s = String(s || '').trim(); return /^[A-Za-z0-9-]{3,20}$/.test(s) ? s : ''; }
function safe_(s) { return String(s || '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40); }
function num_(x) { return x == null || x === '' ? '' : Number(x); }
function sheet_(n) { const sh = SpreadsheetApp.getActive().getSheetByName(n); if (!sh) throw new Error('E:not_setup'); return sh; }
function findRow_(sh, key) {
  const n = sh.getLastRow(); if (n < 2) return 0;
  const f = sh.getRange(2, 1, n - 1, 1).createTextFinder(String(key)).matchEntireCell(true).findNext();
  return f ? f.getRow() : 0;
}
function trTxt_(tr) { return tr === 'A' ? 'กรณีที่ 1 ตามโจทย์' : tr === 'B' ? 'กรณีที่ 2 ตามหลักการ' : ''; }
function stuGet_(sid) { const v = PropertiesService.getScriptProperties().getProperty('stu_' + sid); return v ? JSON.parse(v) : null; }
function stuPut_(s) { PropertiesService.getScriptProperties().setProperty('stu_' + s.sid, JSON.stringify(s)); }
function stuAll_() { const all = PropertiesService.getScriptProperties().getProperties(); return Object.keys(all).filter(function (k) { return k.indexOf('stu_') === 0; }).map(function (k) { return JSON.parse(all[k]); }); }
function syncStudents_() {
  const L = stuAll_().sort(function (a, b) { return String(a.group + a.sid) < String(b.group + b.sid) ? -1 : 1; });
  const sh = sheet_('Students'), n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, 7).clearContent();
  if (!L.length) return;
  sh.getRange(2, 1, L.length, 7).setValues(L.map(function (s) { return [s.sid, s.name, s.group, new Date(s.c), new Date(s.l), s.n || 0, s.v || 0]; }));
  // กำหนดรูปแบบตัวเลขให้ชัด (เซลล์ที่เคยเป็นวันที่จะไม่แสดงตัวเลขเป็นวันที่ 1899)
  sh.getRange(2, 4, L.length, 2).setNumberFormat('d/M/yyyy HH:mm');
  sh.getRange(2, 6, L.length, 2).setNumberFormat('0');
}
function indexFile_() {
  const P = PropertiesService.getScriptProperties(); let id = P.getProperty('IDX');
  if (id) { try { return DriveApp.getFileById(id); } catch (e) {} }
  const f = root_().createFile('index.json', '{}', 'application/json'); P.setProperty('IDX', f.getId()); return f;
}
function indexLoad_() { try { return JSON.parse(indexFile_().getBlob().getDataAsString() || '{}'); } catch (e) { return {}; } }
function indexSave_(ix) { indexFile_().setContent(JSON.stringify(ix)); }
function root_() {
  const P = PropertiesService.getScriptProperties(); let id = P.getProperty('ROOT');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder(ROOT_NAME); P.setProperty('ROOT', f.getId()); return f;
}
function folder_(name) {
  const P = PropertiesService.getScriptProperties(), k = 'F_' + name; let id = P.getProperty(k);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = subFolder_(root_(), name); P.setProperty(k, f.getId()); return f;
}
function subFolder_(parent, name) { const it = parent.getFoldersByName(name); return it.hasNext() ? it.next() : parent.createFolder(name); }
function wsFile_(sid, create) {
  const cache = CacheService.getScriptCache(), ck = 'ws_' + sid; let id = cache.get(ck);
  if (id) { try { return DriveApp.getFileById(id); } catch (e) {} }
  const dir = folder_('workspaces'), nm = sid + '.ws', it = dir.getFilesByName(nm);
  let f = it.hasNext() ? it.next() : null;
  if (!f && create) f = dir.createFile(nm, '', 'text/plain');
  if (f) cache.put(ck, f.getId(), 21600);
  return f;
}
/* config (โจทย์ เฉลย การตั้งค่า รหัสอาจารย์) เก็บเป็นไฟล์ JSON เดียว */
function cfgFile_() {
  const P = PropertiesService.getScriptProperties(); let id = P.getProperty('CFG');
  if (id) { try { return DriveApp.getFileById(id); } catch (e) {} }
  const f = root_().createFile('config.json', JSON.stringify({ docs: {} }), 'application/json'); P.setProperty('CFG', f.getId()); return f;
}
function cfgLoad_() {
  const cache = CacheService.getScriptCache(), hit = cache.get('cfg');
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  let c; try { c = JSON.parse(cfgFile_().getBlob().getDataAsString()); } catch (e) { c = { docs: {} }; }
  c.docs = c.docs || {};
  const s = JSON.stringify(c); if (s.length < 90000) cache.put('cfg', s, 600);
  return c;
}
function cfgSave_(c) { cfgFile_().setContent(JSON.stringify(c)); CacheService.getScriptCache().remove('cfg'); }
function publicCfg_(c) {
  const o = {}; Object.keys(c.docs).forEach(function (p) { if (/^(cases\/|settings\/)/.test(p)) o[p] = c.docs[p]; });
  return o;
}
