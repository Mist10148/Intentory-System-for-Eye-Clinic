import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { buildApp } from "../src/api/app.ts";

export async function verifyRolloutStock(connectionString: string) {
  const db = new pg.Pool({ connectionString });
  const app = buildApp(db, undefined, { mode: "demo" });
  const post = (path: string, payload: object, token?: string) =>
    app.inject({ method: "POST", url: "/api" + path, payload, headers: token ? { authorization: "Bearer " + token } : {} });
  const key = () => ({ requestKey: randomUUID() });
  async function login(name: string) {
    const { rows: [account] } = await db.query("SELECT id FROM ops.staff WHERE name=$1", [name]);
    const response = await post("/auth/demo-session", { staffId: account.id });
    assert.equal(response.statusCode, 201, response.body);
    return response.json().token;
  }
  try {
    const stock = await login("Demo Counter Staff");
    const cashier = await login("Demo Cashier");
    const owner = await login("Demo Owner");
    const { rows: [branches] } = await db.query(`SELECT
      (SELECT id FROM ops.branches WHERE code='ILOILO-CITY-DEMO') AS city,
      (SELECT id FROM ops.branches WHERE code='PAVIA-DEMO') AS pavia`);
    const { city, pavia } = branches;
    const product = await post("/products", {
      sku: "P7-RACE-FRAME", barcode: null, name: "Synthetic last frame", variant: "", category: "Frames", reorderPoint: 0,
    }, owner);
    assert.equal(product.statusCode, 201, product.body);
    const productId = product.json().id;
    const provision = async () => {
      const receipt = await post("/inventory/adjustments", {
        branchId: city, productId, kind: "receipt", quantity: 1, reason: "Synthetic release rehearsal", ...key(),
      }, stock);
      assert.equal(receipt.statusCode, 200, receipt.body);
    };
    await provision();
    const price = await app.inject({ method: "PUT", url: `/api/operations/${city}/prices`,
      headers: { authorization: "Bearer " + owner }, payload: { productId, unitPrice: 32000 } });
    assert.equal(price.statusCode, 200, price.body);
    const shift = await post(`/operations/${city}/shifts`, { openingCash: 0, ...key() }, cashier);
    assert.equal(shift.statusCode, 200, shift.body);
    const transfer = await post("/transfers", {
      sourceId: city, destinationId: pavia, notes: "Synthetic rollout transfer", lines: [{ productId, quantity: 1 }], ...key(),
    }, stock);
    assert.equal(transfer.statusCode, 200, transfer.body);
    const dispatchUrl = "/transfers/" + transfer.json().id + "/dispatch";
    const saleUrl = `/counter/${city}/sales`;
    const sale = { ...key(), shiftId: shift.json().id, patientId: null, handoffId: null, referralPatientId: null, discount: "none",
      lines: [{ productId, quantity: 1, unitPrice: 32000, reserved: false }], job: null,
      payment: { tender: "cash", amount: 32000, received: 32000, reference: "" },
      expectedTotal: 32000, accountId: null, guaranteeReference: "", externalReference: "" };
    const dispatch = { version: 1, ...key() };
    const results = await Promise.all([post(saleUrl, sale, cashier), post(dispatchUrl, dispatch, stock)]);
    assert.deepEqual(results.map((response) => response.statusCode).sort(), [200, 409], results.map((result) => result.body).join("\n"));
    const sold = results[0].statusCode === 200;
    const replay = sold ? await post(saleUrl, sale, cashier) : await post(dispatchUrl, dispatch, stock);
    assert.deepEqual(replay.json(), results[sold ? 0 : 1].json());
    const { rows: [projection] } = await db.query(`SELECT coalesce(sum(quantity_delta),0)::int AS stock,
      count(*) FILTER (WHERE quantity_delta<0)::int AS issues FROM ops.movements WHERE branch_id=$1 AND product_id=$2`,
      [city, productId]);
    assert.deepEqual(projection, { stock: 0, issues: 1 });
    const { rows: [payments] } = await db.query(`SELECT count(*)::int AS count FROM ops.counter_posted_payments
      WHERE sale_id IN (SELECT sale_id FROM ops.counter_sale_lines WHERE product_id=$1)`, [productId]);
    assert.equal(payments.count, sold ? 1 : 0);
    if (sold) {
      await provision();
      const sent = await post(dispatchUrl, { version: 1, ...key() }, stock);
      assert.equal(sent.statusCode, 200, sent.body);
    }
    assert.equal((await db.query("SELECT status FROM ops.transfers WHERE id=$1", [transfer.json().id])).rows[0].status, "in_transit");
    assert.equal((await db.query("SELECT count(*)::int AS count FROM ops.movements WHERE product_id=$1 AND branch_id=$2",
      [productId, pavia])).rows[0].count, 0);
    console.log("Joint checkout and dispatch consumed the last unit once and preserved a scoped in-transit transfer.");
  } finally { await app.close(); }
}
