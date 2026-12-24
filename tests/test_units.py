#!/usr/bin/env python3
"""calc 純函式單元測試。用 node 直接載入 src/app.js（不碰 DOM 的部分）。

用法：python3 tests/test_units.py
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# MZTLOSS_APP_JS＝改測別份 app.js（用來證明舊版過不了新測試）
APP = Path(os.environ.get("MZTLOSS_APP_JS") or (ROOT / "src" / "app.js"))

JS = r"""
const {calc, auth, STORES} = require(APP_PATH);
const out = [];
const show = v => v === undefined ? '(undefined)' : v;   // JSON 表示不了 undefined，會把整個鍵丟掉
const eq = (name, got, want) => out.push({name, got: show(got), want: show(want), ok: JSON.stringify(got) === JSON.stringify(want)});

// 金額 = 耗損量 x 單位成本
eq('1.5 包 x 120', calc.makeRecord({耗損量:1.5, 日期:'2026-08-01', 原因:'報廢'}, {品名:'雞胸肉', 品類:'肉類', 單位:'包', 單位成本:120}).金額, 180);
eq('0.3 x 33.33 四捨五入', calc.makeRecord({耗損量:0.3, 日期:'2026-08-01', 原因:'報廢'}, {品名:'x', 品類:'其他', 單位:'包', 單位成本:33.33}).金額, 10);
eq('0.1 + 0.2 型浮點不外漏', calc.makeRecord({耗損量:3, 日期:'2026-08-01', 原因:'報廢'}, {品名:'x', 品類:'其他', 單位:'包', 單位成本:1.1}).金額, 3.3);
eq('作廢預設 false', calc.makeRecord({耗損量:1, 日期:'2026-08-01', 原因:'報廢'}, {品名:'x', 品類:'其他', 單位:'包', 單位成本:10}).作廢, false);
eq('店別預設光復', calc.makeRecord({耗損量:1, 日期:'2026-08-01', 原因:'報廢'}, {品名:'x', 品類:'其他', 單位:'包', 單位成本:10}).店別, '墨竹亭光復');
eq('店別可指定', calc.makeRecord({耗損量:1, 日期:'2026-08-01', 原因:'報廢', 店別:'墨竹亭金山'}, {品名:'x', 品類:'其他', 單位:'包', 單位成本:10}).店別, '墨竹亭金山');
eq('其他的說明有存', calc.makeRecord({耗損量:1, 日期:'2026-08-01', 原因:'其他', 原因說明:'掉在地上'}, {品名:'x', 品類:'其他', 單位:'包', 單位成本:10}).原因說明, '掉在地上');
eq('改選別的原因殘留的說明不存', calc.makeRecord({耗損量:1, 日期:'2026-08-01', 原因:'報廢', 原因說明:'掉在地上'}, {品名:'x', 品類:'其他', 單位:'包', 單位成本:10}).原因說明, '');

// id 格式與唯一性
const re = /^L-\d{14}-[a-z0-9]{8}$/;
eq('id 格式', re.test(calc.newId(new Date(2026,7,1,14,30,5))), true);
eq('id 時間戳', calc.newId(new Date(2026,7,1,14,30,5)).slice(0,16), 'L-20260801143005');
const ids = new Set(); for (let i=0;i<1000;i++) ids.add(calc.newId());
eq('1000 個 id 不重複', ids.size, 1000);

// 統計：排除作廢、直接加總快照金額
const R = [
  {日期:'2026-08-01', 品類:'肉類', 品名:'雞胸肉', 原因:'報廢', 金額:180, 作廢:false},
  {日期:'2026-08-01', 品類:'蔬菜', 品名:'高麗菜', 原因:'過期', 金額:70,  作廢:false},
  {日期:'2026-08-02', 品類:'肉類', 品名:'雞胸肉', 原因:'報廢', 金額:120, 作廢:false},
  {日期:'2026-08-02', 品類:'海鮮', 品名:'白蝦',   原因:'報廢', 金額:500, 作廢:true},
  {日期:'2026-07-31', 品類:'肉類', 品名:'雞胸肉', 原因:'試菜', 金額:999, 作廢:false},
];
const s = calc.summarize(R, '2026-08-01', '2026-08-02');
eq('總金額排除作廢與區間外', s.總金額, 370);
eq('筆數', s.筆數, 3);
eq('按品類排行', s.按品類.map(x=>[x.名稱,x.金額,x.筆數]), [['肉類',300,2],['蔬菜',70,1]]);
eq('佔比', s.按品類[0].佔比, 81.1);
eq('按原因排行', s.按原因.map(x=>x.名稱), ['報廢','過期']);
eq('每日走勢補零', calc.summarize(R,'2026-07-30','2026-08-02').每日.map(d=>d.金額), [0,999,250,120]);

