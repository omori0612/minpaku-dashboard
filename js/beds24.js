/* Beds24 の画面から出したCSV（予約一覧・日別価格）の読み取り
 * ・予約一覧：列名が一般的すぎて自動判定では取り違えるので、列名を決め打ちで対応づけます。
 * ・日別価格：レートカレンダーの「今の料金」に入れます。 */
(function (root) {
  'use strict';
  var U = root.MD.U;

  /* 取り込む項目 → Beds24の列名（予約IDは画面によって「数」になっている） */
  var BOOKING_COLS = {
    id: ['予約ID', '数'],
    property: ['プロパティ'],
    channel: ['Channel', '予約サイト'],
    checkin: ['チェックイン日'],
    checkout: ['チェックアウト日'],
    nights: ['泊数'],
    adults: ['大人'],
    children: ['子供'],
    bookedAt: ['予約日'],
    status: ['ステータス'],
    sales: ['料金'], // 「価格」は割引前の金額になっていることがあるので使わない
    otaFee: ['手数料']
  };
  /* 取り込まない個人情報の列 */
  var PERSONAL = ['フルネーム', 'タイトル', '名', '姓', 'Eメール', '電話番号', '携帯電話', 'ファックス', '会社名', '住所',
    '市区町村', '都道府県', '郵便番号', '国名', '言語', 'コメント', 'ノート', 'IP'];

  /* 列名に見えない文字がまざることがあるので取り除く */
  function clean(h) { return String(h == null ? '' : h).replace(/[\u0000-\u001f\u200b\ufeff]/g, '').trim(); }

  function has(header, names) {
    var hs = header.map(clean);
    return names.every(function (n) { return hs.indexOf(n) >= 0; });
  }
  function isBookings(header) { return has(header, ['ステータス', 'プロパティ', 'チェックイン日', '料金', 'Master Id']); }
  function isRates(header) { return has(header, ['日付', '客室ID', '在庫数', 'オーバーライド']); }

  function bookingMap(header) {
    var hs = header.map(clean), map = {};
    Object.keys(BOOKING_COLS).forEach(function (k) {
      BOOKING_COLS[k].some(function (n) {
        var i = hs.indexOf(n);
        if (i >= 0) map[k] = i;
        return i >= 0;
      });
    });
    return map;
  }

  function personalColumns(header) {
    return header.map(clean).filter(function (h) { return PERSONAL.indexOf(h) >= 0; });
  }

  /* ステータス「Black」＝日付をふさぐための登録（ブロック） */
  function isBlock(status) { return /^black$/i.test(String(status || '').trim()); }

  /* Beds24のCSVにはキャンセル日が無い。前回の取り込みで生きていた予約が
   * キャンセルになっていたら、気づいた日（取込日）をキャンセル日とみなす。 */
  function fillCancelDates(list, existing, today) {
    var old = {};
    existing.forEach(function (b) { old[b.id] = b; });
    list.forEach(function (b) {
      var o = old[b.id];
      if (!b.canceled || !o) return;
      b.canceledAt = o.canceled ? o.canceledAt : today;
    });
    return list;
  }

  /* 日別価格CSV → { rooms: [{id, name}], prices: [{name, count}], days: [...] } */
  function parseRates(header, rows) {
    var hs = header.map(clean);
    var iDate = hs.indexOf('日付'), iRoom = hs.indexOf('客室ID'), iName = hs.indexOf('ルーム'), iMin = hs.indexOf('最低宿泊日数');
    // 料金の列は「ヒント価格」と「最低宿泊日数」のあいだに、設定した数だけ並ぶ
    var iHint = hs.indexOf('ヒント価格');
    var from = (iHint >= 0 ? iHint : hs.indexOf('オーバーライド')) + 1, to = iMin >= 0 ? iMin : hs.length;
    var prices = [], rooms = [], seen = {}, days = [];
    for (var i = from; i < to; i++) prices.push({ col: i, name: hs[i], count: 0 });
    rows.forEach(function (r) {
      var d = U.normDate(r[iDate]);
      if (!d) return;
      var room = String(r[iRoom] || '').trim();
      if (!seen[room]) { seen[room] = true; rooms.push({ id: room, name: String(r[iName] || '').trim() || room }); }
      var v = {};
      prices.forEach(function (p) {
        var n = U.num(r[p.col]);
        if (n > 0) { v[p.name] = n; p.count++; }
      });
      days.push({ date: d, room: room, prices: v, minStay: iMin >= 0 ? Math.max(1, Math.round(U.num(r[iMin])) || 1) : 1 });
    });
    return { rooms: rooms, prices: prices.filter(function (p) { return p.count > 0; }), days: days };
  }

  /* 選んだ料金の列を、レートカレンダーの形 { 日付: {rate, minStay} | null } にする。
   * null は「Beds24側で料金が無い日」（売り止めなど）。
   * レートカレンダーは清掃費を除いた料金なので、清掃費込みの設定なら差し引く。 */
  function toRates(parsed, roomId, priceName, prop) {
    var minus = prop && prop.salesIncludesCleaning ? (prop.cleaningFee || 0) : 0, out = {};
    parsed.days.forEach(function (d) {
      if (d.room !== roomId) return;
      var v = d.prices[priceName];
      out[d.date] = v && v > minus ? { rate: v - minus, minStay: d.minStay } : d.closed ? { rate: 0, minStay: 1, closed: true } : null;
    });
    return out;
  }

  /* 料金の範囲が未設定の施設に入れる、下限・上限・刻み */
  function rateRange(rates) {
    var vs = Object.keys(rates).filter(function (d) { return rates[d] && rates[d].rate; }).map(function (d) { return rates[d].rate; });
    if (!vs.length) return null;
    var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    var step = vs.reduce(function (g, v) { return gcd(g, v - lo); }, 0);
    return { floor: lo, ceiling: hi, step: Math.max(1000, step || 1000) };
  }
  function gcd(a, b) { while (b) { var t = a % b; a = b; b = t; } return a; }

  /* 料金の変更履歴の1回分。before / after = { 日付: 今の料金の1日分 }。
   * 同じ変わり方をした日をまとめて [{o, n, om, nm, d: [[from, to], ...]}] にする。
   *   o / n＝前 / 後の料金（Beds24に入っている金額。0＝料金なし、-1＝販売停止）、om / nm＝前 / 後の最低泊数
   * minus0 / minus1 は、レートカレンダーで差し引いている清掃費（前 / 後）。清掃費の設定を変えただけの日は変更とみなさない。 */
  function rateChanges(before, after, days, minus0, minus1) {
    var groups = {}, out = [];
    function price(v, minus) { return v && v.rate ? v.rate + minus : v && v.closed ? -1 : 0; }
    days.forEach(function (d) {
      var a = before[d], b = after[d], o = price(a, minus0), n = price(b, minus1);
      var om = o > 0 ? a.minStay || 1 : 0, nm = n > 0 ? b.minStay || 1 : 0;
      if ((o <= 0 && n <= 0) || (o === n && om === nm)) return;
      var k = [o, n, om, nm].join('|'), g = groups[k];
      if (!g) out.push(g = groups[k] = { o: o, n: n, om: om, nm: nm, d: [] });
      var last = g.d[g.d.length - 1];
      if (last && U.addDays(last[1], 1) === d) last[1] = d; else g.d.push([d, d]);
    });
    return out;
  }

  root.MD.Beds24 = {
    rateChanges: rateChanges,
    isBookings: isBookings,
    isRates: isRates,
    bookingMap: bookingMap,
    personalColumns: personalColumns,
    isBlock: isBlock,
    fillCancelDates: fillCancelDates,
    parseRates: parseRates,
    toRates: toRates,
    rateRange: rateRange
  };
})(typeof window !== 'undefined' ? window : globalThis);
