/* Service Worker PWA SIAKAD & CBT SMP IT Hidayatul Mubtadi-ien
 * Strategi aman CBT:
 * - Tidak pernah meng-cache API Supabase, Realtime, LiveKit, /api/*, /.netlify/*, maupun berkas .apk.
 * - Navigasi halaman & ikon PWA selalu Network-First agar pembaruan Netlify & ikon langsung aktif.
 */

const CACHE_NAME = 'smpithm-pwa-shell-v3';
const SHELL_ASSETS = [
  '/site.webmanifest',
  '/icons/smpithm-logo-192.png',
  '/icons/smpithm-logo-256.png',
  '/icons/smpithm-logo-512.png',
];

const OFFLINE_HTML = `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Koneksi Terputus - SIAKAD SMP IT HM</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #F8F9FA;
      color: #1A1818;
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
      padding: 24px;
      box-sizing: border-box;
    }
    .card {
      max-width: 420px;
      width: 100%;
      background: #ffffff;
      border: 1px solid #E2E8F0;
      border-top: 4px solid #1E257F;
      border-radius: 16px;
      padding: 28px 24px;
      text-align: center;
      box-shadow: 0 10px 25px rgba(15, 23, 42, 0.08);
    }
    img { width: 72px; height: 72px; object-fit: contain; margin-bottom: 14px; }
    h1 { font-size: 18px; color: #1E257F; margin: 0 0 8px; }
    p { font-size: 13.5px; color: #6C757D; line-height: 1.55; margin: 0 0 20px; }
    button {
      background: #1E257F;
      color: #ffffff;
      border: 0;
      border-radius: 10px;
      padding: 10px 20px;
      font-size: 13.5px;
      font-weight: 700;
      cursor: pointer;
    }
    button:hover { background: #161b61; }
  </style>
</head>
<body>
  <div class="card">
    <img src="/icons/smpithm-logo-192.png" alt="Logo SMP IT HM" />
    <h1>Koneksi Internet Terputus</h1>
    <p>Pastikan perangkat terhubung ke internet atau jaringan sekolah untuk mengakses SIAKAD &amp; Ujian CBT SMP IT Hidayatul Mubtadi-ien.</p>
    <button type="button" onclick="window.location.reload()">Muat Ulang Halaman</button>
  </div>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/.netlify/') ||
    url.pathname.toLowerCase().endsWith('.apk')
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(OFFLINE_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          })
      )
    );
    return;
  }

  // Ikon PWA: Network-First agar pembaruan ikon tidak pernah tertahan cache lama
  if (url.pathname.startsWith('/icons/')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Font lokal: cache-first dengan pembaruan latar belakang
  if (url.pathname.startsWith('/fonts/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((res) => {
            if (res && res.status === 200) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
