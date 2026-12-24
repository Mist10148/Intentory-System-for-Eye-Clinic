# Phase 5 reporting and staff operations

Start with the [local Phase 0 setup](PHASE-0.md#p04--verify-locally). Use the two synthetic Iloilo branches. Run migrations and seed twice, build, and run `npm run check:phase5` with PostgreSQL 17 client tools available. The suite runs the Phase 0–4 and offline checks, plus the Phase 5 API checks in a disposable restored database.

## Owner reporting

Use the [dashboard guide](DASHBOARD.md) for operational sections, item movement definitions, display settings and verification evidence.

1. Open Dashboard as the owner and confirm the branch scope. Open Sales, Collections, Balances, Jobs, Stock, Purchasing, Transfers and Closed shifts. Follow a sale, job or closed shift reference. The report lists retain scope, dates and attention filters in the URL. Reports use their own read paths for stock, purchasing and transfers. Existing operational write permissions still apply.
2. As owner, compare both branches in Analytics over 7 days, 30 days and 12 months. Select a subset and confirm each table and trend uses that selection. On the twelve-month view the series use Manila calendar months including the current month to date. Export XLSX and PDF. Compare the branch list, reporting dates, source-read time, definitions and all table values with the selected screen. Each snapshot expires after 15 minutes. Download authorization is checked again and successful requests record the actor, filter scope and format.
3. Compare the numbers with [Phase 4 reconciliation](PHASE-4.md#how-to-reconcile-the-numbers). Period flows use their own event dates. Balances, stock, purchasing, transfers and job status show the current snapshot. Payment refunds reduce collections, while sale and job corrections change sales on their own posting dates. Negative balances are credits and past-due aging starts from the original sale date. Portfolio payment mix shows signed amounts by tender. The prior dashboard comparison uses an immediately preceding equal-length interval.
4. Review current job ages from creation and days at lab from the current handoff. Open, ready and late use recorded state and the Manila promise date. Finalized exam counts use visit dates and contain no patient details. Shift variance uses the closed drawer snapshot and close date. A draft checkout and an unresolved offline intent contribute only once posted on the server.
5. Review category and product rows against original discounted lines and correction events. New online and offline sale lines snapshot the category. Pre-existing lines look up the current catalog, so renames or reclassification can affect their labels or category totals. The report includes any service category present in posted sale data. The Phase 4 catalog and checkout currently post stock product lines, so an independent service charge workflow needs a product decision before service revenue is available.
6. Try opening a report link as counter staff. Test an export ID from a different account and confirm it is refused. Business reporting and exam counts do not add clinical privileges.

## Staff register and targets

1. Open Staff records as owner. Create a synthetic employee in each branch and link sign-ins where attribution is available. Check profile and employment fields, photo, contracts, NBI clearance, medical certificate, 201 scans and expiry flags. Enter the masked government numbers and optometrist PRC number. Reveal an identifier and inspect the value-free reveal audit with outcome and branch. Test the same register, detail, upload and download URLs as other roles.
2. Set contribution statuses by agency and Manila month. A missing current-month contribution record counts as due. Enter manual schedule, time in and out, leave balance, late or absent status, commendations and warnings. Verify monthly performance by attributed branch. Jobs handled count a job once per staff member and month across reserve, lab, ready and collected events. Cash differences derive from posted shift close.
3. Set a branch and cashier target for the selected month. The actual uses Phase 4 net sale events attributed to the original cashier. Synthetic commission rules use a percentage of net posted sales and their signed corrections. The original sale date selects an immutable rule version. Round the cumulative commission to centavos before taking each event's difference, so a complete correction reverses the original commission. Linked payments and refunds show settlement separately. The clinic approves eligibility, rates, rounding, refunds and prior-month adjustment policy before turning on `PHASE5_COMMISSION_ENABLED`. Live rule versions start on a future business date. Payroll and attendance-device imports are outside V1.

## Owner summaries and alerts

Requirement **V1-06**. The server checks every minute and after each sale, stock or shift change.

| Alert | When | Repeats |
| --- | --- | --- |
| Daily summary | Once a day at the owner's chosen time, for the day before | Once per date |
| Cash over or short | A shift closes with a difference above the owner's limit | Once per shift |
| Late job | The promised date has passed by more than the owner's limit | Once each time a job becomes late |
| Low stock | Available stock reaches the item's reorder point. The alert names the item. | Once each time it drops to that level |
| Large discount | A discount is above the owner's percentage. The default is above 20%, so a 20% senior or PWD discount stays quiet. | Once per sale |
| Refund | Money above the owner's limit is paid back | Once per refund |
| Expiring license | 60 days before, 30 days before, and on the day a PRC license expires | Once per stage |

Each owner sets their own limits under **Owner alerts > Settings**. The bell counts alerts that owner has not read. Lowering a limit also covers the past day.

### Email

- Email is off until an owner turns it on and enters an address. Alerts made before that stay in the app.
- Set `SMTP_URL` and `MAIL_FROM` on the server. Any SMTP provider works. The demo never sends real email.
- New alerts are grouped into one message. During quiet hours they wait and go out together afterwards.
- A failed email is tried again after 1, 5 and 30 minutes, then 2 and 6 hours. After that the alert shows the failure and a **Send again** button. Every attempt is kept with an error code and no address.
- Two servers cannot send the same email at once. If a server stops in the middle of sending, the email is tried again after ten minutes, so a repeat is possible in that one case. Both copies carry the same message ID.
- Emails contain amounts, items, job numbers and branches. They leave out patient and staff names.

Run `npm run check:phase5` to test all of this with a pretend mail provider. Delivery through a real provider still has to be tried once an account exists.

## Responsive walkthrough and release checks

Use the production preview with phone widths 320, 360 and 390 px, tablets at 768 and 1024 px, and desktop at 1280 px. Check branch and date context, menus, link navigation, document download, readable equivalent tables, keyboard focus and local table scrolling. See [mobile and tablet verification](MOBILE-TABLET.md#implementation-and-verification). Test real iOS Safari and Android Chrome with rotation, safe areas, zoom, touch and shared-device practices at the clinic. Confirm storage retention and file processing with the clinic before collecting genuine staff files.

Report metrics and technical telemetry have different access and retention needs. Operational logs keep bounded route identifiers, timings, status and command outcomes. Patient information, staff identifiers and documents, and payment references and credentials stay out of telemetry. Official invoicing and BIR procedures remain external.

Layout references [NHS Education for Scotland dashboard design](https://www.turasdesignsystem.nhs.scot/design/data-visualisation/data-dashboards/designing-a-dashboard/), [ONS chart selection](https://service-manual.ons.gov.uk/data-visualisation/chart-types/choosing-a-chart-type), [W3C chart text alternatives](https://www.w3.org/WAI/tutorials/images/complex/), [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) and [WCAG target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
