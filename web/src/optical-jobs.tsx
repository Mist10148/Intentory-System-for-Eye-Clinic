import { branchColor } from "./charts";
import { useEffect, useState } from "react";
import { api, useData, write } from "./api";
import { counterPath, counterRoute, JobFields, jobFrom, PatientPicker, paymentFrom, TenderFields,
  type HandoffChoice, type PatientChoice, type Tender } from "./counter-forms";
import type { Shift } from "./offline-store";
import { shortDate } from "./clinical-patients";
import { confirmAction } from "./dialog";
import { money, timestamp } from "./procurement";
import { Pager } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";
import { cylinderText } from "../../src/api/ops/prescription-values";

const labels: Record<string, string> = {
  reserved: "Ordered", at_lab: "At the lab", ready: "Ready for pickup", collected: "Collected", cancelled: "Cancelled",
  move_back: "Moved back", remake: "Remake recorded", warranty: "Warranty claim",
};
type Row = { branchId?:string; id: string; reference: string; saleId: string | null; status: string; version: number; promisedOn: string;
  lab: string; supplier: string; age: number; daysAtLab: number | null; overdue: boolean; patientName?: string; items?: string | null; balance?: number | null; accountKind?: string | null };
type Detail = Row & { readyAt?: string; rxVersion?: number; rx?: Record<string, string>; instructions?: string;
  components: { sku: string; name: string; quantity: number; releasedAt: string | null; issueId: string | null }[];
  events: { id: string; kind: string; reason?: string; actor: string; createdAt: string }[];
  amounts?: { balance: number; total: number; paid: number; accountKind: string | null } };
type Component = { id: string; name: string; sku: string; available: number };

function CreateJob({ props, handoffId }: { props: ViewProps; handoffId: string }) {
  const [selected, setSelected] = useState<PatientChoice | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const path = counterPath(props.branchId) + "/jobs";
  const mutation = useSave(props);
  const stock = useData<Component[]>(path + "/components", props.token, props.revision);
  const handoff = useData<HandoffChoice>(handoffId ? "/clinical/" + props.branchId + "/handoffs/" + handoffId : null, props.token, props.revision);
  const patientId = handoff?.data?.patientId ?? selected?.id;
  return <section className="panel editor">
    <h2>New standalone job</h2>
    {handoffId ? <><RequestMessage loading={!handoff} error={handoff?.error} />
      {handoff?.data && <p>{handoff.data.patientName}, {handoff.data.patientNumber}, prescription version {handoff.data.version}</p>}</> :
      <PatientPicker props={props} label="Patient" selected={selected} onSelect={(patient) => { setSelected(patient); props.setDirty(true); }} />}
    <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
      event.preventDefault();
      if (!patientId) return;
      void mutation.post<{ id: string }>(path, { ...jobFrom(new FormData(event.currentTarget)), patientId, handoffId: handoffId || null,
        components: Object.entries(quantities).filter(([, quantity]) => quantity > 0).map(([productId, quantity]) => ({ productId, quantity })),
      }, "Job reserved.", (posted) => props.navigate(counterRoute("/jobs", props.branchId, { job: posted.id })));
    }}>
      <JobFields />
      <fieldset className="document-line"><legend>Reserve stock components</legend>
        <label>Find component<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <RequestMessage error={stock?.error} loading={!stock} />
        <div className="document-lines">{stock?.data?.filter((item) =>
          quantities[item.id] > 0 || (item.name + " " + item.sku).toLowerCase().includes(search.trim().toLowerCase()))
          .slice(0, 60).map((item) => <label key={item.id} className="document-line">
            {item.name}<small>{item.sku}, {item.available} available</small>
            <input type="number" min="0" max={item.available} value={quantities[item.id] ?? 0}
              onChange={(event) => setQuantities({ ...quantities, [item.id]: Number(event.target.value) })} />
          </label>)}</div>
      </fieldset>
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={!patientId || !Object.values(quantities).some((quantity) => quantity > 0) || mutation.busy}>Reserve job</button></div>
    </form>
  </section>;
}

