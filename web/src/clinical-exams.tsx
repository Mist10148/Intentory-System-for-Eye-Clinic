import { useState, type FormEvent } from "react";
import { examSections, newCorrection, type ExamData, type ExamDiagnosis, type ExamField, type ExamValues } from "../../src/api/ops/exam-fields";
import { useData, query } from "./api";
import { manilaTime } from "./clinical-appointments";
import { patientRoute, type PatientProps } from "./clinical-patients";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Visit = { id: string; patientId: string; branchId: string; clinician: string; visitDate: string; version: number;
  status: "draft" | "finalized"; data: ExamData };
type Revision = { version: number; data: ExamData; actor: string; createdAt: string; reason: string };
type VisitDetail = Omit<Visit, "data" | "clinician"> & { history: Revision[] };
type Change = { key: string; label: string; current: string | boolean | null; before: string | boolean | null; delta: number | null; highlight: boolean };
type Visits = { visits: Visit[]; threshold: number; comparisons: Change[][] };
type Diagnosis = { id: string; name: string; active: boolean };
export type Rx = { id: string; patientId: string; encounterId: string; version: number; encounterVersion: number; issuerName: string;
  issuerLicense: string; snapshot: ExamValues; validUntil: string; followUpDue: string; issuedAt: string; valid: boolean };
const emptyExam: ExamData = { values: {}, diagnoses: [] };
const dateToday = () => new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone: "Asia/Manila" }).format(new Date());
const visitUrl = (props: ViewProps, id: string, visit: string) => patientRoute(props.branchId, { patient: id, tab: "checkups", visit });

function ExamInput({ field, value, update }: { field: ExamField; value?: string | boolean; update: (value: string | boolean) => void }) {
  if (field.kind === "check") return <label className="check">
    <input type="checkbox" checked={value === true} onChange={(event) => update(event.target.checked)} />{field.label}
  </label>;
  if (field.kind === "select") return <label>{field.label}
    <select aria-label={field.label} value={String(value ?? "")} onChange={(event) => update(event.target.value)}>
      <option value="">Select</option>{field.choices?.map((choice) => <option key={choice}>{choice}</option>)}
    </select></label>;
  if (field.key === "complaint" || field.key === "notes") return <label className="full">{field.label}
    <textarea maxLength={3000} value={String(value ?? "")} onChange={(event) => update(event.target.value)} />
  </label>;
  return <label>{field.label}<input maxLength={3000} inputMode={field.kind === "axis" ? "numeric" : field.kind ? "decimal" : undefined}
    value={String(value ?? "")} onChange={(event) => update(event.target.value)} /></label>;
}

