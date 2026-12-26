#!/usr/bin/env node
'use strict';

/*
 * index.html のアプリ本体のテストです。ブラウザもネットワークも使いません。
 *
 *   node tools/test_app.js
 *
 * index.html から <script> の中身を取り出し、DOM・localStorage・fetch を差し替えた
 * 関数として実行して、描画結果の文字列を検査します。
 */

var fs = require('fs');
var path = require('path');

var pass = 0;
var fail = 0;

function check(name, actual, expected) {
  var a = JSON.stringify(actual);
  var e = JSON.stringify(expected);
  if (a === e) {
    pass += 1;
    console.log('  ok   ' + name);
  } else {
    fail += 1;
    console.log('  NG   ' + name);
    console.log('       期待: ' + e);
    console.log('       実際: ' + a);
  }
}

function has(name, text, needle) {
  check(name, text.indexOf(needle) >= 0, true);
}

var source = (function () {
  var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  var m = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!m) { throw new Error('index.html に <script> が見つかりません'); }
  return m[1];
}());

/* アプリを隔離環境で起動する。戻り値でクリックや描画結果を触れる */
function boot(opts) {
  opts = opts || {};
  var appEl = { innerHTML: '', addEventListener: function () { } };
  var els = {};
  var handlers = {};
  var calls = [];
  var inputHooks = {};
  var downloads = [];

  var doc = {
    addEventListener: function (t, f) { handlers[t] = f; },
    getElementById: function (id) {
      if (id === 'app') { return appEl; }
      if (!els[id]) {
        els[id] = {
          value: '',
          innerHTML: '',
          addEventListener: function (t, f) { inputHooks[id] = f; }
        };
      }
      return els[id];
    },
    createElement: function () {
      return { style: {}, appendChild: function () { }, click: function () { }, select: function () { } };
    },
    body: { appendChild: function () { }, removeChild: function () { } }
  };
  var store = {};
  if (opts.saved) { store['lotoStatsApp.v1'] = JSON.stringify(opts.saved); }
  var storage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { store[k] = v; }
  };
  var served = opts.served || {};
  function fakeFetch(url) {
    calls.push(url);
    if (Object.prototype.hasOwnProperty.call(served, url)) {
      return Promise.resolve({
        ok: true, status: 200,
        text: function () { return Promise.resolve(served[url]); }
      });
    }
    return Promise.resolve({
      ok: false, status: 404,
      text: function () { return Promise.resolve(''); }
    });
  }

  /* ファイルの中身は文字列で渡し、読み終わりをすぐ呼ぶ */
  function FakeReader() { }
  FakeReader.prototype.readAsText = function (file) {
    this.result = file.text;
    this.onload();
  };

  var runner = new Function(
    'window', 'document', 'localStorage', 'navigator', 'location',
    'alert', 'confirm', 'fetch', 'Blob', 'URL', 'FileReader',
    source
  );
  runner(
    { addEventListener: function () { } },
    doc,
    storage,
    { onLine: true },
    { protocol: opts.protocol || 'https:' },
    function (m) { calls.push('[alert] ' + m); },
    function () { return true; },
    fakeFetch,
    function (parts) { downloads.push(parts.join('')); },
    { createObjectURL: function () { return ''; }, revokeObjectURL: function () { } },
    FakeReader
  );

  return {
    html: function () { return appEl.innerHTML; },
    text: function () { return appEl.innerHTML.replace(/<[^>]*>/g, '|').replace(/\|+/g, '|'); },
    els: els,
    calls: calls,
    store: store,
    status: function () { return (els.fetchStatus ? els.fetchStatus.innerHTML : '').replace(/<[^>]*>/g, ''); },
    setPaste: function (v) {
      els.paste = els.paste || { value: '', addEventListener: function (t, f) { inputHooks.paste = f; } };
      els.paste.value = v;
      if (inputHooks.paste) { inputHooks.paste(); }
    },
    pickFile: function (text) {
      var el = els.fileIn;
      el.files = [{ text: text }];
      if (inputHooks.fileIn) { inputHooks.fileIn(); }
    },
    downloads: downloads,
    click: function (attrs) {
      handlers.click({
        target: {
          getAttribute: function (k) {
            return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
          },
          parentNode: null
        }
      });
    },
    set: function (key, value, type) {
      handlers.change({
        target: {
          getAttribute: function (k) { return k === 'data-set' ? key : null; },
          type: type || 'text',
          value: value,
          checked: value === true
        }
      });
    }
  };
}

/* 手で数えられる4回分。各項目の期待値はコメントのとおり */
var SAMPLE = [
  { no: 104, date: null, main: [1, 2, 3, 11, 21, 31], bonus: [5] },
  { no: 103, date: null, main: [2, 5, 9, 14, 22, 33], bonus: [40] },
  { no: 102, date: null, main: [5, 6, 7, 8, 19, 29], bonus: [12] },
  { no: 101, date: null, main: [10, 20, 30, 40, 41, 42], bonus: [1] }
];

console.log('① 出現回数の集計');
var a = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: SAMPLE, loto7: [] } } });
a.click({ 'data-act': 'tab', 'data-t': 'freq' });
var freq = a.text();
has('対象期間の表示', freq, '対象: 第101回 〜 第104回（4回分）');
has('延べ出現数は 4回×6個', freq, '24個');
has('2回出た数字は2個（02と05）', freq, '出現回数2回 : 2個');
has('1回出た数字は20個', freq, '出現回数1回 : 20個');
has('未出現は21個', freq, '出現回数0回 : 21個');
check('出現回数の内訳の合計が43個', 2 + 20 + 21, 43);

console.log('② 条件別の出現確率');
var b = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: SAMPLE, loto7: [] } } });
b.click({ 'data-act': 'tab', 'data-t': 'cond' });
var cond = b.text();
has('引っ張り1個が2回', cond, '引っ張り 1個|2 / 3|66.7%');
has('引っ張りなしが1回', cond, '引っ張りなし（0個）|1 / 3|33.3%');
has('3連続ありが2回', cond, '3連続あり|2 / 4|50.0%');
has('4連続以上が1回', cond, '4連続以上あり|1 / 4|25.0%');
has('末尾3個一致以上が2回', cond, '3個一致以上あり|2 / 4|50.0%');
has('合計値レンジ', cond, '69〜183');
has('明細の引っ張り表示', cond, '1（02）');
has('明細の連続表示', cond, '05-06-07-08');
has('明細の末尾表示', cond, '10・20・30・40');

console.log('予想の生成');
var c = boot({ saved: { game: 'loto6', windowSize: 24, predictCount: 5, data: { loto6: SAMPLE, loto7: [] } } });
c.click({ 'data-act': 'tab', 'data-t': 'pred' });
c.click({ 'data-act': 'gen' });
var picks = c.html().match(/<span class="chip pick">(\d+)<\/span>/g) || [];
check('5口×6個＝30個の数字を生成', picks.length, 30);
var okSets = true;
for (var p = 0; p < 5; p++) {
  var set = picks.slice(p * 6, p * 6 + 6).map(function (x) { return Number(x.replace(/\D/g, '')); });
  var seen = {};
  for (var q = 0; q < set.length; q++) {
    if (set[q] < 1 || set[q] > 43 || seen[set[q]]) { okSets = false; }
    seen[set[q]] = 1;
  }
}
check('各口が1〜43の重複なし6個', okSets, true);

console.log('貼り付け取り込み');
var d = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
d.setPaste([
  '第1900回 2026年5月2日 03 11 19 24 35 41 (07)',
  '1899,2026/04/29,5,12,18,26,33,43,9',
  '第1898回\t2026.4.25\t2 8 14 20 29 38 [16]',
  '01 04 17 22 31 36 40',
  'ここは数字のない行',
  '第1897回 2026年4月22日 03 11 19 24 35 99 (07)'
].join('\n'));
d.click({ 'data-act': 'import' });
var dataText = d.text();
has('4件取り込み', dataText, '保有データ（4件）');
has('回号と日付を読む', dataText, '2026-05-02');
has('カンマ区切りを読む', dataText, '05 12 18 26 33 43');
has('タブ区切りと角かっこを読む', dataText, '02 08 14 20 29 38');
check('範囲外の数字を含む行を弾く', dataText.indexOf('1897') < 0, true);

