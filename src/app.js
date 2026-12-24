// 墨竹亭｜耗損登記表（光復／金山／六張犁／台中美村／內湖瑞光／台中文心 六店共用）
// 設計約束：金額只在 calc.makeRecord() 算一次；歷史金額永不重算；品項一律用「名稱」當 key。

// 六店共用同一個網址；實際店別存在各自手機的 localStorage（裝置綁定）
// 全部都是墨竹亭。店別值帶品牌前綴，匯出到試算表時一眼看得出是哪家公司。
var STORES = ['墨竹亭光復', '墨竹亭金山', '墨竹亭六張犁', '墨竹亭美村', '墨竹亭瑞光', '墨竹亭文心'];
// 顯示名稱帶縣市；STORES 的值是資料庫存的東西，改顯示名稱不要動到它
var STORE_LABEL = {
  '墨竹亭光復': '新竹光復店', '墨竹亭金山': '新竹金山店',
  '墨竹亭六張犁': '台北六張犁店', '墨竹亭美村': '台中美村店',
  '墨竹亭瑞光': '內湖瑞光店', '墨竹亭文心': '台中文心店'
};
var STORE_NAME = '墨竹亭光復';   // 預設值，開頁時由 localStorage 覆蓋

var CATEGORIES = ['肉類', '海鮮', '蔬菜', '豆製品・加工品', '乾貨・南北貨', '調味料', '飲品・酒水', '包材・耗材', '其他'];
var REASONS = ['報廢', '過期', '備料失誤', '客訴重做', '試菜', '盤點差異', '其他'];

/* ---------- calc：全部純函式，不碰 DOM ---------- */
var calc = (function () {

  function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }

  function ymd(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2);
  }

  // 格式：L-<YYYYMMDDHHmmss>-<8 碼小寫英數>　例：L-20260801143005-k3f9d2xa
  function newId(now) {
    var d = now || new Date();
    var t = '' + d.getFullYear() + pad(d.getMonth() + 1, 2) + pad(d.getDate(), 2) +
      pad(d.getHours(), 2) + pad(d.getMinutes(), 2) + pad(d.getSeconds(), 2);
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789', r = '';
    for (var i = 0; i < 8; i++) r += chars.charAt(Math.floor(Math.random() * chars.length));
    return 'L-' + t + '-' + r;
  }

  // 全專案唯一一處把耗損量乘上單位成本的地方
  function makeRecord(input, item, now) {
    var d = now || new Date();
    var qty = Number(input.耗損量);
    var cost = Number(item.單位成本);
    var amount = Math.round(qty * cost * 100) / 100;
    return {
      id: input.id || newId(d),
      日期: input.日期,
      店別: input.店別 || STORE_NAME,
      品類: input.品類 || item.品類,
      品名: item.品名,
      耗損量: qty,
      單位: item.單位,
      單位成本: cost,
      金額: amount,
      原因: input.原因,
      原因說明: input.原因 === '其他' ? (input.原因說明 || '') : '',   // 說明欄只屬於「其他」；改選別的原因時殘留的字不存
      備註: input.備註 || '',
      建立時間: d.toISOString(),
      作廢: false
    };
  }

  function inRange(rec, from, to) {
    if (from && rec.日期 < from) return false;
    if (to && rec.日期 > to) return false;
    return true;
  }

  function live(records, from, to, store) {
    var out = [];
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.作廢 === true) continue;
      if (!inRange(r, from, to)) continue;
      if (store && r.店別 !== store) continue;   // store 留空＝全部店
      out.push(r);
    }
    return out;
  }

  // 分組 key：空的一律歸「（未填）」。rank 與 summarize 共用，兩邊的寫法不會飄掉
  function bucket(v) { return v || '（未填）'; }

  // subField 給了就多算一層：每項掛一個「明細」陣列（同一函式遞迴，佔比是在該項內部的佔比）
  function rank(records, field, subField) {
    var map = {}, groups = {}, total = 0;
    for (var i = 0; i < records.length; i++) {
      var r = records[i], k = bucket(r[field]);
      if (!map[k]) { map[k] = { 名稱: k, 金額: 0, 筆數: 0 }; groups[k] = []; }
      map[k].金額 = Math.round((map[k].金額 + r.金額) * 100) / 100;
      map[k].筆數 += 1;
      if (subField) groups[k].push(r);
      total = Math.round((total + r.金額) * 100) / 100;
    }
    var list = [];
    for (var k2 in map) if (map.hasOwnProperty(k2)) list.push(map[k2]);
    list.sort(function (a, b) { return b.金額 - a.金額; });
    for (var j = 0; j < list.length; j++) {
      list[j].佔比 = total ? Math.round(list[j].金額 / total * 1000) / 10 : 0;
      if (subField) list[j].明細 = rank(groups[list[j].名稱], subField);
    }
    return list;
  }

  // 現場填的「原因說明」去重計數：同一句話出現幾次就是幾筆，多的排前面，同樣多照先出現的順序
  function notes(records) {
    var map = {}, list = [];
    for (var i = 0; i < records.length; i++) {
      var t = String(records[i].原因說明 || '').trim();
      if (!t) continue;
      if (!map[t]) { map[t] = { 說明: t, 筆數: 0, 順序: list.length }; list.push(map[t]); }
      map[t].筆數 += 1;
    }
    list.sort(function (a, b) { return b.筆數 - a.筆數 || a.順序 - b.順序; });
    return list.map(function (x) { return { 說明: x.說明, 筆數: x.筆數 }; });
  }

  // 子清單只列前 n 項，尾巴收成一列「其餘」（用「其餘」欄位當標記，畫面才分得出它不是真品項）。
  // 只做加總與四捨五入，不回頭重算金額。佔比照 rank 的算法（rest/total）——
  // 把尾巴各項已四捨五入的佔比相加會飄，項數多的時候差得出來。
  function topN(list, n) {
    if (!list || list.length <= n) return list || [];
    var total = 0, rest = 0, cnt = 0, i;
    for (i = 0; i < list.length; i++) total = Math.round((total + list[i].金額) * 100) / 100;
    for (i = n; i < list.length; i++) {
      rest = Math.round((rest + list[i].金額) * 100) / 100;
      cnt += list[i].筆數;
    }
    return list.slice(0, n).concat([{
      其餘: list.length - n,
      金額: rest,
      筆數: cnt,
      佔比: total ? Math.round(rest / total * 1000) / 10 : 0
    }]);
  }

  function daily(records, from, to) {
    var map = {};
    for (var i = 0; i < records.length; i++) {
      map[records[i].日期] = Math.round(((map[records[i].日期] || 0) + records[i].金額) * 100) / 100;
    }
    var out = [], cur = new Date(from + 'T00:00:00'), end = new Date(to + 'T00:00:00');
    while (cur <= end) {
      var key = ymd(cur);
      out.push({ 日期: key, 金額: map[key] || 0 });
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  }

  // 統計一律直接加總每筆存下的「金額」，不回頭查成本表重算
  function summarize(records, from, to, store) {
    var rows = live(records, from, to, store), total = 0;
    for (var i = 0; i < rows.length; i++) total = Math.round((total + rows[i].金額) * 100) / 100;

    // 三張排行都再拆一層（統計頁點得開）：品類→品名、品名→原因、原因→品名
    var byCat = rank(rows, '品類', '品名');
    var byItem = rank(rows, '品名', '原因');
    var byReason = rank(rows, '原因', '品名');

    // 只有「其他」有說明欄（登記頁選其他才會出現、而且必填），別的原因就算殘留文字也不顯示。
    // 說明永遠住在「某品名 × 其他」這一格：按品名掛在子層的「其他」，
    // 按原因掛在「其他」底下的每個品名；按品類不掛——那層混了所有原因，
    // 掛上去會讓人以為整個品類都是這個原因。
    var others = rows.filter(function (r) { return r.原因 === '其他'; });
    function notesOf(item) {
      return notes(others.filter(function (r) { return bucket(r.品名) === item; }));
    }
    byItem.forEach(function (it) {
      it.明細.forEach(function (m) { if (m.名稱 === '其他') m.說明 = notesOf(it.名稱); });
    });
    byReason.forEach(function (rs) {
      if (rs.名稱 !== '其他') return;
      rs.明細.forEach(function (m) { m.說明 = notesOf(m.名稱); });
    });

    return {
      總金額: total,
      筆數: rows.length,
      按品類: byCat,
      按品名: byItem,
      按原因: byReason,
      每日: (from && to) ? daily(rows, from, to) : []
    };
  }

  function dateRange(kind, todayStr) {
    var t = new Date(todayStr + 'T00:00:00');
    if (kind === 'today') return { from: todayStr, to: todayStr };
    if (kind === 'week') {
      var wd = (t.getDay() + 6) % 7; // 週一為第一天
      var s = new Date(t); s.setDate(t.getDate() - wd);
      return { from: ymd(s), to: todayStr };
    }
    if (kind === 'month') {
      return { from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: todayStr };
    }
    return { from: todayStr, to: todayStr };
  }

  function shift(dateStr, n) {
    var x = new Date(dateStr + 'T00:00:00');
    x.setDate(x.getDate() + n);
    return ymd(x);
  }

  function days(from, to) {
    return Math.round((new Date(to + 'T00:00:00') - new Date(from + 'T00:00:00')) / 86400000) + 1;
  }

  // 上一個同樣長度的期間（本期 vs 上期用）
  function prevRange(from, to) {
    var len = days(from, to);
    var pTo = shift(from, -1);
    return { from: shift(pTo, -(len - 1)), to: pTo };
  }

  var CSV_COLS = ['id', '日期', '店別', '品類', '品名', '耗損量', '單位', '單位成本', '金額', '原因', '原因說明', '備註', '建立時間'];

  function csv(records) {
    function esc(v) {
      v = (v === undefined || v === null) ? '' : String(v);
      return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    var lines = [CSV_COLS.join(',')];
    for (var i = 0; i < records.length; i++) {
      var row = [];
      for (var j = 0; j < CSV_COLS.length; j++) row.push(esc(records[i][CSV_COLS[j]]));
      lines.push(row.join(','));
    }
    return '﻿' + lines.join('\r\n');   // BOM：Excel 開才不亂碼
  }

  function money(n) {
    var v = Math.round(Number(n) * 100) / 100;
    return '$' + v.toLocaleString('zh-TW', { maximumFractionDigits: 2 });
  }

  return {
    ymd: ymd, newId: newId, makeRecord: makeRecord, live: live, STORES: STORES,
    rank: rank, notes: notes, topN: topN, daily: daily, summarize: summarize, dateRange: dateRange, money: money,
    shift: shift, days: days, prevRange: prevRange, csv: csv, CSV_COLS: CSV_COLS
  };
})();

