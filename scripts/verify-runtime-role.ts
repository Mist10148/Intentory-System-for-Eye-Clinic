import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { buildApp } from "../src/api/app.ts";
import { sweepOwnerAlerts } from "../src/api/ops/owner-alerts.ts";

export async function verifyRuntimeRole(connectionString: string) {
  const admin = new pg.Pool({ connectionString });
  const role = "optical_runtime_check_" + randomUUID().replaceAll("-", "");
  let created = false;
  try {
    await admin.query(`CREATE ROLE ${role} NOLOGIN`);
    created = true;
    const grants = await readFile("infra/aws/runtime-grants.sql", "utf8");
    await admin.query(grants.replaceAll(/\boptical_runtime\b/g, role));
    // Exercise production table grants using the local demo identity adapter.
    await admin.query(`GRANT SELECT, INSERT ON ops.demo_sessions TO ${role}`);
    const runtime = new pg.Pool({ connectionString, options: "-c role=" + role });
    const app = buildApp(runtime, undefined, { mode: "demo" });
    try {
      assert.equal((await runtime.query("SELECT current_user")).rows[0].current_user, role);
      const request = async (method: "GET" | "PUT" | "POST", url: string, status: number, token?: string, payload?: object) => {
        const reply = await app.inject({ method, url: "/api" + url, payload, headers: token ? { authorization: "Bearer " + token } : {} });
        assert.equal(reply.statusCode, status, reply.statusCode >= 400 ? reply.body : url);
        return reply;
      };
      const { rows: accounts } = await admin.query("SELECT id,name FROM ops.staff WHERE name IN ('Demo Owner','Demo Cashier')");
      async function login(name: string) {
        return (await request("POST", "/auth/demo-session", 201, undefined,
          { staffId: accounts.find((row) => row.name === name).id })).json().token as string;
      }
      await request("GET", "/health/ready", 200);
      const owner = await login("Demo Owner");
      const cashier = await login("Demo Cashier");
      const { rows: [branch] } = await admin.query("SELECT id FROM ops.branches WHERE code='ILOILO-CITY-DEMO'");
      await request("GET", "/reports/dashboard", 200, owner);
      await request("GET", "/reports/dashboard", 403, cashier);
      const report = (await request("GET", "/reports/analytics", 200, owner)).json();
      await request("GET", "/reports/exports/" + report.snapshotId + "/xlsx", 200, owner);
      const profile = { name: "Synthetic Runtime Staff", position: "Counter", employment: "regular", hiredOn: "2025-01-01",
        birthDate: "1990-01-01", phone: "", address: "", emergencyContact: "", gsisApplicable: false, licenseExpiresOn: null };
      const person = (await request("POST", "/staff-records", 201, owner, {
        employeeNo: "RUNTIME-SYNTHETIC", branchId: branch.id, staffId: null, profile,
      })).json();
      const employee = "/staff-records/" + person.id;
      await request("PUT", employee + "/identifiers/TIN", 204, owner, { value: "SYNTHETIC-RUNTIME" });
      await request("POST", employee + "/identifiers/TIN/reveal", 403, cashier);
      await request("POST", employee + "/identifiers/TIN/reveal", 200, owner);
      await request("GET", employee + "/operations", 200, owner);
      await request("PUT", employee + "/operations/leave", 204, owner, { minutes: 90 });
      await sweepOwnerAlerts(runtime);
      await request("GET", "/reports/alerts", 200, owner);
      const upload = { kind: "products", branchId: null, addPossibleMatches: false, fileName: "runtime.csv", adding: 1,
        rows: [{ line: 2, values: { sku: "RUNTIME-IMPORT", name: "Synthetic import", category: "Frames", price: "10" } }] };
      const batch = (await request("POST", "/imports", 200, owner, upload)).json();
      assert.deepEqual((await request("POST", "/imports/" + batch.id + "/undo", 200, owner)).json(), { undone: 1, kept: 0 });
      await request("GET", "/offline-devices", 200, owner);
      for (const table of ["products", "patients", "checkout_prices", "import_rows"]) {
        await assert.rejects(runtime.query(`DELETE FROM ops.${table} WHERE false`), { code: "42501" });
      }
      await assert.rejects(runtime.query("UPDATE ops.counter_sales SET discount=0 WHERE false"), { code: "42501" });
      await assert.rejects(runtime.query("DELETE FROM ops.staff_identifier_audit WHERE false"), { code: "42501" });
      await assert.rejects(runtime.query("CREATE TABLE ops.runtime_must_not_create (id int)"), { code: "42501" });
      console.log("Restricted runtime role passed readiness, staff audits, alerts, exports and write boundaries.");
    } finally {
      await app.close();
    }
  } finally {
    try {
      if (created) {
        await admin.query(`DROP OWNED BY ${role}`);
        await admin.query(`DROP ROLE ${role}`);
      }
    } finally { await admin.end(); }
  }
}
