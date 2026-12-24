# Implementation phases

All phases lead to one joint clinic and branch release. Phase exits are integration checkpoints. Requirement IDs resolve to the [PRD](PRD.md), and interface behavior follows the [UX/UI specification](UX-UI.md). Keep each merge focused on one behavior, with its migration and verification when needed.

## Phase 0 · Pilot decisions and foundations

See the [Phase 0 foundation and walkthrough](PHASE-0.md) for local verification and clinic decisions pending confirmation. Deploying the AWS pilot is separate from validating the foundation.

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P0.1 Walk the Iloilo workflows with clinic, counter, stock and finance leads | None | Confirm branch/role matrix, external finance process, actual checkout hardware, lab and recall handoff, and expected volumes. Record applicability decisions from [Iloilo](ILOILO.md). |
| P0.2 Choose deployment, application stack and identity | P0.1 | Record supported version choices, environment setup, backup goals, service dependencies and secure deployment responsibilities. |
| P0.3 Prepare synthetic end-to-end fixture | P0.1 | At least two branches, overlapping SKUs, a supplier, several roles, a patient with prior Rx and an eyewear job. Define expected stock and payments for walkthroughs. |
| P0.4 Establish build, migration and smoke test workflow | P0.2 | A clean environment starts with synthetic fixtures. Migration and restore are repeatable. |

## Phase 1 · Branches, catalog and inventory

See the [Phase 1 local walkthrough and verification](PHASE-1.md). Official invoicing and BIR reporting are handled by the clinic outside the web app.

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P1.1 Implement session, memberships and navigation (BR-01) | P0.4 | Permitted views and writes pass. Outside-branch and clinical deep links fail predictably. Draft switching warns. |
| P1.2 Add branch CRUD and listing (BR-02) | P1.1 | Edit keeps history references stable. Branch Stock opens correctly scoped inventory. |
| P1.3 Add catalog and variant editor (INV-01) | P1.2 | Search SKU/barcode/name/category, prevent equivalent duplicate SKUs, preserve job links when editing. |
| P1.4 Introduce balance, reservation and movement models (INV-02–04) | P1.3 | Opening fixtures reconcile with movements and availability. Historical entries remain immutable. |
| P1.5 Build stock matrix, item detail and low-stock views (INV-02) | P1.4 | At-threshold and zero positions surface correctly. Authorized alternate-branch stock is visible. |
| P1.6 Implement receipt/issue/count and ledger search (INV-03–04) | P1.4 | Count shows delta, no-op is safe, insufficient availability fails, and reason/ref/actor appear in history. |

## Phase 2 · Purchasing and transfers

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P2.1 Add suppliers and multi-line purchase orders (PO-01) | P1.3 | Create a supplier and branch PO, edit supplier details, and review open lines and expected delivery. |
| P2.2 Post purchase receipts (PO-02) | P1.4, P2.1 | Receive one line in two batches, prevent excess and duplicate posting, and prove stock lands only at the receiving branch. |
| P2.2a Add reorder purchase and supplier payables (V1-02) | P1.5, P2.2 | Start from a reorder suggestion and create the PO for its supplier in one click. Track a supplier bill, partial payment and remaining balance. |
| P2.3 Build multi-line draft and prefilled transfer route (TR-01) | P1.5 | A low-stock position starts a draft with suggested source and projected counts. Draft has zero stock impact. |
| P2.4 Post and confirm transfer (TR-02) | P2.3 | Dispatch lowers source. Destination stays unchanged until receipt. Same-branch, stale, denied, retried and discrepant paths preserve correct state. |

See the [Phase 2 walkthrough](PHASE-2.md) for the implemented workflows and synthetic verification.

