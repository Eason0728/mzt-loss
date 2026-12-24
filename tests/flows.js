'use strict';
// 前端流程測試（第三輪 2026-12-24：A-1、A-2、A-3、E、D）。不開瀏覽器：tests/fe_sim.js 的假 DOM＋假後端。
// 用法：node tests/flows.js [app.js 路徑]；每個情境印一行 JSON {name, ok, detail}。由 tests/test_flows.py 呼叫。
const path = require('path');
const { makeDevice, makeBackend, allHtml } = require('./fe_sim');

const APP = process.argv[2] || path.join(__dirname, '..', 'src', 'app.js');
const GF = '墨竹亭光復', JS = '墨竹亭金山', HQ = '*';
const CODES = { [GF]: 'fake-gf-1111', [JS]: 'fake-js-2222', [HQ]: 'fake-hq-9999' };
const pad = (n) => String(n).padStart(2, '0');
const d0 = new Date();
const TODAY = d0.getFullYear() + '-' + pad(d0.getMonth() + 1) + '-' + pad(d0.getDate());
const ITEM = { 品名: '雞胸', 品類: '肉類', 單位: '包', 單位成本: 10, 停用: false };
let seq = 0;
const rec = (store, qty, extra) => Object.assign({ id: 'L-20261224000000-t' + String(++seq).padStart(7, '0'), 日期: TODAY, 店別: store, 品類: '肉類', 品名: '雞胸', 耗損量: qty, 單位: '包', 單位成本: 10, 金額: Math.round(qty * 1000) / 100, 原因: '報廢', 原因說明: '', 備註: '', 建立時間: '2026-12-24T00:00:00.000Z', 作廢: false }, extra || {});

/** 一支「光復已啟用（enforce）」的手機，手機裡另有一筆被擋下的金山資料（off 期間換店離線登記、之後開關打開＝審查 FE1 的前情） */
function phoneWithBlocked(B, opts) {
  const o = opts || {};
  const x = rec(JS, 1.11);
  const ls = new Map([
    ['mztloss.store', o.page || GF], ['mztloss.authMode', 'enforce'], ['mztloss.auth', B.tokenOf(GF)], ['mztloss.authStore', GF],
    ['mztloss.items', JSON.stringify([ITEM])],
    ['mztloss.loss', JSON.stringify([x].concat(o.moreRecs || []))],
    ['mztloss.queue', JSON.stringify(o.queue || [])],
    ['mztloss.blocked', JSON.stringify(o.noBlocked ? [] : [{ job: { kind: 'loss', rec: x }, code: 'STORE_MISMATCH', msg: '這筆是別家店的資料', at: '2026-12-24T00:00:00.000Z' }])]
  ]);
  return { ls, x };
}
const enforce = () => makeBackend({ mode: 'enforce', codes: CODES, items: [ITEM] });
const phone = (B, ls, extra) => makeDevice(Object.assign({ appJs: APP, ls, backend: B.handle }, extra || {}));
const onServer = (B, id) => B.rows.find((r) => r.id === id);
/** 一筆都不能無聲消失：手機記得的每一筆，要嘛在伺服器、要嘛還在待送或被擋清單 */
function lost(dev, B) {
  const kept = new Set();
  dev.queue().forEach((j) => { if (j.kind === 'loss') kept.add(j.rec.id); });
  dev.blocked().forEach((b) => { if (b.job.kind === 'loss') kept.add(b.job.rec.id); });
  return dev.loss().filter((r) => !onServer(B, r.id) && !kept.has(r.id)).map((r) => r.店別.replace('墨竹亭', '') + ' ' + r.耗損量);
}

const tests = [];
const T = (name, fn) => tests.push([name, fn]);

