# Phase 4 counter, dispensing and shifts

Use the [Phase 0 local setup](PHASE-0.md#p04--verify-locally) with synthetic PostgreSQL. Run the migration and seed twice and build the app. For the browser walkthrough, start the demo API and serve the production bundle with `npm exec -- vite preview` so the service worker is active. The default preview address is http://localhost:4173.

## Counter and dispensing walkthrough

1. As **Demo Optometrist** in Iloilo City, open a synthetic patient, save and finalize a checkup, then issue a prescription and select **Send to the counter**. As **Demo Counter Staff** at the same branch, open **New sale** and choose **Start sale** beside the patient under **Sent by the optometrist**. Confirm the same patient and Rx version. Test a mismatched or superseded handoff, an unauthorized branch, and counter staff trying to open exam findings.
2. Open a shift. Add a frame using a scanner that sends Enter or type a SKU and press Enter. Try a label that does not exist, remove and undo an item, and try to exceed the branch’s available quantity. Add a lens. For a customer with a current prescription, both lines show **Make to order**; clear it on the frame. Check the lab and promised date, then select **50% deposit**. Pay the ready-stock line and half the job lines. Confirm that the frame shows one issue and that the lens has a reservation with zero issue.
3. Open Sales and balances to verify the internal print summary, posted tender, remaining balance and linked job. Use different request keys for successive installments and the original key for a retry of the same payment. Use a confirmed external reference for card or e-wallet. Review an authorized patient’s Orders and payments tab.
4. As **Demo Counter Staff**, find the job by reference or patient. Check its permitted production measurements, mark it at lab, and mark it ready. Review the overdue and ready queues and the status board. Try pickup before settlement. Then pay the remaining balance and confirm pickup. Repeating the submission returns the original result. Check that the lens issue and reservation release each occurred once.
5. Try **Job without a sale** from the same list. Cancel a reserved job and check that stock availability returns. Record a remake or warranty claim on the affected job and inspect its history. For a collected sale, have **Demo Owner** post a correction with a reason and identify any full lines physically returned and fit to restock. As counter staff with an open shift, record the resulting refund against the original payment. The original sale, stock issue and payment stay linked in history.
6. As owner, set a synthetic discount rate, eligible item categories and referral amount under **Settings > Discounts, tax and accounts**. Verify the senior/PWD eligibility result and a guardian-authorized child referral. Then add an HMO or company payer. Open a patient sale, choose the account and enter a guarantee letter number. Check the payer and balance against the original order and record a later settlement. The referral program applies once per eligible patient per branch, checked against the canonical identity and any posted correction.

## Shift and offline walkthrough

1. Run the existing [walk-in cash walkthrough](OFFLINE-SYNC.md#local-walkthrough). Keep the offline checkout on walk-in cash. Make-to-order and other online sales stay on the connected checkout path. Use the sync queue’s posted sale link to reconcile a successful replay. For a stock, grant or shift conflict, check that the original pending record stays visible.
2. As **Demo Counter Staff**, open **Close shift**. Try closing with local pending sales and confirm the prompt to resolve them. Submit the blind count once. The close shows opening cash, recorded amounts by tender, refunds, sale count and variance. Before submission, the expected amount and payment drilldown are hidden in this workspace. A replay that arrives after the server closes a shift enters review.
3. As **Demo Owner**, review a variance and compare the drawer snapshot to its posted transactions. Record the review reason. Confirm another branch cannot open the closed shift or its payments. Use an open shift for any later refund so the original snapshot remains stable.

## How to reconcile the numbers

| View | Source and date basis |
| --- | --- |
| Sales | Original posted order totals after line discounts, plus signed corrections on their own Manila posting dates. Sale count is one per original order. Sales history lists original orders by their original posting date. |
| Collections | Settled payment events including deposits and installments, less linked refunds, by payment/refund Manila posting date. Use the contributing tender records. Legacy cash payments contribute once. |
| Balances | Current posted order obligation less net payments and applied sale corrections. Positive balances are due. Negative balances are credits to reconcile in sale detail. Aging uses calendar days since the sale’s Manila business date. Overdue means strictly greater than 30 days. |
| Jobs | Ready and overdue counts use current recorded state. A job becomes overdue after the Manila promise date passes while it remains open. Days at lab use the current lab handoff. |
| Shifts | Closed snapshot. Expected cash is opening cash plus posted cash payments less cash refunds attributed to that shift. Variance is counted minus expected. Card, e-wallet and company/HMO totals appear separately. |

Active branch scopes each view. The cashier’s sales summary shows their posted orders and collections. Counter staff can open a branch sale by reference to receive an installment. The owner sees every branch's operations. The owner’s business access does not grant prescription access. Use PHP centavos and Asia/Manila business dates in tests. Agree the clinic’s aging origin, discount policy, referral terms and tender evidence before activating live posting.

The API emits route templates, request duration, HTTP status and bounded command outcomes. Local queue age uses the oldest unresolved durable intent available to the signed-in user on that device. Technical measurements omit patient identifiers, prescription values, payment credentials and request bodies. Phase 5 covers comparative business dashboards and exports, while a fleet technical view needs its own aggregation and retention decision.

## Verification

Run `npm run check:phase4` on the synthetic source database. It runs restore, Phase 1–3, offline and Phase 4 API scenarios. Test checkout and review at phone widths of 320, 360 and 390 px, tablet widths of 768 and 1024 px, and desktop at 1280 px. Check keyboard and touch affordances, focus after scan errors, reflow, draft state on rotation, blind close and reconnection with production assets.

The local browser walkthrough uses synthetic payments and keyboard-entered scanner codes. The clinic verifies physical scanners, printers, shared devices, iOS Safari and Android Chrome, mall connectivity, actual payment evidence, authorized discount items, HMO guarantees, lab sharing, hardware cash routines and external invoicing. Official invoicing and BIR reporting use the clinic’s existing process.
