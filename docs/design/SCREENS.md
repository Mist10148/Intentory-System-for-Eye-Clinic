# Screens to redesign

Every screen, dialog, printout and export in the app. Use it to check that no page keeps the old look. Decisions are in [DECISIONS.md](DECISIONS.md) and progress is in the [progress log](PROGRESS.md).

- **Who** says who can open it: O is the owner, C is counter staff and M is the optometrist.
- **Branch** is the branch that did the work, from the approved [branch plan](BRANCH-PLAN.md). Every name starts with `design/`.
- **Light** and **Dark** are ticked only after someone has looked at the finished screen at phone, tablet and desktop width. **Partly** means some of the row was not looked at. The [list below](#not-looked-at) says what.

## Shell and shared states

| Screen or state | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Side menu, More, phone tabs and phone menu | O C M | navigation | Yes | Yes |
| Header: branch, connection state, alerts, New sale, sign out | O C M | navigation | Yes | Yes |
| Light, Dark or Match device choice (new) | O C M | navigation | Yes | Yes |
| Loading, empty, error, offline and old-data states | O C M | foundation | Yes | Yes |
| Confirmation dialogs: discard changes, discard exam entry, decline access, stop offline use, hand over job | O C M | foundation | Partly | Partly |
| Page that shows when a screen fails | O C M | foundation | Yes | Yes |

## Sign-in and public pages

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Sign in, demo sign-in, ask for access, recover an account | Everyone | signin-booking | Yes | Yes |
| Public booking and its confirmation | Public | signin-booking | Yes | Yes |

## Dashboard and Analytics

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Dashboard, all branches and one branch | O | dashboard-analytics | Yes | Yes |
| Daily values table | O | dashboard-analytics | Yes | Yes |
| Dates and more figures (approved addition) | O | dashboard-analytics | Yes | Yes |
| Records behind a figure | O | dashboard-analytics | Yes | Yes |
| Analytics, all branches and one branch | O | dashboard-analytics | Yes | Yes |
| Analytics dates, branches and all figures | O | dashboard-analytics | Yes | Yes |
| Performance, monthly targets, commission rules and commission events | O | dashboard-analytics | Yes | Yes |
| Owner alerts and alert settings | O | dashboard-analytics | Yes | Yes |

## Sales and shifts

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| New sale: no open shift, empty cart, cart, discount and billing | O C | sales | Yes | Yes |
| Lens options and orders sent by the optometrist | O C | sales | Partly | Partly |
| Order review and completed sale | O C | sales | Yes | Yes |
| Offline sale and held sale | C | sales | Yes | Yes |
| Sales list and Balances | O C | sales | Yes | Yes |
| Sale detail: correct, take a payment, refund | O C | sales | Yes | Yes |
| Open a shift, count cash, closing summary | O C | jobs-shifts | Yes | Yes |
| Past shifts and shift detail with review | O C | jobs-shifts | Yes | Yes |

## Stock and buying

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Inventory, all branches and one branch, low stock only | O C | inventory-transfers | Yes | Yes |
| Prices | O | inventory-transfers | Yes | Yes |
| Item detail, add or edit an item, adjust stock, reorder point | O C | inventory-transfers | Yes | Yes |
| Categories and detailed balances | O C | inventory-transfers | Yes | Yes |
| Stock ledger | O C | inventory-transfers | Yes | Yes |
| Transfers: new, recent, all | O C | inventory-transfers | Yes | Yes |
| Transfer detail: draft, dispatch, receive, discrepancy, history | O C | inventory-transfers | Partly | Partly |
| Purchase orders, order detail, new order, receive delivery | O C | purchasing | Yes | Yes |
| Suppliers, reorder queue, payables | O C | purchasing | Yes | Yes |

## Patients and exams

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Patient list, expired prescriptions, new and edit | O C M | patients-exams | Yes | Yes |
| Patient summary with the lens drawing | O M | patients-exams | Yes | Yes |
| Patient summary without clinical data | C | patients-exams | Yes | Yes |
| Full details: consent, family, branch access, merge duplicates | O C M | patients-exams | Partly | Partly |
| Exam list, compare exams, refraction over time | O M | patients-exams | Yes | Yes |
| New eye exam and full visit record | M | patients-exams | Yes | Yes |
| Exam detail, sign, amend, issue a prescription | O M | patients-exams | Partly | Partly |
| Patient orders and payments | O C M | patients-exams | Yes | Yes |
| Patient prescriptions and documents | O M | patients-exams | Yes | Yes |
| Patient recalls | M | patients-exams | Yes | Yes |
| Appointments and open times | O C M | jobs-shifts | Yes | Yes |

## Jobs

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Job board and job history | O C M | jobs-shifts | Yes | Yes |
| Job detail, pickup and new job without a sale | O C, M reads | jobs-shifts | Yes | Yes |

## Staff and Settings

| Screen | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Staff list, new staff member, profile | O | staff-settings | Yes | Yes |
| Numbers, contributions, documents, attendance, performance, notes | O | staff-settings | Yes | Yes |
| My attendance | O C M | staff-settings | Yes | Yes |
| Settings: Branches | O | staff-settings | Yes | Yes |
| Settings: Discounts, tax and accounts | O | staff-settings | Yes | Yes |
| Settings: Diagnoses and licenses | O | staff-settings | Yes | Yes |
| Settings: Staff sign-in | O | staff-settings | Yes | Yes |
| Settings: Sync queue and offline devices | O C M | staff-settings | Yes | Yes |
| Settings: Activity log | O | staff-settings | Yes | Yes |

## Prints and exports

These stay light in both themes, so Dark means "still prints light".

| Output | Who | Branch | Light | Dark |
| --- | --- | --- | --- | --- |
| Prescription slip | O M | print-exports | Yes | Yes |
| Internal sale summary | O C | print-exports | Yes | Yes |
| Analytics PDF | O | print-exports | Yes | Yes |
| Analytics Excel file | O | print-exports | Yes | Yes |

Patient data exports and uploaded staff or patient documents are plain downloads. They have no design of their own, but the buttons that start them are covered by the screens above.

## Not looked at

These states use styles that were checked elsewhere, and the automated checks cover how they work. Nobody has looked at the finished versions yet.

- The dialogs for stopping offline use and handing over a job. The other three dialogs were checked and use the same design.
- The list of prescriptions sent by the optometrist, in New sale.
- A transfer that arrives with a difference.
- Signing a draft exam.
- The side-by-side preview before two patient records are merged.
