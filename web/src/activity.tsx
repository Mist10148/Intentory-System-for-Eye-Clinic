import { query, useData } from "./api";
import { manilaTime, Pager, ReportTable } from "./reporting";
import { RequestMessage, type ViewProps } from "./workspace";

type Values = Record<string, unknown>;
type Activity = { total: number; page: number; pageSize: number; rows: {
  id: string; createdAt: string; entity: string; action: "created" | "changed" | "removed"; actor: string | null;
  branch: string | null; subject: string | null; oldValues: Values; newValues: Values;
}[] };

const areas = { "": "Everything", catalog: "Items and prices", branches: "Branches and settings", staff: "Staff and access", patients: "Patients" };
const records: Record<string, string> = {
  products: "Item", checkout_prices: "Selling price", stock_positions: "Reorder point", suppliers: "Supplier", branches: "Branch",
  counter_policies: "Discount settings", tax_rates: "Sales tax", billing_accounts: "Billing account", sales_targets: "Sales target",
  commission_rules: "Commission rule", clinical_settings: "Exam settings", diagnoses: "Diagnosis list", staff: "Staff account",
  memberships: "Branch access", staff_records: "Staff record", staff_identifiers: "Government number",
  alert_settings: "Alert settings", offline_leases: "Offline device", import_batches: "Spreadsheet import", staff_schedules: "Work schedule", staff_attendance: "Attendance", staff_contributions: "Contribution", staff_leave_balances: "Leave allowance", staff_documents: "Staff document",
  clinical_issuers: "Optometrist license", patients: "Patient", patient_grants: "Patient branch access", patient_relationships: "Family link",
};
const names: Record<string, string> = { sku: "SKU", role: "Role", unit_price: "Price", reorder_point: "Reorder point",
  reorder_override: "Reorder point", employee_no: "Employee ID", birth_date: "Birth date", active: "Active" };
const money = new Set(["unit_price", "target", "referral_centavos"]);
const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
const label = (field: string) => names[field] ??
  field.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase().replace(/^./, (letter) => letter.toUpperCase());
function shown(field: string, value: unknown) {
  if (value === undefined || value === null || value === "") return "blank";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (money.has(field)) return peso.format(Number(value) / 100);
  return Array.isArray(value) ? value.join(", ") || "none" : typeof value === "object" ? "updated" : String(value);
}

export function ActivityLog({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const [area, from, to, person] = ["area", "from", "to", "person"].map((name) => params.get(name) ?? "");
  const page = Number(params.get("page")) || 1;
  const result = useData<Activity>("/activity?" + query({ branch: props.branchId, area: area!, from: from!, to: to!, person: person!,
    page: page > 1 ? String(page) : "" }), props.token, props.revision);
  const local = (changes: Record<string, string>) =>
    "/activity?" + query({ branch: props.branchId, area: area!, from: from!, to: to!, person: person!, page: "", ...changes });
  const log = result?.data;
  return <section className="panel">
    <p className="muted">Every change to items, prices, branches, settings, staff and patients. Entries cannot be edited or deleted.</p>
    <div className="report-filters">
      <label>Show<select value={area} onChange={(event) => props.navigate(local({ area: event.target.value }))}>
        {Object.entries(areas).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      <label>From<input type="date" value={from} max={to || undefined} onChange={(event) => props.navigate(local({ from: event.target.value }))} /></label>
      <label>To<input type="date" value={to} min={from || undefined} onChange={(event) => props.navigate(local({ to: event.target.value }))} /></label>
    </div>
    {person && <p className="notice">Changes made by one person. <button className="link" onClick={() => props.navigate(local({ person: "" }))}>Show everyone</button></p>}
    <RequestMessage error={result?.error} loading={!result} />
    {log && <>
      <ReportTable fold title="Activity log" headings={["What", "Change", "By", "Branch", "When"]} rows={log.rows.map((row) => {
        const fields = [...new Set([...Object.keys(row.oldValues), ...Object.keys(row.newValues)])]
          .filter((field) => !/(^|_)id$|^(version|updated_at|created_at)$/.test(field));
        return [
          <><strong>{records[row.entity] ?? label(row.entity)}</strong>{row.subject && <p>{row.subject}</p>}</>,
          row.entity.startsWith("patient") ? `${label(row.action)}: ${fields.map(label).join(", ")}`
            : row.action === "changed" ? <ul className="plain-list">{fields.map((field) =>
              <li key={field}>{label(field)}: {shown(field, row.oldValues[field])} changed to {shown(field, row.newValues[field])}</li>)}</ul>
              : <>{label(row.action)}{fields.length > 0 && <details><summary>Details</summary><ul className="plain-list">{fields.map((field) =>
                <li key={field}>{label(field)}: {shown(field, (row.action === "removed" ? row.oldValues : row.newValues)[field])}</li>)}</ul></details>}</>,
          row.actor ?? "System setup", row.branch ?? "All branches", manilaTime(row.createdAt),
        ];
      })} />
      <Pager page={page} pageSize={log.pageSize} total={log.total} href={(next) => local({ page: String(next) })} navigate={props.navigate} />
    </>}
  </section>;
}
