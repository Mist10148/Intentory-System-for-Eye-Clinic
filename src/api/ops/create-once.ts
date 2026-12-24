import { createHash } from "node:crypto";
import type { FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction } from "./access.ts";
import { OperationError, type Actor } from "./identity.ts";

type Keyed = Pick<FastifyRequest, "headers" | "body" | "url">;
const keyPattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// Runs a create once per Idempotency-Key. A retry after a lost reply gets the first result, not a second record.
// Only a result with an id or a saved flag is remembered, so a duplicate warning can be answered with the same form.
export function createOnce<T extends object>(pool: Pool, request: Keyed, actor: Actor, work: (db: PoolClient) => Promise<T>) {
  const key = String(request.headers["idempotency-key"] ?? "").toLowerCase();
  if (key && !keyPattern.test(key)) throw new OperationError(400, "The retry key is not valid.");
  if (!key) return inTransaction(pool, work);
  const hash = createHash("sha256").update(JSON.stringify([request.url, request.body ?? null])).digest("hex");
  return inTransaction(pool, async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,67114))", [actor.id + key]);
    const { rows: [earlier] } = await db.query<{ hash: string; result: T }>(
      "SELECT request_hash AS hash,result FROM ops.request_keys WHERE staff_id=$1 AND request_key=$2", [actor.id, key]);
    if (earlier) {
      if (earlier.hash !== hash) throw new OperationError(409, "This reference belongs to a different submission.");
      return earlier.result;
    }
    const result = await work(db);
    if ("id" in result || "saved" in result) {
      await db.query("INSERT INTO ops.request_keys (staff_id,request_key,request_hash,result) VALUES ($1,$2,$3,$4)",
        [actor.id, key, hash, JSON.stringify(result)]);
    }
    return result;
  });
}
