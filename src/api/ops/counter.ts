import type { FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { lockPosition } from "./access.ts";
import { auditPatient, branchRole, dateField, patientFor, validDate, type Db } from "./clinical-access.ts";
import { OperationError, type Actor } from "./identity.ts";
import { replay, money } from "./offline.ts";
import { requiredText, type Units } from "./procurement.ts";
import { object, text, uuid } from "./validation.ts";

export const manilaDay = "(clock_timestamp() AT TIME ZONE 'Asia/Manila')::date";
export const jobRoles = ["counter"];
// Approvals belong to the owner. counterAccess admits the owner when its owner flag is set.
export const ownerApproval: string[] = [];
export const nullableId = { anyOf: [uuid, { type: "null" }] };
export const jobFields = { lab: text(120, 1), supplier: text(120), instructions: text(500), promisedOn: dateField };
export type JobInput = { lab: string; supplier: string; instructions: string; promisedOn: string };
export type Subject = { patientId: string | null; handoffId: string | null };
export type Tender = "cash" | "card" | "ewallet" | "company" | "hmo";
export type Payment = { tender: Tender; amount: number; received: number; reference: string };
export const paymentFields = object({
  tender: { type: "string", enum: ["cash", "card", "ewallet", "company", "hmo"] },
  amount: money, received: money, reference: text(80),
});
export const counterTrace = new WeakMap<FastifyRequest, { operation: string; outcome: string; commandDurationMs: number }>();

export async function counterAccess(db: Db, actor: Actor, branchId: string, roles: string[], write = false, owner = false) {
  if (!(owner && actor.owner)) await branchRole(db, actor, branchId, roles, write);
  if (write) {
    const branch = await db.query("SELECT 1 FROM ops.branches WHERE id=$1 AND active FOR SHARE", [branchId]);
    if (!branch.rowCount) throw new OperationError(409, "This branch is unavailable.");
  }
}

export function requireActivation(demo: boolean) {
  if (!demo && process.env.PHASE4_COUNTER_ENABLED !== "true") {
    throw new OperationError(409, "Phase 4 posting is awaiting clinic activation.");
  }
}

export async function counterCommand<T, C extends { requestKey: string }>(db: PoolClient, request: FastifyRequest, actor: Actor, branchId: string,
  operation: string, command: C, work: () => Promise<T>) {
  let outcome = "posted";
  const start = performance.now();
  try {
    return await replay(db, actor, command.requestKey, { operation, branchId, command }, work, () => { outcome = "recovered"; });
  } catch (error) {
    outcome = error instanceof OperationError
      ? ({ 400: "validation", 403: "denied", 404: "unavailable", 409: "conflict" } as Record<number, string>)[error.statusCode] ?? "rejected"
      : "unexpected";
    throw error;
  } finally {
    counterTrace.set(request, { operation, outcome, commandDurationMs: performance.now() - start });
  }
}

export async function lockShift(db: PoolClient, actor: Actor, branchId: string, shiftId: string) {
  const shift = await db.query(`SELECT 1 FROM ops.counter_shifts WHERE id=$1 AND branch_id=$2
    AND cashier_id=$3 AND closed_at IS NULL FOR UPDATE`, [shiftId, branchId, actor.id]);
  if (!shift.rowCount) throw new OperationError(409, "Open your own shift at this branch before posting payment.");
}

export async function lockSale(db: PoolClient, saleId: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,20142))", [saleId.toLowerCase()]);
}

export async function resolveSubject(db: PoolClient, actor: Actor, branchId: string, subject: Subject) {
  if (!subject.handoffId && !subject.patientId) return { patientId: null, prescriptionId: null };
  if (!subject.handoffId) {
    const patient = await patientFor(db, subject.patientId!, branchId, true);
    return { patientId: patient.id, prescriptionId: null };
  }
  const { rows: [handoff] } = await db.query<{ patientId: string; prescriptionId: string }>(
    `SELECT patient_id AS "patientId",prescription_id AS "prescriptionId"
     FROM ops.dispensing_handoffs WHERE id=$1 AND branch_id=$2`, [subject.handoffId, branchId]);
  if (!handoff) throw new OperationError(404, "Prescription handoff not found in this branch.");
  const patient = await patientFor(db, handoff.patientId, branchId, true);
  const match = await db.query(`SELECT 1 FROM ops.prescriptions r JOIN ops.encounters e ON e.id=r.encounter_id
    WHERE r.id=$1 AND r.patient_id IN (SELECT ops.patient_identity_ids($2))
    AND ($3::uuid IS NULL OR $3 IN (SELECT ops.patient_identity_ids($2))) AND r.valid_until >= ${manilaDay}
    AND r.encounter_version=e.version AND NOT EXISTS (
      SELECT FROM ops.prescriptions next WHERE next.encounter_id=e.id AND next.version>r.version
    )`, [handoff.prescriptionId, patient.id, subject.patientId]);
  if (!match.rowCount) throw new OperationError(409, "Use a current prescription handoff for this patient.");
  await auditPatient(db, patient.id, branchId, actor, "handoff_used_for_order", { prescriptionId: handoff.prescriptionId });
  return { patientId: patient.id, prescriptionId: handoff.prescriptionId };
}

