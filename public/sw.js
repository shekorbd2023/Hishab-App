// Hishab service worker — keeps the pages and data you opened so the app works without internet.
// Writes made offline are queued in the page (src/lib/offline.ts), not here.
const VERSION = "v1";
const STATIC = `hishab-static-${VERSION}`;   // hashed JS/CSS/fonts: cache first, never changes
const PAGES = `hishab-pages-${VERSION}`;     // HTML pages + GET API data: network first, saved copy offline
const OFFLINE_URL = "/offline.html";
const MAX_PAGES = 250;
const SKIP = [/^\/api\/auth\//, /^\/api\/export/, /^\/api\/cron/, /^\/sw\.js$/, /^\/login/, /^\/signup/, /^\/forgot-password/];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(STATIC).then((c) => c.addAll([OFFLINE_URL, "/manifest.webmanifest"].filter(Boolean)).catch(() => c.add(OFFLINE_URL))));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("hishab-") && k !== STATIC && k !== PAGES) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trim() {
  const c = await caches.open(PAGES);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_PAGES; i++) await c.delete(keys[i]);
}

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms)); }

async function networkFirst(req, isPage) {
  const c = await caches.open(PAGES);
  try {
    const res = await Promise.race([fetch(req), timeout(isPage ? 8000 : 10000)]);
    if (res && res.ok && !res.redirected && res.type === "basic") {
      // remember when this copy was saved, so the page can say "saved at …" offline
      const body = await res.clone().blob();
      const headers = new Headers(res.headers);
      headers.set("x-hishab-saved", new Date().toISOString());
      headers.delete("vary");
      c.put(stripRsc(req.url), new Response(body, { status: res.status, statusText: res.statusText, headers })).then(trim).catch(() => {});
    }
    return res;
  } catch (err) {
    const hit = await c.match(stripRsc(req.url), { ignoreVary: true });
    if (hit) return hit;
    if (isPage) return (await caches.match(OFFLINE_URL)) || Response.error();
    return new Response(JSON.stringify({ error: "offline", offline: true }), { status: 503, headers: { "content-type": "application/json" } });
  }
}
const stripRsc = (u) => { const x = new URL(u); x.searchParams.delete("_rsc"); return x.toString(); };

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (SKIP.some((r) => r.test(url.pathname))) return;

  // Next.js client navigation (React Server Component payload): let it fail offline,
  // Next then does a normal page load, which we answer from the saved page below.
  if (req.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) {
    e.respondWith(fetch(req).catch(() => Response.error()));
    return;
  }
  if (url.pathname.startsWith("/_next/static/") || /\.(?:woff2?|ttf|png|jpg|jpeg|svg|ico|webp)$/.test(url.pathname)) {
    e.respondWith(caches.open(STATIC).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone()).catch(() => {});
      return res;
    }).catch(() => caches.match(req).then((r) => r || Response.error())));
    return;
  }
  if (req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html")) { e.respondWith(networkFirst(req, true)); return; }
  if (url.pathname.startsWith("/api/")) { e.respondWith(networkFirst(req, false)); return; }
});

self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type === "clear") e.waitUntil(caches.delete(PAGES));
  if (d.type === "warm" && Array.isArray(d.urls)) {
    // save the main screens in the background so they open offline even if not visited yet
    e.waitUntil((async () => {
      const c = await caches.open(PAGES);
      for (const u of d.urls.slice(0, 30)) {
        try {
          const res = await fetch(u, { credentials: "include", headers: { accept: "text/html" } });
          if (res.ok && !res.redirected) {
            const headers = new Headers(res.headers); headers.set("x-hishab-saved", new Date().toISOString()); headers.delete("vary");
            await c.put(new URL(u, self.location.origin).toString(), new Response(await res.blob(), { status: res.status, headers }));
          }
        } catch { /* offline again */ }
      }
    })());
  }
});
