// Runs a private PostgreSQL cluster for synthetic development data in .local/postgres.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const local = join(root, ".local");
const data = join(local, "postgres");
const log = join(local, "postgres.log");
const action = process.argv[2];
const databases = ["optical_dev", "optical_test"];

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function target() {
  if (!process.env.DATABASE_URL) fail("DATABASE_URL is missing. Copy .env.example to .env first.");
  const url = new URL(process.env.DATABASE_URL);
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || !databases.includes(url.pathname.slice(1))) {
    fail("The local database commands only work with optical_dev or optical_test on this computer. Check DATABASE_URL in .env.");
  }
  return { port: url.port || "5432", user: decodeURIComponent(url.username), password: decodeURIComponent(url.password) };
}

function binaries() {
  const candidates = [process.env.PG_BIN];
  if (process.platform === "win32") {
    const base = join(process.env.ProgramFiles ?? "C:\\Program Files", "PostgreSQL");
    if (existsSync(base)) {
      const versions = readdirSync(base).filter((name) => Number(name) >= 16).sort((a, b) => Number(b) - Number(a));
      candidates.push(...versions.map((version) => join(base, version, "bin")));
    }
  }
  const suffix = process.platform === "win32" ? ".exe" : "";
  return candidates.find((folder) => folder && existsSync(join(folder, `initdb${suffix}`))) ?? "";
}

const settings = target();
const bin = binaries();

function run(name: string, args: string[], quiet = false) {
  const executable = bin ? join(bin, name) : name;
  const result = spawnSync(executable, args, {
    env: { ...process.env, PGPASSWORD: settings.password },
    stdio: quiet ? "ignore" : "inherit",
  });
  if (result.error) fail(`${name} was not found. Install PostgreSQL 16 or 17, or set PG_BIN to its bin folder.`);
  return result.status ?? 1;
}

const running = () => run("pg_ctl", ["status", "-D", data], true) === 0;

function start() {
  if (!existsSync(join(data, "PG_VERSION"))) fail("The local database is not set up. Run npm run db:local:setup first.");
  if (running()) return console.log(`Local database is already running on 127.0.0.1:${settings.port}.`);
  // Output is ignored so the server does not hold this terminal open on Windows.
  const status = run("pg_ctl", ["start", "-w", "-D", data, "-l", log, "-o", `-p ${settings.port} -h 127.0.0.1`], true);
  if (status !== 0) fail(`The local database did not start. See ${log}. Another program may be using port ${settings.port}.`);
  console.log(`Local database is running on 127.0.0.1:${settings.port}.`);
}

function setup() {
  if (!existsSync(join(data, "PG_VERSION"))) {
    mkdirSync(local, { recursive: true });
    const passwordFile = join(local, "initial-password");
    writeFileSync(passwordFile, settings.password, { mode: 0o600 });
    let status: number;
    try {
      status = run("initdb", ["-D", data, "-U", settings.user, "-E", "UTF8", "--locale=C", "--auth=scram-sha-256", `--pwfile=${passwordFile}`], true);
    } finally {
      rmSync(passwordFile, { force: true });
    }
    if (status !== 0) fail(`The database files could not be created in ${data}.`);
  }
  start();
  const connection = ["-h", "127.0.0.1", "-p", settings.port, "-U", settings.user];
  for (const database of databases) {
    if (run("psql", [...connection, "-d", database, "-c", "select 1"], true) === 0) continue;
    if (run("createdb", [...connection, database]) !== 0) fail(`Could not create ${database}.`);
  }
  console.log("Local database is ready. Next: npm run db:migrate, then npm run db:seed.");
}

if (action === "setup") setup();
else if (action === "start") start();
else if (action === "reset") {
  if (!process.argv.includes("--yes")) fail("This deletes everything in the local optical_dev database. To continue, run: npm run db:local:reset -- --yes");
  if (!running()) start();
  const connection = ["-h", "127.0.0.1", "-p", settings.port, "-U", settings.user];
  if (run("dropdb", [...connection, "--force", "--if-exists", "optical_dev"]) !== 0 || run("createdb", [...connection, "optical_dev"]) !== 0) {
    fail("The local database could not be reset.");
  }
  console.log("optical_dev is empty. Next: npm run db:migrate, npm run db:seed, then npm run db:seed:demo.");
}
else if (action === "stop") {
  if (!running()) console.log("Local database is not running.");
  else if (run("pg_ctl", ["stop", "-w", "-m", "fast", "-D", data], true) !== 0) fail("The local database did not stop.");
  else console.log("Local database stopped.");
} else if (action === "status") console.log(running() ? "Local database is running." : "Local database is not running.");
else fail("Use setup, start, stop, status or reset.");
