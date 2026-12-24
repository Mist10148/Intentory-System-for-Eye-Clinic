import { api, query, useData, write } from "./api";
import { manilaTime, Pager } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Alert = { id: string; kind: string; title: string; detail: string; link: string; seen: boolean; createdAt: string; branch: string | null;
  emailId: string | null; email: string | null; sentAt: string | null; attempts: number | null; problem: string | null };
type Settings = { emailOn: boolean; email: string; emailKinds: string[]; quietFrom: string | null; quietUntil: string | null; dailyAt: string;
  varianceOver: number; discountOver: number; refundOver: number; lateAfter: number; delivery: "demo" | "ready" | "missing" };
const path = "/reports/alerts";
const kinds: Record<string, string> = { daily: "Daily summary", variance: "Cash over or short", late_job: "Late jobs", low_stock: "Low stock",
  discount: "Large discounts", refund: "Refunds", prc: "Expiring licenses" };

function emailText(alert: Alert, demo: boolean) {
  if (!alert.email) return "";
  if (alert.email === "sent") return demo ? "Email shown as sent. The demo sends nothing." : "Emailed " + manilaTime(alert.sentAt!);
  if (alert.email === "cancelled") return "Email cancelled";
  if (alert.email === "failed") return `Email failed after ${alert.attempts} tries`;
  return alert.problem ? "Email failed, trying again" : "Email waiting";
}

function AlertSettings({ settings, ...props }: ViewProps & { settings: Settings }) {
  const save = useSave(props);
  return <form className="panel editor" onChange={() => props.setDirty(true)} onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "");
    const pesos = (name: string) => Math.round(Number(value(name)) * 100);
    void save.save(path + "/settings", "PUT", { emailOn: form.has("emailOn"), email: value("email"), emailKinds: form.getAll("kind"),
      quietFrom: value("quietFrom") || null, quietUntil: value("quietUntil") || null, dailyAt: value("dailyAt"), varianceOver: pesos("varianceOver"),
      discountOver: Number(value("discountOver")), refundOver: pesos("refundOver"), lateAfter: Number(value("lateAfter")) }, "Alert settings saved.");
  }}>
    <h2>When to alert me</h2>
    <div className="field-grid">
      <label>Cash over or short by more than (₱)<input name="varianceOver" type="number" min="0" step="0.01" required defaultValue={settings.varianceOver / 100} /></label>
      <label>Discount above (%)<input name="discountOver" type="number" min="0" max="100" required defaultValue={settings.discountOver} /></label>
      <label>Refund above (₱)<input name="refundOver" type="number" min="0" step="0.01" required defaultValue={settings.refundOver / 100} /></label>
      <label>Job late by more than (days)<input name="lateAfter" type="number" min="0" max="60" required defaultValue={settings.lateAfter} /></label>
      <label>Daily summary at<input name="dailyAt" type="time" required defaultValue={settings.dailyAt} /></label>
    </div>
    <p className="muted">Low stock uses each item&apos;s reorder point. PRC licenses alert 60 days before, 30 days before and on the day they expire.</p>
    <h2>Email</h2>
    {settings.delivery === "missing" && <p className="notice">Email is not set up on this server yet, so alerts stay in the app. Your choices are kept for when it is.</p>}
    {settings.delivery === "demo" && <p className="notice">The demo sends no real email. Alerts are marked as sent so you can see how it works.</p>}
    <label className="check"><input name="emailOn" type="checkbox" defaultChecked={settings.emailOn} />Also email my alerts</label>
    <div className="field-grid"><label>Email address<input name="email" type="email" maxLength={254} defaultValue={settings.email} /></label>
      <label>No emails from<input name="quietFrom" type="time" defaultValue={settings.quietFrom ?? ""} /></label>
      <label>No emails until<input name="quietUntil" type="time" defaultValue={settings.quietUntil ?? ""} /></label></div>
    <p className="muted">Alerts during quiet hours are sent together when quiet hours end.</p>
    <fieldset className="check-list"><legend>Email these</legend>{Object.entries(kinds).map(([kind, label]) => <label className="check" key={kind}>
      <input type="checkbox" name="kind" value={kind} defaultChecked={settings.emailKinds.includes(kind)} />{label}</label>)}</fieldset>
    <RequestMessage error={save.error} />
    <div className="actions"><button disabled={save.busy}>Save settings</button></div>
  </form>;
}

export function OwnerAlerts({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const showSettings = params.has("settings");
  const kind = params.get("kind") ?? "", page = params.get("page") ?? "";
  const list = useData<{ rows: Alert[]; page: number; total: number }>(showSettings ? null : path + "?" + query({ branch: props.branchId, kind, page }), props.token, props.revision);
  const settings = useData<Settings>(path + "/settings", props.token, props.revision);
  const save = useSave(props);
  const local = (more: Record<string, string>) => "/owner-alerts?" + query({ branch: props.branchId, kind, page: "", ...more });
  const demo = settings?.data?.delivery === "demo";
  return <>
    <div className="toolbar"><div className="segmented" role="group" aria-label="Show">
      <button aria-pressed={!showSettings} onClick={() => props.navigate(local({}))}>Alerts</button>
      <button aria-pressed={showSettings} onClick={() => props.navigate(local({ settings: "1" }))}>Settings</button></div>
      {!showSettings && <><label className="inline-label">Type<select value={kind} onChange={(event) => props.navigate(local({ kind: event.target.value }))}>
        <option value="">All</option>{Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <button className="secondary" disabled={save.busy} onClick={() => void save.save(path + "/check", "POST", undefined, "Checked for new alerts.")}>Check now</button>
        <button className="secondary" disabled={save.busy} onClick={() => void save.save(path + "/seen", "POST", {}, "All alerts marked as read.")}>Mark all as read</button></>}</div>
    <RequestMessage error={list?.error || settings?.error || save.error} loading={showSettings ? !settings : !list} />
    {showSettings && settings?.data && <AlertSettings key={JSON.stringify(settings.data)} {...props} settings={settings.data} />}
    {list?.data && <section className="panel item-detail">
      {list.data.rows.length === 0 && <p className="muted">No alerts{kind ? " of this type" : ""} yet.</p>}
      <ul className="alert-list">{list.data.rows.map((alert) => {
        const email = emailText(alert, demo);
        return <li key={alert.id} data-seen={alert.seen}>
          <div><a href={alert.link} onClick={(event) => {
            const seen = alert.seen ? Promise.resolve() : api(path + "/seen", props.token, write("POST", { ids: [alert.id] })).catch(() => undefined);
            if (!event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); void seen.then(() => props.navigate(alert.link)); }
          }}>{alert.title}</a>{!alert.seen && <span className="badge neutral">New</span>}
            <p>{alert.detail}</p>
            {email && <small className={alert.email === "failed" ? "field-error" : "muted"}>{email}{alert.problem && alert.email !== "sent" && ` (${alert.problem})`}</small>}
            {alert.email === "failed" && <button className="link" disabled={save.busy} onClick={() => void save.save<{ state: string }>(`${path}/emails/${alert.emailId}/retry`, "POST", undefined,
              ({ state }) => state === "sent" ? "Email sent." : "That did not work. It will try again.")}>Send again</button>}</div>
          <small className="muted">{alert.branch ?? "All branches"}<br />{manilaTime(alert.createdAt)}</small></li>;
      })}</ul>
      <Pager page={list.data.page} total={list.data.total} href={(next) => local({ page: String(next) })} navigate={props.navigate} />
    </section>}
  </>;
}
