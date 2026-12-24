import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction, lockBranch, requireOwner, scopeStock } from "./access.ts";
import { OperationError, type Actor, type CurrentActor } from "./identity.ts";
import { checkProducts, checkVersion, commandFields, linesOf, positiveUnits, postStock, requiredText,
  runCommand, sortedLines, transitionFields, type Params, type Scope, type Units } from "./procurement.ts";
import { body, idParams, object, quantity, text, uuid } from "./validation.ts";

type Draft = { sourceId: string; destinationId: string; lines: Units[]; notes: string; dispatch?: boolean; requestKey: string };
type List = Scope & { status?: string; page?: number };
const pageSize = 25;
type Transition = { requestKey: string; version: number };
type Receive = Transition & { lines: Units[]; reason: string };
type Transfer = { id: string; sourceId: string; destinationId: string; status: string; version: number };

const summary = `
  SELECT t.id, t.source_id AS "sourceId", t.destination_id AS "destinationId",
    source.name AS "source", destination.name AS "destination", t.notes, t.status, t.version,
    t.created_at AS "createdAt", s.name AS "createdBy", l.units, l.items,
    EXISTS (SELECT 1 FROM ops.transfer_events e WHERE e.transfer_id=t.id AND e.action='discrepancy') AS discrepancy
  FROM ops.transfers t JOIN ops.branches source ON source.id=t.source_id
  JOIN ops.branches destination ON destination.id=t.destination_id JOIN ops.staff s ON s.id=t.created_by
  CROSS JOIN LATERAL (SELECT sum(l.quantity)::int AS units,string_agg(l.quantity||' × '||p.name,', ' ORDER BY p.name) AS items
    FROM ops.transfer_lines l JOIN ops.products p ON p.id=l.product_id WHERE l.transfer_id=t.id) l`;

async function findTransfer(db: PoolClient, actor: Actor, id: string) {
  const ids = await scopeStock(db, actor);
  const { rows } = await db.query<Transfer>(
    `${summary} WHERE t.id=$1 AND (t.source_id=ANY($2::uuid[]) OR t.destination_id=ANY($2::uuid[]))`, [id, ids],
  );
  if (!rows[0]) throw new OperationError(404, "Transfer not found in your branches.");
  return rows[0];
}

async function transferLines(db: PoolClient, id: string) {
  return (await db.query<Units & { sku: string; name: string }>(
    `SELECT l.product_id AS "productId", l.quantity, p.sku, p.name FROM ops.transfer_lines l
     JOIN ops.products p ON p.id=l.product_id WHERE l.transfer_id=$1 ORDER BY l.product_id`, [id],
  )).rows;
}

async function lockTransfer(db: PoolClient, id: string, version: number, status: string) {
  const { rows } = await db.query<{ version: number; status: string }>(
    "SELECT version,status FROM ops.transfers WHERE id=$1 FOR UPDATE", [id],
  );
  checkVersion(rows[0]!.version, version);
  if (rows[0]!.status !== status) throw new OperationError(409, "This transfer is no longer ready for this step.");
}

async function recordEvent(db: PoolClient, actor: Actor, transfer: Transfer,
  action: "dispatch" | "receive" | "discrepancy", lines: Units[], reason = "") {
  const event = await db.query<{ id: string }>(
    "INSERT INTO ops.transfer_events (transfer_id,action,actor_id,reason) VALUES ($1,$2,$3,$4) RETURNING id",
    [transfer.id, action, actor.id, reason],
  );
  const id = event.rows[0]!.id;
  for (const line of lines) {
    const movementId = action === "discrepancy" || line.quantity === 0 ? null : await postStock(db, {
      branchId: action === "dispatch" ? transfer.sourceId : transfer.destinationId,
      productId: line.productId, actorId: actor.id, delta: action === "dispatch" ? -line.quantity : line.quantity,
      kind: action === "dispatch" ? "transfer_dispatch" : "transfer_receipt",
      reason: action === "dispatch" ? "Transfer dispatch" : "Transfer receipt", reference: `TR-${transfer.id}`,
    });
    await db.query(
      `INSERT INTO ops.transfer_event_lines (event_id,transfer_id,product_id,quantity,movement_id)
       VALUES ($1,$2,$3,$4,$5)`, [id, transfer.id, line.productId, line.quantity, movementId],
    );
  }
  const status = action === "receive" ? "received" : "in_transit";
  await db.query("UPDATE ops.transfers SET status=$2, version=version+1 WHERE id=$1", [transfer.id, status]);
  return { id: transfer.id, eventId: id, status, version: transfer.version + 1, discrepancy: action === "discrepancy" };
}

