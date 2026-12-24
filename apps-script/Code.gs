/**
 * 墨竹亭｜耗損登記表 — 後端（光復／金山／六張犁／台中美村／內湖瑞光／台中文心 六店共用）
 * 職責只有「存」與「取」，一律不算金額（金額在前端 calc.makeRecord() 算好才送上來）。
 */

var SS_NAME = '墨竹亭｜耗損登記表';   // 只在自動建檔時用到，改這裡不會讓既有試算表改名

var ITEM_COLS = ['品名', '品類', '單位', '單位成本', '停用', '更新時間'];
var LOSS_COLS = ['id', '日期', '店別', '品類', '品名', '耗損量', '單位', '單位成本',
  '金額', '原因', '原因說明', '備註', '建立時間', '作廢'];

/* ---------- 試算表：沒有就自己建 ---------- */

function ss_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SS_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { /* 被刪掉就重建 */ }
  }
  var ss = SpreadsheetApp.create(SS_NAME);
  props.setProperty('SS_ID', ss.getId());
  initSheet_(ss, 'items', ITEM_COLS);
  initSheet_(ss, 'loss', LOSS_COLS);
  initMeta_(ss);
  var first = ss.getSheetByName('工作表1') || ss.getSheetByName('Sheet1');
  if (first) ss.deleteSheet(first);
  return ss;
}

function initSheet_(ss, name, cols) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, cols.length).setValues([cols]);
    sh.getRange(1, 1, 1, cols.length).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function initMeta_(ss) {
  var sh = ss.getSheetByName('meta') || ss.insertSheet('meta');
  if (!sh.getRange('A2').getValue()) {
    sh.getRange('A1').setValue('設定').setFontWeight('bold');
    sh.getRange('A2').setValue('config');
    sh.getRange('B2').setValue(JSON.stringify({ rev: 1 }));
  }
  return sh;
}

function sheet_(name, cols) {
  return initSheet_(ss_(), name, cols);
}

/* ---------- 以「表頭名稱」定位欄位，不寫死欄號 ---------- */

function readRows_(sh) {
  var last = sh.getLastRow();
  if (last < 2) return [];
  var width = sh.getLastColumn();
  var values = sh.getRange(1, 1, last, width).getValues();
  var head = values[0];
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var o = {};
    for (var c = 0; c < head.length; c++) if (head[c] !== '') o[head[c]] = values[r][c];
    out.push(o);
  }
  return out;
}

function headerIndex_(sh) {
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var idx = {};
  for (var i = 0; i < head.length; i++) if (head[i] !== '') idx[head[i]] = i;
  return idx;
}

function rowFrom_(obj, idx, width) {
  var row = new Array(width).fill('');
  for (var k in obj) if (idx.hasOwnProperty(k)) row[idx[k]] = obj[k];
  return row;
}

/* ---------- meta：務必保留不認得的欄位 ---------- */

function readMeta_() {
  var sh = initMeta_(ss_());
  var raw = sh.getRange('B2').getValue();
  if (!raw) return { rev: 1 };
  try { return JSON.parse(raw); } catch (e) { return { rev: 1 }; }
}

function writeMeta_(patch) {
  var sh = initMeta_(ss_());
  var cur = readMeta_();
  for (var k in patch) cur[k] = patch[k];   // 只覆蓋有給的鍵，其餘原封不動
  cur.rev = (Number(cur.rev) || 0) + 1;
  sh.getRange('B2').setValue(JSON.stringify(cur));
  return cur;
}

/* ---------- 四個 action ---------- */

function actBootstrap_() {
  var sh = sheet_('items', ITEM_COLS);
  return {
    items: normalizeItems_(readRows_(sh)),
    meta: readMeta_(),
    serverTime: new Date().toISOString(),
    ssUrl: ss_().getUrl()
  };
}

