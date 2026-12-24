import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { allowedBranches, inTransaction, lockBranch, lockPosition, requireOwner, writeQuery } from "./access.ts";
import { addedTax, currentTax, lineTax, noTax, type TaxRate } from "./tax.ts";
import { branchParams, branchRole, clinicalParams, type ClinicalParams } from "./clinical-access.ts";
import { OperationError, type Actor, type CurrentActor } from "./identity.ts";
import { checkProducts, linesOf, positiveUnits, requiredText, sortedLines } from "./procurement.ts";
import { body, object, text, uuid } from "./validation.ts";

type Branch = { branchId: string };
type Device = { deviceId: string; capability: "sale" };
type Price = { productId: string; unitPrice: number };
type SaleLine = Price & { quantity: number };
type Sale = { requestKey: string; shiftId: string; cash: number; lines: SaleLine[]; tax?: TaxRate; leaseId: string | null; deviceId: string | null };
export const money = { type: "integer", minimum: 0, maximum: 999999999999 };
const unitPrice = { type: "integer", minimum: 1, maximum: 9999999999 };
const reason = text(240, 1);

const stockCatalog = `SELECT p.id,p.sku,p.barcode,p.name,p.category,pr.unit_price::float8 AS "unitPrice",
  COALESCE(v.on_hand,0)::float8 AS "onHand",COALESCE(v.reserved,0)::float8 AS reserved,
  COALESCE(pos.revision,0)::text AS revision
  FROM ops.products p LEFT JOIN ops.checkout_prices pr ON pr.product_id=p.id AND pr.branch_id=$1
  LEFT JOIN ops.stock_positions pos ON pos.product_id=p.id AND pos.branch_id=$1
  LEFT JOIN ops.position_balances v ON v.product_id=p.id AND v.branch_id=$1`;

async function counterBranch(db: PoolClient, actor: Actor, branchId: string) {
  await branchRole(db, actor, branchId, ["counter"], true);
  const branch = await db.query("SELECT 1 FROM ops.branches WHERE id=$1 AND active FOR SHARE", [branchId]);
  if (!branch.rowCount) throw new OperationError(409, "This branch is unavailable.");
}

export async function replay<T>(db: PoolClient, actor: Actor, requestKey: string, payload: object, work: () => Promise<T>, trace?: () => void) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,67113))", [actor.id + requestKey.toLowerCase()]);
  const encoded = JSON.stringify(payload);
  const { rows } = await db.query<{ matches: boolean; result: T }>(
    `SELECT payload=$3::jsonb AS matches,result FROM ops.offline_commands WHERE staff_id=$1 AND request_key=$2`,
    [actor.id, requestKey, encoded],
  );
  if (rows[0]) {
    if (!rows[0].matches) throw new OperationError(409, "This reference belongs to a different submission.");
    trace?.();
    return rows[0].result;
  }
  const resolved = await db.query("SELECT 1 FROM ops.offline_resolutions WHERE staff_id=$1 AND operation_id=$2",
    [actor.id, requestKey]);
  if (resolved.rowCount) throw new OperationError(409, "This offline operation has an attributed resolution.");
  const result = await work();
  await db.query("INSERT INTO ops.offline_commands (staff_id,request_key,payload,result) VALUES ($1,$2,$3,$4)",
    [actor.id, requestKey, encoded, JSON.stringify(result)]);
  return result;
}

async function checkLease(db: PoolClient, actor: Actor, branchId: string, leaseId: string, deviceId: string | null) {
  const active = await db.query(
    `SELECT 1 FROM ops.offline_leases WHERE id=$1 AND staff_id=$2 AND branch_id=$3 AND capability='sale'
      AND device_id=$4 AND revoked_at IS NULL AND expires_at>clock_timestamp() FOR SHARE`, [leaseId, actor.id, branchId, deviceId],
  );
  if (!active.rowCount) throw new OperationError(409, "The original offline device grant is inactive or expired. Keep the record for review.");
}

async function currentShift(db: Pool | PoolClient, actor: Actor, branchId: string) {
  const { rows } = await db.query<{ id: string; openedAt: string }>(
    `SELECT id,opened_at AS "openedAt" FROM ops.counter_shifts WHERE cashier_id=$1 AND branch_id=$2 AND closed_at IS NULL`,
    [actor.id, branchId],
  );
  return rows[0] ?? null;
}

