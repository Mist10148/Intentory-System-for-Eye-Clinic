import { branchColor } from "./charts";
import { useState } from "react";
import { query } from "./api";
import { findPatients } from "./clinical-patients";
import { RequestMessage, type ViewProps } from "./workspace";
import { money } from "./procurement";

export const pesosInput = { type: "number", min: "0", max: "9999999999.99", step: ".01", inputMode: "decimal" as const };
export const centavos = (value: FormDataEntryValue | string | null) => Math.round(Number(value) * 100);
export const counterPath = (branch: string) => "/counter/" + branch;
export const counterRoute = (route: string, branch: string, params: Record<string, string> = {}) => route + "?" + query({ branch, ...params });
export const manilaToday = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
export const shortRef = (id: string) => id.slice(0, 8).toUpperCase();

export type PatientChoice = { id: string; patientNumber: string; firstName: string; lastName: string; discountEligibility?: string | null };
export type HandoffChoice = { id: string; patientId: string; patientName: string; patientNumber: string; version: number; valid: boolean };
export type Tender = "cash" | "card" | "ewallet" | "company" | "hmo";
export const tenderNames: Record<Tender, string> = { cash: "Cash", card: "Card", ewallet: "E-wallet", company: "Company", hmo: "HMO" };

// Money and stock belong to one branch, so ask for it instead of leaving a dead end.
export function ChooseBranch({ props, title, route, counterOnly = true }: { props: ViewProps; title: string; route: string; counterOnly?: boolean }) {
  const branches = props.session.branches.filter((row) => row.active && (row.roles.includes("counter") || !counterOnly));
  return <section className="panel choose-branch"><h2>{title}</h2><ul>{branches.map((row) =>
    <li key={row.id}><button className="secondary" onClick={() => props.navigate(counterRoute(route, row.id))}>
      <i className="dot" style={{ background: branchColor(props.session.branches, row.id) }} />{row.name}</button></li>)}</ul></section>;
}

export function PatientPicker({ props, label, selected, onSelect }: {
  props: ViewProps; label: string; selected: PatientChoice | null; onSelect: (value: PatientChoice | null) => void;
}) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<PatientChoice[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function find() {
    if (!search.trim()) return;
    setBusy(true);
    setError("");
    try {
      setResults((await findPatients("/clinical/" + props.branchId, props.token, search)).rows);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not find patients.");
    } finally { setBusy(false); }
  }
  if (selected) return <div className="counter-selection">
    <strong>{selected.firstName} {selected.lastName}</strong><span>{selected.patientNumber}</span>
    <button className="link" type="button" onClick={() => { setResults(undefined); onSelect(null); }}>Change {label.toLowerCase()}</button>
  </div>;
  return <div className="counter-selection">
    <div className="toolbar counter-search">
      <label>{label}<input type="search" placeholder="Name, phone, ID or birth date" value={search}
        onChange={(event) => { setSearch(event.target.value); setResults(undefined); }}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void find(); } }} /></label>
      <button type="button" className="secondary" disabled={busy} onClick={() => void find()}>Find</button>
    </div>
    <RequestMessage error={error} loading={busy} />
    {results?.length === 0 && <p role="status">No matching patients at this branch.</p>}
    {results && results.length > 0 && <ul className="patient-options">
      {results.map((patient) => <li key={patient.id}><button className="link" type="button" onClick={() => onSelect(patient)}>
        {patient.firstName} {patient.lastName} · {patient.patientNumber}
      </button></li>)}
    </ul>}
  </div>;
}

export function JobFields() {
  return <div className="counter-fields">
    <label>Lab<input name="lab" required maxLength={120} /></label>
    <label>Supplier<input name="supplier" maxLength={120} /></label>
    <label>Promised date<input name="promisedOn" type="date" defaultValue={manilaToday()} required /></label>
    <label>Production instructions<textarea name="instructions" rows={2} maxLength={500} /></label>
  </div>;
}

export function jobFrom(form: FormData) {
  return { lab: String(form.get("lab")), supplier: String(form.get("supplier") ?? ""),
    instructions: String(form.get("instructions") ?? ""), promisedOn: String(form.get("promisedOn")) };
}

export function TenderFields({ tender, onTender, amount, showAmount = false, accountKind }: {
  tender: Tender; onTender: (value: Tender) => void; amount: number; showAmount?: boolean; accountKind?: "company" | "hmo";
}) {
  const choices: Tender[] = ["cash", "card", "ewallet"];
  const [enteredAmount, setEnteredAmount] = useState("");
  const [cashReceived, setCashReceived] = useState("");
  if (accountKind) choices.push(accountKind);
  return <div className="counter-fields">
    <div className="full"><b>Payment method</b><div className="segmented">
      {choices.map(key=><button key={key} type="button" aria-pressed={key===tender}
        onClick={()=>onTender(key)}>{tenderNames[key]}</button>)}
    </div><input type="hidden" name="tender" value={tender}/></div>
    {showAmount && <label>Payment amount (PHP)<input name="amount" {...pesosInput} min=".01" max={(amount / 100).toFixed(2)} required
      value={enteredAmount} onChange={(event) => setEnteredAmount(event.target.value)} /></label>}
    {tender === "cash"
      ? <><label>Cash received (PHP)<input name="received" {...pesosInput} required value={cashReceived}
        onChange={(event) => setCashReceived(event.target.value)} /></label>
        {cashReceived && <p>Change · {money(Math.max(0, centavos(cashReceived) - (showAmount ? centavos(enteredAmount) : amount)))}</p>}</>
      : <label>Confirmed payment reference<input name="paymentReference" required maxLength={80} autoComplete="off"
        aria-describedby="payment-reference-help" /><small id="payment-reference-help">Enter the confirmation reference from the external payment.</small></label>}
  </div>;
}

export function paymentFrom(form: FormData, tender: Tender, amount: number) {
  return { tender, amount, received: tender === "cash" ? centavos(form.get("received")) : 0,
    reference: tender === "cash" ? "" : String(form.get("paymentReference") ?? "").trim() };
}
