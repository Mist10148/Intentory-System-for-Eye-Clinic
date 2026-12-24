# Screens to redesign

Every screen, dialog, printout and export in the app. Use it to check that no page keeps the old look. Decisions are in [DECISIONS.md](DECISIONS.md) and progress is in the [progress log](PROGRESS.md).

- **Who** says who can open it: O is the owner, C is counter staff and M is the optometrist.
- **Branch** is a proposal until the owner approves the branch plan. Every name starts with `design/`.
- **Light** and **Dark** are ticked only after someone has looked at the finished screen at phone, tablet and desktop width.

## Shell and shared states

| Screen or state | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Side menu, More, phone tabs and phone menu | O C M | navigation | | |
| Header: branch, connection state, alerts, New sale, sign out | O C M | navigation | | |
| Light, Dark or Match device choice (new) | O C M | navigation | | |
| Loading, empty, error, offline and old-data states | O C M | foundation | | |
| Confirmation dialogs: discard changes, discard exam entry, decline access, stop offline use, hand over job | O C M | foundation | | |
| Page that shows when a screen fails | O C M | foundation | | |

## Sign-in and public pages

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Sign in, demo sign-in, ask for access, recover an account | Everyone | signin-booking | | |
| Public booking and its confirmation | Public | signin-booking | | |

## Dashboard and Analytics

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Dashboard, all branches and one branch | O | dashboard-analytics | | |
| Daily values table | O | dashboard-analytics | | |
| Dates and more figures (approved addition) | O | dashboard-analytics | | |
| Records behind a figure | O | dashboard-analytics | | |
| Analytics, all branches and one branch | O | dashboard-analytics | | |
| Analytics dates, branches and all figures | O | dashboard-analytics | | |
| Performance, monthly targets, commission rules and commission events | O | dashboard-analytics | | |
| Owner alerts and alert settings | O | dashboard-analytics | | |

## Sales and shifts

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| New sale: no open shift, empty cart, cart, discount and billing | O C | sales | | |
| Lens options and orders sent by the optometrist | O C | sales | | |
| Order review and completed sale | O C | sales | | |
| Offline sale and held sale | C | sales | | |
| Sales list and Balances | O C | sales | | |
| Sale detail: correct, take a payment, refund | O C | sales | | |
| Open a shift, count cash, closing summary | O C | jobs-shifts | | |
| Past shifts and shift detail with review | O C | jobs-shifts | | |

## Stock and buying

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Inventory, all branches and one branch, low stock only | O C | inventory-transfers | | |
| Prices | O | inventory-transfers | | |
| Item detail, add or edit an item, adjust stock, reorder point | O C | inventory-transfers | | |
| Categories and detailed balances | O C | inventory-transfers | | |
| Stock ledger | O C | inventory-transfers | | |
| Transfers: new, recent, all | O C | inventory-transfers | | |
| Transfer detail: draft, dispatch, receive, discrepancy, history | O C | inventory-transfers | | |
| Purchase orders, order detail, new order, receive delivery | O C | purchasing | | |
| Suppliers, reorder queue, payables | O C | purchasing | | |

## Patients and exams

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Patient list, expired prescriptions, new and edit | O C M | patients-exams | | |
| Patient summary with the lens drawing | O M | patients-exams | | |
| Patient summary without clinical data | C | patients-exams | | |
| Full details: consent, family, branch access, merge duplicates | O C M | patients-exams | | |
| Exam list, compare exams, refraction over time | O M | patients-exams | | |
| New eye exam and full visit record | M | patients-exams | | |
| Exam detail, sign, amend, issue a prescription | O M | patients-exams | | |
| Patient orders and payments | O C M | patients-exams | | |
| Patient prescriptions and documents | O M | patients-exams | | |
| Patient recalls | M | patients-exams | | |
| Appointments and open times | O C M | jobs-shifts | | |

## Jobs

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Job board and job history | O C M | jobs-shifts | | |
| Job detail, pickup and new job without a sale | O C, M reads | jobs-shifts | | |

## Staff and Settings

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Staff list, new staff member, profile | O | staff-settings | | |
| Numbers, contributions, documents, attendance, performance, notes | O | staff-settings | | |
| My attendance | O C M | staff-settings | | |
| Settings: Branches | O | staff-settings | | |
| Settings: Discounts, tax and accounts | O | staff-settings | | |
| Settings: Diagnoses and licenses | O | staff-settings | | |
| Settings: Staff sign-in | O | staff-settings | | |
| Settings: Sync queue and offline devices | O C M | staff-settings | | |
| Settings: Activity log | O | staff-settings | | |

## Prints and exports

These stay light in both themes, so Dark means "still prints light".

| Output | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Prescription slip | O M | print-exports | | |
| Internal sale summary | O C | print-exports | | |
| Analytics PDF | O | print-exports | | |
| Analytics Excel file | O | print-exports | | |

Patient data exports and uploaded staff or patient documents are plain downloads. They have no design of their own, but the buttons that start them are covered by the screens above.
