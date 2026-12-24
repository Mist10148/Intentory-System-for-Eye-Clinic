import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createPool } from "./pool.ts";

const directory = "db/migrations";
const files = (await readdir(directory)).filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name)).sort();
if (files.length === 0 || new Set(files.map((name) => name.slice(0, 4))).size !== files.length) {
  throw new Error("Expected versioned migrations with unique four-digit numbers.");
}

const pool = createPool();
try {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // The pool limits each statement to a few seconds for web requests. A migration may take longer.
    await client.query("SET LOCAL statement_timeout = '10min'");
    await client.query("SELECT pg_advisory_xact_lock(653427041)");
    await client.query(`
      CREATE SCHEMA IF NOT EXISTS phase0;
      CREATE TABLE IF NOT EXISTS phase0.schema_migrations (
        name text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    const { rows } = await client.query<{ name: string; checksum: string }>(
      "SELECT name, checksum FROM phase0.schema_migrations ORDER BY name",
    );

    if (rows.some(({ name }, index) => files[index] !== name)) {
      throw new Error("Applied migrations differ from the ordered files.");
    }

    for (const [index, name] of files.entries()) {
      const sql = await readFile(join(directory, name), "utf8");
      const checksum = createHash("sha256").update(sql.replaceAll("\r\n", "\n")).digest("hex");
      if (index < rows.length) {
        if (rows[index]?.checksum !== checksum) throw new Error(`Applied migration changed: ${name}`);
        continue;
      }
      await client.query(sql);
      await client.query("INSERT INTO phase0.schema_migrations (name, checksum) VALUES ($1, $2)", [name, checksum]);
    }
    await client.query("COMMIT");
    console.log(`Verified ${files.length} migration(s).`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