console.log('みずほのページをコピーして貼り付け');
var pageCopy = [
  'ロト6抽せん数字一覧表',
  '更新日：2026年9月21日 月曜日',
  '2026年9月分　（第2134回〜第2139回）',
  '回別\t第2139回',
  '抽せん日\t2026年9月21日',
  '本数字\t03\t06\t23\t34\t36\t43',
  'ボーナス数字\t(29)',
  '1等\t1口\t451,342,500円',
  '2等\t5口\t14,016,800円',
  '3等\t243口\t311,400円',
  '4等\t11,392口\t7,000円',
  '5等\t180,788口\t1,000円',
  '販売実績額\t1,422,544,400円',
  'キャリーオーバー\t0円',
  '回別\t第2138回',
  '抽せん日\t2026年9月17日',
  '本数字\t09\t16\t21\t26\t38\t40',
  'ボーナス数字\t(12)',
  '1等\t該当なし\t該当なし',
  '2等\t6口\t10,887,100円'
].join('\n');
var pc = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
pc.setPaste(pageCopy);
pc.click({ 'data-act': 'import' });
var pcText = pc.text();
has('ページのコピーから2件読む', pcText, '保有データ（2件）');
has('第2139回の本数字', pcText, '03 06 23 34 36 43');
has('第2139回のボーナス', pcText, '(29)');
has('第2138回の本数字', pcText, '09 16 21 26 38 40');
has('抽せん日も読む', pcText, '2026-09-21');
check('見出しの第2134回を取り込まない', pcText.indexOf('2134') < 0, true);
check('賞金額を回号にしない', pcText.indexOf('451') < 0, true);

var pc7 = boot({ saved: { game: 'loto7', data: { loto6: [], loto7: [] } } });
pc7.setPaste([
  'ロト7抽せん数字一覧表',
  '2026年9月分　（第693回〜第695回）',
  '回別\t第695回',
  '抽せん日\t2026年9月18日',
  '本数字\t05\t06\t11\t16\t22\t24\t34',
  'ボーナス数字\t(15)\t(18)',
  '1等\t1口\t1,200,000,000円',
  '回別\t第694回',
  '抽せん日\t2026年9月11日',
  '本数字\t03\t13\t24\t26\t30\t31\t36',
  'ボーナス数字\t(23)\t(34)',
  '1等\t1口\t1,200,000,000円'
].join('\n'));
pc7.click({ 'data-act': 'import' });
var pc7Text = pc7.text();
has('ロト7もページのコピーから読む', pc7Text, '保有データ（2件）');
has('ロト7の本数字', pc7Text, '05 06 11 16 22 24 34');
has('ロト7のボーナス2個', pc7Text, '(15 18)');

console.log('回ごとに1行の一覧表を貼り付け');
var listRows6 = [
  '回別\t抽選日\t本数字\tボーナス数字\t1等\t口数\t当せん金\tキャリーオーバー',
  '第2139回\t2026/9/21\t03\t06\t23\t34\t36\t43\t29\t1\t4億5,134万円\t0円',
  '第2138回\t2026/9/17\t09\t16\t21\t26\t38\t40\t12\t0\t該当なし\t2億円',
  '第2135回\t2026/9/7\t07\t13\t32\t34\t37\t39\t41\t0\t該当なし\t2億円',
  '第2133回\t2026/8/31\t01\t11\t14\t20\t29\t38\t27\t1\t2億円\t3千万円',
  '第2130回\t2026/8/20\t12\t18\t35\t40\t41\t43\t03\t1\t5億1,009万円\t0円'
].join('\n');
var lr = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
lr.setPaste(listRows6);
lr.click({ 'data-act': 'import' });
var lrText = lr.text();
has('5件読む', lrText, '保有データ（5件）');
has('スラッシュ区切りの日付を読む', lrText, '2026-09-21');
has('日付の数字を当せん番号にしない', lrText, '03 06 23 34 36 43');
check('日付の 9 と 21 が混ざらない', lrText.indexOf('03 06 09 21 23 34') < 0, true);
has('1桁の月日も読む', lrText, '2026-09-07');
has('当せん金の数字を拾わない', lrText, '12 18 35 40 41 43');
has('該当なしの回も読む', lrText, '09 16 21 26 38 40');

var listRows7 = [
  '回別\t抽選日\t本数字\tbonus数字\t1等\t口数\t当せん金\tキャリーオーバー',
  '第695回\t2026/9/18\t05\t06\t11\t16\t22\t24\t34\t15\t18\t1\t12億円\t8億円',
  '第692回\t2026/8/28\t07\t09\t15\t18\t20\t28\t31\t21\t34\t0\t該当なし\t25億円'
].join('\n');
var lr7 = boot({ saved: { game: 'loto7', data: { loto6: [], loto7: [] } } });
lr7.setPaste(listRows7);
lr7.click({ 'data-act': 'import' });
var lr7Text = lr7.text();
has('ロト7も2件読む', lr7Text, '保有データ（2件）');
has('ロト7の本数字7個', lr7Text, '05 06 11 16 22 24 34');
has('ロト7のボーナス2個', lr7Text, '(15 18)');
has('ロト7の該当なしの回', lr7Text, '07 09 15 18 20 28 31');

console.log('取り込みは常に追加になる');
var addOnly = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
addOnly.setPaste('第2139回 2026/9/21 03 06 23 34 36 43 29 1 4億5,134万円 0円');
addOnly.click({ 'data-act': 'import' });
addOnly.setPaste('第2138回 2026/9/17 09 16 21 26 38 40 12 0 該当なし 2億円');
addOnly.click({ 'data-act': 'import' });
has('前に入れた回が消えない', addOnly.text(), '保有データ（2件）');
check('読込・新規・重複の件数を伝える',
  /1件読込 ／ 1件新規追加/.test(addOnly.calls.join(' ')), true);
addOnly.setPaste([
  '第2139回 2026/9/21 03 06 23 34 36 43 29 1 4億5,134万円 0円',
  '第2138回 2026/9/17 09 16 21 26 38 40 12 0 該当なし 2億円',
  '第2137回 2026/9/14 04 08 10 25 28 33 09 2 3億7,014万円 0円'
].join('\n'));
addOnly.click({ 'data-act': 'import' });
has('同じ回は重複しない', addOnly.text(), '保有データ（3件）');
check('重複の件数も伝える',
  /3件読込 ／ 1件新規追加 ／ 2件取込済（重複）/.test(addOnly.calls.join(' ')), true);

console.log('書き出したJSON・CSVの取り込み');
/* 以下の並びは取り込みの動作を確かめるための作り物で、実際の当せん番号ではない */
var EXP6 = [
  { no: 205, date: '2026-03-05', main: [3, 11, 19, 24, 35, 41], bonus: [7] },
  { no: 204, date: '2026-03-02', main: [1, 8, 15, 22, 30, 43], bonus: [12] },
  { no: 203, date: null, main: [2, 9, 16, 27, 33, 40], bonus: [21] }
];
var src6 = boot({ saved: { game: 'loto6', data: { loto6: EXP6, loto7: [] } } });
src6.click({ 'data-act': 'export-json' });
src6.click({ 'data-act': 'export-csv' });
var json6 = src6.downloads[0];
var csv6 = src6.downloads[1];
check('JSONとCSVを書き出せる', typeof json6 === 'string' && typeof csv6 === 'string', true);

function rowsOf(app) { return JSON.parse(app.store['lotoStatsApp.v1']).data; }

var jIn = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
has('ファイルを選ぶ欄がある', jIn.html(), 'type="file" id="fileIn"');
jIn.pickFile(json6);
check('書き出したJSONをファイルから取り込むと元と同じ', rowsOf(jIn).loto6, EXP6);
check('JSONの件数を伝える', /3件読込 ／ 3件新規追加/.test(jIn.calls.join(' ')), true);
jIn.pickFile(json6);
check('同じJSONを入れ直しても重複しない', rowsOf(jIn).loto6.length, 3);
check('重複として伝える', /3件読込 ／ 0件新規追加 ／ 3件取込済（重複）/.test(jIn.calls.join(' ')), true);

var cIn = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
cIn.pickFile(csv6);
check('書き出したCSVをファイルから取り込むと元と同じ', rowsOf(cIn).loto6, EXP6);

