import { useEffect, useState } from "react";
import { importColumns, importLimit, readCsv, readTable, type ImportKind, type ImportRow } from "../../src/api/ops/import-columns";
import { api, download, query, useData, write } from "./api";
import { confirmAction } from "./dialog";
import { manilaTime, ReportTable } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Row = { line: number; label: string; status: "add" | "leave" | "check" | "error"; message: string };
type Batch = { id: string; kind: ImportKind; branch: string | null; importedBy: string; fileName: string; createdAt: string; leftOut: number;
  added: number; undone: number; undoneAt: string | null; undoneBy: string | null };
type Upload = { name: string; rows: ImportRow[]; ignored: string[] };
const kindNames: Record<ImportKind, string> = { products: "Products", stock: "Opening stock", patients: "Patients" };
const outcomes: Record<Row["status"], string> = { error: "Has an error", check: "Possible match", add: "Will be added", leave: "Left as it is" };
const shown = 50;

function cellText(cell: unknown) {
  if (cell === null || cell === undefined) return "";
  return cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell);
}
async function readFile(kind: ImportKind, file: File): Promise<Upload> {
  if (file.size > 5 * 1024 * 1024) throw new Error("This file is larger than 5 MB. Split it into smaller files.");
  let table: string[][];
  if (/\.csv$/i.test(file.name)) {
    const bytes = await file.arrayBuffer();
    let source: string;
    // Older Excel versions save CSV in the Windows character set.
    try { source = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { source = new TextDecoder("windows-1252").decode(bytes); }
    table = readCsv(source);
  } else if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import("read-excel-file/browser");
    try { table = (await readSheet(file)).map((row) => row.map(cellText)); }
    catch { throw new Error("This file could not be read. Save it as an Excel workbook (.xlsx) and try again."); }
  } else throw new Error("Choose an Excel workbook (.xlsx) or a CSV file.");
  return { name: file.name.slice(-160), ...readTable(kind, table) };
}

