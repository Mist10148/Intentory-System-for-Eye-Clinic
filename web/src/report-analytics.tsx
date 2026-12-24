import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { download, useData } from "./api";
import { shortDate } from "./clinical-patients";
import { Bars, BranchCharts, branchColor, Delta, LineChart, OverUnder, Spark, Stack, tenderColor, Track, type Moment } from "./charts";
import { kindLabels, manilaTime, pesos, quantity, ReportContextLine, reportFilters, ReportTable, wholePesos, type ReportContext } from "./reporting";
import { RequestMessage, type ViewProps } from "./workspace";

type Table = { title: string; headings: string[]; money: number[]; rows: (string | number | null)[][] };
type Totals = { net: number; sales: number; exams: number };
type BranchTotals = Totals & { id: string; name: string; previous: Totals };
type Analytics = ReportContext & { period: string; branchSales: { id: string; day: string; net: number }[]; definitions: string[]; tables: Table[];
  comparison: { from: string; to: string; branches: BranchTotals[] }; snapshotId: string; expiresAt: string };
const choices = [["7d", "7 days"], ["30d", "30 days"], ["12m", "12 months"]] as const;

function moment(day: string, period: string): Moment {
  const date = new Date(day + "T00:00:00Z");
  const text = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
  if (period === "12m") return { key: day, label: text({ month: "long", year: "numeric" }), short: text({ month: "short" }) };
  return { key: day, label: `${text({ weekday: "short" })} ${shortDate(day)}`, short: period === "7d" ? text({ weekday: "short", day: "numeric" }) : shortDate(day).slice(0, 6) };
}

function BranchTrends({ report, series, color }: { report: Analytics; series: Table; color: (id: string) => string }) {
  const sales = new Map(report.branchSales.map((row) => [row.id + row.day, row.net]));
  const days = series.rows.map((row) => String(row[0]));
  const rows = report.branches.map((branch) => ({ ...branch, color: color(branch.id), values: days.map((day) => sales.get(branch.id + day) ?? 0) }))
    .map((branch) => ({ ...branch, total: branch.values.reduce((sum, value) => sum + value, 0) }))
    .sort((a, b) => b.total - a.total);
  return <section className="panel branch-chart"><h2>Revenue by branch</h2>
    {rows.length > 1 && <p className="muted">One chart for each branch, on the same scale. The gray lines are the other branches.</p>}
    <BranchCharts title="Net sales" branches={rows} moments={days.map((day) => moment(day, report.period))}
      whole={`${shortDate(report.from)} to ${shortDate(report.to)}, in total`} />
    <details><summary>View branch values</summary><ReportTable title="Branch net sales" headings={["Date", ...rows.map((row) => row.name)]}
      rows={days.map((day, index) => [moment(day, report.period).label, ...rows.map((row) => pesos(row.values[index]!))])} /></details>
  </section>;
}

function BranchPerformance({ rows, total, color }: { rows: BranchTotals[]; total: BranchTotals; color: (id: string) => string }) {
  const sorted = [...rows].sort((a, b) => b.net - a.net);
  const top = Math.max(1, ...rows.map((row) => row.net));
  const cells = (row: BranchTotals) => <>
    <td className="number" data-label="Sales">{quantity.format(row.sales)}</td>
    <td className="number" data-label="Average sale">{row.sales ? pesos(Math.round(row.net / row.sales)) : "—"}</td>
    <td><Delta now={row.net} before={row.previous.net} /></td>
  </>;
  return <section className="panel"><h2>Branch performance</h2>
    <table className="fold-table" aria-label="Branch performance">
      <thead><tr><th scope="col">Branch</th><th scope="col">Revenue and share</th><th scope="col" className="number">Sales</th>
        <th scope="col" className="number">Average sale</th><th scope="col">Against before</th></tr></thead>
      <tbody>{sorted.map((row) => <tr key={row.id}>
        <th scope="row"><i className="dot" style={{ background: color(row.id) }} />{row.name}</th>
        <td className="wide-cell"><span className="share"><b>{wholePesos.format(row.net / 100)}</b>
          <span>{total.net > 0 ? Math.round(100 * row.net / total.net) + "%" : "—"}</span><Track value={row.net} max={top} color={color(row.id)} /></span></td>
        {cells(row)}</tr>)}
        {rows.length > 1 && <tr><th scope="row">All branches</th><td className="wide-cell"><span className="share"><b>{wholePesos.format(total.net / 100)}</b></span></td>{cells(total)}</tr>}
      </tbody></table>
  </section>;
}

