/* 施策記録：やったことを記録し、前後14日の予約の変化を見る */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, C = MD.C, S = MD.S;
  MD.views = MD.views || {};
  var editing = null; // 編集中の施策ID（新規は null）

  function render(el, ctx) {
    var prop = ctx.prop, bk = ctx.bookings, asOf = ctx.asOf;
    var list = S.data.actions.filter(function (a) { return a.propId === prop.id; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var no = {};
    list.forEach(function (a, i) { no[a.id] = i + 1; });
    var cur = editing ? list.filter(function (a) { return a.id === editing; })[0] : null;
    var f = cur || { date: asOf, type: C.ACTION_TYPES[0], channel: 'すべて', title: '', detail: '', from: '', to: '', result: '' };
    var channels = ['すべて'].concat((prop.channels || []).map(function (c) { return c.name; }));

    var html = '<section class="card edit-only"><h2>' + (cur ? 'No.' + no[cur.id] + ' を編集' : '施策を記録する') + '</h2><div class="form-grid">' +
      row('実施日 <b class="req">*</b>', '<input type="date" id="a_date" value="' + U.esc(f.date) + '">') +
      row('種類', '<select id="a_type">' + C.ACTION_TYPES.map(function (t) { return opt(t, f.type); }).join('') + '</select>') +
      row('チャネル', '<select id="a_channel">' + channels.map(function (t) { return opt(t, f.channel); }).join('') + '</select>') +
      row('施策名 <b class="req">*</b>', '<input id="a_title" value="' + U.esc(f.title) + '" placeholder="例：1月の平日を2,000円値下げ">') +
      row('内容', '<textarea id="a_detail" rows="2">' + U.esc(f.detail) + '</textarea>') +
      row('対象の宿泊日', '<div class="inline"><input type="date" id="a_from" value="' + U.esc(f.from) + '"> 〜 <input type="date" id="a_to" value="' + U.esc(f.to) + '"></div><small class="muted">空欄なら全期間</small>') +
      row('結果・メモ', '<textarea id="a_result" rows="2">' + U.esc(f.result) + '</textarea>') +
      '</div><p><button type="button" class="btn primary" id="a_save">' + (cur ? '更新する' : '記録する') + '</button> ' +
      (cur ? '<button type="button" class="btn ghost" id="a_cancel">編集をやめる</button>' : '') + '</p></section>';

    html += '<section class="card"><h2>施策の一覧</h2>' +
      '<p class="muted small">実施日の前14日と後14日に入った予約（予約日ベース）を比べます。チャネルや対象の宿泊日を決めた施策は、それに合う予約だけを数えます。番号は「ピックアップ」のグラフの印と同じです。</p>';
    if (!list.length) html += '<p class="muted">まだ記録がありません。</p>';
    else {
      html += '<div class="table-wrap"><table class="grid compact"><thead><tr><th>No</th><th>実施日</th><th>種類</th><th>チャネル</th><th>施策</th><th>対象期間</th>' +
        '<th class="num">前14日<br>件/泊/素泊</th><th class="num">後14日<br>件/泊/素泊</th><th class="num">泊数の変化</th><th>結果メモ</th><th></th></tr></thead><tbody>' +
        list.slice().reverse().map(function (a) {
          var e = C.actionEffect(prop, bk, a, asOf);
          var d = e.after.nights - e.before.nights;
          return '<tr><td><span class="act-no">' + no[a.id] + '</span></td><td>' + U.esc(a.date) + '</td><td>' + U.esc(a.type) + '</td><td>' + U.esc(a.channel) + '</td>' +
            '<td title="' + U.esc(a.detail) + '"><b>' + U.esc(a.title) + '</b></td><td class="small">' + (a.from || a.to ? U.esc((a.from || '') + '〜' + (a.to || '')) : '全期間') + '</td>' +
            '<td class="num">' + eff(e.before) + '</td><td class="num">' + (e.elapsed ? eff(e.after) : '<span class="muted">これから</span>') + '</td>' +
            '<td class="num">' + (e.elapsed ? '<span class="' + (d > 0 ? 'up' : d < 0 ? 'down' : '') + '">' + U.signed(d) + '泊</span><div class="muted small">' + e.elapsed + '日経過</div>' : '') + '</td>' +
            '<td class="small wrap">' + U.esc(a.result) + '</td>' +
            '<td><button type="button" class="btn small ghost edit-only" data-edit="' + a.id + '">編集</button> <button type="button" class="btn small ghost danger edit-only" data-del="' + a.id + '">削除</button></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</section>';
    el.innerHTML = html;

    el.querySelector('#a_save').onclick = function () {
      var v = function (id) { return el.querySelector('#' + id).value.trim(); };
      if (!v('a_date') || !v('a_title')) { ctx.toast('実施日と施策名を入れてください', true); return; }
      var a = cur || { id: S.uid('a'), propId: prop.id };
      a.date = v('a_date'); a.type = v('a_type'); a.channel = v('a_channel'); a.title = v('a_title');
      a.detail = v('a_detail'); a.from = v('a_from'); a.to = v('a_to'); a.result = v('a_result');
      if (!cur) S.data.actions.push(a);
      S.save();
      editing = null;
      ctx.toast(cur ? '更新しました' : '記録しました');
      render(el, ctx);
    };
    var cancel = el.querySelector('#a_cancel');
    if (cancel) cancel.onclick = function () { editing = null; render(el, ctx); };
    el.querySelectorAll('[data-edit]').forEach(function (b) {
      b.onclick = function () { editing = b.getAttribute('data-edit'); render(el, ctx); window.scrollTo(0, 0); };
    });
    el.querySelectorAll('[data-del]').forEach(function (b) {
      b.onclick = function () {
        if (!b.getAttribute('data-armed')) { b.setAttribute('data-armed', '1'); b.textContent = 'もう一度押すと削除'; return; }
        var id = b.getAttribute('data-del');
        S.data.actions = S.data.actions.filter(function (a) { return a.id !== id; });
        S.save(); if (editing === id) editing = null;
        ctx.toast('削除しました'); render(el, ctx);
      };
    });
  }

  function eff(t) { return t.count + '件 / ' + t.nights + '泊 / ' + (t.rate ? U.yen(t.rate) : '—'); }
  function row(label, input) { return '<label class="form-row"><span>' + label + '</span>' + input + '</label>'; }
  function opt(v, sel) { return '<option' + (v === sel ? ' selected' : '') + '>' + U.esc(v) + '</option>'; }

  MD.views.actions = { title: '施策記録', render: render };
})(window);
