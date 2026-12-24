# Optical inventory and clinic operations

A mobile-friendly mini-ERP for multi-branch optometry clinics, with the first release planned for Iloilo, Philippines. Staff will be able to receive stock, dispatch and receive transfers, sell at the counter even during an outage, and follow eyewear from checkup and prescription through lab work and pickup. V1 also includes shared patient profiles, online appointment booking and owner-only staff records.

## Current status

The React and TypeScript app includes branch inventory, purchasing and transfers, shared patient records, checkups, prescription handoffs and appointments. The [Phase 4 walkthrough](docs/PHASE-4.md) covers checkout, eyewear jobs, balances and shift reconciliation. The [mobile layouts](docs/MOBILE-TABLET.md) and [offline walkthrough](docs/OFFLINE-SYNC.md#local-walkthrough) cover responsive navigation, pilot walk-in cash checkout and stock count review. See the [local setup](docs/PHASE-0.md#p04--verify-locally), [AWS runbook](infra/aws/README.md) and [implementation plan](docs/PHASES.md) for deployment and release tasks.

## Start here

To run the app on your computer, follow the [run guide](docs/RUNNING.md).

See the [redesign and staff access checklist](tasks.md) for screen coverage and verification.

Use the [Phase 7 rollout guide](docs/PHASE-7.md) for the synthetic release suite, cutover rehearsal and clinic acceptance.

Use the [Phase 5 walkthrough](docs/PHASE-5.md) for dashboard drilldowns, staff operations, targets, owner alerts, analytics and actual report exports.

For a fresh Supabase project, follow the [database bootstrap guide](docs/SUPABASE.md) and paste [db/supabase-bootstrap.sql](db/supabase-bootstrap.sql) into the SQL Editor.

| Document | Use it to |
| --- | --- |
| [Product requirements](docs/PRD.md) | Understand release scope, roles, feature IDs and acceptance criteria. |
| [Additional Features PDF coverage](docs/ADDITIONAL-FEATURES.md) | Verify every PDF section against the detailed specs and phase tasks. |
| [Patients and checkups](docs/PATIENTS-AND-CHECKUPS.md) | See the exact profile, clinical fields, exam comparison and dispensing output. |
| [Staff records](docs/STAFF-RECORDS.md) | Review owner access, staff data, alerts and the payroll scope boundary. |
| [Additional V1 operations](docs/V1-OPERATIONS.md) | Review the nine required additions, including offline checkout and booking. |
| [UX and UI specification](docs/UX-UI.md) | Design navigation, screens, mobile interactions and accessible states. |
| [Mobile and tablet plan](docs/MOBILE-TABLET.md) | Review current layout gaps, phone and tablet views, and device verification. |
| [Staff guide](docs/STAFF-GUIDE.md) | Learn the daily steps for each role. |
| [Moving in, backup and pilot](docs/PILOT.md) | Import records, back up, open the first branch and roll back if needed. |
| [What works offline](docs/OFFLINE-BEHAVIOR.md) | See what a counter can do without internet and how held sales are settled. |
| [Offline checkout, stock counts and sync plan](docs/OFFLINE-SYNC.md) | Review device storage, reconnect replay, and multi-user and multi-branch reconciliation. |
| [Technical design](docs/ARCHITECTURE.md) | Implement branch scope, stock posting, clinical handoff and durable transactions. |
| [Iloilo launch requirements](docs/ILOILO.md) | Validate patient privacy, clinical practice and the clinic’s external finance procedures. |
| [Implementation phases](docs/PHASES.md) | Pick the next dependency-ready task and see how to verify it. |
| [Phase 0 foundations](docs/PHASE-0.md) | Run locally, check the synthetic fixture and review the clinic walkthrough. |
| [Prototype coverage](docs/TRACEABILITY.md) | Trace both demos' screens and actions to their planned behavior. |
| [Research and decisions](docs/RESEARCH.md) | Review vendor references, agreed choices and proposals. |
| [Repository instructions and skills](AGENTS.md) | Follow domain rules and find task-specific agent workflows. |

## Preview the source prototypes

Clone or download the repository and open either HTML file in a current browser. No build or server is required for these exhibits. The browser may fetch fonts or use fallbacks. Preview with the supplied example data.

- [Optical branch system](inventory_context/optical-system-demo.html) covers the role-based dashboard, checkout, inventory, transfers, patients, exams, jobs, cash close and analytics.
- [Harbor Optical branch operations](inventory_context/optical-mini-erp.html) covers the branch selector, inventory variants and corrections, supplier orders, receipt and transfer confirmations, sales, frame reservations and stock ledger. It saves sample state in browser storage and offers a reset within the demo.

The two demos illustrate different stock posting models. The production design uses separate dispatch and receipt for a transfer, and reserves made-to-order stock until pickup. Use PHP for sales and payments. The clinic handles official invoicing and BIR reporting outside the app.
