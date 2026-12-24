import { useEffect, useState } from "react";
import { api, useData, write } from "./api";
import { counterPath, counterRoute, JobFields, jobFrom, PatientPicker, paymentFrom, TenderFields,
  type HandoffChoice, type PatientChoice, type Tender } from "./counter-forms";
import type { Shift } from "./offline-store";
import { money, timestamp } from "./procurement";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

const labels: Record<string, string> = {
  reserved: "Ordered / Reserved", at_lab: "At lab", ready: "Ready", collected: "Collected", cancelled: "Cancelled",
  move_back: "Moved back", remake: "Remake recorded", warranty: "Warranty claim",
};
type Row = { branchId?:string; id: string; reference: string; saleId: string | null; status: string; version: number; promisedOn: string;
  lab: string; supplier: string; age: number; daysAtLab: number | null; overdue: boolean; patientName?: string };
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
      {handoff?.data && <p>{handoff.data.patientName} · {handoff.data.patientNumber} · Rx v{handoff.data.version}</p>}</> :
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
            {item.name} · {item.sku} · {item.available} available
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
    <div className="record-header"><div><h2>{job.reference}{job.patientName ? " · " + job.patientName : ""}</h2>
      <p>{labels[job.status]} · Promised {job.promisedOn}{job.overdue && " · Overdue"}</p></div>
      <span className={job.overdue ? "badge low" : "badge"}>{job.age} days open</span></div>
    <dl className="profile-values">
      <div><dt>Lab</dt><dd>{job.lab}</dd></div>
      {job.supplier && <div><dt>Supplier</dt><dd>{job.supplier}</dd></div>}
      {job.daysAtLab !== null && <div><dt>Days at lab</dt><dd>{job.daysAtLab}</dd></div>}
      {job.readyAt && <div><dt>Ready since</dt><dd>{timestamp(job.readyAt)}</dd></div>}
      <div><dt>Remakes</dt><dd>{job.events.filter((event) => event.kind === "remake").length}</dd></div>
      <div><dt>Warranty claims</dt><dd>{job.events.filter((event) => event.kind === "warranty").length}</dd></div>
      {job.amounts && <div><dt>{job.amounts.balance < 0 ? "Credit to reconcile" : "Balance due"}</dt>
        <dd>{money(Math.abs(job.amounts.balance))}{job.amounts.accountKind ? " · Bill to account" : ""}</dd></div>}
    </dl>
    {job.saleId && (canCounter || props.session.actor.owner || props.session.branches.find((branch) => branch.id === props.branchId)?.roles.includes("manager")) &&
      <button className="link" onClick={() => props.navigate(counterRoute("/sales", props.branchId, { sale: job.saleId! }))}>Open linked sale</button>}
    {job.rxVersion && <p>Prescription version {job.rxVersion}</p>}
    {job.rx && <details className="document-action"><summary>Production measurements</summary>
      <div className="table-region" tabIndex={0} role="region" aria-label="Production prescription">
        <table><thead><tr><th>Eye</th><th>Sphere</th><th>Cylinder</th><th>Axis</th><th>Add</th><th>Prism</th><th>PD</th><th>Segment</th></tr></thead>
          <tbody>{["OD", "OS"].map((eye) => <tr key={eye}><th scope="row">{eye}</th>
            {["Sphere", "Cylinder", "Axis", "Add", "Prism", "Pd", "Segment"].map((field) => <td key={field}>{job.rx?.["new" + eye + field] ?? "—"}</td>)}
          </tr>)}</tbody></table>
      </div>{job.rx.newTotalPd && <p>Total PD · {job.rx.newTotalPd} mm</p>}
      {job.rx.newLens && <p>Lens · {job.rx.newLens}</p>}{job.instructions && <p>{job.instructions}</p>}
    </details>}
    {job.instructions && !job.rx && <p>{job.instructions}</p>}
    <h3>Components</h3>
    <ul>{job.components.map((item) => <li key={item.sku}>{item.sku} · {item.name} × {item.quantity} · {item.issueId ? "Issued" : item.releasedAt ? "Released" : "Reserved"}</li>)}</ul>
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
      <strong>{labels[event.kind]}</strong> · {event.actor} · {timestamp(event.createdAt)}
      {event.reason && <p>{event.reason}</p>}
    </li>)}</ol>
  </section>;
}