function JobDetail({ props, id, canWork, canReview, canCounter }: { props: ViewProps; id: string; canWork: boolean; canReview: boolean; canCounter: boolean }) {
  const path = counterPath(props.branchId) + "/jobs/" + id;
  const detail = useData<Detail>(path, props.token, props.revision);
  const shift = useData<{ shift: Shift | null }>(canCounter ? "/operations/" + props.branchId + "/checkout" : null, props.token, props.revision);
  const mutation = useSave(props);
  const [requestedAction, setAction] = useState(() => new URLSearchParams(window.location.search).get("action") || "");
  const [tender, setTender] = useState<Tender>("cash");
  const job = detail?.data;
  if (!job) return <RequestMessage error={detail?.error} loading={!detail} />;
  const active = !["cancelled", "collected"].includes(job.status);
  const choices = [
    [canWork && job.status === "reserved", "at_lab", "Send to lab"],
    [canWork && job.status === "at_lab", "ready", "Mark ready"],
    [canWork && job.status === "ready", "collected", "Confirm pickup"],
    [canReview && ["ready", "at_lab"].includes(job.status), "move_back", "Move back"],
    [canWork && ["at_lab", "ready", "collected"].includes(job.status), "remake", "Record remake"],
    [canWork && ["ready", "collected"].includes(job.status), "warranty", "Record warranty claim"],
    [canReview && active, "cancelled", "Cancel job"],
  ].filter(([visible]) => visible);
  const action = choices.some(([,key])=>key===requestedAction) ? requestedAction : "";
  const collectPayment = action === "collected" && (job.amounts?.balance ?? 0) > 0 && !job.amounts?.accountKind;
  const needsReason = ["move_back", "remake", "warranty", "cancelled"].includes(action);
  return <section className="panel counter-detail">
    <div className="record-header"><div><h2>{job.reference}{job.patientName ? ", " + job.patientName : ""}</h2>
      <p>Promised {shortDate(job.promisedOn)}{job.overdue && ", late"}</p></div>
      <span className={job.overdue ? "badge low" : job.status === "cancelled" ? "badge neutral" : "badge"}>{active ? job.age === 1 ? "1 day open" : job.age + " days open" : labels[job.status]}</span></div>
    {job.status !== "cancelled" && <ol className="steps job-steps">{["Ordered", "At the lab", "Ready", "Collected"].map((stage, index) => {
      const at = ["reserved", "at_lab", "ready", "collected"].indexOf(job.status);
      return <li key={stage} data-done={index <= at || undefined} aria-current={index === at ? "step" : undefined}><b>{stage}</b></li>;
    })}</ol>}
    <dl className="profile-values">
      <div><dt>Lab</dt><dd>{job.lab}</dd></div>
      {job.supplier && <div><dt>Supplier</dt><dd>{job.supplier}</dd></div>}
      {job.daysAtLab !== null && <div><dt>Days at lab</dt><dd>{job.daysAtLab}</dd></div>}
      {job.readyAt && <div><dt>Ready since</dt><dd>{timestamp(job.readyAt)}</dd></div>}
      <div><dt>Remakes</dt><dd>{job.events.filter((event) => event.kind === "remake").length}</dd></div>
      <div><dt>Warranty claims</dt><dd>{job.events.filter((event) => event.kind === "warranty").length}</dd></div>
      {job.amounts && <div><dt>{job.amounts.balance < 0 ? "Credit to reconcile" : "Balance due"}</dt>
        <dd>{money(Math.abs(job.amounts.balance))}{job.amounts.accountKind ? ", billed to account" : ""}</dd></div>}
    </dl>
    {job.saleId && (canCounter || props.session.actor.owner) &&
      <button className="link" onClick={() => props.navigate(counterRoute("/sales", props.branchId, { sale: job.saleId! }))}>Open linked sale</button>}
    {job.rxVersion && <p>Prescription version {job.rxVersion}</p>}
    {job.rx && <details className="document-action"><summary>Production measurements</summary>
      <div className="table-region" tabIndex={0} role="region" aria-label="Production prescription">
        <table><thead><tr><th>Eye</th><th>Sphere</th><th>Cylinder</th><th>Axis</th><th>Add</th><th>Prism</th><th>PD</th><th>Segment</th></tr></thead>
          <tbody>{["OD", "OS"].map((eye) => <tr key={eye}><th scope="row">{eye}</th>
            {["Sphere", "Cylinder", "Axis", "Add", "Prism", "Pd", "Segment"].map((field) => <td key={field}>{(field === "Cylinder" ? cylinderText(job.rx ?? {}, eye) : job.rx?.["new" + eye + field]) || "—"}</td>)}
          </tr>)}</tbody></table>
      </div>{job.rx.newTotalPd && <p>Total PD: {job.rx.newTotalPd} mm</p>}
      {job.rx.newLens && <p>Lens: {job.rx.newLens}</p>}{job.instructions && <p>{job.instructions}</p>}
    </details>}
    {job.instructions && !job.rx && <p>{job.instructions}</p>}
    <h3>Components</h3>
    <ul>{job.components.map((item) => <li key={item.sku}>{item.quantity} × {item.name} <small>{item.sku}, {item.issueId ? "issued" : item.releasedAt ? "released" : "reserved"}</small></li>)}</ul>
    {choices.length > 0 && <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      if (collectPayment && !shift?.data?.shift) return;
      void mutation.post(path + "/actions", { action, version: job.version, reason: String(form.get("reason") ?? ""),
        shiftId: collectPayment ? shift?.data?.shift?.id ?? null : null,
        payment: collectPayment ? paymentFrom(form, tender, job.amounts!.balance) : null,
      }, "Job updated.", () => setAction(""));
    }}>
      <label>Job action<select value={action} required onChange={(event) => setAction(event.target.value)}>
        <option value="">Choose action</option>{choices.map(([, key, name]) => <option key={String(key)} value={String(key)}>{name}</option>)}
      </select></label>
      {needsReason && <label>{action === "warranty" ? "Warranty reference and reason" : "Reason"}<textarea name="reason" maxLength={240} required /></label>}
      {action === "cancelled" && job.saleId && <p className="notice">The job items will be credited against the sale. Review any remaining payment credit in the linked sale.</p>}
      {collectPayment && (shift?.data?.shift ? <TenderFields tender={tender} onTender={setTender} amount={job.amounts!.balance} />
        : <p className="notice">An authorized cashier with an open shift must collect the balance before pickup.</p>)}
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={!action || mutation.busy || Boolean(collectPayment && !shift?.data?.shift)}>
        {choices.find(([, key]) => key === action)?.[2] || "Confirm action"}
      </button></div>
    </form>}
    <h3>History</h3>
    <ol className="event-list">{job.events.map((event) => <li key={event.id}>
      <strong>{labels[event.kind]}</strong><p className="muted">{timestamp(event.createdAt)}, {event.actor}</p>
      {event.reason && <p>{event.reason}</p>}
    </li>)}</ol>
  </section>;
}

