/* お試し用のサンプルデータ（架空の施設・架空の予約） */
(function (root) {
  'use strict';
  var U = root.MD.U, S = root.MD.S;

  function rng(seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  function build(today) {
    var r = rng(20261219);
    var p = S.newProperty('サンプル荘（デモ）');
    p.status = '確認済み';
    p.address = '（架空）';
    p.rooms = 1; p.capacity = 8; p.bedrooms = 3;
    p.openDate = U.addMonths(U.monthKey(today), -26) + '-01';
    p.category = '民泊（住宅宿泊事業）';
    p.annualCap = 180;
    p.fyStartMonth = 4;
    p.cleaningFee = 8000; p.cleaningCost = 6000; p.salesIncludesCleaning = true;
    p.mgmtRate = 20; p.mgmtBase = 'room';
    p.taxPerAdult = 200;
    p.fixedCost = 120000;
    p.channels = [
      { name: 'Airbnb', kind: 'OTA', feeRate: 15.5 },
      { name: 'Booking.com', kind: 'OTA', feeRate: 15 },
      { name: '自社・直販', kind: '直販', feeRate: 3.6 }
    ];

    var season = [0.55, 0.45, 0.7, 0.75, 0.7, 0.45, 0.8, 0.95, 0.6, 0.6, 0.65, 0.75]; // 1〜12月の人気度
    var bookings = [];
    var end = U.addMonths(U.monthKey(today), 8) + '-28';
    var d = p.openDate, n = 0;
    while (d < end) {
      var m = +d.slice(5, 7), wd = U.weekday(d);
      var weekend = wd === 5 || wd === 6;
      var prob = season[m - 1] * (weekend ? 0.9 : 0.35);
      if (r() < prob) {
        var nights = 1 + Math.floor(r() * (weekend ? 2 : 4));
        var lead = Math.floor(5 + r() * r() * 150);
        var booked = U.addDays(d, -lead);
        if (booked <= today) {
          var rate = 22000 * (weekend ? 1.3 : 1) * (0.75 + season[m - 1] * 0.5);
          rate = Math.round(rate / 500) * 500;
          var adults = 2 + Math.floor(r() * 6);
          var x = r();
          var channel = x < 0.6 ? 'Airbnb' : x < 0.88 ? 'Booking.com' : '自社・直販';
          var sales = rate * nights + p.cleaningFee;
          var canceled = r() < 0.08;
          var cancelAt = canceled ? U.addDays(booked, Math.floor(r() * Math.max(1, lead - 1))) : '';
          if (canceled && cancelAt > today) { canceled = false; cancelAt = ''; }
          n++;
          bookings.push({
            id: 'DEMO' + (100000 + n),
            property: p.name,
            channel: channel,
            checkin: d,
            checkout: U.addDays(d, nights),
            nights: nights,
            guests: adults,
            adults: adults,
            bookedAt: booked,
            canceled: canceled,
            canceledAt: cancelAt,
            status: canceled ? 'キャンセル' : '確定',
            sales: sales,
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
    return { property: p, bookings: bookings };
  }

  root.MD.Demo = { build: build };
})(typeof window !== 'undefined' ? window : globalThis);
