# UX and UI specification

The interface follows the final white sidebar and navy controls in optical-system-demo.html. Additional clinic workflows use the same forms, status indicators and cards. See the [prototype coverage matrix](TRACEABILITY.md) and [product requirements](PRD.md).

A redesign is planned. This file describes the app as it is today unless a line says planned. See the [redesign decisions](design/DECISIONS.md) for the agreed direction. The mockup keeps deciding which screens exist and how work flows, while the redesign may change the look.

See the [mobile and tablet plan](MOBILE-TABLET.md) for the current layout gaps, device-specific views, accessibility and performance checks.

## App shell

- Desktop uses a persistent sidebar, page header, branch selector and one prominent page action where needed. Use a visible role or account menu, notification bell and New sale shortcut for permitted staff.
- Owner opens Dashboard, counter staff opens Sales, and optometrist opens Patients. Group navigation by work, such as stock and purchasing or patients and jobs. Put active destination and branch context in the header and page title where needed.
- At 860 px and below, use a bottom bar with role-relevant destinations and a More menu for the rest. Keep the branch badge visible. The POS cart summary sits above navigation and opens the order review. Provide room at the bottom for both controls and safe-area insets.
- A branch switch refreshes all totals and filters for that scope. Protect a draft from silent reassignment. All branches is a read scope and writes prompt for a branch where needed. The demo role switch and example-data badge belong in synthetic mode.

## Visual language

