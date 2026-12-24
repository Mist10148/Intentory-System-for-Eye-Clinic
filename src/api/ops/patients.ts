import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction } from "./access.ts";
import { auditPatient, branchParams, branchRole, clinicalParams, clinicalRoles, dateField, patientFor, patientRoles,
  patientScope, validDate, type ClinicalParams } from "./clinical-access.ts";
import { createOnce } from "./create-once.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { requiredText } from "./procurement.ts";
import { body, object, text, uuid } from "./validation.ts";

type Branch = { branchId: string };
type Profile = { firstName: string; lastName: string; middleName: string; birthDate: string; profile: Record<string, unknown>;
  acknowledgeDuplicate?: boolean };
type Consent = { date: string; storageAllowed: boolean; recallAllowed: boolean };
const basic = {
  sex: text(40), civilStatus: text(40), mobile: text(40), email: text(160), street: text(200),
  barangay: text(80), city: text(80), province: text(80),
  contactMethod: { type: "string", enum: ["", "sms", "email", "call"] },
  referral: text(120), emergencyName: text(120), emergencyPhone: text(40),
  discountType: { type: "string", enum: ["", "senior", "pwd"] }, discountId: text(80),
  discountExpiry: { anyOf: [dateField, { const: "" }] },
};
const profileFields = {
  ...basic, occupation: text(120), employer: text(160), screenHours: { type: "number", minimum: 0, maximum: 24 },
  nightDriving: { type: "boolean" }, sports: text(200), currentCorrection: text(200),
  diabetes: { type: "boolean" }, hypertension: { type: "boolean" }, allergies: text(300), medicines: text(300),
  eyeSurgery: text(500), familyEyeHistory: text(500), notes: text(2000),
};
const writeProfile = body({
  firstName: text(100, 1), lastName: text(100, 1), middleName: text(100), birthDate: dateField,
  profile: object(profileFields, []), acknowledgeDuplicate: { type: "boolean" },
}, ["firstName", "lastName", "middleName", "birthDate", "profile"]);
const basePatient = `p.id,'P-'||p.patient_no AS "patientNumber",p.home_branch_id AS "homeBranchId",
  p.first_name AS "firstName",p.last_name AS "lastName",p.middle_name AS "middleName",p.birth_date::text AS "birthDate",
  extract(year FROM age((now() AT TIME ZONE 'Asia/Manila')::date,p.birth_date))::int AS age`;
const eligibility = `CASE WHEN p.profile->>'discountType' IN ('senior','pwd')
  AND nullif(p.profile->>'discountId','') IS NOT NULL
  AND (nullif(p.profile->>'discountExpiry','') IS NULL OR (p.profile->>'discountExpiry')::date >= (now() AT TIME ZONE 'Asia/Manila')::date)
  THEN p.profile->>'discountType' END AS "discountEligibility"`;