export function registerOffline(app: FastifyInstance, pool: Pool, currentActor: CurrentActor, demo: boolean) {
  const offlineEnabled = demo || process.env.OFFLINE_OPERATIONS_ENABLED === "true";
  const checkoutEnabled = demo || process.env.WALK_IN_CASH_ENABLED === "true";
  async function access(db: PoolClient, actor: Actor, branchId: string) {
    if (!checkoutEnabled) throw new OperationError(409, "Cash checkout is awaiting clinic activation.");
    await counterBranch(db, actor, branchId);
  }

  app.get<{ Params: Branch }>("/api/operations/:branchId/checkout", { schema: branchParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    await branchRole(pool, actor, branchId, ["counter"]);
    const shift = await currentShift(pool, actor, branchId);
    const products = (await pool.query(`${stockCatalog} WHERE pr.unit_price IS NOT NULL ORDER BY p.name,p.id`, [branchId])).rows;
    const sales = (await pool.query(
      `SELECT id,total::float8 AS total,received::float8 AS received,created_at AS "createdAt" FROM ops.retail_sales
       WHERE cashier_id=$1 AND branch_id=$2 ORDER BY created_at DESC,id LIMIT 25`, [actor.id, branchId],
    )).rows;
    // For items that ran out here, name the best-stocked branch this person may see.
    const elsewhere = (await pool.query(`SELECT DISTINCT ON (v.product_id) v.product_id AS "productId",b.name AS branch,
        (v.on_hand-v.reserved)::float8 AS available
      FROM ops.position_balances v JOIN ops.branches b ON b.id=v.branch_id AND b.active
      WHERE v.branch_id=ANY($1::uuid[]) AND v.branch_id<>$2 AND v.on_hand>v.reserved
      ORDER BY v.product_id,available DESC,b.name`, [await allowedBranches(pool, actor, ["counter"]), branchId])).rows;
    const nearby = new Map(elsewhere.map(({ productId, ...row }) => [productId, row]));
    return { checkoutEnabled, offlineEnabled, shift, sales, tax: await currentTax(pool, branchId),
      products: products.map((item) => item.onHand > item.reserved ? item : { ...item, elsewhere: nearby.get(item.id) ?? null }) };
  });
  app.get<{ Params: ClinicalParams }>("/api/operations/:branchId/sales/:id", { schema: clinicalParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    await branchRole(pool, actor, branchId, ["counter"]);
    const result = await pool.query(
      `SELECT s.id,b.name AS branch,a.name AS cashier,s.created_at AS "createdAt",s.total::float8 AS total,s.received::float8 AS received,
         s.tax::float8 AS tax,s.tax_basis_points AS "taxBasisPoints",s.tax_included AS "taxIncluded",
         jsonb_agg(jsonb_build_object('sku',p.sku,'name',p.name,'quantity',l.quantity,'unitPrice',l.unit_price) ORDER BY p.sku) AS lines
       FROM ops.retail_sales s JOIN ops.retail_sale_lines l ON l.sale_id=s.id JOIN ops.products p ON p.id=l.product_id
       JOIN ops.branches b ON b.id=s.branch_id JOIN ops.staff a ON a.id=s.cashier_id
       WHERE s.id=$1 AND s.branch_id=$2 AND s.cashier_id=$3 GROUP BY s.id,b.name,a.name`, [id, branchId, actor.id]);
    if (!result.rows[0]) throw new OperationError(404, "Sale not found for this cashier and branch.");
    return result.rows[0];
  });

  app.put<{ Params: ClinicalParams; Body: { capability: "sale"; reason: string; reference: string } }>(
    "/api/operations/:branchId/resolutions/:id", { schema: { ...clinicalParams, ...body({
      capability: { type:"string", enum:["sale"] }, reason, reference: text(100),
    }) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      const { capability, reference } = request.body;
      const rationale = requiredText(request.body.reason,"Resolution reason");
      return inTransaction(pool, async (db) => {
        await access(db, actor, branchId);
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,67113))", [actor.id + id.toLowerCase()]);
        const posted = await db.query("SELECT 1 FROM ops.offline_commands WHERE staff_id=$1 AND request_key=$2", [actor.id,id]);
        if (posted.rowCount) throw new OperationError(409,"The server already accepted this operation. Retry to recover its result.");
        const { rowCount } = await db.query(
          `INSERT INTO ops.offline_resolutions (staff_id,branch_id,operation_id,capability,reason,reference) VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (staff_id,operation_id) DO NOTHING`, [actor.id,branchId,id,capability,rationale,reference.trim()]);
        if (!rowCount) {
          const same = await db.query(`SELECT 1 FROM ops.offline_resolutions WHERE staff_id=$1 AND operation_id=$2 AND branch_id=$3
            AND capability=$4 AND reason=$5 AND reference=$6`, [actor.id,id,branchId,capability,rationale,reference.trim()]);
          if (!same.rowCount) throw new OperationError(409,"A different resolution is already recorded.");
        }
        return { id };
      });
    });

  app.get<{ Params: Branch }>("/api/operations/:branchId/prices", { schema: branchParams }, async (request) => {
    requireOwner(await currentActor(request));
    return (await pool.query(`${stockCatalog} ORDER BY p.name,p.id`, [request.params.branchId])).rows;
  });
  app.put<{ Params: Branch; Body: Price }>("/api/operations/:branchId/prices",
    { schema: { ...branchParams, ...body({ productId: uuid, unitPrice }) } }, async (request) => {
      const actor = await currentActor(request);
      requireOwner(actor);
      return inTransaction(pool, async (db) => {
        const { branchId } = request.params;
        await lockBranch(db, actor, branchId);
        const { productId, unitPrice: price } = request.body;
        await checkProducts(db, [{ productId, quantity: 1 }]);
        await lockPosition(db, branchId, productId);
        await db.query(`INSERT INTO ops.checkout_prices (branch_id,product_id,unit_price) VALUES ($1,$2,$3)
          ON CONFLICT (branch_id,product_id) DO UPDATE SET unit_price=excluded.unit_price`, [branchId, productId, price]);
        return { saved: true };
      });
    });

  app.post<{ Params: Branch; Body?: { openingCash: number; requestKey: string } }>("/api/operations/:branchId/shifts", {
    schema: { ...branchParams, body: { anyOf: [{ type: "null" }, body({ openingCash: money, requestKey: uuid }).body] } },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    return inTransaction(pool, async (db) => {
      await access(db, actor, branchId);
      async function open() {
        const { rows } = await db.query(`INSERT INTO ops.counter_shifts (branch_id,cashier_id,opening_cash) VALUES ($1,$2,$3)
          ON CONFLICT (branch_id,cashier_id) WHERE closed_at IS NULL DO NOTHING RETURNING id,opened_at AS "openedAt"`,
          [branchId, actor.id, request.body?.openingCash ?? 0]);
        return rows[0] ?? currentShift(db, actor, branchId);
      }
      return request.body
        ? replay(db, actor, request.body.requestKey, { action: "shift-open", branchId, openingCash: request.body.openingCash }, open)
        : open();
    });
  });
  app.post<{ Params: ClinicalParams; Body: { count: number; requestKey: string } }>("/api/operations/:branchId/shifts/:id/close",
    { schema: { ...clinicalParams, ...body({ count: money, requestKey: uuid }) } }, async (request) => {
      const { branchId, id } = request.params;
      const actor = await currentActor(request);
      return inTransaction(pool, async (db) => {
        await access(db, actor, branchId);
        return replay(db, actor, request.body.requestKey, { action: "close", branchId, id, count: request.body.count }, async () => {
          const shift = await db.query<{ opening: number }>(`SELECT opening_cash::float8 AS opening FROM ops.counter_shifts WHERE id=$1 AND branch_id=$2 AND cashier_id=$3
            AND closed_at IS NULL FOR UPDATE`, [id, branchId, actor.id]);
          if (!shift.rowCount) throw new OperationError(409, "This shift is closed or unavailable.");
          const { rows: tenders } = await db.query<{ tender: string; received: number; refunded: number }>(
            `SELECT tender,COALESCE(sum(amount) FILTER (WHERE amount>0),0)::float8 AS received,
              COALESCE(-sum(amount) FILTER (WHERE amount<0),0)::float8 AS refunded
             FROM ops.counter_posted_payments WHERE shift_id=$1 GROUP BY tender ORDER BY tender`, [id]);
          const { rows: [sales] } = await db.query<{ count: number }>(
            `SELECT ((SELECT count(*) FROM ops.counter_sales WHERE shift_id=$1)+
              (SELECT count(*) FROM ops.retail_sales WHERE shift_id=$1))::int AS count`, [id]);
          const openingCash = shift.rows[0]!.opening;
          const cash = tenders.find((item) => item.tender === "cash");
          const expected = openingCash + (cash?.received ?? 0) - (cash?.refunded ?? 0);
          const count = request.body.count;
          const summary = { openingCash, saleCount: sales!.count, tenders };
          await db.query("UPDATE ops.counter_shifts SET closed_at=clock_timestamp(),cash_count=$2,expected_cash=$3,close_summary=$4 WHERE id=$1",
            [id, count, expected, JSON.stringify(summary)]);
          return { id, expected, count, variance: count - expected, ...summary };
        });
      });
    });

  app.post<{ Params: Branch; Body: Device }>("/api/operations/:branchId/enroll",
    { schema: { ...branchParams, ...body({ deviceId: uuid, capability: { type: "string", enum: ["sale"] } }) } }, async (request) => {
      if (!offlineEnabled) throw new OperationError(409, "Offline operations are awaiting clinic activation.");
      const actor = await currentActor(request);
      const { branchId } = request.params;
      const { deviceId, capability } = request.body;
      return inTransaction(pool, async (db) => {
        await access(db, actor, branchId);
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,67114))", [[actor.id, branchId, deviceId, capability].join(":").toLowerCase()]);
        const lease = await db.query(
          `SELECT id,expires_at AS "expiresAt" FROM ops.offline_leases WHERE staff_id=$1 AND branch_id=$2 AND device_id=$3
            AND capability=$4 AND revoked_at IS NULL AND expires_at>now() ORDER BY expires_at DESC LIMIT 1`,
          [actor.id, branchId, deviceId, capability],
        );
        const active = lease.rows[0] ?? (await db.query(
          `INSERT INTO ops.offline_leases (staff_id,branch_id,device_id,capability,expires_at)
           VALUES ($1,$2,$3,$4,now()+interval '12 hours') RETURNING id,expires_at AS "expiresAt"`, [actor.id, branchId, deviceId, capability],
        )).rows[0];
        const products = (await db.query(`${stockCatalog} WHERE pr.unit_price IS NOT NULL ORDER BY p.name,p.id`,
          [branchId])).rows;
        const shift = await currentShift(db, actor, branchId);
        return { ...active, products, shift, tax: await currentTax(db, branchId), capturedAt: new Date().toISOString() };
      });
    });
  app.post<{ Params: ClinicalParams }>("/api/operations/:branchId/enrollment/:id/revoke", { schema: clinicalParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    const result = await writeQuery(pool, `UPDATE ops.offline_leases SET revoked_at=COALESCE(revoked_at,now())
      WHERE id=$1 AND branch_id=$2 AND (staff_id=$3 OR $4) RETURNING id`, [id, branchId, actor.id, actor.owner]);
    if (!result.rowCount) throw new OperationError(404, "Device grant not found.");
    return { revoked: true };
  });

  app.get<{ Querystring: { branch?: string } }>("/api/offline-devices", { schema: { querystring: object({ branch: uuid }, []) } }, async (request) => {
    requireOwner(await currentActor(request));
    return (await pool.query(`SELECT l.device_id AS "deviceId",l.branch_id AS "branchId",b.name AS branch,l.staff_id AS "staffId",s.name AS staff,
        min(l.prepared_at) AS "preparedAt",max(l.expires_at) AS "expiresAt"
      FROM ops.offline_leases l JOIN ops.branches b ON b.id=l.branch_id JOIN ops.staff s ON s.id=l.staff_id
      WHERE l.revoked_at IS NULL AND l.expires_at>now() AND ($1::uuid IS NULL OR l.branch_id=$1)
      GROUP BY l.device_id,l.branch_id,b.name,l.staff_id,s.name ORDER BY max(l.expires_at) DESC LIMIT 200`, [request.query.branch ?? null])).rows;
  });
  app.post<{ Body: { deviceId: string; branchId: string; staffId: string } }>("/api/offline-devices/stop", {
    schema: body({ deviceId: uuid, branchId: uuid, staffId: uuid }),
  }, async (request) => {
    requireOwner(await currentActor(request));
    const { deviceId, branchId, staffId } = request.body;
    const { rowCount } = await writeQuery(pool, `UPDATE ops.offline_leases SET revoked_at=now() WHERE device_id=$1 AND branch_id=$2 AND staff_id=$3
      AND revoked_at IS NULL AND expires_at>now()`, [deviceId, branchId, staffId]);
    if (!rowCount) throw new OperationError(409, "That device can no longer work offline.");
    return { stopped: rowCount };
  });

  app.post<{ Params: Branch; Body: Sale }>("/api/operations/:branchId/sales", { schema: { ...branchParams, body: object({
    requestKey: uuid, shiftId: uuid, cash: money, leaseId: { ...uuid, type: ["string","null"] }, deviceId: { ...uuid, type: ["string","null"] },
    lines: linesOf({ quantity: positiveUnits, unitPrice }),
    tax: object({ basisPoints: { type: "integer", minimum: 0, maximum: 5000 }, included: { type: "boolean" } }),
  }, ["requestKey", "shiftId", "cash", "leaseId", "deviceId", "lines"]) } }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    const sale = request.body;
    if (Boolean(sale.leaseId) !== Boolean(sale.deviceId)) {
      throw new OperationError(400, "An offline sale requires its original grant and device.");
    }
    const lines = sortedLines(sale.lines);
    return inTransaction(pool, async (db) => {
      await access(db, actor, branchId);
      return replay(db, actor, sale.requestKey, { action:"sale", branchId, ...sale, lines }, async () => {
        if (sale.leaseId) {
          if (!offlineEnabled) throw new OperationError(409, "Offline replay is suspended. Keep the sale for review.");
          await checkLease(db, actor, branchId, sale.leaseId, sale.deviceId);
        }
        const shift = await db.query(
          `SELECT id FROM ops.counter_shifts WHERE id=$1 AND branch_id=$2 AND cashier_id=$3 AND closed_at IS NULL FOR UPDATE`,
          [sale.shiftId, branchId, actor.id]);
        if (!shift.rowCount) throw new OperationError(409, "The original shift is closed or unavailable.");
        await checkProducts(db, lines);
        const rate = await currentTax(db, branchId);
        const asked = sale.tax ?? noTax;
        if (rate.basisPoints !== asked.basisPoints || rate.included !== asked.included) {
          throw new OperationError(409, "The sales tax changed. Review the original sale before proceeding.");
        }
        const tax = lines.reduce((sum, line) => sum + lineTax(line.quantity * line.unitPrice, rate), 0);
        const total = lines.reduce((sum, line) => sum + BigInt(line.quantity) * BigInt(line.unitPrice), BigInt(addedTax(tax, rate)));
        if (total > BigInt(sale.cash)) throw new OperationError(400, "Cash received must cover the sale total.");
        const saved = await db.query<{ id: string }>(
          `INSERT INTO ops.retail_sales (branch_id,cashier_id,shift_id,total,received,tax,tax_basis_points,tax_included)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [branchId, actor.id, sale.shiftId, total.toString(), sale.cash, tax, rate.basisPoints, rate.included],
        );
        const id = saved.rows[0]!.id;
        for (const line of lines) {
          const position = await lockPosition(db, branchId, line.productId);
          const pricing = await db.query<{ price: number }>("SELECT unit_price::float8 AS price FROM ops.checkout_prices WHERE branch_id=$1 AND product_id=$2",
            [branchId, line.productId]);
          if (pricing.rows[0]?.price !== line.unitPrice) throw new OperationError(409, "Price changed. Review the original sale before proceeding.");
          if (position.onHand - position.reserved < line.quantity) throw new OperationError(409, "Available stock changed. Review the original sale.");
          const movement = await db.query<{ id: string }>(
            `INSERT INTO ops.movements (branch_id,product_id,actor_id,kind,quantity_delta,reason,reference)
             VALUES ($1,$2,$3,'issue',$4,'Cash checkout',$5) RETURNING id`, [branchId, line.productId, actor.id, -line.quantity, "SALE-" + id]);
          await db.query("INSERT INTO ops.retail_sale_lines (sale_id,product_id,quantity,unit_price,movement_id) VALUES ($1,$2,$3,$4,$5)",
            [id, line.productId, line.quantity, line.unitPrice, movement.rows[0]!.id]);
        }
        await db.query("INSERT INTO ops.retail_cash_payments (sale_id,amount) VALUES ($1,$2)", [id, total.toString()]);
        return { id, total: Number(total), change: sale.cash - Number(total) };
      });
    });
  });
}
