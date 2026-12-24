import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { inTransaction, requireOwner } from "./access.ts";
import { dateField, validDate } from "./clinical-access.ts";
import { createOnce } from "./create-once.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { manila } from "./reporting.ts";
import { staffBase } from "./staff-register.ts";
import { body, idParams, object, text, uuid } from "./validation.ts";

const time = { anyOf: [{ type: "string", pattern: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$" }, { type: "null" }] };
const monthField = { type: "string", pattern: "^[0-9]{4}-(0[1-9]|1[0-2])$" };
const types = {
  contributions: {
    fields: { month: monthField, agency: { enum: ["SSS", "PhilHealth", "Pag-IBIG"] }, paid: { type: "boolean" },
      reference: text(100), paidOn: { anyOf: [dateField, { type: "null" }] } }, method: "PUT",
  },
  attendance: {
    fields: { day: dateField, schedule: text(100), status: { enum: ["present","late","absent","leave"] },
      timeIn: time, timeOut: time, branchId: uuid, reason: text(300) }, optional: ["branchId", "reason"], method: "PUT",
  },
  leave: { fields: { minutes: { type: "integer", minimum: 0, maximum: 525600 } }, method: "PUT" },
  notes: { fields: { kind: { enum: ["commendation", "warning"] }, note: text(1000, 1) }, method: "POST" },
} as const;

export function registerStaffOperations(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  const path = staffBase + "/:id/operations";
  app.get<{ Params: { id: string }; Querystring: { month?: string } }>(path, {
    schema: { ...idParams, querystring: object({ month: monthField }, []) },
  }, async (request) => {
    requireOwner(await currentActor(request));
    return inTransaction(pool, async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const id = request.params.id;
      const { rows: [person] } = await db.query(`SELECT branch_id,staff_id,
        coalesce($2::date,date_trunc('month',now() AT TIME ZONE 'Asia/Manila')::date)::text AS month
        FROM ops.staff_records WHERE id=$1`, [id, request.query.month ? validDate(request.query.month + "-01") : null]);
      if (!person) throw new OperationError(404, "Employee record not found.");
      const month = person.month;
      const contributions = (await db.query(`SELECT c.agency,c.paid,c.reference,c.paid_on::text AS "paidOn",b.name AS branch
        FROM ops.staff_contributions c JOIN ops.branches b ON b.id=c.branch_id
        WHERE c.employee_id=$1 AND c.month=$2 ORDER BY b.name,c.agency`, [id, month])).rows;
      const attendance = (await db.query(`SELECT a.day::text,a.schedule,a.status,left(a.time_in::text,5) AS "timeIn",
        left(a.time_out::text,5) AS "timeOut",b.name AS branch,a.branch_id AS "branchId",a.corrected_by IS NOT NULL AS corrected,a.reason
        FROM ops.staff_attendance a JOIN ops.branches b ON b.id=a.branch_id
        WHERE a.employee_id=$1 AND a.day >= $2::date AND a.day < $2::date+interval '1 month' ORDER BY a.day,b.name`, [id, month])).rows;
      const year = (await db.query(`SELECT to_char(month,'YYYY-MM') AS month,agency,bool_or(paid) AS paid,max(reference) AS reference,max(paid_on)::text AS "paidOn"
        FROM ops.staff_contributions WHERE employee_id=$1 AND month>$2::date-interval '12 months' AND month<=$2 GROUP BY 1,agency ORDER BY 1`, [id, month])).rows;
      const schedule = (await db.query(`SELECT s.weekday,s.branch_id AS "branchId",b.name AS branch,left(s.starts_at::text,5) AS "startsAt",left(s.ends_at::text,5) AS "endsAt"
        FROM ops.staff_schedules s JOIN ops.branches b ON b.id=s.branch_id WHERE s.employee_id=$1 ORDER BY s.weekday`, [id])).rows;
      const clock = (await db.query(`SELECT e.id,e.kind,e.day::text,e.at,b.name AS branch FROM ops.staff_clock_events e JOIN ops.branches b ON b.id=e.branch_id
        WHERE e.employee_id=$1 AND e.day>=$2::date AND e.day<$2::date+interval '1 month' ORDER BY e.at`, [id, month])).rows;
      // Scheduled days that have passed with nothing recorded, so the owner can mark them absent or on leave.
      const unrecorded = (await db.query(`SELECT d.day::date::text AS day FROM generate_series($2::date,
          least($2::date+interval '1 month'-interval '1 day',(now() AT TIME ZONE 'Asia/Manila')::date-1),interval '1 day') d(day)
        JOIN ops.staff_schedules s ON s.employee_id=$1 AND s.weekday=extract(dow FROM d.day) AND s.since<=d.day
        WHERE NOT EXISTS (SELECT 1 FROM ops.staff_attendance a WHERE a.employee_id=$1 AND a.day=d.day::date) ORDER BY 1`, [id, month])).rows.map((row) => row.day);
      const leaveTaken = (await db.query(`SELECT count(DISTINCT day)::int AS days FROM ops.staff_attendance
        WHERE employee_id=$1 AND status='leave' AND date_trunc('year',day)=date_trunc('year',$2::date)`, [id, month])).rows[0].days;
      const leave = (await db.query("SELECT minutes FROM ops.staff_leave_balances WHERE employee_id=$1", [id])).rows[0]?.minutes ?? 0;
      const notes = (await db.query(`SELECT n.id,n.kind,n.note,n.created_at AS "createdAt",b.name AS branch
        FROM ops.staff_notes n JOIN ops.branches b ON b.id=n.branch_id WHERE n.employee_id=$1 ORDER BY n.created_at DESC,n.id`, [id])).rows;
      const { rows: performance } = await db.query(`WITH facts AS (
        SELECT branch_id,${manila("posted_at")} AS day,amount,'sale' AS metric FROM ops.report_sale_events WHERE cashier_id=$1
        UNION ALL SELECT branch_id,${manila("posted_at")},1,'saleCount' FROM ops.report_sale_events WHERE cashier_id=$1 AND kind='original'
        UNION ALL SELECT branch_id,visit_date,1,'exams' FROM ops.encounters WHERE clinician_id=$1 AND status='finalized'
        UNION ALL SELECT j.branch_id,min(${manila("e.created_at")}),1,'jobs'
          FROM ops.optical_job_events e JOIN ops.optical_jobs j ON j.id=e.job_id
          WHERE e.actor_id=$1 AND e.kind IN ('reserved','at_lab','ready','collected')
            AND ${manila("e.created_at")} >= $2::date AND ${manila("e.created_at")} < $2::date+interval '1 month'
          GROUP BY j.branch_id,j.id
        UNION ALL SELECT branch_id,${manila("closed_at")},cash_count-expected_cash,'variance'
          FROM ops.counter_shifts WHERE cashier_id=$1 AND closed_at IS NOT NULL
        UNION ALL SELECT branch_id,${manila("closed_at")},1,'varianceCount'
          FROM ops.counter_shifts WHERE cashier_id=$1 AND closed_at IS NOT NULL AND cash_count<>expected_cash
      ) SELECT b.name AS branch,metric,coalesce(sum(amount),0)::float8 AS amount
        FROM facts JOIN ops.branches b ON b.id=facts.branch_id
        WHERE day >= $2::date AND day < $2::date+interval '1 month' GROUP BY b.name,metric ORDER BY b.name,metric`,
      [person.staff_id, month]);
      return { month: month.slice(0, 7), contributions, attendance, leave, notes, performance, year, schedule, clock, unrecorded, leaveTaken,
        late: attendance.filter((row) => row.status === "late").length,
        absent: attendance.filter((row) => row.status === "absent").length };
    });
  });

  for (const area of ["contributions", "attendance", "leave", "notes"] as const) {
    app.route<{ Params: { id: string }; Body: Record<string, string | boolean | number | null> }>({
      method: types[area].method, url: path + "/" + area, schema: { ...idParams, ...body(types[area].fields,
        Object.keys(types[area].fields).filter((field) => !("optional" in types[area] ? types[area].optional as readonly string[] : []).includes(field))) },
      async handler(request, reply) {
        const actor = await currentActor(request);
        requireOwner(actor);
        const data = request.body;
        await createOnce(pool, request, actor, async (db) => {
          const { rows: [person] } = await db.query("SELECT branch_id FROM ops.staff_records WHERE id=$1 FOR SHARE", [request.params.id]);
          if (!person) throw new OperationError(404, "Employee record not found.");
          const scope = [request.params.id, person.branch_id, actor.id];
          if (area === "contributions") {
            const reference = String(data.reference).trim();
            if (data.paid ? !reference || !data.paidOn : Boolean(reference || data.paidOn)) {
              throw new OperationError(400, "Paid contributions require a reference and date. Clear both fields for unpaid contributions.");
            }
            await db.query(`INSERT INTO ops.staff_contributions (employee_id,branch_id,actor_id,month,agency,paid,reference,paid_on)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(employee_id,branch_id,month,agency)
              DO UPDATE SET actor_id=excluded.actor_id,paid=excluded.paid,reference=excluded.reference,paid_on=excluded.paid_on`,
            [...scope, validDate(data.month + "-01"), data.agency, data.paid, reference, data.paidOn ? validDate(String(data.paidOn)) : null]);
          } else if (area === "attendance") {
            if ((data.timeOut && !data.timeIn) || (["absent", "leave"].includes(String(data.status)) && (data.timeIn || data.timeOut))) {
              throw new OperationError(400, "Check attendance times for the selected status.");
            }
            const reason = String(data.reason ?? "").trim();
            const place = data.branchId ?? person.branch_id;
            const { rowCount } = await db.query("SELECT 1 FROM ops.staff_attendance WHERE employee_id=$1 AND branch_id=$2 AND day=$3 FOR UPDATE",
              [request.params.id, place, validDate(String(data.day))]);
            if (rowCount && !reason) throw new OperationError(400, "This day is already recorded. Give a reason for the correction.");
            await db.query(`INSERT INTO ops.staff_attendance (employee_id,branch_id,actor_id,day,schedule,status,time_in,time_out,corrected_by,reason)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$3,$9) ON CONFLICT(employee_id,branch_id,day)
              DO UPDATE SET actor_id=excluded.actor_id,schedule=excluded.schedule,status=excluded.status,time_in=excluded.time_in,time_out=excluded.time_out,
              corrected_by=excluded.corrected_by,reason=excluded.reason`,
            [request.params.id, place, actor.id, validDate(String(data.day)), data.schedule, data.status, data.timeIn, data.timeOut, reason]);
          } else if (area === "leave") {
            await db.query(`INSERT INTO ops.staff_leave_balances(employee_id,branch_id,actor_id,minutes) VALUES ($1,$2,$3,$4)
              ON CONFLICT(employee_id) DO UPDATE SET branch_id=excluded.branch_id,actor_id=excluded.actor_id,minutes=excluded.minutes`,
            [...scope, data.minutes]);
          } else {
            const note = String(data.note).trim();
            if (!note) throw new OperationError(400, "Enter a note.");
            await db.query("INSERT INTO ops.staff_notes(employee_id,branch_id,actor_id,kind,note) VALUES ($1,$2,$3,$4,$5)",
              [...scope, data.kind, note]);
          }
          return { saved: true };
        });
        return reply.code(204).send();
      },
    });
  }
}
