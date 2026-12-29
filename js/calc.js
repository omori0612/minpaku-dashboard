/* 集計・計算
 * ・宿泊日ベース：連泊は1泊ずつに分けて、売上も泊数で均等に割ります。
 * ・基準日：その日の時点で入っていた予約だけで計算します
 *   （予約日が基準日より後の予約、基準日までにキャンセルされた予約は除外）。 */
(function (root) {
  'use strict';
  var U = root.MD.U;
  var C = {};

  /* 基準日 asOf の時点で生きていた予約か */
  C.activeAsOf = function (b, asOf) {
    if (b.bookedAt && b.bookedAt > asOf) return false;
    if (b.canceled) {
      if (!b.canceledAt) return false;
      return b.canceledAt > asOf;
    }
    return true;
  };

  /* 1件の清掃費（CSVに無ければ施設設定の値） */
  C.cleaningOf = function (b, prop) {
    return b.cleaning > 0 ? b.cleaning : (prop.cleaningFee || 0);
  };
  /* 販売額（清掃費込み） */
  C.grossOf = function (b, prop) {
    return prop.salesIncludesCleaning ? b.sales : b.sales + C.cleaningOf(b, prop);
  };
  /* 宿泊料（清掃費を除く＝素泊まり分） */
  C.roomOf = function (b, prop) {
    return C.grossOf(b, prop) - C.cleaningOf(b, prop);
  };

  function channelOf(prop, name) {
    return (prop.channels || []).filter(function (c) { return c.name === name; })[0] || null;
  }

  /* 1件あたりの費用とオーナー手残り（推計） */
  C.costsOf = function (b, prop) {
    var gross = C.grossOf(b, prop), room = C.roomOf(b, prop);
    var ch = channelOf(prop, b.channel);
    var ota = b.otaFee > 0 ? b.otaFee : (ch ? gross * (ch.feeRate || 0) / 100 : 0);
    var mgmt = (prop.mgmtBase === 'sales' ? gross : room) * (prop.mgmtRate || 0) / 100;
    var clean = prop.cleaningCost || 0;
    var tax = b.tax > 0 ? b.tax : (prop.taxPerAdult || 0) * (b.adults || b.guests || 0) * b.nights;
    var net = gross - ota - mgmt - clean - tax;
    return { gross: gross, room: room, ota: ota, mgmt: mgmt, clean: clean, tax: tax, net: net };
  };

  /* 予約を1泊ずつに分けた一覧を作る：{ 'YYYY-MM-DD': [ {b, gross, room, net} ] } */
  C.nightMap = function (prop, bookings, asOf) {
    var map = {};
    // 日付の一覧（Object.keys）にまざらないように、販売停止の日は見えない項目として持たせる
    Object.defineProperty(map, 'closed', { value: C.closedMap(prop, asOf) });
    bookings.forEach(function (b) {
      if (!C.activeAsOf(b, asOf)) return;
      var c = C.costsOf(b, prop);
      var n = b.nights || 1;
      for (var i = 0; i < n; i++) {
        var d = U.addDays(b.checkin, i);
        (map[d] = map[d] || []).push({ b: b, gross: c.gross / n, room: c.room / n, net: c.net / n });
      }
    });
    return map;
  };

  /* 販売停止の日 { 'YYYY-MM-DD': 停止中の部屋数 }
   * Beds24の「Black」（1件で1室）と、カレンダーの販売停止（残りの全室） */
  C.closedMap = function (prop, asOf) {
    var S = root.MD.S, map = {}, rates = S.data.rates[prop.id] || {}, rooms = Math.max(1, prop.rooms || 1);
    S.blocksOf(prop).forEach(function (b) {
      if (!C.activeAsOf(b, asOf)) return;
      for (var i = 0; i < (b.nights || 1); i++) {
        var d = U.addDays(b.checkin, i);
        map[d] = Math.min(rooms, (map[d] || 0) + 1);
      }
    });
    Object.keys(rates).forEach(function (d) { if (rates[d] && rates[d].closed) map[d] = rooms; });
    return map;
  };
  /* 空きが1室も無く、販売停止がある日か（予約で埋まった日は含まない） */
  C.isClosed = function (prop, nmap, ds) {
    var rooms = Math.max(1, prop.rooms || 1), sold = (nmap[ds] || []).length;
    return sold < rooms && (nmap.closed[ds] || 0) >= rooms - sold;
  };

  /* その月に売れる部屋数×日数（開業前と販売停止は数えない） */
  C.available = function (prop, monthKey, nmap) {
    var days = U.daysInMonth(monthKey), rooms = Math.max(1, prop.rooms || 1), n = 0;
    for (var d = 1; d <= days; d++) {
      var ds = monthKey + '-' + (d < 10 ? '0' : '') + d;
      if (prop.openDate && ds < prop.openDate) continue;
      n += Math.max((nmap[ds] || []).length, rooms - (nmap.closed[ds] || 0));
    }
    return n;
  };

  /* 月ごとの集計 */
  C.monthStats = function (prop, nmap, monthKey) {
    var days = U.daysInMonth(monthKey);
    var s = { month: monthKey, nights: 0, gross: 0, room: 0, net: 0, occDays: 0, bookings: {}, available: C.available(prop, monthKey, nmap) };
    for (var d = 1; d <= days; d++) {
      var ds = monthKey + '-' + (d < 10 ? '0' : '') + d;
      var list = nmap[ds];
      if (!list) continue;
      s.occDays++;
      list.forEach(function (x) {
        s.nights++;
        s.gross += x.gross;
        s.room += x.room;
        s.net += x.net;
        s.bookings[x.b.id] = true;
      });
    }
    s.count = Object.keys(s.bookings).length;
    delete s.bookings;
    s.preOpen = prop.openDate ? (monthKey + '-' + days) < prop.openDate : false;
    C.ratios(s);
    return s;
  };

  C.ratios = function (s) {
    s.occ = s.available > 0 ? s.nights / s.available : null;
    s.adr = s.nights > 0 ? s.gross / s.nights : null;      // 清掃費込み
    s.roomRate = s.nights > 0 ? s.room / s.nights : null;  // 素泊単価
    s.revpar = s.available > 0 ? s.gross / s.available : null;
    s.netPerNight = s.nights > 0 ? s.net / s.nights : null;
    return s;
  };

  C.sum = function (list) {
    var t = { nights: 0, gross: 0, room: 0, net: 0, available: 0, count: 0, occDays: 0 };
    list.forEach(function (s) {
      ['nights', 'gross', 'room', 'net', 'available', 'count', 'occDays'].forEach(function (k) { t[k] += s[k] || 0; });
    });
    return C.ratios(t);
  };

  /* 1年前の同じ日（2/29 は 2/28） */
  C.lastYear = function (ds) {
    var y = +ds.slice(0, 4) - 1, md = ds.slice(5);
    if (md === '02-29') md = '02-28';
    return y + '-' + md;
  };

  /* チャネル別の集計（期間 from〜to の宿泊日） */
  C.byChannel = function (nmap, from, to) {
    var out = {};
    Object.keys(nmap).forEach(function (d) {
      if (d < from || d > to) return;
      nmap[d].forEach(function (x) {
        var c = x.b.channel || '不明';
        var o = out[c] = out[c] || { channel: c, nights: 0, gross: 0, room: 0, ids: {} };
        o.nights++; o.gross += x.gross; o.room += x.room; o.ids[x.b.id] = true;
      });
    });
    return Object.keys(out).map(function (k) {
      var o = out[k];
      o.count = Object.keys(o.ids).length; delete o.ids;
      o.adr = o.nights ? o.gross / o.nights : null;
      o.roomRate = o.nights ? o.room / o.nights : null;
      return o;
    }).sort(function (a, b) { return b.gross - a.gross; });
  };

  /* サマリー画面用の「気になる動き」 */
  C.alerts = function (ctx) {
    var out = [];
    var months = ctx.nextMonths; // [{month, now, w1, w4}]
    months.forEach(function (m, i) {
      var label = U.monthLabel(m.month);
      if (m.now.preOpen) return;
      if (!m.now.available) return; // 月まるごと販売停止
      if (m.now.nights === 0) {
        out.push({ level: i <= 1 ? 'bad' : 'warn', text: label + 'の予約がまだ0泊です。料金や最低泊数を見直す目安になります。' });
        return;
      }
      if (m.w1.nights > m.now.nights) {
        out.push({ level: 'warn', text: label + 'の予約が前週より' + (m.w1.nights - m.now.nights) + '泊減りました（キャンセルの可能性）。' });
      }
      if (i <= 2 && m.w4.nights === m.now.nights && (m.now.occ == null || m.now.occ < 0.8)) {
        out.push({ level: 'info', text: label + 'は4週間、予約が増えていません（稼働率 ' + U.pct(m.now.occ, 0) + '）。' });
      }
    });
    if (ctx.cap && ctx.cap.limit < 365) {
      var r = ctx.cap.used / ctx.cap.limit;
      if (r >= 1) out.push({ level: 'bad', text: '年間営業日数が上限（' + ctx.cap.limit + '日）に達しています。' });
      else if (r >= 0.85) out.push({ level: 'warn', text: '年間営業日数の ' + U.pct(r, 0) + '（' + ctx.cap.used + '/' + ctx.cap.limit + '日）を使っています。残り' + (ctx.cap.limit - ctx.cap.used) + '日です。' });
    }
    if (ctx.sync) {
      if (ctx.sync.late) out.unshift({ level: 'bad', text: 'Beds24からの自動取り込みが止まっているようです（最後の取り込み ' + U.jst(ctx.sync.at) + '）。新しい予約や料金が入っていないかもしれません。「データ取込」の画面を確認してください。' });
    } else if (ctx.lastImport) {
      var age = U.diffDays(U.jst(ctx.lastImport).slice(0, 10), U.today());
      if (age >= 9) out.push({ level: 'warn', text: '最後の予約データ取込から' + age + '日たっています。最新のCSVを取り込んでください。' });
    }
    return out;
  };

  /* チャネルの色（よく使うものは固定、それ以外は名前から決める） */
  var FIXED = [
    [/airbnb/i, '#e8615a'], [/booking/i, '#3b6fd6'], [/expedia/i, '#e3a31b'], [/agoda/i, '#8a63c9'],
    [/じゃらん|jalan/i, '#ef7d32'], [/楽天|rakuten/i, '#c23d7d'], [/vrbo|homeaway/i, '#2a9bb5'],
    [/直販|直接|自社|direct|公式/i, '#2f9a6a'], [/trip\.?com|ctrip/i, '#4a8fe0']
  ];
  var PALETTE = ['#7a8b99', '#b07d4f', '#5c9e9a', '#a06aa8', '#9aa33c', '#c26b6b'];
  C.channelColor = function (name) {
    for (var i = 0; i < FIXED.length; i++) if (FIXED[i][0].test(name)) return FIXED[i][1];
    var h = 0;
    for (var j = 0; j < name.length; j++) h = (h * 31 + name.charCodeAt(j)) >>> 0;
    return PALETTE[h % PALETTE.length];
  };

  root.MD.C = C;
})(typeof window !== 'undefined' ? window : globalThis);