function breakdowns({ report }: { report: Analytics }) {
  const rows = (title: string) => report.tables.find((table) => table.title === title)?.rows ?? [];
  const units = (value: unknown) => `${quantity.format(Number(value))} ${Number(value) === 1 ? "unit" : "units"}`;
  const quiet = "No activity this period.";
  const jobs = new Map<string, { count: number; late: number }>();
  for (const [, , age, count, late] of rows("Open job aging snapshot")) {
    const group = jobs.get(String(age)) ?? { count: 0, late: 0 };
    jobs.set(String(age), { count: group.count + Number(count), late: group.late + Number(late) });
  }
  const ages = ["Future date", "0–7", "8–14", "15–30", "31+"].filter((age) => jobs.has(age));
  const shifts = rows("Shift variance by branch");
  const widest = Math.max(1, ...shifts.map((row) => Math.abs(Number(row[4]))));
  return {
    categories: <section className="panel"><h2>Revenue by category</h2>
      <Bars empty={quiet} rows={rows("Category performance").map(([name, count, net]) => ({ key: String(name), name: String(name), note: units(count),
        value: Number(net), text: wholePesos.format(Number(net) / 100) }))} /></section>,
    products: <section className="panel"><h2>Top products</h2>
      <Bars empty={quiet} rows={rows("Product performance").slice(0, 5).map(([sku, name, , count, net]) => ({ key: String(sku) + name, name: String(name),
        note: `${quantity.format(Number(count))} sold${Number(count) > 0 ? ` at ${pesos(Math.round(Number(net) / Number(count)))} on average` : ""}`,
        value: Number(net), text: wholePesos.format(Number(net) / 100) }))} /></section>,
    tenders: <section className="panel"><h2>How customers pay</h2><p className="muted">Payments after refunds</p>
      <Stack empty={quiet} parts={rows("Payment mix").map(([kind, net]) => ({ key: String(kind), name: kindLabels[String(kind)] ?? String(kind),
        value: Number(net), text: wholePesos.format(Number(net) / 100), color: tenderColor(String(kind)) }))} /></section>,
    ages: <section className="panel"><h2>Age of open jobs</h2><p className="muted">Right now, by days since the order</p>
      <Bars empty="No open jobs." rows={ages.map((age) => ({ key: age, name: age === "Future date" ? age : age.replace("–", " to ") + " days",
        note: jobs.get(age)!.late ? jobs.get(age)!.late + " late" : "None late", value: jobs.get(age)!.count, text: quantity.format(jobs.get(age)!.count) }))} /></section>,
    shifts: <section className="panel"><h2>Cash differences</h2><p className="muted">Closed shifts, counted against expected cash</p>
      {shifts.some((row) => Number(row[1])) ? <ul className="bars">{shifts.map(([branch, closed, , review, net]) => <li key={String(branch)}>
        <span>{branch}<small>{closed} closed{Number(review) > 0 && `, ${review} to review`}</small></span><OverUnder value={Number(net)} max={widest} />
        <b>{Number(net) === 0 ? "Exact" : pesos(Math.abs(Number(net))) + (Number(net) < 0 ? " short" : " over")}</b></li>)}</ul>
        : <p className="muted">No shifts closed this period.</p>}</section>,
  };
}

