import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Pool } from "pg";

// Replays the conversion on earlier role names, then rolls everything back.
export async function verifyRoleConversion(pool: Pool) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("ALTER TABLE ops.memberships DROP CONSTRAINT memberships_role_check");
    const { rows: [branch] } = await db.query("SELECT id FROM ops.branches ORDER BY code LIMIT 1");
    const { rows: [staff] } = await db.query(
      "INSERT INTO ops.staff (provider,subject,name) VALUES ('demo','role-conversion','Role conversion') RETURNING id");
    for (const role of ["stock", "dispensing", "manager", "optometrist"]) {
      await db.query("INSERT INTO ops.memberships (staff_id,branch_id,role) VALUES ($1,$2,$3)", [staff.id, branch.id, role]);
    }
    await db.query("ALTER TABLE ops.memberships ADD CONSTRAINT memberships_role_check CHECK (role IN ('stock','counter','optometrist','dispensing','manager'))");
    await db.query(await readFile(new URL("../db/migrations/0018_three_roles.sql", import.meta.url), "utf8"));
    const { rows } = await db.query("SELECT role FROM ops.memberships WHERE staff_id=$1 ORDER BY role", [staff.id]);
    assert.deepEqual(rows.map(({ role }) => role), ["counter", "optometrist"]);
    await assert.rejects(db.query("INSERT INTO ops.memberships (staff_id,branch_id,role) VALUES ($1,$2,'manager')", [staff.id, branch.id]),
      /memberships_role_check/);
  } finally {
    await db.query("ROLLBACK");
    db.release();
  }
  console.log("Earlier stock, dispensing and manager grants convert to counter staff without losing other roles.");
}