/* 追加の計算（ピックアップ・料金まわり） */
(function (root) {
  'use strict';
  var U = root.MD.U, C = root.MD.C;

  /* 基準日 asOf 時点で、各月に入っていた予約泊数 { 'YYYY-MM': 泊数 } */
  C.otbByMonth = function (bookings, asOf, months) {
    var want = {}, out = {};
    months.forEach(function (m) { want[m] = true; out[m] = 0; });
    bookings.forEach(function (b) {
      if (!C.activeAsOf(b, asOf)) return;
      for (var i = 0; i < b.nights; i++) {
        var mk = U.monthKey(U.addDays(b.checkin, i));
        if (want[mk]) out[mk]++;
      }
    });
    return out;
  };

  /* 料金ランク（下限〜上限を刻み①②で並べる） */
  C.rateRanks = function (prop) {
    var lo = prop.floor || 0, hi = prop.ceiling || 0;
    if (!(lo > 0 && hi >= lo)) return [];
    var s1 = Math.max(100, prop.step1 || 1000), s2 = Math.max(100, prop.step2 || s1);
    var bd = prop.stepBoundary || hi;
    var out = [], v = lo, guard = 0;
    while (v <= hi && guard++ < 300) {
      out.push(v);
      v += v < bd ? s1 : s2;
    }
    if (out[out.length - 1] !== hi) out.push(hi);
    return out;
  };

  /* 料金を5段階の色に（安い→高い） */
  var LEVELS = ['#dcefe9', '#a9d8c9', '#e9d98f', '#f0b07a', '#e07a6a'];
  C.rateColor = function (prop, rate) {
    var lo = prop.floor || 0, hi = prop.ceiling || 0;
    if (!rate) return '';
    if (!(hi > lo)) return LEVELS[2];
    var t = (rate - lo) / (hi - lo);
    return LEVELS[Math.max(0, Math.min(4, Math.floor(t * 5 - 1e-9)))];
  };
  C.RATE_LEVELS = LEVELS;

  /* 素泊料金 rate で1泊・1件売れたときの、チャネル別の金額 */
  C.priceFor = function (prop, ch, rate, discount) {
    var mult = ch && ch.markup ? ch.markup : 1;
    var cleaning = prop.cleaningFee || 0;
    var room = rate * mult * (1 - (discount || 0));
    var cleanDisc = ch && ch.discountCleaning ? cleaning * (1 - (discount || 0)) : cleaning;
    var gross = room + cleanDisc;
    var fee = gross * ((ch && ch.feeRate) || 0) / 100;
    var take = gross - fee;
    var mgmt = (prop.mgmtBase === 'sales' ? gross : room) * (prop.mgmtRate || 0) / 100;
    var net = take - mgmt - (prop.cleaningCost || 0);
    return { room: room, gross: gross, take: take, net: net };
  };
})(typeof window !== 'undefined' ? window : globalThis);

