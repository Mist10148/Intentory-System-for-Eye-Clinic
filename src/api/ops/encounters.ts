import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { inTransaction, requireOwner, writeQuery } from "./access.ts";
import { auditPatient, branchParams, branchRole, clinicalParams, clinicalRoles, dateField, patientFor, validDate, viewRole,
  type ClinicalParams, type Db } from "./clinical-access.ts";
import { examSections, newCorrection, type ExamData } from "./exam-fields.ts";
import { createOnce } from "./create-once.ts";
import { OperationError, type Actor, type CurrentActor } from "./identity.ts";
import { compareRefraction, parseDiopter } from "./prescription-values.ts";
import { requiredText } from "./procurement.ts";
import { body, idParams, object, text, uuid } from "./validation.ts";

type Branch = { branchId: string };
type Version = { version: number };
type VisitInput = { visitDate: string; data: ExamData };
type EditVisit = VisitInput & Version & { reason: string };
type Visit = { id: string; patientId: string; branchId: string; clinicianId: string; visitDate: string; status: string; version: number };
const version = { type: "integer", minimum: 1, maximum: 2147483646 };
const fields = examSections.flatMap((section) => section.fields);
const visitFields = { visitDate: dateField, data: object({
  values: object(Object.fromEntries(fields.map((field) => [
    field.key, field.kind === "check" ? { type: "boolean" } : text(3000),
  ])), []),
  diagnoses: { type: "array", maxItems: 30, items: object({
    diagnosisId: { anyOf: [uuid, { type: "null" }] }, eye: { type: "string", enum: ["OD", "OS", "OU"] }, notes: text(600),
  }) },
}) };

const cylinder = /Cylinder$/;
const byKey = new Map(fields.map((field) => [field.key, field]));
export const latestVisit = `e.id,e.patient_id AS "patientId",e.branch_id AS "branchId",
  e.clinician_id AS "clinicianId",e.visit_date::text AS "visitDate",e.status,e.version`;

export async function visitFor(db: Db, id: string, branchId: string) {
  const { rows } = await db.query<Visit>(`SELECT ${latestVisit} FROM ops.encounters e WHERE e.id=$1`, [id]);
  const visit = rows[0];
  if (!visit) throw new OperationError(404, "Checkup not found.");
  await patientFor(db, visit.patientId, branchId, false, "Checkup not found.");
  return visit;
}

async function prepareData(db: Db, data: ExamData, previous?: ExamData) {
  for (const [key, input] of Object.entries(data.values)) {
    const field = byKey.get(key);
    if (!field || (field.kind === "check" ? typeof input !== "boolean" : typeof input !== "string")) {
      throw new OperationError(400, "Review the exam fields.");
    }
    if (typeof input !== "string") continue;
    const value = field.kind === "diopter" ? input.trim().replace("\u2212", "-") : input.trim();
    data.values[key] = value;
    if (!value) continue;
    const valid = field.kind === "diopter" ? parseDiopter(value, cylinder.test(key) ? "cylinder" : "sphere") !== null
      : field.kind === "axis" ? /^\d{1,3}$/.test(value) && Number(value) >= 1 && Number(value) <= 180
      : field.kind === "number" ? /^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) > 0
      : field.kind === "select" ? field.choices?.includes(value) : true;
    if (!valid) throw new OperationError(400, `Review ${field.label}.`);
  }
  for (const prefix of ["old", "objective", "subjective", "new"]) {
    for (const eye of ["OD", "OS"]) {
      const cyl = data.values[prefix + eye + "Cylinder"];
      if (typeof cyl === "string" && parseDiopter(cyl, "cylinder") && !data.values[prefix + eye + "Axis"]) {
        throw new OperationError(400, `Enter the ${eye} axis for the ${prefix} correction.`);
      }
    }
  }
  const { newTotalPd, newODPd, newOSPd } = data.values;
  if ((newTotalPd && (newODPd || newOSPd)) || Boolean(newODPd) !== Boolean(newOSPd)) {
    throw new OperationError(400, "Enter either total PD or both per-eye values.");
  }
  for (const diagnosis of data.diagnoses) {
    diagnosis.notes = diagnosis.notes.trim();
    if (!diagnosis.diagnosisId) {
      if (!diagnosis.notes) throw new OperationError(400, "Choose a diagnosis or enter free text.");
      continue;
    }
    const historical = previous?.diagnoses.find((entry) => entry.diagnosisId === diagnosis.diagnosisId && entry.eye === diagnosis.eye);
    if (historical?.name) {
      diagnosis.name = historical.name;
      continue;
    }
    const { rows } = await db.query<{ name: string }>("SELECT name FROM ops.diagnoses WHERE id=$1 AND active", [diagnosis.diagnosisId]);
    if (!rows[0]) throw new OperationError(400, "Choose an active diagnosis.");
    diagnosis.name = rows[0].name;
  }
  return data;
}

