import assert from "node:assert/strict";
import type pg from "pg";

type Method = "GET" | "POST" | "PUT" | "DELETE";
export type PatientSetup = { pool: pg.Pool; base: string; branches: { city: string; pavia: string };
  tokens: Record<"owner" | "clinician" | "cashier" | "remote", string>;
  send: (method: Method, path: string, token?: string, payload?: object) => PromiseLike<{ statusCode: number; body: string; headers: object; rawPayload: Buffer; json: () => any }> };

// Duplicate warnings, merges, guardians, consent, photos and the per-patient export, all on made-up people.
export async function verifyPatientRecords({ pool, base, branches, tokens, send }: PatientSetup) {
  const { owner, clinician, cashier, remote } = tokens;
  async function call(method: Method, path: string, token: string, payload?: object, status = 200) {
    const result = await send(method, path, token, payload);
    assert.equal(result.statusCode, status, method + " " + path + " " + result.body);
    return result.body ? result.json() : undefined;
  }
  const entry = { firstName: "Marité", lastName: "Peña Cruz", middleName: "", birthDate: "1984-03-09",
    profile: { mobile: "0917 555 0101", email: "", allergies: "Synthetic penicillin", diabetes: false, city: "Iloilo City" } };
  const kept = (await call("POST", base + "/patients", clinician, entry)).id;

  for (const [change, reason] of [
    [{ firstName: "Marite", lastName: "PENA-CRUZ" }, "Same name and date of birth"],
    [{ firstName: "Maria" }, "Similar name, same date of birth"],
    [{ firstName: "Peña Cruz", lastName: "Marité" }, "Similar name, same date of birth"],
    [{ birthDate: "1984-09-03" }, "Same name, day and month swapped"],
    [{ birthDate: "1980-01-01", profile: { mobile: "+63 917 555 0101" } }, "Same name and phone"],
  ] as const) {
    const { matches } = await call("POST", base + "/patients", clinician, { ...entry, ...change });
    assert.deepEqual(matches.map((row: { id: string; reason: string }) => [row.id, row.reason]), [[kept, reason]]);
  }
  await call("POST", base + "/patients", clinician, { ...entry, firstName: "Unalike", profile: {} });

  const copy = (await call("POST", base + "/patients", clinician, { ...entry, firstName: "Marites", acknowledgeDuplicate: true,
    profile: { mobile: "0917 555 0202", email: "marite@example.invalid", allergies: "Synthetic sulfa", diabetes: true, discountType: "pwd", discountId: "SYNTHETIC-7788" },
    consent: { date: "2024-05-01", storageAllowed: true, recallAllowed: true } })).id;
  await call("PUT", base + `/patients/${copy}/grants`, clinician, { receivingBranchId: branches.pavia, active: true, reason: "Synthetic care request" });
  const oldNumber = (await call("GET", base + `/patients/${copy}`, clinician)).patientNumber;
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]).toString("base64");
  const photo = await call("POST", base + `/patients/${copy}/documents`, clinician, { name: "face.png", category: "Profile photo", encounterId: null, content: png });
  const scan = await call("POST", base + `/patients/${copy}/documents`, clinician, { name: "old.png", category: "Old prescription", encounterId: null, content: png });

  const merge = base + `/patients/${copy}/merge`;
  await call("GET", merge + "/" + kept, cashier, undefined, 403);
  await call("GET", merge + "/" + copy, owner, undefined, 400);
  const stale = await call("GET", merge + "/" + kept, owner);
  await call("PUT", base + `/patients/${kept}`, clinician, { ...entry, profile: { ...entry.profile, sports: "Synthetic swimming" }, acknowledgeDuplicate: true });
  const merging = { targetId: kept, reason: "Synthetic duplicate", take: ["mobile"] };
  await call("POST", merge, clinician, { ...merging, seen: stale.seen }, 409);
  const preview = await call("GET", merge + "/" + kept, clinician);
  assert(!JSON.stringify(preview).includes("SYNTHETIC-7788"), "The preview shows only the end of an ID number");
  assert.equal(preview.source.counts.documents, 2);
  assert.equal(preview.newAccess.length, 1);
  const outcomes = Object.fromEntries(preview.fields.map((field: { key: string; outcome: string }) => [field.key, field.outcome]));
  assert.deepEqual(outcomes, { name: "kept", mobile: "kept", email: "added", discount: "added", diabetes: "added", allergies: "both" });
  await call("POST", merge, cashier, { ...merging, seen: preview.seen }, 403);
  const attempts = await Promise.all([1, 2].map(() => call("POST", merge, clinician, { ...merging, seen: preview.seen })));
  assert(attempts.every((result) => result.id === kept), "Trying a merge again returns the same record");

  const merged = await call("GET", base + `/patients/${copy}`, clinician);
  assert.equal(merged.id, kept);
  assert.equal(merged.firstName, "Marité");
  assert.deepEqual([merged.profile.mobile, merged.profile.email, merged.profile.diabetes, merged.profile.allergies, merged.profile.discountId, merged.profile.sports],
    ["0917 555 0202", "marite@example.invalid", true, "Synthetic penicillin; Synthetic sulfa", "SYNTHETIC-7788", "Synthetic swimming"]);
  assert.equal(merged.photoId, photo.id);
  assert.deepEqual((await call("POST", base + "/patients/search", cashier, { search: oldNumber })).rows.map((row: { id: string }) => row.id), [kept]);
  assert.equal((await call("GET", base + `/patients/${kept}/consents`, cashier))[0].recallAllowed, true, "Consent follows the merged record");
  await call("GET", `/clinical/${branches.pavia}/patients/${kept}`, remote);
  const [history] = await call("GET", base + `/patients/${kept}/merges`, owner);
  assert.deepEqual([history.patientNumber, history.reason, history.moved.documents], [oldNumber, "Synthetic duplicate", 2]);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM ops.patient_audit WHERE patient_id=$1 AND action='merged'", [kept])).rows[0].n, 1);
  // A new table that points at a patient has to be followed through merges and added to the export before it is listed here.
  const { rows: links } = await pool.query(`SELECT c.conrelid::regclass::text||'.'||a.attname AS link FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey) WHERE c.contype='f' AND c.confrelid='ops.patients'::regclass ORDER BY 1`);
  assert.deepEqual(links.map((row) => row.link), ["clinical_documents.patient_id", "counter_sales.patient_id", "counter_sales.referral_patient_id",
    "dispensing_handoffs.patient_id", "encounters.patient_id", "exam_drafts.patient_id", "optical_jobs.patient_id", "patient_audit.patient_id", "patient_consents.patient_id",
    "patient_grants.patient_id", "patient_relationships.patient_id", "patient_relationships.related_id", "patients.merged_into",
    "prescriptions.patient_id", "recalls.patient_id"].map((name) => "ops." + name));

  await call("POST", base + `/documents/${photo.id}/link`, cashier);
  await call("POST", base + `/documents/${scan.id}/link`, cashier, undefined, 403);
  await call("POST", base + `/documents/${scan.id}/link`, owner);
  assert.equal((await call("GET", base + `/patients/${kept}/documents`, owner)).length, 2);

  const year = new Date().getUTCFullYear() - 8;
  const child = { firstName: "Synthetic Child", lastName: "Peña Cruz", middleName: "", birthDate: year + "-06-15", profile: {} };
  const consent = { date: year + 7 + "-07-01", storageAllowed: true, recallAllowed: false };
  await call("POST", base + "/patients", clinician, { ...child, consent }, 400);
  const childId = (await call("POST", base + "/patients", clinician, { ...child, consent: { ...consent, givenBy: "Marité Peña Cruz", relation: "Mother" } })).id;
  assert.equal((await call("GET", base + `/patients/${childId}/consents`, clinician))[0].givenBy, "Marité Peña Cruz");
  assert.equal((await call("GET", base + `/patients/${childId}`, cashier)).needsGuardian, true);
  const link = { relation: "Mother", guardian: true, active: true, reason: "Synthetic document shown" };
  await call("PUT", base + `/patients/${kept}/family`, clinician, { ...link, relatedId: childId }, 400);
  await call("PUT", base + `/patients/${childId}/family`, clinician, { ...link, relatedId: kept });
  assert.equal((await call("GET", base + `/patients/${childId}`, cashier)).needsGuardian, false);

  await call("GET", base + `/patients/${kept}/export`, cashier, undefined, 403);
  const exported = await call("GET", base + `/patients/${kept}/export`, owner);
  assert.deepEqual([exported.profile.earlierNumbers, exported.documents.length, exported.consents.length], [[oldNumber], 2, 1]);
  const sheet = await send("GET", base + `/patients/${kept}/export?format=xlsx`, clinician);
  assert.equal(sheet.statusCode, 200, sheet.body);
  assert.equal(sheet.rawPayload.subarray(0, 2).toString(), "PK");
  const opened = await pool.query("SELECT detail->>'format' AS format FROM ops.patient_audit WHERE patient_id=$1 AND action='chart_export' ORDER BY created_at", [kept]);
  assert.deepEqual(opened.rows.map((row) => row.format), ["json", "xlsx"]);
}