| Element | Proposed treatment |
| --- | --- |
| Surfaces | Cool gray page (#F4F6FA), white cards, #E3E8F0 outlines and dark navy text (#18233F). Highlight the current link with #E3EDFF. |
| Typography | Figtree or system sans for body and titles. IBM Plex Mono or monospace/tabular figures for quantities, identifiers and prescription data. Use readable labels on dense rows. |
| Actions | Filled navy (`#101C3D`) for primary action, outlined button for secondary, text link for low-risk navigation. Disabled controls explain the restriction nearby. Destructive confirms identify the affected record. |
| Status | Green for complete/available, amber for low/attention, coral for overdue/failed, blue for progress. Pair colors with text or icons. |
| Layout | Cards and panels group related information. Use an 8 px spacing scale, 12–16 px panel radii, and approximately 44 px touch targets as defaults. Use labels and whitespace to make form groups clear. |
| Charts | Show plotted series with branch names, labeled axes and equivalent tabular values. Give each series a visible key and avoid encoding meaning only in color. |

Planned (UX-02): light and dark themes with a Light, Dark or Match device choice. Light is the default. Printouts and exports stay light.

Validate text and focus contrast in actual states. Use the operating system's reduced-motion preference and avoid animations that delay work.

## Screen specifications

| Surface | Desktop | Narrow and touch behavior |
| --- | --- | --- |
| Dashboard | Sales today, open job orders, low-stock items and expired prescriptions lead into the branch comparison and needs attention. Daily sales, orders in progress and the current Manila-month targets follow. Return from a drilldown to the original dashboard filters. See the [dashboard specification](DASHBOARD.md). | Wrap the cards to two columns and stack panels on phones. Select a chart day by touch, pointer or keyboard, and keep exact values available. |
| Inventory | Owners set selling prices here, from the **Prices** list or on the item. A notice counts missing prices. Stock history opens from an item, from the end of the list and from Transfers. Search above category-filtered branch matrix. Cells show stock and status, selectable low cells open a replenishment workflow. Detailed balances and item routes show per-branch totals and movements. | Use a labeled table scroll region for cross-branch comparison and stacked cards for single-branch detailed balances. Keep item and SKU visible. |
| Catalog / adjustments | Detail and edit dialogs for items and variants, branch/category thresholds, and manual receipt/issue/count. Show available quantity, movement reason and before/after counts. | Use one-column form and a footer that stays visible while scrolling. |
| Supplier / purchase | Branch-scoped supplier cards and editor, orders with status filters, multi-line editor, order detail and delivery history. The payables view links bills to their orders and shows due date, paid and outstanding amounts. | Stack labeled cards and fields. Add and remove lines without losing other entered values. Show ordered, received and remaining units above receipt quantity entry. |
| Transfers | List plus route and line preview. Suggest a stocked source from permitted branches. Show before and after values at each step, dispatch and receipt controls, and linked movements in the timeline. | Stack item, route, quantities and preview. Confirm actions show branch, units and stock effect. Destination staff record a mismatch for owner review. The owner enters confirmed counts and a resolution reason. |
| Sales | **Sent by the optometrist** lists patients whose prescription was sent in the past 14 days and who have not bought anything since. Choosing one fills in the customer and prescription. Scan/typed code, categories, branch availability, and an order panel with optional prescriber handoff and fulfillment choice per line. Review payment and show issued or reserved items on the internal sale summary. Sales, collections and balances use separate filters and records. | One-column product list and persistent cart summary. Move focus to order review on request. Keep due now, change and balance visible. Keep the cart and original retry reference after uncertain outcomes. |
| Patients | Search by name, phone, ID or birth date at the active branch, 25 at a time with the total shown. The summary shows contact details, current lenses, visits and the open order. Counter staff see the lens values without findings, and the owner sees the record without exam actions. Optometrists see the visit history, prescription and recall views. A home-branch optometrist can grant or revoke access for a specific patient and branch. Counter staff see the identity and eligibility view. | List opens a detail route with predictable back navigation. Profile sections, visit fields and historical values stack on small screens. |
| Eye exams | Confirm patient and prior Rx, editable right/left refraction rows with previous values, recommendations and next-exam choices. Show confirmation, view record and start sale/handoff. | Stack eye sections with visible field labels and previous values, numeric input modes where appropriate. Focus the first invalid field and keep entered values. |
| Jobs | Searchable queue and status board for Ordered/Reserved, At lab, Ready, Collected and Cancelled. Ready and overdue counts filter the list. Authorized staff see production measurements, component status and the attributed timeline in detail. | Use a compact status filter and stacked rows. Open the job in a full-width detail on phones and narrow tablets. Show the promised date, balance, and valid next actions with text labels. |
| Settings | Last item under More. Everyone has the sync queue here. The owner also has branches, discounts with tax and billing accounts, diagnoses and licenses, staff sign-in when online accounts are used, and the activity log. The header links to the sync queue while sales are waiting. | Section buttons wrap above the content. |
| Activity log | Owner only, a section of Settings. Each entry says what changed, the old and new value, who changed it, the branch and the Manila time. Filter by area and date, with paging. | The table scrolls inside its own region. |
| My attendance | Everyone, under More. Clock in, clock out and see recent days. Corrections are made by the owner. | One column with the clock button first. |
| Offline devices | Owner only, inside Settings > Sync queue. Lists each prepared device with its person and branch, and a stop action that asks for confirmation. | Stacked rows with the stop action on each. |
| Shifts | A separate shift workspace shows the current cashier and period. Show pending cash from this device for the original shift and link to its queue. Reveal expected cash, variance and tender drilldown after submission. The owner gets a queue of unreconciled variances. | Single column with a large count control and a queue link while sales need attention. Show the selected closed shift and review note after submission. |
| Analytics | Period buttons and branch filters apply to the whole report. Toggle individual branch lines in the revenue chart without changing the report scope. Show separate net sales and collections trends with clock context, branch comparison, job and shift tables, category and product results, and payment mix. PDF and Excel export the displayed snapshot. | Stack panels, preserve current filters and provide tabular chart values and accessible export actions. Keep at least one branch selected and restrict horizontal scrolling to the table region. |
| Stock history / branches | Filterable chronological table with signed quantities and references, branch cards and add/edit dialogs. | Ledger cards expose quantities and links with visible labels. Branch detail preserves the selected view and permission scope. |

## Interaction and accessibility

- Cover loading, empty, filtered empty, unavailable, forbidden, stale data, validation and failed submission on every data view. Explain what the user can do next. Preserve input after recoverable failures.
- Dialogs have headings, explicit close/cancel actions, focus containment and focus restoration to the trigger. Escape closes reversible dialogs when there are no pending saves. After navigation, focus the view heading. Compare this to the mockup's keyboard patterns.
- Use contextual confirmation for receipts, dispatch, cash submission, payment, pickup and other posted changes. Keep a disabled or pending submit visible while processing. On uncertain outcome, tell the operator which operation is being checked before retrying.
- Keep undo for cart removal and other draft edits. After posting, link to the transaction and the authorized correction workflow. Job move-back follows transition rules in the [technical design](ARCHITECTURE.md).
- Use live status for scan results and saved operations and alerts for blocked attempts. Render persistent messages for issues that require action. Keep field-level labels, errors, table headers, active filter state, keyboard access, and readable charts as acceptance checks.
- Validate at 360 px, 768 px and a desktop viewport, with zoom, touch and keyboard. Check branch switching, open/close dialog focus, lengthy patient and SKU names, sticky cart layout and stale stock UI.

## Additional Features screens

Use the [PDF coverage index](ADDITIONAL-FEATURES.md) for field-level requirements. Extend the mockup's patient split view, exam refraction panel, sticky sale summary and lab queue using these patterns.

| Workflow | Interface and interaction |
| --- | --- |
| Shared profile | Add/Edit/View, with **Overview**, **Checkups**, **Prescriptions**, **Orders and payments**, and **Documents** tabs. Group fields on edit, show age beside DOB and dates beside consent and ID expiry. Offer search/link for guardian and each child. Show a duplicate warning with side-by-side identity and explicit confirmation before merging. Keep medical history out of the cashier work surface. |
| Full checkup | Show patient, branch, clinician and visit type above the ten exam sections. Keep the OD/OS refraction layout and use labeled OD/OS/OU grids for acuity. Permit blank optional tests, show diagnosis eye tags and allow an attachment preview with file permissions. Show the amendment action and history on finalized visits. |
| Exam comparison and slip | Display current, previous and older exams in a scrollable table with field labels and signed changes. On narrow displays keep the selected field and active exams in view. Highlight changes at or above the threshold using text and color. Provide per-eye sphere/cylinder charts with tabular values. Keep Copy previous values, Print prescription and the one-click New sale action on saved exams as appropriate. |
| Staff register | Owner navigation opens a branch-filterable staff table with red flags for missing numbers, expired documents, current unpaid contributions and expiring license. Detail groups profile, numbers, contributions, documents, license, attendance, performance and notes. Reveal on demand with clear masking state. Show the reminder lead time and next action in license information. |
| Offline POS | Keep product, cart, branch and connection visible. Show a pending sale only after the device saves it. Show the original shift and operation in the sync queue, with a link to the posted sale when authorized. Official invoicing and BIR reporting use the clinic’s external process. |
| Purchase and job detail | Put reorder-to-PO on the suggestion row, and show supplier payable due date, paid and outstanding on review. Show lab, supplier, expected date, days at lab, remakes and warranty alongside the job timeline. |
| Balances, company and loyalty | Show deposit, installments, aging filters and payments in checkout and Orders and payments. Capture company/HMO payer plus guarantee letter number. Display points or referral discount and linked family context only where authorized. |
| Dashboard and owner alerts | Show attention links first, then financial and operational cards, job progression and monthly targets. Links preserve applicable dates, branch and exception scope. Owners open supported workflow records from the alert inbox and can inspect delivery state and failed attempts. |
| Appointments | Public mobile-first booking link offers slot selection and confirmation. Internal calendar shows the booking with branch and scheduling details under staff authorization. Show capacity conflicts and return to slot selection. |

## Demo alignment and accounts

The final styles of [optical-system-demo](../inventory_context/optical-system-demo.html) govern shared screens. Use its white rail, blue selection, navy actions and sticky branch bar. At 860 px use bottom tabs and More for additional destinations. Preserve branch identity and connection status. The signed-in account replaces the simulated role switch.

Use a centered card with labeled fields for sign-in, registration and recovery. Each password starts hidden and has an independent Show or Hide action. A pending applicant sees the next step without clinic data. Owners review applicants and invite by email in Access management. Offer both a reset link and a code. Explain expired credentials and return to sign-in after success.

## Screen comparison

Follow the [nine-screen checklist](../tasks.md#p87--side-by-side-screen-review) for desktop and phone review. Reports use the selected branches and posted pesos. Show low positions with item and branch, and put the four sales breakdowns immediately below the trend. Keep detailed balances and catalog controls available from Inventory.

The transfer preview shows available units at both ends. Save a draft, dispatch and receive separately. The job board combines permitted queues in the all-branches view. Each ticket opens in its own branch. An action button selects a transition for review. Show the lab when patient names are unavailable. Keep list view, search and state filters under Search and filters.

Keep the directory order and the search text when a patient is chosen. Use separate patient and eye-exam destinations, retaining the active patient when entering Eye exams. Put right and left eye readings first. Show the previous finalized values beneath each input. Expand Complete visit record for encounter history, diagnoses and other measurements. The current prescription has a lens diagram, detailed values, printable slip and sales handoff.

Walk-in cash remains available offline on prepared devices. A card or e-wallet choice starts the online payment review. Offer a half deposit for made-to-order components after the quote. Keep the drawer count blind until close and list sales, noncash receipts and refund counts alongside it.

## Shared pieces

- Colours, status pairs and type live in `web/src/tokens.css`. Screen styles use those names and add no colours of their own.
- `confirmAction` in `web/src/dialog.tsx` asks before typed work is lost or an action cannot be taken back. The safe choice comes first, Escape means the safe choice, and focus returns to the control that opened it. Do not use the browser's own `alert` or `confirm`.
- `Pager` shows which rows are on screen and how many exist, so a long list is never cut off without saying so.
- `RequestMessage` covers loading and errors. When the server cannot be reached it says so and tells the person what to do.
- Forms check each field and place the message under it, move focus to the first problem and keep everything typed when saving fails.

### Patient form differences from the demo

- The demo has one full-name box. The app keeps first and last names apart because Filipino surnames can be several words and duplicate checks depend on the surname.
- Date of birth is required, because duplicate warnings, senior eligibility and guardian rules use it.
- The notes hint leaves out allergies. Counter staff can read these notes, and allergies belong in the medical history.

### Dashboard

- First view: sales today, open job orders, low-stock items and expired prescriptions, then branches today, needs attention, the sales line, orders in progress and monthly targets.
- Planned: date choices, snapshot and period cards, stock health, the reorder queue, transfer status, item movement and the Display choice return under **Dates and more figures**. It starts closed below the first view, and the page remembers whether it is open for that browser session. See the [definitions](DASHBOARD.md#dates-and-more-figures-planned).
- Each notice opens the place to act on it. A low item opens a transfer with the item and destination filled in, a late job opens that job, and the recall notice opens the expired-prescription list.
- An owner with a counter assignment also gets **New sale** and **Sales**. The demo owner has one at every branch.

### New sale

- One screen covers walk-in cash and customer sales. The customer card shows the patient number and newest lens values, or **Walk-in customer**.
- Adding lenses for a customer whose current prescription was handed to this branch makes the lenses and frame a job order. **Make to order** can be cleared on each line. Lab and promised date start from the last job and one week ahead.
- Payment terms are full, 50% deposit or another amount. Billing to an account, discounts and document numbers sit under **Discount, billing and notes**.
- The server works out discounts, tax and the amount due. The screen never completes a customer sale on its own estimate.
- An empty cash field means the exact amount was received. Card and e-wallet payments need a reference.
- After a sale the summary stays with **Start a new sale** and **Open receipt**. A sale saved on the device says so and links to the sync queue.
- Differences from the demo: cash received, payment reference, lab, promised date and **Make to order** are added. The customer list is a search box because there are thousands of patients. The tax line shows only when a rate is set.

### Inventory and transfers

- The inventory line above the title counts products and the branch items at or below their reorder level. Every column except **Reorder at** sorts, and long catalogs show 50 products a page.
- Categories, detailed balances and product entry sit under one disclosure below the table.
- **Transfer stock** creates and dispatches in one step. Stock leaves the source at once and reaches the destination only when that branch confirms the count. The demo moved both at once, which the stock ledger rules do not allow.
- **Save as a draft to send later** and **Send several items or add a note** keep the longer flow. Recent movements shows transfers and stock received, with **Confirm receipt** for shipments on the way to a branch the person manages. **See all transfers** is paged and filtered on the server.

### Job orders and close shift

- The board has **Ordered**, **At the lab**, **Ready for pickup** and **Collected today**, oldest first. A card shows the patient, items, branch, promised date and balance. Five or more days at the lab, or a passed promised date, shows a red label.
- **Send to lab** and **Mark ready** work from the card. **Hand over** asks first because it issues the stock. A card with a balance opens the payment step instead. Moving a job back asks for a reason.
- A collected job cannot be undone from the board, unlike the demo, because its stock has been issued. The owner corrects it from the sale.
- Search covers job number, patient and lab. **Past jobs** pages through collected and cancelled jobs.
- Close shift hides the expected cash until the count is in, then shows whether it matches or how much it is short or over. The owner reviews any difference.
- Sales, collections, balances, handoffs and shifts are paged by the server and say how many records there are.

### Analytics

- The owner picks 7 days, 30 days or 12 months. Four cards show revenue, sales, average sale and eye exams, each with its change on the earlier period. That is the same number of days just before, or the same dates a year earlier for 12 months.
- The chart draws one line per branch, and the branch buttons hide or show lines. Tables give the same values as text.
- Branch performance, revenue by category, top products and how customers pay sit below. Custom dates, branch choice, definitions and every table are under **Dates, branches and all figures**.
- **Export report** offers PDF or Excel with exactly the figures on screen.

### Eye exam

- The form shows the patient and the status of their prescription, then refraction with the previous values under each column. **Copy previous values** fills the new correction.
- Sphere, cylinder and add take a number or PL. A cylinder needs an axis from 1 to 180. A wrong entry is highlighted in place.
- **Save exam** keeps a draft. **Sign and issue prescription** signs it and issues the prescription in one step, or does neither if something is missing. The date defaults to two years and can be changed. This extra step differs from the demo because a prescription needs the optometrist's signature.
- After signing, the optometrist can start a sale with the prescription or go back to the patient record.
