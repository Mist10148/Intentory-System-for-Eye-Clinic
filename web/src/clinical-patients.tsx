import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, query, useData, write } from "./api";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

export type PatientSummary = { id: string; patientNumber: string; firstName: string; lastName: string; middleName: string;
  birthDate: string; age: number; homeBranchId: string; discountEligibility: string | null };
export type Patient = PatientSummary & { profile: Record<string, string | number | boolean>; clinical: boolean; prescriptionStatus: string };
export type PatientProps = { props: ViewProps; patient: Patient; base: string };
export const patientName = (patient: PatientSummary) => [patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(" ");
export const patientRoute = (branch: string, params: Record<string, string> = {}) => "/patients?" + query({ branch, ...params });
const identityFields = [
  ["firstName", "First name"], ["middleName", "Middle name"], ["lastName", "Last name"], ["birthDate", "Birth date"],
];
type Field = [key: string, label: string, type?: string, options?: string[]];
const groups: [string, Field[], boolean?][] = [
  ["Identity and contact", [
    ["sex", "Sex"], ["civilStatus", "Civil status"], ["mobile", "Mobile", "tel"], ["email", "Email", "email"],
    ["street", "Street"], ["barangay", "Barangay"], ["city", "City"], ["province", "Province"],
    ["contactMethod", "Preferred contact method", "select", ["sms", "email", "call"]],
  ]],
  ["Work and lifestyle", [
    ["occupation", "Occupation"], ["employer", "Employer or school"], ["screenHours", "Daily screen hours", "number"],
    ["nightDriving", "Drives at night", "checkbox"], ["sports", "Sports"],
  ], true],
  ["Family and emergency contact", [["emergencyName", "Emergency contact"], ["emergencyPhone", "Emergency contact number", "tel"]]],
  ["Eye and medical history", [
    ["currentCorrection", "Current glasses or contacts"], ["diabetes", "Diabetes", "checkbox"],
    ["hypertension", "Hypertension", "checkbox"], ["allergies", "Allergies"], ["medicines", "Medicines"],
    ["eyeSurgery", "Prior eye surgery"], ["familyEyeHistory", "Family eye history"],
  ], true],
  ["Discount and referral", [
    ["discountType", "Discount type", "select", ["senior", "pwd"]], ["discountId", "Discount ID number"],
    ["discountExpiry", "Discount ID expiry", "date"], ["referral", "Referral source"],
  ]],
  ["Notes", [["notes", "Clinical profile notes", "textarea"]], true],
];

export function downloadClinical(path: string, token: string, name: string, preview?: (url: string) => void) {
  return (async () => {
    const response = await fetch((import.meta.env.VITE_API_ORIGIN || "") + "/api" + path, {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
    });
    if (!response.ok) throw new Error("This document could not be opened.");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    if (preview) { preview(url); return; }
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  })();
}

function ProfileInput({ field, value }: { field: Field; value?: string | number | boolean }) {
  const [key, label, type = "text", options] = field;
  if (type === "checkbox") return <label className="check"><input name={key} type="checkbox" defaultChecked={value === true} />{label}</label>;
  if (type === "select") return <label>{label}<select name={key} defaultValue={String(value ?? "")}>
    <option value="">Select</option>{options?.map((item) => <option key={item} value={item}>{item.toUpperCase()}</option>)}</select></label>;
  if (type === "textarea") return <label className="full">{label}<textarea name={key} maxLength={2000} defaultValue={String(value ?? "")} /></label>;
  return <label>{label}<input name={key} type={type} min={type === "number" ? 0 : undefined} max={type === "number" ? 24 : undefined}
    step={type === "number" ? ".25" : undefined} maxLength={120} defaultValue={String(value ?? "")} />{key === "discountId" && !value &&
      <small>Enter a number to add or replace the recorded ID.</small>}</label>;
}

type ProfileInputData = Record<string, unknown>;
export function ProfileForm({ props, base, patient, clinical, close }: {
  props: ViewProps; base: string; patient?: Patient; clinical: boolean; close: () => void;
}) {
  const [warning, setWarning] = useState<{ values: ProfileInputData; matches: PatientSummary[] }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const selected = groups.filter((group) => clinical || !group[2]);
  async function save(input: ProfileInputData, acknowledgeDuplicate = false) {
    setError("");
    setBusy(true);
    try {
      const result = await api<{ id?: string; matches?: PatientSummary[] }>(base + "/patients" + (patient ? `/${patient.id}` : ""), props.token,
        write(patient ? "PUT" : "POST", { ...input, acknowledgeDuplicate }));
      if (result.matches) return setWarning({ values: input, matches: result.matches });
      props.setDirty(false);
      if (patient) { close(); props.refresh("Patient profile saved."); }
      else props.navigate(patientRoute(props.branchId, { patient: result.id! }));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Patient profile could not be saved.");
    } finally { setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const profile: Record<string, string | number | boolean> = {};
    for (const [, fields] of selected) for (const [key, , type] of fields) {
      const raw = String(data.get(key) ?? "").trim();
      if (key === "discountId" && !raw && !clinical) continue;
      if (type === "number" && raw === "") continue;
      profile[key] = type === "checkbox" ? data.has(key) : type === "number" ? Number(raw) : raw;
    }
    void save({ ...Object.fromEntries(identityFields.map(([key]) => [key, String(data.get(key) ?? "").trim()])), profile });
  }
  return <section className="panel editor">
    <h2>{patient ? "Edit patient profile" : "Add patient"}</h2>
    <form onChange={() => { props.setDirty(true); setWarning(undefined); }} onSubmit={submit}>
      <div className="field-grid">{identityFields.map(([key, label]) => <label key={key}>{label}
        <input name={key} maxLength={100} type={key === "birthDate" ? "date" : "text"} required={key !== "middleName"}
          defaultValue={patient?.[key as "firstName" | "middleName" | "lastName" | "birthDate"]} />
      </label>)}</div>
      {selected.map(([title, fields]) => <fieldset className="document-line clinical-group" key={title}>
        <legend>{title}</legend><div className="field-grid">{fields.map((field) => <ProfileInput key={field[0]} field={field}
          value={patient?.profile[field[0]]} />)}</div>
      </fieldset>)}
      {warning && <div className="notice">
        <p><strong>Possible duplicate profiles</strong></p>
        <ul>{warning.matches.map((match) => <li key={match.id}>
          <button type="button" className="link" onClick={() => props.navigate(patientRoute(props.branchId, { patient: match.id }))}>
            {patientName(match)} · {match.patientNumber} · {match.birthDate}</button></li>)}</ul>
        <button type="button" className="secondary" disabled={busy} onClick={() => void save(warning.values, true)}>Save separately</button>
      </div>}
      <RequestMessage error={error} />
      <div className="actions"><button disabled={busy}>Save profile</button>
        <button type="button" className="secondary" onClick={close}>Cancel</button></div>
    </form>
  </section>;
}

export function PatientSearch({ props, base, clinical, canEdit, selected, exam }: { selected?:string; exam?:boolean; props: ViewProps; base: string; clinical: boolean; canEdit: boolean }) {
  const [term, setTerm] = useState("");
  const [rows, setRows] = useState<PatientSummary[]>();
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api<PatientSummary[]>(base + "/patients/search", props.token, {...write("POST",{search:""}),signal:controller.signal})
      .then(result=>{ if (!controller.signal.aborted) setRows(result); })
      .catch(problem=>{if (!controller.signal.aborted) setError(problem.message);})
      .finally(()=>{if (!controller.signal.aborted) setLoading(false);});
    return () => controller.abort();
  },[base,props.token]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  return <>
    <form className="toolbar patient-search" onSubmit={async (event) => {
      event.preventDefault();
      setLoading(true);
      setError("");
      try { setRows(await api(base + "/patients/search", props.token, write("POST", { search: term }))); }
      catch (problem) { setRows(undefined); setError(problem instanceof Error ? problem.message : "Search failed."); }
      finally { setLoading(false); }
    }}>
      <label><input type="search" aria-label="Search name, patient ID or birth date" placeholder="Name, ID or date of birth" value={term} maxLength={120} onChange={(event) => setTerm(event.target.value)} /></label>
      <button disabled={loading}>Search</button>
      {canEdit && !adding && <button type="button" className="secondary" onClick={() => setAdding(true)}>Add patient</button>}
    </form>
    <RequestMessage error={error} loading={loading} />
    {adding && <ProfileForm props={props} base={base} clinical={clinical} close={() => {
      if (props.canDiscard()) { props.setDirty(false); setAdding(false); }
    }} />}
    {rows?.length === 0 && <p className="notice">No matching patients in this branch.</p>}
    <div className="patient-list">{rows?.map(row => <button key={row.id} type="button" className="patient-choice"
      aria-pressed={selected === row.id} onClick={()=>props.navigate(patientRoute(props.branchId,{patient:row.id,tab:exam?"checkups":clinical?"prescriptions":"overview"}))}>
      <span className="avatar" aria-hidden="true">{row.firstName[0]}{row.lastName[0]}</span>
      <span><strong>{patientName(row)}</strong><small>{row.patientNumber} · born {row.birthDate}</small></span>
    </button>)}</div>
  </>;
}

type Consent = { date: string; storageAllowed: boolean; recallAllowed: boolean };
function ConsentPanel({ props, patient, base, editable }: PatientProps & { editable: boolean }) {
  const path = `${base}/patients/${patient.id}/consents`;
  const consents = useData<Consent[]>(path, props.token, props.revision);
  const mutation = useSave(props);
  const current = consents?.data?.[0];
  return <section className="panel editor"><h2>Consent</h2>
    <RequestMessage loading={!consents} error={consents?.error} />
    {current ? <details><summary>Latest choice · {current.date}</summary><ul>{consents?.data?.map((entry, index) => <li key={index}>
      {entry.date} · Storage {entry.storageAllowed ? "allowed" : "declined"} · Recall {entry.recallAllowed ? "allowed" : "declined"}
    </li>)}</ul></details> : <p className="muted">No consent recorded.</p>}
    {editable && <details className="document-action"><summary>Record consent</summary>
      <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        void mutation.save(path, "POST", { date: data.get("date"), storageAllowed: data.has("storage"), recallAllowed: data.has("recall") },
          "Consent recorded.", () => form.reset());
      }}>
        <div className="field-grid"><label>Consent date<input type="date" name="date" required /></label>
          <label className="check"><input type="checkbox" name="storage" />Patient data storage authorized</label>
          <label className="check"><input type="checkbox" name="recall" />Recall contact authorized</label></div>
        <RequestMessage error={mutation.error} /><div className="actions"><button disabled={mutation.busy}>Save consent</button></div>
      </form>
    </details>}
  </section>;
}

