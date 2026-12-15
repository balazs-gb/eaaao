// Service worker: makes the app installable and loadable offline.
// Bump CACHE when you want every device to drop old files.
const CACHE = 'eaaao-v11';
const SHELL = ['./', 'index.html', 'manifest.json', 'css/style.css',
  'js/app.js', 'js/auth.js', 'js/drive.js', 'js/editors.js', 'js/google.js', 'js/zip.js', 'js/timeline.js', 'js/dash.js', 'img/bg.png', 'js/config.js',
  'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const remember = (req, res) => {
  if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
  return res;
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // Own files: network first (always fresh), cache when offline
    e.respondWith(fetch(req).then((res) => remember(req, res)).catch(() => caches.match(req)));
  } else if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => remember(req, res))));
  }
  // Google API / login requests are never touched
});
