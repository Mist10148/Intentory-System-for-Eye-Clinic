# Optical inventory and clinic operations

A mobile-friendly mini-ERP for multi-branch optometry clinics, with the first release planned for Iloilo, Philippines. Staff will be able to receive stock, track availability at each location, dispatch and receive transfers, sell at the counter, and follow eyewear from eye exam and prescription through lab work and pickup.

## Current status

This repository contains the product and implementation documentation and two local HTML prototypes. The production application has yet to be built. Phase 0 in the [implementation plan](docs/PHASES.md#phase-0--pilot-decisions-and-foundations) covers technology selection and pilot setup.

## Start here

| Document | Use it to |
| --- | --- |
| [Product requirements](docs/PRD.md) | Understand release scope, roles, feature IDs and acceptance criteria. |
| [UX and UI specification](docs/UX-UI.md) | Design navigation, screens, mobile interactions and accessible states. |
| [Technical design](docs/ARCHITECTURE.md) | Implement branch scope, stock posting, clinical handoff and durable transactions. |
| [Iloilo launch requirements](docs/ILOILO.md) | Validate patient privacy, clinical practice and invoicing with local clinic owners. |
| [Implementation phases](docs/PHASES.md) | Pick the next dependency-ready task and see how to verify it. |
| [Prototype coverage](docs/TRACEABILITY.md) | Trace both demos' screens and actions to their planned behavior. |
| [Research and decisions](docs/RESEARCH.md) | Review vendor references, agreed choices and proposals. |
| [Repository instructions and skills](AGENTS.md) | Follow domain rules and find task-specific agent workflows. |

## Preview the source prototypes

Clone or download the repository and open either HTML file in a current browser. No build or server is required for these exhibits. The browser may fetch fonts or use fallbacks. Preview with the supplied example data.

- [Optical branch system](inventory_context/optical-system-demo.html) covers the role-based dashboard, checkout, inventory, transfers, patients, exams, jobs, cash close and analytics.
- [Harbor Optical branch operations](inventory_context/optical-mini-erp.html) covers the branch selector, inventory variants and corrections, supplier orders, receipt and transfer confirmations, sales, frame reservations and stock ledger. It saves sample state in browser storage and offers a reset within the demo.

The two demos illustrate different stock posting models. The production design uses separate dispatch and receipt for a transfer, and reserves made-to-order stock until pickup. Configured Philippine amounts and document rules replace example currencies and tax settings.