var pIn = boot({ saved: { game: 'loto6', pasteOrder: 'old', data: { loto6: [], loto7: [] } } });
pIn.setPaste(json6);
pIn.click({ 'data-act': 'import' });
check('JSONの中身を貼り付けても取り込める', rowsOf(pIn).loto6, EXP6);
var pcIn = boot({ saved: { game: 'loto6', pasteOrder: 'old', data: { loto6: [], loto7: [] } } });
pcIn.setPaste(csv6);
pcIn.click({ 'data-act': 'import' });
check('CSVの中身を貼り付けても取り込める', rowsOf(pcIn).loto6, EXP6);
check('CSVの見出し行を読み飛ばしとして数えない', /読み飛ばし/.test(pcIn.calls.join(' ')), false);

var xls = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
xls.pickFile('\uFEFFno,date,ロト6_main,bonus\r\n205,2026/3/5,03 11 19 24 35 41,07\r\n');
check('BOM付き・引用符なし・スラッシュの日付のCSVも読む', rowsOf(xls).loto6, [EXP6[0]]);

var EXP7 = [{ no: 80, date: '2026-03-06', main: [2, 6, 11, 18, 23, 29, 35], bonus: [9, 31] }];
var src7 = boot({ saved: { game: 'loto7', data: { loto6: [], loto7: EXP7 } } });
src7.click({ 'data-act': 'export-json' });
src7.click({ 'data-act': 'export-csv' });
var wrongJ = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
wrongJ.pickFile(src7.downloads[0]);
check('ロト7のJSONをロト6に入れない', rowsOf(wrongJ).loto6.length, 0);
check('ロト7のデータだと伝える', /ロト7のデータです/.test(wrongJ.calls.join(' ')), true);
var wrongC = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
wrongC.pickFile(src7.downloads[1]);
check('ロト7のCSVをロト6に入れない', (wrongC.store['lotoStatsApp.v1'] ? rowsOf(wrongC).loto6.length : 0), 0);
check('ロト7のCSVだと伝える', /ロト7のCSVです/.test(wrongC.calls.join(' ')), true);
var ok7 = boot({ saved: { game: 'loto7', data: { loto6: [], loto7: [] } } });
ok7.pickFile(src7.downloads[1]);
check('ロト7のCSVはロト7に入る', rowsOf(ok7).loto7, EXP7);

var bad = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
bad.pickFile(JSON.stringify([
  { no: 301, date: null, main: [1, 2, 3, 4, 5, 44], bonus: [7] },
  { no: 300, date: null, main: [1, 2, 3, 4, 5, 6], bonus: [6] },
  { no: 299, date: null, main: [1, 2, 3, 4, 5, 6], bonus: [7] }
]));
check('範囲外・重複のある回は取り込まない', rowsOf(bad).loto6.map(function (d) { return d.no; }), [299]);
check('読み飛ばした件を伝える', /読み飛ばし 2行/.test(bad.calls.join(' ')), true);
var other = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
other.pickFile('第2139回 2026/9/21 03 06 23 34 36 43 29');
check('書き出し以外のファイルは取り込まない', /書き出したJSON・CSVではありません/.test(other.calls.join(' ')), true);

console.log('予想の作り方の説明');
var ex = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: SAMPLE, loto7: [] } } });
ex.click({ 'data-act': 'tab', 'data-t': 'pred' });
var exText = ex.text();
has('帯の分け方を説明する', exText, '数字を3つの帯に分ける');
has('帯が混ざることを説明する', exText, '加熱帯だけで揃うわけではなく');
has('帯の中は等確率だと明記', exText, '等確率');
has('確率は上がらないと明記', exText, 'この操作で当せん確率は上がりません');

console.log('頻度帯（利用者提供の実データ8回分で確認）');
/*
 * 第2139回〜第2130回のロト6当せん番号（利用者が画面から取り込んだもの）。
 * 8回 × 6個 ＝ 48個。期待値 8×6÷43 ＝ 1.116回、標準偏差 0.98回 なので、
 * 境目は 1.606回 と 0.626回。つまり 2回以上が加熱帯、1回が標準帯、0回が低頻度帯になる。
 */
var REAL8 = [
  { no: 2139, date: '2026-09-21', main: [3, 6, 23, 34, 36, 43], bonus: [29] },
  { no: 2138, date: '2026-09-17', main: [9, 16, 21, 26, 38, 40], bonus: [12] },
  { no: 2137, date: '2026-09-14', main: [4, 8, 10, 25, 28, 33], bonus: [9] },
  { no: 2136, date: '2026-09-10', main: [6, 7, 33, 37, 41, 43], bonus: [42] },
  { no: 2135, date: '2026-09-07', main: [7, 13, 32, 34, 37, 39], bonus: [41] },
  { no: 2134, date: '2026-09-03', main: [5, 9, 10, 19, 26, 35], bonus: [18] },
  { no: 2133, date: '2026-08-31', main: [1, 11, 14, 20, 29, 38], bonus: [27] },
  { no: 2130, date: '2026-08-20', main: [12, 18, 35, 40, 41, 43], bonus: [3] }
];
var bd = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: REAL8, loto7: [] } } });
bd.click({ 'data-act': 'tab', 'data-t': 'freq' });
var bdText = bd.text();
has('加熱帯の個数（2回以上の13個）', bdText, '加熱帯（13個）');
has('標準帯の個数（1回の21個）', bdText, '標準帯（21個）');
has('低頻度帯の個数（0回の9個）', bdText, '低頻度帯（9個）');
check('3つの帯で全数字を覆う', 13 + 21 + 9, 43);

bd.click({ 'data-act': 'tab', 'data-t': 'cond' });
var compText = bd.text();
has('第2139回の構成（加熱3・標準3・低0）が数えられている', compText, '3個|3個|0個');
has('帯の組み合わせを表示', compText, '頻度帯の組み合わせ');

console.log('帯の構成どおりに選ぶこと');
var bp = boot({ saved: { game: 'loto6', windowSize: 24, predictCount: 10, bandMode: 'manual',
  bandHot: 2, bandMid: 3, bandCold: 1, useCarry: false, useConsec: false,
  useTail: false, useSum: false, useOdd: false, data: { loto6: REAL8, loto7: [] } } });
bp.click({ 'data-act': 'tab', 'data-t': 'pred' });
bp.click({ 'data-act': 'gen' });
var bpHtml = bp.html();
var bands = bpHtml.match(/加熱 (\d+)個 ／ 標準 (\d+)個 ／ 低頻度 (\d+)個/g) || [];
check('10口すべてに帯の内訳が出る', bands.length, 10);
var allMatch = true;
for (var z = 0; z < bands.length; z++) {
  if (bands[z] !== '加熱 2個 ／ 標準 3個 ／ 低頻度 1個') { allMatch = false; }
}
check('指定した 加熱2・標準3・低頻度1 のとおりに選ばれる', allMatch, true);
has('v1.53以前の保存（幅なし）をそのまま読める', bp.html(), 'data-set="bandHotMin"');

var bad = boot({ saved: { game: 'loto6', windowSize: 24, bandMode: 'manual',
  bandHotMin: 6, bandHotMax: 6, bandMidMin: 6, bandMidMax: 6, bandColdMin: 6, bandColdMax: 6,
  data: { loto6: REAL8, loto7: [] } } });
bad.click({ 'data-act': 'tab', 'data-t': 'pred' });
bad.click({ 'data-act': 'gen' });
has('合計が合わないときは理由を出す', bad.text(), '合計が6個になる組み合わせがありません');

var rev = boot({ saved: { game: 'loto6', windowSize: 24, bandMode: 'manual',
  bandHotMin: 4, bandHotMax: 2, data: { loto6: REAL8, loto7: [] } } });
rev.click({ 'data-act': 'tab', 'data-t': 'pred' });
has('下限が上限を超えたら理由を出す', rev.text(), '加熱帯は下限（4個）が上限（2個）を超えています');

console.log('帯ごとの個数に幅を持たせること');
var rng = boot({ saved: { game: 'loto6', windowSize: 24, predictCount: 20, bandMode: 'manual',
  bandHotMin: 2, bandHotMax: 3, bandMidMin: 2, bandMidMax: 3, bandColdMin: 1, bandColdMax: 1,
  useCarry: false, useConsec: false, useTail: false, useSum: false, useOdd: false,
  data: { loto6: REAL8, loto7: [] } } });
