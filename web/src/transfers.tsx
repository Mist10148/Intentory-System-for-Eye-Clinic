import { branchColor } from "./charts";
import { useState } from "react";
import { query, useData, type Movement, type Stock } from "./api";
import { manilaToday, shortRef } from "./counter-forms";
import { Pager } from "./reporting";
import { BranchOptions, dataText, DraftLines, stockBranches, timestamp, useDraftLines,
  type Params, type PostedLine, type ProductLine } from "./procurement";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Transfer = { id: string; sourceId: string; destinationId: string; source: string; destination: string; notes: string;
  status: "draft" | "in_transit" | "received"; version: number; units: number; items: string; discrepancy: boolean; createdAt: string; createdBy: string };
type Event = { id: string; action: "dispatch" | "receive" | "discrepancy"; reason: string; createdAt: string; actor: string; lines: PostedLine[] };
type TransferDetail = Transfer & { lines: ProductLine[]; events: Event[] };
const transferPath = (branch: string, extra: Record<string, string> = {}) => "/transfers?" + query({ branch, ...extra });
const eventLabel = { dispatch: "Dispatched", receive: "Received", discrepancy: "Discrepancy reported" };
const statusLabel = { draft: "Draft", in_transit: "In transit", received: "Received" };
function status(transfer: Transfer) {
  if (!transfer.discrepancy) return statusLabel[transfer.status];
  return transfer.status === "in_transit" ? "In transit, needs review" : "Reconciled";
}

