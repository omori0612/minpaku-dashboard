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
        p.channels = [
          { name: 'Airbnb', kind: 'OTA', feeRate: 15.5 },
          { name: 'Booking.com', kind: 'OTA', feeRate: 15 },
          { name: '自社・直販', kind: '直販', feeRate: 3.6 }
        ];
      },
      gen: {
        baseRate: 22000, round: 500, weekendUp: 1.3, weekendProb: 0.9, weekdayProb: 0.35,
        maxNightsWeekend: 2, maxNightsWeekday: 4, guestsMin: 2, guestsSpan: 6,
        channels: [['Airbnb', 0.6], ['Booking.com', 0.28], ['自社・直販', 0.12]]
      }
    },
    {
      seed: 20261220,
      name: 'サンプル簡易宿所（デモ）',
      setup: function (p, today) {
        p.category = '簡易宿所';
        p.address = '（架空）ゲストハウス・4室';
        p.rooms = 4; p.capacity = 14; p.bedrooms = 4;
        p.openDate = U.addMonths(U.monthKey(today), -20) + '-01';
        p.annualCap = 365;
        p.cleaningFee = 0; p.cleaningCost = 2500;
        p.mgmtRate = 0; p.mgmtBase = 'room';
        p.taxPerAdult = 200;
        p.fixedCost = 380000;
        p.channels = [
          { name: 'Booking.com', kind: 'OTA', feeRate: 15 },
          { name: '楽天トラベル', kind: 'OTA', feeRate: 10 },
          { name: 'じゃらん', kind: 'OTA', feeRate: 10 },
          { name: 'Airbnb', kind: 'OTA', feeRate: 15.5 },
          { name: '自社・直販', kind: '直販', feeRate: 3.6 }
        ];
      },
      gen: {
        baseRate: 9500, round: 100, weekendUp: 1.25, weekendProb: 0.85, weekdayProb: 0.55,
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
              sales: rate * nights + p.cleaningFee,
              cleaning: p.cleaningFee,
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
    return { property: p, bookings: bookings };
  }

  root.MD.Demo = {
    buildAll: function (today) { return PRESETS.map(function (pr) { return buildOne(pr, today); }); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
