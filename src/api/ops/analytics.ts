import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction } from "./access.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { dates, drilldowns, filterFields, manila, reportContext, type ReportFilter } from "./reporting.ts";
import { object, uuid } from "./validation.ts";
import { excelReport, pdfReport } from "./report-exports.ts";

export type ReportTable = { title: string; headings: string[]; money: number[]; rows: (string | number | null)[][] };
export type Analytics = {
  branches: { id: string; name: string }[];
  from: string; to: string; today: string; asOf: string; period: string;
  branchSales: { id: string; day: string; net: number }[];
  definitions: string[]; tables: ReportTable[];
  comparison: { from: string; to: string; branches: (BranchTotals & { previous: BranchTotals })[] };
};
type BranchTotals = { id: string; name: string; net: number; sales: number; exams: number };
const definitions = [
  "PHP centavos. Dates and periods use Asia/Manila.",
  "Sales include original orders after line discounts and signed corrections on their posting date. The count includes original orders once. Average sale is net sales divided by original sale count.",
  "Collections use payment and refund posting dates. Legacy cash contributes once. Tender mix uses the same signed payment amounts.",
  "Changes compare with the same number of days just before, or with the same dates a year earlier for 12 months.",
  "Exams count finalized encounters by visit date. Amended encounters still count once.",
  "Job ages use the current snapshot and calendar days from job creation or the current lab handoff. Open jobs become late after their promised date.",
  "Shift variance is counted cash less expected cash in the closed shift snapshot. Use shift close date.",
  "Product and category totals use posted lines and sale or job corrections. New lines store the posting category. Older lines use the current catalog. Services appear when recorded as product lines. Physical restocking and refunds do not change net sales. Sales and collections include tax added on top of the price. Product and category totals leave it out.",
];

async function branchTotals(db: PoolClient, args: readonly unknown[]): Promise<BranchTotals[]> {
  return (await db.query(`WITH sales AS (SELECT "branchId" AS branch,sum(amount) AS net,count(*) FILTER (WHERE kind='original') AS orders
      FROM (${drilldowns.sales}) records GROUP BY "branchId"),
    exams AS (SELECT branch_id,count(*) AS count FROM ops.encounters WHERE branch_id=ANY($1::uuid[])
      AND visit_date BETWEEN $2::date AND $3::date AND status='finalized' GROUP BY branch_id)
    SELECT b.id,b.name,coalesce(s.net,0)::float8 AS net,coalesce(s.orders,0)::int AS sales,coalesce(e.count,0)::int AS exams
    FROM ops.branches b LEFT JOIN sales s ON s.branch=b.id LEFT JOIN exams e ON e.branch_id=b.id
    WHERE b.id=ANY($1::uuid[]) ORDER BY b.name,b.id`, [...args])).rows;
}