// 按品名再拆一層耗損原因（統計頁點開來看的那層）
const R2 = [
  {日期:'2026-08-01', 品類:'肉類', 品名:'雞胸肉', 原因:'報廢',     金額:180, 作廢:false},
  {日期:'2026-08-01', 品類:'肉類', 品名:'雞胸肉', 原因:'備料失誤', 金額:60,  作廢:false},
  {日期:'2026-08-02', 品類:'肉類', 品名:'雞胸肉', 原因:'報廢',     金額:120, 作廢:false},
  {日期:'2026-08-02', 品類:'蔬菜', 品名:'高麗菜', 原因:'過期',     金額:70,  作廢:false},
  {日期:'2026-08-02', 品類:'肉類', 品名:'雞胸肉', 原因:'試菜',     金額:500, 作廢:true},
];
const s2 = calc.summarize(R2, '2026-08-01', '2026-08-02');
const chick = s2.按品名[0];
eq('明細按原因分組、金額大的在前', chick.明細.map(x=>[x.名稱,x.金額,x.筆數]), [['報廢',300,2],['備料失誤',60,1]]);
eq('明細佔比是該品名內部的佔比', chick.明細.map(x=>x.佔比), [83.3,16.7]);
eq('明細排除作廢那筆', chick.明細.every(x=>x.名稱!=='試菜'), true);
eq('明細金額加總等於該品名金額', Math.round(chick.明細.reduce((a,x)=>a+x.金額,0)*100)/100, chick.金額);
eq('只有一種原因也給明細', s2.按品名.find(x=>x.名稱==='高麗菜').明細.map(x=>[x.名稱,x.佔比]), [['過期',100]]);
eq('按品類明細是品名', s2.按品類[0].明細.map(x=>[x.名稱,x.金額,x.筆數]), [['雞胸肉',360,3]]);
eq('按品類明細佔比是該品類內部的', s2.按品類[0].明細[0].佔比, 100);
eq('按品類明細金額加總等於該品類金額', Math.round(s2.按品類[0].明細.reduce((a,x)=>a+x.金額,0)*100)/100, s2.按品類[0].金額);
eq('按原因明細是品名', s2.按原因.find(x=>x.名稱==='報廢').明細.map(x=>[x.名稱,x.金額]), [['雞胸肉',300]]);
eq('按原因明細也排除作廢', s2.按原因.some(x=>x.名稱==='試菜'), false);
eq('原因沒填歸（未填）', calc.rank([{品名:'a', 原因:'', 金額:10}], '品名', '原因')[0].明細[0].名稱, '（未填）');

// 「其他」原因的說明（展開層顯示）
eq('說明去重計數、多的在前', calc.notes([{原因說明:'冰箱跳電'},{原因說明:'掉在地上'},{原因說明:' 掉在地上 '},{原因說明:''},{}]),
   [{說明:'掉在地上', 筆數:2}, {說明:'冰箱跳電', 筆數:1}]);
