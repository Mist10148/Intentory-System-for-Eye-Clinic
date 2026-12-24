// Import this first in a check that changes staff or other audited records.
// The audit log cannot be cleaned up by design, so the check gets a new database and removes the whole thing.
import { randomUUID } from "node:crypto";
import pg from "pg";
import { requireSyntheticDatabase } from "../src/api/db/pool.ts";

const url = requireSyntheticDatabase();
const name = `optical_check_${randomUUID().replaceAll("-", "")}`;
const server = new URL(url);
server.pathname = "/postgres";

async function run(statement: string) {
  const client = new pg.Client({ connectionString: server.href, connectionTimeoutMillis: 3_000 });
  await client.connect();
  try { await client.query(statement); } finally { await client.end(); }
}

await run(`CREATE DATABASE "${name}"`);
url.pathname = "/" + name;
process.env.DATABASE_URL = url.href;
export const removeOwnDatabase = () => run(`DROP DATABASE "${name}" WITH (FORCE)`);
try {
  await import("../src/api/db/migrate.ts");
  await import("../src/api/db/seed.ts");
} catch (error) {
  await removeOwnDatabase();
  throw error;
}