/* ---------- auth：登入與店別檢查（2026-12-24）的判斷，全部純函式 ----------
 * 開關在後端（mini 的 LOSS_AUTH_MODE）；前端只看 bootstrap 回的 auth 欄：
 * 沒有＝off，畫面與送出的內容跟以前一模一樣（手機也不會有憑證可帶）。 */
var AUTH_HQ = '*';
var auth = (function () {
  function modeOf(data) {
    var m = data && data.auth && data.auth.mode;
    return m === 'log' || m === 'enforce' ? m : 'off';
  }
  // 有憑證才多帶 auth 欄；沒有就原物件照送
  function withToken(payload, token) {
    if (!token) return payload;
    var out = {};
    for (var k in payload) if (payload.hasOwnProperty(k)) out[k] = payload[k];
    out.auth = token;
    return out;
  }
  // 換成 target 店之前：待送佇列裡有幾筆是別家店的（那些換店後會被擋）。總部＝都能送
  function conflicts(queue, records, target) {
    var n = 0, first = '';
    if (target === AUTH_HQ) return { n: 0, store: '' };
    var storeOf = {};
    (records || []).forEach(function (r) { storeOf[r.id] = r.店別; });
    (queue || []).forEach(function (job) {
      var s = job.kind === 'loss' ? (job.rec && job.rec.店別) : job.kind === 'void' ? storeOf[job.id] : undefined;
      if (s !== undefined && s !== target) { n++; if (!first) first = s; }
    });
    return { n: n, store: first };
  }
  // 統計頁「看哪一家店」：enforce 時一般門市只看得到自己（後端也只回自己的）；其餘照舊＝全部＋各店
  function storeChoices(mode, tokenStore, stores) {
    if (mode === 'enforce' && tokenStore && tokenStore !== AUTH_HQ) return [tokenStore];
    return [''].concat(stores);
  }
  // 這個錯誤是不是「要（重新）啟用」
  function needsLogin(code) { return code === 'NO_TOKEN' || code === 'BAD_TOKEN'; }
  // 要不要刪手機上的憑證：只有 BAD_TOKEN（後端設定正常、這張憑證確定不對）才刪；
  // CONFIG_BROKEN（後端設定有問題）、網路錯誤、伺服器錯誤、其他代碼一律不刪（2026-12-24 第二輪）
  function dropsToken(code) { return code === 'BAD_TOKEN'; }
  // 開頁 bootstrap 回的 auth 欄 → {drop 刪憑證, ask 開啟用畫面, config 後端設定有問題}
  function bootVerdict(a, hasToken) {
    var st = a && a.token, who = (a && a.store) || '';
    if (st === 'config') return { drop: false, ask: false, config: true };   // 輸碼也沒用，等主管修好；憑證留著
    if (st === 'bad') return { drop: !!hasToken, ask: true, config: false };
    return { drop: false, ask: !who, config: false };                           // ok／none／沒給：沒有店別才開啟用畫面，不刪
  }
  // 送佇列時被這兩種擋下：移到「被擋清單」、接著送後面的；其他失敗（網路、伺服器、還沒啟用、設定有問題）留在原地等重送
  function parks(code) { return code === 'STORE_MISMATCH' || code === 'VOID_OTHER'; }
  function parkEntry(job, err, at) { return { job: job, code: err && err.code, msg: String((err && err.message) || ''), at: at }; }
  // 被擋清單 → 同步列文字（沒有被擋的＝空字串）
  function blockedText(blocked) {
    if (!blocked || !blocked.length) return '';
    var mis = 0, voids = 0, voided = 0;
    blocked.forEach(function (b) {
      if (b && b.code === 'VOID_OTHER') voids++; else mis++;
      if (b && b.job && b.job.kind === 'loss' && b.job.rec && b.job.rec.作廢 === true) voided++;
    });
    var why = [];
    if (mis) why.push(mis + ' 筆是別家店的資料');
    if (voids) why.push(voids + ' 筆要作廢的不是本店紀錄');
    return '有 ' + blocked.length + ' 筆被擋下沒送出（' + why.join('、') + '）' +
      (voided ? '，其中 ' + voided + ' 筆已作廢（放行後仍是作廢）' : '') + '，資料都還在手機裡，請找主管';
  }
  // 第三輪 A-1：送完一筆只移掉「剛送的那一筆」（依身分找），不是移掉排第一的；找不到就什麼都不動
  function drop(list, job) {
    var k = list ? list.indexOf(job) : -1;
    if (k >= 0) list.splice(k, 1);
    return k >= 0;
  }
  // 第三輪 A-2：手機上已作廢的紀錄，被擋清單裡它的登記也標成作廢（放行時以作廢送出，不會變回有效）。回傳改了幾筆
  function markVoided(blocked, records) {
    var voided = {}, n = 0;
    (records || []).forEach(function (r) { if (r && r.作廢 === true) voided[r.id] = true; });
    (blocked || []).forEach(function (b) {
      var rec = b && b.job && b.job.kind === 'loss' && b.job.rec;
      if (rec && voided[rec.id] && rec.作廢 !== true) { rec.作廢 = true; n++; }
    });
    return n;
  }
  // 再試一次／重新啟用成功：被擋的照原本順序放回佇列最前面；還是被擋就會再移回被擋清單（不會刪任何一筆）
  function unpark(pending, blocked) { return (blocked || []).map(function (b) { return b.job; }).concat(pending || []); }
  return { modeOf: modeOf, withToken: withToken, conflicts: conflicts, storeChoices: storeChoices, needsLogin: needsLogin,
    dropsToken: dropsToken, bootVerdict: bootVerdict, parks: parks, parkEntry: parkEntry, blockedText: blockedText, unpark: unpark,
    drop: drop, markVoided: markVoided };
})();

