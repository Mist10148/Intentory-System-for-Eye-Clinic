import { useState, type FormEvent } from "react";
import { api, downloadFile, useData, write } from "./api";
import { manilaTime, pesos, ReportLink, ReportTable } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

const base = "/staff-records";
const identifiers = ["SSS", "PhilHealth", "Pag-IBIG", "TIN", "GSIS", "PRC"];
type Profile = {
  name: string; position: string; employment: string; hiredOn: string; birthDate: string;
  phone: string; address: string; emergencyContact: string; gsisApplicable: boolean; licenseExpiresOn: string | null;
};
type Employee = {
  id: string; branchId: string; branch: string; staffId: string | null; employeeNo: string; profile: Profile; version: number;
  missingIdentifiers: string[]; expiredDocument: boolean; unpaidContribution: boolean; licenseDays: number | null;
  identifiers?: { field: string; masked: string }[];
};
type Document = { id: string; kind: string; name: string; expiresOn: string | null; createdAt: string };
type Operations = {
  month: string; contributions: { agency: string; branch: string; paid: boolean; reference: string; paidOn: string | null }[];
  attendance: { day: string; branch: string; schedule: string; status: string; timeIn: string | null; timeOut: string | null }[];
  notes: { id: string; branch: string; kind: string; note: string; createdAt: string }[];
  performance: { branch: string; metric: string; amount: number }[]; leave: number; late: number; absent: number;
};
const profileInputs = [
  ["name", "Full name", "text", true], ["position", "Position", "text", true],
  ["hiredOn", "Date hired", "date", true], ["birthDate", "Birth date", "date", true],
  ["phone", "Contact", "text", false], ["address", "Address", "text", false],
  ["emergencyContact", "Emergency contact", "text", false], ["licenseExpiresOn", "PRC expiry", "date", false],
] as const;
const fileKinds: Record<string, string> = { photo: "Staff photo", contract: "Contract", nbi: "NBI clearance",
  medical: "Medical certificate", "201": "201 file scan" };
const metricNames: Record<string, string> = { sale: "Net sales", saleCount: "Original sale count", exams: "Finalized exams",
  jobs: "Jobs handled", variance: "Net drawer variance", varianceCount: "Shifts with variance" };

function Flags({ employee }: { employee: Employee }) {
  const flags = [
    employee.missingIdentifiers.length > 0 ? "Missing " + employee.missingIdentifiers.join(", ") : "",
    employee.expiredDocument ? "Expired document" : "",
    employee.unpaidContribution ? "Current month contributions due" : "",
    employee.licenseDays !== null && employee.licenseDays <= 60
      ? employee.licenseDays < 0 ? "PRC expired" : `PRC expires in ${employee.licenseDays} days` : "",
  ].filter(Boolean);
  return flags.length ? <ul className="staff-flags">{flags.map((flag) => <li key={flag}>{flag}</li>)}</ul> : "No flags";
}

