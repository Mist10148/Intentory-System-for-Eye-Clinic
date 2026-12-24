import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction, requireOwner } from "./access.ts";
import { createOnce } from "./create-once.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { staffBase } from "./staff-register.ts";
import { body, idParams, uuid } from "./validation.ts";

const clockTime = { type: "string", pattern: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$" };
type Week = { weekday: number; branchId: string; startsAt: string; endsAt: string }[];
const base = "/api/my-attendance";

// A clock-in left open for longer than this counts as forgotten, so the next day can start normally.
const openEvent = `SELECT e.id,e.kind,e.day::text,e.branch_id AS "branchId",e.at FROM ops.staff_clock_events e
  WHERE e.employee_id=$1 AND e.at>now()-interval '16 hours' ORDER BY e.at DESC,e.id LIMIT 1`;

async function employeeOf(db: Pool | PoolClient, staffId: string, lock = "") {
  const { rows: [employee] } = await db.query<{ id: string }>(`SELECT id FROM ops.staff_records WHERE staff_id=$1 ${lock}`, [staffId]);
  return employee;
}

export function registerStaffTime(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get(base, async (request) => {
    const actor = await currentActor(request);
    const employee = await employeeOf(pool, actor.id);
    if (!employee) return { linked: false, clockedIn: null, schedule: [], days: [] };
    const { rows: [last] } = await pool.query(openEvent, [employee.id]);
    const { rows: schedule } = await pool.query(`SELECT s.weekday,b.name AS branch,left(s.starts_at::text,5) AS "startsAt",left(s.ends_at::text,5) AS "endsAt"
      FROM ops.staff_schedules s JOIN ops.branches b ON b.id=s.branch_id WHERE s.employee_id=$1 ORDER BY s.weekday`, [employee.id]);
    const { rows: days } = await pool.query(`SELECT a.day::text,b.name AS branch,a.status,left(a.time_in::text,5) AS "timeIn",
        left(a.time_out::text,5) AS "timeOut",a.corrected_by IS NOT NULL AS corrected
      FROM ops.staff_attendance a JOIN ops.branches b ON b.id=a.branch_id
      WHERE a.employee_id=$1 AND a.day>(now() AT TIME ZONE 'Asia/Manila')::date-31 ORDER BY a.day DESC,b.name`, [employee.id]);
    return { linked: true, clockedIn: last?.kind === "in" ? last : null, schedule, days };
  });

  app.post<{ Body: { kind: "in" | "out"; branchId: string } }>(base + "/clock", {
    schema: body({ kind: { type: "string", enum: ["in", "out"] }, branchId: uuid }),
  }, async (request) => {
    const actor = await currentActor(request);
    const { kind, branchId } = request.body;
    return createOnce(pool, request, actor, async (db) => {
      const employee = await employeeOf(db, actor.id, "FOR UPDATE");
      if (!employee) throw new OperationError(409, "Ask the owner to link your sign-in to your staff record first.");
      const { rows: [last] } = await db.query(openEvent, [employee.id]);
      const open = last?.kind === "in" ? last : null;
      if (kind === "in") {
        if (open) throw new OperationError(409, "You are already clocked in.");
        const { rowCount } = await db.query(`SELECT 1 FROM ops.branches b WHERE b.id=$1 AND b.active
          AND ($3 OR EXISTS (SELECT 1 FROM ops.memberships m WHERE m.branch_id=b.id AND m.staff_id=$2))`, [branchId, actor.id, actor.owner]);
        if (!rowCount) throw new OperationError(403, "You are not assigned to this branch.");
        const { rows: [event] } = await db.query(`INSERT INTO ops.staff_clock_events(employee_id,branch_id,kind,day)
          VALUES ($1,$2,'in',(now() AT TIME ZONE 'Asia/Manila')::date) RETURNING id,at`, [employee.id, branchId]);
        // The first clock-in of the day decides whether it was late. The schedule is copied so later changes do not rewrite it.
        await db.query(`INSERT INTO ops.staff_attendance(employee_id,branch_id,actor_id,day,schedule,status,time_in)
          SELECT $1,$2,$3,now_local::date,coalesce(left(s.starts_at::text,5)||'–'||left(s.ends_at::text,5),''),
            CASE WHEN date_trunc('minute',now_local)::time>s.starts_at THEN 'late' ELSE 'present' END,date_trunc('minute',now_local)::time
          FROM (SELECT now() AT TIME ZONE 'Asia/Manila' AS now_local) t
          LEFT JOIN ops.staff_schedules s ON s.employee_id=$1 AND s.branch_id=$2 AND s.weekday=extract(dow FROM now_local)
          ON CONFLICT (employee_id,branch_id,day) DO UPDATE SET time_in=coalesce(staff_attendance.time_in,excluded.time_in),
            status=CASE WHEN staff_attendance.status IN ('absent','leave') THEN excluded.status ELSE staff_attendance.status END,
            time_out=CASE WHEN staff_attendance.corrected_by IS NULL THEN NULL ELSE staff_attendance.time_out END`,
        [employee.id, branchId, actor.id]);
        return { id: event.id, kind, at: event.at };
      }
      if (!open) throw new OperationError(409, "You are not clocked in.");
      if (open.branchId !== branchId) throw new OperationError(409, "You clocked in at another branch. Clock out there.");
      const { rows: [event] } = await db.query(`INSERT INTO ops.staff_clock_events(employee_id,branch_id,kind,day)
        VALUES ($1,$2,'out',$3) RETURNING id,at`, [employee.id, branchId, open.day]);
      await db.query(`UPDATE ops.staff_attendance SET time_out=date_trunc('minute',now() AT TIME ZONE 'Asia/Manila')::time
        WHERE employee_id=$1 AND branch_id=$2 AND day=$3 AND (corrected_by IS NULL OR time_out IS NULL) AND time_in IS NOT NULL`,
      [employee.id, branchId, open.day]);
      return { id: event.id, kind, at: event.at };
    });
  });

  app.put<{ Params: { id: string }; Body: { week: Week } }>(staffBase + "/:id/schedule", {
    schema: { ...idParams, ...body({ week: { type: "array", maxItems: 7, items: { type: "object", additionalProperties: false,
      required: ["weekday", "branchId", "startsAt", "endsAt"], properties: { weekday: { type: "integer", minimum: 0, maximum: 6 },
        branchId: uuid, startsAt: clockTime, endsAt: clockTime } } } }) },
  }, async (request, reply) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const { week } = request.body;
    if (new Set(week.map((day) => day.weekday)).size !== week.length) throw new OperationError(400, "List each weekday once.");
    if (week.some((day) => day.startsAt === day.endsAt)) throw new OperationError(400, "The start and end times must differ.");
    await inTransaction(pool, async (db) => {
      const { rowCount } = await db.query("SELECT 1 FROM ops.staff_records WHERE id=$1 FOR UPDATE", [request.params.id]);
      if (!rowCount) throw new OperationError(404, "Employee record not found.");
      await db.query("DELETE FROM ops.staff_schedules WHERE employee_id=$1 AND NOT (weekday=ANY($2::smallint[]))",
        [request.params.id, week.map((day) => day.weekday)]);
      for (const day of week) await db.query(`INSERT INTO ops.staff_schedules(employee_id,weekday,branch_id,starts_at,ends_at,actor_id)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (employee_id,weekday) DO UPDATE SET branch_id=excluded.branch_id,starts_at=excluded.starts_at,
          ends_at=excluded.ends_at,actor_id=excluded.actor_id`, [request.params.id, day.weekday, day.branchId, day.startsAt, day.endsAt, actor.id]);
    });
    return reply.code(204).send();
  });
}
