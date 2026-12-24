# Product requirements

## Goal and first release

Give a multi-branch optometry clinic in Iloilo one place to track sellable stock, handle supplier and branch movements, run checkout, and follow eyewear from exam through collection. The first live release includes both clinical and branch operations. The [phase plan](PHASES.md) orders the work leading up to that release.

The daily operating screens use Philippine pesos (PHP) and Asia/Manila time. One clinic organization with multiple locations is the first deployment model. The number of demo branches is sample data. V1 includes offline sales, online booking, corporate/HMO accounts and all other required additions in [Additional Features.pdf coverage](ADDITIONAL-FEATURES.md). Full general ledger accounting, full insurer claims processing and e-commerce are future product decisions. Salary and payroll are outside V1. Payroll and attendance device import are a separate project subject to owner confirmation.

## Scope rule

V1 is the approved [optical system mockup](../inventory_context/optical-system-demo.html) plus the features in [Additional Features.pdf](ADDITIONAL-FEATURES.md). The web app follows the mockup's navigation, screens and wording. Where the PDF asks for more detail, follow the PDF.

A feature belongs in V1 only when one of these is true:

1. The mockup shows it. See [prototype coverage](TRACEABILITY.md).
2. The PDF asks for it. See [PDF coverage](ADDITIONAL-FEATURES.md).
3. It is one of the supporting functions below.

