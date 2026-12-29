/* ピックアップ：予約の入り方（いつ・どれだけ増えたか）を追う */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, C = MD.C, S = MD.S;
  MD.views = MD.views || {};
  var dailyMonth = null, compareMode = 'dow'; // dow=前年同曜日 / date=前年同日

  function render(el, ctx) {
    var prop = ctx.prop, bk = ctx.bookings, asOf = ctx.asOf;
    if (!bk.length) { el.innerHTML = '<div class="card empty"><p>予約データがまだありません。</p></div>'; return; }
    var start = U.monthKey(asOf);
    var months = [];
    for (var i = 0; i < 6; i++) months.push(U.addMonths(start, i));
    var lyAsOf = C.lastYear(asOf);
    var now = C.otbByMonth(bk, asOf, months);
    var lyMonths = months.map(function (m) { return U.addMonths(m, -12); });
    var lySame = C.otbByMonth(bk, lyAsOf, lyMonths);
    var lyFinal = C.otbByMonth(bk, asOf, lyMonths);
    var actions = S.data.actions.filter(function (a) { return a.propId === prop.id; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var actionNo = {};
    actions.forEach(function (a, i) { actionNo[a.id] = i + 1; });

    var html = '';

    // 1. 前年同時点との比較
    html += '<section class="card"><h2>前年同時点との比較</h2>' +
      '<p class="muted small">「前年同時点」は1年前の同じ日（' + lyAsOf + '）の時点で入っていた予約泊数です。「あと」は前年、その時点から最終までに増えた泊数で、これから入る予約の目安になります。</p>' +
      '<div class="table-wrap"><table class="grid"><thead><tr><th>月</th><th class="num">今年</th><th class="num">前年同時点</th><th class="num">差</th><th class="num">前年の最終</th><th class="num">あと（前年実績）</th></tr></thead><tbody>' +
      months.map(function (m, i) {
        var d = now[m] - lySame[lyMonths[i]];
        return '<tr><th>' + U.monthLabelY(m) + '</th><td class="num"><b>' + now[m] + '</b></td><td class="num">' + lySame[lyMonths[i]] + '</td>' +
          '<td class="num ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') + '">' + U.signed(d) + '</td>' +
          '<td class="num">' + lyFinal[lyMonths[i]] + '</td><td class="num muted">+' + (lyFinal[lyMonths[i]] - lySame[lyMonths[i]]) + '泊</td></tr>';
      }).join('') + '</tbody></table></div></section>';

    // 2. 推移グラフ（16週）
    var points = [];
    for (var w = 15; w >= 0; w--) {
      var at = U.addDays(asOf, -7 * w);
      points.push({ at: at, v: C.otbByMonth(bk, at, months) });
    }
    html += '<section class="card"><h2>予約泊数の推移（過去16週）</h2>' +
      '<p class="muted small">横軸は毎週の時点、線1本が1つの月の予約泊数です。縦の点線と番号は「施策記録」の実施日です。</p>' +
      chart(points, months, actions, actionNo) + '</section>';

    // 3. 週ごと
    html += '<section class="card"><h2>週ごとの予約泊数</h2><div class="table-wrap"><table class="grid compact"><thead><tr><th>時点</th>' +
      months.map(function (m) { return '<th class="num">' + U.monthLabel(m) + '</th>'; }).join('') + '</tr></thead><tbody>';
    points.slice().reverse().slice(0, 12).forEach(function (p, idx, arr) {
      var prevP = arr[idx + 1];
      html += '<tr><th>' + p.at.slice(5).replace('-', '/') + '</th>' + months.map(function (m) {
        var d = prevP ? p.v[m] - prevP.v[m] : 0;
        return '<td class="num">' + p.v[m] + (prevP && d ? ' <small class="' + (d > 0 ? 'up' : 'down') + '">' + U.signed(d) + '</small>' : '') + '</td>';
      }).join('') + '</tr>';
    });
    html += '</tbody></table></div></section>';

    // 4. 直近4週間の予約・キャンセル
    var from = U.addDays(asOf, -28), ev = [];
    bk.forEach(function (b) {
      if (b.bookedAt && b.bookedAt > from && b.bookedAt <= asOf) ev.push({ d: b.bookedAt, kind: '予約', b: b });
      if (b.canceled && b.canceledAt && b.canceledAt > from && b.canceledAt <= asOf) ev.push({ d: b.canceledAt, kind: 'キャンセル', b: b });
    });
    ev.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
    html += '<section class="card"><h2>直近4週間の予約・キャンセル</h2>' + (ev.length
      ? '<div class="table-wrap"><table class="grid compact"><thead><tr><th>日付</th><th>種類</th><th>宿泊日</th><th class="num">泊数</th><th>チャネル</th><th class="num">素泊/泊</th><th class="num">リードタイム</th></tr></thead><tbody>' +
        ev.slice(0, 30).map(function (e) {
          var b = e.b;
          var later = e.kind === '予約' && b.canceled && b.canceledAt && b.canceledAt <= asOf;
          return '<tr><td>' + e.d.slice(5).replace('-', '/') + '</td><td class="' + (e.kind === 'キャンセル' ? 'down' : '') + '">' + e.kind + (later ? ' <small class="muted">（後にキャンセル）</small>' : '') + '</td>' +
            '<td>' + b.checkin.slice(5).replace('-', '/') + '</td><td class="num">' + b.nights + '</td>' +
            '<td><span class="dot" style="background:' + C.channelColor(b.channel) + '"></span>' + U.esc(b.channel) + '</td>' +
            '<td class="num">' + U.yen(C.roomOf(b, prop) / b.nights) + '</td>' +
            '<td class="num">' + (b.bookedAt ? U.diffDays(b.bookedAt, b.checkin) + '日' : '—') + '</td></tr>';
        }).join('') + '</tbody></table></div>' + (ev.length > 30 ? '<p class="muted small">新しい順に30件まで表示</p>' : '')
      : '<p class="muted">この4週間の動きはありません。</p>') + '</section>';

    // 5. 日別の在庫表
    if (!dailyMonth) dailyMonth = start;
    html += '<section class="card"><div class="toolbar"><h2 style="margin:0">日別の予約状況</h2><div>' +
      '<select id="dailyMonth">' + monthOptions(prop, asOf) + '</select> ' +
      '<span class="seg"><button type="button" data-cmp="dow" class="' + (compareMode === 'dow' ? 'on' : '') + '">前年同曜日と比べる</button>' +
      '<button type="button" data-cmp="date" class="' + (compareMode === 'date' ? 'on' : '') + '">前年同日と比べる</button></span></div></div>' +
      daily(prop, bk, asOf, dailyMonth, actions, actionNo) + '</section>';

    el.innerHTML = html;
    el.querySelector('#dailyMonth').onchange = function (e) { dailyMonth = e.target.value; render(el, ctx); };
    el.querySelectorAll('[data-cmp]').forEach(function (b) {
      b.onclick = function () { compareMode = b.getAttribute('data-cmp'); render(el, ctx); };
    });
  }

  function monthOptions(prop, asOf) {
    var first = prop.openDate ? U.monthKey(prop.openDate) : U.addMonths(U.monthKey(asOf), -12);
    var last = U.addMonths(U.monthKey(asOf), 12), out = '';
    for (var m = first; m <= last; m = U.addMonths(m, 1)) {
      out += '<option value="' + m + '"' + (m === dailyMonth ? ' selected' : '') + '>' + U.monthLabelY(m) + '</option>';
    }
    return out;
  }

  /* 日別：今年の予約日、前年の同じ時点で入っていたか */
  function daily(prop, bk, asOf, mk, actions, actionNo) {
    var lyAsOf = C.lastYear(asOf);
    var byNight = {}; // 日付 → その夜の予約（基準日時点の生きているもの）
    var byNightLY = {};
    bk.forEach(function (b) {
      var liveNow = C.activeAsOf(b, asOf), liveLY = C.activeAsOf(b, lyAsOf);
      if (!liveNow && !liveLY) return;
      for (var i = 0; i < b.nights; i++) {
        var d = U.addDays(b.checkin, i);
        if (liveNow) (byNight[d] = byNight[d] || []).push(b);
        if (liveLY) (byNightLY[d] = byNightLY[d] || []).push(b);
      }
    });
    var rates = (S.data.rates[prop.id]) || {};
    var days = U.daysInMonth(mk), rooms = Math.max(1, prop.rooms || 1);
    var cells = { head: '', wd: '', now: '', lead: '', price: '', rate: '', ly: '', lyDate: '', act: '' };
    for (var d = 1; d <= days; d++) {
      var ds = mk + '-' + (d < 10 ? '0' : '') + d;
      var wd = U.weekday(ds);
      var cls = wd === 0 || U.holidayName(ds) ? ' sun' : wd === 6 ? ' sat' : '';
      var list = byNight[ds] || [];
      var lyDs = compareMode === 'dow' ? U.addDays(ds, -364) : C.lastYear(ds);
      var lyBefore = (byNightLY[lyDs] || []).length; // 1年前の同じ時点で入っていた予約
      var lyFinal = (byNight[lyDs] || []).length;    // 前年の最終
      cells.head += '<th class="' + cls + '">' + d + '</th>';
      cells.wd += '<td class="c' + cls + '">' + U.WEEK[wd] + '</td>';
      cells.now += '<td class="c' + (list.length ? ' hit' : '') + (ds > asOf && list.length ? ' fut' : '') + '">' +
        (list.length ? list.map(function (b) { return b.bookedAt ? b.bookedAt.slice(5).replace('-', '/') : '済'; }).join('<br>') : (prop.openDate && ds < prop.openDate ? '<span class="muted">—</span>' : '')) +
        (rooms > 1 ? '<div class="muted small">' + list.length + '/' + rooms + '</div>' : '') + '</td>';
      cells.lead += '<td class="c small">' + list.map(function (b) { return b.bookedAt ? U.diffDays(b.bookedAt, b.checkin) : ''; }).join('<br>') + '</td>';
      cells.price += '<td class="c small">' + list.map(function (b) { return Math.round(C.roomOf(b, prop) / b.nights / 1000) + 'k'; }).join('<br>') + '</td>';
      var r = rates[ds];
      cells.rate += '<td class="c small">' + (r && r.rate ? Math.round(r.rate / 100) / 10 + 'k' + (r.minStay > 1 ? '<br>' + r.minStay + '泊〜' : '') : r && r.closed ? '<span class="muted">停止</span>' : '') + '</td>';
      cells.ly += '<td class="c' + (lyFinal ? (lyBefore ? ' hit' : ' later') : '') + '">' +
        (lyFinal ? (lyBefore ? '済' : '後') : '') + (rooms > 1 ? '<div class="muted small">' + lyBefore + '→' + lyFinal + '</div>' : '') + '</td>';
      cells.lyDate += '<td class="c small muted">' + lyDs.slice(5).replace('-', '/') + '</td>';
      var acts = actions.filter(function (a) { return (!a.from || ds >= a.from) && (!a.to || ds <= a.to) && (a.from || a.to); });
      cells.act += '<td class="c small">' + acts.map(function (a) { return '<span class="act-no" title="' + U.esc(a.title) + '">' + actionNo[a.id] + '</span>'; }).join('') + '</td>';
    }
    return '<p class="muted small">今年の行は予約が入った日（月/日）。前年の行は「済」＝1年前の同じ時点ですでに予約済み、「後」＝その時点より後に入った予約。斜体は基準日より先の宿泊日です。</p>' +
      '<div class="table-wrap"><table class="grid daily"><thead><tr><th></th>' + cells.head + '</tr></thead><tbody>' +
      '<tr><th></th>' + cells.wd + '</tr>' +
      '<tr><th>今年（予約日）</th>' + cells.now + '</tr>' +
      '<tr><th>リードタイム（日）</th>' + cells.lead + '</tr>' +
      '<tr><th>素泊単価</th>' + cells.price + '</tr>' +
      '<tr><th>設定料金</th>' + cells.rate + '</tr>' +
      '<tr><th>前年' + (compareMode === 'dow' ? '同曜日' : '同日') + '</th>' + cells.ly + '</tr>' +
      '<tr><th>前年の日付</th>' + cells.lyDate + '</tr>' +
      '<tr><th>施策の対象日</th>' + cells.act + '</tr>' +
      '</tbody></table></div>';
  }

  /* 折れ線グラフ（SVG） */
  function chart(points, months, actions, actionNo) {
    var W = 860, H = 280, L = 44, R = 110, T = 16, B = 30;
    var max = 1;
    points.forEach(function (p) { months.forEach(function (m) { max = Math.max(max, p.v[m]); }); });
    max = Math.ceil(max / 5) * 5;
    var x = function (i) { return L + (W - L - R) * i / (points.length - 1); };
    var y = function (v) { return T + (H - T - B) * (1 - v / max); };
    var colors = ['#1f7a6d', '#3b6fd6', '#e3a31b', '#c23d7d', '#7a8b99', '#8a63c9'];
    var s = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="予約泊数の推移">';
    for (var g = 0; g <= 5; g++) {
      var v = max * g / 5;
      s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="gridline"/>' +
        '<text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end" class="axis">' + Math.round(v) + '</text>';
    }
    points.forEach(function (p, i) {
      if (i % 2 === 0 || i === points.length - 1) s += '<text x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="middle" class="axis">' + p.at.slice(5).replace('-', '/') + '</text>';
    });
    // 施策
    var first = points[0].at, last = points[points.length - 1].at;
    actions.forEach(function (a) {
      if (a.date < first || a.date > last) return;
      var pos = U.diffDays(first, a.date) / U.diffDays(first, last) * (points.length - 1);
      s += '<line x1="' + x(pos) + '" x2="' + x(pos) + '" y1="' + T + '" y2="' + (H - B) + '" class="actline"/>' +
        '<circle cx="' + x(pos) + '" cy="' + (T + 2) + '" r="8" class="actdot"><title>' + U.esc(a.date + ' ' + a.title) + '</title></circle>' +
        '<text x="' + x(pos) + '" y="' + (T + 6) + '" text-anchor="middle" class="actnum">' + actionNo[a.id] + '</text>';
    });
    var labels = [];
    months.forEach(function (m, k) {
      var c = colors[k % colors.length];
      var d = points.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v[m]).toFixed(1); }).join(' ');
      s += '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="2.5"/>';
      var lastV = points[points.length - 1].v[m];
      s += '<circle cx="' + x(points.length - 1) + '" cy="' + y(lastV) + '" r="3.5" fill="' + c + '"/>';
      labels.push({ y: y(lastV) + 4, c: c, t: U.monthLabel(m) + ' ' + lastV + '泊' });
    });
    // ラベルが重ならないように少しずらす
    labels.sort(function (a, b) { return a.y - b.y; });
    for (var li = 1; li < labels.length; li++) labels[li].y = Math.max(labels[li].y, labels[li - 1].y + 14);
    labels.forEach(function (lb) {
      s += '<text x="' + (W - R + 8) + '" y="' + lb.y + '" class="legend-label" fill="' + lb.c + '">' + lb.t + '</text>';
    });
    return s + '</svg>';
  }

  MD.views.pickup = { title: 'ピックアップ', render: render };
})(window);
