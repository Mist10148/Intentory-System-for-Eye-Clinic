import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ApiError, download, fileUrl, api, query, useData, write } from "./api";
import { DuplicateRecords } from "./patient-merge";
import { RequestMessage, useSave, type ViewProps } from "./workspace";
import type { ExamValues } from "../../src/api/ops/exam-fields";
import { cylinderText } from "../../src/api/ops/prescription-values";

export type PatientSummary = { id: string; patientNumber: string; firstName: string; lastName: string; middleName: string;
  birthDate: string; age: number; homeBranchId: string; discountEligibility: string | null; mobile?: string | null; reason?: string };
export type PatientPage = { rows: PatientSummary[]; total: number; registered: number; expired: number; page: number; pageSize: number };
export type Patient = PatientSummary & { profile: Record<string, string | number | boolean>; clinical: boolean; signs: boolean; since: number;
  needsGuardian: boolean; photoId: string | null;
  prescriptionStatus: "none" | "valid" | "recheck" | "expired";
  prescription: { id: string; snapshot: ExamValues; validUntil: string; followUpDue: string; issuedOn: string } | null;
  handoffId: string | null;
  visits: { id: string; date: string; type: string | null; status: string }[];
  order: { id: string; reference: string; status: string; promisedOn: string; items: string[] } | null };
