Redesign this web app so it looks and feels clearly better on every screen, for every role, on desktop, tablet and phone. Give special care to the statistics: charts, graphs, KPI cards and other visuals. All work ends up in a branch called `design_prototype`. Do not commit to, merge into or push `main`.

Work in my main project folder, not a new worktree. My redesign docs are uncommitted and exist only there.

## 1. Read first
- docs/design/PROGRESS.md, then docs/design/DECISIONS.md. If PROGRESS.md shows earlier work, continue from there.
- AGENTS.md, README.md, docs/PRD.md (especially the scope rule), docs/UX-UI.md, docs/DASHBOARD.md, docs/ADDITIONAL-FEATURES.md, docs/TRACEABILITY.md, docs/STAFF-GUIDE.md, docs/MOBILE-TABLET.md, docs/RUNNING.md
- PRODUCT.md, and DESIGN.md with .impeccable/design.json. DESIGN.md records the old look; it is a reference, not a rule.
- inventory_context/optical-system-demo.html (the mockup)
- web/src/tokens.css, web/src/app.css, web/src/workspace.tsx, then the other screens in web/src
- For charts: web/src/dashboard.tsx, web/src/report-analytics.tsx, web/src/report-performance.tsx, the refraction chart in web/src/clinical-exams.tsx, and the API code that supplies their numbers

First step: create `design_prototype` from the latest `main` and carry my uncommitted docs over. Check them against the code, fix mistakes, show me a short summary of the fixes, and commit them there.

## 2. Keep these files as you work
All in docs/design/, committed with the work:
- DECISIONS.md: every decision, why, and who made it. Never mark something as my decision unless I said it.
- PROGRESS.md: current stage, branches, check results, problems and next step. Update it after every branch and before every stop.
- SCREENS.md: you create it. List every screen, dialog, printout and export, with its roles, its branch and whether it's checked in light and dark.
- CHARTS.md: you create it. List every number and chart (see section 6).
Write them in plain, simple English. Don't ask me anything these files, PRODUCT.md or this prompt already answer.

## 3. What must stay the same
- This is a design change. Don't add or remove features, except the approved additions in section 4. V1 is defined by the scope rule in docs/PRD.md. Don't bring back anything still listed under "Removed from V1".
- The mockup decides which screens exist and how work flows. It no longer decides the look.
- Keep the menu structure: 9 main items for the owner, with the rest under More. Settings keeps its sections: Branches; Discounts, tax and accounts; Diagnoses and licenses; Staff sign-in; Sync queue; Activity log. Staff who aren't owners see only Sync queue. If you think the menu should change, suggest it, don't just do it.
- Keep every role's permissions, offline sales, the hidden expected cash, masked government numbers, and all stock and payment rules.
- Keep the database unchanged. The API may change only to supply the recovered dashboard figures in section 4. For anything else, ask first.
- Keep the spectacle prescription drawing: two round lenses joined by a bridge, right eye (OD) and left eye (OS), with the sphere large, then cylinder × axis, then near add. I like it. You may make it better, but it must stay recognizable as a pair of glasses, keep every value and label, and stay easy to read on phones and in dark mode. Include it in the Patients preview of every direction. The code is in web/src/clinical-exams.tsx and the `.lenses` styles in web/src/app.css.
- "Your Optical Co." and its logo are placeholders. Keep them easy to replace. Never invent customer numbers, reviews, photos or clinics.

## 4. Approved additions
1. Dashboard section "Dates and more figures": closed by default, below the first view. It has date choices, snapshot and period cards, stock health, reorder queue, transfer status, item movement, and a Display choice (Automatic or Reduced). Follow the definitions in docs/DASHBOARD.md. The old code is in commits 05acca3, 6109666, ea3c95b and df896d5. Fit it to the current code; don't revert those commits whole. Bring back their useful tests too.
2. Light and dark themes: everyone starts in light. Each person can choose Light, Dark or Match device, saved on that device. Avoid a flash of the wrong theme on load. Printouts and exports stay light.
3. New fonts: free, open-license and served by the app itself. Record the license.
4. Richer motion and chart animation: purposeful and quick. Turn it off for reduced motion and in Reduced display. It must never delay work.
5. Illustrations: simple, original SVG drawings for empty screens and sign-in, working in both themes.

