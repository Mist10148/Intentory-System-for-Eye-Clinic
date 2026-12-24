---
name: prototype-traceability
description: Map behavior from the optical system mockup to requirements, interface design, and acceptance tasks when updating product documentation.
---

# Prototype traceability

Read the [prototype coverage matrix](../../../docs/TRACEABILITY.md) and inspect the relevant view, controls and handlers in the linked source file. Check the [Additional Features PDF coverage](../../../docs/ADDITIONAL-FEATURES.md) for required extensions and release placement.

1. Identify what the user sees, what they can do, and which success, empty, validation and error states occur. Check desktop and narrow layouts and navigation into and out of the feature.
2. Check the [scope rule](../../../docs/PRD.md#scope-rule). A feature needs the mockup, the PDF or a listed supporting function behind it. Mark simulated exports, payments, role switches and example data appropriately. Preserve interaction details in the [UX/UI specification](../../../docs/UX-UI.md) and transactional rules in the [technical design](../../../docs/ARCHITECTURE.md).
3. Reuse a requirement ID when extending its behavior and add one when introducing a separate testable capability. Record the source anchor and add acceptance evidence to the [phase plan](../../../docs/PHASES.md).
4. Verify paths and heading links from the edited files. Check that the coverage row, requirement, screen specification and phase task describe the same branch scope and state changes.
