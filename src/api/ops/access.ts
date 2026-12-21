import type { Pool, PoolClient } from "pg";
import { OperationError, type Actor } from "./identity.ts";

export const readStockRoles = ["stock", "counter", "dispensing"];
export const writeStockRoles = ["stock"];

export function requireOwner(actor: Actor) {
  if (!actor.owner) throw new OperationError(403, "Owner access is required.");
}

export async function allowedBranches(db: Pool | PoolClient, actor: Actor, roles: string[]) {
  const { rows } = await db.query<{ id: string }>(
    `SELECT b.id FROM ops.branches b WHERE $1 OR EXISTS (
       SELECT 1 FROM ops.memberships m WHERE m.staff_id = $2
       AND m.branch_id = b.id AND (cardinality($3::text[]) = 0 OR m.role = ANY($3))
     )`,
    [actor.owner, actor.id, roles],
  );
  return rows.map(({ id }) => id);
}

export async function scopeStock(db: Pool | PoolClient, actor: Actor, branchId?: string, ledger = false) {
  const ids = await allowedBranches(db, actor, ledger ? writeStockRoles : readStockRoles);
  branchId = branchId?.toLowerCase();
  if (branchId && !ids.includes(branchId)) throw new OperationError(403, "This branch is outside your stock access.");
  if (!actor.owner && ids.length === 0) throw new OperationError(403, "Stock access is required.");
  return branchId ? [branchId] : ids;
}

export async function lockBranch(db: PoolClient, actor: Actor, branchId: string) {
  const { rows } = await db.query<{ active: boolean }>(
    `SELECT b.active FROM ops.branches b WHERE b.id = $1 AND ($2 OR EXISTS (
       SELECT 1 FROM ops.memberships m WHERE m.staff_id = $3 AND m.branch_id = b.id AND m.role = 'stock'
     )) FOR SHARE`,
    [branchId, actor.owner, actor.id],
  );
  if (!rows[0]) throw new OperationError(403, "Stock changes are outside your branch permissions.");
  if (!rows[0].active) throw new OperationError(409, "Archived branches are read-only.");
}

export async function lockPosition(db: PoolClient, branchId: string, productId: string) {
  await db.query("INSERT INTO ops.stock_positions (branch_id,product_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
    [branchId, productId]);
  await db.query("SELECT 1 FROM ops.stock_positions WHERE branch_id=$1 AND product_id=$2 FOR UPDATE", [branchId, productId]);
  const { rows } = await db.query<{ onHand: number; reserved: number }>(
    `SELECT on_hand::double precision AS "onHand", reserved::double precision AS reserved
     FROM ops.position_balances WHERE branch_id=$1 AND product_id=$2`, [branchId, productId],
  );
  return rows[0]!;
}

export async function inTransaction<T>(pool: Pool, work: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const value = await work(db);
    await db.query("COMMIT");
    return value;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
