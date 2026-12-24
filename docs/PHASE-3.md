# Phase 3 clinical records and prescription handoff

Phase 3 implements [P3.1–P3.5](PHASES.md#phase-3--clinical-records-and-prescription-handoff), including the [PDF coverage](ADDITIONAL-FEATURES.md) for profiles, full checkups, comparison, prescription printing and online booking. Use the [local foundation](PHASE-0.md#p04--verify-locally), migrate and seed, and sign in with synthetic accounts.

## Patient and clinical access

1. As Demo Optometrist in Iloilo City, add a patient, complete the profile and record dated consent. Search by name, patient number and birth date. Check that Demo Counter Staff sees contact details and current lens values without diagnoses, findings or remarks. Check that Demo Owner can view the record and exams, cannot write or sign one, and that each view is logged.
2. Give another synthetic optometrist a Pavia assignment. Check that Pavia cannot find the Iloilo City patient before an authorized optometrist grants access under **Overview**. Test direct record access, grant Pavia access, and revoke it. Review the grant history.
3. Create guardian and child examples, then record each child's verified guardian link. Check the guardian's linked profiles. Trigger a duplicate warning, select the survivor, and merge the duplicate by supplying a reason. Confirm its earlier records resolve under the surviving patient.

## Checkups and prescriptions

1. Record the exam fields for three synthetic visits. Validate OD/OS axis, optional measurements, OD/OS/OU diagnoses and total or paired PD. Save a private document on a visit and verify download and export require an optometrist.
2. Compare the visits, including a 0.25 D change and a 0.50 D change. Check the signed differences, inclusive highlight and all-visit trend table. Use **Copy previous values** on a draft, finalize and amend. Review both versions.
3. Issue and print an Rx with the clinician's configured license. Amend the visit and issue another version. Verify the first version still prints its saved values. Use **Send to the counter** and confirm the counter's **Sent by the optometrist** list in New sale shows the canonical patient and exact prescription reference with limited fields. Follow the [Phase 4 walkthrough](PHASE-4.md#counter-and-dispensing-walkthrough) to continue into checkout.
4. Open the **Recalls** tab of a patient who is due and agreed to reminders, and queue one. Verify it is recorded once, and that a patient who did not agree cannot be queued. The app does not send patient reminders yet. The demo only marks one as sent. Live sending requires a clinic-approved provider and configuration.

## Public booking

Publish a future Manila slot from **Appointments**. Open the separate **Public booking** link, select the slot, enter a synthetic contact and confirm. Check that the booking is visible in the assigned branch calendar. A different branch cannot read it. Competing requests for the last space produce one success and a capacity conflict.

## Verification and launch

Run `npm run build` and `npm run check:phase3` on a fresh synthetic database. The test restores a PostgreSQL backup before exercising API checks for all three phases. The clinic must validate permissions and notices, live prescription and recall procedures, document processing and retention, and public-booking controls before accepting real records. [Iloilo launch requirements](ILOILO.md) · [AWS runtime grants](../infra/aws/README.md#sequence)
