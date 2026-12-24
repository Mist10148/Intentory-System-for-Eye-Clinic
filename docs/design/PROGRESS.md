# Redesign progress

Read this first when a session starts or restarts. Update it after every branch. Decisions belong in [DECISIONS.md](DECISIONS.md), and the instructions are in the [brief](PROMPT.md).

## Now

- **Stage:** built, tested and merged into `design_prototype`
- **Current branch:** `design_prototype`
- **Next step:** the owner looks through the app
- **Waiting for the owner:** whether to open a pull request into `main`

## Stages

| Stage | Status | Notes |
| --- | --- | --- |
| Read the docs and commit the waiting docs | Done | Four corrections made |
| List every screen, dialog, printout, export and chart | Done | [Screens](SCREENS.md) and [charts](CHARTS.md) |
| Take before screenshots | Done | 288 images in `.local/`, without New sale when no shift is open |
| Review the current app | Done | Findings below |
| Show three directions | Done | The owner chose A, warm and premium |
| Propose the branch plan | Done | Approved |
| Build | Done | 13 branches, listed below |
| Final checks and handover | Done | Results below |

## Branches

| Branch | What it changes | Checks | Merged into `design_prototype` |
| --- | --- | --- | --- |
| `design/foundation` | Fonts, color and size tokens, one ordered stylesheet, theme set before first paint | Build, screens, offline browser | Yes |
| `design/charts` | Shared chart pieces, display choice | With the next row | Yes |
| `design/dashboard-analytics` | Dashboard, Dates and more figures, Analytics, targets, the two new comparisons | Build, screens (all report checks and dashboard widths) | Yes |
| `design/navigation` | Theme choice, one-row phone header, Sign out under More on phones | Build, screens, offline browser | Yes |
| `design/sales` | New sale, sales records, balances, collections, branch chooser | Build, screens, offline browser | Yes |
| `design/inventory-transfers` | Inventory, item page, prices, movements, transfers | Build, screens | Yes |
| `design/purchasing` | Purchase orders, deliveries, suppliers, reorder queue, payables | Build, screens | Yes |
| `design/patients-exams` | Patient list and record, eye exam, prescriptions, comparison, trends | Build, screens | Yes |
| `design/jobs-shifts` | Job board and detail, shifts, appointments | Build, screens, offline browser | Yes |
| `design/staff-settings` | Staff records, attendance, my attendance, settings, sync queue, activity log | Build, screens, offline browser | Yes |
| `design/signin-booking` | Sign-in, public booking, illustrations | Build, screens | Yes |
| `design/print-exports` | Prescription slip, sale summary, printed pages, PDF and Excel reports | Build, screens (includes the export checks) | Yes |
| `design/polish` | Motion, offline fonts and theme, wording, docs, last fixes | All three suites, every screen at five widths in both themes | Yes |

## Problems and things not verified

### Found in the current app

Measured on the demo data on 2026-12-24.

1. On phones, the eye exam hides axis, add and visual acuity behind sideways scrolling.
2. On phones, Analytics scrolls sideways when its details are open (637 px on a 390 px screen).
3. On phones, a patient's record sits below a long patient list, and its tabs come after the content.
4. The Dashboard compares part of today with all of yesterday.
5. Field borders have 1.2:1 to 1.4:1 contrast. The target is 3:1.
6. Four small texts miss 4.5:1: the empty job column (4.27), a job stage number (3.43), the "Up" label (4.34) and the selected shift row (3.37).
7. Many controls are smaller than 44 px, such as sort buttons, chips and text links.
8. There are 26 font sizes, some below 11 px.
9. Analytics branch lines cross and are hard to follow. Payment colors repeat branch colors.
10. On phones, payment is far below a 40-item list in New sale.

### Not verified yet

- Real phones and tablets, and a screen reader. Screens were checked in a desktop browser set to phone and tablet sizes.
- The states in [Not looked at](SCREENS.md#not-looked-at).
- Supabase. All work used a local throwaway database. Migration 0029 has not been run there.

### Left as they were

- Some text from the server, such as the daily summary alert, still joins facts with dots.
- Some exam field names, such as "Distance · Unaided · OD", still use dots.

## Final results

Run on the last commit of `design/polish`, on 2026-12-25.

| Check | Result |
| --- | --- |
| `check:accounts`, `check:screens`, `check:phase7` | All passed. The last one includes offline sales and backups |
| Every role at 320, 390, 768, 1024 and 1280 px, light and dark | 1,020 screenshots, with no sideways scrolling, page errors or alerts. Two small phone fixes came after and were checked on their own screens |
| Contrast, field borders, labels, headings and 44 px targets | No problems found. All three roles were measured on a phone in light, and the owner on phone and desktop in dark |

| Built files | Before | After |
| --- | --- | --- |
| CSS | 52.75 kB (11.65 kB compressed) | 65.02 kB (about 15.2 kB compressed) |
| JavaScript | 538.59 kB (156.23 kB compressed) | 566.57 kB (164.62 kB compressed) |
| Fonts | 65.3 kB | 92.7 kB |

## Session log

Add a short dated entry each session: what was finished, what failed and what comes next.

- **2026-12-24:** Reviewed the app at phone, tablet and desktop width for every role. Built previews of three directions in `.local/design/preview/`. Text contrast and sideways scrolling were checked on all of them, in light and dark. The owner chose A, warm and premium. The branch plan is written and needs approval.
- **2026-12-25:** Finished all 13 branches. The last look at every screen found small faults, such as prices breaking over two lines on phones and cards that touched. They are fixed. Next is the owner's review.
