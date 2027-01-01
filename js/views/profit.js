/* 収支（推計）：チェックイン月ベースの費用と手残り、損益分岐 */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, C = MD.C;
  MD.views = MD.views || {};

  function monthAgg(prop, bk, asOf, mk) {
    var t = { count: 0, nights: 0, gross: 0, ota: 0, mgmt: 0, clean: 0, tax: 0, net: 0 };
    bk.forEach(function (b) {
      if (U.monthKey(b.checkin) !== mk || !C.activeAsOf(b, asOf)) return;
      var c = C.costsOf(b, prop);
      t.count++; t.nights += b.nights;
      t.gross += c.gross; t.ota += c.ota; t.mgmt += c.mgmt; t.clean += c.clean; t.tax += c.tax; t.net += c.net;
    });
    var days = U.daysInMonth(mk);
    t.open = !prop.openDate || (mk + '-' + days) >= prop.openDate;
    t.fixed = t.open ? (prop.fixedCost || 0) : 0;
    t.profit = t.net - t.fixed;
    t.rate = t.gross ? t.net / t.gross : null;
    t.netPerNight = t.nights ? t.net / t.nights : null;
    return t;
  }

  function render(el, ctx) {
    var prop = ctx.prop, bk = ctx.bookings, asOf = ctx.asOf;
    var fy = U.fyStart(asOf, prop.fyStartMonth || 4);
    var months = U.fyMonths(fy);
    var cur = months.map(function (m) { return monthAgg(prop, bk, asOf, m); });
    var prev = months.map(function (m) { return monthAgg(prop, bk, asOf, U.addMonths(m, -12)); });
    var tot = {};
    ['count', 'nights', 'gross', 'ota', 'mgmt', 'clean', 'tax', 'net', 'fixed', 'profit'].forEach(function (k) {
      tot[k] = cur.reduce(function (a, s) { return a + s[k]; }, 0);
    });
    tot.rate = tot.gross ? tot.net / tot.gross : null;
    tot.netPerNight = tot.nights ? tot.net / tot.nights : null;
    var prevNet = prev.reduce(function (a, s) { return a + s.net; }, 0);
    var hasFixed = (prop.fixedCost || 0) > 0;
    var thisMonth = U.monthKey(asOf);

    var rows = [
      ['件数', 'count', U.int], ['泊数', 'nights', U.int], ['販売額', 'gross', U.yen],
      ['OTA手数料', 'ota', neg], ['管理手数料', 'mgmt', neg], ['清掃実費', 'clean', neg], ['宿泊税', 'tax', neg],
      ['オーナー手残り', 'net', U.yen, 'strong'], ['手残り率', 'rate', function (v) { return U.pct(v, 0); }],
      ['1泊あたり手残り', 'netPerNight', U.yen]
    ];
    if (hasFixed) rows.push(['固定費', 'fixed', neg], ['営業利益', 'profit', U.yen, 'strong']);

    var html = '';
    // 損益分岐
    if (hasFixed) {
      var npn = tot.netPerNight;
      var beMonth = npn > 0 ? Math.ceil(prop.fixedCost / npn) : null;
      var beYear = beMonth != null ? beMonth * 12 : null;
      var cap = prop.annualCap || 365;
      html += '<section class="kpis">' +
        kpi('固定費（月額）', U.yen(prop.fixedCost), '家賃・光熱費・通信・保険など') +
        kpi('損益分岐の泊数', beMonth != null ? beMonth + '<small> 泊/月</small>' : '—',
          beYear != null ? '年間 ' + beYear + '泊（1泊あたり手残り ' + U.yen(npn) + ' で計算）' : '手残りの実績がまだありません') +
        kpi('年間上限に対する割合', beYear != null ? U.pct(beYear / (cap * Math.max(1, prop.rooms || 1)), 0) : '—',
          beYear != null && beYear > cap * Math.max(1, prop.rooms || 1) ? '<span class="bad">上限日数の中では固定費を回収できません</span>' : '上限 ' + cap + '日 × ' + (prop.rooms || 1) + '室') +
        kpi('年度の営業利益（推計）', U.man(tot.profit), '予約済み分の手残り − 年度の固定費') +
        '</section>';
    }

    html += '<section class="card"><h2>' + U.fyLabel(fy) + ' 収支（推計）</h2>' +
      '<p class="muted small"><b>チェックイン月ベース</b>で計上しています（宿泊日ベースの「月次実績」とは計上月がずれることがあります）。' +
      'OTA手数料はBeds24やCSVから入った金額、なければ「施設の設定」のチャネル手数料率で計算。管理手数料・清掃実費・宿泊税も「施設の設定」の値を使います。</p>' +
      '<div class="table-wrap"><table class="grid year-sheet"><thead><tr><th></th>' +
      months.map(function (m) { return '<th class="num ' + (m > thisMonth ? 'future' : '') + '">' + U.monthLabel(m) + '</th>'; }).join('') +
      '<th class="num total">年度計</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr' + (r[3] ? ' class="row-strong"' : '') + '><th>' + r[0] + '</th>' +
        cur.map(function (s, i) {
          return '<td class="num ' + (months[i] > thisMonth ? 'future' : '') + '">' + (s.open ? fmtv(r[2], s[r[1]], r[1]) : '<span class="muted">開業前</span>') + '</td>';
        }).join('') + '<td class="num total">' + fmtv(r[2], tot[r[1]], r[1]) + '</td></tr>';
    });
    html += '<tr class="muted-row"><th>前年度の手残り</th>' + prev.map(function (s) { return '<td class="num">' + (s.open ? U.yen(s.net) : '') + '</td>'; }).join('') +
      '<td class="num total">' + U.yen(prevNet) + '</td></tr>';
    html += '</tbody></table></div></section>';
    el.innerHTML = html;

    function neg(v) { return v ? '−' + U.yen(v).slice(1) : '¥0'; }
    function fmtv(f, v, key) {
      var s = f(v);
      return (key === 'net' || key === 'profit') && v < 0 ? '<span class="bad">' + s + '</span>' : s;
    }
  }

  function kpi(title, value, sub) {
    return '<div class="kpi card"><div class="kpi-title">' + title + '</div><div class="kpi-value">' + value + '</div><div class="kpi-sub muted small">' + sub + '</div></div>';
  }

  MD.views.profit = { title: '収支（推計）', render: render };
})(window);
