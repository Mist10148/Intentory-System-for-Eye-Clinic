import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { readAcuity } from "../src/api/ops/acuity.ts";
import { changedEntries, compareExams } from "../src/api/ops/compare-exams.ts";
import type { PatientSetup } from "./verify-patient-records.ts";

export function verifyAcuity() {
  for (const [entry, expected] of [["20/20", "20/20"], [" 20 / 40 -2 ", "20/40-2"], ["6/7.5", "6/7.5"], [".5", "0.5"], ["1.0", "1.0"], ["j1 +", "J1+"], ["n8", "N8"],
    ["0.4 m", "0.4M"], ["cf", "CF"], ["Counting fingers at 1 m", "CF 1 m"], ["CF 30cm", "CF 30 cm"], ["hand motion", "HM"], ["lp", "LP"], ["nlp", "NLP"],
    ["no light perception", "NLP"], ["f&f", "F&F"], ["csm", "CSM"]] as const) assert.equal(readAcuity(entry), expected, entry);
  for (const entry of ["20", "20/0", "0", "3.5", "good", "20/20/20", "CF far", "NLP 1 m", "-2.00"]) assert.equal(readAcuity(entry), null, entry);
  const exam = (values: Record<string, string>) => ({ data: { values, diagnoses: [] } });
  // Any two exams can be set side by side, and mixed notation still gives the true change.
  const [first] = compareExams([exam({ newODSphere: "-2.75", newODCylinder: "-0.50", newODAxis: "5" }), exam({ newODSphere: "-3.00", newODCylinder: "+0.50", newODAxis: "85" })], 0.5);
  assert.deepEqual(first!.map((field) => field.delta), [-0.25, 0, 10]);
  assert.deepEqual(changedEntries(exam({ notes: "New", advice: "Same" }).data, exam({ notes: "Old", advice: "Same" }).data), ["Remarks: Clinical notes"]);
}

