import { useState, type FormEvent } from "react";
import { examSections, newCorrection, type ExamData, type ExamDiagnosis, type ExamField, type ExamValues } from "../../src/api/ops/exam-fields";
import { cylinderText, parseDiopter } from "../../src/api/ops/prescription-values";
import { useData, query } from "./api";
import { manilaTime } from "./clinical-appointments";
import { LensPair, patientName, patientRoute, RxStatus, shortDate, type PatientProps } from "./clinical-patients";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Visit = { id: string; patientId: string; branchId: string; clinician: string; visitDate: string; version: number;
  status: "draft" | "finalized"; data: ExamData };
type Revision = { version: number; data: ExamData; actor: string; createdAt: string; reason: string };
type VisitDetail = Omit<Visit, "data" | "clinician"> & { history: Revision[] };
type Change = { key: string; label: string; current: string | boolean | null; before: string | boolean | null; delta: number | null;
  converted: boolean; highlight: boolean };
type Visits = { visits: Visit[]; threshold: number; comparisons: Change[][] };
type Diagnosis = { id: string; name: string; active: boolean };
export type Rx = { id: string; patientId: string; encounterId: string; version: number; encounterVersion: number; issuerName: string;
  issuerLicense: string; snapshot: ExamValues; validUntil: string; followUpDue: string; issuedAt: string; valid: boolean };
