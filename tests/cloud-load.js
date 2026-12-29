// 共有データの最初の読み込みのテスト：node tests/cloud-load.js
// Firestore は、文書が「まだ確認中（fromCache）」として先に届き、そのあと「確認できた」という知らせだけが
// 中身の変化なしで届くことがある。先に届いた文書を捨てると、データがあるのに空の画面になる。
const fs = require('fs'), vm = require('vm'), path = require('path');
let fail = 0;
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.log('NG', m, a, '!==', b); } else console.log('ok', m); };
const tick = () => new Promise(ok => setTimeout(ok, 5));
const doc = (id, propId, items) => ({ id, get: k => ({ propId, items })[k] });
const P = doc('p_a', 'a', { kv: JSON.stringify({ id: 'a', name: '架空の宿' }) });
const B = doc('b_a_2027-01', 'a', { k1: JSON.stringify({ id: '1', checkin: '2027-01-02', checkout: '2027-01-03', nights: 1 }) });
const snap = (fromCache, docs) => ({ metadata: { fromCache }, docChanges: () => docs.map(d => ({ type: 'added', doc: d })) });

async function open() {
  let onData; const seen = { ready: 0, remote: 0, sync: 0 };
  const user = { email: 'a@example.com', emailVerified: true };
  const db = { collection: c => ({
    onSnapshot: (o, next) => { onData = next; return () => {}; },
    doc: () => ({ onSnapshot: (o, next) => { next({ metadata: {}, exists: true, data: () => ({ role: 'admin' }) }); return () => {}; } })
  }) };
  const auth = { onAuthStateChanged: f => f(user), currentUser: user };
  const ctx = { console, setTimeout, MD: { CONFIG: { firebase: {} } },
    firebase: { initializeApp: () => ({ auth: () => auth, firestore: () => db }), firestore: { FieldValue: {} } } };
  ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  ['util', 'store', 'shards', 'cloud'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), ctx));
  const no = () => {};
  ctx.MD.Cloud.start({ onAuth: no, onReady: () => { seen.ready++; }, onRemote: () => { seen.remote++; }, onSync: () => { seen.sync++; }, onStatus: no, onSaved: no, onError: no });
  await tick();
  return { S: ctx.MD.S, send: s => onData(s), seen, count: () => [ctx.MD.S.data.properties.length, ctx.MD.S.data.bookings.length] };
}

(async () => {
  let t = await open();
  t.send(snap(false, [P, B]));
  eq([t.seen.ready, t.count()], [1, [1, 1]], '一度に届いたとき');
  t = await open();
  t.send(snap(true, [P, B]));
  eq(t.seen.ready, 0, '確認中のあいだは画面を出さない');
  t.send(snap(false, []));
  eq([t.seen.ready, t.count()], [1, [1, 1]], '先に文書、あとから確認の知らせだけが届いたとき');
  t = await open();
  t.send(snap(true, [P])); t.send(snap(false, [B]));
  eq([t.seen.ready, t.count()], [1, [1, 1]], '分かれて届いたとき');
  t = await open();
  t.send(snap(false, []));
  eq([t.seen.ready, t.count()], [1, [0, 0]], '本当に空のとき');
  t = await open();
  const beat = at => snap(false, [doc('s_beds24', '', { kat: JSON.stringify(at) })]);
  t.send(snap(false, [P, B])); t.send(beat('2026-12-29T00:00:00.000Z'));
  eq([t.S.syncAt, t.seen.sync, t.seen.remote, t.count()], ['2026-12-29T00:00:00.000Z', 1, 0, [1, 1]], '自動取り込みの時刻だけなら「ほかの人の変更」にしない');
  console.log(fail ? fail + ' failed' : 'all passed'); process.exit(fail ? 1 : 0);
})();
