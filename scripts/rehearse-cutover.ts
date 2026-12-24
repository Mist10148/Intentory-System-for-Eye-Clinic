import assert from "node:assert/strict";
import pg from "pg";

const opening = [
  { branch: "ILOILO-CITY-DEMO", sku: "P7-OPENING-FRAME", onHand: 8, reserved: 2 },
  { branch: "PAVIA-DEMO", sku: "P7-OPENING-FRAME", onHand: 4, reserved: 0 },
];

export async function rehearseCutover(connectionString: string) {
  const db = new pg.Client({ connectionString });
  await db.connect();
  try {
    const { rows: [actor] } = await db.query("SELECT id FROM ops.staff WHERE name='Demo Counter Staff'");
    const measure = async () => (await db.query(`SELECT
      (SELECT count(*)::int FROM ops.products) AS products,
      (SELECT count(*)::int FROM ops.movements) AS movements,
      (SELECT count(*)::int FROM ops.reservations) AS reservations,
      (SELECT count(*)::int FROM ops.transfers WHERE status='in_transit') AS transit,
      (SELECT count(*)::int FROM ops.optical_jobs WHERE status IN ('reserved','at_lab','ready')) AS jobs,
      (SELECT count(*)::int FROM ops.purchase_orders po WHERE EXISTS (
        SELECT 1 FROM ops.purchase_lines l WHERE l.order_id=po.id AND l.quantity >
          coalesce((SELECT sum(quantity) FROM ops.purchase_receipt_lines
            WHERE order_id=po.id AND product_id=l.product_id),0))) AS "openPurchaseOrders",
      (SELECT coalesce(sum(amount),0)::text FROM ops.counter_posted_payments) AS collections,
      (SELECT (coalesce((SELECT sum(amount) FROM ops.report_sale_events),0) -
        coalesce((SELECT sum(amount) FROM ops.counter_posted_payments),0))::text) AS "netBalance"`)).rows[0];
    const before = await measure();
    await db.query("BEGIN");
    try {
      await db.query(`CREATE TEMP TABLE cutover_opening (
        branch text,sku text,on_hand integer CHECK (on_hand>=0),
        reserved integer CHECK (reserved BETWEEN 0 AND on_hand), PRIMARY KEY(branch,sku)
      ) ON COMMIT DROP`);
      for (const row of opening) await db.query("INSERT INTO cutover_opening VALUES ($1,$2,$3,$4)",
        [row.branch, row.sku, row.onHand, row.reserved]);
      async function validate() {
        const { rows } = await db.query(`SELECT i.branch FROM cutover_opening i LEFT JOIN ops.branches b
          ON b.code=i.branch AND b.active WHERE b.id IS NULL ORDER BY i.branch`);
        if (rows.length) throw new Error("Unmapped source branch " + rows[0].branch);
      }
      await db.query("SAVEPOINT validate_input");
      await db.query("INSERT INTO cutover_opening VALUES ('P7-UNKNOWN','P7-OPENING-FRAME',1,0)");
      await assert.rejects(validate, /Unmapped source branch P7-UNKNOWN/);
      await db.query("ROLLBACK TO SAVEPOINT validate_input");
      await validate();
      await db.query(`INSERT INTO ops.products(sku,name,category,reorder_point)
        SELECT DISTINCT sku,'Synthetic opening frame','Frames',0 FROM cutover_opening`);
      await db.query(`INSERT INTO ops.stock_positions(branch_id,product_id)
        SELECT b.id,p.id FROM cutover_opening i JOIN ops.branches b ON b.code=i.branch JOIN ops.products p ON p.sku=i.sku`);
      await db.query(`INSERT INTO ops.movements(branch_id,product_id,actor_id,kind,quantity_delta,reason,reference)
        SELECT b.id,p.id,$1,'opening',i.on_hand,'Synthetic cutover exercise','P7-OPENING:'||b.code
        FROM cutover_opening i JOIN ops.branches b ON b.code=i.branch JOIN ops.products p ON p.sku=i.sku WHERE i.on_hand>0`,
      [actor.id]);
      await db.query(`INSERT INTO ops.reservations(branch_id,product_id,reference,quantity)
        SELECT b.id,p.id,'P7-RESERVED:'||b.code,i.reserved
        FROM cutover_opening i JOIN ops.branches b ON b.code=i.branch JOIN ops.products p ON p.sku=i.sku WHERE i.reserved>0`);
      const { rows: projected } = await db.query(`SELECT b.code AS branch,p.sku,v.on_hand::int AS "onHand",v.reserved::int,
        (v.on_hand-v.reserved)::int AS available
        FROM ops.position_balances v JOIN ops.branches b ON b.id=v.branch_id JOIN ops.products p ON p.id=v.product_id
        WHERE p.sku=$1 ORDER BY b.code`, [opening[0]!.sku]);
      assert.deepEqual(projected, opening.map((row) => ({ ...row, available: row.onHand-row.reserved })));
      assert.deepEqual(await measure(), { ...before, products: before.products+1, movements: before.movements+2,
        reservations: before.reservations+1 });
    } finally { await db.query("ROLLBACK"); }
    assert.deepEqual(await measure(), before);
    console.log("Synthetic cutover rejected an unmapped branch, reconciled opening stock and reservations, and rolled back cleanly.");
  } finally { await db.end(); }
}
