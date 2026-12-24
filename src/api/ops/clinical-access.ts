import type { Pool, PoolClient } from "pg";
import { OperationError, type Actor } from "./identity.ts";
import { object, uuid } from "./validation.ts";

export type Db = Pool | PoolClient;
export type ClinicalParams = { branchId: string; id: string };
export const branchParams = { params: object({ branchId: uuid }) };
export const clinicalParams = { params: object({ branchId: uuid, id: uuid }) };
export const patientRoles = ["optometrist", "counter"];
export const clinicalRoles = ["optometrist"];
export const dateField = { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" };

export function validDate(value: string) {
  const date = new Date(value + "T00:00:00Z");
  if (value.startsWith("0000") || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) {
    throw new OperationError(400, "Enter a valid date.");
  }
  return value;
}

export async function branchRole(db: Db, actor: Actor, branchId: string, permitted: string[], write = false) {
  const { rows } = await db.query<{ role: string; active: boolean }>(
    `SELECT m.role,b.active FROM ops.memberships m JOIN ops.branches b ON b.id=m.branch_id
     WHERE m.staff_id=$1 AND m.branch_id=$2 AND m.role=ANY($3::text[])`, [actor.id, branchId, permitted],
  );
  if (!rows.length) throw new OperationError(403, permitted.length ? "An assigned role at this branch is required." : "Owner access is required.");
  if (write && !rows[0]!.active) throw new OperationError(409, "Archived branches are read-only.");
  return rows.map((row) => row.role);
}

// The owner may look at any branch's patients and exams without a clinical role. Every caller logs the view,
// and clinical writes keep using branchRole, so signing still needs an optometrist.
export async function viewRole(db: Db, actor: Actor, branchId: string, permitted: string[], write = false) {
  if (!actor.owner) return branchRole(db, actor, branchId, permitted, write);
  const { rows } = await db.query<{ active: boolean; roles: string[] }>(
    `SELECT b.active,ARRAY(SELECT m.role FROM ops.memberships m WHERE m.branch_id=b.id AND m.staff_id=$2) AS roles
     FROM ops.branches b WHERE b.id=$1`, [branchId, actor.id],
  );
  if (!rows[0]) throw new OperationError(404, "Branch not found.");
  if (write && !rows[0].active) throw new OperationError(409, "Archived branches are read-only.");
  return [...rows[0].roles, "owner"];
}

export const patientScope = `(p.home_branch_id=$2 OR EXISTS (
  SELECT 1 FROM ops.patient_grants g WHERE g.patient_id=p.id AND g.branch_id=$2 AND g.active
))`;

// Each patient's newest prescription, following merged profiles to the surviving one.
export const latestPrescriptions = `(WITH RECURSIVE roots AS (
  SELECT id,id AS root FROM ops.patients WHERE merged_into IS NULL
  UNION ALL SELECT p.id,r.root FROM ops.patients p JOIN roots r ON p.merged_into=r.id
) SELECT DISTINCT ON (r.root) r.root AS patient_id,
    rx.valid_until < (now() AT TIME ZONE 'Asia/Manila')::date AS expired
  FROM ops.prescriptions rx JOIN roots r ON r.id=rx.patient_id
  ORDER BY r.root,rx.created_at DESC,rx.version DESC,rx.id)`;

export async function patientFor(db: Db, id: string, branchId: string, lock = false, denied = "Patient not found in this branch.") {
  const resolved = await db.query<{ id: string }>(
    `WITH RECURSIVE chain AS (
       SELECT id, merged_into FROM ops.patients WHERE id=$1
       UNION SELECT p.id, p.merged_into FROM ops.patients p JOIN chain c ON p.id=c.merged_into
     ) SELECT id FROM chain WHERE merged_into IS NULL`, [id],
  );
  const canonical = resolved.rows[0]?.id;
  const result = canonical && await db.query<{ id: string; homeBranchId: string }>(
    `SELECT p.id,p.home_branch_id AS "homeBranchId" FROM ops.patients p WHERE p.id=$1
     AND p.merged_into IS NULL AND ${patientScope}${lock ? " FOR UPDATE" : ""}`, [canonical, branchId],
  );
  if (!result || !result.rows[0]) throw new OperationError(404, denied);
  if (lock) {
    // Recheck the grant after acquiring the patient row lock. Grant changes use the same lock.
    return patientFor(db, result.rows[0].id, branchId, false, denied);
  }
  return result.rows[0];
}

export async function auditPatient(db: Db, patientId: string, branchId: string, actor: Actor, action: string, detail = {}) {
  await db.query("INSERT INTO ops.patient_audit (patient_id,branch_id,actor_id,action,detail) VALUES ($1,$2,$3,$4,$5)",
    [patientId, branchId, actor.id, action, JSON.stringify(detail)]);
}
