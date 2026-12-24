import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { buildApp } from "../src/api/app.ts";

export async function verifyActivity(databaseUrl: string) {
  const pool = new Pool({ connectionString: databaseUrl });
  const app = buildApp(pool, undefined, { mode: "demo" });
  const send = async (method: "GET" | "POST" | "PUT" | "DELETE", path: string, token: string, payload?: object, status = 200) => {
    const response = await app.inject({ method, url: "/api" + path, payload, headers: { authorization: "Bearer " + token } });
    assert.equal(response.statusCode, status, response.body);
    return response.body ? response.json() : undefined;
  };
  try {
    const login = async (id: string) => {
      const response = await app.inject({ method: "POST", url: "/api/auth/demo-session", payload: { staffId: id } });
      assert.equal(response.statusCode, 201, response.body);
      return response.json().token as string;
    };
    const people = (await pool.query<{ id: string; name: string }>("SELECT id,name FROM ops.staff WHERE provider='demo' AND active")).rows;
    const find = (name: string) => people.find((person) => person.name === name)!.id;
    const secondOwner = (await pool.query(`INSERT INTO ops.staff(provider,subject,name,owner) VALUES('demo',$1,'Activity Owner',true) RETURNING id`,
      [randomUUID()])).rows[0].id as string;
    const [owner, other, cashier, clinician] = await Promise.all([find("Demo Owner"), secondOwner, find("Demo Cashier"), find("Demo Optometrist")].map(login));
    const branch = (await pool.query("SELECT id FROM ops.branches WHERE code='ILOILO-CITY-DEMO'")).rows[0].id as string;
    const started = (await pool.query("SELECT clock_timestamp()::text AS at")).rows[0].at as string;

    const item = { barcode: null, name: "Audited frame", category: "Frames", variant: "", reorderPoint: 2 };
    const created = await Promise.all(Array.from({ length: 12 }, (_, index) =>
      send("POST", "/products", index % 2 ? other! : owner!, { ...item, sku: `ACTIVITY-${index}` }, 201)));
    const { rows: authors } = await pool.query("SELECT record_key->>'id' AS id,actor_id FROM ops.audit_log WHERE entity='products' AND created_at>=$1", [started]);
    created.forEach(({ id }, index) =>
      assert.equal(authors.find((row) => row.id === id)?.actor_id, index % 2 ? secondOwner : find("Demo Owner"), "Simultaneous saves keep their own author"));

    const id = created[0].id as string;
    await send("PUT", `/operations/${branch}/prices`, owner!, { productId: id, unitPrice: 10000 });
    await send("PUT", `/operations/${branch}/prices`, owner!, { productId: id, unitPrice: 12500 });
    await send("PUT", `/products/${id}`, owner!, { ...item, sku: "ACTIVITY-0" });
    const access = `/branches/${branch}/memberships`;
    await send("PUT", access, owner!, { staffId: find("Demo Optometrist"), role: "counter" }, 204);
    await send("DELETE", `${access}/${find("Demo Optometrist")}/counter`, owner!, undefined, 204);
    const patient = await send("POST", `/clinical/${branch}/patients`, clinician!, { firstName: "Activity", lastName: "Checker", middleName: "",
      birthDate: "1991-02-03", profile: { mobile: "0900 000 0000", diabetes: true, discountType: "pwd", discountId: "PRIVATE-ID-VALUE" } });
    await send("PUT", `/clinical/${branch}/patients/${patient.id}`, clinician!, { firstName: "Activity", lastName: "Checker", middleName: "",
      birthDate: "1991-02-03", profile: { diabetes: false } });
    const employee = await send("POST", "/staff-records", owner!, { employeeNo: "ACTIVITY-EMP", branchId: branch, staffId: null, profile: {
      name: "Audit Employee", position: "Cashier", employment: "regular", hiredOn: "2024-03-01", birthDate: "1990-01-01", phone: "Demo",
      address: "Demo", emergencyContact: "Demo", gsisApplicable: false, licenseExpiresOn: "" } }, 201);
    await send("PUT", `/staff-records/${employee.id}/identifiers/TIN`, owner!, { value: "PRIVATE-TIN-VALUE" }, 204);

    await send("GET", "/activity", cashier!, undefined, 403);
    await send("GET", "/activity", clinician!, undefined, 403);
    const catalog = await send("GET", "/activity?area=catalog", owner!);
    const price = catalog.rows.find((row: { entity: string; action: string }) => row.entity === "checkout_prices" && row.action === "changed");
    assert.deepEqual([price.oldValues, price.newValues, price.actor, price.subject],
      [{ unit_price: 10000 }, { unit_price: 12500 }, "Demo Owner", "Audited frame"]);
    assert.equal(catalog.rows.filter((row: { entity: string; action: string; subject: string }) =>
      row.entity === "products" && row.action === "changed" && row.subject === "Audited frame").length, 0,
      "Saving without a change adds no entry");
    const staff = await send("GET", "/activity?area=staff", owner!);
    assert.deepEqual(staff.rows.filter((row: { entity: string }) => row.entity === "memberships").slice(0, 2)
      .map((row: { action: string }) => row.action), ["removed", "created"]);
    const patients = await send("GET", "/activity?area=patients", owner!);
    assert.deepEqual(patients.rows[0].oldValues, { diabetes: null });
    assert.deepEqual(patients.rows[0].newValues, {});
    const { rows: stored } = await pool.query("SELECT old_values,new_values,actor_id,entity FROM ops.audit_log WHERE created_at>=$1", [started]);
    assert(!JSON.stringify(stored).includes("PRIVATE-"), "Government and discount numbers stay out of the log");
    assert(stored.every((row) => row.actor_id), "Every change made through the API names a person");
    await assert.rejects(pool.query("UPDATE ops.audit_log SET actor_id=NULL"), /immutable/);
    await assert.rejects(pool.query("DELETE FROM ops.audit_log"), /immutable/);
    await assert.rejects(pool.query("TRUNCATE ops.audit_log"), /immutable/);
  } finally {
    await app.close();
  }
  console.log("Activity log checks passed for authorship, old and new values, hidden numbers, access and immutability.");
}