export function registerPatients(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.post<{ Params: Branch; Body: { search: string } }>("/api/clinical/:branchId/patients/search",
    { schema: { ...branchParams, ...body({ search: text(120) }) } }, async (request) => {
      const { branchId } = request.params;
      await branchRole(pool, await currentActor(request), branchId, patientRoles);
      const search = request.body.search.trim().toLowerCase();
      return (await pool.query(
        `SELECT ${basePatient},${eligibility} FROM ops.patients p
         WHERE p.merged_into IS NULL AND ${patientScope} AND ($1='' OR lower('P-'||p.patient_no)=$1
           OR lower(p.id::text)=$1 OR p.birth_date::text=$1
           OR strpos(lower(concat_ws(' ',p.first_name,p.middle_name,p.last_name)), $1)>0
           OR strpos(lower(concat_ws(' ',p.first_name,p.last_name)), $1)>0
           OR strpos(lower(concat_ws(' ',p.last_name,p.first_name)), $1)>0)
         ORDER BY p.last_name,p.first_name,p.id LIMIT 50`, [search, branchId],
      )).rows;
    });

  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id",
    { schema: clinicalParams }, async (request) => {
      const { branchId, id } = request.params;
      const actor = await currentActor(request);
      const roles = await branchRole(pool, actor, branchId, patientRoles);
      const clinical = roles.includes("optometrist");
      return inTransaction(pool, async (db) => {
        const patient = await patientFor(db, id, branchId, true);
        const { rows } = await db.query(
          `SELECT ${basePatient},${eligibility},
             CASE WHEN $2 THEN p.profile WHEN $3 THEN p.profile - $4::text[] ELSE '{}'::jsonb END AS profile
           FROM ops.patients p WHERE p.id=$1`, [patient.id, clinical, roles.includes("counter"),
            Object.keys(profileFields).filter((key) => !Object.hasOwn(basic, key) || key === "discountId")],
        );
        const rx = (await db.query(
          `SELECT CASE WHEN r.valid_until < (now() AT TIME ZONE 'Asia/Manila')::date THEN 'expired'
             WHEN r.follow_up_due <= (now() AT TIME ZONE 'Asia/Manila')::date OR r.encounter_version<>e.version
               THEN 'recheck' ELSE 'valid' END AS status
           FROM ops.prescriptions r JOIN ops.encounters e ON e.id=r.encounter_id
           WHERE r.patient_id IN (SELECT ops.patient_identity_ids($1))
           ORDER BY r.created_at DESC,r.version DESC,r.id LIMIT 1`, [patient.id],
        )).rows[0];
        await auditPatient(db, patient.id, branchId, actor, clinical ? "chart_view" : "identity_view");
        return { ...rows[0], clinical, prescriptionStatus: rx?.status ?? "none" };
      });
    });

  function profileRoute(created: boolean) {
    return async (request: { params: ClinicalParams; body: Profile } & FastifyRequest) => {
      const { branchId, id } = request.params;
      const actor = await currentActor(request);
      const names = [requiredText(request.body.firstName, "First name"), requiredText(request.body.lastName, "Last name"), request.body.middleName.trim()];
      const birthday = validDate(request.body.birthDate);
      const profile = request.body.profile;
      if (typeof profile.discountExpiry === "string" && profile.discountExpiry) validDate(profile.discountExpiry);
      const save = async (db: PoolClient) => {
        const roles = await branchRole(db, actor, branchId, ["optometrist", "counter"], true);
        if (!roles.includes("optometrist") && Object.keys(profile).some((key) => !Object.hasOwn(basic, key))) {
          throw new OperationError(403, "Clinical profile fields require an optometrist.");
        }
        if (!(await db.query("SELECT 1 WHERE $1::date <= (now() AT TIME ZONE 'Asia/Manila')::date", [birthday])).rowCount) {
          throw new OperationError(400, "Birth date cannot be in the future.");
        }
        const patient = !created ? await patientFor(db, id, branchId, true) : undefined;
        if (!request.body.acknowledgeDuplicate) {
          const { rows } = await db.query(
            `SELECT ${basePatient} FROM ops.patients p WHERE p.birth_date=$1 AND ${patientScope}
             AND ($3::uuid IS NULL OR p.id<>$3) AND p.merged_into IS NULL AND (
               lower(p.last_name)=lower($4) AND left(lower(p.first_name),1)=left(lower($5),1)
               OR lower(p.first_name)=lower($5) AND left(lower(p.last_name),3)=left(lower($4),3)
             ) LIMIT 10`, [birthday, branchId, patient?.id ?? null, names[1], names[0]],
          );
          if (rows.length) return { matches: rows };
        }
        const values = [...names, birthday, JSON.stringify(profile)];
        const { rows } = created
          ? await db.query<{ id: string }>(
            "INSERT INTO ops.patients (first_name,last_name,middle_name,birth_date,profile,home_branch_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
            [...values, branchId],
          )
          : await db.query<{ id: string }>(
            "UPDATE ops.patients SET first_name=$1,last_name=$2,middle_name=$3,birth_date=$4,profile=profile||$5::jsonb WHERE id=$6 RETURNING id",
            [...values, patient!.id],
          );
        const patientId = rows[0]!.id;
        await auditPatient(db, patientId, branchId, actor, created ? "created" : "profile_updated");
        return { id: patientId };
      };
      return created ? createOnce(pool, request, actor, save) : inTransaction(pool, save);
    };
  }
  app.post<{ Params: ClinicalParams; Body: Profile }>("/api/clinical/:branchId/patients",
    { schema: { ...branchParams, ...writeProfile } }, profileRoute(true));
  app.put<{ Params: ClinicalParams; Body: Profile }>("/api/clinical/:branchId/patients/:id",
    { schema: { ...clinicalParams, ...writeProfile } }, profileRoute(false));

  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id/consents", { schema: clinicalParams }, async (request) => {
    const { branchId, id } = request.params;
    await branchRole(pool, await currentActor(request), branchId, ["optometrist", "counter"]);
    const patient = await patientFor(pool, id, branchId);
    return (await pool.query(
      `SELECT consent_date::text AS date,storage_allowed AS "storageAllowed",recall_allowed AS "recallAllowed"
       FROM ops.patient_consents WHERE patient_id=$1 ORDER BY created_at DESC,id LIMIT 20`, [patient.id],
    )).rows;
  });
  app.post<{ Params: ClinicalParams; Body: Consent }>("/api/clinical/:branchId/patients/:id/consents",
    { schema: { ...clinicalParams, ...body({ date: dateField, storageAllowed: { type: "boolean" }, recallAllowed: { type: "boolean" } }) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      const change = request.body;
      return createOnce(pool, request, actor, async (db) => {
        await branchRole(db, actor, branchId, ["optometrist", "counter"], true);
        const patient = await patientFor(db, id, branchId, true);
        if (!(await db.query("SELECT 1 WHERE $1::date <= (now() AT TIME ZONE 'Asia/Manila')::date", [validDate(change.date)])).rowCount) {
          throw new OperationError(400, "Consent cannot be dated in the future.");
        }
        await db.query(
          "INSERT INTO ops.patient_consents (patient_id,branch_id,actor_id,consent_date,storage_allowed,recall_allowed) VALUES ($1,$2,$3,$4,$5,$6)",
          [patient.id, branchId, actor.id, change.date, change.storageAllowed, change.storageAllowed && change.recallAllowed],
        );
        return { saved: true };
      });
    });

  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id/grants", { schema: clinicalParams }, async (request) => {
    const { branchId, id } = request.params;
    await branchRole(pool, await currentActor(request), branchId, clinicalRoles);
    const patient = await patientFor(pool, id, branchId);
    if (patient.homeBranchId !== branchId.toLowerCase()) throw new OperationError(403, "Manage grants at the home branch.");
    const branches = (await pool.query(
      `SELECT b.id,b.name,b.active,COALESCE(g.active,false) AS granted FROM ops.branches b
       LEFT JOIN ops.patient_grants g ON g.branch_id=b.id AND g.patient_id=$1 WHERE b.id<>$2 ORDER BY b.name`, [patient.id, branchId],
    )).rows;
    const history = (await pool.query(
      `SELECT a.action,a.detail,a.created_at AS "createdAt",s.name AS actor FROM ops.patient_audit a JOIN ops.staff s ON s.id=a.actor_id
       WHERE a.patient_id=$1 AND a.action IN ('branch_granted','branch_revoked','merged') ORDER BY a.created_at DESC,a.id`, [patient.id],
    )).rows;
    return { branches, history };
  });
  app.put<{ Params: ClinicalParams; Body: { receivingBranchId: string; active: boolean; reason: string } }>(
    "/api/clinical/:branchId/patients/:id/grants",
    { schema: { ...clinicalParams, ...body({ receivingBranchId: uuid, active: { type: "boolean" }, reason: text(240, 1) }) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      const { receivingBranchId, active, reason } = request.body;
      return inTransaction(pool, async (db) => {
        await branchRole(db, actor, branchId, clinicalRoles, true);
        const patient = await patientFor(db, id, branchId, true);
        if (patient.homeBranchId !== branchId.toLowerCase()) throw new OperationError(403, "Manage grants at the home branch.");
        const dest = await db.query("SELECT 1 FROM ops.branches WHERE id=$1 AND id<>$2 AND (active OR NOT $3)",
          [receivingBranchId, branchId, active]);
        if (!dest.rowCount) throw new OperationError(400, "Choose another eligible branch.");
        const why = requiredText(reason, "Grant reason");
        await db.query(
          `INSERT INTO ops.patient_grants (patient_id,branch_id,active) VALUES ($1,$2,$3)
           ON CONFLICT (patient_id,branch_id) DO UPDATE SET active=excluded.active`, [patient.id, receivingBranchId, active],
        );
        await auditPatient(db, patient.id, branchId, actor, active ? "branch_granted" : "branch_revoked", { receivingBranchId, reason: why });
        return { active };
      });
    });

  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id/family", { schema: clinicalParams }, async (request) => {
    const { branchId, id } = request.params;
    await branchRole(pool, await currentActor(request), branchId, clinicalRoles);
    const patient = await patientFor(pool, id, branchId);
    return (await pool.query(
      `WITH family AS (
         SELECT related_id AS id,relation,guardian_authorized AS guardian,'related' AS direction
         FROM ops.patient_relationships WHERE patient_id IN (SELECT ops.patient_identity_ids($1)) AND active
         UNION
         SELECT patient_id AS id,relation,guardian_authorized AS guardian,'reverse' AS direction
         FROM ops.patient_relationships WHERE related_id IN (SELECT ops.patient_identity_ids($1)) AND active
       ) SELECT DISTINCT ${basePatient},f.relation,f.guardian,f.direction FROM ops.patients p
       JOIN family f ON f.id IN (SELECT ops.patient_identity_ids(p.id))
       WHERE p.id<>$1 AND p.merged_into IS NULL AND ${patientScope} ORDER BY "lastName","firstName"`, [patient.id, branchId],
    )).rows;
  });
  app.put<{ Params: ClinicalParams; Body: { relatedId: string; relation: string; guardian: boolean; active: boolean; reason: string } }>(
    "/api/clinical/:branchId/patients/:id/family", { schema: { ...clinicalParams, ...body({
      relatedId: uuid, relation: text(80, 1), guardian: { type: "boolean" }, active: { type: "boolean" }, reason: text(240, 1),
    }) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      const { relatedId, relation, guardian, active, reason } = request.body;
      return inTransaction(pool, async (db) => {
        await branchRole(db, actor, branchId, clinicalRoles, true);
        const patient = await patientFor(db, id, branchId);
        const related = await patientFor(db, relatedId, branchId);
        if (patient.id === related.id) throw new OperationError(400, "Choose a different patient.");
        await db.query("SELECT id FROM ops.patients WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE", [[patient.id, related.id]]);
        const subject = await patientFor(db, patient.id, branchId);
        const guardianRecord = await patientFor(db, related.id, branchId);
        if (subject.id !== patient.id || guardianRecord.id !== related.id) throw new OperationError(409, "A profile changed. Review the link again.");
        await db.query(
          `UPDATE ops.patient_relationships SET active=false WHERE active
           AND patient_id IN (SELECT ops.patient_identity_ids($1))
           AND related_id IN (SELECT ops.patient_identity_ids($2))
           AND (patient_id<>$1 OR related_id<>$2)`, [patient.id, related.id],
        );
        await db.query(
          `INSERT INTO ops.patient_relationships (patient_id,related_id,branch_id,actor_id,relation,guardian_authorized,active)
           VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (patient_id,related_id)
           DO UPDATE SET relation=excluded.relation,guardian_authorized=excluded.guardian_authorized,active=excluded.active,actor_id=excluded.actor_id`,
          [patient.id, related.id, branchId, actor.id, requiredText(relation, "Relationship"), guardian, active],
        );
        await auditPatient(db, patient.id, branchId, actor, "family_link", { relatedId: related.id, guardian, active, reason: requiredText(reason, "Verification reason") });
        return { saved: true };
      });
    });

  app.post<{ Params: ClinicalParams; Body: { targetId: string; reason: string } }>("/api/clinical/:branchId/patients/:id/merge",
    { schema: { ...clinicalParams, ...body({ targetId: uuid, reason: text(240, 1) }) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      const { targetId, reason } = request.body;
      return inTransaction(pool, async (db) => {
        await branchRole(db, actor, branchId, clinicalRoles, true);
        const patients = await db.query<{ id: string }>(
          `SELECT id FROM ops.patients WHERE id=ANY($1::uuid[]) AND home_branch_id=$2 AND merged_into IS NULL ORDER BY id FOR UPDATE`,
          [[id, targetId], branchId],
        );
        if (patients.rowCount !== 2) throw new OperationError(400, "Choose two active profiles at this home branch.");
        const why = requiredText(reason, "Merge reason");
        await db.query("UPDATE ops.patients SET merged_into=$2 WHERE id=$1", [id, targetId]);
        await auditPatient(db, targetId, branchId, actor, "merged", { sourceId: id, reason: why });
        return { id: targetId };
      });
    });
}
