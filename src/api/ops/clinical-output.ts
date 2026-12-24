import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { inTransaction } from "./access.ts";
import { auditPatient, branchParams, branchRole, clinicalParams, clinicalRoles, patientFor, patientRoles, viewRole, type ClinicalParams, type Db } from "./clinical-access.ts";
import { visitFor } from "./encounters.ts";
import { createOnce } from "./create-once.ts";
import { fileLink } from "./file-links.ts";
import { seal, sealPurpose } from "./sealing.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { requiredText } from "./procurement.ts";
import { body, object, text, uuid } from "./validation.ts";

const rxColumns = `r.id,r.patient_id AS "patientId",r.encounter_id AS "encounterId",r.encounter_version AS "encounterVersion",
  r.branch_id AS "branchId",r.version,r.issuer_name AS "issuerName",r.issuer_license AS "issuerLicense",r.snapshot,
  r.valid_until::text AS "validUntil",r.follow_up_due::text AS "followUpDue",r.created_at AS "issuedAt",
  r.valid_until >= (now() AT TIME ZONE 'Asia/Manila')::date AS valid`;
type Rx = { id: string; patientId: string; encounterId: string; encounterVersion: number; branchId: string; version: number;
  issuerName: string; issuerLicense: string; snapshot: object; validUntil: string; followUpDue: string; valid: boolean };
async function prescription(db: Db, id: string) {
  const { rows } = await db.query<Rx>(`SELECT ${rxColumns} FROM ops.prescriptions r WHERE r.id=$1`, [id]);
  if (!rows[0]) throw new OperationError(404, "Prescription not found in this branch.");
  return rows[0];
}

async function currentPrescription(db: Db, rx: Rx) {
  if (!rx.valid) return false;
  const fresh = await db.query(
    `SELECT 1 FROM ops.encounters e WHERE id=$1 AND version=$2 AND NOT EXISTS (
       SELECT 1 FROM ops.prescriptions WHERE encounter_id=$1 AND version>$3
     )`, [rx.encounterId, rx.encounterVersion, rx.version],
  );
  return Boolean(fresh.rowCount);
}

const documentFields = `d.id,d.name,d.category,d.media_type AS "mediaType",d.created_at AS "createdAt",d.encounter_id AS "encounterId"`;
type Upload = { name: string; category: string; encounterId: string | null; content: string };
function documentBytes(encoded: string) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) {
    throw new OperationError(400, "Choose a valid attachment.");
  }
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > 2097152) throw new OperationError(400, "Attachments can be up to 2 MiB.");
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { bytes, type: "image/png" };
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return { bytes, type: "image/jpeg" };
  if (bytes.subarray(0, 5).toString("ascii") === "%PDF-") return { bytes, type: "application/pdf" };
  throw new OperationError(400, "Upload a PDF, PNG or JPEG.");
}

