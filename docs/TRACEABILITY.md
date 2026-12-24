# Prototype coverage

The operational dashboard and analytics views are implemented in [Phase 5](PHASE-5.md). Production totals come from scoped PostgreSQL facts. Prototype export toasts and simulated trends are source exhibits. The staff, commission and owner alert coverage comes from the [Additional Features PDF index](ADDITIONAL-FEATURES.md).

The [dashboard telemetry specification](DASHBOARD.md) maps the optical branch system's `dash` and `chart` to the sales and job panels, and Harbor's `overview` and `lowStock` to stock, transfers and purchasing. Stock health and posted issue rankings extend OV-01 beyond the exhibits. Phase 5 analytics continues to own branch comparisons and real exports under AN-01.

Both HTML prototypes are included as source exhibits. This matrix maps their screens and behaviors to the [PRD](PRD.md), [UX/UI specification](UX-UI.md), and [technical design](ARCHITECTURE.md). Functions are searchable anchors in each source file. The [Additional Features PDF coverage](ADDITIONAL-FEATURES.md) tracks the expanded and new requirements, including features absent from the mockups.

## Optical branch system

[Open optical-system-demo.html](../inventory_context/optical-system-demo.html). This is the approved version. Its owner navigation includes Patients and Eye exam.

| Source surface | Observed interactions and presentation | Production requirement |
| --- | --- | --- |
| Shell · `nav`, `topHtml`, `barHtml`, `go` | Owner/counter/optometrist views, active navigation, branch and example badges, bell, sale shortcut, responsive layout, hash navigation, focus on heading, toast and live announcements. | BR-01, DEMO-01, UX-01. Keep role-specific navigation and branch context. Authorize routes and actions server-side. See the [phone and tablet views](MOBILE-TABLET.md#views-to-build). |
| Dashboard · `dash`, `chart` | Clickable sales/open jobs/low stock/expired Rx KPIs, sales versus yesterday, branch comparison, stock/late/recall/pickup shortcuts, 14-day sales and order progression. | OV-01, CL-04. The dashboard separates current and period metrics into clickable cards, orders late jobs and transfer discrepancies first, and offers date presets and keyboard and touch sales inspection. Shortcuts and counts use branch and sensitive-data scopes. |
| Sales · `pos`, `sellDone` | Patient/Rx summary, scan to add, categories, price and elsewhere stock, cart quantity and undo, sticky summary and mobile Review order, tax and totals, full vs 50% deposit, cash/card/e-wallet, receipt feedback and follow-on sale. Made-to-order goods generate a job. | POS-01–03, JOB-01. Phase 4 uses approved branch discount rules and an internal print summary. The demo issues all cart lines at sale. The production flow issues ready-stock lines at sale and reserves job components until pickup. |
| Inventory · `inv`, Fix action | SKU/name search, branch filtering, low-only mode, matrix and badge, branch stock, prefilled transfer from low cell. | INV-01–02, TR-01. Use available stock for recommendations. |
| Transfers · `stock`, `go-tr` | Item/source/destination chips with quantities, best-stocked source, quantity stepper, before/after preview, validation, recent movements, success toast and immediate undo. | TR-01–02, INV-04. Preserve preview and feedback. Use dispatch and receipt. Posted reversals are traceable corrections. |
| Patients · `pat`, `pform` | Add and edit form with inline errors for every role that sees patients. Search by name, ID or DOB, identity and notes, spectacle prescription illustrated as two eyes, PD, expiry/recheck badge, recall queued, visit history and linked job progress. | CL-01, CL-04, CL-05, JOB-02. Phase 3 applies patient-specific branch grants and the PDF profile fields. Linked job progress belongs to Phase 4. |
| Eye exams · `exam`, save and copy actions | Patient context, previous values, OD/OS sphere/cylinder/axis/add/acuity, recommendation chips, 6/12/24-month follow-up, inline validation, view record and start sale after save. | CL-02–03 and CL-06–07. Phase 3 adds complete visit sections, history, comparison and a role-scoped dispensing handoff. |
| Job orders · `orders` | Branch filters, four-column board, oldest first, ticket ID/customer, promise date, balance, late indicators, send/ready/collect, move back and undo. | JOB-01–03. Phase 4 uses an attributed timeline, status checks, linked remake/warranty records and compensating corrections. |
| Shift · `shift` | Cash count, hidden expected figure, payment and refund summary, amount short/over with an alert the demo sends to a manager. | SHIFT-01. Phase 4 calculates from posted tenders and freezes the submitted count. The owner sees the variance queue and can add a review reason. |
| Analytics · `analytics`, `trend` | Period/branch toggles, trend, revenue/sales/average/exam KPIs, branch performance and comparison, category mix, top products and payment breakdown. PDF and Excel export is represented by a toast. | AN-01. Generate actual scoped exports and support exam counts and service categories when authorized. |

## Harbor Optical branch operations

[Open optical-mini-erp.html](../inventory_context/optical-mini-erp.html)

| Source surface | Observed interactions and presentation | Production requirement |
| --- | --- | --- |
| Shell · `render`, `showView`, `openDialog`, `restoreFocus` | Branch switch, sidebar, per-view shortcut, responsive table/card views, multi-line dialogs, search/filters, status notices, focus restoration, feature reset and browser-local persistence. | BR-01, DEMO-01. Use one server-authoritative data store across branches, support synthetic reset, and retain branch-aware interaction patterns. |
| Overview · `overview`, `lowStock` | On hand, low stock, transit, open jobs, reorder list, jobs due soon, open POs, transit queue and deep links. | OV-01. The dashboard shows operational aggregates and previews up to six reorder positions with branch/SKU links. The stock report preserves the originating dashboard filters for the return trip. |
| Inventory · `inventory`, `showItem`, `showProduct`, `showAdjustment` | Catalog search, low-stock mode, on-hand/reserved/available totals, details and movement history, add/edit product or variant with SKU validation, count correction/manual issue/manual receipt with reason. | INV-01–04. Preserve stable identities and prevent reductions below reservations. |
| Purchasing · `purchasing`, `showSupplier`, `showPurchase`, `showReceipt` | Suppliers/add/edit, multi-line PO, receipt quantities, status, itemized details, partial receipts and delivered quantities. | PO-01–02 and V1-02. Phase 2 tracks each delivery and per-line progress, and adds the PDF’s reorder and payable workflows. |
| Transfers · `transfers`, `showTransfer`, `transferStep` | Draft with multiple lines, distinct route, details/timeline, confirmations for dispatch and receipt and corresponding ledger changes. | TR-01–02. Phase 2 follows these two posting steps and adds discrepancy review and owner reconciliation. |
| Counter sales · `sales`, `showSale`, `saleDetail` | Branch posting, walk-in/customer reference, itemized lines with unit prices, date, document ID and stock issue. Browser-local data simulates the demo workflow. | POS-01–03 and V1-01. Combine quick counter form and sales history with scanner checkout. [Phase 6](OFFLINE-SYNC.md) adds durable intent capture and server reconciliation. |
| Optical jobs · `jobs`, `showJob`, `jobConfirm` | All/open filter, frame reservation, lab name and instructions, due and overdues, manage details, confirmed forward transitions, release on cancel and stock issue on pickup. | JOB-01–03. Combine table and pipeline. Attach patient/Rx and payment where applicable. |
| Stock ledger · `movements`, `ledgerBody` | Search by movement/ref/item/branch/note, signed delta, date, filtered history and per-item detail linkage. | INV-04. Include actor and transaction identifiers for audit. |
| Branches · `branches`, `showBranch` | Add/edit location, compare stock and open work, open branch-specific stock. | BR-02, INV-02. Limit changes and data to assigned permissions. |

Read [research notes](RESEARCH.md) for market patterns and where each source influenced the plan.

## Redesign extensions

Use the final light sidebar overrides and nav, topHtml and mobile tabs in the optical branch system. The [screen checklist](../tasks.md) covers production additions. AUTH-01–03 have no demo handler. They extend the same card, form and feedback styles. Keep posted reversals, actual exports and permission checks in place of demo simulations.

The [side-by-side review](../tasks.md#p87--side-by-side-screen-review) maps all nine primary views to their test states and documents the differences in live data, branch scope and stock posting.