## 5. Use my skills
First check which skills are installed. Load each one when you reach its step. Skip one only if it doesn't fit or isn't installed, and tell me why. If two skills repeat a step, do it once. If they disagree, follow my decisions and the project docs first, then `dataviz` for charts and `impeccable` for the rest.
1. `design-critique`, `accessibility-review` and `impeccable` (critique, audit): review the current app in the running app, not only in code.
2. `impeccable` (shape) and `frontend-design`: plan the new directions.
3. `design-system` and `impeccable` (extract, document): tokens, themes, shared components and states, before any screens.
4. `dataviz`: load it BEFORE writing any chart, KPI card, meter or sparkline, or choosing chart colors. Run its color check for light and dark.
5. Data plugin: use only its advice on choosing charts and `validate-data` for checking numbers. It makes Python charts and separate web pages, so don't build the app's charts with it. Use a Dashboard Design plugin only if it's installed.
6. `impeccable` (layout, typeset, colorize, distill, bolder or quieter where needed): redesign the screens.
7. `ux-copy` and `impeccable` (clarify, onboard, harden): labels, errors, empty, loading and offline states.
8. `impeccable` (adapt, animate, delight): phone and tablet layouts, motion and illustrations.
9. `impeccable` (optimize, polish), then `accessibility-review` again: final pass.
10. `simplify` and `code-review`: clean up and check the code before the final merge.
Also follow the project skills in .agents/skills (optical-inventory, optical-dispensing, prototype-traceability) when you touch those screens. Use Figma only if it's connected; don't wait for it.

## 6. Charts and statistics
In CHARTS.md, list every number and chart: the screen, the question it answers, where the data comes from, its current form and the form you recommend. Show me this table with the design directions.

Pick each chart by the question it answers. Consider these, and use only the ones that fit:
- Sales and collections over time: line or area chart, with the previous period when the data exists
- Branch comparison: sorted bars; small multiples when lines would overlap
- Revenue by category and top products: horizontal bars
- Payment mix and branch share: donut or pie, only for a few parts of one whole, with the value and percent written beside each. Use bars when there are many or similar-sized parts
- Monthly targets: progress bar or bullet chart showing actual against target
- Orders in progress: a pipeline or stage chart by job status
- Job aging: grouped bars by age
- Shift differences: bars going over and under zero
- Stock health: one stacked bar or short bars for out, low and above reorder
- Reorder queue and Inventory: compact level bars showing available against the reorder point
- Item movement: horizontal bars for most issued, and a plain list for items with no movement
- KPI cards: main number, change from the previous period, and a sparkline where real history exists
- Patient eye history: right and left eye over time, clearly told apart
- Heatmaps, gauges or other special charts only when they are easier to read than a simple one

Rules for every chart:
- Use real data from the app only. Never fake numbers, trends or targets. If a chart needs data the API doesn't return, list it as a suggestion and ask me.
- Don't change how a number is calculated. Check that each chart matches its table, its Excel or PDF export and the definitions in docs/DASHBOARD.md.
- Label units, dates, branch and period. Use pesos and Manila time. Bars start at zero. No 3D, no two different scales on one chart.
- Each branch and category keeps the same color on every screen. Never depend on color alone.
- Show exact values on hover, tap and keyboard focus, and give a text or table version of every chart.
- Where the app already has a matching page or filter, let the chart open it.
- Design the loading, empty, one-data-point, negative, very large number, error and "data may be old" states.
- Charts must be readable at 320 px wide. Simplify them for phones instead of only shrinking them.
- The app draws its own SVG charts and has no chart library. Build shared chart components in React and SVG first. If a library would really be better, compare the options and size, then ask me before adding it.
- Don't add usage tracking or outside analytics services. "Telemetry" here means showing the clinic's own numbers well.

## 7. Plan and show me before building
- Before any design change, take "before" screenshots of every screen for each role at 390, 768 and 1280 px, using the demo data. Keep screenshots and previews in .local/, out of git.
- Give me the main problems you found, ranked, with screenshots.
- Show me three clearly different directions as real rendered previews:
  A. Warm and premium: like a modern eyewear shop, with soft neutrals, rich accents and elegant type
  B. Crisp and data-focused: like a sharp finance tool, with strong numbers, clean charts and tight alignment
  C. Fresh and friendly: brighter, open and welcoming, with more color and larger controls, but still professional
