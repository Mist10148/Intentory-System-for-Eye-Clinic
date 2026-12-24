import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { inTransaction } from "./access.ts";
import { branchParams, branchRole, validDate, type Db } from "./clinical-access.ts";
import { createOnce } from "./create-once.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { requiredText } from "./procurement.ts";
import { body, object, text, uuid } from "./validation.ts";

type SlotInput = { localStart: string; capacity: number };
type BookingInput = { slotId: string; requestKey: string; name: string; phone: string };
const scheduleRoles = ["optometrist", "counter"];
const slotSummary = `s.id,s.branch_id AS "branchId",b.name AS branch,s.starts_at AS "startsAt",
  s.capacity,(s.capacity-(SELECT count(*)::int FROM ops.appointments a WHERE a.slot_id=s.id)) AS remaining
  FROM ops.appointment_slots s JOIN ops.branches b ON b.id=s.branch_id`;

async function slotForBooking(db: Db, id: string, lock: boolean) {
  const { rows } = await db.query<{ id: string; branchId: string; branch: string; startsAt: string; active: boolean; upcoming: boolean;
    capacity: number }>(
    `SELECT s.id,s.branch_id AS "branchId",b.name AS branch,s.starts_at AS "startsAt",s.capacity,b.active,
       s.starts_at>clock_timestamp() AS upcoming FROM ops.appointment_slots s JOIN ops.branches b ON b.id=s.branch_id
     WHERE s.id=$1 ${lock ? "FOR UPDATE OF s FOR SHARE OF b" : ""}`, [id],
  );
  if (!rows[0]) throw new OperationError(404, "Appointment slot not found.");
  return rows[0];
}

export function registerAppointments(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Querystring: { branchId?: string } }>("/api/public/appointments/slots",
    { schema: { querystring: object({ branchId: uuid }, []) } }, async (request) => {
    return (await pool.query(
      `SELECT open.id,open."branchId",open.branch,open."startsAt",open.remaining
       FROM (SELECT ${slotSummary} WHERE b.active AND s.starts_at>now()
         AND s.starts_at<now()+interval '90 days' AND ($1::uuid IS NULL OR s.branch_id=$1)) open
       WHERE open.remaining>0 ORDER BY open."startsAt",open.id LIMIT 100`, [request.query.branchId ?? null],
    )).rows;
  });
  app.post<{ Body: BookingInput }>("/api/public/appointments",
    { schema: body({ slotId: uuid, requestKey: uuid, name: text(120, 1), phone: text(32, 7) }) }, async (request) => {
    const { slotId, requestKey } = request.body;
    const name = requiredText(request.body.name, "Booking name");
    const phone = request.body.phone.trim().replace(/[ ()-]/g, "");
    if (!/^\+?\d{7,16}$/.test(phone)) throw new OperationError(400, "Enter a valid contact number.");
    return inTransaction(pool, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,47203))", [requestKey.toLowerCase()]);
      const prior = await db.query<{ id: string; slotId: string; name: string; phone: string }>(
        `SELECT id,slot_id AS "slotId",contact_name AS name,contact_number AS phone FROM ops.appointments WHERE request_key=$1`, [requestKey],
      );
      if (prior.rows[0]) {
        const original = prior.rows[0];
        if (original.slotId !== slotId.toLowerCase() || original.name !== name || original.phone !== phone) {
          throw new OperationError(409, "This booking reference was used for a different request.");
        }
        const slot = await slotForBooking(db, slotId, false);
        return { id: original.id, branch: slot.branch, startsAt: slot.startsAt };
      }
      const slot = await slotForBooking(db, slotId, true);
      if (!slot.active || !slot.upcoming) throw new OperationError(409, "This slot is no longer open.");
      const { rows } = await db.query<{ used: number }>("SELECT count(*)::int AS used FROM ops.appointments WHERE slot_id=$1", [slotId]);
      if (rows[0]!.used >= slot.capacity) throw new OperationError(409, "This slot just filled. Select another appointment.");
      const result = await db.query<{ id: string }>(
        "INSERT INTO ops.appointments (slot_id,branch_id,request_key,contact_name,contact_number) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        [slot.id, slot.branchId, requestKey, name, phone],
      );
      return { id: result.rows[0]!.id, branch: slot.branch, startsAt: slot.startsAt };
    });
  });
  app.get<{ Params: { branchId: string } }>("/api/clinical/:branchId/appointments", { schema: branchParams }, async (request) => {
    const { branchId } = request.params;
    await branchRole(pool, await currentActor(request), branchId, scheduleRoles);
    return (await pool.query(
      `SELECT slots.*, COALESCE((SELECT jsonb_agg(jsonb_build_object(
           'id',a.id,'name',a.contact_name,'phone',a.contact_number) ORDER BY a.created_at,a.id)
         FROM ops.appointments a WHERE a.slot_id=slots.id AND a.branch_id=$1),'[]') AS bookings
       FROM (SELECT ${slotSummary} WHERE s.branch_id=$1 AND s.starts_at>=date_trunc('day',now(),'Asia/Manila')-interval '30 days') slots
       ORDER BY slots."startsAt",slots.id LIMIT 300`, [branchId],
    )).rows;
  });
  app.post<{ Params: { branchId: string }; Body: SlotInput }>("/api/clinical/:branchId/appointments/slots",
    { schema: { ...branchParams, ...body({
      localStart: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$" },
      capacity: { type: "integer", minimum: 1, maximum: 20 },
    }) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId } = request.params;
      const { localStart, capacity } = request.body;
      await branchRole(pool, actor, branchId, scheduleRoles, true);
      validDate(localStart.slice(0, 10));
      const hour = Number(localStart.slice(11, 13));
      const minute = Number(localStart.slice(14, 16));
      if (hour > 23 || minute > 59) throw new OperationError(400, "Enter a valid Manila time.");
      const created = await createOnce(pool, request, actor, async (db) => {
        const result = await db.query(`INSERT INTO ops.appointment_slots (branch_id,starts_at,capacity,created_by)
         SELECT id,$2::timestamp AT TIME ZONE 'Asia/Manila',$3,$4 FROM ops.branches
         WHERE id=$1 AND active AND ($2::timestamp AT TIME ZONE 'Asia/Manila')>now()
         ON CONFLICT (branch_id,starts_at) DO NOTHING RETURNING id`, [branchId, localStart, capacity, actor.id],);
        if (!result.rows[0]) throw new OperationError(409, "Choose a future time without an existing appointment slot.");
        return result.rows[0];
      });
      return created;
    });
}