export function registerTransfers(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Querystring: List }>("/api/transfers", { schema: { querystring: object({ branchId: uuid,
    status: { type: "string", enum: ["draft", "in_transit", "received"] }, page: { type: "integer", minimum: 1, maximum: 100000 } }, []) } }, async (request) => {
    const ids = await scopeStock(pool, await currentActor(request), request.query.branchId);
    const { status = null, page = 1 } = request.query;
    const where = "WHERE (t.source_id=ANY($1::uuid[]) OR t.destination_id=ANY($1::uuid[])) AND ($2::text IS NULL OR t.status=$2)";
    const { rows: [count] } = await pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM ops.transfers t ${where}`, [ids, status]);
    const { rows } = await pool.query(`${summary} ${where} ORDER BY t.created_at DESC,t.id LIMIT ${pageSize} OFFSET $3`,
      [ids, status, (page - 1) * pageSize]);
    return { rows, total: count!.total };
  });

  app.get<{ Params: Params }>("/api/transfers/:id", { schema: idParams }, async (request) => {
    const actor = await currentActor(request);
    const { id } = request.params;
    return inTransaction(pool, async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const transfer = await findTransfer(db, actor, id);
      const lines = await transferLines(db, id);
      const events = (await db.query(
        `SELECT e.id,e.action,e.reason,e.created_at AS "createdAt",s.name AS actor,
           jsonb_agg(jsonb_build_object('productId',l.product_id,'quantity',l.quantity,'movementId',l.movement_id)
             ORDER BY l.product_id) AS lines
         FROM ops.transfer_events e JOIN ops.staff s ON s.id=e.actor_id
         JOIN ops.transfer_event_lines l ON l.event_id=e.id
         WHERE e.transfer_id=$1 GROUP BY e.id,s.name ORDER BY e.created_at,e.id`, [id],
      )).rows;
      return { ...transfer, lines, events };
    });
  });

  app.post<{ Body: Draft }>("/api/transfers", { schema: body({
    sourceId: uuid, destinationId: uuid, notes: text(240), lines: linesOf({ quantity: positiveUnits }), dispatch: { type: "boolean" }, ...commandFields,
  }, ["sourceId", "destinationId", "notes", "lines", "requestKey"]) }, async (request) => {
    const actor = await currentActor(request);
    const input = { ...request.body, sourceId: request.body.sourceId.toLowerCase(),
      destinationId: request.body.destinationId.toLowerCase(), lines: sortedLines(request.body.lines) };
    if (input.sourceId === input.destinationId) throw new OperationError(400, "Choose different source and destination branches.");
    return inTransaction(pool, async (db) => {
      await scopeStock(db, actor, input.destinationId);
      return runCommand(db, actor, input.sourceId, "transfer draft", input, async () => {
        await lockBranch(db, actor, input.destinationId);
        await checkProducts(db, input.lines);
        const balances = await db.query<{ productId: string; available: number }>(
          `SELECT product_id AS "productId", (on_hand-reserved)::float8 AS available FROM ops.position_balances
           WHERE branch_id=$1 AND product_id=ANY($2::uuid[])`, [input.sourceId, input.lines.map((line) => line.productId)],
        );
        const available = new Map(balances.rows.map((row) => [row.productId, row.available]));
        if (input.lines.some((line) => line.quantity > (available.get(line.productId) ?? 0))) {
          throw new OperationError(409, "The source does not have enough available stock for these lines.");
        }
        const { rows } = await db.query<{ id: string }>(
          "INSERT INTO ops.transfers (source_id,destination_id,notes,created_by) VALUES ($1,$2,$3,$4) RETURNING id",
          [input.sourceId, input.destinationId, input.notes.trim(), actor.id],
        );
        const id = rows[0]!.id;
        for (const line of input.lines) {
          await db.query("INSERT INTO ops.transfer_lines (transfer_id,product_id,quantity) VALUES ($1,$2,$3)",
            [id, line.productId, line.quantity]);
        }
        if (!input.dispatch) return { id, version: 1, status: "draft" };
        return recordEvent(db, actor, await findTransfer(db, actor, id), "dispatch", input.lines);
      });
    });
  });

  app.post<{ Params: Params; Body: Transition }>("/api/transfers/:id/dispatch",
    { schema: { ...idParams, ...body(transitionFields) } }, async (request) => {
      const actor = await currentActor(request);
      const input = { ...request.body, id: request.params.id };
      return inTransaction(pool, async (db) => {
        const transfer = await findTransfer(db, actor, input.id);
        return runCommand(db, actor, transfer.sourceId, "transfer dispatch", input, async () => {
          await lockTransfer(db, transfer.id, input.version, "draft");
          const destination = await db.query<{ active: boolean }>(
            "SELECT active FROM ops.branches WHERE id=$1 FOR SHARE", [transfer.destinationId],
          );
          if (!destination.rows[0]!.active) throw new OperationError(409, "The destination branch is archived.");
          return recordEvent(db, actor, { ...transfer, version: input.version }, "dispatch", await transferLines(db, input.id));
        });
      });
    });

  app.post<{ Params: Params; Body: Receive }>("/api/transfers/:id/receive",
    { schema: { ...idParams, ...body({ ...transitionFields, reason: text(240), lines: linesOf({ quantity }) }) } },
    async (request) => {
      const actor = await currentActor(request);
      const input = { ...request.body, id: request.params.id, lines: sortedLines(request.body.lines) };
      return inTransaction(pool, async (db) => {
        const transfer = await findTransfer(db, actor, input.id);
        return runCommand(db, actor, transfer.destinationId, "transfer receipt", input, async () => {
          await lockTransfer(db, transfer.id, input.version, "in_transit");
          const sent = await transferLines(db, transfer.id);
          if (sent.length !== input.lines.length || sent.some((line, index) => line.productId !== input.lines[index]?.productId)) {
            throw new OperationError(400, "Review the received count for every dispatched line.");
          }
          const mismatch = sent.some((line, index) => line.quantity !== input.lines[index]!.quantity);
          const reported = (await db.query(
            "SELECT 1 FROM ops.transfer_events WHERE transfer_id=$1 AND action='discrepancy'", [transfer.id],
          )).rowCount;
          if (reported) requireOwner(actor);
          const action = mismatch && !reported ? "discrepancy" : "receive";
          const reason = reported ? requiredText(input.reason, "Resolution reason")
            : action === "discrepancy" ? requiredText(input.reason, "Discrepancy reason") : "";
          return recordEvent(db, actor, { ...transfer, version: input.version }, action, input.lines, reason);
        });
      });
    });
}
