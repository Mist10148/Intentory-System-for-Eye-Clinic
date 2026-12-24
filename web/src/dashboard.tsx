import { useEffect, useState } from "react";
import { api, ApiError, query } from "./api";
import { Bars, branchColor, Delta, LineChart, Spark, Stack, Track } from "./charts";
import { TargetList, type TargetRow } from "./report-performance";
import { pesos, quantity, reportFilters, ReportLink, ReportTable, wholePesos, type ReportContext } from "./reporting";
import type { useDisplay } from "./theme";
import { shortDate } from "./clinical-patients";
import type { ViewProps } from "./workspace";

type DashboardData = ReportContext & {
  metrics: Record<string, Record<string, number>>;
  today: string;
  branchesToday: { id: string; name: string; today: number; yesterday: number; yesterdayByNow: number; low: number; open: number }[];
  salesActivity: boolean;
  trend: { day: string; net: number; beforeDay: string; before: number }[];
  pipeline: { kind: string; count: number; late: number }[];
  movement: Record<"issued" | "noIssues", ItemPosition[]>;
  reorder: (ItemPosition & { threshold: number })[];
  expired: { branchId: string; count: number }[];
  lateJobs: { id: string; branchId: string; reference: string; promisedOn: string; labAge: number | null; patient: string }[];
  monthlyTargets: { month: string; targets: TargetRow[] };
};

type ItemPosition = { productId: string; branchId: string; sku: string; name: string; units: number };

const moreKey = "optical-dashboard-more";
const presets = [["7d", "7 days"], ["14d", "14 days"], ["30d", "30 days"]] as const;
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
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
  const { trend } = report;
  const net = report.metrics.sales?.net ?? 0;
  const span = trend.length === 1 ? "Day before" : `${trend.length} days before`;
  return <section className="panel sales-trend">
    <h2>{title}</h2>
    {report.salesActivity ? <LineChart inspect="Inspect sales by day" unfinished={report.to === report.today ? "so far today" : undefined}
      title={`Daily net sales from ${shortDate(report.from)} to ${shortDate(report.to)}, ${pesos(net)} in total`}
      moments={trend.map(({ day }) => ({ key: day, label: weekday.format(new Date(day + "T00:00:00Z")) + " " + shortDate(day), short: shortDate(day).slice(0, 6) }))}
      lines={[{ name: "Net sales", values: trend.map((row) => row.net) },
        { name: span, tone: "before", values: trend.map((row) => row.before), labels: trend.map((row) => shortDate(row.beforeDay)) }]} />
      : <p>No sales or corrections posted in these dates.</p>}
    <details onToggle={(event) => setShowValues(event.currentTarget.open)}><summary>View daily values</summary>
      {showValues && <ReportTable title="Sales by posting date" headings={["Date", "Net sales", "Compared with", "Net sales then"]}
        rows={trend.map((row) => [shortDate(row.day), pesos(row.net), shortDate(row.beforeDay), pesos(row.before)])} />}
    </details>
  </section>;
}

