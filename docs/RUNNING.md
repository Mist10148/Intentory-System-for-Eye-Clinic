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
```

`db:local:setup` creates the database in the ignored `.local/` folder and listens on `127.0.0.1:5433`. It does not touch a PostgreSQL service that is already installed, and it needs no administrator access.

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

Open <http://localhost:5173> and choose a demo account. After pulling new code, run `npm ci` and `npm run db:migrate` again.

To finish, press Ctrl+C in both terminals and run `npm run db:local:stop`. Your data stays in `.local/`.

## Check your changes

```powershell
npx playwright install chromium
npm run build
npm run check:accounts
npm run check:phase7
```

The checks copy the local database, test the copy, then remove it. Set `PG_BIN` in `.env` to the PostgreSQL `bin` folder if `pg_dump` is not on your PATH, for example `PG_BIN="C:/Program Files/PostgreSQL/16/bin"`.

`check:phase7` runs everything in one pass. `npm run check:api`, `npm run check:offline-browser` and `npm run check:screens` cover the same checks in three parts that can run at the same time in separate terminals.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "The operation could not be completed" on the sign-in page | Run `npm run db:local:start`, then select Retry connection. |
| `/api/health/ready` says `unavailable` | Start the database and run `npm run db:migrate`. |
| The local database did not start | Another program may be using port 5433. Read `.local/postgres.log`. |
| A PostgreSQL tool was not found | Set `PG_BIN` as described above. |
| PowerShell blocks `npm` | Use `npm.cmd` in place of `npm`. |
