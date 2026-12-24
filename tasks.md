# Optical system redesign

Use [the demo](inventory_context/optical-system-demo.html) at the same viewport and zoom. Keep the existing API, authorized records, peso values and Manila dates. A checked task means implementation is present. Record environment-dependent checks separately.

## P8.1 • Compare and document

- [x] Map the demo handlers in [traceability](docs/TRACEABILITY.md) to the [PRD](docs/PRD.md), [UI](docs/UX-UI.md) and [architecture](docs/ARCHITECTURE.md). Keep the [additional requirements](docs/ADDITIONAL-FEATURES.md) and [release scenarios](docs/PHASES.md#joint-release-scenarios).
- [ ] Verify the baseline against a disposable loopback database. Preserve the existing Supabase identity migration and local demo access.

## P8.2 • Shared presentation

- [ ] Reproduce the final cascade in workspace.tsx and shared CSS. Check the logo, 232 px white rail, icons, active link, 64 px top bar, branch picker, alerts and sale action. Only show authorized destinations.
- [ ] At 860 px and below switch to mobile navigation. Verify More, focus return, unsaved edits, offline status and sign out. At 600 px and below fit two KPI cards per row.
- [ ] Apply Figtree, IBM Plex Mono, navy controls, white 14 px cards, rounded badges and tables to all screens. Check visible focus, errors, empty and loading states.

## P8.3 • Accounts

- [ ] Add versioned SQL and bootstrap changes for requests, invitations and owner decisions. Bind verified identities to staff once. Reject archived branches and unauthorized approval.
- [ ] Add sign in, create account, password confirmation, independent visibility toggles and pending status. Never accept role or branch claims from public forms.
- [ ] Add owner access management for email invitations, branch and role selection, approval and rejection. Test a repeated decision and an ordinary staff caller.
- [ ] Add recovery by link and code, password change and return to sign in. Check invalid, expired and reused credentials. Keep provider secrets off the client and out of logs.
- [ ] Document email templates, configuration and upgrades in [Supabase setup](docs/SUPABASE.md). Verify actual delivery with a configured test mailbox before release.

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

- [ ] Repeat migrations and seed. Build API and web. Run the Phase 7 synthetic suite and account tests.
- [ ] Compare desktop and mobile rendering at 320, 768, 1024 and 1280 px. Verify no page overflow, lost actions or obscured controls.
- [ ] Review changes and links, make focused commits without co-author trailers and verify remote main.
