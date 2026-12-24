// Seals records saved before encryption, and moves sealed ones to the newest key. Safe to stop and run again.
import { createPool } from "./pool.ts";
import { encryptionKeys, seal, sealIdentifier, sealPurpose, unseal } from "../ops/sealing.ts";

const { current } = encryptionKeys();
const pool = createPool();
const files = [["staff_documents", sealPurpose.staffFile], ["clinical_documents", sealPurpose.clinicalFile]] as const;

async function inBatches(work: (db: import("pg").PoolClient) => Promise<number>) {
  let total = 0;
  for (;;) {
    const db = await pool.connect();
    try {
      await db.query("BEGIN; SET LOCAL statement_timeout = '1min'");
      const done = await work(db);
      await db.query("COMMIT");
      total += done;
      if (!done) return total;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }
}

try {
  const identifiers = await inBatches(async (db) => {
    const { rows } = await db.query<{ employeeId: string; field: string; value: string | null; sealed: Buffer | null; version: number | null }>(
      `SELECT employee_id AS "employeeId",field,value,sealed,key_version AS version FROM ops.staff_identifiers
       WHERE key_version IS DISTINCT FROM $1 LIMIT 100 FOR UPDATE`, [current]);
    for (const row of rows) {
      const purpose = sealPurpose.identifier(row.employeeId, row.field);
      const plain = row.value ?? unseal(row.sealed!, row.version, purpose).toString();
      const next = sealIdentifier(plain, row.employeeId, row.field);
      if (unseal(next.sealed, next.version, purpose).toString() !== plain) throw new Error("A sealed number did not read back. Nothing in this batch was changed.");
      await db.query(`UPDATE ops.staff_identifiers SET value=NULL,sealed=$3,last_four=$4,key_version=$5 WHERE employee_id=$1 AND field=$2`,
        [row.employeeId, row.field, next.sealed, next.lastFour, next.version]);
    }
    return rows.length;
  });
  console.log(`Government numbers sealed: ${identifiers}.`);
  for (const [table, purposeFor] of files) {
    const count = await inBatches(async (db) => {
      const { rows } = await db.query<{ id: string; content: Buffer; version: number | null }>(
        `SELECT id,content,key_version AS version FROM ops.${table} WHERE key_version IS DISTINCT FROM $1 LIMIT 10 FOR UPDATE`, [current]);
      for (const row of rows) {
        const plain = unseal(row.content, row.version, purposeFor(row.id));
        const next = seal(plain, purposeFor(row.id));
        if (!unseal(next.sealed, next.version, purposeFor(row.id)).equals(plain)) throw new Error("A sealed file did not read back. Nothing in this batch was changed.");
        await db.query(`UPDATE ops.${table} SET content=$2,key_version=$3 WHERE id=$1`, [row.id, next.sealed, next.version]);
      }
      return rows.length;
    });
    console.log(`${table.replace("_", " ")} sealed: ${count}.`);
  }
} finally {
  await pool.end();
}
