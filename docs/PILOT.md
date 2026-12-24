# Moving in, backup and pilot

Open one branch first. Add the next only after the first closes cleanly for two weeks.

## Enter the shop's records

Records are typed in on their own screens. There is no spreadsheet import.

1. The owner adds each product and its price in **Inventory**.
2. On a day when the branch is closed, count the shelf. Enter the opening stock of each product as a **Manual receipt**, with the count sheet number as the reference.
3. Counter staff add patients in **Patients**, starting with those who have open orders. If the app shows a possible match, open it before adding a new record.
4. Ask each patient for consent at the next visit. Confirm with the privacy officer that the paper consent covers moving records into the app.
5. Check a few records of each kind against paper.

## Backups

A backup holds patient records, so it is always encrypted.

1. Create a key and keep it in a password manager, apart from the backups:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

2. Set it as `BACKUP_ENCRYPTION_KEY`. Set `BACKUP_DIR` to a folder that is copied to another place.
3. Run `npm run db:backup` every night with Windows Task Scheduler or the server's scheduler. The newest `BACKUP_KEEP` copies stay, 14 by default.
4. Run `npm run db:backup:check` every week, and before any update. It restores the newest copy into a temporary database and compares every table.

A backup cannot be opened without its key. Encrypted staff numbers and files inside it also need `DATA_ENCRYPTION_KEYS`. Keep both keys safe, or the copy is useless.

The AWS setup also keeps daily database snapshots. A hosted Supabase project has its own backup settings, which depend on its plan. Test a restore of whichever one is used.

## Before opening day

- [ ] Privacy officer or lawyer approved the consent wording, notices, retention and hosting location.
- [ ] Accountant approved tax, discounts, receipts and the outage procedure.
- [ ] Lead optometrist approved the exam fields, comparison rules and printed prescription.
- [ ] The three approvals are recorded in the [handoff page](PHASE-7-PILOT.md#gono-go-and-pilot-record).
- [ ] `DATA_ENCRYPTION_KEYS` and `BACKUP_ENCRYPTION_KEY` are set and stored away from the server.
- [ ] Every person has their own account with the right role and branch. Demo sign-in is off.
- [ ] Last night's backup passed `db:backup:check`.
- [ ] Products, prices, opening stock and patients are entered and spot-checked against paper.
- [ ] Opening stock total is signed by the owner.
- [ ] Unfinished orders and unpaid balances from paper are listed, with a decision on each.
- [ ] Sale, deposit, job, pickup, refund and shift close were practiced on the branch's own devices.
- [ ] Airplane mode, scanner, printer and a phone were tested in the branch.
- [ ] Each person read the [staff guide](STAFF-GUIDE.md).

## The first two weeks

- Keep writing sales on paper beside the app for the first three days.
- At every close, compare the app with the cash, card slips and paper sales.
- Count ten items each day and compare them with the app.
- Write down every problem with its time, branch and reference.

Open the next branch when all of these are true for 14 days: every shift difference is explained, no sale is missing or doubled, daily counts match, and no held sale is older than a day.

## Going back

Go back to paper if sales are missing or doubled, one patient's record shows under another, or the app is down for more than two hours.

1. Tell staff to stop using the app and continue on paper.
2. Leave every device as it is. Unsent sales are still on them.
3. Take a backup of the current database. Do not delete it.
4. If an update caused the problem, put back the previous app version. Database updates are not reversed, so confirm that the older version works with the current database first.
5. If records are damaged, restore the last good copy into a **new** database. The tool refuses to overwrite one:

```powershell
npm run db:restore -- .local/backups/<file> --into optical_restored
```

6. Compare sales, stock and shift totals. Enter paper sales made since that copy, then point the app to the restored database.
7. If personal information may have been exposed, contact the privacy officer the same day. Reporting deadlines may apply.
