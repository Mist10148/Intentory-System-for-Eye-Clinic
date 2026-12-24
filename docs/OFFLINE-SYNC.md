# Offline checkout, stock counts and multi-branch sync plan

Staff and owners should read [what works offline](OFFLINE-BEHAVIOR.md) first. This page covers how it is built.

## Scope and dependency

An enrolled counter can save a supported sale during an outage and sync when the open or reopened app can reach the API again. Phase 4 supplies sales, stock and tender posting, and shift close. AWS remains the hosted deployment target. PostgreSQL behind the API remains the authoritative ledger.

The first offline release covers enrolled ready-stock walk-in cash checkout under [V1-01](V1-OPERATIONS.md#offline-posting-design) and physical stock counts under [INV-03](PRD.md#requirements). The local pilot includes a cached production shell, IndexedDB capture, and automatic reconnect replay.

## Device storage and reconnect

1. **Prepare while connected.** Enroll the device for the assigned branch and bind the offline session to the signed-in staff member, role, branch and device. Tie checkout to its shift. The service worker retains the last complete shell while it loads a new version. The device stores the approved branch catalog and stock fields needed for checkout and counts. Signing out clears the account on other tabs in the same browser and retains its original intents for recovery.
2. **Capture locally.** Use IndexedDB transactions for the outbound queue, with a versioned record format and an opaque operation ID per confirmed sale. Store original branch, device, cashier and shift IDs, a client timestamp, selected item quantities and confirmed price and tender summary. Minimize patient data and exclude charts, attachments, staff files, login secrets and payment credentials. Show **Pending sync** only after the local transaction succeeds. If storage fails, keep the draft visible and explain that it has yet to be saved. [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)
3. **Replay automatically.** An open or reopened app checks the staff session and resumes with valid authorization. Triggers include startup, reconnect and return to foreground. Use bounded timeouts, backoff and jitter with a manual retry. Tabs coordinate replay where Web Locks are available. PostgreSQL guarantees the same result for an identical replay where tabs retry concurrently. A closed app resumes when reopened with valid authorization.
4. **Commit and confirm.** Send the original operation ID and scope on every retry. The server checks staff and device grants, shift policy, stock, reservations, prices and approved tender evidence. Store the resulting sale, stock and payment events and the replay outcome atomically in PostgreSQL. An identical replay recovers the committed result. Reused keys with changed data return a conflict. A missing response stays pending while the client checks the result and retries safely.
5. **Reconcile.** In the sync queue, show the original branch and shift, saved reference, last attempt, and any review reason. Show pending cash separately for the shift being closed, and keep the expected drawer amount hidden until the blind count posts. A same-key retry can recover a sale posted before close. A first submission after close remains under its original shift for attributed review. The closed shift clears this device's saved shift snapshot. Check all other devices used for the shift before closing because each device knows only its own pending records.

## Physical stock counts

1. **Capture the observation.** An authorized stock user on an enrolled device selects a branch SKU and records the physical quantity, including zero, and a reason. Store the original staff, branch and device IDs, a client observation time, and the last server-provided on-hand balance and position version. Show the snapshot's age while offline. Saving the draft leaves available and reserved stock unchanged.
2. **Upload on reconnect.** With fresh staff and device authorization, replay the original count key and stage one server review record. Keep the count, its baseline and timestamps intact. Retries return the existing review record. Mark the count **Needs review** and show that its observation reached the server. Filing a review record leaves the stock ledger unchanged.
3. **Review and post.** Open the exact count from the sync queue. Show counted quantity, cached and current on-hand counts, reservations and intervening activity. Using a server-issued position version lets the reviewer see activity even when the net balance is unchanged. If sales, transfers, adjustments or reservations changed the position, require a fresh count and preserve a link to the original observation. An authorized reviewer explicitly confirms the adjustment through the existing inventory posting rules. Recheck the position under lock, respect reservations, and use a separate idempotent posting key linked to the review record. A matching count can close the review without a movement. The device shows **Count reviewed** once it reads the confirmed outcome.

For example, a tablet last saw 10 frames and recorded a physical count of 9 while disconnected. Another device posts two sales before the count syncs. The reviewer sees the original count of 9, its baseline of 10 and the current on-hand count of 8. The app asks for a fresh count before the reviewer can post an adjustment.

## Concurrent sync

Queues are isolated by registered device, original staff member and branch. A different sign-in or branch switch leaves another person's queue private and its original scope intact. Serialize dependent actions within a queue. Let independent devices and branches replay concurrently with bounded client and server work. Recheck shared stock and shift state inside the transaction, under the same locks used by online posting. Show **Synced** for sales only after the API confirms the ledger outcome. For counts, keep server receipt of the draft and posting of any adjustment visible as separate events.

| Scenario | Required result |
| --- | --- |
| Two cashiers at one branch sell its last available unit while disconnected. | One sale posts when replayed. The other is preserved for review with its tender evidence. Availability stays nonnegative. |
| Iloilo City and Pavia both sell the same SKU on separate devices. | Each result posts against its own branch's balance and shift. Role-based review shows only permitted records. |
| Several tabs retry after the API commits but the response is lost. | One sale, one set of stock movements and one payment result exist. Identical retries obtain the same result. |
| A grant expires or the shift closes before replay. | The original intent remains recoverable. The server applies the approved authorization and shift reconciliation rules before posting. |
| A cashier signs out, switches branches or loses device access with pending records. | Another cashier cannot read or submit those sales. The original cashier or explicitly authorized reconciliation staff can recover them under clinic policy. |
| Storage is full, internet returns in bursts, or the app is upgraded with pending sales. | A failed local save is explicit. Pending records that were durably committed survive reload and upgrade, and replay resumes without duplicate ledger effects. |
| Two staff count the same SKU while offline, or a sale posts during the count. | Preserve each observation and show intervening movement. Recheck the position and any required recount before confirmation. A retry creates one review record and can post at most one adjustment for that record. |

Run these cases with synthetic data across at least two branches, three signed-in counter staff and two devices. Include an online sale competing against a replay, a second tab, lost acknowledgements, browser restart, airplane mode, captive portal or API outage, and stock and payment reconciliation against the ledger. Use real pilot phones and tablets for the final verification. See [Phase 6 tasks](PHASES.md#phase-6--offline-sales).

## Local walkthrough

1. Follow the [Phase 0 setup](PHASE-0.md#p04--verify-locally), apply migrations and seed. Start the demo API. Run `npm run build` and `npm exec -- vite preview` so the browser loads the production service worker. Development source reloads use the Vite dev server.
2. Sign in as **Demo Counter Staff**, open a cash shift, and select **Prepare device** in New sale. The synthetic catalog includes branch checkout prices. Disconnect, reload the same authenticated tab, capture a walk-in cash sale and open **Sync queue**. Reconnect and wait for **Synced**. Open the posted sale summary, then go to **Close shift** to close the shift and reconcile the expected cash.
3. Sign in as **Demo Counter Staff**, open **Stock counts** at an assigned branch, and prepare the device. Disconnect, submit the count, and reconnect. The draft arrives in the branch review list. Confirm it after verifying the current stock. Repeat with an intervening movement and verify that review requires a recount.
4. Use a freshly seeded synthetic source database, commonly `optical_test`, and PostgreSQL 17 client utilities. Run `npm run build`, install Chromium with `npx playwright install chromium`, and run `npm run check:phase6`. This runs Phase 0–5 and offline API regressions in disposable restores, then runs the production-bundle browser suite at 390, 768 and 1280 CSS px. Set `OFFLINE_BROWSER_EXECUTABLE` to use a compatible installed Chromium or Chrome. Use `npm run check:offline` for the offline API cases without the browser.

The connected [Phase 4 workflows](PHASE-4.md) handle patient or prescription sales, jobs, deposits, other tenders and shift reconciliation. Offline reload requires a prepared shell, an unexpired device grant, and the original tab session. A fresh sign-in requires connectivity. Test the physical pilot before enabling production.

## Clinic and physical-device acceptance

- Confirm the cash handling procedure with the accountant and owner. Decide what staff give customers before a sale posts, how to return or reconcile cash if replay fails, and how to record an attributed resolution. Print the app's internal sale summary after posting. Use the clinic's external invoicing and BIR procedure.
- Confirm who enrolls and revokes devices, the grant lifetime, shared-device sign-out and local retention. The synthetic grant lasts 12 hours. Agree how to recover unresolved records before clearing a browser profile or retiring a device.
- Walk through airplane mode, unstable connectivity, app restart, storage limits, scanner entry, physical printing and shift close on the clinic's iOS and Android hardware. Compare branch inventory, payment and shift totals after reconnect. Check on the deployed HTTPS origin before opening the pilot flags. [AWS pilot setup](../infra/aws/README.md) · [Iloilo sign-off](ILOILO.md#pilot-sign-off-evidence)
