/* 共有データの分け方。
 * S.data をまるごと1つで保存すると、2人が同時に使ったときに片方の変更が消えてしまうため、
 * 施設・月ごとの小さな文書に分け、変わった項目だけを書き込みます。
 *   文書ID → { propId, items: { キー: 中身のJSON } }
 * 例外：s_beds24 は自動取り込みが最後に成功した時刻だけの文書で、S.data には入れない（cloud.js が直接読む）。 */
(function (root) {
  'use strict';
  var ID = /^[A-Za-z0-9_-]+$/, DAY = /^\d{4}-\d{2}-\d{2}$/;

  function omit(o, keys) {
    var r = {};
    Object.keys(o).forEach(function (k) { if (keys.indexOf(k) < 0) r[k] = o[k]; });
    return r;
  }
  // 項目名には必ず k を付ける（Firestore で使えない名前を避けるため）
  function put(docs, id, propId, key, value) {
    var d = docs[id] = docs[id] || { propId: propId, items: {} };
    d.items['k' + key] = JSON.stringify(value);
  }

  function flatten(data) {
    var docs = {}, byName = {};
    data.properties.forEach(function (p) {
      byName[p.name] = p.id;
      put(docs, 'p_' + p.id, p.id, 'v', p);
    });
    data.bookings.forEach(function (b) {
      var pid = byName[b.property];
      if (!pid) return;
      // 施設名は入れない（施設名を変えても予約を書き直さずに済む）
      put(docs, 'b_' + pid + '_' + String(b.checkin).slice(0, 7), pid, b.id, omit(b, ['property']));
    });
    [['rates', 'r_'], ['plans', 'l_']].forEach(function (x) {
      Object.keys(data[x[0]]).forEach(function (pid) {
        var days = data[x[0]][pid];
        Object.keys(days).forEach(function (d) {
          if (days[d]) put(docs, x[1] + pid + '_' + d.slice(0, 4), pid, d, days[d]);
        });
      });
    });
    data.actions.forEach(function (a) { put(docs, 'a_' + a.propId, a.propId, a.id, a); });
    data.comps.forEach(function (c) { put(docs, 'c_' + c.propId, c.propId, c.id, c); });
    data.compPrices.forEach(function (c) {
      put(docs, 'q_' + c.propId + '_' + c.collected.slice(0, 7), c.propId, [c.compId, c.stay, c.collected].join('|'), c);
    });
    (data.rateLog || []).forEach(function (r) { put(docs, 'h_' + r.propId + '_' + r.at.slice(0, 7), r.propId, r.at, r); });
    data.imports.forEach(function (m) { put(docs, 'i_' + m.at.slice(0, 4), '', m.at, m); });
    return docs;
  }

  /* 文書の集まりから S.data の形に戻す。形のおかしい項目は読み飛ばす */
  function hydrate(docs, empty) {
    var d = empty, names = {}, seen = {};
    function each(prefix, fn) {
      Object.keys(docs).sort().forEach(function (id) {
        if (id.indexOf(prefix) !== 0) return;
        var items = docs[id].items || {};
        Object.keys(items).sort().forEach(function (k) {
          var v;
          try { v = JSON.parse(items[k]); } catch (e) { return; }
          if (v && typeof v === 'object') fn(v, k.slice(1), docs[id].propId);
        });
      });
    }
    var byId = function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; };
    each('p_', function (p) { if (ID.test(p.id) && p.name) { names[p.id] = p.name; d.properties.push(p); } });
    d.properties.sort(byId);
    each('b_', function (b, k, pid) {
      if (!names[pid] || !DAY.test(b.checkin) || seen[b.id]) return;
      seen[b.id] = true;
      b.property = names[pid];
      d.bookings.push(b);
    });
    [['rates', 'r_'], ['plans', 'l_']].forEach(function (x) {
      each(x[1], function (v, day, pid) {
        if (!names[pid] || !DAY.test(day)) return;
        (d[x[0]][pid] = d[x[0]][pid] || {})[day] = v;
      });
    });
    each('a_', function (a) { if (names[a.propId] && ID.test(a.id) && DAY.test(a.date)) d.actions.push(a); });
    each('c_', function (c) { if (names[c.propId] && ID.test(c.id)) d.comps.push(c); });
    d.actions.sort(byId); d.comps.sort(byId);
    each('q_', function (c) { if (names[c.propId] && ID.test(c.compId) && DAY.test(c.stay) && DAY.test(c.collected)) d.compPrices.push(c); });
    d.rateLog = d.rateLog || [];
    each('h_', function (r) {
      if (!names[r.propId] || isNaN(Date.parse(r.at)) || !Array.isArray(r.items)) return;
      r.items = r.items.filter(function (x) {
        if (!x || !Array.isArray(x.d) || !x.d.length || !x.d.every(function (p) { return Array.isArray(p) && DAY.test(p[0]) && DAY.test(p[1]); })) return false;
        ['o', 'n', 'om', 'nm'].forEach(function (k) { x[k] = +x[k] || 0; });
        return true;
      });
      if (r.items.length) d.rateLog.push(r);
    });
    d.rateLog.sort(function (a, b) { return a.at < b.at ? -1 : 1; });
    each('i_', function (m) {
      if (typeof m.at !== 'string') return;
      ['rows', 'added', 'updated', 'total'].forEach(function (n) { m[n] = +m[n] || 0; });
      d.imports.push(m);
    });
    d.imports.sort(function (a, b) { return a.at < b.at ? -1 : 1; });
    return d;
  }

  /* before → after の差分。[{id, propId, set:{キー:JSON}, del:[キー]}] */
  function diff(before, after) {
    var out = [], ids = {};
    Object.keys(before).concat(Object.keys(after)).forEach(function (id) { ids[id] = true; });
    Object.keys(ids).forEach(function (id) {
      var a = before[id] ? before[id].items : {}, b = after[id] ? after[id].items : {};
      var op = { id: id, propId: (after[id] || before[id]).propId, set: {}, del: [] }, n = 0;
      Object.keys(b).forEach(function (k) { if (a[k] !== b[k]) { op.set[k] = b[k]; n++; } });
      Object.keys(a).forEach(function (k) { if (!(k in b)) { op.del.push(k); n++; } });
      if (n) out.push(op);
    });
    return out;
  }

  function apply(docs, ops) {
    ops.forEach(function (op) {
      var d = docs[op.id] = { propId: op.propId, items: Object.assign({}, docs[op.id] && docs[op.id].items) };
      Object.assign(d.items, op.set);
      op.del.forEach(function (k) { delete d.items[k]; });
    });
    return docs;
  }

  function sameItems(a, b) {
    var x = (a && a.items) || {}, y = (b && b.items) || {}, kx = Object.keys(x);
    return kx.length === Object.keys(y).length && kx.every(function (k) { return x[k] === y[k]; });
  }

  root.MD.Shards = { SYNC_DOC: 's_beds24', flatten: flatten, hydrate: hydrate, diff: diff, apply: apply, sameItems: sameItems };
})(typeof window !== 'undefined' ? window : globalThis);
