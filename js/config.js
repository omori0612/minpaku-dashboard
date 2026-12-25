/* データの共有（Firebase）の接続先。
 * null のあいだは、これまでどおり「このブラウザの中だけ」に保存する動きになります。
 * ここに入る値は公開されても問題のない「接続先の名前」です。データを守っているのは firestore.rules です。 */
(function (root) {
  'use strict';
  root.MD = root.MD || {};
  root.MD.CONFIG = {
    firebase: {
      apiKey: 'AIzaSyBUoqtJsJmC2SvD97A8Wsy2lz8Va3elad8',
      authDomain: 'minpaku-dashboard-61446.firebaseapp.com',
      projectId: 'minpaku-dashboard-61446',
      storageBucket: 'minpaku-dashboard-61446.firebasestorage.app',
      messagingSenderId: '125449310417',
      appId: '1:125449310417:web:c1f6d0f4a426c5a2faf5f0'
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
