import assert from "node:assert/strict";
import { verifyRoleConversion } from "./verify-role-conversion.ts";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { buildApp } from "../src/api/app.ts";

export async function verifyPhase1(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  const app = buildApp(pool, "https://phase1.example.invalid", { mode: "demo" });
  function request(method: "GET" | "POST" | "PUT" | "DELETE" | "OPTIONS", url: string, token?: string, payload?: object) {
    return app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload });
  }
  async function signIn(name: string) {
    const accounts = (await request("GET", "/api/auth/demo-users")).json<{ id: string; name: string }[]>();
    const id = accounts.find((account) => account.name === name)?.id;
    assert(id, `Missing fixture account: ${name}`);
    const response = await request("POST", "/api/auth/demo-session", undefined, { staffId: id });
    assert.equal(response.statusCode, 201, response.body);
    return { token: response.json<{ token: string }>().token, id };
  }
  function ok(result: { statusCode: number; body: string }, status = 200) {
    assert.equal(result.statusCode, status, result.body);
  }

  try {
    const preflight = await app.inject({ method: "OPTIONS", url: "/api/inventory/adjustments",
      headers: { origin: "https://phase1.example.invalid", "access-control-request-method": "POST" } });
    ok(preflight, 204);
    assert.equal(preflight.headers["access-control-allow-origin"], "https://phase1.example.invalid");
    assert.match(String(preflight.headers["access-control-allow-headers"]), /Authorization/);

    ok(await request("GET", "/api/inventory"), 401);
    const { token: owner } = await signIn("Demo Owner");
    const { token: stock } = await signIn("Demo Counter Staff");
    const { token: counter, id: counterId } = await signIn("Demo Cashier");
    const { token: clinician } = await signIn("Demo Optometrist");
    const role = (await request("GET", "/api/session", counter)).json();
    assert.deepEqual(role.branches.map((b: { roles: string[] }) => b.roles), [["counter"]]);
    const branches = (await request("GET", "/api/branches", owner)).json<{ id: string; code: string }[]>();
    const city = branches.find((b) => b.code === "ILOILO-CITY-DEMO")!.id;
    const pavia = branches.find((b) => b.code === "PAVIA-DEMO")!.id;
    assert.deepEqual((await request("GET", "/api/branches", counter)).json().map((b: { id: string }) => b.id), [city]);
    ok(await request("GET", `/api/inventory?branchId=${pavia}`, counter), 403);
    ok(await request("GET", "/api/inventory", clinician), 403);
    ok(await request("GET", "/api/patients", counter), 404);
    ok(await request("GET", "/api/ledger", clinician), 403);
    ok(await request("POST", "/api/branches", stock, { code: "DENIED", name: "Restricted", address: "" }), 403);
    ok(await request("GET", `/api/branches/${city}/memberships`, counter), 403);
    ok(await request("PUT", `/api/branches/${pavia}/memberships`, owner, { staffId: counterId, role: "counter" }), 204);
    ok(await request("GET", `/api/inventory?branchId=${pavia}`, counter));
    ok(await request("DELETE", `/api/branches/${pavia}/memberships/${counterId}/counter`, owner), 204);
    ok(await request("GET", `/api/inventory?branchId=${pavia}`, counter), 403);

    const newBranch = await request("POST", "/api/branches", owner, { code: "TEST-VERIFY", name: "Verification", address: "Synthetic" });
    ok(newBranch, 201);
    const { id: branchId } = newBranch.json();
    ok(await request("PUT", `/api/branches/${branchId}`, owner,
      { code: "TEST-VERIFY", name: "Verification edited", address: "", active: false }));
    const archived = (await request("GET", "/api/branches", owner)).json().find((b: { id: string }) => b.id === branchId);
    assert.equal(archived.active, false);
    assert.equal(archived.name, "Verification edited");

    const base = (await request("GET", "/api/inventory?search=880000000001", owner)).json();
    assert.equal(base.filter((row: { active: boolean }) => row.active).length, 2);
    const frame = base.find((row: { branchId: string }) => row.branchId === city);
    const low = (await request("GET", `/api/inventory?branchId=${pavia}&lowOnly=true`, stock)).json();
    assert(low.some((row: { sku: string; available: number; reorderPoint: number }) => row.sku === frame.sku && row.available === row.reorderPoint));
    const adjustment = { branchId: city, productId: frame.productId, kind: "issue", quantity: 8, reason: "Test reserve", requestKey: randomUUID() };
    ok(await request("POST", "/api/inventory/adjustments", clinician, adjustment), 403);
    ok(await request("POST", "/api/inventory/adjustments", stock, adjustment), 409);
    const count = { ...adjustment, kind: "count", expectedOnHand: 8, requestKey: randomUUID() };
    const noOp = await request("POST", "/api/inventory/adjustments", stock, count);
    ok(noOp);
    assert.equal(noOp.json().movementId, null);
    ok(await request("POST", "/api/inventory/adjustments", stock, { ...count, expectedOnHand: 7, requestKey: randomUUID() }), 409);

    const product = { sku: "verify-01", barcode: "TESTBARCODE", name: "Test variant", variant: "52 mm", category: "Frames", reorderPoint: 0 };
    const newItem = await request("POST", "/api/products", owner, product);
    ok(newItem, 201);
    const { id: productId } = newItem.json();
    const duplicate = await request("POST", "/api/products", owner, { ...product, sku: "VERIFY-01", barcode: null });
    ok(duplicate, 409);
    assert.equal(duplicate.json().message, "That SKU is already in use.");
    ok(await request("PUT", `/api/products/${productId}`, owner, { ...product, name: "Edited variant" }));
    const zero = (await request("GET", `/api/inventory?branchId=${city}&search=TESTBARCODE&lowOnly=true`, stock)).json()[0];
    assert.equal(zero.productId, productId);
    assert.equal(zero.available, 0);

    const receive = { branchId: city, productId, kind: "receipt", quantity: 7, reason: "Synthetic receipt", reference: "VERIFY-RECEIPT", requestKey: randomUUID() };
    const [posted, repeated] = await Promise.all([
      request("POST", "/api/inventory/adjustments", stock, receive),
      request("POST", "/api/inventory/adjustments", stock, receive),
    ]);
    ok(posted); ok(repeated);
    assert.deepEqual(posted.json(), repeated.json());
    assert.equal(posted.json().available, 7);
    ok(await request("POST", "/api/inventory/adjustments", stock, { ...receive, quantity: 2 }), 409);

    const issue = { ...receive, kind: "issue", quantity: 4, reason: "Synthetic issue", reference: "VERIFY-ISSUE", correctsId: posted.json().movementId };
    const results = await Promise.all([1, 2].map(() => request("POST", "/api/inventory/adjustments", stock, { ...issue, requestKey: randomUUID() })));
    assert.deepEqual(results.map(({ statusCode }) => statusCode).sort(), [200, 409]);
    assert.equal(results.find((r) => r.statusCode === 200)!.json().available, 3);
    ok(await request("PUT", "/api/inventory/reorder-point", stock, { branchId: city, productId, reorderOverride: 3 }), 204);
    assert.equal((await request("GET", `/api/inventory?branchId=${city}&productId=${productId}&lowOnly=true`, stock)).json()[0].reorderPoint, 3);
    const movements = (await request("GET", `/api/ledger?branchId=${city}&productId=${productId}&search=VERIFY`, stock)).json().entries;
    assert.equal(movements.length, 2);
    assert.equal(movements[0].correctsId, posted.json().movementId);
    assert.equal(movements[0].actor, "Demo Counter Staff");
    await assert.rejects(pool.query("UPDATE ops.movements SET reason='Changed' WHERE id=$1", [posted.json().movementId]), /immutable/);
    await verifyRoleConversion(pool);
    ok(await request("DELETE", "/api/auth/demo-session", counter), 204);
    ok(await request("GET", "/api/session", counter), 401);
  } finally {
    await app.close();
  }
  console.log("Phase 1 passed branch grants, catalog CRUD, exact reorder thresholds, reserved-stock guards, idempotency, concurrent issues and immutable ledger checks.");
}
