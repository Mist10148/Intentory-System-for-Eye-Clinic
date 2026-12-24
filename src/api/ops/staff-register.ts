import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { inTransaction, requireOwner, writeQuery } from "./access.ts";
import { dateField, validDate } from "./clinical-access.ts";
import { createOnce } from "./create-once.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { sealIdentifier, sealPurpose, unseal } from "./sealing.ts";
import { body, idParams, object, text, uuid } from "./validation.ts";

export const staffBase = "/api/staff-records";
const identifiers = ["SSS", "PhilHealth", "Pag-IBIG", "TIN", "GSIS", "PRC"];
const identifierField = { type: "string", enum: identifiers };
const optionalDate = { anyOf: [dateField, { type: "null" }] };
const profileFields = {
  name: text(120, 1), position: text(120, 1),
  employment: { type: "string", enum: ["probationary", "regular", "contractual"] },
  hiredOn: dateField, birthDate: dateField, phone: text(80),
  address: text(500), emergencyContact: text(200), gsisApplicable: { type: "boolean" },
  licenseExpiresOn: optionalDate,
};
const fields = {
  branchId: uuid, employeeNo: text(40, 1), staffId: { anyOf: [uuid, { type: "null" }] },
  profile: object(profileFields),
};
type Profile = { hiredOn: string; birthDate: string; licenseExpiresOn: string | null; name: string; position: string };
type RecordInput = { branchId: string; employeeNo: string; staffId: string | null; profile: Profile };
const projection = `s.id,s.employee_no AS "employeeNo",s.branch_id AS "branchId",s.staff_id AS "staffId",s.profile,s.version,b.name AS branch,
  f.expired_document AS "expiredDocument",f.unpaid_contribution AS "unpaidContribution",f.license_days AS "licenseDays",
  ARRAY(SELECT f FROM unnest(ARRAY['SSS','PhilHealth','Pag-IBIG','TIN','GSIS']) f
    WHERE (f<>'GSIS' OR coalesce((s.profile->>'gsisApplicable')::boolean,false))
    AND NOT EXISTS (SELECT 1 FROM ops.staff_identifiers i WHERE i.employee_id=s.id AND i.field=f)) AS "missingIdentifiers",
  (SELECT d.id FROM ops.staff_documents d WHERE d.employee_id=s.id AND d.kind='photo' ORDER BY d.created_at DESC,d.id DESC LIMIT 1) AS "photoId",
  (SELECT jsonb_build_object('status',a.status,'timeIn',left(a.time_in::text,5),'timeOut',left(a.time_out::text,5),'branch',w.name)
    FROM ops.staff_attendance a JOIN ops.branches w ON w.id=a.branch_id WHERE a.employee_id=s.id
    AND a.day=(now() AT TIME ZONE 'Asia/Manila')::date ORDER BY a.time_in DESC NULLS LAST LIMIT 1) AS today`;
function recordValues(input: RecordInput) {
  for (const day of [input.profile.hiredOn, input.profile.birthDate, input.profile.licenseExpiresOn]) if (day) validDate(day);
  const number = input.employeeNo.trim();
  if (!number || !input.profile.name.trim() || !input.profile.position.trim()) {
    throw new OperationError(400, "Employee number, name and position are required.");
  }
  return [input.branchId, number, input.staffId, JSON.stringify(input.profile)];
}