// Below the first view and closed until the owner opens it.
function MoreFigures({ report, records, recordScope, custom, preset, display, params, navigate }: {
  report: DashboardData; records: (kind: string, options?: { exception?: boolean; status?: string }) => string; recordScope: URLSearchParams;
  custom: boolean; preset: string; display: ReturnType<typeof useDisplay>; params: URLSearchParams; navigate: ViewProps["navigate"];
}) {
  const metric = (group: string, name: string) => report.metrics[group]?.[name] ?? 0;
  const count = (group: string, name: string) => quantity.format(metric(group, name));
  const branch = (id: string) => report.branches.find((item) => item.id === id)?.name ?? "";
  const before = report.trend.reduce((sum, row) => sum + row.before, 0);
  const days = report.trend.length === 1 ? "this day" : `these ${report.trend.length} days`;
  const range = report.from === report.to ? shortDate(report.from) : `${shortDate(report.from)} to ${shortDate(report.to)}`;
  const stockRecord = (row: ItemPosition) => {
    const next = new URLSearchParams(recordScope);
    next.set("kind", "stock");
    next.set("positionBranch", row.branchId);
    next.set("record", row.productId);
    return "/report-records?" + next;
  };
  const card = (label: string, value: string, note: React.ReactNode, to: string) => <ReportLink key={label} to={to} navigate={navigate}>
    <span>{label}</span><strong>{value}</strong><small>{note}</small></ReportLink>;
  const most = Math.max(1, ...report.reorder.map((row) => Math.max(row.threshold, row.units))) * 1.15;
  const out = metric("stock", "out"), low = metric("stock", "low") - out, healthy = metric("stock", "healthy");
  return <div className="more-body">
    <div className="date-choices">
      <div className="segmented" role="group" aria-label="Dates">{presets.map(([key, label]) =>
        <button key={key} type="button" aria-pressed={!custom && preset === key} onClick={() => {
          const next = new URLSearchParams(params);
          next.delete("from");
          next.delete("to");
          next.set("period", key);
          navigate("/dashboard?" + next);
        }}>{label}</button>)}</div>
      <form className="report-filters" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const next = new URLSearchParams(params);
        for (const key of ["from", "to"]) {
          const value = String(form.get(key) ?? "");
          if (value) next.set(key, value); else next.delete(key);
        }
        navigate("/dashboard" + (next.size ? "?" + next : ""));
      }}>
        <label>From<input type="date" name="from" max={report.today} defaultValue={custom ? report.from : ""} /></label>
        <label>To<input type="date" name="to" max={report.today} defaultValue={custom ? report.to : ""} /></label>
        <button className="secondary">Show these dates</button>
      </form>
      <div className="display-choice"><span id="display-label">Display</span>
        <div className="segmented" role="group" aria-labelledby="display-label">
          <button type="button" aria-pressed={!display.reduced} onClick={() => display.choose(false)}>Automatic</button>
          <button type="button" aria-pressed={display.reduced} onClick={() => display.choose(true)}>Reduced</button></div>
        {!display.reduced && display.automatic && <small>Reduced now, to suit this device</small>}</div>
    </div>
    <section aria-labelledby="more-period"><h2 id="more-period">In {days}</h2><p className="muted">{range}, Manila time</p>
      <div className="figure-row">
        {card("Net sales", pesos(metric("sales", "net")), before > 0 ? <><Delta now={metric("sales", "net")} before={before} /> from {pesos(before)} just before</>
          : "No sales in the period just before", records("sales"))}
        {card("Net collections", pesos(metric("collections", "net")), "Payments after refunds", records("collections"))}
        {card("Closed shifts", count("shifts", "closed"), `${count("shifts", "exceptions")} cash ${metric("shifts", "exceptions") === 1 ? "difference" : "differences"} to review`, records("shifts"))}
      </div></section>
    <section aria-labelledby="more-now"><h2 id="more-now">Right now</h2>
      <div className="figure-row">
        {card("Stock available", count("stock", "available"), `${count("stock", "units")} on hand, ${count("stock", "reserved")} reserved`, records("stock"))}
        {card("Open optical jobs", count("jobs", "open"), `${count("jobs", "ready")} ready, ${count("jobs", "late")} late`, records("jobs", { status: "open" }))}
        {card("Pending transfers", count("transfers", "pending"), `${count("transfers", "units")} units on the way`, records("transfers"))}
        {card("Open purchase orders", count("purchasing", "open"), `${count("purchasing", "units")} units still due`, records("purchasing"))}
        {card("Outstanding balances", pesos(metric("balances", "due")),
          `${pesos(metric("balances", "overdue"))} over 30 days, ${pesos(metric("balances", "credit"))} credit`, records("balances"))}
      </div></section>
    <div className="card-pair two">
      <section className="panel"><h2>Stock health</h2><p className="muted">{quantity.format(out + low + healthy)} branch and item positions</p>
        <Stack empty="No stock positions yet." parts={[
          { key: "out", name: "Out of stock", value: out, text: quantity.format(out), color: "var(--late-bar)" },
          { key: "low", name: "Low, some left", value: low, text: quantity.format(low), color: "var(--low-bar)" },
          { key: "ok", name: "Above reorder point", value: healthy, text: quantity.format(healthy), color: "var(--good-bar)" }]} />
        <h2 className="second">Transfer status</h2>
        <ul className="legend">{([["Drafts not sent", "drafts", { status: "draft" }], ["On the way", "dispatched", { status: "in_transit" }],
          ["Arrived with a difference", "discrepancies", { exception: true }]] as const).map(([label, key, options]) =>
          <li key={key}><ReportLink to={records("transfers", options)} navigate={navigate}>{label}</ReportLink><b>{count("transfers", key)}</b></li>)}</ul>
      </section>
      <section className="panel"><h2>Reorder queue</h2><p className="muted">Available units. The mark is the reorder point.</p>
        {report.reorder.length === 0 ? <p>Nothing is at or below its reorder point.</p> : <ul className="levels">{report.reorder.map((row) =>
          <li key={row.branchId + row.productId}><span><ReportLink to={stockRecord(row)} navigate={navigate}>{row.name}</ReportLink><small>{branch(row.branchId)}</small></span>
            <Track value={row.units} max={most} marker={row.threshold} tone={row.units <= 0 ? "late" : "low"} />
            <span className="level-text"><b>{quantity.format(row.units)}</b> of {quantity.format(row.threshold)}</span></li>)}</ul>}
        <ReportLink to={records("stock", { exception: true })} navigate={navigate}>View all low positions</ReportLink>
      </section>
      <section className="panel"><h2>Most issued to customers</h2><p className="muted">Units from sales and collected jobs, {range}</p>
        <Bars navigate={navigate} empty="No customer issues in these dates." rows={report.movement.issued.map((row) => ({ key: row.branchId + row.productId,
          name: row.name, note: branch(row.branchId), value: row.units, text: quantity.format(row.units), to: stockRecord(row) }))} />
      </section>
      <section className="panel"><h2>In stock, none issued</h2><p className="muted">No customer issues in {days}. A recent delivery can appear here.</p>
        {report.movement.noIssues.length === 0 ? <p>Every available item was issued in these dates.</p> : <ul className="legend">{report.movement.noIssues.map((row) =>
          <li key={row.branchId + row.productId}><span className="item-name"><ReportLink to={stockRecord(row)} navigate={navigate}>{row.name}</ReportLink>
            <small>{branch(row.branchId)}</small></span><b>{quantity.format(row.units)} available</b></li>)}</ul>}
      </section>
    </div>
    <ReportLink to={"/analytics?" + (() => { const next = new URLSearchParams(params); next.set("from", report.from); next.set("to", report.to); return next; })()}
      navigate={navigate}>Compare branches in Analytics</ReportLink>
  </div>;
}