| Supporting function | Why it stays |
| --- | --- |
| Sign-in, access requests and access management | Replaces the mockup's role switch with real accounts. |
| Branch list and editing, in Settings | The mockup's branches have to be set up somewhere. |
| Checkout prices, counter setup and clinical settings, in Inventory and Settings | Hold the prices, discounts, accounts, tax rate, diagnosis list and license numbers other screens use. |
| Prescription handoffs, listed in New sale | Let an optometrist start a sale without checkout access. |
| Manual stock adjustments and stock history, in Inventory | Correct stock and show every movement behind the mockup's Recent movements card. |
| Activity log, in Settings | Shows the changes the PDF says must be logged. |
| Patient data export | Answers a patient's request for their own data. |
| Sync queue and offline devices, in Settings | Settle sales held on a device, and stop a lost device. |
| Backups and restore | Protect the records. |
| **Dates and more figures** on the Dashboard (planned) | The owner asked to bring back the date choices, snapshot and period cards, stock health, reorder queue, transfer status, item movement and Display choice. See the [dashboard specification](DASHBOARD.md#dates-and-more-figures-planned). |
| Light and dark appearance (planned) | The owner asked for it as part of the [redesign](design/DECISIONS.md). |

### Removed from V1

These appeared in earlier versions but are in neither source.

| Removed | Use instead |
| --- | --- |
| Spreadsheet import of products, opening stock and patients | Add records on their own screens. Enter opening stock as a manual receipt. |
| Offline stock counts and their review queue | **Physical count** in Inventory, while online |
| Alerts for refunds and large discounts | Sales and balances, and the activity log |
| Bulk exam reminders screen | The recall action on a patient's record |

## People and scope

| Role | Default landing | Capabilities |
| --- | --- | --- |
| Owner | Dashboard | Manage branches, staff access and settings. Review every branch, analyze and export sales, review shift variances, and approve voids and refunds. Only the owner can open staff records. View patients and exams at any branch with each view logged. Writing or signing an exam requires an optometrist assignment. |
| Counter staff | New sale | At assigned branches: sell online or offline within approved counter procedures, find patients, see current prescription values, move lab jobs through to pickup, take payments, receive, count, adjust and transfer stock, record supplier bills and payments, and close their own shift. They do not see diagnoses, test findings or remarks. |
| Optometrist | Patient records | Find authorized patients, record exams, issue or supersede prescriptions, recommend follow-up, hand off a prescription to the counter, and follow the branch's job orders. |
| Patient / guardian | Public booking link | Book a slot that appears in the clinic calendar. Family and guardian associations govern child visibility wherever patient information is displayed. |

These are the only three staff roles. One person can hold more than one role and work at more than one branch. The database converts earlier stock, dispensing and branch manager grants to counter staff.

An all-branches read view aggregates branches the actor may access. Writes use a specific location. A person can hold multiple grants and see the active branch and role context before committing work.

## Requirements

Each row is required for the first release unless the row calls out a pilot-only behavior. See [prototype traceability](TRACEABILITY.md) for source coverage and the [technical design](ARCHITECTURE.md) for posting rules.

| ID | Capability and acceptance |
| --- | --- |
| BR-01 | Sign in, land by role, switch permitted branches, and retain visible branch context. A pasted URL or crafted request outside scope is rejected. All-branch reports and notifications only count permitted rows. |
| BR-02 | List branch cards with address/details, stock and open work. Create/edit locations by permission and drill into branch overview. Historical branch references survive metadata changes. |
| AUTH-01 | Support Supabase email sign-in and registration. Mask passwords initially and allow independent reveal. Verified applicants await owner approval. |
| AUTH-02 | Owners invite by email or approve or reject requests. Assign branch roles without granting ownership. Pending accounts cannot read clinic data. |
| AUTH-03 | Offer email link and one-time code recovery. Reject invalid or reused credentials and preserve access restrictions after reset. |
| UX-01 | Provide [phone and tablet layouts](MOBILE-TABLET.md) for staff and public booking. Keep branch context visible, use role-aware phone navigation and the demo rail and bottom tabs at 860 px and below, and verify core workflows on physical devices with touch, keyboard and rotation. |
| UX-02 | Planned. Start every person in the light theme and let them choose Light, Dark or Match device. Save the choice on that device. Every screen and chart meets the same contrast and status rules in both themes. Printouts and exports stay light. |
| OV-01 | Dashboard shows branch sales and change, low stock, open orders, daily sales over 14 days by default, and progression by job status. Include expired prescriptions, needs-attention shortcuts and the current month's sales targets. Planned: a closed-by-default **Dates and more figures** section with date choices, on-hand and available units, stock health, reorder queue, open purchasing, pending transfers and units in transit, posted customer issues, available stock with zero issues in the selected period, and a Display choice. Links carry branch and filter context. See [metric definitions and display states](DASHBOARD.md). |
| INV-01 | Search by item name, SKU or barcode. Browse frames and their variants, lenses, contacts, solutions and accessories. Create/edit item name, category, identifier, variant and reorder settings. Require unique normalized SKU and preserve identity on existing orders. |
| INV-02 | View on-hand, reserved, available and low status for each branch. Filter by branch and low-only, inspect item stock, and start replenishment from a low-stock position. An exact threshold match counts as low, including zero. An authorized user can see alternate source stock. |
| INV-03 | Record manual receipt, issue, or physical count with a reason. Count updates the quantity by the difference. No movement is created for an exact match. Issue and count preserve reserved stock. A physical count is entered while online. |
| INV-04 | Search ledger by item, movement, reference or note and scope by branch. Preserve date, item, branch, signed quantity, actor, type and originating record. A posted correction links to the original entry. |
| PO-01 | Create/edit suppliers with contact details. Create multi-line orders for a supplier and receiving branch, with quantities, unit costs and expected date. Show header, line details and open quantities. |
| PO-02 | Receive one or more lines in partial or complete deliveries. Show Ordered, Part received and Received. Reject excess or invalid quantities and show a receipt reference. Post stock only at the receiving branch. |
| TR-01 | Create a multi-line transfer draft. Show route, source availability, suggested source and forecast quantity changes. Disallow identical endpoints, zero/negative units and inaccessible routes. Available stock is checked again at dispatch. |
| TR-02 | Source staff dispatch, destination staff confirm receipt, and both can see the timeline and movement references where authorized. Stock in transit is unavailable for sale. Repeat confirmation posts no duplicate movement. Record discrepancies for owner reconciliation and credit only confirmed destination units. |
| POS-01 | Sell at the active branch using scanner or typed code, product categories, search, add/remove/undo cart changes and quantity steppers. Show stock, alternate branch availability where permitted, item price and feedback for unknown or unavailable codes. |
| POS-02 | Link a customer and their eligible prescription for a made-to-order sale. Show subtotal, applicable discounts, tax when the owner has set a rate, total, amount due now and balance. Support cash, card and e-wallet, payment in full and configurable deposits including a 50% option. Confirm once and provide a printable internal sale summary and a new-sale action. The clinic handles official invoicing and BIR reporting externally. In-app official invoice issuance, numbering, tax remittance, BIR integration and BIR settings are outside scope. |
| POS-03 | Browse branch sales, open itemized details and view payment totals. Post stocked goods once at sale and reserve made-to-order components for the linked job. Record approved refunds or cancellations against the original transaction with review of any stock return. |
| CL-01 | Find patients by name, phone, identifier or birth date at their home branch or at a receiving branch with an active patient-specific grant. Apply the grant to lookup and direct access. Open the chart, visit timeline and full prescription with an optometrist assignment, or read-only as the owner. Counter and dispensing views show the information needed for identification and their authorized handoff. |
| CL-02 | Select/confirm patient, see prior values and optionally copy them into a new exam draft. Capture right/left sphere, cylinder, axis, add, visual acuity and needed fitting measurements. Validate inputs before saving and record clinician, date, recommendations and follow-up interval. |
| CL-03 | Issue a versioned prescription with clinician-approved validity. Offer View record and Start sale/handoff with this prescription. A clinical-only account hands off via an authorized workflow without acquiring checkout permissions. Previous visits and prescriptions remain available to authorized readers. |
| CL-04 | Queue recalls for due or expired records through an authorized action with confirmation and delivery status. Prevent duplicate sends and respect contact preferences and the clinic's approved processing basis. |
| JOB-01 | Create from checkout or as a standalone dispensing order. Link patient, prescription where applicable, frame, lab, instructions, promise date and payment. Reserve the frame from branch availability and display the job in detail and list views. |
| JOB-02 | Track Ordered/Reserved, At lab, Ready and Collected. Filter branches and status, show oldest and overdue work, show the patient's progress, and confirm lab handoff/ready/pickup. Record balance collection and issue the reservation at pickup. |
| JOB-03 | Allow authorized cancellation and appropriate move-back actions with a reason and timestamp. Release active reservations on cancellation. Corrections after collection account explicitly for physical return and payment reversal. |
| SHIFT-01 | Show cashier/branch and shift period. Submit blind cash count once, then reveal expected amount, variance and owner follow-up. Summarize sale count, card/e-wallet totals and approved refunds. |
| AN-01 | Filter 7 days, 30 days and 12 months and one or more permitted branches. Show separate sales and collections trends, branch share and comparisons, job aging, shift variance, posted sale and finalized exam counts, average sale, category breakdown including posted services, top products and payment mix. Export the same authorized snapshot to PDF and Excel with generation date and definitions. |
| DEMO-01 | Keep the source mockup usable for review with example data. Provide synthetic pilot fixtures and a reset flow only in disposable demo environments. The mockup uses illustrative USD, tax, role switches and export messages. |

## Additional Features requirements

The linked specifications supply the exact fields, workflow details and acceptance examples from the PDF. Requirement IDs are used in the [phase plan](PHASES.md) and [source coverage index](ADDITIONAL-FEATURES.md).

| ID | Capability |
| --- | --- |
| CL-05 | [Shared patient profile](PATIENTS-AND-CHECKUPS.md#cl-05--shared-patient-profile) with add/edit/view, family and guardian links, dated consent, discount eligibility, duplicate warning and merge, and the five profile tabs. |
| CL-06 | [Complete checkup](PATIENTS-AND-CHECKUPS.md#cl-06--one-checkup-record-per-visit) including the clinical fields, documented visit and amendment history, owner-editable diagnosis list, and attachments. |
| CL-07 | [Comparison and dispensing output](PATIENTS-AND-CHECKUPS.md#cl-07--comparison-prescription-and-sale) including trends, copy and validate, inclusive threshold highlighting, a printable slip, and one-click sale. |
| HR-01 | [Owner-only staff records](STAFF-RECORDS.md) across branches, with logged government ID reveal, contributions, documents, license alerts, attendance, performance and flags. |
| V1-01 | [Offline checkout](OFFLINE-SYNC.md) with durable local sales, automatic reconnect sync, and concurrent replay isolated by cashier, registered device and branch. Confirm posted ledger results before marking a sale synced. |
| V1-02 | Create a branch PO in one action from a reorder suggestion with confirmed defaults. Track supplier bills, due dates, partial payments and balances. Owners and counter staff in assigned branches can record bills and payments. |
| V1-03 | Lab and supplier tracking, expected dates, remakes and warranty claims. |
| V1-04 | Installments and unpaid customer balances older than 30 days. |
| V1-05 | Monthly branch/cashier targets on dashboard and staff commissions. |
| V1-06 | Daily owner summary and instant cash variance, late job and low-stock alerts. |
| V1-07 | Loyalty points or referral discount with linked family context. Phase 4 implements a branch referral discount with one redemption per patient, permission checks for a linked minor, and an attributable sale adjustment on correction. |
| V1-08 | Corporate and HMO accounts with company billing and guarantee letter number. |
| V1-09 | Public appointment booking link feeding the clinic calendar. |
| V1-10 | Conditional future project for payroll and attendance-device import after owner confirmation. See [detailed V1 operations and scope](V1-OPERATIONS.md). |

## Quality and launch checks

- Keyboard and touch users can complete sale, transfer receipt and exam save. Meet WCAG 2.2 AA where applicable, including readable error text, focus restoration and responsive layouts.
- No negative availability, double posting, double payment, duplicated recalls, or untraceable stock changes in concurrent and retry scenarios. Preserve records after refresh and service restart.
- Restrict access to patient data and exports by role, branch and approved purpose. Test isolation with synthetic patient records. Audit records needed for reconciliation and clinical access review.
- Set pilot volume and latency targets after getting catalog size, number of counters and branch connection characteristics. Verify backup recovery with the clinic's agreed recovery objectives.
- Validate handoff to the clinic’s external finance process, treatment of deposits and adjustments, retention, clinical document contents, and recall delivery before taking real payments or uploading real patient data. See [Iloilo launch requirements](ILOILO.md).
