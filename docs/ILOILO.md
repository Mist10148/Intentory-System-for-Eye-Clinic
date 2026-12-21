# Iloilo launch requirements

The first deployment is for an optometry clinic with multiple locations in Iloilo, Philippines. Show peso amounts, use Asia/Manila business dates, and let clinic staff verify the wording and printed output they will use with patients. Use actual branch legal names, registered addresses and transaction settings during onboarding. These source checks establish product requirements and tasks for clinic validation.

## Patient and clinical records

Health information falls within sensitive personal information under Republic Act No. 10173. The clinic must establish the appropriate basis for processing and protect the data it uses. Identify purposes separately for treatment, dispensing, billing, lab fulfillment, recalls and optional communications. [Data Privacy Act](https://privacy.gov.ph/data-privacy-act/) · [NPC implementing rules](https://privacy.gov.ph/implementing-rules-regulations-data-privacy-act-2012/)

- Have the clinic's privacy lead validate notices, authorized sharing across branches and labs, access review, requests for access/correction, retention and disposition, and incident reporting. Determine applicable NPC registration and notification obligations for the actual clinic.
- Keep clinical notes, prescriptions and general retail reporting under separate access controls. Record access to sensitive records and exports using identifiers and actor metadata. Use synthetic data for demos, tests and support examples.
- Have the clinic approve the minimum information a lab needs and the delivery mechanism. Check contact authorization and preference before reminders. Use neutral wording and avoid medical content in outbound messages by default.
- Record the issuing optometrist and require a clinical grant for finalization. Have the clinic validate professional registration, required prescription fields, signature and amendment practice, use of fitting measurements, validity and follow-up rules. The demo's fixed expiry and copied data are examples. [PRC Board of Optometry](https://www.prc.gov.ph/Pages/PRBv4/Optometryv1.htm) · [Revised Optometry Law](https://www.prc.gov.ph/sites/default/files/Optometry%20-%20Board%20Law_0.PDF)

## Invoices and payments

Under the EOPT invoicing regulations, the invoice is the primary sales document for goods and services. A collection or payment receipt can serve as supplementary evidence of payment. Invoice rules depend on taxpayer registration and transaction details. Keep the two document types distinct in the UI and storage. [BIR RR No. 7-2024](https://bir-cdn.bir.gov.ph/BIR/pdf/RR%20No.%207-%202024.pdf) · [BIR RMC No. 77-2024](https://bir-cdn.bir.gov.ph/BIR/pdf/RMC%20No.%2077-2024%20Digest.pdf)

- Validate taxpayer/branch registration, identifiers and serial series, required invoice fields, tax categorization of goods and services, discounts including applicable senior/PWD treatment, and how to handle deposits, settlements, refunds and voids. Use approved settings rather than the demo's fixed tax percentage.
- Confirm with the clinic's accountant and applicable Revenue District Office which approved POS, invoicing or existing issuing process applies. Validate whether the clinic is covered by electronic issuance/reporting and which rules and deadlines apply at go-live. Persist links to the compliance-approved document or adapter response. [BIR RMO No. 24-2023](https://bir-cdn.bir.gov.ph/local/pdf/RMO%20No.%2024-2023%20Digest%20FINAL.pdf) · [2025 BIR revenue regulations](https://www.bir.gov.ph/2025-Revenue-Regulations?label=2025+Revenue+Regulations&to=2025-Revenue-Regulations&type=PAGE) · [2026 BIR circulars](https://www.bir.gov.ph/2026-Revenue-Memorandum-Circulars)
- Verify reprint, outage recovery, correction entries, and duplicate request behavior with the actual counter hardware and invoice workflow. Keep patient and prescription details off tax documents unless the clinic determines a field is required.
- Confirm senior/PWD eligible items and staff verification of number and expiry. Validate the authorized offline sales, payment and invoicing procedures during a branch outage and a reconnect. Review the recording of installments, supplier payables, and company/HMO billing with guarantee letter numbers.

## Staff and booking launch checks

- Review the owner's access, masking and logged reveal of government numbers. Confirm which employee identifiers are applicable, which monthly contribution record is required, and how the clinic will protect its personnel scans. Exercise the 60- and 30-day PRC alert schedule. See [staff records](STAFF-RECORDS.md).
- Have the clinic validate acceptable booking fields, public-slot visibility, and checking a guardian's authority for each linked minor. Review dated consent capture and document access with the clinic's privacy lead. See [patient and checkup requirements](PATIENTS-AND-CHECKUPS.md).

## Pilot sign-off evidence

| Owner | Evidence |
| --- | --- |
| Clinic privacy lead | Approved access matrix, operating notices and retention/incident procedures, lab and recall controls demonstrated with synthetic data. |
| Lead optometrist | Reviewed exam, signed prescription, correction and dispensing handoff examples. |
| Accountant / branch manager | Reviewed invoice and payment proof examples for a normal sale, eyewear deposit and pickup, refund and approved discount. |
| Pilot lead | Verified branch configuration, hardware, restore, access isolation, and end-to-end exam-to-pickup and procure-to-sell scenarios. |