const emptyExam: ExamData = { values: {}, diagnoses: [] };
const dateToday = () => new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone: "Asia/Manila" }).format(new Date());
// A prescription is good for two years unless the optometrist sets another date.
const twoYearsAfter = (day: string) => {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCFullYear(date.getUTCFullYear() + 2);
  return date.toISOString().slice(0, 10);
};
const refractionColumns = ["Sphere", "Cylinder", "Axis", "Add", "Visual acuity"];
const refractionKeys = (eye: string) => ["Sphere", "Cylinder", "Axis", "Add"].map((key) => "new" + eye + key).concat("vaDistanceBestcorrected" + eye);
function refractionProblems(values: ExamValues) {
  return ["OD", "OS"].flatMap((eye) => {
    const [sphere, cylinder, axis, add] = refractionKeys(eye);
    const entry = (key: string) => String(values[key] ?? "").trim();
    const turned = entry(cylinder!) !== "" && parseDiopter(entry(cylinder!), "cylinder") !== 0;
    return [
      entry(sphere!) && parseDiopter(entry(sphere!)) === null && sphere!,
      entry(cylinder!) && parseDiopter(entry(cylinder!), "cylinder") === null && cylinder!,
      (entry(axis!) || turned) && !(/^\d{1,3}$/.test(entry(axis!)) && Number(entry(axis!)) >= 1 && Number(entry(axis!)) <= 180) && axis!,
      entry(add!) && parseDiopter(entry(add!)) === null && add!,
    ].filter((key): key is string => Boolean(key));
  });
}
function startSale({ props, base }: PatientProps, mutation: ReturnType<typeof useSave>, prescription: string) {
  void mutation.save<{ id: string }>(base + `/prescriptions/${prescription}/handoff`, "POST", undefined, "Handoff ready.", ({ id }) => {
    const assigned = props.session.branches.find((branch) => branch.id === props.branchId);
    props.navigate((assigned?.roles.includes("counter") ? "/checkout" : "/handoffs") + "?" + query({ branch: props.branchId, handoff: id }));
  });
}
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
  const [values, setValues] = useState<ExamValues>(visit ? current.values : { visitType: "New exam", followUp: "12" });
  const [problems, setProblems] = useState<string[]>([]);
  const [diagnoses, setDiagnoses] = useState<ExamDiagnosis[]>(current.diagnoses);
  const [visitDate, setVisitDate] = useState(visit?.visitDate ?? dateToday());
  const [reason, setReason] = useState("");
  const options = useData<Diagnosis[]>(base + "/diagnoses", props.token, props.revision);
  const mutation = useSave(props);
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = refractionProblems(values);
    setProblems(found);
    if (found.length) { document.getElementById("exam-" + found[0])?.focus(); return; }
    const data = { values, diagnoses: diagnoses.map(({ diagnosisId, eye, notes }) => ({ diagnosisId, eye, notes })) };
    if (visit) {
      void mutation.save(base + `/encounters/${visit.id}`, "PUT", { version: visit.version, visitDate, reason, data },
        visit.status === "finalized" ? "Amendment saved." : "Exam saved.", close);
    } else {
      void mutation.save<{ id: string }>(base + `/patients/${patient.id}/encounters`, "POST", { visitDate, data },
        "Exam draft created.", ({ id }) => props.navigate(visitUrl(props, patient.id, id)));
    }
  }
  const grouped = new Set([...refractionKeys("OD"), ...refractionKeys("OS"), "followUp"]);
  const lenses = String(values.newLens ?? "").split(", ").filter(Boolean);
  const updateValue = (key:string,value:string) => {
    setValues(state=>({...state,[key]:value})); setProblems(state=>state.filter(item=>item!==key)); props.setDirty(true);
  };
  const copy = previous && visit?.status !== "finalized" && <button type="button" className="secondary" onClick={() => {
    const earlier = Object.fromEntries(newCorrection.map((field) => [field.key, previous.values[field.key] ?? ""]));
    setValues((state) => ({ ...state, ...earlier }));
    setProblems([]);
    props.setDirty(true);
  }}>Copy previous values</button>;
  return <section className="exam-editor">{visit && <h2>{visit?.status === "finalized" ? "Amend exam" : visit ? "Edit exam draft" : "New eye exam"}</h2>}
    <form onSubmit={save} onChange={() => props.setDirty(true)}>
      {!visit ? <section className="panel exam-patient">
        <span className="avatar" aria-hidden="true">{patient.firstName[0]}{patient.lastName[0]}</span>
        <div><h2>{patientName(patient)}</h2><p className="muted">{patient.patientNumber} · born {shortDate(patient.birthDate)}</p></div>
        <div className="exam-patient-tools"><RxStatus patient={patient} />{copy}</div>
      </section> : copy && <div className="actions">{copy}</div>}
      <section className="panel refraction">
        <span className="rx-mark" aria-hidden="true">℞</span>
        <div className="table-region" role="region" aria-label="Refraction" tabIndex={0}>
          <h2>Refraction</h2>
          <div className="refraction-row" aria-hidden="true"><span />{refractionColumns.map((label) => <span className="refraction-head" key={label}>{label}</span>)}</div>
          {["OD", "OS"].map((eye) => <div key={eye}>
            <div className="refraction-row"><b>{eye === "OD" ? "Right" : "Left"} (<abbr title={eye === "OD" ? "Oculus dexter, right eye" : "Oculus sinister, left eye"}>{eye}</abbr>)</b>
              {refractionKeys(eye).map((key, i) => <input key={key} id={"exam-" + key}
                aria-label={eye + " " + ["sphere (D)", "cylinder (D)", "axis (°)", "add (D)", "distance best corrected"][i]}
                aria-invalid={problems.includes(key) || undefined} aria-describedby={problems.includes(key) ? "refraction-error" : undefined}
                value={String(values[key] ?? "")} placeholder={i === 2 ? "1–180" : i === 4 ? "20/20" : "0.00"} maxLength={40} autoComplete="off"
                inputMode={i === 2 ? "numeric" : "text"} onChange={(event) => updateValue(key, event.target.value)} />)}</div>
            <div className="refraction-row refraction-previous"><span>Previous</span>
              {previous ? refractionKeys(eye).map((key, i) => <span key={key}>{(i === 1 ? cylinderText(previous.values, eye) : previous.values[key]) || "—"}</span>)
                : <span className="none">None on file</span>}</div>
          </div>)}
        </div>
        {problems.length > 0 && <p id="refraction-error" role="alert" className="notice error">Check the highlighted boxes. Sphere, cylinder and add are numbers like -2.25, or PL for plano. A cylinder needs an axis from 1 to 180.</p>}
      </section>
      <section className="panel recommendations"><h2>Recommendation</h2>
        <div className="cats">{["Progressive lenses","Single vision lenses","Contact lenses"].map(lens=>
          <button type="button" key={lens} aria-pressed={lenses.includes(lens)} className={lenses.includes(lens)?"":"secondary"}
            onClick={()=>updateValue("newLens",(lenses.includes(lens)?lenses.filter(item=>item!==lens):[...lenses,lens]).join(", "))}>{lens}</button>)}</div>
        <p className="field-label" id="next-exam">Next exam in</p>
        <div className="segmented" role="group" aria-labelledby="next-exam">{["6","12","24"].map(month=>
          <button type="button" key={month} aria-pressed={values.followUp===month}
            onClick={()=>updateValue("followUp",values.followUp===month?"":month)}>{month} months</button>)}</div>
      </section>
      <details className="panel editor" open={Boolean(visit)}><summary>Complete visit record · history, measurements and diagnoses</summary>
      <div className="field-grid">
        <label>Visit date<input type="date" value={visitDate} required readOnly={visit?.status === "finalized"}
          onChange={(event) => setVisitDate(event.target.value)} /></label>
        {visit?.status === "finalized" && <label>Amendment reason<input value={reason} maxLength={400} required onChange={(event) => setReason(event.target.value)} /></label>}
      </div>
      {examSections.map((section) => <fieldset key={section.title} className="document-line clinical-group">
        <legend>{section.title}</legend>
        <div className={section.title === "New correction" || section.title === "Old correction" ? "field-grid correction" : "field-grid"}>{section.fields.filter(field=>!grouped.has(field.key)).map((field) => <ExamInput key={field.key} field={field} value={values[field.key]}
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
      <p className="muted">Upload visit attachments from the saved exam or Documents tab.</p>
      </details>
      <RequestMessage error={mutation.error} />
      <div className="actions"><button className="exam-save" disabled={mutation.busy}>{visit?.status === "finalized" ? "Save amendment" : "Save exam"}</button>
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
  const issued = useData<Rx[]>(base + `/patients/${patient.id}/prescriptions`, props.token, props.revision);
  const [editing, setEditing] = useState(false);
  const visit = found?.data;
  const rx = issued?.data?.find((record) => record.encounterId === id && record.encounterVersion === visit?.version);
  const editable = visit?.branchId === props.branchId && props.session.branches.some((branch) => branch.id === props.branchId && branch.active);
  const close = () => { props.discard(() => { setEditing(false); }); };
  return <>
    <RequestMessage loading={!found} error={found?.error || (visit && visit.patientId !== patient.id ? "Exam not found for this patient." : "")} />
    {visit?.patientId === patient.id && <>
      {rx && !editing && <div className="notice success exam-saved"><p>Exam saved to {patientName(patient)}'s record. The prescription is valid until {shortDate(rx.validUntil)}.</p>
        <div className="actions"><button disabled={mutation.busy} onClick={() => startSale(args, mutation, rx.id)}>Start a sale with this prescription</button>
          <button className="secondary" onClick={() => props.navigate(patientRoute(props.branchId, { patient: patient.id }))}>View record</button></div></div>}
      <section className="panel item-detail">
        <div className="record-header"><div><h2>Eye exam · {shortDate(visit.visitDate)}</h2>
          <p>{visit.status === "draft" ? "Draft" : "Signed"} · Version {visit.version}</p></div>
          {editable && !editing && <button className="secondary" onClick={() => setEditing(true)}>{visit.status === "finalized" ? "Amend exam" : "Edit draft"}</button>}
        </div>
        {!editing && <ExamReadout data={visit.history[0].data} />}
        <div className="actions"><button className="secondary" onClick={() => props.navigate(patientRoute(props.branchId, {
          patient: patient.id, tab: "documents", visit: visit.id,
        }))}>Visit attachments</button>
</div>
        <RequestMessage error={mutation.error} />
      </section>
      {editing && <VisitForm key={visit.version} args={args} visit={visit} previous={prior} close={close} />}
      {editable && !editing && issued && !rx && <section className="panel editor">
        <h2>{visit.status === "draft" ? "Sign this exam" : "Issue prescription"}</h2>
        <p className="muted">{visit.status === "draft" ? "This exam is a draft. Signing locks it, and later changes are kept as amendments." : `Issue from exam version ${visit.version}.`}</p>
        <form onSubmit={(event) => {
          event.preventDefault();
          const validUntil = String(new FormData(event.currentTarget).get("valid"));
          void mutation.save(base + `/encounters/${id}/${visit.status === "draft" ? "finalize" : "prescriptions"}`, "POST",
            { version: visit.version, validUntil }, visit.status === "draft" ? "Exam signed and prescription issued." : "Prescription issued.");
        }}>
          <label>Prescription valid until<input name="valid" type="date" min={visit.visitDate} defaultValue={twoYearsAfter(visit.visitDate)} required /></label>
          <div className="actions"><button disabled={mutation.busy}>{visit.status === "draft" ? "Sign and issue prescription" : "Issue prescription"}</button>
            {visit.status === "draft" && <button type="button" className="secondary" disabled={mutation.busy} onClick={() => void mutation.save(
              base + `/encounters/${id}/finalize`, "POST", { version: visit.version }, "Exam signed.")}>Sign without a prescription</button>}</div>
        </form>
      </section>}
      <section className="panel"><h2>Exam history</h2>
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
// Phone number pads have no minus sign, and "PL" is a valid sphere, so readings arrive as text.
const reading = (value?: string | boolean) => typeof value === "string" ? parseDiopter(value, "cylinder") : null;
function Trends({ visits }: { visits: Visit[] }) {
  const chronological = [...visits].reverse();
  const readings = trendFields.flatMap((field) => chronological.map((visit) => visit.data.values[field.key]))
    .map(reading).filter((value) => value !== null);
  const low = Math.min(0, ...readings);
  const high = Math.max(1, ...readings);
  const x = (i: number) => 42 + i * 338 / Math.max(1, chronological.length - 1);
  const y = (n: number) => 133 - (n - low) * 113 / (high - low);
  const palette = ["#25468c", "#0c8177", "#d57833", "#7754be"];
  return <section className="panel item-detail"><h2>Sphere and cylinder over time</h2>
    {readings.length > 0 && <>
      <svg viewBox="0 0 410 158" role="img" aria-label="Sphere and cylinder by eye in diopters. All readings and dates are in the following table."
        className="clinical-chart">
        <path d="M42 15V133H386" stroke="var(--dashed)" fill="none" />
        <text x="4" y="22" fontSize="10">{high} D</text><text x="4" y="133" fontSize="10">{low} D</text>
        {trendFields.map((field, series) => <g key={field.key} fill={palette[series]} stroke={palette[series]}>
          {chronological.map((visit, index) => {
            const value = reading(visit.data.values[field.key]);
            const former = reading(chronological[index - 1]?.data.values[field.key]);
            if (value === null) return null;
            return <g key={visit.id}>
              {former !== null && <line x1={x(index - 1)} y1={y(former)}
                x2={x(index)} y2={y(value)} strokeWidth="1.6" strokeDasharray={series % 2 ? "4 3" : undefined} />}
              <circle cx={x(index)} cy={y(value)} r="3"><title>{visit.visitDate} · {field.label} {valueText(visit.data.values[field.key] ?? null)}</title></circle>
            </g>;
          })}
        </g>)}
      </svg>
      <ul className="trend-legend">{trendFields.map((field, i) => <li key={field.key} style={{ color: palette[i] }}>{field.label}</li>)}</ul>
    </>}
    <div className="table-region" tabIndex={0} role="region" aria-label="Historical sphere and cylinder values">
      <table><thead><tr><th scope="col">Visit date</th>{trendFields.map((field) => <th scope="col" key={field.key}>{field.label}</th>)}</tr></thead>
        <tbody>{chronological.map((visit) => <tr key={visit.id}><th scope="row">{shortDate(visit.visitDate)}</th>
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
    <section className="panel item-detail"><h2>Compare exams</h2>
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
      <div className="table-region" tabIndex={0} role="region" aria-label="Exam comparison">
        <table><thead><tr><th scope="col">Field</th>{latest.map((visit) => <th key={visit.id} scope="col">{shortDate(visit.visitDate)}</th>)}</tr></thead>
          <tbody>{rows.map(([key, label]) => <tr key={key}><th scope="row">{label}</th>
            {latest.map((visit, index) => {
              const cell = data.comparisons[index]?.find((item) => item.key === key);
              return <td key={visit.id} className={cell?.highlight ? "clinical-highlight" : undefined}>
                {valueText(cell?.current ?? null)}
                {cell?.delta !== null && cell?.delta !== undefined && <small>{cell.delta >= 0 ? "+" : ""}{key.endsWith("Axis") ? cell.delta + "°" : cell.delta.toFixed(2)}
                  {cell.converted ? " · Compared in minus cylinder form" : ""}{cell.highlight ? " · At or above threshold" : ""}</small>}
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
  const adding = new URLSearchParams(location.search).get("create") === "1";
  const setAdding = (create:boolean) => props.navigate(patientRoute(props.branchId,{patient:patient.id,tab:"checkups",create:create?"1":""}));
  const [comparison, setComparison] = useState(false);
  const prior = data?.data?.visits.find((visit) => visit.id !== visitId && visit.status === "finalized")?.data;
  if (adding) return <VisitForm args={args} previous={prior} close={() => {
    props.discard(() => { setAdding(false); });
  }} />;
  if (visitId) return <VisitView args={args} id={visitId} prior={prior} />;
  return <>
    <div className="toolbar">
      <button onClick={() => setAdding(true)} disabled={adding}>New eye exam</button>
      {data?.data?.visits.some((visit) => visit.status === "finalized") && <button className="secondary" onClick={() => setComparison(!comparison)}>
        {comparison ? "Hide comparison" : "Compare exams"}</button>}
    </div>
    <RequestMessage error={data?.error} loading={!data} />
    {comparison && data?.data && <ExamComparison props={props} base={base} data={data.data} />}
    {data?.data?.visits.length === 0 && <p className="notice">No exams recorded.</p>}
    <div className="cards">{data?.data?.visits.map((visit) => <article className="panel record-card" key={visit.id}>
      <h2>{shortDate(visit.visitDate)} · {visit.data.values.visitType || "Exam"}</h2>
      <p>{visit.clinician} · {visit.status === "draft" ? "Draft" : "Signed"} · v{visit.version}</p>
      <button className="link" onClick={() => props.navigate(visitUrl(props, patient.id, visit.id))}>View exam</button>
    </article>)}</div>
  </>;
}

export function PrescriptionList(args: PatientProps) {
  const { props, patient, base } = args;
  const history = useData<Visits>(base + "/patients/"+patient.id+"/encounters",props.token,props.revision);
  const rx = useData<Rx[]>(base + `/patients/${patient.id}/prescriptions`, props.token, props.revision);
  const mutation = useSave(props);
  const [printing, setPrinting] = useState("");
  return <>
    <RequestMessage error={rx?.error ?? mutation.error} loading={!rx} />
    {rx?.data?.length === 0 && <p className="notice">No prescriptions issued.</p>}
    <div className="document-lines">{rx?.data?.map((record, index) => <article className="panel record-card rx-card" key={record.id}>
      <div className="record-header"><h2>Spectacle prescription · v{record.version}</h2>
        <span className={record.valid ? "badge" : "badge down"}>{record.valid ? "Valid" : "Expired"}</span></div>
      <p>{record.issuerName} · {record.issuerLicense} · Valid until {shortDate(record.validUntil)}</p>
      <p className="muted">Next exam due {shortDate(record.followUpDue)} · Exam version {record.encounterVersion}</p>
      <RxValues snapshot={record.snapshot} compact />
      <div className="actions">
        <button className="secondary" onClick={() => setPrinting(record.id)}>Open printable slip</button>
        {index === 0 && record.valid && <button disabled={mutation.busy} onClick={() => startSale(args, mutation, record.id)}>Start a sale</button>}
      </div>
    </article>)}</div>
    <section className="panel visit-log"><h2>Visit history</h2>
      <RequestMessage error={history?.error} loading={!history}/>
      {history?.data?.visits.map(visit=><p key={visit.id}>{shortDate(visit.visitDate)} · <button className="link"
        onClick={()=>props.navigate(visitUrl(props,patient.id,visit.id))}>{visit.data.values.visitType || "Eye exam"} · {visit.status === "draft" ? "Draft" : "Signed"}</button></p>)}
      {history?.data?.visits.length===0 && <p>No visits recorded.</p>}
    </section>
    {printing && <PrintSlip key={printing} args={args} id={printing} close={() => setPrinting("")} />}
  </>;
}

export function RxValues({ snapshot: recorded,compact }: { snapshot: ExamValues; compact?:boolean }) {
  const snapshot: ExamValues = { ...recorded, newODCylinder: cylinderText(recorded, "OD"), newOSCylinder: cylinderText(recorded, "OS") };
  const measurements = <dl className="profile-values">{newCorrection.filter(field=>Boolean(snapshot[field.key])).map(field=><div key={field.key}><dt>{field.label}</dt><dd>{snapshot[field.key]}</dd></div>)}</dl>;
  return <>
    <LensPair snapshot={recorded} />
    {compact ? <details><summary>All measurements</summary>{measurements}</details> : measurements}</>;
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
      <p>Issued {manilaTime.format(new Date(slip.issuedAt))} · Valid until {shortDate(slip.validUntil)}</p>
      <p>Prescription version {slip.version}</p><RxValues snapshot={slip.snapshot} />
      <p>Optometrist {slip.issuerName} · License {slip.issuerLicense}</p>
    </article>}
    <div className="actions"><button disabled={!slip} onClick={() => window.print()}>Print prescription</button>
      <button className="secondary" onClick={close}>Close slip</button></div>
  </section>;
}
