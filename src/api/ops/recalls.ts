import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction } from "./access.ts";
import { branchRole, clinicalParams, clinicalRoles, patientFor, type ClinicalParams, type Db } from "./clinical-access.ts";
import { OperationError, type Actor, type CurrentActor, type Identity } from "./identity.ts";
import { body } from "./validation.ts";

const today = "(now() AT TIME ZONE 'Asia/Manila')::date";
// A reminder can go out up to 30 days before the exam is due, so there is time to book.
const notice = 30;
const channelFor = (consent: string) => `CASE WHEN ${consent}.storage_allowed AND ${consent}.recall_allowed THEN
  CASE WHEN p.profile->>'contactMethod'='email' AND nullif(btrim(p.profile->>'email'),'') IS NOT NULL THEN 'email'
       WHEN p.profile->>'contactMethod'='sms' AND nullif(btrim(p.profile->>'mobile'),'') IS NOT NULL THEN 'sms' END END`;
const latestConsent = `LEFT JOIN LATERAL (SELECT storage_allowed,recall_allowed FROM ops.patient_consents
  WHERE patient_id IN (SELECT ops.patient_identity_ids(p.id)) ORDER BY created_at DESC,id DESC LIMIT 1) c ON true`;

async function recallChannel(db: Db, id: string) {
  const { rows } = await db.query<{ channel: string | null }>(`SELECT ${channelFor("c")} AS channel FROM ops.patients p ${latestConsent} WHERE p.id=$1`, [id]);
  return rows[0]?.channel ?? null;
}

async function queueRecall(db: PoolClient, actor: Actor, branchId: string, id: string) {
  const patient = await patientFor(db, id, branchId, true);
  const channel = await recallChannel(db, patient.id);
  if (!channel) throw new OperationError(409, "A permitted contact preference is required for a recall.");
  const { rows: [due] } = await db.query<{ id: string; cycle: string; due: boolean }>(
    `SELECT id,least(follow_up_due,valid_until)::text AS cycle,least(follow_up_due,valid_until)<=${today}+${notice} AS due
     FROM ops.prescriptions WHERE patient_id IN (SELECT ops.patient_identity_ids($1)) ORDER BY created_at DESC,version DESC,id LIMIT 1`, [patient.id]);
  if (!due?.due) throw new OperationError(409, "There is no recall due for the current prescription.");
  const { rows: [existing] } = await db.query<{ id: string; branchId: string; status: string }>(
    `SELECT id,status,branch_id AS "branchId" FROM ops.recalls
     WHERE patient_id IN (SELECT ops.patient_identity_ids($1)) AND cycle_date=$2 ORDER BY created_at LIMIT 1`, [patient.id, due.cycle]);
  if (existing) {
    if (existing.branchId !== branchId.toLowerCase()) throw new OperationError(409, "A recall already exists for this cycle.");
    return { id: existing.id, status: existing.status };
  }
  const { rows: [saved] } = await db.query<{ id: string; status: string }>(
    `INSERT INTO ops.recalls (patient_id,branch_id,prescription_id,cycle_date,channel,status,actor_id)
     VALUES ($1,$2,$3,$4,$5,'queued',$6) RETURNING id,status`, [patient.id, branchId, due.id, due.cycle, channel, actor.id]);
  await db.query("INSERT INTO ops.recall_events (recall_id,actor_id,status) VALUES ($1,$2,'queued')", [saved!.id, actor.id]);
  return saved!;
}

export function registerRecalls(app: FastifyInstance, pool: Pool, currentActor: CurrentActor, identity: Identity) {
  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id/recalls", { schema: clinicalParams }, async (request) => {
    const { branchId, id } = request.params;
    await branchRole(pool, await currentActor(request), branchId, clinicalRoles);
    const patient = await patientFor(pool, id, branchId);
    const { rows } = await pool.query(
      `SELECT r.id,r.cycle_date::text AS "cycleDate",r.status,r.channel,r.created_at AS "createdAt",
         (SELECT COALESCE(jsonb_agg(jsonb_build_object('status',e.status,'createdAt',e.created_at) ORDER BY e.created_at,e.id),'[]')
          FROM ops.recall_events e WHERE e.recall_id=r.id) AS events
       FROM ops.recalls r WHERE r.patient_id IN (SELECT ops.patient_identity_ids($1)) AND r.branch_id=$2 ORDER BY r.created_at DESC,r.id`,
      [patient.id, branchId],
    );
    return { recalls: rows, syntheticDelivery: identity.mode === "demo" };
  });
  app.post<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id/recalls", { schema: clinicalParams }, async (request) => {
    const { branchId, id } = request.params;
    const actor = await currentActor(request);
    return inTransaction(pool, async (db) => {
      await branchRole(db, actor, branchId, clinicalRoles, true);
      return queueRecall(db, actor, branchId, id);
    });
  });
  app.post<{ Params: ClinicalParams; Body: { simulateFailure: boolean } }>("/api/clinical/:branchId/recalls/:id/deliver",
    { schema: { ...clinicalParams, ...body({ simulateFailure: { type: "boolean" } }) } }, async (request) => {
      const { branchId, id } = request.params;
      const actor = await currentActor(request);
      if (identity.mode !== "demo") throw new OperationError(409, "Live recall delivery is awaiting clinic configuration.");
      return inTransaction(pool, async (db) => {
        await branchRole(db, actor, branchId, clinicalRoles, true);
        const { rows } = await db.query<{ patientId: string }>(
          `SELECT patient_id AS "patientId" FROM ops.recalls WHERE id=$1 AND branch_id=$2`, [id, branchId],
        );
        if (!rows[0]) throw new OperationError(404, "Recall not found.");
        const patient = await patientFor(db, rows[0].patientId, branchId, true);
        const { rows: current } = await db.query<{ status: string; channel: string; prescriptionId: string }>(
          `SELECT status,channel,prescription_id AS "prescriptionId" FROM ops.recalls WHERE id=$1 FOR UPDATE`, [id],
        );
        const recall = current[0]!;
        if (recall.status === "delivered" || recall.status === "suppressed") return { status: recall.status };
        const channel = await recallChannel(db, patient.id);
        const latest = await db.query<{ id: string }>(
          `SELECT id FROM ops.prescriptions WHERE patient_id IN (SELECT ops.patient_identity_ids($1))
           ORDER BY created_at DESC,version DESC,id LIMIT 1`, [patient.id],
        );
        // The synthetic adapter never reads or sends contact values.
        const state = channel !== recall.channel || latest.rows[0]?.id !== recall.prescriptionId ? "suppressed"
          : request.body.simulateFailure ? "failed" : "delivered";
        await db.query("UPDATE ops.recalls SET status=$2 WHERE id=$1", [id, state]);
        await db.query("INSERT INTO ops.recall_events (recall_id,actor_id,status) VALUES ($1,$2,$3)", [id, actor.id, state]);
        return { status: state };
      });
    });
}