export function registerStaffRegister(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Querystring: { branch?: string } }>(staffBase, {
    schema: { querystring: object({ branch: uuid }, []) },
  }, async (request) => {
    requireOwner(await currentActor(request));
    return (await pool.query(`SELECT ${projection} FROM ops.staff_records s JOIN ops.branches b ON b.id=s.branch_id
      JOIN ops.staff_record_flags f ON f.employee_id=s.id
      WHERE ($1::uuid IS NULL OR s.branch_id=$1) ORDER BY s.profile->>'name',s.id`, [request.query.branch ?? null])).rows;
  });

  app.get(staffBase + "/accounts", async (request) => {
    requireOwner(await currentActor(request));
    return (await pool.query("SELECT id,name FROM ops.staff ORDER BY name,id")).rows;
  });

  app.post<{ Body: RecordInput }>(staffBase, { schema: body(fields) }, async (request, reply) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const created = await createOnce(pool, request, actor, async (db) => {
      const { rows } = await db.query(`INSERT INTO ops.staff_records (branch_id,employee_no,staff_id,profile)
      VALUES ($1,$2,$3,$4) ON CONFLICT (employee_no) DO NOTHING RETURNING id`, recordValues(request.body));
      if (!rows[0]) throw new OperationError(409, "This employee number is already registered.");
      return rows[0];
    });
    return reply.code(201).send(created);
  });

  app.put<{ Params: { id: string }; Body: RecordInput & { version: number } }>(staffBase + "/:id", {
    schema: { ...idParams, ...body({ ...fields, version: { type: "integer", minimum: 1 } }) },
  }, async (request) => {
    requireOwner(await currentActor(request));
    const { rowCount } = await writeQuery(pool, `UPDATE ops.staff_records SET branch_id=$1,employee_no=$2,staff_id=$3,
      profile=$4,version=version+1 WHERE id=$5 AND version=$6`,
    [...recordValues(request.body), request.params.id, request.body.version]);
    if (!rowCount) throw new OperationError(409, "The employee record changed. Reload before saving.");
    return { id: request.params.id };
  });

  app.get<{ Params: { id: string } }>(staffBase + "/:id", { schema: idParams }, async (request) => {
    requireOwner(await currentActor(request));
    return inTransaction(pool, async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const { rows: [employee] } = await db.query(`SELECT ${projection}
        FROM ops.staff_records s JOIN ops.branches b ON b.id=s.branch_id
        JOIN ops.staff_record_flags f ON f.employee_id=s.id WHERE s.id=$1`, [request.params.id]);
      if (!employee) throw new OperationError(404, "Employee record not found.");
      const { rows } = await db.query(`SELECT field,'••••'||coalesce(last_four,CASE WHEN length(value)>4 THEN right(value,4) ELSE '' END) AS masked
        FROM ops.staff_identifiers WHERE employee_id=$1 ORDER BY field`, [request.params.id]);
      return { ...employee, identifiers: rows };
    });
  });

  app.put<{ Params: { id: string; field: string }; Body: { value: string } }>(staffBase + "/:id/identifiers/:field", {
    schema: { params: object({ id: uuid, field: identifierField }), ...body({ value: text(80) }) },
  }, async (request, reply) => {
    requireOwner(await currentActor(request));
    const { id, field } = request.params;
    const value = request.body.value.trim();
    if (value) {
      const { sealed, lastFour, version } = sealIdentifier(value, id, field);
      const { rowCount } = await writeQuery(pool, `INSERT INTO ops.staff_identifiers(employee_id,field,sealed,last_four,key_version)
        SELECT id,$2,$3,$4,$5 FROM ops.staff_records WHERE id=$1
        ON CONFLICT(employee_id,field) DO UPDATE SET value=NULL,sealed=excluded.sealed,last_four=excluded.last_four,
          key_version=excluded.key_version`, [id, field, sealed, lastFour, version]);
      if (!rowCount) throw new OperationError(404, "Employee record not found.");
    } else {
      await writeQuery(pool, "DELETE FROM ops.staff_identifiers WHERE employee_id=$1 AND field=$2", [id, field]);
    }
    return reply.code(204).send();
  });

  app.post<{ Params: { id: string; field: string } }>(staffBase + "/:id/identifiers/:field/reveal", {
    schema: { params: object({ id: uuid, field: identifierField }) },
  }, async (request) => {
    const actor = await currentActor(request);
    const result = await inTransaction(pool, async (db) => {
      const { rows: [row] } = await db.query<{ branch_id: string; value: string | null; sealed: Buffer | null; version: number | null }>(`SELECT s.branch_id,i.value,i.sealed,i.key_version AS version
        FROM ops.staff_records s LEFT JOIN ops.staff_identifiers i ON i.employee_id=s.id AND i.field=$2 AND $3
        WHERE s.id=$1`, [request.params.id, request.params.field, actor.owner]);
      if (row) await db.query(`INSERT INTO ops.staff_identifier_audit(actor_id,employee_id,branch_id,field,outcome)
        VALUES ($1,$2,$3,$4,$5)`, [actor.id, request.params.id, row.branch_id, request.params.field,
        actor.owner ? row.value === null && row.sealed === null ? "missing" : "revealed" : "denied"]);
      if (!row?.sealed) return row?.value ?? null;
      return unseal(row.sealed, row.version, sealPurpose.identifier(request.params.id, request.params.field)).toString();
    });
    requireOwner(actor);
    if (result === null) throw new OperationError(404, "Identifier not recorded.");
    return { value: result };
  });
}
