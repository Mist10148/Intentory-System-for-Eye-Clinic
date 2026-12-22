import assert from "node:assert/strict";
import pg from "pg";

const relations = [
  "branches", "position_balances", "movements", "reservations",
  "purchase_orders", "purchase_lines", "purchase_receipt_lines", "supplier_bills", "supplier_payments",
  "transfers", "transfer_lines", "transfer_events", "transfer_event_lines",
  "counter_sales", "retail_sales", "counter_posted_payments", "counter_sale_corrections", "counter_shifts", "shift_reviews",
  "optical_jobs", "optical_job_components", "optical_job_events", "prescriptions",
  "patient_grants", "patient_audit", "clinical_documents", "staff_identifier_audit", "report_export_events",
  "offline_commands", "offline_counts", "count_reviews",
] as const;

export async function rolloutEvidence(connectionString: string) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const evidence: Record<string, unknown[]> = {};
    for (const relation of relations) {
      const { rows } = await client.query(`SELECT to_jsonb(r) AS row FROM ops.${relation} r ORDER BY to_jsonb(r)::text COLLATE "C"`);
      evidence[relation] = rows.map(({ row }) => row);
    }
    const outstanding = await client.query(`SELECT s.id,s.branch_id,
      (s.total+coalesce(c.amount,0)-coalesce(p.amount,0))::text AS balance FROM ops.report_sales s
      LEFT JOIN LATERAL (SELECT sum(amount) AS amount FROM ops.report_sale_events WHERE sale_id=s.id AND kind<>'original') c ON true
      LEFT JOIN LATERAL (SELECT sum(amount) AS amount FROM ops.counter_posted_payments WHERE sale_id=s.id) p ON true ORDER BY s.id`);
    evidence.outstanding = outstanding.rows;
    await client.query("COMMIT");
    return evidence;
  } finally { await client.end(); }
}

export async function verifyRolloutRestore(source: string, target: string) {
  const prepared = await rolloutEvidence(source);
  for (const [name, rows] of Object.entries(prepared)) {
    if (["position_balances", "transfers", "counter_posted_payments", "optical_jobs", "prescriptions", "staff_identifier_audit"].includes(name)) {
      assert(rows.length > 0, "Expected rollout fixture evidence for " + name);
    }
  }
  const recovered = await rolloutEvidence(target);
  for (const [name, rows] of Object.entries(prepared)) assert.deepEqual(recovered[name], rows, "Restore differs for " + name);
  console.log("Post-workflow restore reconciled stock, purchasing, transfers, balances, jobs, clinical history and audit records.");
}