type FamilyMember = PatientSummary & { relation: string; guardian: boolean; direction: string };
type Grants = { branches: { id: string; name: string; active: boolean; granted: boolean }[];
  history: { action: string; detail: { receivingBranchId?: string; sourceId?: string; reason: string }; createdAt: string; actor: string }[] };
function RelationshipPanel({ props, patient, base }: PatientProps) {
  const path = `${base}/patients/${patient.id}/family`;
  const family = useData<FamilyMember[]>(path, props.token, props.revision);
  const mutation = useSave(props);
  return <section className="panel editor"><h2>Family and guardians</h2>
    <RequestMessage error={family?.error} loading={!family} />
    {family?.data?.length === 0 && <p className="muted">No linked profiles in this branch.</p>}
    <ul>{family?.data?.map((member) => <li key={member.id + member.direction}>
      <button className="link" onClick={() => props.navigate(patientRoute(props.branchId, { patient: member.id }))}>
        {patientName(member)} · {member.relation}
      </button>{member.guardian && <span> · {member.direction === "reverse" ? "Authorized child" : "Authorized guardian"}</span>}
    </li>)}</ul>
    <details className="document-action"><summary>Manage a family link</summary>
      <PatientChoice props={props} base={base} exclude={patient.id} label="Find family profile">
        {(selected) => <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void mutation.save(path, "PUT", { relatedId: selected.id, relation: data.get("relation"), guardian: data.has("guardian"),
            active: data.get("status") === "active", reason: data.get("reason") }, "Family link saved.");
        }}>
          <div className="field-grid">
            <label>Relationship<input name="relation" maxLength={80} placeholder="Parent, guardian or sibling" required /></label>
            <label>Verification reason<input name="reason" maxLength={240} required /></label>
            <label className="check"><input type="checkbox" name="guardian" />Verify this person as guardian for this patient</label>
            <label>Link status<select name="status"><option value="active">Active</option><option value="revoked">Revoked</option></select></label>
          </div>
          <RequestMessage error={mutation.error} /><div className="actions"><button disabled={mutation.busy}>Save family link</button></div>
        </form>}
      </PatientChoice>
    </details>
  </section>;
}