export async function reserveJob(db: PoolClient, actor: Actor, branchId: string,
  subject: { patientId: string | null; prescriptionId: string | null }, job: JobInput, components: Units[], saleId: string | null) {
  if (!subject.patientId) throw new OperationError(400, "Select the patient for this job.");
  const { rows: [record] } = await db.query<{ id: string; reference: string }>(
    `INSERT INTO ops.optical_jobs (branch_id,actor_id,patient_id,prescription_id,sale_id,lab,supplier,instructions,promised_on)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,'J-'||job_no AS reference`,
    [branchId, actor.id, subject.patientId, subject.prescriptionId, saleId, requiredText(job.lab, "Lab"),
      job.supplier.trim(), job.instructions.trim(), validDate(job.promisedOn)]);
  for (const { productId, quantity } of components) {
    const { rows: [reservation] } = await db.query<{ id: string }>(
      "INSERT INTO ops.reservations (branch_id,product_id,reference,quantity) VALUES ($1,$2,$3,$4) RETURNING id",
      [branchId, productId, record!.id, quantity]);
    await db.query("INSERT INTO ops.optical_job_components VALUES ($1,$2,$3,NULL)", [record!.id, productId, reservation!.id]);
  }
  await appendJobEvent(db, record!.id, actor, "reserved");
  return record!;
}

export async function appendJobEvent(db: PoolClient, jobId: string, actor: Actor, kind: string, reason = "") {
  await db.query("INSERT INTO ops.optical_job_events (job_id,actor_id,kind,reason) VALUES ($1,$2,$3,$4)",
    [jobId, actor.id, kind, reason]);
}

export async function checkAvailability(db: PoolClient, branchId: string, lines: Units[]) {
  for (const line of lines) {
    const position = await lockPosition(db, branchId, line.productId);
    if (line.quantity > position.onHand - position.reserved) {
      throw new OperationError(409, "Available stock changed. Review the item quantities and try again.");
    }
  }
}

export async function issueStock(db: PoolClient, actor: Actor, branchId: string, line: Units, reference: string, reason: string) {
  const { rows: [movement] } = await db.query<{ id: string }>(
    `INSERT INTO ops.movements (branch_id,product_id,actor_id,kind,quantity_delta,reason,reference)
     VALUES ($1,$2,$3,'issue',$4,$5,$6) RETURNING id`, [branchId, line.productId, actor.id, -line.quantity, reason, reference]);
  return movement!.id;
}

export async function postPayment(db: PoolClient, actor: Actor, saleId: string, shiftId: string, payment: Payment,
  maximum: number, accountKind?: string) {
  if (payment.amount <= 0 || payment.amount > maximum) throw new OperationError(400, "Payment must be positive and within the outstanding balance.");
  if ((payment.tender === "company" || payment.tender === "hmo") && payment.tender !== accountKind) {
    throw new OperationError(400, "Use the assigned company or HMO for this payment.");
  }
  const cash = payment.tender === "cash";
  if (cash && payment.received < payment.amount) throw new OperationError(400, "Cash received must cover the payment.");
  const reference = cash ? null : paymentReference(payment.reference, "Confirmed payment reference");
  const { rows: [posted] } = await db.query<{ id: string }>(
    `INSERT INTO ops.counter_payment_events (sale_id,shift_id,actor_id,tender,amount,cash_received,reference)
     VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,
    [saleId, shiftId, actor.id, payment.tender, payment.amount, cash ? payment.received : null, reference]);
  if (!posted) throw new OperationError(409, "This tender reference is already recorded.");
  return posted.id;
}

export function paymentReference(value: string, label: string) {
  const reference = requiredText(value, label);
  if (/^\d{13,19}$/.test(reference.replace(/[ -]/g, ""))) {
    throw new OperationError(400, "Enter an external confirmation reference without the payment card number.");
  }
  return reference;
}

export async function saleBalance(db: Db, saleId: string) {
  const { rows: [row] } = await db.query<{ total: number; paid: number; balance: number; accountKind: string | null; corrected: boolean }>(
    `SELECT s.total::float8 AS total,coalesce(p.paid,0)::float8 AS paid,
       (s.total+coalesce(c.amount,0)-coalesce(p.paid,0))::float8 AS balance,
       a.kind AS "accountKind",coalesce(c.corrected,false) AS corrected
     FROM ops.counter_sales s LEFT JOIN ops.billing_accounts a ON a.id=s.account_id
     LEFT JOIN LATERAL (SELECT sum(amount) AS amount,bool_or(kind='sale') AS corrected
       FROM ops.counter_sale_corrections WHERE sale_id=s.id) c ON true
     LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM ops.counter_payment_events WHERE sale_id=s.id) p ON true
     WHERE s.id=$1`, [saleId]);
  return row!;
}