function EmployeeForm({ employee, ...props }: ViewProps & { employee?: Employee }) {
  const save = useSave(props);
  const accounts = useData<{ id: string; name: string }[]>(base + "/accounts", props.token, props.revision);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "");
    const profile = { ...Object.fromEntries(profileInputs.map(([name]) => [name, value(name)])),
      licenseExpiresOn: value("licenseExpiresOn") || null, gsisApplicable: form.has("gsisApplicable"), employment: value("employment") };
    void save.save<{ id: string }>(base + (employee ? "/" + employee.id : ""), employee ? "PUT" : "POST", {
      employeeNo: value("employeeNo"), branchId: value("branchId"), staffId: value("staffId") || null, profile,
      ...(employee ? { version: employee.version } : {}),
    }, "Employee profile saved.", (saved) => props.navigate(base + "?employee=" + saved.id));
  }
  return <form className="panel" onSubmit={submit} onChange={() => props.setDirty(true)}>
    <h2>{employee ? "Employee profile" : "New employee"}</h2>
    <div className="report-form-grid">
      <label>Employee number<input name="employeeNo" required maxLength={40} defaultValue={employee?.employeeNo} /></label>
      <label>Home branch<select name="branchId" required defaultValue={employee?.branchId ?? props.branchId}>
        <option value="">Select a branch</option>{props.session.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
      </select></label>
      <label>Linked sign-in for performance<select name="staffId" defaultValue={employee?.staffId ?? ""} disabled={!accounts?.data}>
        <option value="">Unlinked</option>{accounts?.data?.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
      </select></label>
      <label>Employment status<select name="employment" defaultValue={employee?.profile.employment ?? "probationary"}>
        <option value="probationary">Probationary</option><option value="regular">Regular</option><option value="contractual">Contractual</option>
      </select></label>
      {profileInputs.map(([name, label, type, required]) => <label key={name}>{label}
        <input name={name} type={type} required={required} defaultValue={employee?.profile[name] ?? ""} />
      </label>)}
      <label className="check"><input name="gsisApplicable" type="checkbox" defaultChecked={employee?.profile.gsisApplicable} /> GSIS applies</label>
    </div>
    <RequestMessage error={save.error || accounts?.error} />
    <button disabled={save.busy || !accounts?.data}>Save profile</button>
  </form>;
}

function StaffIdentifiers({ employee, ...props }: ViewProps & { employee: Employee }) {
  const [revealed, setRevealed] = useState<{ field: string; value: string }>();
  const [error, setError] = useState("");
  const save = useSave(props);
  return <section className="panel">
    <h2>Government and license numbers</h2>
    <ReportTable title="Recorded identifiers" headings={["Field", "Value", "Action"]} rows={identifiers.map((field) => {
      const recorded = employee.identifiers?.find((item) => item.field === field);
      const showing = revealed?.field === field;
      return [field, showing ? revealed.value : recorded?.masked ?? "Missing", recorded &&
        <button type="button" className="secondary" onClick={async () => {
          setError("");
          if (showing) { setRevealed(undefined); return; }
          setRevealed(undefined);
          try {
            const result = await api<{ value: string }>(`${base}/${employee.id}/identifiers/${field}/reveal`, props.token, write("POST"));
            setRevealed({ field, value: result.value });
          } catch (problem) { setError((problem as Error).message); }
        }}>{showing ? "Hide" : "Reveal"} {field}</button>];
    })} />
    <form className="report-filters" onSubmit={(event) => {
      event.preventDefault();
      const element = event.currentTarget;
      const form = new FormData(element);
      setRevealed(undefined);
      void save.save(`${base}/${employee.id}/identifiers/${form.get("field")}`, "PUT",
        { value: form.get("value") }, "Identifier updated.", () => element.reset());
    }}>
      <label>Update number<select name="field">{identifiers.map((field) => <option key={field}>{field}</option>)}</select></label>
      <label>New number (blank to remove)<input name="value" autoComplete="off" maxLength={80} /></label>
      <button disabled={save.busy}>Save number</button>
    </form>
    <RequestMessage error={error || save.error} />
  </section>;
}

function StaffDocuments({ employee, ...props }: ViewProps & { employee: Employee }) {
  const path = `${base}/${employee.id}/documents`;
  const result = useData<Document[]>(path, props.token, props.revision);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const save = useSave(props);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const element = event.currentTarget;
    const form = new FormData(element);
    const file = form.get("file");
    if (!(file instanceof File) || !file.size || file.size > 2_097_152) { setError("Choose a file of up to 2 MiB."); return; }
    setReading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      await save.save(path, "POST", { kind: form.get("kind"), name: file.name, mime: file.type,
        expiresOn: form.get("expiresOn") || null, content: btoa(binary) }, "Document uploaded.", () => element.reset());
    } catch (problem) { setError((problem as Error).message); }
    finally { setReading(false); }
  }
  return <section className="panel"><h2>Staff files</h2>
    <RequestMessage error={error || save.error || result?.error} loading={!result} />
    {result?.data && <ReportTable title="Private documents" headings={["Type", "File", "Expiry", "Added"]} rows={result.data.map((doc) => [
      fileKinds[doc.kind], <button className="secondary" onClick={() => {
        setError(""); void downloadFile(path + "/" + doc.id, props.token, doc.name).catch((problem: Error) => setError(problem.message));
      }}>Download {doc.name}</button>, doc.expiresOn ?? "—", manilaTime(doc.createdAt),
    ])} />}
    <form className="report-form-grid" onSubmit={submit}>
      <label>File type<select name="kind">{Object.entries(fileKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></label>
      <label>Expiry<input type="date" name="expiresOn" /></label>
      <label>PDF, PNG or JPEG<input type="file" name="file" accept="application/pdf,image/png,image/jpeg" required /></label>
      <button disabled={reading || save.busy}>Upload file</button>
    </form>
  </section>;
}

function StaffOperations({ employee, ...props }: ViewProps & { employee: Employee }) {
  const [month, setMonth] = useState("");
  const path = `${base}/${employee.id}/operations`;
  const result = useData<Operations>(path + (month ? "?month=" + month : ""), props.token, props.revision);
  const data = result?.data;
  const save = useSave(props);
  function submit(area: string, values: (form: FormData) => object) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const element = event.currentTarget;
      const form = new FormData(element);
      void save.save(path + "/" + area, area === "notes" ? "POST" : "PUT", values(form),
        "Staff record saved.", () => { if (area === "notes") element.reset(); });
    };
  }
  return <section className="panel">
    <h2>Attendance, contributions and performance</h2>
    <label>Report month<input type="month" value={month || data?.month || ""} onChange={(event) => setMonth(event.target.value)} /></label>
    <RequestMessage error={result?.error || save.error} loading={!result} />
    {data && <>
      <details open><summary>Contributions</summary>
        <ReportTable title="Monthly contributions" headings={["Agency", "Branch", "Status", "Reference", "Paid date"]}
          rows={data.contributions.map((row) => [row.agency, row.branch, row.paid ? "Paid" : "Unpaid", row.reference, row.paidOn])} />
        <form className="report-form-grid" onSubmit={submit("contributions", (form) => ({
          month: data.month, paid: form.get("paid") === "true", agency: form.get("agency"),
          reference: form.get("reference"), paidOn: form.get("paidOn") || null,
        }))}>
          <label>Agency<select name="agency"><option>SSS</option><option>PhilHealth</option><option>Pag-IBIG</option></select></label>
          <label>Status<select name="paid"><option value="false">Unpaid</option><option value="true">Paid</option></select></label>
          <label>Payment reference<input name="reference" maxLength={100} /></label>
          <label>Paid date<input type="date" name="paidOn" /></label>
          <button disabled={save.busy}>Save contribution</button>
        </form>
      </details>
      <details><summary>Attendance and leave</summary>
        <p>{data.late} late · {data.absent} absent · {data.leave} minutes of leave available</p>
        <ReportTable title="Attendance records" headings={["Date", "Branch", "Schedule", "Status", "Time in", "Time out"]}
          rows={data.attendance.map((row) => [row.day, row.branch, row.schedule, row.status, row.timeIn, row.timeOut])} />
        <form className="report-form-grid" onSubmit={submit("attendance", (form) => ({
          day: form.get("day"), schedule: form.get("schedule"), status: form.get("status"),
          timeIn: form.get("timeIn") || null, timeOut: form.get("timeOut") || null,
        }))}>
          <label>Date<input type="date" name="day" required /></label>
          <label>Branch schedule<input name="schedule" maxLength={100} /></label>
          <label>Status<select name="status"><option>present</option><option>late</option><option>absent</option><option>leave</option></select></label>
          <label>Time in<input type="time" name="timeIn" /></label><label>Time out<input type="time" name="timeOut" /></label>
          <button disabled={save.busy}>Save attendance</button>
        </form>
        <form className="report-filters" onSubmit={submit("leave", (form) => ({ minutes: Number(form.get("minutes")) }))}>
          <label>Leave balance in minutes<input type="number" min="0" max="525600" name="minutes" required defaultValue={data.leave} /></label>
          <button disabled={save.busy}>Save leave</button>
        </form>
      </details>
      <details><summary>Attributed performance</summary>
        <ReportTable title="Monthly operational activity" headings={["Branch", "Measure", "Result"]}
          rows={data.performance.map((row) => [row.branch, metricNames[row.metric],
            ["sale", "variance"].includes(row.metric) ? pesos(row.amount) : row.amount])} />
      </details>
      <details><summary>Owner notes</summary>
        <ReportTable title="Commendations and warnings" headings={["Type", "Branch", "Note", "Added"]}
          rows={data.notes.map((row) => [row.kind, row.branch, row.note, manilaTime(row.createdAt)])} />
        <form className="report-form-grid" onSubmit={submit("notes", (form) => ({ kind: form.get("kind"), note: form.get("note") }))}>
          <label>Type<select name="kind"><option>commendation</option><option>warning</option></select></label>
          <label>Note<textarea name="note" required maxLength={1000} /></label><button disabled={save.busy}>Add note</button>
        </form>
      </details>
    </>}
  </section>;
}

