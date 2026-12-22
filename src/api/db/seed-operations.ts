import type { Pool } from "pg";
import { inTransaction } from "../ops/access.ts";

type Walkthrough = {
  branches: { id: string; name: string }[];
  staff: { id: string; role: string; branchIds: string[] }[];
  items: { sku: string; name: string }[];
  stock: { branchId: string; sku: string; onHand: number; reserved: number }[];
  job: { id: string };
};

function fixtureId(group: number, index: number) {
  return `00000000-0000-4000-8000-${String(group * 10000 + index + 1).padStart(12, "0")}`;
}

export async function seedOperations(pool: Pool, fixture: Walkthrough) {
  await inTransaction(pool, async (db) => {
    const branches = new Map<string, string>();
    const products = new Map<string, string>();
    for (const [index, branch] of fixture.branches.entries()) {
      const id = fixtureId(1, index);
      await db.query("INSERT INTO ops.branches (id,code,name,address) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING",
        [id, branch.id.toUpperCase(), branch.name, "Iloilo · synthetic location"]);
      branches.set(branch.id, id);
    }
    const labels: Record<string, string> = { owner: "Demo Owner", stock: "Demo Stock Clerk", counter: "Demo Cashier", optometrist: "Demo Optometrist" };
    for (const [index, staff] of fixture.staff.entries()) {
      const id = fixtureId(2, index);
      const name = labels[staff.role] ?? `Demo ${staff.role}`;
      const created = await db.query(
        "INSERT INTO ops.staff (id,provider,subject,name,owner) VALUES ($1,'demo',$2,$3,$4) ON CONFLICT (id) DO NOTHING RETURNING id",
        [id, staff.id, name, staff.role === "owner"],
      );
      // Preserve changes made to demo branch grants on a later seed.
      if (created.rowCount && staff.role !== "owner") {
        for (const branch of staff.branchIds) {
          await db.query(
            "INSERT INTO ops.memberships (staff_id,branch_id,role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",
            [id, branches.get(branch), staff.role],
          );
        }
      }
      if (staff.role === "optometrist") {
        await db.query(
          "INSERT INTO ops.clinical_issuers (staff_id,license) VALUES ($1,'SYNTHETIC-OPT-01') ON CONFLICT DO NOTHING", [id],
        );
      }
    }
    for (const [index, [subject, name, role]] of [
      ["phase4-demo-manager", "Demo Branch Manager", "manager"],
      ["phase4-demo-dispensing", "Demo Dispenser", "dispensing"],
    ].entries()) {
      const id = fixtureId(6, index);
      const account = await db.query(`
        INSERT INTO ops.staff (id,provider,subject,name) VALUES ($1,'demo',$2,$3)
        ON CONFLICT (id) DO NOTHING RETURNING id`, [id, subject, name]);
      if (account.rowCount) await db.query("INSERT INTO ops.memberships (staff_id,branch_id,role) VALUES ($1,$2,$3)",
        [id, branches.get(fixture.branches[0]!.id), role]);
    }
    for (const [index, item] of fixture.items.entries()) {
      const id = fixtureId(3, index);
      const isFrame = item.sku.startsWith("FRAME");
      await db.query(
        `INSERT INTO ops.products (id,sku,barcode,name,category,variant,reorder_point)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [id, item.sku, `88000000000${index + 1}`, item.name, isFrame ? "Frames" : "Lenses", isFrame ? "Navy · 52 mm" : "Clear · standard", isFrame ? 4 : 6],
      );
      products.set(item.sku, id);
    }
    for (const [index, stock] of fixture.stock.entries()) {
      const position = [branches.get(stock.branchId), products.get(stock.sku)];
      await db.query("INSERT INTO ops.stock_positions (branch_id,product_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", position);
      await db.query(
        "INSERT INTO ops.checkout_prices (branch_id,product_id,unit_price) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",
        [...position, stock.sku.startsWith("FRAME") ? 120000 : 50000],
      );
      await db.query(
        `INSERT INTO ops.movements (id,branch_id,product_id,actor_id,kind,quantity_delta,reason,reference)
         VALUES ($1,$2,$3,$4,'opening',$5,'Synthetic opening stock','ILOILO-DEMO') ON CONFLICT (id) DO NOTHING`,
        [fixtureId(4, index), ...position, fixtureId(2, 0), stock.onHand],
      );
      if (stock.reserved > 0) {
        await db.query(
          `INSERT INTO ops.reservations (id,branch_id,product_id,reference,quantity)
           VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
          [fixtureId(5, index), ...position, fixture.job.id, stock.reserved],
        );
      }
    }
  });
}