function TransferForm({ props, close }: { props: ViewProps & Params; close: () => void }) {
  const branches = stockBranches(props.session).filter((branch) => branch.active);
  const product = props.params.get("product") ?? "";
  const routeDestination = props.params.get("destination") ?? "";
  const [destinationId, setDestination] = useState(branches.some((branch) => branch.id === routeDestination) ? routeDestination : "");
  const [sourceChoice, setSource] = useState<string | null>(null);
  const stock = useData<Stock[]>("/inventory", props.token, props.revision);
  const draft = useDraftLines(product);
  const catalog = [...new Map(stock?.data?.map(row => [row.productId,row])).values()];
  const first = draft.lines[0]!;
  const chosen = first.productId || catalog[0]?.productId || "";
  const [multiple,setMultiple] = useState(false);
  const units = Number(first.quantity);
  const available = (branch:string) => stock?.data?.find(row => row.branchId === branch && row.productId === chosen)?.available ?? 0;
  const mutation = useSave(props);
  const allowedSources = branches.filter((branch) => branch.id !== destinationId);
  const suggested = stock?.data?.filter((row) => row.productId === chosen && row.available > 0 &&
    allowedSources.some((branch) => branch.id === row.branchId)).sort((a, b) => b.available - a.available)[0];
  const activeSource = sourceChoice ?? suggested?.branchId ?? (allowedSources.some((branch) => branch.id === props.branchId)
    && !routeDestination ? props.branchId : "");
  const sourceId = activeSource === destinationId ? "" : activeSource;
  const [find, setFind] = useState("");
  // Without a chosen destination, offer the branch that has the least of this item.
  const target = destinationId || branches.filter(b => b.id !== sourceId).sort((a, b) => available(a.id) - available(b.id))[0]?.id || "";
  const products = stock?.data?.filter((row) => row.branchId === sourceId) ?? [];
  const destination = stock?.data?.filter((row) => row.branchId === destinationId) ?? [];
  const tooMany = draft.values().some((line) => line.productId &&
    line.quantity > (products.find((row) => row.productId === line.productId)?.available ?? 0));
  const nameOf = (id: string) => branches.find((branch) => branch.id === id)?.name ?? "";
  const item = catalog.find((row) => row.productId === chosen);
  const term = find.trim().toLowerCase();
  const matches = catalog.filter((row) => !term || (row.name + " " + row.sku + " " + (row.barcode ?? "")).toLowerCase().includes(term));
  const shown = matches.slice(0, 10);
  if (!term && item && !shown.includes(item)) shown.unshift(item);
  const best = stock?.data?.filter((row) => row.productId === chosen && row.available > 0 && row.branchId !== target
    && branches.some((branch) => branch.id === row.branchId)).sort((a, b) => b.available - a.available)[0];
  const valid = Boolean(item && sourceId && target && Number.isInteger(units) && units >= 1 && units <= available(sourceId));
  const setUnits = (value: string) => { draft.change(first.id, { quantity: value }); props.setDirty(true); };
  function send(dispatch: boolean) {
    void mutation.post<{ id: string }>("/transfers", { sourceId, destinationId: target, notes: "", dispatch, lines: [{ productId: chosen, quantity: units }] },
      dispatch ? `${units} × ${item!.name} left ${nameOf(sourceId)}. ${nameOf(target)} confirms the count when it arrives.` : "Transfer draft saved.",
      ({ id }) => { if (dispatch) draft.change(first.id, { productId: chosen, quantity: "1" }); else props.navigate(transferPath(props.branchId, { transfer: id })); });
  }
  if (!multiple) return <form className="transfer-quick" onSubmit={(event) => { event.preventDefault(); if (valid) send(true); }}>
    <section className="panel">
      <h2>Item</h2>
      <RequestMessage error={stock?.error} loading={!stock} />
      {catalog.length > 10 && <input className="transfer-find" type="search" aria-label="Find an item" placeholder="Search item or code" value={find}
        onChange={(event) => setFind(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />}
      <div className="cats">{shown.map((row) => <button key={row.productId} type="button" className={chosen === row.productId ? "" : "secondary"}
        aria-pressed={chosen === row.productId} onClick={() => {
          draft.change(first.id, { productId: row.productId, quantity: "1" }); setSource(null); props.setDirty(true);
        }}>{row.name}</button>)}</div>
      {matches.length > shown.length && <p className="muted transfer-hint">{matches.length - shown.length} more items. Search to find them.</p>}
      {stock?.data && !matches.length && <p className="muted transfer-hint">No item matches. Try another word or code.</p>}
      {["From", "To"].map((label) => <div key={label}><h2>{label}</h2><div className="cats" role="group" aria-label={label}>{branches.map((branch) => {
        const from = label === "From";
        const active = branch.id === (from ? sourceId : target);
        return <button key={branch.id} type="button" disabled={from ? !available(branch.id) || branch.id === target : branch.id === sourceId}
          className={active ? "" : "secondary"} aria-pressed={active} onClick={() => {
            if (from) { setDestination(target); setSource(branch.id); } else setDestination(branch.id);
            props.setDirty(true);
          }}><i className="dot" style={{ background: branchColor(props.session.branches, branch.id) }} />{branch.name}<b>{available(branch.id)}</b></button>;
      })}</div>{label === "From" && best && best.branchId !== sourceId && <p className="muted transfer-hint">Best-stocked branch: {best.branchName} ({best.available}).</p>}</div>)}
      <h2>Quantity</h2><div className="stepper">
        <button type="button" className="secondary" aria-label="Decrease quantity" disabled={units <= 1} onClick={() => setUnits(String(units - 1))}>−</button>
        <input type="number" aria-label="Units" required min="1" max={available(sourceId)} value={first.quantity} onChange={(event) => setUnits(event.target.value)} />
        <button type="button" className="secondary" aria-label="Increase quantity" disabled={units >= available(sourceId)} onClick={() => setUnits(String(units + 1))}>+</button>
      </div>
      <button type="button" className="link" onClick={() => { draft.change(first.id, { productId: chosen }); setSource(sourceId); setDestination(target); setMultiple(true); }}>Send several items or add a note</button>
    </section>
    <section className="panel"><h2>Preview</h2>
      <div className="flow">{[sourceId, target].map((id, index) => <div key={index}><span>{nameOf(id) || "Choose a branch"}</span>
        <strong>{available(id)}{valid && <> <i aria-hidden="true">→</i><span className="sr-only"> becomes </span> {available(id) + (index ? units : -units)}</>}</strong></div>)}</div>
      <p id="transfer-message">{!stock?.data ? "" : !sourceId ? "No other branch has this item in stock." : units > available(sourceId) ? `Only ${available(sourceId)} in stock at ${nameOf(sourceId)}.`
        : valid ? `Move ${units} × ${item!.name} from ${nameOf(sourceId)} to ${nameOf(target)}.` : "Enter a whole number of units."}</p>
      <RequestMessage error={mutation.error} />
      <button className="transfer-go" aria-describedby="transfer-message" disabled={!valid || mutation.busy}>{mutation.busy ? "Sending…" : "Transfer stock"}</button>
      <button type="button" className="link" disabled={!valid || mutation.busy} onClick={() => send(false)}>Save as a draft to send later</button>
    </section>
  </form>;
  return <section className="panel editor"><h2>New transfer draft</h2>
    <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void mutation.post<{ id: string }>("/transfers", {
        sourceId, destinationId, notes: dataText(form, "notes"),
        lines: draft.values().map(({ productId, quantity }) => ({ productId, quantity })),
      }, "Transfer draft created.", ({ id }) => props.navigate(transferPath(props.branchId, { transfer: id })));
    }}>
      <div className="field-grid">
        <label>Source branch<select value={sourceId} required onChange={(event) => setSource(event.target.value)}>
          <BranchOptions branches={allowedSources} /></select>
          {suggested && <small>Suggested: {suggested.branchName}, {suggested.available} available</small>}</label>
        <label>Destination branch<select value={destinationId} required onChange={(event) => setDestination(event.target.value)}>
          <BranchOptions branches={branches.filter((branch) => branch.id !== sourceId)} /></select></label>
        <label className="full">Notes<input name="notes" maxLength={240} /></label>
      </div>
      <RequestMessage error={stock?.error} loading={!stock} />
      {sourceId && products.length > 0 && <DraftLines draft={draft} products={products} onEdit={() => props.setDirty(true)}
        preview={(line) => {
          const source = products.find((row) => row.productId === line.productId)?.available ?? 0;
          const incoming = destination.find((row) => row.productId === line.productId)?.available ?? 0;
          return <div className="forecast">
            <div>Source available<strong>{source} → {source-line.quantity}</strong>After dispatch</div>
            {destinationId && <div>Destination available<strong>{incoming} → {incoming+line.quantity}</strong>After receipt</div>}
          </div>;
        }} />}
      {tooMany && <p className="notice error" role="alert">A line exceeds available stock at the source.</p>}
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={mutation.busy || !products.length || !destinationId || tooMany}>Save draft</button>
        <button type="button" className="secondary" disabled={mutation.busy} onClick={close}>Cancel</button></div>
    </form>
  </section>;
}