/* ---------- view：把資料組成畫面用的 HTML（第三輪 D，2026-12-24） ----------
 * 品名、品類、單位、原因、原因說明、耗損量、排行名稱都是使用者輸入或後端回傳的文字：一律先 esc() 再接進 HTML。
 * esc() 只換 & < > " ' 五個字元；一般文字（沒有這五個字元）組出來的 HTML 跟以前一個字都不差（String(undefined) 也照舊是 "undefined"）。 */
function esc(v) {
  return String(v).replace(/[&<>"']/g, function (c) {
    return c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;';
  });
}
var view = {
  // 登記頁：品名自動完成的一列
  acItem: function (it) {
    return '<span>' + esc(it.品名) + '</span><small>' + esc(it.品類) + ' · ' + esc(calc.money(it.單位成本)) + '/' + esc(it.單位) + '</small>';
  },
  // 登記頁：「今天這幾筆」的一列（作廢鈕另外用 DOM 做）
  todayMain: function (r) {
    return '<div class="rec-name">' + esc(r.品名) + '</div>' +
      '<div class="rec-sub">' + esc(r.耗損量) + ' ' + esc(r.單位) + ' · ' + esc(r.原因) +
      (r.原因說明 ? '（' + esc(r.原因說明) + '）' : '') + '</div>';
  },
  // 成本設定頁：品項的一列
  costMain: function (it) {
    return '<div class="rec-name">' + esc(it.品名) + (it.停用 ? ' <span class="tag tag-off">已停用</span>' : '') + '</div>' +
      '<div class="rec-sub"><span class="tag">' + esc(it.品類) + '</span>' + esc(calc.money(it.單位成本)) + ' / ' + esc(it.單位) + '</div>';
  },
  // 統計頁：展開後下一層的一列（x.其餘＝「其餘 N 項」那列）
  subRankItem: function (x) {
    var rest = !!x.其餘;
    return '<div class="r-top"><span class="r-name">' + (rest ? '其餘 ' + esc(x.其餘) + ' 項' : esc(x.名稱)) + '</span><span class="r-amt">' + esc(calc.money(x.金額)) + '</span></div>' +
      '<div class="r-sub">' + esc(x.佔比) + '%　' + esc(x.筆數) + ' 筆</div>';
  },
  // 統計頁：排行的一列（條狀圖寬度是算出來的數字）
  rankBody: function (r, top, canOpen, subLabel) {
    return '<div class="r-top"><span class="r-name">' + esc(r.名稱) + '</span><span class="r-amt">' + esc(calc.money(r.金額)) + '</span></div>' +
      '<div class="r-sub">' + esc(r.佔比) + '%　' + esc(r.筆數) + ' 筆' +
      (canOpen ? '<span class="r-hint">' + esc(r.明細.length) + ' 個' + esc(subLabel) + '</span>' : '') + '</div>' +
      '<div class="r-bar"><i style="width:' + (top ? Math.max(2, r.金額 / top * 100) : 0) + '%"></i></div>';
  },
  // 統計頁：「顯示全部 N 項」
  moreButton: function (n) { return '<button type="button" class="more">顯示全部 ' + esc(n) + ' 項</button>'; }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { calc: calc, auth: auth, AUTH_HQ: AUTH_HQ, CATEGORIES: CATEGORIES, REASONS: REASONS,
    STORE_NAME: STORE_NAME, STORES: STORES, STORE_LABEL: STORE_LABEL, esc: esc, view: view };
}

/* ---------- 雲端設定 ---------- */
// Mac mini Funnel 後端（/mztloss/api）。改了要重 build。
var API_URL = 'https://dingzhaoyuandemac-mini.tailc27c34.ts.net/mztloss/api';
var SYNC_DAYS = 120;   // 開頁時抓回最近幾天的紀錄

/* ---------- store：localStorage（雲端的快取＋待送佇列） ---------- */
var store = {
  K_ITEMS: 'mztloss.items',
  K_LOSS: 'mztloss.loss',
  K_QUEUE: 'mztloss.queue',
  K_STORE: 'mztloss.store',
  read: function (k) {
    try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; }
  },
  write: function (k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
  },
  items: function () { return store.read(store.K_ITEMS); },
  saveItems: function (v) { return store.write(store.K_ITEMS, v); },
  loss: function () { return store.read(store.K_LOSS); },
  saveLoss: function (v) { return store.write(store.K_LOSS, v); },
  queue: function () { return store.read(store.K_QUEUE); },
  saveQueue: function (v) { return store.write(store.K_QUEUE, v); },
  curStore: function () { try { return localStorage.getItem(store.K_STORE) || ''; } catch (e) { return ''; } },
  setStore: function (v) { try { localStorage.setItem(store.K_STORE, v); return true; } catch (e) { return false; } },
  // 裝置憑證（只在後端開了 log／enforce 之後才會有）
  K_AUTH: 'mztloss.auth',
  K_AUTH_STORE: 'mztloss.authStore',
  K_AUTH_MODE: 'mztloss.authMode',
  get: function (k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
  // 被店別檢查擋下的待送（STORE_MISMATCH／VOID_OTHER）：不刪，等主管處理或重新啟用後再送（只有後端開了 enforce 才會有）
  K_BLOCKED: 'mztloss.blocked',
  blocked: function () { return store.read(store.K_BLOCKED); },
  saveBlocked: function (v) { return store.write(store.K_BLOCKED, v); },
  set: function (k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); return true; } catch (e) { return false; } }
};

