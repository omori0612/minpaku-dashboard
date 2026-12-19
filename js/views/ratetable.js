/* レート表：料金ランク × 割引率 の早見表 */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, C = MD.C;
  MD.views = MD.views || {};
  var chName = null, show = 'gross';
  var SHOW = [['room', '宿泊料'], ['gross', '宿泊料（清掃費込）'], ['take', '手取り（手数料を引いた額）'], ['net', 'オーナー手残り']];
  var DISC = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3];

  function render(el, ctx) {
    var prop = ctx.prop;
    var ranks = C.rateRanks(prop);
    if (!ranks.length) {
      el.innerHTML = '<div class="card empty"><p>料金の<b>下限</b>と<b>上限</b>がまだ設定されていません。</p><p><a class="btn primary" href="#master">施設の設定で入れる</a></p></div>';
      return;
    }
    var chs = (prop.channels || []).filter(function (c) { return c.inTable !== false; });
    if (!chs.length) chs = [{ name: '直販', kind: '直販', feeRate: 0, markup: 1 }];
    var ch = chs.filter(function (c) { return c.name === chName; })[0] || chs.filter(function (c) { return c.kind === '直販'; })[0] || chs[0];
    chName = ch.name;

    var html = '<section class="card"><div class="toolbar"><div>' +
      'チャネル <select id="rtCh">' + chs.map(function (c) { return '<option' + (c.name === ch.name ? ' selected' : '') + '>' + U.esc(c.name) + '</option>'; }).join('') + '</select> ' +
      '表示 <select id="rtShow">' + SHOW.map(function (s) { return '<option value="' + s[0] + '"' + (s[0] === show ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select></div>' +
      '<div class="muted small">手数料 ' + (ch.feeRate || 0) + '% ・ 掲載倍率 ' + (ch.markup || 1) + ' ・ 清掃費 ' + U.yen(prop.cleaningFee) + ' ・ 清掃実費 ' + U.yen(prop.cleaningCost) +
      ' ・ 管理手数料 ' + (prop.mgmtRate || 0) + '%（' + (prop.mgmtBase === 'sales' ? '販売額' : '宿泊料') + '基準）</div></div>' +
      '<p class="muted small">計算：宿泊料 ＝ ランク × 掲載倍率 ×（1 − 割引）／ 込み ＝ 宿泊料 ＋ 清掃費（「割引に清掃費を含む」なら清掃費も割引）／ 手取り ＝ 込み − チャネル手数料 ／ 手残り ＝ 手取り − 管理手数料 − 清掃実費（1泊1件として計算）</p>' +
      '<div class="table-wrap"><table class="grid compact ratetable"><thead><tr><th>ランク（素泊）</th>' +
      DISC.map(function (d) { return '<th class="num">' + (d ? Math.round(d * 100) + '%OFF' : '定価') + '</th>'; }).join('') + '</tr></thead><tbody>' +
      ranks.map(function (r) {
        return '<tr class="' + (r === prop.standard ? 'std' : '') + '"><th><span class="swatch" style="background:' + C.rateColor(prop, r) + '"></span>' + U.yen(r) + (r === prop.standard ? ' <small>標準</small>' : '') + '</th>' +
          DISC.map(function (d) {
            var v = C.priceFor(prop, ch, r, d)[show];
            return '<td class="num' + (v < 0 ? ' bad' : '') + '">' + U.yen(v) + '</td>';
          }).join('') + '</tr>';
      }).join('') + '</tbody></table></div><p class="muted small">全' + ranks.length + '段</p></section>';
    el.innerHTML = html;
    el.querySelector('#rtCh').onchange = function (e) { chName = e.target.value; render(el, ctx); };
    el.querySelector('#rtShow').onchange = function (e) { show = e.target.value; render(el, ctx); };
  }

  MD.views.ratetable = { title: 'レート表', render: render };
})(window);