## Phase 3 · Clinical records and prescription handoff

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P3.1 Build patient access and search/detail (CL-01) | P0.1, P1.1 | Find a patient by ID/name/DOB, show visits and eligibility, deny unauthorized reads and exports. |
| P3.1a Add the complete shared profile (CL-05) | P3.1 | Exercise every profile field and tab, two children linked to a guardian, dated consent, discount eligibility data, duplicate warning and a reference-preserving merge. Verify that exam and sale use the same patient ID. |
| P3.2 Record complete checkups (CL-02, CL-06) | P3.1a | Save every visit section as one attributed record, seed all 15 diagnoses with OD/OS/OU tags, support optional findings and attachments, and verify audited amendments. |
| P3.3 Issue versioned Rx and produce dispensing handoff (CL-03) | P3.2 | Optometrist finalizes Rx, updates eligibility, sees prior versions, and transfers an authorized snapshot to counter workflow. |
| P3.3a Add comparison, validation, print and new-sale link (CL-07) | P3.3 | Compare three or more exams, show per-field changes and all-visit trends, highlight at the inclusive default 0.50 D, validate copied and edited values, print clinician name/license, and generate a scoped sale handoff. |
| P3.4 Add recall queue and delivery status (CL-04) | P3.3 | Eligible record generates one permissible reminder. Duplicate and opted-out attempts do not send. Failed delivery is recoverable. |
| P3.5 Add online booking and appointments calendar (V1-09) | P3.1 | Follow a public link into booking, confirm a slot appears in the authorized calendar, and test competing requests for the same slot. |

See the [Phase 3 walkthrough](PHASE-3.md) for patient-specific branch grants, the clinical flow and synthetic verification.

## Phase 4 · POS, jobs and shifts

See the [Phase 4 walkthrough and metric definitions](PHASE-4.md). P4.0a is the existing responsive foundation. Verify Phase 4 routes during this checkpoint and physical devices under P7.1a.

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P4.0a Build phone and tablet layouts (UX-01) | P2.4, P3.5 | Implement role-aware phone navigation and a desktop rail above the 860 px breakpoint. Verify branch switching, forms, filters and detail views on the implemented inventory, purchasing and clinical routes. See [mobile and tablet plan](MOBILE-TABLET.md). |
| P4.1 Build scan/search cart and customer context (POS-01, CL-07, UX-01) | P1.5, P3.3a, P4.0a | USB scanner or typed SKU works, cart respects availability, undo restores draft item, and phone and tablet layouts reach order review. The saved-exam link starts a sale using its canonical patient and Rx. |
| P4.2 Post retail sale and internal payment record (POS-02–03) | P0.1, P4.1, P3.1a | Full payment flows work for each tender, eligible senior/PWD items follow approved rules, available goods decrement once and print output reconciles. |
| P4.3 Create jobs with prescription and reservations (JOB-01) | P3.3, P4.1 | Standalone and sale-linked jobs show lab, due date and prescription where applicable. Concurrent attempts cannot reserve the same unit twice. |
| P4.4 Create made-to-order checkout and deposits (POS-02–03) | P4.2, P4.3 | Deposit posts once, product allocation remains reserved and visible, and checkout returns sale and job references. Verify mixed basket. |
| P4.4a Add installments and overdue balance queue (V1-04) | P4.4 | Take a 50% deposit and successive payments, verify the profile's balance, and filter unpaid balances strictly older than 30 days. |
| P4.4b Add family-aware loyalty/referrals (V1-07) | P3.1a, P4.2 | Verify a points or referral-discount transaction under the approved scheme and review the linked customer context. |
| P4.4c Add corporate and HMO billing (V1-08) | P4.4a | Capture the guarantee letter number, keep the patient's order relationship and bill the company account. |
| P4.5 Implement lab, ready and pickup actions (JOB-02) | P4.4 | Job spans ticket board and list, status changes reflect in patient detail, balance settles and pickup issues once. |
| P4.5a Track lab and supplier work (V1-03) | P4.5 | Verify lab/supplier, expected date, days at lab, remake count and linked warranty claim on a job. |
| P4.6 Add job cancellation, move-back and sale correction (JOB-03, POS-03) | P4.5 | Cancel releases reservations, a move-back is attributed, and post-pickup corrections reconcile original stock and money references. |
| P4.7 Close cashier shift (SHIFT-01) | P4.2, P4.6 | Reconcile expected cash from payments/refunds, hide it before submit, show variance and owner notification after close. |
| P4.8 Add operational summaries and diagnostics (POS-03, JOB-02, SHIFT-01) | P4.4a, P4.5a, P4.7 | Active-branch sales, tender, balance, ready/overdue and shift views reconcile to posted records. Checkout duration, posting/replay outcomes and device queue age stay free of patient and payment credentials. |

