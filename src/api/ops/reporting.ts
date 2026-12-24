import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { allowedBranches, inTransaction, requireOwner } from "./access.ts";
import { dateField, latestPrescriptions, validDate } from "./clinical-access.ts";
import { OperationError, type Actor, type CurrentActor } from "./identity.ts";
import { object, uuid } from "./validation.ts";

export type ReportFilter = { branches?: string[]; period?: "7d" | "14d" | "30d" | "12m"; from?: string; to?: string };
export const filterFields = {
  branches: { type: "array", items: uuid, minItems: 1, maxItems: 100, uniqueItems: true },
  period: { type: "string", enum: ["7d", "14d", "30d", "12m"] },
  from: dateField, to: dateField,
};
export const manila = (column: string) => `(${column} AT TIME ZONE 'Asia/Manila')::date`;
export const dates = (column: string) => `${column} >= ($2::date::timestamp AT TIME ZONE 'Asia/Manila')
  AND ${column} < (($3::date+1)::timestamp AT TIME ZONE 'Asia/Manila')`;

export const monthlySalesEvents = `SELECT e.* FROM ops.report_sale_events e WHERE branch_id=ANY($1::uuid[])
  AND posted_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Manila')
  AND posted_at < (($2::date+interval '1 month') AT TIME ZONE 'Asia/Manila')`;

export async function monthlyTargets(db: PoolClient, branchIds: string[], first: string) {
  const { rows } = await db.query(`WITH events AS (${monthlySalesEvents})
    SELECT t.branch_id AS "branchId",b.name AS branch,t.staff_id AS "staffId",s.name AS cashier,t.target::float8,
      coalesce(sum(e.amount),0)::float8 AS actual,
      round(coalesce(sum(e.amount),0)*100.0/t.target,1)::float8 AS progress
    FROM ops.sales_targets t JOIN ops.branches b ON b.id=t.branch_id LEFT JOIN ops.staff s ON s.id=t.staff_id
    LEFT JOIN events e ON e.branch_id=t.branch_id AND (t.staff_id IS NULL OR t.staff_id=e.cashier_id)
    WHERE t.branch_id=ANY($1::uuid[]) AND t.month=$2 GROUP BY t.branch_id,b.name,t.staff_id,s.name,t.target
    ORDER BY b.name,s.name NULLS FIRST,t.branch_id,t.staff_id`, [branchIds, first]);
  return rows;
}
export async function reportContext(db: PoolClient, actor: Actor, filter: ReportFilter) {
  requireOwner(actor);
  const allowed = await allowedBranches(db, actor, []);
  const requested = filter.branches?.map((id) => id.toLowerCase()) ?? allowed;
  if (requested.some((id) => !allowed.includes(id))) {
    throw new OperationError(403, "This report is outside your branch access.");
  }
  const from = filter.from ? validDate(filter.from) : null;
  const to = filter.to ? validDate(filter.to) : null;
  const period = filter.period ?? "14d";
  const { rows: [clock] } = await db.query<{ today: string; from: string; to: string; asOf: Date }>(
    `WITH clock AS (SELECT transaction_timestamp() AS stamp,${manila("transaction_timestamp()")} AS today),
     bounds AS (SELECT *,coalesce($2::date,today) AS finish FROM clock)
     SELECT stamp AS "asOf",today::text,finish::text AS "to",
       coalesce($1::date,CASE WHEN $3='12m' THEN (date_trunc('month',finish)-interval '11 months')::date
         ELSE finish-CASE $3 WHEN '7d' THEN 6 WHEN '30d' THEN 29 ELSE 13 END END)::text AS "from"
     FROM bounds`, [from, to, period]);
  if (clock!.from > clock!.to || clock!.to > clock!.today ||
    Date.parse(clock!.to) - Date.parse(clock!.from) > 366 * 86400000) {
    throw new OperationError(400, "Choose a date range of up to one year ending today or earlier.");
  }
  const branches = (await db.query<{ id: string; name: string }>(
    "SELECT id,name FROM ops.branches WHERE id=ANY($1::uuid[]) ORDER BY name,id", [requested])).rows;
  return { ...clock!, branches, period, args: [requested, clock!.from, clock!.to] as const };
}

