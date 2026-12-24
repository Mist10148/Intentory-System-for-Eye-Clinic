import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { requireOwner } from "./access.ts";
import { dateField, validDate } from "./clinical-access.ts";
import type { CurrentActor } from "./identity.ts";
import { object, uuid } from "./validation.ts";

type Filter = { branch?: string; area?: string; person?: string; from?: string; to?: string; page?: number };
// Patient values stay out of this list. It shows which fields changed, and the chart keeps the detail.
const areas: Record<string, string[]> = {
  catalog: ["products", "checkout_prices", "stock_positions", "suppliers"],
  branches: ["branches", "counter_policies", "tax_rates", "billing_accounts", "sales_targets", "commission_rules", "clinical_settings", "diagnoses"],
  staff: ["staff", "memberships", "staff_records", "staff_identifiers", "staff_schedules", "staff_attendance",
    "staff_contributions", "staff_leave_balances", "staff_documents", "clinical_issuers", "alert_settings", "offline_leases", "import_batches"],
  patients: ["patients", "patient_grants", "patient_relationships"],
};
const pageSize = 25;

export function registerActivity(app: FastifyInstance, pool: Pool, currentActor: CurrentActor) {
  app.get<{ Querystring: Filter }>("/api/activity", {
    schema: { querystring: object({ branch: uuid, area: { type: "string", enum: Object.keys(areas) }, person: uuid,
      from: dateField, to: dateField, page: { type: "integer", minimum: 1, maximum: 100000 } }, []) },
  }, async (request) => {
    requireOwner(await currentActor(request));
    const { branch, area, person, from, to, page = 1 } = request.query;
    const { rows } = await pool.query(
      `SELECT l.id,l.created_at AS "createdAt",l.entity,l.action,a.name AS actor,b.name AS branch,
        coalesce(product.name,employee.employee_no||' · '||(employee.profile->>'name'),person.name,'P-'||patient.patient_no,
          l.new_values->>'name',l.old_values->>'name') AS subject,
        CASE WHEN l.entity=ANY($7::text[])
          THEN (SELECT coalesce(jsonb_object_agg(key,NULL),'{}') FROM jsonb_object_keys(l.old_values||l.new_values) key)
          ELSE l.old_values END AS "oldValues",
        CASE WHEN l.entity=ANY($7::text[]) THEN '{}'::jsonb ELSE l.new_values END AS "newValues",
        count(*) OVER ()::int AS total
       FROM ops.audit_log l LEFT JOIN ops.staff a ON a.id=l.actor_id LEFT JOIN ops.branches b ON b.id=l.branch_id
       LEFT JOIN ops.products product ON product.id=coalesce(l.record_key->>'product_id',
         CASE WHEN l.entity='products' THEN l.record_key->>'id' END)::uuid
       LEFT JOIN ops.staff person ON person.id=coalesce(l.record_key->>'staff_id',
         CASE WHEN l.entity='staff' THEN l.record_key->>'id' END)::uuid
       LEFT JOIN ops.staff_records employee ON employee.id=coalesce(l.record_key->>'employee_id',
         CASE WHEN l.entity='staff_records' THEN l.record_key->>'id' END)::uuid
       LEFT JOIN ops.patients patient ON patient.id=coalesce(l.record_key->>'patient_id',
         CASE WHEN l.entity='patients' THEN l.record_key->>'id' END)::uuid
       WHERE ($1::uuid IS NULL OR l.branch_id=$1) AND ($2::text[] IS NULL OR l.entity=ANY($2)) AND ($3::uuid IS NULL OR l.actor_id=$3)
         AND ($4::date IS NULL OR l.created_at>=($4::date::timestamp AT TIME ZONE 'Asia/Manila'))
         AND ($5::date IS NULL OR l.created_at<(($5::date+1)::timestamp AT TIME ZONE 'Asia/Manila'))
       ORDER BY l.created_at DESC,l.id LIMIT ${pageSize} OFFSET $6`,
      [branch ?? null, area ? areas[area] : null, person ?? null, from ? validDate(from) : null, to ? validDate(to) : null,
        (page - 1) * pageSize, areas.patients]);
    return { rows: rows.map(({ total, ...row }) => row), total: rows[0]?.total ?? 0, page, pageSize };
  });
}
