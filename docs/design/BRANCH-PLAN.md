# Branch plan

The order for building direction A, warm and premium. Approved by the owner on 2026-12-24. Every screen is matched to a branch in [SCREENS.md](SCREENS.md), and every chart is described in [CHARTS.md](CHARTS.md).

Each branch starts from `design_prototype`, is tested, and is merged back before the next one starts. `main` does not change.

| Order | Branch | What it changes |
| --- | --- | --- |
| 1 | `design/foundation` | Colors for light and dark, fonts and their license, text sizes, buttons, fields, cards, dialogs, and loading, empty, error and offline states. Also saves the fonts for offline use |
| 2 | `design/charts` | Shared charts with exact values by pointer, tap and keyboard, and a table for each |
| 3 | `design/navigation` | Side menu, one-row phone header, phone tabs, and the Light, Dark or Match device choice |
| 4 | `design/dashboard-analytics` | Dashboard, Dates and more figures, Analytics, Performance and owner alerts |
| 5 | `design/sales` | New sale, lens options, order review, sales, balances and refunds |
| 6 | `design/inventory-transfers` | Inventory, prices, stock history and transfers |
| 7 | `design/purchasing` | Purchase orders, deliveries, suppliers, reorder queue and payables |
| 8 | `design/patients-exams` | Patients, the lens drawing, eye exams, prescriptions, documents and recalls |
| 9 | `design/jobs-shifts` | Job board, pickup, shifts and appointments |
| 10 | `design/staff-settings` | Staff records, My attendance and all six Settings sections |
| 11 | `design/signin-booking` | Sign-in, account recovery and public booking |
| 12 | `design/print-exports` | Prescription slip, sale summary, and the Analytics PDF and Excel files |
| 13 | `design/polish` | Motion, illustrations, wording, speed, and the final accessibility and code review |

## Checks

- **Every branch:** `npm run build`, the related checks, and a look at each changed screen on phone, tablet and desktop in light and dark.
- **At the end:** all repository checks, all three roles at 320, 390, 768, 1024 and 1280 px, and an offline test with a held sale.

## Choices confirmed with this plan

- The Light, Dark or Match device choice goes in the **More** menu, just above the signed-in person's name. No new menu page is added.
- Text and buttons follow the A preview. Buttons are 46 px high, and 56 px for the main button in New sale.
- The two data suggestions in [CHARTS.md](CHARTS.md#data-added-for-the-redesign) were approved and are built with the Dashboard and Analytics.
