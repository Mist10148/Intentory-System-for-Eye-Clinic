import assert from "node:assert/strict";
import type { Browser } from "playwright";
import type { Pool } from "pg";

export async function verifyDashboardBrowser(browser: Browser, origin: string, db: Pool) {
  const { rows: [fixture] } = await db.query(`
    SELECT id, (now() AT TIME ZONE 'Asia/Manila')::date::text AS today
    FROM ops.branches WHERE code='ILOILO-CITY-DEMO'`);
  assert(fixture);
  for (const width of [1440, 1280, 1024, 768, 390, 360, 320]) {
    const touch = width <= 1024;
    const context = await browser.newContext({
      viewport: { width, height: width === 1024 ? 768 : 900 }, hasTouch: touch, serviceWorkers: "block",
      reducedMotion: width === 320 ? "reduce" : "no-preference",
    });
    try {
      const page = await context.newPage();
      const request = "**/api/reports/dashboard?**";
      const pending = Promise.withResolvers<void>();
      let performanceReads = 0;
      page.on("request", (entry) => {
        if (new URL(entry.url()).pathname === "/api/reports/performance") performanceReads++;
      });
      if (width === 1440) {
        await page.route(request, async (route) => { await pending.promise; await route.continue(); }, { times: 1 });
      }
      await page.goto(origin + "/dashboard");
      await page.getByRole("button", { name: "Demo Owner", exact: true }).click();
      if (width === 1440) {
        await page.getByRole("status").filter({ hasText: "Loading dashboard" }).waitFor();
        assert.equal(await page.getByRole("heading", { name: "Monthly targets" }).count(), 0);
        pending.resolve();
      }
      const cards = page.locator(".kpis a > span");
      await cards.first().waitFor();
      assert.deepEqual(await cards.allTextContents(), ["Sales today", "Open job orders", "Low-stock items", "Expired prescriptions"]);
      await page.getByText("Dates and more figures", { exact: true }).click();
      await page.getByRole("heading", { name: "Stock health" }).waitFor();
      assert.equal(performanceReads, 0);
      const current = page.getByRole("region", { name: "Current snapshot" });
      const selected = page.getByRole("region", { name: "Selected dates" });
      await current.getByRole("link", { name: /Outstanding balances/ }).waitFor();
      await selected.getByRole("link", { name: /Net collections/ }).waitFor();
      const attention = page.getByRole("region", { name: "Needs attention" }).getByRole("link");
      const titles = await attention.allTextContents();
      const priorities = [/^(Low stock|Out of stock)/, /^Late/, /^Transfer/, /^Shift/, /^Balance/, /^Recall/, /^Pickup/];
      const ordered = titles.map((title) => priorities.findIndex((pattern) => pattern.test(title)));
      assert.deepEqual(ordered, ordered.toSorted((a, b) => a - b));
      assert(titles.length > 0 && !ordered.includes(-1), "Every notice says what kind it is: " + titles.join(" | "));
      assert.match(await page.locator(".brand").innerText(), /Demo data/);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
        "Dashboard overflows at " + width + " CSS px");
      if (width === 768) {
        await page.getByRole("button", { name: "More" }).click();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
        await page.getByRole("button", { name: "More" }).click();
      }
      const dashboard = page.locator(".dashboard");
      const dailyValues = page.getByText("View daily values", { exact: true });
      const trend = page.getByRole("table", { name: "Sales by posting date" });
      const presets = page.getByRole("group", { name: "Date presets" });
      assert.equal(await presets.getByRole("button", { name: "Last 14 days" }).getAttribute("aria-pressed"), "true");
      if (width <= 390) {
        const top = await presets.getByRole("button").evaluateAll((buttons) =>
          buttons.map((button) => button.getBoundingClientRect().top));
        assert.equal(new Set(top).size, 1, "Presets should fit on one row on phones.");
      }
      assert.equal(await trend.count(), 0);
      if (touch) await dailyValues.tap();
      else {
        await dailyValues.focus();
        await page.keyboard.press("Enter");
      }
      await trend.waitFor();
      const values = await trend.innerText();
      const plot = page.locator(".dashboard-trend svg");
      await plot.waitFor();
      const slider = page.getByRole("slider", { name: "Inspect sales by day" });
      const dateRows = trend.getByRole("row");
      const point = async (row: number) => (await dateRows.nth(row).locator("th, td").allTextContents()).join(", ");
      const firstPoint = await point(1);
      const lastPoint = await point(14);
      assert.equal(await slider.getAttribute("aria-valuetext"), lastPoint);
      await slider.focus();
      await page.keyboard.press("Home");
      assert.equal(await slider.getAttribute("aria-valuetext"), firstPoint);
      const bounds = await plot.boundingBox();
      assert(bounds);
      const rightEdge = { x: bounds.width - 2, y: 10 };
      if (touch) await plot.tap({ position: rightEdge }); else await plot.click({ position: rightEdge });
      assert.equal(await slider.getAttribute("aria-valuetext"), lastPoint);
      if (width === 320) {
        assert.equal(await dashboard.getAttribute("data-display"), "reduced");
      } else {
        assert.equal(await page.locator(".dashboard-trend-detail").count(), 1);
      }
      await page.getByLabel("Display", { exact: true }).selectOption("reduced");
      assert.equal(await dashboard.getAttribute("data-display"), "reduced");
      assert.equal(await page.locator(".dashboard-trend-detail").count(), 0);
      assert.equal(await page.getByLabel("From", { exact: true }).evaluate((element) => getComputedStyle(element).boxShadow), "none");
      assert.equal(await slider.getAttribute("aria-valuetext"), lastPoint);
      await slider.focus();
      await page.keyboard.press("Home");
      assert.equal(await slider.getAttribute("aria-valuetext"), firstPoint);
      assert.equal(await trend.innerText(), values);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
        "Dashboard with expanded daily values overflows at " + width + " CSS px");
      await page.getByLabel("Active branch").selectOption(fixture.id);
      await page.getByRole("heading", { name: "Stock health" }).waitFor();
      assert.equal(await page.getByLabel("Display", { exact: true }).inputValue(), "reduced");
      const lastSeven = presets.getByRole("button", { name: "Last 7 days" });
      if (touch) await lastSeven.tap();
      else {
        await lastSeven.focus();
        await page.keyboard.press("Enter");
      }
      await page.getByRole("heading", { name: "Stock health" }).waitFor();
      assert.equal(await lastSeven.getAttribute("aria-pressed"), "true");
      await dailyValues.click();
      await trend.waitFor();
      assert.equal(await dateRows.count(), 8);
      const stockMetric = current.getByRole("link", { name: /Stock available/ });
      assert(await stockMetric.evaluate((link) => link.getBoundingClientRect().height >= 44));
      if (touch) await stockMetric.tap();
      else {
        await stockMetric.focus();
        await page.keyboard.press("Enter");
      }
      await page.getByRole("heading", { name: "Stock", exact: true }).waitFor();
      const stockScope = new URL(page.url()).searchParams;
      assert.equal(stockScope.get("branch"), fixture.id);
      assert.equal(stockScope.get("to"), fixture.today);
      assert(stockScope.has("from"));
      await page.getByRole("link", { name: "Back to dashboard" }).click();
      await page.getByRole("heading", { name: "Stock health" }).waitFor();
      assert.equal(await lastSeven.getAttribute("aria-pressed"), "true");
      assert.equal(new URL(page.url()).searchParams.has("from"), false);
      const dates = page.getByLabel("From", { exact: true });
      await dates.fill(fixture.today);
      await page.getByLabel("Through", { exact: true }).fill(fixture.today);
      await page.getByRole("button", { name: "Apply dates" }).click();
      assert.equal(await lastSeven.getAttribute("aria-pressed"), "false");
      await dailyValues.click();
      const oneDay = page.locator(".dashboard-day time");
      await oneDay.waitFor();
      assert.equal(await oneDay.getAttribute("datetime"), fixture.today);
      assert.equal(await slider.count(), 0);
      await page.getByRole("link", { name: "Ready for pickup", exact: true }).focus();
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "Jobs · Ready" }).waitFor();
      const drilldown = new URL(page.url()).searchParams;
      assert.equal(drilldown.get("branch"), fixture.id);
      assert.equal(drilldown.get("from"), fixture.today);
      assert.equal(drilldown.get("status"), "ready");
      await page.getByRole("link", { name: "Back to dashboard" }).click();
      await page.getByRole("heading", { name: "Stock health" }).waitFor();
      const movement = page.getByRole("region", { name: "Item movement" });
      const item = movement.getByRole("link").first();
      if (touch) await item.tap(); else await item.click();
      await page.getByRole("heading", { name: "Stock", exact: true }).waitFor();
      const stockPage = new URL(page.url()).searchParams;
      assert.equal(stockPage.get("branch"), fixture.id);
      assert.equal(stockPage.get("positionBranch"), fixture.id);
      assert(stockPage.has("record"));
      await page.getByRole("link", { name: "Back to dashboard" }).click();
      await page.getByRole("heading", { name: "Stock health" }).waitFor();
      if (width === 1440) {
        const original = new URLSearchParams({
          compare: fixture.id, from: fixture.today, to: fixture.today,
        });
        await page.goto(origin + "/dashboard?" + original);
        await page.getByRole("link", { name: /Low-stock items/ }).click();
        await page.getByRole("heading", { name: "Stock needing attention" }).waitFor();
        const exceptionScope = new URL(page.url()).searchParams;
        assert.equal(exceptionScope.get("compare"), fixture.id);
        assert.equal(exceptionScope.get("exception"), "true");
        await page.getByRole("link", { name: "Back to dashboard" }).click();
        await page.getByRole("heading", { name: "Stock health" }).waitFor();
        assert.deepEqual([...new URL(page.url()).searchParams], [...original]);
        const reorder = page.getByRole("heading", { name: "Reorder queue" }).locator("..");
        await reorder.getByRole("link").first().click();
        await page.getByRole("heading", { name: "Stock", exact: true }).waitFor();
        const positions = page.getByRole("table", { name: "Stock", exact: true }).getByRole("row");
        assert.equal(await positions.count(), 2);
        await page.getByRole("link", { name: "Back to dashboard" }).click();
        await page.getByRole("heading", { name: "Reorder queue" }).waitFor();
        assert.deepEqual([...new URL(page.url()).searchParams], [...original]);
        await page.getByRole("link", { name: "View monthly performance" }).click();
        const targetRows = page.getByRole("table", { name: "Branch and cashier sales targets" });
        await targetRows.waitFor();
        assert.equal(await targetRows.getByText(/Pavia/).count(), 0);
        await page.getByLabel("Target branch").selectOption(fixture.id);
        await page.getByLabel("Target (PHP)", { exact: true }).fill("1500.50");
        await page.getByRole("button", { name: "Save target" }).click();
        await page.getByText("Monthly target saved.").waitFor();
        assert.equal((await db.query("SELECT target::int FROM ops.sales_targets WHERE branch_id=$1 AND staff_id IS NULL ORDER BY month DESC LIMIT 1", [fixture.id])).rows[0].target,
          150050, "Targets are typed in pesos and kept in centavos");
        await page.goto(origin + "/dashboard?" + original);
        await page.getByRole("heading", { name: "Stock health" }).waitFor();
        await page.route(request, async (route) => {
          const response = await route.fetch();
          const report = await response.json();
          await route.fulfill({ response, json: { ...report, asOf: new Date(Date.now() - 360_000).toISOString() } });
        }, { times: 1 });
        const refresh = page.getByRole("button", { name: "Refresh dashboard" });
        await refresh.click();
        await page.getByText(/Stale snapshot/).waitFor();
        await page.getByText("Refreshing dashboard…").waitFor({ state: "hidden" });
        assert(await page.getByText(/Stale snapshot/).isVisible());
        await page.route(request, (route) => route.fulfill({ status: 503 }));
        await refresh.click();
        await page.getByRole("alert").filter({ hasText: "Try again" }).waitFor();
        assert(await page.getByText(/Stale snapshot/).isVisible());
        assert(await page.getByRole("heading", { name: "Stock health" }).isVisible());
        assert(await page.getByRole("heading", { name: "Monthly targets" }).isVisible());
        await page.unroute(request);
        await refresh.click();
        await page.getByText(/Stale snapshot/).waitFor({ state: "hidden" });
        await page.route(request, (route) => route.fulfill({ status: 403 }));
        await refresh.click();
        await page.getByRole("alert").filter({ hasText: "Try again" }).waitFor();
        assert.equal(await page.getByRole("heading", { name: "Stock health" }).count(), 0);
        assert.equal(await page.getByRole("heading", { name: "Monthly targets" }).count(), 0);
        await page.unroute(request);
        await page.goto(origin + "/dashboard?from=2000-01-01&to=2000-01-01");
        await page.getByText("No sales or corrections posted in these dates.").waitFor();
        await page.getByText("No customer issues in these dates.").waitFor();
        assert.equal(await slider.count(), 0);
      }
      console.log("Dashboard layout, scope and reduced display passed at " + width + " CSS px.");
    } finally {
      await context.close();
    }
  }
  return fixture.today as string;
}
