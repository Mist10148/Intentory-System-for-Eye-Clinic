# Iloilo V1 pilot handoff

Use the [pilot checklist](PILOT.md) for the steps in order and the [staff guide](STAFF-GUIDE.md) for training. This page holds the approvals to record.

## Operator job aids

| Role | Daily checks and recovery |
| --- | --- |
| Counter staff, stock work | Check the receiving branch, SKU and delivery reference. Confirm receipt against the PO and match dispatched and received units between branches. Enter a physical count in **Inventory** while online. If the position changed, recount before posting. Escalate a discrepancy to the owner. |
| Counter staff, sales and cash | Confirm branch and shift before accepting cash. Prepare the device while connected. During an outage, use the approved walk-in cash procedure and confirm the Pending sync notice. Keep the original reference. At reconnect, open the posted sale or escalate Needs review. At shift close, check every device used for the original shift and submit the blind cash count. |
| Optometrist | Verify patient and visit before issuing the prescription. Use the approved handoff to the counter. Correct a signed exam with an amendment. |
| Counter staff, jobs and pickup | Confirm the deposit and reservation, and record the job state at each step. Confirm the settled balance before pickup. Ask the owner for reversals and refunds on completed work. |
| Owner and accountant | Reconcile shift, tender events, refunds, jobs and outstanding balances with branch records. Use the app's internal summary and the clinic's external invoicing and BIR process. Record resolution and approval for any variance. |
| Owner and privacy lead | Assign branch access and keep staff files and identifier reveals owner-only. Test role changes, sharing limits and approved notification content. Confirm retention and handling of shared devices, documents and incidents with staff. |
| Deployment operator | Confirm the deployed version, health and backup evidence. If the service is unavailable, preserve queued records and report the time, branch, device and operation reference through the clinic's approved channel. Keep patient and payment details out of technical support logs. |

## Go/no-go and pilot record

| Gate | Approver | Record before go-live |
| --- | --- | --- |
| Privacy and access | Clinic privacy lead | Date, scope and retention approval, document handling, notice and sharing review, and incident contact. |
| Clinical and lab workflow | Lead optometrist | Signed review of exam, print, amendment, handoff, lab disclosure and pickup. |
| Money and inventory | Accountant and owner | Approved tender, outage receipt and late cash procedure. Signed opening balances, pending work, reserves and reconciliation totals. |
| Infrastructure and devices | Deployment operator and pilot lead | Approved HTTPS environment, deployed Git commit and digest, local and RDS restore evidence, physical browser and printer/scanner results, rollout and rollback contacts. |
| Live notifications | Clinic owner and privacy lead | Approved providers and templates, recipient scope and delivery outcomes for alerts and recalls. |
| Pilot opening and V1 completion | Clinic owner | Named pilot branches, operators and dates, reviewed exceptions and a signed decision. |

At each pilot shift close, record branch, date, anonymized scenario references, stock variances, amounts received and refunded, remaining balances, pending offline intents and unresolved exceptions. Reconcile each branch separately and review the totals together. The clinic owner records the outcome and assigns each unresolved item to an owner and due date. Use the [Iloilo launch requirements](ILOILO.md#pilot-sign-off-evidence) and [joint scenarios](PHASES.md#joint-release-scenarios).
