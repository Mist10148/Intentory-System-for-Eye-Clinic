import { useEffect, useRef, useState } from "react";
import { api, query, useData, write } from "./api";
import { eligibleScope, enrolledDevice, readScope, saveIntent, saveScope, scopeKey, updateIntent,
  type CaptureScope, type CatalogItem, type Intent, type Mode, type Shift } from "./offline-store";
import { OfflineDevices } from "./offline-devices";
import { money, timestamp } from "./procurement";
import { PageButtons } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";
import type { useOfflineSync } from "./offline-sync";
import { ChooseBranch, counterRoute } from "./counter-forms";

export type Sync = ReturnType<typeof useOfflineSync>;
export type OperationView = ViewProps & { sync: Sync };
type CountReview = { id: string; name: string; sku: string; actor: string; counted: number; baseline: number; onHand: number;
  reserved: number; revision: string; baselineRevision: string; reason: string; observedAt: string; reviewedAt: string | null;
  reviewedQuantity?: number; movementId?: string };

export function operationsPath(props: ViewProps) { return `/operations/${props.branchId}`; }
function inCentavos(value: FormDataEntryValue | string | null) { return Math.round(Number(value) * 100); }
const moneyInput = { type: "number", min: "0", max: "9999999999.99", step: ".01", required: true };

