import { useData } from "./api";
import { RequestMessage, type ViewProps } from "./workspace";
import { MonthlyTargets } from "./report-performance";

export type ReportContext = {
  branches: { id: string; name: string }[];
  from: string;
  to: string;
  today: string;
  asOf: string;
};
type DashboardData = ReportContext & {
  metrics: Record<string, Record<string, number>>;
  priorSales: number;
  trend: { day: string; net: number }[];
  pipeline: { kind: string; count: number }[];
};
type RecordData = ReportContext & { page: number; totalRows: number; rows: ReportRow[] };
type ReportRow = Record<string, string | number | boolean | null> & { id: string; branchId: string; recordId: string };
export const pesos = (value: number) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(value / 100);
export const manilaTime = (value: string) => new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short",
}).format(new Date(value));
const labels: Record<string, string> = {
  sales: "Sales", collections: "Collections", balances: "Balances", jobs: "Jobs",
  stock: "Stock", purchasing: "Purchasing", transfers: "Transfers", shifts: "Closed shifts",
  original: "Original sale", sale: "Sale correction", job: "Job correction", reserved: "Reserved",
  at_lab: "At lab", ready: "Ready", collected: "Collected", cancelled: "Cancelled",
  in_transit: "In transit", draft: "Draft", cash: "Cash", card: "Card", ewallet: "E-wallet",
  company: "Company", hmo: "HMO",
};

export function reportFilters(branchId: string, params: URLSearchParams, fallback: string) {
  const filters = new URLSearchParams();
  for (const id of branchId ? [branchId] : params.getAll("compare")) filters.append("branches", id);
  filters.set("period", params.get("period") ?? fallback);
  for (const field of ["from", "to"]) {
    const value = params.get(field);
    if (value) filters.set(field, value);
  }
  return filters;
}

export function ReportContextLine({ report }: { report: ReportContext }) {
  return <p className="report-context">{report.branches.map((branch) => branch.name).join(", ") || "No branches"}
    {" · "}{report.from} to {report.to} · Read {manilaTime(report.asOf)} Manila time</p>;
}

export function ReportTable({ title, headings, rows }: {
  title: string; headings: string[]; rows: React.ReactNode[][];
}) {
  return <div className="report-table" role="region" aria-label={title} tabIndex={0}>
    <table><caption>{title}</caption><thead><tr>{headings.map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, column) =>
        column === 0 ? <th key={column} scope="row">{cell}</th> : <td key={column}>{cell}</td>)}</tr>)}</tbody>
    </table>{!rows.length && <p>No matching records.</p>}
  </div>;
}

export function ReportLink({ to, navigate, children }: { to: string; navigate: ViewProps["navigate"]; children: React.ReactNode }) {
  return <a href={to} onClick={(event) => {
    if (!event.ctrlKey && !event.shiftKey && !event.metaKey && !event.altKey) { event.preventDefault(); navigate(to); }
  }}>{children}</a>;
}

export function Trend({ title, values, summary }: { title: string; values: number[]; summary: string }) {
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const y = (value: number) => 94 - 84 * (value - min) / (max - min);
  const x = (index: number) => 8 + 304 * index / Math.max(1, values.length - 1);
  return <figure className="report-trend">
    <figcaption>{title}. {summary}</figcaption>
    <svg viewBox="0 0 320 106" aria-hidden="true" focusable="false">
      <line x1="8" x2="312" y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".4" />
      <polyline points={values.map((value, index) => `${x(index)},${y(value)}`).join(" ")}
        stroke="currentColor" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
      {values.length === 1 && <circle cx={x(0)} cy={y(values[0]!)} r="3" fill="currentColor" />}
    </svg>
  </figure>;
}

