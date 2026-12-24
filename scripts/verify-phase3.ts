import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { buildApp } from "../src/api/app.ts";
import { verifyPrescriptionValues } from "./verify-prescription-values.ts";
import { examSections, type ExamValues } from "../src/api/ops/exam-fields.ts";

import { verifyExamRecords, verifyAcuity } from "./verify-exam-records.ts";
import { verifyPatientRecords } from "./verify-patient-records.ts";

export async function verifyPhase3(connectionString: string) {
  verifyPrescriptionValues();
  verifyAcuity();
  const pool = new pg.Pool({ connectionString });
  const app = buildApp(pool, undefined, { mode: "demo" });
  function call(method: "GET" | "POST" | "PUT" | "DELETE", path: string, token?: string, payload?: object) {
    return app.inject({ method, url: "/api" + path, headers: token ? { authorization: `Bearer ${token}` } : {}, payload });
  }
  async function expect(response: ReturnType<typeof call>, status = 200) {
    const result = await response;
    assert.equal(result.statusCode, status, result.body);
    return result.body ? result.json() : undefined;
  }
  async function login(name: string) {
    const users = await expect(call("GET", "/auth/demo-users"));
    const { id } = users.find((user: { name: string }) => user.name === name);
    return (await expect(call("POST", "/auth/demo-session", undefined, { staffId: id }), 201)).token as string;
  }
  try {
    const owner = await login("Demo Owner");
    const clinician = await login("Demo Optometrist");
    const cashier = await login("Demo Cashier");
    const stock = await login("Demo Counter Staff");
    const branches = await expect(call("GET", "/branches", owner));
    const city = branches.find((item: { code: string }) => item.code === "ILOILO-CITY-DEMO").id;
    const pavia = branches.find((item: { code: string }) => item.code === "PAVIA-DEMO").id;
    const created = await pool.query("INSERT INTO ops.staff (provider,subject,name) VALUES ('demo','phase3-clinician','Pavia Clinician') RETURNING id");
    await expect(call("PUT", `/branches/${pavia}/memberships`, owner, { staffId: created.rows[0].id, role: "optometrist" }), 204);
    const alternate = await login("Pavia Clinician");
    const base = `/clinical/${city}`;
    const remote = `/clinical/${pavia}`;
    const profile = { firstName: "Synthetic", middleName: "P", lastName: "Patient", birthDate: "2000-05-12",
      profile: { sex: "Female", civilStatus: "Single", mobile: "09170000000", email: "patient@example.invalid",
        street: "Sample Street", barangay: "Sample Barangay", city: "Iloilo", province: "Iloilo",
        contactMethod: "email", referral: "Walk-in", emergencyName: "Synthetic Guardian", emergencyPhone: "09170000001",
        discountType: "pwd", discountId: "SYNTHETIC-ID", discountExpiry: "2090-01-01",
        occupation: "Student", employer: "Synthetic school", screenHours: 2.5, nightDriving: false, sports: "Tennis",
        currentCorrection: "Glasses", diabetes: false, hypertension: false, allergies: "Synthetic notes", medicines: "None",
        eyeSurgery: "None", familyEyeHistory: "None", notes: "Clinical example" } };
    const searchPath = "/patients/search";
    const search = async (prefix: string, token: string, value: string) => (await expect(call("POST", prefix + searchPath, token, { search: value }))).rows;
    await expect(call("POST", base + searchPath, stock, { search: "" }));
    await expect(call("POST", base + "/patients", cashier, profile), 403);
    const { id } = await expect(call("POST", base + "/patients", clinician, profile));
    const patientPath = `/patients/${id}`;
    const card = await expect(call("GET", base + patientPath, clinician));
    assert.deepEqual(card.profile, profile.profile);
    assert(card.age > 18);
    for (const key of ["Synthetic Patient", card.patientNumber, profile.birthDate, "0917 000 0000", "+63 917-000-0000"]) {
      assert.equal((await search(base, clinician, key))[0].id, id);
    }
    const minimal = await expect(call("GET", base + patientPath, cashier));
    assert.equal(minimal.discountEligibility, "pwd");
    assert(!("notes" in minimal.profile) && !("discountId" in minimal.profile));
    await expect(call("GET", base + patientPath + "/export", cashier), 403);
    // The owner reads any branch's patients and may fix contact details, but cannot write clinical facts.
    const counted = await expect(call("POST", base + searchPath, owner, { search: "" }));
    assert(counted.registered >= counted.total && counted.total >= 1 && counted.pageSize === 25);
    const ownerCard = await expect(call("GET", base + patientPath, owner));
    assert(ownerCard.clinical && !ownerCard.signs && ownerCard.profile.notes === "Clinical example" && !("discountId" in ownerCard.profile));
    const { rowCount: ownerViews } = await pool.query(
      "SELECT 1 FROM ops.patient_audit a JOIN ops.staff s ON s.id=a.actor_id WHERE a.patient_id=$1 AND s.owner AND a.action='chart_view'", [id]);
    assert.equal(ownerViews, 1, "Every owner view is logged");
    await expect(call("PUT", base + patientPath, owner, { ...profile, acknowledgeDuplicate: true }), 403);
    await expect(call("PUT", base + patientPath, owner, { ...profile, acknowledgeDuplicate: true, profile: { deskNotes: "Prefers light frames" } }));
    assert.equal((await expect(call("GET", base + patientPath, cashier))).profile.deskNotes, "Prefers light frames");
    await expect(call("PUT", base + patientPath, clinician, { ...profile, acknowledgeDuplicate: true, profile: { mobile: "call me" } }), 400);
    await expect(call("PUT", base + patientPath, clinician, { ...profile, acknowledgeDuplicate: true, profile: { email: "nobody" } }), 400);
    await expect(call("GET", base + patientPath + "/encounters", owner));
    await expect(call("POST", base + patientPath + "/encounters", owner, { visitDate: "2024-02-01", data: { values: {}, diagnoses: [] } }), 403);
    await expect(call("GET", base + patientPath + "/encounters", cashier), 403);
    assert.equal((await search(remote, alternate, card.patientNumber)).length, 0);
    await expect(call("GET", remote + patientPath, alternate), 404);
    const grant = { receivingBranchId: pavia, active: true, reason: "Synthetic care request" };
    await expect(call("PUT", base + patientPath + "/grants", clinician, grant));
    assert.equal((await search(remote, alternate, card.patientNumber))[0].id, id);
    assert.equal((await expect(call("GET", remote + patientPath, alternate))).id, id);
    await expect(call("PUT", remote + patientPath + "/grants", alternate, { ...grant, receivingBranchId: city }), 403);
    await expect(call("PUT", base + patientPath + "/grants", clinician, { ...grant, active: false }));
    await expect(call("GET", remote + patientPath, alternate), 404);
    assert.equal((await search(remote, alternate, profile.birthDate)).length, 0);
    const grants = await expect(call("GET", base + patientPath + "/grants", clinician));
    assert.equal(grants.history.length, 2);

    const consent = { date: "2024-01-01", storageAllowed: true, recallAllowed: true };
    await expect(call("POST", base + patientPath + "/consents", clinician, consent));
    assert.deepEqual((await expect(call("GET", base + patientPath + "/consents", cashier)))[0], { ...consent, givenBy: "", relation: "" });
    const duplicate = await expect(call("POST", base + "/patients", clinician, profile));
    assert.equal(duplicate.matches[0].id, id);
    const extra = await expect(call("POST", base + "/patients", clinician, { ...profile, acknowledgeDuplicate: true }));
    const guardian = await expect(call("POST", base + "/patients", clinician, { ...profile, firstName: "Guardian", lastName: "Example" }));
    for (const firstName of ["Child One", "Child Two", "Unrelated Child"]) {
      const child = await expect(call("POST", base + "/patients", clinician, {
        ...profile, firstName, birthDate: "2018-01-01", acknowledgeDuplicate: true,
      }));
      if (firstName !== "Unrelated Child") {
        await expect(call("PUT", base + `/patients/${child.id}/family`, clinician, {
          relatedId: guardian.id, relation: "Parent", guardian: true, active: true, reason: "Verified synthetic authority",
        }));
      }
    }
    const children = await expect(call("GET", base + `/patients/${guardian.id}/family`, clinician));
    assert.equal(children.length, 2);
    assert(children.every((row: { guardian: boolean }) => row.guardian));
    await expect(call("GET", remote + `/patients/${guardian.id}/family`, alternate), 404);

    const diagnoses = await expect(call("GET", base + "/diagnoses", clinician));
    assert.equal(diagnoses.length, 15);
    const myopia = diagnoses.find((item: { name: string }) => item.name === "Myopia");
    const values: ExamValues = Object.fromEntries(examSections.flatMap((section) => section.fields).map((field) => [field.key,
      field.kind === "diopter" ? "-0.50" : field.kind === "axis" ? "90" : field.kind === "select" ? field.choices![0]
        : field.kind === "number" ? "31.5" : field.kind === "acuity" ? "6/9" : field.kind === "check" ? true : "Synthetic finding",
    ]));
    delete values.newTotalPd;
    const exam = { values, diagnoses: [{ diagnosisId: myopia.id, eye: "OD", notes: "" },
      { diagnosisId: diagnoses[0].id, eye: "OS", notes: "Synthetic" }, { diagnosisId: null, eye: "OU", notes: "Synthetic both eyes" }] };
    await expect(call("POST", base + patientPath + "/encounters", clinician, {
      visitDate: "2024-02-01", data: { ...exam, values: { ...values, newODAxis: "181" } },
    }), 400);
    const visits = [];
    for (const [visitDate, sphere] of [["2024-02-01", "-2.25"], ["2024-03-01", "-2.50"], ["2024-04-01", "-3.00"]]) {
      const visit = await expect(call("POST", base + `/patients/${visits.length === 0 ? extra.id : id}/encounters`, clinician, {
        visitDate, data: { ...exam, values: { ...values, newODSphere: sphere } },
      }));
      await expect(call("POST", base + `/encounters/${visit.id}/finalize`, clinician, { version: 1 }));
      visits.push(visit.id);
    }
    const merge = base + `/patients/${extra.id}/merge`;
    const { seen } = await expect(call("GET", merge + "/" + id, clinician));
    await expect(call("POST", merge, clinician, { targetId: id, reason: "Synthetic duplicate", seen }));
    await verifyPatientRecords({ pool, base, branches: { city, pavia }, send: call, tokens: { owner, clinician, cashier, remote: alternate } });
    assert.equal((await expect(call("GET", base + `/patients/${extra.id}`, cashier))).id, id);
    const checkups = await expect(call("GET", base + patientPath + "/encounters", clinician));
    assert.equal(checkups.visits.length, 3);
    assert.equal(checkups.comparisons[0].find((field: { key: string }) => field.key === "newODSphere").highlight, true);
    assert.equal(checkups.comparisons[1].find((field: { key: string }) => field.key === "newODSphere").delta, -0.25);
    await expect(call("PUT", base + "/comparison-threshold", clinician, { threshold: 0.75 }));
    assert.equal((await expect(call("GET", base + patientPath + "/encounters", clinician))).comparisons[0]
      .find((field: { key: string }) => field.key === "newODSphere").highlight, false);

    const visit = base + `/encounters/${visits[2]}`;
    const validity = { version: 1, validUntil: "2090-01-01" };
    await expect(call("POST", visit + "/prescriptions", owner, validity), 403);
    const firstRx = await expect(call("POST", visit + "/prescriptions", clinician, validity));
    assert.deepEqual(await expect(call("POST", visit + "/prescriptions", clinician, validity)), firstRx);
    const slipPath = `/prescriptions/${firstRx.id}/print`;
    const counterCard = await expect(call("GET", base + patientPath, cashier));
    assert.equal(counterCard.prescription.snapshot.newODSphere, "-3.00", "Counter staff see the current lens values");
    assert(counterCard.visits.length > 0 && !/Synthetic finding|Myopia/.test(JSON.stringify([counterCard.visits, Object.keys(counterCard.prescription.snapshot).filter((key) => !key.startsWith("new"))])));
    await expect(call("GET", base + slipPath, owner));
    await expect(call("GET", base + slipPath, cashier), 403);
    const slip = await expect(call("GET", base + slipPath, clinician));
    assert.equal(slip.issuerName, "Demo Optometrist");
    assert.equal(slip.issuerLicense, "SYNTHETIC-OPT-01");
    assert.equal(slip.snapshot.newODSphere, "-3.00");
    await expect(call("PUT", `/clinical-admin/diagnoses/${myopia.id}`, owner, { name: "Myopia revised catalog name", active: false }));
    // The expired list and the dashboard count the newest prescription only.
    const expiredCount = async () => (await expect(call("POST", base + searchPath, clinician, { search: "", expired: true }))).total;
    const beforeExpiry = await expiredCount();
    await pool.query("ALTER TABLE ops.prescriptions DISABLE TRIGGER USER");
    await pool.query("UPDATE ops.prescriptions SET valid_until='2024-05-01' WHERE id=$1", [firstRx.id]);
    assert.equal(await expiredCount(), beforeExpiry + 1);
    const summary = await expect(call("GET", "/reports/dashboard?branches=" + city, owner));
    assert.equal(summary.expired.reduce((sum: number, row: { count: number }) => sum + row.count, 0), beforeExpiry + 1);
    await pool.query("UPDATE ops.prescriptions SET valid_until='2090-01-01' WHERE id=$1", [firstRx.id]);
    await pool.query("ALTER TABLE ops.prescriptions ENABLE TRIGGER USER");
    assert.equal(await expiredCount(), beforeExpiry);
    await expect(call("PUT", visit, clinician, {
      visitDate: "2024-04-01", version: 1, reason: "Synthetic amendment",
      data: { ...exam, values: { ...values, newODSphere: "-3.25" } },
    }));
    const history = await expect(call("GET", visit, clinician));
    assert.equal(history.history[0].data.diagnoses[0].name, "Myopia");
    assert.equal(history.history[0].reason, "Synthetic amendment");
    assert.equal(history.history[1].data.values.newODSphere, "-3.00");
    const newRx = await expect(call("POST", visit + "/prescriptions", clinician, { ...validity, version: 2 }));
    await assert.rejects(pool.query("UPDATE ops.prescriptions SET issuer_name='Changed' WHERE id=$1", [newRx.id]), /immutable/);
    assert.equal((await expect(call("GET", base + slipPath, clinician))).snapshot.newODSphere, "-3.00");
    await expect(call("POST", base + `/prescriptions/${firstRx.id}/handoff`, clinician), 409);
    const handoff = await expect(call("POST", base + `/prescriptions/${newRx.id}/handoff`, clinician));
    const sent = await expect(call("GET", base + "/handoffs", cashier));
    assert.deepEqual([sent.rows[0].id, sent.rows[0].patientId], [handoff.id, id]);
    // A prescription sent long ago, or replaced by a newer one, no longer waits at the counter.
    const waits = async () => (await expect(call("GET", base + "/handoffs", cashier))).rows.some((row: { id: string }) => row.id === handoff.id);
    await pool.query("UPDATE ops.dispensing_handoffs SET created_at=now()-interval '15 days' WHERE id=$1", [handoff.id]);
    assert.equal(await waits(), false);
    await pool.query("UPDATE ops.dispensing_handoffs SET created_at=now() WHERE id=$1", [handoff.id]);
    assert.equal(await waits(), true);
    assert.equal((await expect(call("GET", remote + "/handoffs", alternate))).total, 0);
    const counter = await expect(call("GET", base + `/handoffs/${handoff.id}`, cashier));
    assert.equal(counter.patientId, id);
    assert.equal(counter.prescriptionId, newRx.id);
    assert.deepEqual(Object.keys(counter.snapshot).filter((field) => !/^new(OD|OS|PD|Lens)/i.test(field)), []);
    await expect(call("GET", remote + `/handoffs/${handoff.id}`, alternate), 404);

    // Plano, a blank cylinder and a plus-cylinder rewrite of the same lens.
    const plano = await expect(call("POST", base + "/patients", clinician, { firstName: "Plano", lastName: "Notation", middleName: "",
      birthDate: "1984-02-03", profile: {} }));
    async function planoVisit(visitDate: string, entries: ExamValues) {
      const created = await expect(call("POST", base + `/patients/${plano.id}/encounters`, clinician, { visitDate, data: { diagnoses: [],
        values: { visitType: "New exam", newODSphere: "PL", newOSSphere: "PL", followUp: "12", ...entries } } }));
      await expect(call("POST", base + `/encounters/${created.id}/finalize`, clinician, { version: 1 }));
      return base + `/encounters/${created.id}/prescriptions`;
    }
    const sphereOnly = await expect(call("POST", await planoVisit("2024-01-05", { newODSphere: "+1.00", newODCylinder: "-2.00", newODAxis: "180" }), clinician, validity));
    assert.equal((await expect(call("GET", base + `/prescriptions/${sphereOnly.id}/print`, clinician))).snapshot.newOSSphere, "PL", "The entry is kept as written");
    await expect(call("POST", await planoVisit("2024-02-05", { newOSAxis: "90" }), clinician, validity), 400);
    // Signing with a validity date issues the prescription too, or does neither.
    async function signTogether(entries: ExamValues, status = 200) {
      const created = await expect(call("POST", base + `/patients/${plano.id}/encounters`, clinician, { visitDate: "2023-06-05", data: { diagnoses: [],
        values: { visitType: "New exam", newODSphere: "PL", followUp: "12", ...entries } } }));
      const result = await expect(call("POST", base + `/encounters/${created.id}/finalize`, clinician, { version: 1, ...validity }), status);
      return { result, visit: await expect(call("GET", base + `/encounters/${created.id}`, clinician)) };
    }
    const together = await signTogether({ newOSSphere: "PL" });
    assert(together.result.prescriptionId);
    assert.equal(together.visit.status, "finalized");
    assert.equal((await signTogether({}, 400)).visit.status, "draft", "A missing eye leaves the exam unsigned");
    await planoVisit("2024-03-05", { newODSphere: "-1.00", newODCylinder: "+2.00", newODAxis: "90" });
    await planoVisit("2024-04-05", { newODSphere: "\u22121.00", newODCylinder: "+2.00", newODAxis: "90" });
    const notation = (await expect(call("GET", base + `/patients/${plano.id}/encounters`, clinician))).comparisons;
    const change = (visit: number, key: string) => notation[visit].find((field: { key: string }) => field.key === key);
    assert.deepEqual(["Sphere", "Cylinder", "Axis"].map((part) => change(0, "newOD" + part).delta), [0, 0, 0]);
    assert.equal(change(0, "newODSphere").current, "-1.00");
    await expect(call("POST", base + `/patients/${plano.id}/encounters`, clinician,
      { visitDate: "2024-05-05", data: { diagnoses: [], values: { newODSphere: "DS" } } }), 400);

    const attached = await expect(call("POST", base + patientPath + "/documents", clinician, {
      category: "Old prescription", name: "synthetic.pdf", encounterId: visits[2],
      content: Buffer.from("%PDF-1.4\n% Synthetic test").toString("base64"),
    }));
    const download = base + `/documents/${attached.id}/link`;
    await expect(call("POST", download, cashier), 403);
    await expect(call("POST", remote + `/documents/${attached.id}/link`, alternate), 404);
    const response = await call("GET", (await expect(call("POST", download, clinician))).url);
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /^%PDF-/);
    assert.equal(response.headers["x-content-type-options"], "nosniff");
    const exported = await expect(call("GET", base + patientPath + "/export", clinician));
    assert.equal(exported.prescriptions.length, 2);
    assert.equal(exported.visits.length, 4);

    const recallPath = base + patientPath + "/recalls";
    const recall = await expect(call("POST", recallPath, clinician));
    assert.deepEqual(await expect(call("POST", recallPath, clinician)), recall);
    const delivery = base + `/recalls/${recall.id}/deliver`;
    assert.equal((await expect(call("POST", delivery, clinician, { simulateFailure: true }))).status, "failed");
    assert.equal((await expect(call("POST", delivery, clinician, { simulateFailure: false }))).status, "delivered");
    assert.equal((await expect(call("POST", delivery, clinician, { simulateFailure: false }))).status, "delivered");
    assert.equal((await expect(call("GET", recallPath, clinician))).recalls[0].events.length, 3);
    await expect(call("POST", base + patientPath + "/consents", clinician, { ...consent, recallAllowed: false }));
    await expect(call("POST", recallPath, clinician), 409);

    await verifyExamRecords({ pool, base, branches: { city, pavia }, send: call, tokens: { owner, clinician, cashier, remote: alternate } });

    const future = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);
    const slot = await expect(call("POST", base + "/appointments/slots", cashier, { localStart: future + "T10:30", capacity: 1 }));
    await expect(call("GET", remote + "/appointments", cashier), 403);
    const available = await expect(call("GET", "/public/appointments/slots"));
    assert.equal(available[0].id, slot.id);
    const booking = { slotId: slot.id, name: "Synthetic Booking", phone: "09170000002" };
    const bookings = await Promise.all([randomUUID(), randomUUID()].map(async (requestKey) => ({
      requestKey, response: await call("POST", "/public/appointments", undefined, { ...booking, requestKey }),
    })));
    assert.deepEqual(bookings.map((attempt) => attempt.response.statusCode).sort(), [200, 409]);
    const success = bookings.find((attempt) => attempt.response.statusCode === 200)!;
    assert.deepEqual(await expect(call("POST", "/public/appointments", undefined, { ...booking, requestKey: success.requestKey })), success.response.json());
    assert.equal((await expect(call("GET", base + "/appointments", clinician)))[0].bookings.length, 1);
    assert.equal((await expect(call("GET", "/public/appointments/slots"))).length, 0);
    console.log("Phase 3 access, profiles, exam history, prescription handoff, documents, recall and booking checks passed.");
    return { patientId: id, documentId: attached.id, prescriptionId: newRx.id, branchId: city, otherBranchId: pavia };
  } finally { await app.close(); }
}
