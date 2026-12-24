# Phase 0 foundations

This page records the first phase. The app has since grown, so use the [run guide](RUNNING.md) to set it up today.

Phase 0 prepares a runnable starting point for the Iloilo pilot. It provides a browser shell, health-only TypeScript API, PostgreSQL migration and synthetic walkthrough. User accounts, patient and staff records, POS transactions, appointment screens, and offline sales are tracked in their assigned [implementation phases](PHASES.md). The [Additional Features PDF coverage](ADDITIONAL-FEATURES.md) defines the release requirements.

## P0.1 · Clinic walkthrough and validation

Use the scenario below with clinic, counter, stock and finance leads. No clinic interviews or operating approvals have been recorded in this repository. Treat the decisions in the right column as open until reviewed with the clinic.

| Area | Walkthrough | Confirm with the clinic |
| --- | --- | --- |
| Branch and roles | Owner sees both branches. Counter posts at its assigned branch, counter staff dispatch and receive at authorized branches, and the optometrist's clinical grant permits the exam. | Branch names and memberships, stock authority, owner-only staff access, disclosure limits and guardian authorization. |
| Exam and dispensing | Link one patient from prior Rx through the sale and reservation. At pickup verify outstanding balance and stock issue. Use [patient/checkup details](PATIENTS-AND-CHECKUPS.md) and the PDF acceptance cases. | Prescription format and clinician licensing, minimum lab handoff fields, due dates, recalls and approved communication channels. |
| Sale and payment | Take a 50% deposit on a made-to-order job. Review later payments, internal sale summaries and staff discount eligibility. Simulate a mall network outage in the V1 workflow review. | External official invoicing, tender and outage procedures, discount item coverage, printers/scanners, and owner reconciliation. See [Iloilo requirements](ILOILO.md). |
| Stock and suppliers | Compare available stock across branches, draft a transfer, dispatch, then confirm receipt. Review reorder escalation, supplier POs and payables. | Purchase approvals, supplier transmission, stock counts, receipt discrepancies and the order cutoff. |
| Owner and booking | Review owner-only staff data, performance and monthly flags. Trace a public appointment into a private calendar. | Applicable government IDs, dates, alerts, staff files, target and commission rules, appointment capacity and customer data. |
| Pilot operations | Run both branches during a service and connection interruption. | Catalog size, number of counters, transaction and exam peaks, connectivity, recovery targets and cutover authority. |

## P0.2 · Stack and deployment

| Component | Phase 0 choice |
| --- | --- |
| Browser | React 19 and Vite 8, TypeScript 5.9, install metadata for the PWA shell. Cache and replay behavior for offline sales belongs to Phase 6. |
| API | Node.js 24 LTS, npm 11, Fastify 5, and the standard PostgreSQL driver. Keep feature logic in one service and check identity and authorization at the API boundary as Phase 1 adds authenticated routes. |
| Database | PostgreSQL 17 for local, CI and RDS. Use versioned SQL without provider-specific schemas. Supabase Postgres is an alternate deployment reviewed via server-side TLS, compatible roles and a separate restore drill. |
| Hosting | Amplify Hosting for the static bundle, ECS Fargate for the containerized API and RDS in private subnets. See the [AWS runbook](../infra/aws/README.md). |
| Identity | AWS Cognito user pools targeted for staff authentication in Phase 1, with OIDC authorization-code flow and PKCE for the browser. Keep branch memberships and business roles in the application. Owner, clinical and finance privileges are separate. |
| Operations | Keep local, pilot and production settings and secrets separate. Proposed pilot baseline is 7 days of automated RDS backups, with recovery objectives to confirm with the clinic. Restrict data access, audit sensitive actions and rehearse point-in-time recovery before live patient use. |

The frontend build receives a public API origin only. The runtime API gets a restricted database URL through Secrets Manager. Migration tasks use a separate credential with schema permissions. Run the database recovery rehearsal in an isolated target and check the application before promoting any restored data. Cloud resources are provisioned separately.

The deployment operator owns cloud networking, role grants, secret rotation, deployment and restore rehearsal. The clinic owner and privacy lead approve pilot data access and recovery objectives. The optometry and finance leads validate the clinical handoff and billing procedures for their roles.

## P0.3 · Synthetic fixture

[Fixture](../db/fixtures/iloilo-walkthrough.json) contains two sample branches, two overlapping SKUs, a supplier, four staff accounts, a synthetic patient, a prior Rx, one sale and a reserved job. The two branches are labeled as demo data. The accounts cover the three staff roles, with two of them as counter staff. The fixture lives in the development-only walkthrough table and makes no assumption about later domain migrations.

| Position | On hand | Reserved | Available |
| --- | ---: | ---: | ---: |
| Iloilo City frame | 8 | 1 | 7 |
| Pavia frame | 4 | 0 | 4 |
| Iloilo City lens | 12 | 2 | 10 |
| Pavia lens | 6 | 0 | 6 |

The job references the canonical patient, prior Rx and sample sale. Total **₱3,200**, deposited **₱1,600**, balance due **₱1,600**. A later physical transfer of two available frames from Pavia would reduce the source from four to two at dispatch, then increase Iloilo City's on-hand from eight to ten at receipt. The fixture snapshot precedes those actions.

## P0.4 · Verify locally

Prerequisites are Node.js 24 and npm 11, plus Docker Compose or a native PostgreSQL 17 instance and PostgreSQL 17 client tools. On Windows use `npm.cmd` where PowerShell does not allow npm's script shim.

1. Start the loopback database with `docker compose up -d --wait` or create a native loopback PostgreSQL database called `optical_dev`. For native PostgreSQL, create a local development role with access to the database and permission to create a disposable restore database.
2. Copy `.env.example` to `.env`. For a native instance adjust the URL and port. Use `PG_BIN` to point at the folder containing `pg_dump` and `pg_restore` if they are outside your PATH.
3. Run `npm ci`, then `npm run db:migrate` and `npm run db:seed`. Repeat both commands to verify idempotence. Run `npm run build`.
4. In separate shells run `npm run dev:api` and `npm run dev:web`. Open [localhost port 5173](http://localhost:5173). Sign in with a local demo account using the [Phase 1 walkthrough](PHASE-1.md). The [readiness route](http://127.0.0.1:3000/api/health/ready) returns an unavailable status if the database, schema or permissions are missing.
5. Run `npm run check:phase0`. It verifies API readiness with and without the migration, checks the fixture and stock/payment totals, creates a backup with `pg_dump`, restores into a disposable database, and checks the restored fixture and migration history. This check works only on the named loopback synthetic databases and removes only the randomly named restore database it created.

The [CI workflow](../.github/workflows/phase0.yml) runs the build, repeat migrations and seed, the Phase 0–7 synthetic release suite, Docker image build and AWS template lint. An RDS point-in-time recovery drill is a separate pilot task. See the [Phase 7 guide](PHASE-7.md) for the release suite prerequisites.
