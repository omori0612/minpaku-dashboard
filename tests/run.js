// node tests/run.js で計算の簡単な確認
const fs = require('fs'), vm = require('vm'), path = require('path');
const ctx = { console, TextDecoder }; ctx.globalThis = ctx; vm.createContext(ctx);
['util', 'store', 'shards', 'beds24', 'importer', 'calc', 'demo'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), ctx));
const { U, Importer, C, S, Demo, Shards: Sh } = ctx.MD;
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

// 共有データの分割・復元・差分
const data = S.emptyData();
all.forEach(x => { data.properties.push(x.property); data.bookings.push(...x.bookings); data.comps.push(...x.comps); data.compPrices.push(...x.compPrices); data.actions.push(...x.actions); data.rates[x.property.id] = x.rates; data.plans[x.property.id] = x.plans; });
data.imports.push({ at: '2026-12-19T01:00:00.000Z', file: 'a.csv', rows: 1, added: 1, updated: 0, total: 1 });
const clone = o => JSON.parse(JSON.stringify(o));
const docs = Sh.flatten(data), back = Sh.hydrate(docs, S.emptyData());
const norm = x => { const c = clone(x); ['bookings', 'comps', 'actions', 'properties'].forEach(k => c[k].sort((a, b) => a.id < b.id ? -1 : 1)); c.compPrices = c.compPrices.map(o => JSON.stringify(o)).sort(); c.bookings = c.bookings.map(b => JSON.stringify(Object.entries(b).sort())); ['rates', 'plans'].forEach(k => { c[k] = Object.entries(c[k]).map(([p, v]) => [p, Object.entries(v).sort()]).sort(); }); return c; };
eq(JSON.stringify(norm(back)) === JSON.stringify(norm(data)), true, '分割して戻すと同じデータ');
eq(Math.max(...Object.values(docs).map(x => JSON.stringify(x).length)) < 500000, true, '1文書は1MBの上限に余裕がある');
eq(Sh.diff(docs, Sh.flatten(back)).length, 0, '変更なしなら書き込みなし');
const uA = clone(back), uB = clone(back);           // 2人が同じ状態から別々に変更
uA.properties[0].name = '名前変更'; uA.bookings.forEach(b => { if (b.property === back.properties[0].name) b.property = '名前変更'; });
const month = uB.bookings[0].checkin.slice(0, 7), same = uB.bookings.filter(b => b.property === uB.bookings[0].property && b.checkin.startsWith(month));
same[0].sales = 1; const gone = same[1].id; uA.bookings = uA.bookings.filter(b => b.id !== gone);
const opsA = Sh.diff(docs, Sh.flatten(uA)), opsB = Sh.diff(docs, Sh.flatten(uB));
eq([opsA.length, opsB.length], [2, 1], '施設名の変更と予約1件の削除は2文書だけ');
const merged = Sh.hydrate(Sh.apply(Sh.apply(clone(docs), opsA), opsB), S.emptyData());
eq([merged.properties[0].name, merged.bookings.find(b => b.id === same[0].id).sales, merged.bookings.some(b => b.id === gone), merged.bookings.length], ['名前変更', 1, false, back.bookings.length - 1], '2人の変更が両方残る');
const evil = clone(docs); evil['a_x'] = { propId: '', items: { kx: JSON.stringify({ id: '"><img>', propId: back.properties[0].id, date: '2026-01-01' }) } };
eq(Sh.hydrate(evil, S.emptyData()).actions.length, back.actions.length, 'おかしなIDは読み飛ばす');
// Beds24（値はすべて架空）
const B = ctx.MD.Beds24;
eq(U.normDate('2026 10月  9'), '2026-10-09', 'Beds24の日付');
eq(U.normDate('2026年10月9日'), '2026-10-09', '年月日');
const bh = '数,ステータス,プロパティ,チェックイン日,チェックアウト日,泊数,フルネーム,名,\x08姓,Eメール,大人,子供,予約サイト,予約日,料金,価格,手数料,Channel,Master Id,IP\n';
const bcsv = bh +
  '1,新規,架空の宿,2027 1月  9,2027 1月 11,2,Test Guest,Test,Guest,t@example.com,2,1,Booking.com,2026 12月  1,40800,54000.00,5000.00,Booking.com,1,\n' +
  '2,Black,架空の宿,2027 1月 20,2027 1月 21,1,,,,,2,0,hp,2026 12月  1,70000,70000.00,0.00,直接予約,2,192.0.2.1\n' +
  '3,キャンセル,架空の宿,2027 1月 25,2027 1月 26,1,Test Guest,Test,Guest,,2,0,Booking.com,2026 12月  1,0,0.00,0.00,Booking.com,3,\n';
const ba = Importer.analyze(bcsv), bc = Importer.convert(ba);
eq(ba.kind, 'beds24', 'Beds24の予約と見分ける');
eq([bc.bookings[0].id, bc.bookings[0].checkin, bc.bookings[0].nights, bc.bookings[0].guests, bc.bookings[0].sales, bc.bookings[0].otaFee, bc.bookings[0].channel],
  ['1', '2027-01-09', 2, 3, 40800, 5000, 'Booking.com'], 'Beds24の予約1件');
