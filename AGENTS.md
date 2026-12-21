# Repository instructions

This repository defines a multi-branch optical mini-ERP for Iloilo, Philippines. Start at the [README](README.md), then read the [PRD](docs/PRD.md) and the task’s section of the [phase plan](docs/PHASES.md). The repository currently contains documentation and two self-contained HTML prototypes.

## Where to make changes

- Update [PRD](docs/PRD.md) for a changed product requirement, [UX/UI](docs/UX-UI.md) for interface behavior, and [technical design](docs/ARCHITECTURE.md) for a changed invariant, domain model or service contract. Keep requirement IDs stable and update links and affected acceptance criteria.
- Use [prototype coverage](docs/TRACEABILITY.md) to find source screens and handlers. The two HTML files under `inventory_context/` are source exhibits. Keep prototype behavior, implemented behavior and proposed behavior clear in the docs.
- Use [Iloilo launch requirements](docs/ILOILO.md) for local privacy, regulated clinical actions and invoicing decisions. Document the source and applicability when these change.

## Domain invariants

- Attach branch scope to every operational record and verify it on the server for reads and writes. Owner reporting access does not grant optometry access.
- Treat stock ledger and financial events as auditable history. Dispatch removes source stock, receipt adds destination stock, and transactions guard against duplicate posting and negative availability.
- Reserve the frame and applicable components for a made-to-order job, then issue at pickup. Retail stock issues at checkout. Reconcile or reverse through linked events.
- Preserve original prescription versions and restrict clinical context, lab handoff, patient search and exports to appropriate roles. Use synthetic examples in the repo.

## Project skills

| Skill | Use it for |
| --- | --- |
| [Optical inventory](.agents/skills/optical-inventory/SKILL.md) | Balance, reservation, purchase, transfer and stock event changes |
| [Optical dispensing](.agents/skills/optical-dispensing/SKILL.md) | Patient/Rx, checkout-to-job, lab and pickup changes |
| [Prototype traceability](.agents/skills/prototype-traceability/SKILL.md) | Adding or auditing coverage of prototypes, UX and phases |

When implementing a phase task, verify its acceptance cases at the relevant entry points and keep migrations and startup instructions aligned. For docs-only changes, verify file and section links, prototype mappings, consistent state names and clean diffs. Use focused commits and follow the current task's Git authorization.
