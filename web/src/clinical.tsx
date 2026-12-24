import { useEffect, useRef, useState } from "react";
import { downloadFile, fileUrl, query, useData } from "./api";
import { manilaTime } from "./clinical-appointments";
import { Checkups, PrescriptionList, RxValues } from "./clinical-exams";
import { patientName, patientRoute, PatientDirectory, PatientHome, PatientOverview, ProfileForm, type Patient, type PatientProps } from "./clinical-patients";
import { ChooseBranch } from "./counter-forms";
import { PageButtons } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";
import { money } from "./procurement";
import type { ExamValues } from "../../src/api/ops/exam-fields";

type RouteProps = ViewProps & { params: URLSearchParams };
type Document = { id: string; name: string; category: string; mediaType: string; encounterId: string | null; createdAt: string };
type Recall = { id: string; cycleDate: string; status: string; channel: string; createdAt: string;
  events: { status: string; createdAt: string }[] };
type Handoff = { id: string; version: number; prescriptionId: string; patientId: string; patientNumber: string; patientName: string;
  snapshot?: ExamValues; valid: boolean; createdAt?: string };

function fileBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(file);
  });
}

function Documents({ args, visit }: { args: PatientProps; visit?: string }) {
  const { props, patient, base } = args;
  const path = `${base}/patients/${patient.id}/documents`;
  const docs = useData<Document[]>(path, props.token, props.revision);
  const mutation = useSave(props);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<{ url: string; name: string }>();
  const visible = docs?.data?.filter((document) => !visit || document.encounterId === visit);
  return <>
    {visit && <div className="toolbar"><button className="secondary" onClick={() => props.navigate(patientRoute(props.branchId, {
      patient: patient.id, tab: "checkups", visit,
    }))}>Back to exam</button></div>}
    {patient.signs && <section className="panel editor">
      <h2>{visit ? "Visit attachments" : "Patient documents"}</h2>
      <form onChange={() => props.setDirty(true)} onSubmit={async (event) => {
        event.preventDefault();
        if (uploading) return;
        const form = event.currentTarget;
        const formData = new FormData(form);
        const file = formData.get("file");
        setError("");
        if (!(file instanceof File) || !file.size || file.size > 2 * 1024 * 1024) {
          setError("Choose a PDF, PNG or JPEG up to 2 MiB.");
          return;
        }
        setUploading(true);
        try {
          await mutation.save(path, "POST", { name: file.name, category: formData.get("category"),
            encounterId: visit ?? null, content: await fileBase64(file) }, "Document saved.", () => form.reset());
        } catch (problem) { setError(problem instanceof Error ? problem.message : "Document could not be uploaded."); }
        finally { setUploading(false); }
      }}>
        <div className="field-grid">
          <label>Document category<select name="category" defaultValue={visit ? "Fundus" : "Other document"}>
            {!visit && <option>Profile photo</option>}<option>Fundus</option><option>Topography</option>
            <option>Old prescription</option><option>Other document</option>
          </select></label>
          <label>File (up to 2 MiB)<input name="file" type="file" accept="application/pdf,image/png,image/jpeg" required /></label>
        </div>
        <RequestMessage error={error || mutation.error} />
        <div className="actions"><button disabled={uploading || mutation.busy}>Upload document</button></div>
      </form>
    </section>}
    <RequestMessage error={docs?.error} loading={!docs} />
    {visible?.length === 0 && <p className="notice">No documents recorded.</p>}
    {preview && <section className="panel item-detail"><h2>{preview.name}</h2>
      <img className="clinical-preview" src={preview.url} alt={preview.name} />
      <div className="actions"><button type="button" className="secondary" onClick={() => setPreview(undefined)}>Close preview</button></div>
    </section>}
    <div className="cards">{visible?.map((document) => <article className="panel record-card" key={document.id}>
      <h2>{document.name}</h2><p>{document.category} · {manilaTime.format(new Date(document.createdAt))}</p>
      <div className="actions">
        {document.mediaType.startsWith("image/") && <button className="secondary" onClick={() => void fileUrl(
          base + "/documents/" + document.id, props.token,
        ).then((url) => setPreview({ url, name: document.name })).catch((problem) => setError(problem.message))}>Preview image</button>}
        <button className="secondary" onClick={() => void downloadFile(
          base + "/documents/" + document.id, props.token, document.name,
        ).catch((problem) => setError(problem.message))}>Download</button>
      </div>
    </article>)}</div>
  </>;
}

