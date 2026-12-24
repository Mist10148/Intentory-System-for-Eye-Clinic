import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { buildApp } from "../src/api/app.ts";

export async function verifyPhase4(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  const app = buildApp(pool, undefined, { mode: "demo" });
  type Method = "GET" | "POST" | "PUT";
  const send = (method: Method, path: string, token?: string, payload?: object) => app.inject({
    method, url: "/api" + path, payload, headers: token ? { authorization: "Bearer " + token } : {},
  });
  async function check(result: ReturnType<typeof send>, status = 200) {
    const response = await result;
    assert.equal(response.statusCode, status, response.body);
    return response.body ? response.json() : undefined;
  }
  async function login(name: string) {
    const users = await check(send("GET", "/auth/demo-users"));
    const row = users.find((candidate: { name: string }) => candidate.name === name);
    assert(row, name);
    return (await check(send("POST", "/auth/demo-session", undefined, { staffId: row.id }), 201)).token as string;
  }
  const key = () => ({ requestKey: randomUUID() });
  try {
    const owner = await login("Demo Owner");
    const clinician = await login("Demo Optometrist");
    const stock = await login("Demo Counter Staff");
    const branches = await check(send("GET", "/branches", owner));
    const city = branches.find((branch: { code: string }) => branch.code === "ILOILO-CITY-DEMO").id as string;
    const pavia = branches.find((branch: { code: string }) => branch.code === "PAVIA-DEMO").id as string;
    async function staff(name: string, branch: string, role: string) {
      const { rows: [staff] } = await pool.query(
        "INSERT INTO ops.staff (provider,subject,name) VALUES ('demo',$1,$2) RETURNING id", [randomUUID(), name]);
      await check(send("PUT", "/branches/" + branch + "/memberships", owner, { staffId: staff.id, role }), 204);
      return login(name);
    }
    const cashier = await staff("Phase 4 Cashier", city, "counter");
    const dispensing = await staff("Phase 4 Dispensing", city, "counter");
    const remote = await staff("Phase 4 Pavia Counter", pavia, "counter");
    const path = "/counter/" + city;
    const clinical = "/clinical/" + city;
    const operations = "/operations/" + city;
    await check(send("GET", path + "/jobs", remote), 403);
    await check(send("GET", path + "/sales", remote), 403);
    await check(send("POST", clinical + "/patients/search", owner, { search: "Phase" }));
    const makePatient = (firstName: string, birthDate = "1990-05-16", profile = {}) =>
      check(send("POST", clinical + "/patients", clinician, { firstName, lastName: "Phase Four", middleName: "", birthDate, profile }));
    const patient = await makePatient("Primary", "1990-05-15", {
      discountType: "pwd", discountId: "PHASE4-SYNTHETIC", discountExpiry: "2090-01-01",
    });
    const other = await makePatient("Other");
    const child = await makePatient("Child", "2022-09-03");
    const visit = await check(send("POST", clinical + "/patients/" + patient.id + "/encounters", clinician, {
      visitDate: "2025-01-10", data: { values: { visitType: "New exam", newODSphere: "-2.50", newOSSphere: "-2.25", newODCylinder: "-0.50",
        newOSCylinder: "-0.50", newODAxis: "90", newOSAxis: "85", newODPd: "31", newOSPd: "31.5", followUp: "12" }, diagnoses: [] },
    }));
    const visitPath = clinical + "/encounters/" + visit.id;
    await check(send("POST", visitPath + "/finalize", clinician, { version: 1 }));
    const rx = await check(send("POST", visitPath + "/prescriptions", clinician, { version: 1, validUntil: "2090-01-01" }));
    const handoff = await check(send("POST", clinical + "/prescriptions/" + rx.id + "/handoff", clinician));
    const shift = await check(send("POST", operations + "/shifts", cashier, { ...key(), openingCash: 20000 }));
    const beforeClose = await check(send("GET", path + "/shifts", cashier));
    assert.equal(beforeClose.find((row: { id: string }) => row.id === shift.id).expected, null);
    await check(send("GET", path + "/shifts/" + shift.id + "/payments", owner), 404);
    const catalog = (await check(send("GET", operations + "/checkout", cashier))).products;
    const frame = catalog.find((item: { category: string }) => item.category === "Frames");
    const lens = catalog.find((item: { category: string }) => item.category === "Lenses");
    await check(send("POST", "/inventory/adjustments", stock, {
      ...key(), branchId: city, productId: frame.id, kind: "receipt", quantity: 6,
      reason: "Synthetic Phase 4 acceptance stock", reference: "PHASE4-SYNTHETIC",
    }));
    const getPosition = async (id: string) => (await pool.query<{ onHand: number; reserved: number }>(
      'SELECT on_hand::int AS "onHand",reserved::int AS reserved FROM ops.position_balances WHERE branch_id=$1 AND product_id=$2',
      [city, id])).rows[0]!;
    const originalFrame = await getPosition(frame.id);
    const originalLens = await getPosition(lens.id);
    const cash = (amount: number) => ({ tender: "cash", amount, received: amount, reference: "" });
    const lines = [{ productId: frame.id, quantity: 1, unitPrice: frame.unitPrice, reserved: false },
      { productId: lens.id, quantity: 1, unitPrice: lens.unitPrice, reserved: true }];
    const movementReport = () => check(send("GET", "/reports/dashboard?branches=" + city, owner));
    async function issuedUnits(productId: string) {
      const report = await movementReport();
      const issue = report.movement.issued.find((row: { productId: string }) => row.productId === productId);
      return issue?.units ?? 0;
    }
    const frameBefore = await issuedUnits(frame.id);
    const lensBefore = await issuedUnits(lens.id);
    const subject = { patientId: patient.id, handoffId: handoff.id, referralPatientId: null, discount: "none" };
    const job = { lab: "Synthetic lab", supplier: "Synthetic supplier", promisedOn: "2030-02-02", instructions: "Synthetic job" };
    const purchase = { ...key(), ...subject, shiftId: shift.id, lines, job, payment: cash(frame.unitPrice + lens.unitPrice / 2),
      expectedTotal: frame.unitPrice + lens.unitPrice, accountId: null, guaranteeReference: "", externalReference: "" };
    await check(send("POST", path + "/sales", clinician, purchase), 403);
    await check(send("POST", path + "/sales", cashier, { ...purchase, patientId: other.id }), 409);
    await check(send("POST", path + "/sales", cashier, { ...purchase, handoffId: randomUUID() }), 404);
    await check(send("POST", path + "/sales", cashier, { ...purchase, expectedTotal: 1 }), 409);
    const [first, retry] = await Promise.all([
      check(send("POST", path + "/sales", cashier, purchase)),
      check(send("POST", path + "/sales", cashier, purchase)),
    ]);
    assert.deepEqual(retry, first);
    await check(send("POST", path + "/sales", cashier, { ...purchase, externalReference: "Changed" }), 409);
    assert.equal(first.balance, lens.unitPrice / 2);
    assert.deepEqual(await getPosition(frame.id), { ...originalFrame, onHand: originalFrame.onHand - 1 });
    assert.deepEqual(await getPosition(lens.id), { ...originalLens, reserved: originalLens.reserved + 1 });
    assert.equal(await issuedUnits(frame.id), frameBefore + 1);
    assert.equal(await issuedUnits(lens.id), lensBefore);
    const detail = path + "/jobs/" + first.job.id;
    const sale = path + "/sales/" + first.id;
    const jobForDispensing = await check(send("GET", detail, dispensing));
    assert.equal(jobForDispensing.rx.newODSphere, "-2.50");
    assert.equal((await check(send("GET", detail, owner))).rx, undefined);
    assert.equal((await check(send("GET", detail, owner))).patientName, undefined);
    assert.equal((await check(send("GET", detail, cashier))).rx.newODSphere, "-2.50");
    await check(send("GET", detail, remote), 403);
    const stored = await pool.query("SELECT patient_id,prescription_id FROM ops.counter_sales WHERE id=$1", [first.id]);
    assert.equal(stored.rows[0].patient_id, patient.id);
    assert.equal(stored.rows[0].prescription_id, rx.id);
    const action = (name: string, version: number, reason = "") =>
      ({ ...key(), action: name, version, reason, shiftId: null, payment: null });
    const actionPath = detail + "/actions";
    await check(send("POST", actionPath, dispensing, action("collected", 1)), 409);
    await check(send("POST", actionPath, dispensing, action("at_lab", 1)));
    await check(send("POST", actionPath, dispensing, action("ready", 2)));
    await check(send("POST", actionPath, owner, action("move_back", 3, "Synthetic fit review")));
    await check(send("POST", actionPath, dispensing, action("remake", 4, "Synthetic lens remake")));
    await check(send("POST", actionPath, dispensing, action("ready", 5)));
    await check(send("POST", actionPath, dispensing, action("collected", 6)), 409);
    await check(send("POST", sale + "/payments", cashier, { ...key(), shiftId: shift.id, payment: cash(10000) }));
    const collect = { ...action("collected", 6), shiftId: shift.id, payment: cash(first.balance - 10000) };
    const results = await Promise.all([
      check(send("POST", actionPath, cashier, collect)), check(send("POST", actionPath, cashier, collect)),
    ]);
    assert.deepEqual(results[0], results[1]);
    assert.deepEqual(await getPosition(lens.id), { ...originalLens, onHand: originalLens.onHand - 1 });
    assert.equal(await issuedUnits(lens.id), lensBefore + 1);
    await check(send("POST", actionPath, dispensing, action("warranty", 7, "W-001 synthetic fit")));
    const completed = await check(send("GET", detail, dispensing));
    assert.equal(completed.events.filter((event: { kind: string }) => event.kind === "collected").length, 1);
    assert.equal(completed.amounts.balance, 0);
    assert.equal((await check(send("GET", path + "/patients/" + patient.id + "/orders", cashier)))[0].id, first.id);
    assert.equal((await check(send("POST", path + "/jobs/search", cashier, { search: "Primary Phase Four" })))[0].id, first.job.id);
    const issued = await check(send("GET", sale, owner));
    await check(send("POST", sale + "/correct", cashier, { ...key(), reason: "Not authorized", returnedIssues: [] }), 403);
    const correction = { ...key(), reason: "Synthetic frame physically returned", returnedIssues: [issued.lines.find((line: { sku: string }) => line.sku === frame.sku).issueId] };
    const corrected = await check(send("POST", sale + "/correct", owner, correction));
    assert.deepEqual(await check(send("POST", sale + "/correct", owner, correction)), corrected);
    assert.deepEqual(await getPosition(frame.id), originalFrame);
    assert.equal((await getPosition(lens.id)).onHand, originalLens.onHand - 1);
    const refund = { ...key(), shiftId: shift.id, paymentId: issued.payments[0].id, amount: 10000, reference: "" };
    const refunded = await check(send("POST", sale + "/refund", cashier, refund));
    assert.deepEqual(await check(send("POST", sale + "/refund", cashier, refund)), refunded);
    await assert.rejects(pool.query("UPDATE ops.counter_payment_events SET amount=1 WHERE id=$1", [refunded.id]), /immutable/);

    const standalone = await check(send("POST", path + "/jobs", dispensing, { ...key(), ...job, patientId: patient.id,
      handoffId: handoff.id, components: [{ productId: frame.id, quantity: 1 }] }));
    await check(send("POST", path + "/jobs/" + standalone.id + "/actions", owner, action("cancelled", 1, "Synthetic cancellation")));
    assert.deepEqual(await getPosition(frame.id), originalFrame);
    const competingReservation = { ...job, patientId: patient.id, handoffId: handoff.id,
      components: [{ productId: frame.id, quantity: originalFrame.onHand - originalFrame.reserved }] };
    const reservations = await Promise.all([send("POST", path + "/jobs", dispensing, { ...key(), ...competingReservation }),
      send("POST", path + "/jobs", dispensing, { ...key(), ...competingReservation })]);
    assert.deepEqual(reservations.map((item) => item.statusCode).sort(), [200, 409]);
    const winner = reservations.find((item) => item.statusCode === 200)!.json();
    await check(send("POST", path + "/jobs/" + winner.id + "/actions", owner, action("cancelled", 1, "Release synthetic reservation")));

    await check(send("PUT", path + "/policy", owner, { statutoryBasisPoints: 1000, eligibleCategories: ["Frames"], referralCentavos: 5000 }));
    const retail = [{ ...lines[0] }];
    const discount = await check(send("POST", path + "/quote", cashier, { ...subject, lines: retail, discount: "pwd" }));
    assert.equal(discount.discount, Math.round(frame.unitPrice / 10));
    const referral = { ...subject, patientId: child.id, handoffId: null, referralPatientId: other.id, lines: retail, discount: "referral" };
    await check(send("POST", path + "/quote", cashier, referral), 409);
    await check(send("PUT", clinical + "/patients/" + child.id + "/family", clinician, {
      relatedId: other.id, relation: "Parent", guardian: true, active: true, reason: "Synthetic verified guardian",
    }));
    assert.equal((await check(send("POST", path + "/quote", cashier, referral))).discount, 5000);
    const account = await check(send("POST", path + "/accounts", owner, { ...key(), name: "Synthetic company", kind: "hmo" }));
    const billed = await check(send("POST", path + "/sales", cashier, { ...purchase, ...key(),
      lines: retail, job: null, expectedTotal: frame.unitPrice, payment: cash(0), accountId: account.id, guaranteeReference: "SYN-GL-4",
    }));
    assert.equal(billed.balance, frame.unitPrice);
    assert.equal((await check(send("GET", path + "/sales/" + billed.id, owner))).payer, "Synthetic company");
    assert.equal((await check(send("GET", path + "/balances", owner))).outstanding, frame.unitPrice);
    await check(send("POST", path + "/sales/" + billed.id + "/payments", cashier, { ...key(), shiftId: shift.id,
      payment: { tender: "hmo", amount: frame.unitPrice, received: 0, reference: "SYN-HMO-4" } }));
    assert.equal((await check(send("GET", path + "/balances", owner))).outstanding, 0);
    for (const tender of ["card", "ewallet"]) {
      const noncash = { ...purchase, ...key(), ...referral, discount: tender === "card" ? "referral" : "none", job: null,
        expectedTotal: frame.unitPrice - (tender === "card" ? 5000 : 0),
        payment: { tender, amount: frame.unitPrice - (tender === "card" ? 5000 : 0), received: 0, reference: "SYN-REF-" + tender } };
      await check(send("POST", path + "/sales", cashier, noncash));
      await check(send("POST", path + "/sales", cashier, { ...noncash, ...key() }), 409);
    }
    // Sales tax: off by default, frozen on each sale, and never applied to a past day.
    const today = (await pool.query("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Manila')::date::text AS day")).rows[0].day;
    const plain = { ...subject, lines: retail, discount: "none" };
    assert.equal((await check(send("POST", path + "/quote", cashier, plain))).tax, 0);
    const taxed = (basisPoints: number, included: boolean, from = today) =>
      send("POST", path + "/tax", owner, { ...key(), basisPoints, included, from });
    await check(send("POST", path + "/tax", cashier, { ...key(), basisPoints: 1200, included: true, from: today }), 403);
    await check(taxed(1200, true, "2024-01-01"), 400);
    await check(taxed(700, false, "2090-01-01"));
    assert.equal((await check(send("GET", path + "/settings", cashier))).nextTax.basisPoints, 700);
    await check(taxed(1200, true));
    const inside = await check(send("POST", path + "/quote", cashier, plain));
    assert.equal(inside.total, frame.unitPrice, "Tax inside the price leaves the total alone");
    assert.equal(inside.tax, Math.round(frame.unitPrice * 12 / 112));
    await check(taxed(1000, false));
    const added = await check(send("POST", path + "/quote", cashier, { ...subject, lines, discount: "none" }));
    const frameTax = Math.round(frame.unitPrice / 10), lensTax = Math.round(lens.unitPrice / 10);
    assert.deepEqual([added.tax, added.total, added.readyTotal],
      [frameTax + lensTax, frame.unitPrice + lens.unitPrice + frameTax + lensTax, frame.unitPrice + frameTax]);
    await check(send("POST", path + "/sales", cashier, { ...purchase, ...key() }), 409);
    const taxedSale = await check(send("POST", path + "/sales", cashier, { ...purchase, ...key(), expectedTotal: added.total, payment: cash(added.total) }));
    const taxedDetail = await check(send("GET", path + "/sales/" + taxedSale.id, owner));
    assert.deepEqual([taxedDetail.tax, taxedDetail.taxBasisPoints, taxedDetail.taxIncluded, taxedDetail.balance], [added.tax, 1000, false, 0]);
    await check(send("POST", path + "/jobs/" + taxedSale.job.id + "/actions", owner, action("cancelled", 1, "Synthetic cancellation")));
    assert.equal((await check(send("GET", path + "/sales/" + taxedSale.id, owner))).balance, -(lens.unitPrice + lensTax), "Cancelling the job credits its tax too");
    const walkIn = { shiftId: shift.id, cash: 99999999, leaseId: null, deviceId: null, lines: [{ productId: frame.id, unitPrice: frame.unitPrice, quantity: 1 }] };
    await check(send("POST", operations + "/sales", cashier, { ...key(), ...walkIn }), 409);
    const walkInSale = await check(send("POST", operations + "/sales", cashier, { ...key(), ...walkIn, tax: { basisPoints: 1000, included: false } }));
    assert.equal(walkInSale.total, frame.unitPrice + frameTax);
    const walkInDetail = await check(send("GET", path + "/sales/" + walkInSale.id, owner));
    assert.deepEqual([walkInDetail.subtotal, walkInDetail.tax], [frame.unitPrice, frameTax]);
    // Return the test drawer to where the rest of this check expects it.
    for (const id of [taxedSale.id, walkInSale.id]) {
      const record = await check(send("GET", path + "/sales/" + id, owner));
      await check(send("POST", path + "/sales/" + id + "/correct", owner, { ...key(), reason: "Synthetic return",
        returnedIssues: record.lines.flatMap((line: { issueId?: string }) => line.issueId ? [line.issueId] : []) }));
      const credit = await check(send("GET", path + "/sales/" + id, owner));
      await check(send("POST", path + "/sales/" + id + "/refund", cashier, { ...key(), shiftId: shift.id, paymentId: credit.payments[0].id, amount: -credit.balance, reference: "" }));
      assert.equal((await check(send("GET", path + "/sales/" + id, owner))).balance, 0);
    }
    await check(taxed(0, false));
    const beforeLegacy = await issuedUnits(frame.id);
    const legacy = await check(send("POST", operations + "/sales", cashier, {
      ...key(), shiftId: shift.id, cash: frame.unitPrice, leaseId: null, deviceId: null,
      lines: [{ productId: frame.id, unitPrice: frame.unitPrice, quantity: 1 }],
    }));
    const legacyPath = path + "/sales/" + legacy.id;
    const legacyDetail = await check(send("GET", legacyPath, owner));
    assert.equal(legacyDetail.legacy, true);
    await check(send("POST", legacyPath + "/correct", owner, { ...key(), reason: "Synthetic legacy return",
      returnedIssues: [legacyDetail.lines[0].issueId] }));
    const legacyRefund = { ...key(), shiftId: shift.id, paymentId: legacy.id, amount: frame.unitPrice, reference: "" };
    await check(send("POST", legacyPath + "/refund", cashier, legacyRefund));
    await check(send("POST", legacyPath + "/refund", cashier, { ...legacyRefund, ...key() }), 409);
    assert.equal((await check(send("GET", legacyPath, owner))).balance, 0);
    assert.equal(await issuedUnits(frame.id), beforeLegacy + 1);
    const earlier = await check(send("GET", "/reports/dashboard?branches=" + city + "&from=2000-01-01&to=2000-01-02", owner));
    assert.deepEqual(earlier.movement.issued, []);
    assert(earlier.movement.noIssues.some((row: { units: number; branchId: string }) => row.units > 0 && row.branchId === city));
    await check(send("GET", "/reports/dashboard?branches=" + pavia, cashier), 403);
    const closeBefore = await check(send("GET", path + "/shifts", cashier));
    assert.equal(closeBefore.find((row: { id: string }) => row.id === shift.id).expected, null);
    const { rows: aged } = await pool.query<{ id: string; age: number }>(
      `INSERT INTO ops.counter_sales (branch_id,cashier_id,shift_id,subtotal,discount,created_at)
       SELECT $1,sh.cashier_id,sh.id,1000,0,(((now() AT TIME ZONE 'Asia/Manila')::date-days)+time '12:00') AT TIME ZONE 'Asia/Manila'
       FROM ops.counter_shifts sh CROSS JOIN (VALUES (30),(31)) AS aging(days) WHERE sh.id=$2
       RETURNING id,(now() AT TIME ZONE 'Asia/Manila')::date-(created_at AT TIME ZONE 'Asia/Manila')::date AS age`, [city, shift.id]);
    const late = await check(send("GET", path + "/balances?overdue=true", owner));
    assert.equal(late.total, 1);
    assert.equal(late.outstanding, 2000, "Totals cover every balance, not the filtered page");
    const beyond = await check(send("GET", path + "/balances?page=9", owner));
    assert.deepEqual([beyond.rows.length, beyond.total, beyond.outstanding], [0, 2, 2000]);
    const queue = await check(send("GET", path + "/balances", owner));
    assert.equal(queue.outstanding, 2000);
    assert.equal(queue.overdue, 1000);
    for (const record of aged) assert.equal(queue.rows.find((row: { id: string }) => row.id === record.id).age, record.age);
    const summary = await check(send("GET", path + "/sales", owner));
    assert(summary.rows.some((row: { id: string }) => row.id === billed.id));
    assert(summary.adjustments.some((row: { saleId: string }) => row.saleId === legacy.id));
    assert(summary.paymentRows.length > 3);
    assert.equal(summary.counts.payments, summary.paymentRows.length);
    assert.equal((await check(send("GET", path + "/sales?page=2", owner))).rows.length, 0);
    const board = await check(send("GET", path + "/jobs", cashier));
    const past = await check(send("GET", path + "/jobs/history", cashier));
    assert(board.every((row: { patientName?: string; items: string }) => row.patientName && row.items));
    assert.equal(past.total, board.filter((row: { status: string }) => ["collected", "cancelled"].includes(row.status)).length, "Jobs closed today show on both lists");
    await check(send("GET", path + "/jobs/history", remote), 403);

    const close = { ...key(), count: 20000 };
    const closed = await check(send("POST", operations + "/shifts/" + shift.id + "/close", cashier, close));
    assert.deepEqual(await check(send("POST", operations + "/shifts/" + shift.id + "/close", cashier, close)), closed);
    assert.equal(closed.expected, 20000 + first.total - refund.amount);
    assert.equal(closed.variance, close.count - closed.expected);
    assert.equal((await check(send("GET", path + "/shifts/" + shift.id + "/payments", owner))).length, 13);
    await check(send("GET", path + "/shifts/" + shift.id + "/payments", remote), 403);
    await check(send("POST", path + "/shifts/" + shift.id + "/review", owner, { ...key(), reason: "Synthetic variance checked" }));
    assert.equal((await check(send("GET", path + "/shifts", owner))).find((row: { id: string }) => row.id === shift.id).reviewReason,
      "Synthetic variance checked");
    const nextShift = await check(send("POST", operations + "/shifts", cashier, { ...key(), openingCash: 0 }));
    const deviceId = randomUUID();
    const lease = await check(send("POST", operations + "/enroll", cashier, { deviceId, capability: "sale" }));
    const offlineCash = { ...key(), deviceId, leaseId: lease.id, shiftId: nextShift.id, cash: frame.unitPrice,
      lines: [{ productId: frame.id, quantity: 1, unitPrice: frame.unitPrice }] };
    const [lateSale, racingClose] = await Promise.all([
      send("POST", operations + "/sales", cashier, offlineCash),
      check(send("POST", operations + "/shifts/" + nextShift.id + "/close", cashier, { ...key(), count: 0 })),
    ]);
    assert([200, 409].includes(lateSale.statusCode));
    assert.equal(racingClose.expected, lateSale.statusCode === 200 ? frame.unitPrice : 0);
    await check(send("POST", operations + "/sales", cashier, offlineCash), lateSale.statusCode);
    await check(send("POST", operations + "/sales", cashier, { ...offlineCash, ...key() }), 409);
    console.log("Phase 4 API checks passed for mixed checkout, exact Rx, reservations, pickup, accounts, corrections, refunds and shift reviews.");
  } finally {
    await app.close();
  }
}