function PatientChoice({ props, base, exclude, label, children }: { props: ViewProps; base: string; exclude: string; label: string;
  children: (selected: PatientSummary) => ReactNode }) {
  const [q, setQ] = useState("");
  const [matches, setMatches] = useState<PatientSummary[]>([]);
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const selected = matches.find((match) => match.id === chosen);
  return <>
    <form className="toolbar" onSubmit={async (event) => {
      event.preventDefault();
      setError(""); setChosen(""); setBusy(true);
      try {
        const rows = await api<PatientSummary[]>(base + "/patients/search", props.token, write("POST", { search: q }));
        setMatches(rows.filter((row) => row.id !== exclude));
        if (rows.every((row) => row.id === exclude)) setError("No other patients match.");
      } catch (problem) { setError(problem instanceof Error ? problem.message : "Search failed."); }
      finally { setBusy(false); }
    }}>
      <label>{label}<input type="search" maxLength={120} required value={q} onChange={(event) => setQ(event.target.value)} /></label>
      <button className="secondary" disabled={busy}>Find patient</button>
    </form>
    <RequestMessage error={error} />
    {matches.length > 0 && <label>Matching patient<select value={chosen} onChange={(event) => setChosen(event.target.value)}>
      <option value="">Choose a profile</option>{matches.map((row) => <option key={row.id} value={row.id}>
        {patientName(row)} · {row.patientNumber} · {row.birthDate}</option>)}
    </select></label>}
    {selected && children(selected)}
  </>;
}

