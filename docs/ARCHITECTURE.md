# Technical design

## Deployment and ownership

Use a browser client, a server-authoritative application API and a transactional relational database. The [Phase 0 foundation](PHASE-0.md) uses React and Vite with a TypeScript/Fastify API and PostgreSQL. The AWS target is Amplify Hosting, ECS Fargate and private RDS PostgreSQL. Use separate development, pilot and production environments. Integration choices requiring clinic confirmation remain in the Phase 0 walkthrough. The prototypes keep data in memory or local storage and serve as behavioral references.

| Module | Owns | Shares |
| --- | --- | --- |
| Identity | Users, role grants, scoped branch memberships and sessions | Actor and branch context with each service |
| Catalog and inventory | Branches, products/variants, supplier references, ledger and reservations | Stock projection and availability |
| Purchasing and transfers | Purchase lines, delivery batches, transfer lines and transition events | Movement instructions to inventory |
| Sales and shifts | Sale lines, internal payment events, refunds, shift and variance | Payment status and stock/job instructions |
| Clinical | Patients, encounters, immutable issued prescription versions, recall and consent/preference records | A scoped dispensing snapshot and eligibility summary |
| Optical jobs | Job records, lab event history, reservations and handoff | Scoped progress, promise dates and pickup requirements |
| Reporting | Read models over posted transactions | Filtered aggregates and export jobs |
| Staff records | Owner-only profiles, government numbers, contributions, documents, licenses, attendance and notes | Attributed performance counts and license-alert events |
| Scheduling | Public availability and private bookings | Scoped appointments calendar |
| Customer accounts | Guardian/family links via canonical patient IDs, program eligibility, corporate/HMO billing and balance projections | Checkout eligibility and billing references |

Use stable IDs for references and scoped human-readable numbers for documents. Track organization, branch, actor, timestamps and correlation ID on transactions. Store effective business dates separately from UTC event timestamps. Store PHP amounts as integer centavos or fixed precision decimals. Persist the price, tax and discount basis per posted line so later item edits cannot rewrite history.

## Inventory and transactions

On hand is the sum of posted branch/SKU deltas. Reserved is the sum of active reservations for that branch/SKU. Available is on hand minus reserved. Count in-transit stock separately for each transfer. Compute low status against available and the branch reorder override or product default. Use a transactionally maintained balance projection if queries require it, and reconcile it against the underlying ledger.

| Operation | Preconditions | Changes committed together |
| --- | --- | --- |
| Purchase receipt | Authorized receiver, destination matches PO, positive units within open amounts | Delivery batch, receipt lines, incoming movements, new open quantities |
| Adjustment | Authorized actor, reason, quantity that preserves reservations | Adjustment and signed movement. An unchanged count records no delta. |
| Transfer draft | Two distinct branch IDs, valid routable SKUs and positive lines | Transfer draft and lines. No ledger movement. |
| Dispatch | Source permission, valid Draft, enough source availability | Outgoing movements, dispatch event and In transit state |
| Receipt | Destination permission, valid In transit state, reviewed received quantities | Incoming movements, receipt event and Received state for confirmed full receipts |
| Ready-stock sale | Cashier branch, eligible shift, available quantity, valid totals and payment | Sale, payment record and sale movement |
| Made-to-order sale | Same branch and financial checks, eligible Rx where needed | Sale, deposit or payment, linked job, component reservations. Other ready-stock lines post immediately. |
| Job pickup | Ready, reserve present, remaining balance accounted for | Settlement reference, issue, reservation release and Collected event |
| Active job cancel | Authorized actor, reason and confirmation | Cancellation event and reservation release. Reconcile deposits separately through a linked financial adjustment. |

Routine transfer receipt confirms the full shipment. If staff report a discrepancy, record the counts and reason without changing destination stock. An owner reviews the report and closes the transfer in one reconciliation, posting only confirmed destination units and recording a resolution reason. Link dispatch, discrepancy and reconciliation through the transfer ID. Supplier orders support multiple delivery batches with per-line remaining quantities.

Use a single transaction for posting and status advances. Lock or version affected item balances in stable order, recheck availability and record state under concurrency, and enforce unique movement identity per document line and business action. Scoped idempotency keys return the original committed outcome for an identical request. A key reused with different input returns a conflict. On a stale screen, preserve draft inputs where possible and return refreshed balances and actionable status.

Phase 2 stores the command payload, acting account, branch and committed result in `ops.procurement_requests`. Check current access before returning a replay. New receipts and transfer transitions check the document version under a row lock and recheck the affected stock positions in product ID order. Delivery and transfer event lines reference the resulting immutable movement IDs. Source and destination stock grants are checked separately for dispatch and receipt. Drafting a route requires stock access to both endpoints. Either endpoint can read its transfer history.