function normalizeItems_(rows) {
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (!r['品名']) continue;
    out.push({
      品名: String(r['品名']),
      品類: String(r['品類'] || ''),
      單位: String(r['單位'] || ''),
      單位成本: Number(r['單位成本']) || 0,
      停用: r['停用'] === true || String(r['停用']).toUpperCase() === 'TRUE',
      更新時間: r['更新時間'] ? String(r['更新時間']) : ''
    });
  }
  return out;
}

function actSaveItem_(item) {
  if (!item || !item['品名']) throw new Error('缺少品名');
  var sh = sheet_('items', ITEM_COLS);
  var idx = headerIndex_(sh);
  var width = sh.getLastColumn();
  var rows = readRows_(sh);
  var target = -1;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i]['品名']) === String(item['品名'])) { target = i + 2; break; }
  }
  var rec = {
    品名: item['品名'], 品類: item['品類'] || '', 單位: item['單位'] || '',
    單位成本: Number(item['單位成本']) || 0,
    停用: item['停用'] === true, 更新時間: new Date().toISOString()
  };
  if (item.舊品名 && item.舊品名 !== item['品名']) {          // 改名
    for (var j = 0; j < rows.length; j++) {
      if (String(rows[j]['品名']) === String(item.舊品名)) { target = j + 2; break; }
    }
  }
  if (target > 0) sh.getRange(target, 1, 1, width).setValues([rowFrom_(rec, idx, width)]);
  else sh.appendRow(rowFrom_(rec, idx, width));
  return { items: normalizeItems_(readRows_(sh)) };
}

function actAddLoss_(records) {
  if (!records || !records.length) return { accepted: [], duplicated: [] };
  var sh = sheet_('loss', LOSS_COLS);
  var idx = headerIndex_(sh);
  var width = sh.getLastColumn();

  var seen = {};
  var last = sh.getLastRow();
  if (last >= 2) {
    var ids = sh.getRange(2, idx['id'] + 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) if (ids[i][0]) seen[String(ids[i][0])] = true;
  }

  var accepted = [], duplicated = [], batch = [];
  for (var r = 0; r < records.length; r++) {
    var rec = records[r];
    if (!rec || !rec.id) continue;
    if (seen[String(rec.id)]) { duplicated.push(rec.id); continue; }
    seen[String(rec.id)] = true;
    rec['建立時間'] = new Date().toISOString();
    if (rec['作廢'] === undefined) rec['作廢'] = false;
    batch.push(rowFrom_(rec, idx, width));
    accepted.push(rec.id);
  }
  if (batch.length) sh.getRange(sh.getLastRow() + 1, 1, batch.length, width).setValues(batch);
  return { accepted: accepted, duplicated: duplicated };
}

function actVoidLoss_(id) {
  var sh = sheet_('loss', LOSS_COLS);
  var idx = headerIndex_(sh);
  var last = sh.getLastRow();
  if (last < 2) return { ok: false };
  var ids = sh.getRange(2, idx['id'] + 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      sh.getRange(i + 2, idx['作廢'] + 1).setValue(true);   // 不刪列、不改數字
      return { ok: true, id: id };
    }
  }
  return { ok: false };
}

function actListLoss_(from, to) {
  var rows = readRows_(sheet_('loss', LOSS_COLS));
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (!r.id) continue;
    var d = fmtDate_(r['日期']);
    if (from && d < from) continue;
    if (to && d > to) continue;
    r['日期'] = d;
    r['耗損量'] = Number(r['耗損量']) || 0;
    r['單位成本'] = Number(r['單位成本']) || 0;
    r['金額'] = Number(r['金額']) || 0;
    r['作廢'] = r['作廢'] === true || String(r['作廢']).toUpperCase() === 'TRUE';
    out.push(r);
  }
  return { records: out };
}

// 試算表可能把 'YYYY-MM-DD' 存成 Date，取回時要轉回字串
function fmtDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Taipei', 'yyyy-MM-dd');
  return String(v || '').slice(0, 10);
}