function compare(data: { data: ExamData }[], threshold: number) {
  return data.slice(0, 3).map((row, index) => {
    const previous = data[index + 1];
    const entry = (visit: { data: ExamData }, eye: string) => ["Sphere", "Cylinder", "Axis"].map((part) =>
      String(visit.data.values[eye + part] ?? "")) as [string, string, string];
    const refractions = new Map(["old", "objective", "subjective", "new"].flatMap((prefix) => ["OD", "OS"].map((eye) =>
      [prefix + eye, previous && compareRefraction(entry(row, prefix + eye), entry(previous, prefix + eye))] as const)));
    return fields.flatMap((field) => {
      const current = row.data.values[field.key];
      const before = previous?.data.values[field.key];
      if (current === undefined && before === undefined) return [];
      const [, eye, part] = /^(.*(?:OD|OS))(Sphere|Cylinder|Axis)$/.exec(field.key) ?? [];
      const refraction = eye ? refractions.get(eye) : undefined;
      const value = (input?: string | boolean) => typeof input !== "string" || !input ? null
        : field.kind === "diopter" ? parseDiopter(input) : field.kind === "number" ? Number(input) : null;
      const [now, then] = [value(current), value(before)];
      const delta = part ? refraction?.[part.toLowerCase() as "sphere" | "cylinder" | "axis"] ?? null
        : now === null || then === null ? null : Math.round((now - then) * 100) / 100;
      return [{ key: field.key, label: field.label, current: current ?? null, before: before ?? null, delta,
        converted: refraction?.converted ?? false,
        highlight: field.kind === "diopter" && delta !== null && Math.abs(delta) >= threshold }];
    });
  });
}

async function issuePrescription(db: Db, actor: Actor, branchId: string, patientId: string,
  current: Pick<Visit, "id" | "version" | "visitDate"> & { data: ExamData }, until: string) {
  const validUntil = validDate(until);
  if (validUntil < current.visitDate) throw new OperationError(400, "Validity cannot end before the visit date.");
  const previous = await db.query<{ id: string; validUntil: string }>(
    `SELECT id,valid_until::text AS "validUntil" FROM ops.prescriptions WHERE encounter_id=$1 AND encounter_version=$2`, [current.id, current.version],
  );
  if (previous.rows[0]) {
    if (previous.rows[0].validUntil !== validUntil) throw new OperationError(409, "Amend the visit before superseding its prescription.");
    return { id: previous.rows[0].id };
  }
  const values = current.data.values;
  if (!["newODSphere", "newOSSphere", "followUp"].every((key) => Boolean(values[key]))) {
    throw new OperationError(400, "Enter both eyes' sphere and select a follow-up interval. Use PL for plano.");
  }
  for (const eye of ["OD", "OS"]) {
    // An axis on its own usually means the cylinder was missed.
    if (values["new" + eye + "Axis"] && !parseDiopter(String(values["new" + eye + "Cylinder"] ?? ""), "cylinder")) {
      throw new OperationError(400, `Enter the ${eye} cylinder or clear its axis.`);
    }
  }
  const issuer = await db.query<{ name: string; license: string }>(
    "SELECT s.name,i.license FROM ops.staff s JOIN ops.clinical_issuers i ON i.staff_id=s.id WHERE s.id=$1", [actor.id],
  );
  if (!issuer.rows[0]) throw new OperationError(409, "An issuer license must be configured before issuing.");
  const snapshot = Object.fromEntries(newCorrection.map(({ key }) => [key, values[key]]).filter(([, value]) => value !== undefined));
  const result = await db.query<{ id: string }>(
    `INSERT INTO ops.prescriptions (encounter_id,encounter_version,patient_id,branch_id,clinician_id,version,
       issuer_name,issuer_license,valid_until,follow_up_due,snapshot)
     SELECT $1,$2,$3,$4,$5,COALESCE(max(version),0)+1,$6,$7,$8,($9::date+make_interval(months=>$10))::date,$11
     FROM ops.prescriptions WHERE encounter_id=$1 RETURNING id`, [current.id, current.version, patientId, branchId, actor.id,
      issuer.rows[0].name, issuer.rows[0].license, validUntil, current.visitDate, Number(values.followUp), JSON.stringify(snapshot)],
  );
  await auditPatient(db, patientId, branchId, actor, "prescription_issued", { encounterId: current.id, prescriptionId: result.rows[0]!.id });
  return result.rows[0];
}