function VisitForm({ args, visit, previous, close }: { args: PatientProps; visit?: VisitDetail; previous?: ExamData; close: () => void }) {
  const { props, patient, base } = args;
  const current = visit?.history[0]?.data ?? emptyExam;
  const [values, setValues] = useState<ExamValues>(current.values);
  const [diagnoses, setDiagnoses] = useState<ExamDiagnosis[]>(current.diagnoses);
  const [visitDate, setVisitDate] = useState(visit?.visitDate ?? dateToday());
  const [reason, setReason] = useState("");
  const options = useData<Diagnosis[]>(base + "/diagnoses", props.token, props.revision);
  const mutation = useSave(props);
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = { values, diagnoses: diagnoses.map(({ diagnosisId, eye, notes }) => ({ diagnosisId, eye, notes })) };
    if (visit) {
      void mutation.save(base + `/encounters/${visit.id}`, "PUT", { version: visit.version, visitDate, reason, data },
        visit.status === "finalized" ? "Amendment saved." : "Checkup saved.", close);
    } else {
      void mutation.save<{ id: string }>(base + `/patients/${patient.id}/encounters`, "POST", { visitDate, data },
        "Checkup draft created.", ({ id }) => props.navigate(visitUrl(props, patient.id, id)));
    }
  }
  return <section className="panel editor"><h2>{visit?.status === "finalized" ? "Amend checkup" : visit ? "Edit checkup draft" : "New checkup"}</h2>
    <form onSubmit={save} onChange={() => props.setDirty(true)}>
      <div className="field-grid">
        <label>Visit date<input type="date" value={visitDate} required readOnly={visit?.status === "finalized"}
          onChange={(event) => setVisitDate(event.target.value)} /></label>
        {visit?.status === "finalized" && <label>Amendment reason<input value={reason} maxLength={400} required onChange={(event) => setReason(event.target.value)} /></label>}
      </div>
      {previous && visit?.status !== "finalized" && <div className="actions"><button type="button" className="secondary" onClick={() => {
        const earlier = Object.fromEntries(newCorrection.map((field) => [field.key, previous.values[field.key] ?? ""]));
        setValues((state) => ({ ...state, ...earlier }));
        props.setDirty(true);
      }}>Copy previous values</button></div>}
      {examSections.map((section) => <fieldset key={section.title} className="document-line clinical-group">
        <legend>{section.title}</legend>
        <div className={section.title === "New correction" || section.title === "Old correction" ? "field-grid correction" : "field-grid"}>{section.fields.map((field) => <ExamInput key={field.key} field={field} value={values[field.key]}
          update={(value) => setValues((state) => ({ ...state, [field.key]: value }))} />)}</div>
      </fieldset>)}
      <fieldset className="document-line clinical-group"><legend>Diagnoses</legend>
        <RequestMessage error={options?.error} loading={!options} />
        {diagnoses.map((entry, index) => {
          function change(patch: Partial<ExamDiagnosis>) {
            setDiagnoses((state) => state.map((value, i) => i === index ? { ...value, ...patch } : value));
          }
          return <div className="field-grid diagnosis-row" key={index}>
            <label>Diagnosis {index + 1}<select value={entry.diagnosisId ?? ""} onChange={(event) =>
              change({ diagnosisId: event.target.value || null, name: undefined })}>
              <option value="">Free text</option>
              {entry.diagnosisId && !options?.data?.some((option) => option.id === entry.diagnosisId) &&
                <option value={entry.diagnosisId}>{entry.name ?? "Recorded diagnosis"}</option>}
              {options?.data?.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select></label>
            <label>Eye<select value={entry.eye} onChange={(event) => change({ eye: event.target.value as ExamDiagnosis["eye"] })}>
              <option>OD</option><option>OS</option><option>OU</option>
            </select></label>
            <label>Diagnosis notes<input maxLength={600} value={entry.notes} onChange={(event) => change({ notes: event.target.value })} /></label>
            <button type="button" className="secondary" onClick={() => {
              setDiagnoses((state) => state.filter((_, i) => index !== i)); props.setDirty(true);
            }}>Remove diagnosis</button>
          </div>;
        })}
        <button type="button" disabled={diagnoses.length >= 30} className="secondary" onClick={() => {
          setDiagnoses((state) => [...state, { diagnosisId: null, eye: "OU", notes: "" }]); props.setDirty(true);
        }}>Add diagnosis</button>
      </fieldset>
      <p className="muted">Upload visit attachments from the saved checkup or Documents tab.</p>
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={mutation.busy}>{visit?.status === "finalized" ? "Save amendment" : "Save checkup"}</button>
        <button type="button" className="secondary" onClick={close}>Cancel</button></div>
    </form>
  </section>;
}

function ExamReadout({ data }: { data: ExamData }) {
  return <>
    <div className="cards">{examSections.map((section) => {
      const filled = section.fields.filter((field) => data.values[field.key] !== undefined && data.values[field.key] !== "");
      return filled.length > 0 && <section className="document-line" key={section.title}><h2>{section.title}</h2>
        <dl className="profile-values">{filled.map((field) => <div key={field.key}><dt>{field.label}</dt>
          <dd>{typeof data.values[field.key] === "boolean" ? data.values[field.key] ? "Yes" : "No" : data.values[field.key]}</dd>
        </div>)}</dl>
      </section>;
    })}</div>
    {data.diagnoses.length > 0 && <section className="document-line clinical-group"><h2>Diagnoses</h2><ul>
      {data.diagnoses.map((entry, index) => <li key={index}>{entry.eye} · {[entry.name, entry.notes].filter(Boolean).join(" · ")}</li>)}
    </ul></section>}
  </>;
}

