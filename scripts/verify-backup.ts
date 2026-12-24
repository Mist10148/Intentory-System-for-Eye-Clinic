import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "pg";

// Saves, damages, locks and restores a copy the way an operator would.
export async function verifyBackup(connectionString: string) {
  const folder = await mkdtemp(join(tmpdir(), "optical-backup-"));
  const run = (args: string[], env = {}) => {
    const result = spawnSync(process.execPath, [resolve("scripts/backup.ts"), ...args], { encoding: "utf8",
      env: { ...process.env, DATABASE_URL: connectionString, BACKUP_DIR: folder, BACKUP_KEEP: "1", BACKUP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"), ...env } });
    return { ok: result.status === 0, text: result.stdout + result.stderr };
  };
  const checks = async () => {
    const db = new Client({ connectionString });
    await db.connect();
    try { return (await db.query("SELECT count(*)::int AS n FROM pg_database WHERE datname LIKE 'optical_backup_check_%'")).rows[0].n as number; } finally { await db.end(); }
  };
  try {
    const before = await checks();
    const saved = run(["save"]);
    assert(saved.ok, saved.text);
    const [name] = (await readdir(folder)).filter((file) => file.endsWith(".backup"));
    assert.deepEqual((await readdir(folder)).sort(), [name, name + ".json"], "No unencrypted copy is left behind");
    const path = join(folder, name!);
    const content = await readFile(path);
    assert(!content.includes("PGDMP"), "The copy is encrypted");
    const restored = run(["check"]);
    assert(restored.ok && /Every table matches/.test(restored.text), restored.text);
    const locked = run(["check"], { BACKUP_ENCRYPTION_KEY: Buffer.alloc(32, 8).toString("base64") });
    assert(!locked.ok && /could not be opened/.test(locked.text), locked.text);
    assert(!run(["save"], { BACKUP_ENCRYPTION_KEY: "", APP_ENV: "production" }).ok, "A real database needs a backup key");
    assert(!run(["restore", path, "--into", new URL(connectionString).pathname.slice(1)]).ok, "A restore never overwrites a database");
    content[Math.floor(content.length / 2)]! ^= 1;
    await writeFile(path, content);
    const damaged = run(["check"]);
    assert(!damaged.ok && /damaged/.test(damaged.text), damaged.text);
    assert.deepEqual((await readdir(folder)).length, 2, "Failed checks clean up after themselves");
    assert(await checks() <= before, "Temporary databases are removed");
    console.log("Backup passed for encryption, exact restore, wrong key, damaged file and overwrite protection.");
  } finally { await rm(folder, { recursive: true, force: true }); }
}