rng.click({ 'data-act': 'tab', 'data-t': 'pred' });
var rngText = rng.text();
has('上限と下限の両方を選べる', rng.html(), 'data-set="bandHotMax"');
has('組み合わせの数を伝える', rngText, '合計6個になる組み合わせ2通りから');
has('組み合わせを並べて見せる', rng.html(), '<span class="chip">2-3-1</span>');
has('もう一方の組み合わせも見せる', rng.html(), '<span class="chip">3-2-1</span>');

rng.click({ 'data-act': 'gen' });
var rngBands = rng.html().match(/加熱 (\d+)個 ／ 標準 (\d+)個 ／ 低頻度 (\d+)個/g) || [];
var inRange = rngBands.length === 20;
var seenPat = {};
for (var rz = 0; rz < rngBands.length; rz++) {
  var pm = rngBands[rz].match(/加熱 (\d+)個 ／ 標準 (\d+)個 ／ 低頻度 (\d+)個/);
  var ph = Number(pm[1]);
  var pmid = Number(pm[2]);
  var pc = Number(pm[3]);
  if (ph < 2 || ph > 3 || pmid < 2 || pmid > 3 || pc !== 1) { inRange = false; }
  seenPat[ph + '-' + pmid + '-' + pc] = 1;
}
check('20口すべてが指定した幅の中に収まる', inRange, true);
check('幅の中の組み合わせが両方とも使われる',
  seenPat['2-3-1'] === 1 && seenPat['3-2-1'] === 1, true);

/*
 * 帯の数字そのものが足りない場合。同じ6個だけが出続ける作り物の並びで、
 * 標準帯が0個になる。当せん番号ではない。
 */
var SAME = [];
for (var si = 0; si < 12; si++) {
  SAME.push({ no: 800 - si, date: null, main: [1, 2, 3, 4, 5, 6], bonus: [7] });
}
var poor = boot({ saved: { game: 'loto6', windowSize: 12, bandMode: 'manual',
  bandHotMin: 5, bandHotMax: 5, bandMidMin: 1, bandMidMax: 1, bandColdMin: 0, bandColdMax: 0,
  data: { loto6: SAME, loto7: [] } } });
poor.click({ 'data-act': 'tab', 'data-t': 'pred' });
has('帯の数字が足りないときは中身を示す', poor.text(), '加熱帯6個・標準帯0個・低頻度帯37個です');

var avgFew = boot({ saved: { game: 'loto6', windowSize: 24, bandMode: 'manual',
  data: { loto6: REAL8, loto7: [] } } });
avgFew.click({ 'data-act': 'tab', 'data-t': 'pred' });
has('履歴が足りないときは平均にも断り書きを出す', avgFew.text(), 'この平均は対象期間そのもので帯を決めて数えた値です');


var auto = boot({ saved: { game: 'loto6', windowSize: 24, predictCount: 5,
  data: { loto6: REAL8, loto7: [] } } });
auto.click({ 'data-act': 'tab', 'data-t': 'pred' });
auto.click({ 'data-act': 'gen' });
var autoBands = auto.html().match(/加熱 (\d+)個 ／ 標準 (\d+)個 ／ 低頻度 (\d+)個/g) || [];
check('自動でも5口生成する', autoBands.length, 5);
var inPast = true;
var pastKeys = {};
for (var r2 = 0; r2 < REAL8.length; r2++) {
  var hot = 0, mid = 0, cold = 0;
  for (var n2 = 0; n2 < REAL8[r2].main.length; n2++) {
    var cnt = 0;
    for (var r3 = 0; r3 < REAL8.length; r3++) {
      if (REAL8[r3].main.indexOf(REAL8[r2].main[n2]) >= 0) { cnt += 1; }
    }
    if (cnt >= 2) { hot += 1; } else if (cnt === 1) { mid += 1; } else { cold += 1; }
  }
  pastKeys['加熱 ' + hot + '個 ／ 標準 ' + mid + '個 ／ 低頻度 ' + cold + '個'] = 1;
}
for (var a2 = 0; a2 < autoBands.length; a2++) {
  if (!pastKeys[autoBands[a2]]) { inPast = false; }
}
check('自動のときは過去に実際にあった構成だけを使う', inPast, true);

console.log('1口だけの作り直し');
function setsOf(view) {
  var chipsAll = view.html().match(/<span class="chip pick">(\d+)<\/span>/g) || [];
  var out = [];
  for (var i = 0; i < chipsAll.length; i += 6) {
    out.push(chipsAll.slice(i, i + 6).map(function (x) { return x.replace(/\D/g, ''); }).join(' '));
  }
  return out;
}
var rg = boot({ saved: { game: 'loto6', windowSize: 24, predictCount: 5,
  useCarry: false, useConsec: false, useTail: false, useSum: false, useOdd: false,
  data: { loto6: REAL8, loto7: [] } } });
rg.click({ 'data-act': 'tab', 'data-t': 'pred' });
rg.click({ 'data-act': 'gen' });
var before = setsOf(rg);
check('5口できている', before.length, 5);
check('作り直しボタンが口ごとにある',
  (rg.html().match(/data-act="regen"/g) || []).length, 5);

rg.click({ 'data-act': 'regen', 'data-i': '2' });
var after = setsOf(rg);
check('口数は変わらない', after.length, 5);
check('1口目はそのまま', after[0], before[0]);
check('2口目はそのまま', after[1], before[1]);
check('4口目はそのまま', after[3], before[3]);
check('5口目はそのまま', after[4], before[4]);
check('指定した3口目だけが入れ替わる', after[2] !== before[2], true);
check('作り直すと必ず別の組み合わせになる', after.indexOf(before[2]), -1);
var dup = false;
for (var d1 = 0; d1 < after.length; d1++) {
  for (var d2 = d1 + 1; d2 < after.length; d2++) { if (after[d1] === after[d2]) { dup = true; } }
}
check('他の口と重複しない', dup, false);
var nums3 = after[2].split(' ').map(Number);
var uniq3 = {};
var ok3 = nums3.length === 6;
for (var u = 0; u < nums3.length; u++) {
  if (nums3[u] < 1 || nums3[u] > 43 || uniq3[nums3[u]]) { ok3 = false; }
  uniq3[nums3[u]] = 1;
}
check('作り直した口も1〜43の重複なし6個', ok3, true);

var rgm = boot({ saved: { game: 'loto6', windowSize: 24, predictCount: 3, bandMode: 'manual',
  bandHot: 2, bandMid: 3, bandCold: 1, useCarry: false, useConsec: false,
  useTail: false, useSum: false, useOdd: false, data: { loto6: REAL8, loto7: [] } } });
rgm.click({ 'data-act': 'tab', 'data-t': 'pred' });
rgm.click({ 'data-act': 'gen' });
rgm.click({ 'data-act': 'regen', 'data-i': '0' });
var mb = rgm.html().match(/加熱 (\d+)個 ／ 標準 (\d+)個 ／ 低頻度 (\d+)個/g) || [];
var keepManual = true;
for (var k3 = 0; k3 < mb.length; k3++) {
  if (mb[k3] !== '加熱 2個 ／ 標準 3個 ／ 低頻度 1個') { keepManual = false; }
}
check('手動指定は作り直しても守られる', keepManual && mb.length === 3, true);

console.log('帯の集計に自分自身を含めないこと');
/*
 * 解析の動作を確かめるための作り物の並びで、当せん番号ではない。
 * 43で互いに異なる7つのずらし幅を使うので、6個の本数字とボーナスは必ず重複しない。
 */
var MECH = [];
for (var mi = 0; mi < 48; mi++) {
  var offs = [0, 5, 11, 17, 23, 31, 37];
  var nums = offs.map(function (o) { return ((mi * 7 + o) % 43) + 1; });
  MECH.push({ no: 900 - mi, date: null, main: nums.slice(0, 6).sort(function (a, b) { return a - b; }), bonus: [nums[6]] });
}

