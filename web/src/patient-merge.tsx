import { useState } from "react";
import { useData } from "./api";
import { PatientChoice, patientName, patientRoute, shortDate, type PatientProps, type PatientSummary } from "./clinical-patients";
import { manilaTime } from "./clinical-appointments";
import { RequestMessage, useSave } from "./workspace";

type Counts = Record<"exams" | "prescriptions" | "sales" | "orders" | "documents", number>;
type Side = PatientSummary & { counts: Counts };
type Preview = { source: Side; target: Side; newAccess: string[]; seen: string;
  fields: { key: string; label: string; source: string; target: string; outcome: "added" | "kept" | "both"; choice: boolean }[] };
type Merged = { patientNumber: string; name: string; createdAt: string; actor: string; reason: string; moved: Counts | null; changed: string[] | null };
const kinds = [["exams", "eye exams"], ["prescriptions", "prescriptions"], ["sales", "sales"], ["orders", "orders"], ["documents", "documents"]] as const;
const moved = (counts: Counts) => kinds.filter(([key]) => counts[key]).map(([key, label]) => `${counts[key]} ${counts[key] === 1 ? label.slice(0, -1) : label}`).join(", ");
const entry = (field: string, value: string) => field === "birthDate" ? shortDate(value) : value;

function MergePreview({ props, patient, base, targetId }: PatientProps & { targetId: string }) {
  const preview = useData<Preview>(`${base}/patients/${patient.id}/merge/${targetId}`, props.token, props.revision);
  const [take, setTake] = useState<string[]>([]);
  const mutation = useSave(props);
  const data = preview?.data;
  if (!data) return <RequestMessage loading={!preview} error={preview?.error} />;
  const { source, target } = data;
  const differs = data.fields.some((field) => field.key === "birthDate");
  return <form className="merge-preview" onChange={() => props.setDirty(true)} onSubmit={(event) => {
    event.preventDefault();
    void mutation.save<{ id: string }>(`${base}/patients/${patient.id}/merge`, "POST",
      { targetId, reason: new FormData(event.currentTarget).get("reason"), seen: data.seen, take }, `${source.patientNumber} is now part of ${target.patientNumber}.`,
      ({ id }) => props.navigate(patientRoute(props.branchId, { patient: id, tab: "overview" })));
  }}>
    <h3>Check before merging</h3>
    {differs && <p className="notice error" role="alert">The dates of birth are different. Make sure this is one person before you continue.</p>}
    <div className="table-scroll"><table>
      <thead><tr><th scope="col">Detail</th><th scope="col">Duplicate {source.patientNumber}</th><th scope="col">Kept record {target.patientNumber}</th></tr></thead>
      <tbody><tr><th scope="row">Patient</th><td>{patientName(source)}</td><td>{patientName(target)}</td></tr>
        <tr><th scope="row">Records</th><td>{moved(source.counts) || "None"}</td><td>{moved(target.counts) || "None"}</td></tr>
        {data.fields.map((field) => <tr key={field.key}><th scope="row">{field.label}</th>
          {field.choice ? [true, false].map((fromSource) => <td key={String(fromSource)}><label className="check">
            <input type="radio" name={"choice-" + field.key} checked={take.includes(field.key) === fromSource}
              onChange={() => setTake(fromSource ? [...take, field.key] : take.filter((key) => key !== field.key))} />
            {entry(field.key, fromSource ? field.source : field.target)}</label></td>)
            : <><td>{entry(field.key, field.source)}</td><td>{field.target ? <>{field.target}<small> Both are kept</small></> : <small>Blank. Filled from the duplicate</small>}</td></>}
        </tr>)}</tbody></table></div>
    <p>All {moved(source.counts) || "records"} from {source.patientNumber} will show under {target.patientNumber}. Nothing is deleted, and searching {source.patientNumber} opens the kept record.</p>
    {data.newAccess.length > 0 && <p className="notice">{data.newAccess.join(" and ")} will be able to open the combined record.</p>}
    <div className="field-grid"><label>Why are these the same person?<input name="reason" maxLength={240} required /></label></div>
    <label className="check"><input type="checkbox" required />I checked that both records are the same person. This cannot be undone here.</label>
    <RequestMessage error={mutation.error} />
    <div className="actions"><button disabled={mutation.busy}>Merge into {target.patientNumber}</button></div>
  </form>;
}

export function DuplicateRecords(args: PatientProps & { editable: boolean }) {
  const { props, patient, base, editable } = args;
  const history = useData<Merged[]>(`${base}/patients/${patient.id}/merges`, props.token, props.revision);
  return <section className="panel editor"><h2>Duplicate records</h2>
    <RequestMessage error={history?.error} loading={!history} />
    {history?.data?.length === 0 && <p className="muted">No records have been merged into this one.</p>}
    <ul>{history?.data?.map((row) => <li key={row.patientNumber}><strong>{row.patientNumber} {row.name}</strong> merged on {manilaTime.format(new Date(row.createdAt))} by {row.actor}.
      {" "}{row.reason}{row.moved && moved(row.moved) && <> · {moved(row.moved)}</>}{Boolean(row.changed?.length) && <> · Updated {row.changed!.join(", ").toLowerCase()}</>}</li>)}</ul>
    {editable && <details className="document-action"><summary>This record is a duplicate of another patient</summary>
      <p className="muted">Find the record to keep. {patientName(patient)} · {patient.patientNumber} will be merged into it.</p>
      <PatientChoice props={props} base={base} exclude={patient.id} label="Find the record to keep">
        {(selected) => <MergePreview key={selected.id} {...args} targetId={selected.id} />}
      </PatientChoice>
    </details>}
  </section>;
}