export function StaffRecords({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const id = params.get("employee");
  const isNew = params.has("new");
  const result = useData<Employee | Employee[]>(isNew ? null : base + (id ? "/" + encodeURIComponent(id)
    : props.branchId ? "?branch=" + props.branchId : ""), props.token, props.revision);
  const list = Array.isArray(result?.data) ? result.data : null;
  const employee = !Array.isArray(result?.data) ? result?.data : null;
  const scope = props.branchId ? "?branch=" + props.branchId : "";
  return <>
    {(id || isNew) && <ReportLink to={base + scope} navigate={props.navigate}>Back to staff register</ReportLink>}
    {!isNew && <RequestMessage error={result?.error} loading={!result} />}
    {list && <section className="panel"><ReportLink to={base + (scope ? scope + "&new=1" : "?new=1")} navigate={props.navigate}>Add employee</ReportLink>
      <ReportTable title="Staff register" headings={["Employee", "Branch", "Position", "Flags"]} rows={list.map((row) => [
        <ReportLink to={base + "?employee=" + row.id + (scope ? "&" + scope.slice(1) : "")} navigate={props.navigate}>
          {row.profile.name} · {row.employeeNo}</ReportLink>, row.branch, row.profile.position, <Flags employee={row} />,
      ])} />
    </section>}
    {isNew && <EmployeeForm {...props} />}
    {employee && <>
      <div className="panel"><h2>{employee.profile.name}</h2><p>{employee.branch} · {employee.employeeNo}</p><Flags employee={employee} /></div>
      <EmployeeForm key={employee.version} {...props} employee={employee} />
      <StaffIdentifiers {...props} employee={employee} />
      <StaffDocuments {...props} employee={employee} />
      <StaffOperations {...props} employee={employee} />
    </>}
  </>;
}
