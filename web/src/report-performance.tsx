import { shortDate } from "./clinical-patients";
import { branchColor, Track } from "./charts";
import { centavos, pesosInput } from "./counter-forms";
import { useEffect, useState } from "react";
import { useData } from "./api";
import { pesos, Pager, ReportLink, ReportTable } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

const base = "/reports/performance";
export type TargetRow = { branchId?: string; branch: string; cashier: string | null; target: number; actual: number; progress: number };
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

// One bar for each target. The bar is full when the target is reached.
export function TargetList({ targets, branches }: { targets: TargetRow[]; branches: { id: string }[] }) {
  return <ul className="targets">{targets.map((row) => <li key={row.branch + (row.cashier ?? "")}>
    <span className="target-name"><b>{row.branch}{row.cashier && <small>{row.cashier}</small>}</b><b>{row.progress}%</b></span>
    <Track value={row.actual} max={row.target} color={row.branchId ? branchColor(branches, row.branchId) : undefined} />
    <small>{pesos(row.actual)} of {pesos(row.target)}{row.actual >= row.target && ". Target reached"}</small></li>)}</ul>;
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
  const monthName = report && new Date(report.month + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  useEffect(() => {
    if (report) props.setSubtitle(`${props.branchId ? report.branches[0]?.name ?? "" : `${report.branches.length} branches`}, ${monthName}.`);
  }, [report, monthName]);
  function local(key: string, value: string) {
    const next = new URLSearchParams(params);
    next.set(key, value);
    if (key === "month") next.delete("page");
    return "/performance?" + next;
  }
  return <>
    <RequestMessage error={result?.error || save.error} loading={!result} />
    {report && <>
      <label className="month-choice">Business month<input type="month" value={report.month} onChange={(event) => {
        if (event.target.value) props.navigate(local("month", event.target.value));
      }} /></label>
      <section className="panel"><h2>Sales against target</h2>
        {report.targets.length === 0 ? <p>No targets set for {report.branches.length === 1 ? "this branch" : "these branches"} in {monthName}.</p> : <>
          <TargetList targets={report.targets} branches={props.session.branches} />
          <details><summary>View targets as a table</summary>
            <ReportTable title="Branch and cashier sales targets" headings={["Branch", "Cashier", "Target", "Actual", "Progress"]}
              rows={report.targets.map((row) => [row.branch, row.cashier ?? "All cashiers", pesos(row.target), pesos(row.actual), row.progress + "%"])} /></details></>}
      </section>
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
        <p><b>{pesos(reconciliation.total)}</b> for {monthName}. {reconciliation.unruledEvents === 0 ? "Every sale and correction had a rule on its date."
          : `${reconciliation.unruledEvents} sales and corrections had no commission rule on their date.`}</p>
        <p>Rules apply from the original sale date. Payments and refunds linked to each sale are listed beside it for checking.</p>
        <ReportTable title="Commission rules" empty="No commission rules yet." headings={["Branch", "Rule", "Rate", "Starts on"]}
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
            row.branch, row.cashier, shortDate(row.day), row.kind === "original" ? "Original sale" : row.kind + " correction", pesos(row.amount),
            row.rule ? `${row.rule}, from ${shortDate(row.effectiveOn!)}` : "No rule",
            row.commission === null ? "—" : pesos(row.commission), pesos(row.linkedPayments), pesos(row.linkedRefunds),
          ])} />
        <Pager page={report.page} total={reconciliation.count} href={(next) => local("page", String(next))} navigate={props.navigate} />
      </section>}
    </>}
  </>;
}
