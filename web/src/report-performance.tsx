import { useState } from "react";
import { useData } from "./api";
import { manilaTime, pesos, ReportLink, ReportTable } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

const base = "/reports/performance";
type Performance = {
  branches: { id: string; name: string }[]; month: string; asOf: string; synthetic: boolean; rulesEnabled: boolean; page: number;
  targets: { branch: string; cashier: string | null; target: number; actual: number; progress: number }[];
  rules: { id: string; branch: string; name: string; basisPoints: number; effectiveOn: string }[];
  cashiers: { id: string; branchId: string; name: string }[];
  reconciliation?: { count: number; total: number; unruledEvents: number; entries: {
    id: string; saleId: string; branch: string; branchId: string; cashier: string; kind: string; day: string;
    amount: number; rule: string | null; effectiveOn: string | null; basisPoints: number | null;
    commission: number | null; linkedRefunds: number; linkedPayments: number;
  }[] };
};

export function MonthlyTargets({ props }: { props: ViewProps }) {
  const url = new URLSearchParams(props.branchId ? { branch: props.branchId } : {});
  const result = useData<Performance>(base + "?" + url, props.token, props.revision);
  if (!result?.data) return <RequestMessage error={result?.error} loading={!result} />;
  return <section className="panel"><h2>Monthly targets</h2>
    <p>{result.data.month} · Read {manilaTime(result.data.asOf)} Manila time</p>
    <TargetsTable report={result.data} />
    <ReportLink navigate={props.navigate} to="/performance">View monthly performance</ReportLink>
  </section>;
}

function TargetsTable({ report }: { report: Performance }) {
  return <ReportTable title="Branch and cashier sales targets" headings={["Branch", "Cashier", "Target", "Actual", "Progress"]}
    rows={report.targets.map((row) => [row.branch, row.cashier ?? "All cashiers", pesos(row.target), pesos(row.actual), row.progress + "%"])} />;
}

export function ReportPerformance({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const [branch, setBranch] = useState(props.branchId);
  const save = useSave(props);
  const url = new URLSearchParams(props.branchId ? { branch: props.branchId } : {});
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
      <TargetsTable report={report} />
      {props.session.actor.owner && <section className="panel">
        <h2>Set a monthly target</h2>
        <form className="report-form-grid" onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void save.save(base + "/targets", "PUT", {
            branchId: branch, staffId: data.get("cashier") || null, month: report.month, target: Number(data.get("target")),
          }, "Monthly target saved.");
        }}>
          <label>Branch<select aria-label="Target branch" required value={branch} onChange={(event) => setBranch(event.target.value)}>
            <option value="">Select branch</option>{report.branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label>Cashier<select key={branch} name="cashier"><option value="">Branch target</option>
            {report.cashiers.filter((item) => item.branchId === branch).map((item) =>
              <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Target (PHP centavos)<input name="target" type="number" min="1" step="1" required /></label>
          <button disabled={save.busy}>Save target</button>
        </form>
      </section>}
      {reconciliation && <section className="panel">
        <h2>{report.synthetic ? "Synthetic commission reconciliation" : "Commission reconciliation"}</h2>
        <p>{pesos(reconciliation.total)} for {report.month} · {reconciliation.unruledEvents} events without an effective rule</p>
        <p>Rules apply from the original sale date. Related payments and refunds shown per sale are reconciliation evidence.</p>
        <ReportTable title="Commission rule versions" headings={["Branch", "Rule", "Rate", "Effective Manila date"]}
          rows={report.rules.map((rule) => [rule.branch, rule.name, rule.basisPoints / 100 + "%", rule.effectiveOn])} />
        {report.rulesEnabled && <form className="report-form-grid" onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void save.save(base + "/rules", "POST", { branchId: data.get("branch"), name: data.get("name"),
            basisPoints: Number(data.get("basisPoints")), effectiveOn: data.get("effectiveOn") }, "Commission rule version saved.");
        }}>
          <label>Branch<select name="branch" required>{report.branches.map((item) =>
            <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Rule name<input name="name" required maxLength={100} /></label>
          <label>Rate (basis points)<input name="basisPoints" type="number" min="0" max="10000" required /></label>
          <label>Effective date<input name="effectiveOn" type="date" required /></label>
          <button disabled={save.busy}>Add rule version</button>
        </form>}
        <ReportTable title="Commission events" headings={["Sale", "Branch", "Cashier", "Posting date", "Event", "Net amount",
          "Rule version", "Commission", "Linked payments", "Linked refunds"]}
          rows={reconciliation.entries.map((row) => [
            <ReportLink to={`/sales?branch=${row.branchId}&sale=${row.saleId}`} navigate={props.navigate}>{row.saleId.slice(0, 8)}</ReportLink>,
            row.branch, row.cashier, row.day, row.kind === "original" ? "Original sale" : row.kind + " correction", pesos(row.amount),
            row.rule ? `${row.rule} (${row.effectiveOn})` : "Unruled",
            row.commission === null ? "—" : pesos(row.commission), pesos(row.linkedPayments), pesos(row.linkedRefunds),
          ])} />
        <div className="report-filters">
          {report.page > 1 && <ReportLink to={local("page", String(report.page-1))} navigate={props.navigate}>Previous page</ReportLink>}
          {report.page*25 < reconciliation.count && <ReportLink to={local("page", String(report.page+1))} navigate={props.navigate}>Next page</ReportLink>}
        </div>
      </section>}
    </>}
  </>;
}
