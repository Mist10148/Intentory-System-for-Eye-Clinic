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
      const targets = page.getByRole("heading", { name: "Monthly targets" });
      await targets.waitFor();
      const more = page.locator("summary").filter({ hasText: "Dates and more figures" });
      const health = page.getByRole("heading", { name: "Stock health" });
      assert.equal(await health.count(), 0, "The extra figures start closed");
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
      const dailyValues = page.getByText("View daily values", { exact: true });
      const trend = page.getByRole("table", { name: "Sales by posting date" });
      assert.equal(await trend.count(), 0);
      if (touch) await dailyValues.tap();
      else {
        await dailyValues.focus();
        await page.keyboard.press("Enter");
      }
      await trend.waitFor();
      const plot = page.locator(".sales-trend svg");
      await plot.waitFor();
      const slider = page.getByRole("slider", { name: "Inspect sales by day" });
      const dateRows = trend.getByRole("row");
      assert.equal(await dateRows.count(), 15);
      // The chart reads out the same day, amount and earlier amount as the table row.
      const reads = async (row: number) => {
        const spoken = await slider.getAttribute("aria-valuetext");
        const shown = await page.locator(".sales-trend .readout").innerText();
        for (const cell of await dateRows.nth(row).locator("th, td").allTextContents()) {
          assert(spoken?.includes(cell), spoken + " has " + cell);
          assert(shown.includes(cell), shown + " has " + cell);
        }
      };
      await reads(14);
      await slider.focus();
      await page.keyboard.press("Home");
      await reads(1);
      const bounds = await plot.boundingBox();
      assert(bounds);
      const rightEdge = { x: bounds.width - 2, y: 10 };
      if (touch) await plot.tap({ position: rightEdge }); else await plot.click({ position: rightEdge });
      await reads(14);
      if (touch) await more.tap();
      else {
        await more.focus();
        await page.keyboard.press("Enter");
      }
      await health.waitFor();
      const dates = page.getByRole("group", { name: "Dates" });
      assert.equal(await dates.getByRole("button", { name: "14 days" }).getAttribute("aria-pressed"), "true");
      const display = page.getByRole("group", { name: "Display" });
      const shownDisplay = () => page.evaluate(() => document.documentElement.dataset.display);
      if (width === 320) assert.equal(await shownDisplay(), "reduced", "Less motion on the device means the reduced display");
      const figures = await page.locator(".more-body").innerText();
      await display.getByRole("button", { name: "Reduced" }).click();
      assert.equal(await shownDisplay(), "reduced");
      const plain = (text: string) => text.replace(/Reduced now, to suit this device\n?/, "").trim();
      assert.equal(plain(await page.locator(".more-body").innerText()), plain(figures), "Both displays show the same values");
      await reads(14);
      await display.getByRole("button", { name: "Automatic" }).click();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
        "Dashboard with every section open overflows at " + width + " CSS px");
      await page.getByLabel("Active branch").selectOption(fixture.id);
      await page.waitForURL((url) => url.searchParams.get("branch") === fixture.id);
      await targets.waitFor();
      await health.waitFor();
      const lastSeven = dates.getByRole("button", { name: "7 days" });
      if (touch) await lastSeven.tap(); else await lastSeven.click();
      await page.getByRole("heading", { name: "Sales, last 7 days" }).waitFor();
      assert.equal(await lastSeven.getAttribute("aria-pressed"), "true");
      await dailyValues.click();
      await trend.waitFor();
      assert.equal(await dateRows.count(), 8);
      // A record opens for the chosen dates, and going back restores the branch, the dates and the open section.
      const item = page.locator(".more-body .bars a, .more-body .levels a").first();
      if (touch) await item.tap(); else await item.click();
      await page.getByRole("heading", { name: "Stock", exact: true }).waitFor();
      const stockPage = new URL(page.url()).searchParams;
      assert.equal(stockPage.get("positionBranch"), fixture.id);
      assert.equal(await page.getByRole("table", { name: "Stock", exact: true }).getByRole("row").count(), 2);
      await page.getByRole("link", { name: "Back to dashboard" }).click();
      await page.getByRole("heading", { name: "Sales, last 7 days" }).waitFor();
      await health.waitFor();
      assert.equal(new URL(page.url()).searchParams.get("branch"), fixture.id);
      assert.equal(new URL(page.url()).searchParams.has("positionBranch"), false);
      await dates.getByRole("button", { name: "14 days" }).click();
      const lowStock = page.getByRole("link", { name: /^Low-stock items/ });
      assert(await lowStock.evaluate((link) => link.getBoundingClientRect().height >= 44));
      if (touch) await lowStock.tap();
      else {
        await lowStock.focus();
        await page.keyboard.press("Enter");
      }
      await page.getByRole("heading", { name: "Stock needing attention" }).waitFor();
      const stockScope = new URL(page.url()).searchParams;
      assert.equal(stockScope.get("branch"), fixture.id);
      assert.equal(stockScope.get("to"), fixture.today);
      await page.getByRole("link", { name: "Back to dashboard" }).click();
      await page.getByRole("heading", { name: "Sales, last 14 days" }).waitFor();
      assert.equal(new URL(page.url()).searchParams.has("from"), false);
      await page.getByRole("link", { name: /Sales today/ }).click();
      await page.getByRole("heading", { name: "Sales", exact: true }).waitFor();
      await page.getByRole("link", { name: "Back to dashboard" }).click();
      await page.getByRole("heading", { name: "Sales, last 14 days" }).waitFor();
      await page.getByLabel("From", { exact: true }).fill(fixture.today);
      await page.getByLabel("To", { exact: true }).fill(fixture.today);
      await page.getByRole("button", { name: "Show these dates" }).click();
      await page.waitForURL((url) => url.searchParams.get("from") === fixture.today && url.searchParams.get("to") === fixture.today);
      await page.locator(".kpis").waitFor();
      assert.equal(await dates.locator("[aria-pressed=true]").count(), 0);
      // Daily alerts open the dashboard for one day.
      await page.goto(origin + "/dashboard?" + new URLSearchParams({ branch: fixture.id, from: fixture.today, to: fixture.today }));
      await dailyValues.click();
      const oneDay = page.locator(".sales-trend .readout time");
      await oneDay.waitFor();
      assert.equal(await oneDay.getAttribute("datetime"), fixture.today);
      assert.equal(await slider.count(), 0);
      await page.locator(".pipeline").getByRole("link", { name: /Ready/ }).focus();
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "Jobs: Ready" }).waitFor();
      const drilldown = new URL(page.url()).searchParams;
      assert.equal(drilldown.get("branch"), fixture.id);
      assert.equal(drilldown.get("from"), fixture.today);
      assert.equal(drilldown.get("status"), "ready");
      await page.getByRole("link", { name: "Back to dashboard" }).click();
      await targets.waitFor();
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
        await targets.waitFor();
        assert.deepEqual([...new URL(page.url()).searchParams], [...original]);
        await page.getByRole("link", { name: "View monthly performance" }).click();
        const targetRows = page.getByRole("table", { name: "Branch and cashier sales targets" });
        await page.getByText("View targets as a table").click();
        await targetRows.waitFor();
        assert.equal(await targetRows.getByText(/Pavia/).count(), 0);
        await page.getByLabel("Target branch").selectOption(fixture.id);
        await page.getByLabel("Target (PHP)", { exact: true }).fill("1500.50");
        await page.getByRole("button", { name: "Save target" }).click();
        await page.getByText("Monthly target saved.").waitFor();
        await page.locator(".targets").getByText("₱1,500.50").first().waitFor();
        assert.equal((await db.query("SELECT target::int FROM ops.sales_targets WHERE branch_id=$1 AND staff_id IS NULL ORDER BY month DESC LIMIT 1", [fixture.id])).rows[0].target,
          150050, "Targets are typed in pesos and kept in centavos");
        const outdated = async () => page.route(request, async (route) => {
          const response = await route.fetch();
          const report = await response.json();
          await route.fulfill({ response, json: { ...report, asOf: new Date(Date.now() - 360_000).toISOString() } });
        }, { times: 1 });
        const refresh = page.getByRole("button", { name: "Refresh", exact: true });
        await outdated();
        await page.goto(origin + "/dashboard?" + original);
        await page.getByText(/Stale snapshot/).waitFor();
        assert(await page.getByRole("region", { name: "Monthly targets" }).getByText("₱1,500.50").isVisible());
        await outdated();
        await refresh.click();
        await page.getByText("Refreshing dashboard…").waitFor({ state: "hidden" });
        assert(await page.getByText(/Stale snapshot/).isVisible());
        await page.route(request, (route) => route.fulfill({ status: 503 }));
        await refresh.click();
        await page.getByRole("alert").filter({ hasText: "Try again" }).waitFor();
        assert(await page.getByText(/Stale snapshot/).isVisible());
        assert(await targets.isVisible());
        await page.unroute(request);
        await page.route(request, (route) => route.fulfill({ status: 403 }));
        await refresh.click();
        await page.getByRole("alert").filter({ hasText: "Try again" }).waitFor();
        await targets.waitFor({ state: "detached" });
        assert.equal(await page.locator(".kpis").count(), 0);
        await page.unroute(request);
        await page.getByRole("button", { name: "Try again" }).click();
        await targets.waitFor();
        assert.equal(await page.getByText(/Stale snapshot/).count(), 0);
        await page.goto(origin + "/dashboard?from=2000-01-01&to=2000-01-01");
        await page.getByText("No sales or corrections posted in these dates.").waitFor();
        await page.getByText("No customer issues in these dates.").waitFor();
        assert.equal(await slider.count(), 0);
      }
      console.log("Dashboard layout, scope and targets passed at " + width + " CSS px.");
    } finally {
      await context.close();
    }
  }
}