export function registerClinicalOutput(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id/prescriptions", { schema: clinicalParams }, async (request) => {
    const { branchId, id } = request.params;
    const actor = await currentActor(request);
    return inTransaction(pool, async (db) => {
      await viewRole(db, actor, branchId, clinicalRoles);
      const patient = await patientFor(db, id, branchId, true);
      const { rows } = await db.query<Rx>(
        `SELECT ${rxColumns} FROM ops.prescriptions r WHERE r.patient_id IN (SELECT ops.patient_identity_ids($1))
         ORDER BY r.created_at DESC,r.version DESC,r.id`, [patient.id],
      );
      await auditPatient(db, patient.id, branchId, actor, "prescriptions_view");
      return rows.map((row) => ({ ...row, patientId: patient.id }));
    });
  });
  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/prescriptions/:id/print", { schema: clinicalParams }, async (request) => {
    const { branchId, id } = request.params;
    const actor = await currentActor(request);
    return inTransaction(pool, async (db) => {
      await viewRole(db, actor, branchId, clinicalRoles);
      const rx = await prescription(db, id);
      const patient = await patientFor(db, rx.patientId, branchId, true, "Prescription not found in this branch.");
      const { rows } = await db.query(
        `SELECT concat_ws(' ',first_name,nullif(middle_name,''),last_name) AS "patientName",
           'P-'||patient_no AS "patientNumber" FROM ops.patients WHERE id=$1`, [patient.id],
      );
      const issuing = await db.query("SELECT name FROM ops.branches WHERE id=$1", [rx.branchId]);
      await auditPatient(db, patient.id, branchId, actor, "prescription_print", { prescriptionId: id });
      return { ...rx, patientId: patient.id, ...rows[0], branchName: issuing.rows[0]?.name };
    });
  });
  app.post<{ Params: ClinicalParams }>("/api/clinical/:branchId/prescriptions/:id/handoff", { schema: clinicalParams }, async (request) => {
    const { branchId, id } = request.params;
    const actor = await currentActor(request);
    return inTransaction(pool, async (db) => {
      await branchRole(db, actor, branchId, clinicalRoles, true);
      const rx = await prescription(db, id);
      const patient = await patientFor(db, rx.patientId, branchId, true, "Prescription not found in this branch.");
      if (!await currentPrescription(db, rx)) throw new OperationError(409, "Use a current, valid prescription for a new handoff.");
      const saved = await db.query<{ id: string }>(
        `INSERT INTO ops.dispensing_handoffs (patient_id,prescription_id,branch_id,actor_id) VALUES ($1,$2,$3,$4)
         ON CONFLICT (prescription_id,branch_id) DO NOTHING RETURNING id`, [patient.id, id, branchId, actor.id],
      );
      if (saved.rows[0]) {
        await auditPatient(db, patient.id, branchId, actor, "handoff_created", { prescriptionId: id });
        return saved.rows[0];
      }
      return (await db.query("SELECT id FROM ops.dispensing_handoffs WHERE prescription_id=$1 AND branch_id=$2", [id, branchId])).rows[0];
    });
  });
  // Patients sent to the counter in the past two weeks who have not bought anything there since.
  app.get<{ Params: { branchId: string } }>("/api/clinical/:branchId/handoffs", { schema: branchParams }, async (request) => {
    const { branchId } = request.params;
    const actor = await currentActor(request);
    await branchRole(pool, actor, branchId, ["counter", "optometrist"]);
    const { rows } = await pool.query(
      `SELECT count(*) OVER ()::int AS total,h.id,h.created_at AS "createdAt",patient.*
       FROM ops.dispensing_handoffs h JOIN ops.prescriptions r ON r.id=h.prescription_id JOIN ops.encounters e ON e.id=r.encounter_id
       JOIN LATERAL (
         SELECT p.id AS "patientId",concat_ws(' ',p.first_name,p.last_name) AS "patientName",'P-'||p.patient_no AS "patientNumber"
         FROM ops.patients p WHERE p.merged_into IS NULL
           AND h.patient_id IN (SELECT ops.patient_identity_ids(p.id)) AND (
             p.home_branch_id=$1 OR EXISTS (SELECT 1 FROM ops.patient_grants g WHERE g.patient_id=p.id AND g.branch_id=$1 AND g.active)
           )
       ) patient ON true
       WHERE h.branch_id=$1 AND h.created_at>now()-interval '14 days'
         AND r.valid_until>=(now() AT TIME ZONE 'Asia/Manila')::date AND r.encounter_version=e.version
         AND NOT EXISTS (SELECT 1 FROM ops.prescriptions n WHERE n.patient_id IN (SELECT ops.patient_identity_ids(patient."patientId"))
           AND (n.created_at,n.version)>(r.created_at,r.version))
         AND NOT EXISTS (SELECT 1 FROM ops.counter_sales s WHERE s.branch_id=$1 AND s.created_at>=h.created_at
           AND s.patient_id IN (SELECT ops.patient_identity_ids(patient."patientId")))
         AND NOT EXISTS (SELECT 1 FROM ops.optical_jobs j WHERE j.branch_id=$1 AND j.created_at>=h.created_at
           AND j.patient_id IN (SELECT ops.patient_identity_ids(patient."patientId")))
       ORDER BY h.created_at DESC,h.id LIMIT 50`, [branchId],
    );
    return { rows: rows.map(({ total: _, ...row }) => row), total: rows[0]?.total ?? 0 };
  });
  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/handoffs/:id", { schema: clinicalParams }, async (request) => {
    const { branchId, id } = request.params;
    const actor = await currentActor(request);
    return inTransaction(pool, async (db) => {
      await branchRole(db, actor, branchId, ["counter", "optometrist"]);
      const { rows } = await db.query<{ patientId: string; prescriptionId: string }>(
        `SELECT patient_id AS "patientId",prescription_id AS "prescriptionId"
         FROM ops.dispensing_handoffs WHERE id=$1 AND branch_id=$2`, [id, branchId],
      );
      const handoff = rows[0];
      if (!handoff) throw new OperationError(404, "Handoff not found.");
      const patient = await patientFor(db, handoff.patientId, branchId, true, "Handoff not found.");
      const rx = await prescription(db, handoff.prescriptionId);
      const details = await db.query(
        `SELECT 'P-'||patient_no AS "patientNumber",concat_ws(' ',first_name,last_name) AS "patientName"
         FROM ops.patients WHERE id=$1`, [patient.id],
      );
      await auditPatient(db, patient.id, branchId, actor, "handoff_view", { prescriptionId: rx.id });
      return { id, patientId: patient.id, prescriptionId: rx.id, version: rx.version, valid: await currentPrescription(db, rx), ...details.rows[0],
        snapshot: rx.snapshot };
    });
  });

  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id/documents", { schema: clinicalParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    return inTransaction(pool, async (db) => {
      await viewRole(db, actor, branchId, clinicalRoles);
      const patient = await patientFor(db, id, branchId, true);
      await auditPatient(db, patient.id, branchId, actor, "documents_view");
      return (await db.query(
        `SELECT ${documentFields} FROM ops.clinical_documents d LEFT JOIN ops.encounters e ON e.id=d.encounter_id
         WHERE d.patient_id IN (SELECT ops.patient_identity_ids($1))
           AND (d.encounter_id IS NULL OR e.branch_id=$2 OR e.status='finalized')
         ORDER BY d.created_at DESC,d.id`, [patient.id, branchId],
      )).rows;
    });
  });
  app.post<{ Params: ClinicalParams; Body: Upload }>("/api/clinical/:branchId/patients/:id/documents",
    { bodyLimit: 2900000, schema: { ...clinicalParams, ...body({
      name: text(180, 1), category: { type: "string", enum: ["Profile photo", "Fundus", "Topography", "Old prescription", "Other document"] },
      encounterId: { anyOf: [uuid, { type: "null" }] }, content: text(2796204, 1),
    }) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      return createOnce(pool, request, actor, async (db) => {
        await branchRole(db, actor, branchId, clinicalRoles, true);
        const { name, category, encounterId, content } = request.body;
        const patient = await patientFor(db, id, branchId, true);
        const { bytes, type } = documentBytes(content);
        if (category === "Profile photo" && (type === "application/pdf" || encounterId)) {
          throw new OperationError(400, "Use an image for the patient profile photo.");
        }
        if (encounterId) {
          const visit = await visitFor(db, encounterId, branchId);
          const visitPatient = await patientFor(db, visit.patientId, branchId);
          if (visit.branchId !== branchId.toLowerCase() || visitPatient.id !== patient.id) {
            throw new OperationError(400, "Attach to an exam for this patient and branch.");
          }
        }
        const documentId = randomUUID();
        const { sealed, version } = seal(bytes, sealPurpose.clinicalFile(documentId));
        const { rows } = await db.query<{ id: string }>(
          `INSERT INTO ops.clinical_documents (id,patient_id,encounter_id,branch_id,actor_id,name,category,media_type,content,key_version)
           VALUES ($9,$1,$2,$3,$4,$5,$6,$7,$8,$10) RETURNING id`, [patient.id, encounterId, branchId, actor.id,
            requiredText(name, "File name"), category, type, sealed, documentId, version],
        );
        await auditPatient(db, patient.id, branchId, actor, "document_added", { documentId: rows[0]!.id, encounterId });
        return rows[0];
      });
    });
  app.post<{ Params: ClinicalParams }>("/api/clinical/:branchId/documents/:id/link", { schema: clinicalParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    await inTransaction(pool, async (db) => {
      const roles = await viewRole(db, actor, branchId, patientRoles);
      const { rows } = await db.query<{ patientId: string; category: string }>(
        `SELECT d.patient_id AS "patientId",d.category FROM ops.clinical_documents d
         LEFT JOIN ops.encounters e ON e.id=d.encounter_id WHERE d.id=$1
           AND (d.encounter_id IS NULL OR e.branch_id=$2 OR e.status='finalized')`, [id, branchId],
      );
      if (!rows[0]) throw new OperationError(404, "Document not found.");
      // Counter staff may see the profile photo to confirm who is in front of them, and nothing else.
      const photo = rows[0].category === "Profile photo";
      if (!photo && !actor.owner && !roles.includes("optometrist")) throw new OperationError(403, "Clinical documents require an optometrist or the owner.");
      const patient = await patientFor(db, rows[0].patientId, branchId, true, "Document not found.");
      await auditPatient(db, patient.id, branchId, actor, photo ? "photo_view" : "document_downloaded", { documentId: id });
    });
    return fileLink({ kind: "clinical", id, actorId: actor.id });
  });
}
