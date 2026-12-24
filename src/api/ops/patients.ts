import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction } from "./access.ts";
import { auditPatient, branchParams, branchRole, clinicalParams, clinicalRoles, dateField, latestPrescriptions, patientFor, patientRoles,
  patientScope, validDate, viewRole, type ClinicalParams } from "./clinical-access.ts";
import { createOnce } from "./create-once.ts";
import { newCorrection, type ExamValues } from "./exam-fields.ts";
import { OperationError, type Actor, type CurrentActor } from "./identity.ts";
import { requiredText } from "./procurement.ts";
import { body, object, text, uuid } from "./validation.ts";

type Branch = { branchId: string };
type Profile = { firstName: string; lastName: string; middleName: string; birthDate: string; profile: Record<string, unknown>;
  acknowledgeDuplicate?: boolean; consent?: Consent };
type Consent = { date: string; storageAllowed: boolean; recallAllowed: boolean; givenBy?: string; relation?: string };
const basic = {
  sex: text(40), civilStatus: text(40), mobile: text(40), email: text(160), street: text(200),
  barangay: text(80), city: text(80), province: text(80),
  contactMethod: { type: "string", enum: ["", "sms", "email", "call"] },
  referral: text(120), emergencyName: text(120), emergencyPhone: text(40),
  discountType: { type: "string", enum: ["", "senior", "pwd"] }, discountId: text(80),
  discountExpiry: { anyOf: [dateField, { const: "" }] }, deskNotes: text(1000),
};
const profileFields = {
  ...basic, occupation: text(120), employer: text(160), screenHours: { type: "number", minimum: 0, maximum: 24 },
  nightDriving: { type: "boolean" }, sports: text(200), currentCorrection: text(200),
  diabetes: { type: "boolean" }, hypertension: { type: "boolean" }, allergies: text(300), medicines: text(300),
  eyeSurgery: text(500), familyEyeHistory: text(500), notes: text(2000),
};
const consentFields = { date: dateField, storageAllowed: { type: "boolean" }, recallAllowed: { type: "boolean" }, givenBy: text(120), relation: text(80) };
const consentRequired = ["date", "storageAllowed", "recallAllowed"];
const profileBody = {
  firstName: text(100, 1), lastName: text(100, 1), middleName: text(100), birthDate: dateField,
  profile: object(profileFields, []), acknowledgeDuplicate: { type: "boolean" },
};
const profileRequired = ["firstName", "lastName", "middleName", "birthDate", "profile"];
const updateProfile = body(profileBody, profileRequired);
const createProfile = body({ ...profileBody, consent: object(consentFields, consentRequired) }, profileRequired);
const basePatient = `p.id,'P-'||p.patient_no AS "patientNumber",p.home_branch_id AS "homeBranchId",
  p.first_name AS "firstName",p.last_name AS "lastName",p.middle_name AS "middleName",p.birth_date::text AS "birthDate",
  extract(year FROM age((now() AT TIME ZONE 'Asia/Manila')::date,p.birth_date))::int AS age`;
const eligibility = `CASE WHEN p.profile->>'discountType' IN ('senior','pwd')
  AND nullif(p.profile->>'discountId','') IS NOT NULL
  AND (nullif(p.profile->>'discountExpiry','') IS NULL OR (p.profile->>'discountExpiry')::date >= (now() AT TIME ZONE 'Asia/Manila')::date)
  THEN p.profile->>'discountType' END AS "discountEligibility"`;

const pageSize = 25;

export function checkContact(profile: Record<string, unknown>) {
  const { mobile, email } = profile;
  if (typeof mobile === "string" && mobile && !/^[+\d\s().-]{7,25}$/.test(mobile)) throw new OperationError(400, "Enter a valid phone number.");
  if (typeof email === "string" && email && !/^\S+@\S+\.\S+$/.test(email)) throw new OperationError(400, "Enter a valid email address.");
}

