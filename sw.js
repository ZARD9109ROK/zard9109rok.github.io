/* =====================================================================
   합동 비서실 — 서비스 워커
   - 같은 사이트 파일은 "네트워크 우선(network-first)": 항상 새 파일을 먼저 받고,
     오프라인일 때만 캐시로 대신한다. 그래서 index.html / app.js / style.css /
     office-bg 를 올리면 다음 접속에 바로 반영된다.
   - 다른 출처(Firebase Realtime Database, jsdelivr 폰트)는 건드리지 않고
     그대로 통과시킨다(pass-through).
   ===================================================================== */

const CACHE = 'habdong-office-v12';

/* 첫 설치 때 미리 받아 둘 최소 파일 (오프라인 첫 화면용) */
const CORE = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './assistants.js',
  './firebase-config.js',
  './gate.js',
  './manifest.webmanifest',
  './dashboard/index.html',
  './dashboard/dashboard.css',
  './dashboard/dashboard.js',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 하나가 실패해도 설치는 계속되도록 개별로 담는다
    await Promise.all(CORE.map((url) =>
      cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting' || (event.data && event.data.type === 'SKIP_WAITING')) {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // GET 만 다룬다 (Firebase 등 POST/PUT 은 그대로 통과)
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  // 다른 출처는 손대지 않는다 (Firebase 실시간 연결, CDN 폰트)
  if (url.origin !== self.location.origin) return;

  // 캐시 범위 밖 경로도 그대로 통과
  if (!url.pathname.startsWith(self.registration.scope.replace(self.location.origin, ''))) return;

  event.respondWith((async () => {
    try {
      const res = await fetch(new Request(req, { cache: 'no-cache' }));
      if (res && res.ok && res.type === 'basic') {
        const cache = await caches.open(CACHE);
        cache.put(req, res.clone());
      }
      return res;
    } catch (err) {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;

      if (req.mode === 'navigate') {
        // /dashboard/ 로 들어온 오프라인 방문은 대시보드 셸로, 그 외는 오피스 셸로
        const dash = /\/dashboard(\/|$)/.test(url.pathname);
        const shell = dash
          ? ((await cache.match('./dashboard/index.html')) || (await cache.match('./index.html')))
          : ((await cache.match('./index.html')) || (await cache.match('./')));
        if (shell) return shell;
      }
      return new Response('오프라인 상태예요. 연결을 확인한 뒤 다시 열어 주세요.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