export function useEnrollment(props: OperationView, mode: Mode) {
  const key = scopeKey(props.session.actor.id, props.branchId, mode);
  const [scope, setScope] = useState<CaptureScope>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [, setSnapshotChanged] = useState(0);
  useEffect(() => {
    if (!props.branchId) return;
    let alive = true;
    readScope(key).then((value) => { if (alive) setScope(value); }).catch(() => {
      if (alive) setError("Device storage is unavailable.");
    });
    return () => { alive = false; };
  }, [key, props.branchId, props.revision, props.sync.connection]);
  useEffect(() => {
    if (!scope) return;
    const remaining = Date.parse(scope.expiresAt) - Date.now();
    const invalidate = () => setSnapshotChanged((value) => value + 1);
    const timeout = remaining > 0 ? window.setTimeout(invalidate, remaining) : undefined;
    window.addEventListener("storage", invalidate);
    return () => { window.clearTimeout(timeout); window.removeEventListener("storage", invalidate); };
  }, [scope]);
  async function enroll() {
    setError("");
    setBusy(true);
    try {
      const deviceId = enrolledDevice();
      const found = await api<Pick<CaptureScope, "id"|"expiresAt"|"capturedAt"|"products"|"shift"|"tax">>(
        operationsPath(props) + "/enroll", props.token, write("POST", { deviceId, capability: mode }),
      );
      const branch = props.session.branches.find((row) => row.id === props.branchId);
      const saved: CaptureScope = { ...found, key, branchId: props.branchId, actorId: props.session.actor.id, mode, deviceId,
        session: { actor: props.session.actor, branches: branch ? [branch] : [] } };
      await saveScope(saved);
      setScope(saved);
      void navigator.storage?.persist?.().catch(() => false);
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Could not prepare this device."); }
    finally { setBusy(false); }
  }
  return { scope: scope?.key === key ? eligibleScope(scope) : undefined, error, busy, enroll };
}

export async function enqueue(props: OperationView, mode: Mode, label: string, payload: Intent["payload"], details: string[]) {
  const key = crypto.randomUUID();
  await saveIntent({ key, mode, label, payload, details, actorId: props.session.actor.id, branchId: props.branchId,
    createdAt: new Date().toISOString(), status: "pending" });
  props.setDirty(false);
  props.refresh("Saved on this device · Pending sync.");
  props.sync.retry();
}

export function Setup({ enrolled, online, mode }: { enrolled: ReturnType<typeof useEnrollment>; online: boolean; mode: Mode }) {
  return <section className="panel item-detail">
    <div className="record-header"><div><h2>Offline {mode === "sale" ? "checkout" : "stock counts"}</h2>
      {enrolled.scope ? <p>Snapshot {timestamp(enrolled.scope.capturedAt)} · Device access until {timestamp(enrolled.scope.expiresAt)}</p>
        : <p>Prepare this device while the branch API is online.</p>}
    </div><button className="secondary" disabled={!online || enrolled.busy} onClick={() => void enrolled.enroll()}>
      {enrolled.scope ? "Refresh snapshot" : "Prepare device"}
    </button></div>
    <RequestMessage error={enrolled.error} />
  </section>;
}

export function PriceSettings(props: ViewProps) {
  const data = useData<CatalogItem[]>(props.branchId ? operationsPath(props) + "/prices" : null, props.token, props.revision);
  const mutation = useSave(props);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  if (!props.branchId) return <ChooseBranch props={props} title="Which branch’s prices?" route="/prices" counterOnly={false} />;
  const words = search.trim().toLowerCase().split(/\s+/);
  const found = data?.data?.filter((item) => words.every((word) => (item.name + " " + item.sku).toLowerCase().includes(word))) ?? [];
  const unpriced = data?.data?.filter((item) => item.unitPrice === null).length ?? 0;
  return <>
    <label>Search products<input type="search" value={search} maxLength={120} placeholder="Name or code"
      onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
    <RequestMessage error={data?.error ?? mutation.error} loading={!data} />
    {unpriced > 0 && <p className="notice">{unpriced} product{unpriced === 1 ? " has" : "s have"} no price at this branch yet, so {unpriced === 1 ? "it" : "they"} cannot be sold here.</p>}
    {data?.data && !found.length && <p className="notice">No products match.</p>}
    {found.length > 0 && <section className="panel price-list">{found.slice((page - 1) * 50, page * 50).map((item) => <form key={item.id} onSubmit={(event) => {
      event.preventDefault();
      void mutation.save(operationsPath(props) + "/prices", "PUT", { productId: item.id,
        unitPrice: inCentavos(new FormData(event.currentTarget).get("price")) }, `Price of ${item.name} saved.`);
    }}><div><b>{item.name}</b><small>{item.sku}</small></div>
      <input {...moneyInput} aria-label={`Price of ${item.name} (PHP)`} defaultValue={item.unitPrice === null ? "" : item.unitPrice / 100} min=".01" name="price" />
      <button className="secondary" disabled={mutation.busy} aria-label={`Save price of ${item.name}`}>Save price</button></form>)}</section>}
    <PageButtons page={page} pageSize={50} total={found.length} onPage={setPage} />
  </>;
}

function ReviewCount({ props, count }: { props: OperationView; count: CountReview }) {
  const mutation = useSave(props);
  const changed = count.revision !== count.baselineRevision || count.onHand !== count.baseline;
  return <article className="panel record-card">
    <h2>{count.sku} · {count.name}</h2><p>{count.actor} · {timestamp(count.observedAt)}</p>
    <p>Counted {count.counted} · Cached {count.baseline} · Current {count.onHand} · Reserved {count.reserved}</p><p>{count.reason}</p>
    {count.reviewedAt ? <p>Reviewed {timestamp(count.reviewedAt)} · Confirmed {count.reviewedQuantity}
      {count.movementId && <button className="link movement-link" onClick={() => props.navigate("/ledger?" +
        query({ branch: props.branchId, search: count.movementId! }))}>View movement</button>}</p> :
      <form onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        void mutation.post(operationsPath(props) + `/counts/${count.id}/confirm`, { quantity: changed ? Number(fields.get("quantity")) : count.counted,
          recounted: changed && fields.has("recount"), revision: count.revision, reason: fields.get("reason") }, "Stock count reviewed.");
      }}>
        {changed && <><p className="notice">Stock activity changed. Enter a fresh physical count.</p>
          <label>Fresh count<input type="number" name="quantity" min="0" max="999999" required /></label>
          <label className="check"><input type="checkbox" name="recount" required />I recounted this item</label></>}
        <label>Review reason<input name="reason" required maxLength={240} /></label>
        <RequestMessage error={mutation.error} />
        <div className="actions"><button disabled={mutation.busy}>Confirm adjustment</button></div>
      </form>}
  </article>;
}