export const drilldowns = {
  sales: `SELECT e.id,e.branch_id AS "branchId",e.sale_id AS "recordId",e.kind,
    e.amount::float8 AS amount,${manila("e.posted_at")}::text AS day
    FROM ops.report_sale_events e WHERE e.branch_id=ANY($1::uuid[]) AND ${dates("e.posted_at")}`,
  collections: `SELECT p.id,p.branch_id AS "branchId",p.sale_id AS "recordId",p.tender AS kind,
    p.amount::float8 AS amount,${manila("p.posted_at")}::text AS day
    FROM ops.counter_posted_payments p WHERE p.branch_id=ANY($1::uuid[]) AND ${dates("p.posted_at")}`,
  balances: `SELECT s.id,s.branch_id AS "branchId",s.id AS "recordId",
    (s.total+coalesce(c.amount,0)-coalesce(p.amount,0))::float8 AS amount,
    ${manila("s.created_at")}::text AS day,
    ${manila("transaction_timestamp()")}-${manila("s.created_at")} AS age
    FROM ops.report_sales s
    LEFT JOIN LATERAL (SELECT sum(amount) AS amount FROM ops.report_sale_events
      WHERE branch_id=s.branch_id AND sale_id=s.id AND kind<>'original') c ON true
    LEFT JOIN LATERAL (SELECT sum(amount) AS amount FROM ops.counter_posted_payments
      WHERE branch_id=s.branch_id AND sale_id=s.id) p ON true
    WHERE s.branch_id=ANY($1::uuid[]) AND s.total+coalesce(c.amount,0)<>coalesce(p.amount,0)`,
  jobs: `SELECT j.id,j.branch_id AS "branchId",j.id AS "recordId",j.status AS kind,
    j.job_no::text AS reference,j.promised_on::text AS day,
    status IN ('reserved','at_lab','ready') AND promised_on<${manila("transaction_timestamp()")} AS late,
    ${manila("transaction_timestamp()")}-${manila("j.created_at")} AS age,
    CASE WHEN j.status='at_lab' THEN ${manila("transaction_timestamp()")}-${manila("j.at_lab_at")} END AS "labAge"
    FROM ops.optical_jobs j WHERE j.branch_id=ANY($1::uuid[])`,
  stock: `SELECT p.id,b.id AS "branchId",p.id AS "recordId",p.sku AS reference,p.name,
    coalesce(v.on_hand,0)::float8 AS units,(coalesce(v.on_hand,0)-coalesce(v.reserved,0))::float8 AS available,
    coalesce(v.reserved,0)::float8 AS reserved,
    coalesce(v.reorder_override,p.reorder_point) AS threshold,
    (coalesce(v.on_hand,0)-coalesce(v.reserved,0))<=coalesce(v.reorder_override,p.reorder_point) AS low
    FROM ops.products p CROSS JOIN ops.branches b
    LEFT JOIN ops.position_balances v ON v.branch_id=b.id AND v.product_id=p.id WHERE b.id=ANY($1::uuid[])`,
  purchasing: `SELECT po.id,po.branch_id AS "branchId",po.id AS "recordId",po.supplier_name AS name,
    po.expected_date::text AS day,sum(l.quantity-coalesce(r.quantity,0))::float8 AS units
    FROM ops.purchase_orders po JOIN ops.purchase_lines l ON l.order_id=po.id
    LEFT JOIN LATERAL (SELECT sum(rl.quantity) AS quantity FROM ops.purchase_receipt_lines rl
      WHERE rl.order_id=po.id AND rl.product_id=l.product_id) r ON true
    WHERE po.branch_id=ANY($1::uuid[]) GROUP BY po.id HAVING sum(l.quantity-coalesce(r.quantity,0))>0`,
  transfers: `SELECT t.id,CASE WHEN t.source_id=ANY($1::uuid[]) THEN t.source_id ELSE t.destination_id END AS "branchId",
    t.id AS "recordId",t.status AS kind,${manila("t.created_at")}::text AS day,
    sum(l.quantity)::float8 AS units,
    EXISTS (SELECT 1 FROM ops.transfer_events e WHERE e.transfer_id=t.id AND action='discrepancy') AS discrepancy
    FROM ops.transfers t JOIN ops.transfer_lines l ON l.transfer_id=t.id
    WHERE (t.source_id=ANY($1::uuid[]) OR t.destination_id=ANY($1::uuid[])) AND t.status<>'received' GROUP BY t.id`,
  shifts: `SELECT s.id,s.branch_id AS "branchId",s.id AS "recordId",
    ${manila("s.closed_at")}::text AS day,(s.cash_count-s.expected_cash)::float8 AS amount,
    (s.cash_count-s.expected_cash<>0 AND r.shift_id IS NULL) AS "needsReview"
    FROM ops.counter_shifts s LEFT JOIN ops.shift_reviews r ON r.shift_id=s.id
    WHERE s.branch_id=ANY($1::uuid[]) AND ${dates("s.closed_at")}`,
};
export type Drilldown = keyof typeof drilldowns;
const windowed = new Set<Drilldown>(["sales", "collections", "shifts"]);
export const drillArgs = (kind: Drilldown, args: Awaited<ReturnType<typeof reportContext>>["args"]) =>
  windowed.has(kind) ? [...args] : [args[0]];

