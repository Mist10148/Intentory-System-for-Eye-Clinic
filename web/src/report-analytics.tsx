import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { download, useData } from "./api";
import { shortDate } from "./clinical-patients";
import { change, gridFor, kindLabels, manilaTime, pesos, quantity, ReportContextLine, reportFilters, ReportTable, thousands, Trend, useNarrow, wholePesos,
  type ReportContext } from "./reporting";
import { RequestMessage, type ViewProps } from "./workspace";

type Table = { title: string; headings: string[]; money: number[]; rows: (string | number | null)[][] };
type Totals = { net: number; sales: number; exams: number };
type BranchTotals = Totals & { id: string; name: string; previous: Totals };
type Analytics = ReportContext & { period: string; branchSales: { id: string; day: string; net: number }[]; definitions: string[]; tables: Table[];
  comparison: { from: string; to: string; branches: BranchTotals[] }; snapshotId: string; expiresAt: string };
const choices = [["7d", "7 days"], ["30d", "30 days"], ["12m", "12 months"]] as const;
const branchColors = ["#0e6b66", "#d9482b", "#2a7ab8", "#b58900", "#7754be", "#8a4b2f", "#4f6b1f", "#a02f6b"];
const tenderColors = ["#0a524e", "#2a8c84", "#9fd5c6", "#b58900", "#7754be"];

function Change({ now, before }: { now: number; before: number }) {
  if (before <= 0) return <span className="muted">No earlier figure</span>;
  return <span className={now >= before ? "badge" : "badge down"}>{change(now, before)}</span>;
}

function dayLabel(day: string, period: string) {
  const date = new Date(day + "T00:00:00Z");
  if (period === "7d") return date.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
  if (period === "12m") return date.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
  return shortDate(day).slice(0, 6);
}

