import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import pg from "pg";
import { buildApp } from "../src/api/app.ts";

const mime: Record<string, string> = {
  ".html": "text/html", ".js": "application/javascript", ".css": "text/css",
  ".png": "image/png", ".webmanifest": "application/manifest+json",
};
const assets = resolve("dist/web");

async function signIn(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
  await page.getByLabel("Active branch", { exact: true }).waitFor();
}

// Phones keep Sign out in the More menu.
async function signOut(page: Page) {
  if ((page.viewportSize()?.width ?? 0) <= 620) await page.locator("#phone-more").click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
}

async function prepareSale(page: Page) {
  const open = page.getByRole("button", { name: "Open cash shift", exact: true });
  const prepare = page.getByRole("button", { name: "Prepare device", exact: true });
  await open.or(prepare).waitFor();
  if (await open.isVisible()) await open.click();
  await prepare.click();
  await page.getByText(/Device access until/).waitFor();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
}

export async function verifyOfflineBrowser(connectionString: string, rollout = false, offline = true) {
  const db = new pg.Pool({ connectionString });
  const app = buildApp(db, undefined, { mode: "demo" });
  const entry = await readFile(resolve(assets, "index.html"), "utf8");
  let release = false;
  let unavailableAsset = false;
  let unavailableApi = false;
  let dropSale = false;
  let holdSales = false;
  let droppedKey = "";
  let captiveSession = false;
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname.startsWith("/api/")) {
        if (captiveSession && url.pathname === "/api/session") {
          response.writeHead(200, { "content-type": "text/html" }).end("<title>Synthetic captive portal</title>");
          return;
        }
        if (unavailableApi) {
          response.writeHead(503).end();
          return;
        }
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(chunk);
        const content = Buffer.concat(chunks);
        const method = (request.method ?? "GET") as "GET" | "POST" | "PUT" | "DELETE";
        const sale = method === "POST" && /^\/api\/operations\/[^/]+\/sales$/.test(url.pathname);
        if (sale && (holdSales || (dropSale && droppedKey))) {
          response.writeHead(503).end();
          return;
        }
        const result = await app.inject({ url: url.pathname + url.search, method,
          headers: request.headers, payload: content.length ? content : undefined });
        if (sale && dropSale && result.statusCode === 200) {
          droppedKey = JSON.parse(content.toString()).requestKey;
          response.destroy();
          return;
        }
        response.writeHead(result.statusCode, result.headers).end(result.rawPayload);
        return;
      }
      const next = url.pathname.startsWith("/assets/next-");
      if (next && unavailableAsset) {
        response.writeHead(503).end();
        return;
      }
      const path = !extname(url.pathname) ? "/index.html"
        : next ? url.pathname.replace("/assets/next-", "/assets/") : url.pathname;
      const filename = resolve(assets, "." + path);
      if (!filename.startsWith(assets + sep)) {
        response.writeHead(404).end();
        return;
      }
      const body = path === "/index.html" && release
        ? entry.replaceAll("/assets/", "/assets/next-")
        : await readFile(filename);
      response.writeHead(200, { "content-type": mime[extname(path)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  try {
    await new Promise<void>((accept, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", accept);
    });
    const address = server.address();
    assert(address && typeof address !== "string");
    const origin = "http://127.0.0.1:" + address.port;
    const executablePath = process.env.OFFLINE_BROWSER_EXECUTABLE;
    const browser = await chromium.launch({ executablePath });
    try {
      if (offline) {
        const { rows: [branch] } = await db.query("SELECT id FROM ops.branches WHERE code='ILOILO-CITY-DEMO'");
        const { rows: [otherBranch] } = await db.query("SELECT id FROM ops.branches WHERE code='PAVIA-DEMO'");
        const { rows: [clerk] } = await db.query("SELECT id FROM ops.staff WHERE name='Demo Counter Staff'");
        const sku = "PHASE6-BROWSER-" + randomUUID().slice(0, 8).toUpperCase();
        const { rows: [product] } = await db.query(`INSERT INTO ops.products(sku,name,category,reorder_point)
          VALUES ($1,'Synthetic offline frame','Frames',0) RETURNING id`, [sku]);
        await db.query("INSERT INTO ops.stock_positions(branch_id,product_id) VALUES ($1,$2)", [branch.id, product.id]);
        await db.query(`INSERT INTO ops.movements(branch_id,product_id,actor_id,kind,quantity_delta,reason,reference)
          VALUES ($1,$2,$3,'receipt',10,'Synthetic browser fixture','PHASE6')`, [branch.id, product.id, clerk.id]);
        await db.query("INSERT INTO ops.checkout_prices(branch_id,product_id,unit_price) VALUES ($1,$2,12345)", [branch.id, product.id]);
        const scope = "?branch=" + branch.id;
        for (const width of [390, 768, 1280]) {
          const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width < 1000 });
          try {
            const page = await context.newPage();
            await page.goto(origin + "/checkout" + scope);
            await signIn(page, "Demo Cashier");
            await prepareSale(page);
            const secondTab = width === 1280 ? await context.newPage() : undefined;
            if (secondTab) {
              await secondTab.goto(origin + "/sync" + scope);
              await signIn(secondTab, "Demo Cashier");
            }
            if (width === 390) {
              const wallet = await context.newPage();
              await wallet.goto(origin + "/checkout" + scope);
              await signIn(wallet, "Demo Cashier");
              await wallet.getByRole("button", { name: "Add " + sku, exact: true }).click();
              await wallet.getByRole("button", { name: "E-wallet", exact: true }).click();
              await context.setOffline(true);
              await wallet.getByText(/You are offline. A sale with a customer/).first().waitFor();
              await wallet.getByRole("button", { name: "Complete sale" }).click();
              assert.equal(await wallet.getByText("Saved on this device. Pending sync.", { exact: true }).count(), 0);
              assert.equal(await wallet.getByLabel("Units, " + sku).inputValue(), "1");
              await wallet.close();
              console.log("An e-wallet sale was not taken offline and its cart stayed.");
            }
            await page.evaluate(() => localStorage.setItem("optical-theme", "dark"));
            await context.setOffline(true);
            await page.reload({ waitUntil: "domcontentloaded" });
            // The saved theme applies and every self-served font still loads with no network.
            const look = await page.evaluate(async (families) => ({
              theme: document.documentElement.dataset.theme,
              fonts: await Promise.all(families.map(async (name) => (await document.fonts.load(`600 16px "${name}"`)).length > 0)),
            }), ["Hanken Grotesk", "Ysabeau Office"]);
            assert.deepEqual(look, { theme: "dark", fonts: [true, true] });
            await page.evaluate(() => localStorage.removeItem("optical-theme"));
            await page.getByText(/Using branch snapshot from/).waitFor();
            await page.getByRole("button", { name: "Add " + sku, exact: true }).click();
            await page.getByLabel("Cash received (PHP)").fill("200");
            if (width === 390) {
              await page.evaluate(() => {
                const add = IDBObjectStore.prototype.add;
                IDBObjectStore.prototype.add = function (value, key) {
                  if (this.name !== "intents") return add.call(this, value, key);
                  IDBObjectStore.prototype.add = add;
                  throw new DOMException("Synthetic storage failure", "QuotaExceededError");
                };
              });
              await page.getByRole("button", { name: "Complete sale" }).click();
              await page.getByText("This sale could not be saved on the device. Keep the cart and retry.").first().waitFor();
              assert.equal(await page.getByLabel("Cash received (PHP)").inputValue(), "200");
              assert.equal(await page.getByText("Saved on this device. Pending sync.", { exact: true }).count(), 0);
              assert.equal(await page.getByLabel("Units, " + sku).inputValue(), "1");
            }
            await page.getByRole("button", { name: "Complete sale" }).click();
            await page.getByText("Saved on this device. Pending sync.", { exact: true }).waitFor();
            await page.locator(".sync-indicator").getByText(/Offline, 1 waiting/).waitFor();
            if (width === 390) await page.getByRole("listitem").filter({ hasText: sku }).getByText(/9 in stock/).first().waitFor();
            await page.goto(origin + "/sync" + scope);
            const card = page.locator("article").filter({ hasText: "Pending sync" });
            await card.getByText("Pending sync", { exact: true }).waitFor();
            const key = (await card.getByText(/Local reference/).innerText()).split(" ").at(-1);
            assert(key);
            if (secondTab) {
              await signOut(page);
              await secondTab.getByText("This account signed out in another tab.", { exact: true }).waitFor();
              holdSales = true;
              await context.setOffline(false);
              await signIn(page, "Demo Counter Staff");
              await page.goto(origin + "/sync" + scope);
              await page.getByText("No held sales on this device for this account and branch.", { exact: true }).waitFor();
              assert.equal(await page.getByText(key, { exact: false }).count(), 0);
              await signOut(page);
              await secondTab.close();
              await page.goto(origin + "/sync" + scope);
              await signIn(page, "Demo Cashier");
              console.log("Shared-device sign-out cleared both tabs and preserved the original cashier's queue.");
              await page.goto(origin + "/shifts" + scope);
              await page.getByText(/1 pending or under review for this shift/).waitFor();
              assert.equal(await page.getByRole("button", { name: "Submit count and close shift" }).count(), 0);
              await page.getByRole("button", { name: "Review shift queue" }).click();
              assert(new URL(page.url()).searchParams.get("shift"));
              await card.getByText("Pending sync", { exact: true }).waitFor();
              holdSales = false;
              await page.getByRole("button", { name: "Check connection and retry pending" }).click();
            }
            if (width === 768) {
              unavailableApi = true;
              unavailableAsset = true;
              release = true;
              await context.setOffline(false);
              // Exercise a partly deployed build in another tab while the original queue is pending.
              const update = await context.newPage();
              await update.goto(origin + "/sync" + scope);
              await update.close();
              await context.setOffline(true);
              await page.reload({ waitUntil: "domcontentloaded" });
              await card.getByText("Pending sync", { exact: true }).waitFor();
              unavailableAsset = false;
              await context.setOffline(false);
              await page.reload({ waitUntil: "domcontentloaded" });
              await page.waitForFunction(async () => {
                const cache = await caches.open("optical-shell-v3");
                const shell = await cache.match("/__optical_shell");
                return (await shell?.text())?.includes("/assets/next-");
              });
              await context.setOffline(true);
              await page.reload({ waitUntil: "domcontentloaded" });
              await card.getByText(key).waitFor();
              unavailableApi = false;
              console.log("Pending checkout survived an incomplete deployment and the next cached build.");
            }
            if (width === 390) {
              captiveSession = true;
              await context.setOffline(false);
              await page.getByText("Sync is waiting for the service or local storage. Pending work stays visible.", { exact: true }).waitFor();
              assert.equal((await db.query("SELECT count(*)::int AS total FROM ops.offline_commands WHERE request_key=$1",
                [key])).rows[0].total, 0);
              await card.getByText("Pending sync", { exact: true }).waitFor();
              captiveSession = false;
              dropSale = true;
              await page.getByRole("button", { name: "Check connection and retry pending" }).click();
              await page.waitForFunction(() => document.body.innerText.includes("Last attempt"));
              assert.equal(droppedKey, key);
              await card.getByText("Pending sync", { exact: true }).waitFor();
              await db.query(`UPDATE ops.demo_sessions SET expires_at=now()
                WHERE staff_id=(SELECT id FROM ops.staff WHERE name='Demo Cashier')`);
              await page.getByRole("button", { name: "Check connection and retry pending" }).click();
              await page.getByText("Sign in to sync", { exact: false }).waitFor();
              await card.getByText("Pending sync", { exact: true }).waitFor();
              await signOut(page);
              dropSale = false;
              await page.goto(origin + "/sync" + scope);
              await signIn(page, "Demo Cashier");
              console.log("Lost acknowledgement and expired sign-in recovered the original sale after reauthentication.");
            }
            await context.setOffline(false);
            const finished = page.locator("article").filter({ hasText: key });
            await finished.getByText("Synced", { exact: true }).waitFor();
            await finished.getByRole("button", { name: "Open posted sale" }).click();
            await page.getByRole("heading", { name: "Sales and balances" }).waitFor();
            const { rows: [posted] } = await db.query(`SELECT s.total::int,p.amount::int,m.quantity_delta::int
              FROM ops.offline_commands c JOIN ops.retail_sales s ON s.id=(c.result->>'id')::uuid
               JOIN ops.retail_cash_payments p ON p.sale_id=s.id JOIN ops.retail_sale_lines l ON l.sale_id=s.id
               JOIN ops.movements m ON m.id=l.movement_id WHERE c.request_key=$1 AND s.branch_id=$2`, [key, branch.id]);
            assert.deepEqual(posted, { total: 12345, amount: 12345, quantity_delta: -1 });
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
            if (width === 1280) {
              await page.evaluate(() => { window.print = () => { document.body.dataset.printed = "true"; }; });
              await page.getByRole("button", { name: "Print internal summary" }).click();
              assert(await page.locator("body[data-printed=true]").count());
              const { rows: [shift] } = await db.query(`SELECT sh.id,(sh.opening_cash+coalesce(sum(p.amount),0))::int AS cash
                FROM ops.counter_shifts sh LEFT JOIN ops.counter_posted_payments p ON p.shift_id=sh.id AND p.tender='cash'
                JOIN ops.staff s ON s.id=sh.cashier_id WHERE sh.branch_id=$1 AND s.name='Demo Cashier'
                AND sh.closed_at IS NULL GROUP BY sh.id`, [branch.id]);
              await page.goto(origin + "/shifts" + scope);
              await page.getByRole("heading", { name: "Shift summary" }).waitFor();
              const summary = page.locator(".shift-review dl");
              assert.deepEqual(await summary.locator("dt").allTextContents(), ["Sales rung up", "Card and e-wallet", "Refunds approved"]);
              assert(Number(await summary.locator("dd").first().textContent()) >= 1);
              await page.getByLabel("Cash counted (PHP)").fill(String(shift.cash / 100));
              assert.equal(await page.getByText("Expected cash", { exact: true }).count(), 0);
              await page.getByRole("button", { name: "Submit count and close shift" }).click();
              await page.getByText("Expected cash", { exact: true }).waitFor();
              assert.equal((await db.query("SELECT expected_cash::int AS cash FROM ops.counter_shifts WHERE id=$1",
                [shift.id])).rows[0].cash, shift.cash);
              await page.waitForFunction(() => new Promise<boolean>((done) => {
                const open = indexedDB.open("optical-operations");
                open.onsuccess = () => {
                  const db = open.result;
                  const request = db.transaction("scopes").objectStore("scopes").getAll();
                  request.onsuccess = () => {
                    done(request.result.every((scope) => !scope.shift));
                    db.close();
                  };
                };
              }));
              await context.setOffline(true);
              await page.goto(origin + "/checkout" + scope);
              await page.getByText("Reconnect and prepare this device with an open cash shift before accepting cash.").waitFor();
              console.log("Pending cash blocked blind close, then the posted sale printed and the closed shift stopped offline checkout.");
            }
            console.log("Offline production browser checkout passed at " + width + " CSS px.");
          } finally {
            release = unavailableAsset = unavailableApi = false;
            dropSale = holdSales = captiveSession = false;
            droppedKey = "";
            await context.close();
          }
        }
        const { rows: [cash] } = await db.query(`SELECT count(*)::int AS payments,sum(p.amount)::int AS cash
          FROM ops.retail_sale_lines l JOIN ops.retail_cash_payments p ON p.sale_id=l.sale_id WHERE l.product_id=$1`, [product.id]);
        assert.deepEqual(cash, { payments: 3, cash: 37035 });
        const upgraded = await browser.newContext({ viewport: { width: 768, height: 900 }, hasTouch: true });
        try {
          const page = await upgraded.newPage();
          await page.goto(origin + "/icon-192.png");
          const saleKey = randomUUID();
          const countKey = randomUUID();
          // The first release kept offline stock counts beside sales in the same store.
          await page.evaluate(({ actorId, branchId, saleKey, countKey }) => new Promise<void>((done, fail) => {
            const open = indexedDB.open("optical-operations", 1);
            open.onupgradeneeded = () => {
              for (const name of ["scopes", "intents"]) open.result.createObjectStore(name, { keyPath: "key" }).createIndex("actorId", "actorId");
            };
            open.onerror = () => fail(open.error);
            open.onsuccess = () => {
              const tx = open.result.transaction("intents", "readwrite");
              const entry = { actorId, branchId, createdAt: new Date().toISOString(), payload: {}, status: "review", message: "Synthetic hold" };
              tx.objectStore("intents").add({ ...entry, key: saleKey, mode: "sale", label: "Synthetic held sale" });
              tx.objectStore("intents").add({ ...entry, key: countKey, mode: "count", label: "Synthetic held count" });
              tx.oncomplete = () => { open.result.close(); done(); };
              tx.onabort = () => fail(tx.error);
            };
          }), { actorId: clerk.id, branchId: branch.id, saleKey, countKey });
          await page.goto(origin + "/sync" + scope);
          await signIn(page, "Demo Counter Staff");
          await page.getByRole("heading", { name: "Synthetic held sale" }).waitFor();
          assert.equal(await page.getByText("Synthetic held count").count(), 0);
          await page.getByLabel("Active branch", { exact: true }).selectOption(otherBranch.id);
          await page.getByText("No held sales on this device for this account and branch.", { exact: true }).waitFor();
          await page.getByLabel("Active branch", { exact: true }).selectOption(branch.id);
          await page.getByText(saleKey, { exact: false }).waitFor();
          await page.goto(origin + "/stock-counts" + scope);
          await page.getByText("This view is unavailable for your account.", { exact: true }).waitFor();
          console.log("The device storage update kept a held sale, cleared a saved stock count, and kept each branch's queue apart.");
        } finally { await upgraded.close(); }

        const temp = await realpath(tmpdir());
        const profile = await mkdtemp(join(temp, "optical-offline-browser-"));
        const options = { headless: true, executablePath, viewport: { width: 390, height: 900 } };
        let device: BrowserContext | undefined;
        try {
          device = await chromium.launchPersistentContext(profile, options);
          const page = device.pages()[0]!;
          await page.goto(origin + "/checkout" + scope);
          await signIn(page, "Demo Cashier");
          await prepareSale(page);
          const originalDevice = await page.evaluate(() => localStorage.getItem("optical.device"));
          assert(originalDevice);
          await device.setOffline(true);
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.getByRole("button", { name: "Add " + sku, exact: true }).click();
          await page.getByLabel("Cash received (PHP)").fill("200");
          await page.getByRole("button", { name: "Complete sale" }).click();
          await page.getByText("Saved on this device. Pending sync.", { exact: true }).waitFor();
          await page.goto(origin + "/sync" + scope);
          const card = page.locator("article").filter({ hasText: "Pending sync" });
          const key = (await card.getByText(/Local reference/).innerText()).split(" ").at(-1);
          assert(key);
          await device.close();

          device = await chromium.launchPersistentContext(profile, options);
          const reopened = await device.newPage();
          await reopened.goto(origin + "/sync" + scope);
          await signIn(reopened, "Demo Cashier");
          assert.equal(await reopened.evaluate(() => localStorage.getItem("optical.device")), originalDevice);
          const original = reopened.locator("article").filter({ hasText: key });
          await original.getByText("Synced", { exact: true }).waitFor();
          const { rows: [receipt] } = await db.query(`SELECT p.amount::int FROM ops.offline_commands c
            JOIN ops.retail_cash_payments p ON p.sale_id=(c.result->>'id')::uuid WHERE c.request_key=$1`, [key]);
          assert.equal(receipt.amount, 12345);
          console.log("A browser restart preserved the same device and pending sale, which posted after fresh sign-in.");
        } finally {
          await device?.close();
          const target = await realpath(profile);
          assert.equal(dirname(target), temp);
          await rm(target, { recursive: true, maxRetries: 3, retryDelay: 80 });
        }
      }
      if (rollout) {
        const { verifyDashboardBrowser } = await import("./verify-dashboard-browser.ts");
        await verifyDashboardBrowser(browser, origin, db);
        const { verifyMovedScreens, verifyRolloutBrowser } = await import("./verify-rollout-browser.ts");
        await verifyRolloutBrowser(browser, origin, db);
        await verifyMovedScreens(browser, origin, db);
      }
    } finally { await browser.close(); }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((accept) => server.close(() => accept()));
    await app.close();
  }
}