T('A-1 上傳途中用店碼重新啟用（被擋的排回佇列最前面）：剛送成功的那筆才移掉，被擋的那筆不會不見', async () => {
  const B = enforce();
  const { ls, x } = phoneWithBlocked(B);
  const d = phone(B, ls); await d.pump();
  d.addItem({ name: '豆腐', cost: 20 });                       // 成本設定新增品項：saveItem 上傳中（沒有店別，換店不會被擋）
  const inFlight = d.open().find((r) => r.body.action === 'saveItem');
  d.changeStore(); d.pick(JS); d.code(CODES[JS]);             // 這時用金山的碼重新啟用
  await d.del(d.open().find((r) => r.body.action === 'authLogin'));   // 啟用先回來：被擋的 1.11 排回佇列最前面
  await d.del(inFlight);                                      // saveItem 的回應晚到
  await d.pump();
  const miss = lost(d, B);
  return { ok: !!onServer(B, x.id) && miss.length === 0, detail: '1.11 在伺服器＝' + !!onServer(B, x.id) + '；不見的：' + (miss.join('、') || '沒有') + '；待送 ' + d.queue().length + '、被擋 ' + d.blocked().length };
});

T('A-1 斷網時登記兩筆、主管趁補傳途中用總部碼放行（審查 FE1b）：三筆最後都在伺服器，沒有任何一筆不見', async () => {
  const B = enforce();
  const { ls, x } = phoneWithBlocked(B);
  const d = phone(B, ls); await d.pump();
  d.addLoss({ name: '雞胸', qty: 2.22 }); await d.drop(d.open()[0]);
  d.addLoss({ name: '雞胸', qty: 3.33 }); await d.drop(d.open()[0]);
  d.changeStore(); d.pick(HQ);
  d.online();                                                 // 網路恢復：開始自動補傳
  d.code(CODES[HQ]);
  await d.pump(); await d.pump();
  if (d.overlay().kind === 'store') { d.pick(GF); await d.pump(); }   // 舊版：總部啟用後要再選一次店
  const miss = lost(d, B);
  const want = [x.id].concat(d.loss().filter((r) => r.耗損量 !== 1.11).map((r) => r.id));
  const all = want.every((id) => onServer(B, id));
  return { ok: all && miss.length === 0, detail: '伺服器 ' + B.rows.map((r) => r.店別.replace('墨竹亭', '') + ' ' + r.耗損量).join('、') + '；不見的：' + (miss.join('、') || '沒有') };
});

T('A-2 被擋的那筆被同仁作廢，之後主管用總部碼放行：伺服器上那筆是作廢（審查 FE9）', async () => {
  const B = enforce();
  const { ls, x } = phoneWithBlocked(B, { page: JS });        // 頁面還停在金山（off 期間換的店）
  const d = phone(B, ls);
  const pressed = d.voidByQty(1.11);                          // 開頁、回應還沒回來前就按作廢
  await d.pump();
  const text = d.syncText();
  const d2 = phone(B, ls); await d2.pump();                   // 隔天重新開頁
  d2.changeStore(); d2.pick(HQ); d2.code(CODES[HQ]); await d2.pump(); await d2.pump();
  if (d2.overlay().kind === 'store') { d2.pick(GF); await d2.pump(); }
  const row = onServer(B, x.id);
  const mine = d2.loss().find((r) => r.id === x.id);
  return { ok: pressed && !!row && row.作廢 === true && mine && mine.作廢 === true && /已作廢/.test(text), detail: '按得到作廢＝' + pressed + '；同步列「' + text + '」；伺服器那筆＝' + (row ? (row.作廢 ? '作廢' : '有效') : '不在') + '；手機清單＝' + (mine ? (mine.作廢 ? '作廢' : '有效') : '不在') };
});

