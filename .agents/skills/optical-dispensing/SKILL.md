---
name: optical-dispensing
description: Implement or verify the optometry workflow from patient search and versioned prescription to checkout, lab processing, job pickup, and recall.
---

# Optical dispensing

Use the [patient and checkup requirements](../../../docs/PATIENTS-AND-CHECKUPS.md), [clinical and financial boundaries](../../../docs/ARCHITECTURE.md#clinical-and-financial-boundaries) and [Iloilo launch requirements](../../../docs/ILOILO.md).

- At every handoff, identify the branch, actor and minimum record needed. Clinical access stays separate from checkout and lab access. Test patient search, direct read and export permissions independently.
- Preserve the exact issued prescription version the job used. Copying previous values creates an editable draft. Amend an issued record through a new attributed version.
- Use the shared patient ID and retain the complete single-visit record. Verify per-eye values, audited checkup amendments, inclusive comparison thresholds, and that the printable slip and new-sale action use the saved record.
- Trace one patient through exam, prescription, deposit, reservation, lab, ready and pickup. Verify progress and money in each role's UI. A reserved frame becomes a posted issue at pickup, once.
- Use linked compensating records after a committed payment or inventory event. A canceled active job releases its reservation. Confirm separate settlement of deposits and returns.
- For reminders, verify delivery preferences, deduplication and audit outcomes using synthetic data. The clinic approves message content and the processing basis.
