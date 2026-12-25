/* 予約CSVの読み取り（AirHost など）
 * 列名から「どの列が何か」を自動で判定し、予約データの形にそろえます。
 * 氏名・電話・メールなどの個人情報の列は取り込みません。 */
(function (root) {
  'use strict';
  var U = root.MD.U, B24 = root.MD.Beds24;

  /* 取り込む項目と、見つける手がかりになる列名（上ほど優先） */
  var FIELDS = [
    { key: 'id', label: '予約ID', cands: ['AirHost予約ID', 'AirHost Booking ID', '予約ID', '予約番号', 'Booking ID', 'Book ID', 'チャンネル予約ID', 'Channel Booking ID'] },
    { key: 'property', label: '物件名', required: true, cands: ['物件名', 'Property Name', '施設名', '物件', 'Property'] },
    { key: 'channel', label: '予約サイト（チャネル）', cands: ['予約サイト', 'サイト', 'Booking Site', 'チャネル', 'チャンネル', 'Channel', 'Referer'] },
    { key: 'checkin', label: 'チェックイン日', required: true, date: true, cands: ['チェックイン', 'チェックイン日', 'Check-in', 'Check in', '到着日', 'Arrival', 'First Night'] },
    { key: 'checkout', label: 'チェックアウト日', date: true, cands: ['チェックアウト', 'チェックアウト日', 'Check-out', 'Check out', '出発日', 'Departure'] },
    { key: 'nights', label: '泊数', cands: ['合計日数', '泊数', 'Total days', 'Nights'] },
    { key: 'guests', label: 'ゲスト数', cands: ['ゲスト数', 'Number of guests', '人数', 'Guests'] },
    { key: 'adults', label: '大人', cands: ['大人', 'Adult', 'Adults'] },
    { key: 'children', label: '子供', cands: ['子供', '子ども', 'Children'] },
    { key: 'bookedAt', label: '予約日', date: true, cands: ['予約日', 'Confirm Date', '予約日時', 'Booking Date', 'Booked', '作成日'] },
    { key: 'status', label: '状態', cands: ['状態', 'ステータス', '予約状態', 'Status'] },
    { key: 'cancel', label: 'キャンセル', cands: ['キャンセル日', 'キャンセル', 'Cancel Date', 'Cancel', 'Cancelled'] },
    { key: 'updatedAt', label: '更新日時', date: true, cands: ['更新日時', 'Update Time'] },
    { key: 'sales', label: '販売額', required: true, cands: ['販売', 'Sales', '売上', '販売額', '合計金額', '宿泊料金', 'Total', 'Price'] },
    { key: 'cleaning', label: '清掃費', cands: ['クリーニング代', '清掃費', '清掃料', 'Cleaning Fee'] },
    { key: 'otaFee', label: 'OTA手数料', cands: ['OTAサービス料', 'OTA手数料', 'Channel Fee', 'Commission'] },
    { key: 'tax', label: '宿泊税', cands: ['宿泊税', 'Accommodation tax'] },
    { key: 'ratePlan', label: '料金プラン', cands: ['料金プラン', 'Rate Plan'] }
  ];

  /* 個人情報とみなして捨てる列（名前の一部が合えば対象） */
  var PERSONAL = ['ゲスト名', '宿泊者名', '氏名', '名前', '電話', 'メール', '国籍', '住所', 'アドレス', '宛名', 'コメント', '説明',
    'guest name', 'name', 'phone', 'email', 'mail', 'nationality', 'address', 'description', 'comment', 'recipient'];

  function norm(h) {
    return String(h || '').replace(/[（(][＊*][）)]/g, '').replace(/[\s　_\-]/g, '').toLowerCase();
  }

  function looksLikeDates(rows, col) {
    var n = 0, ok = 0;
    for (var i = 0; i < rows.length && n < 20; i++) {
      var v = rows[i][col];
      if (v == null || String(v).trim() === '') continue;
      n++;
      if (U.normDate(v)) ok++;
    }
    return n === 0 || ok / n >= 0.8;
  }

  /* 列の自動判定。{ key: 列番号 } を返す */
  function detect(header, rows) {
    var used = {}, map = {};
    var nh = header.map(norm);
    FIELDS.forEach(function (f) {
      var found = -1;
      // 1) 完全一致 2) 先頭一致 の順で探す
      [function (h, c) { return h === c; }, function (h, c) { return h.indexOf(c) === 0; }].some(function (test) {
        return f.cands.some(function (cand) {
          var c = norm(cand);
          for (var i = 0; i < nh.length; i++) {
            if (used[i] || !test(nh[i], c)) continue;
            if (f.date && !looksLikeDates(rows, i)) continue; // 同名の「チェックイン（状態）」列などを避ける
            found = i;
            return true;
          }
          return false;
        });
      });
      if (found >= 0) { map[f.key] = found; used[found] = true; }
    });
    return map;
  }

  function personalColumns(header, map) {
    var mapped = {};
    Object.keys(map).forEach(function (k) { mapped[map[k]] = true; });
    return header.filter(function (h, i) {
      if (mapped[i]) return false;
      var n = norm(h);
      return PERSONAL.some(function (p) { return n.indexOf(norm(p)) >= 0; });
    });
  }

  function isCanceled(status, cancel) {
    var s = String(status || '').toLowerCase();
    if (/キャンセル|取消|cancel/.test(s)) return true;
    var c = String(cancel || '').trim().toLowerCase();
    if (!c || c === '0' || c === 'false' || c === 'no' || c === 'いいえ' || c === '-' || c === 'なし') return false;
    return true;
  }

  function hash(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; }
    return (h >>> 0).toString(36);
  }

  /* 1行を予約データに変換。読めない行は null */
  function toBooking(row, map) {
    function get(k) { return map[k] == null ? '' : row[map[k]]; }
    var property = String(get('property') || '').trim();
    var checkin = U.normDate(get('checkin'));
    if (!property || !checkin) return null;
    var checkout = U.normDate(get('checkout'));
    var nights = checkout ? U.diffDays(checkin, checkout) : Math.round(U.num(get('nights')));
    if (!(nights > 0)) nights = Math.max(1, Math.round(U.num(get('nights'))) || 1);
    if (!checkout) checkout = U.addDays(checkin, nights);
    var channel = String(get('channel') || '').trim() || '不明';
    var bookedAt = U.normDate(get('bookedAt'));
    var canceled = isCanceled(get('status'), get('cancel'));
    var canceledAt = '';
    if (canceled) canceledAt = U.normDate(get('cancel')) || U.normDate(get('updatedAt')) || bookedAt || '';
    var id = String(get('id') || '').trim();
    if (!id) id = 'h' + hash([property, checkin, checkout, channel, bookedAt].join('|'));
    return {
      id: id,
      property: property,
      channel: channel,
      checkin: checkin,
      checkout: checkout,
      nights: nights,
      guests: U.num(get('guests')) || (U.num(get('adults')) + U.num(get('children'))) || 0,
      adults: U.num(get('adults')) || 0,
      bookedAt: bookedAt,
      canceled: canceled,
      canceledAt: canceledAt,
      status: String(get('status') || '').trim(),
      blocked: B24.isBlock(get('status')), // 日付をふさぐための登録（ふつうは集計に入れない）
      sales: U.num(get('sales')),
      cleaning: U.num(get('cleaning')),
      otaFee: Math.abs(U.num(get('otaFee'))),
      tax: U.num(get('tax')),
      ratePlan: String(get('ratePlan') || '').trim()
    };
  }

  /* CSVテキストを読み、プレビュー用の情報を返す */
  function analyze(text) {
    var rows = U.parseCSV(text);
    if (rows.length < 2) throw new Error('データの行が見つかりません。CSVファイルの中身を確かめてください。');
    var header = rows[0].map(function (h) { return String(h).trim(); });
    var body = rows.slice(1);
    var joined = header.join(',');
    if (/日次|daily/i.test(joined) && !/物件名|property/i.test(joined)) {
      throw new Error('これは「日次データ」のCSVのようです。予約データ（Raw Data）のCSVを選んでください。');
    }
    if (B24.isRates(header)) return { kind: 'beds24-rates', header: header, rows: body };
    if (B24.isBookings(header)) return { kind: 'beds24', header: header, rows: body, map: B24.bookingMap(header) };
    return { kind: 'generic', header: header, rows: body, map: detect(header, body) };
  }

  function missingRequired(map) {
    return FIELDS.filter(function (f) { return f.required && map[f.key] == null; });
  }

  function convert(an) {
    var list = [], skipped = 0;
    an.rows.forEach(function (r) {
      var b = toBooking(r, an.map);
      if (b) list.push(b); else skipped++;
    });
    return { bookings: list, skipped: skipped, dropped: an.kind === 'beds24' ? B24.personalColumns(an.header) : personalColumns(an.header, an.map) };
  }

  root.MD.Importer = {
    FIELDS: FIELDS,
    analyze: analyze,
    convert: convert,
    missingRequired: missingRequired,
    _detect: detect,
    _isCanceled: isCanceled
  };
})(typeof window !== 'undefined' ? window : globalThis);
