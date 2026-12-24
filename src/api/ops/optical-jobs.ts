import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { inTransaction, lockPosition } from "./access.ts";
import { auditPatient, branchParams, clinicalParams, patientFor, type ClinicalParams } from "./clinical-access.ts";
import { appendJobEvent, checkAvailability, counterAccess, counterCommand, issueStock, jobFields, jobRoles, lockSale, lockShift,
  manilaDay, nullableId, paymentFields, postPayment, requireActivation, reserveJob, resolveSubject, saleBalance,
  type JobInput, type Payment, type Subject } from "./counter.ts";
import { OperationError, type CurrentActor } from "./identity.ts";
import { checkProducts, checkVersion, linesOf, positiveUnits, requiredText, sortedLines, transitionFields, type Units } from "./procurement.ts";
import { body, object, text, uuid } from "./validation.ts";

type Branch = { branchId: string };
type NewJob = Subject & JobInput & { requestKey: string; components: Units[] };
type Action = "at_lab" | "ready" | "collected" | "cancelled" | "move_back" | "remake" | "warranty";
type Transition = { requestKey: string; version: number; action: Action; reason: string; shiftId: string | null; payment: Payment | null };
const base = "/api/counter/:branchId/jobs";
const readRoles = [...jobRoles, "optometrist"];
const selectJob = `j.id,'J-'||j.job_no AS reference,j.sale_id AS "saleId",j.status,j.version,
  j.created_at AS "createdAt",j.promised_on::text AS "promisedOn",j.ready_at AS "readyAt",
  j.lab,j.supplier,
  ${manilaDay}-(j.created_at AT TIME ZONE 'Asia/Manila')::date AS age,
  CASE WHEN j.status='at_lab' THEN ${manilaDay}-(j.at_lab_at AT TIME ZONE 'Asia/Manila')::date END AS "daysAtLab",
  j.status NOT IN ('collected','cancelled') AND j.promised_on<${manilaDay} AS overdue`;
// What a board card shows. Names follow the same home branch or grant rule as patient search.
const cardFields = `${selectJob},patient.name AS "patientName",items.names AS items,sale.balance,sale."accountKind"`;
const cardJoins = `LEFT JOIN LATERAL (
    SELECT p.first_name||' '||p.last_name AS name,p.patient_no AS no FROM ops.patients p WHERE p.merged_into IS NULL
      AND j.patient_id IN (SELECT ops.patient_identity_ids(p.id)) AND (p.home_branch_id=j.branch_id OR EXISTS (
        SELECT FROM ops.patient_grants g WHERE g.patient_id=p.id AND g.branch_id=j.branch_id AND g.active
      )) LIMIT 1
  ) patient ON true
  LEFT JOIN LATERAL (
    SELECT string_agg(p.name||CASE WHEN r.quantity>1 THEN ' × '||r.quantity ELSE '' END,', ' ORDER BY p.category<>'Lenses',p.name) AS names
    FROM ops.optical_job_components c JOIN ops.reservations r ON r.id=c.reservation_id JOIN ops.products p ON p.id=c.product_id WHERE c.job_id=j.id
  ) items ON true
  LEFT JOIN LATERAL (
    SELECT (s.total+coalesce((SELECT sum(amount) FROM ops.counter_sale_corrections WHERE sale_id=s.id),0)
      -coalesce((SELECT sum(amount) FROM ops.counter_payment_events WHERE sale_id=s.id),0))::float8 AS balance,a.kind AS "accountKind"
    FROM ops.counter_sales s LEFT JOIN ops.billing_accounts a ON a.id=s.account_id WHERE s.id=j.sale_id
  ) sale ON true`;
const historySize = 25;

