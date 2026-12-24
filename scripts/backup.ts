// Makes an encrypted copy of the database, and proves a copy can be restored.
//   npm run db:backup                         save a copy and remove old ones
//   npm run db:backup:check [-- file]         restore a copy into a temporary database, compare it, then remove that database
//   npm run db:restore -- file --into name    restore a copy into a new, empty database
import { spawnSync } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import pg from "pg";
import { pgTool } from "./pg-tools.ts";

type Notes = { database: string; takenAt: string; sha256: string; migrations: string[]; rows: Record<string, number> };
const action = process.argv[2];
const args = process.argv.slice(3);
const source = new URL(process.env.DATABASE_URL ?? "");
const database = decodeURIComponent(source.pathname.slice(1));
const folder = resolve(process.env.BACKUP_DIR || join(import.meta.dirname, "..", ".local", "backups"));
const keep = Number(process.env.BACKUP_KEEP || 14);
const magic = Buffer.from("OPTICAL1");
const pattern = new RegExp(`^${database.replace(/[^\w-]/g, "\\$&")}-\\d{8}-\\d{6}\\.backup$`);

function key() {
  const encoded = process.env.BACKUP_ENCRYPTION_KEY;
  if (encoded) {
    if (!/^[A-Za-z0-9+/]{43}=$/.test(encoded)) throw new Error("BACKUP_ENCRYPTION_KEY must be the base64 of 32 random bytes.");
    return Buffer.from(encoded, "base64");
  }
  if (!["local", "test"].includes(process.env.APP_ENV ?? "")) throw new Error("Set BACKUP_ENCRYPTION_KEY first. A backup holds patient records.");
  // Not a secret. It only covers made-up records on a developer's computer.
  return createHash("sha256").update("synthetic development backup").digest();
}
const ssl = process.env.DB_TLS === "true" ? { rejectUnauthorized: true } : undefined;
function client(name: string) {
  const url = new URL(source);
  url.pathname = "/" + encodeURIComponent(name);
  return new pg.Client({ connectionString: url.href, ssl, connectionTimeoutMillis: 5000 });
}
function run(tool: string, options: string[]) {
  const result = spawnSync(pgTool(tool), options, { stdio: ["ignore", "inherit", "inherit"], env: { ...process.env,
    PGHOST: source.hostname.replace(/^\[|\]$/g, ""), PGPORT: source.port || "5432", PGUSER: decodeURIComponent(source.username),
    PGPASSWORD: decodeURIComponent(source.password), PGSSLMODE: ssl ? "verify-full" : "disable" } });
  if (result.error) throw new Error(`${tool} was not found. Install PostgreSQL 16 or 17, or set PG_BIN to its bin folder.`);
  if (result.status !== 0) throw new Error(`${tool} did not finish.`);
}
async function measure(db: pg.Client) {
  const { rows: tables } = await db.query<{ name: string }>(
    "SELECT format('%I.%I',schemaname,tablename) AS name FROM pg_tables WHERE schemaname IN ('ops','phase0') ORDER BY 1");
  const rows: Record<string, number> = {};
  for (const { name } of tables) rows[name] = Number((await db.query(`SELECT count(*) AS total FROM ${name}`)).rows[0].total);
  const migrations = (await db.query<{ name: string }>("SELECT name FROM phase0.schema_migrations ORDER BY name")).rows.map((row) => row.name);
  return { rows, migrations };
}
async function digest(path: string) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

async function save() {
  if (!Number.isInteger(keep) || keep < 1) throw new Error("BACKUP_KEEP must be a whole number of 1 or more.");
  const secret = key();
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const target = join(folder, `${database}-${stamp}.backup`);
  const plain = target + ".plain", partial = target + ".partial";
  const db = client(database);
  await db.connect();
  try {
    // One snapshot covers the copy and the row counts, so the check stays exact while staff keep working.
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const { rows: [snapshot] } = await db.query("SELECT pg_export_snapshot() AS id");
    writeFileSync(plain, "", { mode: 0o600 });
    run("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--snapshot=" + snapshot.id, "--schema=ops", "--schema=phase0", "--file", plain, database]);
    const measured = await measure(db);
    await db.query("COMMIT");
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", secret, nonce);
    const output = createWriteStream(partial, { mode: 0o600 });
    output.write(Buffer.concat([magic, nonce]));
    await pipeline(createReadStream(plain), cipher, new Transform({
      transform(chunk, _, done) { done(null, chunk); }, flush(done) { this.push(cipher.getAuthTag()); done(); },
    }), output);
    const notes: Notes = { database, takenAt: new Date().toISOString(), sha256: await digest(partial), ...measured };
    writeFileSync(target + ".json", JSON.stringify(notes, null, 1), { mode: 0o600 });
    renameSync(partial, target);
  } finally {
    await db.end();
    for (const path of [plain, partial]) rmSync(path, { force: true });
  }
  const old = readdirSync(folder).filter((name) => pattern.test(name)).sort().reverse().slice(keep);
  for (const name of old) for (const path of [name, name + ".json"]) rmSync(join(folder, path), { force: true });
  console.log(`Saved ${target} (${Math.ceil(statSync(target).size / 1024)} KB).${old.length ? ` Removed ${old.length} older ${old.length === 1 ? "copy" : "copies"}.` : ""}`);
  console.log("Copy it to another place too. This one is lost if the computer is.");
}

