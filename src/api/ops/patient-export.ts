import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import writeExcelFile from "write-excel-file/node";
import { inTransaction } from "./access.ts";
import { auditPatient, clinicalParams, clinicalRoles, patientFor, viewRole, type ClinicalParams } from "./clinical-access.ts";
import { examSections, type ExamData, type ExamValues } from "./exam-fields.ts";
import type { CurrentActor } from "./identity.ts";
import { object } from "./validation.ts";

type Row = Record<string, string | number | boolean | null>;
const manilaDay = (column: string) => `(${column} AT TIME ZONE 'Asia/Manila')::date::text`;
const ids = "SELECT ops.patient_identity_ids($1)";

// Everything held about one patient. Purchases from other branches are included only for the owner and the home branch.
async function record(db: PoolClient, patientId: string, branchId: string, allBranches: boolean) {
  const list = async <T = Row>(sql: string, scoped = false) => (await db.query(sql, scoped ? [patientId, branchId, allBranches] : [patientId])).rows as T[];
  const [profile] = await list<{ patientNumber: string; firstName: string; middleName: string; lastName: string; birthDate: string;
    homeBranch: string; registeredOn: string; earlierNumbers: string[]; profile: Row }>(
    `SELECT p.id,'P-'||p.patient_no AS "patientNumber",p.first_name AS "firstName",p.middle_name AS "middleName",p.last_name AS "lastName",
       p.birth_date::text AS "birthDate",b.name AS "homeBranch",${manilaDay("p.created_at")} AS "registeredOn",
       ARRAY(SELECT 'P-'||m.patient_no FROM ops.patients m WHERE m.id IN (${ids}) AND m.id<>p.id ORDER BY m.patient_no) AS "earlierNumbers",p.profile
     FROM ops.patients p JOIN ops.branches b ON b.id=p.home_branch_id WHERE p.id=$1`);
  const consents = await list(`SELECT consent_date::text AS date,storage_allowed AS "storageAllowed",recall_allowed AS "recallAllowed",
     given_by AS "givenBy",relation FROM ops.patient_consents WHERE patient_id IN (${ids}) ORDER BY created_at,id`);
  const visits = await list<{ id: string; visitDate: string; branch: string; optometrist: string; version: number; data: ExamData; reason: string | null }>(
    `SELECT e.id,e.visit_date::text AS "visitDate",b.name AS branch,s.name AS optometrist,v.version,v.data,v.reason
     FROM ops.encounters e JOIN ops.encounter_versions v ON v.encounter_id=e.id JOIN ops.branches b ON b.id=e.branch_id JOIN ops.staff s ON s.id=e.clinician_id
     WHERE e.patient_id IN (${ids}) AND e.status='finalized' ORDER BY e.visit_date,e.id,v.version`);
  const prescriptions = await list<{ issuedOn: string; version: number; issuerName: string; issuerLicense: string; validUntil: string; snapshot: ExamValues }>(
    `SELECT id,${manilaDay("created_at")} AS "issuedOn",version,issuer_name AS "issuerName",issuer_license AS "issuerLicense",
       valid_until::text AS "validUntil",snapshot FROM ops.prescriptions WHERE patient_id IN (${ids}) ORDER BY created_at,version`);
  const sales = `ops.counter_sales s JOIN ops.branches b ON b.id=s.branch_id`;
  const mine = `s.patient_id IN (${ids}) AND ($3 OR s.branch_id=$2)`;
  const purchases = await list(`SELECT ${manilaDay("s.created_at")} AS date,b.name AS branch,l.name AS item,l.quantity,
     l.unit_price::float8/100 AS "unitPrice",l.discount::float8/100 AS discount,l.sale_id AS sale
     FROM ${sales} JOIN ops.counter_sale_lines l ON l.sale_id=s.id WHERE ${mine} ORDER BY s.created_at,l.id`, true);
  const payments = await list(`SELECT ${manilaDay("e.posted_at")} AS date,b.name AS branch,e.tender AS method,e.amount::float8/100 AS amount,e.sale_id AS sale
     FROM ${sales} JOIN ops.counter_payment_events e ON e.sale_id=s.id WHERE ${mine} ORDER BY e.posted_at,e.id`, true);
  const orders = await list(`SELECT 'J-'||s.job_no AS reference,b.name AS branch,s.status,s.promised_on::text AS "promisedOn",${manilaDay("s.created_at")} AS "orderedOn"
     FROM ops.optical_jobs s JOIN ops.branches b ON b.id=s.branch_id WHERE ${mine} ORDER BY s.created_at,s.id`, true);
  const documents = await list(`SELECT d.name,d.category,${manilaDay("d.created_at")} AS "addedOn" FROM ops.clinical_documents d
     LEFT JOIN ops.encounters e ON e.id=d.encounter_id WHERE d.patient_id IN (${ids}) AND (e.id IS NULL OR e.status='finalized') ORDER BY d.created_at,d.id`);
  const reminders = await list(`SELECT cycle_date::text AS due,channel,status FROM ops.recalls WHERE patient_id IN (${ids}) ORDER BY cycle_date,id`);
  return { profile: profile!, consents, visits, prescriptions, purchases, payments, orders, documents, reminders };
}