const promised = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const nextStep: Record<string, { action: string; label: string; done: string }> = {
  reserved: { action: "at_lab", label: "Send to lab", done: "sent to the lab" },
  at_lab: { action: "ready", label: "Mark ready", done: "ready for pickup" },
  ready: { action: "collected", label: "Hand over", done: "handed over" },
};

function JobTicket({ props, job, works, reviews }: { props: ViewProps; job: Row; works: boolean; reviews: boolean }) {
  const mutation = useSave(props);
  const branch = job.branchId ?? props.branchId;
  const step = works ? nextStep[job.status] : undefined;
  const owed = !job.accountKind && (job.balance ?? 0) > 0 ? job.balance! : 0;
  const collects = step?.action === "collected" && owed > 0;
  const open = (action = "") => props.navigate(counterRoute("/jobs", branch, { job: job.id, action }));
  async function advance() {
    // A balance needs the payment form. A handover issues the stock, so it asks first.
    if (collects) { open("collected"); return; }
    if (step!.action === "collected" && !await confirmAction({ title: `Hand over ${job.reference}?`,
      detail: "This records the pickup and takes the items out of stock.", action: "Hand over" })) return;
    void mutation.post(counterPath(branch) + "/jobs/" + job.id + "/actions", { action: step!.action, version: job.version, reason: "", shiftId: null, payment: null },
      `${job.reference} ${step!.done}.`);
  }
  return <article className="job-ticket">
    <button className="stub" onClick={() => open()} aria-label={"Open " + job.reference}><span>Job</span><strong>{job.reference.replace(/^J-/, "")}</strong></button>
    <div><b>{job.patientName || "Name not shared with this branch"}</b>{job.items && <span>{job.items}</span>}
      <small><i className="dot" style={{ background: branchColor(props.session.branches, branch) }} />{props.session.branches.find((row) => row.id === branch)?.name}</small>
      <small>Promised {promised.format(new Date(job.promisedOn + "T00:00:00Z"))}</small>
      {job.balance != null && <small>{job.balance > 0 ? <>Balance <strong>{money(job.balance)}</strong>{job.accountKind && ", billed to account"}</> : "Fully paid"}</small>}
      {job.daysAtLab !== null && job.daysAtLab >= 5 ? <span className="badge down">{job.daysAtLab} days at lab</span> : job.overdue && <span className="badge down">Past the promised date</span>}
      {["collected", "cancelled"].includes(job.status) && <span className={job.status === "collected" ? "badge" : "badge neutral"}>{labels[job.status]}</span>}
      <RequestMessage error={mutation.error} />
      {step ? <button className={step.action === "collected" ? "" : "secondary"} disabled={mutation.busy} onClick={() => void advance()}>
        {collects ? "Collect and hand over" : step.label}</button>
        : <button className="secondary" onClick={() => open()}>View job</button>}
      {reviews && ["ready", "at_lab"].includes(job.status) && <button className="link" onClick={() => open("move_back")}>Move back</button>}
    </div>
  </article>;
}

