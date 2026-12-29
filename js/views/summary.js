/* サマリー：年度の要点と、この先6ヶ月の稼働 */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, C = MD.C, S = MD.S;
  MD.views = MD.views || {};

  function delta(now, before, fmt, unit) {
    if (before == null || now == null || !isFinite(before) || !isFinite(now)) return '';
    var d = now - before;
    var cls = d > 0 ? 'up' : d < 0 ? 'down' : 'flat';
    return '<span class="chip ' + cls + '">' + U.signed(d, fmt) + (unit || '') + '</span>';
  }
  function ratioChip(now, before) {
    if (!before || now == null) return '';
    var r = Math.round((now / before - 1) * 100);
    var cls = r > 0 ? 'up' : r < 0 ? 'down' : 'flat';
    return '<span class="chip ' + cls + '">' + (r > 0 ? '+' : r < 0 ? '−' : '±') + Math.abs(r) + '%</span>';
  }

  function render(el, ctx) {
    var prop = ctx.prop, bk = ctx.bookings, asOf = ctx.asOf;
    if (!bk.length) {
      el.innerHTML = '<div class="card empty"><p>この施設の予約データがまだありません。</p><p><a class="btn primary" href="#import">データ取込へ</a></p></div>';
      return;
    }
    var nNow = C.nightMap(prop, bk, asOf);
    var nW1 = C.nightMap(prop, bk, U.addDays(asOf, -7));
    var nW4 = C.nightMap(prop, bk, U.addDays(asOf, -28));
    var lyAsOf = C.lastYear(asOf);
    var nLY = C.nightMap(prop, bk, lyAsOf);

    var fy = U.fyStart(asOf, prop.fyStartMonth || 4);
    var fyMonths = U.fyMonths(fy);
    var cur = C.sum(fyMonths.map(function (m) { return C.monthStats(prop, nNow, m); }));
    var prevFyMonths = U.fyMonths(U.addMonths(fy, -12));
    var prevSame = C.sum(prevFyMonths.map(function (m) { return C.monthStats(prop, nLY, m); }));
    var prevFinal = C.sum(prevFyMonths.map(function (m) { return C.monthStats(prop, nNow, m); }));

    // 6ヶ月
    var start = U.monthKey(asOf);
    var next = [];
    for (var i = 0; i < 6; i++) {
      var mk = U.addMonths(start, i);
      next.push({
        month: mk,
        now: C.monthStats(prop, nNow, mk),
        w1: C.monthStats(prop, nW1, mk),
        w4: C.monthStats(prop, nW4, mk),
        ly: C.monthStats(prop, nNow, U.addMonths(mk, -12))
      });
    }

    var cap = capUsage(prop, nNow, asOf);
    var last = S.data.imports[S.data.imports.length - 1];
    var alerts = C.alerts({ nextMonths: next, cap: cap, lastImport: last && last.at, sync: S.isAuto(prop) ? S.syncState() : null });
    if (prop.category === '未確認') {
      alerts.unshift({ level: 'info', text: '営業区分がまだ「未確認」です。「施設の設定」で民泊・簡易宿所などを選んでください（民泊なら年間180日の上限を管理します）。' });
    }

    var html = '';

    // 気になる動き
    html += '<section class="card"><h2>気になる動き</h2>';
    if (!alerts.length) html += '<p class="muted">いま特に気になる動きはありません。</p>';
    else html += '<ul class="alerts">' + alerts.map(function (a) {
      return '<li class="alert ' + a.level + '">' + U.esc(a.text) + '</li>';
    }).join('') + '</ul>';
    html += '</section>';

    // KPI
    html += '<section class="kpis">';
    if (cap.limit < 365) {
      html += kpi('年間営業日数（' + cap.label + '）', cap.used + '<small> / ' + cap.limit + '日</small>',
        '<div class="meter"><span style="width:' + Math.min(100, cap.used / cap.limit * 100).toFixed(1) + '%"></span></div>' +
        '<div class="muted small">予約済みの日を含む・残り ' + Math.max(0, cap.limit - cap.used) + '日</div>');
    }
    html += kpi('販売額（予約済み）', U.man(cur.gross),
      '<div>' + U.int(cur.nights) + '泊 ・ 稼働率 ' + U.pct(cur.occ) + '</div>' +
      '<div class="muted small">前年同時点 ' + U.man(prevSame.gross) + ' ' + ratioChip(cur.gross, prevSame.gross) + '</div>');
    // 清掃費は1予約ごとなので、1泊あたりに割ると小さくなる
    var fyEnd = U.addMonths(fy, 12) + '-01', cleanSum = 0, cleanN = 0;
    bk.forEach(function (b) {
      if (b.checkin < fy + '-01' || b.checkin >= fyEnd || !C.activeAsOf(b, asOf)) return;
      cleanSum += C.cleaningOf(b, prop); cleanN++;
    });
    var cleanPerNight = cur.adr != null && cur.roomRate != null ? cur.adr - cur.roomRate : null;
    html += kpi('ADR（清掃費込み）', U.yen(cur.adr),
      '<div>素泊単価 ' + U.yen(cur.roomRate) + '</div>' +
      (cleanN ? '<div class="muted small">清掃費 1泊あたり ' + U.yen(cleanPerNight) + '（1予約平均 ' + U.yen(cleanSum / cleanN) + '・平均 ' + (cur.nights / cleanN).toFixed(1) + '泊）</div>' : '') +
      '<div class="muted small">前年同時点 ' + U.yen(prevSame.adr) + ' ' + ratioChip(cur.adr, prevSame.adr) + '</div>');
    html += kpi('RevPAR', U.yen(cur.revpar),
      '<div class="muted small">年度全体の販売可能日あたり</div>' +
      '<div class="muted small">前年度（最終） ' + U.yen(prevFinal.revpar) + '</div>');
    html += kpi('オーナー手残り（推計）', U.man(cur.net),
      '<div>1泊あたり ' + U.yen(cur.netPerNight) + '</div>' +
      '<div class="muted small">OTA手数料・管理手数料・清掃実費・宿泊税を差し引き</div>');
    html += '</section>';

    // 6ヶ月
    html += '<section class="card"><h2>この先6ヶ月の稼働</h2>' +
      '<p class="muted small">棒＝いまの稼働率、縦線＝前年同月の最終稼働率。前週比・4週比は予約泊数の増減です。</p>' +
      '<div class="table-wrap"><table class="grid"><thead><tr>' +
      '<th>月</th><th class="w-bar">稼働率</th><th>泊数/販売可能</th><th>前週比</th><th>4週比</th><th>ADR</th><th>RevPAR</th><th>前年同月</th>' +
      '</tr></thead><tbody>';
    next.forEach(function (m) {
      var s = m.now;
      var lyOcc = m.ly.available ? m.ly.occ : null;
      html += '<tr><th>' + U.monthLabelY(m.month) + '</th>';
      if (s.preOpen) {
        html += '<td colspan="7" class="muted">開業前</td></tr>';
        return;
      }
      html += '<td class="w-bar"><div class="bar"><span style="width:' + ((s.occ || 0) * 100).toFixed(1) + '%"></span>' +
        (lyOcc != null ? '<i style="left:' + (lyOcc * 100).toFixed(1) + '%" title="前年同月 ' + U.pct(lyOcc) + '"></i>' : '') +
        '</div><span class="bar-label">' + U.pct(s.occ) + '</span></td>' +
        '<td class="num">' + s.nights + ' / ' + s.available + '</td>' +
        '<td class="num">' + delta(s.nights, m.w1.nights, U.int, '泊') + '</td>' +
        '<td class="num">' + delta(s.nights, m.w4.nights, U.int, '泊') + '</td>' +
        '<td class="num">' + U.yen(s.adr) + '</td>' +
        '<td class="num">' + U.yen(s.revpar) + '</td>' +
        '<td class="num">' + (m.ly.available ? U.pct(m.ly.occ) + '<div class="muted small">' + U.yen(m.ly.revpar) + '</div>' : '<span class="muted">開業前</span>') + '</td></tr>';
    });
    html += '</tbody></table></div></section>';

    // 最近の施策
    var acts = S.data.actions.filter(function (a) { return a.propId === prop.id && a.date <= asOf; })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 3);
    html += '<section class="card"><h2>最近の施策</h2>' + (acts.length
      ? '<table class="grid compact"><thead><tr><th>実施日</th><th>施策</th><th class="num">前14日</th><th class="num">後14日</th></tr></thead><tbody>' +
        acts.map(function (a) {
          var e = C.actionEffect(prop, bk, a, asOf), d = e.after.nights - e.before.nights;
          return '<tr><td>' + U.esc(a.date) + '</td><td>' + U.esc(a.title) + ' <span class="muted small">' + U.esc(a.type) + '</span></td>' +
            '<td class="num">' + e.before.nights + '泊</td><td class="num">' + e.after.nights + '泊 <span class="chip ' + (d > 0 ? 'up' : d < 0 ? 'down' : 'flat') + '">' + U.signed(d) + '</span>' +
            (e.elapsed < 14 ? ' <span class="muted small">' + e.elapsed + '日経過</span>' : '') + '</td></tr>';
        }).join('') + '</tbody></table><p class="small"><a href="#actions">施策記録をすべて見る</a></p>'
      : '<p class="muted">まだ施策の記録がありません。料金を変えた・写真を替えたなどを<a href="#actions">施策記録</a>に残すと、効果が見えるようになります。</p>') + '</section>';

    el.innerHTML = html;
  }

  /* 年間営業日数：民泊は法律上 4月1日〜翌3月31日 で数える（年度の開始月とは別） */
  function capUsage(prop, nmap, asOf) {
    var limit = prop.annualCap || 365;
    var startMonth = S.categoryInfo(prop.category).minpaku ? 4 : (prop.fyStartMonth || 4);
    var from = U.fyStart(asOf, startMonth) + '-01';
    var to = U.addDays(U.addMonths(from.slice(0, 7), 12) + '-01', -1);
    var used = Object.keys(nmap).filter(function (d) { return d >= from && d <= to; }).length;
    return { limit: limit, used: used, label: (+from.slice(5, 7)) + '月〜' + (+to.slice(5, 7)) + '月' };
  }

  function kpi(title, value, sub) {
    return '<div class="kpi card"><div class="kpi-title">' + title + '</div><div class="kpi-value">' + value + '</div><div class="kpi-sub">' + sub + '</div></div>';
  }

  MD.views.summary = { title: 'サマリー', render: render };
})(window);