## Phase 5 · Reporting and staff operations

Use the [Phase 5 local walkthrough](PHASE-5.md) and `npm run check:phase5` for implementation evidence. Physical device and live delivery verification remain in the pilot.

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P5.1 Build dashboard and drilldowns (OV-01) | P2.4, P3.4, P4.8 | Reuse Phase 4 definitions for scoped dashboard cards, stock and job status or age comparisons. Alert shortcuts land at the relevant workflow. |
| P5.1a Add owner-only staff records (HR-01) | P3.2, P4.7, P5.1 | Verify all record groups, staff flags, cross-branch access, logged reveals, monthly contributions, 60/30-day PRC alerts, and attributed performance counts. |
| P5.1b Add targets and commissions (V1-05) | P4.6, P5.1a | Set branch and cashier monthly targets, check the current Manila month's figures against the scoped dashboard snapshot, and reconcile commissions using approved rules. |
| P5.1c Add owner summary and instant alerts (V1-06) | P4.5a, P4.7, P5.1 | Deliver one synthetic daily summary per Manila business day and retry variance, late job and low-stock events without duplicate delivery. Confirm provider and clinic policy before live delivery. |
| P5.2 Add comparative analytics and real export (AN-01) | P4.8, P5.1 | Compare authorized branches over 7 days, 30 days or 12 months. Reconcile sales, collections, aging and variance to the same scoped PDF and Excel snapshot. Deny direct exports across accounts or after a role revocation. Document technical telemetry separately. |
| P5.3 Improve dashboard decisions (OV-01) | P1.4, P2.4, P4.0a, P4.5, P5.1 | Verify scoped cards, priority attention links, monthly targets, and daily sales inspection by keyboard and touch. Verify refresh failure, branch changes and return from a drilldown. |

## Phase 6 · Offline sales

The first offline release covers checkout.

