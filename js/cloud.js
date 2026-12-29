/* ログインとデータの共有（Firebase）
 * - ログイン：メールアドレスとパスワード（メールの確認が済んだ人だけ）
 * - メンバー：members/{メールアドレス} に role（admin / editor / viewer）
 * - データ　：data/{文書ID}（分け方は shards.js）
 * 画面側の制限は使いやすさのためのもので、実際に守っているのは firestore.rules です。 */
(function (root) {
  'use strict';
  var MD = root.MD, S = MD.S, Sh = MD.Shards;
  var ROLES = { admin: '管理者', editor: '編集できる人', viewer: '見るだけの人' };
  var auth, db, FV, hooks;
  var stops = [];            // 監視の停止用
  var mirror = {};           // サーバー側の最新
  var base = {};             // S.data を作ったときの中身（差分の基準）
  var stale = false, ready = false, pending = 0;

  var Cloud = {
    ROLES: ROLES,
    enabled: !!(MD.CONFIG && MD.CONFIG.firebase),
    user: null, member: null,

    /* hooks: onAuth(状態), onReady(), onRemote(), onSync(), onStatus(), onSaved(), onError(文) */
    start: function (h) {
      hooks = h;
      loadSdk().then(function () {
        var app = root.firebase.initializeApp(MD.CONFIG.firebase);
        auth = app.auth(); db = app.firestore(); FV = root.firebase.firestore.FieldValue;
        auth.languageCode = 'ja';
        if (MD.CONFIG.emulator) { // テスト用
          auth.useEmulator('http://127.0.0.1:9099', { disableWarnings: true });
          db.useEmulator('127.0.0.1', 8080);
        }
        auth.onAuthStateChanged(onUser);
      }).catch(function (e) { console.error(e); hooks.onAuth('error', '読み込めませんでした。通信の状態を確認して、ページを開き直してください。'); });
    },

    signIn: function (email, pw) { return auth.signInWithEmailAndPassword(email, pw); },
    register: function (email, pw) {
      return auth.createUserWithEmailAndPassword(email, pw).then(function (r) { return r.user.sendEmailVerification(); });
    },
    resetPassword: function (email) { return auth.sendPasswordResetEmail(email); },
    resendVerification: function () { return auth.currentUser.sendEmailVerification(); },
    recheck: function () { // メール確認が済んだか、もう一度調べる
      return auth.currentUser.reload()
        .then(function () { return auth.currentUser.getIdToken(true); })
        .then(function () { onUser(auth.currentUser); return auth.currentUser.emailVerified; });
    },
    signOut: function () { detach(); return auth.signOut(); },

    listMembers: function (cb, err) {
      return db.collection('members').onSnapshot(function (q) {
        cb(q.docs.map(function (d) { return Object.assign({}, d.data(), { email: d.id }); }));
      }, err);
    },
    addMember: function (email, name, role) {
      var ref = db.collection('members').doc(email);
      return ref.get().then(function (s) {
        if (s.exists) throw new Error('このメールアドレスは、すでに登録されています');
        return ref.set({ name: name, role: role, addedAt: FV.serverTimestamp() });
      });
    },
    setRole: function (email, role) { return db.collection('members').doc(email).update({ role: role }); },
    removeMember: function (email) { return db.collection('members').doc(email).delete(); },

    isStale: function () { return stale; },
    pending: function () { return pending; },
    /* ほかの人の変更を S.data に取り込む */
    pull: function () {
      S.data = Sh.hydrate(mirror, S.emptyData());
      base = Sh.flatten(S.data);
      stale = false;
    },
    isEmpty: function () { return !S.data.properties.length; },

    errorText: function (e) {
      return ({
        'auth/invalid-email': 'メールアドレスの形が正しくありません',
        'auth/invalid-credential': 'メールアドレスかパスワードが違います',
        'auth/invalid-login-credentials': 'メールアドレスかパスワードが違います',
        'auth/user-not-found': 'メールアドレスかパスワードが違います',
        'auth/wrong-password': 'メールアドレスかパスワードが違います',
        'auth/user-disabled': 'このアカウントは停止されています',
        'auth/email-already-in-use': 'このメールアドレスは登録済みです。「ログイン」からお入りください',
        'auth/weak-password': 'パスワードをもう少し長く、複雑にしてください',
        'auth/password-does-not-meet-requirements': 'パスワードをもう少し長く、複雑にしてください',
        'auth/too-many-requests': '回数が多すぎるため、一時的に止められています。しばらく待ってからお試しください',
        'auth/network-request-failed': '通信できませんでした。ネット接続を確認してください',
        'permission-denied': 'この操作をする権限がありません',
        'resource-exhausted': '今日の無料枠を使い切りました。明日の夕方以降にもう一度お試しください'
      })[e && e.code] || (e && !e.code && e.message) || 'うまくいきませんでした（' + ((e && e.code) || '不明') + '）';
    }
  };

  function loadSdk() {
    if (root.firebase) return Promise.resolve();
    return ['app', 'auth', 'firestore'].reduce(function (p, n) {
      return p.then(function () {
        return new Promise(function (ok, ng) {
          var s = document.createElement('script');
          s.src = 'vendor/firebase/firebase-' + n + '-compat.js?v=13.5.1';
          s.onload = ok;
          s.onerror = function () { ng(new Error('load ' + n)); };
          document.head.appendChild(s);
        });
      });
    }, Promise.resolve());
  }

  function detach() {
    stops.forEach(function (f) { f(); });
    stops = []; mirror = {}; base = {}; stale = ready = false; pending = 0;
    Cloud.member = null;
    S.backend = null; S.role = 'viewer';
    S.data = S.emptyData(); S.syncAt = '';
  }

  function onUser(user) {
    detach();
    Cloud.user = user;
    if (!user) return hooks.onAuth('login');
    if (!user.emailVerified) return hooks.onAuth('verify');
    hooks.onAuth('loading');
    var email = user.email.toLowerCase(), ref = db.collection('members').doc(email), tried = false;
    stops.push(ref.onSnapshot({ includeMetadataChanges: true }, function (s) {
      if (s.metadata.fromCache || s.metadata.hasPendingWrites) return;
      if (s.exists) {
        var first = !Cloud.member;
        Cloud.member = Object.assign({}, s.data(), { email: email });
        S.role = ROLES[Cloud.member.role] ? Cloud.member.role : 'viewer';
        if (first) attach(); else if (ready) hooks.onRemote(true);
        return;
      }
      if (Cloud.member) { // 利用中にメンバーから外された
        detach();
        return hooks.onAuth('denied');
      }
      if (tried) return hooks.onAuth('denied');
      tried = true;
      // 管理者本人（firestore.rules に書いたメールアドレス）だけが、自分を最初のメンバーにできる
      ref.set({ name: '管理者', role: 'admin', addedAt: FV.serverTimestamp() }).catch(function () { hooks.onAuth('denied'); });
    }, function (e) { console.error(e); hooks.onAuth('error', Cloud.errorText(e)); }));
  }

  function attach() {
    var user = Cloud.user;
    stops.push(db.collection('data').onSnapshot({ includeMetadataChanges: true }, function (q) {
      if (user !== Cloud.user) return;
      var synced = false;
      q.docChanges().forEach(function (c) {
        var next = c.type === 'removed' ? null : { propId: c.doc.get('propId') || '', items: c.doc.get('items') || {} };
        if (c.doc.id === Sh.SYNC_DOC) { // 毎時間変わるので、「ほかの人の変更」とは別に扱う
          try { S.syncAt = String(JSON.parse(next.items.kat)); } catch (e) { S.syncAt = ''; }
          synced = true;
          return;
        }
        if (Sh.sameItems(mirror[c.doc.id], next)) return;
        if (next) mirror[c.doc.id] = next; else delete mirror[c.doc.id];
        stale = true;
      });
      if (!ready) {
        // 通信できないときの「空っぽ」を本物の空と取り違えないよう、サーバーの確認が済むまで待つ。
        // 文書は確認の前に届くことがあり、二度は届かないので、上で必ず受け取っておく
        if (q.metadata.fromCache) return;
        ready = true;
        Cloud.pull();
        S.backend = { save: save };
        hooks.onReady();
      } else if (stale) hooks.onRemote();
      else if (synced && hooks.onSync) hooks.onSync();
    }, function (e) {
      if (user !== Cloud.user) return;
      console.error(e);
      hooks.onAuth('error', Cloud.errorText(e));
    }));
  }

  /* S.data の変わったところだけを書き込む */
  function save() {
    var next = Sh.flatten(S.data), ops = Sh.diff(base, next);
    base = next;
    hooks.onSaved();
    if (!ops.length) return true;
    mirror = Sh.apply(mirror, ops);
    for (var i = 0; i < ops.length; i += 100) commit(ops.slice(i, i + 100));
    return true;
  }

  function commit(ops) {
    var b = db.batch(), by = Cloud.member.email;
    ops.forEach(function (op) {
      var items = Object.assign({}, op.set);
      op.del.forEach(function (k) { items[k] = FV.delete(); });
      b.set(db.collection('data').doc(op.id), { propId: op.propId, items: items, by: by, at: FV.serverTimestamp() }, { merge: true });
    });
    var user = Cloud.user;
    pending++; hooks.onStatus();
    b.commit().catch(function (e) {
      console.error(e);
      if (user === Cloud.user) hooks.onError('保存できませんでした：' + Cloud.errorText(e));
    }).then(function () {
      if (user !== Cloud.user) return;
      pending = Math.max(0, pending - 1); hooks.onStatus();
    });
  }

  MD.Cloud = Cloud;
})(window);
