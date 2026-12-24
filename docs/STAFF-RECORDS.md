# Staff records

Source: Additional Features.pdf, pages 2–3. Requirement **HR-01**. V1 gives the owner one view of every employee and branch, including missing or expiring records. See [PDF coverage](ADDITIONAL-FEATURES.md) and [implementation phases](PHASES.md#phase-5--reporting-and-staff-operations).

| Area | V1 data |
| --- | --- |
| Profile | Employee ID, photo, position, branch, employment status (probationary, regular or contractual), date hired, birth date, contact, address and emergency contact. |
| Government numbers | SSS, PhilHealth, Pag-IBIG, TIN and GSIS when applicable, such as a former government employee. Mask by default and log every reveal. |
| Contributions | Monthly status per employee and agency for SSS, PhilHealth and Pag-IBIG, with paid/unpaid status, reference number and date. |
| Documents | Contract, NBI clearance, medical certificate and 201 file scans, with expiry dates. |
| Professional licenses | Optometrist's PRC license number and expiry date. Alert the owner 60 and 30 days before expiry. |
| Attendance and leave | Branch schedule, time in and time out, leave balance, and late/absent counts. |
| Performance | Sales per cashier, exams per optometrist, orders handled and cash differences at shift close. Derive these from attributed operations data. |
| Notes | Commendations and warnings visible to the owner only. |

The owner table shows red flags with readable labels for missing applicable government number, expired document, unpaid contribution this month, and license expiring soon. Show branch and employee context and allow drill-down to the flagged detail. Store attendance and contributions even when no payroll integration exists.

The staff register, attachments, contribution statuses, notes and identifiers require owner authorization on list, detail, write, reveal and file access. Default lists and ordinary responses use masked identifiers. An explicit reveal requires authorization and records actor, employee, field, time and outcome without the value in the audit event. Reuse operational counts for commissions and targets without exposing staff files to other roles. The clinician name and license number on the authorized patient prescription slip come from the approved issuing clinician details.

## Attendance

- The owner sets a weekly schedule per person, with a branch and hours for each day.
- Each person clocks in and out from **My attendance** with their own sign-in. The server sets the time. The first clock-in after the scheduled start is late. There is no grace period until the clinic sets one.
- Every press is kept. A correction by the owner needs a reason, changes the day's record, and is logged with the old and new values.
- Scheduled days that passed with nothing recorded are listed for the owner to mark absent or on leave. The app does not mark anyone absent by itself.
- Leave left is the yearly allowance minus the days marked as leave in that calendar year. One day counts as 8 hours.

Government numbers and staff files are encrypted. After setting `DATA_ENCRYPTION_KEYS` on a database that holds older plain values, take a backup and run `npm run db:encrypt`. It can be run again safely, and it checks each value reads back before replacing it.

Salary and payroll are excluded from V1. **V1-10** documents payroll and attendance device import as a separate project that starts only if the owner confirms. V1 manual attendance and leave remain required.

**Acceptance.** Enter one employee at each of two branches and find both in the owner table. Exercise all flags, the two PRC reminder lead times and contribution month boundaries. Unmask an identifier and inspect the event. Verify other roles cannot view staff details, reveal responses or files by URL. Verify performance totals match sales, checkups, orders and shifts.

Use the [Phase 5 walkthrough](PHASE-5.md#staff-register-and-targets) for profile editing, private document handling and attributed performance checks.