export function Dashboard({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const filters = reportFilters(props.branchId, params, "14d");
  const result = useData<DashboardData>("/reports/dashboard?" + filters, props.token, props.revision);
  const report = result?.data;
  function records(kind: string, exception = false, status?: string) {
    const next = new URLSearchParams(params);
    next.set("kind", kind);
    if (report) { next.set("from", report.from); next.set("to", report.to); }
    if (exception) next.set("exception", "true");
    if (status) next.set("status", status);
    return "/report-records?" + next;
  }
  const metric = (group: string, name: string) => report?.metrics[group]?.[name] ?? 0;
  const cards = [
    ["sales", pesos(metric("sales", "net")), `${metric("sales", "count")} original sales · ${pesos(metric("sales", "net") - (report?.priorSales ?? 0))} change vs prior period`],
    ["collections", pesos(metric("collections", "net")), "Payments less posted refunds"],
    ["balances", pesos(metric("balances", "due")), `${pesos(metric("balances", "overdue"))} overdue · ${pesos(Math.abs(metric("balances", "credit")))} in credits`],
    ["jobs", `${metric("jobs", "open")} open`, `${metric("jobs", "ready")} ready · ${metric("jobs", "late")} overdue`],
    ["stock", `${metric("stock", "units")} on hand`, `${metric("stock", "low")} positions at or below reorder`],
    ["purchasing", `${metric("purchasing", "open")} open`, `${metric("purchasing", "units")} units still due`],
    ["transfers", `${metric("transfers", "pending")} pending`, `${metric("transfers", "units")} units in transit`],
    ["shifts", `${metric("shifts", "closed")} closed`, `${metric("shifts", "exceptions")} variances to review`],
  ];
  return <>
    <form className="report-filters" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const next = new URLSearchParams(params);
      for (const key of ["from", "to"]) {
        const value = String(form.get(key) ?? "");
        if (value) next.set(key, value); else next.delete(key);
      }
      props.navigate("/dashboard?" + next);
    }}>
      <label>From<input type="date" name="from" defaultValue={params.get("from") ?? ""} /></label>
      <label>Through<input type="date" name="to" defaultValue={params.get("to") ?? ""} /></label>
      <button>Apply dates</button><button type="button" className="secondary" onClick={() => props.refresh("Report refreshed.")}>Refresh</button>
    </form>
    <RequestMessage error={result?.error} loading={!result} />
    {report && <>
      <ReportContextLine report={report} />
      <section className="panel report-exceptions">
        <h2>Needs attention</h2>
        <ul>{[
          ["jobs", `${metric("jobs", "late")} late jobs`], ["stock", `${metric("stock", "low")} low-stock positions`],
          ["balances", `${pesos(metric("balances", "overdue"))} overdue`],
          ["transfers", `${metric("transfers", "discrepancies")} transfer discrepancies`],
          ["shifts", `${metric("shifts", "exceptions")} unresolved variances`],
        ].map(([kind, text]) => <li key={kind}><ReportLink to={records(kind!, true)} navigate={props.navigate}>{text}</ReportLink></li>)}</ul>
      </section>
      <div className="report-grid">{cards.map(([kind, amount, note]) => <section className="panel report-card" key={kind}>
        <h2><ReportLink to={records(kind!, false, kind === "jobs" ? "open" : undefined)} navigate={props.navigate}>{labels[kind!]}</ReportLink></h2>
        <strong>{amount}</strong><p>{note}</p>
        {["balances", "jobs", "stock", "purchasing", "transfers"].includes(kind!) && <small>Current snapshot</small>}
      </section>)}</div>
      <div className="report-panels">
        <section className="panel"><h2>Daily net sales</h2>
          <Trend title="Daily net sales" values={report.trend.map((row) => row.net)}
            summary={`Total ${pesos(metric("sales", "net"))} over the selected dates`} />
          <details><summary>View daily values</summary><ReportTable title="Sales by posting date" headings={["Date", "Net sales"]}
            rows={report.trend.map((row) => [row.day, pesos(row.net)])} /></details>
        </section>
        <section className="panel"><h2>Job progression</h2>
          <ReportTable title="Current job counts" headings={["Status", "Jobs"]}
            rows={report.pipeline.map((row) => [
              <ReportLink to={records("jobs", false, row.kind)} navigate={props.navigate}>{labels[row.kind]}</ReportLink>, row.count,
            ])} />
        </section>
      </div>
      <MonthlyTargets props={props} />
    </>}
  </>;
}

export function ReportRecords({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const kind = params.get("kind") ?? "sales";
  const filters = reportFilters(props.branchId, params, "14d");
  for (const key of ["page", "exception", "record", "status"]) {
    const value = params.get(key);
    if (value) filters.set(key, value);
  }
  const result = useData<RecordData>("/reports/records/" + encodeURIComponent(kind) + "?" + filters, props.token, props.revision);
  const report = result?.data;
  const back = new URLSearchParams(params);
  for (const key of ["kind", "page", "exception", "record", "status"]) back.delete(key);
  function page(number: number) {
    const next = new URLSearchParams(params);
    next.set("page", String(number));
    return "/report-records?" + next;
  }
  return <>
    <ReportLink to={"/dashboard?" + back} navigate={props.navigate}>Back to dashboard</ReportLink>
    <RequestMessage error={result?.error} loading={!result} />
    {report && <section className="panel">
      <h2>{labels[kind]}{params.get("exception") === "true" ? " needing attention" : ""}
        {params.has("status") ? " · " + (labels[params.get("status")!] ?? "Open") : ""}</h2>
      <ReportContextLine report={report} />
      <ReportTable title={labels[kind] ?? "Records"} headings={["Reference", "Branch", "Status or item", "Date", "Value"]}
        rows={report.rows.map((row) => {
          const value = typeof row.amount === "number" ? pesos(row.amount) :
            typeof row.units === "number" ? `${row.units} units${typeof row.available === "number" ? ` · ${row.available} available` : ""}` :
            typeof row.age === "number" ? `${row.age} days${typeof row.labAge === "number" ? ` · ${row.labAge} at lab` : ""}` : "";
          const scope = new URLSearchParams({ branch: row.branchId });
          const reference = String(row.reference ?? row.recordId.slice(0, 8));
          const destination = ["sales", "collections", "balances"].includes(kind) ? "/sales"
            : kind === "jobs" ? "/jobs" : kind === "shifts" ? "/shifts" : props.session.actor.owner && kind === "stock" ? "/inventory"
            : props.session.actor.owner && kind === "purchasing" ? "/purchasing"
            : props.session.actor.owner && kind === "transfers" ? "/transfers" : "";
          if (destination) scope.set(({ "/sales": "sale", "/jobs": "job", "/shifts": "shift", "/inventory": "item", "/purchasing": "order", "/transfers": "transfer" })[destination]!, row.recordId);
          return [destination ? <ReportLink to={destination + "?" + scope} navigate={props.navigate}>{reference}</ReportLink> : reference,
            report.branches.find((branch) => branch.id === row.branchId)?.name, String(row.name ?? labels[String(row.kind)] ?? ""),
            row.day, value];
        })} />
      {report.totalRows > 0 && <p>Page {report.page} · {report.totalRows} matching records</p>}
      {report.page > 1 && <ReportLink to={page(report.page - 1)} navigate={props.navigate}>Previous page</ReportLink>}
      {" "}
      {report.page * 25 < report.totalRows && <ReportLink to={page(report.page + 1)} navigate={props.navigate}>Next page</ReportLink>}
    </section>}
  </>;
}
