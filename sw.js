// 生产经营分析系统 - Service Worker
// 修改此版本号即可强制所有客户端更新缓存
const CACHE_VERSION = 'v1.30.385';
const CACHE_NAME = 'production-analysis-' + CACHE_VERSION;

const urlsToCache = [
  './',
  './index.html',
  './chart.umd.min.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];
// v1.30.383：jspdf(364KB) / html2canvas(199KB) 不再预缓存 —— 它们只在导出 PDF 时按需加载，
//   由 fetch 里的运行时缓存写入当前缓存；旧版本缓存也不再删除，离线导出仍能命中旧缓存。
//   这样每次版本升级 SW 预缓存少下 ~563KB（手机端更新更快、更省流量）。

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
  let sameOrigin = false, pathname = '';
  try { const u = new URL(req.url); sameOrigin = u.origin === self.location.origin; pathname = u.pathname; } catch (e) { sameOrigin = false; }
  if (!sameOrigin || req.method !== 'GET') {
    event.respondWith(fetch(req));
    return;
  }
  // v1.30.383：版本探测请求（页面 fetch('sw.js?ts=...')）必须直连网络、绝不走缓存，
  //   否则读到的永远是缓存里的旧 sw.js，检测不到新版本。
  if (/\/sw\.js$/.test(pathname)) {
    event.respondWith(fetch(req));
    return;
  }
  // v1.30.379：三层兜底——当前版本缓存 → 任意旧版本缓存 → 网络。
  // v1.30.383：改为「先当前版本缓存」（caches.match 全局匹配按缓存创建顺序可能命中旧版，
  //   导致升级后永远返回旧 index.html），旧版本只作兜底。
  event.respondWith((async () => {
    try {
      const cur = await caches.open(CACHE_NAME);
      const hitCur = await cur.match(req, { ignoreSearch: true });
      if (hitCur) return hitCur;
    } catch (e) {}
    const names = await caches.keys();
    for (const n of names) {
      if (n === CACHE_NAME) continue;
      try {
        const c = await caches.open(n);
        const old = await c.match(req, { ignoreSearch: true });
        if (old) return old;
      } catch (e) {}
    }
    // v1.30.383：网络兜底加超时（9s）——缓存里没有的文件在弱网下不再无限干等；
    //   导航请求超时/失败时再兜一层「任意缓存里的 index.html」，最后才是离线提示页。
    try {
      const res = await fetchWithTimeout(req, 9000);
      if (res && res.status === 200) {
        const clone = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
      }
      return res;
    } catch (e) {
      if (req.mode === 'navigate') {
        const all = await caches.keys();
        for (const n of all) {
          try {
            const c = await caches.open(n);
            const idx = await c.match('./index.html');
            if (idx) return idx;
          } catch (e2) {}
        }
        return new Response('<!doctype html><meta charset="utf-8"><title>离线</title><p style="font:16px/1.6 sans-serif;padding:24px">暂时无法连接服务器。请稍后重试，本机数据不会丢失。</p>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
      }
      throw e;
    }
  })());
});

// v1.30.383：带超时的网络请求（只用于 SW 内部兜底，避免弱网下无限等待）
function fetchWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('network timeout')); } }, ms);
    fetch(req).then((r) => {
      if (done) return;
      done = true; clearTimeout(timer); resolve(r);
    }, (e) => {
      if (done) return;
      done = true; clearTimeout(timer); reject(e);
    });
  });
}
