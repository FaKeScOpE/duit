// Offline support: keep a copy of the app's own files so it opens with no signal.
// Your money data is never here; it stays in the app's local storage.
// Bump VERSION whenever any file changes so phones pick up the update.
const VERSION = 'duit-20261210-1548';
const FILES = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
  './js/app.js', './js/store.js', './js/money.js', './js/model.js', './js/actions.js', './js/defaults.js', './js/backup.js', './js/sample.js', './js/receipts.js',
  './js/ui/dom.js', './js/ui/icons.js', './js/ui/charts.js',
  './js/views/common.js', './js/views/home.js', './js/views/activity.js', './js/views/txsheet.js', './js/views/txview.js', './js/views/accounts.js',
  './js/views/plan.js', './js/views/bills.js', './js/views/paylater.js', './js/views/budgets.js', './js/views/goals.js', './js/views/debts.js', './js/views/reminders.js',
  './js/views/reports.js', './js/views/settings.js', './js/views/lock.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first so updates arrive when online; the saved copy when offline.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    // no-cache: always check with the server, so old and new modules never get mixed.
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))),
  );
});