- Use Dashboard (with "Dates and more figures" open and closed), Analytics, New sale and Patients, at desktop and phone width. Include the charts. Show the Dashboard in dark mode too.
- Each direction has its own palette, fonts, corners and depth. All of them are a clear upgrade that is still recognizably the same app: same menu, same workflow, similar places for things.
- Say which one you recommend and why. I may mix parts of them.
- STOP and wait for me to pick. Then give me a short plan of the branches and what each one changes, and STOP for my approval.
- After that, keep going without asking about small things. Record your choices in DECISIONS.md.

## 8. Design goals
- Owner: see what needs attention across branches within seconds. The owner's needs come first when roles conflict.
- Counter staff: complete a sale fast by touch, scanner or keyboard, mostly on tablets and phones.
- Optometrist: record an exam with less scrolling and clear right and left eye fields.
- Every screen should feel like one product: same spacing, type, buttons, tables, forms, charts and messages.
- Avoid the generic AI look, crowded old ERPs, cold hospital software and playful consumer apps. Avoid effects that slow down real work.
- WCAG 2.2 AA in both themes, 44 px touch targets on frequent actions, no sideways page scrolling down to 320 px, full keyboard use, and status never shown by color alone.
- Fix these known problems: more than 20 font sizes, input borders with only about 1.4:1 contrast, muted text on the job board at 4.3:1, and colors typed outside tokens.css.
- Write plain, simple wording that clinic staff understand.

## 9. Branches and commits
- Make one topic branch per area from the current `design_prototype`, named `design/...`. Suggested: design/foundation, design/charts, design/navigation, design/dashboard-analytics, design/sales, design/inventory-transfers, design/purchasing, design/patients-exams, design/jobs-shifts, design/staff-settings, design/signin-booking, design/print-exports, design/polish. Don't name them `design_prototype/...`, because git can't have both.
- While you work, compare SCREENS.md with the branches. If a screen has no branch, add it to a fitting branch or make a new one. Don't leave out sign-in and access requests, public booking, Appointments, Purchasing, Sales and balances, Targets and commissions, Owner alerts, Staff records, My attendance, all six Settings sections, the prescription slip, the sale summary, and the PDF and Excel exports.
- Make many small, focused commits with clear messages. Keep code, tests and docs in separate commits where it makes sense.
- Test each topic branch, then merge it into `design_prototype` with `--no-ff` before starting the next.
- NO co-author lines and no "Generated with" lines in any commit, merge or description.
- Push all topic branches and `design_prototype` when done. Do not merge into `main` and do not open a pull request unless I say so.

## 10. Safety
- My `.env` points at a REMOTE Supabase database and Supabase sign-in. Never migrate, seed, test or run the app against it, and never edit `.env`.
- For every local command, set these in the shell so they override `.env`: a loopback DATABASE_URL to a throwaway local Postgres, DB_TLS=false, AUTH_MODE=disabled, APP_ENV=local, and free ports. Confirm the database host is 127.0.0.1 before you migrate, seed, test or start the API. Use synthetic data only.
- Migration 0029 has not been run on Supabase. Leave that to me.
- Never print or commit secrets.
- Don't stop programs or databases that you didn't start. Clean up the ones you did.
- Ask before adding any new package or paid service.

## 11. Testing
- For each branch: run `npm run build` and the related checks. On the final `design_prototype`: `npm run check:phase7`, `npm run check:screens` and `npm run check:accounts`.
- If a check fails because the design changed on purpose, update the check without weakening what it protects.
- Test charts with normal, empty, single-day, negative and very large values, and compare their numbers with the API results.
- Test "Dates and more figures" with every case listed in docs/DASHBOARD.md.
- Run slow test suites side by side, each with its own local database.
- Open the real app as Demo Owner, Demo Counter Staff and Demo Optometrist at 320, 390, 768, 1024 and 1280 px, in light and dark. Look at the screenshots yourself and fix what looks wrong.
- Confirm that a device prepared for offline sales loads the new screens, fonts and theme without internet, and that held sales still sync.
- Record the web build size before and after, and explain any large increase.
- Update docs/PRD.md, docs/UX-UI.md, docs/DASHBOARD.md, docs/PHASES.md, docs/TRACEABILITY.md, docs/STAFF-GUIDE.md, PRODUCT.md and DESIGN.md to match the result. Remove the word "planned" only for what is built and tested.

## 12. When you finish
- Run the redesigned app locally with demo data and give me the link.
- Show me before and after screenshots of the main screens and every chart, in light and dark.
- Tell me simply what changed, what didn't, which checks passed or failed, and anything you couldn't verify. Be honest and keep it short.
- Give time estimates as your own working time, not a human team's.