const exceptions: Partial<Record<Drilldown, string>> = {
  jobs: "late", stock: "low", transfers: "discrepancy", balances: "age>30 AND amount>0", shifts: '"needsReview"',
};

const statuses = {
  jobs: ["open", "reserved", "at_lab", "ready", "collected", "cancelled"],
  transfers: ["draft", "in_transit"],
} satisfies Partial<Record<Drilldown, string[]>>;

type ItemPosition = { branchId: string; productId: string; sku: string; name: string; units: number };

// Units that left the shelf for a customer: checkout, earlier retail sales and collected jobs.
async function itemMovement(db: PoolClient, args: Awaited<ReturnType<typeof reportContext>>["args"]) {
  const { rows } = await db.query<ItemPosition & { group: "issued" | "noIssues" }>(`
    WITH issued AS (
      SELECT m.branch_id,m.product_id,-sum(m.quantity_delta) AS units FROM ops.movements m
      WHERE m.branch_id=ANY($1::uuid[]) AND ${dates("m.created_at")} AND m.quantity_delta<0
        AND (EXISTS (SELECT 1 FROM ops.counter_sale_lines l WHERE l.issue_id=m.id)
          OR EXISTS (SELECT 1 FROM ops.retail_sale_lines l WHERE l.movement_id=m.id)
          OR EXISTS (SELECT 1 FROM ops.optical_job_components c WHERE c.issue_id=m.id))
      GROUP BY m.branch_id,m.product_id
    ), unissued AS (
      SELECT v.branch_id,v.product_id,v.on_hand-v.reserved AS units FROM ops.position_balances v
      WHERE v.branch_id=ANY($1::uuid[]) AND v.on_hand>v.reserved
        AND NOT EXISTS (SELECT 1 FROM issued i WHERE i.branch_id=v.branch_id AND i.product_id=v.product_id)
    )
    (SELECT 'issued' AS "group",i.branch_id AS "branchId",i.product_id AS "productId",p.sku,p.name,i.units::float8 AS units
      FROM issued i JOIN ops.products p ON p.id=i.product_id ORDER BY i.units DESC,p.sku,i.branch_id LIMIT 5)
    UNION ALL
    (SELECT 'noIssues',u.branch_id,u.product_id,p.sku,p.name,u.units::float8
      FROM unissued u JOIN ops.products p ON p.id=u.product_id ORDER BY u.units DESC,p.sku,u.branch_id LIMIT 5)
    ORDER BY "group",units DESC,sku,"branchId"`, [...args]);
  const only = (group: string) => rows.filter((row) => row.group === group).map(({ group: _, ...row }) => row);
  return { issued: only("issued"), noIssues: only("noIssues") };
}

