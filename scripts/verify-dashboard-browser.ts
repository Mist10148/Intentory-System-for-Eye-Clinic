import assert from "node:assert/strict";
import type { Browser } from "playwright";
import type { Pool } from "pg";

export async function verifyDashboardBrowser(browser: Browser, origin: string, db: Pool) {
  const { rows: [fixture] } = await db.query(`
    SELECT id, (now() AT TIME ZONE 'Asia/Manila')::date::text AS today
    FROM ops.branches WHERE code='ILOILO-CITY-DEMO'`);
  assert(fixture);
  for (const width of [1440, 768, 360, 320]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 }, hasTouch: width < 1000, serviceWorkers: "block",
      reducedMotion: width === 320 ? "reduce" : "no-preference",
    });
    try {
      const page = await context.newPage();
      await page.goto(origin + "/dashboard");
      await page.getByRole("button", { name: "Demo Owner", exact: true }).click();
      await page.getByRole("heading", { name: "Stock health" }).waitFor();
      assert.match(await page.locator(".brand").innerText(), /Demo data/);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
        "Dashboard overflows at " + width + " CSS px");
      if (width === 768) {
        await page.getByRole("button", { name: "Show navigation" }).click();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
        await page.getByRole("button", { name: "Hide navigation" }).click();
      }
      const dashboard = page.locator(".dashboard");
      await page.getByText("View daily values", { exact: true }).click();
      const trend = page.getByRole("table", { name: "Sales by posting date" });
      const values = await trend.innerText();
      const hasTrend = await page.locator(".dashboard-trend svg").count();
      if (width === 320) {
        assert.equal(await dashboard.getAttribute("data-display"), "reduced");
      } else if (hasTrend) {
        assert.equal(await page.locator(".dashboard-trend-detail").count(), 1);
      }
      await page.getByLabel("Display", { exact: true }).selectOption("reduced");
      assert.equal(await dashboard.getAttribute("data-display"), "reduced");
      assert.equal(await page.locator(".dashboard-trend-detail").count(), 0);
      assert.equal(await page.getByLabel("From", { exact: true }).evaluate((element) => getComputedStyle(element).boxShadow), "none");
      assert.equal(await trend.innerText(), values);
      await page.getByLabel("Active branch").selectOption(fixture.id);
      await page.getByRole("heading", { name: "Stock health" }).waitFor();
      assert.equal(await page.getByLabel("Display", { exact: true }).inputValue(), "reduced");
      const dates = page.getByLabel("From", { exact: true });
      await dates.fill(fixture.today);
      await page.getByLabel("Through", { exact: true }).fill(fixture.today);
      await page.getByRole("button", { name: "Apply dates" }).click();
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
      await item.click();
      await page.getByRole("heading", { name: "Stock", exact: true }).waitFor();
      const stockPage = new URL(page.url()).searchParams;
      assert.equal(stockPage.get("branch"), fixture.id);
      assert(stockPage.has("record"));
      await page.getByRole("link", { name: "Back to dashboard" }).click();
      await page.getByRole("heading", { name: "Stock health" }).waitFor();
      if (width === 1440) {
        const request = "**/api/reports/dashboard?**";
        await page.route(request, (route) => route.fulfill({ status: 503 }));
        const refresh = page.getByRole("button", { name: "Refresh dashboard" });
        await refresh.click();
        await page.getByRole("alert").filter({ hasText: "Select Refresh to retry" }).waitFor();
        assert(await page.getByText(/Stale snapshot/).isVisible());
        assert(await page.getByRole("heading", { name: "Stock health" }).isVisible());
        await page.unroute(request);
        await refresh.click();
        await page.getByText(/Stale snapshot/).waitFor({ state: "hidden" });
        await page.route(request, (route) => route.fulfill({ status: 403 }));
        await refresh.click();
        await page.getByRole("alert").filter({ hasText: "Select Refresh to retry" }).waitFor();
        assert.equal(await page.getByRole("heading", { name: "Stock health" }).count(), 0);
      }
      console.log("Dashboard layout, scope and reduced display passed at " + width + " CSS px.");
    } finally {
      await context.close();
    }
  }
}
