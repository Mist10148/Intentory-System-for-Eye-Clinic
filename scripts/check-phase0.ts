import "./use-test-database.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { buildApp } from "../src/api/app.ts";
import { createPool, requireSyntheticDatabase } from "../src/api/db/pool.ts";
import { verifyActivity } from "./verify-activity.ts";
import { verifyBackup } from "./verify-backup.ts";
import { verifyImports } from "./verify-imports.ts";
import { sealPurpose, unseal } from "../src/api/ops/sealing.ts";
import { verifyCreateOnce } from "./verify-create-once.ts";
import { verifySealing } from "./verify-sealing.ts";
import { verifyPhase1 } from "./verify-phase1.ts";
import { verifyPhase2 } from "./verify-phase2.ts";
import { verifyPhase3 } from "./verify-phase3.ts";
import { verifyOffline } from "./verify-offline.ts";
import { verifyPhase4 } from "./verify-phase4.ts";
import { verifyPhase5 } from "./verify-phase5.ts";

const source = requireSyntheticDatabase();
const expected = JSON.parse(await readFile("db/fixtures/iloilo-walkthrough.json", "utf8"));

function run(executable: string, args: string[], env = process.env) {
  const result = spawnSync(executable, args, { env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${executable} failed (${result.status ?? result.signal}).`);
}

function pgTool(name: string, args: string[], database: string) {
  const executable = process.env.PG_BIN ? join(process.env.PG_BIN, name) : name;
  run(executable, args, {
    ...process.env,
    PGHOST: source.hostname.replace(/^\[|\]$/g, ""),
    PGPORT: source.port || "5432",
    PGUSER: decodeURIComponent(source.username),
    PGPASSWORD: decodeURIComponent(source.password),
    PGDATABASE: database,
    PGSSLMODE: process.env.DB_TLS === "true" ? "verify-full" : "disable",
  });
}

async function checkFixture(database: pg.Pool | pg.Client) {
  const { rows } = await database.query<{ fixture: typeof expected }>(
    "SELECT fixture FROM phase0.walkthroughs WHERE slug = 'iloilo-two-branch'",
  );
  const fixture = rows[0]?.fixture;
  assert.deepEqual(fixture, expected);
  assert.equal(fixture.synthetic, true);
  assert.equal(fixture.branches.length, 2);
  assert.equal(fixture.sale.patientId, fixture.prescription.patientId);
  assert.equal(fixture.job.patientId, fixture.sale.patientId);
  assert.equal(fixture.job.saleId, fixture.sale.id);
  assert.equal(fixture.sale.depositCentavos + fixture.sale.balanceCentavos, fixture.sale.totalCentavos);
  for (const position of fixture.stock) {
    assert.equal(position.available, position.onHand - position.reserved);
    assert(position.available >= 0);
  }
  for (const line of fixture.job.lines) {
    const balance = fixture.stock.find((position: { branchId: string; sku: string }) =>
      position.branchId === fixture.job.branchId && position.sku === line.sku);
    assert.equal(balance?.reserved, line.quantity);
  }
}

const directory = await mkdtemp(join(tmpdir(), "optical-restore-"));
const archive = join(directory, "phase0.dump");
const restoreDb = `optical_restore_${randomUUID().replaceAll("-", "")}`;
const clinicalRestoreDb = restoreDb + "_clinical";
const rolloutRestoreDb = restoreDb + "_rollout";
const bootstrap = new URL(source);
bootstrap.pathname = "/postgres";
const connectionOptions = {
  connectionTimeoutMillis: 3_000,
  ssl: process.env.DB_TLS === "true" ? { rejectUnauthorized: true } : false,
};
const admin = new pg.Client({ ...connectionOptions, connectionString: bootstrap.href });
let restoreCreated = false;
let clinicalRestoreCreated = false;
let rolloutRestoreCreated = false;

try {
  const pool = createPool();
  const app = buildApp(pool, "https://phase0.example.invalid");
  try {
    assert.equal((await app.inject("/api/health/live")).statusCode, 200);
    const ready = await app.inject("/api/health/ready");
    assert.equal(ready.statusCode, 200);
    assert.deepEqual(ready.json(), { status: "ready" });
    const allowed = await app.inject({
      url: "/api/health/ready", headers: { origin: "https://phase0.example.invalid" },
    });
    assert.equal(allowed.headers["access-control-allow-origin"], "https://phase0.example.invalid");
    const denied = await app.inject({
      url: "/api/health/ready", headers: { origin: "https://other.example.invalid" },
    });
    assert.equal(denied.headers["access-control-allow-origin"], undefined);
    await checkFixture(pool);
    // A dropped idle connection is logged. Without a listener this call throws.
    pool.emit("error", new Error("Synthetic idle connection loss."), new pg.Client());
  } finally {
    await app.close();
  }

  await admin.connect();
  await admin.query(`CREATE DATABASE "${restoreDb}"`);
  restoreCreated = true;

  const restoredUrl = new URL(source);
  restoredUrl.pathname = `/${restoreDb}`;
  const unreadyDb = new pg.Pool({ ...connectionOptions, connectionString: restoredUrl.href });
  const unreadyApp = buildApp(unreadyDb);
  try {
    const unready = await unreadyApp.inject("/api/health/ready");
    assert.equal(unready.statusCode, 503);
    assert.deepEqual(unready.json(), { status: "unavailable" });
  } finally {
    await unreadyApp.close();
  }

  pgTool("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--file", archive], source.pathname.slice(1));
  pgTool("pg_restore", ["--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges", "--dbname", restoreDb, archive], restoreDb);

  const restored = new pg.Client({ ...connectionOptions, connectionString: restoredUrl.href });
  try {
    await restored.connect();
    await checkFixture(restored);
    const result = await restored.query("SELECT name FROM phase0.schema_migrations ORDER BY name");
    assert(result.rows.some(({ name }) => name === "0001_walkthrough.sql"));
  } finally {
    await restored.end();
  }
  if (process.argv.some((argument) => /^--phase[123]$/.test(argument))) await verifyPhase1(restoredUrl.href);
  if (process.argv.includes("--phase2") || process.argv.includes("--phase3")) await verifyPhase2(restoredUrl.href);
  if (process.argv.includes("--offline")) await verifyOffline(restoredUrl.href);
  if (process.argv.includes("--phase4")) await verifyPhase4(restoredUrl.href);
  if (process.argv.includes("--phase3")) {
    const clinical = await verifyPhase3(restoredUrl.href);
    await admin.query(`CREATE DATABASE "${clinicalRestoreDb}"`);
    clinicalRestoreCreated = true;
    pgTool("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--file", archive], restoreDb);
    pgTool("pg_restore", ["--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges",
      "--dbname", clinicalRestoreDb, archive], clinicalRestoreDb);
    const clinicalUrl = new URL(restoredUrl);
    clinicalUrl.pathname = "/" + clinicalRestoreDb;
    const clinicalDb = new pg.Client({ ...connectionOptions, connectionString: clinicalUrl.href });
    try {
      await clinicalDb.connect();
      const { rows } = await clinicalDb.query(
        `SELECT d.content,d.key_version AS version,r.snapshot,p.home_branch_id AS home,g.active FROM ops.patients p
         JOIN ops.clinical_documents d ON d.patient_id=p.id JOIN ops.prescriptions r ON r.patient_id=p.id
         JOIN ops.patient_grants g ON g.patient_id=p.id AND g.branch_id=$4
         WHERE p.id=$1 AND d.id=$2 AND r.id=$3`,
        [clinical.patientId, clinical.documentId, clinical.prescriptionId, clinical.otherBranchId],
      );
      assert.equal(rows[0]?.home, clinical.branchId);
      assert.equal(rows[0]?.active, false);
      assert.equal(rows[0]?.snapshot.newODSphere, "-3.25");
      assert.equal(unseal(rows[0]?.content, rows[0]?.version, sealPurpose.clinicalFile(clinical.documentId)).toString(), "%PDF-1.4\n% Synthetic test");
      console.log("Phase 3 clinical records, revoked grant, prescription snapshot and attachment bytes restored.");
    } finally {
      await clinicalDb.end();
    }
  }
  if (process.argv.includes("--phase5")) await verifyPhase5(restoredUrl.href);
  if (process.argv.includes("--activity")) await verifyActivity(restoredUrl.href);
  if (process.argv.includes("--activity")) await verifyCreateOnce(restoredUrl.href);
  if (process.argv.includes("--activity") || process.argv.includes("--imports")) await verifyImports(restoredUrl.href);
  if (process.argv.includes("--activity") || process.argv.includes("--backup")) await verifyBackup(restoredUrl.href);
  if (process.argv.includes("--activity")) await verifySealing(restoredUrl.href);
  if (process.argv.includes("--offline-browser") || process.argv.includes("--screens")) {
    const { verifyOfflineBrowser } = await import("./verify-offline-browser.ts");
    await verifyOfflineBrowser(restoredUrl.href,
      process.argv.includes("--screens") || process.argv.includes("--phase7"), process.argv.includes("--offline-browser"));
  }
  if (process.argv.includes("--phase7")) {
    const { verifyRuntimeRole } = await import("./verify-runtime-role.ts");
    await verifyRuntimeRole(restoredUrl.href);
    const { verifyRolloutStock } = await import("./verify-rollout-stock.ts");
    await verifyRolloutStock(restoredUrl.href);
    if (process.argv.includes("--phase5")) {
      await admin.query(`CREATE DATABASE "${rolloutRestoreDb}"`);
      rolloutRestoreCreated = true;
      pgTool("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--file", archive], restoreDb);
      pgTool("pg_restore", ["--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges",
        "--dbname", rolloutRestoreDb, archive], rolloutRestoreDb);
      const rolloutUrl = new URL(restoredUrl);
      rolloutUrl.pathname = "/" + rolloutRestoreDb;
      const { verifyRolloutRestore } = await import("./rollout-reconciliation.ts");
      await verifyRolloutRestore(restoredUrl.href, rolloutUrl.href);
      const { rehearseCutover } = await import("./rehearse-cutover.ts");
      await rehearseCutover(rolloutUrl.href);
    }
  }
  console.log("Phase 0 HTTP, branch fixture and PostgreSQL backup/restore checks passed.");
} finally {
  try {
    try {
      try {
        if (rolloutRestoreCreated) await admin.query(`DROP DATABASE "${rolloutRestoreDb}"`);
      } finally {
        if (clinicalRestoreCreated) await admin.query(`DROP DATABASE "${clinicalRestoreDb}"`);
      }
    } finally {
      if (restoreCreated) await admin.query(`DROP DATABASE "${restoreDb}"`);
    }
  } finally {
    await admin.end();
    await unlink(archive).catch((error) => { if (error.code !== "ENOENT") throw error; });
    await rmdir(directory);
  }
}
