import { useState } from "react";
import { query, useData } from "./api";
import { patientRoute, shortDate } from "./clinical-patients";
import { ChooseBranch } from "./counter-forms";
import { PageButtons } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Row = { id: string; patientNumber: string; name: string; due: string; expired: boolean; channel: "sms" | "email" | null;
  missing: "consent" | "contact"; recallId: string | null; status: string | null };
type List = { rows: Row[]; total: number; ready: number; page: number; pageSize: number; syntheticDelivery: boolean };
const states: Record<string, string> = { queued: "Waiting to send", delivered: "Sent", failed: "Not delivered", suppressed: "Not sent, details changed" };

// Patients whose next exam is due within 30 days or whose prescription has expired.
export function Recalls(props: ViewProps) {
  const [show, setShow] = useState<"todo" | "sent">("todo");
  const [page, setPage] = useState(1);
  const base = `/clinical/${props.branchId}/recalls`;
  const list = useData<List>(props.branchId ? base + "?" + query({ show, page: String(page) }) : null, props.token, props.revision);
  const mutation = useSave(props);
  if (!props.branchId) return <ChooseBranch props={props} title="Which branch's reminders?" route="/reminders" counterOnly={false} />;
  const queue = (patients: string[]) => void mutation.save<{ queued: number; skipped: number }>(base, "POST", { patients },
    ({ queued, skipped }) => `${queued} ${queued === 1 ? "reminder" : "reminders"} queued.${skipped ? ` ${skipped} could not be queued.` : ""}`);
  const data = list?.data;
  const ready = data?.rows.filter((row) => row.channel && !row.recallId) ?? [];
  return <section className="panel item-detail">
    <div className="record-header"><div className="segmented" role="group" aria-label="Show">{([["todo", "To remind"], ["sent", "Reminded"]] as const).map(([key, label]) =>
      <button key={key} type="button" aria-pressed={show === key} onClick={() => { setShow(key); setPage(1); }}>{label}</button>)}</div>
      {show === "todo" && ready.length > 0 && <button disabled={mutation.busy} onClick={() => queue(ready.map((row) => row.id))}>Queue {ready.length} on this page</button>}</div>
    <p className="muted">{show === "todo" ? "Exams due within 30 days, and prescriptions that have expired. Only patients who agreed to reminders can be queued." : "One reminder goes out for each due date."}</p>
    <RequestMessage loading={!list} error={list?.error || mutation.error} />
    {data?.total === 0 && <p className="notice">{show === "todo" ? "No one needs a reminder right now." : "No reminders yet for patients who are due."}</p>}
    {Boolean(data?.rows.length) && <div className="table-region reminder-table" tabIndex={0} role="region" aria-label="Patients due for an exam"><table>
      <thead><tr><th scope="col">Patient</th><th scope="col">Exam due</th><th scope="col">Prescription</th><th scope="col">Reminder</th></tr></thead>
      <tbody>{data!.rows.map((row) => <tr key={row.id}>
        <th scope="row"><button className="link" onClick={() => props.navigate(patientRoute(props.branchId, { patient: row.id }))}>{row.name}</button><small> {row.patientNumber}</small></th>
        <td>{shortDate(row.due)}</td><td><span className={"badge " + (row.expired ? "down" : "neutral")}>{row.expired ? "Expired" : "Recheck due"}</span></td>
        <td>{row.recallId ? states[row.status ?? ""] ?? row.status : row.channel
          ? <button className="secondary" disabled={mutation.busy} onClick={() => queue([row.id])}>Queue by {row.channel === "sms" ? "text" : "email"}</button>
          : <span className="muted">{row.missing === "consent" ? "Has not agreed to reminders" : "No text or email preference"}</span>}</td>
      </tr>)}</tbody></table></div>}
    {data && <PageButtons page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
  </section>;
}