export async function verifyExamRecords({ pool, base, branches, tokens, send }: PatientSetup) {
  const { owner, clinician, cashier, remote } = tokens;
  async function call(method: "GET" | "POST" | "PUT" | "DELETE", path: string, token?: string, payload?: object, status = 200) {
    const result = await send(method, path, token, payload);
    assert.equal(result.statusCode, status, method + " " + path + " " + result.body);
    return result.json();
  }
  const add = async (firstName: string, profile: object, consent = true) => (await call("POST", base + "/patients", clinician, { firstName, lastName: "Examrecord",
    middleName: "", birthDate: "1979-02-03", profile, acknowledgeDuplicate: true,
    ...(consent ? { consent: { date: "2024-01-05", storageAllowed: true, recallAllowed: true } } : {}) })).id as string;
  const patient = await add("Synthetic Draft", { mobile: "09170000031", contactMethod: "sms" });
  const path = base + `/patients/${patient}/exam-draft`;
  const typed = (complaint: string, more: object = {}) => ({ visitDate: "2024-05-06", reason: "", version: null,
    data: { values: { visitType: "New exam", complaint, newODSphere: "-1.2", ...more }, diagnoses: [] } });

  assert.equal((await call("GET", path, clinician)).draft, null);
  await call("PUT", path, cashier, typed("Not allowed"), 403);
  await call("PUT", path, clinician, typed("Half typed"));
  // Unfinished values are kept as typed. They are checked when the exam is saved.
  await call("PUT", path, clinician, typed("Half typed again"));
  const kept = (await call("GET", path, clinician)).draft;
  assert.deepEqual([kept.content.data.values.complaint, kept.content.data.values.newODSphere, kept.outdated], ["Half typed again", "-1.2", false]);
  await call("GET", path, remote, undefined, 403);
  assert.equal((await call("GET", base + `/patients/${patient}/encounters`, clinician)).visits.length, 0, "A kept entry is not an exam");
  const save = (values: object) => ({ visitDate: "2024-05-06", data: { values: { visitType: "New exam", newODSphere: "-1.25", newOSSphere: "PL", followUp: "12", ...values }, diagnoses: [] } });
  await call("POST", base + `/patients/${patient}/encounters`, clinician, save({ vaDistanceUnaidedOD: "pretty good" }), 400);
  const exam = await call("POST", base + `/patients/${patient}/encounters`, clinician, save({ vaDistanceUnaidedOD: "counting fingers 1 m", vaDistanceUnaidedOS: "nlp" }));
  assert.equal((await call("GET", path, clinician)).draft, null, "Saving the exam clears the kept entry");
  const visit = base + `/encounters/${exam.id}`;
  const recorded = (await call("GET", visit, clinician)).history[0].data.values;
  assert.deepEqual([recorded.vaDistanceUnaidedOD, recorded.vaDistanceUnaidedOS], ["CF 1 m", "NLP"]);
  const editing = path + "?exam=" + exam.id;
  await call("PUT", editing, clinician, typed("No version"), 400);
  await call("PUT", editing, clinician, { ...typed("Correction"), version: 1 });
  await call("PUT", visit, clinician, { ...save({ complaint: "From another tab" }), version: 1, reason: "" });
  assert.equal((await call("GET", editing, clinician)).draft, null);
  await call("PUT", editing, clinician, { ...typed("Older correction"), version: 1 });
  assert.equal((await call("GET", editing, clinician)).draft.outdated, true, "An entry typed on an older version says so");
  await call("DELETE", editing, clinician);
  assert.equal((await call("GET", editing, clinician)).draft, null);
  await call("POST", visit + "/finalize", clinician, { version: 2, validUntil: "2024-06-01" });

  // Reminders: due soon or expired, agreed to reminders, and only once for each due date.
  const silent = await add("Synthetic Silent", { mobile: "09170000032", contactMethod: "sms" }, false);
  const quiet = await call("POST", base + `/patients/${silent}/encounters`, clinician, save({}));
  await call("POST", base + `/encounters/${quiet.id}/finalize`, clinician, { version: 1, validUntil: "2024-06-01" });
  await call("GET", base + "/recalls", cashier, undefined, 403);
  const listed = async (show: string) => (await call("GET", base + "/recalls?show=" + show, clinician)).rows as { id: string; channel: string | null; missing: string; expired: boolean }[];
  const waiting = await listed("todo");
  const row = waiting.find((item) => item.id === patient)!, blocked = waiting.find((item) => item.id === silent)!;
  assert.deepEqual([row.channel, row.expired, blocked.channel, blocked.missing], ["sms", true, null, "consent"]);
  assert.deepEqual(await call("POST", base + "/recalls", clinician, { patients: [silent, patient] }), { queued: 1, skipped: 1 });
  assert.deepEqual(await call("POST", base + "/recalls", clinician, { patients: [patient] }), { queued: 0, skipped: 1 });
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM ops.recalls WHERE patient_id=ANY($1::uuid[])", [[patient, silent]])).rows[0].n, 1);
  assert((await listed("sent")).some((item) => item.id === patient) && !(await listed("todo")).some((item) => item.id === patient));

  // Appointments: a day of times, one number cannot take them all, and a cancelled place opens again.
  const day = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  const slots = base + "/appointments/slots", start = { localStart: day + "T09:00", capacity: 1 };
  await call("POST", slots, cashier, { ...start, until: "08:00", minutes: 30 }, 400);
  await call("POST", slots, cashier, { ...start, until: "10:00" }, 400);
  assert.equal((await call("POST", slots, cashier, { ...start, until: "11:15", minutes: 30 })).added, 4, "The last time finishes before closing");
  await call("POST", slots, cashier, start, 409);
  const open = async () => ((await call("GET", "/public/appointments/slots?branchId=" + branches.city)) as { id: string; startsAt: string }[])
    .filter((slot) => slot.startsAt.startsWith(day));
  const times = await open();
  assert.equal(times.length, 4);
  const book = (slotId: string, status = 200) => call("POST", "/public/appointments", undefined, { slotId, requestKey: randomUUID(), name: "Synthetic Family", phone: "0917 000 0044" }, status);
  const held = await Promise.all(times.map((slot) => send("POST", "/public/appointments", undefined, { slotId: slot.id, requestKey: randomUUID(), name: "Synthetic Family", phone: "0917-000-0044" })));
  assert.deepEqual(held.map((result) => result.statusCode).sort(), [200, 200, 200, 409], "One number can hold three times");
  const booking = held.find((result) => result.statusCode === 200)!.json();
  const cancel = base + `/appointments/${booking.id}/cancel`;
  await call("POST", `/clinical/${branches.pavia}/appointments/${booking.id}/cancel`, remote, { reason: "Wrong branch" }, 404);
  await call("POST", cancel, owner, { reason: "Not assigned" }, 403);
  await call("POST", cancel, cashier, { reason: "Synthetic change of plans" });
  await call("POST", cancel, cashier, { reason: "Second try" });
  assert.equal((await pool.query("SELECT cancel_reason AS reason FROM ops.appointments WHERE id=$1", [booking.id])).rows[0].reason, "Synthetic change of plans");
  const freed = await open();
  assert.equal(freed.length, 2);
  await call("PUT", slots + "/" + freed[0]!.id, cashier, { closed: true });
  await book(freed[0]!.id, 409);
  await book(freed[1]!.id);
  assert.equal((await open()).length, 0);
  // Leave no open times behind for the checks that follow.
  await pool.query("UPDATE ops.appointment_slots SET closed_at=now() WHERE id=ANY($1::uuid[])", [times.map((slot) => slot.id)]);
}
