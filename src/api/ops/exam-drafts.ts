import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { inTransaction } from "./access.ts";
import { branchRole, clinicalParams, clinicalRoles, patientFor, type ClinicalParams } from "./clinical-access.ts";
import { clearDraft, visitFields, visitFor } from "./encounters.ts";
import type { ExamData } from "./exam-fields.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { body, object, text, uuid } from "./validation.ts";

type Draft = { visitDate: string; reason: string; data: ExamData };
const exam = { querystring: object({ exam: uuid }, []) };

// Typing is kept on the server, not in the browser, because clinic computers are shared.
export function registerExamDrafts(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  const path = "/api/clinical/:branchId/patients/:id/exam-draft";
  app.get<{ Params: ClinicalParams; Querystring: { exam?: string } }>(path, { schema: { ...clinicalParams, ...exam } }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    await branchRole(pool, actor, branchId, clinicalRoles);
    const patient = await patientFor(pool, id, branchId);
    const { rows } = await pool.query(
      `SELECT d.content,d.saved_at AS "savedAt",coalesce(d.base_version<>e.version,false) AS outdated
       FROM ops.exam_drafts d LEFT JOIN ops.encounters e ON e.id=d.encounter_id WHERE d.staff_id=$1 AND d.branch_id=$2
         AND d.patient_id IN (SELECT ops.patient_identity_ids($3)) AND d.encounter_id IS NOT DISTINCT FROM $4::uuid
         AND d.saved_at>now()-interval '30 days' ORDER BY d.saved_at DESC LIMIT 1`, [actor.id, branchId, patient.id, request.query.exam ?? null]);
    return { draft: rows[0] ?? null };
  });
  app.put<{ Params: ClinicalParams; Querystring: { exam?: string }; Body: Draft & { version: number | null } }>(path, {
    schema: { ...clinicalParams, ...exam, ...body({ ...visitFields, visitDate: text(10), reason: text(400),
      version: { anyOf: [{ type: "integer", minimum: 1 }, { type: "null" }] } }) } }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    const { version, ...content } = request.body;
    const encounterId = request.query.exam ?? null;
    return inTransaction(pool, async (db) => {
      await branchRole(db, actor, branchId, clinicalRoles, true);
      const patient = await patientFor(db, id, branchId, true);
      if ((encounterId === null) !== (version === null)) throw new OperationError(400, "Review the exam draft.");
      if (encounterId) {
        const visit = await visitFor(db, encounterId, branchId);
        if (visit.branchId !== branchId.toLowerCase() || (await patientFor(db, visit.patientId, branchId)).id !== patient.id) {
          throw new OperationError(404, "Checkup not found.");
        }
      }
      await clearDraft(db, actor, branchId, patient.id, encounterId);
      await db.query("DELETE FROM ops.exam_drafts WHERE staff_id=$1 AND saved_at<now()-interval '30 days'", [actor.id]);
      const { rows } = await db.query(
        `INSERT INTO ops.exam_drafts (staff_id,branch_id,patient_id,encounter_id,base_version,content) VALUES ($1,$2,$3,$4,$5,$6) RETURNING saved_at AS "savedAt"`,
        [actor.id, branchId, patient.id, encounterId, version, JSON.stringify(content)]);
      return rows[0];
    });
  });
  app.delete<{ Params: ClinicalParams; Querystring: { exam?: string } }>(path, { schema: { ...clinicalParams, ...exam } }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    return inTransaction(pool, async (db) => {
      await branchRole(db, actor, branchId, clinicalRoles);
      const patient = await patientFor(db, id, branchId);
      await clearDraft(db, actor, branchId, patient.id, request.query.exam ?? null);
      return { cleared: true };
    });
  });
}