/* ---------- api：只負責送出與取回，不做任何計算 ---------- */
var api = {
  // once（第三輪 A-3）：這一次改帶這張憑證（主管放行用的總部憑證，只在記憶體裡）；沒給＝照舊帶手機上存的
  post: function (payload, once) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; reject(new Error('連線逾時')); }
      }, 20000);
      fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },  // 用 text/plain 避開 CORS 預檢
        body: JSON.stringify(auth.withToken(payload, once || store.get(store.K_AUTH)))   // 沒憑證＝原樣送
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (done) return;
        done = true; clearTimeout(timer);
        if (j && j.ok) resolve(j.data);
        else {
          var code = (j && j.error) || '伺服器錯誤';
          // 搬家／維護中的回應：不顯示原始碼，工作留在待送佇列（只有成功才 shift）
          if (code === 'MOVED' || code === 'READONLY') code = '系統搬家中，這筆先存在手機，稍後自動送出';
          var err = new Error(code);
          if (j && j.code) err.code = j.code;                  // 登入檢查擋下的（NO_TOKEN／BAD_TOKEN／STORE_MISMATCH…）
          if (j && auth.needsLogin(j.code) && api.onLoginNeeded && !once) api.onLoginNeeded(j.code);   // 借用的憑證被擋：不動手機上的
          reject(err);
        }
      }).catch(function (err) {
        if (done) return;
        done = true; clearTimeout(timer);
        reject(err);
      });
    });
  }
};

