import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction } from "./access.ts";
import { auditPatient, clinicalParams, clinicalRoles, patientFor, viewRole, type ClinicalParams } from "./clinical-access.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { requiredText } from "./procurement.ts";
import { body, object, text, uuid } from "./validation.ts";

type Value = string | number | boolean;
type Card = { id: string; patientNumber: string; firstName: string; lastName: string; middleName: string; birthDate: string;
  mergedInto: string | null; profile: Record<string, Value> };
// "pick" keeps the surviving record's entry unless staff choose the other one, and fills it in when it is blank.
// "either" stays true if one record says so, and "join" keeps both, so a condition or allergy is never dropped.
type Group = { key: string; label: string; fields: string[]; rule?: "either" | "join"; limit?: number };
const groups: Group[] = [
  { key: "name", label: "Name", fields: ["firstName", "middleName", "lastName"] },
  { key: "birthDate", label: "Date of birth", fields: ["birthDate"] },
  { key: "sex", label: "Sex", fields: ["sex"] },
  { key: "civilStatus", label: "Civil status", fields: ["civilStatus"] },
  { key: "mobile", label: "Phone", fields: ["mobile"] },
  { key: "email", label: "Email", fields: ["email"] },
  { key: "address", label: "Address", fields: ["street", "barangay", "city", "province"] },
  { key: "contactMethod", label: "Preferred contact method", fields: ["contactMethod"] },
  { key: "emergency", label: "Guardian or emergency contact", fields: ["emergencyName", "emergencyPhone"] },
  { key: "discount", label: "Senior or PWD ID", fields: ["discountType", "discountId", "discountExpiry"] },
  { key: "referral", label: "Referral source", fields: ["referral"] },
  { key: "occupation", label: "Occupation", fields: ["occupation"] },
  { key: "employer", label: "Employer or school", fields: ["employer"] },
  { key: "screenHours", label: "Daily screen hours", fields: ["screenHours"] },
  { key: "nightDriving", label: "Drives at night", fields: ["nightDriving"], rule: "either" },
  { key: "sports", label: "Sports", fields: ["sports"] },
  { key: "currentCorrection", label: "Current glasses or contacts", fields: ["currentCorrection"] },
  { key: "diabetes", label: "Diabetes", fields: ["diabetes"], rule: "either" },
  { key: "hypertension", label: "Hypertension", fields: ["hypertension"], rule: "either" },
  { key: "allergies", label: "Allergies", fields: ["allergies"], rule: "join", limit: 300 },
  { key: "medicines", label: "Medicines", fields: ["medicines"], rule: "join", limit: 300 },
  { key: "eyeSurgery", label: "Prior eye surgery", fields: ["eyeSurgery"], rule: "join", limit: 500 },
  { key: "familyEyeHistory", label: "Family eye history", fields: ["familyEyeHistory"], rule: "join", limit: 500 },
  { key: "deskNotes", label: "Notes", fields: ["deskNotes"], rule: "join", limit: 1000 },
  { key: "notes", label: "Clinical profile notes", fields: ["notes"], rule: "join", limit: 2000 },
];
const topLevel = new Set(["firstName", "middleName", "lastName", "birthDate"]);
const read = (card: Card, field: string): Value | undefined =>
  topLevel.has(field) ? card[field as "firstName"] : card.profile[field];
const filled = (value: Value | undefined) => value !== undefined && value !== "" && value !== false;

function shown(card: Card, group: Group) {
  return group.fields.map((field) => read(card, field)).map((value, index) => {
    if (!filled(value)) return "";
    if (group.fields[index] === "discountId") return "ending " + String(value).slice(-4);
    return value === true ? "Yes" : String(value).trim();
  }).filter(Boolean).join(group.key === "name" ? " " : ", ");
}

