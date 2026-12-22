import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { inTransaction, requireOwner } from "./access.ts";
import { dateField, validDate } from "./clinical-access.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { manila, reportContext } from "./reporting.ts";
import { body, object, text, uuid } from "./validation.ts";

const monthField = { type: "string", pattern: "^[0-9]{4}-(0[1-9]|1[0-2])$" };
const base = "/api/reports/performance";
type Target = { branchId: string; staffId: string | null; month: string; target: number };
type Rule = { branchId: string; effectiveOn: string; name: string; basisPoints: number };

export function registerPerformance(app: FastifyInstance, pool: Pool, currentActor: CurrentActor, demo: boolean) {
  app.get<{ Querystring: { branch?: string; month?: string; page?: number } }>(base, { schema: {
    querystring: object({ branch: uuid, month: monthField, page: { type: "integer", minimum: 1, maximum: 100000 } }, []),
  } }, async (request) => {
    const actor = await currentActor(request);
    const { month, branch, page = 1 } = request.query;
    return inTransaction(pool, async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const scope = await reportContext(db, actor, { branches: branch ? [branch] : undefined });
      const first = validDate((month ?? scope.today.slice(0, 7)) + "-01");
      const args = [scope.branches.map((item) => item.id), first];
      const events = `SELECT e.* FROM ops.report_sale_events e WHERE branch_id=ANY($1::uuid[])
        AND ${manila("posted_at")} >= $2::date AND ${manila("posted_at")} < $2::date+interval '1 month'`;
      const { rows: targets } = await db.query(`WITH events AS (${events})
        SELECT t.branch_id AS "branchId",b.name AS branch,t.staff_id AS "staffId",s.name AS cashier,t.target::float8,
          coalesce(sum(e.amount),0)::float8 AS actual,
          round(coalesce(sum(e.amount),0)*100.0/t.target,1)::float8 AS progress
        FROM ops.sales_targets t JOIN ops.branches b ON b.id=t.branch_id LEFT JOIN ops.staff s ON s.id=t.staff_id
        LEFT JOIN events e ON e.branch_id=t.branch_id AND (t.staff_id IS NULL OR t.staff_id=e.cashier_id)
        WHERE t.branch_id=ANY($1::uuid[]) AND t.month=$2 GROUP BY t.branch_id,b.name,t.staff_id,s.name,t.target
        ORDER BY b.name,s.name NULLS FIRST`, args);
      const rules = actor.owner ? (await db.query(`SELECT r.id,r.branch_id AS "branchId",b.name AS branch,r.name,
        r.basis_points AS "basisPoints",r.effective_on::text AS "effectiveOn",r.synthetic
        FROM ops.commission_rules r JOIN ops.branches b ON b.id=r.branch_id
        WHERE r.branch_id=ANY($1::uuid[]) AND r.synthetic=$2 ORDER BY b.name,r.effective_on DESC`, [args[0], demo])).rows : [];
      const { rows: [reconciliation] } = actor.owner ? await db.query(`WITH events AS (${events}), valued AS (
        SELECT e.id,e.sale_id AS "saleId",e.branch_id AS "branchId",b.name AS branch,s.name AS cashier,
          e.kind,${manila("e.posted_at")}::text AS day,e.amount::float8 AS amount,
          r.name AS rule,r.effective_on::text AS "effectiveOn",r.id AS "ruleId",r.basis_points AS "basisPoints",
          (round((coalesce(before.amount,0)+e.amount)*r.basis_points/10000.0)
            -round(coalesce(before.amount,0)*r.basis_points/10000.0))::float8 AS commission,
          coalesce(pay.refunds,0)::float8 AS "linkedRefunds",coalesce(pay.collections,0)::float8 AS "linkedPayments"
        FROM events e JOIN ops.report_sales sale ON sale.branch_id=e.branch_id AND sale.id=e.sale_id AND sale.legacy=e.legacy
        JOIN ops.branches b ON b.id=e.branch_id JOIN ops.staff s ON s.id=e.cashier_id
        LEFT JOIN LATERAL (SELECT * FROM ops.commission_rules WHERE branch_id=e.branch_id AND synthetic=$3
          AND effective_on<=${manila("sale.created_at")} ORDER BY effective_on DESC LIMIT 1) r ON true
        LEFT JOIN LATERAL (SELECT sum(amount) AS amount FROM ops.report_sale_events
          WHERE branch_id=e.branch_id AND sale_id=e.sale_id AND (posted_at,id)<(e.posted_at,e.id)) before ON true
        LEFT JOIN LATERAL (SELECT sum(amount) FILTER (WHERE amount<0) AS refunds,
          sum(amount) FILTER (WHERE amount>0) AS collections FROM ops.counter_posted_payments
          WHERE branch_id=e.branch_id AND sale_id=e.sale_id) pay ON true
      ) SELECT count(*)::int AS count,coalesce(sum(commission),0)::float8 AS total,
        count(*) FILTER (WHERE commission IS NULL)::int AS "unruledEvents",
        coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.day DESC,p.id) FROM
          (SELECT * FROM valued ORDER BY day DESC,id LIMIT 25 OFFSET $4) p),'[]'::jsonb) AS entries FROM valued`,
      [...args, demo, (page - 1) * 25]) : { rows: [] };
      const cashiers = actor.owner ? (await db.query(`SELECT DISTINCT m.branch_id AS "branchId",s.id,s.name
        FROM ops.memberships m JOIN ops.staff s ON s.id=m.staff_id
        WHERE m.branch_id=ANY($1::uuid[]) AND m.role='counter' AND s.active ORDER BY s.name`, [args[0]])).rows : [];
      return { branches: scope.branches, month: first.slice(0, 7), asOf: scope.asOf, targets, rules, cashiers,
        reconciliation, page, synthetic: demo, rulesEnabled: demo || process.env.PHASE5_COMMISSION_ENABLED === "true" };
    });
  });

  app.put<{ Body: Target }>(base + "/targets", { schema: body({
    branchId: uuid, staffId: { anyOf: [uuid, { type: "null" }] }, month: monthField,
    target: { type: "integer", minimum: 1, maximum: 99999999999 },
  }) }, async (request) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const command = request.body;
    const { rowCount } = await pool.query(`INSERT INTO ops.sales_targets (branch_id,staff_id,month,target,actor_id)
      SELECT b.id,$2,$3,$4,$5 FROM ops.branches b WHERE b.id=$1 AND b.active AND ($2::uuid IS NULL OR EXISTS
        (SELECT 1 FROM ops.memberships m JOIN ops.staff s ON s.id=m.staff_id WHERE m.branch_id=b.id
          AND m.staff_id=$2 AND m.role='counter' AND s.active))
      ON CONFLICT (branch_id,staff_id,month) DO UPDATE SET target=excluded.target,actor_id=excluded.actor_id,updated_at=clock_timestamp()`,
    [command.branchId, command.staffId, validDate(command.month + "-01"), command.target, actor.id]);
    if (!rowCount) throw new OperationError(400, "Select an active branch and a cashier assigned to that branch.");
    return { saved: true };
  });

  app.post<{ Body: Rule }>(base + "/rules", { schema: body({
    branchId: uuid, effectiveOn: dateField, name: text(100, 1),
    basisPoints: { type: "integer", minimum: 0, maximum: 10000 },
  }) }, async (request, reply) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    if (!demo && process.env.PHASE5_COMMISSION_ENABLED !== "true") throw new OperationError(409, "Clinic approval is required to enable commission rules.");
    const command = request.body;
    const name = command.name.trim();
    const start = validDate(command.effectiveOn);
    if (!name) throw new OperationError(400, "Enter a rule name.");
    return inTransaction(pool, async (db) => {
      const { rowCount } = await db.query("SELECT id FROM ops.branches WHERE id=$1 AND active FOR UPDATE", [command.branchId]);
      if (!rowCount) throw new OperationError(404, "Active branch not found.");
      const { rows: [existing] } = await db.query(`SELECT id,name,basis_points FROM ops.commission_rules
        WHERE branch_id=$1 AND synthetic=$2 AND effective_on=$3`, [command.branchId, demo, start]);
      if (existing) {
        if (existing.name === name && existing.basis_points === command.basisPoints) return reply.code(200).send({ id: existing.id });
        throw new OperationError(409, "A different rule version already starts on this date.");
      }
      const { rows: [latest] } = await db.query(`SELECT max(effective_on)::text AS date FROM ops.commission_rules
        WHERE branch_id=$1 AND synthetic=$2`, [command.branchId, demo]);
      if (latest.date && start <= latest.date) throw new OperationError(409, "Rule versions require increasing effective dates.");
      const { rows: [clock] } = await db.query(`SELECT ${manila("transaction_timestamp()")}::text AS today`);
      if (!demo && start <= clock.today) throw new OperationError(400, "Live rules must start on a future Manila business date.");
      const { rows: [saved] } = await db.query(`INSERT INTO ops.commission_rules(branch_id,effective_on,name,basis_points,synthetic,actor_id)
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [command.branchId, start, name, command.basisPoints, demo, actor.id]);
      return reply.code(201).send(saved);
    });
  });
}
