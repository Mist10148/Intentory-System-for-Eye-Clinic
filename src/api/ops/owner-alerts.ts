import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction, requireOwner } from "./access.ts";
import { OperationError, type CurrentActor, type Identity } from "./identity.ts";
import { manila } from "./reporting.ts";
import { idParams, object, uuid } from "./validation.ts";

const base = "/api/reports/alerts";

async function incidents(db: PoolClient) {
  await db.query(`CREATE TEMPORARY TABLE observed_alert_incidents ON COMMIT DROP AS
    SELECT j.branch_id,'late_job'::text AS kind,j.id AS record_id
      FROM ops.optical_jobs j JOIN ops.branches b ON b.id=j.branch_id
      WHERE b.active AND j.status IN ('reserved','at_lab','ready') AND j.promised_on<${manila("now()")}
    UNION ALL
    SELECT v.branch_id,'low_stock',v.product_id FROM ops.position_balances v
      JOIN ops.products p ON p.id=v.product_id JOIN ops.branches b ON b.id=v.branch_id
      WHERE b.active AND v.on_hand-v.reserved<=coalesce(v.reorder_override,p.reorder_point)`);
  await db.query(`UPDATE ops.owner_alert_incidents i SET active=false WHERE i.active AND NOT EXISTS (
    SELECT 1 FROM observed_alert_incidents o WHERE (o.branch_id,o.kind,o.record_id)=(i.branch_id,i.kind,i.record_id))`);
  await db.query(`INSERT INTO ops.owner_alert_incidents(branch_id,kind,record_id)
    SELECT branch_id,kind,record_id FROM observed_alert_incidents
    ON CONFLICT(branch_id,kind,record_id) DO UPDATE SET episode=ops.owner_alert_incidents.episode+1,active=true
    WHERE NOT ops.owner_alert_incidents.active`);
  await db.query(`INSERT INTO ops.owner_alerts(owner_id,branch_id,kind,event_key,title,detail,link)
    SELECT s.id,i.branch_id,i.kind,concat_ws(':',i.branch_id,i.record_id,i.episode),
      CASE i.kind WHEN 'late_job' THEN 'Job is overdue' ELSE 'Stock is at or below reorder level' END,
      'Open the branch record for details.',
      concat('/report-records?branch=',i.branch_id,'&kind=',CASE i.kind WHEN 'late_job' THEN 'jobs' ELSE 'stock' END,'&record=',i.record_id)
    FROM ops.staff s CROSS JOIN ops.owner_alert_incidents i WHERE s.active AND s.owner AND i.active
    ON CONFLICT(owner_id,kind,event_key) DO NOTHING`);
}

export async function sweepOwnerAlerts(pool: Pool, delivery?: "send" | "fail") {
  return inTransaction(pool, async (db) => {
    // One sweep can classify incidents and claim delivery across API processes.
    const { rows: [lock] } = await db.query("SELECT pg_try_advisory_xact_lock(142117,5) AS held");
    if (!lock.held) return { delivered: 0 };
    await incidents(db);
    await db.query(`INSERT INTO ops.owner_alerts(owner_id,branch_id,kind,event_key,title,detail,link)
      SELECT s.id,h.branch_id,'variance',h.id::text,'Cash variance at shift close',
        'Review the closed shift.',concat('/report-records?branch=',h.branch_id,
          '&kind=shifts&record=',h.id,'&from=',${manila("h.closed_at")},'&to=',${manila("h.closed_at")})
      FROM ops.staff s CROSS JOIN ops.counter_shifts h WHERE s.active AND s.owner AND h.closed_at IS NOT NULL
        AND h.cash_count<>h.expected_cash AND h.closed_at>=now()-interval '1 day'
      ON CONFLICT(owner_id,kind,event_key) DO NOTHING`);
    await db.query(`INSERT INTO ops.owner_alerts(owner_id,branch_id,kind,event_key,title,detail,link)
      SELECT owner.id,s.branch_id,'prc',concat_ws(':',s.id,s.profile->>'licenseExpiresOn',reminder.days),
        concat('PRC license reminder · ',reminder.days,' days'),'Review the license expiry in the staff register.',
        '/staff-records?employee='||s.id
      FROM ops.staff owner CROSS JOIN ops.staff_records s JOIN ops.staff_record_flags f ON f.employee_id=s.id
      CROSS JOIN (VALUES(60),(30)) reminder(days) WHERE owner.active AND owner.owner
        AND (f.license_days=reminder.days OR (f.license_days=reminder.days-1 AND
          (now() AT TIME ZONE 'Asia/Manila')::time<'08:00'))
      ON CONFLICT(owner_id,kind,event_key) DO NOTHING`);
    await db.query(`WITH clock AS (SELECT ${manila("now()")}-1 AS day)
      INSERT INTO ops.owner_alerts(owner_id,kind,event_key,title,detail,link)
      SELECT s.id,'daily',c.day::text,'Daily operations summary',
        concat('Manila business date ',c.day,' · Sales PHP ',
          to_char(coalesce((SELECT sum(amount) FROM ops.report_sale_events WHERE ${manila("posted_at")}=c.day),0)/100.0,'FM999999999999990.00'),
          ' · Collections PHP ',
          to_char(coalesce((SELECT sum(amount) FROM ops.counter_posted_payments WHERE ${manila("posted_at")}=c.day),0)/100.0,'FM999999999999990.00'),
          ' · Original sales ',(SELECT count(*) FROM ops.report_sale_events WHERE kind='original' AND ${manila("posted_at")}=c.day),
          ' · Current late jobs ',(SELECT count(*) FROM ops.owner_alert_incidents WHERE kind='late_job' AND active),
          ' · Current low stock ',(SELECT count(*) FROM ops.owner_alert_incidents WHERE kind='low_stock' AND active)),
        concat('/dashboard?from=',c.day,'&to=',c.day)
      FROM ops.staff s CROSS JOIN clock c WHERE s.active AND s.owner AND (now() AT TIME ZONE 'Asia/Manila')::time>='08:00'
      ON CONFLICT(owner_id,kind,event_key) DO NOTHING`);
    if (!delivery) return { delivered: 0 };
    const fail = delivery === "fail";
    const result = await db.query(`UPDATE ops.owner_alerts a SET state=CASE WHEN $1 THEN 'failed' ELSE 'sent' END,
      attempts=attempts+1,last_attempt_at=clock_timestamp(),delivered_at=CASE WHEN $1 THEN NULL ELSE clock_timestamp() END
      FROM ops.staff s WHERE a.owner_id=s.id AND s.active AND s.owner AND a.state='pending'`, [fail]);
    return { delivered: fail ? 0 : result.rowCount, failed: fail ? result.rowCount : 0 };
  });
}