/* ---------- 登入與店別檢查（2026-12-24 加；開關在指令碼屬性 LOSS_AUTH_MODE） ----------
 * off（沒設或空白，預設）：完全照舊，一個字都不差（handleCore_ 就是原本的 handle_）。
 * log：照舊放行，但把「到了 enforce 會被擋」的請求寫一行 console（server.log），並開放 authLogin 讓手機先啟用。
 * enforce：沒有有效裝置憑證的寫入／作廢／讀取一律擋；裝置憑證只能動自己那家店。
 * 其他非空白值一律當 enforce（打錯字不會變成不檢查）。
 * 憑證：每店一組通行碼（LOSS_STORE_PASSCODES，JSON：{"墨竹亭光復":"…"}；總部 LOSS_HQ_PASSCODE），
 *   手機輸入一次換到裝置憑證（店別＋簽發時間＋以該店通行碼簽章），之後每個請求帶在 req.auth。
 *   換掉某店通行碼＝那家店所有手機的憑證一起失效（手機掉了就換碼）。
 * 本機直連（e.clientIp 是 127.x／::1，＝營運系統代轉，它自己已做店別檢查）不受影響。
 * 通行碼與憑證絕不回傳、絕不寫進 log。 */

var AUTH_HQ = '*';                       // 總部憑證的店別值：可看、可作廢全部店
var AUTH_ACTIONS = { bootstrap: 1, saveItem: 1, addLoss: 1, voidLoss: 1, listLoss: 1 };
var AUTH_FAIL_MAX = 5;                   // 同一來源連錯 5 次
var AUTH_FAIL_SEC = 900;                 // 鎖 15 分鐘
var AUTH_CODE_MIN = 6;                   // 通行碼至少 6 字，太短視同沒設

var AUTH_MSG = {
  NO_TOKEN: '這支手機還沒啟用耗損登記：請重新整理頁面，選店別並輸入店裡的通行碼（還沒送出的資料都留在手機裡，啟用後會自動送出）',
  BAD_TOKEN: '這支手機的啟用已經失效（通行碼可能換過了）：請重新整理頁面，輸入店裡新的通行碼（還沒送出的資料都留在手機裡）',
  STORE_MISMATCH: '這筆是別家店的資料，這支手機只能登記自己那家店（資料還留在手機裡，請找主管處理）',
  VOID_OTHER: '這筆不是你們店的紀錄，不能作廢',
  BAD_CODE: '通行碼不對，請再確認一次（連錯 5 次要等 15 分鐘）',
  LOCKED: '通行碼輸入錯太多次，請 15 分鐘後再試',
  NOT_SET: '這家店還沒設定通行碼，請找主管',
  BAD_STORE: '請先選店別'
};

function authMode_() {
  var v = PropertiesService.getScriptProperties().getProperty('LOSS_AUTH_MODE');
  v = String(v === null || v === undefined ? '' : v).trim().toLowerCase();
  if (v === '' || v === 'off') return 'off';
  if (v === 'log') return 'log';
  return 'enforce';
}

/** {店別: 通行碼}；總部放在 '*'。設定壞掉或太短＝那家店不能啟用（不會變成誰都能進） */
function authCodes_() {
  var props = PropertiesService.getScriptProperties();
  var out = {};
  var raw = props.getProperty('LOSS_STORE_PASSCODES');
  if (raw) {
    var obj = null;
    try { obj = JSON.parse(raw); } catch (e) { console.warn('mztloss-auth LOSS_STORE_PASSCODES 不是 JSON（值不印）'); }
    if (obj && typeof obj === 'object' && !(obj instanceof Array)) {
      for (var k in obj) {
        if (!obj.hasOwnProperty(k) || k === AUTH_HQ) continue;
        if (typeof obj[k] === 'string' && obj[k].length >= AUTH_CODE_MIN) out[k] = obj[k];
      }
    }
  }
  var hq = props.getProperty('LOSS_HQ_PASSCODE');
  if (typeof hq === 'string' && hq.length >= AUTH_CODE_MIN) out[AUTH_HQ] = hq;
  return out;
}

function authHex_(bytes) {
  var s = '';
  for (var i = 0; i < bytes.length; i++) { var b = (bytes[i] + 256) % 256; s += (b < 16 ? '0' : '') + b.toString(16); }
  return s;
}

