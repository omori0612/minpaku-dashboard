/* 稼働カレンダー：年度の12ヶ月を並べ、予約の入った日をチャネル色で塗る */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, C = MD.C;
  MD.views = MD.views || {};
  var mode = 'compare';

  function monthBlock(prop, nmap, mk, asOf) {
    var s = C.monthStats(prop, nmap, mk);
    var days = U.daysInMonth(mk);
    var first = U.weekday(mk + '-01');
    var h = '<div class="mcal"><div class="mcal-head"><b>' + U.monthLabelY(mk) + '</b>' +
      (s.preOpen ? '<span class="muted small">開業前</span>' : '<span class="small">' + s.nights + '/' + s.available + '泊 ・ ' + U.pct(s.occ, 0) + '</span>') +
      '</div><div class="mcal-grid">' +
      U.WEEK.map(function (w, i) { return '<span class="wd' + (i === 0 ? ' sun' : i === 6 ? ' sat' : '') + '">' + w + '</span>'; }).join('');
    for (var i = 0; i < first; i++) h += '<span></span>';
    for (var d = 1; d <= days; d++) {
      var ds = mk + '-' + (d < 10 ? '0' : '') + d;
      var list = nmap[ds];
      var wd = U.weekday(ds);
      var hol = U.holidayName(ds);
      var cls = 'day' + (wd === 0 || hol ? ' sun' : wd === 6 ? ' sat' : '');
      var style = '', title = ds + '（' + U.WEEK[wd] + '）' + (hol ? ' ' + hol : '');
      if (prop.openDate && ds < prop.openDate) cls += ' preopen';
      var closed = !(prop.openDate && ds < prop.openDate) && C.isClosed(prop, nmap, ds);
      if (closed) { cls += ' closed'; title += '\n' + (list ? '残りは' : '') + '販売停止'; }
      if (list && list.length) {
        cls += ' booked' + (ds > asOf ? ' future' : '');
        style = ' style="background:' + C.channelColor(list[0].b.channel) + '"';
        title += '\n' + list.map(function (x) { return x.b.channel + ' ' + U.yen(x.gross) + '/泊'; }).join('\n');
      }
      h += '<span class="' + cls + '"' + style + ' title="' + U.esc(title) + '">' + d + (list && list.length > 1 ? '<sup>' + list.length + '</sup>' : '') + '</span>';
    }
    return h + '</div></div>';
  }

  function render(el, ctx) {
    var prop = ctx.prop, bk = ctx.bookings, asOf = ctx.asOf;
    var nmap = C.nightMap(prop, bk, asOf);
    var fy = U.fyStart(asOf, prop.fyStartMonth || 4);
    var nextFy = U.addMonths(fy, 12);
    var hasNext = bk.some(function (b) { return C.activeAsOf(b, asOf) && b.checkin >= nextFy + '-01'; });
    if (mode === 'next' && !hasNext) mode = 'compare';

    var channels = {};
    Object.keys(nmap).forEach(function (d) { nmap[d].forEach(function (x) { channels[x.b.channel] = true; }); });

    var html = '<section class="card"><div class="toolbar">' +
      '<div class="seg">' +
      btn('compare', '前年と並べる') + btn('this', '今年度だけ') + (hasNext ? btn('next', '来年度') : '') +
      '</div><div class="legend">' +
      Object.keys(channels).map(function (c) { return '<span><i class="dot" style="background:' + C.channelColor(c) + '"></i>' + U.esc(c) + '</span>'; }).join('') +
      '<span><i class="dot future-dot"></i>基準日より先（予約済み）</span><span><i class="dot closed-dot"></i>販売停止</span></div></div>';

    var months = U.fyMonths(mode === 'next' ? nextFy : fy);
    if (mode === 'compare') {
      html += '<div class="cal-compare"><div class="cal-col-head">' + U.fyLabel(fy) + '</div><div class="cal-col-head">' + U.fyLabel(U.addMonths(fy, -12)) + '（前年）</div>';
      months.forEach(function (mk) {
        html += monthBlock(prop, nmap, mk, asOf) + monthBlock(prop, nmap, U.addMonths(mk, -12), asOf);
      });
      html += '</div>';
    } else {
      html += '<div class="cal-wrap">' + months.map(function (mk) { return monthBlock(prop, nmap, mk, asOf); }).join('') + '</div>';
    }
    html += '<p class="muted small">日付にマウスを乗せると、チャネルと1泊あたりの金額が出ます。「販売停止」（Beds24の「Black」など）の日は、泊数の右の「販売できる日数」と稼働率の計算から除いています。</p></section>';
    el.innerHTML = html;
    el.querySelectorAll('[data-mode]').forEach(function (b) {
      b.onclick = function () { mode = b.getAttribute('data-mode'); render(el, ctx); };
    });

    function btn(m, label) {
      return '<button type="button" data-mode="' + m + '" class="' + (mode === m ? 'on' : '') + '">' + label + '</button>';
    }
  }

  MD.views.calendar = { title: '稼働カレンダー', render: render };
})(window);