/* その回より前の n 回がそろった回だけで帯を決める、独立した実装 */
function expectedComposition(all, n, max, mainCount) {
  var map = {};
  var used = 0;
  for (var i = 0; i < n; i++) {
    var back = all.slice(i + 1, i + 1 + n);
    if (back.length < n) { break; }
    var cnt = [];
    var j;
    for (j = 0; j <= max; j++) { cnt.push(0); }
    for (j = 0; j < back.length; j++) {
      for (var b = 0; b < back[j].main.length; b++) { cnt[back[j].main[b]] += 1; }
    }
    var pr = mainCount / max;
    var e = back.length * pr;
    var sd = Math.sqrt(back.length * pr * (1 - pr));
    var hi = e + sd * 0.5;
    var lo = e - sd * 0.5;
    var pat = { hot: 0, mid: 0, cold: 0 };
    for (var m = 0; m < all[i].main.length; m++) {
      var c = cnt[all[i].main[m]];
      pat[c > hi ? 'hot' : (c < lo ? 'cold' : 'mid')] += 1;
    }
    var key = pat.hot + '-' + pat.mid + '-' + pat.cold;
    map[key] = (map[key] || 0) + 1;
    used += 1;
  }
  return { map: map, used: used };
}

var mech = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: MECH, loto7: [] } } });
mech.click({ 'data-act': 'tab', 'data-t': 'cond' });
var mechHtml = mech.html();
var exp = expectedComposition(MECH, 24, 43, 6);

var shown = {};
var rowRe = /<td class="l">(\d+)個<\/td><td class="l">(\d+)個<\/td><td class="l">(\d+)個<\/td><td>(\d+)回<\/td>/g;
var rm;
while ((rm = rowRe.exec(mechHtml)) !== null) {
  shown[rm[1] + '-' + rm[2] + '-' + rm[3]] = Number(rm[4]);
}
function sortedPairs(o) {
  return Object.keys(o).sort().map(function (k) { return k + ':' + o[k]; });
}
check('その回より前だけで数えた結果と一致する', sortedPairs(shown), sortedPairs(exp.map));
check('窓も標本数もそろった24回ぶんを集計している', exp.used, 24);
check('自分自身を含める数え方には戻っていない',
  mechHtml.indexOf('履歴が足りないため') < 0, true);
has('前のデータだけで決めていると明記', mech.text(), 'その回より前のデータだけで決めています');
has('そろった回だけを数えたと明記', mech.text(), '直前24回がそろった24回ぶんを集計しています');
check('窓が短い回を混ぜていない', mech.text().indexOf('窓の長さがそろわない回は数えていません') >= 0, true);

console.log('窓の長さがそろわない回を混ぜないこと');
/*
 * 保有が対象回数の2倍に足りない並び（30件・対象24回）。窓と標本数の両方が
 * そろう長さに揃え直すことを確かめる。作り物であり当せん番号ではない。
 */
var HALF = MECH.slice(0, 30);
var halfBoot = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: HALF, loto7: [] } } });
halfBoot.click({ 'data-act': 'tab', 'data-t': 'cond' });
var halfText = halfBoot.text();
var expHalf = expectedComposition(HALF, 15, 43, 6);
check('直前15回にそろえて15回ぶん数える', expHalf.used, 15);
has('そろえた長さを伝える', halfText, '帯の判定を直前15回にそろえて15回ぶん数えています');
has('必要な保有件数を伝える', halfText, '保有が48件になると');
check('揃え直した窓と標本数が一致する', expHalf.used, 15);
check('自分自身を含める数え方には落ちていない',
  halfText.indexOf('履歴が足りないため') < 0, true);

function shownComposition(html) {
  var out = {};
  var re = /<td class="l">(\d+)個<\/td><td class="l">(\d+)個<\/td><td class="l">(\d+)個<\/td><td>(\d+)回<\/td>/g;
  var m;
  while ((m = re.exec(html)) !== null) { out[m[1] + '-' + m[2] + '-' + m[3]] = Number(m[4]); }
  return out;
}
check('短い窓にそろえた結果と一致する',
  sortedPairs(shownComposition(halfBoot.html())), sortedPairs(expHalf.map));

/* 「全件」は対象期間が保有データ全体なので、そろう回が1件も取れない */
var allWin = boot({ saved: { game: 'loto6', windowSize: 0, data: { loto6: MECH, loto7: [] } } });
allWin.click({ 'data-act': 'tab', 'data-t': 'cond' });
var allText = allWin.text();
var expAll = expectedComposition(MECH, 24, 43, 6);
check('全件でも24回にそろえて24回ぶん数える', expAll.used, 24);
has('全件のときも長さをそろえる', allText, '帯の判定を直前24回にそろえて24回ぶん数えています');
has('全件のときの直し方を伝える', allText, '集計対象を24回以下にするか');
check('全件で長さの違う窓を混ぜていない',
  sortedPairs(shownComposition(allWin.html())), sortedPairs(expAll.map));

console.log('帯ごとの平均個数の表示');
var avg = boot({ saved: { game: 'loto6', windowSize: 24, bandMode: 'manual',
  data: { loto6: MECH, loto7: [] } } });
avg.click({ 'data-act': 'tab', 'data-t': 'pred' });
var avgText = avg.text();
has('平均と範囲の見出しを出す', avg.html(), '<th>平均</th><th>範囲</th>');
has('何回ぶんの平均かを伝える', avgText, '過去24回（帯の判定は直前24回）');
var avgRow = avg.html().match(/<td class="l">加熱帯<\/td><td>([\d.]+)個<\/td><td>(\d+)〜(\d+)個<\/td><td>(\d+)個<\/td>/);
check('加熱帯の平均を1行で出す', avgRow !== null, true);

/* 同じ材料から独立に平均と範囲を出して突き合わせる */
var expAvg = expectedComposition(MECH, 24, 43, 6);
var tot = 0;
var cnt = 0;
var loH = null;
var hiH = null;
var pk;
for (pk in expAvg.map) {
  if (!Object.prototype.hasOwnProperty.call(expAvg.map, pk)) { continue; }
  var hv = Number(pk.split('-')[0]);
  tot += hv * expAvg.map[pk];
  cnt += expAvg.map[pk];
  if (loH === null || hv < loH) { loH = hv; }
  if (hiH === null || hv > hiH) { hiH = hv; }
}
check('加熱帯の平均が集計と一致する', avgRow[1], (tot / cnt).toFixed(2));
check('加熱帯の範囲が集計と一致する', avgRow[2] + '〜' + avgRow[3], loH + '〜' + hiH);
check('平均表は自動のときも出る', (function () {
  var au = boot({ saved: { game: 'loto6', windowSize: 24, bandMode: 'auto',
    data: { loto6: MECH, loto7: [] } } });
  au.click({ 'data-act': 'tab', 'data-t': 'pred' });
  return au.text().indexOf('本数字が各帯から何個出ていたかの平均と範囲') >= 0;
}()), true);

/* 対象12回なら保有24件でそろう（対象の2倍が必要という関係を直接確かめる） */
var pairBoot = boot({ saved: { game: 'loto6', windowSize: 12, data: { loto6: MECH.slice(0, 24), loto7: [] } } });
pairBoot.click({ 'data-act': 'tab', 'data-t': 'cond' });
has('12回なら保有24件でそろう', pairBoot.text(), '直前12回がそろった12回ぶんを集計しています');
var oneShort = boot({ saved: { game: 'loto6', windowSize: 12, data: { loto6: MECH.slice(0, 23), loto7: [] } } });
oneShort.click({ 'data-act': 'tab', 'data-t': 'cond' });
has('1件足りないと標本不足を伝える', oneShort.text(), '標本は11回ぶんで、対象回数（12回）には足りません');
has('そろう保有件数を伝える', oneShort.text(), '保有が24件になると、12回ぶんそろいます');
check('足りないときも窓は縮めない', oneShort.text().indexOf('にそろえて') < 0, true);

var few = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: REAL8, loto7: [] } } });
few.click({ 'data-act': 'tab', 'data-t': 'cond' });
has('履歴が足りないときは断り書きを出す', few.text(), '履歴が足りないため');
has('加熱帯が多めに出ることを伝える', few.text(), '加熱帯が多めに出ます');

