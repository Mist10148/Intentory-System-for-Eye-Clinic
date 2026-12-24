# Redesign decisions

This file records what has been decided for the redesign and why. Read it before design work and add to it when something is decided. The full instructions are in the [brief](PROMPT.md), and finished work is in the [progress log](PROGRESS.md).

## How to use this file

- Add one row per decision, with the next number.
- Don't rewrite an old decision. Add a new row and set the old one to "Replaced by D-xx".
- Under **Decided by**, write "Owner" only for something the project owner said. Write "Claude" for choices made during the work.

## Agreed

| No. | Date | Decision | Reason or detail | Decided by | Status |
| --- | --- | --- | --- | --- | --- |
| D-01 | 2026-12-24 | Redesign every screen for every role, not only the main ones. | The app should feel like one product. | Owner | Active |
| D-02 | 2026-12-24 | Make it a clear upgrade that is still recognizably the same app. | Staff keep the workflow and menu they know. | Owner | Active |
| D-03 | 2026-12-24 | Preview three moods: warm and premium, crisp and data-focused, and fresh and friendly. | The owner picks one after seeing them on real screens. | Owner | Active |
| D-04 | 2026-12-24 | Any new color palette is allowed. | Status colors must stay clear, and colors never carry meaning alone. | Owner | Active |
| D-05 | 2026-12-24 | Corners and card depth may differ in each preview. | They are chosen together with the direction. | Owner | Active |
| D-06 | 2026-12-24 | Add dark mode. Light is the default, with a Light, Dark or Match device choice saved on the device. | [UX-02](../PRD.md#requirements) | Owner | Active |
| D-07 | 2026-12-24 | New free fonts are allowed if the app serves them itself. | No outside font service. | Owner | Active |
| D-08 | 2026-12-24 | Add richer motion and chart animation. | Turned off for people who prefer reduced motion. It must never delay work. | Owner | Active |
| D-09 | 2026-12-24 | Add simple original illustrations for empty screens and sign-in. | No stock photos and no invented people or clinics. | Owner | Active |
| D-10 | 2026-12-24 | Bring back the removed dashboard parts in a closed **Dates and more figures** section. | The first view stays short. See the [definitions](../DASHBOARD.md#dates-and-more-figures). | Owner | Active |
| D-11 | 2026-12-24 | Bring back the Display choice: Automatic or Reduced. | Helps slow devices. | Owner | Active |
| D-12 | 2026-12-24 | The API may change only to supply the recovered dashboard figures. The database does not change. | The earlier queries used tables that still exist. | Owner approved the recovery; Claude set the limit | Active |
| D-13 | 2026-12-24 | The owner's needs come first when roles conflict. Counter staff mostly use tablets and phones. | From the [product summary](../../PRODUCT.md). | Owner | Active |
| D-14 | 2026-12-24 | "Your Optical Co." and its logo are placeholders. | Keep them easy to replace. | Owner | Active |
| D-15 | 2026-12-24 | Avoid the generic AI look, crowded old ERPs, cold hospital software and playful consumer apps. | "Fresh and friendly" must stay professional. | Owner | Active |
| D-16 | 2026-12-24 | Keep the two-lens spectacle prescription drawing, or make it even better. | It must stay recognizable as a pair of glasses and keep every value and label. | Owner | Active |
| D-17 | 2026-12-24 | The finished redesign stays on `design_prototype`. `main` does not change. | Merging into `main` needs a separate request from the owner. | Owner | Active |
| D-18 | 2026-12-24 | The lens drawing lives in `LensPair` in `web/src/clinical-patients.tsx`. The exam screens reuse it. | The brief names `clinical-exams.tsx`, but the shared component is in the patients file. | Claude | Active |
| D-19 | 2026-12-24 | Use `AUTH_MODE=demo` only for the local app that is opened in a browser. Every other local command uses `disabled`. | The three demo accounts exist only in demo mode, and the API allows it only on this computer. | Owner approved the plan; Claude proposed it | Active |
| D-20 | 2026-12-24 | Build the three previews from the owner's three moods, without the `impeccable` random concept picker. | The moods were already the owner's decision. | Claude | Active |
| D-21 | 2026-12-24 | Give payment types one color in three shades, separate from branch colors. | Payment colors now repeat branch colors, which suggests a link that isn't there. | Claude | Active |
| D-22 | 2026-12-24 | Build direction A, warm and premium. | Chosen from three previews. Claude had recommended B. | Owner | Active |
| D-23 | 2026-12-24 | Follow the [branch plan](BRANCH-PLAN.md), including the theme choice in the More menu and the button sizes. | Approved after direction A was chosen. | Owner | Active |
| D-24 | 2026-12-24 | Add the previous period line and "sales by this time yesterday". | Read-only report changes. No database change. This widens D-12. | Owner | Active |
| D-25 | 2026-12-24 | Use Hanken Grotesk for text and numbers, and Ysabeau Office for headings. | Both use the Open Font License. The old code font is gone, because Hanken Grotesk lines up numbers well. | Claude | Active |
| D-26 | 2026-12-24 | Rewrite `app.css` as one ordered file, with eight text sizes and all colors in `tokens.css`. | The old file had layers that overrode each other and 26 font sizes. | Claude | Active |
| D-27 | 2026-12-24 | Use the dark theme on screens only. | Printouts stay light without extra rules. | Claude | Active |
| D-28 | 2026-12-24 | Dashboard and Analytics were built before the menu | The chart pieces could only be tested inside real screens | Claude | Active |
| D-29 | 2026-12-24 | On phones, Sign out and New sale leave the header | Sign out is in More, and the Sales tab opens a new sale. The branch, connection, demo label and alerts stay in one row | Claude | Active |
| D-30 | 2026-12-24 | New sale on phones has two steps | Eight products show first, then the order and payment. Scanning, search and Show all still reach every product | Claude | Active |
| D-31 | 2026-12-24 | Dates read like 24 Dec 2026, 3:43 PM everywhere | Two styles were mixed before | Claude | Active |
| D-32 | 2026-12-24 | On phones each stock item is a small card with a Sort by menu | The table needed sideways scrolling, and only one branch was visible | Claude | Active |
| D-33 | 2026-12-24 | Stock bars use each item's own scale | One shared scale made small reorder levels impossible to read | Claude | Active |
| D-34 | 2026-12-24 | Purchase orders show a short reference | The long internal id helped nobody read the screen | Claude | Active |
| D-35 | 2026-12-24 | On phones an open patient record takes the whole screen | A Back to patients link and the search box stay available | Claude | Active |
| D-36 | 2026-12-24 | The lens drawing marks the axis on the rim | It shows the recorded axis at its real angle, with the numbers unchanged | Claude | Active |
| D-37 | 2026-12-24 | Eye trends use one chart for sphere and one for cylinder | Four lines in one chart were hard to tell apart | Claude | Active |
| D-38 | 2026-12-24 | Job cards put the number on a strip across the top | A side strip left too little room for names and buttons | Claude | Active |
| D-39 | 2026-12-24 | Cash differences say short or over, with a small chart | Plus and minus signs were easy to misread | Claude | Active |
| D-40 | 2026-12-24 | On phones the job board has buttons that jump to each stage | Four long lists were hard to scroll | Claude | Active |
| D-41 | 2026-12-24 | Attendance has a month view above the daily table | Late and missing days are easier to spot than in a long list | Claude | Active |
| D-42 | 2026-12-24 | Missing numbers and this month's unpaid contributions are amber | Red now means expired or overdue only | Claude | Active |
| D-43 | 2026-12-24 | Staff and log tables turn into labelled lists on phones | They needed sideways scrolling before | Claude | Active |
| D-44 | 2026-12-24 | Booking times are buttons grouped by day | The old list of every time in one menu was hard to use on a phone. The first day is open | Claude | Active |
| D-45 | 2026-12-24 | Illustrations are three original drawings made of theme colors | They follow light and dark and add no image files to download | Claude | Active |
| D-46 | 2026-12-24 | The printed prescription starts a new row for each eye | Right and left values ran together, which is easy to misread | Claude | Active |
| D-47 | 2026-12-24 | Slips and sale summaries print alone on one page | The prescription used to print a second, blank page | Claude | Active |

The current [DESIGN.md](../../DESIGN.md) records the look before the redesign. It is a reference, not a rule. Replace it once a direction is chosen.

## Still open

| Question | Needed before | Answer |
| --- | --- | --- |
| Which of the three directions? | Building shared styles | A, warm and premium (D-22) |
| Is the [branch plan](BRANCH-PLAN.md) approved? | Building shared styles | Yes (D-23) |
| Where does the Light, Dark or Match device choice go? | Navigation work | The More menu (D-23) |
| Does any chart need data the API doesn't have? | Chart work | Two [suggestions](CHARTS.md#data-added-for-the-redesign) were approved (D-24) |
