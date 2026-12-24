import { useState } from "react";
import { query, useData, type Stock } from "./api";
import { BranchOptions, dataText, DraftLines, stockBranches, timestamp, useDraftLines,
  type Params, type PostedLine, type ProductLine } from "./procurement";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Transfer = { id: string; sourceId: string; destinationId: string; source: string; destination: string; notes: string;
  status: "draft" | "in_transit" | "received"; version: number; units: number; discrepancy: boolean; createdAt: string; createdBy: string };
type Event = { id: string; action: "dispatch" | "receive" | "discrepancy"; reason: string; createdAt: string; actor: string; lines: PostedLine[] };
type TransferDetail = Transfer & { lines: ProductLine[]; events: Event[] };
const transferPath = (branch: string, extra: Record<string, string> = {}) => "/transfers?" + query({ branch, ...extra });
const eventLabel = { dispatch: "Dispatched", receive: "Received", discrepancy: "Discrepancy reported" };
const statusLabel = { draft: "Draft", in_transit: "In transit", received: "Received" };
function status(transfer: Transfer) {
  if (!transfer.discrepancy) return statusLabel[transfer.status];
  return transfer.status === "in_transit" ? "In transit · needs review" : "Reconciled";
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
  const target = destinationId || branches.find(b => b.id !== sourceId)?.id || "";
  const products = stock?.data?.filter((row) => row.branchId === sourceId) ?? [];
  const destination = stock?.data?.filter((row) => row.branchId === destinationId) ?? [];
  const tooMany = draft.values().some((line) => line.productId &&
    line.quantity > (products.find((row) => row.productId === line.productId)?.available ?? 0));
  if (!multiple) return <form className="transfer-quick" onSubmit={event => {
    event.preventDefault();
    void mutation.post<{id:string}>("/transfers", {sourceId, destinationId:target,notes:"",
      lines:[{productId:chosen,quantity:units}]}, "Transfer draft created.", ({id}) => props.navigate(transferPath(props.branchId,{transfer:id})));
  }}>
    <section className="panel">
      <h2>Item</h2>
      <RequestMessage error={stock?.error} loading={!stock}/>
      <div className="cats">{catalog.map(row => <button key={row.productId} type="button" className={chosen === row.productId ? "" : "secondary"}
        aria-pressed={chosen === row.productId} onClick={() => {
          draft.change(first.id,{productId:row.productId,quantity:"1"}); setSource(null); props.setDirty(true);
        }}>{row.name}</button>)}</div>
      {["From","To"].map(label => <div key={label}><h2>{label}</h2><div className="cats">{branches.map(b => {
        const from = label === "From";
        const active = b.id === (from ? sourceId : target);
        return <button key={b.id} type="button" disabled={from ? !available(b.id) : b.id===sourceId}
          className={active ? "" : "secondary"} aria-pressed={active} onClick={()=>{
            if (from) { setSource(b.id); if (target === b.id) setDestination(sourceId); }
            else setDestination(b.id);
            props.setDirty(true);
          }}>{b.name} · {available(b.id)}</button>;
      })}</div></div>)}
      <h2>Quantity</h2><div className="stepper">
        <button type="button" className="secondary" disabled={units<=1} onClick={()=>{draft.change(first.id,{quantity:String(units-1)});props.setDirty(true)}}>−</button>
        <input type="number" aria-label="Units" required min="1" max={available(sourceId)} value={first.quantity}
          onChange={e=>{draft.change(first.id,{quantity:e.target.value});props.setDirty(true)}}/>
        <button type="button" className="secondary" disabled={units>=available(sourceId)} onClick={()=>{draft.change(first.id,{quantity:String(units+1)});props.setDirty(true)}}>+</button>
      </div>
      <button type="button" className="link" onClick={()=>{draft.change(first.id,{productId:chosen});setSource(sourceId);setDestination(target);setMultiple(true)}}>Add lines or notes</button>
    </section>
    <section className="panel"><h2>Preview</h2>
      <div className="forecast">{[sourceId,target].map((id,i)=><div key={i}>{branches.find(b=>b.id===id)?.name || "Choose branch"}
        <strong>{available(id)} → {available(id)+(i ? units : -units)}</strong>{i ? "After receipt" : "After dispatch"}</div>)}</div>
      <p>Move {units} × {catalog.find(row=>row.productId===chosen)?.name} from {branches.find(b=>b.id===sourceId)?.name} to {branches.find(b=>b.id===target)?.name}.</p>
      {units>available(sourceId) && <p className="notice error">Not enough available stock.</p>}
      <RequestMessage error={mutation.error}/>
      <button disabled={!chosen || !sourceId || !target || units<1 || units>available(sourceId) || mutation.busy}>Save transfer draft</button>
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
          {suggested && <small>Suggested {suggested.branchName} · {suggested.available} available</small>}</label>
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
    <h2>Dispatch from {transfer.source}</h2><p>{transfer.units} units will leave source stock and stay in transit until receipt.</p>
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
        {transfer.lines.map((line) => <label key={line.productId}>{line.sku} · {line.name}
          <small>{line.quantity} dispatched</small><input name={line.productId} type="number" required min={0} max={999999}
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
      <button className="secondary" onClick={() => { if (props.canDiscard()) { props.setDirty(false); props.refresh(""); } }}>Refresh transfer</button></div>
    <RequestMessage error={result?.error} loading={!result} />
    {transfer && <>
      <section className="panel item-detail">
        <header className="record-header"><div><h2>{transfer.source} → {transfer.destination}</h2><p>Transfer {id}</p></div>
          <span className={`badge ${transfer.status === "in_transit" ? "low" : "neutral"}`}>{status(transfer)}</span></header>
        {transfer.notes && <p>{transfer.notes}</p>}
        <div className="document-lines">{transfer.lines.map((line) => <div className="document-line" key={line.productId}>
          <strong>{line.sku} · {line.name}</strong><p>{line.quantity} units</p>
        </div>)}</div>
      </section>
      {canDispatch && transfer.status === "draft" && <Dispatch props={props} transfer={transfer} />}
      {canReceive && transfer.status === "in_transit" && (!transfer.discrepancy || props.session.actor.owner) &&
        <TransferReceipt props={props} transfer={transfer} />}
      {transfer.status === "in_transit" && transfer.discrepancy && !props.session.actor.owner &&
        <p className="notice">An owner must review the discrepancy before confirming receipt.</p>}
      <section className="panel"><h2>Transfer history</h2>
        <ol className="event-list">
          <li><strong>Draft created</strong><p className="muted">{timestamp(transfer.createdAt)} · {transfer.createdBy}</p></li>
          {transfer.events.map((event) => {
            const branchId = event.action === "dispatch" ? transfer.sourceId : transfer.destinationId;
            return <li key={event.id}>
              <strong>{event.action === "receive" && transfer.discrepancy ? "Reconciled" : eventLabel[event.action]}</strong>
              <p className="muted">{timestamp(event.createdAt)} · {event.actor}</p>
              {event.reason && <p>{event.reason}</p>}
              <ul>{event.lines.map((line) => <li key={line.productId}>
                {transfer.lines.find((product) => product.productId === line.productId)?.sku} · {line.quantity} units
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

export function Transfers(props: ViewProps & Params) {
  const [closed, setClosed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState("");
  const id = props.params.get("transfer");
  const result = useData<Transfer[]>(id ? null : "/transfers?" + query({ branchId: props.branchId }), props.token, props.revision);
  if (id) return <TransferView props={props} id={id} />;
  const canDraft = stockBranches(props.session).filter((branch) => branch.active).length > 1;
  const editing = canDraft && (adding || !closed);
  const rows = result?.data?.filter((transfer) => !filter || transfer.status === filter);
  return <div className="transfer-page">
    {editing && <TransferForm props={props} close={() => {
      if (props.canDiscard()) { props.setDirty(false); setAdding(false); setClosed(true); }
    }} />}
    <section className="panel transfer-history"><h2>Recent movements</h2>
    <div className="toolbar">
      <label>Status<select value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="">All transfers</option>{Object.entries(statusLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      {!editing && canDraft && <button onClick={() => setAdding(true)}>New transfer</button>}
    </div>
    <RequestMessage error={result?.error} loading={!result} />
    {rows?.length === 0 && <p className="notice">No transfers match this view.</p>}
    <div className="cards">{rows?.map((transfer) => <article className="panel record-card" key={transfer.id}>
      <div className="record-header"><h2>{transfer.source} → {transfer.destination}</h2>
        <span className={`badge ${transfer.status === "in_transit" ? "low" : "neutral"}`}>{status(transfer)}</span></div>
      <p>{transfer.units} units · {timestamp(transfer.createdAt)}</p>
      <button className="link" onClick={() => props.navigate(transferPath(props.branchId, { transfer: transfer.id }))}>View transfer</button>
    </article>)}</div>
    </section>
  </div>;
}
