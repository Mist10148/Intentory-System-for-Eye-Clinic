import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { buildApp } from "../src/api/app.ts";

export async function verifyPhase2(connectionString: string) {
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
  const key = () => ({ requestKey: randomUUID() });

  try {
    const owner = await login("Demo Owner");
    const stock = await login("Demo Counter Staff");
    const clinician = await login("Demo Optometrist");
    const branches = await expect(call("GET", "/branches", owner));
    const city = branches.find((b: { code: string }) => b.code === "ILOILO-CITY-DEMO").id;
    const pavia = branches.find((b: { code: string }) => b.code === "PAVIA-DEMO").id;
    const frame = (await expect(call("GET", "/inventory?search=880000000001", owner)))[0].productId;
    const lens = (await expect(call("GET", "/inventory?search=880000000002", owner)))[0].productId;
    const position = async (branch: string, product = frame) =>
      (await expect(call("GET", `/inventory?branchId=${branch}&productId=${product}`, owner)))[0];

    const clerks = [["phase2-city", "Source clerk", city], ["phase2-pavia", "Destination clerk", pavia]];
    for (const [subject, name, branch] of clerks) {
      const { rows } = await pool.query(
        "INSERT INTO ops.staff (provider,subject,name) VALUES ('demo',$1,$2) RETURNING id", [subject, name],
      );
      await expect(call("PUT", `/branches/${branch}/memberships`, owner, { staffId: rows[0].id, role: "counter" }), 204);
    }
    const source = await login("Source clerk");
    const destination = await login("Destination clerk");

    await expect(call("GET", "/purchase-orders"), 401);
    await expect(call("GET", "/suppliers", clinician), 403);
    await expect(call("GET", "/supplier-payables", clinician), 403);
    await expect(call("GET", `/suppliers?branchId=${pavia}`, source), 403);
    const vendor = await expect(call("POST", "/suppliers", destination, {
      branchId: pavia, name: "Synthetic Supply", contact: "orders@example.invalid", ...key(),
    }));
    await expect(call("PUT", `/suppliers/${vendor.id}`, destination, {
      branchId: pavia, name: "Synthetic Optical Supply", contact: "orders@example.invalid",
    }));
    await expect(call("PUT", `/suppliers/${vendor.id}`, source, {
      branchId: pavia, name: "Unauthorized", contact: "",
    }), 403);
    const orderInput = { branchId: pavia, supplierId: vendor.id, expectedDate: "2027-01-15", notes: "Synthetic order",
      lines: [{ productId: frame, quantity: 10, unitCost: 12000 }, { productId: lens, quantity: 2, unitCost: 3000 }], ...key() };
    await expect(call("POST", "/purchase-orders", source, orderInput), 403);
    await expect(call("POST", "/purchase-orders", stock, { ...orderInput, expectedDate: "2027-02-30" }), 400);
    await expect(call("POST", "/purchase-orders", stock, { ...orderInput, branchId: city }), 400);
    const created = await expect(call("POST", "/purchase-orders", stock, orderInput));
    assert.deepEqual(await expect(call("POST", "/purchase-orders", stock, orderInput)), created);
    const orderPath = `/purchase-orders/${created.id}`;
    await expect(call("GET", orderPath, source), 404);
    assert.equal((await expect(call("GET", "/purchase-orders", source))).length, 0);
    const sourceStart = await position(city);
    const destStart = await position(pavia);

    const first = { version: 1, reference: "Synthetic delivery 1", lines: [{ productId: frame, quantity: 4 }], ...key() };
    await expect(call("POST", orderPath + "/receipts", source, first), 404);
    const receipts = await Promise.all([1, 2].map(() => expect(call("POST", orderPath + "/receipts", destination, first))));
    assert.deepEqual(receipts[0], receipts[1]);
    await expect(call("POST", orderPath + "/receipts", destination, { ...first, reference: "Changed" }), 409);
    let order = await expect(call("GET", orderPath, owner));
    assert.equal(order.lines.find((line: { productId: string }) => line.productId === frame).remaining, 6);
    assert.equal(order.remaining, 8);
    assert.equal(order.receipts.length, 1);
    assert.equal((await position(pavia)).onHand, destStart.onHand + 4);
    assert.equal((await position(city)).onHand, sourceStart.onHand);
    await expect(call("POST", orderPath + "/receipts", destination, {
      version: 2, reference: "Too many", lines: [{ productId: frame, quantity: 7 }], ...key(),
    }), 409);
    const last = { version: 2, reference: "Synthetic delivery 2",
      lines: [{ productId: frame, quantity: 6 }, { productId: lens, quantity: 2 }] };
    const racingReceipts = await Promise.all([1, 2].map(() => call("POST", orderPath + "/receipts", destination, { ...last, ...key() })));
    assert.deepEqual(racingReceipts.map((result) => result.statusCode).sort(), [200, 409]);
    order = await expect(call("GET", orderPath, destination));
    assert.equal(order.remaining, 0);
    assert.equal(order.receipts.length, 2);
    assert.equal((await position(pavia)).onHand, destStart.onHand + 10);
    assert.equal((await position(city)).onHand, sourceStart.onHand);
    const receiptMovement = order.receipts[0].lines[0].movementId;
    await assert.rejects(pool.query("UPDATE ops.movements SET reason='Changed' WHERE id=$1", [receiptMovement]), /immutable/);
    await assert.rejects(pool.query("DELETE FROM ops.movements WHERE id=$1", [receiptMovement]), /immutable/);
    assert.equal(order.bills.length, 0);

    const billInput = { reference: "SYN-BILL-01", amount: 126000, dueDate: "2027-02-15", ...key() };
    await expect(call("POST", orderPath + "/bills", source, billInput), 404);
    const bill = await expect(call("POST", orderPath + "/bills", destination, billInput));
    assert.deepEqual(await expect(call("POST", orderPath + "/bills", destination, billInput)), bill);
    await expect(call("POST", orderPath + "/bills", owner, { ...billInput, ...key() }), 409);
    const payPath = `/supplier-bills/${bill.id}/payments`;
    const payment = { reference: "SYN-PAY-01", amount: 50000, paidDate: "2027-01-16", ...key() };
    await expect(call("POST", payPath, source, payment), 404);
    await expect(call("POST", payPath, clinician, payment), 403);
    const paid = await expect(call("POST", payPath, owner, payment));
    assert.equal(paid.outstanding, 76000);
    assert.deepEqual(await expect(call("POST", payPath, owner, payment)), paid);
    await expect(call("POST", payPath, destination, { ...payment, ...key() }), 409);
    const competing = await Promise.all(["02", "03"].map((suffix) =>
      call("POST", payPath, destination, { ...payment, reference: `SYN-PAY-${suffix}`, ...key() })));
    assert.deepEqual(competing.map((result) => result.statusCode).sort(), [200, 409]);
    const payable = (await expect(call("GET", `/supplier-payables?branchId=${pavia}`, destination)))[0];
    assert.equal(payable.paid, 100000);
    assert.equal(payable.outstanding, 26000);
    assert.equal((await expect(call("GET", "/supplier-payables", source))).length, 0);

    const draft = { sourceId: city, destinationId: pavia, notes: "Synthetic transfer",
      lines: [{ productId: frame, quantity: 3 }, { productId: lens, quantity: 2 }], ...key() };
    await expect(call("POST", "/transfers", source, draft), 403);
    await expect(call("POST", "/transfers", owner, { ...draft, destinationId: city }), 400);
    const transfer = await expect(call("POST", "/transfers", stock, draft));
    const transferPath = `/transfers/${transfer.id}`;
    assert.deepEqual(await expect(call("POST", "/transfers", stock, draft)), transfer);
    assert.equal((await position(city)).onHand, sourceStart.onHand);
    await expect(call("GET", `/transfers?branchId=${pavia}`, source), 403);
    await expect(call("GET", transferPath, clinician), 403);
    await expect(call("GET", transferPath, destination));
    const dispatch = { version: 1, ...key() };
    await expect(call("POST", transferPath + "/dispatch", destination, dispatch), 403);
    const sent = await Promise.all([1, 2].map(() => expect(call("POST", transferPath + "/dispatch", source, dispatch))));
    assert.deepEqual(sent[0], sent[1]);
    await expect(call("POST", transferPath + "/dispatch", source, { ...dispatch, ...key() }), 409);
    assert.equal((await position(city)).onHand, sourceStart.onHand - 3);
    assert.equal((await position(city, lens)).reserved, 2);
    assert.equal((await position(pavia)).onHand, destStart.onHand + 10);
    const reportScope = `branches=${city}&branches=${pavia}`;
    const dashboard = await expect(call("GET", "/reports/dashboard?" + reportScope, owner));
    const transit = await expect(call("GET", "/reports/records/transfers?status=in_transit&" + reportScope, owner));
    assert.deepEqual(transit.rows.filter((row: { recordId: string }) => row.recordId === transfer.id)
      .map((row: { units: number }) => row.units), [5]);
    assert.equal(dashboard.metrics.transfers.dispatched, transit.totalRows, "A transfer between two selected branches counts once");
    await expect(call("GET", "/reports/records/transfers?status=ready", owner), 400);
    const receive = { version: 2, reason: "", lines: draft.lines, ...key() };
    await expect(call("POST", transferPath + "/receive", source, receive), 403);
    const received = await Promise.all([1, 2].map(() => expect(call("POST", transferPath + "/receive", destination, receive))));
    assert.deepEqual(received[0], received[1]);
    assert.equal((await position(pavia)).onHand, destStart.onHand + 13);
    assert.equal((await expect(call("GET", transferPath, source))).events.length, 2);
    const ledger = await expect(call("GET", `/ledger?search=TR-${transfer.id}`, owner));
    assert.deepEqual(ledger.entries.map((line: { delta: number }) => line.delta).sort((a: number, b: number) => a - b), [-3, -2, 2, 3]);

    const reserveLines = [{ productId: frame, quantity: 4 }];
    const reservedDraft = await expect(call("POST", "/transfers", stock, { ...draft, lines: reserveLines, ...key() }));
    const adjustment = { branchId: city, productId: frame, kind: "issue", quantity: 1, reason: "Competing use", ...key() };
    await expect(call("POST", "/inventory/adjustments", source, adjustment));
    await expect(call("POST", `/transfers/${reservedDraft.id}/dispatch`, source, { version: 1, ...key() }), 409);
    assert.equal((await expect(call("GET", `/transfers/${reservedDraft.id}`, owner))).status, "draft");
    const discrepancyLines = [{ productId: frame, quantity: 1 }];
    const discrepancy = await expect(call("POST", "/transfers", stock, { ...draft, lines: discrepancyLines, ...key() }));
    const reviewPath = `/transfers/${discrepancy.id}`;
    await expect(call("POST", reviewPath + "/dispatch", source, { version: 1, ...key() }));
    const report = { version: 2, reason: "Package still with courier", lines: [{ productId: frame, quantity: 0 }], ...key() };
    const review = await expect(call("POST", reviewPath + "/receive", destination, report));
    assert.equal(review.discrepancy, true);
    assert.deepEqual(await expect(call("POST", reviewPath + "/receive", destination, report)), review);
    assert.equal((await position(pavia)).onHand, destStart.onHand + 13);
    const resolve = { version: 3, reason: "Courier confirmed package lost", lines: report.lines, ...key() };
    await expect(call("POST", reviewPath + "/receive", destination, resolve), 403);
    await expect(call("POST", reviewPath + "/receive", owner, resolve));
    assert.equal((await position(pavia)).onHand, destStart.onHand + 13);
    assert.equal((await expect(call("GET", reviewPath, destination))).status, "received");

    await expect(call("PUT", "/inventory/reorder-point", destination, { branchId: pavia, productId: frame, reorderOverride: 50 }), 204);
    await expect(call("PUT", "/reorder-defaults", destination, {
      branchId: pavia, productId: frame, supplierId: vendor.id, quantity: 10, unitCost: 12345, leadDays: 2,
    }), 204);
    const reorder = { branchId: pavia, productId: frame, supplierId: vendor.id, quantity: 10, unitCost: 12345, ...key() };
    await expect(call("POST", "/reorder-purchase-orders", source, reorder), 403);
    await expect(call("POST", "/reorder-purchase-orders", destination, { ...reorder, quantity: 9 }), 409);
    const reorderResults = await Promise.all([
      call("POST", "/reorder-purchase-orders", destination, reorder),
      call("POST", "/reorder-purchase-orders", destination, { ...reorder, ...key() }),
    ]);
    assert.deepEqual(reorderResults.map((result) => result.statusCode).sort(), [200, 409]);
    const reordered = reorderResults.find((result) => result.statusCode === 200)!.json();
    const reorderedDetail = await expect(call("GET", `/purchase-orders/${reordered.id}`, destination));
    assert.equal(reorderedDetail.lines[0].unitCost, 12345);
    assert.equal(reorderedDetail.remaining, 10);
    const queue = await expect(call("GET", `/reorder-suggestions?branchId=${pavia}&productId=${frame}`, destination));
    assert.equal(queue[0].pending, 10);
    assert.equal(queue[0].orderQuantity, 0);

    // One step from the transfer screen: create and send. A repeat of the same request moves nothing more.
    const before = (await position(city)).onHand;
    const direct = { ...draft, lines: [{ productId: frame, quantity: 1 }], dispatch: true, ...key() };
    const moved = await expect(call("POST", "/transfers", stock, direct));
    assert.equal(moved.status, "in_transit");
    assert.deepEqual(await expect(call("POST", "/transfers", stock, direct)), moved);
    assert.equal((await position(city)).onHand, before - 1);
    await expect(call("POST", "/transfers", stock, { ...direct, lines: [{ productId: frame, quantity: 999999 }], ...key() }), 409);
    assert.equal((await position(city)).onHand, before - 1);
    const moving = await expect(call("GET", "/transfers?status=in_transit", owner));
    assert.ok(moving.rows.some((row: { id: string; items: string }) => row.id === moved.id && row.items.startsWith("1 × ")));
    assert.ok(moving.total >= moving.rows.length && moving.rows.every((row: { status: string }) => row.status === "in_transit"));

    const available = (await position(city)).available;
    const competingDraft = await expect(call("POST", "/transfers", stock, {
      ...draft, lines: [{ productId: frame, quantity: available }], ...key(),
    }));
    const competingPosts = await Promise.all([
      call("POST", `/transfers/${competingDraft.id}/dispatch`, source, { version: 1, ...key() }),
      call("POST", "/inventory/adjustments", source, { ...adjustment, quantity: available, ...key() }),
    ]);
    assert.deepEqual(competingPosts.map((result) => result.statusCode).sort(), [200, 409]);
    assert.equal((await position(city)).available, 0);
    assert.equal((await position(pavia)).onHand, destStart.onHand + 13);

    const destinationStaff = await pool.query("SELECT id FROM ops.staff WHERE subject='phase2-pavia'");
    await expect(call("DELETE", `/branches/${pavia}/memberships/${destinationStaff.rows[0].id}/counter`, owner), 204);
    await expect(call("POST", transferPath + "/receive", destination, receive), 403);
    console.log("Phase 2 purchasing, payables, transfers, stock reconciliation and branch access checks passed.");
  } finally {
    await app.close();
  }
}
