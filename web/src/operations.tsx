import { ProductIcon } from "./brand";
import { useEffect, useRef, useState } from "react";
import { api, categoryNames, query, stockRoles, useData, write, type Stock } from "./api";
import { eligibleScope, enrolledDevice, readScope, saveIntent, saveScope, scopeKey, updateIntent,
  type CaptureScope, type CatalogItem, type Intent, type Mode, type Shift } from "./offline-store";
import { money, timestamp } from "./procurement";
import { RequestMessage, useSave, type ViewProps } from "./workspace";
import type { useOfflineSync } from "./offline-sync";
import { CheckoutPayment, type CheckoutLine, type CounterSettings } from "./checkout-payment";
import { counterPath, counterRoute, tenderNames, type Tender } from "./counter-forms";

export type Sync = ReturnType<typeof useOfflineSync>;
type OperationView = ViewProps & { sync: Sync };
type CashSale = { id: string; total: number; received: number; createdAt: string };
type SaleSummary = CashSale & { branch: string; cashier: string; lines: { sku: string; name: string; quantity: number; unitPrice: number }[] };
type CheckoutView = { checkoutEnabled: boolean; offlineEnabled: boolean; shift: Shift | null; products: CatalogItem[]; sales: CashSale[] };
type CountReview = { id: string; name: string; sku: string; actor: string; counted: number; baseline: number; onHand: number;
  reserved: number; revision: string; baselineRevision: string; reason: string; observedAt: string; reviewedAt: string | null;
  reviewedQuantity?: number; movementId?: string };

function base(props: ViewProps) { return `/operations/${props.branchId}`; }
function inCentavos(value: FormDataEntryValue | string | null) { return Math.round(Number(value) * 100); }
const moneyInput = { type: "number", min: "0", max: "9999999999.99", step: ".01", required: true };

function useEnrollment(props: OperationView, mode: Mode) {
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
      const found = await api<Pick<CaptureScope, "id"|"expiresAt"|"capturedAt"|"products"|"shift">>(
        base(props) + "/enroll", props.token, write("POST", { deviceId, capability: mode }),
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

async function enqueue(props: OperationView, mode: Mode, label: string, payload: Intent["payload"], details: string[]) {
  const key = crypto.randomUUID();
  await saveIntent({ key, mode, label, payload, details, actorId: props.session.actor.id, branchId: props.branchId,
    createdAt: new Date().toISOString(), status: "pending" });
  props.setDirty(false);
  props.refresh("Saved on this device · Pending sync.");
  props.sync.retry();
}

function Setup({ enrolled, online, mode }: { enrolled: ReturnType<typeof useEnrollment>; online: boolean; mode: Mode }) {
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
  const data = useData<CatalogItem[]>(props.branchId ? base(props) + "/prices" : null, props.token, props.revision);
  const mutation = useSave(props);
  if (!props.branchId) return <p className="notice">Select a branch to set its cash checkout prices.</p>;
  return <>
    <RequestMessage error={data?.error ?? mutation.error} loading={!data} />
    <div className="cards">{data?.data?.map((item) => <section key={item.id} className="panel editor">
      <h2>{item.name}</h2><p>{item.sku}</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        void mutation.save(base(props) + "/prices", "PUT", { productId: item.id,
          unitPrice: inCentavos(new FormData(event.currentTarget).get("price")) }, "Branch price saved.");
      }}><label>Unit price (PHP)<input {...moneyInput} defaultValue={item.unitPrice === null ? "" : item.unitPrice / 100} min=".01" name="price" /></label>
        <div className="actions"><button disabled={mutation.busy}>Save price</button></div></form>
    </section>)}</div>
  </>;
}

