/* メンバー：使える人と権限の管理（管理者だけ） */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, S = MD.S;
  MD.views = MD.views || {};
  var stop = null;

  function roleOptions(sel) {
    var R = MD.Cloud.ROLES;
    return ['viewer', 'editor', 'admin'].map(function (r) {
      return '<option value="' + r + '"' + (r === sel ? ' selected' : '') + '>' + R[r] + '</option>';
    }).join('');
  }

  function render(el, ctx) {
    var Cloud = MD.Cloud;
    if (stop) { stop(); stop = null; }
    if (!Cloud.enabled || !S.isAdmin()) {
      el.innerHTML = '<div class="card empty"><p>この画面は、管理者だけが使えます。</p></div>';
      return;
    }
    el.innerHTML = '<section class="card"><h2>メンバーを追加</h2><form id="mForm"><div class="form-grid">' +
      '<label class="form-row"><span>お名前</span><input id="mName" maxlength="50" required></label>' +
      '<label class="form-row"><span>メールアドレス</span><input id="mMail" type="email" autocomplete="off" required></label>' +
      '<label class="form-row"><span>権限</span><select id="mRole">' + roleOptions('viewer') + '</select></label></div>' +
      '<p><button type="submit" class="btn primary">追加する</button></p></form>' +
      '<p class="muted small">追加しても、相手にメールは届きません。下の「案内文をコピー」を押して、メールやLINEで送ってください。</p></section>' +
      '<section class="card"><h2>メンバー</h2><div id="mList"><p class="muted">読み込んでいます…</p></div>' +
      '<p><button type="button" class="btn small" id="mInvite">案内文をコピー</button></p></section>' +
      '<section class="card"><h2>権限の違い</h2><dl class="help-list"><dt>見るだけの人</dt><dd>すべての画面を見られます。変更はできません。</dd>' +
      '<dt>編集できる人</dt><dd>予約の取込、料金・施設の設定・施策記録などの変更ができます。</dd>' +
      '<dt>管理者</dt><dd>編集に加えて、メンバーの管理と、データをまとめて消す・戻す操作ができます。</dd></dl></section>';

    var fail = function (e) { ctx.toast(Cloud.errorText(e), true); };
    var form = el.querySelector('#mForm');
    form.onsubmit = function (e) {
      e.preventDefault();
      var mail = el.querySelector('#mMail').value.trim().toLowerCase(), name = el.querySelector('#mName').value.trim();
      if (!name || !mail || mail.indexOf('/') >= 0) { ctx.toast('お名前とメールアドレスを確認してください', true); return; }
      var btn = form.querySelector('button');
      btn.disabled = true;
      Cloud.addMember(mail, name, el.querySelector('#mRole').value).then(function () {
        form.reset();
        MD.Session.saved();
        ctx.toast(name + 'さんを追加しました。案内文を送ってください');
      }).catch(fail).then(function () { btn.disabled = false; });
    };
    el.querySelector('#mInvite').onclick = function () {
      MD.copyText('宿泊施設運営ダッシュボードのご案内です。\n\n1. 次のページを開いてください\n' + location.href.split('#')[0] +
        '\n2.「はじめての方」を押し、このご案内を受け取った方のメールアドレスと、お好きなパスワードを入れて「登録する」を押してください\n' +
        '3. 届いた確認メールのリンクを押してから、元のページで「確認が終わった」を押すと使えます\n\n※メールが見当たらないときは、迷惑メールのフォルダもご確認ください。\n', ctx);
    };

    stop = Cloud.listMembers(function (list) {
      var box = el.querySelector('#mList');
      if (!box) { if (stop) { stop(); stop = null; } return; }
      list.sort(function (a, b) { return a.role === b.role ? (a.email < b.email ? -1 : 1) : a.role === 'admin' ? -1 : b.role === 'admin' ? 1 : a.role === 'editor' ? -1 : 1; });
      box.innerHTML = '<div class="table-wrap"><table class="grid compact"><thead><tr><th>お名前</th><th>メールアドレス</th><th>権限</th><th></th></tr></thead><tbody>' +
        list.map(function (m, i) {
          var me = m.email === Cloud.member.email;
          return '<tr><td>' + U.esc(m.name) + (me ? '（自分）' : '') + '</td><td>' + U.esc(m.email) + '</td><td>' +
            (me ? U.esc(Cloud.ROLES[m.role]) : '<select data-role="' + i + '" aria-label="権限">' + roleOptions(m.role) + '</select>') + '</td><td>' +
            (me ? '' : '<button type="button" class="btn small ghost danger" data-del="' + i + '">外す</button>') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      box.querySelectorAll('[data-role]').forEach(function (s) {
        var m = list[+s.getAttribute('data-role')];
        s.onchange = function () {
          Cloud.setRole(m.email, s.value).then(function () { MD.Session.saved(); ctx.toast(m.name + 'さんの権限を変えました'); })
            .catch(function (e) { s.value = m.role; fail(e); });
        };
      });
      box.querySelectorAll('[data-del]').forEach(function (b) {
        var m = list[+b.getAttribute('data-del')];
        b.onclick = function () {
          if (!b.getAttribute('data-armed')) { b.setAttribute('data-armed', '1'); b.textContent = 'もう一度押すと外します'; return; }
          Cloud.removeMember(m.email).then(function () { ctx.toast(m.name + 'さんを外しました'); }).catch(fail);
        };
      });
    }, function (e) { stop = null; if (S.isAdmin()) fail(e); });
  }

  MD.views.members = { title: 'メンバー', needsProperty: false, render: render };
})(window);
