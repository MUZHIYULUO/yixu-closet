/*
 * 衣序 · iPhone 离线缓存 Service Worker（sw.js）
 *
 * - 预缓存整个应用外壳；只有全部资源缓存成功，安装才算完成并激活。
 * - 所有路径均为相对路径，可在 GitHub Pages 子路径（如 /yixu-closet/）下工作。
 * - 缓存名带脚本所在目录与版本号；升级只清理同目录旧版本缓存。
 * - 页面通过 YIXU_OFFLINE_STATUS 询问缓存完整性，确认全部预缓存文件存在后才提示“离线已准备好”。
 * - 发布新版本时同时修改 CACHE_VERSION（与 pwa.js 中 EXPECTED_SW_VERSION 保持一致）。
 */
'use strict';

const CACHE_VERSION = 'ios-10';
const CACHE_PREFIX = 'yixu-closet-shell:';
const APP_BASE_PATH = new URL('./', self.location.href).pathname;
const CACHE_NAME = `${CACHE_PREFIX}${APP_BASE_PATH}|${CACHE_VERSION}`;

const PRECACHE_URLS = [
  './index.html',
  './style.css',
  './assets/samples.css',
  './assets/wardrobe.png',
  './storage.js',
  './app.js',
  './boot.js',
  './theme.js',
  './categories.js',
  './outfits.js',
  './cutout.js',
  './wear.js',
  './pwa.js',
  './backup.js',
  './editor.js',
  './manifest.webmanifest',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon-180.png',
];

function absoluteUrl(relative) {
  return new URL(relative, self.location.href).href;
}

function normalizeAssetUrl(input) {
  const url = new URL(input, self.location.href);
  url.hash = '';
  url.search = '';
  return url.href;
}

function inAppScope(url) {
  const base = new URL('./', self.location.href);
  return url.origin === base.origin && url.pathname.startsWith(base.pathname);
}

function offlineText(message) {
  return new Response(message, {
    status: 503,
    statusText: 'Offline',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

async function broadcastReady() {
  if (!self.clients || typeof self.clients.matchAll !== 'function') return;
  try {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      client.postMessage({ type: 'YIXU_OFFLINE_READY', version: CACHE_VERSION });
    }
  } catch {
    // 广播失败不影响缓存；页面仍会主动查询状态。
  }
}

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // 逐个以 reload 请求预缓存，失败会中止安装（不会产生半缓存版本）。
      for (const relative of PRECACHE_URLS) {
        const request = new Request(absoluteUrl(relative), { cache: 'reload' });
        const response = await fetch(request);
        if (!response || !response.ok) throw new Error('precache failed: ' + relative);
        await cache.put(request, response);
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const ownPrefix = `${CACHE_PREFIX}${APP_BASE_PATH}|`;
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(key => key.startsWith(ownPrefix) && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      );
      await self.clients.claim();
      await broadcastReady();
    })()
  );
});

async function handleNavigation() {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(absoluteUrl('./index.html'));
  if (cached) return cached;
  try {
    return await fetch(absoluteUrl('./index.html'));
  } catch {
    return offlineText('当前离线，且应用首页尚未缓存，请联网后重新打开。');
  }
}

async function handleAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cacheKey = normalizeAssetUrl(request.url);
  const cached = await cache.match(cacheKey);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type !== 'opaque') {
      await cache.put(cacheKey, response.clone());
    }
    return response;
  } catch {
    return offlineText('当前离线，无法获取该资源。');
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (!inAppScope(url)) return;

  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(handleNavigation());
    return;
  }

  event.respondWith(handleAsset(request));
});

self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type === 'YIXU_OFFLINE_STATUS') {
    event.waitUntil((async () => {
      const port = event.ports && event.ports[0];
      if (!port) return;
      try {
        const cache = await caches.open(CACHE_NAME);
        let missingCount = 0;
        for (const relative of PRECACHE_URLS) {
          const response = await cache.match(absoluteUrl(relative));
          if (!response) missingCount += 1;
        }
        port.postMessage({
          type: 'YIXU_OFFLINE_STATUS',
          version: CACHE_VERSION,
          ready: missingCount === 0,
          missingCount,
        });
      } catch {
        port.postMessage({
          type: 'YIXU_OFFLINE_STATUS',
          version: CACHE_VERSION,
          ready: false,
          missingCount: PRECACHE_URLS.length,
        });
      }
    })());
  } else if (data.type === 'YIXU_SKIP_WAITING') {
    if (typeof self.skipWaiting === 'function') self.skipWaiting();
  }
});
