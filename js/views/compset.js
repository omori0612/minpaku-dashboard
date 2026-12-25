/* 競合料金：近くの競合物件の料金を記録して、自社と比べる */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, C = MD.C, S = MD.S;
  MD.views = MD.views || {};
  var historyStay = null;

  function comps(prop) { return S.data.comps.filter(function (c) { return c.propId === prop.id; }); }
  function prices(prop) { return S.data.compPrices.filter(function (p) { return p.propId === prop.id; }); }

  /* 集める日の計画：土曜（8週）、祝前日、平日（当月〜翌々月の月〜木から3日ずつ） */
  function targetDates(today) {
    var out = {}, d, i;
    var sat = U.addDays(today, (6 - U.weekday(today) + 7) % 7 || 7);
    for (i = 0; i < 8; i++) out[U.addDays(sat, i * 7)] = '土曜';
    var end = U.addDays(today, 90);
    for (d = U.addDays(today, 1); d <= end; d = U.addDays(d, 1)) {
      var next = U.addDays(d, 1);
      if (U.holidayName(next) && U.weekday(d) !== 6 && !U.holidayName(d)) out[d] = '祝前日';
    }
    for (var m = 0; m < 3; m++) {
      var mk = U.addMonths(U.monthKey(today), m);
      var cands = [];
      for (var day = 1; day <= U.daysInMonth(mk); day++) {
        var ds = mk + '-' + (day < 10 ? '0' : '') + day, wd = U.weekday(ds);
        if (ds <= today || wd < 1 || wd > 4 || U.holidayName(ds) || U.holidayName(U.addDays(ds, 1))) continue;
        cands.push(ds);
      }
      // 同じ月なら毎回同じ日を選ぶ（月の番号から決まる並び）
      var seed = +mk.replace('-', '');
      cands.sort(function (a, b) { return ((+a.slice(8) * 7919 + seed) % 97) - ((+b.slice(8) * 7919 + seed) % 97); });
      cands.slice(0, 3).forEach(function (x) { if (!out[x]) out[x] = '平日'; });
    }
    return out;
  }

  function promptText(prop, list, dates) {
    var ds = Object.keys(dates).sort();
    var guests = prop.capacity || 2;
    return '次のAirbnbの物件について、指定した宿泊日の料金を調べて、CSV形式で教えてください。\n\n' +
      '【条件】1泊・大人' + guests + '名・ゲスト画面に出る総額（清掃費・サービス料込み）\n' +
      '【宿泊日】' + ds.join(', ') + '\n' +
      '【物件】\n' + list.map(function (c) { return '- ' + (c.name || '（名前未入力）') + ' ' + c.url; }).join('\n') + '\n\n' +
      '【出力】ヘッダーなしで1行1件、「宿泊日,物件のURL,総額,割引前の総額,満室」の順。割引がなければ割引前は空欄、予約できない日は満室に「満室」と書き、総額は空欄にしてください。\n' +
      '例：2027-01-16,https://www.airbnb.jp/rooms/123,58000,,\n';
  }

  function render(el, ctx) {
    var prop = ctx.prop, today = U.today();
    var cs = comps(prop), ps = prices(prop);
    var rates = S.data.rates[prop.id] || {};

    // 最新の値（宿泊日×物件）と、ひとつ前の値
    var latest = {}, prevVal = {};
    ps.slice().sort(function (a, b) { return a.collected < b.collected ? -1 : 1; }).forEach(function (p) {
      var k = p.stay + '|' + p.compId;
      if (latest[k]) prevVal[k] = latest[k];
      latest[k] = p;
    });
    var stays = {};
    ps.forEach(function (p) { if (p.stay >= today) stays[p.stay] = true; });
    var stayList = Object.keys(stays).sort().slice(0, 40);
    var med = MD.compMedian(prop);

    var html = '';
    // 1. 比較表
    html += '<section class="card"><h2>宿泊日ごとの比較</h2>';
    if (!stayList.length) {
      html += '<p class="muted">まだ料金の記録がありません。下の「集める物件」に競合を登録して、「料金を入れる」から記録してください。</p>';
    } else {
      var own = cs.filter(function (c) { return c.kind === '自施設'; })[0];
      html += '<p class="muted small">金額は1泊の総額（清掃費・手数料込み、万円）。▲▼は前回の収集からの変化、「割」は割引中、「満」は満室。中央値は「競合」だけで計算します（「参考」は除く）。</p>' +
        '<div class="table-wrap"><table class="grid compact comptable"><thead><tr><th>物件</th>' +
        stayList.map(function (d) {
          var wd = U.weekday(d), hol = U.holidayName(d);
          return '<th class="num ' + (wd === 0 || hol ? 'sun' : wd === 6 ? 'sat' : '') + '"><a href="#" data-hist="' + d + '">' + d.slice(5).replace('-', '/') + '<br>' + U.WEEK[wd] + '</a></th>';
        }).join('') + '</tr></thead><tbody>';
      html += '<tr class="own"><th>自社の設定料金<br><small class="muted">素泊＋清掃費</small></th>' + stayList.map(function (d) {
        var r = rates[d];
        return '<td class="num">' + (r && r.rate ? man(r.rate + (prop.cleaningFee || 0)) : '') + '</td>';
      }).join('') + '</tr>';
      if (own) html += compRow(own, true);
      cs.filter(function (c) { return c.kind !== '自施設'; }).forEach(function (c) { html += compRow(c); });
      html += '<tr class="med"><th>競合の中央値</th>' + stayList.map(function (d) { return '<td class="num">' + (med[d] ? man(med[d]) : '') + '</td>'; }).join('') + '</tr>';
      html += '<tr><th>自社 ÷ 中央値</th>' + stayList.map(function (d) {
        var r = rates[d];
        if (!r || !r.rate || !med[d]) return '<td></td>';
        var x = (r.rate + (prop.cleaningFee || 0)) / med[d];
        return '<td class="num ' + (x > 1.15 ? 'bad' : x < 0.9 ? 'up' : '') + '">' + Math.round(x * 100) + '%</td>';
      }).join('') + '</tr>';
      html += '</tbody></table></div>';
    }
    html += '</section>';

    // 2. 履歴
    if (historyStay) {
      var hs = ps.filter(function (p) { return p.stay === historyStay; }).sort(function (a, b) { return a.collected < b.collected ? -1 : 1; });
      var cols = {};
      hs.forEach(function (p) { cols[p.collected] = true; });
      var colList = Object.keys(cols).sort();
      html += '<section class="card"><div class="toolbar"><h2 style="margin:0">' + historyStay + ' の料金の動き</h2><button type="button" class="btn small ghost" id="closeHist">閉じる</button></div>' +
        '<div class="table-wrap"><table class="grid compact"><thead><tr><th>物件</th>' + colList.map(function (c) { return '<th class="num">' + c.slice(5).replace('-', '/') + ' 収集</th>'; }).join('') + '</tr></thead><tbody>' +
        cs.map(function (c) {
          return '<tr><th>' + U.esc(c.name || c.url) + '</th>' + colList.map(function (col) {
            var p = hs.filter(function (x) { return x.compId === c.id && x.collected === col; })[0];
            return '<td class="num">' + (p ? (p.full ? '満室' : man(p.total)) : '') + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody></table></div></section>';
    }

    // 3. 料金を入れる
    html += '<section class="card edit-only"><h2>料金を入れる</h2>' + (cs.length ? '' : '<p class="muted">先に下の「集める物件」で物件を登録してください。</p>') +
      '<div class="form-grid">' +
      '<label class="form-row"><span>宿泊日</span><input type="date" id="pStay" value="' + U.esc(Object.keys(targetDates(today)).sort()[0] || today) + '"></label>' +
      '<label class="form-row"><span>物件</span><select id="pComp">' + cs.map(function (c) { return '<option value="' + c.id + '">' + U.esc(c.name || c.url) + '（' + c.kind + '）</option>'; }).join('') + '</select></label>' +
      '<label class="form-row"><span>総額（円）</span><input type="number" id="pTotal"></label>' +
      '<label class="form-row"><span>割引前の総額（割引中のときだけ）</span><input type="number" id="pBefore"></label>' +
      '<label class="form-row check"><input type="checkbox" id="pFull"> <span>満室（予約できない）</span></label>' +
      '</div><p><button type="button" class="btn primary" id="pAdd"' + (cs.length ? '' : ' disabled') + '>記録する</button></p>' +
      '<details><summary>まとめて貼り付ける（Claudeの回答など）</summary>' +
      '<p class="muted small">1行1件で「宿泊日,物件のURL（または名前）,総額,割引前の総額,満室」の形で貼り付けてください。同じ日に同じ物件を入れ直しても、過去の記録は消えずに履歴として残ります。</p>' +
      '<textarea id="paste" rows="5" style="width:100%" placeholder="2027-01-16,https://www.airbnb.jp/rooms/123,58000,,"></textarea>' +
      '<p><button type="button" class="btn" id="pasteAdd">貼り付けた内容を記録</button></p></details></section>';

    // 4. 集める計画
    var collectList = cs.filter(function (c) { return c.collect !== false; });
    var dates = targetDates(today);
    var dKeys = Object.keys(dates).sort();
    var cnt = { '土曜': 0, '祝前日': 0, '平日': 0 };
    dKeys.forEach(function (d) { cnt[dates[d]]++; });
    var pages = dKeys.length * collectList.length;
    html += '<section class="card edit-only"><h2>競合料金を集める</h2>' +
      '<p>今回の計画：宿泊日 <b>' + dKeys.length + '日</b>（土曜 ' + cnt['土曜'] + '・祝前日 ' + cnt['祝前日'] + '・平日 ' + cnt['平日'] + '）× 物件 <b>' + collectList.length + '件</b> ＝ ' + pages + 'ページ（1ページ約5秒として約' + Math.ceil(pages * 5 / 60) + '分）</p>' +
      '<p class="muted small">平日は当月〜翌々月の月〜木から3日ずつ選びます（祝日・祝前日は除く。同じ月なら毎回同じ日）。「Claudeで集める」を押すとClaudeが開き、依頼文が入ります。返ってきたCSVを上の「まとめて貼り付ける」に貼ってください。</p>' +
      '<p><button type="button" class="btn primary" id="askClaude"' + (collectList.length ? '' : ' disabled') + '>Claudeで集める</button> ' +
      '<button type="button" class="btn" id="copyPrompt"' + (collectList.length ? '' : ' disabled') + '>依頼文をコピー</button></p>' +
      '<details><summary>宿泊日の一覧</summary><p class="small">' + dKeys.map(function (d) { return d.slice(5).replace('-', '/') + '（' + U.WEEK[U.weekday(d)] + '・' + dates[d] + '）'; }).join('、') + '</p></details></section>';

    // 5. 集める物件
    html += '<section class="card"><h2>集める物件</h2>' +
      '<div class="edit-only"><div class="form-grid"><label class="form-row"><span>AirbnbのURL</span><input id="cUrl" placeholder="https://www.airbnb.jp/rooms/..."></label>' +
      '<label class="form-row"><span>名前（空でもOK）</span><input id="cName"></label>' +
      '<label class="form-row"><span>区分</span><select id="cKind"><option>競合</option><option>参考</option><option>自施設</option></select></label></div>' +
      '<p><button type="button" class="btn" id="cAdd">＋ 追加</button></p></div>';
    if (cs.length) {
      html += '<div class="table-wrap"><table class="grid compact"><thead><tr><th>名前</th><th>区分</th><th>集める</th><th class="num">寝室</th><th class="num">評価</th><th class="num">レビュー数</th><th>メモ</th><th></th></tr></thead><tbody>' +
        cs.map(function (c) {
          return '<tr data-cid="' + c.id + '"><td><input class="c-name" value="' + U.esc(c.name) + '"><div class="small"><a href="' + safeUrl(c.url) + '" target="_blank" rel="noopener">' + U.esc(shortUrl(c.url)) + '</a></div></td>' +
            '<td><select class="c-kind">' + ['競合', '参考', '自施設'].map(function (k) { return '<option' + (k === c.kind ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></td>' +
            '<td class="c"><input type="checkbox" class="c-collect"' + (c.collect !== false ? ' checked' : '') + '></td>' +
            '<td><input class="c-bed num-in" type="number" value="' + U.esc(c.bedrooms || '') + '"></td>' +
            '<td><input class="c-rating num-in" type="number" step="0.01" value="' + U.esc(c.rating || '') + '"></td>' +
            '<td><input class="c-reviews num-in" type="number" value="' + U.esc(c.reviews || '') + '"></td>' +
            '<td><input class="c-memo" value="' + U.esc(c.memo) + '"></td>' +
            '<td><button type="button" class="btn small ghost danger edit-only" data-cdel="' + c.id + '">削除</button></td></tr>';
        }).join('') + '</tbody></table></div><p><button type="button" class="btn primary edit-only" id="cSave">物件の一覧を保存</button></p>';
    }
    html += '</section>';
    el.innerHTML = html;
    if (!S.canEdit()) el.querySelectorAll('input, select, textarea').forEach(function (x) { x.disabled = true; });

    // --- 操作 ---
    el.querySelectorAll('[data-hist]').forEach(function (a) {
      a.onclick = function (e) { e.preventDefault(); historyStay = a.getAttribute('data-hist'); render(el, ctx); };
    });
    var ch = el.querySelector('#closeHist');
    if (ch) ch.onclick = function () { historyStay = null; render(el, ctx); };

    el.querySelector('#pAdd').onclick = function () {
      var stay = el.querySelector('#pStay').value, compId = el.querySelector('#pComp').value;
      var total = +el.querySelector('#pTotal').value || 0, before = +el.querySelector('#pBefore').value || 0;
      var full = el.querySelector('#pFull').checked;
      if (!stay || !compId || (!total && !full)) { ctx.toast('宿泊日・物件・総額（または満室）を入れてください', true); return; }
      S.data.compPrices.push({ propId: prop.id, compId: compId, stay: stay, collected: today, total: full ? 0 : total, before: before, full: full });
      S.save(); ctx.toast('記録しました'); render(el, ctx);
    };
    el.querySelector('#pasteAdd').onclick = function () {
      var rows = U.parseCSV(el.querySelector('#paste').value || ''), ok = 0, ng = 0;
      rows.forEach(function (r) {
        var stay = U.normDate(r[0]), key = String(r[1] || '').trim();
        var c = cs.filter(function (x) { return key && (x.url === key || sameRoom(x.url, key) || x.name === key); })[0];
        if (!stay || !c) { ng++; return; }
        var full = /満/.test(String(r[4] || '')) || (!U.num(r[2]) && /満/.test(String(r[2] || '')));
        S.data.compPrices.push({ propId: prop.id, compId: c.id, stay: stay, collected: today, total: full ? 0 : U.num(r[2]), before: U.num(r[3]), full: full });
        ok++;
      });
      S.save();
      ctx.toast(ok + '件を記録しました' + (ng ? '（' + ng + '行は日付か物件が読めず飛ばしました）' : ''), ng > 0 && !ok);
      render(el, ctx);
    };
    var prompt = function () { return promptText(prop, collectList, dates); };
    el.querySelector('#askClaude').onclick = function () {
      window.open('https://claude.ai/new?q=' + encodeURIComponent(prompt()), '_blank', 'noopener');
    };
    el.querySelector('#copyPrompt').onclick = function () { MD.copyText(prompt(), ctx); };

    el.querySelector('#cAdd').onclick = function () {
      var url = el.querySelector('#cUrl').value.trim();
      if (!/^https:\/\//.test(url)) { ctx.toast('https:// から始まるURLを入れてください', true); return; }
      S.data.comps.push({ id: S.uid('c'), propId: prop.id, url: url, name: el.querySelector('#cName').value.trim(), kind: el.querySelector('#cKind').value, collect: true, memo: '' });
      S.save(); ctx.toast('追加しました'); render(el, ctx);
    };
    var cSave = el.querySelector('#cSave');
    if (cSave) cSave.onclick = function () {
      el.querySelectorAll('[data-cid]').forEach(function (tr) {
        var c = S.data.comps.filter(function (x) { return x.id === tr.getAttribute('data-cid'); })[0];
        if (!c) return;
        c.name = tr.querySelector('.c-name').value.trim();
        c.kind = tr.querySelector('.c-kind').value;
        c.collect = tr.querySelector('.c-collect').checked;
        c.bedrooms = +tr.querySelector('.c-bed').value || 0;
        c.rating = +tr.querySelector('.c-rating').value || 0;
        c.reviews = +tr.querySelector('.c-reviews').value || 0;
        c.memo = tr.querySelector('.c-memo').value;
      });
      S.save(); ctx.toast('保存しました'); render(el, ctx);
    };
    el.querySelectorAll('[data-cdel]').forEach(function (b) {
      b.onclick = function () {
        if (!b.getAttribute('data-armed')) { b.setAttribute('data-armed', '1'); b.textContent = 'もう一度押すと削除'; return; }
        var id = b.getAttribute('data-cdel');
        S.data.comps = S.data.comps.filter(function (c) { return c.id !== id; });
        S.data.compPrices = S.data.compPrices.filter(function (p) { return p.compId !== id; });
        S.save(); ctx.toast('物件と、その料金の記録を削除しました'); render(el, ctx);
      };
    });

    function compRow(c, isOwn) {
      return '<tr class="' + (isOwn ? 'own' : c.kind === '参考' ? 'ref' : '') + '"><th><a href="' + safeUrl(c.url) + '" target="_blank" rel="noopener">' + U.esc(c.name || shortUrl(c.url)) + '</a>' +
        '<div class="small muted">' + (isOwn ? '自社のAirbnb掲載額' : c.kind) + (c.bedrooms ? ' ・ 寝室' + c.bedrooms : '') + (c.rating ? ' ・ ★' + c.rating : '') + (c.reviews ? '（' + c.reviews + '）' : '') + '</div></th>' +
        stayList.map(function (d) {
          var p = latest[d + '|' + c.id], q = prevVal[d + '|' + c.id];
          if (!p) return '<td class="num muted small">未収集</td>';
          if (p.full) return '<td class="num"><span class="tag-full">満</span></td>';
          var arrow = q && !q.full && q.total ? (p.total > q.total ? ' <small class="bad">▲</small>' : p.total < q.total ? ' <small class="up">▼</small>' : '') : '';
          return '<td class="num" title="収集日 ' + p.collected + (p.before ? '／割引前 ' + U.yen(p.before) : '') + '">' + man(p.total) + arrow + (p.before ? ' <span class="tag-disc">割</span>' : '') + '</td>';
        }).join('') + '</tr>';
    }
  }

  function man(v) { return v ? (v / 10000).toFixed(1) : ''; }
  function shortUrl(u) { return String(u || '').replace(/^https?:\/\/(www\.)?/, '').slice(0, 40); }
  function safeUrl(u) { return /^https:\/\//.test(u || '') ? U.esc(u) : '#'; }
  function roomId(u) { var m = String(u).match(/rooms\/(\d+)/); return m ? m[1] : null; }
  function sameRoom(a, b) { var x = roomId(a), y = roomId(b); return x && x === y; }

  MD.views.compset = { title: '競合料金', render: render };
})(window);