function Dispatch({ props, transfer }: { props: ViewProps; transfer: TransferDetail }) {
  const mutation = useSave(props);
  return <section className="panel item-detail">
    <h2>Dispatch from {transfer.source}</h2><p>{transfer.units} {transfer.units === 1 ? "unit" : "units"} will leave source stock and stay in transit until receipt.</p>
    <RequestMessage error={mutation.error} />
    <div className="actions"><button disabled={mutation.busy} onClick={() =>
      void mutation.post(`/transfers/${transfer.id}/dispatch`, { version: transfer.version }, "Transfer dispatched.")}>Confirm dispatch</button></div>
  </section>;
}

function TransferReceipt({ props, transfer }: { props: ViewProps; transfer: TransferDetail }) {
  const mutation = useSave(props);
  const [counts, setCounts] = useState(() => {
    const reported = transfer.events.find((event) => event.action === "discrepancy");
    return Object.fromEntries(transfer.lines.map((line) => [
      line.productId, String(reported?.lines.find((count) => count.productId === line.productId)?.quantity ?? line.quantity),
    ]));
  });
  const mismatch = !transfer.discrepancy && transfer.lines.some((line) => Number(counts[line.productId]) !== line.quantity);
  return <section className="panel editor">
    <h2>{transfer.discrepancy ? "Resolve discrepancy" : `Receive at ${transfer.destination}`}</h2>
    <p className="muted">{transfer.discrepancy
      ? "Review the reported counts and enter the units confirmed at the destination. Only confirmed units will be added to stock."
      : "Enter the physical counts. A full match adds the shipment to destination stock."}</p>
    <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void mutation.post<{ discrepancy: boolean }>(`/transfers/${transfer.id}/receive`, {
        version: transfer.version, reason: dataText(form, "reason"),
        lines: transfer.lines.map(({ productId }) => ({ productId, quantity: Number(counts[productId]) })),
      }, ({ discrepancy }) => discrepancy ? "Discrepancy recorded. The transfer is still in transit."
        : transfer.discrepancy ? "Transfer reconciled." : "Transfer received.");
    }}>
      <div className="field-grid">
        {transfer.lines.map((line) => <label key={line.productId}>{line.name}
          <small>{line.sku}, {line.quantity} sent</small><input name={line.productId} type="number" required min={0} max={999999}
            value={counts[line.productId]} onChange={(event) => {
              const value = event.target.value;
              setCounts((current) => ({ ...current, [line.productId]: value }));
            }} />
        </label>)}
        {(mismatch || transfer.discrepancy) && <label className="full">{transfer.discrepancy ? "Resolution reason" : "Discrepancy reason"}
          <input name="reason" required maxLength={240} /></label>}
      </div>
      {mismatch && <p className="notice">The recorded counts will be sent for review. The shipment will stay in transit.</p>}
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={mutation.busy}>
        {transfer.discrepancy ? "Post reconciliation" : mismatch ? "Report discrepancy" : "Confirm receipt"}
      </button></div>
    </form>
  </section>;
}

