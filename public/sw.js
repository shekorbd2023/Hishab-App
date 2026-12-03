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

// Slow-network rule: when a saved copy exists we wait at most a few seconds for the server, then show the
// saved copy (the page says so) while the fresh copy keeps downloading into the cache for next time.
const WAIT_WITH_COPY = 4000, WAIT_NO_COPY = 25000;
let lastStale = null; // { url, saved } — the page asks for it on load to show "saved copy" notice

// A saved page is useless offline without its JavaScript/CSS: Next loads each screen's own chunk files.
// So whenever a page is saved, every /_next/static file it mentions is saved too (once; they never change).
async function cacheAssets(html) {
  const urls = new Set();
  for (const m of html.matchAll(/\/_next\/static\/[^"'\\\s<>]+/g)) urls.add(m[0]);
  for (const m of html.matchAll(/(?:^|["\\])(static\/(?:chunks|css|media)\/[^"'\\\s<>]+)/g)) urls.add("/_next/" + m[1]);
  if (!urls.size) return;
  const c = await caches.open(STATIC);
  for (const u of urls) {
    try {
      if (await c.match(u)) continue;
      const r = await fetch(u);
      if (r.ok) await c.put(u, r);
    } catch { /* offline again: next time */ }
  }
  // old builds' files pile up after every update: keep the newest 800
  const keys = await c.keys();
  for (let i = 0; i < keys.length - 800; i++) if (!keys[i].url.endsWith(OFFLINE_URL)) await c.delete(keys[i]);
}

function save(c, req, res) {
  if (!(res && res.ok && !res.redirected && res.type === "basic")) return Promise.resolve();
  const isHtml = (res.headers.get("content-type") || "").includes("text/html");
  return res.clone().blob().then(async (body) => {
    // remember when this copy was saved, so the page can say "saved at …" offline
    const headers = new Headers(res.headers);
    headers.set("x-hishab-saved", new Date().toISOString());
    headers.delete("vary");
    await c.put(stripRsc(req.url), new Response(body, { status: res.status, statusText: res.statusText, headers }));
    await trim();
    if (isHtml) await cacheAssets(await body.text());
  }).catch(() => {});
}

async function networkFirst(e, req, isPage) {
  const c = await caches.open(PAGES);
  const net = fetch(req).then((res) => { e.waitUntil(save(c, req, res)); return res; });
  e.waitUntil(net.then(() => {}, () => {}));
  // "?new=1" (open the add dialog) uses the saved copy of the plain list page
  const hit = (await c.match(stripRsc(req.url), { ignoreVary: true })) || (await c.match(stripParam(req.url, "new"), { ignoreVary: true }));
  try {
    const res = await Promise.race([net, timeout(hit ? WAIT_WITH_COPY : WAIT_NO_COPY)]);
    if (isPage && lastStale && lastStale.url === stripRsc(req.url)) lastStale = null;
    return res;
  } catch (err) {
    if (hit) {
      if (isPage) lastStale = { url: stripRsc(req.url), saved: hit.headers.get("x-hishab-saved") || "" };
      return hit;
    }
    if (isPage) return (await caches.match(OFFLINE_URL)) || Response.error();
    return new Response(JSON.stringify({ error: "offline", offline: true }), { status: 503, headers: { "content-type": "application/json" } });
  }
}
const stripParam = (u, p) => { const x = new URL(stripRsc(u)); x.searchParams.delete(p); return x.toString(); };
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
    // On a stalled connection give up after 12 s, so Next falls back to a normal load (served below).
    e.respondWith(Promise.race([fetch(req), timeout(12000)]).catch(() => Response.error()));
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
  if (req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html")) { e.respondWith(networkFirst(e, req, true)); return; }
  if (url.pathname.startsWith("/api/")) { e.respondWith(networkFirst(e, req, false)); return; }
});

self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type === "clear") { lastStale = null; e.waitUntil(caches.delete(PAGES)); }
  if (d.type === "stale?" && e.ports && e.ports[0]) {
    const hit = lastStale && lastStale.url === d.url ? lastStale : null;
    e.ports[0].postMessage(hit);
  }
  if (d.type === "warm" && Array.isArray(d.urls)) {
    // save the main screens in the background so they open offline even if not visited yet
    e.waitUntil((async () => {
      const c = await caches.open(PAGES);
      for (const u of d.urls.slice(0, 30)) {
        try {
          const res = await fetch(u, { credentials: "include", headers: { accept: "text/html" } });
          if (res.ok && !res.redirected) {
            const headers = new Headers(res.headers); headers.set("x-hishab-saved", new Date().toISOString()); headers.delete("vary");
            const blob = await res.blob();
            await c.put(new URL(u, self.location.origin).toString(), new Response(blob, { status: res.status, headers }));
            await cacheAssets(await blob.text());
          }
        } catch { /* offline again */ }
      }
    })());
  }
});
