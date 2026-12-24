import { useState } from "react";
import { download, useData } from "./api";
import { manilaTime, pesos, ReportContextLine, reportFilters, ReportTable, Trend, type ReportContext } from "./reporting";
import { RequestMessage, type ViewProps } from "./workspace";

type Table = { title: string; headings: string[]; money: number[]; rows: (string | number | null)[][] };
type Analytics = ReportContext & { definitions: string[]; tables: Table[]; snapshotId: string; expiresAt: string };
const choices = [["7d", "7 days"], ["30d", "30 days"], ["12m", "12 months"]];

export function ReportAnalytics({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const filters = reportFilters(props.branchId, params, "7d");
  const result = useData<Analytics>("/reports/analytics?" + filters, props.token, props.revision);
  const report = result?.data;
  const permitted = props.session.branches.filter((branch) => props.session.actor.owner || branch.roles.includes("manager"));
  const selected = params.getAll("compare");
  const series = report?.tables.find((table) => table.title === "Sales and collections by period");
  const sum = (column: number) => report?.tables.find((t) => t.title === "Branch comparison")?.rows
    .reduce((total, row) => total + Number(row[column] ?? 0), 0) ?? 0;
  function setPeriod(period: string) {
    const next = new URLSearchParams(params);
    next.set("period", period);
    next.delete("from");
    next.delete("to");
    props.navigate("/analytics?" + next);
  }
  async function save(format: "pdf" | "xlsx") {
    if (!report || busy) return;
    setError("");
    setBusy(true);
    try {
      await download(`/reports/exports/${report.snapshotId}/${format}`, props.token,
        `optical-analytics-${report.from}-${report.to}.${format}`);
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }
  return <>
    <div className="report-filters" role="group" aria-label="Reporting period">{choices.map(([period, label]) =>
      <button key={period} type="button" className={filters.get("period") === period ? "" : "secondary"}
        aria-pressed={filters.get("period") === period} onClick={() => setPeriod(period!)}>{label}</button>)}</div>
    {report && <div className="kpis">
      <div className="panel kpi"><span>Net sales</span><strong>{pesos(sum(1))}</strong></div>
      <div className="panel kpi"><span>Sales</span><strong>{sum(2)}</strong></div>
      <div className="panel kpi"><span>Average sale</span><strong>{sum(2) ? pesos(Math.round(sum(1)/sum(2))) : "—"}</strong></div>
      <div className="panel kpi"><span>Eye exams</span><strong>{sum(5)}</strong></div>
    </div>}
    {!props.branchId && <form className="panel" onSubmit={(event) => {
      event.preventDefault();
      const options = new FormData(event.currentTarget).getAll("compare").map(String);
      if (!options.length) { setError("Select at least one branch."); return; }
      const next = new URLSearchParams(params);
      next.delete("compare");
      options.forEach((id) => next.append("compare", id));
      props.navigate("/analytics?" + next);
    }}>
      <fieldset className="report-filters"><legend>Branches to compare</legend>
        {permitted.map((branch) => <label key={branch.id} className="check">
          <input type="checkbox" name="compare" value={branch.id} defaultChecked={!selected.length || selected.includes(branch.id)} />
          {branch.name}</label>)}
        <button>Apply branches</button>
      </fieldset>
    </form>}
    <RequestMessage error={error || result?.error} loading={!result} />
    {report && <>
      <ReportContextLine report={report} />
      <div className="report-filters">
        <button className="secondary" disabled={busy} onClick={() => void save("pdf")}>Export PDF</button>
        <button className="secondary" disabled={busy} onClick={() => void save("xlsx")}>Export Excel</button>
        <button className="secondary" onClick={() => props.refresh("Analytics refreshed.")}>Refresh</button>
      </div>
      <p>Export available until {manilaTime(report.expiresAt)} Manila time.</p>
      <details className="panel"><summary>Metric definitions</summary><ul>{report.definitions.map((definition) =>
        <li key={definition}>{definition}</li>)}</ul></details>
      {series && <div className="report-panels">
        <section className="panel"><h2>Net sales trend</h2><Trend title="Net sales by posting period"
          summary={`${pesos(series.rows.reduce((sum, row) => sum + Number(row[1]), 0))} over this period`}
          values={series.rows.map((row) => Number(row[1]))} /></section>
        <section className="panel"><h2>Collections trend</h2><Trend title="Net collections by payment period"
          summary={`${pesos(series.rows.reduce((sum, row) => sum + Number(row[2]), 0))} over this period`}
          values={series.rows.map((row) => Number(row[2]))} /></section>
      </div>}
      <div className="report-panels">{report.tables.map((table) => <section key={table.title} className="panel">
        <ReportTable title={table.title} headings={table.headings} rows={table.rows.map((row) => row.map((value, column) =>
          value === null ? "—" : typeof value === "number" && table.money.includes(column) ? pesos(value) : value))} />
      </section>)}</div>
    </>}
  </>;
}