export function Checkout(props: OperationView & { handoffId?: string; patientId?: string }) {
  const online = props.sync.connection === "online";
  const data = useData<CheckoutView>(props.branchId && online ? base(props) + "/checkout" : null, props.token, props.revision);
  const enrolled = useEnrollment(props, "sale");
  const mutation = useSave(props);
  const [cart, setCart] = useState<Record<string, CheckoutLine>>({});
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [removed, setRemoved] = useState<CheckoutLine>();
  const [alternateProduct, setAlternateProduct] = useState("");
  const [scanStatus, setScanStatus] = useState("");
  const [reloadPrices, setReloadPrices] = useState(false);
  const [lastCheckout, setLastCheckout] = useState<CheckoutView>();
  const [initialTender,setInitialTender] = useState<Tender>("cash");
  const [advanced, setAdvanced] = useState(Boolean(props.handoffId || props.patientId));
  const [awaitingCheckout, setAwaitingCheckout] = useState(false);
  const scan = useRef<HTMLInputElement>(null);
  const cartHeading = useRef<HTMLHeadingElement>(null);
  const [cash, setCash] = useState("");
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [printId, setPrintId] = useState("");
  const submitting = useRef(false);
  const printable = useData<SaleSummary>(online && printId ? base(props) + "/sales/" + printId : null, props.token);
  const checkout = data?.data ?? lastCheckout;
  const settings = useData<CounterSettings>(online && props.branchId ? counterPath(props.branchId) + "/settings" : null, props.token, props.revision);
  const alternate = useData<Stock[]>(online && alternateProduct ? "/inventory?" + query({ productId: alternateProduct }) : null, props.token, props.revision);
  const canCheckOtherStock = props.session.branches.some((branch) => branch.id !== props.branchId && branch.active
    && (props.session.actor.owner || branch.roles.some((role) => stockRoles.includes(role))));
  const products = (online ? checkout?.products : enrolled.scope?.products) ?? (advanced ? checkout?.products : undefined) ?? [];
  const shift = online && checkout ? checkout.shift : enrolled.scope?.shift ?? (advanced ? checkout?.shift : null);
  const items = Object.values(cart);
  const total = items.reduce((sum, item) => sum + (item.product.unitPrice ?? 0) * item.quantity, 0);
  const matches = products.filter((item) => (!category || item.category === category) &&
    `${item.name} ${item.sku} ${item.barcode ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  useEffect(() => {
    if (data?.data) setLastCheckout(data.data);
  }, [data]);
  useEffect(() => {
    if (!reloadPrices || !data) return;
    if (data.data) {
      const fresh = new Map(data.data.products.map((product) => [product.id, product]));
      setCart((previous) => Object.fromEntries(Object.entries(previous).map(([id, line]) =>
        [id, { ...line, product: fresh.get(id) ?? line.product }])));
      setScanStatus("Branch stock and prices refreshed. Review the cart before confirming.");
    }
    setReloadPrices(false);
  }, [data, reloadPrices]);
  if (!props.branchId) return <p className="notice">Select your assigned branch to open checkout.</p>;

  function setQuantity(product: CatalogItem, amount: number, reserved = cart[product.id]?.reserved ?? false) {
    if (awaitingCheckout) return false;
    const current = products.find((item) => item.id === product.id);
    if (amount && (!current || amount > current.onHand - current.reserved)) {
      setError(`${product.sku} has only ${current ? current.onHand - current.reserved : 0} available at this branch.`);
      return false;
    }
    setError("");
    setCart((before) => {
      const next = { ...before };
      if (amount > 0) next[product.id] = { product: current ?? product, quantity: amount, reserved };
      else delete next[product.id];
      return next;
    });
    props.setDirty(true);
    return true;
  }
  function clear() {
    setCart({}); setRemoved(undefined); setCash(""); setReview(false); setScanStatus(""); props.setDirty(false);
    scan.current?.focus();
  }
  async function pay() {
    if (submitting.current || !shift || !items.length) return;
    if (props.sync.connection === "sign-in") { setError("Sign in again before accepting cash."); return; }
    const grant = eligibleScope(enrolled.scope);
    const lines = items.map(({product, quantity}) => ({ productId: product.id, unitPrice: product.unitPrice ?? 0, quantity }));
    if (lines.some((line) => line.unitPrice < 1)) { setError("Refresh the branch price before confirming this sale."); return; }
    const payload = { shiftId: shift.id, cash: inCentavos(cash), leaseId: grant?.id ?? null, deviceId: grant?.deviceId ?? null,
      lines };
    if (payload.cash < total) { setError("Cash must cover the sale total."); return; }
    if (!online && !grant) { setError("An active offline device grant is required."); return; }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      if (!online && grant) {
        const latest = eligibleScope(await readScope(grant.key));
        if (latest?.id !== grant.id || latest.shift?.id !== shift.id) {
          setError("The prepared shift changed. Reconnect and check the shift before taking cash.");
          return;
        }
      }
      if (grant) {
        await enqueue(props, "sale", `Cash sale · ${money(total)}`, payload, [
          ...items.map(({product,quantity}) => `${product.sku} · ${quantity} × ${money(product.unitPrice ?? 0)}`),
          `Cash recorded ${money(payload.cash)} · Change ${money(payload.cash-total)}`,
        ]);
        clear();
      } else await mutation.post(base(props) + "/sales", payload, "Sale posted.", clear);
    } catch { setError("This sale could not be saved on the device. Keep the cart and retry."); }
    finally { submitting.current = false; setBusy(false); }
  }

  return <>

    {!online && enrolled.scope && shift && <p className="notice">Using branch snapshot from {timestamp(enrolled.scope.capturedAt)}. Stock is checked when the sale syncs.</p>}
    {props.sync.connection === "offline" && !shift && <p className="notice">Reconnect and prepare this device with an open cash shift before accepting cash.</p>}
    <RequestMessage error={data?.error || error || mutation.error} loading={online && !data} />
    {checkout && !checkout.checkoutEnabled && <p className="notice">Cash checkout is awaiting clinic activation.</p>}
    {checkout?.checkoutEnabled && !shift && <div className="toolbar"><button disabled={mutation.busy}
      onClick={() => void mutation.save(base(props) + "/shifts","POST",undefined,"Cash shift opened.")}>Open cash shift</button></div>}
    {shift && (checkout?.checkoutEnabled || !online) && <div className="checkout-layout">
      <section className="panel">
        <div className="record-header"><h2>Products</h2>
          {online && settings?.data?.enabled && !props.handoffId && <button type="button" className="secondary" disabled={awaitingCheckout} onClick={() => {
            if (advanced && items.some((item) => item.reserved)) { setError("Remove reserved items before switching to walk-in cash."); return; }
            setInitialTender("cash"); setAdvanced(!advanced);
          }}>{advanced ? "Walk-in cash" : "Patient, job or other tender"}</button>}
        </div>
        <form className="toolbar scan-form" onSubmit={(event) => {
          event.preventDefault();
          const code = search.trim().toUpperCase();
          const candidates = code ? products.filter((product) => code === product.sku.toUpperCase() || code === product.barcode?.toUpperCase()) : [];
          if (candidates.length !== 1) {
            setScanStatus(""); setCategory("");
            setError(candidates.length > 1 ? "More than one item matches this code. Choose the exact product below." : "Unknown code. Check the label or search by product name.");
            scan.current?.focus(); scan.current?.select(); return;
          }
          const item = candidates[0]!;
          if (setQuantity(item, (cart[item.id]?.quantity ?? 0) + 1)) { setSearch(""); setScanStatus(`Added ${item.sku}.`); }
          scan.current?.focus(); scan.current?.select();
        }}>
          <label><input aria-label="Scan barcode or search" placeholder="Scan or type an item code, then press Enter" ref={scan} type="search" value={search} autoComplete="off"
            onChange={(event) => { setSearch(event.target.value); setScanStatus(""); setError(""); }} /></label>
          <button className="secondary" disabled={awaitingCheckout}>Add exact code</button>
        </form>
        <div className="cats" role="group" aria-label="Category">{["", ...categoryNames].map((name) =>
          <button key={name} type="button" className={category === name ? "" : "secondary"}
            aria-pressed={category === name} onClick={() => setCategory(name)}>{name || "All"}</button>)}</div>
        <div className="toolbar">{online && <button type="button" className="secondary" disabled={reloadPrices || awaitingCheckout} onClick={() => {
          setReloadPrices(true); props.refresh("");
        }}>Refresh stock and prices</button>}<p className="muted" role="status">{scanStatus}</p></div>
        {matches.length === 0 && <p className="notice">No priced products match this branch search.</p>}
        {matches.length > 80 && <p className="muted">Showing 80 of {matches.length} matches. Search or filter to find another item.</p>}
        <div className="document-lines">{matches.slice(0, 80).map((item) => <article className="document-line record-header" key={item.id}>
          {item.category && <ProductIcon category={item.category} />}
          <div className="product-info"><strong>{item.name}</strong><p>{item.sku} · {item.onHand-item.reserved} in stock{cart[item.id] ? " · "+cart[item.id].quantity+" in order" : ""}{online ? "" : " in snapshot"}</p></div>
          <strong>{money(item.unitPrice ?? 0)}</strong>
          <div className="product-actions"><button aria-label={"Add "+item.sku} className="secondary" disabled={awaitingCheckout || item.onHand-item.reserved <= (cart[item.id]?.quantity ?? 0)}
            onClick={() => { if (setQuantity(item,(cart[item.id]?.quantity ?? 0)+1)) setScanStatus(`Added ${item.sku}.`); }}>Add</button>
            {canCheckOtherStock && online && <button className="link" aria-expanded={alternateProduct === item.id}
              onClick={() => setAlternateProduct(alternateProduct === item.id ? "" : item.id)}>Other branch stock</button>}</div>
          {alternateProduct === item.id && <div className="full-width" aria-label={`Other branch stock for ${item.sku}`}>
            <RequestMessage loading={!alternate} error={alternate?.error} />
            {alternate?.data?.filter((position) => position.active && position.branchId !== props.branchId)
              .map((position) => <p key={position.branchId}>{position.branchName} · {position.available} available</p>)}
          </div>}
        </article>)}</div>
      </section>
      <section className="panel cart-pane" aria-label="Cart">
        <h2 tabIndex={-1} ref={cartHeading}>Order summary</h2>
        {items.length === 0 && <p className="muted">The cart is empty.</p>}
        {items.map(({product,quantity,reserved}) => <div className="cart-line" key={product.id}><div><strong>{product.name}</strong><small>{money(product.unitPrice ?? 0)} each</small></div>
          <div className="actions"><div className="stepper">
            <button className="secondary" aria-label={"Decrease "+product.sku} disabled={awaitingCheckout || quantity<=1} onClick={()=>setQuantity(product,quantity-1)}>−</button>
            <input aria-label={"Units · "+product.sku} type="number" min={1} disabled={awaitingCheckout} max={products.find((item) => item.id === product.id)?.onHand ?? 999999} value={quantity}
            onChange={(event) => { const next = Number(event.target.value); if (Number.isInteger(next) && next > 0 && next <= 999999) setQuantity(product,next); }} />
            <button className="secondary" aria-label={"Increase "+product.sku} disabled={awaitingCheckout} onClick={()=>setQuantity(product,quantity+1)}>+</button>
          </div>{advanced && <label>Fulfillment<select disabled={awaitingCheckout} value={reserved ? "job" : "retail"}
            onChange={(event) => setQuantity(product, quantity, event.target.value === "job")}>
            <option value="retail">Issue at sale</option><option value="job">Reserve for pickup</option>
          </select></label>}
          <button className="link" disabled={awaitingCheckout} aria-label={`Remove ${product.sku}`} onClick={() => {
            setRemoved({ product, quantity, reserved }); setQuantity(product,0);
          }}>Remove</button></div>
        </div>)}
        {removed && <p role="status">Removed {removed.product.sku}. <button className="link" disabled={awaitingCheckout} onClick={() => {
          if (setQuantity(removed.product, removed.quantity + (cart[removed.product.id]?.quantity ?? 0), removed.reserved)) setRemoved(undefined);
        }}>Undo remove</button></p>}
        <p><strong>{advanced ? "Cart subtotal" : "Total"} {money(total)}</strong></p>
        {advanced ? <CheckoutPayment initialTender={initialTender} props={props} settings={settings?.data} items={items} shift={shift}
          handoffId={props.handoffId ?? ""} patientId={props.patientId} online={online} clear={clear} setAwaitingCheckout={setAwaitingCheckout} /> :
          items.length > 0 && <form onSubmit={(event) => { event.preventDefault(); void pay(); }}>
          {online && settings?.data?.enabled && <>
            <b>Payment method</b>
            <div className="segmented">{(["cash","card","ewallet"] as const).map(method=>
              <button key={method} type="button" aria-pressed={method==="cash"} disabled={busy || mutation.busy || mutation.uncertain}
                onClick={()=>{if(method!=="cash"){setInitialTender(method);setAdvanced(true);}}}>{tenderNames[method]}</button>)}</div>
          </>}
          <div className="due-now">Due now<strong>{money(total)}</strong></div>
          <label>Cash received (PHP)<input {...moneyInput} value={cash} onChange={(event) => { setCash(event.target.value); props.setDirty(true); }} /></label>
          <p>Change {money(Math.max(0,inCentavos(cash)-total))}</p>
          <RequestMessage error={error || mutation.error} />
          <div className="actions"><button disabled={busy || mutation.busy || props.sync.connection === "sign-in"}>Confirm cash sale</button></div>
        </form>}
        {review && <button className="link" onClick={() => { setReview(false); scan.current?.focus(); }}>Back to scanning</button>}
      </section>
      {items.length > 0 && !review && <div className="phone-cart"><span>{items.reduce((n,item) => n+item.quantity,0)} units · {money(total)}</span>
        <button onClick={() => {
          setReview(true);
          cartHeading.current?.scrollIntoView({ block:"start" });
          cartHeading.current?.focus({ preventScroll:true });
        }}>Review order</button></div>}
    </div>}
    {checkout?.offlineEnabled && shift && <Setup mode="sale" enrolled={enrolled} online={online} />}
    {online && <div className="toolbar"><button className="secondary" onClick={() => props.navigate(counterRoute("/shifts", props.branchId))}>Open shift workspace</button></div>}
    {checkout?.sales.length ? <section className="panel"><h2>Recent posted sales</h2><ul>{checkout.sales.map((sale) =>
      <li key={sale.id}>{timestamp(sale.createdAt)} · {money(sale.total)} · <button className="link" onClick={() => setPrintId(sale.id)}>Open sale summary</button></li>)}</ul></section> : null}
    {printId && <section className="panel item-detail">
      <RequestMessage loading={online && !printable} error={printable?.error} />
      {printable?.data && <article className="prescription-slip">
        <h2>Internal cash sale summary</h2><p>{printable.data.branch} · {printable.data.cashier}</p>
        <p>{timestamp(printable.data.createdAt)} · {printable.data.id}</p>
        <ul>{printable.data.lines.map((line) => <li key={line.sku}>{line.sku} · {line.name} · {line.quantity} × {money(line.unitPrice)}</li>)}</ul>
        <p>Total {money(printable.data.total)} · Cash {money(printable.data.received)} · Change {money(printable.data.received-printable.data.total)}</p>
      </article>}
      <div className="actions"><button disabled={!printable?.data} onClick={() => window.print()}>Print sale summary</button>
        <button className="secondary" onClick={() => setPrintId("")}>Close summary</button></div>
    </section>}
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
        void mutation.post(base(props) + `/counts/${count.id}/confirm`, { quantity: changed ? Number(fields.get("quantity")) : count.counted,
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
  const path = base(props) + "/counts" + (props.reviewId ? "?" + query({ ids: props.reviewId }) : "");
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
