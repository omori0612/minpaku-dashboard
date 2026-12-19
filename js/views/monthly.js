/* 月次実績：12ヶ月×指標、前年同時点との比較、チャネル別 */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, C = MD.C;
  MD.views = MD.views || {};

  var METRICS = [
    { key: 'gross', label: '販売額', fmt: U.yen, cmp: 'ratio' },
    { key: 'nights', label: '泊数', fmt: U.int, cmp: 'ratio' },
    { key: 'occ', label: '稼働率', fmt: function (v) { return U.pct(v); }, cmp: 'pt' },
    { key: 'adr', label: 'ADR（清掃費込）', fmt: U.yen, cmp: 'ratio' },
    { key: 'roomRate', label: '素泊単価', fmt: U.yen, cmp: 'ratio' },
    { key: 'revpar', label: 'RevPAR', fmt: U.yen, cmp: 'ratio' }
  ];

  function cmpCell(m, a, b) {
    var va = a[m.key], vb = b[m.key];
    if (va == null || vb == null || !isFinite(va) || !isFinite(vb)) return '<td class="num muted">—</td>';
    if (m.cmp === 'pt') {
      var d = (va - vb) * 100;
      return '<td class="num ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') + '">' + (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1) + 'pt</td>';
    }
    if (!vb) return '<td class="num muted">—</td>';
    var r = va / vb;
    return '<td class="num ' + (r > 1 ? 'up' : r < 1 ? 'down' : '') + '">' + (r * 100).toFixed(0) + '%</td>';
  }

  function render(el, ctx) {
    var prop = ctx.prop, bk = ctx.bookings, asOf = ctx.asOf;
    var nNow = C.nightMap(prop, bk, asOf);
    var nLY = C.nightMap(prop, bk, C.lastYear(asOf));
    var fy = U.fyStart(asOf, prop.fyStartMonth || 4);
    var months = U.fyMonths(fy);
    var cur = months.map(function (m) { return C.monthStats(prop, nNow, m); });
    var prev = months.map(function (m) { return C.monthStats(prop, nLY, U.addMonths(m, -12)); });
    var curTotal = C.sum(cur), prevTotal = C.sum(prev);
    // 前年比の年度計は「両方に実績がある月」だけで比べる
    var both = cur.map(function (s, i) { return s.nights > 0 && prev[i].nights > 0 ? i : -1; }).filter(function (i) { return i >= 0; });
    var curBoth = C.sum(both.map(function (i) { return cur[i]; }));
    var prevBoth = C.sum(both.map(function (i) { return prev[i]; }));
    var thisMonth = U.monthKey(asOf);

    var html = '<section class="card"><h2>' + U.fyLabel(fy) + ' 月次実績</h2>' +
      '<p class="muted small">宿泊日ベース（連泊は1泊ずつに分けて計上）。前年は「1年前の同じ日の時点」で入っていた予約です。' +
      '年度計の前年比は、両年度とも実績のある月だけで比べています。斜線は基準日より先の月（予約済み分のみ）。</p>' +
      '<div class="table-wrap"><table class="grid monthly"><thead><tr><th colspan="2"></th>' +
      months.map(function (m) { return '<th class="' + (m > thisMonth ? 'future' : '') + '">' + U.monthLabel(m) + '</th>'; }).join('') +
      '<th class="total">年度計</th></tr></thead><tbody>';

    METRICS.forEach(function (m) {
      html += '<tr class="grp-start"><th rowspan="3" class="metric">' + m.label + '</th><td class="rowlbl">今年度</td>' +
        cur.map(function (s, i) {
          return '<td class="num ' + (months[i] > thisMonth ? 'future' : '') + '">' + (s.preOpen ? '<span class="muted">開業前</span>' : m.fmt(s[m.key])) + '</td>';
        }).join('') + '<td class="num total">' + m.fmt(curTotal[m.key]) + '</td></tr>';
      html += '<tr><td class="rowlbl">前年同時点</td>' +
        prev.map(function (s, i) { return '<td class="num muted-num ' + (months[i] > thisMonth ? 'future' : '') + '">' + (s.preOpen ? '' : m.fmt(s[m.key])) + '</td>'; }).join('') +
        '<td class="num total muted-num">' + m.fmt(prevTotal[m.key]) + '</td></tr>';
      html += '<tr class="grp-end"><td class="rowlbl">' + (m.cmp === 'pt' ? '差' : '前年比') + '</td>' +
        cur.map(function (s, i) { return cmpCell(m, s, prev[i]); }).join('') + cmpCell(m, curBoth, prevBoth) + '</tr>';
    });
    html += '</tbody></table></div></section>';

    // チャネル別
    var ch = C.byChannel(nNow, months[0] + '-01', months[11] + '-31');
    var totalGross = ch.reduce(function (a, c) { return a + c.gross; }, 0);
    html += '<section class="card"><h2>チャネル別（' + U.fyLabel(fy) + '）</h2>';
    if (!ch.length) html += '<p class="muted">この年度の予約はまだありません。</p>';
    else {
      html += '<div class="table-wrap"><table class="grid"><thead><tr><th>チャネル</th><th>件数</th><th>泊数</th><th>販売額</th><th>構成比</th><th>ADR</th><th>素泊単価</th></tr></thead><tbody>' +
        ch.map(function (c) {
          var share = totalGross ? c.gross / totalGross : 0;
          return '<tr><th><span class="dot" style="background:' + C.channelColor(c.channel) + '"></span>' + U.esc(c.channel) + '</th>' +
            '<td class="num">' + c.count + '</td><td class="num">' + c.nights + '</td><td class="num">' + U.yen(c.gross) + '</td>' +
            '<td class="num"><div class="bar thin"><span style="width:' + (share * 100).toFixed(1) + '%;background:' + C.channelColor(c.channel) + '"></span></div>' + U.pct(share, 0) + '</td>' +
            '<td class="num">' + U.yen(c.adr) + '</td><td class="num">' + U.yen(c.roomRate) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</section>';
    el.innerHTML = html;
  }

  MD.views.monthly = { title: '月次実績', render: render };
})(window);
