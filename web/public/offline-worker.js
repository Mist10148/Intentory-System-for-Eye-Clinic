const SHELL = "optical-shell-v2";
const LEGACY_SHELL = "optical-shell-v1";
const SHELL_PATH = "/__optical_shell";
const ASSETS = "X-Optical-Shell-Assets";
let updates = Promise.resolve();
const appRoutes = new Set(["/", "/branches", "/inventory", "/ledger", "/purchasing", "/transfers", "/patients",
  "/handoffs", "/appointments", "/clinical-admin", "/booking", "/checkout", "/stock-counts", "/sync", "/prices",
  "/jobs", "/sales", "/shifts", "/counter-settings"]);

function updateShell(response) {
  const task = updates.then(async () => {
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) {
      throw new Error("App shell unavailable");
    }
    const html = await response.text();
    const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]))];
    if (!assets.length) throw new Error("App shell assets missing");
    const cache = await caches.open(SHELL);
    const old = await cache.match(SHELL_PATH);
    const priorAssets = JSON.parse(old?.headers.get(ASSETS) ?? "[]");
    const paths = [...assets, "/icon-192.png", "/manifest.webmanifest"];
    const missing = (await Promise.all(paths.map(async (path) =>
      await cache.match(path, { ignoreVary: true }) ? null : path))).filter(Boolean);
    await cache.addAll(missing.map((path) => new Request(path, { cache: "reload", credentials: "omit" })));
    for (const path of missing) {
      const type = (await cache.match(path, { ignoreVary: true }))?.headers.get("content-type");
      if (!type || type.includes("text/html")) {
        await cache.delete(path, { ignoreVary: true });
        throw new Error("App shell asset unavailable");
      }
    }
    await cache.put(SHELL_PATH, new Response(html, { headers: {
      "Content-Type": "text/html; charset=utf-8", [ASSETS]: JSON.stringify(assets),
    } }));
    if (JSON.stringify(priorAssets) !== JSON.stringify(assets)) {
      const keep = new Set([...paths, ...priorAssets, SHELL_PATH]);
      const obsolete = (await cache.keys()).filter((request) => !keep.has(new URL(request.url).pathname));
      await Promise.all(obsolete.map((request) => cache.delete(request)));
      if (priorAssets.length) await caches.delete(LEGACY_SHELL);
    }
  });
  updates = task.catch(() => {});
  return task;
}

async function cached(path) {
  return await (await caches.open(SHELL)).match(path, { ignoreVary: true }) ??
    await caches.match(path, { cacheName: LEGACY_SHELL, ignoreVary: true });
}

self.addEventListener("install", (event) => {
  event.waitUntil(fetch("/", { cache: "reload", credentials: "omit" }).then(updateShell).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== "GET") return;
  if (request.mode === "navigate" && appRoutes.has(url.pathname) && !url.searchParams.has("code") && !url.searchParams.has("state")) {
    const live = fetch(request).then((response) => {
      if (response.status >= 500) throw new Error("App shell unavailable");
      return response;
    });
    event.waitUntil(live.then((response) => updateShell(response.clone())).catch(() => {}));
    event.respondWith(live.catch(async () => await cached(SHELL_PATH) ?? Response.error()));
  } else if (url.pathname.startsWith("/assets/") || url.pathname === "/icon-192.png" || url.pathname === "/manifest.webmanifest") {
    // Module requests include an Origin header. Cached assets are public and versioned.
    event.respondWith((async () => await cached(url.pathname) ?? fetch(request))());
  }
});
