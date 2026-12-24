import { useEffect, useState, type FormEvent } from "react";
import { api, downloadFile, fileUrl, query, useData, write } from "./api";
import { shortDate } from "./clinical-patients";
import { manilaTime, pesos, ReportLink, ReportTable } from "./reporting";
import { attendanceNames, attendanceTone, clockText, MonthGrid, SchedulePlan } from "./staff-time";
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
  photoId: string | null; today: { status: string; timeIn: string | null; timeOut: string | null; branch: string } | null;
  identifiers?: { field: string; masked: string }[];
};
type Document = { id: string; kind: string; name: string; expiresOn: string | null; createdAt: string };
export type Operations = {
  month: string; year: { month: string; agency: string; paid: boolean; reference: string; paidOn: string | null }[];
  attendance: { day: string; branch: string; branchId: string; schedule: string; status: string; timeIn: string | null; timeOut: string | null;
    corrected: boolean; reason: string }[];
  schedule: { weekday: number; branchId: string; branch: string; startsAt: string; endsAt: string }[];
  clock: { id: string; kind: "in" | "out"; day: string; at: string; branch: string }[]; unrecorded: string[]; leaveTaken: number;
  notes: { id: string; branch: string; kind: string; note: string; createdAt: string }[];
  performance: { branch: string; metric: string; amount: number }[]; leave: number; late: number; absent: number;
};
const profileInputs = [
  ["name", "Full name", "text", true], ["position", "Position", "text", true],
  ["hiredOn", "Date hired", "date", true], ["birthDate", "Birth date", "date", true],
  ["phone", "Contact", "text", false], ["address", "Address", "text", false],
  ["emergencyContact", "Emergency contact", "text", false], ["licenseExpiresOn", "PRC license expires (optometrists)", "date", false],
] as const;
const fileKinds: Record<string, string> = { photo: "Staff photo", contract: "Contract", nbi: "NBI clearance",
  medical: "Medical certificate", "201": "201 file scan" };
const agencies = ["SSS", "PhilHealth", "Pag-IBIG"];
const jobs: Record<string, string> = { probationary: "Probationary", regular: "Regular", contractual: "Contractual" };
const monthName = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (month: string) => monthName.format(new Date(month + "-01T00:00:00Z"));
const metricNames: Record<string, string> = { sale: "Net sales", saleCount: "Sales made", exams: "Exams signed",
  jobs: "Orders handled", variance: "Cash over or short", varianceCount: "Shifts that did not balance" };