function Recalls({ props, patient, base }: PatientProps) {
  const path = `${base}/patients/${patient.id}/recalls`;
  const result = useData<{ recalls: Recall[]; syntheticDelivery: boolean }>(path, props.token, props.revision);
  const mutation = useSave(props);
  return <>
    <section className="panel item-detail"><h2>Recall reminders</h2>
      <p>Queue one reminder for the current due cycle when the patient has authorized the preferred contact method.</p>
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={mutation.busy} onClick={() => void mutation.save(path, "POST", undefined, "Recall queue updated.")}>
        Confirm recall request
      </button></div>
    </section>
    <RequestMessage error={result?.error} loading={!result} />
    {result?.data?.recalls.length === 0 && <p className="notice">No recalls recorded in this branch.</p>}
    <div className="cards">{result?.data?.recalls.map((row) => <article className="panel record-card" key={row.id}>
      <h2>Due {row.cycleDate}</h2><p>{row.channel.toUpperCase()} · {row.status}</p>
      <ul>{row.events.map((event, index) => <li key={index}>{event.status} · {manilaTime.format(new Date(event.createdAt))}</li>)}</ul>
      {result.data?.syntheticDelivery && ["queued", "failed"].includes(row.status) && <div className="actions">
        <button disabled={mutation.busy} onClick={() => void mutation.save(
          base + `/recalls/${row.id}/deliver`, "POST", { simulateFailure: false }, "Reminder marked as sent. No message leaves the demo.",
        )}>{row.status === "failed" ? "Send again" : "Send reminder"}</button>
      </div>}
    </article>)}</div>
  </>;
}

function PatientOrders({ props, patient }: { props: RouteProps; patient: Patient }) {
  const result = useData<{ id: string; jobId?: string; status?: string; promisedOn?: string; createdAt: string;
    total: number; paid: number; balance: number; payer?: string; discountKind?: string }[]>(
    `/counter/${props.branchId}/patients/${patient.id}/orders`, props.token, props.revision);
  const roles = props.session.branches.find((branch) => branch.id === props.branchId)?.roles ?? [];
  return <section className="panel"><h2>Orders and payments</h2>
    <RequestMessage loading={!result} error={result?.error} />
    {result?.data?.length === 0 && <p className="muted">No customer orders or payments recorded.</p>}
    <div className="document-lines">{result?.data?.map((sale) => <article className="document-line" key={sale.id}>
      <strong>{manilaTime.format(new Date(sale.createdAt))}</strong>
      <p>{money(sale.total)} total · {money(sale.paid)} paid · {money(Math.abs(sale.balance))} {sale.balance < 0 ? "credit" : "due"}</p>
      {sale.payer && <p>Billed to {sale.payer}</p>}
      {sale.discountKind && <p>Discount · {sale.discountKind.toUpperCase()}</p>}
      {sale.status && <p>Job · {sale.status.replaceAll("_", " ")} · Promised {sale.promisedOn}</p>}
      <div className="actions">
        {roles.includes("counter") && <button className="link" onClick={() => props.navigate("/sales?" + query({ branch: props.branchId, sale: sale.id }))}>Open sale</button>}
        {sale.jobId && roles.includes("counter") && <button className="link"
          onClick={() => props.navigate("/jobs?" + query({ branch: props.branchId, job: sale.jobId! }))}>Open job</button>}
      </div>
    </article>)}</div>
  </section>;
}