export function StockCounts(props: OperationView & { reviewId?: string }) {
  const online = props.sync.connection === "online";
  const enrolled = useEnrollment(props,"count");
  const path = operationsPath(props) + "/counts" + (props.reviewId ? "?" + query({ ids: props.reviewId }) : "");
  const data = useData<CountReview[]>(online && props.branchId ? path : null, props.token, props.revision);
  const [id,setId] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const saving = useRef(false);
  const item = enrolled.scope?.products.find((product) => product.id === id);
  if (!props.branchId) return <p className="notice">Select a stock branch to record physical counts.</p>;
  return <>
    {props.reviewId ? <div className="toolbar"><button className="secondary"
      onClick={() => props.navigate(counterRoute("/stock-counts", props.branchId))}>Back to branch counts</button></div>
      : <Setup enrolled={enrolled} online={online} mode="count" />}
    {props.reviewId && !online && <p className="notice">Reconnect to open this count review.</p>}
    {!props.reviewId && enrolled.scope && <section className="panel editor"><h2>Record physical count</h2>
      <form onChange={() => props.setDirty(true)} onSubmit={async (event) => {
        event.preventDefault();
        const grant = eligibleScope(enrolled.scope);
        if (saving.current || !item) return;
        if (props.sync.connection === "sign-in") { setError("Sign in again before recording a count."); return; }
        if (!grant) { setError("An active offline device grant is required."); return; }
        const form = event.currentTarget;
        const fields = new FormData(form);
        saving.current = true; setBusy(true); setError("");
        try {
          const quantity = Number(fields.get("quantity"));
          const reason = String(fields.get("reason")).trim();
          const observation = {
            leaseId: grant.id, deviceId: grant.deviceId, productId:item.id, quantity, baseline:item.onHand,
            revision:item.revision, at:new Date().toISOString(), reason,
          };
          await enqueue(props,"count",`Physical count · ${item.sku}`,observation,
            [`Counted ${quantity} · Cached on hand ${item.onHand}`,reason]);
          form.reset(); setId("");
        } catch { setError("The count is still a draft. Device storage could not save it."); }
        finally { saving.current = false; setBusy(false); }
      }}>
        <div className="field-grid"><label>Product<select aria-label="Product" required value={id} onChange={(event) => setId(event.target.value)}>
          <option value="">Choose product</option>{enrolled.scope.products.map((product) => <option key={product.id} value={product.id}>
            {product.sku} · {product.name}</option>)}</select></label>
          <label>Physical units<input name="quantity" type="number" min={0} max={999999} required /></label>
          <label className="full">Reason<input name="reason" maxLength={240} required /></label></div>
        {item && <p>Cached on hand {item.onHand} · Reserved {item.reserved} · {timestamp(enrolled.scope.capturedAt)}</p>}
        <p className="muted">The count will enter review. Stock changes after an authorized adjustment.</p>
        <RequestMessage error={error} /><div className="actions"><button disabled={busy || !item || props.sync.connection === "sign-in"}>Save count on device</button></div>
      </form></section>}
    {online && <section><h2>Branch count review</h2><RequestMessage error={data?.error} loading={!data} />
      {data?.data?.length === 0 && <p className="notice">{props.reviewId ? "This count was not found in the selected branch." : "No synced counts in this branch."}</p>}
      <div className="document-lines">{data?.data?.map((count) => <ReviewCount key={count.id+count.revision} count={count} props={props} />)}</div>
    </section>}
  </>;
}

