/* レートカレンダー（今の料金）と 料金案（来期の下書き）
 * どちらも「料金ランクを選んで日付を塗る」操作で入力します。 */
(function (root) {
  'use strict';
  var MD = root.MD, U = MD.U, C = MD.C, S = MD.S;
  MD.views = MD.views || {};

  function make(layer) {
    var isPlan = layer === 'plans';
    var st = { start: null, rank: null, minStay: 1, erase: false, pending: {}, propId: null };

    function store(prop) { return (S.data[layer][prop.id] = S.data[layer][prop.id] || {}); }
    function value(prop, ds) {
      if (Object.prototype.hasOwnProperty.call(st.pending, ds)) return st.pending[ds];
      return store(prop)[ds] || null;
    }
    function same(a, b) {
      if (!a && !b) return true;
      if (!a || !b) return false;
      return a.rate === b.rate && (a.minStay || 1) === (b.minStay || 1);
    }

    function render(el, ctx) {
      var prop = ctx.prop, asOf = ctx.asOf, today = U.today();
      if (st.propId !== prop.id) { st = { start: null, rank: null, minStay: 1, erase: false, pending: {}, propId: prop.id }; }
      // 表示は12ヶ月分。今の料金は今月から、料金案は来期（次の年度）の最初の月から
      if (!st.start) st.start = isPlan ? U.addMonths(U.fyStart(today, prop.fyStartMonth || 4), 12) : U.monthKey(today);
      var endMonth = U.addMonths(st.start, 11);
      var ranks = C.rateRanks(prop);
      if (!ranks.length) {
        el.innerHTML = '<div class="card empty"><p>料金の<b>下限</b>と<b>上限</b>がまだ設定されていません。</p><p><a class="btn primary" href="#master">施設の設定で入れる</a></p></div>';
        return;
      }
      if (st.rank == null) st.rank = prop.standard && ranks.indexOf(prop.standard) >= 0 ? prop.standard : ranks[Math.floor(ranks.length / 2)];

      var nmap = C.nightMap(prop, ctx.bookings, asOf);
      var rooms = Math.max(1, prop.rooms || 1);
      var cur = S.data.rates[prop.id] || {};
      var comp = isPlan ? compMedian(prop) : {};
      var pendingCount = Object.keys(st.pending).length;

      var html = '<section class="card">' +
        '<p class="muted small">' + (isPlan
          ? '来期の料金の<b>下書き</b>を作る画面です。今の料金（レートカレンダー）とは別に保存されます。各日の「今」は今の料金（違う日だけ）、「競」は競合料金の中央値との比較、「前」は前年同曜日の料金（売れた日は売値）です。'
          : 'いまチャネルマネージャー（AirHostなど）に入れている料金を、ここに写しておく画面です。Beds24の日別価格のCSVは「データ取込」から入れられます。料金ランクを選んで日付をクリック・ドラッグすると塗れます。曜日の見出しを押すと、その月の同じ曜日をまとめて塗れます。') + '</p>' +
        '<div class="palette edit-only">' + ranks.map(function (r) {
          return '<button type="button" class="rank' + (!st.erase && r === st.rank ? ' on' : '') + '" data-rank="' + r + '" style="background:' + C.rateColor(prop, r) + '">' + fmtK(r) + '</button>';
        }).join('') +
        '<button type="button" class="rank erase' + (st.erase ? ' on' : '') + '" data-erase="1">消す</button></div>' +
        '<div class="toolbar edit-only"><div>最低泊数 <span class="seg">' + [1, 2, 3].map(function (n) {
          return '<button type="button" data-min="' + n + '" class="' + (st.minStay === n ? 'on' : '') + '">' + (n === 1 ? '制限なし' : n + '泊') + '</button>';
        }).join('') + '</span></div>' + channelPreview(prop, st.erase ? null : st.rank) + '</div>' +
        '<div class="toolbar"><div class="seg"><button type="button" data-shift="-12">‹ 前の12ヶ月</button><button type="button" class="on">' + U.monthLabelY(st.start) + '〜' + U.monthLabelY(endMonth) + '</button><button type="button" data-shift="12">次の12ヶ月 ›</button></div>' +
        '<div class="edit-only">' + (pendingCount ? '<b class="warn-text">未保存 ' + pendingCount + '日</b> ' : '<span class="muted small">変更はありません</span> ') +
        (isPlan ? '<button type="button" class="btn small" id="copyCur">今の料金を下書きにコピー</button> ' : '') +
        '<button type="button" class="btn" id="undo"' + (pendingCount ? '' : ' disabled') + '>取り消す</button> ' +
        '<button type="button" class="btn primary" id="save"' + (pendingCount ? '' : ' disabled') + '>保存する</button></div></div>';

      html += '<div class="rcal-wrap">';
      for (var mi = 0; mi < 12; mi++) {
        html += month(prop, U.addMonths(st.start, mi), nmap, rooms, cur, comp, today);
      }
      html += '</div></section>';

      if (isPlan) html += changeList(prop, nmap, rooms, today);
      el.innerHTML = html;
      bind(el, ctx, nmap, rooms, today);
    }

    function paintable(prop, ds, nmap, rooms, today) {
      if (ds < today) return false;
      if (prop.openDate && ds < prop.openDate) return false;
      return (nmap[ds] || []).length < rooms;
    }

    function month(prop, mk, nmap, rooms, cur, comp, today) {
      var days = U.daysInMonth(mk), first = U.weekday(mk + '-01');
      var unset = 0, sum = 0, n = 0;
      var cells = '';
      for (var i = 0; i < first; i++) cells += '<span></span>';
      for (var d = 1; d <= days; d++) {
        var ds = mk + '-' + (d < 10 ? '0' : '') + d;
        var wd = U.weekday(ds);
        var v = value(prop, ds);
        var booked = nmap[ds] || [];
        var full = booked.length >= rooms;
        var can = paintable(prop, ds, nmap, rooms, today);
        if (v && v.rate) { sum += v.rate; n++; } else if (can) unset++;
        var hol = U.holidayName(ds);
        var cls = 'rc' + (wd === 0 || hol ? ' sun' : wd === 6 ? ' sat' : '') + (can ? (S.canEdit() ? ' can' : '') : ' lock') + (full ? ' full' : '') +
          (Object.prototype.hasOwnProperty.call(st.pending, ds) ? ' dirty' : '');
        var style = v && v.rate && !full ? ' style="background:' + C.rateColor(prop, v.rate) + '"' : '';
        var inner = '<b>' + d + '</b>';
        if (full) {
          var sold = booked.reduce(function (a, x) { return a + x.room; }, 0) / booked.length;
          inner += '<i>' + fmtK(sold) + '</i><em>売</em>';
        } else if (v && v.rate) {
          inner += '<i>' + fmtK(v.rate) + '</i>' + (v.minStay > 1 ? '<em>' + v.minStay + '泊〜</em>' : '');
        }
        var title = ds + '（' + U.WEEK[wd] + '）' + (hol ? ' ' + hol : '');
        if (full) title += '\n予約済み';
        if (isPlan && !full) {
          var c = cur[ds];
          if (c && c.rate && (!v || v.rate !== c.rate)) inner += '<u class="k-now">今' + fmtK(c.rate) + '</u>';
          var cm = comp[ds];
          if (cm && v && v.rate) {
            var ratio = (v.rate + (prop.cleaningFee || 0)) / cm;
            inner += '<u class="k-comp ' + (ratio > 1.15 ? 'hi' : ratio < 0.9 ? 'lo' : '') + '">競' + Math.round(ratio * 100) + '%</u>';
            title += '\n競合中央値 ' + U.yen(cm) + '（自社は' + Math.round(ratio * 100) + '%）';
          }
          var lyDs = U.addDays(ds, -364), lyB = nmap[lyDs] || [], lyR = cur[lyDs];
          var lyV = lyB.length ? lyB[0].room : (lyR && lyR.rate);
          if (lyV) { inner += '<u class="k-ly">前' + fmtK(lyV) + '</u>'; title += '\n前年同曜日 ' + U.yen(lyV) + (lyB.length ? '（売れた）' : ''); }
        } else if (!isPlan && !full) {
          var pl = (S.data.plans[prop.id] || {})[ds];
          if (pl && pl.rate && (!v || pl.rate !== v.rate)) { inner += '<u class="k-plan">案</u>'; title += '\n料金案 ' + U.yen(pl.rate); }
        }
        cells += '<span class="' + cls + '"' + style + ' data-d="' + ds + '" title="' + U.esc(title) + '">' + inner + '</span>';
      }
      return '<div class="rcal"><div class="mcal-head"><b>' + U.monthLabelY(mk) + '</b><span class="small muted">' +
        (n ? '平均 ' + U.yen(sum / n) : '') + (unset ? ' ・ 未設定 ' + unset + '日' : '') + '</span></div>' +
        '<div class="rcal-grid">' + U.WEEK.map(function (w, i) {
          return '<span class="wd' + (i === 0 ? ' sun' : i === 6 ? ' sat' : '') + '" data-wd="' + i + '" data-m="' + mk + '" title="この月の' + w + '曜日をまとめて塗る">' + w + '</span>';
        }).join('') + cells + '</div></div>';
    }

    function channelPreview(prop, rate) {
      if (!rate) return '<div class="muted small">消すモード：塗った日の料金を消します</div>';
      var chs = prop.channels && prop.channels.length ? prop.channels : [{ name: '直販', feeRate: 0, markup: 1 }];
      return '<div class="small">' + fmtK(rate) + 'のとき：' + chs.map(function (c) {
        var p = C.priceFor(prop, c, rate, 0);
        return '<span class="pv"><b>' + U.esc(c.name) + '</b> 販売 ' + U.yen(p.gross) + ' / 手残り <span class="' + (p.net < 0 ? 'bad' : '') + '">' + U.yen(p.net) + '</span></span>';
      }).join(' ') + '</div>';
    }

    /* 料金案：今の料金と違う日を「同じ料金が続く期間」にまとめる */
    function periods(prop, nmap, rooms, today) {
      var plan = S.data.plans[prop.id] || {}, cur = S.data.rates[prop.id] || {};
      var days = Object.keys(plan).filter(function (d) {
        return d >= today && plan[d] && plan[d].rate && paintable(prop, d, nmap, rooms, today) && !same(plan[d], cur[d]);
      }).sort();
      var out = [];
      days.forEach(function (d) {
        var last = out[out.length - 1];
        if (last && U.addDays(last.to, 1) === d && same(plan[d], plan[last.to]) && (cur[d] && cur[d].rate) === last.curRate) {
          last.to = d; last.days.push(d);
        } else {
          out.push({ from: d, to: d, days: [d], rate: plan[d].rate, minStay: plan[d].minStay || 1, curRate: cur[d] && cur[d].rate });
        }
      });
      return out;
    }

    function changeList(prop, nmap, rooms, today) {
      var ps = periods(prop, nmap, rooms, today);
      var html = '<section class="card"><h2>チャネルマネージャーに入れる変更</h2>' +
        '<p class="muted small">保存済みの下書きのうち、今の料金と違う日（空いている先の日だけ）を、同じ料金が続く期間ごとにまとめています。AirHostなどに入れたら「入れた」を押すと、今の料金（レートカレンダー）にも反映されます。</p>';
      if (!ps.length) return html + '<p class="muted">今の料金と違う日はありません。</p></section>';
      html += '<p><button type="button" class="btn small" id="copyList">一覧をコピー</button> <button type="button" class="btn small edit-only" id="applyAll">全部入れた</button></p>' +
        '<div class="table-wrap"><table class="grid compact"><thead><tr><th>期間</th><th class="num">日数</th><th class="num">案</th><th>最低泊数</th><th class="num">今の料金</th><th></th></tr></thead><tbody>' +
        ps.map(function (p, i) {
          return '<tr><td>' + periodLabel(p) + '</td><td class="num">' + p.days.length + '</td><td class="num"><b>' + U.yen(p.rate) + '</b></td><td>' + (p.minStay > 1 ? p.minStay + '泊' : 'なし') + '</td>' +
            '<td class="num muted">' + (p.curRate ? U.yen(p.curRate) : '未設定') + '</td><td><button type="button" class="btn small edit-only" data-apply="' + i + '">入れた</button></td></tr>';
        }).join('') + '</tbody></table></div></section>';
      return html;
    }
    function periodLabel(p) {
      var f = p.from.slice(5).replace('-', '/'), t = p.to.slice(5).replace('-', '/');
      return p.from.slice(0, 4) + ' ' + f + (p.from === p.to ? '' : '〜' + t);
    }

    function bind(el, ctx, nmap, rooms, today) {
      var prop = ctx.prop;
      el.querySelectorAll('[data-rank]').forEach(function (b) {
        b.onclick = function () { st.rank = +b.getAttribute('data-rank'); st.erase = false; render(el, ctx); };
      });
      el.querySelector('[data-erase]').onclick = function () { st.erase = true; render(el, ctx); };
      el.querySelectorAll('[data-min]').forEach(function (b) {
        b.onclick = function () { st.minStay = +b.getAttribute('data-min'); render(el, ctx); };
      });
      el.querySelectorAll('[data-shift]').forEach(function (b) {
        b.onclick = function () { st.start = U.addMonths(st.start, +b.getAttribute('data-shift')); render(el, ctx); };
      });

      function apply(ds) {
        if (!S.canEdit() || !paintable(prop, ds, nmap, rooms, today)) return false;
        var next = st.erase ? null : { rate: st.rank, minStay: st.minStay };
        var saved = store(prop)[ds] || null;
        if (same(next, saved)) delete st.pending[ds]; else st.pending[ds] = next;
        return true;
      }
      // ドラッグで塗る
      var painting = false;
      var grid = el.querySelector('.rcal-wrap');
      grid.addEventListener('mousedown', function (e) {
        var c = e.target.closest('[data-d]');
        if (!c) return;
        e.preventDefault();
        painting = true;
        if (apply(c.getAttribute('data-d'))) markCell(c);
      });
      grid.addEventListener('mouseover', function (e) {
        if (!painting) return;
        var c = e.target.closest('[data-d]');
        if (c && apply(c.getAttribute('data-d'))) markCell(c);
      });
      var stop = function () { if (painting) { painting = false; render(el, ctx); } };
      if (st.stopFn) document.removeEventListener('mouseup', st.stopFn);
      st.stopFn = stop;
      document.addEventListener('mouseup', stop);
      grid.addEventListener('mouseleave', function () { if (painting) { painting = false; render(el, ctx); } });
      function markCell(c) {
        c.classList.add('dirty');
        c.style.background = st.erase ? '' : C.rateColor(prop, st.rank);
      }
      el.querySelectorAll('[data-wd]').forEach(function (h) {
        h.onclick = function () {
          var wd = +h.getAttribute('data-wd'), mk = h.getAttribute('data-m');
          for (var d = 1; d <= U.daysInMonth(mk); d++) {
            var ds = mk + '-' + (d < 10 ? '0' : '') + d;
            if (U.weekday(ds) === wd) apply(ds);
          }
          render(el, ctx);
        };
      });

      el.querySelector('#undo').onclick = function () { st.pending = {}; render(el, ctx); ctx.toast('保存していない変更を取り消しました'); };
      el.querySelector('#save').onclick = function () {
        var s = store(prop), n = 0;
        Object.keys(st.pending).forEach(function (d) {
          if (st.pending[d]) s[d] = st.pending[d]; else delete s[d];
          n++;
        });
        st.pending = {};
        S.save();
        ctx.toast(n + '日分を保存しました');
        render(el, ctx);
      };
      var copyCur = el.querySelector('#copyCur');
      if (copyCur) copyCur.onclick = function () {
        var cur = S.data.rates[prop.id] || {}, n = 0;
        Object.keys(cur).forEach(function (d) {
          if (U.monthKey(d) < st.start || U.monthKey(d) > U.addMonths(st.start, 11) || !cur[d] || !cur[d].rate) return;
          if (!paintable(prop, d, nmap, rooms, today) || value(prop, d)) return;
          st.pending[d] = { rate: cur[d].rate, minStay: cur[d].minStay || 1 }; n++;
        });
        ctx.toast(n ? n + '日分をコピーしました（まだ保存されていません）' : 'コピーできる日はありませんでした（下書きが空いている日だけコピーします）');
        render(el, ctx);
      };
      if (isPlan) {
        var ps = periods(prop, nmap, rooms, today);
        var applyP = function (p) {
          var rates = (S.data.rates[prop.id] = S.data.rates[prop.id] || {});
          p.days.forEach(function (d) { rates[d] = { rate: p.rate, minStay: p.minStay }; });
        };
        el.querySelectorAll('[data-apply]').forEach(function (b) {
          b.onclick = function () { applyP(ps[+b.getAttribute('data-apply')]); S.save(); ctx.toast('今の料金に反映しました'); render(el, ctx); };
        });
        var all = el.querySelector('#applyAll');
        if (all) all.onclick = function () { ps.forEach(applyP); S.save(); ctx.toast('すべて今の料金に反映しました'); render(el, ctx); };
        var cp = el.querySelector('#copyList');
        if (cp) cp.onclick = function () {
          var text = ps.map(function (p) {
            return periodLabel(p) + '\t' + p.days.length + '日\t' + p.rate + '円\t最低' + (p.minStay > 1 ? p.minStay + '泊' : 'なし') + '\t（今 ' + (p.curRate || '未設定') + '）';
          }).join('\n');
          copyText(text, ctx);
        };
      }
    }

    return {
      title: isPlan ? '料金案（来期）' : 'レートカレンダー',
      render: render,
      isDirty: function () { return Object.keys(st.pending).length > 0; }
    };
  }

  /* 宿泊日ごとの競合料金の中央値（総額）。「参考」と自施設は除く */
  function compMedian(prop) {
    var comps = {};
    S.data.comps.forEach(function (c) { if (c.propId === prop.id && c.kind === '競合') comps[c.id] = true; });
    var latest = {}; // stay|comp → 最新の収集
    S.data.compPrices.forEach(function (p) {
      if (p.propId !== prop.id || !comps[p.compId] || p.full || !p.total) return;
      var k = p.stay + '|' + p.compId;
      if (!latest[k] || latest[k].collected < p.collected) latest[k] = p;
    });
    var by = {};
    Object.keys(latest).forEach(function (k) { var p = latest[k]; (by[p.stay] = by[p.stay] || []).push(p.total); });
    var out = {};
    Object.keys(by).forEach(function (d) { out[d] = U.median(by[d]); });
    return out;
  }
  MD.compMedian = compMedian;

  function copyText(text, ctx) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { ctx.toast('コピーしました'); }, function () { fallback(); });
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); ctx.toast('コピーしました'); } catch (e) { ctx.toast('コピーできませんでした', true); }
      ta.remove();
    }
  }
  MD.copyText = copyText;

  function fmtK(v) {
    if (!v) return '';
    var k = v / 1000;
    return (k >= 100 ? Math.round(k) : Math.round(k * 10) / 10) + 'k';
  }

  MD.views.rates = make('rates');
  MD.views.plan = make('plans');
})(window);
