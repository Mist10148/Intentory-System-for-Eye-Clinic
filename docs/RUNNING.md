# Run the project on your computer

These steps start the app with made-up data. Use the [Supabase guide](SUPABASE.md) or [AWS runbook](../infra/aws/README.md) for a hosted setup.

## What you need

| Tool | Version | Used for |
| --- | --- | --- |
| Node.js | 24 | API, web app and scripts. It includes npm 11. |
| PostgreSQL | 16 or 17 | The database. Only its program files are needed; the commands below run a separate private database. |
| Git | Any recent version | Getting and updating the code |
| Chromium for Playwright | Installed by a command below | Browser checks only |

Docker is optional. `docker compose up -d --wait` can replace the `db:local` commands.

## First time

1. Copy `.env.example` to `.env`. Never put real credentials in `.env.example`, because Git tracks it.
2. Run each command:

```powershell
npm ci
npm run db:local:setup
npm run db:migrate
npm run db:seed
npm run db:seed:demo
```

`db:local:setup` creates the database in the ignored `.local/` folder and listens on `127.0.0.1:5433`. It does not touch a PostgreSQL service that is already installed, and it needs no administrator access.

`db:seed` adds the small fixture and the demo accounts. `db:seed:demo` adds four branches, 2,400 invented patients, stock, and 30 days of sales and jobs, so every screen has something to show.

## Start again with fresh demo data

The demo data is dated from the day you load it. This command **deletes everything in the local `optical_dev` database**, then you load it again:

```powershell
npm run db:local:reset -- --yes
npm run db:migrate
npm run db:seed
npm run db:seed:demo
```

## Every day

Start the database, then run the API and web app in two separate terminals:

```powershell
npm run db:local:start
```

```powershell
npm run dev:api
```

```powershell
npm run dev:web
```

Open <http://localhost:5173> and choose one of the three demo accounts: owner, counter staff or optometrist. After pulling new code, run `npm ci` and `npm run db:migrate` again.

To finish, press Ctrl+C in both terminals and run `npm run db:local:stop`. Your data stays in `.local/`.

## Back up the database

```powershell
npm run db:backup
npm run db:backup:check
```

The first command saves an encrypted copy in `.local/backups` and keeps the newest 14. The second restores the newest copy into a temporary database, compares every table, and removes that database. See [backups](PILOT.md#backups) for real data.

## Send real email

Set `SMTP_URL` and `MAIL_FROM` in the server's settings to send [owner alerts](PHASE-5.md#owner-summaries-and-alerts) by email. The demo sends nothing, even when they are set.

## Check your changes

```powershell
npx playwright install chromium
npm run build
npm run check:accounts
npm run check:phase7
```

The checks use a separate `optical_test` database, so your demo data is safe. They copy it, test the copy, then remove the copy. Set `PG_BIN` in `.env` to the PostgreSQL `bin` folder if `pg_dump` is not on your PATH, for example `PG_BIN="C:/Program Files/PostgreSQL/16/bin"`.

`check:phase7` runs everything in one pass, including imports and a backup restore. `npm run check:api`, `npm run check:offline-browser` and `npm run check:screens` cover the same checks in three parts that can run at the same time in separate terminals.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "The operation could not be completed" on the sign-in page | Run `npm run db:local:start`, then select Retry connection. |
| `/api/health/ready` says `unavailable` | Start the database and run `npm run db:migrate`. |
| The local database did not start | Another program may be using port 5433. Read `.local/postgres.log`. |
| A PostgreSQL tool was not found | Set `PG_BIN` as described above. |
| PowerShell blocks `npm` | Use `npm.cmd` in place of `npm`. |
