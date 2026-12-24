'use strict';
// 前端模擬器（不開瀏覽器）：把 src/app.js 原檔載進 vm，配最小的假 DOM、假 localStorage、假計時器、假 fetch。
// fetch 不會自己回應：每個請求先掛在 dev.net，由測試決定何時交給假後端、何時把回應交回、或讓它斷線——
// 才排得出「上傳途中重新啟用」這種順序。做法沿用 2026-12-24 第二輪對抗審查的模擬器（fe.js），改成 repo 內自帶。
const fs = require('fs');
const vm = require('vm');

const LABEL = { '墨竹亭光復': '新竹光復店', '墨竹亭金山': '新竹金山店', '墨竹亭六張犁': '台北六張犁店', '墨竹亭美村': '台中美村店', '墨竹亭瑞光': '內湖瑞光店', '墨竹亭文心': '台中文心店', '*': '總部（主管用）' };
// src/index.html 一開始就帶 hidden 的元素
const HIDDEN0 = ['store-pick', 'auth-box', 'auth-msg', 'auth-skip', 'sync', 'ac-list', 'f-newhint', 'f-reasonnote-wrap', 'c-cancel', 's-custom', 'toast'];

function makeEl(id) {
  const el = { id: id || '', hidden: false, textContent: '', value: '', className: '', dataset: {}, style: {}, children: [], _h: {}, selectedIndex: 0, readOnly: false, placeholder: '', required: false, title: '', type: '' };
  el.classList = { add() {}, remove() {}, toggle() {}, contains() { return false; } };
  el.addEventListener = (t, f) => { (el._h[t] = el._h[t] || []).push(f); };
  el.appendChild = (c) => { el.children.push(c); return c; };
  el.setAttribute = () => {}; el.focus = () => {}; el.reset = () => {}; el.remove = () => {};
  el.querySelector = () => makeEl(); el.querySelectorAll = () => [];
  Object.defineProperty(el, 'innerHTML', { get() { return el._html || ''; }, set(v) { el._html = String(v); if (v === '') el.children = []; } });
  return el;
}
function fire(el, type, ev) { (el._h[type] || []).slice().forEach((f) => f.call(el, ev || { preventDefault() {}, key: '' })); }
/** 一個元素與它底下所有元素的 innerHTML（測試用來找「原樣字串有沒有進到畫面」） */
function allHtml(el, out = []) { if (el) { if (el._html) out.push(el._html); (el.children || []).forEach((c) => allHtml(c, out)); } return out; }

/**
 * makeDevice({ appJs, ls, backend, page })
 *   ls：Map（這支手機的 localStorage；重新整理＝同一個 ls 再 makeDevice 一次）
 *   backend(body) → 回應物件（{ok, data} 或 {ok:false, error, code}）
 *   page：開頁時在哪一頁（'log'｜'stat'）
 */