export function Dashboard({ params, display, ...props }: ViewProps & { params: URLSearchParams; display: ReturnType<typeof useDisplay> }) {
  const [revision, setRevision] = useState(0);
  const filters = reportFilters(props.branchId, params, "14d");
  const { data: report, loading, error, stale, minutes } = useDashboardReport(
    "/reports/dashboard?" + filters, props.token, props.revision + revision);
  const [more, setMore] = useState(() => {
    try { return sessionStorage.getItem(moreKey) === "true"; } catch { return false; }
  });
  const scopeName = !report ? "" : report.branches.length === 1 ? report.branches[0]!.name
    : props.branchId || params.has("compare") ? `${report.branches.length} branches` : "All branches";
  useEffect(() => {
    if (!report) return;
    const day = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
      .format(new Date(report.today + "T00:00:00Z")).replace(",", "");
    props.setSubtitle(`${scopeName}, ${day}. Updated ${minutes < 1 ? "just now" : minutes === 1 ? "1 minute ago" : minutes + " minutes ago"}.`);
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
  const byNow = report?.branchesToday.reduce((sum, row) => sum + row.yesterdayByNow, 0) ?? 0;
  const topSales = Math.max(1, ...report?.branchesToday.flatMap((row) => [row.today, row.yesterdayByNow]) ?? []);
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
  const pipeline = ([["reserved", "Ordered"], ["at_lab", "At the lab"], ["ready", "Ready for pickup"]] as const).map(([kind, label]) => ({
    kind, label, count: 0, late: 0, ...report?.pipeline.find((row) => row.kind === kind) }));
  const trendTitle = !report ? "" : custom ? "Sales, " + (report.from === report.to ? shortDate(report.from) : `${shortDate(report.from)} to ${shortDate(report.to)}`)
    : "Sales, last " + (presets.find(([key]) => key === filters.get("period"))?.[1] ?? "12 months");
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
            <small>{byNow > 0 ? <><Delta now={today} before={byNow} /> against this time yesterday</> : "No sales by this time yesterday"}</small>
            <small>All of yesterday: {wholePesos.format(yesterday / 100)}</small>
            {!custom && filters.get("period") !== "12m" && <Spark values={report.trend.map((row) => row.net)} />}
          </ReportLink>
          <ReportLink to={records("jobs",{status:"open"})} navigate={props.navigate}><span>Open job orders</span>
            <strong>{metric("jobs","open")}</strong><small>{metric("jobs","ready")} ready for pickup, {metric("jobs","late")} late</small></ReportLink>
          <ReportLink to={records("stock",{exception:true})} navigate={props.navigate}><span>Low-stock items</span>
            <strong>{metric("stock","low")}</strong><small>{metric("stock","out")} out of stock</small></ReportLink>
          <ReportLink to={expiredList} navigate={props.navigate}><span>Expired prescriptions</span>
            <strong>{quantity.format(expired)}</strong><small>Can be sent a reminder</small></ReportLink>
        </div>
        <div className="overview">
          <section className="panel branches-today"><h2>Branches today</h2>
            <table className="fold-table"><thead><tr><th scope="col">Branch</th><th scope="col">Sales so far</th><th scope="col">This time yesterday</th>
              <th scope="col" className="number">Low stock</th><th scope="col" className="number">Open orders</th></tr></thead>
              <tbody>{report.branchesToday.map((row) => <tr key={row.id}><th scope="row"><i className="dot" style={{ background: branchColor(props.session.branches, row.id) }} />{row.name}</th>
                <td className="wide-cell"><span className="meter"><b>{wholePesos.format(row.today / 100)}</b>
                  <Track value={row.today} max={topSales} marker={row.yesterdayByNow} color={branchColor(props.session.branches, row.id)} /></span></td>
                <td>{row.yesterdayByNow > 0 ? <Delta now={row.today} before={row.yesterdayByNow} /> : <span className="muted">No sales by then</span>}</td>
                <td className="number" data-label="Low stock">{row.low}</td><td className="number" data-label="Open orders">{row.open}</td></tr>)}</tbody></table>
            <p className="chart-key"><u />Sales by this time yesterday</p>
          </section>
          <section className="panel attention" aria-labelledby="dashboard-attention">
            <h2 id="dashboard-attention">Needs attention{attention.length > 0 && <span className="count">{attention.length}</span>}</h2>
            {attention.length === 0 ? <p className="muted">Nothing needs attention right now.</p> : <ul>{attention.map(({ key, tag, tone, text, where, to }) =>
              <li key={key}><ReportLink to={to} navigate={props.navigate}><span className={"badge " + tone}>{tag}</span>
                <span className="attention-text">{text}</span><small>{where}</small></ReportLink></li>)}</ul>}
          </section>
          <SalesTrend report={report} title={trendTitle} />
          <section className="panel progress"><h2>Orders in progress</h2>
            <div className="pipeline">{pipeline.map(({ kind, label, count, late }) =>
              <ReportLink key={kind} navigate={props.navigate} to={records("jobs",{status:kind})}><strong>{count}</strong><span>{label}</span>
                <span className="rings" aria-hidden="true">{Array.from({ length: Math.min(count, 12) }, (_, index) => <i key={index} data-late={index < late || undefined} />)}</span>
                <small>{late ? late + " late" : count ? "On time" : "None"}</small></ReportLink>)}</div>
          </section>
          <section className="panel dashboard-targets" aria-labelledby="dashboard-targets"><h2 id="dashboard-targets">Monthly targets</h2>
            {report.monthlyTargets.targets.length === 0 ? <p>No targets set for these branches this month.</p>
              : <><p className="muted">{new Date(report.monthlyTargets.month + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</p>
                <TargetList targets={report.monthlyTargets.targets} branches={props.session.branches} /></>}
            <ReportLink navigate={props.navigate} to={"/performance?" + performanceScope}>View monthly performance</ReportLink>
          </section>
        </div>
        <details className="panel dashboard-more" open={more} onToggle={(event) => {
          const open = event.currentTarget.open;
          setMore(open);
          try { sessionStorage.setItem(moreKey, String(open)); } catch { /* Keep the current view choice. */ }
        }}><summary><span>Dates and more figures</span><small>Stock health, reorders, transfers and item movement</small></summary>
          {more && <MoreFigures report={report} records={records} recordScope={recordScope} custom={custom} preset={filters.get("period")!}
            display={display} params={params} navigate={props.navigate} />}
        </details>
      </>}
    </>}
  </div>;
}
