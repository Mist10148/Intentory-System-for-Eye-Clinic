# Iloilo launch requirements

The first deployment is for an optometry clinic with multiple locations in Iloilo, Philippines. Show peso amounts, use Asia/Manila business dates, and let clinic staff verify the wording and printed output they will use with patients. Use actual branch legal names, registered addresses and transaction settings during onboarding. These source checks establish product requirements and tasks for clinic validation.

## Patient and clinical records

Health information falls within sensitive personal information under Republic Act No. 10173. The clinic must establish the appropriate basis for processing and protect the data it uses. Identify purposes separately for treatment, dispensing, billing, lab fulfillment, recalls and optional communications. [Data Privacy Act](https://privacy.gov.ph/data-privacy-act/) · [NPC implementing rules](https://privacy.gov.ph/implementing-rules-regulations-data-privacy-act-2012/)

- Have the clinic's privacy lead validate notices, authorized sharing across branches and labs, access review, requests for access/correction, retention and disposition, and incident reporting. Determine applicable NPC registration and notification obligations for the actual clinic.
- Keep clinical notes, prescriptions and general retail reporting under separate access controls. Record access to sensitive records and exports using identifiers and actor metadata. Use synthetic data for demos, tests and support examples.
- Have the clinic approve the minimum information a lab needs and the delivery mechanism. Check contact authorization and preference before reminders. Use neutral wording and avoid medical content in outbound messages by default.
- Record the issuing optometrist and require a clinical grant for finalization. Have the clinic validate professional registration, required prescription fields, signature and amendment practice, use of fitting measurements, validity and follow-up rules. The demo's fixed expiry and copied data are examples. [PRC Board of Optometry](https://www.prc.gov.ph/Pages/PRBv4/Optometryv1.htm) · [Revised Optometry Law](https://www.prc.gov.ph/sites/default/files/Optometry%20-%20Board%20Law_0.PDF)

## External invoicing and app payments

The clinic handles official invoice issuance, numbering, tax remittance and BIR reporting outside the web app. App checkout records sales, discounts, payments, balances and refunds for internal operations. A neutral external document reference can support reconciliation when needed. Label any printed app sale summary as internal.

- Have the clinic’s accountant confirm its external invoicing process and how staff reconcile internal sales and deposits to that process during normal operation and an outage.
- Confirm senior/PWD eligible items and staff verification of number and expiry. Test reconnect and duplicate request handling. Review installments, supplier payables and company/HMO billing with guarantee letter numbers.

## Staff and booking launch checks

- Review the owner's access, masking and logged reveal of government numbers. Confirm which employee identifiers are applicable, which monthly contribution record is required, and how the clinic will protect its personnel scans. Exercise the 60- and 30-day PRC alert schedule. See [staff records](STAFF-RECORDS.md).
- Have the clinic validate acceptable booking fields, public-slot visibility, and checking a guardian's authority for each linked minor. Review dated consent capture and document access with the clinic's privacy lead. See [patient and checkup requirements](PATIENTS-AND-CHECKUPS.md).

## Pilot sign-off evidence

| Owner | Evidence |
| --- | --- |
| Clinic privacy lead | Approved access matrix, operating notices and retention/incident procedures, lab and recall controls demonstrated with synthetic data. |
| Lead optometrist | Reviewed exam, signed prescription, correction and dispensing handoff examples. |
| Accountant / branch manager | Reconciled internal sales and payment records with the clinic’s external process for a normal sale, eyewear deposit, pickup, refund and approved discount. |
| Pilot lead | Verified branch configuration, hardware, restore, access isolation, and end-to-end exam-to-pickup and procure-to-sell scenarios. |