// Works out the surviving record. The preview and the merge both use it, so what staff approve is what is saved.
export function combine(source: Card, target: Card, take: string[]) {
  const values: Record<string, Value> = {};
  const fields = groups.flatMap((group) => {
    const from = shown(source, group), kept = shown(target, group);
    const same = JSON.stringify(group.fields.map((field) => read(source, field) ?? "")) === JSON.stringify(group.fields.map((field) => read(target, field) ?? ""));
    if (!from || same || from.toLowerCase() === kept.toLowerCase() && !group.fields.includes("discountId")) return [];
    const copy = () => { for (const field of group.fields) values[field] = read(source, field) ?? ""; };
    let outcome: "added" | "kept" | "replaced" | "both";
    if (!kept) { copy(); outcome = "added"; }
    else if (group.rule === "join") {
      outcome = "both";
      if (kept.toLowerCase().includes(from.toLowerCase())) return [];
      const joined = kept + "; " + from;
      if (joined.length > group.limit!) throw new OperationError(409, `${group.label} is too long to combine. Shorten it on one record, then merge.`);
      values[group.fields[0]!] = joined;
    } else if (take.includes(group.key)) { copy(); outcome = "replaced"; }
    else outcome = "kept";
    return [{ key: group.key, label: group.label, source: from, target: kept, outcome, choice: outcome === "kept" || outcome === "replaced" }];
  });
  return { fields, values };
}

async function cards(db: PoolClient, branchId: string, sourceId: string, targetId: string, lock: boolean) {
  const { rows } = await db.query<Card>(
    `SELECT id,'P-'||patient_no AS "patientNumber",first_name AS "firstName",last_name AS "lastName",middle_name AS "middleName",
       birth_date::text AS "birthDate",merged_into AS "mergedInto",profile
     FROM ops.patients WHERE id=ANY($1::uuid[]) AND home_branch_id=$2 ORDER BY id${lock ? " FOR UPDATE" : ""}`, [[sourceId, targetId], branchId]);
  const source = rows.find((row) => row.id === sourceId.toLowerCase()), target = rows.find((row) => row.id === targetId.toLowerCase());
  if (!source || !target || source === target || target.mergedInto) {
    throw new OperationError(400, "Choose two active profiles at this home branch.");
  }
  return { source, target };
}

async function belongings(db: PoolClient, id: string) {
  const { rows: [counts] } = await db.query<Record<string, number>>(
    `WITH ids AS (SELECT ops.patient_identity_ids($1) AS id)
     SELECT (SELECT count(*)::int FROM ops.encounters WHERE patient_id IN (SELECT id FROM ids)) AS exams,
       (SELECT count(*)::int FROM ops.prescriptions WHERE patient_id IN (SELECT id FROM ids)) AS prescriptions,
       (SELECT count(*)::int FROM ops.counter_sales WHERE patient_id IN (SELECT id FROM ids)) AS sales,
       (SELECT count(*)::int FROM ops.optical_jobs WHERE patient_id IN (SELECT id FROM ids)) AS orders,
       (SELECT count(*)::int FROM ops.clinical_documents WHERE patient_id IN (SELECT id FROM ids)) AS documents`, [id]);
  return counts!;
}

// Proves the records have not changed since the person read the preview.
const seal = (source: Card, target: Card) => createHash("sha256").update(JSON.stringify([source, target])).digest("hex");

