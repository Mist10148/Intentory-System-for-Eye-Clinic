import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { inTransaction } from "./access.ts";
import { branchParams, clinicalParams, dateField, patientFor, validDate, type ClinicalParams } from "./clinical-access.ts";
import { checkAvailability, counterAccess, counterCommand, issueStock, jobFields, lockSale, lockShift, ownerApproval, manilaDay,
  nullableId, paymentFields, postPayment, requireActivation, reserveJob, resolveSubject, saleBalance,
  type JobInput, type Payment, type Subject } from "./counter.ts";
import { OperationError, type Actor, type CurrentActor } from "./identity.ts";
import { money } from "./offline.ts";
import { addedTax, currentTax, lineTax, type TaxRate } from "./tax.ts";
import { linesOf, positiveUnits, requiredText, sortedLines, unitCost } from "./procurement.ts";
import { body, categories, object, text, uuid } from "./validation.ts";

type Branch = { branchId: string };
type Line = { productId: string; quantity: number; unitPrice: number; reserved: boolean };
type Basket = Subject & { lines: Line[]; discount: "none" | "senior" | "pwd" | "referral"; referralPatientId: string | null };
type Checkout = Basket & { requestKey: string; shiftId: string; job: JobInput | null; payment: Payment;
  accountId: string | null; guaranteeReference: string; externalReference: string; expectedTotal: number };
type Price = { productId: string; unitPrice: number; sku: string; name: string; category: string };
type Policy = { statutoryBasisPoints: number; eligibleCategories: string[]; referralCentavos: number };
const basketFields = {
  patientId: nullableId, handoffId: nullableId, referralPatientId: nullableId,
  discount: { type: "string", enum: ["none", "senior", "pwd", "referral"] },
  lines: linesOf({ quantity: positiveUnits, unitPrice: { ...unitCost, minimum: 1 }, reserved: { type: "boolean" } }),
};
const base = "/api/counter/:branchId";
const readRoles = ["counter"];
const policyDefaults = { statutoryBasisPoints: 0, eligibleCategories: [], referralCentavos: 0 };

async function counterSettings(db: Pool | PoolClient, branchId: string) {
  const { rows: [policy] } = await db.query<Policy>(
    `SELECT statutory_basis_points AS "statutoryBasisPoints",eligible_categories AS "eligibleCategories",
      referral_centavos::float8 AS "referralCentavos" FROM ops.counter_policies WHERE branch_id=$1`, [branchId]);
  const { rows: accounts } = await db.query<{ id: string; name: string; kind: string }>(
    "SELECT id,name,kind FROM ops.billing_accounts WHERE branch_id=$1 ORDER BY name,id", [branchId]);
  const { rows: [nextTax] } = await db.query<TaxRate & { from: string }>(
    `SELECT basis_points AS "basisPoints",included,effective_from::text AS "from" FROM ops.tax_rates
      WHERE branch_id=$1 AND effective_from>${manilaDay} ORDER BY effective_from,created_at DESC LIMIT 1`, [branchId]);
  const { rows: [lastJob] } = await db.query<{ lab: string; supplier: string }>(
    "SELECT lab,supplier FROM ops.optical_jobs WHERE branch_id=$1 ORDER BY created_at DESC,id LIMIT 1", [branchId]);
  return { policy: policy ?? policyDefaults, accounts, tax: await currentTax(db, branchId), nextTax: nextTax ?? null, lastJob: lastJob ?? null };
}