async function readAnalytics(db: PoolClient, scope: Awaited<ReturnType<typeof reportContext>>): Promise<Analytics> {
  const { args, ...context } = scope;
  const params = [...args];
  const tables: ReportTable[] = [];
  async function table(title: string, headings: string[], money: number[], query: string, values: unknown[] = params) {
    const { rows } = await db.query({ text: query, values, rowMode: "array" });
    tables.push({ title, headings, money, rows });
  }
  await table("Branch comparison", ["Branch", "Net sales", "Sales", "Avg sale", "Collections", "Exams", "Sales share (%)"], [1,3,4],
    `WITH sales AS (SELECT "branchId" AS branch,sum(amount) AS net,count(*) FILTER (WHERE kind='original')::int AS orders
      FROM (${drilldowns.sales}) records GROUP BY "branchId"),
    payments AS (SELECT "branchId" AS branch,sum(amount) AS net FROM (${drilldowns.collections}) records GROUP BY "branchId"),
    exams AS (SELECT branch_id,count(*)::int AS count FROM ops.encounters WHERE branch_id=ANY($1::uuid[])
      AND visit_date BETWEEN $2::date AND $3::date AND status='finalized' GROUP BY branch_id)
    SELECT b.name,coalesce(s.net,0),coalesce(s.orders,0),round(s.net/nullif(s.orders,0)),coalesce(p.net,0),coalesce(e.count,0),
      round((100.0*coalesce(s.net,0)/nullif(sum(coalesce(s.net,0)) OVER (),0))::numeric,1)::float8
    FROM ops.branches b LEFT JOIN sales s ON s.branch=b.id LEFT JOIN payments p ON p.branch=b.id
      LEFT JOIN exams e ON e.branch_id=b.id WHERE b.id=ANY($1::uuid[]) ORDER BY b.name,b.id`);
  const month = context.period === "12m";
  const bucket = (field: string) => month ? `date_trunc('month',${field}::date)::date` : `${field}::date`;
  await table("Sales and collections by period", ["Period starting", "Net sales", "Collections"], [1,2],
    `WITH sales AS (SELECT ${bucket("day")} AS day,sum(amount) AS net FROM (${drilldowns.sales}) s GROUP BY 1),
     payments AS (SELECT ${bucket("day")} AS day,sum(amount) AS net FROM (${drilldowns.collections}) p GROUP BY 1)
     SELECT d::date::text,coalesce(s.net,0),coalesce(p.net,0)
     FROM generate_series(${bucket("$2")},${bucket("$3")},interval '${month ? "1 month" : "1 day"}') d
     LEFT JOIN sales s ON s.day=d::date LEFT JOIN payments p ON p.day=d::date ORDER BY d`);
  await table("Open job aging snapshot", ["Branch", "Status", "Age (days)", "Jobs", "Overdue", "Average days at lab"], [],
    `SELECT b.name,j.kind,CASE WHEN j.age<0 THEN 'Future date' WHEN j.age<=7 THEN '0–7' WHEN j.age<=14 THEN '8–14'
       WHEN j.age<=30 THEN '15–30' ELSE '31+' END AS bucket,
       count(*)::int,count(*) FILTER (WHERE j.late)::int,round(avg(j."labAge"),1)::float8
     FROM (${drilldowns.jobs}) j JOIN ops.branches b ON b.id=j."branchId"
     WHERE j.kind IN ('reserved','at_lab','ready') GROUP BY b.name,j.kind,bucket ORDER BY b.name,j.kind,min(j.age)`, [args[0]]);
  await table("Shift variance by branch", ["Branch", "Closed shifts", "With variance", "Needs review", "Net variance", "Absolute variance"], [4,5],
    `SELECT b.name,count(r.id)::int,count(r.id) FILTER (WHERE r.amount<>0)::int,
      count(r.id) FILTER (WHERE r."needsReview")::int,coalesce(sum(r.amount),0),coalesce(sum(abs(r.amount)),0)
     FROM ops.branches b LEFT JOIN (${drilldowns.shifts}) r ON r."branchId"=b.id
     WHERE b.id=ANY($1::uuid[]) GROUP BY b.id ORDER BY b.name,b.id`);
  const products = `WITH line_events AS (
    SELECT e.branch_id,l.product_id,l.sku,l.name,coalesce(l.posted_category,p.category) AS category,
      CASE WHEN e.kind='original' THEN l.quantity ELSE -l.quantity END AS quantity,
      (l.unit_price*l.quantity-l.discount)*CASE WHEN e.kind='original' THEN 1 ELSE -1 END AS net
    FROM ops.report_sale_events e JOIN ops.counter_sale_lines l ON l.sale_id=e.sale_id
    JOIN ops.products p ON p.id=l.product_id
    WHERE NOT e.legacy AND e.branch_id=ANY($1::uuid[]) AND ${dates("e.posted_at")}
      AND (e.kind='original' OR (e.kind='job' AND l.job_id IS NOT NULL) OR (e.kind='sale' AND
        (l.job_id IS NULL OR NOT EXISTS (SELECT 1 FROM ops.counter_sale_corrections c
          WHERE c.sale_id=e.sale_id AND c.kind='job' AND c.created_at<=e.posted_at))))
    UNION ALL
    SELECT e.branch_id,l.product_id,p.sku,p.name,coalesce(l.posted_category,p.category),
      CASE WHEN e.kind='original' THEN l.quantity ELSE -l.quantity END,
      l.unit_price*l.quantity*CASE WHEN e.kind='original' THEN 1 ELSE -1 END
    FROM ops.report_sale_events e JOIN ops.retail_sale_lines l ON l.sale_id=e.sale_id
    JOIN ops.products p ON p.id=l.product_id
    WHERE e.legacy AND e.branch_id=ANY($1::uuid[]) AND ${dates("e.posted_at")}
  )`;
  await table("Category performance", ["Category", "Net units", "Net sales"], [2],
    products + " SELECT category,sum(quantity)::float8,sum(net)::float8 FROM line_events GROUP BY category ORDER BY sum(net) DESC,category");
  await table("Product performance", ["SKU", "Product", "Category", "Net units", "Net sales"], [4],
    products + " SELECT sku,name,category,sum(quantity)::float8,sum(net)::float8 FROM line_events GROUP BY sku,name,category ORDER BY sum(net) DESC,sku");
  await table("Payment mix", ["Tender", "Net collections"], [1],
    `SELECT kind,sum(amount) FROM (${drilldowns.collections}) p GROUP BY kind ORDER BY sum(amount) DESC,kind`);
  const { rows: branchSales } = await db.query(`
    SELECT "branchId" AS id,${bucket("day")}::text AS day,sum(amount)::float8 AS net
      FROM (${drilldowns.sales}) events GROUP BY 1,2 ORDER BY 1,2`,params);
  // Twelve months compare with the same dates a year earlier; other ranges with the same number of days just before.
  const { rows: [before] } = await db.query<{ from: string; to: string }>(`SELECT
    (CASE WHEN $3 THEN $1::date-interval '1 year' ELSE $1::date-($2::date-$1::date+1) END)::date::text AS "from",
    (CASE WHEN $3 THEN $2::date-interval '1 year' ELSE $1::date-1 END)::date::text AS "to"`, [args[1], args[2], month]);
  const earlier = new Map((await branchTotals(db, [args[0], before!.from, before!.to])).map((row) => [row.id, row]));
  const comparison = { ...before!, branches: (await branchTotals(db, args)).map((row) => ({ ...row, previous: earlier.get(row.id)! })) };
  return { ...context, branchSales, comparison, asOf: context.asOf.toISOString(), definitions, tables };
}