const flagKinds = { number: "Missing number", document: "Expired document", contribution: "Contribution unpaid", license: "License expiring" };
function flagsOf(employee: Employee) {
  return [
    employee.missingIdentifiers.length > 0 && ["number", "No " + employee.missingIdentifiers.join(", ") + " number", "low"],
    employee.expiredDocument && ["document", "Expired document", "down"],
    employee.unpaidContribution && ["contribution", "This month's contributions unpaid", "low"],
    employee.licenseDays !== null && employee.licenseDays <= 60 && ["license",
      employee.licenseDays < 0 ? "PRC license expired" : employee.licenseDays === 0 ? "PRC license expires today" : `PRC license expires in ${employee.licenseDays} days`, employee.licenseDays <= 0 ? "down" : "low"],
  ].filter((flag) => flag !== false) as [keyof typeof flagKinds, string, string][];
}
function Flags({ employee }: { employee: Employee }) {
  const flags = flagsOf(employee);
  return flags.length ? <ul className="staff-flags">{flags.map(([kind, flag, tone]) => <li className={"badge " + tone} key={kind}>{flag}</li>)}</ul> : <span className="badge">Complete</span>;
}
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((part) => part[0]).filter((_, index, all) => index === 0 || index === all.length - 1).join("").toUpperCase();
function StaffPhoto({ employee, token }: { employee: Employee; token: string }) {
  const [photo, setPhoto] = useState("");
  useEffect(() => {
    let current = true;
    setPhoto("");
    if (employee.photoId) fileUrl(`${base}/${employee.id}/documents/${employee.photoId}`, token).then((url) => { if (current) setPhoto(url); }, () => undefined);
    return () => { current = false; };
  }, [employee.photoId]);
  return photo ? <img className="avatar large" src={photo} alt={"Photo of " + employee.profile.name} onError={() => setPhoto("")} />
    : <span className="avatar large" aria-hidden="true">{initials(employee.profile.name)}</span>;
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
    }, "Employee profile saved.", (saved) => props.navigate(base + "?" + query({ branch: props.branchId, employee: saved.id })));
  }
  return <form className="panel editor" onSubmit={submit} onChange={() => props.setDirty(true)}>
    <h2>{employee ? "Profile" : "New staff member"}</h2>
    <div className="field-grid">
      <label>Employee ID<input name="employeeNo" required maxLength={40} defaultValue={employee?.employeeNo} /></label>
      <label>Home branch<select name="branchId" required defaultValue={employee?.branchId ?? props.branchId}>
        <option value="">Select a branch</option>{props.session.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
      </select></label>
      <label>Sign-in account<select name="staffId" key={accounts?.data ? "ready" : "loading"} defaultValue={employee?.staffId ?? ""} disabled={!accounts?.data}>
        <option value="">None</option>{accounts?.data?.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
      </select></label>
      <label>Employment status<select name="employment" defaultValue={employee?.profile.employment ?? "probationary"}>
        <option value="probationary">Probationary</option><option value="regular">Regular</option><option value="contractual">Contractual</option>
      </select></label>
      {profileInputs.map(([name, label, type, required]) => <label key={name}>{label}
        <input name={name} type={type} required={required} defaultValue={employee?.profile[name] ?? ""} />
      </label>)}
      <label className="check"><input name="gsisApplicable" type="checkbox" defaultChecked={employee?.profile.gsisApplicable} /> Has a GSIS number, for example a former government employee</label>
    </div>
    <p className="muted">Linking the sign-in account lets this person clock in and fills in the Performance tab.</p>
    <RequestMessage error={save.error || accounts?.error} />
    <div className="actions"><button disabled={save.busy || !accounts?.data}>Save profile</button></div>
  </form>;
}

function StaffIdentifiers({ employee, ...props }: ViewProps & { employee: Employee }) {
  const [revealed, setRevealed] = useState<{ field: string; value: string }>();
  const [error, setError] = useState("");
  const save = useSave(props);
  return <section className="panel item-detail">
    <h2>Government and license numbers</h2>
    <p className="muted">Numbers are stored encrypted. Showing one is logged with your name and the time.</p>
    <ReportTable fold title="Recorded numbers" headings={["Agency", "Number", "Show"]} rows={identifiers.map((field) => {
      const recorded = employee.identifiers?.find((item) => item.field === field);
      const showing = revealed?.field === field;
      return [field, showing ? revealed.value : recorded?.masked ?? (field === "GSIS" && !employee.profile.gsisApplicable ? "Does not apply" : field === "PRC" ? "Not recorded" : <span className="badge low">Missing</span>), recorded &&
        <button type="button" className="secondary" onClick={async () => {
          setError("");
          if (showing) { setRevealed(undefined); return; }
          setRevealed(undefined);
          try {
            const result = await api<{ value: string }>(`${base}/${employee.id}/identifiers/${field}/reveal`, props.token, write("POST"));
            setRevealed({ field, value: result.value });
          } catch (problem) { setError((problem as Error).message); }
        }}>{showing ? "Hide" : "Show"} {field}</button>];
    })} />
    <form className="report-filters" onSubmit={(event) => {
      event.preventDefault();
      const element = event.currentTarget;
      const form = new FormData(element);
      setRevealed(undefined);
      void save.save(`${base}/${employee.id}/identifiers/${form.get("field")}`, "PUT",
        { value: form.get("value") }, "Number saved.", () => element.reset());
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
  const today = manilaDay();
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
  return <section className="panel item-detail"><h2>Documents</h2>
    <p className="muted">Only the owner can open these. Upload a new copy to replace an expired one.</p>
    <RequestMessage error={error || save.error || result?.error} loading={!result} />
    {result?.data && <ReportTable fold title="Staff documents" empty="No documents yet." headings={["Type", "File", "Expiry", "Added"]} rows={result.data.map((doc, index, all) => [
      fileKinds[doc.kind], <button className="secondary" onClick={() => {
        setError(""); void downloadFile(path + "/" + doc.id, props.token, doc.name).catch((problem: Error) => setError(problem.message));
      }}>Download {doc.name}</button>,
      doc.expiresOn ? <>{shortDate(doc.expiresOn)} {doc.expiresOn < today && (all.findIndex((item) => item.kind === doc.kind) === index
        ? <span className="badge down">Expired</span> : <span className="muted">Replaced</span>)}</> : "None", manilaTime(doc.createdAt),
    ])} />}
    <form className="report-form-grid" onSubmit={submit}>
      <label>Document<select name="kind">{Object.entries(fileKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></label>
      <label>Expires<input type="date" name="expiresOn" /></label>
      <label>PDF, PNG or JPEG<input type="file" name="file" accept="application/pdf,image/png,image/jpeg" required /></label>
      <button disabled={reading || save.busy}>Upload file</button>
    </form>
  </section>;
}

const manilaDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());

function StaffOperations({ employee, tab, ...props }: ViewProps & { employee: Employee; tab: string }) {
  const [month, setMonth] = useState("");
  const [due, setDue] = useState<{ month: string; agency: string }>();
  const [day, setDay] = useState<Operations["attendance"][number]>();
  const path = `${base}/${employee.id}/operations`;
  const result = useData<Operations>(path + (month ? "?month=" + month : ""), props.token, props.revision);
  const data = result?.data;
  const save = useSave(props);
  function submit(area: string, values: (form: FormData) => object, message: string, done?: () => void) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const element = event.currentTarget;
      void save.save(path + "/" + area, area === "notes" ? "POST" : "PUT", values(new FormData(element)), message,
        () => { if (area === "notes") element.reset(); done?.(); });
    };
  }
  const titles: Record<string, string> = { contributions: "Contributions", attendance: "Attendance and leave", performance: "Performance", notes: "Notes" };
  // Newest month first, going back to the month this person was hired.
  const months = data ? Array.from({ length: 12 }, (_, index) => {
    const start = new Date(data.month + "-01T00:00:00Z");
    start.setUTCMonth(start.getUTCMonth() - index);
    return start.toISOString().slice(0, 7);
  }).filter((item) => item >= employee.profile.hiredOn.slice(0, 7)) : [];
  const recorded = (item: { month: string; agency: string }) => data?.year.find((row) => row.month === item.month && row.agency === item.agency);
  return <section className="panel item-detail">
    <div className="record-header"><h2>{titles[tab]}</h2>
      {tab !== "notes" && <label>{tab === "contributions" ? "Year ending" : "Month"}<input type="month" value={month || data?.month || ""} max={manilaDay().slice(0, 7)}
        onChange={(event) => { setMonth(event.target.value); setDue(undefined); setDay(undefined); }} /></label>}</div>
    <RequestMessage error={result?.error || save.error} loading={!result} />
    {data && tab === "contributions" && <>
      <div className="table-region" tabIndex={0} role="region" aria-label="Contributions by month"><table className="contribution-table">
        <thead><tr><th scope="col">Month</th>{agencies.map((agency) => <th scope="col" key={agency}>{agency}</th>)}</tr></thead>
        <tbody>{months.map((item) => <tr key={item}><th scope="row">{monthLabel(item)}</th>{agencies.map((agency) => {
          const entry = recorded({ month: item, agency });
          return <td key={agency}><button className="link" aria-label={`${agency}, ${monthLabel(item)}: ${entry?.paid ? "paid" : "unpaid"}. Edit`} onClick={() => setDue({ month: item, agency })}>
            <span className={"badge " + (entry?.paid ? "" : item === manilaDay().slice(0, 7) ? "low" : "down")}>{entry?.paid ? "Paid" : "Unpaid"}</span></button>
            {entry?.paid && <small>{shortDate(entry.paidOn!)}<br />{entry.reference}</small>}</td>;
        })}</tr>)}</tbody></table></div>
      {due ? <form className="report-form-grid" key={due.month + due.agency} onSubmit={submit("contributions", (form) => ({ ...due, paid: form.get("paid") === "true",
        reference: form.get("paid") === "true" ? form.get("reference") : "", paidOn: form.get("paid") === "true" ? form.get("paidOn") || null : null,
      }), "Contribution saved.", () => setDue(undefined))}>
        <h3 className="full">{due.agency} for {monthLabel(due.month)}</h3>
        <label>Status<select name="paid" defaultValue="true"><option value="true">Paid</option><option value="false">Unpaid</option></select></label>
        <label>Payment reference<input name="reference" maxLength={100} defaultValue={recorded(due)?.reference} autoFocus /></label>
        <label>Date paid<input type="date" name="paidOn" max={manilaDay()} defaultValue={recorded(due)?.paidOn ?? manilaDay()} /></label>
        <button disabled={save.busy}>Save contribution</button>
      </form> : <p className="muted">Choose a month to record its payment.</p>}
    </>}
    {data && tab === "attendance" && <>
      <dl className="stats staff-counts"><div><dt>Late</dt><dd>{data.late}</dd></div><div><dt>Absent</dt><dd>{data.absent}</dd></div>
        <div><dt>Leave left this year</dt><dd>{Number((data.leave / 480 - data.leaveTaken).toFixed(2))} days</dd></div></dl>
      <MonthGrid month={data.month} days={data.attendance} />
      {data.unrecorded.length > 0 && <div className="notice"><p>Scheduled, but nothing recorded:</p><div className="actions">{data.unrecorded.map((item) =>
        <button className="link" key={item} onClick={() => setDay({ day: item, branch: "", branchId: "", schedule: "", status: "absent", timeIn: null, timeOut: null, corrected: false, reason: "" })}>{shortDate(item)}</button>)}</div></div>}
      {data.attendance.length === 0 ? <p className="muted">No attendance recorded in {monthLabel(data.month)}.</p>
        : <ReportTable fold title={"Attendance in " + monthLabel(data.month)} headings={["Date", "Branch", "Schedule", "Status", "In", "Out", "Correct"]}
          rows={data.attendance.map((row) => [shortDate(row.day), row.branch, row.schedule.split("–").map(clockText).join(" to "), <><span className={"badge " + attendanceTone(row.status)}>{attendanceNames[row.status]}</span>
            {row.corrected && row.reason && <small> Corrected: {row.reason}</small>}</>, clockText(row.timeIn), clockText(row.timeOut),
            <button className="link" aria-label={"Correct " + shortDate(row.day)} onClick={() => setDay(row)}>Correct</button>])} />}
      <form className="report-form-grid" key={day ? day.day + day.branchId : "new"} onSubmit={submit("attendance", (form) => ({
        day: form.get("day"), schedule: day?.schedule || scheduleFor(data, String(form.get("day"))), status: form.get("status"), reason: form.get("reason"),
        timeIn: form.get("timeIn") || null, timeOut: form.get("timeOut") || null, ...(form.get("branchId") ? { branchId: form.get("branchId") } : {}),
      }), "Attendance saved.", () => setDay(undefined))}>
        <h3 className="full">{day ? "Correct " + shortDate(day.day) : "Add a day"}</h3>
        <label>Date<input type="date" name="day" required max={manilaDay()} defaultValue={day?.day} readOnly={Boolean(day)} /></label>
        <label>Branch<select name="branchId" defaultValue={day?.branchId || employee.branchId}>{props.session.branches.filter((branch) => !day?.branchId || branch.id === day.branchId)
          .map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
        <label>Status<select name="status" defaultValue={day?.status} autoFocus={Boolean(day)}>{Object.entries(attendanceNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Time in<input type="time" name="timeIn" defaultValue={day?.timeIn ?? ""} /></label><label>Time out<input type="time" name="timeOut" defaultValue={day?.timeOut ?? ""} /></label>
        <label>Reason<input name="reason" maxLength={300} required={Boolean(day?.branchId)} placeholder={day?.branchId ? "" : "Optional"} /></label>
        <div className="actions full"><button disabled={save.busy}>Save attendance</button>{day && <button type="button" className="secondary" onClick={() => setDay(undefined)}>Cancel</button>}</div>
      </form>
      <SchedulePlan key={JSON.stringify(data.schedule)} props={props} path={`${base}/${employee.id}/schedule`} schedule={data.schedule} home={employee.branchId} />
      <form className="report-filters" key={"leave" + data.leave} onSubmit={submit("leave", (form) => ({ minutes: Math.round(Number(form.get("days")) * 480) }), "Leave allowance saved.")}>
        <label>Leave allowance for the year, in days<input type="number" min="0" max="365" step="0.5" name="days" required defaultValue={data.leave / 480} /></label>
        <button disabled={save.busy}>Save allowance</button><p className="muted">Days marked as leave this year: {data.leaveTaken}. One day counts as 8 hours.</p>
      </form>
      {data.clock.length > 0 && <details className="document-action"><summary>Clock-in history</summary><ul className="plain-list">{data.clock.map((event) =>
        <li key={event.id}>{manilaTime(event.at)}: clocked {event.kind} at {event.branch}</li>)}</ul></details>}
    </>}
    {data && tab === "performance" && (!employee.staffId ? <p className="notice">Link a sign-in account in the profile to see sales, exams and orders.</p>
      : data.performance.length === 0 ? <p className="muted">No sales, exams, orders or closed shifts in {monthLabel(data.month)}.</p>
      : <><ReportTable fold title={"Work done in " + monthLabel(data.month)} headings={["Branch", ...performanceOrder.filter((metric) => data.performance.some((row) => row.metric === metric)).map((metric) => metricNames[metric]!)]}
          rows={[...new Set(data.performance.map((row) => row.branch))].map((branch) => [branch, ...performanceOrder.filter((metric) => data.performance.some((row) => row.metric === metric)).map((metric) => {
            const amount = data.performance.find((row) => row.branch === branch && row.metric === metric)?.amount ?? 0;
            return ["sale", "variance"].includes(metric) ? pesos(amount) : amount;
          })])} />
        <ReportLink to={"/activity?person=" + employee.staffId} navigate={props.navigate}>See changes made by {employee.profile.name}</ReportLink></>)}
    {data && tab === "notes" && <>
      <p className="muted">Only the owner can see these. Notes cannot be edited or removed.</p>
      {data.notes.length === 0 ? <p>No commendations or warnings yet.</p> : <ul className="plain-list note-list">{data.notes.map((note) => <li key={note.id}>
        <span className={"badge " + (note.kind === "warning" ? "down" : "")}>{note.kind === "warning" ? "Warning" : "Commendation"}</span> <small>{manilaTime(note.createdAt)}, {note.branch}</small><p>{note.note}</p></li>)}</ul>}
      <form className="report-form-grid" onSubmit={submit("notes", (form) => ({ kind: form.get("kind"), note: form.get("note") }), "Note added.")}>
        <label>Type<select name="kind"><option value="commendation">Commendation</option><option value="warning">Warning</option></select></label>
        <label className="full">Note<textarea name="note" required maxLength={1000} /></label><button disabled={save.busy}>Add note</button>
      </form></>}
  </section>;
}
const performanceOrder = ["sale", "saleCount", "exams", "jobs", "variance", "varianceCount"];
function scheduleFor(data: Operations, day: string) {
  const plan = data.schedule.find((item) => item.weekday === new Date(day + "T00:00:00Z").getUTCDay());
  return plan ? plan.startsAt + "–" + plan.endsAt : "";
}

const tabs = [["profile", "Profile"], ["numbers", "Government numbers"], ["contributions", "Contributions"], ["documents", "Documents"],
  ["attendance", "Attendance and leave"], ["performance", "Performance"], ["notes", "Notes"]] as const;

export function StaffRecords({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const id = params.get("employee");
  const isNew = params.has("new");
  const tab = params.get("tab") ?? "profile";
  const [term, setTerm] = useState("");
  const [flag, setFlag] = useState("");
  const result = useData<Employee | Employee[]>(isNew ? null : base + (id ? "/" + encodeURIComponent(id)
    : props.branchId ? "?branch=" + props.branchId : ""), props.token, props.revision);
  const list = Array.isArray(result?.data) ? result.data : null;
  const employee = !Array.isArray(result?.data) ? result?.data : null;
  const link = (more: Record<string, string>) => base + "?" + query({ branch: props.branchId, ...more });
  const words = term.trim().toLowerCase();
  const shown = list?.filter((row) => (!flag || flagsOf(row).some(([kind]) => kind === flag))
    && (row.profile.name + " " + row.employeeNo + " " + row.profile.position).toLowerCase().includes(words)) ?? [];
  return <>
    {(id || isNew) && <p className="back-search"><ReportLink to={link({})} navigate={props.navigate}>Back to all staff</ReportLink></p>}
    {!isNew && <RequestMessage error={result?.error} loading={!result} />}
    {list && <section className="panel item-detail">
      <div className="toolbar staff-tools"><label>Find<input type="search" value={term} placeholder="Name, ID or position" onChange={(event) => setTerm(event.target.value)} /></label>
        <label>Needs attention<select value={flag} onChange={(event) => setFlag(event.target.value)}><option value="">Everyone</option>
          {Object.entries(flagKinds).map(([kind, label]) => <option key={kind} value={kind}>{label} ({list.filter((row) => flagsOf(row).some(([item]) => item === kind)).length})</option>)}</select></label>
        <button onClick={() => props.navigate(link({ new: "1" }))}>New staff member</button></div>
      {list.length === 0 ? <p className="empty">No staff records yet. Add the first person.</p> : <ReportTable fold title={`${shown.length} staff`} headings={["Name", "Position", "Branch", "Today", "Record"]} rows={shown.map((row) => [
        <><ReportLink to={link({ employee: row.id })} navigate={props.navigate}>{row.profile.name}</ReportLink><small> {row.employeeNo}</small></>,
        <>{row.profile.position}<small> {jobs[row.profile.employment]}</small></>, row.branch,
        row.today ? <><span className={"badge " + attendanceTone(row.today.status)}>{attendanceNames[row.today.status]}</span>{row.today.timeIn && <small> {row.today.timeOut ? clockText(row.today.timeIn) + " to " + clockText(row.today.timeOut) : "Since " + clockText(row.today.timeIn)}</small>}</> : <span className="muted">Not in</span>,
        <Flags employee={row} />])} />}
    </section>}
    {isNew && <EmployeeForm {...props} />}
    {employee && <>
      <section className="panel patient-heading"><StaffPhoto employee={employee} token={props.token} /><div><h2>{employee.profile.name}</h2>
        <p className="muted">{employee.profile.position}, {jobs[employee.profile.employment]?.toLowerCase()}<br />{employee.employeeNo}, {employee.branch}</p><Flags employee={employee} /></div></section>
      <div className="segmented patient-tabs" role="group" aria-label="Staff record sections">{tabs.map(([key, label]) => <button key={key} aria-pressed={key === tab}
        onClick={() => props.navigate(link({ employee: employee.id, tab: key }))}>{label}</button>)}</div>
      {tab === "profile" ? <EmployeeForm key={employee.version} {...props} employee={employee} />
        : tab === "numbers" ? <StaffIdentifiers {...props} employee={employee} />
        : tab === "documents" ? <StaffDocuments {...props} employee={employee} />
        : <StaffOperations key={tab} {...props} employee={employee} tab={tab} />}
    </>}
  </>;
}
