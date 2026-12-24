import { useEffect, useState } from "react";
import { api, useData, write } from "./api";
import { eligibleScope, enrolledDevice, readScope, saveIntent, saveScope, scopeKey, updateIntent,
  type CaptureScope, type CatalogItem, type Intent, type Shift } from "./offline-store";
import { OfflineDevices } from "./offline-devices";
import { money, timestamp } from "./procurement";
import { PageButtons } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";
import type { useOfflineSync } from "./offline-sync";
import { ChooseBranch, counterRoute } from "./counter-forms";

export type Sync = ReturnType<typeof useOfflineSync>;
export type OperationView = ViewProps & { sync: Sync };

export function operationsPath(props: ViewProps) { return `/operations/${props.branchId}`; }
function inCentavos(value: FormDataEntryValue | string | null) { return Math.round(Number(value) * 100); }
const moneyInput = { type: "number", min: "0", max: "9999999999.99", step: ".01", required: true };

export function useEnrollment(props: OperationView) {
  const key = scopeKey(props.session.actor.id, props.branchId);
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
        operationsPath(props) + "/enroll", props.token, write("POST", { deviceId, capability: "sale" }),
      );
      const branch = props.session.branches.find((row) => row.id === props.branchId);
      const saved: CaptureScope = { ...found, key, branchId: props.branchId, actorId: props.session.actor.id, deviceId,
        session: { actor: props.session.actor, branches: branch ? [branch] : [] } };
      await saveScope(saved);
      setScope(saved);
      void navigator.storage?.persist?.().catch(() => false);
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Could not prepare this device."); }
    finally { setBusy(false); }
  }
  return { scope: scope?.key === key ? eligibleScope(scope) : undefined, error, busy, enroll };
}

export async function enqueue(props: OperationView, label: string, payload: Intent["payload"], details: string[]) {
  const key = crypto.randomUUID();
  await saveIntent({ key, label, payload, details, actorId: props.session.actor.id, branchId: props.branchId,
    createdAt: new Date().toISOString(), status: "pending" });
  props.setDirty(false);
  props.refresh("Saved on this device · Pending sync.");
  props.sync.retry();
}

export function Setup({ enrolled, online }: { enrolled: ReturnType<typeof useEnrollment>; online: boolean }) {
  return <section className="panel item-detail">
    <div className="record-header"><div><h2>Offline checkout</h2>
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

function outcome(item: Intent) {
  if (item.status === "review") return "Needs review";
  if (item.status === "synced") return "Synced";
  if (item.status === "resolved") return "Resolved";
  return "Pending sync";
}
export function SyncQueue(props: OperationView & { shiftId?: string }) {
  const list = props.sync.entries.filter((item) => (!props.branchId || props.branchId === item.branchId) &&
    (!props.shiftId || item.payload.shiftId === props.shiftId));
  const [error, setError] = useState("");
  const unresolved = list.filter((item) => item.status === "pending" || item.status === "review");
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
      {item.payload.shiftId && <p className="muted">Original shift {item.payload.shiftId.slice(0, 8)}</p>}
      {item.details?.length ? <details><summary>Original details</summary><ul>
        {item.details.map((detail,index) => <li key={index}>{detail}</li>)}
      </ul></details> : null}
      {item.attemptedAt && <p>Last attempt {timestamp(item.attemptedAt)}</p>}
      {item.resultId && <p>Server reference {item.resultId}</p>}{item.message && item.status === "review" && <p role="alert">{item.message}</p>}
      {item.resultId && item.status === "synced" && props.sync.connection === "online" &&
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
              capability:"sale", reason:fields.get("reason"), reference:fields.get("reference"),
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
    </article>)}</div>
  </>;
}