export type PatientProps = { props: ViewProps; patient: Patient; base: string };
export const patientName = (patient: PatientSummary) => [patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(" ");
export const patientRoute = (branch: string, params: Record<string, string> = {}) => "/patients?" + query({ branch, ...params });
export const findPatients = (base: string, token: string, search: string, page = 1, signal?: AbortSignal, expired = false) =>
  api<PatientPage>(base + "/patients/search", token, { ...write("POST", { search, page, expired }), signal });
const dates = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
export const shortDate = (iso: string) => dates.format(new Date(iso + "T00:00:00Z")).replace("Sept", "Sep");
export function RxStatus({ patient }: { patient: Patient }) {
  const rx = patient.prescription;
  if (!rx) return <span className="badge neutral">No prescription on file</span>;
  const status = patient.prescriptionStatus;
  return <span className={"badge" + (status === "expired" ? " down" : status === "recheck" ? " neutral" : "")}>
    {status === "expired" ? "Expired " + shortDate(rx.validUntil)
      : status === "recheck" ? "Recheck due " + shortDate(rx.followUpDue) : "Valid until " + shortDate(rx.validUntil)}</span>;
}
type Field = [key: string, label: string, type?: string, options?: string[]];
const groups: [string, Field[], boolean?][] = [
  ["Identity and contact", [
    ["sex", "Sex"], ["civilStatus", "Civil status"], ["mobile", "Phone", "tel"], ["email", "Email", "email"],
    ["street", "Address"], ["barangay", "Barangay"], ["city", "City"], ["province", "Province"],
    ["contactMethod", "Preferred contact method", "select", ["sms", "email", "call"]],
  ]],
  ["Work and lifestyle", [
    ["occupation", "Occupation"], ["employer", "Employer or school"], ["screenHours", "Daily screen hours", "number"],
    ["nightDriving", "Drives at night", "checkbox"], ["sports", "Sports"],
  ], true],
  ["Family and emergency contact", [["emergencyName", "Guardian or emergency contact"], ["emergencyPhone", "Contact's phone", "tel"]]],
  ["Eye and medical history", [
    ["currentCorrection", "Current glasses or contacts"], ["diabetes", "Diabetes", "checkbox"],
    ["hypertension", "Hypertension", "checkbox"], ["allergies", "Allergies"], ["medicines", "Medicines"],
    ["eyeSurgery", "Prior eye surgery"], ["familyEyeHistory", "Family eye history"],
  ], true],
  ["Discount and referral", [
    ["discountType", "Discount type", "select", ["senior", "pwd"]], ["discountId", "Discount ID number"],
    ["discountExpiry", "Discount ID expiry", "date"], ["referral", "Referral source"],
  ]],
  ["Notes", [["deskNotes", "Notes", "textarea"]]],
  ["Clinical notes", [["notes", "Clinical profile notes", "textarea"]], true],
];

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

const mainFields = new Set(["sex", "mobile", "email", "street", "city", "emergencyName", "emergencyPhone", "deskNotes"]);
type Entry = { firstName: string; lastName: string; middleName: string; birthDate: string; profile: Record<string, string | number | boolean>;
  consent?: Consent };
const manilaDate = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Manila" }).format(new Date());
const isMinor = (birthDate: string, on: string) => Boolean(birthDate) && String(Number(birthDate.slice(0, 4)) + 18) + birthDate.slice(4) > on;
function problems(entry: Entry) {
  const { firstName, lastName, birthDate, profile } = entry;
  const found: Record<string, string> = {};
  if (!firstName) found.firstName = "Enter the first name.";
  if (!lastName) found.lastName = "Enter the last name.";
  if (!profile.mobile) found.mobile = "Enter a phone number.";
  else if (!/^[+\d\s().-]{7,25}$/.test(String(profile.mobile))) found.mobile = "Use digits only, for example 0917 123 4567.";
  if (!birthDate) found.birthDate = "Enter the date of birth.";
  else if (birthDate > manilaDate()) found.birthDate = "The date of birth cannot be in the future.";
  if (entry.consent && !entry.consent.givenBy && isMinor(birthDate, entry.consent.date)) found.givenBy = "Enter the parent or guardian who gave consent for this child.";
  if (profile.email && !/^\S+@\S+\.\S+$/.test(String(profile.email))) found.email = "Enter an email like name@example.com.";
  return found;
}

export function ProfileForm({ props, base, patient, clinical, close }: {
  props: ViewProps; base: string; patient?: Patient; clinical: boolean; close: () => void;
}) {
  const [warning, setWarning] = useState<{ values: Entry; matches: PatientSummary[] }>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sex, setSex] = useState(String(patient?.profile.sex ?? ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const attempt = useRef({ body: "", key: "" });
  const selected = groups.filter((group) => clinical || !group[2]);
  async function save(input: Entry, acknowledgeDuplicate = false) {
    setError("");
    setBusy(true);
    try {
      const data = { ...input, acknowledgeDuplicate };
      // The same form keeps its key, so trying again after a lost reply cannot add the patient twice.
      const body = JSON.stringify(data);
      if (attempt.current.body !== body) attempt.current = { body, key: crypto.randomUUID() };
      const result = await api<{ id?: string; matches?: PatientSummary[] }>(base + "/patients" + (patient ? `/${patient.id}` : ""), props.token,
        write(patient ? "PUT" : "POST", data, patient ? undefined : attempt.current.key));
      if (result.matches) return setWarning({ values: input, matches: result.matches });
      props.setDirty(false);
      props.navigate(patientRoute(props.branchId, { patient: result.id! }));
      props.refresh(patient ? "Patient details saved." : `${input.firstName} ${input.lastName} added.`);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Could not reach the clinic server. Your entries are still here. Try saving again.");
    } finally { setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const read = (key: string) => String(data.get(key) ?? "").trim();
    const profile: Entry["profile"] = {};
    for (const [, fields] of selected) for (const [key, , type] of fields) {
      const raw = key === "sex" ? sex : read(key);
      if (key === "discountId" && !raw && !clinical) continue;
      if (type === "number" && raw === "") continue;
      profile[key] = type === "checkbox" ? data.has(key) : type === "number" ? Number(raw) : raw;
    }
    const entry = { firstName: read("firstName"), lastName: read("lastName"), middleName: read("middleName"), birthDate: read("birthDate"), profile,
      ...(patient || !data.has("consentStorage") ? {} : { consent: { date: manilaDate(), storageAllowed: true, recallAllowed: data.has("consentRecall"),
        givenBy: read("givenBy"), relation: read("consentRelation") } }) };
    const found = problems(entry);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) form.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
    else void save(entry);
  }
  const main = (key: string, label: string, type = "text", placeholder = "", required = false) => <div className="field">
    <label htmlFor={"patient-" + key}>{label}{required && <span className="required">required</span>}</label>
    <input id={"patient-" + key} name={key} type={type} placeholder={placeholder} maxLength={type === "tel" ? 40 : key === "street" || key === "email" ? 160 : key === "city" ? 80 : 100}
      required={required} aria-invalid={errors[key] ? true : undefined} aria-describedby={errors[key] ? `patient-${key}-error` : undefined}
      defaultValue={String((patient && key in patient ? patient[key as "firstName"] : patient?.profile[key]) ?? "")} />
    {errors[key] && <p className="field-error" id={`patient-${key}-error`}>{errors[key]}</p>}
  </div>;
  return <section className="panel patient-form">
    <h2>{patient ? "Edit patient details" : "New patient"}</h2>
    <p className="muted">{patient ? "Changes are saved to the patient record." : "Add the basics now. The prescription is added at the first eye exam."}</p>
    <form ref={form} noValidate onChange={() => { props.setDirty(true); setWarning(undefined); }} onSubmit={submit}>
      <div className="form-grid">
        {main("firstName", "First name", "text", "For example, Maria", true)}
        {main("lastName", "Last name", "text", "For example, Santos", true)}
        {main("mobile", "Phone", "tel", "Mobile number", true)}
        {main("birthDate", "Date of birth", "date", "", true)}
        <div className="field"><span className="field-label" id="patient-sex">Sex</span>
          <div className="segmented" role="group" aria-labelledby="patient-sex">{["Female", "Male", "Other"].map((choice) =>
            <button key={choice} type="button" aria-pressed={sex === choice} onClick={() => { setSex(sex === choice ? "" : choice); props.setDirty(true); }}>{choice}</button>)}</div></div>
        {main("email", "Email", "email", "name@example.com")}
        {main("street", "Address", "text", "House number and street")}
        {main("city", "City", "text", "For example, Iloilo City")}
        {main("emergencyName", "Guardian or emergency contact", "text", "Name")}
        {main("emergencyPhone", "Contact's phone", "tel", "Mobile number")}
      </div>
      <div className="field notes"><label htmlFor="patient-deskNotes">Notes</label>
        <textarea id="patient-deskNotes" name="deskNotes" rows={3} maxLength={1000} placeholder="Preferences and reminders"
          defaultValue={String(patient?.profile.deskNotes ?? "")} /></div>
      {!patient && <fieldset className="document-line consent-fields"><legend>Consent</legend>
        <label className="check"><input type="checkbox" name="consentStorage" />The patient agrees to the clinic keeping their personal and eye records</label>
        <label className="check"><input type="checkbox" name="consentRecall" />The patient agrees to checkup reminders</label>
        <div className="form-grid">{main("givenBy", "Given by, for a child", "text", "Parent or guardian's name")}
          {main("consentRelation", "Relationship to the child", "text", "For example, mother")}</div>
      </fieldset>}
      <details className="more-fields"><summary>More details</summary>
        <div className="field-grid"><label>Middle name<input name="middleName" maxLength={100} defaultValue={patient?.middleName} /></label></div>
        {selected.map(([title, fields]) => [title, fields.filter(([key]) => !mainFields.has(key))] as const).filter(([, fields]) => fields.length > 0)
          .map(([title, fields]) => <fieldset className="document-line clinical-group" key={title}>
            <legend>{title}</legend><div className="field-grid">{fields.map((field) => <ProfileInput key={field[0]} field={field}
              value={patient?.profile[field[0]]} />)}</div>
          </fieldset>)}
      </details>
      {warning && <div className="notice" role="alert">
        <p><strong>This may be the same person as an existing patient</strong></p>
        <ul>{warning.matches.map((match) => <li key={match.id}>
          <button type="button" className="link" onClick={() => props.navigate(patientRoute(props.branchId, { patient: match.id }))}>
            {patientName(match)}, {match.patientNumber}, born {shortDate(match.birthDate)}</button>
          <span className="muted"> {[match.reason, match.mobile].filter(Boolean).join(", ")}</span></li>)}</ul>
        <p>Open the record to check it. Nothing has been saved yet.</p>
        <button type="button" className="secondary" disabled={busy} onClick={() => void save(warning.values, true)}>Save as a separate patient</button>
      </div>}
      {Object.keys(errors).length > 0 && <p className="notice error" role="alert">Please fix the highlighted fields.</p>}
      <RequestMessage error={error} />
      <div className="actions"><button disabled={busy}>Save patient</button>
        <button type="button" className="secondary" onClick={close}>Cancel</button></div>
    </form>
  </section>;
}

export function PatientDirectory({ props, base, canEdit, selected, exam, startExpired, startTerm }: {
  props: ViewProps; base: string; canEdit: boolean; selected: string; exam: boolean; startExpired: boolean; startTerm: string;
}) {
  const [term, setTerm] = useState(startTerm);
  // On phones an open record hides the list until someone searches again.
  const [searching, setSearching] = useState(false);
  const [page, setPage] = useState(1);
  const [expired, setExpired] = useState(startExpired);
  const [found, setFound] = useState<PatientPage>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const wait = window.setTimeout(() => {
      findPatients(base, props.token, term.trim(), page, controller.signal, expired).then((result) => {
        if (controller.signal.aborted) return;
        setFound(result); setError("");
        props.setSubtitle(`${result.rows.length} of ${result.registered.toLocaleString("en-PH")} patients shown, ${result.expired.toLocaleString("en-PH")} with expired prescriptions`);
      }, (problem) => {
        if (!controller.signal.aborted) setError(problem instanceof ApiError ? problem.message : "Could not reach the clinic server. Check the connection, then search again.");
      });
    }, term ? 250 : 0);
    return () => { window.clearTimeout(wait); controller.abort(); };
  }, [base, props.token, props.revision, term, page, expired]);
  const search = <input className="page-search" type="search" aria-label="Search patients" placeholder="Name, phone, ID or birth date" value={term}
    maxLength={120} onChange={(event) => { setTerm(event.target.value); setPage(1); setSearching(Boolean(event.target.value.trim())); }} />;
  return <aside className="patient-directory" data-searching={searching || undefined}>
    {props.headingTools && createPortal(search, props.headingTools)}
    {canEdit && <button type="button" onClick={() => props.navigate(patientRoute(props.branchId, { new: "1" }))}>New patient</button>}
    {(expired || Boolean(found?.expired)) && <button type="button" className={expired ? "" : "secondary"} aria-pressed={expired}
      onClick={() => { setExpired(!expired); setPage(1); }}>Expired prescriptions only</button>}
    <RequestMessage error={error} loading={!found && !error} />
    {found?.rows.length === 0 && <p className="empty" role="status">{term || expired ? "No patients match. Try another name, phone, ID or birth date." : "No patients yet. Add the first one."}</p>}
    <div className="patient-list">{found?.rows.map((row) => <button key={row.id} type="button" className="patient-choice"
      aria-pressed={selected === row.id} onClick={() => { setSearching(false); props.navigate(patientRoute(props.branchId, { patient: row.id, ...(exam ? { tab: "checkups" } : {}) })); }}>
      <span className="avatar" aria-hidden="true">{row.firstName[0]}{row.lastName[0]}</span>
      <span><strong>{patientName(row)}</strong><small>{row.patientNumber}, {row.mobile || "born " + shortDate(row.birthDate)}</small></span>
    </button>)}</div>
    {found && found.total > found.pageSize && <nav className="pager" aria-label="Patient pages">
      <span>{(page - 1) * found.pageSize + 1}–{Math.min(found.total, page * found.pageSize)} of {found.total.toLocaleString("en-PH")}</span>
      <button type="button" className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
      <button type="button" className="secondary" disabled={page * found.pageSize >= found.total} onClick={() => setPage(page + 1)}>Next</button>
    </nav>}
  </aside>;
}

