import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { inTransaction, lockBranch, requireOwner, scopeStock } from "./access.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { body, categories, idParams, object, quantity, text, uuid } from "./validation.ts";

type Filter = { branchId?: string; productId?: string; search?: string; category?: string; lowOnly?: boolean; offset?: number };
type Product = { sku: string; barcode: string | null; name: string; category: string; variant: string; reorderPoint: number };
type Adjustment = {
  branchId: string; productId: string; kind: "receipt" | "issue" | "count";
  quantity: number; expectedOnHand?: number; reason: string; reference?: string;
  correctsId?: string; requestKey: string;
};

const productFields = {
  sku: { ...text(40, 1), pattern: "^[A-Za-z0-9][A-Za-z0-9._-]*$" },
  barcode: { type: ["string", "null"], maxLength: 60, pattern: "^[A-Za-z0-9][A-Za-z0-9._-]*$" },
  name: text(120, 1),
  category: { type: "string", enum: categories },
  variant: text(120),
  reorderPoint: quantity,
};
const fields = {
  branchId: uuid,
  productId: uuid,
  search: text(120),
};
const adjustmentFields = {
  branchId: uuid, productId: uuid, kind: { type: "string", enum: ["receipt", "issue", "count"] },
  quantity, expectedOnHand: { type: "integer", minimum: 0, maximum: 999999999 },
  reason: text(240, 1), reference: text(80), correctsId: uuid, requestKey: uuid,
};

function productValues(product: Product) {
  const name = product.name.trim();
  if (!name) throw new OperationError(400, "Product name is required.");
  return [product.sku.toUpperCase(), product.barcode?.toUpperCase() ?? null,
    name, product.category, product.variant.trim(), product.reorderPoint];
}