function VisitView({ args, id, prior }: { args: PatientProps; id: string; prior?: ExamData }) {
  const { props, patient, base } = args;
  const found = useData<VisitDetail>(base + `/encounters/${id}`, props.token, props.revision);
  const mutation = useSave(props);
  const [editing, setEditing] = useState(false);
  const visit = found?.data;
  const editable = visit?.branchId === props.branchId && props.session.branches.some((branch) => branch.id === props.branchId && branch.active);
  const close = () => { if (props.canDiscard()) { props.setDirty(false); setEditing(false); } };
  return <>
    <div className="toolbar"><button className="secondary" onClick={() => props.navigate(patientRoute(props.branchId, {
      patient: patient.id, tab: "checkups",
    }))}>Back to checkups</button></div>
    <RequestMessage loading={!found} error={found?.error || (visit && visit.patientId !== patient.id ? "Checkup not found for this patient." : "")} />
    {visit?.patientId === patient.id && <>
      <section className="panel item-detail">
        <div className="record-header"><div><h2>Checkup · {visit.visitDate}</h2>
          <p>{visit.status === "draft" ? "Draft" : "Finalized"} · Version {visit.version}</p></div>
          {editable && !editing && <button className="secondary" onClick={() => setEditing(true)}>{visit.status === "finalized" ? "Amend checkup" : "Edit draft"}</button>}
        </div>
        {!editing && <ExamReadout data={visit.history[0].data} />}
        <div className="actions"><button className="secondary" onClick={() => props.navigate(patientRoute(props.branchId, {
          patient: patient.id, tab: "documents", visit: visit.id,
        }))}>Visit attachments</button>
          {editable && !editing && visit.status === "draft" && <button disabled={mutation.busy} onClick={() => void mutation.save(
            base + `/encounters/${id}/finalize`, "POST", { version: visit.version }, "Checkup finalized.",
          )}>Finalize checkup</button>}</div>
        <RequestMessage error={mutation.error} />
      </section>
      {editing && <VisitForm key={visit.version} args={args} visit={visit} previous={prior} close={close} />}
      {editable && !editing && visit.status === "finalized" && <section className="panel editor">
        <h2>Issue prescription</h2><p className="muted">Issue from checkup version {visit.version}.</p>
        <form onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          void mutation.save<{ id: string }>(base + `/encounters/${id}/prescriptions`, "POST",
            { version: visit.version, validUntil: fields.get("valid") }, "Prescription issued.", () => props.navigate(
              patientRoute(props.branchId, { patient: patient.id, tab: "prescriptions" }),
            ));
        }}>
          <label>Valid through<input name="valid" type="date" min={visit.visitDate} required /></label>
          <div className="actions"><button disabled={mutation.busy}>Issue prescription</button></div>
        </form>
      </section>}
      <section className="panel"><h2>Checkup history</h2>
        {visit.history.map((revision) => <details className="document-action" key={revision.version}>
          <summary>Version {revision.version} · {revision.actor} · {revision.reason}</summary>
          <p>{manilaTime.format(new Date(revision.createdAt))}</p><ExamReadout data={revision.data} />
        </details>)}
      </section>
    </>}
  </>;
}

const trendFields = newCorrection.filter((field) => /Sphere|Cylinder/.test(field.key));
function valueText(value: string | boolean | null) {
  return value === null || value === "" ? "—" : typeof value === "boolean" ? value ? "Yes" : "No" : value;
}
function Trends({ visits }: { visits: Visit[] }) {
  const chronological = [...visits].reverse();
  const readings = trendFields.flatMap((field) => chronological.map((visit) => visit.data.values[field.key]))
    .filter((value): value is string => typeof value === "string" && value !== "").map(Number);
  const low = Math.min(0, ...readings);
  const high = Math.max(1, ...readings);
  const x = (i: number) => 42 + i * 338 / Math.max(1, chronological.length - 1);
  const y = (n: number) => 133 - (n - low) * 113 / (high - low);
  const palette = ["#08695a", "#005fb8", "#95490a", "#714688"];
  return <section className="panel item-detail"><h2>Sphere and cylinder over time</h2>
    {readings.length > 0 && <>
      <svg viewBox="0 0 410 158" role="img" aria-label="Sphere and cylinder by eye in diopters. All readings and dates are in the following table."
        className="clinical-chart">
        <path d="M42 15V133H386" stroke="#859e98" fill="none" />
        <text x="4" y="22" fontSize="10">{high} D</text><text x="4" y="133" fontSize="10">{low} D</text>
        {trendFields.map((field, series) => <g key={field.key} fill={palette[series]} stroke={palette[series]}>
          {chronological.map((visit, index) => {
            const value = visit.data.values[field.key];
            const former = chronological[index - 1]?.data.values[field.key];
            if (typeof value !== "string" || !value) return null;
            return <g key={visit.id}>
              {typeof former === "string" && former && <line x1={x(index - 1)} y1={y(Number(former))}
                x2={x(index)} y2={y(Number(value))} strokeWidth="1.6" strokeDasharray={series % 2 ? "4 3" : undefined} />}
              <circle cx={x(index)} cy={y(Number(value))} r="3"><title>{visit.visitDate} · {field.label} {value}</title></circle>
            </g>;
          })}
        </g>)}
      </svg>
      <ul className="trend-legend">{trendFields.map((field, i) => <li key={field.key} style={{ color: palette[i] }}>{field.label}</li>)}</ul>
    </>}
    <div className="table-region" tabIndex={0} role="region" aria-label="Historical sphere and cylinder values">
      <table><thead><tr><th scope="col">Visit date</th>{trendFields.map((field) => <th scope="col" key={field.key}>{field.label}</th>)}</tr></thead>
        <tbody>{chronological.map((visit) => <tr key={visit.id}><th scope="row">{visit.visitDate}</th>
          {trendFields.map((field) => <td className="number" key={field.key}>{valueText(visit.data.values[field.key] ?? null)}</td>)}
        </tr>)}</tbody></table>
    </div>
  </section>;
}