export function Imports({ params, ...props }: ViewProps & { params: URLSearchParams }) {
  const owner = props.session.actor.owner;
  const kinds: ImportKind[] = owner ? ["products", "stock", "patients"] : ["patients"];
  const asked = params.get("kind") as ImportKind;
  const kind = kinds.includes(asked) ? asked : kinds[0]!;
  const [upload, setUpload] = useState<Upload>();
  const [plan, setPlan] = useState<{ key: string; rows: Row[]; adding: number }>();
  const [possible, setPossible] = useState(false);
  const [filter, setFilter] = useState<Row["status"] | "">("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const save = useSave(props);
  const history = useData<Batch[]>("/imports", props.token, props.revision);
  const needsBranch = kind !== "products" && !props.branchId;
  const branch = props.session.branches.find((row) => row.id === props.branchId);
  const payload = upload && !needsBranch ? { kind, branchId: kind === "products" ? null : props.branchId, rows: upload.rows, addPossibleMatches: possible } : undefined;
  const key = JSON.stringify(payload ?? null);

  useEffect(() => {
    if (!payload) return;
    const abort = new AbortController();
    setError("");
    api<{ rows: Row[]; adding: number }>("/imports/preview", props.token, { ...write("POST", payload), signal: abort.signal }).then(
      (found) => { if (!abort.signal.aborted) setPlan({ key, ...found }); },
      (problem: Error) => { if (!abort.signal.aborted) setError(problem.message); });
    return () => abort.abort();
  }, [key, props.token]);
  const ready = plan?.key === key ? plan : undefined;
  const count = (status: Row["status"]) => ready?.rows.filter((row) => row.status === status).length ?? 0;
  const order = ["error", "check", "add", "leave"];
  const listed = (ready?.rows ?? []).filter((row) => !filter || row.status === filter).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.line - b.line);

  function clear() { setUpload(undefined); setPlan(undefined); setPossible(false); setFilter(""); setError(""); props.setDirty(false); }
  async function choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    clear(); setReading(true);
    try { setUpload(await readFile(kind, file)); props.setDirty(true); }
    catch (problem) { setError((problem as Error).message); }
    finally { setReading(false); }
  }
  function add() {
    if (!ready || !payload || !upload) return;
    void save.save<{ added: number }>("/imports", "POST", { ...payload, fileName: upload.name, adding: ready.adding },
      ({ added }) => `${added} ${added === 1 ? "record was" : "records were"} added. Check them, or undo the import below.`, clear);
  }
  async function undo(batch: Batch) {
    if (!await confirmAction({ title: "Undo this import?", detail: batch.kind === "stock"
      ? "The opening quantities are taken back with a correction in the stock ledger. Items sold, moved or counted since then are kept."
      : "Records it added are removed. Any that were opened, used or edited since then are kept.", action: "Undo import", cancel: "Keep it" })) return;
    void save.save<{ undone: number; kept: number }>(`/imports/${batch.id}/undo`, "POST", undefined,
      ({ undone, kept }) => `${undone} removed.${kept ? ` ${kept} kept because ${kept === 1 ? "it was" : "they were"} already used.` : ""}`);
  }

  return <>
    {kinds.length > 1 && <div className="segmented tabs" role="group" aria-label="What to import">{kinds.map((value) => <button key={value} type="button" aria-pressed={kind === value}
      onClick={() => props.navigate("/imports?" + query({ branch: props.branchId, kind: value }))}>{kindNames[value]}</button>)}</div>}
    <section className="panel item-detail"><h2>Import {kindNames[kind].toLowerCase()}</h2>
      <p>{kind === "products" ? "Adds items to the shared product list, with an optional price for every open branch."
        : kind === "stock" ? "Records what each branch has on hand before it starts using the app. Import products first."
          : "Adds contact details from paper records. It does not record consent, exams or prescriptions, so ask for consent at each patient's next visit."}</p>
      {kind !== "products" && (needsBranch ? <p className="notice">Choose a branch at the top of the page first.</p> : <p>These records will belong to <strong>{branch?.name}</strong>.</p>)}
      <div className="steps">
        <div><button type="button" className="secondary" onClick={() => void download("/imports/template/" + kind, props.token, `${kind}-template.xlsx`).catch((problem: Error) => setError(problem.message))}>Download the template</button>
          <span>Needs {importColumns[kind].filter((column) => column.required).map((column) => column.heading).join(", ")}. The second sheet explains each column.</span></div>
        <div><label>Choose the filled-in file
          <input type="file" accept=".xlsx,.csv" disabled={needsBranch || reading || save.busy} onChange={(event) => void choose(event.target)} /></label>
          <span>Excel or CSV, up to {importLimit} rows. Nothing is saved until you confirm.</span></div>
      </div>
      <RequestMessage error={error || save.error} loading={reading || Boolean(payload) && !ready && !error} />
    </section>
    {upload && ready && <section className="panel item-detail"><h2>Check before importing</h2>
      <p><strong>{upload.name}</strong> has {upload.rows.length} {upload.rows.length === 1 ? "row" : "rows"}.</p>
      {upload.ignored.length > 0 && <p className="notice">These columns are not used: {upload.ignored.join(", ")}.</p>}
      <div className="segmented" role="group" aria-label="Show rows">{([["", "All", ready.rows.length], ...order.map((status) => [status, outcomes[status as Row["status"]], count(status as Row["status"])])] as [Row["status"] | "", string, number][])
        .filter(([value, , total]) => !value || total > 0).map(([value, label, total]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label} · {total}</button>)}</div>
      <ReportTable title="Rows in this file" headings={["Row", "Record", "Result"]} rows={listed.slice(0, shown).map((row) => [row.line, row.label || "Empty",
        <><span className={"import-" + row.status}>{outcomes[row.status]}</span>{row.message && <small className="import-detail">{row.message}</small>}</>])} />
      {listed.length > shown && <p className="muted">Showing the first {shown} of {listed.length}. Rows with errors come first.</p>}
      {count("error") > 0 && <p>Rows with errors are left out. Correct them in the file and import it again. Rows already added will not be added twice.</p>}
      {count("check") > 0 && <label className="check-row"><input type="checkbox" checked={possible} onChange={(event) => setPossible(event.target.checked)} />
        I checked the possible matches. They are different people, so add them too.</label>}
      <div className="actions"><button type="button" disabled={!ready.adding || save.busy} onClick={add}>{save.busy ? "Importing…" : ready.adding ? `Add ${ready.adding} ${ready.adding === 1 ? "record" : "records"}` : "Nothing to add"}</button>
        <button type="button" className="secondary" disabled={save.busy} onClick={clear}>Cancel</button></div>
    </section>}
    <section className="panel item-detail"><h2>Past imports</h2>
      <RequestMessage error={history?.error} loading={!history} />
      {history?.data && (history.data.length === 0 ? <p>No imports yet.</p> : <ReportTable title="Past imports" headings={["When", "What", "File", "Added", "Left out", "By", "Undo"]} rows={history.data.map((batch) => [
        manilaTime(batch.createdAt), kindNames[batch.kind] + (batch.branch ? ` · ${batch.branch}` : ""), batch.fileName, batch.added, batch.leftOut, batch.importedBy,
        batch.undone === batch.added ? `Undone by ${batch.undoneBy}` : <>{batch.undone > 0 && <small>{batch.undone} undone </small>}<button className="secondary" disabled={save.busy}
          aria-label={`Undo ${batch.fileName}`} onClick={() => void undo(batch)}>Undo</button></>])} />)}
    </section>
  </>;
}
