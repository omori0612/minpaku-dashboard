/* データの共有（Firebase）の接続先。
 * null のあいだは、これまでどおり「このブラウザの中だけ」に保存する動きになります。
 * ここに入る値は公開されても問題のない「接続先の名前」です。データを守っているのは firestore.rules です。 */
(function (root) {
  'use strict';
  root.MD = root.MD || {};
  root.MD.CONFIG = { firebase: null };
})(typeof window !== 'undefined' ? window : globalThis);
