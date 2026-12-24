import { useEffect, useState } from "react";
import { api, ApiError, query } from "./api";
import { TargetsTable, type TargetRow } from "./report-performance";
import { pesos, ReportContextLine, reportFilters, ReportLink, ReportTable, type ReportContext } from "./reporting";
import { shortDate } from "./clinical-patients";
import type { ViewProps } from "./workspace";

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
  expired: { branchId: string; count: number }[];
  lateJobs: { id: string; branchId: string; reference: string; promisedOn: string; labAge: number | null; patient: string }[];
  monthlyTargets: { month: string; targets: TargetRow[] };
};
type ItemPosition = { productId: string; branchId: string; sku: string; name: string; units: number };

const displayKey = "optical-dashboard-reduced";
const moreKey = "optical-dashboard-more";
const maxAge = 5 * 60 * 1000;
const quantity = new Intl.NumberFormat("en-PH");
const wholePesos = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 });
const thousands = (centavos: number) => Math.abs(centavos) < 100_000 ? quantity.format(Math.round(centavos / 100))
  : quantity.format(Math.round(centavos / 10_000) / 10) + "k";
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
  return { data, loading, error, minutes: data ? Math.max(0, Math.floor((now - Date.parse(data.asOf)) / 60_000)) : 0, stale: data && (loading || current?.error || now - Date.parse(data.asOf) >= maxAge) };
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

function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 700px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 700px)");
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

// Round gridlines that cover every value, about three steps apart.
function gridFor(values: number[]) {
  const low = Math.min(...values), high = Math.max(...values);
  const rough = Math.max(high - low, Math.abs(high) / 4, 10_000) / 3;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((part) => part * size).find((part) => part >= rough)!;
  const first = Math.floor(low / step) * step;
  const count = Math.max(1, Math.ceil(high / step) - first / step);
  return Array.from({ length: count + 1 }, (_, index) => first + index * step);
}

function SalesTrend({ report, reduced, title }: { report: DashboardData; reduced: boolean; title: string }) {
  const [showValues, setShowValues] = useState(false);
  const [selectedDay, setSelectedDay] = useState<number>();
  const narrow = useNarrow();
  const { trend } = report;
  const last = trend.length - 1;
  const index = Math.min(selectedDay ?? last, last);
  const selected = trend[index];
  const values = trend.map(({ net }) => net);
  const grid = gridFor(values.length ? values : [0]);
  const [width, height, left] = narrow ? [360, 200, 40] : [640, 230, 46];
  const right = width - 12, base = height - 40;
  const y = (value: number) => base - (value - grid[0]!) / (grid.at(-1)! - grid[0]!) * (base - 30);
  const x = (day: number) => last < 1 ? (left + right) / 2 : left + (right - left) * day / last;
  const points = values.map((value, day) => `${x(day).toFixed(1)} ${y(value).toFixed(1)}`);
  const label = selected && `${thousands(selected.net)} ${selected.day === report.today ? "so far today" : "on " + shortDate(selected.day).slice(0, 6)}`;
  const above = selected ? y(selected.net) > 48 : true;
  const anchor = x(index) > width * .7 ? "end" : x(index) < width * .3 ? "start" : "middle";
  return <section className="panel sales-trend">
    <h2>{title}</h2>
    {report.salesActivity ? <figure className="dashboard-trend">
      <svg viewBox={`0 0 ${width} ${height}`} role="img"
        aria-label={`Daily net sales from ${shortDate(report.from)} to ${shortDate(report.to)}, ${pesos(report.metrics.sales?.net ?? 0)} in total`}
        className={last > 0 ? "dashboard-trend-selectable" : undefined}
        onClick={last > 0 ? (event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const position = ((event.clientX - box.left) / box.width * width - left) / (right - left);
          setSelectedDay(Math.min(last, Math.max(0, Math.round(position * last))));
        } : undefined}>
        {grid.map((value) => <g key={value}><line x1={left} x2={width} y1={y(value)} y2={y(value)} className="trend-grid" />
          <text x="0" y={y(value) + 4} className="trend-scale">{thousands(value)}</text></g>)}
        {!reduced && points.length > 1 && <path className="dashboard-trend-detail trend-area" d={`M${points.join(" L")} L${right} ${base} L${left} ${base}Z`} />}
        {points.length > 1 && <path className="trend-line" d={"M" + points.join(" L")} />}
        {selected && <><circle className="trend-point" cx={x(index)} cy={y(selected.net)} r="6" />
          <text className="trend-label" textAnchor={anchor} x={x(index)} y={y(selected.net) + (above ? -14 : 26)}>{label}</text></>}
        <text className="trend-day" x={left} y={height - 12}>{shortDate(report.from).slice(0, 6)}</text>
        {last > 0 && <text className="trend-day" x={right} y={height - 12} textAnchor="end">{shortDate(report.to).slice(0, 6)}</text>}
      </svg>
    </figure> : <p>No sales or corrections posted in these dates.</p>}
    <details onToggle={(event) => setShowValues(event.currentTarget.open)}><summary>View daily values</summary>
      {showValues && <>
        {selected && report.salesActivity && <div className="dashboard-day">
          <p className="dashboard-day-value"><time dateTime={selected.day}>{selected.day}</time>
            <strong>{pesos(selected.net)}</strong></p>
          {last > 0 && <label>Inspect sales by day
            <input type="range" min={0} max={last} value={index}
              aria-valuetext={`${selected.day}, ${pesos(selected.net)}`}
              onChange={(event) => setSelectedDay(event.currentTarget.valueAsNumber)} />
          </label>}
        </div>}
        <ReportTable title="Sales by posting date" headings={["Date", "Net sales"]}
          rows={trend.map(({ day, net }) => [day, pesos(net)])} /></>}
    </details>
  </section>;
}