function TransferView({ props, id }: { props: ViewProps; id: string }) {
  const result = useData<TransferDetail>(`/transfers/${id}`, props.token, props.revision);
  const transfer = result?.data;
  const allowed = stockBranches(props.session);
  const canDispatch = allowed.some((branch) => branch.id === transfer?.sourceId && branch.active);
  const canReceive = allowed.some((branch) => branch.id === transfer?.destinationId && branch.active);
  return <>
    <div className="toolbar"><button className="secondary" onClick={() => props.navigate(transferPath(props.branchId))}>Back to transfers</button>
      <button className="secondary" onClick={() => { props.discard(() => { props.refresh(""); }); }}>Refresh transfer</button></div>
    <RequestMessage error={result?.error} loading={!result} />
    {transfer && <>
      <section className="panel item-detail">
        <header className="record-header"><div><h2>{transfer.source} to {transfer.destination}</h2><p className="muted">Transfer {shortRef(id)}</p></div>
          <span className={`badge ${transfer.status === "in_transit" ? "low" : transfer.status === "draft" ? "neutral" : ""}`}>{status(transfer)}</span></header>
        <ol className="steps">{(["draft", "in_transit", "received"] as const).map((step, index) => {
          const at = ["draft", "in_transit", "received"].indexOf(transfer.status);
          const time = index === 0 ? transfer.createdAt : transfer.events.find((event) => event.action === (index === 1 ? "dispatch" : "receive"))?.createdAt;
          return <li key={step} data-done={index <= at || undefined} aria-current={index === at ? "step" : undefined}>
            <b>{["Draft", "In transit", "Received"][index]}</b><small>{time ? timestamp(time) : "Not yet"}</small></li>;
        })}</ol>
        {transfer.notes && <p>{transfer.notes}</p>}
        <div className="document-lines">{transfer.lines.map((line) => <div className="document-line" key={line.productId}>
          <strong>{line.name}</strong><p>{line.quantity} {line.quantity === 1 ? "unit" : "units"}, {line.sku}</p>
        </div>)}</div>
      </section>
      {canDispatch && transfer.status === "draft" && <Dispatch props={props} transfer={transfer} />}
      {canReceive && transfer.status === "in_transit" && (!transfer.discrepancy || props.session.actor.owner) &&
        <TransferReceipt props={props} transfer={transfer} />}
      {transfer.status === "in_transit" && transfer.discrepancy && !props.session.actor.owner &&
        <p className="notice">An owner must review the discrepancy before confirming receipt.</p>}
      <section className="panel"><h2>Transfer history</h2>
        <ol className="event-list">
          <li><strong>Draft created</strong><p className="muted">{timestamp(transfer.createdAt)}, {transfer.createdBy}</p></li>
          {transfer.events.map((event) => {
            const branchId = event.action === "dispatch" ? transfer.sourceId : transfer.destinationId;
            return <li key={event.id}>
              <strong>{event.action === "receive" && transfer.discrepancy ? "Reconciled" : eventLabel[event.action]}</strong>
              <p className="muted">{timestamp(event.createdAt)}, {event.actor}</p>
              {event.reason && <p>{event.reason}</p>}
              <ul>{event.lines.map((line) => <li key={line.productId}>
                {transfer.lines.find((product) => product.productId === line.productId)?.name}, {line.quantity} {line.quantity === 1 ? "unit" : "units"}
                {line.movementId && allowed.some((branch) => branch.id === branchId) && <button className="link movement-link"
                  onClick={() => props.navigate("/ledger?" + query({ branch: branchId, search: line.movementId! }))}>View movement</button>}
              </li>)}</ul>
            </li>;
          })}
        </ol>
      </section>
    </>}
  </>;
}

