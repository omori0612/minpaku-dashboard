/* 料金の変更履歴：Beds24で変わった料金・最低泊数・販売停止を、自動取り込みが記録したもの */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, C = MD.C, S = MD.S;
  MD.views = MD.views || {};
  var PAGE = 30, shown = PAGE;

  function md(d) { return (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)); }
  function days(ranges) { return ranges.reduce(function (n, r) { return n + U.diffDays(r[0], r[1]) + 1; }, 0); }
  function rangeText(ranges) {
    var y = '';
    return ranges.map(function (r) {
      var head = r[0].slice(0, 4) === y ? '' : r[0].slice(0, 4) + '年 ';
      y = r[1].slice(0, 4);
      return head + md(r[0]) + '（' + U.WEEK[U.weekday(r[0])] + '）' + (r[0] === r[1] ? '' : '〜' + (r[0].slice(0, 4) === y ? '' : y + '年 ') + md(r[1]) + '（' + U.WEEK[U.weekday(r[1])] + '）');
    });
  }
  function price(v) { return v > 0 ? U.yen(v) : v < 0 ? '販売停止' : '料金なし'; }
  function change(x) {
    if (x.o > 0 && x.n > 0 && x.o !== x.n) {
      return '<span class="' + (x.n > x.o ? 'up' : 'down') + '">' + (x.n > x.o ? '+' : '−') + U.yen(Math.abs(x.n - x.o)) + '（' + (x.n > x.o ? '+' : '−') + Math.abs((x.n / x.o - 1) * 100).toFixed(0) + '%）</span>';
    }
    return x.o === x.n ? '<span class="muted">料金は同じ</span>' : x.n > 0 ? '販売を開始' : x.n < 0 ? '販売を停止' : '料金を削除';
  }
  function stay(x) {
    var f = function (n) { return n > 1 ? n + '泊' : 'なし'; };
    return x.om && x.nm && x.om !== x.nm ? f(x.om) + ' → <b>' + f(x.nm) + '</b>' : '<span class="muted">' + f(x.nm || x.om) + '</span>';
  }

  function render(el, ctx) {
    var prop = ctx.prop, rows = [];
    S.data.rateLog.forEach(function (r) {
      var at = U.jst(r.at);
      if (r.propId === prop.id && at.slice(0, 10) <= ctx.asOf) r.items.forEach(function (x) { rows.push({ at: at, x: x }); });
    });
    rows.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : a.x.d[0][0] < b.x.d[0][0] ? -1 : 1; });

    var html = '<section class="card"><h2>料金の変更履歴</h2>' +
      '<p class="muted small">Beds24の料金・最低泊数・販売停止が変わると、自動で記録します。1時間ごとに前回と比べるので、日時は「変更に気づいた時刻」です。料金はBeds24に入っている金額です。</p>';
    if (!rows.length) {
      html += '<p>' + (S.isAuto(prop) ? 'まだ記録がありません。これからBeds24で料金を変えると、ここに残ります。記録を始める前の変更は出ません。' : 'この施設は、まだBeds24の自動取り込みとつながっていません。つながると、料金の変更がここに残ります。') + '</p></section>';
      el.innerHTML = html;
      return;
    }
    html += '<p class="muted small">「入った予約」は、変更の前14日と後14日（変更した日を含む）に、その宿泊日へ入った予約の泊数です。後でキャンセルされた予約も含みます。季節や曜日など、料金以外の理由でも変わるので、目安として見てください。</p>' +
      '<div class="table-wrap"><table class="grid compact"><thead><tr><th>気づいた日時</th><th>宿泊日</th><th class="num">日数</th><th class="num">前</th><th class="num">後</th><th>変化</th><th>最低泊数</th><th class="num">入った予約<br>前14日 → 後14日</th></tr></thead><tbody>' +
      rows.slice(0, shown).map(function (r) {
        var x = r.x, e = C.rateEffect(ctx.bookings, x.d, r.at.slice(0, 10), ctx.asOf), t = rangeText(x.d);
        return '<tr><td>' + r.at + '</td><td class="log-days">' + (t.length > 4
          ? '<details><summary>' + t.slice(0, 3).join('、') + ' ほか' + (t.length - 3) + '期間</summary>' + t.slice(3).join('、') + '</details>' : t.join('、')) + '</td>' +
          '<td class="num">' + days(x.d) + '</td><td class="num muted">' + price(x.o) + '</td><td class="num"><b>' + price(x.n) + '</b></td>' +
          '<td>' + change(x) + '</td><td>' + stay(x) + '</td>' +
          '<td class="num">' + e.before + '泊 → <b>' + e.after + '泊</b>' + (e.elapsed < 14 ? '<div class="muted small">まだ' + e.elapsed + '日目</div>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      (rows.length > shown ? '<p><button type="button" class="btn small" id="more">もっと見る（残り ' + (rows.length - shown) + '件）</button></p>' : '') + '</section>';
    el.innerHTML = html;
    var more = el.querySelector('#more');
    if (more) more.onclick = function () { shown += PAGE; render(el, ctx); };
  }

  MD.views.ratelog = { title: '料金の変更履歴', render: render };
})(window);