export function registerEncounters(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Params: Branch }>("/api/clinical/:branchId/diagnoses", { schema: branchParams }, async (request) => {
    await branchRole(pool, await currentActor(request), request.params.branchId, clinicalRoles);
    return (await pool.query("SELECT id,name FROM ops.diagnoses WHERE active ORDER BY name")).rows;
  });
  app.get("/api/clinical-admin/diagnoses", async (request) => {
    requireOwner(await currentActor(request));
    return (await pool.query("SELECT id,name,active FROM ops.diagnoses ORDER BY name")).rows;
  });
  const diagnosisFields = { name: text(120, 1), active: { type: "boolean" } };
  app.post<{ Body: { name: string; active: boolean } }>("/api/clinical-admin/diagnoses", { schema: body(diagnosisFields) }, async (request) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const created = await createOnce(pool, request, actor, async (db) => {
      const { rows } = await db.query("INSERT INTO ops.diagnoses (name,active) VALUES ($1,$2) ON CONFLICT (lower(name)) DO NOTHING RETURNING id",
      [requiredText(request.body.name, "Diagnosis"), request.body.active],);
      if (!rows[0]) throw new OperationError(409, "This diagnosis name is already in use.");
      return rows[0];
    });
    return created;
  });
  app.put<{ Params: { id: string }; Body: { name: string; active: boolean } }>("/api/clinical-admin/diagnoses/:id",
    { schema: { ...idParams, ...body(diagnosisFields) } }, async (request) => {
      requireOwner(await currentActor(request));
      const result = await writeQuery(pool,
        `UPDATE ops.diagnoses SET name=$2,active=$3 WHERE id=$1 AND NOT EXISTS (
           SELECT 1 FROM ops.diagnoses WHERE id<>$1 AND lower(name)=lower($2)
         ) RETURNING id`, [request.params.id, requiredText(request.body.name, "Diagnosis"), request.body.active],
      );
      if (!result.rows[0]) throw new OperationError(409, "Choose a diagnosis and a unique name.");
      return result.rows[0];
    });
  app.put<{ Params: { id: string }; Body: { license: string } }>("/api/clinical-admin/issuers/:id",
    { schema: { ...idParams, ...body({ license: text(80, 1) }) } }, async (request) => {
      requireOwner(await currentActor(request));
      const { rowCount } = await writeQuery(pool,
        `INSERT INTO ops.clinical_issuers (staff_id,license)
         SELECT s.id,$2 FROM ops.staff s WHERE s.id=$1 AND s.active AND EXISTS (
           SELECT 1 FROM ops.memberships m WHERE m.staff_id=s.id AND m.role='optometrist'
         ) ON CONFLICT (staff_id) DO UPDATE SET license=excluded.license`,
        [request.params.id, requiredText(request.body.license, "License number")],
      );
      if (!rowCount) throw new OperationError(400, "Choose an active staff member with an optometrist assignment.");
      return { saved: true };
    });
  app.get("/api/clinical-admin/issuers", async (request) => {
    requireOwner(await currentActor(request));
    return (await pool.query(
      `SELECT s.id,s.name,i.license FROM ops.staff s LEFT JOIN ops.clinical_issuers i ON i.staff_id=s.id
       WHERE s.active AND EXISTS (SELECT 1 FROM ops.memberships m WHERE m.staff_id=s.id AND m.role='optometrist') ORDER BY s.name`,
    )).rows;
  });

  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id/encounters", { schema: clinicalParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    return inTransaction(pool, async (db) => {
      await viewRole(db, actor, branchId, clinicalRoles);
      const patient = await patientFor(db, id, branchId, true);
      const { rows } = await db.query<Visit & { data: ExamData }>(
        `SELECT ${latestVisit},v.data,s.name AS clinician FROM ops.encounters e
         JOIN ops.encounter_versions v ON v.encounter_id=e.id AND v.version=e.version
         JOIN ops.staff s ON s.id=e.clinician_id WHERE e.patient_id IN (SELECT ops.patient_identity_ids($1))
           AND (e.status='finalized' OR e.branch_id=$2) ORDER BY e.visit_date DESC,e.id`, [patient.id, branchId],
      );
      const settings = await db.query<{ threshold: number }>(
        "SELECT comparison_threshold::float8 AS threshold FROM ops.clinical_settings WHERE branch_id=$1", [branchId],
      );
      const threshold = settings.rows[0]?.threshold ?? 0.5;
      const completed = rows.filter((row) => row.status === "finalized");
      await auditPatient(db, patient.id, branchId, actor, "visits_view");
      return { visits: rows, threshold, comparisons: compare(completed, threshold) };
    });
  });
  app.put<{ Params: Branch; Body: { threshold: number } }>("/api/clinical/:branchId/comparison-threshold",
    { schema: { ...branchParams, ...body({ threshold: { type: "number", minimum: 0.01, maximum: 99.99 } }) } }, async (request) => {
      const { branchId } = request.params;
      await branchRole(pool, await currentActor(request), branchId, clinicalRoles, true);
      await writeQuery(pool,
        `INSERT INTO ops.clinical_settings (branch_id,comparison_threshold) VALUES ($1,$2)
         ON CONFLICT (branch_id) DO UPDATE SET comparison_threshold=excluded.comparison_threshold`, [branchId, request.body.threshold],
      );
      return { saved: true };
    });
  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/encounters/:id", { schema: clinicalParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    return inTransaction(pool, async (db) => {
      await viewRole(db, actor, branchId, clinicalRoles);
      const visit = await visitFor(db, id, branchId);
      if (visit.status === "draft" && visit.branchId !== branchId.toLowerCase()) throw new OperationError(404, "Checkup not found.");
      const patient = await patientFor(db, visit.patientId, branchId, true);
      const history = (await db.query(
        `SELECT v.version,v.data,v.reason,v.created_at AS "createdAt",s.name AS actor FROM ops.encounter_versions v
         JOIN ops.staff s ON s.id=v.actor_id WHERE v.encounter_id=$1 ORDER BY v.version DESC`, [id],
      )).rows;
      await auditPatient(db, patient.id, branchId, actor, "visit_view", { encounterId: id });
      return { ...visit, patientId: patient.id, history };
    });
  });
  app.post<{ Params: ClinicalParams; Body: VisitInput }>("/api/clinical/:branchId/patients/:id/encounters",
    { schema: { ...clinicalParams, ...body(visitFields) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      return createOnce(pool, request, actor, async (db) => {
        await branchRole(db, actor, branchId, clinicalRoles, true);
        const patient = await patientFor(db, id, branchId, true);
        const data = await prepareData(db, request.body.data);
        const { rows } = await db.query<{ id: string }>(
          "INSERT INTO ops.encounters (patient_id,branch_id,clinician_id,visit_date) VALUES ($1,$2,$3,$4) RETURNING id",
          [patient.id, branchId, actor.id, validDate(request.body.visitDate)],
        );
        const visitId = rows[0]!.id;
        await db.query("INSERT INTO ops.encounter_versions (encounter_id,version,actor_id,data,reason) VALUES ($1,1,$2,$3,'Draft created')",
          [visitId, actor.id, JSON.stringify(data)]);
        return { id: visitId, version: 1 };
      });
    });
  app.put<{ Params: ClinicalParams; Body: EditVisit }>("/api/clinical/:branchId/encounters/:id",
    { schema: { ...clinicalParams, ...body({ ...visitFields, version, reason: text(400) }) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      const input = request.body;
      return inTransaction(pool, async (db) => {
        await branchRole(db, actor, branchId, clinicalRoles, true);
        const visit = await visitFor(db, id, branchId);
        if (visit.branchId !== branchId.toLowerCase()) throw new OperationError(403, "Amend the exam in its visit branch.");
        await patientFor(db, visit.patientId, branchId, true);
        const locked = (await db.query<Visit>(`SELECT ${latestVisit} FROM ops.encounters e WHERE e.id=$1 FOR UPDATE`, [id])).rows[0]!;
        if (locked.version !== input.version) throw new OperationError(409, "The exam changed. Review its latest version.");
        const previous = (await db.query<{ data: ExamData }>("SELECT data FROM ops.encounter_versions WHERE encounter_id=$1 AND version=$2",
          [id, input.version])).rows[0]!.data;
        const reason = locked.status === "finalized" ? requiredText(input.reason, "Amendment reason") : "Draft saved";
        const day = validDate(input.visitDate);
        if (locked.status === "finalized" && day !== locked.visitDate) throw new OperationError(400, "A finalized visit keeps its original date.");
        const data = await prepareData(db, input.data, previous);
        await db.query("UPDATE ops.encounters SET visit_date=$2,version=version+1 WHERE id=$1", [id, day]);
        await db.query("INSERT INTO ops.encounter_versions (encounter_id,version,actor_id,data,reason) VALUES ($1,$2,$3,$4,$5)",
          [id, input.version + 1, actor.id, JSON.stringify(data), reason]);
        return { id, version: input.version + 1 };
      });
    });
  app.post<{ Params: ClinicalParams; Body: Version & { validUntil?: string } }>("/api/clinical/:branchId/encounters/:id/finalize",
    { schema: { ...clinicalParams, ...body({ version, validUntil: dateField }, ["version"]) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      return inTransaction(pool, async (db) => {
        await branchRole(db, actor, branchId, clinicalRoles, true);
        const visit = await visitFor(db, id, branchId);
        if (visit.branchId !== branchId.toLowerCase()) throw new OperationError(403, "Finalize at the visit branch.");
        const patient = await patientFor(db, visit.patientId, branchId, true);
        const { rows } = await db.query<Visit & { data: ExamData }>(
          `SELECT ${latestVisit},v.data FROM ops.encounters e JOIN ops.encounter_versions v ON v.encounter_id=e.id AND v.version=e.version
           WHERE e.id=$1 FOR UPDATE OF e`, [id],
        );
        const current = rows[0]!;
        if (current.version !== request.body.version) throw new OperationError(409, "The exam changed. Review its latest version.");
        if (!current.data.values.visitType) throw new OperationError(400, "Choose the visit type before finalizing.");
        if (current.status !== "finalized") {
          await db.query("UPDATE ops.encounters SET status='finalized' WHERE id=$1", [id]);
          await auditPatient(db, patient.id, branchId, actor, "visit_finalized", { encounterId: id, version: current.version });
        }
        // Signing and issuing together either both happen or neither does.
        const prescription = request.body.validUntil
          ? await issuePrescription(db, actor, branchId, patient.id, current, request.body.validUntil) : null;
        return { id, version: current.version, prescriptionId: prescription?.id ?? null };
      });
    });

  app.post<{ Params: ClinicalParams; Body: Version & { validUntil: string } }>("/api/clinical/:branchId/encounters/:id/prescriptions",
    { schema: { ...clinicalParams, ...body({ version, validUntil: dateField }) } }, async (request) => {
      const { branchId, id } = request.params;
      const actor = await currentActor(request);
      return inTransaction(pool, async (db) => {
        await branchRole(db, actor, branchId, clinicalRoles, true);
        const visit = await visitFor(db, id, branchId);
        if (visit.branchId !== branchId.toLowerCase()) throw new OperationError(403, "Issue the prescription at the visit branch.");
        const patient = await patientFor(db, visit.patientId, branchId, true);
        const { rows } = await db.query<Visit & { data: ExamData }>(
          `SELECT ${latestVisit},v.data FROM ops.encounters e JOIN ops.encounter_versions v ON v.encounter_id=e.id AND v.version=e.version
           WHERE e.id=$1 FOR UPDATE OF e`, [id],
        );
        const current = rows[0]!;
        if (current.status !== "finalized" || current.version !== request.body.version) {
          throw new OperationError(409, "Issue from the current finalized version.");
        }
        return issuePrescription(db, actor, branchId, patient.id, current, request.body.validUntil);
      });
    });
}
