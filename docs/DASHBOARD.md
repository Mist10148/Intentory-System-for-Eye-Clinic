# Dashboard and operational telemetry

The Dashboard helps the owner decide what needs attention now and how the last 14 Manila days went. It uses Phase 5 reports and the links into branch workflows. Synthetic sign-in displays a demo label in the workspace.

## Design sources

- The optical branch demo's `dash`, `chart`, `analytics` and `trend` functions illustrate KPI shortcuts, sales trends, branch toggles and job stages. See the [source coverage](TRACEABILITY.md).
- The [optical demo](../inventory_context/optical-system-demo.html) supplies the white cards, typography and branch comparison. The dashboard adds keyboard inspection of daily sales and the monthly targets required by the PDF. Expired prescription details remain restricted to clinical roles.
- Use lines for daily flows and horizontal bars for counts with a common zero. Pair each figure with text or exact values and let its container shrink. Keep any table overflow local and aim for one-dimensional page reflow at 320 CSS pixels. [ONS chart selection](https://service-manual.ons.gov.uk/data-visualisation/chart-types/choosing-a-chart-type) · [W3C complex images](https://www.w3.org/WAI/tutorials/images/complex/) · [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)
- Blur and shadows increase paint cost. Limit effects to a few control surfaces. Respect reduced motion. [web.dev paint complexity](https://web.dev/articles/simplify-paint-complexity-and-reduce-paint-areas)
- Lead time and safety stock affect reorder planning. The clinic uses an explicit branch override or catalog reorder point, with the inclusive threshold already defined by INV-02. Stock guidance should link to the existing reorder action. [Oracle reorder planning](https://docs.oracle.com/cd/E18727-01/doc.121/e13450/T291651T292324.htm)
- Read comparisons and snapshots in the same PostgreSQL repeatable-read transaction. In Supabase, leave operational schemas out of Data API exposure and connect through Fastify. [PostgreSQL isolation](https://www.postgresql.org/docs/17/transaction-iso.html) · [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api)

## Questions, scope and definitions

Only the owner can open reports, for every branch. The API checks every requested branch, including drilldowns. Business totals and job references carry operational context. Clinical source details, prescriptions and patient names are outside the dashboard response. Use the workspace branch selector for a single branch or all reportable branches. The dashboard covers the last 14 Manila dates including today. A daily summary alert opens it for one day through `from` and `to` in the link. Drilldowns use the exact dates shown in the report. Back to dashboard restores the original dates and branch selection.

| Question | Measure and source | Interaction |
| --- | --- | --- |
| How is today going? | Net sales posted today for each branch, against yesterday, from the report sale events. | Open today's sales. |
| What is running low? | Branch and item positions whose available units (on hand minus reserved) are at or below the effective reorder point, including zero. Needs attention lists the three lowest. | Open the low positions, or start a transfer with the item and destination filled in. |
| What eyewear needs action? | Open is Reserved + At lab + Ready. Late means open with promise date before today. Ready is the pickup queue. | Open the jobs for a status, or one late job. Detail uses existing job permissions. |
| What else needs a decision? | Transfers received with a difference, shift differences without a review, positive balances older than 30 days, and patients whose latest prescription has expired. | Each notice opens its own list. |
| How did sales move? | Net sale events by Manila posting date, including signed corrections and refunds. | Pick a day on the chart, or read the exact daily values. Use Analytics for collections, comparisons and exports. |
| How are targets tracking? | Use the current Manila month's branch and cashier targets and signed net sale events under the dashboard's branch scope. The dates in the link do not change them. | Read targets at the dashboard's snapshot time. Open monthly performance with the same branch selection and month. |

## Layout and states

- Four cards come first, then branches today, needs attention, daily sales, orders in progress and monthly targets. Attention rows show the issue, count or amount, and where the link goes. The cards wrap to two columns on phones, and panels stack. Links and inputs aim for 44 px targets.
- Show the server read time and period. Mark data older than five minutes or read before a failed refresh as stale. Keep a previous result in memory only during same-scope refresh and recoverable transport or server failure. Clear the result on authorization or filter changes and discard superseded responses. A stale notice carries its own **Refresh** button. Always show explicit loading, no-activity, service error and retry states.
- The sales chart starts on the latest plotted day. Tap or click the plot, or focus Inspect sales by day and use the arrow, Home or End keys. The selected date and signed amount stay visible. A one-day chart shows its exact value directly. The exact daily values table renders on expansion. Monthly targets share the dashboard's loading, refresh, stale and access states. An empty target list explains that no targets are set for the selected branches and month.

## Delivery order and checks

1. Dashboard foundation (P5.1 and P4.0a). Verify authenticated refresh and branch/date changes, keyboard links, retained same-scope snapshot on a failed refresh, clearing on denial, and exact daily values including a correction below zero. Exercise desktop, tablet and phone widths, and collapsed tablet navigation. Check page overflow and point selection with keyboard and touch.
2. Stock and pickup (P1.4, P4.5 and P5.1). Verify inclusive thresholds, zero and reserved balances, and a ready or overdue job reaching the right scoped records.
3. Pilot sizing (P7.1a). Test on clinic hardware. Collect pilot branch volumes to set query and response targets and review query plans before introducing indexes or background projections.

## Implementation evidence

The dashboard ships through the Phase 5 report endpoint. The [browser check](../scripts/verify-dashboard-browser.ts) runs Chromium at 1280 and 1440 CSS px, tablet at 768 and 1024 px, and phones at 320, 360 and 390 px. It covers the cards and attention links, one-day links, chart points and exact values, keyboard and emulated touch, tablet bottom navigation, loading and empty periods, stale snapshots on age and failed refresh, clearing data on a 403, and saving a monthly target.

Physical iOS and Android runs still need clinic hardware. Query sizing and response targets need representative catalog, posting and branch volumes. See [device acceptance](PHASE-7.md#p71a-device-acceptance).
