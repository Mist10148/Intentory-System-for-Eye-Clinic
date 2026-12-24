# Phase 1 branches, catalog and inventory

Phase 1 implements P1.1–P1.6 from the [phase plan](PHASES.md) on the existing React, TypeScript and PostgreSQL foundation. The clinical, HR, purchasing, transfer and checkout features in [Additional Features](ADDITIONAL-FEATURES.md) remain in their assigned phases.

## Run the local walkthrough

Follow [local setup](PHASE-0.md#p04--verify-locally) and use `AUTH_MODE=demo` in `.env`. Re-run `npm run db:migrate` and `npm run db:seed` when upgrading a Phase 0 database. The seed adds an operational snapshot with two branches and two shared SKUs. Existing role assignments, catalog changes and stock postings are preserved when seeding again.

| Sign in as | Local check |
| --- | --- |
| Demo Owner | Open both branches. Add and edit an empty branch, review archived locations, manage staff branch roles, and add or edit a catalog variant. |
| Demo Counter Staff | Switch between its assigned branches. Find a SKU, open a branch position, configure its reorder override, and post and review a receipt, issue or count. As the owner, remove one of its branches under **Settings > Branches > Staff access**, then check that the branch can no longer be opened. Add it back afterwards. |
| Demo Optometrist | See assigned branch context without stock management. |

These match the only three staff roles. If you run `npm run db:seed` without `npm run db:seed:demo`, the sign-in page also lists **Demo Cashier**. It is a second counter staff account limited to Iloilo City, kept for the automated checks. The [run guide](RUNNING.md) uses both commands and shows three accounts.

The owner can archive an empty branch, keeping its ID and movement history. A branch with stock or reservations cannot be archived. Catalog variants have stable IDs independent of edited SKU, name or barcode. Staff may appear in multiple branches with separate roles.

Use the item search by name, SKU, barcode or category. Pick a branch row to see its on-hand, reserved, available and reorder point. Low status includes quantities equal to the selected threshold. Owner and branch counter staff can post adjustments and view the scoped ledger. Receipts add units, issues remove units, and a physical count posts the difference between displayed on-hand and counted units. A matching count posts no movement. Use **Correct movement** to start a linked correction and record its reason. The original posting stays in the ledger.

## Identity and posting rules

Local synthetic sessions require a named loopback database, local/test environment and loopback API listener. Both local identities and configured Cognito identities use the same application role and branch checks. The API verifies Cognito access tokens before resolving the local staff record. See [AWS deployment](../infra/aws/README.md) for Cognito configuration and production staff bootstrap. Live AWS and Cognito provisioning remain pilot steps.

Inventory transactions lock the branch/SKU stock position before evaluating on-hand and reservations. Use the same position lock for later reservation and posting workflows. Each adjustment request key is scoped to the acting staff account. A repeated successful request returns its recorded outcome. A mismatched request with the same key fails, and stale counts require confirmation against current stock. Movements cannot be updated or deleted.

## Verification

Run `npm run build` and `npm run check:phase1` after migrating and seeding. The check uses the Phase 0 backup/restore workflow, then exercises Phase 1 against the disposable restored database. It covers session revocation, direct branch permission checks, owner role changes, stable branch and product IDs, barcode search, exact reorder thresholds, duplicate posting, stale or matching counts, concurrent issues, reservation protection and linked immutable ledger entries.

Official invoicing, document numbering and BIR reporting are outside the app. Later POS phases retain ordinary sales, payments, balances and internal sale summaries. See [external invoicing and app payments](ILOILO.md#external-invoicing-and-app-payments).