eq('說明同樣多照先出現的順序', calc.notes([{原因說明:'b'},{原因說明:'a'}]).map(x=>x.說明), ['b','a']);
const R3 = [
  {日期:'2026-08-01', 品類:'肉類', 品名:'雞胸肉', 原因:'其他', 原因說明:'掉在地上',   金額:120, 作廢:false},
  {日期:'2026-08-01', 品類:'肉類', 品名:'雞胸肉', 原因:'其他', 原因說明:'掉在地上',   金額:120, 作廢:false},
  {日期:'2026-08-01', 品類:'肉類', 品名:'雞胸肉', 原因:'其他', 原因說明:'冰箱跳電',   金額:120, 作廢:false},
  {日期:'2026-08-01', 品類:'肉類', 品名:'雞胸肉', 原因:'其他', 原因說明:'作廢的說明', 金額:120, 作廢:true},
  {日期:'2026-08-01', 品類:'肉類', 品名:'雞胸肉', 原因:'報廢', 原因說明:'殘留的字',   金額:120, 作廢:false},
  {日期:'2026-08-01', 品類:'蔬菜', 品名:'高麗菜', 原因:'其他', 原因說明:'送錯貨',     金額:35,  作廢:false},
];
const s3 = calc.summarize(R3, '2026-08-01', '2026-08-01');
const c3 = s3.按品名.find(x=>x.名稱==='雞胸肉');
eq('其他附上該品名自己的說明', c3.明細.find(x=>x.名稱==='其他').說明, [{說明:'掉在地上', 筆數:2}, {說明:'冰箱跳電', 筆數:1}]);
eq('別的品名的說明不會混進來', c3.明細.find(x=>x.名稱==='其他').說明.some(x=>x.說明==='送錯貨'), false);
eq('其他以外的原因不帶說明', c3.明細.find(x=>x.名稱==='報廢').說明, undefined);
eq('另一個品名也拿到自己的說明', s3.按品名.find(x=>x.名稱==='高麗菜').明細[0].說明, [{說明:'送錯貨', 筆數:1}]);
const r3other = s3.按原因.find(x=>x.名稱==='其他');
eq('按原因的其他展開列的是品名', r3other.明細.map(x=>[x.名稱,x.金額]), [['雞胸肉',360],['高麗菜',35]]);
eq('其他底下每個品名掛自己的說明', r3other.明細[0].說明, [{說明:'掉在地上', 筆數:2}, {說明:'冰箱跳電', 筆數:1}]);
eq('其他底下另一個品名掛自己的說明', r3other.明細[1].說明, [{說明:'送錯貨', 筆數:1}]);
eq('按原因非其他的不掛說明', s3.按原因.find(x=>x.名稱==='報廢').明細.every(x=>x.說明===undefined), true);
eq('報廢那筆殘留的字不會被當說明', JSON.stringify(s3.按原因).indexOf('殘留的字'), -1);
eq('按品類不掛說明', s3.按品類.every(c=>c.明細.every(m=>m.說明===undefined)), true);
// （未填）的正規化：rank 與 summarize 兩邊寫法飄掉的話，紅的就是這兩條
eq('品名沒填在按原因底下也歸（未填）', calc.rank([{原因:'其他', 品名:'', 金額:10}], '原因', '品名')[0].明細[0].名稱, '（未填）');
eq('（未填）品名的其他說明也掛得上',
   calc.summarize([{日期:'2026-08-01', 品類:'其他', 品名:'', 原因:'其他', 原因說明:'沒選品名', 金額:10, 作廢:false}],
                  '2026-08-01','2026-08-01').按原因[0].明細[0].說明, [{說明:'沒選品名', 筆數:1}]);

// 子清單只列前 10 項，尾巴收成一列「其餘」
const L13 = Array.from({length:13}, (_,i)=>({名稱:'品'+i, 金額:130-i*10, 筆數:2, 佔比:0}));   // 總額 910，尾三項 60
eq('十項以內原樣不動', calc.topN(L13.slice(0,10), 10).length, 10);
eq('剛好十項不補其餘列', calc.topN(L13.slice(0,10), 10).some(x=>!!x.其餘), false);
eq('空清單不炸', calc.topN([], 10), []);
eq('超過十項只留十項加一列', calc.topN(L13, 10).length, 11);
eq('其餘列標剩下幾項', calc.topN(L13, 10)[10].其餘, 3);
eq('其餘列金額是被收起來那幾項的和', calc.topN(L13, 10)[10].金額, 60);
eq('其餘列筆數也要加總', calc.topN(L13, 10)[10].筆數, 6);
eq('其餘列佔比照 rank 的算法', calc.topN(L13, 10)[10].佔比, 6.6);
eq('收起來之後金額加總沒有漏', Math.round(calc.topN(L13, 10).reduce((a,x)=>a+x.金額,0)*100)/100, 910);

