# Research and decisions

The [product requirements](PRD.md), [Additional Features PDF coverage](ADDITIONAL-FEATURES.md) and [prototype coverage matrix](TRACEABILITY.md) define project scope. Vendor pages provide examples of industry workflows and interface patterns. Their implementation claims and reported outcomes are vendor descriptions.

| Source | Relevant observation | Application |
| --- | --- | --- |
| [WorkDo Optical Eyecare Center](https://workdo.io/product/dash-saas-add-ons/optical-eyecare-center-dash-saas-add-on/) | Connects eye testing, patient histories, prescription expiry, eyewear orders, stock, payments and reporting. | Link exam, prescription and eyewear job. Online appointments are required by the PDF. Full accounting remains a separate product choice. |
| [Data Value optical retail](https://datavalue.solutions/industries/retail/optical-shops/) | Emphasizes variants, separate branch stock, product lookup and checkout, transfers and counter operations. | Preserve item variant identity, branch-specific quantities, scanner-first POS and blind cash close. Validate the required offline sales flow against actual pilot connectivity. |
| [Glasson optical shop software](https://www.glasson.app/blog/optical-shop-software-why-your-choice-determines-whether-you-scale-or-struggle/) | Describes workflows spanning examinations, lens selection, laboratory work and pickup. | Preserve prescription and fitting details through lab handoff with minimal exposure. Treat contact lens lot and expiry tracking as a possible extension to evaluate with the clinic. |
| [Asaan Optics multi-branch](https://asaanoptics.com/features/multi-branch) | Shows an owner roll-up, location cards, branch switch and clear visual branch context. | Use a persistent current branch and authorized aggregate view. The approved two-stage transfer comes from the branch operations prototype. |
| [Business Central transfer orders](https://learn.microsoft.com/en-us/dynamics365/business-central/inventory-how-transfer-between-locations) | A transfer can record shipping and receiving as separate steps, with units tracked in transit. | Show the route and separate posting actions. Keep in-transit units outside available stock. |
| [PostgreSQL 17 explicit locking](https://www.postgresql.org/docs/17/explicit-locking.html) | Row locks serialize writers to a row. A consistent lock order reduces deadlocks across multi-line posts. | Lock the document and stock positions before validating and posting receipts or dispatches. |
| [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests) | A stable key identifies a retry. Reuse with changed parameters is rejected. | Store the command and result with the stock transaction so the client can recover from an interrupted response. |

## Decisions

- **Additional Features scope.** The PDF supplies the expanded patient, checkup and owner staff requirements, and nine V1 operations. Salary and payroll remain outside V1, with payroll and attendance-device import to be considered as a separate project only after owner confirmation.

- **Joint first release.** Launch the clinical path and multi-branch inventory/operations together. The phases define internal dependencies and integration checkpoints.
- **Physical transfers have two posting events.** Dispatch reduces source stock. Receipt credits destination stock. Use the quick route and quantity preview from the optical demo together with the workflow from the mini-ERP.
- **Iloilo is the first market.** Use PHP and clinic-validated local requirements for privacy and optometry. Official invoicing and BIR reporting stay with the clinic’s external process. See [Iloilo launch requirements](ILOILO.md).
- **Proposed stock reconciliation for eyewear.** Reserve made-to-order components and issue them at pickup. Ready-stock sales issue on checkout. This combines the two prototypes’ behavior while preventing duplicate issues.
- **Proposed deployment.** Use one organization with multiple locations, server-managed data and auditable changes. Hosting, framework, clinic accounting parameters, lab delivery, payment provider and recall channels are Phase 0 decisions.