export function registerPatientMerge(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  const path = "/api/clinical/:branchId/patients/:id";
  app.get<{ Params: ClinicalParams & { targetId: string } }>(path + "/merge/:targetId",
    { schema: { params: object({ branchId: uuid, id: uuid, targetId: uuid }) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, id, targetId } = request.params;
      return inTransaction(pool, async (db) => {
        await viewRole(db, actor, branchId, clinicalRoles);
        const { source, target } = await cards(db, branchId, id, targetId, false);
        if (source.mergedInto) throw new OperationError(400, "This record is already merged.");
        // A branch that could open only the duplicate will be able to open the whole combined record.
        const access = (await db.query<{ name: string }>(
          `SELECT b.name FROM ops.patient_grants g JOIN ops.branches b ON b.id=g.branch_id WHERE g.patient_id=$1 AND g.active
           AND NOT EXISTS (SELECT FROM ops.patient_grants t WHERE t.patient_id=$2 AND t.branch_id=g.branch_id) ORDER BY b.name`, [id, targetId])).rows;
        await auditPatient(db, target.id, branchId, actor, "merge_preview", { sourceId: source.id });
        const summary = async (card: Card) => ({ id: card.id, patientNumber: card.patientNumber, firstName: card.firstName, lastName: card.lastName,
          middleName: card.middleName, birthDate: card.birthDate, counts: await belongings(db, card.id) });
        const sourceSummary = await summary(source);
        return { source: sourceSummary, target: await summary(target), fields: combine(source, target, []).fields,
          newAccess: access.map((row) => row.name), seen: seal(source, target) };
      });
    });

  app.post<{ Params: ClinicalParams; Body: { targetId: string; reason: string; seen: string; take?: string[] } }>(path + "/merge",
    { schema: { ...clinicalParams, ...body({ targetId: uuid, reason: text(240, 1), seen: text(64, 64),
      take: { type: "array", maxItems: groups.length, items: { type: "string", enum: groups.map((group) => group.key) } } }, ["targetId", "reason", "seen"]) } },
    async (request) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      const { targetId, reason, seen, take = [] } = request.body;
      return inTransaction(pool, async (db) => {
        await viewRole(db, actor, branchId, clinicalRoles, true);
        const { source, target } = await cards(db, branchId, id, targetId, true);
        // The first try went through and only its reply was lost.
        if (source.mergedInto === target.id) return { id: target.id };
        if (source.mergedInto) throw new OperationError(400, "Choose two active profiles at this home branch.");
        if (seal(source, target) !== seen) throw new OperationError(409, "One of these records changed. Review the merge again.");
        const why = requiredText(reason, "Merge reason");
        const moved = await belongings(db, source.id);
        const { fields, values } = combine(source, target, take);
        const pick = (field: string) => values[field] ?? read(target, field);
        const profile = Object.fromEntries(Object.entries(values).filter(([field]) => !topLevel.has(field)));
        await db.query(`UPDATE ops.patients SET first_name=$2,middle_name=$3,last_name=$4,birth_date=$5,profile=profile||$6::jsonb WHERE id=$1`,
          [target.id, pick("firstName"), pick("middleName"), pick("lastName"), pick("birthDate"), JSON.stringify(profile)]);
        await db.query("UPDATE ops.patients SET merged_into=$2 WHERE id=$1", [source.id, target.id]);
        // An access choice already made on the surviving record wins, including one that was withdrawn.
        await db.query(`INSERT INTO ops.patient_grants (patient_id,branch_id,active)
          SELECT $2,branch_id,true FROM ops.patient_grants WHERE patient_id=$1 AND active ON CONFLICT (patient_id,branch_id) DO NOTHING`, [source.id, target.id]);
        await db.query(`UPDATE ops.patient_relationships SET active=false WHERE active
          AND patient_id IN (SELECT ops.patient_identity_ids($1)) AND related_id IN (SELECT ops.patient_identity_ids($1))`, [target.id]);
        await auditPatient(db, target.id, branchId, actor, "merged", { sourceId: source.id, reason: why, moved,
          changed: fields.filter((field) => field.outcome !== "kept").map((field) => field.label) });
        return { id: target.id };
      });
    });

  app.get<{ Params: ClinicalParams }>(path + "/merges", { schema: clinicalParams }, async (request) => {
    const { branchId, id } = request.params;
    await viewRole(pool, await currentActor(request), branchId, clinicalRoles);
    const patient = await patientFor(pool, id, branchId);
    return (await pool.query(
      `SELECT 'P-'||p.patient_no AS "patientNumber",concat_ws(' ',p.first_name,p.last_name) AS name,a.created_at AS "createdAt",s.name AS actor,
         a.detail->>'reason' AS reason,a.detail->'moved' AS moved,a.detail->'changed' AS changed
       FROM ops.patient_audit a JOIN ops.staff s ON s.id=a.actor_id JOIN ops.patients p ON p.id=(a.detail->>'sourceId')::uuid
       WHERE a.action='merged' AND a.patient_id IN (SELECT ops.patient_identity_ids($1)) ORDER BY a.created_at DESC,a.id`, [patient.id])).rows;
  });
}
