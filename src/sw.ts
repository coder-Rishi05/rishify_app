/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute, setCatchHandler } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';

declare let self: ServiceWorkerGlobalScope;

// Clean stale precache versions from older deploys
cleanupOutdatedCaches();

// Precache Vite-built app shell assets (HTML, JS, CSS, SVG, icons, manifest)
precacheAndRoute(self.__WB_MANIFEST);

// Activate immediately on first install / skipWaiting message
clientsClaim();

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

// Do NOT register a handler for /api/* — letting the browser handle API & /api/stream
// fetches natively avoids Workbox throwing uncaught "no-response" rejections on network resets.

// Best-effort bounded cache for remote cover art thumbnails
const artworkCache = new CacheFirst({
  cacheName: 'rishify-artwork-v1',
  plugins: [
    new ExpirationPlugin({
      maxEntries: 120,
      maxAgeSeconds: 7 * 24 * 60 * 60, // 7 days
      purgeOnQuotaError: true,
    }),
  ],
});

registerRoute(
  ({ url, request }) =>
    request.destination === 'image' &&
    (url.hostname === 'i.ytimg.com' ||
      url.hostname.endsWith('.ytimg.com') ||
      url.hostname === 'lh3.googleusercontent.com' ||
      url.hostname.endsWith('.googleusercontent.com')),
  async (args) => {
    try {
      return await artworkCache.handle(args);
    } catch {
      return Response.error();
    }
  },
);

// Graceful fallback handler prevents uncaught Workbox "no-response" rejections
setCatchHandler(async ({ request }) => {
  if (request.destination === 'image') {
    return Response.error();
  }
  return Response.error();
});

// Offline SPA fallback for client routes (/, /search, /library, /playlist/:id, /stats, /settings)
const navigationHandler = createHandlerBoundToURL('/index.html');
registerRoute(
  new NavigationRoute(navigationHandler, {
    denylist: [/^\/api\//, /^\/favicon\.ico$/],
  }),
);