type Consent = { date: string; storageAllowed: boolean; recallAllowed: boolean; givenBy?: string; relation?: string };
function ConsentPanel({ props, patient, base, editable }: PatientProps & { editable: boolean }) {
  const path = `${base}/patients/${patient.id}/consents`;
  const consents = useData<Consent[]>(path, props.token, props.revision);
  const mutation = useSave(props);
  const current = consents?.data?.[0];
  return <section className="panel editor"><h2>Consent</h2>
    <RequestMessage loading={!consents} error={consents?.error} />
    {current ? <details><summary>Latest choice, {shortDate(current.date)}: {current.storageAllowed ? "agreed" : "declined"}</summary><ul>{consents?.data?.map((entry, index) => <li key={index}>
      {shortDate(entry.date)}: keeping records {entry.storageAllowed ? "agreed" : "declined"}, reminders {entry.recallAllowed ? "agreed" : "declined"}
      {entry.givenBy && <>, given by {entry.givenBy}{entry.relation && ` (${entry.relation})`}</>}
    </li>)}</ul></details> : <p className="muted">No consent recorded.</p>}
    {editable && <details className="document-action"><summary>Record consent</summary>
      <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        void mutation.save(path, "POST", { date: data.get("date"), storageAllowed: data.has("storage"), recallAllowed: data.has("recall"),
          givenBy: data.get("givenBy"), relation: data.get("relation") }, "Consent recorded.", () => form.reset());
      }}>
        <div className="field-grid"><label>Consent date<input type="date" name="date" defaultValue={manilaDate()} max={manilaDate()} required /></label>
          <label className="check"><input type="checkbox" name="storage" />Agrees to the clinic keeping personal and eye records</label>
          <label className="check"><input type="checkbox" name="recall" />Agrees to checkup reminders</label>
          <label>Given by{patient.age < 18 ? "" : " (if not the patient)"}<input name="givenBy" maxLength={120} required={patient.age < 18} /></label>
          <label>Relationship to the patient<input name="relation" maxLength={80} list="relations" /></label></div>
        <p className="muted">Leave a box unticked if the patient declined. Each choice is added to the history.</p>
        <RequestMessage error={mutation.error} /><div className="actions"><button disabled={mutation.busy}>Save consent</button></div>
      </form>
    </details>}
  </section>;
}

