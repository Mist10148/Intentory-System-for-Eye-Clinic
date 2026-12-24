import { useEffect, useState } from "react";
import { api, ApiError, query } from "./api";
import { TargetsTable, type TargetRow } from "./report-performance";
import { change, gridFor, pesos, quantity, reportFilters, ReportLink, ReportTable, thousands, useNarrow, wholePesos, type ReportContext } from "./reporting";
import { shortDate } from "./clinical-patients";
import type { ViewProps } from "./workspace";

type DashboardData = ReportContext & {
  metrics: Record<string, Record<string, number>>;
  today: string;
  branchesToday: { id: string; name: string; today: number; yesterday: number; low: number; open: number }[];
  salesActivity: boolean;
  trend: { day: string; net: number }[];
  pipeline: { kind: string; count: number }[];
  reorder: { productId: string; branchId: string; name: string; units: number }[];
  expired: { branchId: string; count: number }[];
  lateJobs: { id: string; branchId: string; reference: string; promisedOn: string; labAge: number | null; patient: string }[];
  monthlyTargets: { month: string; targets: TargetRow[] };
};

const maxAge = 5 * 60 * 1000;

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

function SalesTrend({ report, title }: { report: DashboardData; title: string }) {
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
        {points.length > 1 && <path className="trend-area" d={`M${points.join(" L")} L${right} ${base} L${left} ${base}Z`} />}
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
  const scopeName = !report ? "" : report.branches.length === 1 ? report.branches[0]!.name
    : props.branchId || params.has("compare") ? `${report.branches.length} branches` : "All branches";
  useEffect(() => {
    if (!report) return;
    const day = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
      .format(new Date(report.today + "T00:00:00Z")).replace(",", "");
    props.setSubtitle(`${scopeName} · ${day} · updated ${minutes < 1 ? "just now" : minutes === 1 ? "1 minute ago" : minutes + " minutes ago"}`);
  }, [report, minutes, scopeName]);
  const refresh = () => setRevision((value) => value + 1);
  const custom = Boolean(params.get("from") || params.get("to"));
  const period = new URLSearchParams(params);
  if (report) { period.set("from", report.from); period.set("to", report.to); }
  const todayScope = new URLSearchParams(period);
  if (report) {
    todayScope.set("kind","sales");
    todayScope.set("from",report.today);
    todayScope.set("to",report.today);
    todayScope.delete("period");
    if (!custom) todayScope.set("dashboardPreset", "true");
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
  const metric = (group: string, name: string) => report?.metrics[group]?.[name] ?? 0;
  const branchName = (id: string) => report?.branches.find((branch) => branch.id === id)?.name ?? "";
  const expired = report?.expired.reduce((sum, row) => sum + row.count, 0) ?? 0;
  const expiredList = "/patients?" + query({ branch: props.branchId || report?.expired[0]?.branchId || "", list: "expired" });
  const today = report?.branchesToday.reduce((sum, row) => sum + row.today, 0) ?? 0;
  const yesterday = report?.branchesToday.reduce((sum, row) => sum + row.yesterday, 0) ?? 0;
  type Notice = { key: string; tag: string; tone: string; text: string; where: string; to: string };
  const attention: Notice[] = !report ? [] : [
    ...report.reorder.map((row): Notice => ({ key: row.branchId + row.productId, tag: row.units <= 0 ? "Out of stock" : "Low stock",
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
    : "Sales, last 14 days";
  return <div className="dashboard">
    {loading && <p className="dashboard-state" role="status">{report ? "Refreshing dashboard…" : "Loading dashboard…"}</p>}
    {error && <p className="notice error dashboard-state" role="alert">{error} <button type="button" className="link"
      onClick={refresh}>Try again</button></p>}
    {report && <>
      {stale && <p className="dashboard-state" role="status">Stale snapshot. Showing values from the last successful read.{" "}
        <button type="button" className="link" disabled={loading} onClick={refresh}>Refresh</button></p>}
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
          <SalesTrend report={report} title={trendTitle} />
          <section className="panel progress"><h2>Orders in progress</h2>
            <div className="pipeline">{pipeline.map(({ kind, label, count }) =>
              <ReportLink key={kind} navigate={props.navigate} to={records("jobs",{status:kind})}><strong>{count}</strong>{label}</ReportLink>)}</div>
          </section>
        </div>
        <section className="panel dashboard-targets"><h2>Monthly targets</h2>
          <TargetsTable targets={report.monthlyTargets.targets} />
          <ReportLink navigate={props.navigate} to={"/performance?" + performanceScope}>View monthly performance</ReportLink>
        </section>
      </>}
    </>}
  </div>;
}