// 店別篩選
const S = [
  {日期:'2026-08-01', 店別:'墨竹亭光復',   品類:'肉類', 品名:'a', 原因:'報廢', 金額:100, 作廢:false},
  {日期:'2026-08-01', 店別:'墨竹亭金山',   品類:'蔬菜', 品名:'b', 原因:'過期', 金額:200, 作廢:false},
  {日期:'2026-08-01', 店別:'墨竹亭六張犁', 品類:'海鮮', 品名:'c', 原因:'報廢', 金額:400, 作廢:false},
  {日期:'2026-08-01', 店別:'墨竹亭金山',   品類:'蔬菜', 品名:'d', 原因:'報廢', 金額:800, 作廢:true},
];
eq('只看金山', calc.summarize(S,'2026-08-01','2026-08-01','墨竹亭金山').總金額, 200);
eq('只看金山筆數(排除作廢)', calc.summarize(S,'2026-08-01','2026-08-01','墨竹亭金山').筆數, 1);
eq('店別留空＝全部門市', calc.summarize(S,'2026-08-01','2026-08-01','').總金額, 700);
const S2 = S.concat([
  {日期:'2026-08-01', 店別:'墨竹亭瑞光', 品類:'肉類', 品名:'e', 原因:'報廢', 金額:1600, 作廢:false},
  {日期:'2026-08-01', 店別:'墨竹亭文心', 品類:'肉類', 品名:'f', 原因:'過期', 金額:3200, 作廢:false},
]);
eq('只看瑞光', calc.summarize(S2,'2026-08-01','2026-08-01','墨竹亭瑞光').總金額, 1600);
eq('只看文心', calc.summarize(S2,'2026-08-01','2026-08-01','墨竹亭文心').總金額, 3200);
eq('全部門市含新兩家', calc.summarize(S2,'2026-08-01','2026-08-01','').總金額, 5500);
eq('瑞光不混進光復', calc.summarize(S2,'2026-08-01','2026-08-01','墨竹亭光復').總金額, 100);
eq('不存在的店＝0', calc.summarize(S,'2026-08-01','2026-08-01','墨竹亭不存在').總金額, 0);
eq('門市清單', require(APP_PATH).STORES, ['墨竹亭光復','墨竹亭金山','墨竹亭六張犁','墨竹亭美村','墨竹亭瑞光','墨竹亭文心']);
eq('每家店都有顯示名稱', require(APP_PATH).STORES.every(s => !!require(APP_PATH).STORE_LABEL[s]), true);
eq('門市共六家', require(APP_PATH).STORES.length, 6);
eq('新店顯示名稱', [require(APP_PATH).STORE_LABEL['墨竹亭瑞光'], require(APP_PATH).STORE_LABEL['墨竹亭文心']], ['內湖瑞光店','台中文心店']);
eq('店別值不重複', new Set(require(APP_PATH).STORES).size, 6);
eq('店別值都帶品牌前綴', require(APP_PATH).STORES.every(s => s.startsWith('墨竹亭')), true);

// 期間
eq('本月起日', calc.dateRange('month','2026-08-15').from, '2026-08-01');
eq('本週起日(週一)', calc.dateRange('week','2026-08-01').from, '2026-07-27');
eq('本日', calc.dateRange('today','2026-08-01'), {from:'2026-08-01', to:'2026-08-01'});

// 上期（同樣長度，緊鄰在前）
eq('上期(單日)', calc.prevRange('2026-08-01','2026-08-01'), {from:'2026-07-31', to:'2026-07-31'});
eq('上期(七天)', calc.prevRange('2026-08-01','2026-08-07'), {from:'2026-07-25', to:'2026-07-31'});
eq('天數', calc.days('2026-08-01','2026-08-07'), 7);

// CSV
const csv = calc.csv([{id:'L-1', 日期:'2026-08-01', 店別:'墨竹亭光復', 品類:'肉類', 品名:'雞胸肉',
  耗損量:1.5, 單位:'包', 單位成本:120, 金額:180, 原因:'其他', 原因說明:'掉在地上,撿不起來', 備註:'', 建立時間:'x'}]);
eq('CSV 有 BOM', csv.charCodeAt(0), 0xFEFF);
eq('CSV 表頭', csv.split('\r\n')[0].replace('﻿',''), 'id,日期,店別,品類,品名,耗損量,單位,單位成本,金額,原因,原因說明,備註,建立時間');
eq('CSV 逗號要包引號', csv.split('\r\n')[1].indexOf('"掉在地上,撿不起來"') > 0, true);
eq('CSV 引號前有 10 個欄位', csv.split('\r\n')[1].split('"')[0].split(',').length - 1, 10);
eq('CSV 只有兩行', csv.split('\r\n').length, 2);