console.log('十の位ごとの集計（利用者提供の実データ8回分で手計算と照合）');
/*
 * REAL8 の本数字を十の位で数えると、1回ごとの個数は次のとおり（手計算）。
 *   一桁台 2,1,2,2,1,2,1,0 → 延べ11  10台 0,1,1,0,1,2,2,2 → 延べ9
 *   20台   1,2,2,0,0,1,2,0 → 延べ8   30台 2,1,1,2,4,1,1,1 → 延べ13
 *   40台   1,1,0,2,0,0,0,3 → 延べ7（合計48 ＝ 8回×6個）
 * 理論値は超幾何分布。40台（4個）は 0個54%・1個38%・2個8%・3個以上1%、平均 6×4÷43＝0.56。
 */
var dz = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: REAL8, loto7: [] } } });
dz.click({ 'data-act': 'tab', 'data-t': 'freq' });
var dzF = dz.text();
has('①一桁台: 延べ11・1回平均1.38・理論1.26', dzF, '一桁台|1〜9|9個|11|1.38|1.26|±0.33|109%');
has('①20台: 延べ8・理論比72%', dzF, '20台|20〜29|10個|8|1.00|1.40|±0.34|72%');
has('①40台: 4個しかない区間を理論比で見る（157%）', dzF, '40台|40〜43|4個|7|0.88|0.56|±0.24|157%');
has('①区間ごとに数字の個数が違うことを断る', dzF, '一桁台は9個、40台は4個');

dz.click({ 'data-act': 'tab', 'data-t': 'cond' });
var dzC = dz.text();
has('②一桁台: 0個13%（理論22%）・1個38%・2個50%', dzC, '一桁台|1〜9|13%|22%|38%|41%|50%|27%|0%|9%|1.38|1.26');
has('②30台: 0個の回は無い・3個以上が1回', dzC, '30台|30〜39|0%|18%|63%|39%|25%|30%|13%|13%|1.63|1.40');
has('②40台: 0個50%（理論54%）', dzC, '40台|40〜43|50%|54%|25%|38%|13%|8%|13%|1%|0.88|0.56');
has('②偶然の差の目安を出す（8回なら18ポイント前後）', dzC, '偶然でも18ポイント前後の差はよく出ます');

dz.click({ 'data-act': 'tab', 'data-t': 'pred' });
var dzP = dz.text();
has('③過去にあった範囲: 一桁台0〜2個', dzP, '一桁台|1〜9|1.38個|理論 1.26|0〜2個');
has('③過去にあった範囲: 30台1〜4個', dzP, '30台|30〜39|1.63個|理論 1.40|1〜4個');

function digitsOf(set, lo, hi) {
  return set.split(' ').map(Number).filter(function (n) { return n >= lo && n <= hi; }).length;
}
var OFF = { useCarry: false, useConsec: false, useTail: false, useSum: false, useOdd: false };
function predBoot(extra) {
  var sv = { game: 'loto6', windowSize: 24, predictCount: 10, data: { loto6: REAL8, loto7: [] } };
  var k;
  for (k in OFF) { sv[k] = OFF[k]; }
  for (k in extra) { sv[k] = extra[k]; }
  var v = boot({ saved: sv });
  v.click({ 'data-act': 'tab', 'data-t': 'pred' });
  v.click({ 'data-act': 'gen' });
  return v;
}

console.log('十の位ごとの個数を予想で指定する');
var no40 = predBoot({ rangeMode: 'manual', dec4Min: 0, dec4Max: 0 });
var no40Sets = setsOf(no40);
check('40台を0個にすると10口できる', no40Sets.length, 10);
check('40台の数字が1つも入らない', no40Sets.every(function (x) { return digitsOf(x, 40, 43) === 0; }), true);
has('各口に区間の内訳を出す', no40.text(), '一桁台 ');

var two1 = predBoot({ rangeMode: 'manual', dec0Min: 2, dec0Max: 2 });
var two1Sets = setsOf(two1);
check('一桁台を2個ちょうどにすると10口できる', two1Sets.length, 10);
check('全口で一桁台がちょうど2個', two1Sets.every(function (x) { return digitsOf(x, 1, 9) === 2; }), true);

var autoD = predBoot({ rangeMode: 'auto' });
var autoSets = setsOf(autoD);
check('過去にあった範囲でも10口できる', autoSets.length, 10);
check('過去の範囲どおり: 一桁台は2個まで', autoSets.every(function (x) { return digitsOf(x, 1, 9) <= 2; }), true);
check('過去の範囲どおり: 30台は1個以上', autoSets.every(function (x) { return digitsOf(x, 30, 39) >= 1; }), true);
check('過去の範囲どおり: 10台・20台は2個まで',
  autoSets.every(function (x) { return digitsOf(x, 10, 19) <= 2 && digitsOf(x, 20, 29) <= 2; }), true);

var overLo = predBoot({ rangeMode: 'manual', dec0Min: 3, dec1Min: 3, dec2Min: 1 });
has('下限の合計が多すぎると理由を出す', overLo.text(), '下限の合計が7個で、本数字の個数（6個）を超えています');
var loHi = predBoot({ rangeMode: 'manual', dec2Min: 3, dec2Max: 1 });
has('下限が上限を超えると理由を出す', loHi.text(), '20台は下限（3個）が上限（1個）を超えています');
var under = predBoot({ rangeMode: 'manual', dec0Max: 1, dec1Max: 1, dec2Max: 1, dec3Max: 1, dec4Max: 1 });
has('上限の合計が足りないと理由を出す', under.text(), '上限の合計が5個で、本数字の個数（6個）に届きません');

/* いまの加熱帯（2回以上出た13個）にある20台は 26 だけなので、加熱6個・20台3個以上は作れない */
var clash = predBoot({ bandMode: 'manual', bandHotMin: 6, bandHotMax: 6, bandMidMin: 0, bandMidMax: 0,
  bandColdMin: 0, bandColdMax: 0, rangeMode: 'manual', dec2Min: 3 });
has('帯の指定と両立しないときは理由を出す', clash.text(), '十の位の区間の指定と、頻度帯の個数などの条件を同時に満たす組み合わせが見つかりませんでした');

/* 「自分で決める」なら下限の合計が12個で失敗する設定でも、「指定しない」なら使わないので10口できる */
var offD = predBoot({ rangeMode: 'off', dec0Min: 6, dec1Min: 6 });
check('指定しないときは幅の設定があっても使わない', setsOf(offD).length, 10);
check('指定しないときはエラーを出さない', offD.text().indexOf('下限の合計') < 0, true);

var keepD = predBoot({ rangeMode: 'manual', dec4Min: 0, dec4Max: 0 });
keepD.click({ 'data-act': 'regen', 'data-i': '3' });
check('作り直しても区間の指定を守る', setsOf(keepD).every(function (x) { return digitsOf(x, 40, 43) === 0; }), true);

var sel = boot({ saved: { game: 'loto6', windowSize: 24, rangeMode: 'manual', data: { loto6: REAL8, loto7: [] } } });
sel.click({ 'data-act': 'tab', 'data-t': 'pred' });
sel.set('dec1Max', '2', 'select-one');
check('選択欄の値は数として保存する', JSON.parse(sel.store['lotoStatsApp.v1']).dec1Max, 2);
check('40台は4個までしか選べない',
  (sel.html().match(/<select data-set="dec4Max">[\s\S]*?<\/select>/) || [''])[0].split('<option').length - 1, 5);

console.log('入れる数字・入れない数字');
function hasNum(set, n) { return set.split(' ').map(Number).indexOf(n) >= 0; }
function savedMarks(v) { return JSON.parse(v.store['lotoStatsApp.v1']).marks; }
var mk = predBoot({});
mk.click({ 'data-act': 'mark', 'data-n': '7' });
mk.click({ 'data-act': 'mark', 'data-n': '26' });
mk.click({ 'data-act': 'mark-mode', 'data-m': 'out' });
var outs = [1, 2, 3, 4, 5, 10, 20, 30, 40, 43];
outs.forEach(function (n) { mk.click({ 'data-act': 'mark', 'data-n': String(n) }); });
has('入れる数字を表示', mk.text(), '入れる（2個）: 07 26');
has('入れない数字を表示', mk.text(), '入れない（10個）: 01 02 03 04 05 10 20 30 40 43');
function marksKept(v) {
  var sets = setsOf(v);
  return sets.length === 10 && sets.every(function (x) {
    return hasNum(x, 7) && hasNum(x, 26) && !outs.some(function (n) { return hasNum(x, n); })
      && Object.keys(x.split(' ').reduce(function (o, n) { o[n] = 1; return o; }, {})).length === 6;
  });
}
var keptAll = true;
for (var mr = 0; mr < 20; mr++) {
  mk.click({ 'data-act': 'gen' });
  if (!marksKept(mk)) { keptAll = false; }
}
check('200口すべてで指定を守る', keptAll, true);
mk.click({ 'data-act': 'regen', 'data-i': '4' });
check('作り直しても指定を守る', marksKept(mk), true);
['useCarry', 'useConsec', 'useTail', 'useSum', 'useOdd'].forEach(function (k) { mk.set(k, true, 'checkbox'); });
mk.click({ 'data-act': 'gen' });
check('ほかの条件を合わせても（緩和しても）指定を守る', marksKept(mk), true);