export function OpticalJobs(props: ViewProps & { params: URLSearchParams }) {
  const [filter, setFilter] = useState("all");
  const [options,setOptions] = useState(false);
  const [board, setBoard] = useState(true);
  const [oldestFirst, setOldestFirst] = useState(true);
  const [search, setSearch] = useState("");
  const [searched, setSearched] = useState<{ query: string; rows: Row[] }>();
  const [error, setError] = useState("");
  const role = props.session.branches.find((branch) => branch.id === props.branchId)?.roles ?? [];
  const canCounter = role.includes("counter");
  const canWork = canCounter || role.includes("dispensing");
  const canReview = Boolean(props.branchId) && (canWork || role.includes("manager") || props.session.actor.owner);
  const path = counterPath(props.branchId) + "/jobs";
  const branches = props.session.branches.filter(b=>props.session.actor.owner || b.roles.some(r=>["manager","counter","dispensing"].includes(r)));
  const scope = JSON.stringify(branches.map(b=>b.id));
  const single = useData<Row[]>(props.branchId ? path : null, props.token, props.revision);
  const [combined,setCombined] = useState<{scope:string;data?:Row[];error?:string}>();
  useEffect(()=>{
    if (props.branchId) return;
    const controller = new AbortController();
    setCombined(undefined);
    const ids:string[] = JSON.parse(scope);
    Promise.all(ids.map(async branchId=>{
      const jobs = await api<Row[]>(counterPath(branchId)+"/jobs",props.token,{signal:controller.signal});
      return jobs.map(job=>({...job,branchId}));
    })).then(groups=>{
      if (!controller.signal.aborted) setCombined({scope,data:groups.flat()});
    }).catch(problem=>{
      if (!controller.signal.aborted) setCombined({scope,error:problem.message});
    });
    return ()=>controller.abort();
  },[scope,props.token,props.revision,props.branchId]);
  const data = props.branchId ? single : combined?.scope===scope ? combined : undefined;
  const id = props.branchId && (props.params.get("job") ?? "");
  const create = canWork && props.params.get("new") === "1";

  const local = search.trim().toLowerCase();
  const list = data?.data ?? [];
  const scanned = searched?.query === local ? searched.rows : list.filter((job) => !local || [job.reference, job.lab, job.supplier].some((field) => field.toLowerCase().includes(local)));
  const filtered = scanned.filter((job) => filter === "all" || (filter === "open" && !["collected", "cancelled"].includes(job.status))
    || (filter === "overdue" && job.overdue) || filter === job.status);
  if (oldestFirst) filtered.sort((left, right) => right.age - left.age || left.promisedOn.localeCompare(right.promisedOn));
  const renderJob = (job: Row) => <button key={job.id} className="counter-row"
    aria-current={job.id === id ? "true" : undefined} onClick={() => props.navigate(counterRoute("/jobs", job.branchId ?? props.branchId, { job: job.id }))}>
    <span><strong>{job.reference}</strong>{job.patientName && <small>{job.patientName}</small>}
      <small>{job.lab} · Due {job.promisedOn}</small><small>{job.daysAtLab === null ? `${job.age} days since order` : `${job.daysAtLab} days at lab`}</small></span>
    <span className={job.overdue ? "badge low" : "badge neutral"}>{job.overdue ? "Overdue · " : ""}{labels[job.status]}</span>
  </button>;
  return <>
    {!id && !create && <div className="cats job-filters">
      {[{id:"",name:"All branches"},...branches].map(b=>
        <button key={b.id} type="button" className={b.id===props.branchId?"":"secondary"}
          aria-pressed={b.id===props.branchId} onClick={()=>props.navigate(counterRoute("/jobs",b.id))}>{b.name}</button>)}
      <button className="secondary" onClick={()=>setOptions(!options)} aria-expanded={options}>Search and filters</button>
      {canWork && <button onClick={()=>props.navigate(counterRoute("/jobs",props.branchId,{new:"1"}))}>New standalone job</button>}
    </div>}
    <div className="toolbar">
      {(id || create) && <button className="secondary" onClick={() => props.navigate(counterRoute("/jobs", props.branchId))}>Back to job queue</button>}
      {canWork && id && !create && <button onClick={() => props.navigate(counterRoute("/jobs", props.branchId, { new: "1" }))}>New standalone job</button>}
    </div>
    {create ? <CreateJob props={props} handoffId={props.params.get("handoff") ?? ""} /> :
      <div className={id ? "job-workspace with-detail" : "job-workspace"}>
        <div className="job-list">
          <div hidden={!options && !id}><div className="counter-metrics">
            <button className="counter-metric" onClick={() => setFilter("ready")}><span>Ready for pickup</span><strong>{list.filter((job) => job.status === "ready").length}</strong></button>
            <button className="counter-metric" onClick={() => setFilter("overdue")}><span>Overdue jobs</span><strong>{list.filter((job) => job.overdue).length}</strong></button>
          </div>
          <form className="toolbar counter-search" onSubmit={async (event) => {
            event.preventDefault(); setError("");
            if (!canWork || !local) return;
            try {
              const rows = await api<Row[]>(path + "/search", props.token, write("POST", { search: search.trim() }));
              setSearched({ query: local, rows }); setFilter("all");
            } catch (problem) { setError(problem instanceof Error ? problem.message : "Could not search jobs."); }
          }}>
            <label>Search jobs<input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
              placeholder={canWork ? "Job number, lab or patient" : "Job number or lab"} /></label>
            {canWork && <button className="secondary" disabled={!local}>Find by patient or job</button>}
            <label>Status<select value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value="open">Open jobs</option><option value="all">All states</option><option value="overdue">Overdue</option>
              {Object.entries(labels).slice(0, 5).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
          </form>
          <label className="check"><input type="checkbox" checked={oldestFirst} onChange={(event) => setOldestFirst(event.target.checked)} />Oldest jobs first</label>
          </div>
          <RequestMessage loading={!data} error={error || data?.error} />
          {data && !filtered.length && <p className="notice">No jobs match this view.</p>}
          {!id && options && <div className="toolbar job-view-toggle" role="group" aria-label="Job layout">
            <button className={board ? "secondary" : ""} aria-pressed={!board} onClick={() => setBoard(false)}>List</button>
            <button className={board ? "" : "secondary"} aria-pressed={board} onClick={() => { setBoard(true); setFilter("all"); }}>Status board</button>
          </div>}
          <div className={board && !id ? "job-rows board-fallback" : "job-rows"}>{filtered.map(renderJob)}</div>
          {board && !id && <div className="job-board">{Object.entries(labels).slice(0, 5).filter(([status]) => status !== "cancelled" || filtered.some(job => job.status === status)).map(([status, title]) => {
            const group = filtered.filter((job) => job.status === status);
            return <section key={status} aria-label={title}><h3>{title} <span className="badge neutral">{group.length}</span></h3>
              <div className="job-rows">{group.map(job=>{
                const next = status==="reserved" ? "at_lab" : status==="at_lab" ? "ready" : status==="ready" ? "collected" : "";
                const review = (action:string) => props.navigate(counterRoute("/jobs",job.branchId ?? props.branchId,{job:job.id,action}));
                return <article className="job-ticket" key={job.id}>
                  <button className="stub" onClick={()=>review("")} aria-label={"Open "+job.reference}>Job<strong>{job.reference.replace(/^J-/,"")}</strong></button>
                  <div><b>{job.patientName || job.lab}</b><p>{job.supplier}</p>
                    <small>{props.session.branches.find(b=>b.id===(job.branchId ?? props.branchId))?.name} · Promised {job.promisedOn}</small>
                    {job.overdue && <span className="badge down">Overdue</span>}
                    {job.daysAtLab !== null && <small>{job.daysAtLab} days at lab</small>}
                    <button className={next==="collected"?"":"secondary"} onClick={()=>review(canWork ? next : "")}>
                      {canWork && next ? next==="at_lab"?"Send to lab":next==="ready"?"Mark ready":"Review pickup":"View job"}</button>
                    {canReview && ["ready","at_lab"].includes(job.status) && <button className="link" onClick={()=>review("move_back")}>Move back</button>}
                  </div>
                </article>;
              })}{!group.length && <p className="muted">No jobs</p>}</div></section>;
          })}</div>}
        </div>
        {id && <JobDetail key={id} props={props} id={id} canWork={canWork} canReview={canReview} canCounter={canCounter} />}
      </div>}
  </>;
}
