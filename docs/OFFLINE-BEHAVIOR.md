# What works offline

Requirement **V1-01**. This is the approved, conservative version: a counter can keep taking simple cash sales during an outage. Everything else waits for the connection. The build details are in [offline sync](OFFLINE-SYNC.md).

## Before an outage

A device works offline only after someone presses **Prepare device** in New sale while online with an open shift. Permission lasts 12 hours, for that person, branch and device. Pressing it again brings in newer stock and prices.

## During an outage

| Works | Has to wait |
| --- | --- |
| Cash sale of in-stock items to a walk-in customer | Sales with a customer, prescription or made-to-order item |
| Seeing what is waiting on this device | Discounts, deposits, company or HMO accounts |
| Reopening the browser and carrying on in the same tab session | Card and e-wallet payments |
| | Refunds, transfers, stock adjustments, purchases, job changes and closing a shift |
| | Patient records and exams. An exam already open keeps what is typed on screen until the connection is back. |

If the connection drops with a customer, discount or card payment in the cart, the app keeps the cart and does not take the sale. The header always shows **Offline**, how many records are waiting, and how many need review.

## Limits

- An offline sale is limited to the stock the device last saw, less what it has already sold offline.
- Prices and tax are the ones the device last saw.
- A new sign-in needs the connection.

## When the connection returns

Each sale is sent with its own key. If a reply is lost or the browser closes halfway, sending it again returns the same sale and never posts a second one. The app checks every few seconds while it is open.

| Situation | What happens |
| --- | --- |
| Two counters in one branch sold the last item | The first to arrive posts. The other is held under **Settings > Sync queue** with its original items and cash. Stock never goes below zero. |
| Two branches sold the same item | Each posts against its own branch, because each has its own stock. |
| The price or tax changed during the outage | The sale is held for review and is not posted at a different amount. |
| The shift was closed or the 12 hours ran out | The sale is held for review. |

### Settling a held sale

1. Open **Settings > Sync queue** and read the reason. If it has cleared, for example a delivery arrived, choose **Retry original**.
2. Otherwise correct the cause. Count the item, or enter the sale again at the counter while online if the goods were really sold.
3. Choose **Record resolution** with a reason and the new sale's reference. The original stays in the record.

Held cash counts toward the drawer only after the sale posts, so settle held sales before closing the shift.

## Lost or stolen device

1. The owner opens **Settings > Sync queue > Devices ready for offline use** and stops that device.
2. The device cannot post anything after that. If it turns up, its unsent sales go to review.
3. Sales that were never sent exist only on the lost device. Compare the counted cash and stock with the posted sales, then enter the difference.

## What is kept on the device

Item names, prices, stock levels, the staff member's name and branch, and saved cash sales. No patient, prescription, exam or staff file is saved for offline use. Waiting sales stay after sign-out so they are not lost, and only the same person can open them. Finished records are removed after 30 days. The browser's storage is not encrypted by the app, so clinic devices need a screen lock and disk encryption.

## To confirm with the clinic

- Whether an offline cash sale is allowed at all while the external receipt system is also down. This needs the accountant.
- The 12-hour limit and who may stop a device.
- The full flow on the clinic's own phones and tablets, in airplane mode, with its scanner and printer.