function ExamComparison({ props, base, data }: { props: ViewProps; base: string; data: Visits }) {
  const completed = data.visits.filter((visit) => visit.status === "finalized");
  const mutation = useSave(props);
  const latest = completed.slice(0, 3);
  const rows = [...new Map(data.comparisons.flat().map((field) => [field.key, field.label]))];
  return <>
    <section className="panel item-detail"><h2>Compare checkups</h2>
      <form className="toolbar" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void mutation.save(base + "/comparison-threshold", "PUT", { threshold: Number(fields.get("threshold")) }, "Comparison threshold saved.");
      }}>
        <label>Highlight changes from (D)<input name="threshold" key={data.threshold} defaultValue={data.threshold}
          type="number" min=".01" max="99.99" step=".01" required /></label>
        <button className="secondary" disabled={mutation.busy}>Save threshold</button>
      </form>
      <RequestMessage error={mutation.error} />
      <div className="table-region" tabIndex={0} role="region" aria-label="Checkup comparison">
        <table><thead><tr><th scope="col">Field</th>{latest.map((visit) => <th key={visit.id} scope="col">{visit.visitDate}</th>)}</tr></thead>
          <tbody>{rows.map(([key, label]) => <tr key={key}><th scope="row">{label}</th>
            {latest.map((visit, index) => {
              const cell = data.comparisons[index]?.find((item) => item.key === key);
              return <td key={visit.id} className={cell?.highlight ? "clinical-highlight" : undefined}>
                {valueText(cell?.current ?? null)}
                {cell?.delta !== null && cell?.delta !== undefined && <small>{cell.delta >= 0 ? "+" : ""}{cell.delta.toFixed(2)}
                  {cell.highlight ? " · At or above threshold" : ""}</small>}
              </td>;
            })}</tr>)}</tbody>
        </table>
      </div>
    </section>
    <Trends visits={completed} />
  </>;
}

export function Checkups({ args, visitId }: { args: PatientProps; visitId?: string }) {
  const { props, patient, base } = args;
  const data = useData<Visits>(base + `/patients/${patient.id}/encounters`, props.token, props.revision);
  const [adding, setAdding] = useState(false);
  const [comparison, setComparison] = useState(false);
  const prior = data?.data?.visits.find((visit) => visit.id !== visitId && visit.status === "finalized")?.data;
  if (visitId) return <VisitView args={args} id={visitId} prior={prior} />;
  return <>
    <div className="toolbar">
      <button onClick={() => setAdding(true)} disabled={adding}>New checkup</button>
      {data?.data?.visits.some((visit) => visit.status === "finalized") && <button className="secondary" onClick={() => setComparison(!comparison)}>
        {comparison ? "Hide comparison" : "Compare checkups"}</button>}
    </div>
    {adding && <VisitForm args={args} previous={prior} close={() => {
      if (props.canDiscard()) { props.setDirty(false); setAdding(false); }
    }} />}
    <RequestMessage error={data?.error} loading={!data} />
    {comparison && data?.data && <ExamComparison props={props} base={base} data={data.data} />}
    {data?.data?.visits.length === 0 && <p className="notice">No checkups recorded.</p>}
    <div className="cards">{data?.data?.visits.map((visit) => <article className="panel record-card" key={visit.id}>
      <h2>{visit.visitDate} · {visit.data.values.visitType || "Checkup"}</h2>
      <p>{visit.clinician} · {visit.status === "draft" ? "Draft" : "Finalized"} · v{visit.version}</p>
      <button className="link" onClick={() => props.navigate(visitUrl(props, patient.id, visit.id))}>View checkup</button>
    </article>)}</div>
  </>;
}

