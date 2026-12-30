/* 医学学习站 · Service Worker（预缓存 + 离线优先）
   ==================================================================
   策略总览：
     · 安装时预缓存全部 JS/CSS/字体（约 150KB，一次性）
     · 页面导航：缓存优先 + 后台更新（stale-while-revalidate）
       → 第二次打开起秒开，同时保证能拿到新版本
     · 题库分片 / JSON：缓存优先 + 后台更新
     · 图片：缓存优先，离线给占位图
     · 脚本按需加载（mock/paper/ai-window）也会被自动缓存

   注意：必须在 http(s) 下运行，file:// 不生效。
   ================================================================== */
'use strict';

var CACHE = 'medstudy-v44';

/* 首屏必需（一次装好，之后秒开） */
var CORE = [
  './',
  './index.html', './bank.html', './subject.html', './quiz.html',
  './wrong.html', './review.html', './settings.html', './history.html',
  './paper.html', './rescue.html', './search.html', './books.html',
  './book.html', './docs.html', './patho.html',
  './manifest.webmanifest',
  './css/app.css', './css/v28.css', './css/v29-patho.css', './css/v30.css', './css/v31.css', './css/v32.css', './css/v34.css',
  './js/core.js', './js/kbsearch.js', './js/store3.js', './js/shell.js', './js/v30.js', './js/v31.js', './js/v31-snapshot.js', './js/p32-table.js',
  './js/mock.js', './js/paper.js', './js/ai-window.js', './js/cloud-ai.js',
  './js/vendor/panzoom.js', './js/qr-card.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      // 逐个 fetch + put：比 cache.add 可靠（add 遇到个别失败会静默跳过）
      return Promise.all(CORE.map(function (u) {
        return fetch(u, { cache: 'reload' }).then(function (res) {
          if (res && res.ok) return c.put(u, res);
          return null;
        }).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

/** 离线占位图 */
var PLACEHOLDER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">' +
  '<rect width="640" height="480" fill="#f6f8fa"/>' +
  '<text x="320" y="246" font-family="sans-serif" font-size="22" fill="#98a7ae" text-anchor="middle">' +
  '这张图还没有缓存</text>' +
  '<text x="320" y="280" font-family="sans-serif" font-size="16" fill="#b6c2c8" text-anchor="middle">' +
  '联网打开一次后即可离线查看</text></svg>';

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // ① 页面导航：缓存优先（秒开）+ 后台更新
  if (req.mode === 'navigate') {
    e.respondWith(
      caches.match(req, { ignoreSearch: true }).then(function (hit) {
        // 后台静默更新
        var net = fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put(req, copy); });
          }
          return res;
        }).catch(function () { return hit; });
        // 有缓存就立刻返回，没有就等网络
        return hit || net;
      }).catch(function () {
        return caches.match('./index.html');
      })
    );
    return;
  }

  // ② 题库分片 / JSON：缓存优先 + 后台更新
  if (/\.json$/i.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then(function (hit) {
        var net = fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put(req, copy); });
          }
          return res;
        }).catch(function () { return hit; });
        return hit || net;
      })
    );
    return;
  }

  // ③ 图片：缓存优先，离线给占位图
  if (/\.(webp|png|jpe?g|gif|svg|ico)$/i.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put(req, copy); });
          }
          return res;
        }).catch(function () {
          return new Response(PLACEHOLDER_SVG, {
            headers: { 'Content-Type': 'image/svg+xml' }
          });
        });
      })
    );
    return;
  }

  // ④ JS/CSS/字体：网络优先，失败才回缓存
  //
  //  原来是「缓存优先 + 后台更新」——上线新版本后，访问过的浏览器
  //  会一直用缓存里的旧脚本，新版代码要等下一次访问才生效。
  //  这次就因为 sw.js 与 js/*.js 一起改，导致已装 SW 的浏览器里
  //  ai-window.js 还是旧的（window.SLAI 是 undefined）。
  //  脚本和样式必须网络优先，离线时再用缓存兜底。
  var isCode = /\.(js|css|woff2?|ttf|otf)$/i.test(url.pathname);
  if (isCode) {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        // 资源 URL 带 ?v=v44 版本号，预缓存的是不带参数的 URL：离线兜底要忽略查询串
        return caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || Response.error(); });
      })
    );
    return;
  }

  // ⑤ 其余静态资源：缓存优先 + 后台更新
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});

/** 页面消息：跳过等待 / 预取 */
self.addEventListener('message', function (e) {
  var data = e.data || {};
  if (data.type === 'SKIP_WAITING') { self.skipWaiting(); return; }
  if (data.type === 'PREFETCH' && Array.isArray(data.urls)) {
    e.waitUntil(
      caches.open(CACHE).then(function (c) {
        return Promise.all(data.urls.map(function (u) {
          return fetch(u, { cache: 'reload' }).then(function (res) {
            if (res && res.ok) return c.put(u, res);
            return null;
          }).catch(function () { return null; });
        }));
      })
    );
  }
});