// 顯示
eq('金額格式', calc.money(1234.5), '$1,234.5');

// 登入與店別檢查（2026-12-24）：off 時一切照舊
const A = auth;
const P0 = {action:'addLoss', records:[{id:'L-1'}]};
eq('沒 auth 欄＝off', A.modeOf({items:[], meta:{}}), 'off');
eq('auth.mode 不認得＝off', A.modeOf({auth:{mode:'zzz'}}), 'off');
eq('log', A.modeOf({auth:{mode:'log', store:''}}), 'log');
eq('enforce', A.modeOf({auth:{mode:'enforce', store:'墨竹亭光復'}}), 'enforce');
eq('沒憑證：送出的物件原封不動', A.withToken(P0, '') === P0, true);
eq('沒憑證：JSON 與以前逐字相同', JSON.stringify(A.withToken(P0, '')), '{"action":"addLoss","records":[{"id":"L-1"}]}');
eq('有憑證：多帶 auth、不改原物件', [JSON.stringify(A.withToken(P0, 'v1.x')), P0.auth === undefined], ['{"action":"addLoss","records":[{"id":"L-1"}],"auth":"v1.x"}', true]);
const Q = [{kind:'loss', rec:{id:'a', 店別:'墨竹亭金山'}}, {kind:'void', id:'b'}, {kind:'void', id:'zz'}, {kind:'item', item:{品名:'x'}}, {kind:'loss', rec:{id:'c', 店別:'墨竹亭光復'}}];
const RR = [{id:'b', 店別:'墨竹亭金山'}, {id:'c', 店別:'墨竹亭光復'}];
eq('換到光復前：金山的登記＋作廢各一筆會卡住', A.conflicts(Q, RR, '墨竹亭光復'), {n:2, store:'墨竹亭金山'});
eq('換到金山前：光復那筆會卡住', A.conflicts(Q, RR, '墨竹亭金山'), {n:1, store:'墨竹亭光復'});
eq('總部不卡', A.conflicts(Q, RR, '*'), {n:0, store:''});
eq('佇列空不卡', A.conflicts([], RR, '墨竹亭光復'), {n:0, store:''});
eq('統計店別 off：全部＋六店（與以前相同）', A.storeChoices('off', '', STORES), [''].concat(STORES));
eq('統計店別 log：照舊全部', A.storeChoices('log', '墨竹亭光復', STORES), [''].concat(STORES));
eq('統計店別 enforce 門市：只有自己', A.storeChoices('enforce', '墨竹亭金山', STORES), ['墨竹亭金山']);
eq('統計店別 enforce 總部：全部', A.storeChoices('enforce', '*', STORES), [''].concat(STORES));
eq('要重新啟用的錯誤', ['NO_TOKEN','BAD_TOKEN','STORE_MISMATCH','VOID_OTHER',undefined].map(A.needsLogin), [true,true,false,false,false]);

// 第二輪（2026-12-24）：只有「確定無效」才刪憑證；設定壞掉、網路錯誤、伺服器錯誤一律不刪
eq('R1 要不要刪憑證（錯誤代碼）', ['BAD_TOKEN','CONFIG_BROKEN','NO_TOKEN','STORE_MISMATCH','VOID_OTHER','LOCKED',undefined,''].map(A.dropsToken), [true,false,false,false,false,false,false,false]);
eq('R1 設定壞掉也不開啟用畫面', A.needsLogin('CONFIG_BROKEN'), false);
// 後端在設定壞掉的四種寫法（多逗號、少引號、空字串、不是物件）都回 token:'config'（後端那邊由 dzy-minikit 測試驗）
for (const why of ['多逗號','少引號','空字串','不是物件']) {
  eq('R1 開頁：設定壞掉（' + why + '）有憑證→不刪、不開啟用畫面、提示稍後再試', A.bootVerdict({mode:'log', store:'', token:'config', src:'remote'}, true), {drop:false, ask:false, config:true});
}
eq('R1 開頁：enforce 設定壞掉也不刪', A.bootVerdict({mode:'enforce', store:'', token:'config'}, true), {drop:false, ask:false, config:true});
eq('R1 開頁：確定無效→刪、重新啟用', A.bootVerdict({mode:'log', store:'', token:'bad'}, true), {drop:true, ask:true, config:false});
eq('R1 開頁：沒憑證→開啟用畫面、沒東西可刪', A.bootVerdict({mode:'log', store:'', token:'none'}, false), {drop:false, ask:true, config:false});
eq('R1 開頁：有效→什麼都不做', A.bootVerdict({mode:'enforce', store:'墨竹亭光復', token:'ok'}, true), {drop:false, ask:false, config:false});
eq('R1 開頁：後端沒給 token 欄（不明）→不刪', A.bootVerdict({mode:'log', store:''}, true), {drop:false, ask:true, config:false});
eq('R1 設定修好後：同一張憑證回 ok→照常、不用重輸', A.bootVerdict({mode:'log', store:'墨竹亭金山', token:'ok'}, true).drop, false);