export function PrescriptionList(args: PatientProps) {
  const { props, patient, base } = args;
  const rx = useData<Rx[]>(base + `/patients/${patient.id}/prescriptions`, props.token, props.revision);
  const mutation = useSave(props);
  const [printing, setPrinting] = useState("");
  return <>
    <RequestMessage error={rx?.error ?? mutation.error} loading={!rx} />
    {rx?.data?.length === 0 && <p className="notice">No prescriptions issued.</p>}
    <div className="document-lines">{rx?.data?.map((record, index) => <article className="panel record-card" key={record.id}>
      <div className="record-header"><h2>Prescription · v{record.version}</h2>
        <span className={record.valid ? "badge" : "badge down"}>{record.valid ? "Valid" : "Expired"}</span></div>
      <p>{record.issuerName} · {record.issuerLicense} · Valid through {record.validUntil}</p>
      <p className="muted">Follow-up {record.followUpDue} · Checkup version {record.encounterVersion}</p>
      <RxValues snapshot={record.snapshot} />
      <div className="actions">
        <button className="secondary" onClick={() => setPrinting(record.id)}>Open printable slip</button>
        {index === 0 && record.valid && <button disabled={mutation.busy} onClick={() =>
          void mutation.save<{ id: string }>(base + `/prescriptions/${record.id}/handoff`, "POST", undefined, "Handoff ready.",
            ({ id }) => {
              const assigned = props.session.branches.find((branch) => branch.id === props.branchId);
              const route = assigned?.roles.includes("counter") ? "/checkout" : "/handoffs";
              props.navigate(route + "?" + query({ branch: props.branchId, handoff: id }));
            })}>
          Start sale handoff
        </button>}
      </div>
    </article>)}</div>
    {printing && <PrintSlip key={printing} args={args} id={printing} close={() => setPrinting("")} />}
  </>;
}

export function RxValues({ snapshot }: { snapshot: ExamValues }) {
  return <>
    <div className="lenses" aria-hidden="true">
      {["OD","OS"].map(eye => <div key={eye}>
        <b>{eye === "OD" ? "Right eye" : "Left eye"} ({eye})</b>
        <div className="lens"><strong>{snapshot["new"+eye+"Sphere"] || "—"}</strong>
          <span>Sphere (D)</span>
          <span>Cyl {snapshot["new"+eye+"Cylinder"] || "—"} · Axis {snapshot["new"+eye+"Axis"] || "—"}</span>
        </div>
      </div>)}
    </div>
    <dl className="profile-values">{newCorrection.filter((field) => Boolean(snapshot[field.key])).map((field) => <div key={field.key}>
    <dt>{field.label}</dt><dd>{snapshot[field.key]}</dd></div>)}</dl></>;
}

function PrintSlip({ args, id, close }: { args: PatientProps; id: string; close: () => void }) {
  const { props, base } = args;
  const result = useData<Rx & { patientName: string; patientNumber: string; branchName: string }>(
    base + `/prescriptions/${id}/print`, props.token,
  );
  const slip = result?.data;
  return <section className="panel clinical-group">
    <RequestMessage error={result?.error} loading={!result} />
    {slip && <article className="prescription-slip">
      <h2>Optical prescription</h2><p>{slip.branchName}</p><p>{slip.patientName} · {slip.patientNumber}</p>
      <p>Issued {manilaTime.format(new Date(slip.issuedAt))} · Valid through {slip.validUntil}</p>
      <p>Prescription version {slip.version}</p><RxValues snapshot={slip.snapshot} />
      <p>Optometrist {slip.issuerName} · License {slip.issuerLicense}</p>
    </article>}
    <div className="actions"><button disabled={!slip} onClick={() => window.print()}>Print prescription</button>
      <button className="secondary" onClick={close}>Close slip</button></div>
  </section>;
}
