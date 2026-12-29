/* Beds24 → 共有データ（Firestore）の自動取り込み。GitHub Actions から動かす。
 *   BEDS24_TOKEN              Beds24の「長期トークン」（読み取り専用）
 *   FIREBASE_SERVICE_ACCOUNT  Firebaseのサービスアカウントの鍵（JSON）
 * どちらも GitHub の Secrets に置く。実行の記録は誰でも見られるので、
 * 予約の中身・件数・エラーの本文は表示しない。 */
'use strict';
const crypto = require('crypto');
const { sync, describe, toBooking, priceKey, U, Shards, CONFIG, jstDate, CHECK_DAYS_BACK } = require('./convert');

const BEDS24 = process.env.BEDS24_URL || 'https://api.beds24.com/v2'; // テストで差し替える
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PRICE_NAME = process.env.BEDS24_PRICE_NAME || 'Bcom Standard';

async function request(what, url, init) {
  let r;
  for (let i = 0; ; i++) {
    try { r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(60000) }, init)); } catch (e) { r = null; }
    if ((r && r.status < 500) || i >= 2) break;
    await new Promise(ok => setTimeout(ok, 2000 * (i + 1)));
  }
  if (!r) throw new Error(what + '：通信できませんでした');
  if (!r.ok) throw new Error(what + '：エラー ' + r.status + (r.status === 401 || r.status === 403 ? '（鍵や権限を確認してください）' : ''));
  return r.json();
}

async function beds24(path, params) {
  const out = [];
  for (let page = 1; page <= 100; page++) {
    const q = new URLSearchParams(params);
    if (page > 1) q.set('page', page);
    const j = await request('Beds24の' + path, BEDS24 + path + '?' + q, { headers: { token: process.env.BEDS24_TOKEN, accept: 'application/json' } });
    if (!j.success || !Array.isArray(j.data)) throw new Error('Beds24の' + path + '：応答の形が想定と違います');
    out.push(...j.data);
    if (!j.pages || !j.pages.nextPageExists) return out;
  }
  throw new Error('Beds24の' + path + '：ページが多すぎます');
}

async function readBeds24(today, rateTo) {
  const properties = await beds24('/properties', [['includeAllRooms', 'true'], ['includePriceRules', 'true']]);
  if (!properties.length) throw new Error('Beds24の施設が1つも見えません。トークンの権限を確認してください');
  const status = ['confirmed', 'new', 'request', 'cancelled', 'black'].map(s => ['status', s]);
  const bookings = await beds24('/bookings', [['arrivalFrom', U.addDays(today, -CHECK_DAYS_BACK)], ['arrivalTo', U.addDays(today, 730)], ...status]);
  const cal = await beds24('/inventory/rooms/calendar', [['startDate', today], ['endDate', rateTo],
    ['includePrices', 'true'], ['includeMinStay', 'true'], ['includeOverride', 'true']]);
  const calendars = {};
  cal.forEach(c => { calendars[c.roomId] = (calendars[c.roomId] || []).concat(c.calendar || []); });
  return { properties, bookings, calendars };
}

/* ---------- Firestore（REST） ---------- */
async function firestore(sa) {
  const root = 'projects/' + sa.project_id + '/databases/(default)/documents';
  const url = (EMULATOR ? 'http://' + EMULATOR : 'https://firestore.googleapis.com') + '/v1/' + root;
  const headers = { Authorization: 'Bearer ' + (EMULATOR ? 'owner' : await accessToken(sa)), 'Content-Type': 'application/json' };
  return {
    async read() {
      const docs = {};
      let next = '';
      do {
        const j = await request('データの読み込み', url + '/data?pageSize=300' + (next ? '&pageToken=' + encodeURIComponent(next) : ''), { headers });
        (j.documents || []).forEach(d => {
          const f = d.fields || {}, items = {}, src = (f.items && f.items.mapValue && f.items.mapValue.fields) || {};
          Object.keys(src).forEach(k => { items[k] = src[k].stringValue; });
          docs[d.name.split('/').pop()] = { propId: (f.propId && f.propId.stringValue) || '', items };
        });
        next = j.nextPageToken || '';
      } while (next);
      return docs;
    },
    /* 変わった項目だけを書く（updateMask に入れて値を渡さない項目は消える） */
    async write(ops) {
      for (let i = 0; i < ops.length; i += 100) {
        const writes = ops.slice(i, i + 100).map(op => {
          const fields = {};
          Object.keys(op.set).forEach(k => { fields[k] = { stringValue: op.set[k] }; });
          return {
            update: { name: root + '/data/' + op.id, fields: { propId: { stringValue: op.propId }, by: { stringValue: 'beds24-sync' }, items: { mapValue: { fields } } } },
            updateMask: { fieldPaths: ['propId', 'by'].concat(Object.keys(op.set).concat(op.del).map(k => 'items.`' + k.replace(/[\\`]/g, '\\$&') + '`')) },
            updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }]
          };
        });
        await request('データの保存', url + ':commit', { method: 'POST', headers, body: JSON.stringify({ writes }) });
      }
    }
  };
}

async function accessToken(sa) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000), aud = 'https://oauth2.googleapis.com/token';
  const body = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud, iat: now, exp: now + 3600 });
  const jwt = body + '.' + crypto.sign('RSA-SHA256', Buffer.from(body), sa.private_key).toString('base64url');
  const j = await request('Firebaseへのログイン', aud, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) });
  return j.access_token;
}