export function Dashboard({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const [revision, setRevision] = useState(0);
  const filters = reportFilters(props.branchId, params, "14d");
  const { data: report, loading, error, stale, minutes } = useDashboardReport(
    "/reports/dashboard?" + filters, props.token, props.revision + revision);
  const display = useDashboardDisplay();
  const [more, setMore] = useState(() => {
    try { return sessionStorage.getItem(moreKey) === "true"; } catch { return false; }
  });
  function toggleMore(open: boolean) {
    setMore(open);
    try { sessionStorage.setItem(moreKey, String(open)); } catch { /* Keep the current view choice. */ }
  }
  const scopeName = !report ? "" : report.branches.length === 1 ? report.branches[0]!.name
    : props.branchId || params.has("compare") ? `${report.branches.length} branches` : "All branches";
  useEffect(() => {
    if (!report) return;
    const day = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
      .format(new Date(report.today + "T00:00:00Z")).replace(",", "");
    props.setSubtitle(`${scopeName} · ${day} · updated ${minutes < 1 ? "just now" : minutes === 1 ? "1 minute ago" : minutes + " minutes ago"}`);
  }, [report, minutes, scopeName]);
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
  const branchName = (id: string) => report?.branches.find((branch) => branch.id === id)?.name ?? "";
  const expired = report?.expired.reduce((sum, row) => sum + row.count, 0) ?? 0;
  const expiredList = "/patients?" + query({ branch: props.branchId || report?.expired[0]?.branchId || "", list: "expired" });
  const today = report?.branchesToday.reduce((sum, row) => sum + row.today, 0) ?? 0;
  const yesterday = report?.branchesToday.reduce((sum, row) => sum + row.yesterday, 0) ?? 0;
  const change = (now: number, before: number) => `${now >= before ? "Up" : "Down"} ${Math.round(Math.abs(now / before - 1) * 100)}%`;
  type Notice = { key: string; tag: string; tone: string; text: string; where: string; to: string };
  const attention: Notice[] = !report ? [] : [
    ...report.reorder.slice(0, 3).map((row): Notice => ({ key: row.branchId + row.productId, tag: row.units <= 0 ? "Out of stock" : "Low stock",
      tone: "low", text: `${row.name}: ${row.units <= 0 ? "none" : row.units + " left"}`, where: branchName(row.branchId),
      to: "/transfers?" + query({ branch: row.branchId, destination: row.branchId, draft: "yes", product: row.productId }) })),
    ...report.lateJobs.map((job): Notice => ({ key: job.id, tag: "Late", tone: "down",
      text: job.labAge ? `${job.reference} for ${job.patient} has been at the lab ${job.labAge} ${job.labAge === 1 ? "day" : "days"}`
        : `${job.reference} for ${job.patient} was due ${shortDate(job.promisedOn)}`,
      where: branchName(job.branchId), to: "/jobs?" + query({ branch: job.branchId, job: job.id }) })),
    ...[
      { key: "transfers", tag: "Transfer", tone: "down", count: metric("transfers", "discrepancies"), one: "transfer arrived with a difference", many: "transfers arrived with differences", where: "Transfers" },
      { key: "shifts", tag: "Shift", tone: "down", count: metric("shifts", "exceptions"), one: "cash difference needs a review", many: "cash differences need a review", where: "Closed shifts" },
    ].filter(({ count }) => count > 0).map(({ count, one, many, ...row }): Notice => ({ ...row, text: `${count} ${count === 1 ? one : many}`,
      to: records(row.key, { exception: true }) })),
    ...(metric("balances", "overdue") > 0 ? [{ key: "balances", tag: "Balance", tone: "low", where: "Balances",
      text: `${wholePesos.format(metric("balances", "overdue") / 100)} has been unpaid for over 30 days`, to: records("balances", { exception: true }) }] : []),
    ...(expired > 0 ? [{ key: "recall", tag: "Recall", tone: "neutral", where: "Patients", to: expiredList,
      text: `${quantity.format(expired)} ${expired === 1 ? "patient has an expired prescription" : "patients have expired prescriptions"}` }] : []),
    ...(metric("jobs", "ready") > 0 ? [{ key: "ready", tag: "Pickup", tone: "good", where: "Job orders", to: records("jobs", { status: "ready" }),
      text: metric("jobs", "ready") === 1 ? "1 finished order is waiting for its customer" : `${metric("jobs", "ready")} finished orders are waiting for customers` }] : []),
  ];
  const pipeline = [["reserved", "Ordered"], ["at_lab", "At lab"], ["ready", "Ready"]].map(([kind, label]) => ({
    kind: kind!, label: label!, count: report?.pipeline.find((row) => row.kind === kind)?.count ?? 0 }));
  const trendTitle = !report ? "" : custom ? "Sales, " + (report.from === report.to ? shortDate(report.from) : `${shortDate(report.from)} to ${shortDate(report.to)}`)
    : "Sales, " + (datePresets.find(([preset]) => preset === filters.get("period"))?.[1] ?? "last 12 months").toLowerCase();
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
    {error && <p className="notice error dashboard-state" role="alert">{error} <button type="button" className="link"
      onClick={() => setRevision((value) => value + 1)}>Try again</button></p>}
    {report && <>
      {stale && <p className="dashboard-state" role="status">Stale snapshot. Showing values from the last successful read.</p>}
      {report.branches.length === 0 ? <p>No branches are configured for this report.</p> : <>
        <div className="kpis">
          <ReportLink to={"/report-records?" + todayScope} navigate={props.navigate}>
            <span>Sales today</span><strong>{wholePesos.format(today / 100)}</strong>
            {yesterday > 0 ? <small className={today >= yesterday ? "badge" : "badge down"}>{change(today, yesterday)} on yesterday</small> : <small>No sales yesterday</small>}
          </ReportLink>
          <ReportLink to={records("jobs",{status:"open"})} navigate={props.navigate}><span>Open job orders</span>
            <strong>{metric("jobs","open")}</strong><small>{metric("jobs","ready")} ready for pickup</small></ReportLink>
          <ReportLink to={records("stock",{exception:true})} navigate={props.navigate}><span>Low-stock items</span>
            <strong>{metric("stock","low")}</strong><small>{report.branches.length === 1 ? "At this branch" : "Across " + scopeName.toLowerCase()}</small></ReportLink>
          <ReportLink to={expiredList} navigate={props.navigate}><span>Expired prescriptions</span>
            <strong>{quantity.format(expired)}</strong><small>Can be sent a reminder</small></ReportLink>
        </div>
        <div className="overview-row">
          <section className="panel"><h2>Branches today</h2>
            <div className="branch-table"><table><thead><tr><th>Branch</th><th>Sales</th><th>Vs yesterday</th><th>Low stock</th><th>Open orders</th></tr></thead>
              <tbody>{report.branchesToday.map((b) => <tr key={b.id}><td><b>{b.name}</b></td><td><b>{wholePesos.format(b.today / 100)}</b></td>
                <td>{b.yesterday > 0 ? <span className={b.today >= b.yesterday ? "badge" : "badge down"}>{change(b.today, b.yesterday)}</span> : "—"}</td>
                <td>{b.low}</td><td>{b.open}</td></tr>)}</tbody></table></div>
          </section>
          <section className="panel attention" aria-labelledby="dashboard-attention">
            <h2 id="dashboard-attention">Needs attention</h2>
            {attention.length === 0 ? <p className="muted">Nothing needs attention right now.</p> : <ul>{attention.map(({ key, tag, tone, text, where, to }) =>
              <li key={key}><ReportLink to={to} navigate={props.navigate}><span className={"badge " + tone}>{tag}</span>
                <span className="attention-text">{text}</span><small>{where}</small></ReportLink></li>)}</ul>}
          </section>
        </div>
        <div className="overview-row">
          <SalesTrend report={report} reduced={display.reduced} title={trendTitle} />
          <section className="panel progress"><h2>Orders in progress</h2>
            <div className="pipeline">{pipeline.map(({ kind, label, count }) =>
              <ReportLink key={kind} navigate={props.navigate} to={records("jobs",{status:kind})}><strong>{count}</strong>{label}</ReportLink>)}</div>
          </section>
        </div>
      </>}
    </>}
    <details className="dashboard-more" open={more} onToggle={(event) => toggleMore(event.currentTarget.open)}>
      <summary>Dates and more figures</summary>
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
      {report && report.branches.length > 0 && <>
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
    </details>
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