export const sweepSyntheticAlerts = (pool: Pool, fail = false) => sweepOwnerAlerts(pool, fail ? "fail" : "send");

export function registerOwnerAlerts(app: FastifyInstance, pool: Pool, currentActor: CurrentActor, mode: Identity["mode"]) {
  const demo = mode === "demo";
  app.get<{ Querystring: { branch?: string; page?: number } }>(base, {
    schema: { querystring: object({ branch: uuid, page: { type: "integer", minimum: 1, maximum: 100000 } }, []) },
  }, async (request) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const page = request.query.page ?? 1;
    const { rows } = await pool.query(`SELECT a.id,a.kind,a.title,a.detail,a.link,a.state,a.attempts,
      a.created_at AS "createdAt",a.last_attempt_at AS "lastAttemptAt",b.name AS branch,count(*) OVER ()::int AS total
      FROM ops.owner_alerts a LEFT JOIN ops.branches b ON b.id=a.branch_id WHERE a.owner_id=$1
        AND ($2::uuid IS NULL OR a.branch_id=$2) ORDER BY a.created_at DESC,a.id LIMIT 25 OFFSET $3`,
    [actor.id, request.query.branch ?? null, (page-1)*25]);
    return { rows, synthetic: demo, total: rows[0]?.total ?? 0, page };
  });
  if (demo) app.post<{ Querystring: { fail?: boolean } }>(base + "/sweep", {
    schema: { querystring: object({ fail: { type: "boolean" } }, []) },
  }, async (request) => {
    requireOwner(await currentActor(request));
    return sweepSyntheticAlerts(pool, request.query.fail);
  });

  if (demo) app.post<{ Params: { id: string } }>(base + "/:id/retry", { schema: idParams }, async (request) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const { rowCount } = await pool.query(`UPDATE ops.owner_alerts SET state='pending'
      WHERE id=$1 AND owner_id=$2 AND state='failed'`, [request.params.id, actor.id]);
    if (!rowCount) throw new OperationError(409, "Only your failed deliveries can be retried.");
    return sweepSyntheticAlerts(pool);
  });

  if (mode === "disabled") return;
  let timer: ReturnType<typeof setInterval> | undefined;
  let pending: Promise<unknown> | undefined;
  function schedule() {
    if (pending) return;
    pending = sweepOwnerAlerts(pool, demo ? "send" : undefined).catch(() => app.log.warn("Owner alert sweep failed."))
      .finally(() => { pending = undefined; });
  }
  app.addHook("onReady", async () => {
    timer = setInterval(schedule, 60_000);
    timer.unref();
  });
  app.addHook("onResponse", async (request, reply) => {
    if (request.method !== "GET" && reply.statusCode < 300 &&
      /^\/api\/(counter|operations|transfers|purchase-orders|inventory|stock|staff-records)(\/|$)/.test(request.routeOptions.url ?? "")) schedule();
  });
  app.addHook("preClose", async () => { clearInterval(timer); await pending; });
}
