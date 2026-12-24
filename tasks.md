# Optical system redesign

Use [the demo](inventory_context/optical-system-demo.html) at the same viewport and zoom. Keep the existing API, authorized records, peso values and Manila dates. A checked task means implementation is present. Record environment-dependent checks separately.

This is the record of the first redesign, kept for its screen comparisons. Work after it is described in the [README](README.md#current-status), and the current test evidence is in [release evidence](docs/PHASE-7-COVERAGE.md).

## P8.1 • Compare and document

- [x] Map the demo handlers in [traceability](docs/TRACEABILITY.md) to the [PRD](docs/PRD.md), [UI](docs/UX-UI.md) and [architecture](docs/ARCHITECTURE.md). Keep the [additional requirements](docs/ADDITIONAL-FEATURES.md) and [release scenarios](docs/PHASES.md#joint-release-scenarios).
- [x] Verify the baseline against a disposable loopback database. Preserve the existing Supabase identity migration and local demo access.

## P8.2 • Shared presentation

- [x] Reproduce the final cascade in workspace.tsx and shared CSS. Check the logo, 232 px white rail, icons, active link, 64 px top bar, branch picker, alerts and sale action. Only show authorized destinations.
- [x] At 860 px and below switch to mobile navigation. Verify More, focus return, unsaved edits, offline status and sign out. At 600 px and below fit two KPI cards per row.
- [x] Apply Figtree, IBM Plex Mono, navy controls, white 14 px cards, rounded badges and tables to all screens. Check visible focus, errors, empty and loading states.

## P8.3 • Accounts

- [x] Add versioned SQL and bootstrap changes for requests, invitations and owner decisions. Bind verified identities to staff once. Reject archived branches and unauthorized approval.
- [x] Add sign in, create account, password confirmation, independent visibility toggles and pending status. Never accept role or branch claims from public forms.
- [x] Add owner access management for email invitations, branch and role selection, approval and rejection. Test a repeated decision and an ordinary staff caller.
- [x] Add recovery by link and code, password change and return to sign in. Check invalid, expired and reused credentials. Keep provider secrets off the client and out of logs.
- [x] Document email templates, configuration and upgrades in [Supabase setup](docs/SUPABASE.md).
- [ ] Verify actual delivery with a configured test mailbox before release.

## P8.4 • Screens

| Demo | React surfaces | Acceptance |
| --- | --- | --- |
| dash, analytics | dashboard, report-analytics, reporting, report-performance | Compare KPI cards, attention rows, trends and branch breakdowns. Check presets, drilldowns, stale data, targets and scoped PDF and spreadsheet exports. |
| pos, shift | operations, checkout-payment, counter-records | Check product list, cart, payment and shift totals. Exercise cash, deposit, account billing, discounts, corrections and variance review. |
| inv, stock | inventory, purchasing, transfers, branches | Check branch quantities, low badges, filters and movement detail. Receive purchase, dispatch and receive transfer once. |
| pat, exam | clinical, clinical-patients, clinical-exams, clinical-appointments | Check patient selection, exam history, right and left eye fields, recalls, restricted handoffs, booking and guardian visibility. |
| orders | optical-jobs | Compare status columns, latest ticket details, late flags and balances. Verify reservation, lab progression, pickup and linked corrections. |
| Extensions | staff-records, owner-alerts, settings, sync and counts | Verify owner-only fields, masked reveals, branch configuration, offline replay and visible conflicts. |

## P8.5 • Release checks

- [x] Repeat migrations and seed. Build API and web. Run the Phase 7 synthetic suite and account tests.
- [x] Compare desktop and mobile rendering at 320, 768, 1024 and 1280 px. Verify no page overflow, lost actions or obscured controls.
- [x] Review changes and links, make focused commits without co-author trailers and verify remote main.

## Verification record

- At the time of the redesign, local PostgreSQL accepted all 17 migrations, repeated seed and migration runs, and the generated bootstrap with simulated Supabase roles. Run `node scripts/generate-supabase-schema.mjs --check` after changing grants or migration files.
- `npm run build`, `npm run check:phase7` and `npm run check:accounts` passed with synthetic data and Chromium. The account suite intercepts provider requests. It tests independent password toggles, mailed link handling, code reuse, login before and after approval, invitation permissions and owner-only requests.
- Dashboard checks cover 320, 360, 390, 768, 1024, 1280 and 1440 CSS px. Booking, exam, receiving and stock view checks cover 320, 768, 1024 and 1280 px.
- Before hosted rollout, apply the migration and runtime permissions, configure the email templates and API secret, and complete delivery and [physical device checks](docs/PHASE-7.md#p71a-device-acceptance). Use a test mailbox. The prototype role switch is replaced by verified access. Owners see balances in place of clinical reminders.

## P8.7 • Side-by-side screen review

Review the [reference](inventory_context/optical-system-demo.html) at 100% zoom in Chromium. Use a local synthetic account for each role. Capture the entire page at 1280 × 900, 390 × 900 and 320 × 900. Compare the same workflow state, including a selected patient, open shift and nonempty basket. Record source differences separately from defects. The [UX notes](docs/UX-UI.md#screen-comparison) describe production controls.

| Screen | Acceptance check | Result |
| --- | --- | --- |
| Dashboard | Post a sample sale and compare sales, open orders, low stock and balances with the branch and exception panels. Keep reorder details and reporting links. | Checked |
| Analytics | Change the period, compare branch lines and read branch, category, product and tender totals below the chart. Keep complete tables and both downloads. | Checked |
| Inventory | Compare the search field, branch chips and low badges. Toggle detailed balances and follow a low position to a prefilled transfer. | Checked |
| Stock transfers | Change quantity from one to two and check both forecasts. Open the multiple-line editor and verify it keeps the route and quantity. Save only a draft before dispatch. | Checked |
| Patient records | Select a patient and compare the highlighted row, profile, prescription diagram and visit list. Check the selected row remains visible on a narrow screen. | Checked |
| Eye exams | Start a checkup, compare both eyes with previous values and enter a signed sphere, corrected acuity and recall interval. Expand the full visit fields and verify the draft data. | Checked |
| Job orders | Compare the oldest-first columns and ticket actions. Open a ticket from all branches, verify its branch and confirm the action selector does not post automatically. | Checked |
| Sales | Add two products, inspect steppers, change to card and review the quote. Check cash checkout, offline queue and reservation options remain available. | Checked |
| Close shift | Compare the drawer and shift summary. Check a posted sale increases the count. Keep expected cash hidden and block closure while a local sale awaits posting. | Checked |

The comparison covers all nine primary reference views. Additional pages in More and authentication have no matching reference screen. The synthetic preview uses two branches, local prices, actual permission checks and fewer products than the exhibit. These differences affect content height. At 320 px the exhibit itself overflows by 5 px on Eye exams. Keep horizontal scrolling inside the refraction panel.
