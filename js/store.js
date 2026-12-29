/* データの保存場所
 * - 共有の設定（config.js）がないとき：このブラウザの中（localStorage）だけ
 * - 共有の設定があるとき：S.backend（cloud.js）を通して、ログインした人だけの共有の保管場所へ
 * どちらの場合も GitHub には送られません。 */
(function (root) {
  'use strict';
  var U = root.MD.U;
  var KEY = 'minpaku_dashboard_v1';

  function emptyData() {
    return {
      version: 1, properties: [], bookings: [], imports: [], ui: {},
      actions: [],      // 施策記録 [{id, propId, date, type, channel, title, detail, from, to, result}]
      rates: {},        // 今の料金 { propId: { 'YYYY-MM-DD': {rate, minStay} } }。closed:true は Beds24 で販売停止の日（rate は 0）
      rateLog: [],      // 料金の変更履歴 [{propId, at, items: [{o, n, om, nm, d: [[from, to]]}]}]（自動取り込みが書く。形は beds24.js）
      plans: {},        // 料金案（下書き） 同じ形
      comps: [],        // 競合物件 [{id, propId, url, name, kind:'競合'|'参考'|'自施設', collect, memo, bedrooms, rating, reviews}]
      compPrices: []    // 競合料金 [{propId, compId, stay, collected, total, before, full}]
    };
  }

  /* 新しい施設のひな形 */
  function newProperty(name) {
    return {
      id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: name || '新しい施設',
      category: '未確認',     // 営業区分（CATEGORIES のどれか）
      address: '',
      rooms: 1,            // 室数（稼働率の分母）
      capacity: 0,         // 定員
      bedrooms: 0,
      openDate: '',        // 開業日
      annualCap: 365,      // 年間営業日数の上限（民泊180／簡易宿所・旅館業365）
      fyStartMonth: 4,     // 年度の開始月
      salesIncludesCleaning: true, // CSVの売上に清掃費が含まれているか
      countBlocks: false,  // Beds24の「Black」（ブロック）も予約として数えるか
      cleaningFee: 0,      // ゲストに請求する清掃費（1件あたり）
      cleaningCost: 0,     // 清掃の実費（1件あたり）
      mgmtRate: 0,         // 管理手数料率（%）
      mgmtBase: 'room',    // room=宿泊料（清掃費除く） / sales=販売額
      taxPerAdult: 0,      // 宿泊税（大人1人1泊）
      fixedCost: 0,        // 固定費（月額）
      floor: 0,            // 料金の下限（素泊・円）
      ceiling: 0,          // 料金の上限
      standard: 0,         // 標準価格
      step1: 1000,         // 刻み①（切替額まで）
      stepBoundary: 0,     // 切替額
      step2: 2000,         // 刻み②（切替額から上）
      channels: [],        // [{name, kind:'OTA'|'直販', feeRate(%)}]
      status: '要確認',     // 要確認／確認済み
      memo: '',
      updatedAt: ''
    };
  }

  /* 営業区分と、年間営業日数の上限の初期値 */
  var CATEGORIES = [
    { name: '民泊（住宅宿泊事業）', cap: 180, minpaku: true },
    { name: '簡易宿所', cap: 365 },
    { name: '旅館・ホテル', cap: 365 },
    { name: '特区民泊', cap: 365 },
    { name: '未確認', cap: 365 }
  ];
  function categoryInfo(name) {
    return CATEGORIES.filter(function (c) { return c.name === name; })[0] || CATEGORIES[CATEGORIES.length - 1];
  }

  var S = {
    CATEGORIES: CATEGORIES,
    categoryInfo: categoryInfo,

    data: emptyData(),
    emptyData: emptyData,
    KEY: KEY,

    syncAt: '',          // Beds24の自動取り込みが最後に成功した時刻（共有のときだけ cloud.js が入れる）
    /* Beds24から自動で入る施設か（今の料金は手で直しても上書きされる） */
    isAuto: function (prop) { return !!(prop && prop.beds24Id); },
    /* 自動取り込みの状態。{ at, hours, late }。まだ一度も動いていなければ null */
    syncState: function (nowMs) {
      var at = S.syncAt, limit = 12;
      if (!at) { // 成功時刻がまだ無いあいだは「取込の記録」で代用（変わりが無い日は1日1回しか残らない）
        S.data.imports.forEach(function (m) { if (m.kind === 'sync' && m.at > at) at = m.at; });
        limit = 36;
      }
      if (!at) return null;
      var hours = ((nowMs || Date.now()) - Date.parse(at)) / 3600e3;
      return { at: at, hours: hours, late: hours >= limit };
    },
    backend: null,       // 共有のとき cloud.js が入れる { save }
    role: 'admin',       // admin / editor / viewer（共有していないときは全部できる）
    canEdit: function () { return S.role !== 'viewer'; },
    isAdmin: function () { return S.role === 'admin'; },

    load: function () {
      try {
        var raw = root.localStorage && root.localStorage.getItem(KEY);
        S.data = raw ? Object.assign(emptyData(), JSON.parse(raw)) : emptyData();
      } catch (e) {
        console.error(e);
        S.data = emptyData();
      }
      return S.data;
    },

    save: function () {
      if (!S.canEdit()) return false;
      if (S.backend) return S.backend.save();
      try {
        root.localStorage.setItem(KEY, JSON.stringify(S.data));
        return true;
      } catch (e) {
        console.error(e);
        return false;
      }
    },

    newProperty: newProperty,
    uid: function (prefix) { return (prefix || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); },

    property: function (id) {
      return S.data.properties.filter(function (p) { return p.id === id; })[0] || null;
    },
    propertyByName: function (name) {
      return S.data.properties.filter(function (p) { return p.name === name; })[0] || null;
    },
    bookingsOf: function (prop) {
      return S.data.bookings.filter(function (b) { return b.property === prop.name && (!b.blocked || prop.countBlocks); });
    },

    /* 日付をふさぐ登録（Black）。予約として数える設定の施設では、ふさぎとして扱わない */
    blocksOf: function (prop) {
      return prop.countBlocks ? [] : S.data.bookings.filter(function (b) { return b.property === prop.name && b.blocked; });
    },

    upsertProperty: function (p) {
      p.updatedAt = new Date().toISOString();
      var i = S.data.properties.findIndex(function (x) { return x.id === p.id; });
      if (i >= 0) {
        var old = S.data.properties[i];
        if (old.name !== p.name) { // 施設名を変えたら予約側の名前も合わせる
          S.data.bookings.forEach(function (b) { if (b.property === old.name) b.property = p.name; });
        }
        S.data.properties[i] = p;
      } else {
        S.data.properties.push(p);
      }
      S.save();
    },

    removeProperty: function (id) {
      var p = S.property(id);
      if (!p) return;
      S.data.properties = S.data.properties.filter(function (x) { return x.id !== id; });
      S.data.actions = S.data.actions.filter(function (a) { return a.propId !== id; });
      S.data.comps = S.data.comps.filter(function (c) { return c.propId !== id; });
      S.data.compPrices = S.data.compPrices.filter(function (c) { return c.propId !== id; });
      S.data.rateLog = S.data.rateLog.filter(function (r) { return r.propId !== id; });
      delete S.data.rates[id]; delete S.data.plans[id];
      S.data.bookings = S.data.bookings.filter(function (b) { return b.property !== p.name; });
      S.save();
    },

    /* 予約をまとめて登録（同じ予約IDは上書き）。結果の件数を返す */
    mergeBookings: function (list) {
      var index = {};
      S.data.bookings.forEach(function (b, i) { index[b.id] = i; });
      var added = 0, updated = 0;
      list.forEach(function (b) {
        if (index[b.id] != null) {
          S.data.bookings[index[b.id]] = b;
          updated++;
        } else {
          index[b.id] = S.data.bookings.length;
          S.data.bookings.push(b);
          added++;
        }
      });
      return { added: added, updated: updated };
    },

    /* 予約CSVにある物件名のうち、未登録のものを施設として自動登録 */
    ensureProperties: function (names) {
      var created = [];
      names.forEach(function (n) {
        if (!n || S.propertyByName(n)) return;
        var p = newProperty(n);
        p.status = '要確認';
        S.data.properties.push(p);
        created.push(n);
      });
      return created;
    },

    /* バックアップ（JSONファイル）用 */
    exportJSON: function () { return JSON.stringify(S.data, null, 1); },
    importJSON: function (text) {
      var d = JSON.parse(text);
      if (!d || !Array.isArray(d.properties) || !Array.isArray(d.bookings)) {
        throw new Error('このファイルはバックアップの形式ではありません');
      }
      S.data = Object.assign(emptyData(), d);
      S.save();
    },
    clearAll: function () {
      S.data = emptyData();
      S.save();
    }
  };

  root.MD.S = S;
})(typeof window !== 'undefined' ? window : globalThis);
