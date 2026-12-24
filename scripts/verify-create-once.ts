import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { buildApp } from "../src/api/app.ts";

// A counter device can lose the reply after the server saved. Sending the same form again must not add a second record.
export async function verifyCreateOnce(connectionString: string) {
  const pool = new Pool({ connectionString });
  const app = buildApp(pool, undefined, { mode: "demo" });
  const send = (path: string, token: string, payload: object, key?: string) => app.inject({ method: "POST", url: "/api" + path, payload,
    headers: { authorization: "Bearer " + token, ...(key ? { "idempotency-key": key } : {}) } });
  try {
    const login = async (name: string) => {
      const { rows: [person] } = await pool.query("SELECT id FROM ops.staff WHERE provider='demo' AND active AND name=$1", [name]);
      return (await app.inject({ method: "POST", url: "/api/auth/demo-session", payload: { staffId: person.id } })).json().token as string;
    };
    const [owner, clinician, counter] = await Promise.all(["Demo Owner", "Demo Optometrist", "Demo Cashier"].map(login));
    const branch = (await pool.query("SELECT id FROM ops.branches WHERE code='ILOILO-CITY-DEMO'")).rows[0].id as string;
    const clinical = `/clinical/${branch}`;
    const count = async (table: string) => (await pool.query(`SELECT count(*)::int AS count FROM ops.${table}`)).rows[0].count as number;
    async function repeated(table: string, path: string, token: string, payload: object) {
      const before = await count(table);
      const key = randomUUID();
      const answers = await Promise.all([1, 2, 3].map(() => send(path, token, payload, key)));
      answers.push(await send(path, token, payload, key));
      for (const answer of answers) assert(answer.statusCode < 300, `${path}: ${answer.body}`);
      assert.equal(new Set(answers.map((answer) => answer.body)).size, 1, path + " returns the first result again");
      assert.equal(await count(table), before + 1, path + " saves one record");
      return { result: answers[0]!.body ? answers[0]!.json() : undefined, key };
    }

    const person = { firstName: "Retry", lastName: "Once", middleName: "", birthDate: "1988-07-06", profile: {} };
    const { result: patient, key } = await repeated("patients", clinical + "/patients", clinician!, person);
    assert.equal((await send(clinical + "/patients", clinician!, { ...person, firstName: "Changed" }, key)).statusCode, 409, "A key cannot carry a different form");
    assert.equal((await send(clinical + "/patients", clinician!, person, "not-a-key")).statusCode, 400);
    const patients = clinical + "/patients/" + patient.id;
    const warningKey = randomUUID();
    assert((await send(clinical + "/patients", clinician!, person, warningKey)).json().matches.length, "The duplicate warning still appears");
    await repeated("patient_consents", patients + "/consents", counter!, { date: "2025-01-10", storageAllowed: true, recallAllowed: true });
    await repeated("encounters", patients + "/encounters", clinician!, { visitDate: "2025-01-10", data: { values: {}, diagnoses: [] } });
    await repeated("clinical_documents", patients + "/documents", clinician!, { name: "scan.pdf", category: "Other document", encounterId: null,
      content: Buffer.from("%PDF-1.4\nSynthetic\n%%EOF").toString("base64") });
    await repeated("appointment_slots", clinical + "/appointments/slots", counter!, { localStart: "2031-02-03T09:15", capacity: 1 });
    await repeated("branches", "/branches", owner!, { code: "RETRY-ONCE", name: "Retry once", address: "" });
    await repeated("products", "/products", owner!, { sku: "RETRY-ONCE", barcode: null, name: "Retry once", category: "Frames", variant: "", reorderPoint: 0 });
    await repeated("commission_rules", "/reports/performance/rules", owner!, { branchId: branch, name: "Retry once", effectiveOn: "2032-01-01", basisPoints: 100 });
    await repeated("diagnoses", "/clinical-admin/diagnoses", owner!, { name: "Retry once", active: true });
    const { result: employee } = await repeated("staff_records", "/staff-records", owner!, { employeeNo: "RETRY-ONCE", branchId: branch, staffId: null,
      profile: { name: "Retry Once", position: "Cashier", employment: "regular", hiredOn: "2024-03-01", birthDate: "1990-01-01", phone: "Demo",
        address: "Demo", emergencyContact: "Demo", gsisApplicable: false, licenseExpiresOn: "" } });
    await repeated("staff_documents", `/staff-records/${employee.id}/documents`, owner!, { name: "contract.pdf", kind: "contract",
      mime: "application/pdf", expiresOn: null, content: Buffer.from("%PDF-1.4\nSynthetic\n%%EOF").toString("base64") });
    await repeated("staff_notes", `/staff-records/${employee.id}/operations/notes`, owner!, { kind: "commendation", note: "Synthetic note" });

    const { rows: stored } = await pool.query("SELECT row_to_json(k)::text AS text FROM ops.request_keys k");
    assert(!stored.some(({ text }) => /Retry|Synthetic|1988/.test(text)), "Retry records hold no form contents");
  } finally {
    await app.close();
  }
  console.log("Repeated creates kept one patient, consent, checkup, document, slot, branch, item, commission rule, diagnosis and staff record.");
}