const examLabels = new Map(examSections.flatMap((section) => section.fields.map((field) => [field.key, `${section.title}: ${field.label}`] as const)));
const words = (key: string) => (key[0]!.toUpperCase() + key.slice(1)).replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => a + " " + b.toLowerCase());
const cell = (value: unknown) => value === true ? "Yes" : value === false ? "No" : value === "" || value === undefined ? null : value as string | number | null;

async function workbook(data: Awaited<ReturnType<typeof record>>) {
  const { profile, ...identity } = data.profile;
  const answers = (values: ExamValues) => Object.entries(values).filter(([, value]) => value !== "" && value !== false)
    .map(([key, value]) => [examLabels.get(key) ?? words(key), cell(value)] as const);
  const table = (rows: Row[]) => rows.length ? [Object.keys(rows[0]!).map(words), ...rows.map((row) => Object.values(row).map(cell))] : [["Nothing recorded"]];
  const sheets: [string, (string | number | null)[][]][] = [
    ["Patient", [["Detail", "Recorded"], ...Object.entries({ ...identity, id: "", ...profile })
      .map(([key, value]) => [words(key), cell(Array.isArray(value) ? value.join(", ") : value)]).filter(([, value]) => value !== null)]],
    ["Consent", table(data.consents)],
    ["Eye exams", [["Visit date", "Branch", "Optometrist", "Version", "Entry", "Recorded"], ...data.visits.flatMap((visit) =>
      [...answers(visit.data.values), ...visit.data.diagnoses.map((entry) => ["Diagnosis " + entry.eye, [entry.name, entry.notes].filter(Boolean).join(": ")] as const),
        ...(visit.reason ? [["Reason for change", visit.reason] as const] : [])]
        .map(([label, value]) => [visit.visitDate, visit.branch, visit.optometrist, visit.version, label, value]))]],
    ["Prescriptions", [["Issued on", "Valid until", "Issued by", "License", "Entry", "Recorded"], ...data.prescriptions.flatMap((rx) =>
      answers(rx.snapshot).map(([label, value]) => [rx.issuedOn, rx.validUntil, rx.issuerName, rx.issuerLicense, label, value]))]],
    ["Purchases", table(data.purchases)], ["Payments", table(data.payments)], ["Orders", table(data.orders)],
    ["Documents", table(data.documents)], ["Reminders", table(data.reminders)],
  ];
  return writeExcelFile(sheets.map(([sheet, rows]) => ({ sheet,
    columns: rows[0]!.map((heading) => ({ width: Math.max(16, String(heading).length + 4, ["Entry", "Recorded", "Item"].includes(String(heading)) ? 38 : 0) })),
    data: rows.map((row, index) => row.map((value) => index === 0 ? { value: String(value), fontWeight: "bold" as const } : value === null ? null
      : typeof value === "number" ? { value } : { value, type: String })) }))).toBuffer();
}

export function registerPatientExport(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Params: ClinicalParams; Querystring: { format?: "json" | "xlsx" } }>("/api/clinical/:branchId/patients/:id/export",
    { schema: { ...clinicalParams, querystring: object({ format: { type: "string", enum: ["json", "xlsx"] } }, []) } }, async (request, reply) => {
      const actor = await currentActor(request);
      const { branchId, id } = request.params;
      const format = request.query.format ?? "json";
      const data = await inTransaction(pool, async (db) => {
        await viewRole(db, actor, branchId, clinicalRoles);
        const patient = await patientFor(db, id, branchId, true);
        await auditPatient(db, patient.id, branchId, actor, "chart_export", { format });
        return record(db, patient.id, branchId, actor.owner || patient.homeBranchId === branchId.toLowerCase());
      });
      const name = "patient-" + data.profile.patientNumber;
      reply.header("Cache-Control", "private, no-store").header("Content-Disposition", `attachment; filename="${name}.${format}"`);
      if (format === "json") return reply.send(data);
      return reply.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").send(await workbook(data));
    });
}
