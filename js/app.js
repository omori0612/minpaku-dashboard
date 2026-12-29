/* 画面全体の切り替え */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, S = MD.S;

  var NAV = [
    { group: '分析', items: [
      { id: 'summary', label: 'サマリー' },
      { id: 'monthly', label: '月次実績' },
      { id: 'profit', label: '収支（推計）' },
      { id: 'calendar', label: '稼働カレンダー' },
      { id: 'pickup', label: 'ピックアップ' }
    ] },
    { group: '販売', items: [
      { id: 'rates', label: 'レートカレンダー' },
      { id: 'ratelog', label: '料金の変更履歴' },
      { id: 'plan', label: '料金案（来期）' },
      { id: 'ratetable', label: 'レート表' },
      { id: 'compset', label: '競合料金' },
      { id: 'actions', label: '施策記録' }
    ] },
    { group: '設定', items: [
      { id: 'master', label: '施設の設定' },
      { id: 'import', label: 'データ取込', show: function () { return S.canEdit(); } },
      { id: 'members', label: 'メンバー', show: function () { return MD.Cloud.enabled && S.isAdmin(); } },
      { id: 'help', label: '使い方' }
    ] }
  ];

  var state = { view: 'summary', propId: '', asOf: U.today() };

  function toast(msg, isError) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.className = 'toast' + (isError ? ' toast-error' : '');
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.hidden = true; }, isError ? 8000 : 3500);
  }

  function renderNav() {
    var html = NAV.map(function (g) {
      return '<div class="nav-group"><div class="nav-title">' + g.group + '</div>' +
        g.items.filter(function (it) { return !it.show || it.show(); }).map(function (it) {
          if (it.soon) return '<span class="nav-item soon" title="これから作ります">' + it.label + '<em>準備中</em></span>';
          return '<a class="nav-item' + (state.view === it.id ? ' active' : '') + '" href="#' + it.id + '">' + it.label + '</a>';
        }).join('') + '</div>';
    }).join('');
    document.getElementById('nav').innerHTML = html;
  }

  function renderPropSelect() {
    var sel = document.getElementById('propSelect');
    var props = S.data.properties;
    if (!props.some(function (p) { return p.id === state.propId; })) state.propId = props[0] ? props[0].id : '';
    sel.innerHTML = props.length
      ? props.map(function (p) {
        return '<option value="' + U.esc(p.id) + '"' + (p.id === state.propId ? ' selected' : '') + '>' +
          U.esc(p.name) + (p.status === '要確認' ? '（要確認）' : '') + '</option>';
      }).join('')
      : '<option value="">（まだありません）</option>';
    sel.disabled = !props.length;
  }

  function renderFoot() {
    var n = S.data.bookings.length;
    var last = S.data.imports[S.data.imports.length - 1], s = S.syncState();
    document.getElementById('dataInfo').innerHTML =
      '予約 ' + U.int(n) + '件' + (s ? '<br>Beds24 最終更新<br>' + U.jst(s.at) + (s.late ? '<br><a class="bad" href="#import">自動取り込みが止まっているようです</a>' : '')
        : last ? '<br>最終取込 ' + U.jst(last.at) : '');
  }

  function render() {
    renderNav();
    renderPropSelect();
    renderFoot();
    S.data.ui = { propId: state.propId };
    document.body.classList.toggle('viewer', !S.canEdit());
    var prop = S.property(state.propId);
    var view = MD.views[state.view];
    var head = document.getElementById('pageHead');
    var el = document.getElementById('view');
    var needsProp = view && view.needsProperty !== false;

    if (!view) { state.view = 'summary'; view = MD.views.summary; }

    var fy = prop ? U.fyStart(state.asOf, prop.fyStartMonth || 4) : '';
    head.innerHTML = '<h1>' + U.esc(view.title) + '</h1>' +
      (prop && needsProp ? '<div class="page-meta">' + U.esc(prop.name) + ' ・ ' + U.esc(prop.category) + ' ・ 基準日 ' + U.esc(state.asOf) +
        ' ・ ' + U.fyLabel(fy) + '（' + (+fy.slice(5)) + '月はじまり）</div>' : '');

    if (needsProp && !prop && !S.canEdit()) {
      el.innerHTML = '<div class="card empty"><h2>まだデータがありません</h2><p>編集できる人がデータを取り込むと、ここに表示されます。</p></div>';
      return;
    }
    if (needsProp && !prop) {
      el.innerHTML = '<div class="card empty">' +
        '<h2>まずはデータを入れましょう</h2>' +
        '<p>Beds24の<b>予約一覧のCSV</b>を最初に1回だけ取り込むと、施設が登録されます。自動取り込みの設定が済んでいれば、そのあとの予約と料金は1時間ごとに自動で入ります。</p>' +
        '<p class="muted small">前に登録した施設が見えないときは、CSVを取り込まずに、ページを開き直してください。同じ施設が2つできるのを防ぐためです。</p>' +
        '<p><a class="btn primary" href="#import">データ取込へ</a> ' +
        (S.isAdmin() ? '<button type="button" class="btn" id="tryDemo">サンプルデータで試す</button>' : '') + '</p></div>';
      if (S.isAdmin()) document.getElementById('tryDemo').onclick = function () { loadDemo(); };
      return;
    }

    var ctx = {
      prop: prop,
      bookings: prop ? S.bookingsOf(prop) : [],
      asOf: state.asOf,
      refresh: render,
      toast: toast,
      selectProperty: function (id) { state.propId = id; render(); },
      loadDemo: loadDemo
    };
    try {
      view.render(el, ctx);
    } catch (e) {
      console.error(e);
      el.innerHTML = '<div class="card"><p class="bad">表示中にエラーが起きました：' + U.esc(e.message) + '</p></div>';
    }
  }

  function loadDemo() {
    var list = MD.Demo.buildAll(U.today()), rows = 0;
    // 以前のサンプル（名前が「（デモ）」で終わる施設）は入れ替える
    S.data.properties.filter(function (p) { return /（デモ）$/.test(p.name); }).forEach(function (p) { S.removeProperty(p.id); });
    list.forEach(function (d) {
      S.data.properties.push(d.property);
      S.mergeBookings(d.bookings);
      S.data.rates[d.property.id] = d.rates;
      S.data.plans[d.property.id] = d.plans;
      S.data.comps = S.data.comps.concat(d.comps);
      S.data.compPrices = S.data.compPrices.concat(d.compPrices);
      S.data.actions = S.data.actions.concat(d.actions);
      rows += d.bookings.length;
    });
    S.data.imports.push({ at: new Date().toISOString(), file: 'サンプルデータ（民泊・簡易宿所）', rows: rows, added: rows, updated: 0, total: S.data.bookings.length, newProps: list.map(function (d) { return d.property.name; }) });
    S.save();
    state.propId = list[0].property.id;
    location.hash = '#summary';
    render();
    toast('サンプルの民泊と簡易宿所を入れました。左上の「施設」で切り替えられます（あとで「データ取込」から消せます）');
  }

  function fromHash() {
    var h = (location.hash || '').replace('#', '');
    state.view = MD.views[h] ? h : 'summary';
  }

  function init() {
    if (!MD.Cloud.enabled) {
      S.load();
      state.propId = (S.data.ui && S.data.ui.propId) || '';
    }
    var asOf = document.getElementById('asOf');
    asOf.value = state.asOf;
    asOf.onchange = function () {
      if (asOf.value) { state.asOf = asOf.value; render(); }
    };
    document.getElementById('asOfToday').onclick = function () {
      state.asOf = U.today(); asOf.value = state.asOf; render();
    };
    document.getElementById('propSelect').onchange = function (e) {
      state.propId = e.target.value;
      S.data.ui = { propId: state.propId };
      if (MD.Cloud.enabled) MD.Session.rememberProperty(state.propId); else S.save();
      render();
    };
    window.addEventListener('hashchange', function () {
      var cur = MD.views[state.view];
      if (cur && cur.isDirty && cur.isDirty() && location.hash !== '#' + state.view) {
        if (!window.confirm('保存していない料金の変更があります。保存せずに移動しますか？')) {
          history.replaceState(null, '', '#' + state.view);
          return;
        }
      }
      fromHash();
      if (MD.Cloud.enabled) { MD.Session.navigate(); return; }
      render();
    });
    fromHash();
    if (MD.Cloud.enabled) { MD.Session.start(state); return; }
    if (!S.data.properties.length && state.view === 'summary') state.view = 'summary';
    render();
  }

  setInterval(function () { if (!document.getElementById('layout').hidden && S.data.properties.length) renderFoot(); }, 600000);

  MD.App = { render: render, renderFoot: renderFoot, toast: toast, NAV: NAV, state: state };
  document.addEventListener('DOMContentLoaded', init);
})(window);
