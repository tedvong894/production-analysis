// 生产经营分析系统 - Service Worker
// 修改此版本号即可强制所有客户端更新缓存
const CACHE_VERSION = 'v1.30.379';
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
  // v1.30.379：必须等预缓存完成再 skipWaiting。
  // 原写法在 install 里同步 skipWaiting → 新 SW 立即 activate 并删掉旧缓存，
  // 而新缓存还在慢网里下载 → 新旧缓存两头空 → 关掉重开卡死。
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(urlsToCache.map((u) => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  // v1.30.379：不再删除旧版本缓存——弱网下新缓存可能没装完，旧缓存是唯一能秒开的东西。
  // 旧缓存保留在 fetch 里作为兜底；空间占用很小，多版本共存不影响使用。
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  let sameOrigin = false;
  try { sameOrigin = new URL(req.url).origin === self.location.origin; } catch (e) { sameOrigin = false; }
  if (!sameOrigin || req.method !== 'GET') {
    event.respondWith(fetch(req));
    return;
  }
  // v1.30.379：三层兜底——当前版本缓存 → 任意旧版本缓存 → 网络。
  // 任何一层命中都不联外网，彻底消除弱网下首屏干等；全部失败给离线提示而非白屏。
  event.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const names = await caches.keys();
    for (const n of names) {
      if (n === CACHE_NAME) continue;
      const c = await caches.open(n);
      const old = await c.match(req, { ignoreSearch: true });
      if (old) return old;
    }
    try {
      const res = await fetch(req);
      if (res && res.status === 200) {
        const clone = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
      }
      return res;
    } catch (e) {
      if (req.mode === 'navigate') {
        return new Response('<!doctype html><meta charset="utf-8"><title>离线</title><p style="font:16px/1.6 sans-serif;padding:24px">暂时无法连接服务器。请稍后重试，本机数据不会丢失。</p>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
      }
      throw e;
    }
  })());
});
