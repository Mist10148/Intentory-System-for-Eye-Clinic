# Repository instructions

This repository defines a multi-branch optical mini-ERP for Iloilo, Philippines. Start at the [README](README.md), then read the [PRD](docs/PRD.md) and the task’s section of the [phase plan](docs/PHASES.md). Run and verify the current React, TypeScript and PostgreSQL foundation with the [Phase 0 guide](docs/PHASE-0.md).

## Where to make changes

- Update [PRD](docs/PRD.md) for a changed product requirement, [UX/UI](docs/UX-UI.md) for interface behavior, and [technical design](docs/ARCHITECTURE.md) for a changed invariant, domain model or service contract. Keep requirement IDs stable and update links and affected acceptance criteria.
- Use [prototype coverage](docs/TRACEABILITY.md) to find source screens and handlers. `inventory_context/optical-system-demo.html` is the only source mockup. V1 is that mockup plus the Additional Features PDF, as set by the [scope rule](docs/PRD.md#scope-rule). Do not add features outside it. Keep prototype behavior, implemented behavior and proposed behavior clear in the docs.
- Use [Additional Features PDF coverage](docs/ADDITIONAL-FEATURES.md) for the expanded clinical, retail and staff requirements. Follow the PDF where a mockup simplifies or omits required behavior.
- Use [Iloilo launch requirements](docs/ILOILO.md) for local privacy, regulated clinical actions and external finance procedures. Document the source and applicability when these change.

## Domain invariants

- Use three staff roles only: owner, counter staff and optometrist. Counter staff do stock, lab and pickup work; the owner holds approvals, reports and staff records.
- Attach branch scope to every operational record and verify it on the server for reads and writes. The owner may view any branch's patients and exams, and each view is logged. Writing or signing an exam still needs an optometrist assignment.
- Treat stock ledger and financial events as auditable history. Dispatch removes source stock, receipt adds destination stock, and transactions guard against duplicate posting and negative availability.
- Reserve the frame and applicable components for a made-to-order job, then issue at pickup. Retail stock issues at checkout. Reconcile or reverse through linked events.
- Preserve original prescription versions and restrict clinical context, lab handoff, patient search and exports to appropriate roles. Use synthetic examples in the repo.
- Use one canonical patient for exam and checkout, audit completed visit amendments, and validate guardian visibility per child. Treat staff files as owner-only and mask and audit reveals of government numbers. Salary and payroll are outside V1.
- Persist offline sale intents per authorized branch and device. Reconnect replay uses stable keys and keeps conflicting or uncertain results visible for review. Confirm posted stock and payment outcomes before reporting success.
- Keep official invoicing, BIR reporting, and related settings outside the app. Preserve internal sales, payment and balance records for clinic operations.

## Project skills

| Skill | Use it for |
| --- | --- |
| [Optical inventory](.agents/skills/optical-inventory/SKILL.md) | Balance, reservation, purchase, transfer and stock event changes |
| [Optical dispensing](.agents/skills/optical-dispensing/SKILL.md) | Patient/Rx, checkout-to-job, lab and pickup changes |
| [Prototype traceability](.agents/skills/prototype-traceability/SKILL.md) | Adding or auditing coverage of prototypes, UX and phases |

When implementing a phase task, verify its acceptance cases at the relevant entry points and keep migrations and startup instructions aligned. For docs-only changes, verify file and section links, prototype mappings, consistent state names and clean diffs. Use focused commits and follow the current task's Git authorization.