export async function dashboard(db: PoolClient, context: Awaited<ReturnType<typeof reportContext>>) {
  const totals = {
    sales: "coalesce(sum(amount),0) AS net,count(*)::int AS events,count(*) FILTER (WHERE kind='original')::int AS count",
    collections: "coalesce(sum(amount),0) AS net",
    balances: `coalesce(sum(amount) FILTER (WHERE amount>0),0) AS due,coalesce(-sum(amount) FILTER (WHERE amount<0),0) AS credit,
      coalesce(sum(amount) FILTER (WHERE age>30 AND amount>0),0) AS overdue`,
    jobs: `count(*) FILTER (WHERE kind IN ('reserved','at_lab','ready'))::int AS open,count(*) FILTER (WHERE kind='ready')::int AS ready,
      count(*) FILTER (WHERE late)::int AS late`,
    stock: `coalesce(sum(units),0) AS units,coalesce(sum(available),0) AS available,coalesce(sum(reserved),0) AS reserved,
      count(*) FILTER (WHERE low)::int AS low,count(*) FILTER (WHERE available<=0)::int AS out,count(*) FILTER (WHERE NOT low)::int AS healthy`,
    purchasing: "count(*)::int AS open,coalesce(sum(units),0) AS units",
    transfers: `count(*)::int AS pending,coalesce(sum(units) FILTER (WHERE kind='in_transit'),0) AS units,
      count(*) FILTER (WHERE kind='draft')::int AS drafts,count(*) FILTER (WHERE kind='in_transit')::int AS dispatched,
      count(*) FILTER (WHERE discrepancy)::int AS discrepancies`,
    shifts: 'count(*)::int AS closed,count(*) FILTER (WHERE "needsReview")::int AS exceptions',
  };
  const metrics: Record<string, Record<string, number>> = {};
  for (const kind of Object.keys(totals) as (keyof typeof totals)[]) {
    const { rows: [row] } = await db.query(`SELECT ${totals[kind]} FROM (${drilldowns[kind]}) report`,
      drillArgs(kind, context.args));
    metrics[kind] = Object.fromEntries(Object.entries(row ?? {}).map(([key, value]) => [key, Number(value)]));
  }
  // Each day also carries the same day of the period just before, which has the same number of days.
  const { rows: trend } = await db.query(`WITH bounds AS (SELECT $3::date-$2::date+1 AS span),
    sales AS (SELECT ${manila("e.posted_at")} AS day,sum(e.amount) AS net FROM ops.report_sale_events e,bounds
      WHERE e.branch_id=ANY($1::uuid[]) AND e.posted_at >= (($2::date-span)::timestamp AT TIME ZONE 'Asia/Manila')
        AND e.posted_at < (($3::date+1)::timestamp AT TIME ZONE 'Asia/Manila') GROUP BY 1)
    SELECT d::date::text AS day,coalesce(s.net,0)::float8 AS net,(d::date-span)::text AS "beforeDay",coalesce(p.net,0)::float8 AS before
    FROM bounds,generate_series($2::date,$3::date,interval '1 day') d
    LEFT JOIN sales s ON s.day=d::date LEFT JOIN sales p ON p.day=d::date-(SELECT span FROM bounds) ORDER BY d`, [...context.args]);
  const movement = await itemMovement(db, context.args);
  const { rows: pipeline } = await db.query(`SELECT kind,count(*)::int AS count,count(*) FILTER (WHERE late)::int AS late FROM (${drilldowns.jobs}) jobs GROUP BY kind ORDER BY kind`, [context.args[0]]);
  const { rows: reorder } = await db.query<ItemPosition & { threshold: number }>(`
    SELECT "branchId","recordId" AS "productId",reference AS sku,name,available AS units,threshold
    FROM (${drilldowns.stock}) stock WHERE low ORDER BY available,reference,"branchId" LIMIT 6`, [context.args[0]]);
  const month = context.today.slice(0, 7);
  const targets = await monthlyTargets(db, context.args[0], month + "-01");
  const { rows: branchesToday } = await db.query(`
    WITH sales AS (SELECT branch_id,
      sum(amount) FILTER (WHERE ${manila("posted_at")}=$2::date) AS today,
      sum(amount) FILTER (WHERE ${manila("posted_at")}=$2::date-1) AS yesterday,
      sum(amount) FILTER (WHERE ${manila("posted_at")}=$2::date-1 AND posted_at<=transaction_timestamp()-interval '1 day') AS "yesterdayByNow"
      FROM ops.report_sale_events WHERE branch_id=ANY($1::uuid[])
        AND ${manila("posted_at")} BETWEEN $2::date-1 AND $2::date GROUP BY branch_id),
    stock AS (SELECT "branchId",count(*)::int AS low FROM (${drilldowns.stock}) s WHERE low GROUP BY 1),
    jobs AS (SELECT "branchId",count(*)::int AS open FROM (${drilldowns.jobs}) j
      WHERE kind IN ('reserved','at_lab','ready') GROUP BY 1)
    SELECT b.id,b.name,coalesce(s.today,0)::float8 AS today,coalesce(s.yesterday,0)::float8 AS yesterday,
      coalesce(s."yesterdayByNow",0)::float8 AS "yesterdayByNow",
      coalesce(stock.low,0) AS low,coalesce(jobs.open,0) AS open
    FROM ops.branches b LEFT JOIN sales s ON b.id=s.branch_id LEFT JOIN stock ON b.id=stock."branchId"
      LEFT JOIN jobs ON b.id=jobs."branchId" WHERE b.id=ANY($1::uuid[]) ORDER BY b.name,b.id`,
    [context.args[0],context.today]);
  const { rows: expired } = await db.query(`SELECT p.home_branch_id AS "branchId",count(*)::int AS count
    FROM ops.patients p JOIN ${latestPrescriptions} rx ON rx.patient_id=p.id
    WHERE rx.expired AND p.home_branch_id=ANY($1::uuid[]) GROUP BY 1 ORDER BY 2 DESC,1`, [context.args[0]]);
  const { rows: lateJobs } = await db.query(`SELECT j."recordId" AS id,j."branchId",'J-'||j.reference AS reference,j.day AS "promisedOn",
      j."labAge",p.first_name||' '||p.last_name AS patient
    FROM (${drilldowns.jobs}) j JOIN ops.optical_jobs o ON o.id=j.id JOIN ops.patients p ON p.id=o.patient_id
    WHERE j.late ORDER BY j.day,j.id LIMIT 3`, [context.args[0]]);
  return { expired, lateJobs, branchesToday, today: context.today, metrics, trend, movement, pipeline, salesActivity: metrics.sales!.events! > 0, reorder,
    monthlyTargets: { month, targets } };
}