export function Patients(props: RouteProps) {
  const branch = props.session.branches.find((item) => item.id === props.branchId);
  const owner = props.session.actor.owner;
  const signs = branch?.roles.includes("optometrist") ?? false;
  const sells = Boolean(branch?.active && branch.roles.includes("counter"));
  const editable = Boolean(branch?.active && (owner || signs || sells));
  const id = props.params.get("patient") || "";
  const tab = props.params.get("tab") || "home";
  const visit = props.params.get("visit") || undefined;
  const base = `/clinical/${props.branchId}`;
  const record = useData<Patient>(props.branchId && id ? `${base}/patients/${id}` : null, props.token, props.revision);
  // A background refresh must not close a form someone is typing in, so the last copy stays until the new one arrives.
  const held = useRef<{ id: string; data: Patient }>(undefined);
  if (record?.data) held.current = { id, data: record.data };
  const patient = record?.data ?? (!record && held.current?.id === id ? held.current.data : undefined);
  const fallback = props.session.branches.find((item) => item.active && (owner || item.roles.length > 0))?.id;
  useEffect(() => {
    if (!props.branchId && fallback) props.navigate(patientRoute(fallback, tab === "home" ? {} : { tab }));
  }, [props.branchId, fallback]);
  // On a phone the list sits above the record, so opening a patient or a form moves down to it.
  const chartArea = useRef<HTMLDivElement>(null);
  const opened = [id, props.params.get("new"), props.params.get("edit")].join();
  useEffect(() => {
    if ((id || props.params.get("new")) && window.innerWidth <= 980) chartArea.current?.scrollIntoView({ block: "start" });
  }, [opened, Boolean(patient)]);
  if (!props.branchId) return fallback ? null : <p className="notice">Your account has no active branch. Ask the owner to assign one.</p>;
  const clinical = signs || owner;
  const tabs: [string, string][] = [["home", "Summary"], ["overview", "Full details"],
    ...(clinical ? [["checkups", "Eye exams"], ["prescriptions", "Prescriptions"]] as [string, string][] : []),
    ["orders", "Orders and payments"], ...(clinical ? [["documents", "Documents"]] as [string, string][] : []), ...(signs ? [["recalls", "Recalls"]] as [string, string][] : [])];
  const open = (params: Record<string, string>) => props.navigate(patientRoute(props.branchId, params));
  const writing = tab === "checkups" && (props.params.get("create") === "1" || visit);
  const directory = <PatientDirectory key={props.branchId} props={props} base={base} canEdit={editable} selected={id}
    exam={clinical && tab === "checkups"} startExpired={props.params.get("list") === "expired"} startTerm={props.params.get("find") ?? ""} />;
  const chart = props.params.get("new") === "1" && editable
    ? <ProfileForm props={props} base={base} clinical={signs} close={() => open({})} />
    : !id ? <section className="panel empty-state"><h2>Choose a patient</h2>
      <p className="muted">{tab === "checkups" ? "Pick who the exam is for from the list." : "Pick a name from the list, or search by name, phone, ID or birth date."}</p></section>
    : <>
      <RequestMessage error={record?.error} loading={!patient && !record} />
      {patient && (props.params.get("edit") === "1" && editable
        ? <ProfileForm props={props} base={base} patient={patient} clinical={patient.signs} close={() => open({ patient: patient.id })} />
        : <>
          {tab !== "home" && props.params.get("create") !== "1" && <section className="panel patient-heading">
            <span className="avatar" aria-hidden="true">{patient.firstName[0]}{patient.lastName[0]}</span>
            <div><h2>{patientName(patient)}</h2><p className="muted">{patient.patientNumber} · Age {patient.age}</p></div></section>}
          {tab === "home" && <PatientHome props={props} patient={patient} base={base} editable={editable} sells={sells} />}
          {!writing && <div className="toolbar patient-tabs" role="group" aria-label="Patient record sections">{tabs.map(([key, label]) =>
            <button key={key} aria-pressed={key === tab} className={key === tab ? "" : "secondary"}
              onClick={() => open({ patient: patient.id, ...(key === "home" ? {} : { tab: key }) })}>{label}</button>)}</div>}
          {tab === "overview" && <PatientOverview props={props} patient={patient} base={base} editable={editable} />}
          {tab === "orders" && <PatientOrders props={props} patient={patient} />}
          {clinical && tab === "checkups" && <Checkups args={{ props, patient, base }} visitId={visit} />}
          {clinical && tab === "prescriptions" && <PrescriptionList props={props} patient={patient} base={base} />}
          {clinical && tab === "documents" && <Documents args={{ props, patient, base }} visit={visit} />}
          {signs && tab === "recalls" && <Recalls props={props} patient={patient} base={base} />}
          {!tabs.some(([key]) => key === tab) && <p role="alert" className="notice error">This section is unavailable for your role.</p>}
        </>)}
    </>;
  return <div className={writing ? "exam-record" : "patient-record"}>
    {!writing && directory}
    <div className="chart-content" key={props.params.toString()} ref={chartArea}>
      {writing && <button className="link back-search" onClick={() => open({ patient: id, tab: "checkups" })}>Back to exams</button>}
      {chart}
    </div>
  </div>;
}

