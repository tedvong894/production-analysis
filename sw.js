// 生产经营分析系统 - Service Worker
// 修改此版本号即可强制所有客户端更新缓存
const CACHE_VERSION = 'v1.30.378';
const CACHE_NAME = 'production-analysis-' + CACHE_VERSION;

const urlsToCache = [
  './',
  './index.html',
  './chart.umd.min.js',
  './jspdf.umd.min.js',
  './html2canvas.min.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  // v1.30.378：单个资源超时/失败不再让整个 SW 安装失败，保证弱网下也能装上缓存
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(urlsToCache.map((u) => cache.add(u))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  // 清理旧版本缓存
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // 跨域请求（如 Supabase REST）与非 GET 请求：直接透传，不缓存
  let sameOrigin = false;
  try { sameOrigin = new URL(req.url).origin === self.location.origin; } catch (e) { sameOrigin = false; }
  if (!sameOrigin || req.method !== 'GET') {
    event.respondWith(fetch(req));
    return;
  }
  // v1.30.378：改为「缓存优先」。
  // 原网络优先策略在单机/弱网下每次打开都要先连 GitHub，网络慢就一直等 → 卡死进不了页面。
  // 现在命中缓存立即返回（秒开、离线可用），未命中才走网络并顺手写缓存。
  // 版本更新仍由页面内版本检查 banner 提示用户主动刷新，SW 本身不触发任何自动 reload。
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      });
    })
  );
});
