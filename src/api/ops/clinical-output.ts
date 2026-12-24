import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { inTransaction } from "./access.ts";
import { auditPatient, branchParams, branchRole, clinicalParams, clinicalRoles, patientFor, viewRole, type ClinicalParams, type Db } from "./clinical-access.ts";
import { visitFor } from "./encounters.ts";
import { createOnce } from "./create-once.ts";
import { fileLink } from "./file-links.ts";
import { seal, sealPurpose } from "./sealing.ts";
import { OperationError, type CurrentActor, type Identity } from "./identity.ts";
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

export function registerClinicalOutput(app: FastifyInstance, pool: Pool, currentActor: CurrentActor, identity: Identity) {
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
  app.get<{ Params: { branchId: string }; Querystring: { page?: number } }>("/api/clinical/:branchId/handoffs", {
    schema: { ...branchParams, querystring: object({ page: { type: "integer", minimum: 1, maximum: 100000 } }, []) },
  }, async (request) => {
    const { branchId } = request.params;
    const actor = await currentActor(request);
    await branchRole(pool, actor, branchId, ["counter", "optometrist"]);
    const { rows } = await pool.query(
      `SELECT count(*) OVER ()::int AS total,h.id,h.created_at AS "createdAt",r.version,h.prescription_id AS "prescriptionId",
         patient."patientName",patient."patientNumber"
       FROM ops.dispensing_handoffs h JOIN ops.prescriptions r ON r.id=h.prescription_id
       JOIN LATERAL (
         SELECT concat_ws(' ',p.first_name,p.last_name) AS "patientName",'P-'||p.patient_no AS "patientNumber"
         FROM ops.patients p WHERE p.merged_into IS NULL
           AND h.patient_id IN (SELECT ops.patient_identity_ids(p.id)) AND (
             p.home_branch_id=$1 OR EXISTS (SELECT 1 FROM ops.patient_grants g WHERE g.patient_id=p.id AND g.branch_id=$1 AND g.active)
           )
       ) patient ON true WHERE h.branch_id=$1
       ORDER BY h.created_at DESC,h.id LIMIT 24 OFFSET $2`, [branchId, ((request.query.page ?? 1) - 1) * 24],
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
      await branchRole(db, actor, branchId, clinicalRoles);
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
            throw new OperationError(400, "Attach to a checkup for this patient and branch.");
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
      await branchRole(db, actor, branchId, clinicalRoles);
      const { rows } = await db.query<{ patientId: string; encounterId: string | null }>(
        `SELECT d.patient_id AS "patientId",d.encounter_id AS "encounterId" FROM ops.clinical_documents d
         LEFT JOIN ops.encounters e ON e.id=d.encounter_id WHERE d.id=$1
           AND (d.encounter_id IS NULL OR e.branch_id=$2 OR e.status='finalized')`, [id, branchId],
      );
      if (!rows[0]) throw new OperationError(404, "Document not found.");
      const patient = await patientFor(db, rows[0].patientId, branchId, true, "Document not found.");
      await auditPatient(db, patient.id, branchId, actor, "document_downloaded", { documentId: id });
    });
    return fileLink({ kind: "clinical", id, actorId: actor.id });
  });
  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id/export", { schema: clinicalParams }, async (request, reply) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    const data = await inTransaction(pool, async (db) => {
      await branchRole(db, actor, branchId, clinicalRoles);
      const patient = await patientFor(db, id, branchId, true);
      const profile = (await db.query(
        `SELECT id,first_name AS "firstName",last_name AS "lastName",middle_name AS "middleName",birth_date::text AS "birthDate",profile
         FROM ops.patients WHERE id=$1`, [patient.id],
      )).rows[0];
      const visits = (await db.query(
        `SELECT e.id,e.visit_date::text AS "visitDate",e.branch_id AS "branchId",v.version,v.data,v.reason
         FROM ops.encounters e JOIN ops.encounter_versions v ON v.encounter_id=e.id
         WHERE e.patient_id IN (SELECT ops.patient_identity_ids($1)) AND e.status='finalized' ORDER BY e.visit_date,v.version`, [patient.id],
      )).rows;
      const prescriptions = (await db.query(
        `SELECT ${rxColumns} FROM ops.prescriptions r WHERE patient_id IN (SELECT ops.patient_identity_ids($1)) ORDER BY created_at,version`, [patient.id],
      )).rows;
      await auditPatient(db, patient.id, branchId, actor, "chart_export");
      return { profile, visits, prescriptions };
    });
    return reply.header("Content-Disposition", 'attachment; filename="patient-record.json"').send(data);
  });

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
      const patient = await patientFor(db, id, branchId, true);
      const channel = await recallChannel(db, patient.id);
      if (!channel) throw new OperationError(409, "A permitted contact preference is required for a recall.");
      const rx = await db.query<{ id: string; cycle: string; due: boolean }>(
        `SELECT id,least(follow_up_due,valid_until)::text AS cycle,
           least(follow_up_due,valid_until)<=(now() AT TIME ZONE 'Asia/Manila')::date AS due
         FROM ops.prescriptions WHERE patient_id IN (SELECT ops.patient_identity_ids($1)) ORDER BY created_at DESC,id LIMIT 1`,
        [patient.id],
      );
      if (!rx.rows[0]?.due) throw new OperationError(409, "There is no recall due for the current prescription.");
      const due = rx.rows[0];
      const existing = await db.query<{ id: string; branchId: string; status: string }>(
        `SELECT id,status,branch_id AS "branchId" FROM ops.recalls
         WHERE patient_id IN (SELECT ops.patient_identity_ids($1)) AND cycle_date=$2 ORDER BY created_at LIMIT 1`, [patient.id, due.cycle],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].branchId !== branchId.toLowerCase()) throw new OperationError(409, "A recall already exists for this cycle.");
        return { id: existing.rows[0].id, status: existing.rows[0].status };
      }
      const saved = await db.query<{ id: string; status: string }>(
        `INSERT INTO ops.recalls (patient_id,branch_id,prescription_id,cycle_date,channel,status,actor_id)
         VALUES ($1,$2,$3,$4,$5,'queued',$6) RETURNING id,status`, [patient.id, branchId, due.id, due.cycle, channel, actor.id],
      );
      await db.query("INSERT INTO ops.recall_events (recall_id,actor_id,status) VALUES ($1,$2,'queued')", [saved.rows[0]!.id, actor.id]);
      return saved.rows[0];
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

async function recallChannel(db: Db, id: string) {
  const { rows } = await db.query<{ channel: string }>(
    `SELECT CASE WHEN c.storage_allowed AND c.recall_allowed THEN
        CASE WHEN p.profile->>'contactMethod'='email' AND nullif(btrim(p.profile->>'email'),'') IS NOT NULL THEN 'email'
             WHEN p.profile->>'contactMethod'='sms' AND nullif(btrim(p.profile->>'mobile'),'') IS NOT NULL THEN 'sms' END
      END AS channel FROM ops.patients p LEFT JOIN LATERAL (
        SELECT storage_allowed,recall_allowed FROM ops.patient_consents WHERE patient_id=p.id ORDER BY created_at DESC,id DESC LIMIT 1
      ) c ON true WHERE p.id=$1`, [id],
  );
  return rows[0]?.channel ?? null;
}
