import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { allowedBranches, inTransaction, requireOwner, writeQuery } from "./access.ts";
import { createOnce } from "./create-once.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { body, idParams, roles, text, uuid } from "./validation.ts";

type Branch = { code: string; name: string; address: string; active: boolean };
type Params = { id: string };
type Membership = { staffId: string; role: typeof roles[number] };

const branchFields = {
  code: { type: "string", pattern: "^[a-zA-Z0-9][a-zA-Z0-9-]{1,19}$" },
  name: text(120, 1),
  address: text(240),
};
const membershipSchema = {
  ...idParams,
  ...body({ staffId: uuid, role: { type: "string", enum: roles } }),
};

function values(branch: Branch) {
  const name = branch.name.trim();
  if (!name) throw new OperationError(400, "Branch name is required.");
  return [branch.code.toUpperCase(), name, branch.address.trim()];
}

export function registerBranches(app: FastifyInstance, pool: Pool, currentActor: CurrentActor, demo: boolean) {
  app.get("/api/session", async (request) => {
    const actor = await currentActor(request);
    const ids = await allowedBranches(pool, actor, []);
    const { rows } = await pool.query(
      `SELECT b.id, b.name, b.code, b.active,
         ARRAY(SELECT role FROM ops.memberships m WHERE m.staff_id = $1 AND m.branch_id = b.id ORDER BY role) AS roles
       FROM ops.branches b WHERE b.id = ANY($2::uuid[]) ORDER BY b.active DESC, b.name`,
      [actor.id, ids],
    );
    return { actor, branches: rows, demo };
  });

  app.get("/api/branches", async (request) => {
    const actor = await currentActor(request);
    const ids = await allowedBranches(pool, actor, []);
    const { rows } = await pool.query(
      `SELECT b.id, b.name, b.code, b.address, b.active,
         CASE WHEN $2 OR EXISTS (
           SELECT 1 FROM ops.memberships m WHERE m.staff_id = $3 AND m.branch_id = b.id
           AND m.role = 'counter'
         ) THEN (SELECT COALESCE(sum(v.on_hand),0)::double precision FROM ops.position_balances v WHERE v.branch_id = b.id)
         END AS "onHand",
         CASE WHEN $2 OR EXISTS (
           SELECT 1 FROM ops.memberships m WHERE m.staff_id = $3 AND m.branch_id = b.id
           AND m.role = 'counter'
         ) THEN (SELECT count(DISTINCT r.reference)::int FROM ops.reservations r WHERE r.branch_id = b.id AND r.released_at IS NULL)
         END AS "openReservations"
       FROM ops.branches b WHERE b.id = ANY($1::uuid[]) ORDER BY b.active DESC, b.name`,
      [ids, actor.owner, actor.id],
    );
    return rows;
  });

  app.post<{ Body: Branch }>("/api/branches", { schema: body(branchFields) }, async (request, reply) => {
    const actor = await currentActor(request);
    requireOwner(actor);
    const created = await createOnce(pool, request, actor, async (db) => {
      const { rows } = await db.query("INSERT INTO ops.branches (code, name, address) VALUES ($1,$2,$3) RETURNING id",
      values(request.body),);
      return rows[0];
    });
    return reply.code(201).send(created);
  });

  app.put<{ Params: Params; Body: Branch }>("/api/branches/:id", {
    schema: { ...idParams, ...body({ ...branchFields, active: { type: "boolean" } }) },
  }, async (request) => {
    requireOwner(await currentActor(request));
    const id = request.params.id;
    return inTransaction(pool, async (db) => {
      const branch = await db.query("SELECT id FROM ops.branches WHERE id = $1 FOR UPDATE", [id]);
      if (!branch.rowCount) throw new OperationError(404, "Branch not found.");
      if (!request.body.active) {
        const balance = await db.query(
          "SELECT 1 FROM ops.position_balances WHERE branch_id = $1 AND (on_hand <> 0 OR reserved <> 0) LIMIT 1",
          [id],
        );
        if (balance.rowCount) throw new OperationError(409, "Clear on-hand and reserved stock before archiving the branch.");
        const pending = await db.query(
          `SELECT 1 FROM ops.transfers WHERE status='in_transit' AND (source_id=$1 OR destination_id=$1)
           UNION ALL
           SELECT 1 FROM ops.purchase_orders o JOIN ops.purchase_lines l ON l.order_id=o.id
           WHERE o.branch_id=$1 AND l.quantity > COALESCE((
             SELECT sum(quantity) FROM ops.purchase_receipt_lines r WHERE r.order_id=l.order_id AND r.product_id=l.product_id
           ),0)
           UNION ALL
           SELECT 1 FROM ops.supplier_bills b WHERE b.branch_id=$1 AND b.amount > COALESCE((
             SELECT sum(amount) FROM ops.supplier_payments p WHERE p.bill_id=b.id
           ),0) LIMIT 1`, [id],
        );
        if (pending.rowCount) throw new OperationError(409, "Resolve in-transit transfers, open purchases and unpaid bills before archiving this branch.");
      }
      await db.query("UPDATE ops.branches SET code=$2, name=$3, address=$4, active=$5 WHERE id=$1",
        [id, ...values(request.body), request.body.active]);
      return { id };
    });
  });

  app.get<{ Params: Params }>("/api/branches/:id/memberships", { schema: idParams }, async (request) => {
    requireOwner(await currentActor(request));
    const { rows } = await pool.query(
      `SELECT s.id, s.name, ARRAY(SELECT m.role FROM ops.memberships m WHERE m.staff_id = s.id AND m.branch_id = $1 ORDER BY m.role) AS roles
       FROM ops.staff s WHERE s.active AND NOT s.owner ORDER BY s.name`,
      [request.params.id],
    );
    return rows;
  });

  app.put<{ Params: Params; Body: Membership }>("/api/branches/:id/memberships", {
    schema: membershipSchema,
  }, async (request, reply) => {
    requireOwner(await currentActor(request));
    const result = await writeQuery(pool,
      `INSERT INTO ops.memberships (branch_id, staff_id, role)
       SELECT b.id, s.id, $3 FROM ops.branches b CROSS JOIN ops.staff s
       WHERE b.id = $1 AND s.id = $2 AND b.active AND s.active AND NOT s.owner
       ON CONFLICT DO NOTHING`,
      [request.params.id, request.body.staffId, request.body.role],
    );
    if (!result.rowCount) {
      const existing = await pool.query(
        "SELECT 1 FROM ops.memberships WHERE branch_id=$1 AND staff_id=$2 AND role=$3",
        [request.params.id, request.body.staffId, request.body.role],
      );
      if (!existing.rowCount) throw new OperationError(404, "Active branch or staff account not found.");
    }
    return reply.code(204).send();
  });

  app.delete<{ Params: Params & Membership }>("/api/branches/:id/memberships/:staffId/:role", {
    schema: { params: { type: "object", properties: { id: uuid, staffId: uuid, role: { type: "string", enum: roles } }, required: ["id", "staffId", "role"] } },
  }, async (request, reply) => {
    requireOwner(await currentActor(request));
    const { id, staffId, role } = request.params;
    await writeQuery(pool, "DELETE FROM ops.memberships WHERE branch_id=$1 AND staff_id=$2 AND role=$3", [id, staffId, role]);
    return reply.code(204).send();
  });
}
