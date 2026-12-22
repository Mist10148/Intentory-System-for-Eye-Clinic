# Additional Features release evidence

Checked all four pages of the supplied Additional Features PDF against the [field and requirement index](ADDITIONAL-FEATURES.md). The checks below exercise representative workflows with synthetic records. Use the field index for clinic review of individual fields and forms.

| PDF pages and requirements | Repository evidence | Acceptance still needed |
| --- | --- | --- |
| 1–2 · CL-05, CL-06, CL-07 | [Phase 3 API checks](../scripts/verify-phase3.ts) cover canonical patient identity, family authorization, exam history, prescription handoff, consent, and documents. The rollout browser checks save a visit and check its stored notes. | The clinical lead verifies the complete field inventory, comparison display, issued slip and actual printing. The privacy lead reviews patient and lab access and retention. |
| 2–3 · HR-01 | [Phase 5 API checks](../scripts/verify-phase5.ts) cover owner access, masking, reveal audit, private attachment download, contributions, attendance and PRC reminder generation. | Verify staff photo and document intake, retention, flagged records, and delivery of approved reminders. |
| 3 · V1-01 | [Phase 6 API](../scripts/verify-offline.ts) and [browser checks](../scripts/verify-offline-browser.ts) cover durable capture, retries, scope, conflicts, cash and count review. | Device enrollment, shared devices, live cashier policy, outage and hardware rehearsal. |
| 3 · V1-02, V1-03, V1-04 | [Phase 2](../scripts/verify-phase2.ts) and [Phase 4](../scripts/verify-phase4.ts) cover procurement, payables, job progress, remakes, pickup, installments and corrections. | Verify supplier and lab procedures and reconcile opening obligations and pending work. |
| 3 · V1-05, V1-06 | Phase 5 exercises target actuals, versioned synthetic commissions, daily summaries and immediate alert retries. | Clinic-approved commission policy and outbound provider acceptance. Inbox and synthetic delivery are available. |
| 3–4 · V1-07, V1-08 | Phase 4 exercises an authorized guardian referral, discount policy and corporate/HMO settlement with a guarantee reference. | Verify clinic eligibility and external finance procedures. |
| 4 · V1-09 | Phase 3 tests slot capacity and access. The rollout browser books a public slot and checks its private appointment record. | Confirm live scheduling capacity, privacy, abuse controls and the branch's public booking link. |
| 3–4 · V1-10 | Scope reviewed against the source and [V1 requirements](V1-OPERATIONS.md). | Separate owner decision for payroll and attendance-device import. |