function makeDevice(opt) {
  const ls = opt.ls;
  const els = new Map(), sels = new Map();
  const dev = { net: [], sent: [], timers: [], tNow: 0, toasts: [] };
  const $ = (id) => { if (!els.has(id)) { const e = makeEl(id); if (HIDDEN0.includes(id)) e.hidden = true; els.set(id, e); } return els.get(id); };
  const sel = (s) => { if (!sels.has(s)) sels.set(s, makeEl(s === '.page.is-on' ? 'page-' + (opt.page || 'log') : '')); return sels.get(s); };
  let ready = null; const onlineFns = [];
  const document = {
    getElementById: $, createElement: (tag) => { const e = makeEl(); e.tag = tag; return e; },
    querySelector: sel, querySelectorAll: () => [], body: makeEl('body'),
    addEventListener: (t, f) => { if (t === 'DOMContentLoaded') ready = f; }
  };
  const localStorage = {
    getItem: (k) => (ls.has(k) ? ls.get(k) : null),
    setItem: (k, v) => { ls.set(k, String(v)); },
    removeItem: (k) => { ls.delete(k); }
  };
  let tid = 0;
  const ctx = {
    document, localStorage, console,
    window: { addEventListener: (t, f) => { if (t === 'online') onlineFns.push(f); }, scrollTo() {}, print() {} },
    setTimeout: (fn, ms) => { const id = ++tid; dev.timers.push({ id, at: dev.tNow + (ms || 0), fn }); return id; },
    clearTimeout: (id) => { dev.timers = dev.timers.filter((t) => t.id !== id); },
    fetch: (url, o) => new Promise((resolve, reject) => {
      const rq = { body: JSON.parse(o.body), raw: o.body, done: false };
      rq.deliver = (resp) => { if (rq.done) return; rq.done = true; resolve({ json: () => Promise.resolve(resp) }); };
      rq.fail = () => { if (rq.done) return; rq.done = true; reject(new TypeError('Failed to fetch')); };
      dev.net.push(rq); dev.sent.push(rq);
    }),
    Blob: function () {}, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(opt.appJs, 'utf8'), ctx, { filename: opt.appJs });
  const toastEl = $('toast'); let tv = '';
  Object.defineProperty(toastEl, 'textContent', { get() { return tv; }, set(v) { tv = String(v); dev.toasts.push(tv); } });

  const tick = () => new Promise((r) => setImmediate(r));
  dev.$ = $; dev.sel = sel; dev.ls = ls;
  dev.open = () => dev.net.filter((x) => !x.done);
  dev.del = async (rq) => { rq.deliver(opt.backend(rq.body)); await tick(); await tick(); };   // 交給後端、回應交回手機
  dev.drop = async (rq) => { rq.fail(); await tick(); await tick(); };                       // 斷線
  dev.pump = async (max) => { for (let i = 0; i < (max || 100); i++) { await tick(); const rq = dev.open()[0]; if (!rq) break; await dev.del(rq); } await tick(); };
  dev.online = () => onlineFns.forEach((f) => f());
  dev.J = (k) => { try { return JSON.parse(ls.get(k) || '[]'); } catch (_) { return []; } };
  dev.queue = () => dev.J('mztloss.queue');
  dev.blocked = () => dev.J('mztloss.blocked');
  dev.loss = () => dev.J('mztloss.loss');
  dev.overlay = () => {
    const open = !$('store-pick').hidden;
    const labels = $('pick-list').children.map((b) => b.textContent);
    const kind = !open ? 'none' : labels.includes(LABEL['*']) ? 'auth' : 'store';
    return { open, kind, canSkip: open && kind === 'auth' && !$('auth-skip').hidden };
  };
  dev.pick = (st) => { if ($('store-pick').hidden || $('pick-list').hidden) return false; const b = $('pick-list').children.find((x) => x.textContent === LABEL[st]); if (!b) return false; fire(b, 'click'); return true; };
  dev.code = (c) => { if ($('store-pick').hidden || $('auth-box').hidden) return false; $('auth-code').value = c; fire($('auth-go'), 'click'); return true; };
  dev.changeStore = () => { if (!$('store-pick').hidden) return false; fire($('change-store'), 'click'); return true; };
  dev.syncBtn = () => { if ($('sync').hidden || !$('store-pick').hidden) return false; fire($('sync-btn'), 'click'); return true; };
  dev.addLoss = (o) => {
    if (!$('store-pick').hidden) return false;
    $('f-name').value = o.name; $('f-qty').value = String(o.qty); $('f-cat').value = o.cat || '肉類'; $('f-reason').value = o.reason || '報廢';
    $('f-unit').value = o.unit || '包'; $('f-cost').value = String(o.cost || 10); $('f-memo').value = ''; $('f-reasonnote').value = o.note || '';
    fire($('log-form'), 'submit', { preventDefault() {} }); return true;
  };
  dev.addItem = (o) => {   // 成本設定頁新增品項（只送 saveItem，沒有店別）
    $('c-name').value = o.name; $('c-cost').value = String(o.cost || 10); $('c-unit').value = o.unit || '包'; $('c-cat').value = o.cat || '肉類';
    fire($('cost-form'), 'submit', { preventDefault() {} }); return true;
  };
  dev.voidByQty = (qty) => {   // 「今天這幾筆」找耗損量是 qty 的那一列，按兩下作廢（找的是畫面上的字，不靠 HTML 結構）
    if (!$('store-pick').hidden) return false;
    for (const li of $('today-list').children) {
      const main = li.children[0];
      if (main && main.innerHTML.indexOf('>' + qty + ' ') >= 0) { const b = li.children.find((c) => c.className === 'void'); if (!b) return false; fire(b, 'click'); fire(b, 'click'); return true; }
    }
    return false;
  };
  dev.typeName = (q) => { $('f-name').value = q; fire($('f-name'), 'input'); };
  dev.statChoices = () => ($('s-store').children || []).map((o) => o.value);
  dev.syncText = () => ($('sync').hidden ? '' : $('sync-text').textContent);
  ready();
  return dev;
}

