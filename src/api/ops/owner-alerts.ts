import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction, requireOwner, writeQuery } from "./access.ts";
import { OperationError, type CurrentActor, type Identity } from "./identity.ts";
import { manila } from "./reporting.ts";
import { queueAlertEmails, sendAlertEmails } from "./alert-email.ts";
import { emailPattern, type Mailer } from "./mail.ts";
import { body, idParams, object, uuid } from "./validation.ts";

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
      CASE i.kind WHEN 'late_job' THEN 'Job J-'||j.job_no||' is late' ELSE 'Low stock: '||p.name END,
      CASE i.kind WHEN 'late_job' THEN 'Promised '||to_char(j.promised_on,'FMDD Mon YYYY')||'. '||CASE j.status WHEN 'reserved' THEN 'Not yet sent to the lab.' WHEN 'at_lab' THEN 'Still at the lab.' ELSE 'Ready for pickup.' END
        ELSE v.on_hand-v.reserved||' available. Reorder at '||coalesce(v.reorder_override,p.reorder_point)||'.' END,
      concat('/report-records?branch=',i.branch_id,'&kind=',CASE i.kind WHEN 'late_job' THEN 'jobs' ELSE 'stock' END,'&record=',i.record_id)
    FROM ops.staff s CROSS JOIN ops.owner_alert_incidents i LEFT JOIN ops.alert_settings t ON t.owner_id=s.id
      LEFT JOIN ops.optical_jobs j ON i.kind='late_job' AND j.id=i.record_id
      LEFT JOIN ops.products p ON i.kind='low_stock' AND p.id=i.record_id
      LEFT JOIN ops.position_balances v ON i.kind='low_stock' AND v.branch_id=i.branch_id AND v.product_id=i.record_id
    WHERE s.active AND s.owner AND i.active AND (i.kind='low_stock' OR j.promised_on<${manila("now()")}-coalesce(t.late_after,0))
    ON CONFLICT(owner_id,kind,event_key) DO NOTHING`);
}

const money = (amount: string) => `'₱'||to_char(${amount}/100.0,'FM999,999,999,990.00')`;

export async function sweepOwnerAlerts(pool: Pool) {
  await inTransaction(pool, async (db) => {
    // One sweep can classify incidents and claim delivery across API processes.
    const { rows: [lock] } = await db.query("SELECT pg_try_advisory_xact_lock(142117,5) AS held");
    if (!lock.held) return;
    await incidents(db);
    await db.query(`INSERT INTO ops.owner_alerts(owner_id,branch_id,kind,event_key,title,detail,link)
      SELECT s.id,h.branch_id,'variance',h.id::text,'Cash was '||${money("abs(h.cash_count-h.expected_cash)")}||CASE WHEN h.cash_count<h.expected_cash THEN ' short' ELSE ' over' END||' at shift close',
        'Expected '||${money("h.expected_cash")}||', counted '||${money("h.cash_count")}||'.',concat('/report-records?branch=',h.branch_id,
          '&kind=shifts&record=',h.id,'&from=',${manila("h.closed_at")},'&to=',${manila("h.closed_at")})
      FROM ops.staff s CROSS JOIN ops.counter_shifts h LEFT JOIN ops.alert_settings t ON t.owner_id=s.id
      WHERE s.active AND s.owner AND h.closed_at IS NOT NULL
        AND h.cash_count<>h.expected_cash AND abs(h.cash_count-h.expected_cash)>coalesce(t.variance_over,0) AND h.closed_at>=now()-interval '1 day'
      ON CONFLICT(owner_id,kind,event_key) DO NOTHING`);
    await db.query(`INSERT INTO ops.owner_alerts(owner_id,branch_id,kind,event_key,title,detail,link)
      SELECT s.id,c.branch_id,'discount',c.id::text,'Large discount: '||${money("c.discount")}||' off',
        round(c.discount*100.0/c.subtotal)||'% off a sale of '||${money("c.subtotal")}||CASE c.discount_kind WHEN 'senior' THEN ', senior citizen' WHEN 'pwd' THEN ', PWD' WHEN 'referral' THEN ', referral' ELSE '' END||'.',
        concat('/sales?branch=',c.branch_id,'&sale=',c.id)
      FROM ops.staff s CROSS JOIN ops.counter_sales c LEFT JOIN ops.alert_settings t ON t.owner_id=s.id
      WHERE s.active AND s.owner AND c.created_at>=now()-interval '1 day' AND c.discount*100>c.subtotal*coalesce(t.discount_over,20)
      ON CONFLICT(owner_id,kind,event_key) DO NOTHING`);
    await db.query(`INSERT INTO ops.owner_alerts(owner_id,branch_id,kind,event_key,title,detail,link)
      SELECT s.id,r.branch_id,'refund',r.id::text,'Refund of '||${money("r.amount")},'Paid back by '||r.tender||'.',concat('/sales?branch=',r.branch_id,'&sale=',r.sale_id)
      FROM ops.staff s CROSS JOIN (
        SELECT e.id,c.branch_id,e.sale_id,-e.amount AS amount,CASE e.tender WHEN 'ewallet' THEN 'e-wallet' WHEN 'hmo' THEN 'HMO' ELSE e.tender END AS tender
          FROM ops.counter_payment_events e JOIN ops.counter_sales c ON c.id=e.sale_id WHERE e.reverses_id IS NOT NULL AND e.posted_at>=now()-interval '1 day'
        UNION ALL SELECT f.id,h.branch_id,f.sale_id,-f.amount,'cash' FROM ops.legacy_cash_refunds f JOIN ops.counter_shifts h ON h.id=f.shift_id
          WHERE f.posted_at>=now()-interval '1 day') r
      LEFT JOIN ops.alert_settings t ON t.owner_id=s.id WHERE s.active AND s.owner AND r.amount>coalesce(t.refund_over,0)
      ON CONFLICT(owner_id,kind,event_key) DO NOTHING`);
    // The closest reminder that has been reached, so a day with the server off does not skip one.
    await db.query(`INSERT INTO ops.owner_alerts(owner_id,branch_id,kind,event_key,title,detail,link)
      SELECT owner.id,s.branch_id,'prc',concat_ws(':',s.id,s.profile->>'licenseExpiresOn',CASE WHEN f.license_days<=0 THEN 0 WHEN f.license_days<=30 THEN 30 ELSE 60 END),
        CASE WHEN f.license_days<0 THEN 'A PRC license has expired' WHEN f.license_days=0 THEN 'A PRC license expires today' ELSE concat('A PRC license expires in ',f.license_days,' days') END,
        s.profile->>'name','/staff-records?employee='||s.id
      FROM ops.staff owner CROSS JOIN ops.staff_records s JOIN ops.staff_record_flags f ON f.employee_id=s.id
      WHERE owner.active AND owner.owner AND f.license_days<=60
      ON CONFLICT(owner_id,kind,event_key) DO NOTHING`);
    await db.query(`WITH clock AS (SELECT ${manila("now()")}-1 AS day)
      INSERT INTO ops.owner_alerts(owner_id,kind,event_key,title,detail,link)
      SELECT s.id,'daily',c.day::text,'Summary for '||to_char(c.day,'FMDD Mon YYYY'),
        concat('Sales ₱',
          to_char(coalesce((SELECT sum(amount) FROM ops.report_sale_events WHERE ${manila("posted_at")}=c.day),0)/100.0,'FM999,999,999,999,990.00'),
          ' · Payments received ₱',
          to_char(coalesce((SELECT sum(amount) FROM ops.counter_posted_payments WHERE ${manila("posted_at")}=c.day),0)/100.0,'FM999,999,999,999,990.00'),
          ' · Sales made ',(SELECT count(*) FROM ops.report_sale_events WHERE kind='original' AND ${manila("posted_at")}=c.day),
          ' · Late jobs now ',(SELECT count(*) FROM ops.owner_alert_incidents WHERE kind='late_job' AND active),
          ' · Low stock now ',(SELECT count(*) FROM ops.owner_alert_incidents WHERE kind='low_stock' AND active)),
        concat('/dashboard?from=',c.day,'&to=',c.day)
      FROM ops.staff s CROSS JOIN clock c LEFT JOIN ops.alert_settings t ON t.owner_id=s.id
      WHERE s.active AND s.owner AND (now() AT TIME ZONE 'Asia/Manila')::time>=coalesce(t.daily_at,'08:00')
      ON CONFLICT(owner_id,kind,event_key) DO NOTHING`);
  });
}

const kinds = ["daily", "variance", "late_job", "low_stock", "prc", "discount", "refund"];
const clockTime = { type: "string", pattern: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$" };
const centavos = { type: "integer", minimum: 0, maximum: 100_000_000 };
type Settings = { emailOn: boolean; email: string; emailKinds: string[]; quietFrom: string | null; quietUntil: string | null; dailyAt: string;
  varianceOver: number; discountOver: number; refundOver: number; lateAfter: number };
const defaults: Settings = { emailOn: false, email: "", emailKinds: kinds, quietFrom: null, quietUntil: null, dailyAt: "08:00",
  varianceOver: 0, discountOver: 20, refundOver: 0, lateAfter: 0 };

export function registerOwnerAlerts(app: FastifyInstance, pool: Pool, currentActor: CurrentActor, mode: Identity["mode"], mailer: Mailer | null, webOrigin = "http://localhost:5173") {
  const demo = mode === "demo";
  let pending: Promise<unknown> | undefined, again = false;
  // One pass at a time. A change that arrives during a pass gets its own pass afterwards.
  function run(): Promise<unknown> {
    if (pending) { again = true; return pending; }
    pending = (async () => {
      do {
        again = false;
        await sweepOwnerAlerts(pool);
        if (mailer) { await queueAlertEmails(pool); await sendAlertEmails(pool, mailer, webOrigin); }
      } while (again);
    })().finally(() => { pending = undefined; });
    return pending;
  }

  app.get<{ Querystring: { branch?: string; page?: number; kind?: string } }>(base, {
    schema: { querystring: object({ branch: uuid, kind: { type: "string", enum: kinds }, page: { type: "integer", minimum: 1, maximum: 100000 } }, []) },
  }, async (request) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const page = request.query.page ?? 1;
    const { rows } = await pool.query(`SELECT a.id,a.kind,a.title,a.detail,a.link,a.seen_at IS NOT NULL AS seen,a.created_at AS "createdAt",b.name AS branch,
        e.id AS "emailId",e.state AS email,e.sent_at AS "sentAt",e.attempts,
        (SELECT t.problem FROM ops.alert_email_attempts t WHERE t.email_id=e.id AND NOT t.sent ORDER BY t.at DESC LIMIT 1) AS problem,count(*) OVER ()::int AS total
      FROM ops.owner_alerts a LEFT JOIN ops.branches b ON b.id=a.branch_id LEFT JOIN ops.alert_emails e ON e.id=a.email_id
      WHERE a.owner_id=$1 AND ($2::uuid IS NULL OR a.branch_id=$2) AND ($4::text IS NULL OR a.kind=$4) ORDER BY a.created_at DESC,a.id LIMIT 25 OFFSET $3`,
    [actor.id, request.query.branch ?? null, (page - 1) * 25, request.query.kind ?? null]);
    return { rows: rows.map(({ total, ...row }) => row), total: rows[0]?.total ?? 0, page };
  });

  app.get(base + "/unseen", async (request) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    return (await pool.query("SELECT count(*)::int AS count FROM ops.owner_alerts WHERE owner_id=$1 AND seen_at IS NULL", [actor.id])).rows[0];
  });
  app.post<{ Body: { ids?: string[] } }>(base + "/seen", {
    schema: body({ ids: { type: "array", maxItems: 100, items: uuid } }, []),
  }, async (request, reply) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    await pool.query("UPDATE ops.owner_alerts SET seen_at=now() WHERE owner_id=$1 AND seen_at IS NULL AND ($2::uuid[] IS NULL OR id=ANY($2))",
      [actor.id, request.body.ids ?? null]);
    return reply.code(204).send();
  });

  app.get(base + "/settings", async (request) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const { rows: [saved] } = await pool.query<Settings>(`SELECT email_on AS "emailOn",email,email_kinds AS "emailKinds",left(quiet_from::text,5) AS "quietFrom",
      left(quiet_until::text,5) AS "quietUntil",left(daily_at::text,5) AS "dailyAt",variance_over::float8 AS "varianceOver",discount_over AS "discountOver",
      refund_over::float8 AS "refundOver",late_after AS "lateAfter" FROM ops.alert_settings WHERE owner_id=$1`, [actor.id]);
    return { ...(saved ?? defaults), delivery: demo ? "demo" : mailer ? "ready" : "missing" };
  });
  app.put<{ Body: Settings }>(base + "/settings", {
    schema: body({ emailOn: { type: "boolean" }, email: { type: "string", maxLength: 254 }, emailKinds: { type: "array", uniqueItems: true, items: { type: "string", enum: kinds } },
      quietFrom: { anyOf: [clockTime, { type: "null" }] }, quietUntil: { anyOf: [clockTime, { type: "null" }] }, dailyAt: clockTime,
      varianceOver: centavos, discountOver: { type: "integer", minimum: 0, maximum: 100 }, refundOver: centavos, lateAfter: { type: "integer", minimum: 0, maximum: 60 } }),
  }, async (request, reply) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const { emailOn, emailKinds, quietFrom, quietUntil, dailyAt, varianceOver, discountOver, refundOver, lateAfter } = request.body;
    const email = request.body.email.trim();
    if (email && !new RegExp(emailPattern).test(email)) throw new OperationError(400, "Enter one email address, like name@example.com.");
    if (emailOn && !email) throw new OperationError(400, "Enter the email address for alerts.");
    if ((quietFrom === null) !== (quietUntil === null)) throw new OperationError(400, "Enter both quiet hours, or leave both blank.");
    if (quietFrom && quietFrom === quietUntil) throw new OperationError(400, "Quiet hours need a different start and end.");
    await writeQuery(pool, `INSERT INTO ops.alert_settings(owner_id,email_on,email,email_kinds,quiet_from,quiet_until,daily_at,variance_over,discount_over,refund_over,late_after,email_since)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,CASE WHEN $2 THEN now() END) ON CONFLICT(owner_id) DO UPDATE SET email_on=excluded.email_on,email=excluded.email,
        email_kinds=excluded.email_kinds,quiet_from=excluded.quiet_from,quiet_until=excluded.quiet_until,daily_at=excluded.daily_at,variance_over=excluded.variance_over,
        discount_over=excluded.discount_over,refund_over=excluded.refund_over,late_after=excluded.late_after,
        email_since=CASE WHEN alert_settings.email_on AND excluded.email_on THEN alert_settings.email_since ELSE excluded.email_since END`,
    [actor.id, emailOn, email, emailKinds, quietFrom, quietUntil, dailyAt, varianceOver, discountOver, refundOver, lateAfter]);
    return reply.code(204).send();
  });

  app.post(base + "/check", async (request) => {
    requireOwner(await currentActor(request));
    await run();
    return { checked: true };
  });
  app.post<{ Params: { id: string } }>(base + "/emails/:id/retry", { schema: idParams }, async (request) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    if (!mailer) throw new OperationError(409, "Email is not set up on this server yet.");
    const { rowCount } = await pool.query(`UPDATE ops.alert_emails SET state='waiting',attempts=0,next_attempt_at=now()
      WHERE id=$1 AND owner_id=$2 AND state='failed'`, [request.params.id, actor.id]);
    if (!rowCount) throw new OperationError(409, "Only an email that failed can be sent again.");
    await run();
    return (await pool.query("SELECT state FROM ops.alert_emails WHERE id=$1", [request.params.id])).rows[0];
  });

  if (mode === "disabled") return;
  let timer: ReturnType<typeof setInterval> | undefined;
  const schedule = () => { void run().catch(() => app.log.warn("Owner alert check failed.")); };
  app.addHook("onReady", async () => {
    timer = setInterval(schedule, 60_000);
    timer.unref();
  });
  app.addHook("onResponse", async (request, reply) => {
    if (request.method !== "GET" && reply.statusCode < 300 &&
      /^\/api\/(counter|operations|transfers|purchase-orders|inventory|stock|staff-records)(\/|$)/.test(request.routeOptions.url ?? "")) schedule();
  });
  app.addHook("preClose", async () => { clearInterval(timer); await pending?.catch(() => undefined); });
}
