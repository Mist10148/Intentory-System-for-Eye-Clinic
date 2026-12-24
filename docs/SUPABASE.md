# Bootstrap a fresh Supabase database

Use [db/supabase-bootstrap.sql](../db/supabase-bootstrap.sql) in a new Supabase PostgreSQL 17 project. Open **SQL Editor**, select the `postgres` execution role, and paste and run the entire file once. The project needs its standard `anon`, `authenticated` and `service_role` roles. The `ops` and `phase0` schemas and `optical_runtime` role must be absent. The bootstrap runs in one transaction and records the original migration names and checksums so the regular migration runner can verify them and apply future migrations.

The SQL installs the full app schema and creates `optical_runtime` with login disabled. It installs no fixture, users, passwords or Supabase extensions. PostgreSQL 17 includes UUID generation and PL/pgSQL. It also leaves Supabase-managed schemas and roles under Supabase management.

## Connect the API

1. Set a strong password on `optical_runtime` using a secure administrative PostgreSQL session. With `psql` as `postgres`, use `\password optical_runtime` to avoid putting the password in an SQL Editor query. Then run `ALTER ROLE optical_runtime LOGIN;`.
2. Give the Fastify API the runtime connection string as `DATABASE_URL` and set `DB_TLS=true`. Set `DATA_ENCRYPTION_KEYS` as described in the [AWS runbook](../infra/aws/README.md#required-aws-inputs) and back it up apart from the database. Use verified TLS and add the project CA via `NODE_EXTRA_CA_CERTS` when required. The app reads TLS settings from these environment variables, so omit `sslmode` and certificate parameters from the URL. Use a direct connection where IPv6 is available or the pooler's session endpoint for IPv4. Supavisor uses `optical_runtime.<project-ref>` as the pooler username. [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Supabase SSL guide](https://supabase.com/docs/guides/platform/ssl-enforcement)
3. Keep the browser connected through Fastify. Keep `ops` and `phase0` out of the Data API's exposed schemas and disable the Data API if the project has no separate use for it. The bootstrap removes app schema and object privileges for the Data API roles, including `service_role`. RLS allows the Fastify database role to use the operations its table and column grants permit. Fastify continues to enforce individual staff identity, branch membership and clinical access. The migration and walkthrough tables stay private to database operators. [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api)
4. Verify `/api/health/ready` under the runtime credential. Configure [Supabase staff sign-in](#supabase-staff-sign-in) or use Cognito as described in the [deployment runbook](../infra/aws/README.md). Test sign-in and branch scope as approved staff before entering live clinic data. The seed command only supports the local synthetic environment.

## Supabase staff sign-in

Set `AUTH_MODE=supabase`, `SUPABASE_URL=https://<project-ref>.supabase.co`, and `SUPABASE_PUBLISHABLE_KEY` in the API environment. Use the project's publishable key from **Project Settings → API Keys**. Keep elevated API keys out of the browser. Only the API invitation handler needs a server secret. Fastify exchanges the email and password with Supabase Auth, validates the access token against the project's user endpoint, and looks up the active staff record.

Create or invite an approved user under **Authentication → Users**. As a database operator, add an `ops.staff` row with `provider='supabase'` and the Auth user's UUID in `subject`. Set membership only for the branches and roles the user needs. For a preview, use a synthetic branch and an owner account to test dashboard access. Sign-in requires an active staff mapping even if a user can create an account through Supabase Auth. The browser retains the short-lived access token for the current tab. Sign in again after it expires.

On an existing bootstrap, run `npm run db:migrate` so every file in [db/migrations](../db/migrations) is applied before provisioning Supabase staff. The latest is `0029_drop_unused_features.sql`. It permanently deletes import history and offline stock counts, so take a backup and update the API and web app first.

## Registration, invitations and recovery

Apply all migrations and repeat the access controls below before starting the updated API. Provision the first owner manually with a verified Supabase UUID and owner flag. Use a separate server-only SUPABASE_SECRET_KEY (sb_secret_…) for invitations. The API uses the publishable key for all other authentication requests. Never put the secret in a VITE variable.

Enable email signups and email confirmation. Set Site URL to the clinic web origin without a trailing slash. Configure SMTP for clinic recipients. Set a minimum password length of eight or more. Use the following link targets in the corresponding [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates). Keep the fragment after the # so the browser can remove credentials before the first API call.

| Template | Link target |
| --- | --- |
| Confirm signup | `{{ .SiteURL }}/#type=signup&token_hash={{ .TokenHash }}` |
| Invite user | `{{ .SiteURL }}/#type=invite&token_hash={{ .TokenHash }}` |
| Reset password | `{{ .SiteURL }}/#type=recovery&token_hash={{ .TokenHash }}` |

Also include `{{ .Token }}` as plain text in Reset password. Both reset methods use the same email. The link opens a password form and the code can be entered under Forgot password. Use one method per message. Request a fresh email after an expired or consumed credential.

A verified applicant appears under More → Settings → Staff sign-in. Verify the person independently, then enter a name and select each authorized role per branch. Owners can also invite a new email directly. A successful provider invitation creates a staff mapping for that UUID. If delivery or a database commit is uncertain, reconcile Authentication → Users against staff and pending requests before retrying. An email alone grants no access.

Run `npm run check:accounts` after building and seeding the loopback test database. This uses a simulated provider. Before deployment verify signup, approval, invitation acceptance, both recovery methods, expiry and mail delivery in a separate test project.

## Keep the file in sync

Keep the versioned files in [db/migrations](../db/migrations) as the schema history and update [the runtime grants](../infra/aws/runtime-grants.sql) when the API needs new database privileges. Regenerate and check the paste-ready file from the repository root whenever either changes.

```sh
node scripts/generate-supabase-schema.mjs
node scripts/generate-supabase-schema.mjs --check
```

For an existing Supabase installation, run `npm run db:migrate` using the administrative connection that owns the app schemas. If migrations add or change objects or privileges, run the generated section beginning with `-- Repeatable access controls for existing installations after a regular migration.` and ending before `COMMIT;` in a single transaction as that same role. Review migrations that remove or narrow an existing grant for any required explicit revocation. Use the full bootstrap for fresh projects only.

## Verification

The current 28-migration bootstrap installed on an empty local PostgreSQL 16 database with stand-in Supabase API roles. The migration runner accepted all 28 checksums, the `anon` role could not read staff records, and a second run was refused. The automated checks also confirm that the generated file matches the migrations and runtime grants.

The initial 15-migration bundle ran on clean PostgreSQL 17.12 with the three Supabase API roles and a non-superuser administrative role with role creation rights. The versioned runner verified the installed checksums. Catalog comparison against a separate migrated database matched relations, columns, constraints, indexes, routines and triggers. The check also exercised repeat-run refusal, direct role denial and RLS, API readiness and dashboard queries under the runtime role, clinical access denial and stock ledger immutability. Hosted Supabase SQL Editor execution and the hosted TLS connection remain to be verified.