T('A-2 登記還在上傳、同仁按作廢、那筆才被擋下：放行後伺服器上仍是作廢', async () => {
  const B = enforce();
  const x = rec(JS, 4.44);
  const ls = new Map([['mztloss.store', JS], ['mztloss.authMode', 'enforce'], ['mztloss.auth', B.tokenOf(GF)], ['mztloss.authStore', GF],
    ['mztloss.items', JSON.stringify([ITEM])], ['mztloss.loss', JSON.stringify([x])], ['mztloss.queue', JSON.stringify([{ kind: 'loss', rec: x }])]]);
  const d = phone(B, ls);                                     // 開頁：bootstrap 與 addLoss(4.44) 同時在路上
  const pressed = d.voidByQty(4.44);                          // 回應回來前按作廢（作廢排在登記後面）
  await d.pump();                                             // 登記被擋下（STORE_MISMATCH）→ 作廢接著送（伺服器找不到那筆）
  const d2 = phone(B, ls); await d2.pump();
  d2.changeStore(); d2.pick(HQ); d2.code(CODES[HQ]); await d2.pump(); await d2.pump();
  if (d2.overlay().kind === 'store') { d2.pick(GF); await d2.pump(); }
  const row = onServer(B, x.id);
  return { ok: pressed && !!row && row.作廢 === true, detail: '按得到作廢＝' + pressed + '；伺服器那筆＝' + (row ? (row.作廢 ? '作廢' : '有效') : '不在') + '；待送 ' + d2.queue().length + '、被擋 ' + d2.blocked().length };
});

T('A-3 主管用總部碼放行之後：被擋的送出去了，但這支手機仍是光復（憑證、身分、統計可選的店都跟放行前一樣），重新開頁也一樣（審查 FE11）', async () => {
  const B = enforce();
  const { ls, x } = phoneWithBlocked(B);
  const d = phone(B, ls); await d.pump();
  const before = { tok: ls.get('mztloss.auth'), who: ls.get('mztloss.authStore'), choices: JSON.stringify(d.statChoices()) };
  d.changeStore(); d.pick(HQ); d.code(CODES[HQ]); await d.pump(); await d.pump();
  if (d.overlay().kind === 'store') { d.pick(GF); await d.pump(); }
  const after = { tok: ls.get('mztloss.auth'), who: ls.get('mztloss.authStore'), choices: JSON.stringify(d.statChoices()) };
  const d2 = phone(B, ls); await d2.pump();
  const again = { who: ls.get('mztloss.authStore'), choices: JSON.stringify(d2.statChoices()) };
  const lst = B.handle({ action: 'listLoss', auth: ls.get('mztloss.auth') });
  const stores = [...new Set(lst.data.records.map((r) => r.店別))];
  const ok = !!onServer(B, x.id) && d.blocked().length === 0 && after.tok === before.tok && after.who === GF && after.choices === before.choices &&
    again.who === GF && again.choices === before.choices && stores.every((s) => s === GF) && !String(ls.get('mztloss.auth') || '').includes('%2A') && !/\*/.test(after.who || '');
  return { ok, detail: '1.11 送出＝' + !!onServer(B, x.id) + '；身分 放行前 ' + before.who + ' → 放行後 ' + after.who + ' → 重新開頁 ' + again.who + '；憑證沒換＝' + (after.tok === before.tok) + '；統計可選 ' + before.choices + ' → ' + after.choices + '；用手機憑證讀得到的店 ' + JSON.stringify(stores) };
});

T('A-3 對照：沒有被擋的資料時用總部碼啟用＝這支變成總部手機（主管自己的手機，跟以前一樣）', async () => {
  const B = enforce();
  const { ls } = phoneWithBlocked(B, { noBlocked: true });
  const d = phone(B, ls); await d.pump();
  d.changeStore(); d.pick(HQ); d.code(CODES[HQ]); await d.pump();
  if (d.overlay().kind === 'store') { d.pick(GF); await d.pump(); }
  return { ok: ls.get('mztloss.authStore') === HQ && d.statChoices().length === 7, detail: '身分＝' + ls.get('mztloss.authStore') + '；統計可選 ' + d.statChoices().length + ' 項' };
});

