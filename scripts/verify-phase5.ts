import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { buildApp } from "../src/api/app.ts";
import { verifyStaffTime } from "./verify-staff-time.ts";
import type { Mail } from "../src/api/ops/mail.ts";
import { verifyOwnerAlerts } from "./verify-owner-alerts.ts";

export async function verifyPhase5(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  const mails = { sent: [] as Mail[], problem: "" };
  const app = buildApp(pool, undefined, { mode: "demo" }, async (mail) => {
    if (mails.problem) throw Object.assign(new Error("Synthetic provider refusal for " + mail.to), { code: mails.problem, responseCode: 451 });
    mails.sent.push(mail);
  });
  type Method = "GET" | "POST" | "PUT";
  const send = (method: Method, path: string, token?: string, payload?: object) =>
    app.inject({ method, url: "/api" + path, payload, headers: token ? { authorization: "Bearer " + token } : {} });
  async function check(answer: ReturnType<typeof send>, status = 200) {
    const response = await answer;
    assert.equal(response.statusCode, status, response.body);
    return response.body ? response.json() : undefined;
  }
  async function login(id: string) {
    return (await check(send("POST", "/auth/demo-session", undefined, { staffId: id }), 201)).token as string;
  }
  async function actor(name: string, branchId: string, role: string, owner: string) {
    const { rows: [staff] } = await pool.query(`INSERT INTO ops.staff(provider,subject,name)
      VALUES ('demo',$1,$2) RETURNING id`, [randomUUID(), name]);
    await check(send("PUT", "/branches/" + branchId + "/memberships", owner, { staffId: staff.id, role }), 204);
    return { id: staff.id as string, token: await login(staff.id) };
  }
  try {
    const people = await check(send("GET", "/auth/demo-users"));
    const owner = await login(people.find((person: { name: string }) => person.name === "Demo Owner").id);
    const otherOwnerId = (await pool.query(`INSERT INTO ops.staff(provider,subject,name,owner)
      VALUES('demo',$1,'Phase 5 Other Owner',true) RETURNING id`, [randomUUID()])).rows[0].id;
    const otherOwner = await login(otherOwnerId);
    const branches = await check(send("GET", "/branches", owner));
    const city = branches.find((branch: { code: string }) => branch.code === "ILOILO-CITY-DEMO").id as string;
    const pavia = branches.find((branch: { code: string }) => branch.code === "PAVIA-DEMO").id as string;
    const cashier = await actor("Phase 5 Cashier", city, "counter", owner);
    const secondCashier = await actor("Phase 5 Pavia Cashier", pavia, "counter", owner);
    const dashboard = await check(send("GET", "/reports/dashboard?branches=" + city, owner));
    assert.deepEqual(dashboard.branches.map((branch: { id: string }) => branch.id), [city]);
    const lowStock = await check(send("GET", "/reports/records/stock?exception=true&branches=" + city, owner));
    assert.equal(dashboard.metrics.stock.low, lowStock.totalRows);
    const stock = await check(send("GET", "/reports/records/stock?branches=" + city, owner));
    assert.equal(dashboard.metrics.stock.available, dashboard.metrics.stock.units - dashboard.metrics.stock.reserved);
    assert.equal(dashboard.metrics.stock.low + dashboard.metrics.stock.healthy, stock.totalRows);
    assert(dashboard.metrics.stock.out <= dashboard.metrics.stock.low, "Low stock includes out of stock");
    assert.equal(dashboard.metrics.purchasing.open, (await check(send("GET", "/reports/records/purchasing?branches=" + city, owner))).totalRows);
    assert.equal(dashboard.reorder.length, Math.min(6, lowStock.totalRows));
    for (const position of dashboard.reorder) {
      const match = lowStock.rows.find((row: { recordId: string }) => row.recordId === position.productId);
      assert.equal(position.branchId, city);
      assert.equal(position.units, match.available);
      assert.equal(position.threshold, match.threshold);
      assert(position.units <= position.threshold);
    }
    assert.deepEqual(dashboard.reorder.map((position: { units: number }) => position.units),
      dashboard.reorder.map((position: { units: number }) => position.units).sort((a: number, b: number) => a - b));
    const today = dashboard.today as string;
    const month = today.slice(0, 7);
    const { rows: [calendar] } = await pool.query(`SELECT ($1::date-1)::text AS yesterday,
      ($1::date+60)::text AS license60,($1::date+30)::text AS license30`, [today]);
    const both = "branches=" + city + "&branches=" + pavia;
    assert.equal((await check(send("GET", "/reports/dashboard?" + both, owner))).branches.length, 2);
    for (const route of ["dashboard", "analytics", "records/stock", "records/transfers", "records/shifts"]) {
      await check(send("GET", "/reports/" + route + "?" + both, secondCashier.token), 403);
      await check(send("GET", "/reports/" + route, cashier.token), 403);
    }
    await check(send("GET", "/reports/dashboard?from=2025-02-30", owner), 400);
    await check(send("POST", "/clinical/" + city + "/patients/search", owner, { search: "Synthetic" }));
    const profile = { name: "Synthetic Employee", position: "Cashier", employment: "regular", hiredOn: "2024-03-01",
      birthDate: "1990-01-01", phone: "Demo", address: "Demo", emergencyContact: "Demo", gsisApplicable: false,
      licenseExpiresOn: calendar.license60 };
    const employee = await check(send("POST", "/staff-records", owner,
      { employeeNo: "SYNTH-001", branchId: city, staffId: cashier.id, profile }), 201);
    const employee2 = await check(send("POST", "/staff-records", owner,
      { employeeNo: "SYNTH-002", branchId: pavia, staffId: null,
        profile: { ...profile, name: "Pavia Employee", gsisApplicable: true, licenseExpiresOn: calendar.license30 } }), 201);
    const staffPath = "/staff-records/" + employee.id;
    const registered = await check(send("GET", "/staff-records", owner));
    assert.equal(registered.filter((item: { id: string }) => [employee.id, employee2.id].includes(item.id)).length, 2);
    assert.deepEqual(new Set((await check(send("GET", staffPath, owner))).missingIdentifiers), new Set(["SSS", "PhilHealth", "Pag-IBIG", "TIN"]));
    assert((await check(send("GET", "/staff-records/" + employee2.id, owner))).missingIdentifiers.includes("GSIS"));
    await check(send("GET", staffPath, secondCashier.token), 403);
    await check(send("PUT", staffPath + "/identifiers/TIN", owner, { value: "SYNTH-TIN-4821" }), 204);
    const details = await check(send("GET", staffPath, owner));
    assert(!JSON.stringify(details).includes("SYNTH-TIN"));
    assert.equal(details.identifiers[0].masked, "••••4821");
    const reveal = staffPath + "/identifiers/TIN/reveal";
    await check(send("POST", reveal, cashier.token), 403);
    assert.equal((await check(send("POST", reveal, owner))).value, "SYNTH-TIN-4821");
    await check(send("POST", staffPath + "/identifiers/SSS/reveal", owner), 404);
    const { rows: audit } = await pool.query("SELECT * FROM ops.staff_identifier_audit WHERE employee_id=$1 ORDER BY id", [employee.id]);
    assert.deepEqual(audit.map((item) => item.outcome), ["denied", "revealed", "missing"]);
    assert(audit.every((item) => item.branch_id === city && !JSON.stringify(item).includes("4821")));

    const data = Buffer.from("%PDF-1.4\n% Synthetic staff file");
    const doc = await check(send("POST", staffPath + "/documents", owner, {
      name: "synthetic-contract.pdf", kind: "contract", mime: "application/pdf", content: data.toString("base64"),
      expiresOn: calendar.yesterday,
    }), 201);
    assert((await check(send("GET", staffPath, owner))).expiredDocument);
    for (const nonOwner of [secondCashier.token, cashier.token, undefined]) {
      await check(send("POST", staffPath + "/documents/" + doc.id + "/link", nonOwner), nonOwner ? 403 : 401);
    }
    await check(send("POST", "/staff-records/" + employee2.id + "/documents/" + doc.id + "/link", owner), 404);
    const file = await send("GET", (await check(send("POST", staffPath + "/documents/" + doc.id + "/link", owner))).url);
    assert.equal(file.statusCode, 200);
    assert.deepEqual(file.rawPayload, data);
    assert.equal(file.headers["cache-control"], "private, no-store");

    const operations = staffPath + "/operations";
    for (const agency of ["SSS", "PhilHealth", "Pag-IBIG"]) await check(send("PUT", operations + "/contributions", owner,
      { month, agency, paid: true, reference: "SYNTHETIC", paidOn: today }), 204);
    assert.equal((await check(send("GET", staffPath, owner))).unpaidContribution, false);
    await check(send("PUT", operations + "/attendance", owner,
      { day: today, status: "late", schedule: "09:00–18:00", timeIn: "09:15", timeOut: "18:00" }), 204);
    await check(send("PUT", operations + "/leave", owner, { minutes: 480 }), 204);
    await check(send("POST", operations + "/notes", owner, { kind: "commendation", note: "Synthetic praise" }), 204);
    const work = await check(send("GET", operations + "?month=" + month, owner));
    assert.equal(work.leave, 480);
    assert.equal(work.late, 1);
    assert.equal(work.notes[0].kind, "commendation");
    await check(send("GET", operations, cashier.token), 403);
    await verifyStaffTime({ pool, send, owner, person: cashier.token, other: secondCashier.token, employeeId: employee.id, branch: city, otherBranch: pavia });

    const { rows: [shift] } = await pool.query(`INSERT INTO ops.counter_shifts(branch_id,cashier_id,opened_at,closed_at,cash_count,expected_cash)
      VALUES ($1,$2,now()-interval '1 hour',now(),600,500) RETURNING id`, [city, cashier.id]);
    const { rows: [sale] } = await pool.query(`INSERT INTO ops.counter_sales(branch_id,cashier_id,shift_id,subtotal,discount,created_at)
      VALUES ($1,$2,$3,10003,0,($4::date::timestamp AT TIME ZONE 'Asia/Manila')) RETURNING id`, [city,cashier.id,shift.id,today]);
    await pool.query(`INSERT INTO ops.counter_sale_corrections(sale_id,kind,actor_id,amount,reason)
      VALUES ($1,'sale',$2,-10003,'Synthetic correction')`, [sale.id, otherOwnerId]);
    const { rows: [payment] } = await pool.query(`INSERT INTO ops.counter_payment_events(sale_id,shift_id,actor_id,tender,amount)
      VALUES ($1,$2,$3,'cash',10003) RETURNING id`, [sale.id,shift.id,cashier.id]);
    await pool.query(`INSERT INTO ops.counter_payment_events(sale_id,shift_id,actor_id,tender,amount,reverses_id)
      VALUES ($1,$2,$3,'cash',-10003,$4)`, [sale.id,shift.id,cashier.id,payment.id]);
    for (const [branchId, staffId] of [[city, cashier.id], [pavia, secondCashier.id]]) {
      for (const id of [staffId, null]) await check(send("PUT", "/reports/performance/targets", owner, { branchId, staffId: id, month, target: 50000 }));
    }
    await check(send("PUT", "/reports/performance/targets", cashier.token, { branchId: city, staffId: null, month, target: 50000 }), 403);
    await check(send("POST", "/reports/performance/rules", owner,
      { branchId: city, name: "Synthetic 12.5%", effectiveOn: today, basisPoints: 1250 }), 201);
    const performance = await check(send("GET", "/reports/performance?month=" + month, owner));
    assert.equal(performance.targets.length, 4);
    assert.equal(performance.targets.find((target: { staffId: string }) => target.staffId === cashier.id).actual, 0);
    const previousDay = "from=" + calendar.yesterday + "&to=" + calendar.yesterday;
    const targetSummary = await check(send("GET", "/reports/dashboard?" + previousDay, owner));
    assert.deepEqual(targetSummary.monthlyTargets, { month, targets: performance.targets });
    const cityPerformance = await check(send("GET", "/reports/performance?branches=" + city, owner));
    await check(send("GET", "/reports/performance?" + both, cashier.token), 403);
    const citySummary = await check(send("GET", "/reports/dashboard?branches=" + city + "&" + previousDay, owner));
    assert.deepEqual(citySummary.monthlyTargets.targets, cityPerformance.targets);
    assert(citySummary.monthlyTargets.targets.every((target: { branchId: string }) => target.branchId === city));
    const entries = performance.reconciliation.entries.filter((entry: { saleId: string }) => entry.saleId === sale.id);
    assert.deepEqual(entries.map((entry: { commission: number }) => entry.commission).sort((a: number,b: number) => a-b), [-1250,1250],
      JSON.stringify({ today, entries, rules: performance.rules }));
    assert(entries.every((entry: { linkedPayments: number; linkedRefunds: number }) =>
      entry.linkedPayments === 10003 && entry.linkedRefunds === -10003));

    const day = "from=" + today + "&to=" + today;
    const date = day + "&branches=" + city;
    const money = await check(send("GET", `/counter/${city}/sales?${day}`, owner));
    const todayReport = await check(send("GET", "/reports/dashboard?" + date, owner));
    assert.equal(todayReport.salesActivity, true);
    assert.equal(todayReport.metrics.sales.net, money.totals.net);
    assert.equal(todayReport.metrics.sales.count, money.totals.count);
    const collected = money.collections.reduce((sum: number, item: { net: number }) => sum + item.net, 0);
    assert.equal(todayReport.metrics.collections.net, collected);
    // Each day carries the same day of the period just before.
    const week = await check(send("GET", "/reports/dashboard?period=7d&branches=" + city, owner));
    const fortnight = await check(send("GET", "/reports/dashboard?period=14d&branches=" + city, owner));
    assert.deepEqual(week.trend.map((row: { beforeDay: string; before: number }) => [row.beforeDay, row.before]),
      fortnight.trend.slice(0, 7).map((row: { day: string; net: number }) => [row.day, row.net]));
    const { rows: [byNow] } = await pool.query(`SELECT coalesce(sum(amount),0)::float8 AS net FROM ops.report_sale_events
      WHERE branch_id=$1 AND posted_at >= (($2::date-1)::timestamp AT TIME ZONE 'Asia/Manila') AND posted_at <= $3::timestamptz-interval '1 day'`,
      [city, today, week.asOf]);
    assert.equal(week.branchesToday[0].yesterdayByNow, byNow.net);
    assert(week.branchesToday[0].yesterday >= byNow.net || byNow.net < 0);
    assert((await check(send("GET", "/reports/records/sales?record=" + sale.id + "&" + date, owner))).rows
      .every((row: { day: string }) => row.day === today));
    assert.equal((await check(send("GET", "/reports/records/sales?record=" + sale.id + "&branches=" + city + "&from=" + calendar.yesterday +
      "&to=" + calendar.yesterday, owner))).rows.length, 0);

    for (const period of ["7d","30d","12m"]) {
      const analytics = await check(send("GET", "/reports/analytics?period=" + period + "&" + both, owner));
      assert.equal(analytics.branches.length, 2);
      assert.equal(analytics.tables.length, 7);
      assert.equal(analytics.tables[1].rows.length, period === "12m" ? 12 : period === "30d" ? 30 : 7);
    }
    // Two tabs clear the same old report. The second waits, then still gets its numbers.
    const tab = await pool.connect();
    try {
      const { rows: [old] } = await tab.query(`INSERT INTO ops.report_snapshots(actor_id,branch_ids,data,expires_at)
        SELECT id,'{}','{}',now()-interval '1 hour' FROM ops.staff WHERE name='Demo Owner' RETURNING id`);
      await tab.query("BEGIN");
      await tab.query("DELETE FROM ops.report_snapshots WHERE id=$1", [old.id]);
      const waiting = send("GET", "/reports/analytics?" + date, owner);
      const settled = Promise.resolve(waiting).catch(() => undefined);
      await Promise.race([settled, new Promise((resolve) => setTimeout(resolve, 500))]);
      await tab.query("COMMIT");
      await check(waiting);
    } finally { tab.release(); }
    const analytics = await check(send("GET", "/reports/analytics?" + date, owner));
    assert.equal(analytics.tables[0].rows[0][1], money.totals.net);
    assert.equal(analytics.branchSales.reduce((sum:number,row:{net:number}) => sum + row.net, 0), money.totals.net);
    assert(analytics.branchSales.every((row:{id:string}) => row.id === analytics.branches[0].id));
    assert.equal(analytics.tables[1].rows[0][2], collected);
    const now = analytics.comparison;
    assert.equal(now.to, calendar.yesterday, "One day compares with the day before");
    assert.equal(now.branches.reduce((sum:number,row:{net:number}) => sum + row.net, 0), money.totals.net);
    const before = await check(send("GET", `/reports/analytics?from=${now.from}&to=${now.to}&${both}`, owner));
    for (const row of now.branches) {
      const match = before.comparison.branches.find((item:{id:string}) => item.id === row.id);
      assert.deepEqual([row.previous.net, row.previous.sales, row.previous.exams], [match.net, match.sales, match.exams]);
    }
    const exports = "/reports/exports/" + analytics.snapshotId;
    const pdf = await send("GET", exports + "/pdf", owner);
    assert.equal(pdf.statusCode, 200, pdf.body);
    assert.equal(pdf.rawPayload.subarray(0, 5).toString(), "%PDF-");
    const xlsx = await send("GET", exports + "/xlsx", owner);
    assert.equal(xlsx.statusCode, 200, xlsx.body);
    assert.equal(xlsx.rawPayload.subarray(0, 2).toString(), "PK");
    await check(send("GET", exports + "/pdf", otherOwner), 404);
    await check(send("GET", exports + "/xlsx", cashier.token), 404);
    const formerOwner = (await check(send("GET", "/reports/analytics?" + date, otherOwner))).snapshotId;
    await pool.query("UPDATE ops.staff SET owner=false WHERE id=$1", [otherOwnerId]);
    await check(send("GET", "/reports/exports/" + formerOwner + "/xlsx", otherOwner), 403);
    await pool.query("UPDATE ops.staff SET owner=true WHERE id=$1", [otherOwnerId]);
    assert.equal((await pool.query("SELECT count(*)::int AS count FROM ops.report_export_events WHERE snapshot_id=$1",
      [analytics.snapshotId])).rows[0].count, 2);

    await pool.query(`WITH patient AS (INSERT INTO ops.patients(home_branch_id,first_name,last_name,middle_name,birth_date,profile) VALUES($1,'Late','Phase Five','','1980-01-01','{}') RETURNING id)
      INSERT INTO ops.optical_jobs(branch_id,actor_id,patient_id,lab,supplier,instructions,promised_on)
      SELECT $1,$2,id,'Synthetic lab','','',$3 FROM patient`, [city,cashier.id,calendar.yesterday]);
    await pool.query(`UPDATE ops.stock_positions SET reorder_override=999999 WHERE (branch_id,product_id)=
      (SELECT branch_id,product_id FROM ops.stock_positions WHERE branch_id=$1 ORDER BY product_id LIMIT 1)`, [city]);
    await verifyOwnerAlerts({ pool, app, send, owner, cashier, otherBranchCashier: secondCashier, city, pavia, shiftId: shift.id, yesterday: calendar.yesterday, mails });
    await check(send("GET", "/reports/alerts", cashier.token), 403);
    console.log("Phase 5 API passed for scoped reports, staff privacy, posted dates, targets, commissions, exports and alert deduplication.");
  } finally {
    await app.close();
  }
}
