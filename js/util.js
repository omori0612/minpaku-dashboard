/* 共通の小さな道具（日付・数値・CSV） */
(function (root) {
  'use strict';

  var U = {};

  /* ---------- 日付（すべて 'YYYY-MM-DD' の文字列で扱う） ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  U.ymd = function (d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  };
  U.today = function () { return U.ymd(new Date()); };
  U.parse = function (s) {
    var p = s.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  };
  U.addDays = function (s, n) {
    var d = U.parse(s);
    d.setDate(d.getDate() + n);
    return U.ymd(d);
  };
  U.diffDays = function (a, b) { // b - a（日数）
    return Math.round((U.parse(b) - U.parse(a)) / 86400000);
  };
  U.monthKey = function (s) { return s.slice(0, 7); }; // 'YYYY-MM'
  U.addMonths = function (key, n) {
    var y = +key.slice(0, 4), m = +key.slice(5, 7) - 1 + n;
    y += Math.floor(m / 12);
    m = ((m % 12) + 12) % 12;
    return y + '-' + pad(m + 1);
  };
  U.daysInMonth = function (key) {
    return new Date(+key.slice(0, 4), +key.slice(5, 7), 0).getDate();
  };
  U.monthLabel = function (key) { return (+key.slice(5, 7)) + '月'; };
  U.monthLabelY = function (key) { return key.slice(0, 4) + '年' + (+key.slice(5, 7)) + '月'; };
  U.weekday = function (s) { return U.parse(s).getDay(); }; // 0=日
  U.WEEK = ['日', '月', '火', '水', '木', '金', '土'];

  /* 年度：開始月 startMonth（1〜12）。基準日を含む年度の最初の月キーを返す */
  U.fyStart = function (dateStr, startMonth) {
    var y = +dateStr.slice(0, 4), m = +dateStr.slice(5, 7);
    if (m < startMonth) y -= 1;
    return y + '-' + pad(startMonth);
  };
  U.fyMonths = function (startKey) {
    var out = [];
    for (var i = 0; i < 12; i++) out.push(U.addMonths(startKey, i));
    return out;
  };
  U.fyLabel = function (startKey) {
    return startKey.slice(0, 4) + '年度';
  };

  /* いろいろな書き方の日付を 'YYYY-MM-DD' にそろえる。読めなければ '' */
  U.normDate = function (v) {
    if (v == null) return '';
    var s = String(v).trim();
    if (!s) return '';
    var m = s.match(/(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/);
    if (m) return m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]);
    m = s.match(/^(\d{8})/);
    if (m) return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); // MM/DD/YYYY
    if (m) return m[3] + '-' + pad(+m[1]) + '-' + pad(+m[2]);
    return '';
  };

  /* '¥12,300' や '12300円' を数値に。読めなければ 0 */
  U.num = function (v) {
    if (v == null) return 0;
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = String(v).replace(/[¥￥,，円\s]/g, '').replace(/[０-９．－]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    });
    var n = parseFloat(s);
    return isFinite(n) ? n : 0;
  };

  /* ---------- 表示用の整形 ---------- */
  U.yen = function (n) {
    if (n == null || !isFinite(n)) return '—';
    return '¥' + Math.round(n).toLocaleString('ja-JP');
  };
  U.man = function (n) { // 万円表記
    if (n == null || !isFinite(n)) return '—';
    if (Math.abs(n) >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万円';
    return Math.round(n).toLocaleString('ja-JP') + '円';
  };
  U.int = function (n) {
    if (n == null || !isFinite(n)) return '—';
    return Math.round(n).toLocaleString('ja-JP');
  };
  U.pct = function (r, digits) {
    if (r == null || !isFinite(r)) return '—';
    return (r * 100).toFixed(digits == null ? 1 : digits) + '%';
  };
  U.signed = function (n, fmt) {
    if (n == null || !isFinite(n)) return '—';
    var f = fmt || U.int;
    return (n > 0 ? '+' : n < 0 ? '−' : '±') + f(Math.abs(n));
  };

  /* HTML に入れる文字は必ずこれを通す */
  U.esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  /* ---------- CSV ---------- */
  /* ダブルクォート・改行入りの値にも対応した CSV 読み取り。2次元配列を返す */
  U.parseCSV = function (text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var rows = [], row = [], field = '', i = 0, q = false, c;
    var sep = detectSep(text);
    while (i < text.length) {
      c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          q = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"') { q = true; i++; continue; }
      if (c === sep) { row.push(field); field = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += c; i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
  };
  function detectSep(text) {
    var first = text.split('\n')[0] || '';
    var tabs = (first.match(/\t/g) || []).length;
    var commas = (first.match(/,/g) || []).length;
    return tabs > commas ? '\t' : ',';
  }

  U.toCSV = function (rows) {
    return rows.map(function (r) {
      return r.map(function (v) {
        var s = String(v == null ? '' : v);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n');
  };

  /* 文字コードを自動判定して読む（UTF-8 でなければ Shift_JIS とみなす） */
  U.decode = function (buf) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch (e) {
      return new TextDecoder('shift_jis').decode(buf);
    }
  };

  U.median = function (arr) {
    if (!arr.length) return null;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var h = Math.floor(a.length / 2);
    return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
  };

  root.MD = root.MD || {};
  root.MD.U = U;
})(typeof window !== 'undefined' ? window : globalThis);