export function registerInventory(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Querystring: Filter }>("/api/inventory", { schema: {
    querystring: object({ ...fields, category: { type: "string", enum: categories }, lowOnly: { type: "boolean" } }, []),
  } }, async (request) => {
    const actor = await currentActor(request);
    const q = request.query;
    const ids = await scopeStock(pool, actor, q.branchId);
    const { rows } = await pool.query(
      `SELECT p.id AS "productId", p.sku, p.barcode, p.name, p.category, p.variant,
         p.reorder_point AS "productReorderPoint", b.id AS "branchId", b.name AS "branchName", b.active,
         COALESCE(v.on_hand,0)::double precision AS "onHand", COALESCE(v.reserved,0)::double precision AS reserved,
         (COALESCE(v.on_hand,0)-COALESCE(v.reserved,0))::double precision AS available,
         v.reorder_override AS "reorderOverride",
         COALESCE(v.reorder_override,p.reorder_point) AS "reorderPoint",
         COALESCE(v.on_hand,0)-COALESCE(v.reserved,0) <= COALESCE(v.reorder_override,p.reorder_point) AS low
       FROM ops.products p CROSS JOIN ops.branches b
       LEFT JOIN ops.position_balances v ON v.branch_id=b.id AND v.product_id=p.id
       WHERE b.id = ANY($1::uuid[]) AND ($2::uuid IS NULL OR p.id=$2)
         AND ($3::text IS NULL OR strpos(lower(concat_ws(' ',p.sku,p.barcode,p.name,p.category,p.variant)),lower($3))>0)
         AND ($4::text IS NULL OR p.category=$4)
         AND (NOT $5 OR COALESCE(v.on_hand,0)-COALESCE(v.reserved,0) <= COALESCE(v.reorder_override,p.reorder_point))
       ORDER BY p.name, p.sku, b.name`,
      [ids, q.productId ?? null, q.search?.trim() || null, q.category ?? null, q.lowOnly ?? false],
    );
    return rows;
  });

  app.post<{ Body: Product }>("/api/products", { schema: body(productFields) }, async (request, reply) => {
    requireOwner(await currentActor(request));
    const { rows } = await pool.query(
      "INSERT INTO ops.products (sku, barcode, name, category, variant, reorder_point) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
      productValues(request.body),
    );
    return reply.code(201).send(rows[0]);
  });

  app.put<{ Params: { id: string }; Body: Product }>("/api/products/:id",
    { schema: { ...idParams, ...body(productFields) } }, async (request) => {
      requireOwner(await currentActor(request));
      const { rows } = await pool.query(
        "UPDATE ops.products SET sku=$2, barcode=$3, name=$4, category=$5, variant=$6, reorder_point=$7 WHERE id=$1 RETURNING id",
        [request.params.id, ...productValues(request.body)],
      );
      if (!rows[0]) throw new OperationError(404, "Product not found.");
      return rows[0];
    });

  app.put<{ Body: { branchId: string; productId: string; reorderOverride: number | null } }>
    ("/api/inventory/reorder-point", { schema: body({ branchId: uuid, productId: uuid,
      reorderOverride: { ...quantity, type: ["integer", "null"] } }) }, async (request, reply) => {
    const actor = await currentActor(request);
    const { branchId, productId, reorderOverride } = request.body;
    await inTransaction(pool, async (db) => {
      await lockBranch(db, actor, branchId);
      const product = await db.query("SELECT 1 FROM ops.products WHERE id=$1", [productId]);
      if (!product.rowCount) throw new OperationError(404, "Product not found.");
      await db.query(
        `INSERT INTO ops.stock_positions (branch_id,product_id,reorder_override) VALUES ($1,$2,$3)
         ON CONFLICT (branch_id,product_id) DO UPDATE SET reorder_override = EXCLUDED.reorder_override`,
        [branchId, productId, reorderOverride],
      );
    });
    return reply.code(204).send();
  });

  app.get<{ Querystring: Filter }>("/api/ledger", { schema: {
    querystring: object({ ...fields, offset: { type: "integer", minimum: 0, maximum: 1000000 } }, []),
  } }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, productId, search, offset = 0 } = request.query;
    const ids = await scopeStock(pool, actor, branchId, true);
    const { rows } = await pool.query(
      `SELECT m.id, m.branch_id AS "branchId", b.name AS "branchName", m.product_id AS "productId",
         p.sku, p.name, s.name AS actor, m.kind, m.quantity_delta AS delta, m.reason, m.reference,
         m.corrects_id AS "correctsId", m.created_at AS "createdAt"
       FROM ops.movements m JOIN ops.branches b ON b.id=m.branch_id
       JOIN ops.products p ON p.id=m.product_id JOIN ops.staff s ON s.id=m.actor_id
       WHERE m.branch_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR m.product_id=$2)
       AND ($3::text IS NULL OR strpos(lower(concat_ws(' ',p.sku,p.name,p.barcode,m.kind,m.reason,m.reference,m.id::text)),lower($3))>0)
       ORDER BY m.created_at DESC, m.id DESC LIMIT 51 OFFSET $4`,
      [ids, productId ?? null, search?.trim() || null, offset],
    );
    return { entries: rows.slice(0, 50), nextOffset: rows.length > 50 ? offset + 50 : null };
  });

  app.post<{ Body: Adjustment }>("/api/inventory/adjustments", { schema: body(adjustmentFields,
    ["branchId", "productId", "kind", "quantity", "reason", "requestKey"]) }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, productId, kind, quantity: entered, expectedOnHand, correctsId, requestKey } = request.body;
    const reason = request.body.reason.trim();
    const reference = request.body.reference?.trim() || `MAN-${requestKey}`;
    if (!reason || (kind !== "count" && entered === 0) || (kind === "count" && expectedOnHand === undefined)) {
      throw new OperationError(400, "Supply a reason, a valid quantity, and the displayed on-hand value for a count.");
    }

    return inTransaction(pool, async (db) => {
      const payload = JSON.stringify({ branchId, productId, kind, entered, expectedOnHand, reason, reference, correctsId });
      const reservation = await db.query(
        "INSERT INTO ops.adjustment_requests (actor_id,request_key,payload) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",
        [actor.id, requestKey, payload],
      );
      if (!reservation.rowCount) {
        const { rows } = await db.query(
          "SELECT payload=$3::jsonb AS matches, result FROM ops.adjustment_requests WHERE actor_id=$1 AND request_key=$2",
          [actor.id, requestKey, payload],
        );
        if (!rows[0]?.matches) throw new OperationError(409, "This request key was already used for a different adjustment.");
        const authorized = await scopeStock(db, actor, branchId, true);
        if (!authorized.length) throw new OperationError(403, "Stock access is required.");
        return rows[0].result;
      }

      await lockBranch(db, actor, branchId);
      if (!(await db.query("SELECT 1 FROM ops.products WHERE id=$1", [productId])).rowCount) {
        throw new OperationError(404, "Product not found.");
      }
      if (correctsId && !(await db.query(
        "SELECT 1 FROM ops.movements WHERE id=$1 AND branch_id=$2 AND product_id=$3",
        [correctsId, branchId, productId],
      )).rowCount) throw new OperationError(400, "The corrected movement must belong to this branch and SKU.");

      await db.query("INSERT INTO ops.stock_positions (branch_id,product_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [branchId, productId]);
      await db.query("SELECT 1 FROM ops.stock_positions WHERE branch_id=$1 AND product_id=$2 FOR UPDATE", [branchId, productId]);
      const { rows } = await db.query<{ onHand: number; reserved: number }>(
        `SELECT on_hand::double precision AS "onHand", reserved::double precision AS reserved
         FROM ops.position_balances WHERE branch_id=$1 AND product_id=$2`,
        [branchId, productId],
      );
      const { onHand, reserved } = rows[0]!;
      if (kind === "count" && onHand !== expectedOnHand) {
        throw new OperationError(409, "On-hand stock changed. Refresh inventory and confirm the count again.");
      }
      const delta = kind === "count" ? entered - onHand : kind === "issue" ? -entered : entered;
      const next = onHand + delta;
      if (next < reserved) throw new OperationError(409, "This adjustment would consume reserved or unavailable stock.");
      if (next > 999999999) throw new OperationError(409, "This adjustment exceeds the supported stock balance.");
      let movementId: string | null = null;
      if (delta !== 0) {
        const result = await db.query<{ id: string }>(
          `INSERT INTO ops.movements (branch_id,product_id,actor_id,kind,quantity_delta,reason,reference,corrects_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [branchId, productId, actor.id, kind, delta, reason, reference, correctsId ?? null],
        );
        movementId = result.rows[0]!.id;
      }
      const result = { movementId, delta, onHand: next, reserved, available: next - reserved };
      await db.query("UPDATE ops.adjustment_requests SET result=$3 WHERE actor_id=$1 AND request_key=$2",
        [actor.id, requestKey, JSON.stringify(result)]);
      return result;
    });
  });
}
