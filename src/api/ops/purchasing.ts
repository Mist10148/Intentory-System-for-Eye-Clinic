import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction, lockBranch, lockPosition, scopeStock } from "./access.ts";
import { OperationError, type Actor, type CurrentActor } from "./identity.ts";
import { amount, businessDate, checkProducts, checkVersion, commandFields, date, linesOf,
  positiveUnits, postStock, reference, requiredText, runCommand, scopeQuery, sortedLines, transitionFields,
  unitCost, type Params, type Scope, type Units } from "./procurement.ts";
import { body, idParams, object, uuid, text } from "./validation.ts";

type Supplier = { branchId: string; name: string; contact: string; requestKey: string };
type CostedLine = Units & { unitCost: number };
type Order = { branchId: string; supplierId: string; expectedDate: string; notes: string; lines: CostedLine[]; requestKey: string };
type Receipt = { version: number; requestKey: string; reference: string; lines: Units[] };
type Bill = { reference: string; dueDate: string; amount: number; requestKey: string };
type Payment = { reference: string; paidDate: string; amount: number; requestKey: string };
type Position = { branchId: string; productId: string };
type ReorderDefaults = Position & { supplierId: string; quantity: number; unitCost: number; leadDays: number };
type Reorder = Position & Pick<ReorderDefaults, "supplierId" | "quantity" | "unitCost"> & { requestKey: string };
type OrderRow = { id: string; branchId: string; supplierId: string; version: number };

const supplierFields = { branchId: uuid, name: text(120, 1), contact: text(240) };
const positionFields = { branchId: uuid, productId: uuid };

const openLines = `
  SELECT l.product_id AS "productId", p.sku, p.name, l.quantity, l.unit_cost::float8 AS "unitCost",
    COALESCE(r.received,0)::int AS received, (l.quantity-COALESCE(r.received,0))::int AS remaining
  FROM ops.purchase_lines l JOIN ops.products p ON p.id=l.product_id
  LEFT JOIN LATERAL (
    SELECT sum(quantity) AS received FROM ops.purchase_receipt_lines
    WHERE order_id=l.order_id AND product_id=l.product_id
  ) r ON true WHERE l.order_id=$1 ORDER BY p.sku`;

const orderSummaries = `
  SELECT o.id, o.branch_id AS "branchId", o.supplier_id AS "supplierId", o.supplier_name AS "supplier",
    b.name AS "branchName", o.version, o.expected_date::text AS "expectedDate", o.notes, o.created_at AS "createdAt",
    q.ordered, q.received, q.ordered-q.received AS remaining
  FROM ops.purchase_orders o JOIN ops.branches b ON b.id=o.branch_id
  CROSS JOIN LATERAL (
    SELECT (SELECT sum(quantity)::int FROM ops.purchase_lines WHERE order_id=o.id) AS ordered,
      (SELECT COALESCE(sum(quantity),0)::int FROM ops.purchase_receipt_lines WHERE order_id=o.id) AS received
  ) q`;

const reorderRows = `
  SELECT b.id AS "branchId", p.id AS "productId", p.sku, p.name, b.name AS "branchName",
    COALESCE(v.on_hand-v.reserved,0)::float8 AS available, COALESCE(v.reorder_override,p.reorder_point) AS "reorderPoint",
    d.supplier_id AS "supplierId", s.name AS supplier, d.quantity, d.unit_cost::float8 AS "unitCost", d.lead_days AS "leadDays",
    COALESCE(pending.units,0)::float8 AS pending, greatest(0,d.quantity-COALESCE(pending.units,0))::int AS "orderQuantity"
  FROM ops.branches b CROSS JOIN ops.products p
  LEFT JOIN ops.position_balances v ON v.branch_id=b.id AND v.product_id=p.id
  LEFT JOIN ops.reorder_defaults d ON d.branch_id=b.id AND d.product_id=p.id
  LEFT JOIN ops.suppliers s ON s.id=d.supplier_id
  LEFT JOIN LATERAL (
    SELECT sum(l.quantity-COALESCE((
      SELECT sum(r.quantity) FROM ops.purchase_receipt_lines r WHERE r.order_id=l.order_id AND r.product_id=l.product_id
    ),0)) AS units FROM ops.purchase_orders o JOIN ops.purchase_lines l ON l.order_id=o.id
    WHERE o.branch_id=b.id AND l.product_id=p.id
  ) pending ON true
  WHERE b.active AND b.id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR p.id=$2)
    AND COALESCE(v.on_hand-v.reserved,0) <= COALESCE(v.reorder_override,p.reorder_point)`;