// Reads a phone number the way people type it: 0917, +63 917 and 63917 are the same number.
export function phoneDigits(entry: string) {
  if (!/^[+\d\s().-]+$/.test(entry)) return "";
  const digits = entry.replace(/\D/g, "").replace(/^(63|0)(?=\d{3})/, "");
  return digits.length >= 3 ? digits : "";
}

// Matches spelling, not certainty: staff compare the records and decide. Accents, spaces and hyphens do not count.
const plain = (column: string) => `regexp_replace(translate(lower(${column}),'áéíóúñ','aeioun'),'[^a-z]','','g')`;
type Entry = Pick<Profile, "firstName" | "lastName" | "birthDate" | "profile">;
type Match = { entry: number; patientNumber: string; firstName: string; lastName: string; reason: string };
// Checks one new patient, or every row of an import at once. `entry` is the position in the list, counted from 1.
export async function likelyDuplicates(db: PoolClient, branchId: string, exceptId: string | null, entries: Entry[]) {
  const asked = entries.map((entry) => {
    const [year, month, day] = entry.birthDate.split("-");
    return { birth: entry.birthDate, last: key(entry.lastName), first: key(entry.firstName),
      swapped: Number(day) <= 12 ? `${year}-${day}-${month}` : entry.birthDate,
      mobile: String(entry.profile.mobile ?? "").replace(/\D/g, "").slice(-10) };
  });
  const { rows } = await db.query<Match>(
    `WITH known AS MATERIALIZED (
       SELECT p.*,${plain("p.first_name")} AS first,${plain("p.last_name")} AS last,
         right(regexp_replace(coalesce(p.profile->>'mobile',''),'\\D','','g'),10) AS phone
       FROM ops.patients p WHERE ${patientScope} AND ($3::uuid IS NULL OR p.id<>$3) AND p.merged_into IS NULL
     ), asked AS (
       SELECT entry::int,value->>'first' AS first,value->>'last' AS last,(value->>'birth')::date AS birth,(value->>'swapped')::date AS swapped,value->>'mobile' AS mobile
       FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY t(value,entry)
     ), found AS (
       SELECT a.entry,p.id,CASE
         WHEN p.birth_date=a.birth AND p.first=a.first AND p.last=a.last THEN 'Same name and date of birth'
         WHEN p.birth_date=a.birth THEN 'Similar name, same date of birth'
         WHEN p.birth_date=a.swapped THEN 'Same name, day and month swapped'
         ELSE 'Same name and phone' END AS reason
       FROM asked a JOIN known p ON p.birth_date=a.birth AND (p.last=a.last AND left(p.first,1)=left(a.first,1) OR p.first=a.first AND left(p.last,3)=left(a.last,3)
           OR p.first=a.last AND p.last=a.first)
         OR p.first=a.first AND p.last=a.last AND (p.birth_date=a.swapped OR length(a.mobile)=10 AND p.phone=a.mobile)
     )
     SELECT * FROM (SELECT f.entry,${basePatient},p.profile->>'mobile' AS mobile,f.reason,
         row_number() OVER (PARTITION BY f.entry ORDER BY f.reason,p.last_name,p.first_name,p.id) AS place
       FROM found f JOIN ops.patients p ON p.id=f.id) m
     WHERE place<=10 ORDER BY entry,place`,
    [JSON.stringify(asked), branchId, exceptId]);
  return rows;
}
const key = (name: string) => name.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");

