/*
 * مُنبّه النوبة والتوقيع - Service Worker (v5.1.1)
 * - ملفات HTML والتنقل: Network-First مع AbortController لمنع تعليق الطلبات.
 * - الأصول الثابتة (CSS/JS/الأيقونات/Manifest): Stale-While-Revalidate مع event.waitUntil.
 * - الروابط الخارجية (مثل بوابة الدوام): لا تُخزّن في الكاش أبداً.
 */

const CACHE_VERSION = 'shift-attendance-v5.1.1';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './fonts/tajawal-400.woff2',
  './fonts/tajawal-700.woff2',
  './fonts/tajawal-800.woff2',
  './js/utils.js',
  './js/schedule.js',
  './js/storage.js',
  './js/ics.js',
  './js/app.js',
  './icons/favicon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) =>
      cache.addAll(CORE_ASSETS.map((url) => new Request(url, { cache: 'reload' })))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function fetchWithTimeout(request, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { cache: 'no-cache', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isNavigation = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');

  if (isNavigation) {
    event.respondWith(
      fetchWithTimeout(req, 4000)
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const copy = networkRes.clone();
            event.waitUntil(
              caches.open(CACHE_VERSION).then((cache) => cache.put('./index.html', copy))
            );
          }
          return networkRes;
        })
        .catch(async () => {
          const cached = (await caches.match('./index.html')) || (await caches.match('./'));
          return cached || Response.error();
        })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const networkPromise = fetch(req)
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const copy = networkRes.clone();
            event.waitUntil(
              caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy))
            );
          }
          return networkRes;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }
      return networkPromise.then((res) => res || Response.error());
    })
  );
});
self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("مُنبّه النوبة والتوقيع", {
      body: "حان وقت توقيع الدوام اليوم — اضغط لفتح التطبيق.",
      icon: "./icons/icon-192.png",
      badge: "./icons/icon-192.png",
      dir: "rtl",
      lang: "ar"
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow("./"));
});
