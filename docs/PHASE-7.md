# Phase 7 V1 rollout

[Phase 7 tasks and joint scenarios](PHASES.md#phase-7--joint-v1-rollout) define the release evidence. Start with two synthetic branches and use the React, Fastify and PostgreSQL stack from Phase 6.

## P7.1 Reliability, access and recovery

Run `npm run build`, then `npm run check:phase7` on a freshly seeded loopback `optical_test` database with PostgreSQL 17 client utilities and Chromium. Setup and browser overrides are in the [Phase 0 guide](PHASE-0.md#p04--verify-locally) and [offline walkthrough](OFFLINE-SYNC.md#local-walkthrough). The suite creates and removes disposable databases and a temporary, randomly named PostgreSQL role. The synthetic database operator needs permission to create roles and databases.

The suite reuses earlier tests for purchasing and transfers, exam-to-pickup, corrections, shift and report reconciliation, booking, staff privacy and offline recovery. It adds a checkout and dispatch race for the same last unit, the [restricted runtime role smoke test](../scripts/verify-runtime-role.ts), and a post-workflow logical restore. The restore compares scoped stock, orders, in-transit transfers, current obligations, payments, jobs and prescriptions, and audit and retry evidence. Review the [Additional Features PDF evidence](PHASE-7-COVERAGE.md) with clinic leads.

For AWS staging, confirm the restricted role passes API readiness after applying the [deployment runbook](../infra/aws/README.md). Record image digest, commit, migration version, and health check evidence. The deployment operator rehearses RDS point-in-time recovery into a separate instance, verifies representative branch operation and access checks, records elapsed time and recovered point, then compares both with clinic-approved objectives. Local logical restore verifies the application data and does not establish the RDS recovery objectives.

## P7.1a Device acceptance

The automated suite runs connected booking, exam save and purchase receipt, plus the Phase 6 offline checkout, stock count and sync scenarios. Use the [mobile and tablet matrix](MOBILE-TABLET.md#implementation-and-verification) for the physical run on iOS Safari and Android Chrome.

Record device and OS, browser version, branch, scenario, portrait and landscape outcomes, zoom, touch and keyboard, safe areas, slow-network behavior, scanner input and physical printer output. Measure time to load, transferred bytes and long tasks on patient and catalog lists and review the budget with the clinic. Label browser emulation as such in the evidence log.

## P7.2 Cutover rehearsal

1. Start in an isolated target with a backup. Inventory source feeds, frozen export time, responsible approver, branch code, normalized SKU, units and external record references. Quarantine unmapped branches, duplicate keys, unresolved patient links, invalid counts and unsupported tender records. Use protected storage for any later live extracts.
2. Reconcile totals separately for each branch. Compare catalog and opening on-hand, reservations and available units. Reconcile PO ordered/received/remaining and transfer dispatched/received/in transit. Match each open job to its retained prescription reference and reservation, and compare original obligation, deposit, collections and outstanding balance in PHP centavos. Compare both individual linked records and control totals.
3. Run the synthetic import rehearsal. It rejects an unmapped branch, stages one catalog SKU across two branches, posts traceable opening events and reserves part of the stock. The populated target retains and reconciles its open work and financial totals. Roll back the transaction and compare the pre-import counts and totals.
4. For live cutover, the deployment operator confirms the written freeze window, backup, reconciliation report and rollback path. Branch managers approve their stock and pending work and the accountant approves obligations, deposits and balances. The privacy lead approves any patient or staff data handling. Open the pilot only after the clinic owner records a go decision.
5. Abort before opening the pilot if mapping, scope or totals differ. Once live posting begins, pause new activity before recovery. Preserve queued intents and posted references, record transactions after the restore point, and reconcile them before resuming. Use the prior image only with a compatible schema. Obtain owner and deployment-operator approval for the recovery point and restart.

## P7.3 Operator handoff and P7.4 pilot

Use [operator job aids and pilot evidence](PHASE-7-PILOT.md). Clinic and infrastructure gates remain open until the named approvers record results. Production data, feature flags and live delivery require authorization.
