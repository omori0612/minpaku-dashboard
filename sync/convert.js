/* Beds24 API V2 の応答を、ダッシュボードのデータの形に直す（通信はしない）。
 * 画面と同じ部品（js/）を使うので、CSVで取り込んだときと同じ形・同じ予約IDになる。 */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');

const ctx = { console, TextDecoder }; ctx.globalThis = ctx; vm.createContext(ctx);
['config', 'util', 'store', 'shards', 'beds24'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), ctx));
const { U, S, Shards, Beds24, CONFIG } = ctx.MD;

/* Beds24の画面のCSVと同じ呼び名にそろえる（チャネル別の集計が分かれないように） */
const CHANNELS = { booking: 'Booking.com', airbnb: 'Airbnb', agoda: 'Agoda', expedia: 'Expedia', vrbo: 'Vrbo', trip: 'Trip.com', direct: '直接予約', bookingpage: '直接予約' };
const STATUS = { confirmed: '確認済み', new: '新規', request: 'リクエスト', cancelled: 'キャンセル', black: 'Black' };
const CHECK_DAYS_BACK = 400; // 何日前のチェックインの予約まで読み直すか

/* Beds24の時刻（UTC）→ 日本の日付 */
function jstDate(v) {
  if (!v) return '';
  const s = String(v).replace(' ', 'T');
  const t = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : s + 'Z');
  return isNaN(t) ? '' : new Date(t + 9 * 3600e3).toISOString().slice(0, 10);
}

/* 予約1件。個人情報の項目には触れない */
function toBooking(r, propName, old, today) {
  if (!STATUS[r.status] || !U.normDate(r.arrival) || !U.normDate(r.departure)) return null;
  const price = r.price == null || r.price === '' ? NaN : Number(r.price);
  if (!isFinite(price)) throw new Error('予約の金額が読めません。Beds24のトークンに bookings-financial の権限があるか確認してください。');
  const checkin = U.normDate(r.arrival), checkout = U.normDate(r.departure);
  const bookedAt = jstDate(r.bookingTime), canceled = r.status === 'cancelled';
  const o = old || {};
  let canceledAt = '';
  if (canceled) canceledAt = jstDate(r.cancelTime) || (old ? (o.canceled ? o.canceledAt : today) : bookedAt);
  return Object.assign({ cleaning: 0, tax: 0, ratePlan: '' }, o, {
    id: String(r.id), property: propName,
    channel: CHANNELS[r.channel] || r.apiSource || r.channel || '直接予約',
    checkin, checkout, nights: Math.max(1, U.diffDays(checkin, checkout)),
    guests: (r.numAdult || 0) + (r.numChild || 0), adults: r.numAdult || 0,
    bookedAt: bookedAt || o.bookedAt || '', canceled, canceledAt,
    status: STATUS[r.status], blocked: Beds24.isBlock(r.status),
    sales: price, otaFee: Math.abs(U.num(r.commission))
  });
}

/* 名前（例 Bcom Standard）から、price1〜16 のどれかを探す */
function priceKey(room, name) {
  const rule = (room.priceRules || []).find(p => p.name === name);
  return rule ? 'price' + rule.id : '';
}

/* カレンダーの期間（from〜to）を1日ずつにして、画面のCSV取込と同じ形にする */
function toDays(calendar, key) {
  const days = [];
  calendar.forEach(c => {
    for (let d = c.from; d <= (c.to || c.from); d = U.addDays(d, 1)) {
      const closed = c.override === 'blackout', v = closed ? 0 : c[key];
      days.push({ date: d, closed, room: 'x', prices: v > 0 ? { p: v } : {}, minStay: Math.max(1, c.minStay || 1) });
    }
  });
  return { days };
}

/* 保存してある文書 docs に api の内容を反映し、変わったところだけを返す
 * api = { properties, bookings, calendars: {客室ID: [...]} } */