async function supplierFor(db: PoolClient, branchId: string, supplierId: string) {
  const { rows } = await db.query<{ name: string }>(
    "SELECT name FROM ops.suppliers WHERE id=$1 AND branch_id=$2", [supplierId, branchId],
  );
  if (!rows[0]) throw new OperationError(400, "Choose a supplier from the receiving branch.");
  return rows[0].name;
}

async function createOrder(db: PoolClient, actor: Actor, input: Omit<Order, "requestKey">) {
  const { branchId, supplierId, expectedDate, notes, lines } = input;
  const total = lines.reduce((sum, line) => sum + BigInt(line.quantity) * BigInt(line.unitCost), 0n);
  if (total > 999999999999n) throw new OperationError(400, "This order exceeds the supported amount.");
  const supplierName = await supplierFor(db, branchId, supplierId);
  await checkProducts(db, lines);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO ops.purchase_orders (branch_id,supplier_id,supplier_name,expected_date,notes,created_by)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [branchId, supplierId, supplierName, expectedDate, notes, actor.id],
  );
  const id = rows[0]!.id;
  for (const line of lines) {
    await db.query("INSERT INTO ops.purchase_lines (order_id,product_id,quantity,unit_cost) VALUES ($1,$2,$3,$4)",
      [id, line.productId, line.quantity, line.unitCost]);
  }
  return { id, version: 1 };
}

async function orderFor(pool: Pool | PoolClient, actor: Actor, id: string) {
  const ids = await scopeStock(pool, actor, undefined, true);
  const { rows } = await pool.query<OrderRow>(
    `SELECT id, branch_id AS "branchId", supplier_id AS "supplierId", version FROM ops.purchase_orders
     WHERE id=$1 AND branch_id=ANY($2::uuid[])`, [id, ids],
  );
  if (!rows[0]) throw new OperationError(404, "Purchase order not found in your branches.");
  return rows[0];
}

