# Product

<!-- impeccable:product-schema 1 -->

This is a short summary for design work. [docs/PRD.md](docs/PRD.md) and [docs/UX-UI.md](docs/UX-UI.md) are the source of truth. If this file disagrees with them, follow them and correct this file.

## Platform

web

## Users

- **Owner:** runs several clinic branches. Checks sales, stock and problems across branches, approves voids and refunds, reviews shift differences, and manages staff access and records. **When the needs of different roles conflict, the owner's needs come first.**
- **Counter staff:** sell, take payments, manage stock, move lab jobs through to pickup and close their own shift at their assigned branches. They mostly use tablets and phones, and sometimes a desktop or laptop.
- **Optometrist:** finds patients, records exams, issues prescriptions and hands them to the counter.
- **Patients and guardians:** book appointments through a public link.

Owner, counter staff and optometrist are the only staff roles. One person can hold more than one role and work at more than one branch.

## Product Purpose

Give a multi-branch optometry clinic in Iloilo, Philippines one place to track stock, move it between branches, sell at the counter, and follow eyewear from exam to pickup.

It succeeds when staff can complete a sale, a transfer receipt and an exam by touch or keyboard, and when stock and payment records stay accurate and traceable, including after an outage.

## Positioning

One connected record from exam to prescription, sale, lab job and pickup, across all branches. Simple cash sales keep working without internet.

## Operating Context

- Philippine pesos (PHP) and Asia/Manila time.
- Each person lands on their own starting screen: Dashboard for the owner, New sale for counter staff, Patients for the optometrist.
- Every write belongs to one branch. "All branches" is for viewing only, and branch context stays visible.
- Products are found by scanner, typed code or search.
- Outages happen. A sale held on the device is clearly different from a posted one.
- The clinic handles official invoices and BIR reporting outside the app. Printed sale summaries are labeled as internal.

## Capabilities and Constraints

- Covers stock, purchasing, transfers, checkout, eyewear jobs, shifts, patients, exams, prescriptions, booking, staff records, alerts and analytics.
- Existing React and TypeScript web app with its own CSS. Colors and fonts live in `web/src/tokens.css`. A few colors are still typed in `app.css`, `report-analytics.tsx` and `clinical-exams.tsx`, and font sizes are set in `app.css`. The redesign moves them into shared tokens.
- At 860 px and below, a bottom tab bar replaces the desktop sidebar.
- Counter staff see current lens values but not diagnoses, test findings or remarks.
- Only the owner opens staff records. Government numbers are masked, and each reveal is logged.
- Dispatch and receipt are separate transfer steps. Made-to-order stock is reserved, then issued at pickup.
- The expected cash amount stays hidden until the cashier submits their count.
- Salary, payroll, full accounting and online selling are outside V1.

**Undecided:** the real clinic name and logo, and the exact device models. Check layouts on real devices before launch.

## Brand Commitments

- "Your Optical Co." and its round lens logo are placeholders. Keep them easy to replace and don't build a design around them.
- The approved mockup, `inventory_context/optical-system-demo.html`, decides which screens exist and how work flows. The look is recorded in [DESIGN.md](DESIGN.md), with the reasons in the [redesign decisions](docs/design/DECISIONS.md).

## Evidence on Hand

- One approved mockup: `inventory_context/optical-system-demo.html`.
- Made-up demo data only. The app isn't yet approved or hosted for real patients.
- There are no testimonials, customer numbers, clinic photos or final brand assets. Don't invent any.

## Product Principles

1. **Put the owner's view first when roles conflict.** Show what needs attention across branches, and link to where it can be fixed.
2. **Design counter work for touch.** Tablet and phone layouts get the same care as desktop.
3. **Never overstate success.** Show clearly whether something is saved, pending, uncertain or posted.
4. **Show only what the role needs.** Protect patient and staff information even when it would be convenient to show it.
5. **Make mistakes hard and corrections traceable.** Name the record affected, confirm posted changes and keep typed work after errors.

## Accessibility & Inclusion

- Meet WCAG 2.2 AA where it applies.
- Aim for 44 by 44 px touch targets on frequent actions, and layouts that work down to 320 px wide.
- Support full keyboard use, visible focus, screen zoom and reduced motion.
- Pair every status color with text or an icon, and give chart values as text too.
