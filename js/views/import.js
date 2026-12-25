/* データ取込：予約CSVの取り込み、取込の記録、バックアップ */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, S = MD.S, I = MD.Importer;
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

    html += '<section class="card howto"><h2>毎週の取り込み手順（AirHost の場合）</h2><ol>' +
      '<li>AirHost にログインし、<b>インポート・エクスポート → 予約のエクスポート → Raw Data</b> を開く</li>' +
      '<li>基準にする日付は <b>チェックイン日</b>、期間は <b>' + per.from + ' 〜 ' + per.to + '</b></li>' +
      '<li>物件を1つに絞ってエクスポート（AirHost は複数物件だと2ヶ月までしか出せないため）。施設が複数あるときは施設ごとに繰り返す</li>' +
      '<li>ダウンロードしたCSVを、下の枠にドラッグするか「ファイルを選ぶ」で選ぶ</li></ol>' +
      '<p class="muted small">同じ予約は上書きされるので、期間が重なっても大丈夫です。キャンセルも含めて（全ステータスで）出すと、キャンセルの動きも分析できます。</p></section>';

    html += '<section class="card"><h2>予約CSVを取り込む</h2>' +
      '<div class="drop" id="drop"><p><b>ここにCSVファイルをドラッグ</b></p><p class="muted">または</p>' +
      '<label class="btn">ファイルを選ぶ<input type="file" id="file" accept=".csv,.txt,text/csv" hidden></label></div>' +
      '<div id="preview"></div>' +
      (lastResult ? resultHtml(lastResult) : '') +
      '</section>';

    // 記録
    var logs = S.data.imports.slice().reverse().slice(0, 20);
    html += '<section class="card"><h2>取込の記録</h2>' + (logs.length
      ? '<div class="table-wrap"><table class="grid compact"><thead><tr><th>日時</th><th>ファイル</th><th>行数</th><th>新規</th><th>更新</th><th>合計件数</th><th>新しく登録した施設</th></tr></thead><tbody>' +
        logs.map(function (l) {
          return '<tr><td>' + U.esc(l.at.replace('T', ' ').slice(0, 16)) + '</td><td>' + U.esc(l.file) + '</td><td class="num">' + l.rows + '</td><td class="num">' + l.added +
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
      var miss = I.missingRequired(an.map);
      var opts = function (sel) {
        return '<option value="">（使わない）</option>' + an.header.map(function (h, i) {
          return '<option value="' + i + '"' + (sel === i ? ' selected' : '') + '>' + U.esc(h || ('列' + (i + 1))) + '</option>';
        }).join('');
      };
      var conv = I.convert(an);
      var sample = an.rows[0] || [];
      box.innerHTML = '<div class="preview"><h3>「' + U.esc(pending.file) + '」の中身（' + an.rows.length + '行）</h3>' +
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
    return '<div class="result"><b>取り込み完了</b>：新規 ' + r.added + '件 ・ 更新 ' + r.updated + '件 ・ 合計 ' + r.total + '件' +
      (r.newProps && r.newProps.length ? '<br>新しく登録した施設：' + r.newProps.map(U.esc).join('、') + '（「施設の設定」で室数や開業日を確認してください）' : '') +
      (r.skipped ? '<br>読めずに飛ばした行：' + r.skipped + '件' : '') + '</div>';
  }

  MD.views.import = { title: 'データ取込', needsProperty: false, render: render, busy: function () { return !!pending; } };
})(window);