const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Manila" });
const dayOf = (value: string | number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Manila" }).format(new Date(value));
function moment(value: string) {
  const day = dayOf(value);
  if (day === manilaToday()) return "Today " + clock.format(new Date(value));
  if (day === dayOf(Date.now() - 86400000)) return "Yesterday " + clock.format(new Date(value));
  return timestamp(value);
}

function RecentMovements({ props, rows }: { props: ViewProps & Params; rows: Transfer[] }) {
  const ledger = useData<{ entries: Movement[] }>("/ledger?" + query({ branchId: props.branchId }), props.token, props.revision);
  const receivable = stockBranches(props.session).filter((branch) => branch.active).map((branch) => branch.id);
  const feed = [
    ...rows.map((row) => ({ key: row.id, at: row.createdAt, transfer: row, text: `Transfer: ${row.items} from ${row.source} to ${row.destination}` })),
    ...(ledger?.data?.entries ?? []).filter((entry) => ["receipt", "purchase_receipt"].includes(entry.kind) && entry.delta > 0)
      .map((entry) => ({ key: entry.id, at: entry.createdAt, transfer: null, text: `Stock in: ${entry.delta} × ${entry.name} at ${entry.branchName}` })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  if (!feed.length) return <p className="muted">No stock has moved yet.</p>;
  return <ul className="movement-feed">{feed.map(({ key, at, transfer, text }) => <li key={key}><small>{moment(at)}</small><span>{text}</span>
    {transfer && transfer.status !== "received" && <span className="movement-next"><span className={"badge " + (transfer.status === "in_transit" ? "low" : "neutral")}>{status(transfer)}</span>
      <button className="link" onClick={() => props.navigate(transferPath(props.branchId, { transfer: transfer.id }))}>
        {transfer.status === "in_transit" && receivable.includes(transfer.destinationId) ? "Confirm receipt" : "Open"}</button></span>}
    {transfer?.status === "received" && <button className="link" onClick={() => props.navigate(transferPath(props.branchId, { transfer: transfer.id }))}>Open</button>}
  </li>)}</ul>;
}

export function Transfers(props: ViewProps & Params) {
  const id = props.params.get("transfer");
  const all = props.params.get("view") === "all";
  const filter = props.params.get("status") ?? "";
  const page = Math.max(1, Number(props.params.get("page")) || 1);
  const result = useData<{ rows: Transfer[]; total: number }>(id ? null : "/transfers?" + query({ branchId: props.branchId,
    ...(all ? { status: filter, page: String(page) } : {}) }), props.token, props.revision);
  if (id) return <TransferView props={props} id={id} />;
  const canDraft = stockBranches(props.session).filter((branch) => branch.active).length > 1;
  const link = (extra: Record<string, string>) => transferPath(props.branchId, { view: "all", ...extra });
  if (all || !canDraft) return <section className="panel transfer-history"><h2>All transfers</h2>
    <div className="toolbar">
      <label>Status<select value={filter} onChange={(event) => props.navigate(link({ status: event.target.value }))}>
        <option value="">All transfers</option>{Object.entries(statusLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      {canDraft && <button onClick={() => props.navigate(transferPath(props.branchId))}>New transfer</button>}
    </div>
    <RequestMessage error={result?.error} loading={!result} />
    {result?.data?.total === 0 && <p className="empty">{filter ? "No transfers have this status." : "No transfers yet."}</p>}
    <ul className="movement-feed">{result?.data?.rows.map((transfer) => <li key={transfer.id}><small>{moment(transfer.createdAt)}, {transfer.createdBy}</small>
      <span>{transfer.items} from {transfer.source} to {transfer.destination}</span>
      <span className="movement-next"><span className={"badge " + (transfer.status === "in_transit" ? "low" : transfer.status === "draft" ? "neutral" : "")}>{status(transfer)}</span>
        <button className="link" onClick={() => props.navigate(transferPath(props.branchId, { transfer: transfer.id }))}>Open</button></span></li>)}</ul>
    {result?.data && <Pager page={page} total={result.data.total} navigate={props.navigate} href={(next) => link({ status: filter, page: String(next) })} />}
  </section>;
  return <div className="transfer-page">
    <TransferForm props={props} close={() => props.discard(() => props.navigate(link({})))} />
    <section className="panel transfer-history"><h2>Recent movements</h2>
      <RequestMessage error={result?.error} loading={!result} />
      {result?.data && <RecentMovements props={props} rows={result.data.rows} />}
      <div className="actions"><button className="link" onClick={() => props.navigate(link({}))}>See all transfers</button>
        <button className="link" onClick={() => props.navigate("/ledger?" + query({ branch: props.branchId }))}>See all stock movements</button></div>
    </section>
  </div>;
}