function sync(docs, api, opt) {
  S.data = Shards.hydrate(docs, S.emptyData());
  if (!S.data.properties.length) return { empty: true, ops: [] };
  const before = Shards.flatten(S.data), notes = [];
  const old = {};
  S.data.bookings.forEach(b => { old[b.id] = b; });
  const list = [], props = {}, others = [];
  const lastSync = S.data.imports.filter(m => m.kind === 'sync').map(m => jstDate(m.at)).pop() || '';

  api.properties.forEach(bp => {
    let p = S.data.properties.find(x => x.beds24Id === bp.id) || S.data.properties.find(x => !x.beds24Id && x.name === bp.name);
    if (!p) { others.push(bp.name); return; } // リンクされた別の施設まで勝手に増やさない
    if (p.beds24Id !== bp.id) { p.beds24Id = bp.id; p.updatedAt = opt.now; }
    props[bp.id] = p;

    const rooms = bp.roomTypes || [];
    if (rooms.length !== 1) { notes.push(p.name + '：客室タイプが1つではないため、料金は取り込んでいません'); return; }
    const key = priceKey(rooms[0], opt.priceName);
    if (!key) { notes.push(p.name + '：料金「' + opt.priceName + '」が見つからないため、料金は取り込んでいません'); return; }
    const rates = Beds24.toRates(toDays(api.calendars[rooms[0].id] || [], key), 'x', 'p', p);
    const range = Beds24.rateRange(rates);
    if (!range) { notes.push(p.name + '：料金の入った日が無いため、料金は変えていません'); return; }
    const cur = S.data.rates[p.id] = S.data.rates[p.id] || {};
    // 料金の変更履歴。初めての取り込みと、読む期間が1日ずつ先に延びて初めて見えた日は「変更」ではない
    const minus = p.salesIncludesCleaning ? p.cleaningFee || 0 : 0;
    if (lastSync) {
      const days = [], seenTo = U.addDays(lastSync, U.diffDays(opt.today, opt.rateTo));
      for (let d = opt.rateFrom; d <= opt.rateTo && d <= seenTo; d = U.addDays(d, 1)) days.push(d);
      const items = Beds24.rateChanges(cur, rates, days, p.rateMinus == null ? minus : p.rateMinus, minus);
      const month = S.data.rateLog.filter(r => r.propId === p.id && r.at.slice(0, 7) === opt.now.slice(0, 7));
      // 1つの文書は1MBまで。料金が細かく変わり続けても、取り込み全体が止まらないようにする
      if (items.length && JSON.stringify(month).length > 250000) notes.push(p.name + '：今月の料金の変更が多すぎるため、変更履歴には残していません');
      else if (items.length) S.data.rateLog.push({ propId: p.id, at: opt.now, items });
    }
    if (p.rateMinus !== minus) p.rateMinus = minus;
    // 読んだ期間は Beds24 に合わせる（応答に無い日＝料金なし）
    for (let d = opt.rateFrom; d <= opt.rateTo; d = U.addDays(d, 1)) {
      const n = rates[d], c = cur[d];
      if (!n) delete cur[d];
      else if (!c || c.rate !== n.rate || (c.minStay || 1) !== n.minStay || !!c.closed !== !!n.closed) cur[d] = n;
    }
    if (!p.floor && !p.ceiling) {
      Object.assign(p, { floor: range.floor, ceiling: range.ceiling, step1: range.step, step2: range.step, stepBoundary: 0, updatedAt: opt.now });
      notes.push(p.name + '：料金の下限・上限が未設定だったので、Beds24の最安と最高を仮に入れました');
    }
  });

  if (!Object.keys(props).length) return { unmatched: true, ops: [] };
  if (others.length) notes.push('ダッシュボードに同じ名前の施設が無いため、取り込んでいません：' + others.join('、'));

  api.bookings.forEach(r => {
    const p = props[r.propertyId];
    const b = p && toBooking(r, p.name, old[String(r.id)], opt.today);
    if (b) list.push(b);
  });
  const merged = S.mergeBookings(list);

  const ops = Shards.diff(before, Shards.flatten(S.data));
  const last = S.data.imports[S.data.imports.length - 1];
  // 変わりがなければ、取込の記録は1日1回だけ残す
  if (ops.length || !last || jstDate(last.at) !== opt.today) {
    S.data.imports.push({
      at: opt.now, file: 'Beds24から自動', kind: 'sync', rows: list.length, added: merged.added, updated: countChanged(list, old),
      total: S.data.bookings.length, newProps: [], note: notes.join(' / ')
    });
    if (S.data.imports.length > 200) S.data.imports = S.data.imports.slice(-200);
  }
  return { empty: false, ops: Shards.diff(before, Shards.flatten(S.data)) };
}
function countChanged(list, old) {
  return list.filter(b => old[b.id] && JSON.stringify(b) !== JSON.stringify(old[b.id])).length;
}

/* どの種類の、どの項目が変わったか（名前だけ。中身・日付・件数は含めない）。
 * 実行の記録は公開されるので、値は絶対に入れない。 */
const KINDS = { p: '施設', b: '予約', r: '料金', h: '料金の変更履歴', i: '取込の記録' };
function describe(ops, docs) {
  const out = {};
  ops.forEach(op => {
    const kind = KINDS[op.id[0]] || 'その他', f = out[kind] = out[kind] || {};
    const items = (docs[op.id] && docs[op.id].items) || {};
    if (op.del.length) f['削除'] = true;
    Object.keys(op.set).forEach(k => {
      if (!(k in items)) { f['追加'] = true; return; }
      const a = JSON.parse(items[k]), b = JSON.parse(op.set[k]);
      const names = Object.keys(Object.assign({}, a, b)).filter(n => JSON.stringify(a[n]) !== JSON.stringify(b[n]));
      if (names.length) names.forEach(n => { f[n] = true; }); else f['並び順だけ'] = true;
    });
  });
  return Object.keys(out).map(k => k + '（' + Object.keys(out[k]).sort().join('・') + '）').join('、');
}

module.exports = { describe, sync, toBooking, priceKey, jstDate, U, Shards, CONFIG, CHECK_DAYS_BACK };