async function quote(db: PoolClient, branchId: string, basket: Basket, subject: Awaited<ReturnType<typeof resolveSubject>>) {
  const requested = sortedLines(basket.lines);
  const { rows: products } = await db.query<Price>(
    `SELECT p.id AS "productId",p.sku,p.name,p.category,c.unit_price::float8 AS "unitPrice" FROM ops.products p
      JOIN ops.checkout_prices c ON c.product_id=p.id AND c.branch_id=$1 WHERE p.id=ANY($2::uuid[])`,
    [branchId, requested.map(({ productId }) => productId)]);
  const prices = new Map(products.map((item) => [item.productId, item]));
  const lines = requested.map((asked) => {
    const price = prices.get(asked.productId);
    if (!price || price.unitPrice !== asked.unitPrice) throw new OperationError(409, "A price changed. Reload branch prices and review the cart.");
    return { ...asked, ...price, lineTotal: asked.quantity * price.unitPrice, lineDiscount: 0, lineTax: 0 };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  if (subtotal > money.maximum) throw new OperationError(400, "Split this order into smaller sales.");
  let referralPatientId: string | null = null;
  const { policy, tax: rate } = await counterSettings(db, branchId);
  if (basket.discount !== "none" && !subject.patientId) throw new OperationError(400, "Select an eligible patient for the discount.");
  if (basket.discount === "senior" || basket.discount === "pwd") {
    const eligibility = await db.query(`SELECT 1 FROM ops.patients p WHERE p.id=$1 AND p.profile->>'discountType'=$2
      AND nullif(btrim(p.profile->>'discountId'),'') IS NOT NULL AND (
        nullif(p.profile->>'discountExpiry','') IS NULL OR (p.profile->>'discountExpiry')::date >= ${manilaDay})`,
    [subject.patientId, basket.discount]);
    if (!eligibility.rowCount || !policy.statutoryBasisPoints) throw new OperationError(409, "This discount is unavailable or the patient is ineligible.");
    for (const line of lines) {
      if (policy.eligibleCategories.includes(line.category)) {
        line.lineDiscount = Number((BigInt(line.lineTotal) * BigInt(policy.statutoryBasisPoints) + 5000n) / 10000n);
      }
    }
  }
  if (basket.discount === "referral") {
    if (!basket.referralPatientId || !policy.referralCentavos) throw new OperationError(400, "Select a referrer under the configured program.");
    const referrer = await patientFor(db, basket.referralPatientId, branchId);
    const eligible = await db.query(`SELECT 1 FROM ops.patients p WHERE p.id=$1 AND p.id<>$2
      AND (${manilaDay} >= p.birth_date+interval '18 years' OR EXISTS (
        SELECT FROM ops.patient_relationships r WHERE r.active AND r.guardian_authorized AND r.branch_id=$3
        AND r.patient_id IN (SELECT ops.patient_identity_ids(p.id))
        AND r.related_id IN (SELECT ops.patient_identity_ids($2))
      )) AND NOT EXISTS (
        SELECT FROM ops.counter_sales s WHERE s.branch_id=$3 AND s.patient_id IN (SELECT ops.patient_identity_ids(p.id))
        AND s.discount_kind='referral'
        AND NOT EXISTS (SELECT FROM ops.counter_sale_corrections c WHERE c.sale_id=s.id AND c.kind='sale')
      )`, [subject.patientId, referrer.id, branchId]);
    if (!eligible.rowCount) throw new OperationError(409, "This referral cannot be applied to the selected patient.");
    referralPatientId = referrer.id;
    let remaining = policy.referralCentavos;
    for (const line of lines) {
      line.lineDiscount = Math.min(line.lineTotal, remaining);
      remaining -= line.lineDiscount;
    }
  }
  const discount = lines.reduce((sum, line) => sum + line.lineDiscount, 0);
  if (basket.discount !== "none" && !discount) throw new OperationError(409, "No items in this cart qualify for this discount.");
  for (const line of lines) line.lineTax = lineTax(line.lineTotal - line.lineDiscount, rate);
  const tax = lines.reduce((sum, line) => sum + line.lineTax, 0);
  const readyTotal = lines.filter((line) => !line.reserved)
    .reduce((sum, line) => sum + line.lineTotal - line.lineDiscount + addedTax(line.lineTax, rate), 0);
  const discountBasis = basket.discount === "referral" ? { referralCentavos: policy.referralCentavos }
    : basket.discount !== "none" ? { basisPoints: policy.statutoryBasisPoints, categories: policy.eligibleCategories } : {};
  return { ...subject, lines, subtotal, discount, tax, rate, total: subtotal - discount + addedTax(tax, rate), readyTotal, referralPatientId, discountBasis };
}

const listSize = 50;

export function registerCounterSales(app: FastifyInstance, pool: Pool, currentActor: CurrentActor, demo: boolean) {
  app.get<{ Params: Branch }>(base + "/settings", { schema: branchParams }, async (request) => {
    const actor = await currentActor(request);
    await counterAccess(pool, actor, request.params.branchId, readRoles, false, true);
    return { ...await counterSettings(pool, request.params.branchId), enabled: demo || process.env.PHASE4_COUNTER_ENABLED === "true" };
  });

  app.put<{ Params: Branch; Body: Policy }>(base + "/policy", {
    schema: { ...branchParams, ...body({ statutoryBasisPoints: { type: "integer", minimum: 0, maximum: 10000 },
      eligibleCategories: { type: "array", uniqueItems: true, maxItems: categories.length, items: { type: "string", enum: categories } },
      referralCentavos: money }) },
  }, async (request) => {
    const actor = await currentActor(request);
    if (!actor.owner) throw new OperationError(403, "Only the owner can configure a checkout policy.");
    const { branchId } = request.params;
    const policy = request.body;
    await inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, [], true, true);
      await db.query(`INSERT INTO ops.counter_policies (branch_id,statutory_basis_points,eligible_categories,referral_centavos)
        VALUES ($1,$2,$3,$4) ON CONFLICT (branch_id) DO UPDATE SET statutory_basis_points=excluded.statutory_basis_points,
        eligible_categories=excluded.eligible_categories,referral_centavos=excluded.referral_centavos`,
      [branchId, policy.statutoryBasisPoints, policy.eligibleCategories, policy.referralCentavos]);
    });
    return { saved: true };
  });

  app.post<{ Params: Branch; Body: TaxRate & { requestKey: string; from: string } }>(base + "/tax", {
    schema: { ...branchParams, ...body({ requestKey: uuid, basisPoints: { type: "integer", minimum: 0, maximum: 5000 },
      included: { type: "boolean" }, from: dateField }) },
  }, async (request) => {
    const actor = await currentActor(request);
    if (!actor.owner) throw new OperationError(403, "Only the owner can change the sales tax.");
    const { branchId } = request.params;
    const { basisPoints, included, from } = request.body;
    return inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, ownerApproval, true, true);
      return counterCommand(db, request, actor, branchId, "tax_rate", request.body, async () => {
        const { rows } = await db.query(`INSERT INTO ops.tax_rates (branch_id,effective_from,basis_points,included,actor_id)
          SELECT $1,$2,$3,$4,$5 WHERE $2::date>=${manilaDay} RETURNING id`, [branchId, validDate(from), basisPoints, included, actor.id]);
        if (!rows[0]) throw new OperationError(400, "Start the tax rate today or later. Past sales keep the rate they were made with.");
        return rows[0];
      });
    });
  });

  app.post<{ Params: Branch; Body: { requestKey: string; name: string; kind: "company" | "hmo" } }>(base + "/accounts", {
    schema: { ...branchParams, ...body({ requestKey: uuid, name: text(120, 1), kind: { type: "string", enum: ["company", "hmo"] } }) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    return inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, ownerApproval, true, true);
      return counterCommand(db, request, actor, branchId, "billing_account", request.body, async () => {
        const name = requiredText(request.body.name, "Account name");
        const { rows } = await db.query(`INSERT INTO ops.billing_accounts (branch_id,name,kind) VALUES ($1,$2,$3)
          ON CONFLICT DO NOTHING RETURNING id`, [branchId, name, request.body.kind]);
        if (!rows[0]) throw new OperationError(409, "This billing account already exists.");
        return rows[0];
      });
    });
  });

  app.post<{ Params: Branch; Body: Basket }>(base + "/quote", { schema: { ...branchParams, ...body(basketFields) } }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    return inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, ["counter"]);
      const subject = await resolveSubject(db, actor, branchId, request.body);
      const { subtotal, discount, tax, rate, total, readyTotal, lines } = await quote(db, branchId, request.body, subject);
      return { subtotal, discount, tax, rate, total, readyTotal, lines };
    });
  });

  app.post<{ Params: Branch; Body: Checkout }>(base + "/sales", {
    schema: { ...branchParams, ...body({ ...basketFields, requestKey: uuid, shiftId: uuid, expectedTotal: money,
      job: { anyOf: [object(jobFields), { type: "null" }] }, payment: paymentFields, accountId: nullableId,
      guaranteeReference: text(80), externalReference: text(80) }) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    const command = request.body;
    return inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, ["counter"], true);
      return counterCommand(db, request, actor, branchId, "checkout", command, async () => {
        requireActivation(demo);
        await lockShift(db, actor, branchId, command.shiftId);
        const subject = await resolveSubject(db, actor, branchId, command);
        const requested = sortedLines(command.lines);
        const products = await db.query("SELECT id FROM ops.products WHERE id=ANY($1::uuid[])", [requested.map((line) => line.productId)]);
        if (products.rowCount !== requested.length) throw new OperationError(400, "A selected product no longer exists.");
        await checkAvailability(db, branchId, requested);
        const priced = await quote(db, branchId, command, subject);
        if (priced.total !== command.expectedTotal) throw new OperationError(409, "The order total changed. Review payment again.");
        const components = priced.lines.filter((line) => line.reserved);
        if (Boolean(components.length) !== Boolean(command.job)) throw new OperationError(400, "Add job details for reserved items.");
        if (components.some((line) => line.category === "Lenses") && !priced.prescriptionId) {
          throw new OperationError(400, "Use the exact prescription handoff for made-to-order lenses.");
        }
        let guarantee: string | null = null;
        if (command.accountId) {
          const account = await db.query("SELECT 1 FROM ops.billing_accounts WHERE id=$1 AND branch_id=$2", [command.accountId, branchId]);
          if (!account.rowCount) throw new OperationError(404, "Billing account not found in this branch.");
          if (!priced.patientId) throw new OperationError(400, "Select a patient before billing a company or HMO.");
          guarantee = requiredText(command.guaranteeReference, "Guarantee letter number");
        }
        if (!command.job && !guarantee && command.payment.amount !== priced.total) {
          throw new OperationError(400, "Ready-stock checkout requires full payment or an approved billing account.");
        }
        const minimum = priced.readyTotal + Number(priced.total > priced.readyTotal);
        if (command.job && !guarantee && command.payment.amount < minimum) {
          throw new OperationError(400, "Cover all ready-stock items and record a deposit on the job.");
        }
        const { rows: [sale] } = await db.query<{ id: string }>(
          `INSERT INTO ops.counter_sales (branch_id,cashier_id,shift_id,patient_id,prescription_id,account_id,guarantee_reference,
            external_reference,subtotal,discount,discount_kind,referral_patient_id,discount_basis,tax,tax_basis_points,tax_included)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
          [branchId, actor.id, command.shiftId, priced.patientId, priced.prescriptionId, command.accountId, guarantee,
            command.externalReference.trim() || null, priced.subtotal, priced.discount,
            command.discount === "none" ? null : command.discount, priced.referralPatientId, JSON.stringify(priced.discountBasis),
            priced.tax, priced.rate.basisPoints, priced.rate.included]);
        const id = sale!.id;
        const job = command.job ? await reserveJob(db, actor, branchId, priced, command.job, components, id) : null;
        for (const line of priced.lines) {
          const movement = line.reserved ? null : await issueStock(db, actor, branchId, line, id, "Ready-stock sale");
          await db.query(`INSERT INTO ops.counter_sale_lines (sale_id,product_id,sku,name,quantity,unit_price,discount,job_id,issue_id,tax)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [id, line.productId, line.sku, line.name,
            line.quantity, line.unitPrice, line.lineDiscount, line.reserved ? job!.id : null, movement, line.lineTax]);
        }
        if (command.payment.amount > 0) await postPayment(db, actor, id, command.shiftId, command.payment, priced.total);
        return { id, job, total: priced.total, paid: command.payment.amount, balance: priced.total - command.payment.amount };
      });
    });
  });

  app.post<{ Params: ClinicalParams; Body: { requestKey: string; shiftId: string; payment: Payment } }>(base + "/sales/:id/payments", {
    schema: { ...clinicalParams, ...body({ requestKey: uuid, shiftId: uuid, payment: paymentFields }) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    return inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, ["counter"], true);
      return counterCommand(db, request, actor, branchId, "payment", { ...request.body, id }, async () => {
        requireActivation(demo);
        await lockShift(db, actor, branchId, request.body.shiftId);
        await lockSale(db, id);
        const sale = await db.query("SELECT 1 FROM ops.counter_sales WHERE branch_id=$1 AND id=$2", [branchId, id]);
        if (!sale.rowCount) throw new OperationError(404, "Sale not found in this branch.");
        const before = await saleBalance(db, id);
        if (before.corrected) throw new OperationError(409, "This sale was corrected. Review its payment history.");
        const paymentId = await postPayment(db, actor, id, request.body.shiftId, request.body.payment, before.balance, before.accountKind ?? undefined);
        return { id: paymentId, balance: before.balance - request.body.payment.amount };
      });
    });
  });

  app.get<{ Params: Branch; Querystring: { from?: string; to?: string; page?: number } }>(base + "/sales", {
    schema: { ...branchParams, querystring: object({ from: dateField, to: dateField, page: { type: "integer", minimum: 1, maximum: 100000 } }, []) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    return inTransaction(pool, async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      await counterAccess(db, actor, branchId, readRoles, false, true);
      const manager = actor.owner;
      const { from, to } = request.query;
      const slice = `LIMIT ${listSize} OFFSET ${((request.query.page ?? 1) - 1) * listSize}`;
      const args = [branchId, manager ? null : actor.id, from ? validDate(from) : null, to ? validDate(to) : null];
      if (from && to && from > to) throw new OperationError(400, "The start date must be before or equal to the end date.");
      const { rows } = await db.query(
        `WITH sales AS (
           SELECT s.id,s.cashier_id,s.created_at,s.total,a.name AS payer,false AS legacy,
             (s.total+coalesce(c.amount,0)-coalesce(p.paid,0))::float8 AS balance,
             c.corrected
           FROM ops.counter_sales s LEFT JOIN ops.billing_accounts a ON a.id=s.account_id
           LEFT JOIN LATERAL (SELECT sum(amount) AS amount,count(*)>0 AS corrected FROM ops.counter_sale_corrections WHERE sale_id=s.id) c ON true
           LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM ops.counter_payment_events WHERE sale_id=s.id) p ON true
           WHERE s.branch_id=$1
           UNION ALL SELECT s.id,s.cashier_id,s.created_at,s.total,NULL,true,
             CASE WHEN c.id IS NOT NULL AND r.id IS NULL THEN -s.total ELSE 0 END::float8,c.id IS NOT NULL
             FROM ops.retail_sales s LEFT JOIN ops.counter_sale_corrections c ON c.legacy_sale_id=s.id
             LEFT JOIN ops.legacy_cash_refunds r ON r.sale_id=s.id WHERE s.branch_id=$1
         ) SELECT id,created_at AS "createdAt",total::float8 AS total,payer,balance,legacy,corrected
         FROM sales WHERE ($2::uuid IS NULL OR cashier_id=$2)
           AND ($3::date IS NULL OR (created_at AT TIME ZONE 'Asia/Manila')::date >= $3)
           AND ($4::date IS NULL OR (created_at AT TIME ZONE 'Asia/Manila')::date <= $4)
         ORDER BY created_at DESC,id ${slice}`, args);
      const { rows: [totals] } = await db.query(
        `SELECT coalesce(sum(amount),0)::float8 AS net,count(*) FILTER (WHERE kind='original')::int AS count
         FROM ops.report_sale_events WHERE branch_id=$1 AND ($2::uuid IS NULL OR cashier_id=$2)
           AND (posted_at AT TIME ZONE 'Asia/Manila')::date
           BETWEEN coalesce($3::date,'-infinity') AND coalesce($4::date,'infinity')`, args);
      const { rows: adjustments } = await db.query(
        `SELECT c.id,coalesce(s.id,legacy.id) AS "saleId",c.kind,c.amount::float8 AS amount,c.created_at AS "postedAt"
         FROM ops.counter_sale_corrections c LEFT JOIN ops.counter_sales s ON s.id=c.sale_id
         LEFT JOIN ops.retail_sales legacy ON legacy.id=c.legacy_sale_id WHERE coalesce(s.branch_id,legacy.branch_id)=$1
         AND ($2::uuid IS NULL OR coalesce(s.cashier_id,legacy.cashier_id)=$2)
         AND (c.created_at AT TIME ZONE 'Asia/Manila')::date BETWEEN coalesce($3::date,'-infinity') AND coalesce($4::date,'infinity')
         ORDER BY c.created_at DESC,c.id ${slice}`, args);
      const { rows: collections } = await db.query(
        `SELECT p.tender,sum(p.amount)::float8 AS net FROM ops.counter_posted_payments p
         JOIN ops.counter_shifts sh ON sh.id=p.shift_id WHERE p.branch_id=$1 AND ($2::uuid IS NULL OR sh.cashier_id=$2)
         AND (p.posted_at AT TIME ZONE 'Asia/Manila')::date BETWEEN coalesce($3::date,'-infinity') AND coalesce($4::date,'infinity')
         GROUP BY p.tender ORDER BY p.tender`, args);
      const { rows: paymentRows } = await db.query(
        `SELECT p.id,p.sale_id AS "saleId",p.tender,p.amount::float8 AS amount,p.posted_at AS "postedAt"
         FROM ops.counter_posted_payments p JOIN ops.counter_shifts sh ON sh.id=p.shift_id
         WHERE p.branch_id=$1 AND ($2::uuid IS NULL OR sh.cashier_id=$2)
         AND (p.posted_at AT TIME ZONE 'Asia/Manila')::date BETWEEN coalesce($3::date,'-infinity') AND coalesce($4::date,'infinity')
         ORDER BY p.posted_at DESC,p.id ${slice}`, args);
      const { rows: [counts] } = await db.query(
        `SELECT (SELECT count(*)::int FROM ops.counter_posted_payments p JOIN ops.counter_shifts sh ON sh.id=p.shift_id
           WHERE p.branch_id=$1 AND ($2::uuid IS NULL OR sh.cashier_id=$2)
           AND (p.posted_at AT TIME ZONE 'Asia/Manila')::date BETWEEN coalesce($3::date,'-infinity') AND coalesce($4::date,'infinity')) AS payments,
         (SELECT count(*)::int FROM ops.counter_sale_corrections c LEFT JOIN ops.counter_sales s ON s.id=c.sale_id
           LEFT JOIN ops.retail_sales legacy ON legacy.id=c.legacy_sale_id WHERE coalesce(s.branch_id,legacy.branch_id)=$1
           AND ($2::uuid IS NULL OR coalesce(s.cashier_id,legacy.cashier_id)=$2)
           AND (c.created_at AT TIME ZONE 'Asia/Manila')::date BETWEEN coalesce($3::date,'-infinity') AND coalesce($4::date,'infinity')) AS adjustments`, args);
      return { rows, totals, adjustments, collections, paymentRows, counts: { sales: totals.count, ...counts } };
    });
  });

  app.get<{ Params: ClinicalParams }>(base + "/sales/:id", { schema: clinicalParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    await counterAccess(pool, actor, branchId, readRoles, false, true);
    const allowed = actor.owner;
    const { rows: [sale] } = await pool.query(
      `SELECT s.id,s.created_at AS "createdAt",s.subtotal::float8 AS subtotal,s.discount::float8 AS discount,
        s.discount_kind AS "discountKind",s.tax::float8 AS tax,s.tax_basis_points AS "taxBasisPoints",s.tax_included AS "taxIncluded",
        s.total::float8 AS total,b.name AS branch,a.name AS cashier,
        account.name AS payer,s.guarantee_reference AS "guaranteeReference",s.external_reference AS "externalReference",
        j.id AS "jobId",j.status AS "jobStatus",c.id AS "correctionId",c.reason AS "correctionReason"
       FROM ops.counter_sales s JOIN ops.branches b ON b.id=s.branch_id JOIN ops.staff a ON a.id=s.cashier_id
       LEFT JOIN ops.billing_accounts account ON account.id=s.account_id LEFT JOIN ops.optical_jobs j ON j.sale_id=s.id
       LEFT JOIN LATERAL (SELECT id,reason FROM ops.counter_sale_corrections WHERE sale_id=s.id
         ORDER BY created_at DESC LIMIT 1) c ON true
       WHERE s.id=$1 AND s.branch_id=$2 AND ($3 OR s.cashier_id=$4 OR EXISTS (
         SELECT FROM ops.memberships WHERE branch_id=$2 AND staff_id=$4 AND role='counter'
       ))`, [id, branchId, allowed, actor.id]);
    if (!sale) {
      const { rows: [legacy] } = await pool.query(
        `SELECT s.id,s.created_at AS "createdAt",(s.total-CASE WHEN s.tax_included THEN 0 ELSE s.tax END)::float8 AS subtotal,s.total::float8 AS total,
          s.tax::float8 AS tax,s.tax_basis_points AS "taxBasisPoints",s.tax_included AS "taxIncluded",
          0 AS discount,b.name AS branch,a.name AS cashier,c.id AS "correctionId",c.reason AS "correctionReason",
          (CASE WHEN r.id IS NULL THEN s.total ELSE 0 END)::float8 AS paid,
          (CASE WHEN c.id IS NOT NULL AND r.id IS NULL THEN -s.total ELSE 0 END)::float8 AS balance,
          c.id IS NOT NULL AS corrected,true AS legacy
         FROM ops.retail_sales s JOIN ops.branches b ON b.id=s.branch_id JOIN ops.staff a ON a.id=s.cashier_id
         LEFT JOIN ops.counter_sale_corrections c ON c.legacy_sale_id=s.id LEFT JOIN ops.legacy_cash_refunds r ON r.sale_id=s.id
         WHERE s.branch_id=$1 AND s.id=$2`, [branchId, id]);
      if (!legacy) throw new OperationError(404, "Sale not found in this branch.");
      const { rows: lines } = await pool.query(`SELECT l.movement_id AS id,l.movement_id AS "issueId",p.sku,p.name,
        l.quantity,l.unit_price::float8 AS "unitPrice",0 AS discount,false AS reserved
        FROM ops.retail_sale_lines l JOIN ops.products p ON p.id=l.product_id WHERE l.sale_id=$1 ORDER BY p.sku`, [id]);
      const { rows: payments } = await pool.query(`SELECT p.id,p.tender,p.amount::float8 AS amount,p.posted_at AS "postedAt",
        CASE WHEN p.amount>0 AND r.id IS NULL THEN p.amount ELSE 0 END::float8 AS refundable,
        CASE WHEN p.amount>0 THEN s.received::float8 END AS "cashReceived"
        FROM ops.counter_posted_payments p JOIN ops.retail_sales s ON s.id=p.sale_id
        LEFT JOIN ops.legacy_cash_refunds r ON r.sale_id=s.id WHERE s.id=$1 ORDER BY p.posted_at,p.id`, [id]);
      return { ...legacy, lines, payments };
    }
    const { rows: lines } = await pool.query(
      `SELECT l.id,l.sku,l.name,l.quantity,l.unit_price::float8 AS "unitPrice",l.discount::float8 AS discount,
        l.job_id IS NOT NULL AS reserved,coalesce(l.issue_id,comp.issue_id) AS "issueId"
       FROM ops.counter_sale_lines l LEFT JOIN ops.optical_job_components comp
         ON comp.job_id=l.job_id AND comp.product_id=l.product_id WHERE l.sale_id=$1 ORDER BY l.sku`, [id]);
    const { rows: payments } = await pool.query(
      `SELECT p.id,p.tender,p.amount::float8 AS amount,p.cash_received::float8 AS "cashReceived",
        p.posted_at AS "postedAt",greatest(0,p.amount+coalesce(r.refunds,0))::float8 AS refundable
       FROM ops.counter_payment_events p LEFT JOIN LATERAL (SELECT sum(amount) AS refunds FROM ops.counter_payment_events
         WHERE reverses_id=p.id) r ON true WHERE p.sale_id=$1 ORDER BY p.posted_at,p.id`, [id]);
    return { ...sale, ...await saleBalance(pool, id), lines, payments };
  });

  app.get<{ Params: Branch; Querystring: { page?: number; overdue?: boolean } }>(base + "/balances", {
    schema: { ...branchParams, querystring: object({ page: { type: "integer", minimum: 1, maximum: 100000 }, overdue: { type: "boolean" } }, []) },
  }, async (request) => {
    const actor = await currentActor(request);
    const { branchId } = request.params;
    await counterAccess(pool, actor, branchId, readRoles, false, true);
    const { rows: [summary] } = await pool.query(
      `WITH balances AS (
         SELECT s.id,a.name AS payer,s.created_at AS "createdAt",${manilaDay}-(s.created_at AT TIME ZONE 'Asia/Manila')::date AS age,
           (s.total+coalesce(c.amount,0)-coalesce(p.paid,0))::float8 AS balance
         FROM ops.counter_sales s LEFT JOIN ops.billing_accounts a ON a.id=s.account_id
         LEFT JOIN LATERAL (SELECT sum(amount) AS amount FROM ops.counter_sale_corrections WHERE sale_id=s.id) c ON true
         LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM ops.counter_payment_events WHERE sale_id=s.id) p ON true
         WHERE s.branch_id=$1
       ), due AS MATERIALIZED (SELECT * FROM balances WHERE balance>0)
       SELECT coalesce(sum(balance),0)::float8 AS outstanding,coalesce(sum(balance) FILTER (WHERE age>30),0)::float8 AS overdue,
         count(*) FILTER (WHERE NOT $2 OR age>30)::int AS total,
         (SELECT coalesce(json_agg(listed),'[]') FROM (SELECT * FROM due WHERE NOT $2 OR age>30
           ORDER BY age DESC,id LIMIT ${listSize} OFFSET $3) listed) AS rows
       FROM due`, [branchId, request.query.overdue ?? false, ((request.query.page ?? 1) - 1) * listSize]);
    return summary;
  });

  app.get<{ Params: ClinicalParams }>(base + "/patients/:id/orders", { schema: clinicalParams }, async (request) => {
    const actor = await currentActor(request);
    const { branchId, id } = request.params;
    return inTransaction(pool, async (db) => {
      await counterAccess(db, actor, branchId, ["counter", "optometrist"], false, true);
      const patient = await patientFor(db, id, branchId, true);
      return (await db.query(
        `SELECT s.id,j.id AS "jobId",j.status,j.promised_on::text AS "promisedOn",s.created_at AS "createdAt",
          s.total::float8 AS total,coalesce(p.paid,0)::float8 AS paid,s.discount_kind AS "discountKind",
          (s.total+coalesce(c.amount,0)-coalesce(p.paid,0))::float8 AS balance,a.name AS payer
         FROM ops.counter_sales s LEFT JOIN ops.optical_jobs j ON j.sale_id=s.id
         LEFT JOIN ops.billing_accounts a ON a.id=s.account_id
         LEFT JOIN LATERAL (SELECT sum(amount) AS amount FROM ops.counter_sale_corrections WHERE sale_id=s.id) c ON true
         LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM ops.counter_payment_events WHERE sale_id=s.id) p ON true
         WHERE s.branch_id=$1 AND s.patient_id IN (SELECT ops.patient_identity_ids($2))
         ORDER BY s.created_at DESC,s.id LIMIT 100`, [branchId, patient.id])).rows;
    });
  });
}