function BranchChart({ report, series, color }: { report: Analytics; series: Table; color: (id: string) => string }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const narrow = useNarrow();
  const sales = new Map(report.branchSales.map((row) => [row.id + row.day, row.net]));
  const days = series.rows.map((row) => String(row[0]));
  const active = report.branches.filter((branch) => !hidden.includes(branch.id)).map((branch) => ({
    ...branch, color: color(branch.id), values: days.map((day) => sales.get(branch.id + day) ?? 0),
  }));
  const grid = gridFor(active.flatMap((line) => line.values));
  const [width, height, left] = narrow ? [360, 230, 42] : [940, 290, 44];
  const right = width - 10, base = height - 40;
  const x = (index: number) => days.length < 2 ? (left + right) / 2 : left + (right - left) * index / (days.length - 1);
  const y = (value: number) => base - (value - grid[0]!) / (grid.at(-1)! - grid[0]!) * (base - 14);
  const every = Math.ceil(days.length / (narrow ? 4 : 7));
  const zero = grid[0]! <= 0 ? 0 : grid[0]!;
  return <section className="panel branch-chart">
    <div className="record-header"><h2>Revenue by branch over time</h2>
      <div className="cats" role="group" aria-label="Branches on the chart">{report.branches.map((branch) => <button type="button" className="secondary" key={branch.id}
        aria-pressed={!hidden.includes(branch.id)} disabled={active.length === 1 && active[0]!.id === branch.id}
        onClick={() => setHidden(hidden.includes(branch.id) ? hidden.filter((id) => id !== branch.id) : [...hidden, branch.id])}>
        <i style={{ background: color(branch.id) }} />{branch.name}</button>)}</div>
    </div>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Net sales by branch from ${shortDate(report.from)} to ${shortDate(report.to)}. ` +
      active.map((line) => `${line.name} ${pesos(line.values.reduce((sum, value) => sum + value, 0))}`).join(", ")}>
      {grid.map((value) => <g key={value}>
        <line x1={left} x2={width} y1={y(value)} y2={y(value)} className={value === zero ? "trend-base" : "trend-grid"} />
        <text x="0" y={y(value) + 4} className="trend-scale">{thousands(value)}</text></g>)}
      {days.map((day, index) => (days.length - 1 - index) % every === 0 &&
        <text key={day} className="trend-day" x={x(index)} y={height - 14} textAnchor={index === days.length - 1 ? "end" : "middle"}>{dayLabel(day, report.period)}</text>)}
      {active.map((line) => <g key={line.id} stroke={line.color} strokeWidth="2.6" fill="none">
        {line.values.length > 1 && <polyline points={line.values.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(" ")}
          strokeLinejoin="round" strokeLinecap="round" />}
        <circle cx={x(line.values.length - 1)} cy={y(line.values.at(-1)!)} r="4.5" fill="var(--surface)" />
      </g>)}
    </svg>
    <details><summary>View branch values</summary><ReportTable title="Branch net sales" headings={["Date", ...active.map((line) => line.name)]}
      rows={days.map((day, index) => [shortDate(day), ...active.map((line) => pesos(line.values[index]!))])} /></details>
  </section>;
}

function BranchPerformance({ rows, total, color }: { rows: BranchTotals[]; total: BranchTotals; color: (id: string) => string }) {
  const sorted = [...rows].sort((a, b) => b.net - a.net);
  const top = Math.max(1, ...rows.map((row) => row.net));
  const cells = (row: BranchTotals) => <>
    <td className="number">{quantity.format(row.sales)}</td>
    <td className="number">{row.sales ? pesos(Math.round(row.net / row.sales)) : "—"}</td>
    <td><Change now={row.net} before={row.previous.net} /></td>
  </>;
  return <section className="panel"><h2>Branch performance</h2>
    <div className="table-region" role="region" aria-label="Branch performance" tabIndex={0}><table>
      <thead><tr>{["Branch", "Revenue", "Share", "Sales", "Average sale", "Vs previous"].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{sorted.map((row) => <tr key={row.id}>
        <th scope="row"><i className="dot" style={{ background: color(row.id) }} />{row.name}</th>
        <td><b>{wholePesos.format(row.net / 100)}</b></td>
        <td className="share"><span aria-hidden="true"><i style={{ width: Math.max(0, 100 * row.net / top) + "%", background: color(row.id) }} /></span>
          {total.net > 0 ? Math.round(100 * row.net / total.net) + "%" : "—"}</td>
        {cells(row)}</tr>)}
        {rows.length > 1 && <tr><th scope="row">All branches</th><td><b>{wholePesos.format(total.net / 100)}</b></td>
          <td className="share">{total.net > 0 ? "100%" : "—"}</td>{cells(total)}</tr>}
      </tbody></table></div>
  </section>;
}

function breakdowns({ report }: { report: Analytics }) {
  const rows = (title: string) => report.tables.find((table) => table.title === title)?.rows ?? [];
  const categories = rows("Category performance").map((row) => [String(row[0]), Number(row[2])] as const);
  const top = Math.max(1, ...categories.map(([, net]) => net));
  const products = rows("Product performance").slice(0, 5);
  const tenders = rows("Payment mix").map((row) => [kindLabels[String(row[0])] ?? String(row[0]), Number(row[1])] as const).filter(([, net]) => net > 0);
  const collected = tenders.reduce((sum, [, net]) => sum + net, 0);
  const share = (net: number) => Math.round(100 * net / collected) + "%";
  const empty = <p className="muted">No activity this period.</p>;
  return {
    categories: <section className="panel"><h2>Revenue by category</h2>
      {!categories.length && empty}
      {categories.map(([name, net]) => <div className="bar-row" key={name}><span>{name}</span><b>{wholePesos.format(net / 100)}</b>
        <div><i style={{ width: Math.max(0, 100 * net / top) + "%" }} /></div></div>)}
    </section>,
    products: <section className="panel"><h2>Top products</h2>
      {!products.length && empty}
      <ul className="top-products">{products.map(([sku, name, , units, net]) => <li key={String(sku) + name}>
        <span><b>{name}</b><small>{quantity.format(Number(units))} sold{Number(units) > 0 && ` at ${pesos(Math.round(Number(net) / Number(units)))} on average`}</small></span>
        <b>{wholePesos.format(Number(net) / 100)}</b></li>)}</ul>
    </section>,
    tenders: <section className="panel"><h2>How customers pay</h2>
      {!tenders.length ? empty : <>
        <div className="tender-stack" role="img" aria-label={tenders.map(([name, net]) => `${name} ${share(net)}`).join(", ")}>
          {tenders.map(([name, net], index) => <i key={name} style={{ flex: net, background: tenderColors[index % tenderColors.length] }} />)}</div>
        <ul className="tender-list">{tenders.map(([name, net], index) => <li key={name}>
          <span><i className="dot" style={{ background: tenderColors[index % tenderColors.length] }} />{name}</span><span className="number">{share(net)}</span></li>)}</ul>
      </>}
    </section>,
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
  const color = (id: string) => branchColors[Math.max(0, props.session.branches.findIndex((branch) => branch.id === id)) % branchColors.length]!;
  useEffect(() => {
    if (!report) return;
    const where = report.branches.length === 1 ? "at " + report.branches[0]!.name
      : props.branchId || selected.length ? `across ${report.branches.length} branches` : "across all branches";
    const when = custom ? `${shortDate(report.from)} to ${shortDate(report.to)}` : "Last " + choices.find(([key]) => key === period)?.[1];
    props.setSubtitle(`Revenue and sales ${where} · ${when}`);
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
        ["Revenue", wholePesos.format(total.net / 100), total.net, total.previous.net],
        ["Sales", quantity.format(total.sales), total.sales, total.previous.sales],
        ["Average sale", total.sales ? pesos(average(total)) : "—", average(total), average(total.previous)],
        ["Eye exams", quantity.format(total.exams), total.exams, total.previous.exams],
      ] as const).map(([label, value, now, before]) => <div className="panel kpi" key={label}>
        <span>{label}</span><strong>{value}</strong><small><Change now={now} before={before} /></small></div>)}
      </div>
      {series && <BranchChart report={report} series={series} color={color} />}
      <div className="breakdowns wide">
        <BranchPerformance rows={report.comparison.branches} total={total} color={color} />{parts.categories}</div>
      <div className="breakdowns">{parts.products}{parts.tenders}</div>
      <p className="muted">Compared with {shortDate(report.comparison.from)} to {shortDate(report.comparison.to)}.</p>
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
        {series && <Trend title="Net collections by payment period"
          summary={`${pesos(series.rows.reduce((sum, row) => sum + Number(row[2]), 0))} over this period`}
          values={series.rows.map((row) => Number(row[2]))} />}
        {report.tables.map((table) => <ReportTable key={table.title} title={table.title} headings={table.headings} rows={table.rows.map((row) => row.map((value, column) =>
          value === null ? "—" : typeof value === "number" && table.money.includes(column) ? pesos(value)
            : table.title === "Payment mix" || column === 1 && table.title === "Open job aging snapshot" ? kindLabels[String(value)] ?? value : value))} />)}
      </details>
    </>}
  </>;
}