async function recordConsent(db: PoolClient, patientId: string, branchId: string, actor: Actor, change: Consent) {
  const givenBy = change.givenBy?.trim() ?? "";
  const { rows: [when] } = await db.query<{ future: boolean; minor: boolean }>(
    `SELECT $2::date > (now() AT TIME ZONE 'Asia/Manila')::date AS future,birth_date + interval '18 years' > $2::date AS minor
     FROM ops.patients WHERE id=$1`, [patientId, validDate(change.date)]);
  if (when!.future) throw new OperationError(400, "Consent cannot be dated in the future.");
  if (when!.minor && !givenBy) throw new OperationError(400, "Enter the parent or guardian who gave consent for this child.");
  await db.query(
    `INSERT INTO ops.patient_consents (patient_id,branch_id,actor_id,consent_date,storage_allowed,recall_allowed,given_by,relation)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [patientId, branchId, actor.id, change.date, change.storageAllowed, change.storageAllowed && change.recallAllowed, givenBy, change.relation?.trim() ?? ""]);
}

export function registerPatients(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.post<{ Params: Branch; Body: { search: string; page?: number; expired?: boolean } }>("/api/clinical/:branchId/patients/search",
    { schema: { ...branchParams, ...body({ search: text(120), page: { type: "integer", minimum: 1, maximum: 100000 },
      expired: { type: "boolean" } }, ["search"]) } }, async (request) => {
      const { branchId } = request.params;
      await viewRole(pool, await currentActor(request), branchId, patientRoles);
      const search = request.body.search.trim().toLowerCase();
      const page = request.body.page ?? 1;
      const { rows } = await pool.query(
        `SELECT ${basePatient},${eligibility},p.profile->>'mobile' AS mobile,count(*) OVER()::int AS total FROM ops.patients p
         LEFT JOIN ${latestPrescriptions} rx ON rx.patient_id=p.id
         WHERE p.merged_into IS NULL AND ${patientScope} AND (NOT $6::boolean OR rx.expired) AND ($1='' OR lower('P-'||p.patient_no)=$1
           OR p.id IN (WITH RECURSIVE merged AS (SELECT merged_into FROM ops.patients WHERE lower('P-'||patient_no)=$1
             UNION SELECT up.merged_into FROM ops.patients up JOIN merged m ON up.id=m.merged_into) SELECT merged_into FROM merged)
           OR lower(p.id::text)=$1 OR p.birth_date::text=$1
           OR strpos(lower(concat_ws(' ',p.first_name,p.middle_name,p.last_name)), $1)>0
           OR strpos(lower(concat_ws(' ',p.first_name,p.last_name)), $1)>0
           OR strpos(lower(concat_ws(' ',p.last_name,p.first_name)), $1)>0
           OR ($3<>'' AND strpos(regexp_replace(COALESCE(p.profile->>'mobile',''),'\\D','','g'), $3)>0))
         ORDER BY p.last_name,p.first_name,p.id LIMIT $4 OFFSET $5`, [search, branchId, phoneDigits(search), pageSize, (page - 1) * pageSize, request.body.expired ?? false],
      );
      const { rows: [counts] } = await pool.query<{ registered: number; expired: number }>(
        `SELECT count(*)::int AS registered,count(*) FILTER (WHERE rx.expired)::int AS expired
         FROM ops.patients p LEFT JOIN ${latestPrescriptions} rx ON rx.patient_id=p.id WHERE p.merged_into IS NULL AND (p.home_branch_id=$1 OR EXISTS (
           SELECT 1 FROM ops.patient_grants g WHERE g.patient_id=p.id AND g.branch_id=$1 AND g.active))`, [branchId],
      );
      return { rows: rows.map(({ total, ...row }) => row), total: rows[0]?.total ?? 0, page, pageSize, ...counts };
    });

  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id",
    { schema: clinicalParams }, async (request) => {
      const { branchId, id } = request.params;
      const actor = await currentActor(request);
      const roles = await viewRole(pool, actor, branchId, patientRoles);
      const signs = roles.includes("optometrist");
      const clinical = signs || actor.owner;
      return inTransaction(pool, async (db) => {
        const patient = await patientFor(db, id, branchId, true);
        const { rows } = await db.query(
          `SELECT ${basePatient},${eligibility},extract(year FROM p.created_at AT TIME ZONE 'Asia/Manila')::int AS since,
             p.profile - $2::text[] AS profile
           FROM ops.patients p WHERE p.id=$1`, [patient.id, signs ? [] : Object.keys(profileFields)
            .filter((key) => key === "discountId" || !clinical && !Object.hasOwn(basic, key))],
        );
        const rx = (await db.query(
          `SELECT CASE WHEN r.valid_until < (now() AT TIME ZONE 'Asia/Manila')::date THEN 'expired'
             WHEN r.follow_up_due <= (now() AT TIME ZONE 'Asia/Manila')::date OR r.encounter_version<>e.version
               THEN 'recheck' ELSE 'valid' END AS status,
             r.id,r.snapshot,r.valid_until::text AS "validUntil",r.follow_up_due::text AS "followUpDue",
             (r.created_at AT TIME ZONE 'Asia/Manila')::date::text AS "issuedOn"
           FROM ops.prescriptions r JOIN ops.encounters e ON e.id=r.encounter_id
           WHERE r.patient_id IN (SELECT ops.patient_identity_ids($1))
           ORDER BY r.created_at DESC,r.version DESC,r.id LIMIT 1`, [patient.id],
        )).rows[0];
        // Counter staff need the lens values to order glasses. Findings, diagnoses and remarks stay with the optometrist and owner.
        const prescription = rx && { ...rx, snapshot: Object.fromEntries(newCorrection.flatMap(({ key }) =>
          (rx.snapshot as ExamValues)[key] ? [[key, (rx.snapshot as ExamValues)[key]]] : [])) };
        const { rows: visits } = await db.query(
          `SELECT e.id,e.visit_date::text AS date,v.data->'values'->>'visitType' AS type,e.status FROM ops.encounters e
           JOIN ops.encounter_versions v ON v.encounter_id=e.id AND v.version=e.version
           WHERE e.patient_id IN (SELECT ops.patient_identity_ids($1)) AND (e.status='finalized' OR $2 AND e.branch_id=$3)
           ORDER BY e.visit_date DESC,e.id LIMIT 6`, [patient.id, clinical, branchId],
        );
        const { rows: [order] } = await db.query(
          `SELECT j.id,'J-'||j.job_no AS reference,j.status,j.promised_on::text AS "promisedOn",
             ARRAY(SELECT pr.name FROM ops.optical_job_components c JOIN ops.products pr ON pr.id=c.product_id WHERE c.job_id=j.id ORDER BY pr.name) AS items
           FROM ops.optical_jobs j WHERE j.branch_id=$2 AND j.patient_id IN (SELECT ops.patient_identity_ids($1))
             AND j.status NOT IN ('collected','cancelled') ORDER BY j.created_at DESC,j.id LIMIT 1`, [patient.id, branchId],
        );
        // The newest prescription handed to this branch that is still current, so a sale can use it without retyping.
        const { rows: [handoff] } = await db.query<{ id: string }>(
          `SELECT h.id FROM ops.dispensing_handoffs h JOIN ops.prescriptions r ON r.id=h.prescription_id JOIN ops.encounters e ON e.id=r.encounter_id
           WHERE h.branch_id=$2 AND r.id=$1 AND r.valid_until>=(now() AT TIME ZONE 'Asia/Manila')::date AND r.encounter_version=e.version
           ORDER BY h.created_at DESC,h.id LIMIT 1`, [rx?.id ?? null, branchId],
        );
        await auditPatient(db, patient.id, branchId, actor, clinical ? "chart_view" : "identity_view");
        const { rows: [family] } = await db.query<{ needsGuardian: boolean; photoId: string | null }>(
          `SELECT p.birth_date + interval '18 years' > (now() AT TIME ZONE 'Asia/Manila')::date AND NOT EXISTS (
             SELECT FROM ops.patient_relationships r WHERE r.active AND r.guardian_authorized
             AND r.patient_id IN (SELECT ops.patient_identity_ids(p.id))) AS "needsGuardian",
             (SELECT d.id FROM ops.clinical_documents d WHERE d.category='Profile photo'
              AND d.patient_id IN (SELECT ops.patient_identity_ids(p.id)) ORDER BY d.created_at DESC,d.id LIMIT 1) AS "photoId"
           FROM ops.patients p WHERE p.id=$1`, [patient.id]);
        return { ...rows[0], ...family, clinical, signs, prescriptionStatus: rx?.status ?? "none", prescription: prescription ?? null, handoffId: handoff?.id ?? null, visits, order: order ?? null };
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
        const roles = await viewRole(db, actor, branchId, patientRoles, true);
        if (!roles.includes("optometrist") && Object.keys(profile).some((key) => !Object.hasOwn(basic, key))) {
          throw new OperationError(403, "Clinical profile fields require an optometrist.");
        }
        if (!(await db.query("SELECT 1 WHERE $1::date <= (now() AT TIME ZONE 'Asia/Manila')::date", [birthday])).rowCount) {
          throw new OperationError(400, "Birth date cannot be in the future.");
        }
        checkContact(profile);
        const patient = !created ? await patientFor(db, id, branchId, true) : undefined;
        if (!request.body.acknowledgeDuplicate) {
          const matches = await likelyDuplicates(db, branchId, patient?.id ?? null, [request.body]);
          if (matches.length) return { matches };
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
        if (created && request.body.consent) await recordConsent(db, patientId, branchId, actor, request.body.consent);
        await auditPatient(db, patientId, branchId, actor, created ? "created" : "profile_updated");
        return { id: patientId };
      };
      return created ? createOnce(pool, request, actor, save) : inTransaction(pool, save);
    };
  }
  app.post<{ Params: ClinicalParams; Body: Profile }>("/api/clinical/:branchId/patients",
    { schema: { ...branchParams, ...createProfile } }, profileRoute(true));
  app.put<{ Params: ClinicalParams; Body: Profile }>("/api/clinical/:branchId/patients/:id",
    { schema: { ...clinicalParams, ...updateProfile } }, profileRoute(false));

  app.get<{ Params: ClinicalParams }>("/api/clinical/:branchId/patients/:id/consents", { schema: clinicalParams }, async (request) => {
    const { branchId, id } = request.params;
    await viewRole(pool, await currentActor(request), branchId, patientRoles);
    const patient = await patientFor(pool, id, branchId);
    return (await pool.query(
      `SELECT consent_date::text AS date,storage_allowed AS "storageAllowed",recall_allowed AS "recallAllowed",given_by AS "givenBy",relation
       FROM ops.patient_consents WHERE patient_id IN (SELECT ops.patient_identity_ids($1)) ORDER BY created_at DESC,id LIMIT 20`, [patient.id],
    )).rows;
  });
  app.post<{ Params: ClinicalParams; Body: Consent }>("/api/clinical/:branchId/patients/:id/consents",
    { schema: { ...clinicalParams, ...body(consentFields, consentRequired) } }, async (request) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      const change = request.body;
      return createOnce(pool, request, actor, async (db) => {
        await viewRole(db, actor, branchId, patientRoles, true);
        const patient = await patientFor(db, id, branchId, true);
        await recordConsent(db, patient.id, branchId, actor, change);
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
       WHERE a.patient_id IN (SELECT ops.patient_identity_ids($1)) AND a.action IN ('branch_granted','branch_revoked') ORDER BY a.created_at DESC,a.id`, [patient.id],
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
        if (guardian && active) {
          const { rows: [check] } = await db.query<{ adult: boolean; reversed: boolean }>(
            `SELECT birth_date + interval '18 years' <= (now() AT TIME ZONE 'Asia/Manila')::date AS adult,EXISTS (
               SELECT FROM ops.patient_relationships r WHERE r.active AND r.guardian_authorized
               AND r.patient_id IN (SELECT ops.patient_identity_ids($1)) AND r.related_id IN (SELECT ops.patient_identity_ids($2))) AS reversed
             FROM ops.patients WHERE id=$1`, [related.id, patient.id]);
          if (!check!.adult) throw new OperationError(400, "A guardian must be at least 18 years old.");
          if (check!.reversed) throw new OperationError(400, "This patient is already recorded as that person's guardian.");
        }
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
}
