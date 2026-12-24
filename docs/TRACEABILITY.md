# Prototype coverage

The operational dashboard and analytics views are implemented in [Phase 5](PHASE-5.md). Production totals come from scoped PostgreSQL facts. Prototype export toasts and simulated trends are source exhibits. The staff, commission and owner alert coverage comes from the [Additional Features PDF index](ADDITIONAL-FEATURES.md).

The [dashboard specification](DASHBOARD.md) maps the mockup's `dash` and `chart` to the dashboard panels. Analytics owns branch comparisons and real exports under AN-01.

The [optical system mockup](../inventory_context/optical-system-demo.html) is the only source exhibit. This matrix maps its screens and behaviors to the [PRD](PRD.md), [UX/UI specification](UX-UI.md), and [technical design](ARCHITECTURE.md). Functions are searchable anchors in the source file. The [scope rule](PRD.md#scope-rule) decides what belongs in V1. The [Additional Features PDF coverage](ADDITIONAL-FEATURES.md) tracks the expanded and new requirements, including features absent from the mockup.

## Optical branch system

[Open optical-system-demo.html](../inventory_context/optical-system-demo.html). This is the approved version. Its owner navigation includes Patients and Eye exam.

| Source surface | Observed interactions and presentation | Production requirement |
| --- | --- | --- |
| Shell · `nav`, `topHtml`, `barHtml`, `go` | Owner/counter/optometrist views, active navigation, branch and example badges, bell, sale shortcut, responsive layout, hash navigation, focus on heading, toast and live announcements. | BR-01, DEMO-01, UX-01. Keep role-specific navigation and branch context. Authorize routes and actions server-side. See the [phone and tablet views](MOBILE-TABLET.md#views-to-build). |
| Dashboard · `dash`, `chart` | Clickable sales/open jobs/low stock/expired Rx KPIs, sales versus yesterday, branch comparison, stock/late/recall/pickup shortcuts, 14-day sales and order progression. | OV-01, CL-04. The dashboard adds transfer, shift and balance notices, monthly targets, and keyboard and touch sales inspection. The planned [Dates and more figures](DASHBOARD.md#dates-and-more-figures-planned) section is an owner request and is not in the mockup. Shortcuts and counts use branch and sensitive-data scopes. |
| Sales · `pos`, `sellDone` | Patient/Rx summary, scan to add, categories, price and elsewhere stock, cart quantity and undo, sticky summary and mobile Review order, tax and totals, full vs 50% deposit, cash/card/e-wallet, receipt feedback and follow-on sale. Made-to-order goods generate a job. | POS-01–03, JOB-01. Phase 4 uses approved branch discount rules and an internal print summary. The demo issues all cart lines at sale. The production flow issues ready-stock lines at sale and reserves job components until pickup. |
| Inventory · `inv`, Fix action | SKU/name search, branch filtering, low-only mode, matrix and badge, branch stock, prefilled transfer from low cell. | INV-01–02, TR-01. Use available stock for recommendations. |
| Transfers · `stock`, `go-tr` | Item/source/destination chips with quantities, best-stocked source, quantity stepper, before/after preview, validation, recent movements, success toast and immediate undo. | TR-01–02, INV-04. Preserve preview and feedback. Use dispatch and receipt. Posted reversals are traceable corrections. |
| Patients · `pat`, `pform` | Add and edit form with inline errors for every role that sees patients. Search by name, ID or DOB, identity and notes, spectacle prescription illustrated as two eyes, PD, expiry/recheck badge, recall queued, visit history and linked job progress. | CL-01, CL-04, CL-05, JOB-02. Phase 3 applies patient-specific branch grants and the PDF profile fields. Linked job progress belongs to Phase 4. |
| Eye exams · `exam`, save and copy actions | Patient context, previous values, OD/OS sphere/cylinder/axis/add/acuity, recommendation chips, 6/12/24-month follow-up, inline validation, view record and start sale after save. | CL-02–03 and CL-06–07. Phase 3 adds complete visit sections, history, comparison and a role-scoped dispensing handoff. |
| Job orders · `orders` | Branch filters, four-column board, oldest first, ticket ID/customer, promise date, balance, late indicators, send/ready/collect, move back and undo. | JOB-01–03. Phase 4 uses an attributed timeline, status checks, linked remake/warranty records and compensating corrections. |
| Shift · `shift` | Cash count, hidden expected figure, payment and refund summary, amount short/over with an alert the demo sends to a manager. | SHIFT-01. Phase 4 calculates from posted tenders and freezes the submitted count. The owner sees the variance queue and can add a review reason. |
| Analytics · `analytics`, `trend` | Period/branch toggles, trend, revenue/sales/average/exam KPIs, branch performance and comparison, category mix, top products and payment breakdown. PDF and Excel export is represented by a toast. | AN-01. Generate actual scoped exports and support exam counts and service categories when authorized. |

## Screens outside the mockup

| Screen | Requirement | Reason |
| --- | --- | --- |
| Purchasing and supplier bills | PO-01–02, V1-02 | Additional Features PDF |
| Staff records and My attendance | HR-01 | Additional Features PDF |
| Targets and commissions | V1-05 | Additional Features PDF |
| Owner alerts | V1-06 | Additional Features PDF |
| Appointments and public booking | V1-09 | Additional Features PDF |
| Sales and balances | POS-03, V1-04 | Additional Features PDF |
| Sync queue and offline devices | V1-01 | Additional Features PDF and [supporting function](PRD.md#scope-rule) |
| Stock ledger and manual adjustments | INV-03–04 | [Supporting function](PRD.md#scope-rule) |
| Branches, prices, settings, access, handoffs and activity log | BR-02, POS-01, AUTH-02, CL-03 | [Supporting functions](PRD.md#scope-rule) |

Read [research notes](RESEARCH.md) for market patterns and where each source influenced the plan.

## Redesign extensions

Use the final light sidebar overrides and nav, topHtml and mobile tabs in the optical branch system. The [screen checklist](../tasks.md) covers production additions. AUTH-01–03 have no demo handler. They extend the same card, form and feedback styles. Keep posted reversals, actual exports and permission checks in place of demo simulations.

The [side-by-side review](../tasks.md#p87--side-by-side-screen-review) maps all nine primary views to their test states and documents the differences in live data, branch scope and stock posting.
