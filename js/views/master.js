/* 施設の設定（マスタ登録） */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, C = MD.C, S = MD.S;
  MD.views = MD.views || {};

  /* 画面に出す項目の定義 */
  var GROUPS = [
    { title: '基本情報', fields: [
      { k: 'name', label: '施設名', type: 'text', required: true, help: 'Beds24の施設名（CSVなら「物件名」）と一字一句同じにしてください（取込の照合に使います）' },
      { k: 'category', label: '営業区分', type: 'select', options: S.CATEGORIES.map(function (c) { return c.name; }),
        help: '民泊（住宅宿泊事業）は年間180日の上限を管理します。簡易宿所・旅館・ホテルは上限なし（365日）として扱います' },
      { k: 'address', label: '所在地', type: 'text' },
      { k: 'rooms', label: '室数', type: 'number', help: '稼働率の分母。一棟貸しなら 1' },
      { k: 'capacity', label: '定員（人）', type: 'number' },
      { k: 'bedrooms', label: '寝室数', type: 'number' },
      { k: 'openDate', label: '開業日', type: 'date', help: 'これより前は「開業前」として稼働率の計算から外します' },
      { k: 'annualCap', label: '年間営業日数の上限', type: 'number', help: '営業区分を選ぶと自動で入ります（民泊180／簡易宿所・旅館業365）。自治体の条例で日数が短い場合は書き換えてください' },
      { k: 'fyStartMonth', label: '年度の開始月', type: 'number', min: 1, max: 12 },
      { k: 'countBlocks', label: 'Beds24の「Black」も予約として数える', type: 'checkbox', help: 'ふつうはオフ。「Black」は日付をふさぐ登録なので、売上・泊数・稼働率に入れません。自社サイトの予約をBlackで登録しているときだけオンにします' }
    ] },
    { title: '料金（レート表・レートカレンダーで使います）', fields: [
      { k: 'floor', label: '下限（素泊・円）', type: 'number', help: 'これ以上は下げない金額。経営判断なので自動では入りません' },
      { k: 'ceiling', label: '上限（素泊・円）', type: 'number' },
      { k: 'standard', label: '標準価格（素泊・円）', type: 'number', help: 'レート表で強調表示します' },
      { k: 'step1', label: '刻み①（円）', type: 'number', help: '下限から切替額までの料金の刻み' },
      { k: 'stepBoundary', label: '切替額（円）', type: 'number', help: 'ここから上は刻み②。0なら全部刻み①' },
      { k: 'step2', label: '刻み②（円）', type: 'number' }
    ] },
    { title: '清掃・税', fields: [
      { k: 'salesIncludesCleaning', label: '予約の料金に清掃費が含まれる', type: 'checkbox', help: 'Beds24の「料金」に清掃費も入っているならオン（AirHostの「販売」も通常はオン）' },
      { k: 'cleaningFee', label: '清掃費（ゲスト請求・1件）', type: 'number', help: 'Beds24からは清掃費が入らないので、ここの金額で計算します。CSVに清掃費の列があれば、そちらを使います' },
      { k: 'cleaningCost', label: '清掃の実費（1件）', type: 'number' },
      { k: 'taxPerAdult', label: '宿泊税（大人1人1泊）', type: 'number', help: 'Beds24の予約と、CSVに宿泊税の列がない予約に使います' }
    ] },
    { title: '手数料・固定費', fields: [
      { k: 'mgmtRate', label: '管理手数料率（%）', type: 'number', step: '0.1' },
      { k: 'mgmtBase', label: '管理手数料の計算基準', type: 'select', options: [['room', '宿泊料（清掃費を除く）'], ['sales', '販売額（清掃費込み）']] },
      { k: 'fixedCost', label: '固定費（月額）', type: 'number', help: '家賃・光熱費・通信・保険など' }
    ] },
    { title: '管理', fields: [
      { k: 'status', label: '確認状況', type: 'select', options: ['要確認', '確認済み'] },
      { k: 'memo', label: 'メモ', type: 'textarea' }
    ] }
  ];

  var draft = null, draftId = null;

  function field(f, p) {
    var v = p[f.k], id = 'f_' + f.k, input;
    if (f.type === 'select') {
      input = '<select id="' + id + '">' + f.options.map(function (o) {
        var val = Array.isArray(o) ? o[0] : o, lab = Array.isArray(o) ? o[1] : o;
        return '<option value="' + U.esc(val) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + U.esc(lab) + '</option>';
      }).join('') + '</select>';
    } else if (f.type === 'checkbox') {
      input = '<input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '>';
    } else if (f.type === 'textarea') {
      input = '<textarea id="' + id + '" rows="2">' + U.esc(v) + '</textarea>';
    } else {
      input = '<input type="' + f.type + '" id="' + id + '" value="' + U.esc(v) + '"' +
        (f.step ? ' step="' + f.step + '"' : '') + (f.min != null ? ' min="' + f.min + '"' : '') + (f.max != null ? ' max="' + f.max + '"' : '') + '>';
    }
    return '<label class="form-row' + (f.type === 'checkbox' ? ' check' : '') + '"><span>' + f.label + (f.required ? ' <b class="req">*</b>' : '') + '</span>' + input +
      (f.help ? '<small class="muted">' + f.help + '</small>' : '') + '</label>';
  }

  function readForm(el, p) {
    GROUPS.forEach(function (g) {
      g.fields.forEach(function (f) {
        var x = el.querySelector('#f_' + f.k);
        if (!x) return;
        if (f.type === 'checkbox') p[f.k] = x.checked;
        else if (f.type === 'number') p[f.k] = x.value === '' ? 0 : +x.value;
        else p[f.k] = x.value;
      });
    });
    p.channels = [];
    el.querySelectorAll('.ch-row').forEach(function (r) {
      var name = r.querySelector('.ch-name').value.trim();
      if (!name) return;
      p.channels.push({
        name: name, kind: r.querySelector('.ch-kind').value, feeRate: +r.querySelector('.ch-fee').value || 0,
        markup: +r.querySelector('.ch-markup').value || 1,
        discountCleaning: r.querySelector('.ch-dc').checked,
        inTable: r.querySelector('.ch-tbl').checked
      });
    });
    return p;
  }

  /* 取込済みの予約から推定できる値 */
  function estimate(prop, bookings) {
    var ok = bookings.filter(function (b) { return !b.canceled; });
    if (!ok.length) return null;
    var cleanings = {}, guests = 0, first = '', rates = [], chs = {};
    ok.forEach(function (b) {
      if (b.cleaning > 0) cleanings[b.cleaning] = (cleanings[b.cleaning] || 0) + 1;
      guests = Math.max(guests, b.guests || 0);
      if (!first || b.checkin < first) first = b.checkin;
      rates.push(C.roomOf(b, prop) / b.nights);
      var c = chs[b.channel] = chs[b.channel] || { gross: 0, fee: 0 };
      if (b.otaFee > 0) { c.gross += C.grossOf(b, prop); c.fee += b.otaFee; }
    });
    var topClean = Object.keys(cleanings).sort(function (a, b) { return cleanings[b] - cleanings[a]; })[0];
    return {
      cleaningFee: topClean ? +topClean : null,
      capacity: guests || null,
      openDate: first || null,
      rateMedian: U.median(rates),
      rateMin: Math.min.apply(null, rates),
      rateMax: Math.max.apply(null, rates),
      channels: Object.keys(chs).map(function (n) {
        return { name: n, feeRate: chs[n].gross ? Math.round(chs[n].fee / chs[n].gross * 1000) / 10 : null };
      })
    };
  }

  function render(el, ctx) {
    var prop = ctx.prop;
    if (!draft || draftId !== prop.id || draft.updatedAt !== prop.updatedAt) { draft = JSON.parse(JSON.stringify(prop)); draftId = prop.id; }
    var p = draft;
    var est = estimate(prop, ctx.bookings);
    var unregistered = {};
    ctx.bookings.forEach(function (b) { unregistered[b.channel] = true; });
    p.channels.forEach(function (c) { delete unregistered[c.name]; });

    var html = '<div class="toolbar edit-only"><div class="muted small">項目を変えたら、下の「保存する」を押してください。</div>' +
      '<div><button type="button" class="btn" id="addProp">＋ 新しい施設を追加</button></div></div>';

    if (est) {
      html += '<section class="card edit-only"><h2>予約データからの推定</h2><p class="muted small">取り込んだ予約から読み取った値です。「反映」で下のフォームに入ります（保存はまだされません）。</p><table class="grid compact"><tbody>' +
        estRow('cleaningFee', '清掃費（最も多い額）', est.cleaningFee, U.yen) +
        estRow('capacity', '定員（予約の最大人数）', est.capacity, U.int) +
        estRow('openDate', '開業日（最初のチェックイン）', est.openDate, String) +
        '<tr><th>素泊単価</th><td colspan="2">中央値 ' + U.yen(est.rateMedian) + '（' + U.yen(est.rateMin) + '〜' + U.yen(est.rateMax) + '）</td></tr>' +
        est.channels.filter(function (c) { return c.feeRate != null; }).map(function (c) {
          return '<tr><th>' + U.esc(c.name) + ' の手数料率</th><td>' + c.feeRate + '%</td><td><button type="button" class="btn small" data-chfee="' + U.esc(c.name) + '" data-v="' + c.feeRate + '">反映</button></td></tr>';
        }).join('') +
        '</tbody></table></section>';
    }

    GROUPS.forEach(function (g) {
      html += '<section class="card"><h2>' + g.title + '</h2><div class="form-grid">' + g.fields.map(function (f) { return field(f, p); }).join('') + '</div></section>';
    });

    html += '<section class="card"><h2>販売チャネル</h2><p class="muted small">名前は、予約に付いている予約サイトの名前と同じにします。手数料率は、Beds24やCSVから手数料が入らない予約に使います。掲載倍率は、直販の料金に対してそのサイトで何倍の値段を出しているか（同じなら1）です。</p>' +
      '<table class="grid compact"><thead><tr><th>名前</th><th>種別</th><th>手数料率（%）</th><th title="直販の料金に対して何倍で掲載するか">掲載倍率</th><th>割引に清掃費を含む</th><th>レート表に出す</th><th></th></tr></thead><tbody id="chBody">' +
      p.channels.map(chRow).join('') + '</tbody></table>' +
      '<p class="edit-only"><button type="button" class="btn small" id="addCh">＋ チャネルを追加</button> ' +
      Object.keys(unregistered).map(function (n) { return '<button type="button" class="btn small ghost" data-regch="' + U.esc(n) + '">「' + U.esc(n) + '」を登録</button>'; }).join(' ') +
      '</p></section>';

    html += '<div class="savebar edit-only"><button type="button" class="btn" id="revert">入力を元に戻す</button>' +
      '<button type="button" class="btn primary" id="save">保存する</button>' +
      '<span class="spacer"></span><button type="button" class="btn danger ghost" id="delProp">この施設を削除</button></div>';

    el.innerHTML = html;
    if (!S.canEdit()) el.querySelectorAll('input, select, textarea').forEach(function (x) { x.disabled = true; });

    var catSel = el.querySelector('#f_category');
    catSel.onchange = function () {
      el.querySelector('#f_annualCap').value = S.categoryInfo(catSel.value).cap;
    };

    el.querySelectorAll('[data-est]').forEach(function (b) {
      b.onclick = function () { readForm(el, draft); var k = b.getAttribute('data-est'); draft[k] = est[k]; render(el, ctx); };
    });
    el.querySelectorAll('[data-chfee]').forEach(function (b) {
      b.onclick = function () {
        readForm(el, draft);
        var n = b.getAttribute('data-chfee'), v = +b.getAttribute('data-v');
        var c = draft.channels.filter(function (x) { return x.name === n; })[0];
        if (c) c.feeRate = v; else draft.channels.push({ name: n, kind: 'OTA', feeRate: v });
        render(el, ctx);
      };
    });
    el.querySelectorAll('[data-regch]').forEach(function (b) {
      b.onclick = function () {
        readForm(el, draft);
        var n = b.getAttribute('data-regch');
        draft.channels.push({ name: n, kind: /直販|直接|自社|direct/i.test(n) ? '直販' : 'OTA', feeRate: 0 });
        render(el, ctx);
      };
    });
    el.querySelectorAll('.ch-del').forEach(function (b) {
      b.onclick = function () { b.closest('tr').remove(); };
    });
    el.querySelector('#addCh').onclick = function () { readForm(el, draft); draft.channels.push({ name: '', kind: 'OTA', feeRate: 0 }); render(el, ctx); };
    el.querySelector('#revert').onclick = function () { draft = null; render(el, ctx); ctx.toast('保存前の状態に戻しました'); };
    el.querySelector('#save').onclick = function () {
      readForm(el, draft);
      if (!draft.name.trim()) { ctx.toast('施設名を入れてください', true); return; }
      var dup = S.data.properties.filter(function (x) { return x.name === draft.name && x.id !== draft.id; })[0];
      if (dup) { ctx.toast('同じ名前の施設がすでにあります', true); return; }
      S.upsertProperty(JSON.parse(JSON.stringify(draft)));
      draft = null;
      ctx.toast('保存しました');
      ctx.refresh();
    };
    el.querySelector('#addProp').onclick = function () {
      var np = S.newProperty('新しい施設' + (S.data.properties.length + 1));
      S.upsertProperty(np);
      draft = null;
      ctx.selectProperty(np.id);
      ctx.toast('施設を追加しました。名前などを入れて保存してください');
    };
    var del = el.querySelector('#delProp');
    del.onclick = function () {
      if (del.getAttribute('data-armed')) {
        S.removeProperty(prop.id);
        draft = null;
        ctx.toast('施設と、その予約データを削除しました');
        ctx.refresh();
        return;
      }
      del.setAttribute('data-armed', '1');
      del.textContent = 'もう一度押すと削除（予約データも消えます）';
    };
    function estRow(k, label, v, fmt) {
      if (v == null) return '';
      var same = String(p[k]) === String(v);
      return '<tr><th>' + label + '</th><td>' + U.esc(fmt(v)) + '</td><td>' +
        (same ? '<span class="muted small">設定と一致</span>' : '<button type="button" class="btn small" data-est="' + k + '">反映</button>') + '</td></tr>';
    }
  }

  function chRow(c) {
    return '<tr class="ch-row"><td><input class="ch-name" value="' + U.esc(c.name) + '"></td>' +
      '<td><select class="ch-kind"><option' + (c.kind === 'OTA' ? ' selected' : '') + '>OTA</option><option' + (c.kind === '直販' ? ' selected' : '') + '>直販</option></select></td>' +
      '<td><input class="ch-fee" type="number" step="0.1" value="' + U.esc(c.feeRate) + '"></td>' +
      '<td><input class="ch-markup" type="number" step="0.01" value="' + U.esc(c.markup || 1) + '"></td>' +
      '<td class="c"><input class="ch-dc" type="checkbox"' + (c.discountCleaning ? ' checked' : '') + '></td>' +
      '<td class="c"><input class="ch-tbl" type="checkbox"' + (c.inTable !== false ? ' checked' : '') + '></td>' +
      '<td><button type="button" class="btn small ghost ch-del edit-only">削除</button></td></tr>';
  }

  MD.views.master = {
    title: '施設の設定', render: render,
    reset: function () { draft = null; } // ほかの人の変更を取り込んだら、古い下書きは捨てる
  };
})(window);
