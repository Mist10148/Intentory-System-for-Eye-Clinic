# Charts and figures

Every number and chart in the app, the question it answers and the form it now has. **Before** is the app before the redesign. Meanings and calculations stay as defined in [DASHBOARD.md](../DASHBOARD.md).

"No chart" is a choice. One number that needs no comparison reads better as a number.

## Dashboard

Source: the dashboard report in `src/api/ops/reporting.ts`.

| Figure | Question it answers | Before | Now |
| --- | --- | --- | --- |
| Sales today | How much have we sold so far? | Number, compared with all of yesterday | Number with a sparkline of the chosen days, compared with sales by this time yesterday |
| Open job orders | How much work is open, and is any late? | Number and note | Same, no chart |
| Low-stock items | How much needs restocking? | Number and note | Same, no chart |
| Expired prescriptions | Who should come back? | Number and note | Same, no chart |
| Branches today | Which branch is ahead or behind? | Table | Table with one bar per branch and a marker for sales by this time yesterday |
| Needs attention | What must I do first? | List | List, grouped by labels with words, never color alone |
| Sales, last 14 days | Is the trend up or down? | Line with an axis that starts at 40K | Line from zero with the days just before as a fainter line, and today marked "so far" |
| Orders in progress | Where is work stuck? | Three numbers | Three stages with one ring for each order, late ones filled and labeled |
| Monthly targets | Will each branch reach its target? | Table | Progress bar with percent, amount and target |

## Dates and more figures

Brought back as approved (D-10), using [the definitions](../DASHBOARD.md#dates-and-more-figures).

| Figure | Question it answers | Before removal | Now |
| --- | --- | --- | --- |
| Net sales, collections, closed shifts | How did the chosen days go? | Cards | Cards under the chosen dates. Net sales also shows the previous period |
| Stock, open jobs, transfers, purchase orders, balances | What is true right now? | Cards | Cards in a separate "Right now" group, so they are not mistaken for period figures |
| Stock health | How much of the stock is low or out? | Bar and list | One stacked bar with three labeled counts |
| Reorder queue, six items | What runs out first? | List | Level bar for each item with a marker at its reorder point |
| Transfer status | What is moving between branches? | List | Three counts, no chart |
| Most issued items | What goes out fastest? | List | Sorted bars in one color |
| In stock, none issued | What is not selling? | List | List with units, no chart |

## Analytics

Source: the analytics report in `src/api/ops/reporting.ts`. The PDF and Excel files use the same rows.

| Figure | Question it answers | Before | Now |
| --- | --- | --- | --- |
| Revenue, sales, average sale, eye exams | Better or worse than the period before? | Number and change | Same, with a sparkline for revenue only, because only sales and collections have daily history |
| Revenue by branch over time | Which branch is rising or falling? | Four crossing lines in one chart | One small chart per branch on a shared scale, with the other branches in gray |
| Branch performance | Who sells most, and who changed? | Table | Table with sorted bars, share and change |
| Product performance | What sells best? | Bars | Sorted bars in one color, amount and units |
| Revenue by category | Which category brings the money? | Table in the details | Sorted bars in one color |
| Payment mix | How do customers pay? | Stacked bar in branch colors | Stacked bar with its own colors, percent and amount |
| Net sales and collections by day | Do we collect what we sell? | Table, and a line with no axis | Two labeled lines on one peso scale |
| Job age | Are orders getting old? | Table | Table with a bar for each age group. Late ones are labeled |
| Shift differences by branch | Which branch has cash differences? | Table | Table with short and over bars around zero |

## Other screens

| Screen | Figure | Before | Now |
| --- | --- | --- | --- |
| Performance | Target and actual by cashier | Table | Table with progress bars |
| Performance | Commission by event | Table | Table, no chart |
| Sales | Net posted sales and collected by payment type | Cards | Cards with a stacked payment bar |
| Balances | Outstanding and over 30 days | Cards | Cards with both amounts, no chart |
| Shift closing summary | Expected, counted and difference | List | List. After counting only, with "short" or "over" in words |
| Shift detail | Received and refunded by payment type | List | List, no chart |
| Past shifts | Difference for each shift | Text | Text with a small short or over bar |
| Inventory | Available against the reorder point | Numbers and label | Small level bar beside the number |
| Transfers | Preview of stock before and after | Numbers | Before and after numbers side by side, no chart |
| Purchase order | Ordered, received, remaining | Numbers | Progress bar with the numbers |
| Reorder queue | Available against the reorder point | Text | Same level bar as the Dashboard |
| Payables | Amount still owed | Text | Number, no chart |
| Patients | Sphere and cylinder over time | Small line chart and table | One larger line chart each. Right and left differ by dash and label |
| Patient orders | Paid and still due | Text | Number, no chart |
| Staff attendance | Late, absent, leave left | Numbers | Numbers, no chart |
| Owner alerts | New alerts | Count | Count, no chart |

Counter staff still never see expected cash before they count. A chart must not reveal it.

## Shared behavior

- Amounts are in pesos and dates are Manila dates. Every chart names its period and branch.
- Bars start at zero. No 3D and no second scale.
- Exact values are available by pointer, tap and keyboard, and also as text or a table.
- Each branch keeps one color on every screen. Branch, payment and status colors are separate sets.
- Loading, empty, one-day, negative, very large, failed and old data each have a clear state.

## Data added for the redesign

The owner approved both on 2026-12-24 (D-24).

| Addition | What it shows | How |
| --- | --- | --- |
| Previous period as a faint line | Whether each day beat the same day before | A read-only change to the dashboard report. No database change |
| Sales by this time yesterday | A fair "today so far" comparison | A read-only change to the dashboard report. No database change |