T('E enforce 退回 log：還沒啟用的手機第一次重新整理就能「先跳過」、能登記（審查 FE3）', async () => {
  const B = makeBackend({ mode: 'log', codes: CODES, items: [ITEM] });
  const ls = new Map([['mztloss.store', GF], ['mztloss.authMode', 'enforce'], ['mztloss.items', JSON.stringify([ITEM])]]);   // 上次開頁時後端是 enforce
  const d = phone(B, ls);
  const first = d.overlay();
  await d.pump();
  const o = d.overlay();
  let usable = false;
  if (o.canSkip) { require('./fe_sim').fire(d.$('auth-skip'), 'click'); usable = d.$('store-pick').hidden; }
  if (usable) { d.addLoss({ name: '雞胸', qty: 5.55 }); await d.pump(); }
  const sent = B.rows.some((r) => r.耗損量 === 5.55);
  return { ok: o.canSkip && usable && sent, detail: '開頁當下（還沒問後端）＝' + JSON.stringify(first) + '；後端回 log 之後＝' + JSON.stringify(o) + '；跳過後能登記＝' + usable + '；登記送到伺服器＝' + sent };
});

T('E 對照：enforce 退回 off，第一次重新整理就收掉啟用畫面（原本就會，不能變壞）', async () => {
  const B = makeBackend({ mode: 'off', items: [ITEM] });
  const ls = new Map([['mztloss.store', GF], ['mztloss.authMode', 'enforce'], ['mztloss.items', JSON.stringify([ITEM])]]);
  const d = phone(B, ls); await d.pump();
  return { ok: !d.overlay().open, detail: JSON.stringify(d.overlay()) };
});

const PAY = ['<img src=x onerror=alert(1)>', '<script>alert(2)</script>', '"><svg onload=alert(3)>', "a'b", 'a"b', 'a`b', 'A&B', '</td>'];
const RAW = /<img src=x|<script>|<svg onload|<\/td>/;
T('D 品名、品類、單位、原因說明含 HTML：成本設定、自動完成、今天這幾筆、統計排行的 innerHTML 裡都只有跳脫後的字（log 模式＝誰都能存品項）', async () => {
  const items = PAY.map((p, i) => ({ 品名: '品' + i + p, 品類: p, 單位: p, 單位成本: 5, 停用: i % 2 === 1 }));
  const B = makeBackend({ mode: 'log', codes: CODES, items });
  B.rows = PAY.map((p, i) => rec(GF, 1 + i, { 品名: '品' + i + p, 品類: p, 單位: p, 原因: '其他', 原因說明: p }));
  const ls = new Map([['mztloss.store', GF], ['mztloss.auth', B.tokenOf(GF)], ['mztloss.authStore', GF], ['mztloss.authMode', 'log']]);
  const d = phone(B, ls, { page: 'stat' }); await d.pump();
  d.typeName('品');                                           // 自動完成清單
  const html = []
    .concat(allHtml(d.$('cost-list'))).concat(allHtml(d.$('ac-list'))).concat(allHtml(d.$('today-list')))
    .concat(allHtml(d.$('s-cat'))).concat(allHtml(d.$('s-item'))).concat(allHtml(d.$('s-reason')));
  const raw = html.filter((h) => RAW.test(h));
  const esc = html.filter((h) => /&lt;img src=x onerror=alert\(1\)&gt;/.test(h)).length;
  const parts = { 成本: allHtml(d.$('cost-list')).length, 自動完成: allHtml(d.$('ac-list')).length, 今天: allHtml(d.$('today-list')).length, 統計: allHtml(d.$('s-cat')).length + allHtml(d.$('s-item')).length + allHtml(d.$('s-reason')).length };
  const every = Object.values(parts).every((n) => n > 0);
  return { ok: raw.length === 0 && esc > 0 && every, detail: '畫到的區塊 ' + JSON.stringify(parts) + '；原樣標籤 ' + raw.length + ' 處' + (raw.length ? '（例：' + JSON.stringify(raw[0].slice(0, 80)) + '）' : '') + '；跳脫後出現 ' + esc + ' 處' };
});

(async () => {
  for (const [name, fn] of tests) {
    let r;
    try { r = await fn(); } catch (e) { r = { ok: false, detail: '腳本錯誤：' + (e && e.stack || e).toString().split('\n').slice(0, 3).join(' | ') }; }
    console.log(JSON.stringify({ name, ok: !!r.ok, detail: r.detail }));
  }
})();