export function ReportAnalytics({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const filters = reportFilters(props.branchId, params, "7d");
  const result = useData<Analytics>("/reports/analytics?" + filters, props.token, props.revision);
  const report = result?.data;
  const selected = params.getAll("compare");
  const custom = Boolean(params.get("from") || params.get("to"));
  const period = filters.get("period");
  const series = report?.tables.find((table) => table.title === "Sales and collections by period");
  const color = (id: string) => branchColor(props.session.branches, id);
  useEffect(() => {
    if (!report) return;
    const where = report.branches.length === 1 ? report.branches[0]!.name
      : props.branchId || selected.length ? `${report.branches.length} branches` : "All branches";
    props.setSubtitle(`${where}, ${shortDate(report.from)} to ${shortDate(report.to)}. Compared with ${shortDate(report.comparison.from)} to ${shortDate(report.comparison.to)}.`);
  }, [report, period, custom]);
  function setPeriod(next: string) {
    const route = new URLSearchParams(params);
    route.set("period", next);
    route.delete("from");
    route.delete("to");
    props.navigate("/analytics?" + route);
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
  const tools = <div className="analytics-tools">
    <div className="segmented" role="group" aria-label="Reporting period">{choices.map(([key, label]) =>
      <button key={key} type="button" aria-pressed={!custom && period === key} onClick={() => setPeriod(key)}>{label}</button>)}</div>
    <details className="menu" onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }}><summary>{busy ? "Preparing…" : "Export report"}</summary>
      <div>{([["pdf", "PDF document"], ["xlsx", "Excel spreadsheet"]] as const).map(([format, label]) =>
        <button key={format} type="button" className="secondary" disabled={!report || busy} onClick={(event) => {
          event.currentTarget.closest("details")!.open = false;
          void save(format);
        }}>{label}</button>)}</div></details>
  </div>;
  const parts = report && breakdowns({ report });
  const add = (pick: (row: BranchTotals) => number) => report?.comparison.branches.reduce((sum, row) => sum + pick(row), 0) ?? 0;
  const total: BranchTotals = { id: "", name: "All branches", net: add((row) => row.net), sales: add((row) => row.sales), exams: add((row) => row.exams),
    previous: { net: add((row) => row.previous.net), sales: add((row) => row.previous.sales), exams: add((row) => row.previous.exams) } };
  const average = (row: Totals) => row.sales ? Math.round(row.net / row.sales) : 0;
  return <>
    {props.headingTools && createPortal(tools, props.headingTools)}
    <RequestMessage error={error || result?.error} loading={!result} />
    {report && parts && <>
      <div className="kpis">{([
        ["Revenue", wholePesos.format(total.net / 100), total.net, total.previous.net, wholePesos.format(total.previous.net / 100)],
        ["Sales", quantity.format(total.sales), total.sales, total.previous.sales, quantity.format(total.previous.sales)],
        ["Average sale", total.sales ? pesos(average(total)) : "—", average(total), average(total.previous), pesos(average(total.previous))],
        ["Eye exams", quantity.format(total.exams), total.exams, total.previous.exams, quantity.format(total.previous.exams)],
      ] as const).map(([label, value, now, before, earlier]) => <div className="panel kpi" key={label}>
        <span>{label}</span><strong>{value}</strong><small><Delta now={now} before={before} />{before > 0 && ` from ${earlier}`}</small>
        {label === "Revenue" && series && <Spark values={series.rows.map((row) => Number(row[1]))} />}</div>)}
      </div>
      {series && <BranchTrends report={report} series={series} color={color} />}
      <div className="breakdowns">
        <BranchPerformance rows={report.comparison.branches} total={total} color={color} />{parts.tenders}</div>
      <div className="card-pair two">{parts.categories}{parts.products}{parts.ages}{parts.shifts}</div>
      <details className="panel more-figures"><summary>Dates, branches and all figures</summary>
        <form className="report-filters" onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const next = new URLSearchParams(params);
          for (const key of ["from", "to"]) {
            const value = String(fields.get(key) ?? "");
            if (value) next.set(key, value); else next.delete(key);
          }
          if (!props.branchId) {
            const options = fields.getAll("compare").map(String);
            if (!options.length) { setError("Select at least one branch."); return; }
            next.delete("compare");
            if (options.length < props.session.branches.length) options.forEach((id) => next.append("compare", id));
          }
          setError("");
          props.navigate("/analytics?" + next);
        }}>
          <label>From<input name="from" type="date" max={report.today} defaultValue={params.get("from") ?? ""} /></label>
          <label>To<input name="to" type="date" max={report.today} defaultValue={params.get("to") ?? ""} /></label>
          {!props.branchId && <fieldset className="report-filters"><legend>Branches</legend>
            {props.session.branches.map((branch) => <label key={branch.id} className="check">
              <input type="checkbox" name="compare" value={branch.id} defaultChecked={!selected.length || selected.includes(branch.id)} />
              {branch.name}</label>)}</fieldset>}
          <button>Apply</button>
        </form>
        <ReportContextLine report={report} />
        <p className="muted">Exports keep these exact figures until {manilaTime(report.expiresAt)}. <button type="button" className="link"
          onClick={() => props.refresh("Analytics refreshed.")}>Refresh figures</button></p>
        <details><summary>What each figure means</summary><ul>{report.definitions.map((definition) =>
          <li key={definition}>{definition}</li>)}</ul></details>
        {series && <section><h2>Sales and collections</h2>
          <p className="muted">{pesos(series.rows.reduce((sum, row) => sum + Number(row[2]), 0))} collected over this period</p>
          <LineChart inspect="Inspect sales and collections" title={`Net sales and collections from ${shortDate(report.from)} to ${shortDate(report.to)}`}
            moments={series.rows.map((row) => moment(String(row[0]), report.period))} unfinished={report.to === report.today ? "so far" : undefined}
            lines={[{ name: "Net sales", values: series.rows.map((row) => Number(row[1])) },
              { name: "Collections", tone: "second", values: series.rows.map((row) => Number(row[2])) }]} /></section>}
        {report.tables.map((table) => <ReportTable key={table.title} title={table.title} headings={table.headings} rows={table.rows.map((row) => row.map((value, column) =>
          value === null ? "—" : typeof value === "number" && table.money.includes(column) ? pesos(value)
            : table.title === "Payment mix" || column === 1 && table.title === "Open job aging snapshot" ? kindLabels[String(value)] ?? value : value))} />)}
      </details>
    </>}
  </>;
}
