import type { PoolClient } from "pg";
import { lockBranch, lockPosition, scopeStock } from "./access.ts";
import { OperationError, type Actor } from "./identity.ts";
import { object, quantity, text, uuid } from "./validation.ts";

export type Units = { productId: string; quantity: number };
export type Params = { id: string };
export type Scope = { branchId?: string };
type Command = { requestKey: string };

export const scopeQuery = { querystring: object({ branchId: uuid }, []) };
export const positiveUnits = { ...quantity, minimum: 1 };
export const unitCost = { type: "integer", minimum: 0, maximum: 9999999999 };
export const amount = { type: "integer", minimum: 1, maximum: 999999999999 };
export const date = { type: "string", pattern: "^[2-9][0-9]{3}-[0-9]{2}-[0-9]{2}$" };
export const reference = text(80, 1);
export const commandFields = { requestKey: uuid };
export const transitionFields = { ...commandFields, version: { type: "integer", minimum: 1, maximum: 2147483647 } };
export const linesOf = (fields: Record<string, object>) => ({
  type: "array", minItems: 1, maxItems: 50, items: object({ productId: uuid, ...fields }),
});

export function requiredText(value: string, label: string) {
  const clean = value.trim();
  if (!clean) throw new OperationError(400, `${label} is required.`);
  return clean;
}

export function businessDate(value: string) {
  const stamp = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(stamp.valueOf()) || stamp.toISOString().slice(0, 10) !== value) {
    throw new OperationError(400, "Enter a valid calendar date.");
  }
  return value;
}

export function sortedLines<T extends Units>(lines: T[]) {
  const ordered = lines.map((line) => ({ ...line, productId: line.productId.toLowerCase() }))
    .sort((left, right) => left.productId.localeCompare(right.productId));
  if (new Set(ordered.map((line) => line.productId)).size !== ordered.length) {
    throw new OperationError(400, "Use each product only once per document.");
  }
  return ordered;
}

export async function checkProducts(db: PoolClient, lines: Units[]) {
  const { rowCount } = await db.query("SELECT id FROM ops.products WHERE id=ANY($1::uuid[])",
    [lines.map((line) => line.productId)]);
  if (rowCount !== lines.length) throw new OperationError(400, "A selected product does not exist.");
}

export async function runCommand<T>(db: PoolClient, actor: Actor, branchId: string, operation: string,
  command: Command, work: () => Promise<T>) {
  await scopeStock(db, actor, branchId, true);
  const payload = JSON.stringify({ operation, command });
  const key = [actor.id, command.requestKey, branchId, payload];
  const claimed = await db.query(
    `INSERT INTO ops.procurement_requests (actor_id, request_key, branch_id, payload)
     VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, key,
  );
  if (!claimed.rowCount) {
    const { rows } = await db.query<{ matches: boolean; result: T }>(
      `SELECT branch_id=$3 AND payload=$4::jsonb AS matches, result
       FROM ops.procurement_requests WHERE actor_id=$1 AND request_key=$2`, key,
    );
    if (!rows[0]?.matches) throw new OperationError(409, "This request key was already used for a different action.");
    return rows[0].result;
  }
  await lockBranch(db, actor, branchId);
  const result = await work();
  await db.query("UPDATE ops.procurement_requests SET result=$3 WHERE actor_id=$1 AND request_key=$2",
    [actor.id, command.requestKey, JSON.stringify(result)]);
  return result;
}

export function checkVersion(actual: number, expected: number) {
  if (actual !== expected) throw new OperationError(409, "This document changed. Refresh it and review the current status.");
}

type Posting = {
  branchId: string; productId: string; delta: number; actorId: string;
  kind: "purchase_receipt" | "transfer_dispatch" | "transfer_receipt";
  reason: string; reference: string;
};

// Call with lines sorted by product ID so operations lock stock positions in the same order.
export async function postStock(db: PoolClient, posting: Posting) {
  const { branchId, productId, delta, actorId, kind, reason, reference } = posting;
  const { onHand, reserved } = await lockPosition(db, branchId, productId);
  if (onHand + delta < reserved) {
    throw new OperationError(409, "Available stock changed or is reserved. Review the source quantities.");
  }
  if (onHand + delta > 999999999) throw new OperationError(409, "This posting exceeds the supported stock balance.");
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO ops.movements (branch_id,product_id,actor_id,kind,quantity_delta,reason,reference)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [branchId, productId, actorId, kind, delta, reason, reference],
  );
  return rows[0]!.id;
}