function authSha_(s) { return authHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s))); }

function authSign_(enc, issued, code) {
  return authHex_(Utilities.computeHmacSha256Signature('v1.' + enc + '.' + issued, 'mztloss-device|' + enc + '|' + code)).slice(0, 40);
}

function authIssue_(store, code) {
  var enc = encodeURIComponent(store);
  var issued = String(Math.floor(Date.now() / 1000));
  return 'v1.' + enc + '.' + issued + '.' + authSign_(enc, issued, code);
}

/** 驗憑證 → 店別（或 '*'）；不對＝null */
function authVerify_(token, codes) {
  var p = String(token).split('.');
  if (p.length !== 4 || p[0] !== 'v1' || !/^\d{1,12}$/.test(p[2]) || !/^[0-9a-f]{40}$/.test(p[3])) return null;
  var store;
  try { store = decodeURIComponent(p[1]); } catch (e) { return null; }
  if (!codes.hasOwnProperty(store)) return null;
  // 比雜湊而不是直接比字串，不讓比對時間透露簽章內容
  return authSha_(authSign_(p[1], p[2], codes[store])) === authSha_(p[3]) ? store : null;
}

function authIsLocal_(e) {
  var ip = e && typeof e.clientIp === 'string' ? e.clientIp.trim() : '';
  return /^127\./.test(ip) || ip === '::1' || /^::ffff:127\./i.test(ip);
}

/** 來源代號（log 與錯誤次數用）：只留雜湊前 8 碼，不記 IP */
function authSrc_(e) {
  var ip = e && typeof e.clientIp === 'string' ? e.clientIp.trim() : '';
  return ip ? authSha_('mztloss-src|' + ip).slice(0, 8) : 'noip';
}

function authErr_(code, msg) {
  var err = new Error(msg || AUTH_MSG[code] || code);
  err.authCode = code;
  return err;
}

function authClean_(v) { return String(v === undefined ? '-' : v).replace(/[\r\n\s]+/g, ' ').slice(0, 40); }

function authLog_(mode, action, reason, who, claimed) {
  console.log('mztloss-auth ' + (mode === 'enforce' ? 'blocked' : 'would-block') +
    ' action=' + authClean_(action) + ' reason=' + reason +
    ' device=' + authClean_(who.store || '-') + ' claimed=' + authClean_(claimed || '-') + ' src=' + who.src);
}

/** 找某筆紀錄的店別；找不到＝null */
function authStoreOfLoss_(id) {
  var sh = sheet_('loss', LOSS_COLS);
  var idx = headerIndex_(sh);
  var last = sh.getLastRow();
  if (last < 2) return null;
  var vals = sh.getRange(2, 1, last - 1, sh.getLastColumn()).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][idx['id']]) === String(id)) return String(vals[i][idx['店別']]);
  }
  return null;
}

/** 這個請求到了 enforce 會不會被擋：null＝放行；否則 {code, claimed} */
function authDeny_(req, who) {
  if (!who.hasToken) return { code: 'NO_TOKEN' };
  if (!who.store) return { code: 'BAD_TOKEN' };
  if (who.store === AUTH_HQ) return null;
  if (req.action === 'addLoss' && req.records && req.records.length) {
    for (var i = 0; i < req.records.length; i++) {
      var r = req.records[i];
      var s = r && r['店別'] !== undefined ? String(r['店別']) : '';
      if (s !== who.store) return { code: 'STORE_MISMATCH', claimed: s };
    }
  }
  if (req.action === 'voidLoss') {
    var owner = authStoreOfLoss_(req.id);
    if (owner !== null && owner !== who.store) return { code: 'VOID_OTHER', claimed: owner };
  }
  return null;
}