The synthetic pilot covers ready-stock walk-in cash sales and concurrent replay across branches. Run `npm run check:phase6` with the built app and Chromium. Clinic tender and device policies and physical pilot acceptance remain open. Other Phase 4 checkout workflows use the connected path. [Local walkthrough](OFFLINE-SYNC.md#local-walkthrough) · [Clinic and physical-device acceptance](OFFLINE-SYNC.md#clinic-and-physical-device-acceptance)

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P6.1 Validate offline tender and counter procedure (V1-01) | P0.1, P4.7 | Clinic confirms tender, device enrollment, offline grant expiry, shared-device sign-out, retention, shift reconciliation and recovery. |
| P6.2 Keep an offline sales queue (V1-01) | P6.1 | Prime an enrolled device, save offline, reload using the cached checkout shell, and see pending sales scoped to the original cashier, device and branch. Verify storage failure and pending queue survival during app upgrades. |
| P6.3 Replay and reconcile on reconnect (V1-01) | P6.2 | Reconnect or reopen with valid authorization and resume automatically. Recover lost acknowledgements with the original key and reconcile stock, payments and shift outcomes. Show blocked intents with their original details. |
| P6.3a Verify concurrent sync isolation (V1-01) | P6.3 | Replay from multiple tabs, cashiers, devices and branches. Verify identical retries post once, branch queues stay separate, and an online sale or another replay competing for the last unit leaves a reviewable conflict. |
| P6.4 Verify offline pilot scenarios (V1-01) | P6.3a | Test connectivity changes, stale grants, shared sessions, stopped or closed apps, printing and shift close on the supported devices. Reconcile queued sales and exceptions. |

See the [offline checkout and multi-branch sync plan](OFFLINE-SYNC.md) for storage, replay and reconciliation behavior.

## Phase 7 · Joint V1 rollout

Follow the [release evidence and cutover guide](PHASE-7.md) and [operator handoff and go/no-go record](PHASE-7-PILOT.md). Record the synthetic and live results against each task below.

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P7.1 Verify reliability and access | P2.2a, P3.3a, P3.5, P4.4a–c, P5.1a–c, P5.2, P6.4 | Parallel checkout/dispatch, retries, isolation, keyboard, narrow viewport, printer/scanner and restore pass. Run the PDF coverage check. |
| P7.1a Verify phone and tablet release workflows (UX-01) | P4.0a, P5.2, P6.4 | Complete checkout and sync review, receipt, exam and booking on iOS Safari and Android Chrome. Measure load and interaction on pilot devices. Verify portrait, landscape, touch, keyboard, zoom, safe areas and desktop regression. |
| P7.2 Rehearse data migration and cutover | P7.1, P7.1a | Reconcile sample catalog, opening balances, reservations, open work and deposits. Practice rollback and record who approves live inputs. |
| P7.3 Validate Iloilo launch and operator handoff | P7.2 | Clinic leads approve [Iloilo pilot sign-off](ILOILO.md#pilot-sign-off-evidence). Job aids cover clinic, counter, offline replay, stock, staff access and incident escalation. |
| P7.4 Pilot two branches and complete V1 | P7.3 | Run joint scenarios, reconcile migrated balances and review pilot results with clinic owners. Payroll and attendance-device import retain the separate owner-confirmed scope of V1-10. |

## Joint release scenarios

| Scenario | Verification |
| --- | --- |
| Procure and replenish | Purchase 10, receive 4 and 6 with distinct references. Dispatch 3 from one branch and receive 3 at another. Totals reconcile. Double-submit and concurrent consumption remain consistent. |
| Exam to pickup | Find a patient, issue an Rx, start sale with allowed dispensing snapshot, take deposit, reserve frame, send to lab, mark ready, collect remaining balance, and issue once. Verify order, patient and ledger views. |
| Corrections | Cancel a reserved job, account for its deposit, and verify the returned available units. Correct a collected job using explicit stock and financial actions. |
| Shift and analytics | Close shift with a variance and verify the owner sees it. Compare branch metrics and exports with posted sales, payments, and adjustments. |
| Scope and recovery | Run the same records as stock, counter, clinical and owner users. Test unauthenticated, forbidden, stale and network retry flows, then restore and reconcile a synthetic backup. |
| Offline sale and close | Lose connectivity at two branches, save sales from several counters, and restart the screens. Reconnect concurrently and verify that branch ledgers, stock conflicts, retries and pending tenders all reconcile with shift close. |
| Clinical longitudinal review | Link a guardian to two children, compare three exams with an exact 0.50 D change, and print then hand off a saved exam to checkout. |
| Owner view and public booking | Verify two branches' staff flags, masked identifiers and logged reveals as owner, exercise daily and immediate alerts, and book into the private calendar from a public link. |

## Phase 8 · Demo alignment and staff access

Follow [P8.1–P8.5](../tasks.md) in order. Verify UX-01, BR-01 and AUTH-01–03 alongside the joint release scenarios. Keep physical device and live email checks separate from synthetic checks.

## Phase 9 · Redesign

Built and tested on the `design_prototype` branch, and not yet merged into `main`. See the [redesign decisions](design/DECISIONS.md) and the [progress log](design/PROGRESS.md). Checks on real devices are still open under P7.1a.

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P9.1 Review the app and choose a direction (UX-01) | P8.5 | Every screen, dialog, printout, export and chart is listed. Before screenshots exist. The owner has picked one direction and approved the branch plan. |
| P9.2 Build shared styles, components and charts (UX-01, UX-02) | P9.1 | Light and dark themes pass contrast checks. Charts show the same values as their tables and exports. |
| P9.3 Bring back Dates and more figures (OV-01) | P9.2 | The [listed dashboard cases](DASHBOARD.md#dates-and-more-figures) pass with no database change. |
| P9.4 Redesign every screen (UX-01, UX-02) | P9.2 | Each listed screen is checked for its roles in both themes at 320, 390, 768, 1024 and 1280 px. |
| P9.5 Check and hand over | P9.3, P9.4 | Build, Phase 7, screen and account checks pass. Docs match the result, and before and after screenshots are ready. |
