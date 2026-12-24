# Phase 2 purchasing and transfers

Phase 2 implements [P2.1–P2.4](PHASES.md#phase-2--purchasing-and-transfers), including the reorder and supplier payable requirements from [Additional Features](ADDITIONAL-FEATURES.md#page-3--staff-continuation-and-v1-additions). Use [local setup](PHASE-0.md#p04--verify-locally), run migrations and seed, and sign in with a [synthetic Phase 1 account](PHASE-1.md#run-the-local-walkthrough).

## Purchasing

1. Open **Purchasing → Suppliers** and add a supplier to Pavia. Edit its contact details.
2. Create a multi-line purchase order for Pavia. Order 10 frames with a unit cost and add a second product. Open the purchase order and receive 4 frames. Verify 6 frames remain, Pavia gains 4, and Iloilo City stays at its prior count. Receive 6 more frames and the second product on the next delivery. Verify both delivery records link to their ledger movements and the order shows **Received**.
3. Record a supplier bill for ₱1,000. Record a ₱400 payment and verify the payable shows ₱600 outstanding. Use the supplier's document and payment references. Owners and counter staff can post bills and payments within their authorized branch scope. Bills and payments stay independent of the stock receipt.
4. From **Reorder queue**, set a supplier, reorder quantity, unit cost and lead time for a low-stock product. Select **Create purchase order**. Verify the branch, supplier and quantities. Existing open order quantities reduce the suggested order quantity. Confirm the clinic’s supplier transmission process before enabling any external sending.

## Transfers

1. From a low stock item in **Inventory** or from **Transfers**, draft a route between authorized branches. A replenishment shortcut suggests the permitted source with the most available units for the selected product. Review the quantities and save the draft. The ledger has no new movements yet.
2. Dispatch 3 available frames from the source. Verify source on-hand drops by 3 and the destination does not change. At the destination, confirm 3 units received and verify destination on-hand increases by 3.
3. For a second transfer, report a mismatch. Verify it stays **In transit** with observed counts, a reason and no destination posting. Sign in as the owner and reconcile with the confirmed counts and a reason. The transfer closes and credits the confirmed quantity only. No stock post is created for a zero count.
4. Check the history and linked movements at each endpoint. Counter staff at one endpoint can view the transfer and act on that endpoint's step. Draft creation requires access to both endpoints. Dispatch cannot consume reservations.

## Verification

Run `npm run build` and `npm run check:phase2` using a freshly seeded synthetic database before making changes in the manual walkthrough. The check uses the Phase 0 backup and restore process and exercises Phase 1 and Phase 2 on the disposable restore. It verifies partial receipts, over-receipt rejection, duplicate and competing commands, available stock and ledger reconciliation, payable balances, and branch and role enforcement.

Official invoicing, BIR reporting and BIR integrations stay with the clinic's external process. See [AWS runtime grants and deployment](../infra/aws/README.md#sequence) for the migration and application configuration.
