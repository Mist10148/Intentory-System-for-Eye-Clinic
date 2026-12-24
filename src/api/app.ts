import Fastify, { LogController } from "fastify";
import type { Pool } from "pg";
import { registerBranches } from "./ops/branches.ts";
import { OperationError, registerIdentity, requestActor, type Identity } from "./ops/identity.ts";
import { registerInventory } from "./ops/inventory.ts";
import { registerPurchasing } from "./ops/purchasing.ts";
import { registerTransfers } from "./ops/transfers.ts";
import { registerPatients } from "./ops/patients.ts";
import { registerPatientMerge } from "./ops/patient-merge.ts";
import { registerPatientExport } from "./ops/patient-export.ts";
import { registerEncounters } from "./ops/encounters.ts";
import { registerClinicalOutput } from "./ops/clinical-output.ts";
import { registerExamDrafts } from "./ops/exam-drafts.ts";
import { registerRecalls } from "./ops/recalls.ts";
import { registerAppointments } from "./ops/appointments.ts";
import { registerOffline } from "./ops/offline.ts";
import { registerCounterSales } from "./ops/counter-sales.ts";
import { registerOpticalJobs } from "./ops/optical-jobs.ts";
import { registerCounterReconciliation } from "./ops/counter-reconciliation.ts";
import { counterTrace } from "./ops/counter.ts";
import { registerReporting } from "./ops/reporting.ts";
import { registerStaffTime } from "./ops/staff-time.ts";
import { registerStaffRegister } from "./ops/staff-register.ts";
import { registerStaffDocuments } from "./ops/staff-documents.ts";
import { registerStaffOperations } from "./ops/staff-operations.ts";
import { registerPerformance } from "./ops/performance.ts";
import type { Mailer } from "./ops/mail.ts";
import { registerImports } from "./ops/imports.ts";
import { registerOwnerAlerts } from "./ops/owner-alerts.ts";
import { registerActivity } from "./ops/activity.ts";
import { registerFileLinks } from "./ops/file-links.ts";
import { registerAnalytics } from "./ops/analytics.ts";

// Names the value a person can change. Constraints that only guard against repeat posting use the fallback.
const duplicateMessages: Record<string, string> = {
  branches_code_key: "That branch code is already in use.",
  products_sku_key: "That SKU is already in use.",
  products_barcode_key: "That barcode is already in use.",
  supplier_bills_reference: "That supplier already has a bill with this reference.",
  supplier_payments_reference: "This bill already has a payment with that reference.",
  reservations_branch_id_product_id_reference_key: "That item is already reserved under this reference.",
  diagnoses_name: "That diagnosis is already in the list.",
  appointment_slots_branch_id_starts_at_key: "This branch already has an appointment slot at that time.",
  active_counter_shift: "You already have an open cash shift at this branch.",
  billing_accounts_branch_id_kind_name_key: "This branch already has an account with that name.",
  counter_payment_external: "That payment reference has already been used.",
  counter_refund_external: "That refund reference has already been used.",
  staff_records_employee_no_key: "That employee number is already in use.",
  staff_records_staff_id_key: "That sign-in account is already linked to a staff record.",
};

