// 共有モードの通しテスト（Firebase エミュレータと Playwright が必要）
//   1. firestore.rules の OWNER_EMAIL を owner@example.com に置き換えたものでエミュレータを起動する
//      firebase emulators:start --project demo-minpaku --only auth,firestore
//   2. node tests/cloud-e2e.js
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), PID = 'demo-minpaku', URL_ = 'http://127.0.0.1:8123/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const FS = `http://127.0.0.1:8080/v1/projects/${PID}/databases/(default)/documents`;
let fail = 0;
const ok = (c, m) => { console.log(c ? 'ok' : 'NG', m); if (!c) fail++; };

const server = http.createServer((q, r) => {
  const p = new URL(q.url, URL_).pathname;
  if (p === '/js/config.js') { r.setHeader('Content-Type', 'text/javascript'); return r.end(`window.MD={CONFIG:{emulator:true,firebase:{apiKey:'demo',projectId:'${PID}',authDomain:'x'}}};`); }
  const f = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.setHeader('Content-Type', TYPES[path.extname(f)] || 'text/plain'); r.end(fs.readFileSync(f));
});
async function verifyMail(email) {
  const { oobCodes } = await (await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PID}/oobCodes`)).json();
  await fetch(oobCodes.filter(c => c.email === email && c.requestType === 'VERIFY_EMAIL').pop().oobLink);
}
async function idToken(email) {
  return (await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'password-1', returnSecureToken: true }) })).json()).idToken;
}
async function rest(email, method, doc, fields) {
  const h = { 'Content-Type': 'application/json' };
  if (email) h.Authorization = 'Bearer ' + await idToken(email);
  return (await fetch(FS + doc, { method, headers: h, body: fields && JSON.stringify({ fields }) })).status;
}
const shots = process.env.SHOTS;

(async () => {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PID}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PID}/accounts`, { method: 'DELETE' });
  await new Promise(r => server.listen(8123, r));
  const browser = await chromium.launch();
  const open = async (email, before) => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => ok(false, email + ' 画面エラー ' + e.message));
    if (before) await page.addInitScript(before);
    await page.goto(URL_);
    await page.click('#toReg');
    await page.fill('#lgMail', email); await page.fill('#lgPw', 'password-1'); await page.fill('#lgPw2', 'password-1');
    await page.click('[type=submit]');
    await page.waitForSelector('#recheck');
    return page;
  };
  const enter = async (page, email) => { await verifyMail(email); await page.click('#recheck'); };

  // 管理者
  const owner = await open('owner@example.com', () => {
    if (!localStorage.getItem('minpaku_dashboard_v1')) localStorage.setItem('minpaku_dashboard_v1', JSON.stringify({ properties: [{ id: 'pold1', name: '移行の家', category: '簡易宿所', rooms: 1, fyStartMonth: 4, channels: [], status: '確認済み', floor: 10000, ceiling: 20000, step1: 1000 }], bookings: [{ id: 'B1', property: '移行の家', channel: 'Airbnb', checkin: '2026-12-01', checkout: '2026-12-03', nights: 2, guests: 2, adults: 2, bookedAt: '2026-11-01', sales: 50000, cleaning: 5000 }] }));
  });
  await owner.click('#recheck'); await owner.waitForSelector('.login-msg.ng');
  ok(true, 'メール確認前は入れない');
  ok(await rest('owner@example.com', 'GET', '/data/x') === 403, 'メール確認前はデータも読めない');
  await enter(owner, 'owner@example.com');
  await owner.waitForSelector('#move');
  ok(await owner.isVisible('a[href="#members"]'), '管理者にはメンバー画面が出る');
  await owner.click('#move');
  await owner.waitForFunction(() => /予約 1件/.test(document.getElementById('dataInfo').textContent));
  ok((await owner.textContent('#propSelect')).includes('移行の家'), 'ブラウザのデータを共有に移せる');

  // 登録されていない人
  const other = await open('viewer@example.com');
  await enter(other, 'viewer@example.com');
  await other.waitForSelector('text=まだ使えるようになっていません');
  ok(await rest('viewer@example.com', 'GET', '/data') === 403, '未登録の人は一覧を読めない');
  ok(await rest('viewer@example.com', 'PATCH', '/members/viewer@example.com', { name: { stringValue: 'x' }, role: { stringValue: 'admin' } }) === 403, '未登録の人は自分を管理者にできない');
  ok(await rest('', 'GET', '/data') === 403, 'ログインなしでは読めない');

  // メンバー追加
  await owner.click('a[href="#members"]');
  for (const [n, m, r] of [['見る人', 'Viewer@example.com', 'viewer'], ['編集の人', 'editor@example.com', 'editor']]) {
    await owner.fill('#mName', n); await owner.fill('#mMail', m); await owner.selectOption('#mRole', r); await owner.click('#mForm button');
    await owner.waitForSelector(`#mList >> text=${m.toLowerCase()}`);
    await owner.waitForFunction(() => !document.getElementById('mName').value);
  }
  if (shots) await owner.screenshot({ path: shots + '/members.png' });

  // 登録されたら、待っている画面が自動で開く
  await other.waitForFunction(() => /予約 1件/.test(document.getElementById('dataInfo').textContent));
  ok(!(await other.isVisible('a[href="#import"]')) && !(await other.isVisible('a[href="#members"]')), '見る人には取込とメンバーが出ない');
  await other.goto(URL_ + '#actions'); await other.waitForSelector('text=施策の一覧');
  ok(!(await other.isVisible('#a_save')), '見る人には記録の欄が出ない');
  await other.goto(URL_ + '#master'); await other.waitForSelector('#f_name');
  ok(await other.isDisabled('#f_name') && !(await other.isVisible('#save')), '見る人は施設の設定を変えられない');
  if (shots) await other.screenshot({ path: shots + '/viewer.png' });
  await other.goto(URL_ + '#rates'); await other.waitForSelector('.rcal-wrap');
  ok(!(await other.isVisible('#save')) && (await other.locator('.rc.can').count()) === 0, '見る人は料金を塗れない');
  const W = { propId: { stringValue: 'pold1' }, by: { stringValue: 'viewer@example.com' }, items: { mapValue: { fields: {} } } };
  ok(await rest('viewer@example.com', 'PATCH', '/data/p_pold1', W) === 403, '見る人は直接でも書き込めない');
  ok(await rest('viewer@example.com', 'GET', '/data/p_pold1') === 200, '見る人は読める');
  ok(await rest('viewer@example.com', 'GET', '/members') === 403, '見る人はメンバー一覧を読めない');

  // 編集できる人
  const ed = await open('editor@example.com');
  await enter(ed, 'editor@example.com');
  await ed.waitForFunction(() => /予約 1件/.test(document.getElementById('dataInfo').textContent));
  ok(await rest('editor@example.com', 'PATCH', '/members/editor@example.com', { name: { stringValue: 'x' }, role: { stringValue: 'admin' } }) === 403, '編集の人は権限を変えられない');
  ok(await rest('editor@example.com', 'DELETE', '/data/p_pold1') === 403, '文書ごとの削除はできない');
  await ed.goto(URL_ + '#import'); await ed.waitForSelector('#backup');
  ok(!(await ed.isVisible('#wipe')) && await ed.isVisible('#backup'), '編集の人に全消去は出ない');
  await ed.setInputFiles('#file', path.join(ROOT, 'sample/airhost-sample.csv')); await ed.click('#doImport');
  await other.waitForFunction(() => /予約 5件/.test(document.getElementById('dataInfo').textContent));
  ok(true, '編集の人の取込が、見る人の画面に自動で届く');

  // 同時編集：管理者が入力中に、編集の人が別の施策を保存
  await owner.selectOption('#propSelect', 'pold1');
  await owner.goto(URL_ + '#actions'); await owner.fill('#a_title', '管理者の施策');
  await ed.selectOption('#propSelect', 'pold1');
  await ed.goto(URL_ + '#actions'); await ed.fill('#a_title', '編集の人の施策'); await ed.click('#a_save');
  await owner.waitForSelector('#pull');
  ok(await owner.inputValue('#a_title') === '管理者の施策', '入力中の内容は消えない');
  if (shots) await owner.screenshot({ path: shots + '/stale.png' });
  await owner.click('#a_save');
  await ed.waitForSelector('td >> text=管理者の施策');
  ok(await ed.isVisible('td >> text=編集の人の施策'), '2人の施策が両方残る');
  if (await owner.isVisible('#pull')) await owner.click('#pull');
  await owner.waitForSelector('td >> text=編集の人の施策');
  ok(true, '管理者の画面にも両方出る');

  // 権限の変更・メンバーから外す
  await owner.goto(URL_ + '#members');
  await owner.locator('tr', { hasText: 'editor@example.com' }).locator('select').selectOption('viewer');
  await ed.waitForSelector('#a_save', { state: 'hidden' });
  ok(true, '権限を変えると、すぐ相手の画面に反映される');
  const del = owner.locator('tr', { hasText: 'editor@example.com' }).locator('[data-del]');
  await del.click(); await del.click();
  await ed.waitForSelector('text=まだ使えるようになっていません');
  ok(await rest('editor@example.com', 'GET', '/data/p_pold1') === 403, '外した人は読めなくなる');
  ok(await ed.evaluate(() => MD.S.data.bookings.length === 0 && !document.getElementById('view').textContent), '外した人の画面からデータが消える');

  // 全消去 → 全員に反映、ログアウト
  await owner.goto(URL_ + '#import'); await owner.click('#demo');
  await owner.waitForFunction(() => /保存済み/.test(document.getElementById('saveState').textContent), null, { timeout: 60000 });
  await other.waitForFunction(() => /予約 [\d,]{3,}件/.test(document.getElementById('dataInfo').textContent));
  await owner.reload(); await owner.waitForSelector('#dataInfo:has-text("件")');
  if (shots) { await owner.goto(URL_ + '#summary'); await owner.screenshot({ path: shots + '/summary.png' }); }
  await owner.goto(URL_ + '#import'); await owner.click('#wipe'); await owner.click('#wipe');
  await other.waitForFunction(() => /予約 0件/.test(document.getElementById('dataInfo').textContent));
  ok(true, 'サンプル投入と全消去が共有される');
  await owner.click('#logout'); await owner.waitForSelector('#toReg');
  if (shots) await owner.screenshot({ path: shots + '/login.png' });
  await owner.fill('#lgMail', 'owner@example.com'); await owner.fill('#lgPw', 'wrong-pass'); await owner.click('[type=submit]');
  await owner.waitForSelector('.login-msg.ng');
  ok((await owner.textContent('.login-msg.ng')).includes('違います'), 'パスワード違いの案内');

  await browser.close(); server.close();
  console.log(fail ? fail + ' failed' : 'all passed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
