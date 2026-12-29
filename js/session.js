/* ログイン画面と、共有中の画面の更新（保存の状態・ほかの人の変更のお知らせ） */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, S = MD.S, Cloud = MD.Cloud;
  var UI_KEY = 'minpaku_dashboard_ui', MOVED_KEY = 'minpaku_dashboard_moved';
  var state, touched = false, skipMove = false, lastEmail = '';

  function $(id) { return document.getElementById(id); }
  function local(key, value) {
    try {
      if (value === undefined) return root.localStorage.getItem(key);
      root.localStorage.setItem(key, value);
    } catch (e) { /* 保存できなくても動作には影響しない */ }
    return null;
  }

  /* ---------- ログイン画面 ---------- */
  function showLogin(html) {
    $('layout').hidden = true;
    $('view').innerHTML = ''; $('pageHead').innerHTML = ''; $('notice').innerHTML = ''; $('propSelect').innerHTML = ''; $('dataInfo').innerHTML = '';
    var box = $('login');
    box.hidden = false;
    box.innerHTML = '<main class="login-card"><div class="brand"><span class="brand-mark">宿</span><span>宿泊施設運営<br>ダッシュボード</span></div>' + html +
      '<div id="loginMsg" role="alert"></div></main>';
    return box;
  }
  function msg(text, ok) {
    $('loginMsg').innerHTML = text ? '<p class="login-msg ' + (ok ? 'ok' : 'ng') + '">' + U.esc(text) + '</p>' : '';
  }
  function input(label, id, type, auto, help) {
    return '<label class="form-row"><span>' + label + '</span><input id="' + id + '" type="' + type + '" autocomplete="' + auto + '" required' +
      (type === 'email' ? ' value="' + U.esc(lastEmail) + '"' : '') + '>' + (help ? '<small class="muted">' + help + '</small>' : '') + '</label>';
  }
  function busy(btn, promise) {
    btn.disabled = true; msg('');
    return promise.catch(function (e) { msg(Cloud.errorText(e)); }).then(function () { btn.disabled = false; });
  }
  function onSubmit(box, fn) {
    var f = box.querySelector('form');
    f.onsubmit = function (e) {
      e.preventDefault();
      lastEmail = $('lgMail').value.trim();
      fn(f.querySelector('[type=submit]'));
    };
  }

  function loginForm(note) {
    var box = showLogin('<h1>ログイン</h1><form>' + input('メールアドレス', 'lgMail', 'email', 'username') +
      input('パスワード', 'lgPw', 'password', 'current-password') +
      '<button type="submit" class="btn primary">ログイン</button></form>' +
      '<div class="login-links"><button type="button" class="link-btn" id="toReg">はじめての方</button>' +
      '<button type="button" class="link-btn" id="toReset">パスワードを忘れた方</button></div>');
    if (note) msg(note, true);
    onSubmit(box, function (b) { busy(b, Cloud.signIn(lastEmail, $('lgPw').value)); });
    $('toReg').onclick = function () { lastEmail = $('lgMail').value.trim(); registerForm(); };
    $('toReset').onclick = function () { lastEmail = $('lgMail').value.trim(); resetForm(); };
  }
  function registerForm() {
    var box = showLogin('<h1>はじめての方</h1><p class="muted small">管理者に登録してもらったメールアドレスを入れて、これから使うパスワードを決めてください。</p><form>' +
      input('メールアドレス', 'lgMail', 'email', 'username') +
      input('パスワード', 'lgPw', 'password', 'new-password', '8文字以上') +
      input('パスワード（確認のためもう一度）', 'lgPw2', 'password', 'new-password') +
      '<button type="submit" class="btn primary">登録する</button></form>' +
      '<button type="button" class="link-btn" id="toLogin">ログインに戻る</button>');
    onSubmit(box, function (b) {
      if ($('lgPw').value.length < 8) return msg('パスワードは8文字以上にしてください');
      if ($('lgPw').value !== $('lgPw2').value) return msg('2つのパスワードが違っています');
      busy(b, Cloud.register(lastEmail, $('lgPw').value));
    });
    $('toLogin').onclick = function () { loginForm(); };
  }
  function resetForm() {
    var box = showLogin('<h1>パスワードを決め直す</h1><p class="muted small">決め直すためのメールをお送りします。</p><form>' +
      input('メールアドレス', 'lgMail', 'email', 'username') + '<button type="submit" class="btn primary">メールを送る</button></form>' +
      '<button type="button" class="link-btn" id="toLogin">ログインに戻る</button>');
    onSubmit(box, function (b) {
      busy(b, Cloud.resetPassword(lastEmail).then(function () {
        loginForm('登録のあるメールアドレスなら、メールが届きます。メールのリンクからパスワードを決め直してください。');
      }));
    });
    $('toLogin').onclick = function () { loginForm(); };
  }

  function onAuth(st, text) {
    if (st === 'login') return loginForm();
    if (st === 'loading') return showLogin('<p class="muted">読み込んでいます…</p>');
    var mail = Cloud.user ? '<b class="login-mail">' + U.esc(Cloud.user.email) + '</b>' : '';
    if (st === 'verify') {
      showLogin('<h1>メールを確認してください</h1><p>' + mail + ' に確認メールをお送りしました。メールの中のリンクを押してから、下のボタンを押してください。</p>' +
        '<p class="muted small">届かないときは、迷惑メールのフォルダも見てみてください。</p>' +
        '<p><button type="button" class="btn primary" id="recheck">確認が終わった</button></p>' +
        '<div class="login-links"><button type="button" class="link-btn" id="resend">メールをもう一度送る</button><button type="button" class="link-btn" id="out">別のアドレスでログイン</button></div>');
      $('recheck').onclick = function () {
        busy($('recheck'), Cloud.recheck().then(function (ok) { if (!ok) msg('まだ確認が終わっていないようです。メールのリンクを押してください。'); }));
      };
      $('resend').onclick = function () { busy($('resend'), Cloud.resendVerification().then(function () { msg('もう一度送りました', true); })); };
    } else if (st === 'denied') {
      showLogin('<h1>まだ使えるようになっていません</h1><p>' + mail + ' は、メンバーに登録されていません。管理者に、このメールアドレスの登録をお願いしてください。</p>' +
        '<p><button type="button" class="btn primary" id="retry">登録してもらった</button></p><button type="button" class="link-btn" id="out">別のアドレスでログイン</button>');
      $('retry').onclick = function () { location.reload(); };
    } else {
      showLogin('<h1>つながりませんでした</h1><p>' + U.esc(text) + '</p><p><button type="button" class="btn primary" id="retry">開き直す</button></p>' +
        (Cloud.user ? '<button type="button" class="link-btn" id="out">ログアウト</button>' : ''));
      $('retry').onclick = function () { location.reload(); };
    }
    if ($('out')) $('out').onclick = function () { Cloud.signOut(); };
  }

  /* ---------- 共有中の画面 ---------- */
  function onReady() {
    $('login').hidden = true; $('login').innerHTML = '';
    $('layout').hidden = false;
    state.propId = local(UI_KEY) || '';
    refresh();
  }

  /* 最新のデータで描き直す */
  function refresh() {
    if (Cloud.isStale()) {
      Cloud.pull();
      Object.keys(MD.views).forEach(function (k) { if (MD.views[k].reset) MD.views[k].reset(); });
    }
    touched = false;
    MD.App.render();
    foot(); notice();
  }

  /* 入力の途中なら、勝手に描き直さない */
  function editing() {
    var v = MD.views[state.view], a = document.activeElement;
    return touched || !!(v && ((v.isDirty && v.isDirty()) || (v.busy && v.busy()))) ||
      !!(a && $('view').contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName));
  }
  function onRemote(roleChanged) {
    if (roleChanged || !editing()) refresh(); else notice();
  }

  function notice() {
    var box = $('notice');
    if (Cloud.isStale()) {
      box.innerHTML = '<div class="notice"><span>ほかの人がデータを更新しました。入力中の内容を保存してから、最新にしてください（保存していない入力は消えます）。</span><button type="button" class="btn small" id="pull">最新にする</button></div>';
      $('pull').onclick = refresh;
      return;
    }
    var old = localData();
    if (old) {
      box.innerHTML = '<div class="notice"><span><b>このブラウザに、これまでのデータがあります</b>（施設 ' + old.properties.length + '件・予約 ' + U.int(old.bookings.length) + '件）。メンバー全員で使う共有データに移しますか？</span>' +
        '<button type="button" class="btn small primary" id="move">共有データに移す</button><button type="button" class="btn small ghost" id="noMove">今はしない</button></div>';
      $('move').onclick = function () {
        if (!localData()) { notice(); return; }
        S.data = Object.assign(S.emptyData(), old);
        S.save();
        local(MOVED_KEY, new Date().toISOString());
        refresh();
        MD.App.toast('共有データに移しました');
      };
      $('noMove').onclick = function () { skipMove = true; notice(); };
      return;
    }
    box.innerHTML = '';
  }
  /* 共有側がまだ空で、このブラウザに以前のデータがあるときだけ返す */
  function localData() {
    if (skipMove || !S.isAdmin() || !Cloud.isEmpty() || local(MOVED_KEY)) return null;
    try {
      var d = JSON.parse(local(S.KEY));
      return d && d.properties && d.properties.length && d.bookings ? d : null;
    } catch (e) { return null; }
  }

  function foot() {
    if (!Cloud.member) return;
    $('saveInfo').innerHTML = '<div id="saveState"></div><div style="margin-top:6px">' + U.esc(Cloud.member.name || Cloud.member.email) + '（' + Cloud.ROLES[S.role] + '）</div>' +
      '<button type="button" class="link-btn" id="logout">ログアウト</button>';
    $('logout').onclick = function () {
      if (Cloud.pending() && !root.confirm('まだ保存中の変更があります。ログアウトすると消えることがあります。ログアウトしますか？')) return;
      Cloud.signOut();
    };
    onStatus();
  }
  function onStatus() {
    var el = $('saveState');
    if (!el) return;
    el.innerHTML = !root.navigator.onLine ? '<span class="bad">ネットにつながっていません' + (Cloud.pending() ? '（未送信の変更あり）' : '') + '</span>'
      : Cloud.pending() ? '保存しています…' : 'メンバーで共有中・保存済み';
  }

  MD.Session = {
    start: function (appState) {
      state = appState;
      onAuth('loading');
      $('view').addEventListener('input', function () { touched = true; });
      root.addEventListener('online', onStatus);
      root.addEventListener('offline', onStatus);
      root.addEventListener('beforeunload', function (e) { if (Cloud.pending()) { e.preventDefault(); e.returnValue = ''; } });
      Cloud.start({
        onAuth: onAuth, onReady: onReady, onRemote: onRemote, onSync: MD.App.renderFoot, onStatus: onStatus, onSaved: function () { touched = false; },
        onError: function (t) { MD.App.toast(t, true); }
      });
    },
    navigate: function () { if (Cloud.member && !$('layout').hidden) refresh(); },
    saved: function () { touched = false; },
    rememberProperty: function (id) { local(UI_KEY, id); touched = false; }
  };
})(window);