function outcome(item: Intent) {
  if (item.status === "staged") return "Needs review · At branch";
  if (item.status === "reviewed") return "Count reviewed";
  if (item.status === "review") return "Needs review";
  if (item.status === "synced") return "Synced";
  if (item.status === "resolved") return "Resolved";
  return "Pending sync";
}
export function SyncQueue(props: OperationView & { shiftId?: string }) {
  const list = props.sync.entries.filter((item) => (!props.branchId || props.branchId === item.branchId) &&
    (!props.shiftId || (item.mode === "sale" && item.payload.shiftId === props.shiftId)));
  const [error, setError] = useState("");
  const unresolved = list.filter((item) => ["pending", "review", "staged"].includes(item.status));
  const oldest = unresolved[0];
  const oldestMinutes = oldest ? Math.max(0, Math.floor((Date.now() - Date.parse(oldest.createdAt)) / 60000)) : 0;
  return <>
    <div className="toolbar"><button className="secondary" onClick={props.sync.retry}>Check connection and retry pending</button></div>
    {props.shiftId && <p className="notice">Showing sales for shift {props.shiftId.slice(0, 8)}.{" "}
      <button type="button" className="link" onClick={() => props.navigate(counterRoute("/sync", props.branchId))}>Show branch queue</button></p>}
    <RequestMessage error={error || props.sync.error} />
    {props.session.actor.owner && props.sync.connection === "online" && <OfflineDevices {...props} />}
    {!list.length && <p className="notice">No saved operations for this account and branch scope.</p>}
    {oldest && <p className="notice">This device · {unresolved.length} unresolved · Oldest saved {oldestMinutes} minutes ago</p>}
    <div className="cards">{list.map((item) => <article className="panel record-card" key={item.key}>
      <h2>{item.label}</h2><p>{props.session.branches.find((branch) => branch.id === item.branchId)?.name ?? "Original branch access unavailable"} · {timestamp(item.createdAt)}</p>
      <p><strong>{outcome(item)}</strong></p><p className="muted">Local reference {item.key}</p>
      {item.mode === "sale" && item.payload.shiftId && <p className="muted">Original shift {item.payload.shiftId.slice(0, 8)}</p>}
      {item.details?.length ? <details><summary>Original details</summary><ul>
        {item.details.map((detail,index) => <li key={index}>{detail}</li>)}
      </ul></details> : null}
      {item.attemptedAt && <p>Last attempt {timestamp(item.attemptedAt)}</p>}
      {item.resultId && <p>Server reference {item.resultId}</p>}{item.message && item.status === "review" && <p role="alert">{item.message}</p>}
      {item.reviewedAt && <p>Confirmed {item.reviewedQuantity} · {timestamp(item.reviewedAt)} · {item.movementId ? "Adjustment posted" : "No adjustment needed"}</p>}
      {item.resultId && item.mode === "sale" && item.status === "synced" && props.sync.connection === "online" &&
        props.session.branches.some((branch) => branch.id === item.branchId && branch.roles.includes("counter")) &&
        <button className="link" onClick={() => props.navigate(counterRoute("/sales", item.branchId, { sale: item.resultId! }))}>Open posted sale</button>}
      {item.status === "review" && <button className="secondary" onClick={() => void updateIntent(item.key,
        { status:"pending",message:undefined },["review"]).then(props.sync.retry).catch(() => setError("Unable to save the retry on this device."))}>Retry original</button>}
      {item.status === "review" && props.sync.connection === "online" && <details className="document-action"><summary>Record resolution</summary>
        <form onSubmit={async (event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          setError("");
          try {
            await api(`/operations/${item.branchId}/resolutions/${item.key}`, props.token, write("PUT", {
              capability:item.mode, reason:fields.get("reason"), reference:fields.get("reference"),
            }));
            await updateIntent(item.key,{ status:"resolved",message:String(fields.get("reason")) },["review"]);
            props.sync.retry();
          } catch (problem) { setError(problem instanceof Error ? problem.message : "Resolution did not save."); }
        }}>
          <label>Resolution reason<input name="reason" required maxLength={240} /></label>
          <label>Reference (optional)<input name="reference" maxLength={100} /></label>
          <div className="actions"><button>Save resolution</button></div>
        </form>
      </details>}
      {item.status === "resolved" && item.message && <p>{item.message}</p>}
      {(item.status === "staged" || item.status === "reviewed") && item.resultId &&
        props.session.branches.some((branch) => branch.id === item.branchId && (props.session.actor.owner || branch.roles.includes("counter"))) &&
        <button className="link" onClick={() => props.navigate(counterRoute("/stock-counts", item.branchId, { count: item.resultId! }))}>Open count review</button>}
    </article>)}</div>
  </>;
}