const columns = [["reserved", "Ordered"], ["at_lab", "At the lab"], ["ready", "Ready for pickup"], ["collected", "Collected today"]] as const;
const firstCards = 20;

export function OpticalJobs(props: ViewProps & { params: URLSearchParams }) {
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<{ query: string; rows: Row[] }>();
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string[]>([]);
  const owner = props.session.actor.owner;
  const branches = props.session.branches.filter((branch) => owner || branch.roles.some((role) => ["counter", "optometrist"].includes(role)));
  const worksAt = (branchId: string) => Boolean(branches.find((branch) => branch.id === branchId)?.roles.includes("counter"));
  const works = worksAt(props.branchId);
  const scope = JSON.stringify(props.branchId ? [props.branchId] : branches.map((branch) => branch.id));
  const id = props.branchId && (props.params.get("job") ?? "");
  const create = works && props.params.get("new") === "1";
  const past = Boolean(props.branchId) && props.params.get("view") === "history";
  const page = Math.max(1, Number(props.params.get("page")) || 1);
  const board = !id && !create && !past;
  const [loaded, setLoaded] = useState<{ scope: string; data?: Row[]; error?: string }>();
  useEffect(() => {
    if (!board) return;
    const controller = new AbortController();
    Promise.all((JSON.parse(scope) as string[]).map(async (branchId) =>
      (await api<Row[]>(counterPath(branchId) + "/jobs", props.token, { signal: controller.signal })).map((job) => ({ ...job, branchId }))))
      .then((groups) => { if (!controller.signal.aborted) setLoaded({ scope, data: groups.flat() }); })
      .catch((problem) => { if (!controller.signal.aborted) setLoaded({ scope, error: problem instanceof Error ? problem.message : "Could not load the jobs." }); });
    return () => controller.abort();
  }, [scope, props.token, props.revision, board]);
  const history = useData<{ rows: Row[]; total: number }>(past ? counterPath(props.branchId) + "/jobs/history?page=" + page : null, props.token, props.revision);
  const data = loaded?.scope === scope ? loaded : undefined;
  const jobs = data?.data ?? [];
  const open = jobs.filter((job) => !["collected", "cancelled"].includes(job.status)).length;
  useEffect(() => { if (data?.data) props.setSubtitle(`${open} open, oldest in each column first`); }, [data, open]);
  useEffect(() => { if (past || create) props.setSubtitle(past ? "Collected and cancelled jobs, newest first" : "Reserve stock without a sale"); }, [past, create]);
  const back = (label: string) => <div className="toolbar"><button className="secondary" onClick={() => props.navigate(counterRoute("/jobs", props.branchId))}>{label}</button></div>;
  if (create) return <>{back("Back to job orders")}<CreateJob props={props} handoffId={props.params.get("handoff") ?? ""} /></>;
  if (id) return <>{back("Back to job orders")}<JobDetail key={id} props={props} id={id} canWork={works} canReview={works || owner} canCounter={works} /></>;
  const row = (job: Row) => <button key={job.id} className="counter-row" onClick={() => props.navigate(counterRoute("/jobs", job.branchId ?? props.branchId, { job: job.id }))}>
    <span><strong>{job.reference}{job.patientName && ", " + job.patientName}</strong>{job.items && <small>{job.items}</small>}
      <small>{job.lab}, promised {shortDate(job.promisedOn)}{job.balance ? ", balance " + money(job.balance) : ""}</small></span>
    <span className={job.overdue ? "badge down" : job.status === "collected" ? "badge" : "badge neutral"}>{labels[job.status]}{job.overdue ? ", late" : ""}</span></button>;
  if (past) return <>{back("Back to job orders")}
    <RequestMessage error={history?.error} loading={!history} />
    {history?.data?.total === 0 && <p className="empty">No job has been collected or cancelled at this branch yet.</p>}
    <div className="job-rows">{history?.data?.rows.map(row)}</div>
    {history?.data && <Pager page={page} total={history.data.total} navigate={props.navigate}
      href={(next) => counterRoute("/jobs", props.branchId, { view: "history", page: String(next) })} />}</>;
  async function find() {
    const term = search.trim();
    if (!term) { setFound(undefined); return; }
    setError(""); setSearching(true);
    try {
      const targets = (JSON.parse(scope) as string[]).filter(worksAt);
      const groups = await Promise.all(targets.map(async (branchId) =>
        (await api<Row[]>(counterPath(branchId) + "/jobs/search", props.token, write("POST", { search: term }))).map((job) => ({ ...job, branchId }))));
      setFound({ query: term, rows: groups.flat() });
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Could not search the jobs."); }
    finally { setSearching(false); }
  }
  return <>
    <div className="cats" role="group" aria-label="Branch">
      {[{ id: "", name: "All branches" }, ...branches].map((branch) => <button key={branch.id} type="button" className={branch.id === props.branchId ? "" : "secondary"}
        aria-pressed={branch.id === props.branchId} onClick={() => props.navigate(counterRoute("/jobs", branch.id))}>{branch.name}</button>)}
    </div>
    {branches.some((branch) => branch.roles.includes("counter")) && <form className="job-find" onSubmit={(event) => { event.preventDefault(); void find(); }}>
      <input type="search" aria-label="Find a job" placeholder="Job number, patient or lab, then press Enter" value={search} maxLength={120}
        onChange={(event) => { setSearch(event.target.value); if (!event.target.value) setFound(undefined); }} />
      {props.branchId && <button type="button" className="link" onClick={() => props.navigate(counterRoute("/jobs", props.branchId, { view: "history" }))}>Past jobs</button>}
      {works && <button type="button" className="link" onClick={() => props.navigate(counterRoute("/jobs", props.branchId, { new: "1" }))}>New job without a sale</button>}
    </form>}
    <RequestMessage loading={!data || searching} error={error || data?.error} />
    {found && <section className="panel"><div className="record-header"><h2>Jobs matching “{found.query}”</h2>
      <button className="link" onClick={() => { setFound(undefined); setSearch(""); }}>Clear search</button></div>
      {found.rows.length ? <div className="job-rows">{found.rows.map(row)}</div> : <p className="muted">No job matches. Check the number or try the patient’s last name.</p>}
      {found.rows.length >= 100 && <p className="muted">Showing the first 100 at each branch. Add more of the name to narrow it down.</p>}</section>}
    {data?.data && !found && <nav className="job-jump" aria-label="Jump to a stage">{columns.map(([status, title]) => <button key={status} type="button" className="secondary"
      onClick={() => document.getElementById("stage-" + status)?.scrollIntoView({ block: "start" })}>{title}<b>{jobs.filter((job) => job.status === status).length}</b></button>)}</nav>}
    {data?.data && !found && <div className="job-board">{[...columns, ...(jobs.some((job) => job.status === "cancelled") ? [["cancelled", "Cancelled today"] as const] : [])].map(([status, title]) => {
      const group = jobs.filter((job) => job.status === status).sort((a, b) => (b.daysAtLab ?? b.age) - (a.daysAtLab ?? a.age));
      const shown = expanded.includes(status) ? group : group.slice(0, firstCards);
      return <section key={status} id={"stage-" + status} aria-label={title}><h2>{title}<span>{group.length}</span></h2>
        {shown.map((job) => <JobTicket key={job.id} props={props} job={job} works={worksAt(job.branchId!)} reviews={owner || worksAt(job.branchId!)} />)}
        {group.length > shown.length && <button className="secondary" onClick={() => setExpanded([...expanded, status])}>Show {group.length - shown.length} more</button>}
        {!group.length && <p className="muted">Nothing here.</p>}</section>;
    })}</div>}
  </>;
}