Suppliers and reorder defaults are branch-scoped. The reorder queue still uses available stock and the effective reorder point. It shows open PO quantities and subtracts them from the configured reorder quantity. When creating an order from a suggestion, the server rechecks the supplier, quantity and cost against the current defaults and outstanding orders.

The collected frame is issued once from a reservation. Recording a deposit does not issue the frame. Moving a lab job back from Ready to At lab leaves the reservation intact. A pickup correction records a linked compensating transaction, verifies whether the item physically returned, and handles payment reversal separately. Direct edits or deletes of posted movements are unavailable.

Phase 4 records the branch, patient, exact immutable prescription, price and discount basis on connected orders. A cashier’s shift is locked before accepting payment. Installments, pickup, cancellation, corrections and refunds serialize on the sale, then lock the job and any affected stock positions in SKU ID order. Checkout locks the patient before validating handoff freshness and locking stock. Commands reuse the existing staff-scoped replay record, with the branch and operation in the command payload. An exact retry returns the committed response after a fresh branch permission check.

The mixed-basket transaction issues ready stock and creates the job’s component reservations together. Without company approval, a deposit must cover ready-stock lines plus a positive amount toward the job. The 50% preset adds half the job lines after discounts to the ready-stock total. Pickup requires a Ready job and settled patient obligations or a recorded company/HMO guarantee. Releasing reservations and issuing the associated stock occur together at collection.

Job cancellation credits the cancelled job lines and releases their reservations. A later sale correction credits the rest of the order and confirms any physically returned, restockable lines. Refunds debit the original tender through linked events. Partial refunds cannot exceed either the remaining credit or refundable amount on the original payment. Legacy cash sales retain their original row, movements and payment. Phase 4 reads legacy cash alongside connected tender events and records legacy refunds against their existing payment reference. Closed shifts retain the counted and expected drawer totals and breakdown. A variance review adds an attributed note.

## Example service boundaries

These routes illustrate the design and can be renamed in implementation. Each command validates membership, resource scope, business state and input independently of navigation. Document create and post operations return a record ID, resulting version and affected state.

| Example command | Input | Result or recoverable conflict |
| --- | --- | --- |
| `POST /transfers` | From/to IDs and SKU quantities | Draft ID, route and preview |
| `POST /transfers/{id}/dispatch` | Expected version and idempotency key | In transit or stale stock/status |
| `POST /transfers/{id}/receive` | Expected version, reviewed line quantities and key | Received or discrepancy review |
| `POST /sales` | Branch, shift, items, optional Rx token, terms and payment reference | Sale, posting and optional job IDs, or changed stock/price |
| `POST /encounters/{id}/issue-prescription` | Exam version, approved values and clinician authorization | Immutable Rx version and handoff reference |
| `POST /jobs/{id}/collect` | Expected version, authorized settlement/reference and key | Collected plus issue record, or outstanding balance/status conflict |

Distinguish input errors, denied access, missing records and concurrency conflicts. Avoid exposing private details in responses to unauthorized actors. Keep identifiers opaque and avoid sensitive data in URLs.

## Clinical and financial boundaries

- An exam draft and an issued prescription have separate lifecycle rules. Correct a finalized record through an attributed amendment or superseding version. A sale and lab job keep the exact authorized dispensing snapshot they used.
- Store right and left eye fields separately. Parse signed sphere/cylinder/add as decimals, axis as a whole number from 1 to 180 where applicable, and retain acuity scale and units. Have the lead optometrist confirm required values, domain ranges, when to omit axis, and PD/fitting conventions. Copying a prior prescription is an explicit draft action.
- Check the actor's clinical grant and patient access on every read, list, issue and export. A transfer of stock does not grant clinical access. Only appropriate staff can see full notes, and lab output contains the minimum production values.
- Clinical reads need an optometrist membership or the owner flag (`viewRole`). Clinical writes always need the membership (`branchRole`). Documents, exports, recalls and family links stay with the optometrist, and the owner never receives the discount ID number. A clinician at the home branch can grant or revoke lookup and chart scope for one patient and receiving branch. The receiving clinician must still hold the optometrist role. Counter staff share the canonical patient reference and a limited scope that includes current prescription values. Grant changes, chart reads, prints, exports and handoffs record actor, branch and patient identifiers.
- A PostgreSQL encounter identifies the visit, branch and clinician. Its version rows preserve drafts and completed amendments. Issued prescriptions bind to one encounter version and snapshot the issuance fields and license. A branch-scoped handoff resolves to the canonical patient and exact issued prescription. Checkout uses that contract to confirm the authorized version before posting.
- Clinical documents have authenticated download and a 2 MiB file limit. PostgreSQL stores the bytes with the linked record so private RDS backups cover both. Production review includes file processing, storage sizing and retention. Synthetic recall delivery runs only with demo identity. Public booking stores contact details in the appointment and locks the selected slot while checking capacity, inserting the booking and recording its replay key.
- Keep generic delivery payloads and least-privilege integration credentials. Store recall request and delivery outcomes, use a deduplication key, and preserve the patient’s preference without storing unnecessary message content.
- Treat gateway capture and outbound delivery as external effects. Save a pending/settled/failed state and reconcile by provider reference. Use an outbox or equivalent recovery mechanism so retries after outages do not create duplicate effects. Do not store full card data or payment credentials.
- Preserve internal sale and payment history and link any later correction or refund to the original. A neutral external reference can link a clinic-issued document when needed. Official invoicing and BIR reporting are external clinic workflows.
- A patient ID is canonical across clinical visits and sales. Keep a durable redirect from each merged ID, require authorized merges, and resolve related visits, orders and documents with their original attribution. Check a guardian's authority for each linked child. Store contemporaneous consent and discount eligibility evidence in its own scoped record.
- Version the complete checkup and finalized amendments. Use immutable prescription snapshots for lab and sale references and store the issuing name and license information on the printout. Compute comparison deltas and thresholds across comparable units and leave unrecorded values missing. Restrict scans and clinical attachments to authorized requests.