type FamilyMember = PatientSummary & { relation: string; guardian: boolean; direction: string };
type Grants = { branches: { id: string; name: string; active: boolean; granted: boolean }[];
  history: { action: string; detail: { receivingBranchId?: string; reason: string }; createdAt: string; actor: string }[] };
function RelationshipPanel({ props, patient, base }: PatientProps) {
  const path = `${base}/patients/${patient.id}/family`;
  const family = useData<FamilyMember[]>(path, props.token, props.revision);
  const mutation = useSave(props);
  return <section className="panel editor"><h2>Family and guardians</h2>
    <RequestMessage error={family?.error} loading={!family} />
    {patient.needsGuardian && <p className="notice">This patient is under 18 and has no verified guardian linked.</p>}
    {family?.data?.length === 0 && <p className="muted">No linked profiles in this branch.</p>}
    <ul>{family?.data?.map((member) => <li key={member.id + member.direction}>
      <button className="link" onClick={() => props.navigate(patientRoute(props.branchId, { patient: member.id }))}>
        {patientName(member)}</button>
      <span>, {member.direction === "reverse" ? `${patient.firstName} is their ${member.relation.toLowerCase()}` : member.relation}
        {member.guardian && (member.direction === "reverse" ? `, verified guardian of this ${member.age < 18 ? "child" : "patient"}` : ", verified guardian")}</span>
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
            <label>Relationship<input name="relation" maxLength={80} list="relations" placeholder={`Who they are to ${patient.firstName}`} required /></label>
            <label>How was this checked?<input name="reason" maxLength={240} placeholder="For example, birth certificate shown" required /></label>
            <label className="check"><input type="checkbox" name="guardian" />Verify this person as guardian for this patient</label>
            <label>Link status<select name="status"><option value="active">Active</option><option value="revoked">Revoked</option></select></label>
          </div>
          <RequestMessage error={mutation.error} /><div className="actions"><button disabled={mutation.busy}>Save family link</button></div>
        </form>}
      </PatientChoice>
    </details>
  </section>;
}

export function PatientChoice({ props, base, exclude, label, children }: { props: ViewProps; base: string; exclude: string; label: string;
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
        const { rows } = await findPatients(base, props.token, q);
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
        {patientName(row)}, {row.patientNumber}, born {shortDate(row.birthDate)}</option>)}
    </select></label>}
    {selected && children(selected)}
  </>;
}

