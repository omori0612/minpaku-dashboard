/* お試し用のサンプルデータ（架空の施設・架空の予約）
 * 2種類：一棟貸しの民泊 と 複数の客室がある簡易宿所 */
(function (root) {
  'use strict';
  var U = root.MD.U, S = root.MD.S;

  function rng(seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  var PRESETS = [
    {
      seed: 20261219,
      name: 'サンプル民泊（デモ）',
      setup: function (p, today) {
        p.category = '民泊（住宅宿泊事業）';
        p.address = '（架空）一棟貸し';
        p.rooms = 1; p.capacity = 8; p.bedrooms = 3;
        p.openDate = U.addMonths(U.monthKey(today), -26) + '-01';
        p.annualCap = 180;
        p.cleaningFee = 8000; p.cleaningCost = 6000;
        p.mgmtRate = 20; p.mgmtBase = 'room';
        p.taxPerAdult = 200;
        p.fixedCost = 120000;
        p.floor = 18000; p.ceiling = 45000; p.standard = 26000; p.step1 = 1000; p.stepBoundary = 30000; p.step2 = 2000;
        p.channels = [
          { name: 'Airbnb', kind: 'OTA', feeRate: 15.5 },
          { name: 'Booking.com', kind: 'OTA', feeRate: 15 },
          { name: '自社・直販', kind: '直販', feeRate: 3.6 }
        ];
      },
      gen: {
        baseRate: 22000, round: 500, cleaningRange: [8000, 8000], weekendUp: 1.3, weekendProb: 0.9, weekdayProb: 0.35,
        maxNightsWeekend: 2, maxNightsWeekday: 4, guestsMin: 2, guestsSpan: 6,
        channels: [['Airbnb', 0.6], ['Booking.com', 0.28], ['自社・直販', 0.12]]
      }
    },
    {
      seed: 20261220,
      name: 'サンプル簡易宿所（デモ）',
      setup: function (p, today) {
        p.category = '簡易宿所';
        p.address = '（架空）4室の宿';
        p.rooms = 4; p.capacity = 14; p.bedrooms = 4;
        p.openDate = U.addMonths(U.monthKey(today), -20) + '-01';
        p.annualCap = 365;
        p.cleaningFee = 10500; p.cleaningCost = 8000;
        p.mgmtRate = 15; p.mgmtBase = 'room';
        p.taxPerAdult = 200;
        p.fixedCost = 1500000;
        p.floor = 60000; p.ceiling = 160000; p.standard = 90000; p.step1 = 5000; p.stepBoundary = 120000; p.step2 = 10000;
        p.channels = [
          { name: 'Booking.com', kind: 'OTA', feeRate: 15 },
          { name: '楽天トラベル', kind: 'OTA', feeRate: 10 },
          { name: 'じゃらん', kind: 'OTA', feeRate: 10 },
          { name: 'Airbnb', kind: 'OTA', feeRate: 15.5 },
          { name: '自社・直販', kind: '直販', feeRate: 3.6 }
        ];
      },
      gen: {
        baseRate: 78000, round: 1000, weekendUp: 1.25, weekendProb: 0.85, weekdayProb: 0.55, cleaningRange: [9000, 12000],
        maxNightsWeekend: 2, maxNightsWeekday: 3, guestsMin: 1, guestsSpan: 3,
        channels: [['Booking.com', 0.38], ['楽天トラベル', 0.2], ['じゃらん', 0.17], ['Airbnb', 0.15], ['自社・直販', 0.1]]
      }
    }
  ];

  var SEASON = [0.55, 0.45, 0.7, 0.75, 0.7, 0.45, 0.8, 0.95, 0.6, 0.6, 0.65, 0.75]; // 1〜12月の人気度

  function pick(r, list) {
    var x = r(), acc = 0;
    for (var i = 0; i < list.length; i++) { acc += list[i][1]; if (x < acc) return list[i][0]; }
    return list[list.length - 1][0];
  }

  function buildOne(preset, today) {
    var r = rng(preset.seed), g = preset.gen;
    var p = S.newProperty(preset.name);
    p.status = '確認済み';
    p.fyStartMonth = 4;
    p.salesIncludesCleaning = true;
    preset.setup(p, today);

    var bookings = [], n = 0;
    var end = U.addMonths(U.monthKey(today), 8) + '-28';
    for (var room = 0; room < p.rooms; room++) { // 客室ごとに重ならないように作る
      var d = p.openDate;
      while (d < end) {
        var m = +d.slice(5, 7), wd = U.weekday(d);
        var weekend = wd === 5 || wd === 6;
        var prob = SEASON[m - 1] * (weekend ? g.weekendProb : g.weekdayProb);
        if (r() < prob) {
          var nights = 1 + Math.floor(r() * (weekend ? g.maxNightsWeekend : g.maxNightsWeekday));
          var lead = Math.floor(3 + r() * r() * 150);
          var booked = U.addDays(d, -lead);
          if (booked <= today) {
            var rate = g.baseRate * (weekend ? g.weekendUp : 1) * (0.75 + SEASON[m - 1] * 0.5);
            rate = Math.round(rate / g.round) * g.round;
            var adults = g.guestsMin + Math.floor(r() * g.guestsSpan);
            var cr = g.cleaningRange; // 清掃費は予約ごとに範囲内でばらつかせる（500円単位）
            var clean = cr[0] + Math.round(r() * (cr[1] - cr[0]) / 500) * 500;
            var canceled = r() < 0.08;
            var cancelAt = canceled ? U.addDays(booked, Math.floor(r() * Math.max(1, lead - 1))) : '';
            if (canceled && cancelAt > today) { canceled = false; cancelAt = ''; }
            n++;
            bookings.push({
              id: 'DEMO' + preset.seed + '-' + n,
              property: p.name,
              channel: pick(r, g.channels),
              checkin: d,
              checkout: U.addDays(d, nights),
              nights: nights,
              guests: adults,
              adults: adults,
              bookedAt: booked,
              canceled: canceled,
              canceledAt: cancelAt,
              status: canceled ? 'キャンセル' : '確定',
              sales: rate * nights + clean,
              cleaning: clean,
              otaFee: 0,
              tax: 0,
              ratePlan: '標準'
            });
            if (!canceled) { d = U.addDays(d, nights); continue; }
          }
        }
        d = U.addDays(d, 1);
      }
    }
    // 今の料金（1年前〜半年先）：生成ルールの料金を料金ランクにそろえる
    var ranks = root.MD.C.rateRanks(p);
    function toRank(v) {
      return ranks.reduce(function (best, x) { return Math.abs(x - v) < Math.abs(best - v) ? x : best; }, ranks[0]);
    }
    function baseRate(ds) {
      var mm = +ds.slice(5, 7), w = U.weekday(ds), we = w === 5 || w === 6 || !!U.holidayName(U.addDays(ds, 1));
      return toRank(g.baseRate * (we ? g.weekendUp : 1) * (0.75 + SEASON[mm - 1] * 0.5));
    }
    var rates = {};
    for (var rd = U.addDays(today, -400); rd <= U.addDays(today, 180); rd = U.addDays(rd, 1)) {
      if (rd < p.openDate) continue;
      rates[rd] = { rate: baseRate(rd), minStay: 1 };
    }

    // 料金案（来期の最初の2ヶ月：週末だけ1段階上げた下書き）
    var plans = {}, nfy = U.addMonths(U.fyStart(today, 4), 12) + '-01';
    for (var pd = nfy; pd < U.addDays(nfy, 61); pd = U.addDays(pd, 1)) {
      if (!rates[pd]) continue;
      var pw = U.weekday(pd), up = pw === 5 || pw === 6;
      var idx = ranks.indexOf(rates[pd].rate);
      plans[pd] = { rate: up && idx >= 0 && idx < ranks.length - 1 ? ranks[idx + 1] : rates[pd].rate, minStay: up ? 2 : 1 };
    }

    // 競合（架空。リンク先は example.com）
    var comps = [
      { name: '競合A（架空）', kind: '競合', bedrooms: p.bedrooms, rating: 4.86, reviews: 132, f: 1.05 },
      { name: '競合B（架空）', kind: '競合', bedrooms: p.bedrooms + 1, rating: 4.72, reviews: 58, f: 1.2 },
      { name: '競合C（架空）', kind: '競合', bedrooms: p.bedrooms, rating: 4.91, reviews: 210, f: 0.95 },
      { name: '参考D（架空）', kind: '参考', bedrooms: p.bedrooms + 2, rating: 4.6, reviews: 21, f: 1.6 }
    ].map(function (c, i) {
      return { id: 'cdemo' + preset.seed + i, propId: p.id, url: 'https://example.com/rooms/' + (preset.seed + i), name: c.name, kind: c.kind,
        collect: true, memo: '', bedrooms: c.bedrooms, rating: c.rating, reviews: c.reviews, f: c.f };
    });
    var compPrices = [], stays = [];
    var sat = U.addDays(today, (6 - U.weekday(today) + 7) % 7 || 7);
    for (var si = 0; si < 8; si++) stays.push(U.addDays(sat, si * 7));
    for (var wi = 3; wi < 70; wi += 9) { var wdd = U.addDays(today, wi); if (U.weekday(wdd) >= 1 && U.weekday(wdd) <= 4) stays.push(wdd); }
    [U.addDays(today, -14), today].forEach(function (col, ci) {
      stays.forEach(function (st) {
        comps.forEach(function (c) {
          var x = r();
          if (x < 0.12) { compPrices.push({ propId: p.id, compId: c.id, stay: st, collected: col, total: 0, before: 0, full: true }); return; }
          var total = Math.round((baseRate(st) * c.f * (0.92 + r() * 0.16) + p.cleaningFee + 2000) / 100) * 100;
          var disc = ci === 1 && r() < 0.15;
          compPrices.push({ propId: p.id, compId: c.id, stay: st, collected: col, total: disc ? Math.round(total * 0.9) : total, before: disc ? total : 0, full: false });
        });
      });
    });
    comps.forEach(function (c) { delete c.f; });

    // 施策記録
    var m1 = U.addMonths(U.monthKey(today), 1);
    var actions = [
      { id: 'ademo' + preset.seed + '1', propId: p.id, date: U.addDays(today, -30), type: '料金変更', channel: 'すべて',
        title: U.monthLabel(m1) + 'の平日を1段階値下げ', detail: '動きが鈍いので平日だけ下げた', from: m1 + '-01', to: m1 + '-' + U.daysInMonth(m1), result: '' },
      { id: 'ademo' + preset.seed + '2', propId: p.id, date: U.addDays(today, -10), type: '写真・掲載文の改善', channel: g.channels[0][0],
        title: '表紙の写真を入れ替え', detail: '昼の外観写真から、リビングの写真に変更', from: '', to: '', result: '' }
    ];

    return { property: p, bookings: bookings, rates: rates, plans: plans, comps: comps, compPrices: compPrices, actions: actions };
  }

  root.MD.Demo = {
    buildAll: function (today) { return PRESETS.map(function (pr) { return buildOne(pr, today); }); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