// 第三輪 D（2026-12-24）：畫面組 HTML 的地方一律跳脫（使用者輸入與後端回傳的文字）
const M3 = require(APP_PATH), V = M3.view, ESC = M3.esc;
eq('D esc 五個字元', ESC('<a href="x">&\'z'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;z');
eq('D esc 一般文字原樣（含 undefined、數字，跟字串相接的結果一樣）', [ESC('雞胸肉 1.5 包'), ESC(undefined), ESC(null), ESC(1.5), ESC('')], ['雞胸肉 1.5 包', 'undefined', 'null', '1.5', '']);
const LONG = '長'.repeat(250) + '<b>x</b>'.repeat(25) + 'y'.repeat(50);   // 500 字
const PAYLOADS = ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '"><svg onload=alert(1)>', "it's", 'say "hi"', 'back`tick`', 'A&B', '</td>', '🥩🔥耗損', LONG];
const outsOf = (p) => {
  const it = {品名:p, 品類:p, 單位:p, 單位成本:12, 停用:true}, it2 = {品名:p, 品類:p, 單位:p, 單位成本:12, 停用:false};
  const r = {品名:p, 耗損量:p, 單位:p, 原因:p, 原因說明:p};
  return { acItem: V.acItem(it), todayMain: V.todayMain(r), costMain: V.costMain(it), costMain2: V.costMain(it2),
    subRankItem: V.subRankItem({名稱:p, 金額:5, 佔比:p, 筆數:p}), subRankRest: V.subRankItem({其餘:p, 金額:5, 佔比:1, 筆數:2}),
    rankBody: V.rankBody({名稱:p, 金額:5, 佔比:p, 筆數:p, 明細:[1,2]}, 10, true, p), rankBody2: V.rankBody({名稱:p, 金額:5, 佔比:p, 筆數:p}, 0, false, ''),
    moreButton: V.moreButton(p) };
};
const NEUTRAL = outsOf('Q');
for (const p of PAYLOADS) {
  const o = outsOf(p);
  const bad = Object.keys(o).filter((k) => o[k].split(ESC(p)).join('Q') !== NEUTRAL[k]);   // 換回中性字＝同一個樣板：只多了跳脫後的字，沒有多出任何標籤或屬性
  const raw = /[<>&"']/.test(p) ? Object.keys(o).filter((k) => o[k].indexOf(p) >= 0) : [];
  eq('D 渲染函式 × ' + JSON.stringify(p.length > 30 ? p.slice(0, 12) + '…(' + p.length + ' 字)' : p) + '：只以跳脫後的形式出現', [bad, raw], [[], []]);
}
// 一般文字：組出來的 HTML 與 origin/main 的寫法逐字相同（下面是 origin/main 原本的組法，照抄）
const OLD = {
  acItem: (it) => '<span>' + it.品名 + '</span><small>' + it.品類 + ' · ' + calc.money(it.單位成本) + '/' + it.單位 + '</small>',
  todayMain: (r) => '<div class="rec-name">' + r.品名 + '</div>' + '<div class="rec-sub">' + r.耗損量 + ' ' + r.單位 + ' · ' + r.原因 + (r.原因說明 ? '（' + r.原因說明 + '）' : '') + '</div>',
  costMain: (it) => '<div class="rec-name">' + it.品名 + (it.停用 ? ' <span class="tag tag-off">已停用</span>' : '') + '</div>' + '<div class="rec-sub"><span class="tag">' + it.品類 + '</span>' + calc.money(it.單位成本) + ' / ' + it.單位 + '</div>',
  subRankItem: (x) => { const rest = !!x.其餘; return '<div class="r-top"><span class="r-name">' + (rest ? '其餘 ' + x.其餘 + ' 項' : x.名稱) + '</span><span class="r-amt">' + calc.money(x.金額) + '</span></div>' + '<div class="r-sub">' + x.佔比 + '%　' + x.筆數 + ' 筆</div>'; },
  rankBody: (r, top, canOpen, subLabel) => '<div class="r-top"><span class="r-name">' + r.名稱 + '</span><span class="r-amt">' + calc.money(r.金額) + '</span></div>' + '<div class="r-sub">' + r.佔比 + '%　' + r.筆數 + ' 筆' + (canOpen ? '<span class="r-hint">' + r.明細.length + ' 個' + subLabel + '</span>' : '') + '</div>' + '<div class="r-bar"><i style="width:' + (top ? Math.max(2, r.金額 / top * 100) : 0) + '%"></i></div>',
  moreButton: (n) => '<button type="button" class="more">顯示全部 ' + n + ' 項</button>'
};
const NORMAL = [{品名:'雞胸肉', 品類:'肉類', 單位:'包', 單位成本:120, 停用:false}, {品名:'外帶紙盒（大）', 品類:'包材・耗材', 單位:'個', 單位成本:4.5, 停用:true}, {品名:'沒單位', 品類:'', 單位:undefined, 單位成本:0}];
const NREC = [{品名:'雞胸肉', 耗損量:1.5, 單位:'包', 原因:'報廢', 原因說明:''}, {品名:'高麗菜', 耗損量:2, 單位:'顆', 原因:'其他', 原因說明:'掉在地上・撿不起來'}, {品名:'舊資料', 耗損量:0, 單位:'', 原因:undefined}];
const NRANK = [{名稱:'肉類', 金額:1234.5, 佔比:81.1, 筆數:3, 明細:[1,2,3]}, {名稱:'（未填）', 金額:0, 佔比:0, 筆數:1, 明細:[]}];
const same = [];
NORMAL.forEach((it) => { same.push(V.acItem(it) === OLD.acItem(it), V.costMain(it) === OLD.costMain(it)); });
NREC.forEach((r) => same.push(V.todayMain(r) === OLD.todayMain(r)));
NRANK.forEach((r) => { same.push(V.rankBody(r, 1234.5, true, '品項') === OLD.rankBody(r, 1234.5, true, '品項'), V.rankBody(r, 0, false, '原因') === OLD.rankBody(r, 0, false, '原因'), V.subRankItem(r) === OLD.subRankItem(r)); });
same.push(V.subRankItem({其餘:12, 金額:99, 佔比:3.4, 筆數:20}) === OLD.subRankItem({其餘:12, 金額:99, 佔比:3.4, 筆數:20}), V.moreButton(37) === OLD.moreButton(37));
eq('D 一般文字：組出來的 HTML 與 origin/main 逐字相同（' + same.length + ' 組）', same.every(Boolean), true);

// 第三輪 A-1：依身分移除；A-2：被擋清單裡已作廢的登記標成作廢
const j1 = {kind:'loss', rec:{id:'x1'}}, j2 = {kind:'item', item:{品名:'豆腐'}}, j3 = {kind:'loss', rec:{id:'x3'}};
const pq = [j1, j2, j3];
eq('A-1 移掉的是剛送的那一筆（不是排第一的）', [A.drop(pq, j2), pq.map((j) => j.kind + (j.rec ? j.rec.id : ''))], [true, ['lossx1', 'lossx3']]);
eq('A-1 找不到就什麼都不動', [A.drop(pq, {kind:'loss', rec:{id:'x1'}}), pq.length], [false, 2]);
const bl = [{job:{kind:'loss', rec:{id:'v1', 作廢:false}}, code:'STORE_MISMATCH'}, {job:{kind:'loss', rec:{id:'v2', 作廢:false}}, code:'STORE_MISMATCH'}, {job:{kind:'void', id:'v1'}, code:'VOID_OTHER'}];
eq('A-2 手機上作廢過的→被擋的登記也標作廢；沒作廢的不動', [A.markVoided(bl, [{id:'v1', 作廢:true}, {id:'v2', 作廢:false}]), bl[0].job.rec.作廢, bl[1].job.rec.作廢], [1, true, false]);
eq('A-2 再標一次＝0（不重複算）', A.markVoided(bl, [{id:'v1', 作廢:true}]), 0);
eq('A-2 同步列看得出已作廢', A.blockedText(bl), '有 3 筆被擋下沒送出（2 筆是別家店的資料、1 筆要作廢的不是本店紀錄），其中 1 筆已作廢（放行後仍是作廢），資料都還在手機裡，請找主管');
eq('A-2 off：被擋清單是空的＝什麼都不改', [A.markVoided([], [{id:'v1', 作廢:true}]), A.markVoided(undefined, undefined)], [0, 0]);

// 第二輪：佇列最前面被店別檢查擋下→移到被擋清單，後面的照送，一筆都不刪
eq('R4 哪些錯誤要移到被擋清單', ['STORE_MISMATCH','VOID_OTHER','NO_TOKEN','BAD_TOKEN','CONFIG_BROKEN','LOCKED',undefined].map(A.parks), [true,true,false,false,false,false,false]);
async function drain(pending, blocked, reply) {   // 照 app.js flush 的規則：成功才 shift；parks→移到被擋清單接著送；其他失敗停住
  const sent = [];
  while (pending.length) {
    const job = pending[0];
    const r = reply(job);
    if (r === 'ok') { sent.push(job.id); pending.shift(); continue; }
    if (A.parks(r)) { blocked.push(A.parkEntry(pending.shift(), {code:r, message:'擋'}, 't')); continue; }
    break;
  }
  return sent;
}
const J = (id, kind, st) => ({kind: kind || 'loss', id, rec: {id, 店別: st || '墨竹亭光復'}});
const reply1 = (j) => j.rec && j.rec.店別 === '墨竹亭金山' ? 'STORE_MISMATCH' : j.id === 'v-x' ? 'VOID_OTHER' : 'ok';
const q1 = [J('a', 'loss', '墨竹亭金山'), J('b'), J('v-x', 'void'), J('c')], b1 = [];
const total1 = q1.length;
drain(q1, b1, reply1).then((sent) => {
  eq('R4 被擋的移走、本店的照送', [sent, q1.length, b1.map((b) => [b.job.id, b.code])], [['b','c'], 0, [['a','STORE_MISMATCH'],['v-x','VOID_OTHER']]]);
  eq('R4 一筆都沒少（送出＋被擋＝原本筆數）', sent.length + b1.length + q1.length, total1);
  eq('R4 畫面文字：幾筆、原因', A.blockedText(b1), '有 2 筆被擋下沒送出（1 筆是別家店的資料、1 筆要作廢的不是本店紀錄），資料都還在手機裡，請找主管');
  eq('R4 沒被擋＝空字串（off 時同步列與以前相同）', [A.blockedText([]), A.blockedText(undefined)], ['', '']);
  const back = A.unpark([J('d')], b1);
  eq('R4 再試一次：被擋的照原順序放回最前面', back.map((j) => j.id), ['a','v-x','d']);
  const q2 = [J('a', 'loss', '墨竹亭金山')], b2 = [];
  return drain(q2, b2, () => 'NO_TOKEN').then((s2) => {
    eq('R4 還沒啟用／網路錯誤：留在佇列原地、不移走', [s2, q2.length, b2.length], [[], 1, 0]);
    console.log(JSON.stringify(out));
  });
});
"""


def main() -> int:
    src = APP.read_text(encoding="utf-8")
    if "module.exports" not in src:
        print("FAIL  src/app.js 沒有 module.exports，Node 載入不了")
        return 1
    if re.search(r"^(document|window)\.", src, re.M):
        print("FAIL  src/app.js 頂層直接碰 document/window，Node 會炸")
        return 1

    script = JS.replace("APP_PATH", json.dumps(str(APP)))
    proc = subprocess.run(["node", "-e", script], capture_output=True, text=True)
    if proc.returncode != 0:
        print("FAIL  node 執行錯誤：\n" + proc.stderr.strip())
        return 1

    results = json.loads(proc.stdout.strip().splitlines()[-1])
    bad = 0
    for r in results:
        if r["ok"]:
            print(f"  ok   {r['name']}")
        else:
            bad += 1
            print(f"  FAIL {r['name']}: got={r['got']!r} want={r['want']!r}")
    print(f"\n{len(results) - bad}/{len(results)} 通過")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
