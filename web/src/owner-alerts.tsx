import { useData } from "./api";
import { manilaTime, ReportLink, ReportTable } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Alerts = { synthetic: boolean; page: number; total: number; rows: {
  id: string; title: string; detail: string; link: string; state: string; attempts: number;
  createdAt: string; lastAttemptAt: string | null; branch: string | null;
}[] };
const path = "/reports/alerts";

export function OwnerAlerts({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const filters = new URLSearchParams(props.branchId ? { branch: props.branchId } : {});
  if (params.has("page")) filters.set("page", params.get("page")!);
  const result = useData<Alerts>(path + "?" + filters, props.token, props.revision);
  const alerts = result?.data;
  const save = useSave(props);
  function local(page: number) {
    const next = new URLSearchParams(params);
    next.set("page", String(page));
    return "/owner-alerts?" + next;
  }
  return <>
    <RequestMessage error={result?.error || save.error} loading={!result} />
    {alerts && <section className="panel">
      {alerts.synthetic && <div className="report-filters">
        <p>Synthetic delivery</p><button disabled={save.busy} onClick={() =>
          void save.save(path + "/sweep", "POST", undefined, "Alert check complete.")}>Check for alerts</button>
      </div>}
      {!alerts.synthetic && <p>Outbound delivery is pending clinic activation. Alerts are available in this inbox.</p>}
      <ReportTable title="Owner alerts" headings={["Alert", "Branch", "Created (Manila)", "Delivery", "Attempts", "Last attempt (Manila)"]}
        rows={alerts.rows.map((alert) => [
          <><ReportLink to={alert.link} navigate={props.navigate}>{alert.title}</ReportLink><p>{alert.detail}</p></>,
          alert.branch ?? "All permitted branches", manilaTime(alert.createdAt),
          <>{alert.state}{alert.state === "failed" && alerts.synthetic && <button className="secondary" disabled={save.busy}
            onClick={() => void save.save(`${path}/${alert.id}/retry`, "POST", undefined, "Delivery retry checked.")}>Retry</button>}</>,
          alert.attempts, alert.lastAttemptAt ? manilaTime(alert.lastAttemptAt) : "—",
        ])} />
      <div className="report-filters">
        {alerts.page > 1 && <ReportLink to={local(alerts.page-1)} navigate={props.navigate}>Previous page</ReportLink>}
        {alerts.page*25 < alerts.total && <ReportLink to={local(alerts.page+1)} navigate={props.navigate}>Next page</ReportLink>}
      </div>
    </section>}
  </>;
}
