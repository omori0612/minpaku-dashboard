// Beds24の自動取り込みのテスト（値はすべて架空）
//   node tests/sync.js             変換だけを確認
//   Firestoreエミュレータを起動し、FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 を付けると、読み書きも通しで確認
//   （firebase emulators:exec --project demo-minpaku --only firestore "node tests/sync.js"）
const http = require('http'), path = require('path'), { spawn } = require('child_process');
const { sync, describe, jstDate, U, Shards } = require('../sync/convert');
let fail = 0;
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.log('NG', m, JSON.stringify(a), '!==', JSON.stringify(b)); } else console.log('ok', m); };

const today = jstDate(new Date().toISOString()), day = n => U.addDays(today, n);
const booking = (id, x) => Object.assign({ id, propertyId: 9, roomId: 8, status: 'confirmed', arrival: day(10), departure: day(12), numAdult: 2, numChild: 1,
  firstName: 'Taro', lastName: 'Secret', email: 'secret@example.com', comments: 'secret', channel: 'booking', apiSource: 'Booking.com',
  bookingTime: day(-5) + 'T20:00:00Z', modifiedTime: day(-5) + 'T20:00:00Z', cancelTime: null, price: 40000, commission: 5000 }, x);
const api = () => ({
  properties: [{ id: 9, name: '架空の宿', roomTypes: [{ id: 8, name: '架空の宿', priceRules: [{ id: 1, name: 'Other' }, { id: 2, name: 'Bcom Standard' }] }] }],
  bookings: [
    booking(1), booking(2, { status: 'black', channel: 'direct', apiSource: 'Direct', price: 0, commission: 0 }),
    booking(3, { status: 'cancelled', price: 0, cancelTime: day(-2) + 'T16:00:00Z' }), booking(4, { status: 'inquiry' }), booking(5, { propertyId: 777 })],
  calendars: { 8: [
    { from: today, to: day(2), price1: 1, price2: 60000, minStay: 1, override: 'none' },
    { from: day(3), to: day(3), price2: 70000, minStay: 2, override: 'none' },
    { from: day(4), to: day(5), price2: 70000, override: 'blackout' }] }
});
const opt = { now: new Date().toISOString(), today, rateFrom: today, rateTo: day(365), priceName: 'Bcom Standard' };
const prop = { id: 'pA', name: '架空の宿', rooms: 1, channels: [], cleaningFee: 0, salesIncludesCleaning: true, floor: 0, ceiling: 0 };
const J = JSON.stringify;
const start = () => ({
  p_pA: { propId: 'pA', items: { kv: J(prop), } },
  ['r_pA_' + day(5).slice(0, 4)]: { propId: 'pA', items: { ['k' + day(5)]: J({ rate: 99000, minStay: 1 }) } },
  // 別の月に入っていた予約（日程変更）と、人が付けた項目・よその予約
  b_pA_2020: { propId: 'pA', items: {} },
  ['b_pA_' + U.monthKey(day(60))]: { propId: 'pA', items: { k1: J({ id: '1', checkin: day(60), checkout: day(61), nights: 1, cleaning: 3000, canceled: false }), kair: J({ id: 'air', checkin: day(60), checkout: day(61), nights: 1, canceled: false }) } }
});
const emptyData = () => ({ version: 1, properties: [], bookings: [], imports: [], ui: {}, actions: [], rates: {}, plans: {}, comps: [], compPrices: [] });
const view = docs => Shards.hydrate(docs, emptyData());

eq(jstDate('2026-09-10T15:00:00Z'), '2026-09-11', 'UTCの15時は日本の翌日');
eq(jstDate('2026-09-10 14:59:59'), '2026-09-10', '時差の印がなくてもUTCとして読む');
eq(sync({}, api(), opt), { empty: true, ops: [] }, '施設がまだ無いときは何もしない');

function check(d) {
  const by = {}; d.bookings.forEach(b => { by[b.id] = b; });
  eq(Object.keys(by).sort(), ['1', '2', '3', 'air'], '問い合わせと別施設は入れず、よその予約は残す');
  eq(d.bookings.length, 4, '月が変わっても予約が二重にならない');
  eq([by[1].checkin, by[1].nights, by[1].guests, by[1].sales, by[1].otaFee, by[1].channel, by[1].cleaning, by[1].bookedAt],
    [day(10), 2, 3, 40000, 5000, 'Booking.com', 3000, day(-4)], '予約の中身（日本の日付、清掃費は残す）');
  eq([by[2].blocked, by[2].channel, by[2].status], [true, '直接予約', 'Black'], 'Blackはブロック');
  eq([by[3].canceled, by[3].canceledAt], [true, day(-1)], 'キャンセル日');
  eq(d.rates.pA, { [today]: { rate: 60000, minStay: 1 }, [day(1)]: { rate: 60000, minStay: 1 }, [day(2)]: { rate: 60000, minStay: 1 }, [day(3)]: { rate: 70000, minStay: 2 } }, '料金（Blackoutの日は消す）');
  eq([d.properties.length, d.properties[0].beds24Id, d.properties[0].floor, d.properties[0].ceiling], [1, 9, 60000, 70000], '施設と結びつけ、下限・上限を仮に入れる');
  eq(/Secret|secret|Taro/.test(J(d)), false, '個人情報が残らない');
}
const first = sync(start(), api(), opt), docs = Shards.apply(start(), first.ops);
check(view(docs));
const D1 = describe(first.ops, start());
eq(D1, '施設（beds24Id・ceiling・floor・step1・step2・stepBoundary・updatedAt）、予約（削除・追加）、料金（削除・追加）、取込の記録（追加）', '変わった種類と項目名がわかる');
eq(/\d{3}|架空|Booking/.test(D1), false, '公開される記録に中身や日付を出さない');
eq(view(docs).imports.length, 1, '取込の記録が1件');
eq(sync(docs, api(), Object.assign({}, opt, { now: new Date(Date.now() + 1).toISOString() })).ops, [], '同じ内容なら何も書かない');
const renamed = api(); renamed.properties[0].name = '別の名前';
eq(sync(docs, renamed, opt).ops, [], 'Beds24側で名前が変わっても同じ施設とみなす');
const more = api(); more.properties.push({ id: 777, name: 'よその宿', roomTypes: [] });
const md = view(Shards.apply(start(), sync(start(), more, opt).ops));
eq([md.properties.length, md.bookings.some(b => b.id === '5'), /よその宿/.test(md.imports[0].note)], [1, false, true], 'ダッシュボードに無い施設は増やさず、記録に残す');
const un = api(); un.properties[0].name = 'よその宿';
eq(sync(start(), un, opt), { unmatched: true, ops: [] }, '同じ名前の施設が無ければ何も書かない');
const noPrice = api(); delete noPrice.bookings[0].price;
let msg = ''; try { sync(docs, noPrice, opt); } catch (e) { msg = e.message; }
eq(/bookings-financial/.test(msg), true, '金額が読めないときは0円で上書きせず止まる');
const noCal = api(); noCal.calendars = {};
eq(sync(docs, noCal, opt).ops.some(o => /^r_/.test(o.id)), false, '料金が1日も無ければ、今の料金を消さない');

