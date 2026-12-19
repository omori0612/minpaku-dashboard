// node tests/run.js で計算の簡単な確認
const fs = require('fs'), vm = require('vm'), path = require('path');
const ctx = { console, TextDecoder }; ctx.globalThis = ctx; vm.createContext(ctx);
['util', 'store', 'importer', 'calc', 'demo'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), ctx));
const { U, Importer, C, S, Demo } = ctx.MD;
let fail = 0;
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.log('NG', m, a, '!==', b); } else console.log('ok', m); };

const an = Importer.analyze(fs.readFileSync(path.join(__dirname, '../sample/airhost-sample.csv'), 'utf8'));
eq(an.header[an.map.checkin], 'チェックイン', 'checkin列');
eq(an.map.checkin, 3, 'checkin列は日付の方');
eq(an.header[an.map.channel], '予約サイト', 'チャネル列');
eq(an.header[an.map.sales], '販売', '販売列');
const cv = Importer.convert(an);
eq(cv.bookings.length, 4, '4件');
eq(cv.dropped.includes('ゲスト名') && cv.dropped.includes('メールアドレス'), true, '個人情報を捨てる');
eq(Object.keys(cv.bookings[0]).some(k => /name|mail/i.test(k)), false, '個人情報の項目がない');
const b3 = cv.bookings[2];
eq([b3.canceled, b3.canceledAt], [true, '2026-12-10'], 'キャンセル判定');
eq(cv.bookings[0].sales, 68000, '金額のカンマ');
eq(cv.bookings[0].nights, 2, '泊数');

const p = S.newProperty('テストの家'); p.openDate = '2026-01-01'; p.cleaningFee = 8000;
eq(C.activeAsOf(b3, '2026-12-09'), true, 'キャンセル前は有効');
eq(C.activeAsOf(b3, '2026-12-10'), false, 'キャンセル日以降は無効');
eq(C.activeAsOf(cv.bookings[1], '2026-11-30'), false, '予約日前は無効');
const nm = C.nightMap(p, cv.bookings, '2026-12-19');
const jan = C.monthStats(p, nm, '2027-01');
eq(jan.nights, 3, '1月は3泊（キャンセル除く）');
eq(jan.gross, 100000, '1月販売額');
eq(jan.room, 100000 - 16000, '1月素泊');
eq(jan.available, 31, '販売可能日');
eq(U.fyStart('2027-01-10', 4), '2026-04', '年度開始');
eq(C.lastYear('2028-02-29'), '2027-02-28', 'うるう日');

const all = Demo.buildAll('2026-12-19'), d = all[0];
eq(all.map(x => x.property.category), ['民泊（住宅宿泊事業）', '簡易宿所'], 'サンプル2種');
const g = all[1]; const nm2 = C.nightMap(g.property, g.bookings, '2026-12-19');
eq(Object.values(nm2).every(l => l.length <= 4), true, '簡易宿所は1日4室まで');
eq(d.bookings.length > 100, true, 'デモ予約あり');
eq(d.bookings.every(b => b.bookedAt <= '2026-12-19'), true, 'デモの予約日は今日まで');
console.log(fail ? fail + ' failed' : 'all passed');
process.exit(fail ? 1 : 0);
