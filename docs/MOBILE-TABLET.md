# Mobile and tablet plan

## Current app

The workspace has role-aware phone navigation, bottom tabs through 860 px and a 232 px sidebar above that, phone inventory and ledger cards, and a phone checkout summary. Wide comparisons retain their labeled scroll regions. Phase 4 applies the same layout to the order review, job list/detail, posted sales, balances and shift close. Use the [Phase 4 walkthrough](PHASE-4.md#verification) for the synthetic viewport checks. Physical iOS and Android verification and performance budgets are release work. [Palette](../web/src/tokens.css) · [Layout foundations](../web/src/app.css) · [Phase 3 walkthrough](PHASE-3.md)

The dashboard has emulated Chromium coverage at 320, 360, 390, 768, 1024, 1280 and 1440 CSS px. It covers keyboard and touch activation, the tablet More menu, and the expanded daily values table in reduced display. See the [dashboard browser evidence](DASHBOARD.md#implementation-evidence) and the [Phase 7 device checklist](PHASE-7.md#p71a-device-acceptance).

## Views to build

| Surface | Phone | Tablet |
| --- | --- | --- |
| Workspace | Keep the branch, active screen and sync indicator visible. Use role-aware bottom navigation and a More menu. Respect bottom safe-area insets and allow every destination by keyboard. | Use bottom tabs through 860 px. Wider tablets show the same white rail as desktop. |
| Inventory, ledger, purchasing and transfers | Use labeled cards for lists at one branch. Keep SKU, stock quantities, status, transfer route and primary action visible. Confine comparison tables to labeled scroll regions and preserve filters on return. | Use compact tables and a detail panel where both fit. Provide a full-width detail route when a split panel makes fields too narrow. |
| Patients, checkups and prescriptions | Keep patient identity and branch in the heading. Group exam fields by task and eye, identify the first invalid field, and preserve draft values during recovery. Keep prescription comparison in a labeled region with a readable trend summary. | Use a patient list and detail pane or a single pane in portrait. Pair OD and OS inputs when the available width supports comparison. Preserve focus and draft state on rotation. |
| Checkout, jobs and sync | Put the cart summary above navigation with a single Review order action. Keep due-now amounts, job status and pending sale counts readable when the on-screen keyboard is open. Use cards or status tabs for jobs. | Use adjacent catalog and cart panes when the operator has room. Keep quantities, payment review, and reconnect status visible with a scanner or touch keyboard. |
| Public booking and calendar | Present slot selection, contact details and confirmation in one column. Provide a branch/date filter and agenda view for staff. | Show calendar and selected bookings side by side when useful, with a readable agenda in portrait. Keep public booking separate from the staff calendar. |
| Reporting and staff operations | Stack exceptions before metric cards, keep branch and as-of context visible, and provide a table beside each trend summary. Staff detail uses native fields and expansion panels. | Place related report panels side by side where they fit. Keep large table comparison, including commission reconciliation, inside labeled scroll regions. See the [Phase 5 walkthrough](PHASE-5.md). |

## Implementation and verification

1. **Shell and existing routes.** Add phone navigation, tablet rail and safe-area handling. Preserve role grants, branch switching, draft protection, heading focus and deep links. Apply shared spacing, form and table patterns to implemented workflows.
2. **New routes as they land.** Apply these patterns during Phase 4 checkout, jobs and shifts, Phase 5 owner views, and Phase 6 sync. Prefer CSS and component layout choices that preserve one source of state per workflow across orientation changes.
3. **Accessibility.** Aim for 44 × 44 CSS px touch controls for frequent actions. Verify reflow at 320 CSS px, with locally scrollable regions for data tables that need two-dimensional layout. Verify visible focus, focus return, accessible labels, live sync feedback and completion using keyboard and touch. [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) · [WCAG target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
4. **Device and performance checks.** Cover 320, 360 and 390 px phones, 768 px tablet portrait, 1024 px tablet landscape and 1280 px desktop. Add iOS Safari and Android Chrome device checks for touch, virtual keyboard, rotation, safe areas and installation. Test slow connections with representative catalog and patient lists. Record load time, transferred bytes and long tasks on the pilot devices, then confirm performance budgets with the clinic. Use the measurements to prioritize route splitting, scoped queries and reduced render work.

Acceptance includes completing branch switching, transfer receipt, exam save, booking, checkout and sync review without clipped actions or page-wide sideways scroll. Verify long names, validation errors, zoom, form state across rotation and failure feedback. The work is listed under [P4.0a and P7.1a](PHASES.md).
