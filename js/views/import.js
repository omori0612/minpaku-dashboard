/* データ取込：予約CSVの取り込み、取込の記録、バックアップ */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, S = MD.S, I = MD.Importer, B24 = MD.Beds24;
  MD.views = MD.views || {};

  var pending = null; // { file, an }
  var lastResult = null;

  function periodText() {
    var t = U.today();
    var from = U.addMonths(U.monthKey(t), -1) + '-01';
    var toM = U.addMonths(U.monthKey(t), 11);
    var to = toM + '-' + U.daysInMonth(toM);
    return { from: from, to: to };
  }

  function render(el, ctx) {
    pending = null; // 画面を開き直したら、選びかけのファイルはなかったことにする
    if (!S.canEdit()) {
      el.innerHTML = '<div class="card empty"><p>データの取込は、「編集できる人」と「管理者」だけが使えます。</p></div>';
      return;
    }
    var shared = !!S.backend, admin = S.isAdmin();
    var per = periodText();
    var html = '';

    var autoOn = S.data.properties.some(S.isAuto), sync = S.syncState();
    html += '<section class="card howto"><h2>Beds24からの自動取り込み</h2>' + (sync
      ? '<p><b class="' + (sync.late ? 'bad' : 'up') + '">' + (sync.late ? '止まっているようです' : '動いています') + '</b>（最後の取り込み ' + U.jst(sync.at) + '・日本時間）</p>' +
        (sync.late
          ? '<ol><li><a href="https://github.com/omori0612/minpaku-dashboard/actions/workflows/beds24-sync.yml" target="_blank" rel="noopener">GitHubの自動取り込みの画面</a>を開きます（管理者のGitHubでログイン）</li>' +
            '<li>「Enable workflow」というボタンが出ていたら押します（プログラムに60日間変更がないと、自動で止まるため）</li>' +
            '<li>「Run workflow」を押すと、すぐに取り込みます。赤い×印が続くときは、Beds24やFirebaseの鍵が使えなくなっていないか確認してください</li></ol>'
          : '<p class="muted small">予約と料金は1時間ごとに自動で入るので、ふだんはこの画面ですることはありません。急ぐときは、管理者が<a href="https://github.com/omori0612/minpaku-dashboard/actions/workflows/beds24-sync.yml" target="_blank" rel="noopener">GitHubの画面</a>の「Run workflow」ですぐに取り込めます。</p>')
      : '<p>まだ動いていません。設定が済むと、予約と料金が1時間ごとに自動で入ります。取り込むのは、ダッシュボードに同じ名前で登録した施設だけです。</p>') +
      '<p class="muted small">「Black」（日付をふさぐ登録）は「販売停止」として表示し、売上や稼働率に入れません（「施設の設定」で変えられます）。</p></section>';

    html += '<section class="card"><details id="csvBox"' + (autoOn && !lastResult ? '' : ' open') + '><summary><h2>CSVで取り込む' + (autoOn ? '（予備の方法）' : '') + '</h2></summary>' +
      (autoOn ? '<p>自動取り込みが動いているあいだは、CSVの取り込みは不要です。Beds24の料金をCSVで入れても、次の自動取り込みの内容に置き換わります。</p>' : '') +
      '<div class="drop" id="drop"><p><b>ここにCSVファイルをドラッグ</b></p><p class="muted">または</p>' +
      '<label class="btn">ファイルを選ぶ<input type="file" id="file" accept=".csv,.txt,text/csv" hidden></label></div>' +
      '<div id="preview"></div>' +
      (lastResult ? resultHtml(lastResult) : '') +
      '<div class="howto small"><p><b>Beds24</b>：予約一覧のCSVと、日別価格のCSVを入れられます。どちらかは自動で見分けます。キャンセルも含めて出すと、キャンセルの動きも分析できます。</p>' +
      '<details><summary>AirHost のCSVを使う場合</summary><ol>' +
      '<li>AirHost にログインし、<b>インポート・エクスポート → 予約のエクスポート → Raw Data</b> を開く</li>' +
      '<li>基準にする日付は <b>チェックイン日</b>、期間は <b>' + per.from + ' 〜 ' + per.to + '</b></li>' +
      '<li>物件を1つに絞ってエクスポート（AirHost は複数物件だと2ヶ月までしか出せないため）。施設が複数あるときは施設ごとに繰り返す</li>' +
      '<li>ダウンロードしたCSVを、上の枠に入れる</li></ol></details>' +
      '<p class="muted">同じ予約は上書きされるので、期間が重なっても大丈夫です。</p></div></details></section>';

    // 記録
    var logs = S.data.imports.slice().reverse().slice(0, 20);
    html += '<section class="card"><h2>取込の記録</h2>' + (logs.length
      ? '<div class="table-wrap"><table class="grid compact"><thead><tr><th>日時（日本時間）</th><th>ファイル</th><th>行数</th><th>新規</th><th>更新</th><th>合計件数</th><th>新しく登録した施設</th></tr></thead><tbody>' +
        logs.map(function (l) {
          return '<tr><td>' + U.jst(l.at) + '</td><td>' + U.esc(l.file) + (l.kind === 'sync' && l.note ? '<br><small class="muted">' + U.esc(l.note) + '</small>' : '') + '</td><td class="num">' + l.rows + '</td><td class="num">' + l.added +
            '</td><td class="num">' + l.updated + '</td><td class="num">' + l.total + '</td><td>' + U.esc((l.newProps || []).join('、')) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<p class="muted">まだ取り込んでいません。</p>') + '</section>';

    // バックアップ
    var hasDemo = S.data.properties.some(function (p) { return /（デモ）$/.test(p.name); });
    html += '<section class="card"><h2>バックアップ・データの整理</h2>' +
      '<p class="muted small">' + (shared
        ? 'データはメンバー全員で共有しています。念のための控えに、ときどきバックアップファイルを保存しておくと安心です。' + (admin ? '<b>「バックアップから戻す」「すべてのデータを消す」は、全員のデータが変わります。</b>' : 'バックアップから戻すなどの操作は、管理者だけができます。')
        : 'データはこのブラウザの中にだけ保存されています。別のパソコンで使うときや、念のための控えに、バックアップファイルを保存しておくと安心です。') + '</p>' +
      '<p><button type="button" class="btn" id="backup">バックアップを保存</button> ' +
      (!admin ? '' : '<label class="btn">バックアップから戻す<input type="file" id="restore" accept=".json,application/json" hidden></label> ' +
      '<button type="button" class="btn ghost" id="demo">サンプルデータを入れる</button> ' +
      (hasDemo ? '<button type="button" class="btn ghost" id="delDemo">サンプルデータを消す</button> ' : '') +
      '<button type="button" class="btn danger ghost" id="wipe">すべてのデータを消す</button>') + '</p></section>';

    el.innerHTML = html;

    var drop = el.querySelector('#drop');
    drop.ondragover = function (e) { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = function () { drop.classList.remove('over'); };
    drop.ondrop = function (e) {
      e.preventDefault(); drop.classList.remove('over');
      if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]);
    };
    el.querySelector('#file').onchange = function (e) { if (e.target.files[0]) readFile(e.target.files[0]); };

    function readFile(file) {
      if (/\.xlsx?$/i.test(file.name)) {
        ctx.toast('Excelファイルにはまだ対応していません。CSVで保存し直してから取り込んでください。', true);
        return;
      }
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var an = I.analyze(U.decode(new Uint8Array(fr.result)));
          pending = { file: file.name, an: an };
          lastResult = null;
          showPreview();
        } catch (e) {
          ctx.toast(e.message, true);
        }
      };
      fr.readAsArrayBuffer(file);
    }

    function showPreview() {
      var box = el.querySelector('#preview');
      if (!pending) { box.innerHTML = ''; return; }
      var an = pending.an;
      if (an.kind === 'beds24-rates') { showRates(box, an); return; }
      var miss = I.missingRequired(an.map);
      var opts = function (sel) {
        return '<option value="">（使わない）</option>' + an.header.map(function (h, i) {
          return '<option value="' + i + '"' + (sel === i ? ' selected' : '') + '>' + U.esc(h || ('列' + (i + 1))) + '</option>';
        }).join('');
      };
      var conv = I.convert(an);
      var sample = an.rows[0] || [];
      var blocks = conv.bookings.filter(function (b) { return b.blocked; });
      box.innerHTML = '<div class="preview"><h3>「' + U.esc(pending.file) + '」の中身（' + an.rows.length + '行）</h3>' +
        (an.kind === 'beds24' ? '<p><b>Beds24の予約一覧</b>として読み取りました。</p>' : '') +
        '<p class="muted small">列の対応を自動で見つけました。違っていたら選び直してください。</p>' +
        '<table class="grid compact"><thead><tr><th>項目</th><th>CSVの列</th><th>1行目の値</th></tr></thead><tbody>' +
        I.FIELDS.map(function (f) {
          var idx = an.map[f.key];
          return '<tr><th>' + f.label + (f.required ? ' <b class="req">*</b>' : '') + '</th><td><select data-field="' + f.key + '">' + opts(idx) + '</select></td>' +
            '<td class="muted">' + (idx != null ? U.esc(sample[idx]) : '') + '</td></tr>';
        }).join('') + '</tbody></table>' +
        (conv.dropped.length ? '<p class="small">取り込まない個人情報の列：' + conv.dropped.map(U.esc).join('、') + '</p>' : '') +
        (miss.length ? '<p class="bad">必須の項目（' + miss.map(function (f) { return f.label; }).join('、') + '）の列を選んでください。</p>'
          : '<p>取り込める予約：<b>' + conv.bookings.length + '件</b>' + (conv.skipped ? '（読めない行 ' + conv.skipped + '件は飛ばします）' : '') + '</p>') +
        (blocks.length ? '<p class="small">このうち「Black」（ブロック）が ' + blocks.length + '件（金額の合計 ' + U.yen(blocks.reduce(function (t, b) { return t + b.sales; }, 0)) +
          '）あります。登録はしますが、売上・泊数・稼働率には入れません（「施設の設定」で変えられます）。</p>' : '') +
        '<p><button type="button" class="btn primary" id="doImport"' + (miss.length ? ' disabled' : '') + '>取り込む</button> ' +
        '<button type="button" class="btn ghost" id="cancelImport">やめる</button></p></div>';
      box.querySelectorAll('[data-field]').forEach(function (s) {
        s.onchange = function () {
          var k = s.getAttribute('data-field');
          if (s.value === '') delete an.map[k]; else an.map[k] = +s.value;
          showPreview();
        };
      });
      box.querySelector('#cancelImport').onclick = function () { pending = null; showPreview(); };
      box.querySelector('#doImport').onclick = function () { doImport(conv); };
    }

    function doImport(conv) {
      if (pending.an.kind === 'beds24') B24.fillCancelDates(conv.bookings, S.data.bookings, U.today());
      var names = {};
      conv.bookings.forEach(function (b) { names[b.property] = true; });
      var created = S.ensureProperties(Object.keys(names));
      var r = S.mergeBookings(conv.bookings);
      var log = {
        at: new Date().toISOString(), file: pending.file, rows: pending.an.rows.length,
        added: r.added, updated: r.updated, total: S.data.bookings.length, newProps: created,
        dropped: conv.dropped, skipped: conv.skipped
      };
      S.data.imports.push(log);
      if (S.data.imports.length > 200) S.data.imports = S.data.imports.slice(-200);
      if (!S.save()) { ctx.toast('保存できませんでした（ブラウザの保存容量がいっぱいの可能性があります）', true); return; }
      pending = null;
      lastResult = log;
      ctx.toast('取り込みました：新規 ' + r.added + '件・更新 ' + r.updated + '件');
      ctx.refresh();
    }

    /* Beds24の日別価格 → レートカレンダー */
    function showRates(box, an) {
      var ps = an.parsed = an.parsed || B24.parseRates(an.header, an.rows);
      if (!ps.prices.length) {
        box.innerHTML = '<p class="bad">料金の入った列が見つかりませんでした。</p>';
        return;
      }
      if (an.room == null) an.room = ps.rooms[0].id;
      if (an.price == null) an.price = ps.prices[0].name;
      var room = ps.rooms.filter(function (r) { return r.id === an.room; })[0];
      if (an.propId == null) { var hit = S.propertyByName(room.name); an.propId = hit ? hit.id : ''; }
      var prop = an.propId ? S.property(an.propId) : null;
      var rates = B24.toRates(ps, an.room, an.price, prop);
      var dates = Object.keys(rates).sort(), set = dates.filter(function (d) { return rates[d]; });
      var range = B24.rateRange(rates);
      var opt = function (v, label, sel) { return '<option value="' + U.esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + U.esc(label) + '</option>'; };
      box.innerHTML = '<div class="preview"><h3>「' + U.esc(pending.file) + '」の中身（' + dates.length + '日分）</h3>' +
        '<p><b>Beds24の日別価格</b>として読み取りました。レートカレンダーの「今の料金」に入れます。</p>' +
        '<table class="grid compact"><tbody>' +
        (ps.rooms.length > 1 ? '<tr><th>客室</th><td><select id="rRoom">' + ps.rooms.map(function (r) { return opt(r.id, r.name, an.room); }).join('') + '</select></td></tr>' : '') +
        '<tr><th>入れる施設</th><td><select id="rProp">' + opt('', '「' + room.name + '」を新しく登録', an.propId) +
          S.data.properties.map(function (p) { return opt(p.id, p.name, an.propId); }).join('') + '</select></td></tr>' +
        '<tr><th>使う料金</th><td><select id="rPrice">' + ps.prices.map(function (p) { return opt(p.name, p.name, an.price); }).join('') + '</select></td></tr>' +
        '<tr><th>期間</th><td>' + dates[0] + ' 〜 ' + dates[dates.length - 1] + '</td></tr>' +
        '<tr><th>料金のある日</th><td>' + set.length + '日' + (range ? '（' + U.yen(range.floor) + '〜' + U.yen(range.ceiling) + '）' : '') + '</td></tr></tbody></table>' +
        (prop && prop.salesIncludesCleaning && prop.cleaningFee ? '<p class="small">レートカレンダーは清掃費を除いた料金なので、清掃費 ' + U.yen(prop.cleaningFee) + ' を引いた金額で入れます。</p>' : '') +
        (dates.length > set.length ? '<p class="small">料金の無い ' + (dates.length - set.length) + '日（売り止めなど）は、レートカレンダーでも空にします。</p>' : '') +
        '<p><button type="button" class="btn primary" id="doRates"' + (set.length ? '' : ' disabled') + '>レートカレンダーに入れる</button> ' +
        '<button type="button" class="btn ghost" id="cancelRates">やめる</button></p></div>';
      var pick = function (sel, key, reset) {
        var s = box.querySelector(sel);
        if (s) s.onchange = function () { an[key] = s.value; if (reset) an.propId = null; showPreview(); };
      };
      pick('#rRoom', 'room', true); pick('#rProp', 'propId'); pick('#rPrice', 'price');
      box.querySelector('#cancelRates').onclick = function () { pending = null; showPreview(); };
      box.querySelector('#doRates').onclick = function () {
        var created = [];
        if (!prop) { created = S.ensureProperties([room.name]); prop = S.propertyByName(room.name); }
        var cur = S.data.rates[prop.id] = S.data.rates[prop.id] || {};
        dates.forEach(function (d) { if (rates[d]) cur[d] = rates[d]; else delete cur[d]; });
        var note = '';
        if (!prop.floor && !prop.ceiling) { // 下限・上限が無いとレートカレンダーを表示できない
          prop.floor = range.floor; prop.ceiling = range.ceiling; prop.step1 = range.step; prop.step2 = range.step; prop.stepBoundary = 0;
          prop.updatedAt = new Date().toISOString();
          note = '料金の下限・上限が未設定だったので、このCSVの最安と最高を仮に入れました（「施設の設定」で直せます）。';
        }
        S.data.imports.push({
          at: new Date().toISOString(), file: pending.file, kind: 'rates', rows: set.length,
          added: 0, updated: 0, total: S.data.bookings.length, newProps: created, note: note
        });
        if (!S.save()) { ctx.toast('保存できませんでした（ブラウザの保存容量がいっぱいの可能性があります）', true); return; }
        lastResult = S.data.imports[S.data.imports.length - 1];
        pending = null;
        ctx.toast('料金を ' + set.length + '日分 取り込みました');
        ctx.refresh();
      };
    }

    el.querySelector('#backup').onclick = function () {
      var blob = new Blob([S.exportJSON()], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'minpaku-backup-' + U.today() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    };
    if (!admin) return;
    el.querySelector('#restore').onchange = function (e) {
      var f = e.target.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        try { S.importJSON(fr.result); ctx.toast('バックアップから戻しました'); ctx.refresh(); }
        catch (err) { ctx.toast(err.message, true); }
      };
      fr.readAsText(f);
    };
    el.querySelector('#demo').onclick = function () { ctx.loadDemo(); };
    var dd = el.querySelector('#delDemo');
    if (dd) dd.onclick = function () {
      S.data.properties.filter(function (p) { return /（デモ）$/.test(p.name); }).forEach(function (p) { S.removeProperty(p.id); });
      ctx.toast('サンプルデータを消しました');
      ctx.refresh();
    };
    var wipe = el.querySelector('#wipe');
    wipe.onclick = function () {
      if (wipe.getAttribute('data-armed')) {
        S.clearAll(); lastResult = null; ctx.toast('すべてのデータを消しました'); ctx.refresh(); return;
      }
      wipe.setAttribute('data-armed', '1');
      wipe.textContent = shared ? 'もう一度押すと、全員のデータが消えます' : 'もう一度押すと全部消えます';
    };
  }

  function resultHtml(r) {
    if (r.kind === 'rates') {
      return '<div class="result"><b>取り込み完了</b>：料金 ' + r.rows + '日分をレートカレンダーに入れました' + (r.note ? '<br>' + U.esc(r.note) : '') + '</div>';
    }
    return '<div class="result"><b>取り込み完了</b>：新規 ' + r.added + '件 ・ 更新 ' + r.updated + '件 ・ 合計 ' + r.total + '件' +
      (r.newProps && r.newProps.length ? '<br>新しく登録した施設：' + r.newProps.map(U.esc).join('、') + '（「施設の設定」で室数や開業日を確認してください）' : '') +
      (r.skipped ? '<br>読めずに飛ばした行：' + r.skipped + '件' : '') + '</div>';
  }

  MD.views.import = { title: 'データ取込', needsProperty: false, render: render, busy: function () { return !!pending; } };
})(window);
