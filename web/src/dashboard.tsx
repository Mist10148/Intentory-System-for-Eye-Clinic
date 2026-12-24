import { useEffect, useState } from "react";
import { api, ApiError } from "./api";
import { TargetsTable, type TargetRow } from "./report-performance";
import { pesos, ReportContextLine, reportFilters, ReportLink, ReportTable, type ReportContext } from "./reporting";
import type { ViewProps } from "./workspace";
import "./dashboard.css";

type DashboardData = ReportContext & {
  metrics: Record<string, Record<string, number>>;
  priorSales: number;
  today: string;
  branchesToday: { id: string; name: string; today: number; yesterday: number; low: number; open: number }[];
  salesActivity: boolean;
  trend: { day: string; net: number }[];
  pipeline: { kind: string; count: number }[];
  movement: Record<"issued" | "noIssues", ItemPosition[]>;
  reorder: (ItemPosition & { threshold: number })[];
  monthlyTargets: { month: string; targets: TargetRow[] };
};
type ItemPosition = { productId: string; branchId: string; sku: string; name: string; units: number };

const displayKey = "optical-dashboard-reduced";
const maxAge = 5 * 60 * 1000;
const quantity = new Intl.NumberFormat("en-PH");
const shortMoney = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", notation: "compact" });
const datePresets = [
  ["7d", "Last 7 days"], ["14d", "Last 14 days"], ["30d", "Last 30 days"],
] as const;
const stages = [
  ["reserved", "Reserved"], ["at_lab", "At lab"], ["ready", "Ready for pickup"],
  ["collected", "Collected"], ["cancelled", "Cancelled"],
];

function useDashboardDisplay() {
  const [preferred, setPreferred] = useState(() => {
    try { return localStorage.getItem(displayKey) === "true"; } catch { return false; }
  });
  const [automatic, setAutomatic] = useState(false);
  useEffect(() => {
    const media = ["(prefers-reduced-motion: reduce)", "(prefers-reduced-data: reduce)", "(forced-colors: active)"]
      .map((query) => window.matchMedia(query));
    const hints = navigator as Navigator & {
      deviceMemory?: number;
      connection?: EventTarget & { saveData?: boolean };
    };
    function update() {
      setAutomatic(media.some((query) => query.matches) || hints.connection?.saveData === true ||
        (hints.deviceMemory ?? Infinity) <= 4);
    }
    update();
    for (const query of media) query.addEventListener("change", update);
    hints.connection?.addEventListener("change", update);
    return () => {
      for (const query of media) query.removeEventListener("change", update);
      hints.connection?.removeEventListener("change", update);
    };
  }, []);
  return {
    preferred, automatic, reduced: preferred || automatic,
    select(reduced: boolean) {
      setPreferred(reduced);
      try { localStorage.setItem(displayKey, String(reduced)); } catch { /* Keep the current view choice. */ }
    },
  };
}

function useDashboardReport(path: string, token: string, revision: number) {
  const scope = JSON.stringify([token, path]);
  const [result, setResult] = useState<{ scope: string; revision: number; data?: DashboardData; error?: string }>();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const abort = new AbortController();
    api<DashboardData>(path, token, { signal: abort.signal }).then((data) => {
      if (!abort.signal.aborted) {
        setResult({ scope, revision, data });
        setNow(Date.now());
      }
    }, (error: Error) => {
      if (abort.signal.aborted) return;
      const recoverable = !(error instanceof ApiError) || error.status >= 500;
      setResult((previous) => ({
        scope, revision, error: error.message,
        data: recoverable && previous?.scope === scope ? previous.data : undefined,
      }));
    });
    return () => abort.abort();
  }, [path, token, scope, revision]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const current = result?.scope === scope ? result : undefined;
  const data = current?.data;
  const loading = current?.revision !== revision;
  const error = loading ? undefined : current.error;
  return { data, loading, error, stale: data && (loading || current?.error || now - Date.parse(data.asOf) >= maxAge) };
}

type Link = { label: string; to?: string; count: number };

function Breakdown({ rows, navigate }: { rows: Link[]; navigate: ViewProps["navigate"] }) {
  const max = Math.max(1, ...rows.map(({ count }) => count));
  return <ul className="dashboard-breakdown">{rows.map(({ label, count, to }) => <li key={to ?? label}>
    <div>{to ? <ReportLink to={to} navigate={navigate}>{label}</ReportLink> : <span>{label}</span>}
      <strong>{quantity.format(count)}</strong></div>
    <span className="dashboard-track" aria-hidden="true"><span style={{ width: `${100 * count / max}%` }} /></span>
  </li>)}</ul>;
}