function GrantsPanel({ props, patient, base }: PatientProps) {
  const path = `${base}/patients/${patient.id}/grants`;
  const grants = useData<Grants>(path, props.token, props.revision);
  const mutation = useSave(props);
  return <section className="panel editor"><h2>Branch access</h2>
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
              {branch.name} ({branch.granted ? "granted" : "no access"})</option>)}</select></label>
          <label>Access<select name="active"><option value="grant">Grant</option><option value="revoke">Revoke</option></select></label>
          <label className="full">Reason<input name="reason" maxLength={240} required /></label>
        </div>
        <RequestMessage error={mutation.error} /><div className="actions"><button disabled={mutation.busy}>Save access change</button></div>
      </form>
      {grants.data.history.length > 0 && <ul>{grants.data.history.map((entry, index) => <li key={index}>
        {(entry.action === "branch_granted" ? "Granted to " : "Removed from ") +
            (grants.data!.branches.find((branch) => branch.id === entry.detail.receivingBranchId)?.name ?? "Branch")}
        {" by "}{entry.actor}: {entry.detail.reason}
      </li>)}</ul>}
    </details>}
  </section>;
}

export function PatientOverview(args: PatientProps & { editable: boolean }) {
  const { props, patient, base, editable } = args;
  const [downloadError, setDownloadError] = useState("");
  const visibleGroups = groups.filter((group) => patient.clinical || !group[2]);
  return <>
    <div className="toolbar">
      {editable && <button onClick={() => props.navigate(patientRoute(props.branchId, { patient: patient.id, edit: "1" }))}>Edit details</button>}
      {patient.clinical && <details className="menu"><summary className="button secondary">Export patient data</summary><div>
        {([["xlsx", "Spreadsheet to read"], ["json", "Data file for another system"]] as const).map(([format, label]) =>
          <button key={format} type="button" className="link" onClick={() => {
            setDownloadError("");
            void download(`${base}/patients/${patient.id}/export?format=${format}`, props.token, `patient-${patient.patientNumber}.${format}`)
              .catch((error) => setDownloadError(error.message));
          }}>{label}</button>)}
        <p className="muted">Contains private health details. The export is recorded in the patient's history.</p></div></details>}
    </div>
    <datalist id="relations">{["Mother", "Father", "Legal guardian", "Grandparent", "Spouse", "Sibling", "Child"].map((item) => <option key={item} value={item} />)}</datalist>
    <RequestMessage error={downloadError} />
    <div className="cards">{visibleGroups.map(([name, fields]) => {
        const present = fields.filter(([key]) => patient.profile[key] !== undefined && patient.profile[key] !== "");
        return present.length > 0 && <section className="panel record-card" key={name}><h2>{name}</h2>
          <dl className="profile-values contact-values">{present.map(([key, label]) => <div key={key}><dt>{label}</dt>
            <dd>{typeof patient.profile[key] === "boolean" ? patient.profile[key] ? "Yes" : "No" : patient.profile[key]}</dd></div>)}</dl>
        </section>;
      })}</div>
    <ConsentPanel {...args} />
    {patient.signs && editable && <RelationshipPanel {...args} />}
    {patient.signs && editable && patient.homeBranchId === props.branchId && <GrantsPanel {...args} />}
    {patient.clinical && <DuplicateRecords {...args} editable={editable && patient.homeBranchId === props.branchId} />}
  </>;
}

function PatientPhoto({ props, patient, base }: PatientProps) {
  const [photo, setPhoto] = useState("");
  useEffect(() => {
    let current = true;
    setPhoto("");
    if (patient.photoId) fileUrl(`${base}/documents/${patient.photoId}`, props.token).then((url) => { if (current) setPhoto(url); }, () => undefined);
    return () => { current = false; };
  }, [base, patient.photoId]);
  if (photo) return <img className="avatar large" src={photo} alt={`Photo of ${patientName(patient)}`} onError={() => setPhoto("")} />;
  return <span className="avatar large" aria-hidden="true">{patient.firstName[0]}{patient.lastName[0]}</span>;
}

const stages: Record<string, number> = { reserved: 0, at_lab: 1, ready: 2 };
// What staff need when a patient walks in: who they are, their lenses, past visits and the open order.
export function PatientHome({ props, patient, base, editable, sells }: PatientProps & { editable: boolean; sells: boolean }) {
  const open = (params: Record<string, string>) => props.navigate(patientRoute(props.branchId, { patient: patient.id, ...params }));
  const { profile, prescription: rx, order } = patient;
  const text = (key: string) => String(profile[key] ?? "");
  const address = ["street", "barangay", "city", "province"].map(text).filter(Boolean).join(", ");
  const facts: [string, string][] = [["Phone", text("mobile")], ["Email", text("email")], ["Date of birth", shortDate(patient.birthDate)], ["Address", address]];
  const contact = [text("emergencyName"), text("emergencyPhone")].filter(Boolean).join(", ");
  if (contact) facts.push(["Guardian or emergency contact", contact]);
  const notes = [text("deskNotes"), text("notes")].filter(Boolean);
  const pd = rx && (rx.snapshot.newTotalPd || [rx.snapshot.newODPd, rx.snapshot.newOSPd].filter(Boolean).join(" / "));
  return <>
    <section className="panel patient-card">
      <div className="patient-heading"><PatientPhoto props={props} patient={patient} base={base} />
        <div><h2>{patientName(patient)}</h2>
          <p className="muted">{[patient.age, text("sex").toLowerCase(), "patient since " + patient.since].filter(Boolean).join(", ")}</p><p className="muted">{patient.patientNumber}</p></div></div>
      <div className="actions">
        {editable && <button className="secondary" onClick={() => open({ edit: "1" })}>Edit details</button>}
        {patient.signs && editable && <button className="secondary" onClick={() => open({ tab: "checkups", create: "1" })}>New eye exam</button>}
        {sells && <button className="secondary" onClick={() => props.navigate("/checkout?" + query({ branch: props.branchId, patient: patient.id }))}>Start a sale</button>}
      </div>
      <dl className="patient-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt>
        <dd>{value || <span className="muted">Not added</span>}</dd></div>)}</dl>
      {patient.discountEligibility && <p><span className="badge neutral">{patient.discountEligibility === "pwd" ? "PWD" : "Senior"} ID on file</span></p>}
      {notes.length > 0 && <div className="patient-notes"><span className="muted">Notes</span>{notes.map((note) => <p key={note}>{note}</p>)}</div>}
    </section>
    <section className="panel"><div className="record-header"><h2>Spectacle prescription</h2>
      {rx && <span className="muted">{shortDate(rx.issuedOn)}{pd && <>, <abbr title="Pupillary distance">PD</abbr> <span className="mono">{pd} mm</span></>}</span>}</div>
      {rx ? <>
        <p className="rx-status"><RxStatus patient={patient} />
          {patient.signs && editable && patient.prescriptionStatus !== "valid" && <button className="secondary" onClick={() => open({ tab: "recalls" })}>Send recall message</button>}</p>
        <LensPair snapshot={rx.snapshot} />
      </> : <><p className="muted">No prescription on file yet. Record the first eye exam to add one.</p>
        {patient.signs && editable && <button onClick={() => open({ tab: "checkups", create: "1" })}>Start eye exam</button>}</>}
    </section>
    <div className="card-pair">
      <section className="panel"><h2>Visit history</h2>
        {patient.visits.length === 0 && <p className="muted">No visits recorded.</p>}
        <ol className="visit-line">{patient.visits.map((visit) => {
          const label = (visit.type || "Eye exam") + (visit.status === "draft" ? " (draft)" : "");
          return <li key={visit.id}><time dateTime={visit.date}>{shortDate(visit.date)}</time><span>
            {patient.clinical ? <button className="link" onClick={() => open({ tab: "checkups", visit: visit.id })}>{label}</button> : label}</span></li>;
        })}</ol></section>
      <section className="panel"><h2>Linked order</h2>
        {order ? <><p><button className="link" onClick={() => props.navigate("/jobs?" + query({ branch: props.branchId, job: order.id }))}>{order.reference}</button>
          {order.items.length > 0 && ": " + order.items.join(", ")}</p>
          <div className="order-track" role="img" aria-label={`Order is ${["ordered", "at the lab", "ready"][stages[order.status] ?? 0]}`}>
            {["Ordered", "At lab", "Ready"].map((stage, index) => <span key={stage} data-done={index <= (stages[order.status] ?? 0)}>{stage}</span>)}</div>
        </> : <p className="muted">No open order.</p>}</section>
    </div>
  </>;
}