## Additional V1 operations and access

- Keep staff data separate from clinical and sales grants. Require owner authorization at each staff route and file fetch. Mask government numbers at projection time and log each explicit reveal separately from the value. Use the license expiry date to schedule deduplicated 60-day and 30-day alerts.
- Record changes to items, prices, reorder points, suppliers, branches, settings, staff, access and patients in `ops.audit_log` with the changed fields' old and new values. Database triggers write it, so a new route cannot skip it. A single write to an audited table uses `writeQuery`, and larger ones use `inTransaction`; both pass the signed-in person to the trigger. Government and discount numbers are recorded as hidden. The log rejects edits and deletes. Only the owner can read it, and patient entries list field names without values.
- Creates of patients, consents, checkups, documents, appointment slots, branches, items, diagnoses, commission rules and staff records run through `createOnce`. The browser sends an `Idempotency-Key` and reuses it when a reply is lost, so a repeated form returns the first result. `ops.request_keys` keeps a hash of the form and the new record's ID, never the form contents. Reusing a key for a different form is rejected.
- Seal government numbers and uploaded staff and clinical files with AES-256-GCM in `sealing.ts` before they reach PostgreSQL. Each value is bound to its own record, so a copied or edited value does not open. Only the last four characters of a number are kept for display. `DATA_ENCRYPTION_KEYS` lists the keys by version; the highest one seals new values. `npm run db:encrypt` converts older records and moves records to a new key, and reads each value back before it replaces the stored one. Local and test databases use a fixed key that is not secret, because they hold invented records only.
- Open a private file by asking for a link with `POST …/documents/{id}/link`. That request checks access and, for a clinical file, records the opening. The signed link in `/api/files/{token}` works for two minutes and stops working when the person's account is switched off.
- Attribute each purchase commitment, vendor bill, receipt and supplier payment. A bill uses the external supplier reference, receiving branch, due date and PO. Calculate paid and outstanding from recorded payments, serialize payments per bill and reject amounts above the outstanding balance. Owners and counter staff at the assigned branch can record bills and payments. On customer sales post each payment or adjustment against the original balance. Capture payer and guarantee letter number for company billing.
- Phase 4 records a configured referral discount against a canonical referrer and preserves the rule and line discount amounts. It rechecks guardian authorization for a minor and limits redemption to one uncorrected sale per patient and branch. Store the programmed period and target per branch/cashier and derive commissions in Phase 5 from attributed sales with a versioned approved rule. Every visible staff metric remains scoped by role.
- Store lab/supplier, expected date, time at lab, remakes and warranty events against the job. Send daily owner summaries and instant owner alerts for cash difference, late job and low-stock events with recoverable delivery status and duplicate suppression.
- Public booking submits requests to a slot-capacity check and creates the calendar record atomically. Show public scheduling information and keep calendar patient data behind staff access.
- The [offline sync plan](OFFLINE-SYNC.md) stores confirmed sale intents in a durable local queue scoped by cashier, registered device, branch and original shift. Replay validates the current staff and device grants and keeps stock and cash posting in a PostgreSQL transaction. The same operation key can read back a committed result after shift close. The first post still requires an open original shift. Shell updates replace the cached app only after its assets are fetched, independently of the IndexedDB queue.
- The same queue transports [offline count observations](OFFLINE-SYNC.md#physical-stock-counts) under an authorized stock role. Replay creates an attributed review record. A separate idempotent confirmation rechecks the position version and reservations under lock before posting a linked adjustment. The device reads review outcomes by count ID within the original branch scope.

## Reporting, recovery and pilot choices

The [dashboard contract](DASHBOARD.md#questions-scope-and-definitions) includes stock and reorder positions, transfer and customer issue aggregates, and current Manila-month sales targets. Compute these from existing branch-scoped report facts and committed movement IDs in the same repeatable-read transaction. Dashboard and monthly performance reuse the same target calculation. The performance route reads commission and target editor data when opened. The web view keeps any retained result in memory, tied to the current identity and exact report scope. Reporting grants preserve existing clinical authorization checks at detail routes.

Phase 5 uses a shared posted-sale event view for counter totals, reporting and attributed sales. Financial posting times use Manila boundaries. Current stock, job and balance rows have a separate as-of time. Typed report reads require owner access. Report reads of stock, purchasing and transfers use limited operational projections. They do not grant stock writes or clinical reads. XLSX and PDF use an actor-bound PostgreSQL snapshot valid for 15 minutes. The file route rechecks branch access and audits financial exports without putting report content in telemetry.

Staff attachments require authenticated owner access by employee and file ID. Ordinary staff responses mask identifiers and the reveal route writes a value-free audit before returning an identifier. Owner alerts are written once per event, and email is a separate queue with its own attempts. Owner alerts use a durable queue and stable event keys. A PostgreSQL transaction serializes incident observation and synthetic delivery. The clinic approves the provider, recipients, timing and threshold policy before live delivery. See the [Phase 5 walkthrough](PHASE-5.md).

Use business-day bounds in Asia/Manila and explicit branch scopes. Compare the previous equal period for change. Publish definitions for date basis, net sales, tax, refunds and averages. Show collections and outstanding balances separately so deposits are distinguishable from completed sales. Chart, table and export share filters and snapshot time. Audit private or financial exports and use access-controlled links with short expiry.

Instrument posting errors and retries, payment reconciliation, reminder delivery, inventory projection drift and backup age. Log correlation and record IDs rather than clinical values. Use encrypted transport and storage, scoped access, environment-specific secret management and tested backups. A restore rehearsal checks patient access, posted sale totals, branch balances and in-transit transfers.

Spreadsheet imports (`src/api/ops/imports.ts`) add products, opening stock and patients. The browser reads the file and sends rows, the server checks them, and the same check runs again inside the saving transaction. `ops.import_rows` links each new record to its batch. Undo removes only unused products and patients through `ops.undo_import_row`, so the app's own database login still cannot delete either, and takes back opening stock with a linked movement. See [moving in](PILOT.md).

For a live transition, stage the clinic's agreed catalog, branch opening balances and pending work in a restricted import environment. Map source IDs, SKUs, units and branch names before importing. Preserve opening balance references and reconcile on-hand, reservations, open purchase and transfer quantities, and outstanding customer balances. Import any clinical history only under a clinic-approved migration and retention plan. Test cutover and rollback with synthetic records first.

Confirm deployment and identity provider, counter hardware, online and outage payment procedures, lab exchange, reminder and alert channels, scheduling capacity and pilot volume before making integration commitments. Validate the required offline sales flow on actual counter devices before launch.

## Staff activation boundary

Supabase verifies email and credentials. Fastify associates a verified subject with a pending request or an owner invitation. Only the owner may select active branches and roles. Create staff and memberships in one transaction and record the decision actor. Never derive permissions from user metadata. Resetting a password changes no grants. Demo and Cognito retain their existing sign-in paths. See [setup](SUPABASE.md).

## Shift activity and job queues

The counter shifts response includes an optional activity object only for the caller’s own open drawer. Count counter and retail sales by branch and shift. Sum positive card and e-wallet entries in centavos and count negative posted payment entries as refunds. Return no expected cash in this summary. The existing close transaction remains authoritative.

The all-branches board reads each authorized branch queue separately. If any request fails, show the error instead of presenting an incomplete total. Attach the branch identifier to each ticket and recheck access on the detail and action endpoints. A URL can preselect an available transition. Only submitting the review posts the command.

### Sales tax

`ops.tax_rates` holds each branch's rates with a start date. The newest rate that has started applies, and no rate or 0% means tax is off. The owner sets it from Checkout setup and cannot backdate it. `src/api/ops/tax.ts` rounds each line half up to the centavo, for prices that already include tax and for tax added on top. Sales store the tax, rate and method they used, so later changes do not affect them. Cancelling a job credits the tax on its lines. Offline sales carry the rate they were taken with, and a changed rate sends them to review like a changed price does.

The rate, the treatment of senior and PWD sales, and official receipts need an accountant's confirmation. Official invoicing stays outside the app.