function SalesTrend({ report, reduced }: { report: DashboardData; reduced: boolean }) {
  const [showValues, setShowValues] = useState(false);
  const [selectedDay, setSelectedDay] = useState<number>();
  const { trend } = report;
  const last = trend.length - 1;
  const index = Math.min(selectedDay ?? last, last);
  const selected = trend[index];
  const values = trend.map(({ net }) => net);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const y = (value: number) => max === min ? 56 : 104 - 96 * (value - min) / (max - min);
  const x = (index: number) => last === 0 ? 300 : 4 + 592 * index / last;
  const points = values.map((value, index) => `${x(index)},${y(value)}`).join(" ");
  return <section className="dashboard-panel">
    <h2>Daily net sales</h2>
    {report.salesActivity ? <figure className="dashboard-trend">
      <figcaption>{pesos(report.metrics.sales?.net ?? 0)} total for the selected dates</figcaption>
      <div className="dashboard-plot">
        <div className="dashboard-scale" aria-hidden="true">
          <span>{shortMoney.format(max / 100)}</span>
          {min !== max && <span>{shortMoney.format(min / 100)}</span>}
        </div>
        <svg viewBox="0 0 600 112" preserveAspectRatio="none" aria-hidden="true" focusable="false"
          className={last > 0 ? "dashboard-trend-selectable" : undefined}
          onClick={last > 0 ? (event) => {
            const { left, width } = event.currentTarget.getBoundingClientRect();
            const position = ((event.clientX - left) / width * 600 - 4) / 592;
            setSelectedDay(Math.min(last, Math.max(0, Math.round(position * last))));
          } : undefined}>
          {last > 0 && <rect width="600" height="112" fill="transparent" />}
          {!reduced && <g className="dashboard-trend-detail">
            <path d={`M4 ${y((max + min) / 2)} H596`} stroke="currentColor" opacity=".23" />
            {trend.length > 1 && <polygon points={`${points} 596,${y(0)} 4,${y(0)}`} fill="currentColor" opacity=".12" />}
          </g>}
          <path d={`M4 ${y(0)} H596`} stroke="currentColor" opacity=".5" />
          {trend.length === 1
            ? <path d={`M292 ${y(values[0]!)} H308`} stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" />
            : <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
          {last > 0 && selected && <g className="dashboard-trend-marker" transform={`translate(${x(index)},0)`}>
            <path d="M0 4 V108" stroke="currentColor" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
            <path d={`M-4 ${y(selected.net)} H4`} stroke="currentColor" strokeWidth="4" vectorEffect="non-scaling-stroke" />
          </g>}
        </svg>
        <div className="dashboard-axis" aria-hidden="true"><span>{report.from}</span>{report.from !== report.to && <span>{report.to}</span>}</div>
      </div>
      {selected && <div className="dashboard-day">
        <p className="dashboard-day-value"><time dateTime={selected.day}>{selected.day}</time>
          <strong>{pesos(selected.net)}</strong></p>
        {last > 0 && <label>Inspect sales by day
          <input type="range" min={0} max={last} value={index}
            aria-valuetext={`${selected.day}, ${pesos(selected.net)}`}
            onChange={(event) => setSelectedDay(event.currentTarget.valueAsNumber)} />
        </label>}
      </div>}
    </figure> : <p>No sales or corrections posted in these dates.</p>}
    <details onToggle={(event) => setShowValues(event.currentTarget.open)}><summary>View daily values</summary>
      {showValues && <ReportTable title="Sales by posting date" headings={["Date", "Net sales"]}
        rows={trend.map(({ day, net }) => [day, pesos(net)])} />}
    </details>
  </section>;
}

export function Dashboard({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const [revision, setRevision] = useState(0);
  const filters = reportFilters(props.branchId, params, "14d");
  const { data: report, loading, error, stale } = useDashboardReport(
    "/reports/dashboard?" + filters, props.token, props.revision + revision);
  const display = useDashboardDisplay();
  const custom = Boolean(params.get("from") || params.get("to"));
  const period = new URLSearchParams(params);
  if (report) { period.set("from", report.from); period.set("to", report.to); }
  const todayScope = new URLSearchParams(period);
  if (report) {
    todayScope.set("kind","sales");
    todayScope.set("from",report.today);
    todayScope.set("to",report.today);
    todayScope.delete("period");
  }
  const recordScope = new URLSearchParams(period);
  if (!custom) recordScope.set("dashboardPreset", "true");
  const performanceScope = new URLSearchParams();
  if (report) performanceScope.set("month", report.monthlyTargets.month);
  if (props.branchId) performanceScope.set("branch", props.branchId);
  else for (const id of params.getAll("compare")) performanceScope.append("compare", id);
  function records(kind: string, options: { exception?: boolean; status?: string } = {}) {
    const next = new URLSearchParams(recordScope);
    next.set("kind", kind);
    if (options.exception) next.set("exception", "true");
    if (options.status) next.set("status", options.status);
    return "/report-records?" + next;
  }
  function stockRecord(row: ItemPosition) {
    const next = new URLSearchParams(recordScope);
    next.set("kind", "stock");
    next.set("positionBranch", row.branchId);
    next.set("record", row.productId);
    return "/report-records?" + next;
  }
  function itemLabel(row: ItemPosition) {
    const branch = report?.branches.find(({ id }) => id === row.branchId)?.name;
    return `${row.name} · ${row.sku} · ${branch}`;
  }
  const metric = (group: string, name: string) => report?.metrics[group]?.[name] ?? 0;
  const attention = [
    { kind: "jobs", title: "Late jobs", value: metric("jobs", "late"), destination: "View jobs", priority: true },
    { kind: "transfers", title: "Transfer discrepancies", value: metric("transfers", "discrepancies"),
      destination: "View transfers", priority: true },
    { kind: "stock", title: "Low-stock positions", value: metric("stock", "low"), destination: "View stock" },
    { kind: "balances", title: "Overdue balances", value: metric("balances", "overdue"), destination: "View balances" },
    { kind: "shifts", title: "Unreviewed variances", value: metric("shifts", "exceptions"), destination: "View shifts" },
  ].filter(({ value }) => value !== 0);
  const currentMetrics = [
    { kind: "stock", label: "Stock available", value: quantity.format(metric("stock", "available")),
      note: `${quantity.format(metric("stock", "units"))} on hand · ${quantity.format(metric("stock", "reserved"))} reserved` },
    { kind: "jobs", label: "Open optical jobs", value: quantity.format(metric("jobs", "open")), status: "open",
      note: `${metric("jobs", "ready")} ready · ${metric("jobs", "late")} late` },
    { kind: "transfers", label: "Pending transfers", value: quantity.format(metric("transfers", "pending")),
      note: `${quantity.format(metric("transfers", "units"))} units in transit` },
    { kind: "purchasing", label: "Open purchase orders", value: quantity.format(metric("purchasing", "open")),
      note: `${quantity.format(metric("purchasing", "units"))} units still due` },
    { kind: "balances", label: "Outstanding balances", value: pesos(metric("balances", "due")),
      note: `${pesos(metric("balances", "overdue"))} overdue · ${pesos(Math.abs(metric("balances", "credit")))} credit` },
  ];
  const periodMetrics = [
    { kind: "sales", label: "Net sales", value: pesos(metric("sales", "net")),
      note: `${metric("sales", "count")} sales · ${pesos(metric("sales", "net") - (report?.priorSales ?? 0))} change vs prior period` },
    { kind: "collections", label: "Net collections", value: pesos(metric("collections", "net")), note: "Payments less posted refunds" },
    { kind: "shifts", label: "Closed shifts", value: quantity.format(metric("shifts", "closed")),
      note: `${metric("shifts", "exceptions")} variances to review` },
  ];
  return <div className="dashboard" data-display={display.reduced ? "reduced" : "standard"}>
    {loading && <p className="dashboard-state" role="status">{report ? "Refreshing dashboard…" : "Loading dashboard…"}</p>}
    {error && <p className="notice error dashboard-state" role="alert">{error} Select Refresh to retry.</p>}
    {report && <>

      {stale && <p className="dashboard-state" role="status">Stale snapshot. Showing values from the last successful read.</p>}
      {report.branches.length === 0 ? <p>No branches are configured for this report.</p> : <>
        <div className="kpis">
          <ReportLink to={"/report-records?" + todayScope} navigate={props.navigate}>
            <span>Sales today</span><strong>{pesos(report.branchesToday.reduce((n,b) => n+b.today,0))}</strong><small>Posted net sales</small>
          </ReportLink>
          <ReportLink to={records("jobs",{status:"open"})} navigate={props.navigate}><span>Open job orders</span>
            <strong>{metric("jobs","open")}</strong><small>{metric("jobs","ready")} ready for pickup</small></ReportLink>
          <ReportLink to={records("stock",{exception:true})} navigate={props.navigate}><span>Low-stock items</span>
            <strong>{metric("stock","low")}</strong><small>At or below reorder</small></ReportLink>
          <ReportLink to={records("balances")} navigate={props.navigate}><span>Balances due</span>
            <strong>{pesos(metric("balances","due"))}</strong><small>Outstanding payments</small></ReportLink>
        </div>
        <div className="overview-row">
          <section className="panel"><h2>Branches today</h2>
            <div className="branch-table"><table><thead><tr><th>Branch</th><th>Sales</th><th>Vs yesterday</th><th>Low stock</th><th>Open orders</th></tr></thead>
              <tbody>{report.branchesToday.map((b) => <tr key={b.id}><td><b>{b.name}</b></td><td>{pesos(b.today)}</td>
                <td>{b.yesterday > 0 ? <span className={b.today >= b.yesterday ? "badge" : "badge down"}>
                  {b.today >= b.yesterday ? "Up" : "Down"} {Math.round(Math.abs(b.today/b.yesterday-1)*100)}%</span> : "—"}</td>
                <td>{b.low}</td><td>{b.open}</td></tr>)}</tbody></table></div>
          </section>
        <section className="dashboard-attention" aria-labelledby="dashboard-attention">
          <h2 id="dashboard-attention">Needs attention</h2>
          {attention.length === 0 ? <p>No exceptions in this report.</p> : <ul>{attention.map(({ kind, title, value, destination, priority }) =>
            <li key={kind}><ReportLink to={records(kind, { exception: true })} navigate={props.navigate}>
              <span>{title}{priority && <small>Needs action</small>}</span>
              <strong>{kind === "balances" ? pesos(value) : quantity.format(value)}</strong>
              <span className="dashboard-attention-destination">{destination} <span aria-hidden="true">→</span></span>
            </ReportLink></li>)}</ul>}
          {report.reorder.slice(0,4).map(row=><div className="attention-row" key={row.branchId+row.productId}>
            <span className="badge low">{row.units ? "Low stock" : "Out of stock"}</span>
            {row.name} · {row.units} left
            <div>{report.branches.find(b=>b.id===row.branchId)?.name}</div>
          </div>)}
        </section>
        </div>
        <div className="overview-row">
          <SalesTrend report={report} reduced={display.reduced} />
          <section className="panel"><h2>Job orders</h2>
            <div className="pipeline">{stages.slice(0,3).map(([kind,label]) =>
              <ReportLink key={kind} navigate={props.navigate} to={records("jobs",{status:kind})}>
                <strong>{report.pipeline.find((row) => row.kind === kind)?.count ?? 0}</strong>{label}
              </ReportLink>)}</div>
          </section>
        </div>
        <ReportContextLine report={report} />
        <section aria-labelledby="dashboard-operations">
          <h2 id="dashboard-operations">Current snapshot</h2>
          <ul className="dashboard-metrics">{currentMetrics.map(metricLink)}</ul>
          <div className="dashboard-panels">
            <section className="dashboard-panel"><h2>Stock health</h2>
              <p>Branch and SKU positions against their reorder points.</p>
              <Breakdown navigate={props.navigate} rows={[
                { label: "Out of stock", count: metric("stock", "out") },
                { label: "Low with stock", count: metric("stock", "low") - metric("stock", "out") },
                { label: "Above reorder", count: metric("stock", "healthy") },
              ]} />
            </section>
            <section className="dashboard-panel"><h2>Reorder queue</h2>
              {report.reorder.length === 0 ? <p>No positions at or below reorder.</p> :
                <ul className="dashboard-breakdown">{report.reorder.map((row) =>
                  <li key={row.branchId + row.productId}><div>
                    <ReportLink to={stockRecord(row)} navigate={props.navigate}>{itemLabel(row)}</ReportLink>
                    <span><strong>{quantity.format(row.units)}</strong> available · {quantity.format(row.threshold)} reorder point</span>
                  </div></li>)}</ul>}
              <ReportLink to={records("stock", { exception: true })} navigate={props.navigate}>View all low positions</ReportLink>
            </section>
            <section className="dashboard-panel"><h2>Transfer status</h2>
              <Breakdown navigate={props.navigate} rows={[
                { label: "Draft", count: metric("transfers", "drafts"), to: records("transfers", { status: "draft" }) },
                { label: "In transit", count: metric("transfers", "dispatched"), to: records("transfers", { status: "in_transit" }) },
              ]} />
            </section>
            <section className="dashboard-panel"><h2>Job progression</h2>
              <Breakdown navigate={props.navigate} rows={stages.map(([kind, label]) => ({
                label, count: report.pipeline.find((row) => row.kind === kind)?.count ?? 0,
                to: records("jobs", { status: kind }),
              }))} />
            </section>
          </div>
        </section>
        <section aria-labelledby="dashboard-movement">
          <h2 id="dashboard-movement">Item movement</h2>
          <div className="dashboard-panels">
            {movementPanel("issued", "Most issued", "Posted units from retail sales and collected jobs.", "No customer issues in these dates.")}
            {movementPanel("noIssues", "Stock with zero issues",
              "Available now, with no customer issues during these dates. Recent receipts can appear here.",
              "No available positions with zero issues in these dates.")}
          </div>
        </section>
        <section aria-labelledby="dashboard-finances">
          <h2 id="dashboard-finances">Selected dates</h2>
          <ul className="dashboard-metrics">{periodMetrics.map(metricLink)}</ul>

          <ReportLink to={"/analytics?" + period}
            navigate={props.navigate}>Compare branches in Analytics</ReportLink>
        </section>
        <section className="dashboard-panel"><h2>Monthly targets</h2>
          <p>Current Manila month · {report.monthlyTargets.month}</p>
          <TargetsTable targets={report.monthlyTargets.targets} />
          <ReportLink navigate={props.navigate} to={"/performance?" + performanceScope}>View monthly performance</ReportLink>
        </section>
      </>}
    </>}
    <div className="dashboard-toolbar">
      <div className="dashboard-presets" role="group" aria-label="Date presets">
        {datePresets.map(([preset, label]) => {
          const active = !custom && filters.get("period") === preset;
          return <button key={preset} type="button" className={active ? "" : "secondary"}
            aria-pressed={active} onClick={() => {
              if (active) return;
              const next = new URLSearchParams(params);
              next.delete("from");
              next.delete("to");
              next.set("period", preset);
              props.navigate("/dashboard?" + next);
            }}>{label}</button>;
        })}
      </div>
      <form className="report-filters" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const next = new URLSearchParams(params);
        for (const key of ["from", "to"]) {
          const value = String(form.get(key) ?? "");
          if (value) next.set(key, value); else next.delete(key);
        }
        props.navigate("/dashboard" + (next.size ? "?" + next : ""));
      }}>
        <label>From<input type="date" name="from" defaultValue={params.get("from") ?? ""} /></label>
        <label>Through<input type="date" name="to" defaultValue={params.get("to") ?? ""} /></label>
        <button>Apply dates</button>
        <button type="button" className="secondary" aria-label="Refresh dashboard"
          onClick={() => setRevision((value) => value + 1)}>Refresh</button>
      </form>
      <label>Display<select aria-label="Display" value={display.preferred ? "reduced" : "auto"}
        onChange={(event) => display.select(event.target.value === "reduced")}>
        <option value="auto">{display.automatic ? "Automatic (reduced)" : "Automatic"}</option>
        <option value="reduced">Reduced</option>
      </select></label>
    </div>
  </div>;

  function movementPanel(group: keyof DashboardData["movement"], title: string, description: string, empty: string) {
    const rows = report?.movement[group] ?? [];
    return <section className="dashboard-panel">
      <h3>{title}</h3><p>{description}</p>
      {rows.length === 0 ? <p>{empty}</p> : <Breakdown navigate={props.navigate} rows={rows.map((row) => ({
        label: itemLabel(row), count: row.units, to: stockRecord(row),
      }))} />}
    </section>;
  }

  function metricLink({ kind, label, value, status, note }: typeof currentMetrics[number]) {
    return <li key={kind} className="dashboard-metric">
      <ReportLink to={records(kind, { status })} navigate={props.navigate}>
        <span className="dashboard-metric-label">{label}</span>
        <strong>{value}</strong>
        <span className="dashboard-metric-note">{note}</span>
      </ReportLink>
    </li>;
  }
}