/* ---------- UI ---------- */
if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', function () {

  var $ = function (id) { return document.getElementById(id); };
  var items = store.items();
  var records = store.loss();
  var pending = store.queue();   // 還沒送上雲端的動作
  var blocked = store.blocked(); // 被店別檢查擋下、移到旁邊的動作（off 時永遠是空的）
  var picked = null;      // 目前選中的成本表品項
  var newMode = false;    // 打了成本表沒有的品名
  var editingName = null; // 成本設定頁正在編輯哪一筆

  function toast(msg, bad) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (bad ? ' bad' : '');
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.hidden = true; }, 2200);
  }

  /* --- 店別：裝置綁定，一支手機記一家店 --- */
  function applyStore(name) {
    STORE_NAME = name;
    store.setStore(name);
    document.querySelector('.store').textContent = '墨竹亭 · ' + (STORE_LABEL[name] || name);
    var cur = $('cur-store');
    if (cur) cur.textContent = STORE_LABEL[name] || name;
    rankOpen = {};   // 成本設定頁換門市不會觸發 s-store 的 change，這條路要自己清
  }

  var pickKind = '';   // 選店畫面目前是哪一種：'store'＝照舊選店、'auth'＝啟用
  function askStore(force) {
    pickKind = 'store';
    var box = $('pick-list');
    box.innerHTML = '';
    STORES.forEach(function (name) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = STORE_LABEL[name];
      b.addEventListener('click', function () {
        applyStore(name);
        $('store-pick').hidden = true;
        renderToday();
        fillStoreSelect();
        if (force) toast('已改成 ' + STORE_LABEL[name]);
      });
      box.appendChild(b);
    });
    $('store-pick').hidden = false;
  }

  // 只在開頁與換店時呼叫；一律把統計頁重設成「本店」，
  // 不保留舊值——換了店卻還在看前一家的數字最容易誤判。
  function fillStoreSelect() {
    var el = $('s-store');
    if (!el) return;
    el.innerHTML = '';
    auth.storeChoices(authMode, store.get(store.K_AUTH_STORE), STORES).forEach(function (name) {
      var o = document.createElement('option');
      o.value = name; o.textContent = name === '' ? '全部門市' : STORE_LABEL[name];
      el.appendChild(o);
    });
    el.value = STORE_NAME;              // 預設看自己這家店
  }

  /* --- 啟用（只有後端開了 log／enforce 才會出現；off 時這整段不會被呼叫） --- */
  var authMode = store.get(store.K_AUTH_MODE) || 'off';
  var PICK_HINT = '選一次就好，之後不會再問。要改可以到「成本設定」頁。';

  function setAuthMode(m) {
    if (m === authMode) return;
    authMode = m;
    store.set(store.K_AUTH_MODE, m === 'off' ? '' : m);
    fillStoreSelect();
  }

  function authMsg(text) {
    var el = $('auth-msg');
    el.textContent = text || '';
    el.hidden = !text;
  }

  // cancellable：log 模式（還沒強制）或手機已經啟用過（只是想換店）可以按「先跳過／取消」
  function askAuth(cancellable) {
    pickKind = 'auth';
    var box = $('pick-list');
    box.innerHTML = '';
    $('auth-box').hidden = true;
    authMsg('');
    document.querySelector('#store-pick .pick-box > p').textContent = '選店別，再輸入店裡的通行碼。每支手機只要做一次。';
    STORES.concat([AUTH_HQ]).forEach(function (name) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = name === AUTH_HQ ? '總部（主管用）' : STORE_LABEL[name];
      b.addEventListener('click', function () {
        var c = auth.conflicts(pending, records, name);
        if (c.n) return authMsg('這支手機還有 ' + c.n + ' 筆「' + (STORE_LABEL[c.store] || c.store) + '」的資料沒送出：請先用那家店的通行碼啟用、送完再換店。');
        authMsg('');
        box.hidden = true;
        $('auth-box').hidden = false;
        $('auth-box').dataset.store = name;
        $('auth-for').textContent = (name === AUTH_HQ ? '總部' : STORE_LABEL[name]) + '的通行碼';
        $('auth-code').value = '';
        $('auth-code').focus();
      });
      box.appendChild(b);
    });
    box.hidden = false;
    var skip = $('auth-skip');
    skip.hidden = !cancellable;
    skip.textContent = store.get(store.K_AUTH) ? '取消' : '先跳過，之後再說';
    $('store-pick').hidden = false;
  }

  function closePick() {
    $('store-pick').hidden = true;
    $('auth-box').hidden = true;
    $('auth-skip').hidden = true;
    $('pick-list').hidden = false;
    authMsg('');
    document.querySelector('#store-pick .pick-box > p').textContent = PICK_HINT;
  }

  var authBusy = false;
  function doLogin() {
    if (authBusy) return;
    var name = $('auth-box').dataset.store;
    var code = $('auth-code').value.trim();
    if (!code) return authMsg('請輸入通行碼');
    authBusy = true;
    $('auth-go').textContent = '啟用中…';
    api.post({ action: 'authLogin', store: name, code: code }).then(function (d) {
      authBusy = false;
      $('auth-go').textContent = '啟用這支手機';
      $('auth-code').value = '';
      if (d.store === AUTH_HQ && blocked.length) {   // 第三輪 A-3：有被擋的資料時輸總部碼＝主管放行：總部憑證只用來送被擋的這幾筆，不存進手機，身分不變
        if (d.mode) setAuthMode(d.mode);
        closePick();
        releaseBlocked(d.token);
        return;
      }
      store.set(store.K_AUTH, d.token);
      store.set(store.K_AUTH_STORE, d.store);
      if (d.mode) setAuthMode(d.mode);
      if (blocked.length) {   // 換了身分：被擋的放回佇列再送一次（boot 最後會 flush）
        pending = auth.unpark(pending, blocked); blocked = [];
        store.saveQueue(pending); store.saveBlocked(blocked);
      }
      closePick();
      if (d.store === AUTH_HQ) { askStore(true); toast('已用總部身分啟用'); }   // 總部：再選這支手機平常記哪一家
      else { applyStore(d.store); renderToday(); fillStoreSelect(); toast('已啟用：' + (STORE_LABEL[d.store] || d.store)); }
      boot();
    }).catch(function (err) {
      authBusy = false;
      $('auth-go').textContent = '啟用這支手機';
      authMsg(err.message || '沒連上雲端，請再試一次');
    });
  }

  // 任何一個請求被「還沒啟用／啟用失效」擋下：記住後端已經在擋，開啟用畫面
  api.onLoginNeeded = function (code) {
    if (auth.dropsToken(code)) { store.set(store.K_AUTH, ''); store.set(store.K_AUTH_STORE, ''); }
    setAuthMode('enforce');
    if ($('store-pick').hidden || pickKind !== 'auth' || $('auth-skip').hidden === false) askAuth(false);
  };

  /* --- 同步：待送佇列 --- */
  var flushing = false;
  var okTimer = null;
  var syncFailed = false;   // 開頁沒抓到雲端資料：畫面上是這支裝置的舊快取
  var booting = false;      // 正在重新連線

  function syncUI(justSynced) {
    var bar = $('sync');
    var btn = $('sync-btn');
    var btxt = auth.blockedText(blocked);   // off 時永遠是空字串
    if (pending.length) {
      bar.hidden = false;
      bar.className = 'sync';
      btn.textContent = '立即重送';
      $('sync-text').textContent = '有 ' + pending.length + ' 筆還沒上傳' + (flushing ? '，上傳中…' : '') + (btxt ? '；另' + btxt : '');
      return;
    }
    // 沒抓到雲端資料一定要說出來——安靜地顯示舊快取，現場會以為別人登記的不見了
    if (syncFailed) {
      bar.hidden = false;
      bar.className = 'sync bad';
      btn.textContent = booting ? '連線中…' : '重新連線';
      $('sync-text').textContent = '沒連上雲端，畫面是舊資料';
      return;
    }
    if (btxt) {
      bar.hidden = false;
      bar.className = 'sync bad';
      btn.textContent = '再試一次';
      $('sync-text').textContent = btxt;
      return;
    }
    if (justSynced) {
      bar.hidden = false;
      bar.className = 'sync ok';
      $('sync-text').textContent = '已全部上傳到雲端';
      clearTimeout(okTimer);
      okTimer = setTimeout(function () { bar.hidden = true; bar.className = 'sync'; }, 2500);
      return;
    }
    bar.hidden = true;
    bar.className = 'sync';   // 收起來時把狀態色歸位，下次不會閃出上一次的紅／綠
  }

  function enqueue(job) {
    pending.push(job);
    store.saveQueue(pending);
    syncUI();
    flush(true);
  }

  function flush(silent) {
    if (flushing || !pending.length) { syncUI(); return Promise.resolve(); }
    flushing = true;
    syncUI();
    var job = pending[0];
    var p = api.post(jobPayload(job));

    return p.then(function () {
      auth.drop(pending, job);            // 只有真的成功才移除；移的是剛送出的這一筆（第三輪 A-1：送出途中佇列可能被重排）
      store.saveQueue(pending);
      flushing = false;
      if (pending.length) return flush(silent);
      syncUI(true);
    }).catch(function (err) {
      flushing = false;
      if (auth.parks(err && err.code)) {   // 別家店的資料／不是本店的作廢：移到被擋清單，後面本店的繼續送
        var had = auth.drop(pending, job);  // 依身分移（第三輪 A-1）；萬一已不在佇列，只要被擋清單裡也沒有就照樣收進來，一筆都不丟
        if (had || !blocked.some(function (b) { return b.job === job; })) blocked.push(auth.parkEntry(job, err, new Date().toISOString()));
        auth.markVoided(blocked, records);  // 第三輪 A-2：手機上已作廢的，被擋的登記也標作廢
        store.saveBlocked(blocked);         // 先存被擋清單再存佇列：中途當掉頂多重送一次（id 防重），不會少一筆
        store.saveQueue(pending);
        if (!silent) toast('有 1 筆被擋下、先移到旁邊：' + err.message, true);
        if (pending.length) return flush(silent);
        syncUI();
        return;
      }
      syncUI();
      if (!silent) toast('上傳失敗：' + err.message, true);
    });
  }

  function jobPayload(job) {
    if (job.kind === 'loss') return { action: 'addLoss', records: [job.rec] };
    if (job.kind === 'void') return { action: 'voidLoss', id: job.id };
    return { action: 'saveItem', item: job.item };
  }

  // 第三輪 A-3：主管用總部碼放行。被擋清單照順序一筆一筆用借來的總部憑證送；成功的才移掉，沒送成的留在清單（一筆都不刪）。
  // 不碰待送佇列（那邊照舊用手機自己的憑證送），也不存總部憑證：放完手機還是原本那家店，看得到的範圍跟放行前一樣。
  var releasing = false;
  function releaseBlocked(hqToken) {
    if (releasing) return;
    releasing = true;
    auth.markVoided(blocked, records);   // 作廢過的以作廢送出（A-2）
    store.saveBlocked(blocked);
    var list = blocked.slice(), sent = 0, left = 0;
    function step(i) {
      if (i >= list.length) return Promise.resolve();
      var b = list[i];
      return api.post(jobPayload(b.job), hqToken).then(function () {
        auth.drop(blocked, b); sent++;
        store.saveBlocked(blocked);
      }, function () { left++; }).then(function () { return step(i + 1); });
    }
    syncUI();
    return step(0).then(function () {
      releasing = false;
      var who = store.get(store.K_AUTH_STORE);
      var me = who === AUTH_HQ ? '總部' : who ? (STORE_LABEL[who] || who) : '還沒啟用';
      syncUI();
      if (left) toast('用總部碼送出 ' + sent + ' 筆，' + left + ' 筆沒送成（還在被擋清單，資料都在手機裡）', true);
      else toast('已用總部碼送出被擋的 ' + sent + ' 筆；這支手機仍是「' + me + '」');
      boot();
    });
  }

  $('sync-btn').addEventListener('click', function () {
    if (syncFailed) { if (!booting) boot(); return; }
    if (!pending.length && blocked.length) {   // 只剩被擋的：放回佇列再送一次（還是被擋就再移回來）
      pending = auth.unpark(pending, blocked); blocked = [];
      store.saveQueue(pending); store.saveBlocked(blocked);
    }
    flush(false);
  });
  window.addEventListener('online', function () { if (syncFailed) boot(); else flush(true); });

  /* --- 開頁：先用快取畫面，再跟雲端對齊 --- */
  function boot() {
    if (booting) return;
    booting = true;
    syncUI();
    api.post({ action: 'bootstrap' }).then(function (d) {
      var m = auth.modeOf(d);
      setAuthMode(m);
      if (m === 'off' && pickKind === 'auth' && !$('store-pick').hidden) {   // 後端關回 off：收掉啟用畫面，回到照舊
        closePick();
        if (STORES.indexOf(store.curStore()) < 0) askStore(false);
      }
      if (m !== 'off') {
        var who = d.auth.store || '';
        var v = auth.bootVerdict(d.auth, !!store.get(store.K_AUTH));
        if (v.drop) { store.set(store.K_AUTH, ''); store.set(store.K_AUTH_STORE, ''); }   // 後端確定這張憑證無效才刪
        if (who && who !== AUTH_HQ && who !== STORE_NAME) { applyStore(who); fillStoreSelect(); renderToday(); }    // 店別以憑證為準
        if (v.ask && $('store-pick').hidden) askAuth(m === 'log');
        else if (m === 'log' && pickKind === 'auth' && !$('store-pick').hidden && $('auth-skip').hidden) {
          // 第三輪 E：開頁時照手機記住的舊模式（enforce）畫了不能跳過的啟用畫面，後端其實已退回 log：補上「先跳過」，log 不擋任何手機
          $('auth-skip').hidden = false;
          $('auth-skip').textContent = store.get(store.K_AUTH) ? '取消' : '先跳過，之後再說';
        }
        if (v.config) toast('耗損登記的系統設定有問題（不是手機的問題），手機上的啟用與資料都留著，請稍後再試', true);
      }
      items = d.items || [];
      store.saveItems(items);
      renderCost();
      var to = calc.ymd(new Date());
      return api.post({ action: 'listLoss', from: calc.shift(to, -SYNC_DAYS), to: to });
    }).then(function (d) {
      var seen = {};
      (d.records || []).forEach(function (r) { seen[r.id] = true; });
      var localOnly = records.filter(function (r) { return !seen[r.id]; });   // 還沒上傳的別被蓋掉
      records = (d.records || []).concat(localOnly);
      store.saveLoss(records);
      renderToday();
      if (document.querySelector('.page.is-on').id === 'page-stat') renderStat();
      syncFailed = false; booting = false;
      syncUI();
    }).catch(function (err) {
      // 離線、逾時或後端還沒授權：本機快取照用，但畫面要講明白這不是最新的
      syncFailed = true; booting = false;
      syncUI();
      if (err && err.code === 'CONFIG_BROKEN') toast(err.message, true);   // 設定有問題：講明白不是手機的錯（憑證沒刪）
    });
    flush(true);
  }

  function fillSelect(el, list, placeholder) {
    el.innerHTML = '';
    if (placeholder) {
      var o = document.createElement('option');
      o.value = ''; o.textContent = placeholder; o.disabled = true; o.selected = true;
      el.appendChild(o);
    }
    list.forEach(function (v) {
      var op = document.createElement('option');
      op.value = v; op.textContent = v;
      el.appendChild(op);
    });
  }

  function findItem(name) {
    for (var i = 0; i < items.length; i++) if (items[i].品名 === name) return items[i];
    return null;
  }

  /* --- 分頁切換 --- */
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (btn) {
    btn.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) { b.classList.remove('is-on'); });
      Array.prototype.forEach.call(document.querySelectorAll('.page'), function (p) { p.classList.remove('is-on'); });
      btn.classList.add('is-on');
      $('page-' + btn.dataset.tab).classList.add('is-on');
      document.body.dataset.page = btn.dataset.tab;   // 換色靠這一行
      if (btn.dataset.tab === 'stat') renderStat();
      window.scrollTo(0, 0);
    });
  });

  /* --- 登記頁 --- */
  fillSelect($('f-cat'), CATEGORIES, '選品類');
  fillSelect($('f-reason'), REASONS, '選原因');
  fillSelect($('c-cat'), CATEGORIES, '選品類');
  $('f-date').value = calc.ymd(new Date());

  function setNewMode(on) {
    newMode = on;
    $('f-unit').readOnly = !on;
    $('f-cost').readOnly = !on;
    $('f-unit').placeholder = on ? '包' : '—';
    $('f-cost').placeholder = on ? '單價' : '—';
    $('f-newhint').hidden = !on;
  }

  function applyItem(it) {
    picked = it;
    setNewMode(false);
    $('f-cat').value = it.品類;
    $('f-unit').value = it.單位;
    $('f-cost').value = it.單位成本;
    calcAmount();
  }

  function clearPicked() {
    picked = null;
    $('f-unit').value = '';
    $('f-cost').value = '';
    calcAmount();
  }

  function calcAmount() {
    var qty = Number($('f-qty').value);
    var cost = Number($('f-cost').value);
    var amt = (qty > 0 && cost > 0) ? Math.round(qty * cost * 100) / 100 : 0;
    $('f-amount').textContent = calc.money(amt);
  }

  function closeAc() { $('ac-list').hidden = true; $('ac-list').innerHTML = ''; }

  $('f-name').addEventListener('input', function () {
    var q = this.value.trim();
    var exact = findItem(q);
    if (exact && !exact.停用) { applyItem(exact); } else { clearPicked(); }
    if (!q) { closeAc(); setNewMode(false); return; }

    var hits = items.filter(function (it) {
      return !it.停用 && it.品名.indexOf(q) >= 0;      // 停用品項不進提示（兩條路之一）
    }).slice(0, 8);

    setNewMode(!exact && hits.length === 0);

    if (!hits.length) { closeAc(); return; }
    var ul = $('ac-list');
    ul.innerHTML = '';
    hits.forEach(function (it) {
      var li = document.createElement('li');
      li.innerHTML = view.acItem(it);
      li.addEventListener('mousedown', function (e) {
        e.preventDefault();
        $('f-name').value = it.品名;
        applyItem(it);
        closeAc();
        $('f-qty').focus();
      });
      ul.appendChild(li);
    });
    ul.hidden = false;
  });
  $('f-name').addEventListener('blur', function () { setTimeout(closeAc, 150); });
  $('f-qty').addEventListener('input', calcAmount);
  $('f-cost').addEventListener('input', calcAmount);

  $('f-reason').addEventListener('change', function () {
    var other = this.value === '其他';
    $('f-reasonnote-wrap').hidden = !other;
    $('f-reasonnote').required = other;
  });

  $('log-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('f-name').value.trim();
    var qty = Number($('f-qty').value);
    if (!name) return toast('請填品名', true);
    if (!(qty > 0)) return toast('耗損量要大於 0', true);
    if (!$('f-cat').value) return toast('請選品類', true);
    if (!$('f-reason').value) return toast('請選原因', true);

    var item = findItem(name);
    if (!item) {
      var unit = $('f-unit').value.trim();
      var cost = Number($('f-cost').value);
      if (!unit || !(cost > 0)) { setNewMode(true); return toast('新品項要補單位與單位成本', true); }
      item = { 品名: name, 品類: $('f-cat').value, 單位: unit, 單位成本: cost, 停用: false, 更新時間: new Date().toISOString() };
      items.push(item);
      store.saveItems(items);
      enqueue({ kind: 'item', item: item });
      renderCost();
      toast('已把「' + name + '」加進成本表');
    } else if (item.停用) {
      return toast('這個品項已停用，請先到成本設定啟用', true);
    }

    var rec = calc.makeRecord({
      日期: $('f-date').value,
      店別: STORE_NAME,
      品類: $('f-cat').value,
      耗損量: qty,
      原因: $('f-reason').value,
      原因說明: $('f-reasonnote').value.trim(),
      備註: $('f-memo').value.trim()
    }, item);

    records.push(rec);
    store.saveLoss(records);
    enqueue({ kind: 'loss', rec: rec });     // id 在 makeRecord 產一次，之後永不重產
    renderToday();

    $('f-name').value = ''; $('f-qty').value = ''; $('f-memo').value = '';
    $('f-reasonnote').value = ''; $('f-reasonnote-wrap').hidden = true;
    $('f-cat').selectedIndex = 0; $('f-reason').selectedIndex = 0;
    clearPicked(); setNewMode(false);
    toast('已登記 ' + rec.品名 + '　' + calc.money(rec.金額));
    $('f-name').focus();
  });

  function renderToday() {
    var day = $('f-date').value || calc.ymd(new Date());
    var todayStr = calc.ymd(new Date());
    var rows = records.filter(function (r) { return r.日期 === day && r.店別 === STORE_NAME; })
      .sort(function (a, b) { return a.建立時間 < b.建立時間 ? 1 : -1; });

    document.querySelector('.today-head h2').textContent =
      (day === todayStr ? '今天這幾筆' : day.slice(5).replace('-', '/') + ' 這幾筆');

    var sum = calc.summarize(rows, day, day, STORE_NAME);
    $('today-sum').textContent = calc.money(sum.總金額);

    var ul = $('today-list');
    ul.innerHTML = '';
    rows.forEach(function (r) {
      var li = document.createElement('li');
      if (r.作廢) li.className = 'is-void';
      var main = document.createElement('div');
      main.className = 'rec-main';
      main.innerHTML = view.todayMain(r);
      var amt = document.createElement('div');
      amt.className = 'rec-amt';
      amt.textContent = calc.money(r.金額);
      li.appendChild(main); li.appendChild(amt);
      if (!r.作廢) {
        // 兩段式點按取代 confirm()：LINE 等內嵌瀏覽器的原生對話框不可靠
        var b = document.createElement('button');
        b.className = 'void'; b.type = 'button'; b.textContent = '作廢';
        var armed = false, timer = null;
        b.addEventListener('click', function () {
          if (!armed) {
            armed = true;
            b.textContent = '確定作廢？';
            b.classList.add('armed');
            timer = setTimeout(function () {
              armed = false; b.textContent = '作廢'; b.classList.remove('armed');
            }, 6000);
            return;
          }
          clearTimeout(timer);
          r.作廢 = true;            // 不刪列、不改原始數字，統計一律排除
          store.saveLoss(records);
          if (auth.markVoided(blocked, records)) { store.saveBlocked(blocked); syncUI(); }   // 第三輪 A-2：這筆的登記還在被擋清單＝放行時以作廢送出
          enqueue({ kind: 'void', id: r.id });
          renderToday();
          toast('已作廢 ' + r.品名);
        });
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
    $('today-empty').hidden = rows.length > 0;
    $('today-empty').textContent = (day === todayStr ? '今天還沒有登記。' : '這一天沒有紀錄。');
  }
  $('f-date').addEventListener('change', renderToday);

  /* --- 成本設定頁 --- */
  function resetCostForm() {
    editingName = null;
    $('cost-title').textContent = '新增品項';
    $('c-save').textContent = '儲存品項';
    $('c-cancel').hidden = true;
    $('cost-form').reset();
    $('c-cat').selectedIndex = 0;
  }

  $('c-cancel').addEventListener('click', resetCostForm);

  $('cost-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('c-name').value.trim();
    var cost = Number($('c-cost').value);
    var unit = $('c-unit').value.trim();
    if (!name || !unit || !(cost > 0) || !$('c-cat').value) return toast('每一欄都要填', true);

    var dup = findItem(name);
    if (dup && dup.品名 !== editingName) return toast('「' + name + '」已經在成本表裡了', true);

    if (editingName) {
      var old = findItem(editingName);
      var prevName = old.品名;
      old.品名 = name; old.品類 = $('c-cat').value; old.單位 = unit;
      old.單位成本 = cost; old.更新時間 = new Date().toISOString();
      enqueue({ kind: 'item', item: { 品名: name, 品類: old.品類, 單位: unit, 單位成本: cost, 停用: !!old.停用, 舊品名: prevName } });
      toast('已更新（舊紀錄金額不變）');
    } else {
      var fresh = { 品名: name, 品類: $('c-cat').value, 單位: unit, 單位成本: cost, 停用: false, 更新時間: new Date().toISOString() };
      items.push(fresh);
      enqueue({ kind: 'item', item: fresh });
      toast('已新增 ' + name);
    }
    store.saveItems(items);
    resetCostForm();
    renderCost();
  });

  $('change-store').addEventListener('click', function () {
    if (authMode === 'off') askStore(true);
    else askAuth(authMode === 'log' || !!store.get(store.K_AUTH));
  });
  $('auth-go').addEventListener('click', doLogin);
  $('auth-code').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doLogin(); } });
  $('auth-back').addEventListener('click', function () { $('auth-box').hidden = true; $('pick-list').hidden = false; authMsg(''); });
  $('auth-skip').addEventListener('click', function () {
    closePick();
    if (!STORE_NAME || STORES.indexOf(store.curStore()) < 0) askStore(false);   // 跳過但這支手機還沒選過店：照舊選店
  });
  $('c-search').addEventListener('input', renderCost);

  function renderCost() {
    var q = $('c-search').value.trim();
    var rows = items.filter(function (it) {
      return !q || it.品名.indexOf(q) >= 0 || it.品類.indexOf(q) >= 0;
    }).sort(function (a, b) { return a.品類 === b.品類 ? (a.品名 > b.品名 ? 1 : -1) : (a.品類 > b.品類 ? 1 : -1); });

    var ul = $('cost-list');
    ul.innerHTML = '';
    rows.forEach(function (it) {
      var li = document.createElement('li');
      if (it.停用) li.className = 'is-off';
      var main = document.createElement('div');
      main.className = 'rec-main';
      main.innerHTML = view.costMain(it);
      var edit = document.createElement('button');
      edit.className = 'item-act'; edit.type = 'button'; edit.textContent = '修改';
      edit.addEventListener('click', function () {
        editingName = it.品名;
        $('cost-title').textContent = '修改品項';
        $('c-save').textContent = '儲存修改';
        $('c-cancel').hidden = false;
        $('c-name').value = it.品名; $('c-cat').value = it.品類;
        $('c-unit').value = it.單位; $('c-cost').value = it.單位成本;
        window.scrollTo(0, 0);
      });
      var off = document.createElement('button');
      off.className = 'item-act off'; off.type = 'button'; off.textContent = it.停用 ? '啟用' : '停用';
      off.addEventListener('click', function () {
        it.停用 = !it.停用;
        it.更新時間 = new Date().toISOString();
        store.saveItems(items);
        enqueue({ kind: 'item', item: { 品名: it.品名, 品類: it.品類, 單位: it.單位, 單位成本: it.單位成本, 停用: it.停用 } });
        renderCost();
        toast(it.停用 ? '已停用 ' + it.品名 : '已啟用 ' + it.品名);
      });
      li.appendChild(main); li.appendChild(edit); li.appendChild(off);
      ul.appendChild(li);
    });
    $('cost-empty').hidden = rows.length > 0 || !!q;
  }

  /* --- 統計頁 --- */
  var statKind = 'week';

  Array.prototype.forEach.call(document.querySelectorAll('#s-seg button'), function (b) {
    b.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('#s-seg button'), function (x) { x.classList.remove('on'); });
      b.classList.add('on');
      statKind = b.dataset.k;
      $('s-custom').hidden = statKind !== 'custom';
      if (statKind === 'custom' && !$('s-from').value) {
        var m = calc.dateRange('month', calc.ymd(new Date()));
        $('s-from').value = m.from; $('s-to').value = m.to;
      }
      renderStat();
    });
  });
  $('s-store').addEventListener('change', function () { rankOpen = {}; renderStat(); });
  $('s-from').addEventListener('change', renderStat);
  $('s-to').addEventListener('change', renderStat);

  function statRange() {
    if (statKind === 'custom') {
      var f = $('s-from').value, t = $('s-to').value;
      if (!f || !t) return null;
      return f <= t ? { from: f, to: t } : { from: t, to: f };
    }
    return calc.dateRange(statKind, calc.ymd(new Date()));
  }

  var itemRankOpen = false;
  // 展開中的列。key＝「排行的 ul id｜名稱」——三張排行共用一份也不會撞名
  //（「肉類」當品類 vs 當品名是兩回事）。存在變數裡，重畫統計不會把展開的收回去；換店才清掉。
  var rankOpen = {};

  // 展開後的下一層清單：只有名稱／金額／佔比／筆數，不畫條狀圖（一列裡兩層條會看不出主次）。
  // 只列前 10 項，剩下的收成一列灰字「其餘 N 項」——一個原因底下可能有幾十個品名。
  function subRank(list) {
    var ul = document.createElement('ul');
    ul.className = 'subrank';
    calc.topN(list, 10).forEach(function (x) {
      var li = document.createElement('li');
      var rest = !!x.其餘;
      if (rest) li.className = 'r-rest';
      li.innerHTML = view.subRankItem(x);
      if (x.說明 && x.說明.length) {
        var nl = document.createElement('ul');
        nl.className = 'r-notes';
        x.說明.forEach(function (n) {
          var ni = document.createElement('li');
          ni.textContent = n.說明;
          if (n.筆數 > 1) {
            var c = document.createElement('small');
            c.textContent = n.筆數 + ' 筆';
            ni.appendChild(c);
          }
          nl.appendChild(ni);
        });
        li.appendChild(nl);
      }
      ul.appendChild(li);
    });
    return ul;
  }

  // subLabel 給了就代表這份排行的每一列可以點開看下一層，它同時也是提示文字的單位
  //（按品類／按原因展開的是品項，按品名展開的是原因）
  function fillRank(el, list, limit, subLabel) {
    el.innerHTML = '';
    var top = list.length ? list[0].金額 : 0;
    var shown = (limit && list.length > limit) ? list.slice(0, limit) : list;
    shown.forEach(function (r) {
      var li = document.createElement('li');
      var canOpen = !!(subLabel && r.明細 && r.明細.length);
      var body = view.rankBody(r, top, canOpen, subLabel);
      if (!canOpen) {
        li.innerHTML = body;
      } else {
        // 展開／收合只動這一列的 class，不重畫整頁——重畫會把捲動位置彈回頂端
        var key = el.id + '｜' + r.名稱;
        li.className = 'can-open' + (rankOpen[key] ? ' is-open' : '');
        var head = document.createElement('button');
        head.type = 'button';
        head.className = 'r-head';
        head.setAttribute('aria-expanded', rankOpen[key] ? 'true' : 'false');
        head.innerHTML = body;
        head.addEventListener('click', function () {
          var nowOpen = !rankOpen[key];
          rankOpen[key] = nowOpen;
          li.classList.toggle('is-open', nowOpen);
          head.setAttribute('aria-expanded', nowOpen ? 'true' : 'false');
        });
        li.appendChild(head);
        li.appendChild(subRank(r.明細));
      }
      el.appendChild(li);
    });
    if (limit && list.length > limit) {
      var more = document.createElement('li');
      more.innerHTML = view.moreButton(list.length);
      more.querySelector('button').addEventListener('click', function () {
        itemRankOpen = true;
        renderStat();
      });
      el.appendChild(more);
    }
  }

  function renderStat() {
    var rg = statRange();
    if (!rg) return;
    var who = $('s-store') ? $('s-store').value : STORE_NAME;   // 空字串＝全部門市
    var sum = calc.summarize(records, rg.from, rg.to, who);
    var pv = calc.prevRange(rg.from, rg.to);
    var prev = calc.summarize(records, pv.from, pv.to, who);

    $('s-range').textContent = rg.from.slice(5).replace('-', '/') +
      (rg.from === rg.to ? '' : '–' + rg.to.slice(5).replace('-', '/'));
    $('s-total').textContent = calc.money(sum.總金額);
    $('s-count').textContent = sum.筆數 + ' 筆';

    var d = Math.round((sum.總金額 - prev.總金額) * 100) / 100;
    $('s-delta').textContent = prev.總金額 === 0
      ? (sum.總金額 ? '上期沒有紀錄' : '')
      : '上期 ' + calc.money(prev.總金額) + '（' + (d >= 0 ? '+' : '') + calc.money(d).replace('$', '') + '）';

    // 每日走勢（只有一天就不畫，否則會變成一整塊實心色塊）
    $('s-chartblock').hidden = sum.每日.length < 2;
    var chart = $('s-chart'), max = 0;
    sum.每日.forEach(function (x) { if (x.金額 > max) max = x.金額; });
    chart.innerHTML = '';
    sum.每日.forEach(function (x) {
      var bar = document.createElement('div');
      bar.style.height = max ? Math.max(2, x.金額 / max * 100) + '%' : '2px';
      if (x.金額 > 0) bar.className = 'has';
      bar.title = x.日期 + '　' + calc.money(x.金額);
      chart.appendChild(bar);
    });
    $('s-axis-a').textContent = rg.from.slice(5).replace('-', '/');
    $('s-axis-b').textContent = rg.to.slice(5).replace('-', '/');

    fillRank($('s-cat'), sum.按品類, 0, '品項');                       // 品類是固定選項，頂層不設上限
    fillRank($('s-item'), sum.按品名, itemRankOpen ? 0 : 10, '原因');   // 品名可能上百項，先給前 10
    fillRank($('s-reason'), sum.按原因, 0, '品項');

    var none = sum.筆數 === 0;
    $('s-empty').hidden = !none;
    Array.prototype.forEach.call(document.querySelectorAll('#page-stat .block'), function (b) {
      b.hidden = none || (b.id === 's-chartblock' && sum.每日.length < 2);
    });
    document.querySelector('#page-stat .btn-pair').hidden = none;
  }

  $('s-csv').addEventListener('click', function () {
    var rg = statRange();
    if (!rg) return;
    var rows = calc.live(records, rg.from, rg.to, $('s-store').value);   // 作廢的不匯出
    if (!rows.length) return toast('這段期間沒有資料', true);
    var blob = new Blob([calc.csv(rows)], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '耗損_' + rg.from + '_' + rg.to + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('已匯出 ' + rows.length + ' 筆');
  });

  $('s-print').addEventListener('click', function () { window.print(); });

  document.body.dataset.page = 'log';   // 開頁預設在登記頁

  var saved = store.curStore();
  var hasSaved = !!saved && STORES.indexOf(saved) >= 0;
  if (hasSaved) applyStore(saved);
  if (authMode !== 'off' && !store.get(store.K_AUTH)) askAuth(authMode === 'log');   // 上次開頁時後端已經開了檢查、這支還沒啟用
  else if (!hasSaved) askStore(false);
  fillStoreSelect();

  renderToday();
  renderCost();
  syncUI();
  boot();
});
