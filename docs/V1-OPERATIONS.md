# Additional V1 operations

All nine V1 additions are built and tested with synthetic data. The [Phase 5 walkthrough](PHASE-5.md) covers V1-05 targets and commissions and V1-06 owner alerts. [What works offline](OFFLINE-BEHAVIOR.md) covers V1-01.

Still to do before live use:

- **Commissions (V1-05):** the clinic approves the rules, then sets `PHASE5_COMMISSION_ENABLED`.
- **Owner alerts (V1-06):** alerts show in the app. Email starts once `SMTP_URL` and `MAIL_FROM` are set and an owner turns it on. Delivery through a real provider has not been tried.
- **Booking (V1-09):** the host adds a rate limit to the public page.

Source: Additional Features.pdf, pages 3–4. The nine additions required in V1 are V1-01–09. V1-10 records the PDF's conditional future project. See [implementation phases](PHASES.md) and [PDF coverage](ADDITIONAL-FEATURES.md).

| ID | Requirement | Acceptance evidence |
| --- | --- | --- |
| V1-01 | **Offline sales.** A mall branch cashier can save sales on the device when internet drops. Pending sales are sent when connectivity returns. Offline checkout has its own implementation phase. | Save a sale without a network connection, reload the sales screen, reconnect, and see the sale sync once. Repeat during an interrupted upload and verify the same transaction does not duplicate stock or payments. |
| V1-02 | **Purchase orders and supplier payables.** Use existing reorder levels for suggestions. Turn a suggestion into a PO to the selected supplier in one action with the correct branch, quantities and supplier. Track amounts owed to suppliers, due dates, payments and remaining amounts against supplier documents. | Start from a low-stock recommendation, create the supplier PO in one action after required defaults have been set, record receipt and a partial supplier payment, and reconcile the remaining payable. Confirm the supplier transmission method with the clinic. |
| V1-03 | **Lab and supplier tracking on job orders.** Record the lab and relevant supplier, expected date, remake count and warranty claims. Extend the existing days-at-lab indicator. | Open a job from the board, identify the lab and supplier, see its due date and days at lab, then record a remake and a linked warranty claim. The job remains traceable through pickup. |
| V1-04 | **Installments and customer balances.** Keep the 50% deposit option. Accept additional partial payments, show each transaction and outstanding balance, and list unpaid balances older than 30 days. | Post a deposit and multiple later payments, open the balance in the patient profile and reconcile it to the sale. Verify the list includes an older unpaid balance, excludes fully paid items and respects the strict older-than-30-days cutoff. Confirm the business date used as the age origin. |
| V1-05 | **Branch targets and staff commissions.** Set monthly sales targets per branch and cashier and show target, actual and progress on the dashboard. Attribute and report staff commissions using clinic-approved rules. | Set targets for two branches and two cashiers, verify their monthly dashboard progress, and reconcile commission outputs against attributed sales. Confirm eligible transactions, refund handling and commission formula with the owner. Salary and payroll remain separate. |
| V1-06 | **Owner alerts.** Send a daily summary message and instant alerts for cash differences at shift close, late job orders and low stock. | Show or deliver one daily message and an alert for each trigger with a scoped link. Repeat the same event and verify deduplication. Confirm summary schedule and delivery channel with the owner. |
| V1-07 | **Loyalty and referrals.** Support a points program or referral discount, with family links available for the permitted account relationship. | Use the configured points or referral discount on an eligible transaction and show its impact in the customer history. Verify the scheme and whether linked family members share balances with the clinic. |
| V1-08 | **Corporate and HMO accounts.** Support company eyewear programs billed to the company and record the guarantee letter number. | Select the account on a sale, capture a guarantee letter number and show the company as payer. Preserve the patient link and verify the outstanding balance is assigned correctly. |
| V1-09 | **Online appointment booking.** Publish a booking page patients can reach from a social-media link. Successful bookings feed the clinic's appointments calendar. | Open the public link, select a slot, book and see it in the internal calendar. Simultaneous requests cannot book the same capacity. Display only public scheduling data. |
| V1-10 | **Payroll and attendance device import.** Separate project only if the owner confirms. Salary and payroll are outside V1. | Record owner confirmation before planning implementation. Owner-only attendance and leave in V1 do not depend on device integration. |

## Offline posting design

See the [offline checkout and multi-branch sync plan](OFFLINE-SYNC.md) for the build sequence, storage, reconnect behavior and concurrent acceptance cases.

Use browser storage scoped to a registered counter and authenticated branch. Persist a minimal sale intent with a stable key and the exact line, price and tender snapshot the operator confirmed. Minimize local patient context, keep clinical and staff records out of the queue, and confirm device access and local retention with the clinic. Display **Online**, **Offline**, **Pending sync**, **Synced**, and **Needs review** as applicable. Keep pending state across reloads and avoid exposing local information in a shared session.

Allocate a device-generated reference for the queued sale. On reconnect, replay requests per counter against the server using the same idempotency key. Apply normal permissions and stock/tender checks before posting. For conflicting stock, changed eligibility, an uncertain payment, or an expired grant, keep the sale visible for authorized reconciliation with its original intent intact. Record the resolution and link the resulting sale or adjustment. Never present a queued or conflicted sale as a confirmed server post.

Confirm which tenders work on the actual Iloilo counters during an outage. Cash may be recorded under an approved procedure. Card and e-wallet settlement require the configured provider's accepted evidence. Use a distinct pending sale reference and reconcile close-of-shift totals with queued sales. The clinic handles official documents and BIR processes externally.