var mk2 = boot({ saved: JSON.parse(mk.store['lotoStatsApp.v1']) });
mk2.click({ 'data-act': 'tab', 'data-t': 'pred' });
has('開き直しても指定が残る', mk2.text(), '入れる（2個）: 07 26');
mk2.click({ 'data-act': 'mark', 'data-n': '7' });
check('もう一度タップすると外れる', typeof savedMarks(mk2).loto6[7], 'undefined');
mk2.click({ 'data-act': 'mark-mode', 'data-m': 'out' });
mk2.click({ 'data-act': 'mark', 'data-n': '26' });
check('入れる数字を入れないに切り替えられる', savedMarks(mk2).loto6[26], 'out');
check('ロト7には影響しない', savedMarks(mk2).loto7, {});
mk2.click({ 'data-act': 'mark-clear' });
check('すべて外せる', savedMarks(mk2).loto6, {});

function marksOf(nums, kind) {
  var o = {};
  nums.forEach(function (n) { o[n] = kind; });
  return { loto6: o, loto7: {} };
}
var wide = { bandMode: 'manual', bandHotMin: 0, bandHotMax: 6, bandMidMin: 0, bandMidMax: 6, bandColdMin: 0, bandColdMax: 6 };
function withWide(extra) {
  var o = {};
  var k;
  for (k in wide) { o[k] = wide[k]; }
  for (k in extra) { o[k] = extra[k]; }
  return predBoot(o);
}
var full = withWide({ marks: marksOf([1, 2, 3, 4, 5, 6], 'in') });
check('6個すべて指定すると1口だけできる', setsOf(full), ['01 02 03 04 05 06']);
has('口数が足りない理由を出す', full.text(), '1口しか作れませんでした');
full.click({ 'data-act': 'mark', 'data-n': '7' });
check('入れる数字は本数字の個数まで', full.calls.indexOf('[alert] 入れる数字は6個までです。') >= 0, true);
check('超えた分は保存しない', Object.keys(JSON.parse(full.store['lotoStatsApp.v1'] || '{"marks":{"loto6":{}}}').marks.loto6).indexOf('7'), -1);

var most = [];
for (var mo = 1; mo <= 38; mo++) { most.push(mo); }
has('入れない数字が多すぎると理由を出す', withWide({ marks: marksOf(most, 'out') }).text(), '入れない数字が多すぎて、6個を選べません');
/* 26 は加熱帯なので、加熱0個の指定とは両立しない */
has('帯の個数と両立しないときは理由を出す',
  withWide({ bandHotMax: 0, marks: marksOf([26], 'in') }).text(), '帯ごとの個数の指定が両立しません');
has('区間の上限と両立しないときは理由を出す',
  withWide({ rangeMode: 'manual', dec4Max: 0, marks: marksOf([41], 'in') }).text(), '40台は上限が0個ですが、入れる数字が1個あります');
has('区間の下限と両立しないときは理由を出す',
  withWide({ rangeMode: 'manual', dec4Min: 1, marks: marksOf([40, 41, 42, 43], 'out') }).text(), '40台は下限が1個ですが、入れない数字を除くと0個しか残りません');

console.log('指定で決まる条件と、指定を変えたあとの表示');
/* 前回と前々回は同じ番号が1個（引っ張り1個）だけの、動作確認用の作り物の並び。当せん番号ではない */
var FAKE = [
  { no: 4, date: '', main: [1, 9, 17, 25, 33, 41], bonus: [2] },
  { no: 3, date: '', main: [1, 8, 16, 24, 32, 40], bonus: [3] },
  { no: 2, date: '', main: [2, 8, 15, 23, 31, 39], bonus: [4] },
  { no: 1, date: '', main: [2, 7, 14, 22, 30, 38], bonus: [5] }
];
function forcedRun(nums, kind, on) {
  /* 前回の数字はすべて加熱帯なので、加熱0個の構成では引っ張り1個を作れない。1個以上にしておく */
  var o = { bandHotMin: 1, marks: marksOf(nums, kind), data: { loto6: FAKE, loto7: [] } };
  on.forEach(function (k) { o[k] = true; });
  return withWide(o);
}
function relaxedCount(v) {
  var n = 0;
  for (var i = 0; i < 10; i++) {
    v.click({ 'data-act': 'gen' });
    n += v.text().split('条件を一部緩和|').length - 1;
  }
  return n;
}
/* 実績は「連続なし」だけなので、直す前は 11・12 を入れるとすべての口で引っ張りまで外れていた */
var fr = forcedRun([11, 12], 'in', ['useCarry', 'useConsec']);
check('連続する数字を入れても緩和にならない', relaxedCount(fr), 0);
check('連続する数字を入れても引っ張りは実績どおり', fr.text().split('引っ張り 1個 ／').length - 1, 10);
check('末尾が同じ数字を入れても緩和にならない',
  relaxedCount(forcedRun([3, 13], 'in', ['useCarry', 'useTail'])), 0);
check('作れる引っ張りの個数が実績に無いときは緩和と伝える',
  relaxedCount(forcedRun([1, 9, 17, 25, 33, 41], 'out', ['useCarry'])), 100);

var OLD = '指定を変える前の予想が残っています';
var st = withWide({});
check('生成した直後は注意を出さない', st.text().indexOf(OLD), -1);
st.click({ 'data-act': 'mark', 'data-n': '7' });
has('指定を変えると、前の予想が残っていると伝える', st.text(), OLD);
st.click({ 'data-act': 'regen', 'data-i': '0' });
has('1口だけ作り直しても、ほかの口が古ければ伝える', st.text(), OLD);
st.click({ 'data-act': 'gen' });
check('生成し直すと注意が消える', st.text().indexOf(OLD), -1);
var CLASH = '入れない数字が多すぎて、6個を選べません';
var se = withWide({ marks: marksOf(most, 'out') });
check('作れない理由は指定の欄と結果の両方に出る', se.text().split(CLASH).length - 1, 2);
se.click({ 'data-act': 'mark-clear' });
check('指定を外すと作れない理由が消える', se.text().indexOf(CLASH), -1);

console.log('ロト7の区間（30台まで）');
/* 第695回〜第692回のロト7当せん番号（利用者が画面から取り込んだもの） */
var REAL7 = [
  { no: 695, date: '2026-09-18', main: [5, 6, 11, 16, 22, 24, 34], bonus: [15, 18] },
  { no: 694, date: '2026-09-11', main: [3, 13, 24, 26, 30, 31, 36], bonus: [23, 34] },
  { no: 693, date: '2026-09-04', main: [16, 17, 22, 23, 25, 33, 35], bonus: [13, 31] },
  { no: 692, date: '2026-08-28', main: [7, 9, 15, 18, 20, 28, 31], bonus: [21, 34] }
];
var l7 = boot({ saved: { game: 'loto7', windowSize: 24, data: { loto6: [], loto7: REAL7 } } });
l7.click({ 'data-act': 'tab', 'data-t': 'freq' });
var l7F = l7.text();
has('ロト7の30台は30〜37の8個、延べ7', l7F, '30台|30〜37|8個|7|');
check('ロト7に40台は無い', l7F.indexOf('40台') < 0, true);

