import assert from "node:assert/strict";
import type { Browser } from "playwright";

type TraceEvent = { name: string; ph: string; ts: number; dur?: number; pid: number; tid: number };

export async function profileDashboardBrowser(browser: Browser, origin: string, today: string) {
  const start = new Date(today + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - 366);
  const from = start.toISOString().slice(0, 10);
  const url = origin + "/dashboard?" + new URLSearchParams({ from, to: today });
  const results: Record<string, number>[][] = [[], []];
  let facts: unknown;

  for (let run = 0; run < 8; run++) {
    // Alternate which mode runs first in each pair.
    const mode = run % 4 === 0 || run % 4 === 3 ? 0 : 1;
    const reduced = mode === 1;
    const context = await browser.newContext({
      viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, serviceWorkers: "block",
    });
    try {
      const page = await context.newPage();
      await page.goto(origin + "/dashboard");
      await page.getByRole("button", { name: "Demo Owner", exact: true }).tap();
      await page.getByRole("heading", { name: "Stock health" }).waitFor();
      await page.evaluate((reduced) => localStorage.setItem("optical-dashboard-reduced", String(reduced)), reduced);
      await page.addInitScript(() => {
        const afterPaint = (name: string) => requestAnimationFrame(() => requestAnimationFrame(() => performance.mark(name)));
        performance.mark("profile-start");
        const observer = new MutationObserver(() => {
          if (document.querySelector(".dashboard-trend svg")) {
            observer.disconnect();
            afterPaint("profile-ready");
          }
        });
        observer.observe(document, { childList: true, subtree: true });
        document.addEventListener("pointerdown", (event) => {
          if (!(event.target instanceof Element) || !event.target.closest(".dashboard summary")) return;
          performance.mark("profile-tap");
          const table = new MutationObserver(() => {
            if (document.querySelector(".dashboard-trend + details table")) {
              table.disconnect();
              afterPaint("profile-values");
            }
          });
          table.observe(document, { childList: true, subtree: true });
        });
      });

      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 93_750,
      });
      const events: TraceEvent[] = [];
      cdp.on("Tracing.dataCollected", (event) => events.push(...event.value));
      const tracingDone = new Promise<void>((resolve) => cdp.once("Tracing.tracingComplete", () => resolve()));
      await cdp.send("Tracing.start", { categories: "devtools.timeline,blink.user_timing,toplevel" });

      const response = page.waitForResponse((response) => response.url().includes("/api/reports/dashboard?"));
      await page.goto(url);
      const { asOf, ...snapshot } = await (await response).json();
      assert(asOf && snapshot.salesActivity);
      assert.equal(snapshot.trend.length, 367);
      if (facts) assert.deepEqual(snapshot, facts); else facts = snapshot;
      await page.waitForFunction(() => performance.getEntriesByName("profile-ready").length > 0);
      assert.equal(await page.locator(".dashboard").getAttribute("data-display"), reduced ? "reduced" : "standard");
      await page.getByText("View daily values", { exact: true }).tap();
      await page.waitForFunction(() => performance.getEntriesByName("profile-values").length > 0);
      await cdp.send("Tracing.end");
      await tracingDone;

      const marks = Object.fromEntries(events.filter(({ name }) => name.startsWith("profile-")).map((event) => [event.name, event]));
      const begin = marks["profile-start"]!;
      const ready = marks["profile-ready"]!;
      const tap = marks["profile-tap"]!;
      const values = marks["profile-values"]!;
      assert(begin && ready && tap && values);
      const mainThread = events.filter((event) => event.pid === begin.pid && event.tid === begin.tid && event.ph === "X");
      const paint = (from: number, to: number) => mainThread
        .filter(({ name, ts }) => name === "Paint" && ts >= from && ts < to)
        .reduce((total, event) => total + (event.dur ?? 0) / 1000, 0);
      results[mode]!.push({
        readyMs: (ready.ts - begin.ts) / 1000,
        initialPaintMs: paint(begin.ts, ready.ts),
        tapMs: (values.ts - tap.ts) / 1000,
        tapPaintMs: paint(tap.ts, values.ts),
        longTasks: mainThread.filter(({ name, ts, dur }) =>
          name === "RunTask" && ts >= begin.ts && ts < values.ts && (dur ?? 0) >= 50_000).length,
        bytes: await page.evaluate(() => performance.getEntriesByType("resource")
          .concat(performance.getEntriesByType("navigation"))
          .reduce((total, entry) => total + (entry as PerformanceResourceTiming).transferSize, 0)),
      });
    } finally {
      await context.close();
    }
  }
  const median = (values: number[]) => {
    const sorted = values.toSorted((a, b) => a - b);
    return Number(((sorted[1]! + sorted[2]!) / 2).toFixed(2));
  };
  console.log("Dashboard Chromium profile", JSON.stringify({
    chromium: browser.version(), from, to: today,
    modes: Object.fromEntries(["standard", "reduced"].map((mode, index) => {
      const samples = results[index]!;
      return [mode, Object.fromEntries(Object.keys(samples[0]!).map((key) => [key, median(samples.map((run) => run[key]!))]))];
    })),
  }));
}
