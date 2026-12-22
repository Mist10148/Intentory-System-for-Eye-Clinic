const SHELL = "optical-shell-v1";
const SHELL_PATH = "/__optical_shell";
const appRoutes = new Set(["/", "/branches", "/inventory", "/ledger", "/purchasing", "/transfers", "/patients",
  "/handoffs", "/appointments", "/clinical-admin", "/booking", "/checkout", "/stock-counts", "/sync", "/prices",
  "/jobs", "/sales", "/shifts", "/counter-settings"]);

async function updateShell(response) {
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) return;
  const html = await response.clone().text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
  if (!assets.length) return;
  const cache = await caches.open(SHELL);
  await cache.addAll([...new Set([...assets, "/icon-192.png", "/manifest.webmanifest"])]);
  await cache.put(SHELL_PATH, response);
}

self.addEventListener("install", (event) => {
  event.waitUntil(fetch("/", { cache: "reload" }).then(updateShell).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(Promise.all([self.clients.claim(), caches.keys().then((names) =>
    Promise.all(names.filter((name) => name.startsWith("optical-shell-") && name !== SHELL).map((name) => caches.delete(name))))]));
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== "GET") return;
  if (request.mode === "navigate" && appRoutes.has(url.pathname) && !url.searchParams.has("code") && !url.searchParams.has("state")) {
    const live = fetch(request);
    event.respondWith(live.catch(async () =>
      await (await caches.open(SHELL)).match(SHELL_PATH) ?? Response.error()));
    event.waitUntil(live.then((response) => updateShell(response.clone())).catch(() => {}));
  } else if (url.pathname.startsWith("/assets/") || url.pathname === "/icon-192.png" || url.pathname === "/manifest.webmanifest") {
    // Module requests include an Origin header. Cached assets are public and versioned.
    event.respondWith((async () => await (await caches.open(SHELL)).match(url.pathname, { ignoreVary: true }) ?? fetch(request))());
  }
});
