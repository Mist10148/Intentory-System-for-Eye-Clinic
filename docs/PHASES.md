# Implementation phases

All phases lead to one joint clinic and branch release. Phase exits are integration checkpoints. Requirement IDs resolve to the [PRD](PRD.md), and interface behavior follows the [UX/UI specification](UX-UI.md). Keep each merge focused on one behavior, with its migration and verification when needed.

## Phase 0 · Pilot decisions and foundations

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P0.1 Walk the Iloilo workflows with clinic, counter, stock and finance leads | None | Confirm branch/role matrix, invoice process, actual checkout hardware, lab and recall handoff, and expected volumes. Record applicability decisions from [Iloilo](ILOILO.md). |
| P0.2 Choose deployment, application stack and identity | P0.1 | Record supported version choices, environment setup, backup goals, service dependencies and secure deployment responsibilities. |
| P0.3 Prepare synthetic end-to-end fixture | P0.1 | At least two branches, overlapping SKUs, a supplier, several roles, a patient with prior Rx and an eyewear job. Define expected stock and payments for walkthroughs. |
| P0.4 Establish build, migration and smoke test workflow | P0.2 | A clean environment starts with synthetic fixtures. Migration and restore are repeatable. |

## Phase 1 · Branches, catalog and inventory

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
| P2.3 Build multi-line draft and prefilled transfer route (TR-01) | P1.5 | A low-stock position starts a draft with suggested source and projected counts. Draft has zero stock impact. |
| P2.4 Post and confirm transfer (TR-02) | P2.3 | Dispatch lowers source. Destination stays unchanged until receipt. Same-branch, stale, denied, retried and discrepant paths preserve correct state. |

## Phase 3 · Clinical records and prescription handoff

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P3.1 Build patient access and search/detail (CL-01) | P0.1, P1.1 | Find a patient by ID/name/DOB, show visits and eligibility, deny unauthorized reads and exports. |
| P3.2 Record draft exam and duplicate prior values safely (CL-02) | P3.1 | Each eye validates independently. Copying values leaves history intact and supports clinician review and editing. |
| P3.3 Issue versioned Rx and produce dispensing handoff (CL-03) | P3.2 | Optometrist finalizes Rx, updates eligibility, sees prior versions, and transfers an authorized snapshot to counter workflow. |
| P3.4 Add recall queue and delivery status (CL-04) | P3.3 | Eligible record generates one permissible reminder. Duplicate and opted-out attempts do not send. Failed delivery is recoverable. |

## Phase 4 · POS, jobs and shifts

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P4.1 Build scan/search cart and customer context (POS-01) | P1.5, P3.1 | USB scanner or typed SKU works, cart respects availability, undo restores draft item, and narrow view reaches review. |
| P4.2 Post retail sale and invoice/payment record (POS-02–03) | P0.1, P4.1 | Full payment flows work for each supported tender, available goods decrement once, history and print output reconcile. |
| P4.3 Create jobs with prescription and reservations (JOB-01) | P3.3, P4.1 | Standalone and sale-linked jobs show lab, due date and prescription where applicable. Concurrent attempts cannot reserve the same unit twice. |
| P4.4 Create made-to-order checkout and deposits (POS-02–03) | P4.2, P4.3 | Deposit posts once, product allocation remains reserved and visible, and checkout returns sale and job references. Verify mixed basket. |
| P4.5 Implement lab, ready and pickup actions (JOB-02) | P4.4 | Job spans ticket board and list, status changes reflect in patient detail, balance settles and pickup issues once. |
| P4.6 Add job cancellation, move-back and sale correction (JOB-03, POS-03) | P4.5 | Cancel releases reservations, a move-back is attributed, and post-pickup corrections reconcile original stock and money references. |
| P4.7 Close cashier shift (SHIFT-01) | P4.2, P4.6 | Reconcile expected cash from payments/refunds, hide it before submit, show variance and manager notification after close. |

## Phase 5 · Reporting and rollout

| Task | Depends on | Completion evidence |
| --- | --- | --- |
| P5.1 Build dashboard and drilldowns (OV-01) | P2.4, P3.4, P4.5 | Scope-aware snapshot matches ledger and queue counts. Alert shortcuts land at the relevant workflow. |
| P5.2 Add comparative analytics and real export (AN-01) | P4.7, P5.1 | Switch periods and branches. Compare UI to spreadsheet/PDF results, including refunds, service counts and cash reports. |
| P5.3 Verify reliability and access | P5.2 | Parallel checkout/dispatch, retries, isolation, keyboard and narrow viewport, printer/scanner and restore rehearsal pass. |
| P5.3a Rehearse data migration and cutover | P5.3 | Reconcile sample catalog, opening balances, reservations, open work and deposits. Practice rollback and record who approves live inputs. |
| P5.4 Validate Iloilo launch and operator handoff | P5.3a | Clinic leads approve evidence from [Iloilo pilot sign-off](ILOILO.md#pilot-sign-off-evidence). Short job aids cover receipt, transfer, exam, lab pickup, shift and incident escalation. |
| P5.5 Pilot two branches and complete the joint release | P5.4 | Run the scenarios below, triage blockers, reconcile migrated balances and review pilot results with clinic owners. |

## Joint release scenarios

| Scenario | Verification |
| --- | --- |
| Procure and replenish | Purchase 10, receive 4 and 6 with distinct references. Dispatch 3 from one branch and receive 3 at another. Totals reconcile. Double-submit and concurrent consumption remain consistent. |
| Exam to pickup | Find a patient, issue an Rx, start sale with allowed dispensing snapshot, take deposit, reserve frame, send to lab, mark ready, collect remaining balance, and issue once. Verify order, patient and ledger views. |
| Corrections | Cancel a reserved job, account for its deposit, and verify the returned available units. Correct a collected job using explicit stock and financial actions. |
| Shift and analytics | Close shift with a variance and verify manager sees it. Compare branch metrics and exports with posted invoices, payments, and adjustments. |
| Scope and recovery | Run the same records as stock, counter, clinical and owner users. Test unauthenticated, forbidden, stale and network retry flows, then restore and reconcile a synthetic backup. |
