# Patients and checkups

Source: Additional Features.pdf, pages 1–2. The requirements below apply to V1. See [PDF coverage](ADDITIONAL-FEATURES.md), [UX/UI](UX-UI.md), and [Phase 3](PHASES.md#phase-3--clinical-records-and-prescription-handoff).

## CL-05 · Shared patient profile

Provide Add, Edit and View for one patient record shared by the cash counter and exam room. Link both the sale and the exam to the same patient ID. A walk-in sale can remain unlinked until a patient is identified. Staff see and edit fields according to their role.

| Group | Fields and behavior |
| --- | --- |
| Identity | Auto-generated patient ID, last, first and middle names, sex, birth date, calculated age, civil status and optional photo. |
| Contact | Mobile number, email, street, barangay, city, province and preferred contact method. |
| Work and lifestyle | Occupation, employer or school, daily screen hours, night driving and sports. Show this context to the optometrist for lens and coating advice. |
| Family and guardian | Emergency contact and linked parent or guardian for each minor. Link family members so an authorized parent can see all their linked children. Check guardian authority and access on each child record. |
| Eye and medical history | Current glasses or contacts, diabetes, hypertension, allergies, medicines, prior eye surgery and family eye history including glaucoma and cataract. |
| Discounts and identification | Senior citizen or PWD ID number and expiry as applicable. Use them at checkout with the clinic-approved eligible items. Confirm item eligibility before launch. |
| Administration | Home branch, how the patient heard about the shop, consent to store personal data with date, and notes. Warn on a similar name and birth date and offer authorized duplicate merge. |
| Profile tabs | **Overview**, **Checkups**, **Prescriptions**, **Orders and payments**, and **Documents**. Documents includes scans and old prescriptions. |

Duplicate warnings appear before creation or a conflicting edit. Show matching identity fields to authorized staff, let them select the surviving record, and retain the two original IDs and merge history for audit. Preserve the prior exam, prescription, sale, order, payment and document references under the canonical patient. Do not automatically join records on a similar name.

The app does this as follows.

- **Warning.** Saving compares people the branch can open. It flags the same or a similar name with the same date of birth, first and last names entered the wrong way round, a swapped day and month, and the same name with the same phone. Accents, spaces and hyphens do not matter. Nothing is saved until staff choose.
- **Merge.** An optometrist or the owner merges two records of the same home branch. A preview shows what each record holds and every detail that differs. Blank details on the kept record are filled in. Allergies, medicines, conditions and notes from both are kept. For other differences staff pick one. If either record changes after the preview, the merge stops for another review.
- **After a merge.** The duplicate stays in the database and its number still finds the kept record. The history shows who merged it, when, why and what moved. The app has no undo, so the confirmation says so.
- **Guardians.** A verified guardian must be at least 18, and two people cannot be each other's guardian. A patient under 18 without one is flagged.
- **Consent.** Each choice is added to a dated history. For a child it needs the name of the parent or guardian who gave it. The wording and the age rule need a privacy officer or lawyer to confirm.
- **Photo.** Counter staff can see the profile photo to confirm identity. Other documents stay with optometrists and the owner, and every opening is logged.
- **Export.** An optometrist or the owner can download everything held about one patient as a spreadsheet or a JSON file. Purchases made at other branches are included only for the owner and the home branch. Each export is logged.

**Acceptance.** Create and edit a profile with each field group, calculate age from birth date, open all five tabs, and use the same ID for checkout and exams. Link two children to an authorized guardian, verify visibility for both, and block access to an unrelated child. Trigger a likely duplicate and merge without losing visits, orders or documents. Verify the cashier receives only the required discount/identity context.

## CL-06 · One checkup record per visit

One visit has one branch and one optometrist. Save all recorded sections as one checkup. Authorized staff can edit a draft. Changes to a finalized record are auditable amendments with author, time and change history.

| Section | Required capture capability |
| --- | --- |
| Visit | Date, branch, optometrist and visit type: new exam, follow-up, contact lens fitting, or frame adjustment. |
| Complaints | Chief complaint in the patient's own words, duration, screen use, and symptom checklist with blur, headache, eye strain, redness, itching, floaters and night glare. |
| Old correction | Current glasses values for OD and OS: sphere, cylinder, axis, add and visual acuity with those glasses. Identify lensometer reading or last prescription as the source, and record the age of the glasses. |
| Visual acuity | Distance and near, unaided, with old correction and best corrected, for OD (right eye), OS (left eye) and OU (both eyes). |
| Refraction | Objective results from autorefractor or retinoscopy, and subjective results, per eye. |
| New correction | OD/OS sphere, cylinder, axis and add, prism when needed, total or monocular PD, progressive segment height and lens type advised. |
| Eye health tests | Eye pressure, pupils, cover test, colour vision, slit-lamp and fundus findings. Each finding is optional and records OD and OS separately. |
| Diagnosis | Pick-list entry plus free text. Tag each entry OD, OS or OU so the two eyes can have different diagnoses. |
| Remarks | Optometrist notes, advice given, ophthalmologist referral, and next exam in 6, 12 or 24 months. |
| Attachments | Photos or scans including fundus image, topography and old prescription. |

Seed the owner-editable diagnosis list with **myopia, hyperopia, astigmatism, presbyopia, anisometropia, amblyopia, strabismus, dry eye, conjunctivitis, pterygium, cataract suspect, glaucoma suspect, diabetic eye changes suspect, keratoconus suspect, and normal**. Preserve the diagnosis recorded on an old exam when the owner renames or retires a list entry.

**Acceptance.** Record each section for a sample visit and save once. Go back to the visit and confirm that all sections, attachment references and eye tags appear together. Record different diagnoses per eye and an OU diagnosis. Leave optional eye health findings blank on a second visit. Amend a finalized visit and inspect the attributed history.

The app does this as follows.

- **Visual acuity** accepts fractions (20/40, 6/12, with +1 or -2), decimals, J and N near notation, CF and HM with an optional distance, LP, NLP, and F&F, CSM or Not testable for patients who cannot read a chart. Spelling is tidied and notation is never converted.
- **Autosave.** Typing is kept on the server a moment after each pause, visible only to the person who typed it, for 30 days. It is not part of the record. Reopening the exam brings it back, and saving clears it. If the exam changed meanwhile, the app asks before using the older entry.
- **Amendments** list which entries changed, with the person, time and reason.
- **Diagnosis.** The app has no suggested diagnoses. Every entry is chosen or typed by the optometrist.

## CL-07 · Comparison, prescription and sale

- Show a side-by-side table with current, previous and older checkups. Show changes per field. For example, OD sphere from −2.50 to −2.75 has a signed change of −0.25 D.
- Highlight applicable diopter changes with magnitude **at or above** the configured threshold. Default to **0.50 D**. Keep field differences visible when they are smaller. Use a text indicator with the visual highlight.
- Accept plano as `PL`, `plano` or `0.00`, and treat a blank cylinder or `DS` as no cylinder. Keep the entry exactly as written. An axis without a cylinder stops the prescription, because the cylinder was probably missed.
- Compare the lens and not its notation. When one visit uses plus cylinder and the other minus, compare both in minus form and say so. Measure axis changes around the half circle, so 175 to 5 is 10 degrees. These rules need confirmation from a licensed optometrist before live use.
- Plot sphere and cylinder for each eye over all visits. Show units, dates and gaps for unrecorded values. Provide the values in a readable table for comparison and children's myopia follow-up.
- Keep **Copy previous values**. Copy to the current draft and validate copied or newly entered values the same way. Keep the prior visit intact.
- Let staff pick any two or three signed exams to compare. The latest three are shown first.
- Print a prescription slip with the issuing optometrist's name and license number. Provide a one-click link from the saved exam to a new sale using the same patient and the authorized prescription handoff. Preserve existing staff permissions when opening checkout.

**Acceptance.** Compare three visits, verify −0.25 D displays without the default highlight and exactly 0.50 D highlights, then modify the threshold and recheck. Show series for both sphere and cylinder on both eyes across all visits. Verify copied values are editable and validated. Print the slip and follow the sale link without losing the patient or prescription reference.

## CL-04 and V1-09 · Reminders and online booking

- **Recall reminders** sit on the patient's **Recalls** tab. An optometrist queues one when the next exam is due within 30 days or the prescription has expired. Only patients who agreed to reminders and chose text or email can be queued, once per due date. The dashboard links to the list of expired prescriptions.
- **Appointments.** Staff open one time or fill a day, close a time, and cancel a booking with a reason. A cancelled place opens again and the booking stays in the calendar.
- **Public booking** shows only branch names and open times. The link can point at one branch. One phone number can hold three upcoming appointments. The app does not limit requests by address, so the host needs a rate limit before the page is public.