export function registerPurchasing(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Querystring: Scope }>("/api/suppliers", { schema: scopeQuery }, async (request) => {
    const ids = await scopeStock(pool, await currentActor(request), request.query.branchId, true);
    const { rows } = await pool.query(
      `SELECT s.id, s.branch_id AS "branchId", b.name AS "branchName", s.name, s.contact
       FROM ops.suppliers s JOIN ops.branches b ON b.id=s.branch_id WHERE s.branch_id=ANY($1::uuid[]) ORDER BY s.name, b.name`, [ids],
    );
    return rows;
  });

  app.post<{ Body: Supplier }>("/api/suppliers", { schema: body({ ...supplierFields, ...commandFields }) }, async (request) => {
    const actor = await currentActor(request);
    const input = request.body;
    return inTransaction(pool, (db) => runCommand(db, actor, input.branchId, "supplier", input, async () => {
      const { rows } = await db.query(
        "INSERT INTO ops.suppliers (branch_id,name,contact,updated_by) VALUES ($1,$2,$3,$4) RETURNING id",
        [input.branchId, requiredText(input.name, "Supplier name"), input.contact.trim(), actor.id],
      );
      return rows[0];
    }));
  });

  app.put<{ Params: Params; Body: Omit<Supplier, "requestKey"> }>("/api/suppliers/:id",
    { schema: { ...idParams, ...body(supplierFields) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, name, contact } = request.body;
      return inTransaction(pool, async (db) => {
        await lockBranch(db, actor, branchId);
        const { rows } = await db.query(
          `UPDATE ops.suppliers SET name=$3, contact=$4, updated_by=$5, updated_at=now()
           WHERE id=$1 AND branch_id=$2 RETURNING id`,
          [request.params.id, branchId, requiredText(name, "Supplier name"), contact.trim(), actor.id],
        );
        if (!rows[0]) throw new OperationError(404, "Supplier not found in this branch.");
        return rows[0];
      });
    });

  app.get<{ Querystring: Scope }>("/api/purchase-orders", { schema: scopeQuery }, async (request) => {
    const ids = await scopeStock(pool, await currentActor(request), request.query.branchId, true);
    return (await pool.query(`${orderSummaries} WHERE o.branch_id=ANY($1::uuid[]) ORDER BY o.created_at DESC, o.id`, [ids])).rows;
  });

  app.get<{ Querystring: Scope }>("/api/supplier-payables", { schema: scopeQuery }, async (request) => {
    const ids = await scopeStock(pool, await currentActor(request), request.query.branchId, true);
    return (await pool.query(
      `SELECT b.id,b.order_id AS "orderId",b.branch_id AS "branchId",o.supplier_name AS supplier,
         branch.name AS "branchName",b.reference,b.due_date::text AS "dueDate",b.amount::float8 AS amount,
         p.paid::float8 AS paid,(b.amount-p.paid)::float8 AS outstanding
       FROM ops.supplier_bills b JOIN ops.purchase_orders o ON o.id=b.order_id
       JOIN ops.branches branch ON branch.id=b.branch_id CROSS JOIN LATERAL (
         SELECT COALESCE(sum(amount),0) AS paid FROM ops.supplier_payments WHERE bill_id=b.id
       ) p WHERE b.branch_id=ANY($1::uuid[]) ORDER BY (b.amount=p.paid),b.due_date,b.id`, [ids],
    )).rows;
  });

  app.get<{ Params: Params }>("/api/purchase-orders/:id", { schema: idParams }, async (request) => {
    const actor = await currentActor(request);
    const { id } = request.params;
    return inTransaction(pool, async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await orderFor(db, actor, id);
      const { rows } = await db.query(`${orderSummaries} WHERE o.id=$1`, [id]);
      const lines = (await db.query(openLines, [id])).rows;
      const receipts = (await db.query(
        `SELECT r.id, r.reference, s.name AS actor, r.created_at AS "createdAt",
          jsonb_agg(jsonb_build_object('productId',l.product_id,'quantity',l.quantity,'movementId',l.movement_id)
            ORDER BY l.product_id) AS lines
         FROM ops.purchase_receipts r JOIN ops.purchase_receipt_lines l ON l.receipt_id=r.id
         JOIN ops.staff s ON s.id=r.actor_id WHERE r.order_id=$1 GROUP BY r.id,s.name ORDER BY r.created_at,r.id`, [id],
      )).rows;
      const bills = (await db.query(
        `SELECT b.id, b.reference, b.due_date::text AS "dueDate", b.amount::float8 AS amount, s.name AS actor,
          (b.amount-p.paid)::float8 AS outstanding, p.paid::float8 AS paid, p.payments
         FROM ops.supplier_bills b JOIN ops.staff s ON s.id=b.actor_id CROSS JOIN LATERAL (
           SELECT COALESCE(sum(x.amount),0) AS paid, COALESCE(jsonb_agg(
             jsonb_build_object('id',x.id,'reference',x.reference,'amount',x.amount,'paidDate',x.paid_date,'actor',a.name)
             ORDER BY x.created_at,x.id),'[]'::jsonb) AS payments
           FROM ops.supplier_payments x JOIN ops.staff a ON a.id=x.actor_id WHERE x.bill_id=b.id
         ) p WHERE b.order_id=$1 ORDER BY b.created_at,b.id`, [id],
      )).rows;
      return { ...rows[0], lines, receipts, bills };
    });
  });

  app.post<{ Body: Order }>("/api/purchase-orders", { schema: body({
    branchId: uuid, supplierId: uuid, expectedDate: date, notes: text(240),
    lines: linesOf({ quantity: positiveUnits, unitCost }), ...commandFields,
  }) }, async (request) => {
    const actor = await currentActor(request);
    const input = { ...request.body, lines: sortedLines(request.body.lines) };
    return inTransaction(pool, (db) => runCommand(db, actor, input.branchId, "purchase", input, () =>
      createOrder(db, actor, { ...input, expectedDate: businessDate(input.expectedDate), notes: input.notes.trim() })));
  });

  app.post<{ Params: Params; Body: Receipt }>("/api/purchase-orders/:id/receipts",
    { schema: { ...idParams, ...body({ ...transitionFields, reference: text(80), lines: linesOf({ quantity: positiveUnits }) }) } },
    async (request) => {
      const actor = await currentActor(request);
      const { id } = request.params;
      const input = { ...request.body, id, lines: sortedLines(request.body.lines) };
      return inTransaction(pool, async (db) => {
        const { branchId } = await orderFor(db, actor, id);
        return runCommand(db, actor, branchId, "purchase receipt", input, async () => {
          const locked = await db.query<{ version: number }>("SELECT version FROM ops.purchase_orders WHERE id=$1 FOR UPDATE", [id]);
          checkVersion(locked.rows[0]!.version, input.version);
          const { rows } = await db.query<{ productId: string; remaining: number }>(openLines, [id]);
          const remaining = new Map(rows.map((row) => [row.productId, row.remaining]));
          if (input.lines.some((line) => line.quantity > (remaining.get(line.productId) ?? 0))) {
            throw new OperationError(409, "Receipt quantities must fit the remaining quantities on this order.");
          }
          const receipt = await db.query<{ id: string }>(
            "INSERT INTO ops.purchase_receipts (order_id,reference,actor_id) VALUES ($1,$2,$3) RETURNING id",
            [id, input.reference.trim(), actor.id],
          );
          const receiptId = receipt.rows[0]!.id;
          for (const line of input.lines) {
            const movementId = await postStock(db, {
              branchId, productId: line.productId, actorId: actor.id, delta: line.quantity,
              kind: "purchase_receipt", reason: "Purchase receipt", reference: `PR-${receiptId}`,
            });
            await db.query(
              `INSERT INTO ops.purchase_receipt_lines (receipt_id,order_id,product_id,quantity,movement_id)
               VALUES ($1,$2,$3,$4,$5)`, [receiptId, id, line.productId, line.quantity, movementId],
            );
            remaining.set(line.productId, remaining.get(line.productId)! - line.quantity);
          }
          await db.query("UPDATE ops.purchase_orders SET version=version+1 WHERE id=$1", [id]);
          return { id: receiptId, version: input.version + 1, remaining: [...remaining.values()].reduce((sum, units) => sum + units, 0) };
        });
      });
    });

  app.post<{ Params: Params; Body: Bill }>("/api/purchase-orders/:id/bills",
    { schema: { ...idParams, ...body({ reference, dueDate: date, amount, ...commandFields }) } }, async (request) => {
      const actor = await currentActor(request);
      const input = { ...request.body, orderId: request.params.id };
      return inTransaction(pool, async (db) => {
        const { branchId, supplierId } = await orderFor(db, actor, input.orderId);
        return runCommand(db, actor, branchId, "supplier bill", input, async () => {
          const { rows } = await db.query(
            `INSERT INTO ops.supplier_bills (order_id,branch_id,supplier_id,reference,due_date,amount,actor_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (supplier_id,lower(reference)) DO NOTHING RETURNING id`,
            [input.orderId, branchId, supplierId, requiredText(input.reference, "Supplier reference"),
              businessDate(input.dueDate), input.amount, actor.id],
          );
          if (!rows[0]) throw new OperationError(409, "This supplier bill reference is already recorded.");
          return rows[0];
        });
      });
    });

  app.post<{ Params: Params; Body: Payment }>("/api/supplier-bills/:id/payments",
    { schema: { ...idParams, ...body({ reference, paidDate: date, amount, ...commandFields }) } }, async (request) => {
      const actor = await currentActor(request);
      const input = { ...request.body, billId: request.params.id };
      return inTransaction(pool, async (db) => {
        const ids = await scopeStock(db, actor, undefined, true);
        const { rows } = await db.query<{ branchId: string }>(
          `SELECT branch_id AS "branchId" FROM ops.supplier_bills WHERE id=$1 AND branch_id=ANY($2::uuid[])`, [input.billId, ids],
        );
        if (!rows[0]) throw new OperationError(404, "Supplier bill not found in your branches.");
        return runCommand(db, actor, rows[0].branchId, "supplier payment", input, async () => {
          // Keep the payable stable across competing payments without updating its original record.
          await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 29718))", [input.billId.toLowerCase()]);
          const balance = await db.query<{ outstanding: number }>(
            `SELECT (b.amount-COALESCE(sum(p.amount),0))::float8 AS outstanding
             FROM ops.supplier_bills b LEFT JOIN ops.supplier_payments p ON p.bill_id=b.id WHERE b.id=$1 GROUP BY b.id`, [input.billId],
          );
          const { outstanding } = balance.rows[0]!;
          if (input.amount > outstanding) throw new OperationError(409, "Payment exceeds the supplier bill balance.");
          const saved = await db.query<{ id: string }>(
            `INSERT INTO ops.supplier_payments (bill_id,reference,paid_date,amount,actor_id) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (bill_id,lower(reference)) DO NOTHING RETURNING id`,
            [input.billId, requiredText(input.reference, "Payment reference"), businessDate(input.paidDate), input.amount, actor.id],
          );
          if (!saved.rows[0]) throw new OperationError(409, "This payment reference is already recorded on the bill.");
          return { id: saved.rows[0].id, outstanding: outstanding - input.amount };
        });
      });
    });

  app.get<{ Querystring: Scope & { productId?: string } }>("/api/reorder-suggestions",
    { schema: { querystring: object(positionFields, []) } }, async (request) => {
      const ids = await scopeStock(pool, await currentActor(request), request.query.branchId, true);
      return (await pool.query(`${reorderRows} ORDER BY b.name,p.sku`, [ids, request.query.productId ?? null])).rows;
    });

  app.put<{ Body: ReorderDefaults }>("/api/reorder-defaults", { schema: body({
    ...positionFields, supplierId: uuid, quantity: positiveUnits, unitCost, leadDays: { type: "integer", minimum: 0, maximum: 365 },
  }) }, async (request, reply) => {
    const actor = await currentActor(request);
    const input = request.body;
    await inTransaction(pool, async (db) => {
      await lockBranch(db, actor, input.branchId);
      await supplierFor(db, input.branchId, input.supplierId);
      await checkProducts(db, [input]);
      await lockPosition(db, input.branchId, input.productId);
      await db.query(
        `INSERT INTO ops.reorder_defaults (branch_id,product_id,supplier_id,quantity,unit_cost,lead_days) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (branch_id,product_id) DO UPDATE SET supplier_id=excluded.supplier_id, quantity=excluded.quantity,
           unit_cost=excluded.unit_cost, lead_days=excluded.lead_days`,
        [input.branchId, input.productId, input.supplierId, input.quantity, input.unitCost, input.leadDays],
      );
    });
    return reply.code(204).send();
  });

  app.post<{ Body: Reorder }>("/api/reorder-purchase-orders", { schema: body({
    ...positionFields, supplierId: uuid, quantity: positiveUnits, unitCost, ...commandFields,
  }) }, async (request) => {
    const actor = await currentActor(request);
    const input = request.body;
    return inTransaction(pool, (db) => runCommand(db, actor, input.branchId, "reorder purchase", input, async () => {
      await checkProducts(db, [{ productId: input.productId, quantity: 1 }]);
      await lockPosition(db, input.branchId, input.productId);
      const { rows } = await db.query<ReorderDefaults & { orderQuantity: number }>(reorderRows, [[input.branchId], input.productId]);
      const suggestion = rows[0];
      if (!suggestion?.supplierId || suggestion.orderQuantity < 1) {
        throw new OperationError(409, "Set reorder defaults and review available and incoming stock before ordering.");
      }
      if (suggestion.supplierId !== input.supplierId || suggestion.orderQuantity !== input.quantity || suggestion.unitCost !== input.unitCost) {
        throw new OperationError(409, "The reorder suggestion changed. Refresh the queue and review the order.");
      }
      const scheduled = await db.query<{ expectedDate: string }>(
        "SELECT ((now() AT TIME ZONE 'Asia/Manila')::date + $1::integer)::text AS \"expectedDate\"", [suggestion.leadDays],
      );
      return createOrder(db, actor, {
        branchId: input.branchId, supplierId: suggestion.supplierId, expectedDate: scheduled.rows[0]!.expectedDate,
        notes: "Created from a reorder suggestion",
        lines: [{ productId: input.productId, quantity: suggestion.orderQuantity, unitCost: suggestion.unitCost }],
      });
    }));
  });
}
