import { useData } from "./api";
import { manilaTime, Pager, ReportLink, ReportTable } from "./reporting";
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
        <p>Alerts stay in this inbox. The demo sends no messages.</p><button disabled={save.busy} onClick={() =>
          void save.save(path + "/sweep", "POST", undefined, "Alert check complete.")}>Check for alerts</button>
      </div>}
      {!alerts.synthetic && <p>Alerts appear in this inbox. Messages outside the app are not set up yet.</p>}
      <ReportTable title="Owner alerts" headings={["Alert", "Branch", "Created (Manila)", "Delivery", "Attempts", "Last attempt (Manila)"]}
        rows={alerts.rows.map((alert) => [
          <><ReportLink to={alert.link} navigate={props.navigate}>{alert.title}</ReportLink><p>{alert.detail}</p></>,
          alert.branch ?? "All permitted branches", manilaTime(alert.createdAt),
          <>{alert.state}{alert.state === "failed" && alerts.synthetic && <button className="secondary" disabled={save.busy}
            onClick={() => void save.save(`${path}/${alert.id}/retry`, "POST", undefined, "Delivery retry checked.")}>Retry</button>}</>,
          alert.attempts, alert.lastAttemptAt ? manilaTime(alert.lastAttemptAt) : "—",
        ])} />
      <Pager page={alerts.page} total={alerts.total} href={local} navigate={props.navigate} />
    </section>}
  </>;
}