function GrantsPanel({ props, patient, base }: PatientProps) {
  const path = `${base}/patients/${patient.id}/grants`;
  const grants = useData<Grants>(path, props.token, props.revision);
  const mutation = useSave(props);
  const merge = useSave(props);
  return <section className="panel editor"><h2>Branch access and duplicate records</h2>
    <RequestMessage loading={!grants} error={grants?.error} />
    {grants?.data && <details className="document-action"><summary>Manage patient-specific branch access</summary>
      <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void mutation.save(path, "PUT", {
          receivingBranchId: fields.get("branch"), active: fields.get("active") === "grant", reason: fields.get("reason"),
        }, "Branch access updated.");
      }}>
        <div className="field-grid">
          <label>Receiving branch<select name="branch" required><option value="">Choose a branch</option>
            {grants.data.branches.map((branch) => <option key={branch.id} value={branch.id}>
              {branch.name} · {branch.granted ? "Granted" : "No access"}</option>)}</select></label>
          <label>Access<select name="active"><option value="grant">Grant</option><option value="revoke">Revoke</option></select></label>
          <label className="full">Reason<input name="reason" maxLength={240} required /></label>
        </div>
        <RequestMessage error={mutation.error} /><div className="actions"><button disabled={mutation.busy}>Save access change</button></div>
      </form>
      {grants.data.history.length > 0 && <ul>{grants.data.history.map((entry, index) => <li key={index}>
        {entry.action === "merged" ? `Merged profile ${entry.detail.sourceId}`
          : (entry.action === "branch_granted" ? "Granted · " : "Revoked · ") +
            (grants.data!.branches.find((branch) => branch.id === entry.detail.receivingBranchId)?.name ?? "Branch")}
        {" · "}{entry.actor} · {entry.detail.reason}
      </li>)}</ul>}
    </details>}
    <details className="document-action"><summary>Merge this duplicate into a surviving profile</summary>
      <PatientChoice props={props} base={base} exclude={patient.id} label="Find the surviving profile">
        {(selected) => <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          void merge.save<{ id: string }>(`${base}/patients/${patient.id}/merge`, "POST", {
            targetId: selected.id, reason: fields.get("reason"),
          }, "Duplicate merged.", ({ id }) => props.navigate(patientRoute(props.branchId, { patient: id })));
        }}>
          <div className="field-grid"><label>Merge reason<input name="reason" maxLength={240} required /></label>
            <label className="check"><input type="checkbox" required />Keep {selected.patientNumber} and preserve prior record links</label></div>
          <RequestMessage error={merge.error} /><div className="actions"><button disabled={merge.busy}>Confirm merge</button></div>
        </form>}
      </PatientChoice>
    </details>
  </section>;
}

export function PatientOverview(args: PatientProps & { editable: boolean }) {
  const { props, patient, base, editable } = args;
  const [editing, setEditing] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const visibleGroups = groups.filter((group) => patient.clinical || !group[2]);
  return <>
    <div className="toolbar">
      {editable && !editing && <button onClick={() => setEditing(true)}>Edit profile</button>}
      {patient.clinical && <button className="secondary" onClick={() => {
        setDownloadError("");
        void downloadClinical(`${base}/patients/${patient.id}/export`, props.token, "patient-record.json").catch((error) => setDownloadError(error.message));
      }}>Export clinical record</button>}
    </div>
    <RequestMessage error={downloadError} />
    {editing ? <ProfileForm props={props} base={base} patient={patient} clinical={patient.clinical}
      close={() => { if (props.canDiscard()) { props.setDirty(false); setEditing(false); } }} /> :
      <div className="cards">{visibleGroups.map(([name, fields]) => {
        const present = fields.filter(([key]) => patient.profile[key] !== undefined && patient.profile[key] !== "");
        return present.length > 0 && <section className="panel record-card" key={name}><h2>{name}</h2>
          <dl className="profile-values">{present.map(([key, label]) => <div key={key}><dt>{label}</dt>
            <dd>{typeof patient.profile[key] === "boolean" ? patient.profile[key] ? "Yes" : "No" : patient.profile[key]}</dd></div>)}</dl>
        </section>;
      })}</div>}
    {(patient.clinical || props.session.branches.some((branch) => branch.id === props.branchId && branch.roles.includes("counter"))) &&
      <ConsentPanel {...args} />}
    {patient.clinical && editable && <RelationshipPanel {...args} />}
    {patient.clinical && editable && patient.homeBranchId === props.branchId && <GrantsPanel {...args} />}
  </>;
}
