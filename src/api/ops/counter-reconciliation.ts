import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { inTransaction, lockPosition } from "./access.ts";
import { branchParams, clinicalParams, type ClinicalParams } from "./clinical-access.ts";
import { canManage } from "./counter-sales.ts";
import { counterAccess, counterCommand, lockSale, lockShift, managerRoles, paymentReference, requireActivation, saleBalance } from "./counter.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { amount, requiredText } from "./procurement.ts";
import { body, object, text, uuid } from "./validation.ts";

type Branch = { branchId: string };
type Correction = { requestKey: string; reason: string; returnedIssues: string[] };
type Refund = { requestKey: string; shiftId: string; paymentId: string; amount: number; reference: string };
const base = "/api/counter/:branchId";

export function registerCounterReconciliation(app: FastifyInstance, pool: Pool, currentActor: CurrentActor, demo: boolean) {
  app.post<{ Params: ClinicalParams; Body: Correction }>(base + "/sales/:id/correct", {
    schema: { ...clinicalParams, ...body({ requestKey: uuid, reason: text(240, 1),
      returnedIssues: { type: "array", items: uuid, uniqueItems: true, maxItems: 50 } }) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    const command = request.body;
    return inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, managerRoles, true, true);
      return counterCommand(db, request, actor, branchId, "sale_correction", { ...command, id }, async () => {
        requireActivation(demo);
        await lockSale(db, id);
        const { rows: [online] } = await db.query<{ total: number }>(
          "SELECT total::float8 AS total FROM ops.counter_sales WHERE id=$1 AND branch_id=$2", [id, branchId]);
        const { rows: [legacy] } = online ? { rows: [] } : await db.query<{ total: number }>(
          "SELECT total::float8 AS total FROM ops.retail_sales WHERE id=$1 AND branch_id=$2", [id, branchId]);
        if (!online && !legacy) throw new OperationError(404, "Sale not found in this branch.");
        const job = await db.query("SELECT 1 FROM ops.optical_jobs WHERE sale_id=$1 AND status NOT IN ('collected','cancelled')", [id]);
        if (job.rowCount) throw new OperationError(409, "Cancel or collect the job before correcting the full sale.");
        const reason = requiredText(command.reason, "Correction reason");
        const { rows: [correction] } = await db.query<{ id: string }>(
          `INSERT INTO ops.counter_sale_corrections (sale_id,legacy_sale_id,kind,actor_id,reason,amount)
           SELECT $1,$2,'sale',$3,$4,-$5::bigint-coalesce(sum(amount),0)
           FROM ops.counter_sale_corrections WHERE sale_id=$1 AND kind='job'
           ON CONFLICT DO NOTHING RETURNING id`, [online ? id : null, legacy ? id : null, actor.id, reason, (online ?? legacy)!.total]);
        if (!correction) throw new OperationError(409, "A correction is already posted for this sale.");
        const { rows: movements } = await db.query<{ id: string; productId: string; quantity: number }>(
          `SELECT m.id,m.product_id AS "productId",-m.quantity_delta AS quantity FROM ops.movements m
           WHERE m.branch_id=$1 AND m.id=ANY($2::uuid[]) AND m.id IN (
             SELECT movement_id FROM ops.retail_sale_lines WHERE sale_id=$3
             UNION SELECT issue_id FROM ops.counter_sale_lines WHERE sale_id=$3
             UNION SELECT c.issue_id FROM ops.optical_job_components c JOIN ops.optical_jobs j ON j.id=c.job_id WHERE j.sale_id=$3
           ) ORDER BY m.product_id,m.id`, [branchId, command.returnedIssues, id]);
        if (movements.length !== command.returnedIssues.length) throw new OperationError(400, "Choose only verified returned stock issued on this sale.");
        for (const movement of movements) {
          await lockPosition(db, branchId, movement.productId);
          const { rows: [returned] } = await db.query<{ id: string }>(
            `INSERT INTO ops.movements (branch_id,product_id,actor_id,kind,quantity_delta,reason,reference,corrects_id)
             VALUES ($1,$2,$3,'receipt',$4,$5,$6,$7) RETURNING id`,
            [branchId, movement.productId, actor.id, movement.quantity, reason, correction.id, movement.id]);
          await db.query("INSERT INTO ops.counter_stock_returns VALUES ($1,$2)", [correction.id, returned!.id]);
        }
        return { id: correction.id };
      });
    });
  });

  app.post<{ Params: ClinicalParams; Body: Refund }>(base + "/sales/:id/refund", {
    schema: { ...clinicalParams, ...body({ requestKey: uuid, shiftId: uuid, paymentId: uuid, amount, reference: text(80) }) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    const command = request.body;
    return inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, ["counter"], true);
      return counterCommand(db, request, actor, branchId, "refund", { ...command, id }, async () => {
        requireActivation(demo);
        await lockShift(db, actor, branchId, command.shiftId);
        await lockSale(db, id);
        const online = await db.query("SELECT 1 FROM ops.counter_sales WHERE id=$1 AND branch_id=$2", [id, branchId]);
        if (online.rowCount) {
          const before = await saleBalance(db, id);
          const { rows: [payment] } = await db.query<{ tender: string; available: number }>(
            `SELECT p.tender,(p.amount+coalesce(sum(r.amount),0))::float8 AS available FROM ops.counter_payment_events p
             LEFT JOIN ops.counter_payment_events r ON r.reverses_id=p.id
             WHERE p.id=$1 AND p.sale_id=$2 AND p.amount>0 GROUP BY p.id`, [command.paymentId, id]);
          if (!payment || command.amount > Math.min(payment.available, -before.balance)) {
            throw new OperationError(409, "Refund exceeds the corrected credit or original payment.");
          }
          const reference = payment.tender === "cash" ? null : paymentReference(command.reference, "Confirmed refund reference");
          const { rows: [refund] } = await db.query<{ id: string }>(
            `INSERT INTO ops.counter_payment_events (sale_id,shift_id,actor_id,tender,amount,reference,reverses_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,
            [id, command.shiftId, actor.id, payment.tender, -command.amount, reference, command.paymentId]);
          if (!refund) throw new OperationError(409, "The refund reference is already recorded.");
          return refund;
        }
        const { rows: [legacy] } = await db.query<{ total: number }>(
          `SELECT s.total::float8 AS total FROM ops.retail_sales s JOIN ops.counter_sale_corrections c ON c.legacy_sale_id=s.id
           WHERE s.id=$1 AND s.branch_id=$2`, [id, branchId]);
        if (!legacy) throw new OperationError(404, "Correct this sale before recording a refund.");
        if (command.paymentId !== id || command.amount !== legacy.total) throw new OperationError(400, "Refund the original cash payment in full.");
        const { rows: [refund] } = await db.query<{ id: string }>(
          `INSERT INTO ops.legacy_cash_refunds (sale_id,shift_id,actor_id,amount) VALUES ($1,$2,$3,$4)
           ON CONFLICT DO NOTHING RETURNING id`, [id, command.shiftId, actor.id, -command.amount]);
        if (!refund) throw new OperationError(409, "The original payment was already refunded.");
        return refund;
      });
    });
  });

  app.get<{ Params: Branch; Querystring: { shift?: string } }>(base + "/shifts", {
    schema: { ...branchParams, querystring: object({ shift: uuid }, []) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    await counterAccess(pool, actor, branchId, ["counter", ...managerRoles], false, true);
    const manager = await canManage(pool, actor, branchId);
    return (await pool.query(`SELECT sh.id,a.name AS cashier,sh.opened_at AS "openedAt",sh.closed_at AS "closedAt",
      sh.cash_count::float8 AS count,sh.expected_cash::float8 AS expected,(sh.cash_count-sh.expected_cash)::float8 AS variance,
      CASE WHEN sh.closed_at IS NULL AND sh.cashier_id=$2 THEN json_build_object(
        'sales', (SELECT count(*) FROM ops.counter_sales WHERE shift_id=sh.id AND branch_id=sh.branch_id)
          + (SELECT count(*) FROM ops.retail_sales WHERE shift_id=sh.id AND branch_id=sh.branch_id),
        'nonCash', (SELECT coalesce(sum(amount),0) FROM ops.counter_posted_payments
          WHERE shift_id=sh.id AND branch_id=sh.branch_id AND tender IN ('card','ewallet') AND amount>0),
        'refunds', (SELECT count(*) FROM ops.counter_posted_payments
          WHERE shift_id=sh.id AND branch_id=sh.branch_id AND amount<0)
      ) END AS activity,
      sh.close_summary AS summary,r.reason AS "reviewReason",reviewer.name AS reviewer
      FROM ops.counter_shifts sh JOIN ops.staff a ON a.id=sh.cashier_id
      LEFT JOIN ops.shift_reviews r ON r.shift_id=sh.id LEFT JOIN ops.staff reviewer ON reviewer.id=r.actor_id
      WHERE sh.branch_id=$1 AND (sh.cashier_id=$2 OR ($3 AND sh.closed_at IS NOT NULL))
        AND ($4::uuid IS NULL OR (sh.id=$4 AND sh.closed_at IS NOT NULL))
      ORDER BY (sh.closed_at IS NOT NULL AND sh.cash_count<>sh.expected_cash AND r.shift_id IS NULL) DESC,sh.opened_at DESC LIMIT 100`,
    [branchId, actor.id, manager, request.query.shift ?? null])).rows;
  });

  app.get<{ Params: ClinicalParams }>(base + "/shifts/:id/payments", { schema: clinicalParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    await counterAccess(pool, actor, branchId, ["counter", ...managerRoles], false, true);
    const manager = await canManage(pool, actor, branchId);
    const shift = await pool.query(`SELECT 1 FROM ops.counter_shifts
      WHERE id=$1 AND branch_id=$2 AND closed_at IS NOT NULL AND ($3 OR cashier_id=$4)`, [id, branchId, manager, actor.id]);
    if (!shift.rowCount) throw new OperationError(404, "Closed shift not found.");
    return (await pool.query(`SELECT p.id,p.sale_id AS "saleId",p.tender,p.amount::float8 AS amount,p.posted_at AS "postedAt"
      FROM ops.counter_posted_payments p WHERE p.branch_id=$1 AND p.shift_id=$2 ORDER BY p.posted_at,p.id`, [branchId, id])).rows;
  });

  app.post<{ Params: ClinicalParams; Body: { requestKey: string; reason: string } }>(base + "/shifts/:id/review", {
    schema: { ...clinicalParams, ...body({ requestKey: uuid, reason: text(240, 1) }) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    return inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, managerRoles, true, true);
      return counterCommand(db, request, actor, branchId, "shift_review", { ...request.body, id }, async () => {
        requireActivation(demo);
        const { rowCount } = await db.query(`INSERT INTO ops.shift_reviews (shift_id,actor_id,reason)
          SELECT id,$3,$4 FROM ops.counter_shifts WHERE id=$1 AND branch_id=$2
           AND closed_at IS NOT NULL AND cash_count<>expected_cash ON CONFLICT DO NOTHING`,
        [id, branchId, actor.id, requiredText(request.body.reason, "Review reason")]);
        if (!rowCount) throw new OperationError(409, "No unreviewed variance remains for this shift.");
        return { id };
      });
    });
  });
}