export function Handoffs(props: RouteProps) {
  const id = props.params.get("handoff");
  const base = `/clinical/${props.branchId}/handoffs`;
  const [page, setPage] = useState(1);
  const list = useData<{ rows: Handoff[]; total: number }>(props.branchId && !id ? base + "?page=" + page : null, props.token, props.revision);
  const detail = useData<Handoff>(props.branchId && id ? base + "/" + id : null, props.token, props.revision);
  const roles = props.session.branches.find((branch) => branch.id === props.branchId)?.roles ?? [];
  if (!props.branchId) return <ChooseBranch props={props} title="Which branch’s handoffs?" route="/handoffs" counterOnly={false} />;
  if (id) return <>
    <div className="toolbar"><button className="secondary" onClick={() => props.navigate("/handoffs?" + query({ branch: props.branchId }))}>Back to handoffs</button></div>
    <RequestMessage loading={!detail} error={detail?.error} />
    {detail?.data && <section className="panel"><h2>{detail.data.patientName}</h2>
      <p>{detail.data.patientNumber} · Prescription v{detail.data.version} · {detail.data.valid ? "Valid" : "Needs a current prescription"}</p>
      <p className="muted">Handoff {detail.data.id}</p>
      {detail.data.snapshot && <RxValues snapshot={detail.data.snapshot} />}
      {detail.data.valid && <div className="actions">
        {roles.includes("counter") && <button onClick={() => props.navigate("/checkout?" + query({ branch: props.branchId, handoff: id }))}>Start sale with this Rx</button>}
        {roles.includes("counter") && <button className="secondary"
          onClick={() => props.navigate("/jobs?" + query({ branch: props.branchId, new: "1", handoff: id }))}>Reserve standalone job</button>}
      </div>}
    </section>}
  </>;
  return <>
    <RequestMessage loading={!list} error={list?.error} />
    {list?.data?.total === 0 && <p className="notice">No prescription handoffs for this branch.</p>}
    <div className="cards">{list?.data?.rows.map((handoff) => <article className="panel record-card" key={handoff.id}>
      <h2>{handoff.patientName}</h2><p>{handoff.patientNumber} · Prescription v{handoff.version}</p>
      <p>{handoff.createdAt && manilaTime.format(new Date(handoff.createdAt))}</p>
      <button className="link" onClick={() => props.navigate("/handoffs?" + query({ branch: props.branchId, handoff: handoff.id }))}>Open handoff</button>
    </article>)}</div>
    {list?.data && <PageButtons page={page} pageSize={24} total={list.data.total} onPage={setPage} />}
  </>;
}

type CatalogEntry = { id: string; name: string; active: boolean };
function DiagnosisEditor({ props, item }: { props: ViewProps; item?: CatalogEntry }) {
  const mutation = useSave(props);
  return <form className="toolbar" onChange={() => props.setDirty(true)} onSubmit={(event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void mutation.save("/clinical-admin/diagnoses" + (item ? `/${item.id}` : ""), item ? "PUT" : "POST",
      { name: fields.get("name"), active: fields.get("active") === "true" }, "Diagnosis catalog saved.", item ? undefined : () => form.reset());
  }}>
    <label>{item ? "Diagnosis name" : "New diagnosis"}<input name="name" required maxLength={120} defaultValue={item?.name} /></label>
    <label>Status<select name="active" defaultValue={String(item?.active ?? true)}>
      <option value="true">Active</option><option value="false">Retired</option></select></label>
    <button disabled={mutation.busy}>{item ? "Save diagnosis" : "Add diagnosis"}</button>
    <RequestMessage error={mutation.error} />
  </form>;
}

export function ClinicalAdmin(props: ViewProps) {
  const rows = useData<CatalogEntry[]>("/clinical-admin/diagnoses", props.token, props.revision);
  const mutation = useSave(props);
  const issuers = useData<{ id: string; name: string; license: string | null }[]>("/clinical-admin/issuers", props.token, props.revision);
  return <>
    <section className="panel editor"><h2>Prescription issuers</h2>
      <RequestMessage error={issuers?.error ?? mutation.error} loading={!issuers} />
      {issuers?.data?.length === 0 && <p className="muted">Assign an optometrist to a branch before configuring their license.</p>}
      {Boolean(issuers?.data?.length) && <form className="toolbar" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        void mutation.save("/clinical-admin/issuers/" + fields.get("staff"), "PUT", { license: fields.get("license") },
          "Issuer license saved.", () => form.reset());
      }}>
        <label>Optometrist<select name="staff" required><option value="">Choose staff</option>
          {issuers?.data?.map((item) => <option key={item.id} value={item.id}>{item.name}{item.license ? " · " + item.license : ""}</option>)}</select></label>
        <label>License number<input name="license" maxLength={80} required /></label><button disabled={mutation.busy}>Save issuer</button>
      </form>}
    </section>
    <section className="panel editor"><h2>Diagnosis catalog</h2>
      <DiagnosisEditor props={props} />
      <RequestMessage error={rows?.error} loading={!rows} />
      {rows?.data?.map((item) => <details key={item.id} className="document-action">
        <summary>{item.name}{item.active ? "" : " · Retired"}</summary><DiagnosisEditor key={item.name + item.active} props={props} item={item} />
      </details>)}
    </section>
  </>;
}