eq(bc.dropped, ['フルネーム', '名', '姓', 'Eメール', 'IP'], 'Beds24の個人情報を捨てる');
eq(/Test|example|192/.test(JSON.stringify(bc.bookings)), false, '予約データに個人情報が残らない');
eq(bc.bookings.map(b => b.blocked), [false, true, false], 'Blackはブロック');
const alive = Object.assign({}, bc.bookings[2], { canceled: false, canceledAt: '' });
B.fillCancelDates(bc.bookings, [alive], '2026-12-25');
eq(bc.bookings[2].canceledAt, '2026-12-25', '取込日をキャンセル日とみなす');
S.data.bookings = bc.bookings;
const bp = S.newProperty('架空の宿');
eq(S.bookingsOf(bp).map(b => b.id), ['1', '3'], 'Blackは集計に入れない');
bp.countBlocks = true;
eq(S.bookingsOf(bp).length, 3, '設定でBlackも数える');
const rcsv = '日付,曜日,プロパティID,客室ID,ルーム,予約室数_%,在庫数,オーバーライド,ヒント価格,Bcom Standard,Bcom Weekly,自社HP,最低宿泊日数\n' +
  '2027-01-01,金,9,8,架空の宿,0%,1,,99999,60000,,66000,\n2027-01-02,土,9,8,架空の宿,0%,1,,99999,70000,,77000,2\n2027-01-03,日,9,8,架空の宿,0%,0,Blackout,99999,,,,\n';
const ra = Importer.analyze(rcsv);
eq(ra.kind, 'beds24-rates', '日別価格と見分ける');
const rp = B.parseRates(ra.header, ra.rows);
eq(rp.prices.map(p => p.name), ['Bcom Standard', '自社HP'], '料金の入った列だけ');
bp.cleaningFee = 0;
const rr = B.toRates(rp, '8', 'Bcom Standard', bp);
eq(rr, { '2027-01-01': { rate: 60000, minStay: 1 }, '2027-01-02': { rate: 70000, minStay: 2 }, '2027-01-03': null }, 'レートカレンダーの形');
eq(B.rateRange(rr), { floor: 60000, ceiling: 70000, step: 10000 }, '料金の範囲');
bp.cleaningFee = 10000;
eq(B.toRates(rp, '8', 'Bcom Standard', bp)['2027-01-01'].rate, 50000, '清掃費を除く');
eq(an.kind, 'generic', 'AirHostは今までどおり');

// 販売停止
const cp = S.newProperty('停止の宿'); cp.rooms = 1;
S.data.bookings = [{ id: 'k', property: '停止の宿', checkin: '2027-02-10', checkout: '2027-02-12', nights: 2, blocked: true, sales: 0, bookedAt: '2026-12-01' },
  { id: 'g', property: '停止の宿', checkin: '2027-02-12', checkout: '2027-02-13', nights: 1, sales: 50000, bookedAt: '2026-12-01', channel: 'Airbnb' }];
S.data.rates[cp.id] = { '2027-02-12': { rate: 0, minStay: 1, closed: true }, '2027-02-20': { rate: 0, minStay: 1, closed: true } };
const feb = () => { const n = C.nightMap(cp, S.bookingsOf(cp), '2026-12-29'); return [n, C.monthStats(cp, n, '2027-02')]; };
let [fn, fs2] = feb();
eq([fs2.available, fs2.nights], [25, 1], '販売停止の3日は分母から除き、予約の入った日は残す');
eq(['2027-02-10', '2027-02-12', '2027-02-13', '2027-02-20'].map(x => C.isClosed(cp, fn, x)), [true, false, false, true], '販売停止の日');
eq(Object.keys(fn), ['2027-02-12'], '販売停止は予約の一覧にまざらない');
cp.rooms = 2; eq(feb()[1].available, 56 - 2 - 1 - 2, '2室ならBlackは1室だけふさぐ');
cp.rooms = 1; cp.countBlocks = true; eq([feb()[1].available, feb()[1].nights], [27, 3], 'Blackを数える設定なら、ふさぎにしない');
// 自動取り込みの状態と時刻
eq(U.jst('2026-12-29T15:30:00.000Z'), '2026-12-30 00:30', '日本時間で表示');
S.data.imports = []; S.syncAt = ''; eq(S.syncState(), null, '一度も動いていない');
const T0 = Date.parse('2026-12-29T00:00:00Z'), hr = 3600e3;
S.data.imports = [{ kind: 'sync', at: '2026-12-29T00:00:00.000Z' }];
eq([S.syncState(T0 + 20 * hr).late, S.syncState(T0 + 37 * hr).late], [false, true], '成功時刻が無いあいだは36時間');
S.syncAt = '2026-12-29T00:00:00.000Z';
eq([S.syncState(T0 + 11 * hr).late, S.syncState(T0 + 12 * hr).late], [false, true], '12時間で止まったとみなす');
eq(C.rateEffect([{ bookedAt: '2026-12-10', checkin: '2027-01-01', nights: 2 }, { bookedAt: '2026-12-20', checkin: '2027-01-02', nights: 3 }], [['2027-01-02', '2027-01-03']], '2026-12-20', '2026-12-25'),
  { before: 1, after: 2, elapsed: 6 }, '変更の前後に入った泊数');

console.log(fail ? fail + ' failed' : 'all passed');
process.exit(fail ? 1 : 0);