(async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST) await e2e();
  console.log(fail ? fail + ' failed' : 'all passed'); process.exit(fail ? 1 : 0);
})();

async function e2e() {
  const FS = 'http://' + process.env.FIRESTORE_EMULATOR_HOST + '/v1/projects/demo-minpaku/databases/(default)/documents';
  const H = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
  const seed = start();
  for (const id of Object.keys(seed)) {
    const f = {}; Object.keys(seed[id].items).forEach(k => { f[k] = { stringValue: seed[id].items[k] }; });
    await fetch(FS + '/data/' + id, { method: 'PATCH', headers: H, body: J({ fields: { propId: { stringValue: 'pA' }, items: { mapValue: { fields: f } } } }) });
  }
  const seen = [];
  const srv = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), a = api(); seen.push(u);
    r.setHeader('content-type', 'application/json');
    if (q.headers.token !== 'tok') { r.statusCode = 401; return r.end('{"success":false,"secret":"x"}'); }
    if (u.pathname === '/authentication/details') return r.end(J({ validToken: true, token: { scopes: ['read:bookings', 'read:inventory'] } }));
    const page = +(u.searchParams.get('page') || 1);
    if (u.pathname === '/bookings') return r.end(J({ success: true, data: page === 1 ? a.bookings.slice(0, 2) : a.bookings.slice(2), pages: { nextPageExists: page === 1 } }));
    const data = u.pathname === '/properties' ? a.properties : [{ propertyId: 9, roomId: 8, calendar: a.calendars[8] }];
    r.end(J({ success: true, data, pages: { nextPageExists: false } }));
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const run = env => new Promise(ok => {
    const c = spawn(process.execPath, [path.join(__dirname, '../sync/beds24-sync.js')], { env: Object.assign({}, process.env, { BEDS24_URL: 'http://127.0.0.1:' + srv.address().port, BEDS24_TOKEN: 'tok', FIREBASE_SERVICE_ACCOUNT: '{"project_id":"demo-minpaku"}' }, env) });
    let out = ''; c.stdout.on('data', x => out += x); c.stderr.on('data', x => out += x); c.on('close', code => ok([code, out.trim()]));
  });
  const load = async () => {
    const d = {}; (await (await fetch(FS + '/data?pageSize=300', { headers: H })).json()).documents.forEach(x => {
      const i = {}, f = (x.fields.items.mapValue.fields) || {}; Object.keys(f).forEach(k => { i[k] = f[k].stringValue; });
      d[x.name.split('/').pop()] = { propId: x.fields.propId.stringValue, items: i };
    }); return d;
  };
  const r1 = await run();
  eq([r1[0], /^取り込みました。変わったところ：/.test(r1[1])], [0, true], '通し：1回目');
  check(view(await load()));
  eq(await run(), [0, '変わりはありませんでした。'], '通し：2回目');
  eq(seen.find(u => u.pathname === '/bookings').searchParams.getAll('status').length, 5, 'キャンセルとBlackも頼んでいる');
  eq(await run({ BEDS24_TOKEN: 'bad' }), [1, '失敗しました：Beds24の/properties：エラー 401（鍵や権限を確認してください）'], '通し：鍵が違うとき、応答の中身は表示しない');
  eq((await run({ BEDS24_TOKEN: '', FIREBASE_SERVICE_ACCOUNT: '' }))[0], 0, '鍵が未登録なら何もしない');
  const chk = await run({ FIREBASE_SERVICE_ACCOUNT: '', GITHUB_EVENT_NAME: 'workflow_dispatch' });
  eq([chk[0], /使えます/.test(chk[1]), /予約：読めました/.test(chk[1]), /」：見つかりました/.test(chk[1]), /secret|40000|注意/.test(chk[1])], [0, true, true, true, false], 'Beds24の鍵だけのときは確認だけする');
  const sch = await run({ FIREBASE_SERVICE_ACCOUNT: '', GITHUB_EVENT_NAME: 'schedule' });
  eq([sch[0], /何もしませんでした/.test(sch[1])], [0, true], '設定の途中の定期実行は失敗にしない');
  srv.close();
}
