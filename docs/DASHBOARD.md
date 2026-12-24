# Dashboard and operational telemetry

The Dashboard helps owners and branch managers decide what needs attention now and what changed over the selected Manila dates. It uses Phase 5 reports and the links into branch workflows. Synthetic sign-in displays a demo label in the workspace.

## Design sources

- The optical branch demo's `dash`, `chart`, `analytics` and `trend` functions illustrate KPI shortcuts, sales trends, branch toggles and job stages. The Harbor demo's `overview` and `lowStock` functions illustrate the reorder queue, open purchasing and transfer shortcuts. See the [source coverage](TRACEABILITY.md).
- The local AI-Powered-ERP reference takes dense metrics out of heavy cards and uses quiet dividers, shallow depth on controls, and actionable attention rows. Its `DashboardPage.tsx`, `MetricStrip`, `RevenueChart`, `AttentionList` and `phase14-ui.md` show those patterns and the limitations of a mouse-only chart. Its `phase15-responsive.md` and `data-saver.tsx` informed content-width layouts and an explicit display setting. This dashboard uses the clinic's teal ink, warm white and sage surfaces, tabular quantities, and one restrained raised/inset treatment for controls.
- Use lines for daily flows and horizontal bars for counts with a common zero. Pair each figure with text or exact values and let its container shrink. Keep any table overflow local and aim for one-dimensional page reflow at 320 CSS pixels. [ONS chart selection](https://service-manual.ons.gov.uk/data-visualisation/chart-types/choosing-a-chart-type) · [W3C complex images](https://www.w3.org/WAI/tutorials/images/complex/) · [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)
- Blur and shadows increase paint cost. Limit effects to a few control surfaces. Treat browser memory and Data Saver as optional hints and respect reduced motion. [web.dev paint complexity](https://web.dev/articles/simplify-paint-complexity-and-reduce-paint-areas) · [MDN device memory](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/deviceMemory)
- Lead time and safety stock affect reorder planning. The clinic uses an explicit branch override or catalog reorder point, with the inclusive threshold already defined by INV-02. Stock guidance should link to the existing reorder action. [Oracle reorder planning](https://docs.oracle.com/cd/E18727-01/doc.121/e13450/T291651T292324.htm)
- Read comparisons and snapshots in the same PostgreSQL repeatable-read transaction. In Supabase, leave operational schemas out of Data API exposure and connect through Fastify. [PostgreSQL isolation](https://www.postgresql.org/docs/17/transaction-iso.html) · [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api)

## Questions, scope and definitions

Owners see owner-authorized branches. Managers see branches with a manager grant. The API checks every requested branch, including drilldowns. Business totals and job references carry operational context. Clinical source details, prescriptions and patient names are outside the dashboard response. Use the workspace branch selector for a single branch or all reportable branches. The last 14 Manila dates including today are selected by default. Choose 7, 14 or 30 days, or apply custom dates. Drilldowns use the exact dates shown in the report. Back to dashboard restores the originating preset or custom dates and branch selection.

| Question | Measure and source | Interaction |
| --- | --- | --- |
| What's blocking fulfillment? | Current on hand and reserved sum over branch/item positions. Available equals on hand minus reserved. Split positions into out (zero), low with units (positive and at or below effective reorder point), and above reorder. The existing low total includes out. The reorder queue previews six low positions, sorted by available units, SKU and branch ID. Use `ops.position_balances` and the existing scoped inventory report facts, including zero positions. | Open a branch/SKU stock record from the preview, or view all low positions. Returning from a stock record restores the dashboard branch selection and dates. |
| What is still coming? | POs with remaining quantity use order lines less confirmed receipts. Transfers count open drafts and in-transit records once per selected scope, even when both endpoints are selected. In-transit units use dispatched line quantities. Report outstanding discrepancies as a subset of pending transfers. | Open purchasing and transfer queues, or drill into each transfer status. |
| What eyewear needs action? | Open is Reserved + At lab + Ready. Late means open with promise date before today. Ready is the pickup queue. Collected and Cancelled are current terminal counts. | Open status or overdue records. Detail uses existing job permissions. |
| What changed financially? | Use the existing report sale and payment events, including signed corrections and refunds. Compare net sales against the immediately preceding period of equal length. Balances are current, with positive amounts older than 30 days overdue. Shifts use date-filtered close records. | Read exact daily values, open scoped detail, or use Analytics for branch sales comparisons and exports. |
| Which items were issued most often or saw no movement? | Rank up to five branch/SKU positions by gross posted customer issue units. Deduplicate issue IDs from ready-stock checkout, legacy retail and collected job components. Count physical issues on their Manila posting day. Transfers, counts, manual issues, reserved jobs and pending offline work are outside this measure. Returns stay in the ledger. Show up to five currently available positions with zero such issues in the window, highest available first. A recent receipt can appear here. | Inspect SKU and branch, then open the matching stock report row under the same branch and date scope. |
| How are targets tracking? | Use the current Manila month's branch and cashier targets and signed net sale events under the dashboard's branch scope. The date range controls period metrics such as sales trends. | Read targets at the dashboard's snapshot time. Open monthly performance with the same branch selection and month. |

## Layout and states

- Full-width attention rows show the issue, count or amount, and where the link goes. Late jobs and transfer discrepancies appear first and carry a Needs action label. Two divider-separated metric strips distinguish the current snapshot from the selected dates. Each metric is a single link. The strips wrap to two columns in narrow containers, including when the tablet rail is open. Phones stack visual panels and fit dates and controls to the viewport. Links, toggles and inputs aim for 44 px targets.
- Show the server read time and period. Mark data older than five minutes or read before a failed refresh as stale. Keep a previous result in memory only during same-scope refresh and recoverable transport or server failure. Clear the result on authorization or filter changes and discard superseded responses. Always show explicit loading, no-activity, service error and retry states.
- Automatic display uses reduced rendering with reduced motion, reduced data, forced colors, Data Saver or reported device memory of 4 GB or less. A persistent Reduced choice works where those signals are missing. In reduced mode use flat surfaces, omit decorative chart fill and grid detail, and retain the same signed data, marks, end labels, tables and links. Use static charts in both modes.
- The sales chart starts on the latest plotted day. Tap or click the plot, or focus Inspect sales by day and use the arrow, Home or End keys. The selected date and signed amount stay visible in both modes. A one-day chart shows its exact value directly. The exact daily values table renders on expansion. Monthly targets share the dashboard's loading, refresh, stale and access states. An empty target list explains that no targets are set for the selected branches and month.

## Delivery order and checks

1. Dashboard foundation (P5.1 and P4.0a). Verify authenticated refresh and branch/date changes, keyboard links, retained same-scope snapshot on a failed refresh, clearing on denial, and exact daily values including a correction below zero. Exercise desktop, tablet and phone widths, collapsed tablet navigation, reduced motion and the explicit Reduced option. Check page overflow, point selection with keyboard and touch, and exact value parity in both modes.
2. Stock, transit and pickup (P1.4, P2.4, P4.5 and P5.1). Verify inclusive thresholds, zero and reserved balances, one transfer across two selected endpoints, and a ready or overdue job reaching the right scoped records. Compare the current snapshot across date changes.
3. Item movement (P4.2, P4.5, P6.3a and P5.1). Reconcile counted issue IDs with posted movements, including offline retail on replay. Exercise zero-issue stock, date exclusion, and cross-branch denial. Verify a drilldown can reach the inventory record where permitted.
4. Pilot sizing (P7.1a). Profile production bundles with Chromium mobile throttling and on clinic hardware. Compare paint and interaction traces for standard and reduced rendering at equivalent filters. Collect pilot branch volumes to set query and response targets and review query plans before introducing indexes or background projections.

## Implementation evidence

Dashboard foundation, stock, transit, pickup, item movement, the reorder preview and monthly targets ship through the Phase 5 report endpoint. The [Phase 7 synthetic suite](PHASE-7.md#p71-reliability-access-and-recovery) compares checkout and pickup with issued units and checks scoped transfer and stock drilldowns. Chromium checks desktop at 1440 CSS px, tablet at 768 and 1024 px and phones at 320, 360 and 390 px. Checks include metric and attention links, preset and custom date scopes, chart points and exact value parity, keyboard and emulated touch, the tablet rail, loading and empty periods, stale snapshots on age and failed refresh, clearing data on a 403, and automatic and explicit reduced display.

### Throttled Chromium profile

Set `PROFILE_DASHBOARD=1` when running `npm run check:phase7` to repeat the [production-bundle profile](../scripts/profile-dashboard-browser.ts). The profile uses an emulated 360 × 800 CSS px touch viewport, 4× CPU throttling, 150 ms latency, 1.6 Mbps download, 0.75 Mbps upload, and a cold cache. Each mode uses the same authorized branches and 367 Manila dates. The script checks that the report payloads match apart from read time. It traces from document initialization until the report renders and from the daily values tap until the table renders, with two animation frames after each render marker.

Chrome 159.0.8154.113 on Windows ran four samples per mode, alternating order by pair. The Phase 7 fixture used a report window from December 23, 2025 through December 24, 2026. The loopback test server served uncompressed production assets.

| Median | Standard | Reduced |
| --- | ---: | ---: |
| Document initialization to dashboard render | 3,245 ms | 3,199 ms |
| Main-thread paint during initial render | 20.85 ms | 17.00 ms |
| Tap to daily values render | 175 ms | 173 ms |
| Main-thread paint during table expansion | 26.98 ms | 25.36 ms |
| Main-thread tasks of at least 50 ms through table expansion | 0 | 0 |
| Transferred bytes through table expansion | 485,373 | 485,373 |

The redesigned dashboard transferred the same bytes in both modes. Median dashboard render times were within 46 ms in this emulation run. Both modes loaded the same values and deferred the daily table until expansion.

Physical iOS and Android runs still need clinic hardware. Query sizing and response targets need representative catalog, posting and branch volumes. See [device acceptance](PHASE-7.md#p71a-device-acceptance).