export function registerOpticalJobs(app: FastifyInstance, pool: Pool, currentActor: CurrentActor, demo: boolean) {
  app.get<{ Params: Branch }>(base + "/components", { schema: branchParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    await counterAccess(pool, actor, branchId, jobRoles);
    return (await pool.query(`SELECT p.id,p.sku,p.name,p.category,(v.on_hand-v.reserved)::float8 AS available
      FROM ops.position_balances v JOIN ops.products p ON p.id=v.product_id WHERE v.branch_id=$1 AND v.on_hand>v.reserved
      ORDER BY p.name,p.sku`, [branchId])).rows;
  });

  app.get<{ Params: Branch }>(base, { schema: branchParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    await counterAccess(pool, actor, branchId, readRoles, false, true);
    // The board: everything still open, plus what was handed over or cancelled today.
    const { rows } = await pool.query(`SELECT ${cardFields} FROM ops.optical_jobs j ${cardJoins} WHERE j.branch_id=$1
      AND (j.status NOT IN ('collected','cancelled') OR EXISTS (SELECT FROM ops.optical_job_events e WHERE e.job_id=j.id AND e.kind=j.status
        AND e.created_at>=${manilaDay}::timestamp AT TIME ZONE 'Asia/Manila'))
      ORDER BY j.status IN ('collected','cancelled'),j.created_at,j.id`, [branchId]);
    return rows;
  });

  app.get<{ Params: Branch; Querystring: { page?: number } }>(base + "/history", {
    schema: { ...branchParams, querystring: object({ page: { type: "integer", minimum: 1, maximum: 100000 } }, []) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    await counterAccess(pool, actor, branchId, readRoles, false, true);
    const closed = "FROM ops.optical_jobs j WHERE j.branch_id=$1 AND j.status IN ('collected','cancelled')";
    const { rows: [count] } = await pool.query<{ total: number }>(`SELECT count(*)::int AS total ${closed}`, [branchId]);
    const { rows } = await pool.query(`SELECT ${cardFields} FROM (SELECT j.* ${closed}
      ORDER BY j.created_at DESC,j.id LIMIT ${historySize} OFFSET $2) j ${cardJoins} ORDER BY j.created_at DESC,j.id`,
    [branchId, ((request.query.page ?? 1) - 1) * historySize]);
    return { rows, total: count!.total };
  });

  app.post<{ Params: Branch; Body: { search: string } }>(base + "/search", {
    schema: { ...branchParams, ...body({ search: text(120, 1) }) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    await counterAccess(pool, actor, branchId, jobRoles);
    const search = requiredText(request.body.search, "Patient or job reference").toLowerCase();
    return (await pool.query(`SELECT ${cardFields} FROM ops.optical_jobs j ${cardJoins}
      WHERE j.branch_id=$1 AND (lower('J-'||j.job_no)=$2 OR j.job_no::text=$2 OR lower('P-'||patient.no)=$2
        OR strpos(lower(patient.name),$2)>0 OR strpos(lower(j.lab),$2)>0)
      ORDER BY j.status IN ('collected','cancelled'),j.created_at DESC,j.id LIMIT 100`, [branchId, search])).rows;
  });

  app.get<{ Params: ClinicalParams }>(base + "/:id", { schema: clinicalParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    return inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, readRoles, false, true);
      const { rows: [job] } = await db.query(
        `SELECT ${selectJob},j.patient_id AS "patientId",j.instructions,r.version AS "rxVersion",r.snapshot AS rx
         FROM ops.optical_jobs j LEFT JOIN ops.prescriptions r ON r.id=j.prescription_id WHERE j.id=$1 AND j.branch_id=$2`, [id, branchId]);
      if (!job) throw new OperationError(404, "Job not found in this branch.");
      const membership = await db.query<{ role: string }>(
        "SELECT role FROM ops.memberships WHERE branch_id=$1 AND staff_id=$2 AND role=ANY($3::text[])", [branchId, actor.id, readRoles]);
      const { patientId, rx, instructions, rxVersion, ...operations } = job;
      let patientName: string | undefined;
      if (membership.rowCount) {
        try {
          const patient = await patientFor(db, patientId, branchId, true);
          const { rows: [name] } = await db.query<{ name: string }>("SELECT first_name||' '||last_name AS name FROM ops.patients WHERE id=$1", [patient.id]);
          patientName = name!.name;
          await auditPatient(db, patient.id, branchId, actor, "job_view", { jobId: id });
        } catch (error) {
          if (!(error instanceof OperationError && error.statusCode === 404)) throw error;
        }
      }
      const { rows: components } = await db.query(
        `SELECT p.sku,p.name,r.quantity,r.released_at AS "releasedAt",c.issue_id AS "issueId"
         FROM ops.optical_job_components c JOIN ops.reservations r ON r.id=c.reservation_id
         JOIN ops.products p ON p.id=c.product_id WHERE c.job_id=$1 ORDER BY p.sku`, [id]);
      const { rows: events } = await db.query(
        `SELECT e.id,e.kind,e.created_at AS "createdAt",a.name AS actor,
          CASE WHEN $2 THEN e.reason END AS reason
         FROM ops.optical_job_events e JOIN ops.staff a ON a.id=e.actor_id WHERE e.job_id=$1
         ORDER BY e.created_at,e.id`, [id, Boolean(patientName)]);
      const amounts = job.saleId ? await saleBalance(db, job.saleId) : null;
      return { ...operations, patientName, rxVersion: patientName ? rxVersion : undefined,
        rx: patientName ? rx : undefined, instructions: patientName ? instructions : undefined,
        components, events, amounts };
    });
  });

  app.post<{ Params: Branch; Body: NewJob }>(base, {
    schema: { ...branchParams, ...body({ requestKey: uuid, patientId: nullableId, handoffId: nullableId, ...jobFields,
      components: linesOf({ quantity: positiveUnits }) }) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    const command = request.body;
    return inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, jobRoles, true);
      return counterCommand(db, request, actor, branchId, "job_create", command, async () => {
        requireActivation(demo);
        const subject = await resolveSubject(db, actor, branchId, command);
        const components = sortedLines(command.components);
        await checkProducts(db, components);
        const lenses = await db.query("SELECT 1 FROM ops.products WHERE id=ANY($1::uuid[]) AND category='Lenses'", [components.map((line) => line.productId)]);
        if (lenses.rowCount && !subject.prescriptionId) throw new OperationError(400, "Use the exact prescription handoff for made-to-order lenses.");
        await checkAvailability(db, branchId, components);
        return reserveJob(db, actor, branchId, subject, command, components, null);
      });
    });
  });

  app.post<{ Params: ClinicalParams; Body: Transition }>(base + "/:id/actions", {
    schema: { ...clinicalParams, ...body({ ...transitionFields, reason: text(240), shiftId: nullableId,
      payment: { anyOf: [paymentFields, { type: "null" }] },
      action: { type: "string", enum: ["at_lab", "ready", "collected", "cancelled", "move_back", "remake", "warranty"] } }) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    const command = request.body;
    return inTransaction(pool, async (db) => {
      const reviewAction = command.action === "cancelled" || command.action === "move_back";
      await counterAccess(db, actor, branchId, jobRoles, true, reviewAction);
      if (command.payment) await counterAccess(db, actor, branchId, ["counter"], true);
      return counterCommand(db, request, actor, branchId, "job_transition", { ...command, id }, async () => {
        requireActivation(demo);
        if (command.payment) {
          if (command.action !== "collected" || !command.shiftId) throw new OperationError(400, "Pickup payments require an open counter shift.");
          await lockShift(db, actor, branchId, command.shiftId);
        }
        const { rows: [link] } = await db.query<{ saleId: string | null }>(
          'SELECT sale_id AS "saleId" FROM ops.optical_jobs WHERE id=$1 AND branch_id=$2', [id, branchId]);
        if (!link) throw new OperationError(404, "Job not found in this branch.");
        if (link.saleId) await lockSale(db, link.saleId);
        const { rows: [job] } = await db.query<{ status: string; version: number; patientId: string }>(
          'SELECT status,version,patient_id AS "patientId" FROM ops.optical_jobs WHERE id=$1 AND branch_id=$2 FOR UPDATE', [id, branchId]);
        checkVersion(job!.version, command.version);
        const action = command.action;
        if (!reviewAction) await patientFor(db, job!.patientId, branchId, true);
        const allowedFrom: Record<Action, string[]> = {
          at_lab: ["reserved"], ready: ["at_lab"], collected: ["ready"],
          cancelled: ["reserved", "at_lab", "ready"], move_back: ["ready", "at_lab"],
          remake: ["at_lab", "ready", "collected"], warranty: ["ready", "collected"],
        };
        if (!allowedFrom[action].includes(job!.status)) throw new OperationError(409, "This action is unavailable for the current job status.");
        const reason = ["cancelled", "move_back", "remake", "warranty"].includes(action) ? requiredText(command.reason, "Reason") : "";
        if (action === "collected") {
          if (!link.saleId && command.payment) throw new OperationError(400, "A standalone job has no sale to receive payment against.");
          if (link.saleId) {
            const sale = await saleBalance(db, link.saleId);
            if (sale.corrected) throw new OperationError(409, "A corrected order cannot be collected.");
            if (command.payment) await postPayment(db, actor, link.saleId, command.shiftId!, command.payment, sale.balance, sale.accountKind ?? undefined);
            if (!sale.accountKind && sale.balance > (command.payment?.amount ?? 0)) {
              throw new OperationError(409, "Settle the remaining balance before pickup.");
            }
          }
        }
        if (action === "collected" || action === "cancelled") {
          const { rows: components } = await db.query<Units & { reservationId: string; releasedAt: string | null }>(
            `SELECT c.product_id AS "productId",r.quantity,c.reservation_id AS "reservationId",r.released_at AS "releasedAt"
             FROM ops.optical_job_components c JOIN ops.reservations r ON r.id=c.reservation_id
             WHERE c.job_id=$1 ORDER BY c.product_id`, [id]);
          for (const line of components) {
            await lockPosition(db, branchId, line.productId);
            if (line.releasedAt) throw new OperationError(409, "An active reservation is missing.");
            if (action === "collected") {
              const issue = await issueStock(db, actor, branchId, line, id, "Optical job pickup");
              await db.query("UPDATE ops.optical_job_components SET issue_id=$3 WHERE job_id=$1 AND product_id=$2", [id, line.productId, issue]);
            }
            await db.query("UPDATE ops.reservations SET released_at=clock_timestamp() WHERE id=$1", [line.reservationId]);
          }
        }
        let status: string = action;
        if (action === "move_back") status = job!.status === "ready" ? "at_lab" : "reserved";
        if (action === "remake") status = job!.status === "collected" ? "collected" : "at_lab";
        if (action === "warranty") status = job!.status;
        await db.query(`UPDATE ops.optical_jobs SET status=$2,version=version+1,
          at_lab_at=CASE WHEN $2='at_lab' THEN CASE WHEN $3='warranty' THEN at_lab_at ELSE clock_timestamp() END ELSE at_lab_at END,
          ready_at=CASE WHEN $3='ready' THEN clock_timestamp() WHEN $2 IN ('at_lab','reserved','cancelled') THEN NULL ELSE ready_at END WHERE id=$1`,
        [id, status, action]);
        await appendJobEvent(db, id, actor, action, reason);
        if (action === "cancelled" && link.saleId) {
          await db.query(`INSERT INTO ops.counter_sale_corrections (sale_id,kind,actor_id,amount,reason)
            SELECT $1,'job',$2,-sum(l.quantity*l.unit_price-l.discount+CASE WHEN s.tax_included THEN 0 ELSE l.tax END),$3
            FROM ops.counter_sale_lines l JOIN ops.counter_sales s ON s.id=l.sale_id WHERE l.sale_id=$1 AND l.job_id=$4`,
          [link.saleId, actor.id, reason, id]);
        }
        return { id, status, version: job!.version + 1 };
      });
    });
  });
}