export function registerReporting(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Querystring: ReportFilter }>("/api/reports/dashboard", { schema: { querystring: object(filterFields, []) } }, async (request) => {
    const actor = await currentActor(request);
    return inTransaction(pool, async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const { args, ...context } = await reportContext(db, actor, request.query);
      return { ...context, ...await dashboard(db, { ...context, args }) };
    });
  });
  app.get<{ Params: { kind: Drilldown }; Querystring: ReportFilter & { exception?: boolean; page?: number; record?: string; status?: string } }>(
    "/api/reports/records/:kind", { schema: {
      params: object({ kind: { type: "string", enum: Object.keys(drilldowns) } }),
      querystring: object({ ...filterFields, exception: { type: "boolean" }, record: uuid,
        status: { type: "string", enum: Object.values(statuses).flat() },
        page: { type: "integer", minimum: 1, maximum: 100000 } }, []),
    } }, async (request) => {
      const actor = await currentActor(request);
      const { kind } = request.params;
      const { exception, record, status, page = 1 } = request.query;
      if (status && !((statuses as Partial<Record<Drilldown, string[]>>)[kind]?.includes(status))) {
        throw new OperationError(400, "This status does not apply to these report records.");
      }
      return inTransaction(pool, async (db) => {
        await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const { args, ...context } = await reportContext(db, actor, request.query);
        const values: (string | string[] | number | null)[] = drillArgs(kind, args);
        const recordParam = values.push(record ?? null);
        const jobFilter = status && status !== "open" ? `AND kind=$${values.push(status)}`
          : status === "open" ? "AND kind IN ('reserved','at_lab','ready')" : "";
        const offset = values.push((page-1)*25);
        const { rows } = await db.query(`SELECT *,count(*) OVER ()::int AS "totalRows" FROM (${drilldowns[kind]}) report
          WHERE ($${recordParam}::uuid IS NULL OR "recordId"=$${recordParam})
            AND (${exception ? exceptions[kind] ?? "true" : "true"})
            ${jobFilter}
          ORDER BY "branchId",id LIMIT 25 OFFSET $${offset}`, values);
        return { ...context, page, totalRows: rows[0]?.totalRows ?? 0, rows };
      });
    });
}
