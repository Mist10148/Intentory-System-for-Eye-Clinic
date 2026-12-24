import { shortDate } from "./clinical-patients";
import { centavos, pesosInput } from "./counter-forms";
import { useState } from "react";
import { useData } from "./api";
import { manilaTime, pesos, Pager, ReportLink, ReportTable } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

const base = "/reports/performance";
export type TargetRow = { branch: string; cashier: string | null; target: number; actual: number; progress: number };
type Performance = {
  branches: { id: string; name: string }[]; month: string; asOf: string; synthetic: boolean; rulesEnabled: boolean; page: number;
  targets: TargetRow[];
  rules: { id: string; branch: string; name: string; basisPoints: number; effectiveOn: string }[];
  cashiers: { id: string; branchId: string; name: string }[];
  reconciliation?: { count: number; total: number; unruledEvents: number; entries: {
    id: string; saleId: string; branch: string; branchId: string; cashier: string; kind: string; day: string;
    amount: number; rule: string | null; effectiveOn: string | null; basisPoints: number | null;
    commission: number | null; linkedRefunds: number; linkedPayments: number;
  }[] };
};

export function TargetsTable({ targets }: { targets: TargetRow[] }) {
  if (!targets.length) return <p>No targets set for these branches this month.</p>;
  return <ReportTable title="Branch and cashier sales targets" headings={["Branch", "Cashier", "Target", "Actual", "Progress"]}
    rows={targets.map((row) => [row.branch, row.cashier ?? "All cashiers", pesos(row.target), pesos(row.actual), row.progress + "%"])} />;
}

export function ReportPerformance({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const [branch, setBranch] = useState(props.branchId);
  const save = useSave(props);
  const url = new URLSearchParams(props.branchId ? { branch: props.branchId } : {});
  if (!props.branchId) for (const id of params.getAll("compare")) url.append("branches", id);
  for (const key of ["month", "page"]) {
    const value = params.get(key);
    if (value) url.set(key, value);
  }
  const result = useData<Performance>(base + "?" + url, props.token, props.revision);
  const report = result?.data;
  const reconciliation = report?.reconciliation;
  function local(key: string, value: string) {
    const next = new URLSearchParams(params);
    next.set(key, value);
    if (key === "month") next.delete("page");
    return "/performance?" + next;
  }
  return <>
    <RequestMessage error={result?.error || save.error} loading={!result} />
    {report && <>
      <p className="report-context">{report.branches.map((item) => item.name).join(", ")} · Read {manilaTime(report.asOf)} Manila time</p>
      <label>Business month<input type="month" value={report.month} onChange={(event) => {
        if (event.target.value) props.navigate(local("month", event.target.value));
      }} /></label>
      <section className="panel"><TargetsTable targets={report.targets} /></section>
      {props.session.actor.owner && <section className="panel">
        <h2>Set a monthly target</h2>
        <form className="report-form-grid" onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void save.save(base + "/targets", "PUT", {
            branchId: branch, staffId: data.get("cashier") || null, month: report.month, target: centavos(data.get("target")),
          }, "Monthly target saved.");
        }}>
          <label>Branch<select aria-label="Target branch" required value={branch} onChange={(event) => setBranch(event.target.value)}>
            <option value="">Select branch</option>{report.branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label>Cashier<select key={branch} name="cashier"><option value="">Branch target</option>
            {report.cashiers.filter((item) => item.branchId === branch).map((item) =>
              <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Target (PHP)<input name="target" {...pesosInput} min="1" required /></label>
          <button disabled={save.busy}>Save target</button>
        </form>
      </section>}
      {reconciliation && <section className="panel">
        <h2>Commissions</h2>
        <p>{pesos(reconciliation.total)} for {report.month} · {reconciliation.unruledEvents} sales and corrections with no commission rule on that date</p>
        <p>Rules apply from the original sale date. Payments and refunds linked to each sale are listed beside it for checking.</p>
        <ReportTable title="Commission rules" headings={["Branch", "Rule", "Rate", "Starts on"]}
          rows={report.rules.map((rule) => [rule.branch, rule.name, rule.basisPoints / 100 + "%", shortDate(rule.effectiveOn)])} />
        {report.rulesEnabled && <form className="report-form-grid" onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void save.save(base + "/rules", "POST", { branchId: data.get("branch"), name: data.get("name"),
            basisPoints: centavos(data.get("rate")), effectiveOn: data.get("effectiveOn") }, "Commission rule saved.");
        }}>
          <label>Branch<select name="branch" required>{report.branches.map((item) =>
            <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Rule name<input name="name" required maxLength={100} /></label>
          <label>Rate (% of the sale)<input name="rate" {...pesosInput} max="100" required /></label>
          <label>Starts on<input name="effectiveOn" type="date" required /></label>
          <button disabled={save.busy}>Add rule</button>
        </form>}
        <ReportTable title="Commission events" headings={["Sale", "Branch", "Cashier", "Posting date", "Event", "Net amount",
          "Rule", "Commission", "Linked payments", "Linked refunds"]}
          rows={reconciliation.entries.map((row) => [
            <ReportLink to={`/sales?branch=${row.branchId}&sale=${row.saleId}`} navigate={props.navigate}>{row.saleId.slice(0, 8)}</ReportLink>,
            row.branch, row.cashier, row.day, row.kind === "original" ? "Original sale" : row.kind + " correction", pesos(row.amount),
            row.rule ? `${row.rule} (${row.effectiveOn})` : "No rule",
            row.commission === null ? "—" : pesos(row.commission), pesos(row.linkedPayments), pesos(row.linkedRefunds),
          ])} />
        <Pager page={report.page} total={reconciliation.count} href={(next) => local("page", String(next))} navigate={props.navigate} />
      </section>}
    </>}
  </>;
}