/* Beds24の鍵だけで確かめられることを調べる。予約の中身は表示しない */
async function checkBeds24() {
  const d = await request('Beds24の鍵の確認', BEDS24 + '/authentication/details', { headers: { token: process.env.BEDS24_TOKEN, accept: 'application/json' } });
  if (!d.validToken) throw new Error('Beds24の鍵が正しくありません。招待コード（invite code）ではなく、長期トークン（long life token）を登録してください');
  const scopes = (d.token && d.token.scopes) || [];
  console.log('Beds24の鍵：使えます。権限：' + scopes.join(', '));
  if (scopes.some(s => /personal/.test(s))) console.log('注意：個人情報の権限（bookings-personal）が付いています。外した鍵に作り直すことをおすすめします。');
  if (scopes.some(s => /^(write|delete|all|post|patch):/.test(s))) console.log('注意：書き込みの権限が付いています。読み取りだけの鍵に作り直すことをおすすめします。');
  const today = jstDate(new Date().toISOString()), api = await readBeds24(today, U.addDays(today, 365));
  api.bookings.forEach(r => toBooking(r, 'x', null, today)); // 金額が読めなければここで止まる
  console.log('予約：' + (api.bookings.length ? '読めました。' : '1件も見つかりませんでした。'));
  const found = api.properties.some(p => (p.roomTypes || []).some(r => priceKey(r, PRICE_NAME)));
  console.log('料金「' + PRICE_NAME + '」：' + (found ? '見つかりました。' : '見つかりませんでした。'));
  console.log('FIREBASE_SERVICE_ACCOUNT がまだ登録されていないので、保存はしていません。');
}

async function main() {
  const t = process.env.BEDS24_TOKEN, k = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!t && !k) return console.log('鍵がまだ登録されていないので、何もしませんでした。');
  if (!t || !k) { // 設定の途中。手で動かしたときだけ、Beds24の鍵を試す（保存はしない）
    if (t && process.env.GITHUB_EVENT_NAME !== 'schedule') return checkBeds24();
    return console.log((t ? 'FIREBASE_SERVICE_ACCOUNT' : 'BEDS24_TOKEN') + ' がまだ登録されていないので、何もしませんでした。');
  }
  let sa;
  try { sa = JSON.parse(k); } catch (e) { throw new Error('FIREBASE_SERVICE_ACCOUNT の中身がJSONとして読めません。ファイルの中身を全部貼り付けてください'); }
  if (!EMULATOR && sa.project_id !== CONFIG.firebase.projectId) throw new Error('FIREBASE_SERVICE_ACCOUNT が別のFirebaseプロジェクトのものです');

  const now = new Date().toISOString(), today = jstDate(now), rateTo = U.addDays(today, 365);
  const api = await readBeds24(today, rateTo);
  const db = await firestore(sa);
  const docs = await db.read();
  const r = sync(docs, api, { now, today, rateFrom: today, rateTo, priceName: PRICE_NAME });
  if (r.empty) return console.log('共有データがまだ空なので、何もしませんでした。先にダッシュボードにログインして、データを取り込んでください。');
  if (r.unmatched) throw new Error('Beds24とダッシュボードで、同じ名前の施設が見つかりません');
  const kinds = describe(r.ops, docs);
  // 最後に成功した時刻。画面の「最終更新」と、止まったときのお知らせに使う
  await db.write(r.ops.concat({ id: Shards.SYNC_DOC, propId: '', set: { kat: JSON.stringify(now) }, del: [] }));
  console.log(r.ops.length ? '取り込みました。変わったところ：' + kinds : '変わりはありませんでした。');
}

main().catch(e => { console.error('失敗しました：' + e.message); process.exit(1); });