function actAuthLogin_(req, e, mode) {
  var src = authSrc_(e);
  var cache = CacheService.getScriptCache();
  var key = 'mztloss-authfail:' + src;
  var fails = Number(cache.get(key)) || 0;
  if (fails >= AUTH_FAIL_MAX) { console.log('mztloss-auth login-locked src=' + src); throw authErr_('LOCKED'); }
  var store = typeof req.store === 'string' ? req.store : '';
  if (!store) throw authErr_('BAD_STORE');
  var codes = authCodes_();
  if (!codes.hasOwnProperty(store)) { console.log('mztloss-auth login-not-set store=' + authClean_(store) + ' src=' + src); throw authErr_('NOT_SET'); }
  var code = typeof req.code === 'string' ? req.code.trim() : '';
  if (!code || authSha_(code) !== authSha_(codes[store])) {
    cache.put(key, String(fails + 1), AUTH_FAIL_SEC);
    console.log('mztloss-auth login-fail store=' + authClean_(store) + ' src=' + src + ' fails=' + (fails + 1));
    throw authErr_('BAD_CODE');
  }
  cache.remove(key);
  console.log('mztloss-auth login-ok store=' + authClean_(store) + ' src=' + src + ' mode=' + mode);
  return { token: authIssue_(store, codes[store]), store: store, mode: mode };
}

function handleAuth_(req, e, mode) {
  var a = req.action;
  if (a === 'authLogin') return actAuthLogin_(req, e, mode);
  if (!AUTH_ACTIONS.hasOwnProperty(a) || authIsLocal_(e)) return handleCore_(req);   // ping、不認得的 action、本機代轉：照舊
  var hasToken = typeof req.auth === 'string' && req.auth !== '';
  var who = { hasToken: hasToken, store: hasToken ? authVerify_(req.auth, authCodes_()) : null, src: authSrc_(e) };
  var deny = authDeny_(req, who);
  if (deny) {
    authLog_(mode, a, deny.code, who, deny.claimed);
    if (mode === 'enforce') throw authErr_(deny.code);
  }
  var out = handleCore_(req);
  if (a === 'bootstrap') out.auth = { mode: mode, store: who.store || '' };
  if (a === 'listLoss' && who.store && who.store !== AUTH_HQ) {
    var mine = [], others = 0;
    for (var i = 0; i < out.records.length; i++) {
      if (String(out.records[i]['店別']) === who.store) mine.push(out.records[i]); else others++;
    }
    if (others) {
      if (mode === 'enforce') out.records = mine;
      else authLog_(mode, a, 'OTHER_STORE_ROWS', who, others + ' rows');
    }
  }
  return out;
}

/* ---------- 入口 ---------- */

function handle_(req, e) {
  var mode = authMode_();
  if (mode === 'off') return handleCore_(req);
  return handleAuth_(req, e, mode);
}

function handleCore_(req) {
  switch (req.action) {
    case 'bootstrap': return actBootstrap_();
    case 'saveItem': return actSaveItem_(req.item);
    case 'addLoss': return actAddLoss_(req.records);
    case 'voidLoss': return actVoidLoss_(req.id);
    case 'listLoss': return actListLoss_(req.from, req.to);
    case 'ping': return { pong: true, serverTime: new Date().toISOString() };
    default: throw new Error('不認得的 action：' + req.action);
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// 錯誤回應：一般錯誤照舊 {ok:false, error}；登入檢查擋下的另帶 code（前端靠它開啟用畫面）
function errOut_(err) {
  var out = { ok: false, error: String(err && err.message || err) };
  if (err && err.authCode) out.code = err.authCode;
  return out;
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    return json_({ ok: true, data: handle_(req, e) });
  } catch (err) {
    return json_(errOut_(err));
  } finally {
    try { lock.releaseLock(); } catch (e2) { }
  }
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || 'ping';
    return json_({ ok: true, data: handle_({ action: action, from: e.parameter.from, to: e.parameter.to }, e) });
  } catch (err) {
    return json_(errOut_(err));
  }
}

/** 在編輯器手動跑一次就會建好試算表並回傳網址（部署前的煙霧測試） */
function setup() {
  var url = ss_().getUrl();
  Logger.log(url);
  return url;
}