/**
 * 假後端（照 Code.gs 的規則寫的簡化版，只給前端流程測試用；真的後端測試在 dzy-minikit test/apps/mztloss-auth*.test.js）
 *   mode：off｜log｜enforce；codes：{店別: 碼, '*': 總部碼}
 *   憑證＝'tok.<店別>.<碼>'（換碼＝舊憑證 BAD_TOKEN）
 */
function makeBackend(o) {
  const B = { mode: o.mode || 'off', codes: Object.assign({}, o.codes || {}), rows: [], items: (o.items || []).slice(), calls: [] };
  const tokenOf = (st) => 'tok.' + encodeURIComponent(st) + '.' + B.codes[st];
  const ok = (data) => ({ ok: true, data });
  const no = (code, msg) => ({ ok: false, error: msg || code, code });
  B.handle = (body) => {
    B.calls.push(body);
    const a = body.action;
    if (a === 'authLogin') {
      if (B.mode === 'off') return { ok: false, error: '不認得的 action：authLogin' };
      if (!B.codes[body.store] || body.code !== B.codes[body.store]) return no('BAD_CODE', '通行碼不對');
      return ok({ token: tokenOf(body.store), store: body.store, mode: B.mode });
    }
    let who = null, st = 'none';
    if (typeof body.auth === 'string' && body.auth) {
      const p = body.auth.split('.');
      const s = p.length === 3 ? decodeURIComponent(p[1]) : '';
      if (s && B.codes[s] && body.auth === tokenOf(s)) { who = s; st = 'ok'; } else st = 'bad';
    }
    if (B.mode === 'enforce' && a !== 'ping') {
      if (st === 'none') return no('NO_TOKEN', '這支手機還沒啟用');
      if (st === 'bad') return no('BAD_TOKEN', '啟用已經失效');
      if (who !== '*' && a === 'addLoss' && (body.records || []).some((r) => r.店別 !== who)) return no('STORE_MISMATCH', '這筆是別家店的資料');
      if (who !== '*' && a === 'voidLoss') { const r = B.rows.find((x) => x.id === body.id); if (r && r.店別 !== who) return no('VOID_OTHER', '這筆不是你們店的紀錄'); }
    }
    if (a === 'bootstrap') { const d = { items: B.items.slice(), meta: { rev: 1 } }; if (B.mode !== 'off') d.auth = { mode: B.mode, store: who || '', token: st, src: 'remote' }; return ok(d); }
    if (a === 'addLoss') { const acc = []; (body.records || []).forEach((r) => { if (!B.rows.some((x) => x.id === r.id)) { B.rows.push(JSON.parse(JSON.stringify(Object.assign({ 作廢: false }, r)))); acc.push(r.id); } }); return ok({ accepted: acc, duplicated: [] }); }
    if (a === 'voidLoss') { const r = B.rows.find((x) => x.id === body.id); if (!r) return ok({ ok: false }); r.作廢 = true; return ok({ ok: true, id: body.id }); }
    if (a === 'listLoss') { let rs = B.rows.slice(); if (B.mode === 'enforce' && who && who !== '*') rs = rs.filter((r) => r.店別 === who); return ok({ records: JSON.parse(JSON.stringify(rs)) }); }
    if (a === 'saveItem') { const i = B.items.findIndex((x) => x.品名 === body.item.品名); const it = Object.assign({}, body.item); if (i >= 0) B.items[i] = it; else B.items.push(it); return ok({ items: B.items.slice() }); }
    if (a === 'ping') return ok({ pong: true });
    return { ok: false, error: '不認得的 action：' + a };
  };
  B.tokenOf = tokenOf;
  return B;
}

module.exports = { makeDevice, makeBackend, allHtml, fire, LABEL };