export function buildApp(pool: Pool, webOrigin?: string, identity: Identity = { mode: "disabled" }, mailer: Mailer | null = null) {
  // Signed file links are longer than the default limit of 100 characters.
  const app = Fastify({ logger: true, routerOptions: { maxParamLength: 600 }, logController: new LogController({ disableRequestLogging: true }) });
  app.addHook("onResponse", async (request, reply) => {
    const route = request.routeOptions.url;
    if (route?.startsWith("/api/counter/") || route?.startsWith("/api/operations/")) {
      const trace = counterTrace.get(request);
      request.log.info({ route, method: request.method, status: reply.statusCode, durationMs: reply.elapsedTime,
        ...trace, ...(reply.statusCode >= 500 && trace ? { outcome: "unexpected" } : {}) }, "Operations request");
    }
  });
  app.addHook("onRequest", (_request, _reply, done) => requestActor.run({}, done));
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof OperationError) return reply.code(error.statusCode).send({ message: error.message });
    if (typeof error === "object" && error !== null) {
      if ("validation" in error) return reply.code(400).send({ message: "Check the values entered and try again." });
      if ("code" in error && error.code === "23505") {
        const constraint = "constraint" in error ? String(error.constraint) : "";
        return reply.code(409).send({ message: duplicateMessages[constraint] ?? "This was already recorded. Refresh to see the latest version." });
      }
      if ("statusCode" in error && typeof error.statusCode === "number" && error.statusCode >= 400 && error.statusCode < 500) {
        return reply.code(error.statusCode).send({ message: "The request could not be accepted." });
      }
    }
    request.log.error({ code: typeof error === "object" && error !== null && "code" in error ? error.code : undefined }, "Request failed");
    return reply.code(500).send({ message: "The operation could not be completed." });
  });

  // An idle connection can drop when the database restarts. Without a listener that stops the API.
  pool.on("error", (error) => app.log.error({ code: "code" in error ? error.code : undefined }, "Idle database connection lost."));

  if (webOrigin) {
    const parsed = new URL(webOrigin);
    if (parsed.protocol !== "https:" || parsed.origin !== webOrigin) {
      throw new Error("WEB_ORIGIN must be an HTTPS origin without a trailing slash.");
    }
    app.addHook("onRequest", (request, reply, done) => {
      reply.header("Vary", "Origin");
      if (request.headers.origin === webOrigin) {
        reply.header("Access-Control-Allow-Origin", webOrigin);
        if (request.method === "OPTIONS") {
          reply.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
          reply.header("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key");
          reply.code(204).send();
          return;
        }
      }
      done();
    });
    app.options("/api/*", async (_request, reply) => reply.code(403).send());
  }

  app.get("/api/health/live", async (_request, reply) => {
    return reply.header("Cache-Control", "no-store").send({ status: "ok" });
  });
  app.get("/api/health/ready", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    try {
      const { rows } = await pool.query<{ ready: boolean }>(
        `SELECT COALESCE(has_table_privilege(to_regclass('ops.branches'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.purchase_orders'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.transfers'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.patients'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.appointment_slots'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.offline_commands'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.counter_sales'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.report_sale_events'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.staff_records'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.owner_alerts'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.access_requests'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.audit_log'), 'SELECT'), false)
          AND COALESCE(has_table_privilege(to_regclass('ops.report_snapshots'), 'SELECT'), false) AS ready`,
      );
      if (rows[0]?.ready) return { status: "ready" };
      app.log.warn("Database migration or runtime access is missing.");
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      app.log.warn({ code }, "Database readiness check failed.");
    }
    return reply.code(503).send({ status: "unavailable" });
  });
  app.addHook("onClose", async () => pool.end());
  const currentActor = registerIdentity(app, pool, identity);
  registerBranches(app, pool, currentActor, identity.mode === "demo");
  registerInventory(app, pool, currentActor);
  registerPurchasing(app, pool, currentActor);
  registerTransfers(app, pool, currentActor);
  registerPatients(app, pool, currentActor);
  registerPatientMerge(app, pool, currentActor);
  registerPatientExport(app, pool, currentActor);
  registerEncounters(app, pool, currentActor);
  registerClinicalOutput(app, pool, currentActor);
  registerRecalls(app, pool, currentActor, identity);
  registerExamDrafts(app, pool, currentActor);
  registerAppointments(app, pool, currentActor);
  registerOffline(app, pool, currentActor, identity.mode === "demo");
  registerCounterSales(app, pool, currentActor, identity.mode === "demo");
  registerOpticalJobs(app, pool, currentActor, identity.mode === "demo");
  registerCounterReconciliation(app, pool, currentActor, identity.mode === "demo");
  registerReporting(app, pool, currentActor);
  registerStaffRegister(app, pool, currentActor);
  registerStaffDocuments(app, pool, currentActor);
  registerStaffOperations(app, pool, currentActor);
  registerStaffTime(app, pool, currentActor);
  registerPerformance(app, pool, currentActor, identity.mode === "demo");
  registerImports(app, pool, currentActor);
  registerOwnerAlerts(app, pool, currentActor, identity.mode, mailer, webOrigin);
  registerAnalytics(app, pool, currentActor);
  registerActivity(app, pool, currentActor);
  registerFileLinks(app, pool);

  return app;
}
