const CACHE_NAME = 'daily-tasks-v3';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
];

// インストール: アセットをキャッシュ
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

// アクティベート: 古いキャッシュを削除（通知データキャッシュは保持）
const KEEP_CACHES = [CACHE_NAME, 'notification-data'];
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => !KEEP_CACHES.includes(k)).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// フェッチ: ネットワーク優先、フォールバックでキャッシュ
self.addEventListener('fetch', (event) => {
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});

// メッセージ受信: 通知表示
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SHOW_NOTIFICATION') {
    self.registration.showNotification(event.data.title, {
      body: event.data.body,
      icon: 'icon-192.png',
      badge: 'icon-192.png',
    });
  }
});

// Periodic Background Sync: バックグラウンドで通知チェック
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'check-notifications') {
    event.waitUntil(checkScheduledNotifications());
  }
});

async function checkScheduledNotifications() {
  try {
    const cache = await caches.open('notification-data');
    const response = await cache.match('/notification-schedule');
    if (!response) return;

    const data = await response.json();
    const { tasks, checks, notifiedToday: notifiedList } = data;

    if (!tasks || tasks.length === 0) return;

    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const todayChecks = (checks && checks[today]) || {};
    const appNotified = new Set(notifiedList || []);

    // SW独自の通知済みトラッキングを読み込み
    const swNotifiedResponse = await cache.match('/sw-notified-today');
    let swNotified = { date: today, ids: [] };
    if (swNotifiedResponse) {
      try {
        swNotified = await swNotifiedResponse.json();
        if (swNotified.date !== today) {
          swNotified = { date: today, ids: [] };
        }
      } catch (e) {
        swNotified = { date: today, ids: [] };
      }
    }
    const swNotifiedSet = new Set(swNotified.ids);

    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    let changed = false;

    for (const task of tasks) {
      if (!task.notificationTime) continue;
      if (todayChecks[task.id]) continue;
      if (appNotified.has(task.id)) continue;
      if (swNotifiedSet.has(task.id)) continue;

      const [h, m] = task.notificationTime.split(':').map(Number);
      const taskMinutes = h * 60 + m;

      // 通知時間を過ぎている（30分以内）
      if (nowMinutes >= taskMinutes && nowMinutes <= taskMinutes + 30) {
        await self.registration.showNotification('デイリータスク', {
          body: `「${task.name}」をまだ完了していません`,
          icon: 'icon-192.png',
          badge: 'icon-192.png',
          tag: 'daily-task-' + task.id,
        });
        swNotifiedSet.add(task.id);
        changed = true;
      }
    }

    if (changed) {
      swNotified.ids = Array.from(swNotifiedSet);
      await cache.put('/sw-notified-today', new Response(JSON.stringify(swNotified)));
    }
  } catch (e) {
    console.log('Background notification check failed:', e);
  }
}

// 通知クリック: アプリを開く
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((clients) => {
      if (clients.length > 0) {
        return clients[0].focus();
      }
      return self.clients.openWindow('./');
    })
  );
});
