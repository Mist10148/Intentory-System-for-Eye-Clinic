# Additional Features PDF coverage

See the [Phase 5 walkthrough](PHASE-5.md) for the implementation and local verification of staff records, targets, commissions and owner alerts.

Use the [Phase 7 coverage record](PHASE-7-COVERAGE.md) to connect these source requirements to automated checks and remaining clinic acceptance.

This index maps the four-page **Additional Features.pdf** supplied for the project to its requirements and verification. Use the source PDF for named fields, limits and release placement. Use the [HTML prototype matrix](TRACEABILITY.md) for compatible designs and existing interactions.

All four pages were rechecked field by field against the [patient](PATIENTS-AND-CHECKUPS.md), [staff](STAFF-RECORDS.md) and [operations](V1-OPERATIONS.md) specifications on 24 December 2026. Every named field and feature has a row below. The PDF and the [mockup](TRACEABILITY.md) together set the [scope of V1](PRD.md#scope-rule).

## Page 1 · Patient and checkup

| PDF item | Specification | Verification |
| --- | --- | --- |
| Patient profile add/edit/view, same person at counter and exam | [CL-05](PATIENTS-AND-CHECKUPS.md#cl-05--shared-patient-profile) | P3.1, P3.1a |
| Identity and contact, including auto ID, calculated age and barangay | CL-05 identity and contact | P3.1a |
| Work and lifestyle for lens/coating advice | CL-05 work and lifestyle | P3.1a |
| Emergency contact, minors with guardian links, linked children and family | CL-05 family and guardian | P3.1a |
| Eye and medical history, senior/PWD ID number and expiry, eligible items | CL-05 history and discount fields | P3.1a, P4.2 |
| Home branch, referral source, dated consent, notes, duplicate warning and merge | CL-05 administration and merge | P3.1a |
| Overview, Checkups, Prescriptions, Orders and payments, Documents | CL-05 profile tabs | P3.1a |
| Single attributed checkup with logged changes | [CL-06](PATIENTS-AND-CHECKUPS.md#cl-06--one-checkup-record-per-visit) | P3.2 |
| Visit type, complaints and checklist, old correction/source/age | CL-06 visit, complaints and old correction | P3.2 |
| Full distance/near acuity matrix, objective/subjective refraction | CL-06 visual acuity and refraction | P3.2 |
| New correction including OD/OS, prism, and total or per-eye PD | CL-06 new correction | P3.2 |

## Page 2 · Clinical continuation and staff

| PDF item | Specification | Verification |
| --- | --- | --- |
| Progressive segment height and lens type advised | CL-06 new correction | P3.2 |
| Optional eye health tests by eye | CL-06 eye health tests | P3.2 |
| Diagnosis pick list and free text, OD/OS/OU, owner-editable seed list with all 15 entries | CL-06 diagnosis | P3.2 |
| Notes, advice, referral and 6/12/24-month follow-up | CL-06 remarks | P3.2 |
| Fundus, topography and old-prescription attachments | CL-06 attachments | P3.2 |
| Current, previous and older exams with per-field change and configurable inclusive 0.50 D default | [CL-07](PATIENTS-AND-CHECKUPS.md#cl-07--comparison-prescription-and-sale) | P3.3a |
| All-visit sphere and cylinder trends per eye, especially for childhood myopia | CL-07 trends | P3.3a |
| Copy previous values with same validation | CL-07 copy | P3.2, P3.3a |
| Printable slip with optometrist name/license and one-click saved-exam-to-sale | CL-07 print and sale | P3.3a |
| Owner-only cross-branch staff table and employee profile fields | [HR-01](STAFF-RECORDS.md) | P5.1a |
| Masked SSS, PhilHealth, Pag-IBIG, TIN and applicable GSIS, audited reveal | HR-01 government numbers | P5.1a |
| Monthly contribution status, reference and payment date per employee/agency | HR-01 contributions | P5.1a |

## Page 3 · Staff continuation and V1 additions

| PDF item | Specification | Verification |
| --- | --- | --- |
| Contract, NBI, medical certificate, 201 files and expiries | [HR-01](STAFF-RECORDS.md) documents | P5.1a |
| PRC number/expiry and 60/30-day alerts | HR-01 professional licenses | P5.1a |
| Branch schedule, time in/out, leave and late/absence counts | HR-01 attendance and leave | P5.1a |
| Cashier sales, exams, orders and shift differences | HR-01 performance | P5.1a |
| Commendations, warnings and all four red flags | HR-01 notes and owner view | P5.1a |
| Salary and payroll outside V1 | HR-01 and V1-10 | Scope review |
| Device-saved offline sales, reconnect sync and own phase | [V1-01](V1-OPERATIONS.md) | P6.1–P6.4 |
| Reorder suggestions, one-click PO and supplier payables | V1-02 | P2.2a |
| Lab/supplier, expected date, remakes, warranty and days at lab | V1-03 | P4.5a |
| Deposit, partial payments and balances older than 30 days | V1-04 | P4.4a |
| Monthly branch/cashier targets and staff commissions | V1-05 | P5.1b |
| Daily owner summary and instant cash variance, late job and low-stock alerts | V1-06 | P5.1c |
| Points or referral discount with family ties | V1-07 | P4.4b |

## Page 4 · Accounts, conditional project and bookings

| PDF item | Specification | Verification |
| --- | --- | --- |
| Corporate/HMO eyewear accounts billed to company with guarantee letter number | [V1-08](V1-OPERATIONS.md) | P4.4c |
| Payroll and attendance device import only after owner confirmation, separate project | V1-10 and [staff scope](STAFF-RECORDS.md) | Scope review |
| Public booking from social-media link feeds appointments calendar | V1-09 | P3.5 |