(function (root) {
  'use strict';
  var U = root.MD.U, C = root.MD.C;
  /* 施策の前後14日の予約（予約日ベース） */
  C.actionEffect = function (prop, bookings, a, asOf) {
    function match(b) {
      if (a.channel && a.channel !== 'すべて' && b.channel !== a.channel) return false;
      if (a.from || a.to) {
        var last = U.addDays(b.checkin, b.nights - 1);
        if (a.from && last < a.from) return false;
        if (a.to && b.checkin > a.to) return false;
      }
      return true;
    }
    function win(from, to) {
      var t = { count: 0, nights: 0, room: 0 };
      bookings.forEach(function (b) {
        if (!b.bookedAt || b.bookedAt < from || b.bookedAt > to || !match(b)) return;
        t.count++; t.nights += b.nights; t.room += C.roomOf(b, prop);
      });
      t.rate = t.nights ? t.room / t.nights : null;
      return t;
    }
    var before = win(U.addDays(a.date, -14), U.addDays(a.date, -1));
    var afterEnd = U.addDays(a.date, 13);
    var elapsed = Math.min(14, Math.max(0, U.diffDays(a.date, asOf) + 1));
    var after = win(a.date, afterEnd < asOf ? afterEnd : asOf);
    return { before: before, after: after, elapsed: elapsed };
  };
  /* 料金の変更の前後14日に、対象の宿泊日 ranges に入った予約の泊数（予約日ベース。変更した日は「後」に含む） */
  C.rateEffect = function (bookings, ranges, date, asOf) {
    var from = U.addDays(date, -14), to = U.addDays(date, 13), t = { before: 0, after: 0 };
    bookings.forEach(function (b) {
      if (!b.bookedAt || b.bookedAt > asOf || b.bookedAt < from || b.bookedAt > to) return;
      for (var i = 0; i < b.nights; i++) {
        var d = U.addDays(b.checkin, i);
        if (ranges.some(function (r) { return d >= r[0] && d <= r[1]; })) t[b.bookedAt < date ? 'before' : 'after']++;
      }
    });
    t.elapsed = Math.min(14, Math.max(0, U.diffDays(date, asOf) + 1));
    return t;
  };
  C.ACTION_TYPES = ['料金変更', '割引・プロモーション', 'プラン追加・変更', '写真・掲載文の改善', 'OTA設定・露出', '最低泊数・在庫', '設備・備品', 'その他'];
})(typeof window !== 'undefined' ? window : globalThis);