export function registerAnalytics(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Querystring: ReportFilter }>("/api/reports/analytics", { schema: { querystring: object(filterFields, []) } }, async (request) => {
    const actor = await currentActor(request);
    // Outside the report's transaction, so two open tabs clearing the same old copies cannot fail each other.
    await pool.query("DELETE FROM ops.report_snapshots WHERE actor_id=$1 AND expires_at<=now()", [actor.id]);
    return inTransaction(pool, async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const scope = await reportContext(db, actor, request.query);
      const analytics = await readAnalytics(db, scope);
      const { rows: [snapshot] } = await db.query(`INSERT INTO ops.report_snapshots(actor_id,branch_ids,data)
        VALUES ($1,$2,$3) RETURNING id,expires_at AS "expiresAt"`, [actor.id, scope.args[0], JSON.stringify(analytics)]);
      return { ...analytics, snapshotId: snapshot.id, expiresAt: snapshot.expiresAt };
    });
  });

  app.get<{ Params: { id: string; format: "pdf" | "xlsx" } }>("/api/reports/exports/:id/:format", { schema: {
    params: object({ id: uuid, format: { type: "string", enum: ["pdf", "xlsx"] } }),
  } }, async (request, reply) => {
    const actor = await currentActor(request);
    const { id, format } = request.params;
    const report = await inTransaction(pool, async (db) => {
      await db.query("DELETE FROM ops.report_snapshots WHERE expires_at<=now()");
      const { rows: [saved] } = await db.query<{ data: Analytics; branch_ids: string[] }>(`SELECT data,branch_ids
        FROM ops.report_snapshots WHERE id=$1 AND actor_id=$2 AND expires_at>now()`, [id, actor.id]);
      if (!saved) return null;
      await reportContext(db, actor, { branches: saved.branch_ids });
      await db.query(`INSERT INTO ops.report_export_events(snapshot_id,actor_id,branch_ids,format)
        VALUES ($1,$2,$3,$4)`, [id, actor.id, saved.branch_ids, format]);
      return saved.data;
    });
    if (!report) throw new OperationError(404, "Report snapshot unavailable. Reload analytics and try again.");
    const output = format === "pdf" ? await pdfReport(report) : await excelReport(report);
    return reply.type(format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      .header("Content-Disposition", `attachment; filename="optical-analytics-${report.from}-${report.to}.${format}"`).send(output);
  });
}
