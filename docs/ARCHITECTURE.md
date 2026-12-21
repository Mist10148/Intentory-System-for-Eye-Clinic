# Technical design

## Deployment and ownership

Use a browser client, a server-authoritative application API and a transactional relational database. A modular monolith with PostgreSQL is the proposed starting point. Select a supported framework, hosting provider and messaging or payment adapters in Phase 0. Use separate development, pilot and production environments. The prototypes keep data in memory or local storage and serve as behavioral references.

| Module | Owns | Shares |
| --- | --- | --- |
| Identity | Users, role grants, scoped branch memberships and sessions | Actor and branch context with each service |
| Catalog and inventory | Branches, products/variants, supplier references, ledger and reservations | Stock projection and availability |
| Purchasing and transfers | Purchase lines, delivery batches, transfer lines and transition events | Movement instructions to inventory |
| Sales and shifts | Sale lines, invoices, payment events, refunds, shift and variance | Payment status and stock/job instructions |
| Clinical | Patients, encounters, immutable issued prescription versions, recall and consent/preference records | A scoped dispensing snapshot and eligibility summary |
| Optical jobs | Job records, lab event history, reservations and handoff | Scoped progress, promise dates and pickup requirements |
| Reporting | Read models over posted transactions | Filtered aggregates and export jobs |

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
| Ready-stock sale | Cashier branch, eligible shift, available quantity, valid totals and payment | Sale, payment record, sale movement, invoice record when applicable |
| Made-to-order sale | Same branch and financial checks, eligible Rx where needed | Sale, deposit or payment, linked job, component reservations. Other ready-stock lines post immediately. |
| Job pickup | Ready, reserve present, remaining balance accounted for | Settlement reference, issue, reservation release and Collected event |
| Active job cancel | Authorized actor, reason and confirmation | Cancellation event and reservation release. Reconcile deposits separately through a linked financial adjustment. |

Transfer v1 has full confirm receipt. If staff report a discrepancy, record the counts and reason while the transfer remains in transit pending manager resolution. The manager reconciles supported receipt/adjustment postings with an auditable reference. Define whether partial transfer receipt is needed during the pilot. Partial supplier receipt is required.

Use a single transaction for posting and status advances. Lock or version affected item balances in stable order, recheck availability and record state under concurrency, and enforce unique movement identity per document line and business action. Scoped idempotency keys return the original committed outcome for an identical request. A key reused with different input returns a conflict. On a stale screen, preserve draft inputs where possible and return refreshed balances and actionable status.

The collected frame is issued once from a reservation. Recording a deposit does not issue the frame. Moving a lab job back from Ready to At lab leaves the reservation intact. A pickup correction records a linked compensating transaction, verifies whether the item physically returned, and handles payment reversal separately. Direct edits or deletes of posted movements are unavailable.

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
- Keep generic delivery payloads and least-privilege integration credentials. Store recall request and delivery outcomes, use a deduplication key, and preserve the patient’s preference without storing unnecessary message content.
- Treat gateway capture and outbound delivery as external effects. Save a pending/settled/failed state and reconcile by provider reference. Use an outbox or equivalent recovery mechanism so retries after outages do not create duplicate effects. Do not store full card data or payment credentials.
- Receipts and invoices are distinct document concepts. Use [Iloilo launch requirements](ILOILO.md) for local validation. Retain immutable issued documents and link any later correction, refund or payment proof to the original.

## Reporting, recovery and pilot choices

Use business-day bounds in Asia/Manila and explicit branch scopes. Compare the previous equal period for change. Publish definitions for date basis, net sales, tax, refunds and averages. Show collections and outstanding balances separately so deposits are distinguishable from completed sales. Chart, table and export share filters and snapshot time. Audit private or financial exports and use access-controlled links with short expiry.

Instrument posting errors and retries, payment reconciliation, reminder delivery, inventory projection drift and backup age. Log correlation and record IDs rather than clinical values. Use encrypted transport and storage, scoped access, environment-specific secret management and tested backups. A restore rehearsal checks patient access, posted sale totals, branch balances and in-transit transfers.

For a live transition, stage the clinic's agreed catalog, branch opening balances and pending work in a restricted import environment. Map source IDs, SKUs, units and branch names before importing. Preserve opening balance references and reconcile on-hand, reservations, open purchase and transfer quantities, and outstanding customer balances. Import any clinical history only under a clinic-approved migration and retention plan. Test cutover and rollback with synthetic records first.

Confirm deployment and identity provider, hardware, invoice mechanism, lab exchange, reminder channel and pilot volume before making integration commitments. On network uncertainty, hold the form safely and query command status before retrying. Offline read or submission behavior needs separate validation with the clinic.