export function LensPair({ snapshot }: { snapshot: ExamValues }) {
  const axis = (eye: string) => /^\d{1,3}$/.test(String(snapshot["new" + eye + "Axis"] ?? "")) ? Number(snapshot["new" + eye + "Axis"]) : null;
  const marked = axis("OD") !== null || axis("OS") !== null;
  return <>
    <div className="lenses">
      {["OD", "OS"].map((eye) => <div key={eye}>
        <b>{eye === "OD" ? "Right" : "Left"} eye (<abbr title={eye === "OD" ? "Oculus dexter, right eye" : "Oculus sinister, left eye"}>{eye}</abbr>)</b>
        <div className="lens" data-add={snapshot["new" + eye + "Add"] ? true : undefined}>
          {axis(eye) !== null && <i className="lens-axis" aria-hidden="true" style={{ transform: `rotate(${-axis(eye)!}deg)` }} />}
          <strong>{snapshot["new" + eye + "Sphere"] || "—"}</strong>
          <span>{cylinderText(snapshot, eye) || "—"}{snapshot["new" + eye + "Axis"] ? ` × ${snapshot["new" + eye + "Axis"]}` : ""}</span>
          <span>{snapshot["new" + eye + "Add"] ? "add " + snapshot["new" + eye + "Add"] : "no add"}</span>
        </div>
      </div>)}
    </div>
    <p className="lens-caption">Sphere large, then cylinder × axis, then near add.{marked && " The marks on the rim show the axis."}</p>
  </>;
}