console.log('回号の抜けの警告');
/* 回号の判定を確かめるための作り物の並び。当せん番号ではない */
function fakeRun(nos) {
  return nos.map(function (n) {
    return { no: n, date: null, main: [1 + n % 7, 10 + n % 9, 20 + n % 5, 27 + n % 4, 33 + n % 3, 38 + n % 5], bonus: [9] };
  });
}
function noRange(a, b) {
  var out = [];
  for (var n = b; n >= a; n = n - 1) { out.push(n); }
  return out;
}
var gap1 = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: fakeRun([102, 100]), loto7: [] } } });
has('100回と102回なら101回が無いと警告する', gap1.text(), '第101回が見つかりません');
gap1.click({ 'data-act': 'tab', 'data-t': 'freq' });
has('出現率タブにも警告を出す', gap1.text(), '第101回が見つかりません');
check('抜けがあるときはOKを出さない', gap1.text().indexOf('✓ OK') < 0, true);

var gap2 = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: fakeRun([110, 106, 105, 101]), loto7: [] } } });
has('続いた抜けは範囲でまとめる', gap2.text(), '第102〜104回、第107〜109回が見つかりません（6回分）');

var full24 = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: fakeRun(noRange(201, 224)), loto7: [] } } });
has('24回分が連続して揃えばOK', full24.text(), '✓ OK：集計対象 第201回 〜 第224回（24回分） は回号が抜けなく揃っています');
full24.click({ 'data-act': 'tab', 'data-t': 'pred' });
has('予想タブにもOKを出す', full24.text(), '✓ OK');

var full36 = boot({ saved: { game: 'loto7', windowSize: 36, data: { loto6: [], loto7: fakeRun(noRange(301, 340)) } } });
has('ロト7の36回分もOK', full36.text(), '第305回 〜 第340回（36回分） は回号が抜けなく揃っています');

var short24 = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: fakeRun(noRange(201, 220)), loto7: [] } } });
has('連続でも対象回数に足りなければ伝える', short24.text(), '集計対象24回に対して、保有は20回分しかありません（第201回 〜 第220回（20回分））。第201回より前の回を取り込むと揃います');
check('足りないときはOKを出さない', short24.text().indexOf('✓ OK') < 0, true);

/* 集計対象の24回は連続、それより古い所に抜けがある */
var oldGap = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: fakeRun(noRange(201, 224).concat([198])), loto7: [] } } });
var ogText = oldGap.text();
has('集計対象が揃っていればOK', ogText, '✓ OK');
has('保有データ全体の抜けは別に伝える', ogText, '集計対象より前の回で回号が飛んでいます。|第199〜200回が見つかりません（2回分）');

/* 抜けと件数不足が重なったときは両方伝える */
has('抜けと件数不足を両方伝える: 抜け', gap1.text(), '第101回が見つかりません');
has('抜けと件数不足を両方伝える: 件数', gap1.text(), '集計対象24回に対して、保有は2回分しかありません');

/* 引っ張りは集計対象の最も古い回を、その1つ前の回と比べる */
var carryGap = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: fakeRun(noRange(202, 225).concat([200])), loto7: [] } } });
carryGap.click({ 'data-act': 'tab', 'data-t': 'freq' });
has('出現率タブは集計対象だけを見るのでOK', carryGap.text(), '✓ OK');
carryGap.click({ 'data-act': 'tab', 'data-t': 'cond' });
var cgText = carryGap.text();
has('条件確率タブは1つ前の回の抜けも警告する', cgText, '集計対象の1つ前の回が飛んでいます。|第201回が見つかりません');
has('1つ前の回を使う理由を出す', cgText, '最も古い第202回の引っ張りを、第201回ではなく第200回と比べています');
check('条件確率タブではOKを出さない', cgText.indexOf('✓ OK') < 0, true);

/* 帯の組み合わせは各回より前の24回で帯を決めるので、保有48件をすべて使う */
var band48 = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: fakeRun(noRange(177, 224)), loto7: [] } } });
band48.click({ 'data-act': 'tab', 'data-t': 'pred' });
has('さかのぼって使う回まで揃えばOK', band48.text(), '✓ OK：集計対象 第201回 〜 第224回（24回分） は回号が抜けなく揃っています。');
has('さかのぼる範囲を示す', band48.text(), 'さかのぼって使う第177回までも連続しています');

var band48gap = boot({ saved: { game: 'loto6', windowSize: 24, data: {
  loto6: fakeRun(noRange(176, 224).filter(function (n) { return n !== 190; })), loto7: [] } } });
band48gap.click({ 'data-act': 'tab', 'data-t': 'freq' });
has('出現率タブは古い所の抜けに関係しない', band48gap.text(), '✓ OK');
band48gap.click({ 'data-act': 'tab', 'data-t': 'pred' });
var bgText = band48gap.text();
has('予想タブは帯の判定に使う回の抜けを警告する', bgText, '第190回が見つかりません（1回分）');
check('予想タブではOKを出さない', bgText.indexOf('✓ OK') < 0, true);

var dupNo = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: fakeRun([103, 102, 102, 101]), loto7: [] } } });
has('同じ回号が2件あれば伝える', dupNo.text(), '同じ回号が2件あります（第102回）');
check('同じ回号があるときはOKを出さない', dupNo.text().indexOf('✓ OK') < 0, true);

var noNo = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: [
  { no: 101, date: null, main: [1, 2, 3, 4, 5, 6], bonus: [7] },
  { no: null, date: '2026-01-01', main: [8, 9, 10, 11, 12, 13], bonus: [14] }
], loto7: [] } } });
has('回号の無いデータがあれば確かめられないと伝える', noNo.text(), '回号の無いデータが1件あるため');
check('回号の無いデータがあるときはOKを出さない', noNo.text().indexOf('✓ OK') < 0, true);

var gapImp = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
gapImp.setPaste([
  '第2139回 2026/9/21 03 06 23 34 36 43 29 1 4億5,134万円 0円',
  '第2137回 2026/9/14 04 08 10 25 28 33 09 2 3億7,014万円 0円'
].join('\n'));
gapImp.click({ 'data-act': 'import' });
check('取り込んだときにも抜けを伝える', /回号が飛んでいます: 第2138回が見つかりません/.test(gapImp.calls.join(' ')), true);

console.log('表現の見直し');
var wording = boot({ saved: { game: 'loto6', windowSize: 24, data: { loto6: REAL8, loto7: [] } } });
wording.click({ 'data-act': 'tab', 'data-t': 'info' });
var wText = wording.text();
check('「安定します」を使っていない', wText.indexOf('安定') < 0, true);
check('「既定24回」を使っていない', wText.indexOf('既定24回') < 0, true);
has('集計する回数を増やしても当たりやすさは変わらないと書く', wText, '集計する回数を増やしても次回の当たりやすさは変わりません');

console.log('廃止した機能が残っていないこと');
var gone = boot({ saved: { game: 'loto6', data: { loto6: [], loto7: [] } } });
var goneHtml = gone.html();
check('保存済みJSONの読み込み欄が無い', goneHtml.indexOf('remoteBase') < 0, true);
check('手入力の欄が無い', goneHtml.indexOf('manual-add') < 0, true);
check('置き換えボタンが無い', goneHtml.indexOf('import-replace') < 0, true);
check('ダミーデータ生成が無い', goneHtml.indexOf('data-act="demo"') < 0, true);
check('取り込みボタンはある', goneHtml.indexOf('data-act="import"') >= 0, true);
check('通信しない', gone.calls.length, 0);

console.log('バージョン表示');
var v = fs.readFileSync(path.join(__dirname, '..', 'VERSION'), 'utf8').trim();
var sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
var appVer = source.match(/APP_VERSION = '([\d.]+)'/);
check('index.html のバージョンが VERSION と一致', appVer ? appVer[1] : null, v);
check('sw.js のバージョンが VERSION と一致',
  (sw.match(/APP_VERSION = '([\d.]+)'/) || [])[1], v);
has('画面にバージョンを表示', gone.text(), 'v' + v);

console.log('CSSの決まりごと');
var htmlAll = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
check('CSSカスタムプロパティを使っていない', /var\(\s*-/.test(htmlAll), false);
check('ハイフン2つの並びが無い', htmlAll.indexOf('-' + '-') >= 0, false);

console.log('');
console.log('結果: ' + pass + '件成功 / ' + fail + '件失敗');
process.exit(fail === 0 ? 0 : 1);
