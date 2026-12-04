// Minimal service worker so the game can be installed to the home screen.
// Network first, so players always get the newest version; cached copy only when offline.
const CACHE = 'neon-harbor-v24-1-4-2-fixserver';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.origin !== self.location.origin) return; // Google sign-in script etc.: straight to network
  if (u.pathname.startsWith('/api/') || u.pathname === '/healthz' || u.pathname === '/ws') return; // live data, never cached
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(e.request))
  );
});