async function open(path: string, work: (plain: string, notes: Notes) => Promise<void>) {
  if (!existsSync(path) || !existsSync(path + ".json")) throw new Error(`${path} or its .json file is missing.`);
  const notes = JSON.parse(readFileSync(path + ".json", "utf8")) as Notes;
  if (await digest(path) !== notes.sha256) throw new Error("This backup is damaged. Its contents do not match when it was saved.");
  const size = statSync(path).size;
  const edges = Buffer.concat([...await Array.fromAsync(createReadStream(path, { end: magic.length + 11 })), ...await Array.fromAsync(createReadStream(path, { start: size - 16 }))]);
  if (!edges.subarray(0, magic.length).equals(magic)) throw new Error("This is not a backup made by this tool.");
  const decipher = createDecipheriv("aes-256-gcm", key(), edges.subarray(magic.length, magic.length + 12), { authTagLength: 16 });
  decipher.setAuthTag(edges.subarray(magic.length + 12));
  const plain = join(folder, `restore-${randomUUID()}.plain`);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  try {
    await pipeline(createReadStream(path, { start: magic.length + 12, end: size - 17 }), decipher, createWriteStream(plain, { mode: 0o600 }))
      .catch(() => { throw new Error("This backup could not be opened. Check BACKUP_ENCRYPTION_KEY."); });
    await work(plain, notes);
  } finally { rmSync(plain, { force: true }); }
}
async function restore(plain: string, notes: Notes, name: string) {
  run("pg_restore", ["--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges", "--dbname", name, plain]);
  const db = client(name);
  await db.connect();
  try {
    const found = await measure(db);
    const wrong = Object.keys({ ...notes.rows, ...found.rows }).filter((table) => notes.rows[table] !== found.rows[table]);
    if (wrong.length || found.migrations.join() !== notes.migrations.join()) throw new Error(`The restored copy does not match: ${wrong.join(", ") || "migrations"}.`);
    const { rows: [stock] } = await db.query("SELECT count(*)::int AS wrong FROM ops.position_balances WHERE on_hand<reserved OR on_hand<0");
    if (stock.wrong) throw new Error("The restored copy has impossible stock balances.");
  } finally { await db.end(); }
  const total = Object.values(notes.rows).reduce((sum, count) => sum + count, 0);
  console.log(`Restored ${total} rows in ${Object.keys(notes.rows).length} tables. Every table matches the copy saved ${notes.takenAt}.`);
}

async function check(path: string) {
  const name = "optical_backup_check_" + randomUUID().replaceAll("-", "");
  const admin = client("postgres");
  await open(path, async (plain, notes) => {
    await admin.connect();
    try {
      await admin.query(`CREATE DATABASE "${name}"`);
      try { await restore(plain, notes, name); }
      finally { await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`); }
    } finally { await admin.end(); }
  });
}

try {
  if (action === "save") await save();
  else if (action === "check") {
    const latest = args[0] ?? readdirSync(folder).filter((name) => pattern.test(name)).sort().at(-1);
    if (!latest) throw new Error("There is no backup yet. Run npm run db:backup first.");
    const path = args[0] ? resolve(latest) : join(folder, latest);
    await check(path);
    console.log(`${basename(path)} can be restored.`);
  } else if (action === "restore") {
    const name = args[args.indexOf("--into") + 1];
    if (!args[0] || !args.includes("--into") || !/^[a-z][a-z0-9_]{0,62}$/.test(name ?? "")) throw new Error("Use: npm run db:restore -- <file> --into <new_database>");
    const path = resolve(args[0]);
    await open(path, async (plain, notes) => {
      const admin = client("postgres");
      await admin.connect();
      try {
        if ((await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [name])).rowCount) throw new Error(`${name} already exists. Restore into a new name so nothing is overwritten.`);
        await admin.query(`CREATE DATABASE "${name}"`);
      } finally { await admin.end(); }
      await restore(plain, notes, name!);
    });
    console.log(`${name} is ready. Apply infra/aws/runtime-grants.sql if the API uses a limited login, then point DATABASE_URL to it.`);
  } else throw new Error("Use save, check or restore.");
} catch (problem) {
  console.error((problem as Error).message);
  process.exitCode = 1;
}
