import { Track } from "./charts";
import { shortDate } from "./clinical-patients";
import { shortRef } from "./counter-forms";
import { useState } from "react";
import { query, useData, type Stock } from "./api";
import { BranchOptions, cents, dataText, DraftLines, money, stockBranches, timestamp, today, useDraftLines,
  type Params, type PostedLine, type ProductLine } from "./procurement";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Supplier = { id: string; branchId: string; branchName: string; name: string; contact: string };
type Order = { id: string; branchId: string; branchName: string; supplier: string; version: number;
  expectedDate: string; notes: string; ordered: number; received: number; remaining: number };
type Receipt = { id: string; reference: string; actor: string; createdAt: string; lines: PostedLine[] };
type Bill = { id: string; reference: string; dueDate: string; amount: number; paid: number; outstanding: number; actor: string;
  payments: { id: string; reference: string; paidDate: string; amount: number; actor: string }[] };
type OrderDetail = Order & { lines: (ProductLine & { unitCost: number; received: number; remaining: number })[]; receipts: Receipt[]; bills: Bill[] };
type Payable = Omit<Bill, "payments" | "actor"> & { orderId: string; branchId: string; branchName: string; supplier: string };
type Suggestion = { branchId: string; branchName: string; productId: string; name: string; sku: string; available: number;
  reorderPoint: number; pending: number; orderQuantity: number; supplierId: string | null; supplier: string | null;
  quantity: number | null; unitCost: number | null; leadDays: number | null };

const purchasePath = (branch: string, extra: Record<string, string> = {}) => "/purchasing?" + query({ branch, ...extra });
const orderStatus = (order: Order) => order.remaining === 0 ? "Received" : order.received > 0 ? "Partially received" : "Open";

function SupplierForm({ props, supplier, close }: { props: ViewProps; supplier?: Supplier; close: () => void }) {
  const mutation = useSave(props);
  const branches = stockBranches(props.session).filter((branch) => branch.active);
  return <section className="panel editor"><h2>{supplier ? "Edit supplier" : "Add supplier"}</h2>
    <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const input = { branchId: supplier?.branchId ?? dataText(form, "branchId"), name: dataText(form, "name"), contact: dataText(form, "contact") };
      if (supplier) void mutation.save(`/suppliers/${supplier.id}`, "PUT", input, "Supplier updated.", close);
      else void mutation.post("/suppliers", input, "Supplier added.", close);
    }}>
      <div className="field-grid">
        {supplier ? <p className="full">{supplier.branchName}</p>
          : <label>Branch<select name="branchId" required defaultValue={props.branchId || (branches.length === 1 ? branches[0].id : "")}>
            <BranchOptions branches={branches} /></select></label>}
        <label>Supplier name<input name="name" required maxLength={120} defaultValue={supplier?.name} /></label>
        <label className="full">Contact details<input name="contact" maxLength={240} defaultValue={supplier?.contact} /></label>
      </div>
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={mutation.busy}>Save supplier</button>
        <button type="button" className="secondary" disabled={mutation.busy} onClick={close}>Cancel</button></div>
    </form>
  </section>;
}

function Suppliers(props: ViewProps) {
  const [selected, setSelected] = useState<Supplier | null>();
  const suppliers = useData<Supplier[]>("/suppliers?" + query({ branchId: props.branchId }), props.token, props.revision);
  const branches = stockBranches(props.session);
  const canAdd = branches.some((branch) => branch.active && (!props.branchId || branch.id === props.branchId));
  function close() { props.discard(() => { setSelected(undefined); }); }
  return <>
    {canAdd && selected === undefined && <div className="toolbar"><button onClick={() => setSelected(null)}>Add supplier</button></div>}
    {selected !== undefined && <SupplierForm key={selected?.id ?? "new"} props={props} supplier={selected ?? undefined} close={close} />}
    <RequestMessage error={suppliers?.error} loading={!suppliers} />
    {suppliers?.data?.length === 0 && <p className="notice">No suppliers yet. Add one before the first purchase order.</p>}
    <div className="cards">{suppliers?.data?.map((supplier) => <article className="panel record-card" key={supplier.id}>
      <h2>{supplier.name}</h2><p className="muted">{supplier.branchName}</p>
      {supplier.contact && <p>{supplier.contact}</p>}
      {branches.some((branch) => branch.id === supplier.branchId && branch.active) &&
        <button className="link" onClick={() => { props.discard(() => { setSelected(supplier); }); }}>
          Edit <span className="sr-only">{supplier.name}</span></button>}
    </article>)}</div>
  </>;
}

function OrderForm({ props, close }: { props: ViewProps; close: () => void }) {
  const branches = stockBranches(props.session).filter((branch) => branch.active);
  const [branchId, setBranch] = useState(props.branchId || (branches.length === 1 ? branches[0].id : ""));
  const selection = query({ branchId });
  const suppliers = useData<Supplier[]>(branchId ? "/suppliers?" + selection : null, props.token, props.revision);
  const products = useData<Stock[]>(branchId ? "/inventory?" + selection : null, props.token, props.revision);
  const draft = useDraftLines();
  const mutation = useSave(props);
  return <section className="panel editor"><h2>New purchase order</h2>
    <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void mutation.post<{ id: string }>("/purchase-orders", {
        branchId, supplierId: dataText(form, "supplierId"), expectedDate: dataText(form, "expectedDate"),
        notes: dataText(form, "notes"), lines: draft.values(),
      }, "Purchase order created.", ({ id }) => props.navigate(purchasePath(branchId, { order: id })));
    }}>
      <div className="field-grid">
        <label>Receiving branch<select required value={branchId} onChange={(event) => setBranch(event.target.value)}>
          <BranchOptions branches={branches} /></select></label>
        <label>Supplier<select required name="supplierId" key={branchId}>
          <option value="">Choose a supplier</option>{suppliers?.data?.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
        </select></label>
        <label>Expected delivery<input name="expectedDate" type="date" required /></label>
        <label>Notes<input name="notes" maxLength={240} /></label>
      </div>
      {branchId && suppliers?.data?.length === 0 && <p className="notice">Add a supplier for this branch from the Suppliers view.</p>}
      <RequestMessage error={products?.error ?? suppliers?.error} loading={Boolean(branchId && (!products || !suppliers))} />
      {products?.data && <DraftLines draft={draft} products={products.data} cost onEdit={() => props.setDirty(true)}
        preview={(line) => <p className="muted">Line total {money(line.quantity * line.unitCost)}</p>} />}
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={mutation.busy || !suppliers?.data?.length || !products?.data?.length}>Create purchase order</button>
        <button type="button" className="secondary" disabled={mutation.busy} onClick={close}>Cancel</button></div>
    </form>
  </section>;
}

function ReceiveOrder({ props, order }: { props: ViewProps; order: OrderDetail }) {
  const mutation = useSave(props);
  const [quantityError, setQuantityError] = useState("");
  return <section className="panel editor"><h2>Receive delivery</h2>
    <p className="muted">Stock will be added to {order.branchName} for the units entered.</p>
    <form onChange={() => { props.setDirty(true); setQuantityError(""); }} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const lines = order.lines.map((line) => ({ productId: line.productId, quantity: Number(form.get(line.productId)) }))
        .filter((line) => line.quantity > 0);
      if (!lines.length) {
        setQuantityError("Enter at least one unit to receive.");
        return;
      }
      void mutation.post(`/purchase-orders/${order.id}/receipts`, {
        version: order.version, reference: dataText(form, "reference"), lines,
      }, "Delivery posted.");
    }}>
      <div className="field-grid">
        {order.lines.filter((line) => line.remaining > 0).map((line) => <label key={line.productId}>{line.name}
          <small>{line.sku}, {line.remaining} of {line.quantity} still due</small>
          <input name={line.productId} type="number" min={0} max={line.remaining} defaultValue="0" required />
        </label>)}
        <label className="full">Delivery reference <small>Optional</small><input name="reference" maxLength={80} /></label>
      </div>
      <RequestMessage error={quantityError || mutation.error} />
      <div className="actions"><button disabled={mutation.busy}>Post receipt</button></div>
    </form>
  </section>;
}

function PayableForm({ props, orderId, bill }: { props: ViewProps; orderId: string; bill?: Bill }) {
  const mutation = useSave(props);
  const dateLabel = bill ? "Payment date" : "Due date";
  return <details className="document-action">
    <summary>{bill ? "Record payment" : "Record supplier bill"}</summary>
    <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const input = { reference: dataText(form, "reference"), amount: cents(form.get("amount")) };
      const date = dataText(form, "date");
      if (bill) void mutation.post(`/supplier-bills/${bill.id}/payments`, { ...input, paidDate: date }, "Payment recorded.");
      else void mutation.post(`/purchase-orders/${orderId}/bills`, { ...input, dueDate: date }, "Supplier bill recorded.");
    }}>
      <div className="field-grid">
        <label>{bill ? "Payment reference" : "Supplier bill reference"}<input name="reference" required maxLength={80} /></label>
        <label>Amount (PHP)<input name="amount" type="number" min=".01" step=".01" max={bill ? bill.outstanding / 100 : "9999999999.99"} required /></label>
        <label>{dateLabel}<input name="date" type="date" defaultValue={bill ? today() : undefined} required /></label>
      </div>
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={mutation.busy}>{bill ? "Post payment" : "Save bill"}</button></div>
    </form>
  </details>;
}

function OrderView({ props, id }: { props: ViewProps; id: string }) {
  const detail = useData<OrderDetail>(`/purchase-orders/${id}`, props.token, props.revision);
  const order = detail?.data;
  const writable = stockBranches(props.session).some((branch) => branch.id === order?.branchId && branch.active);
  function showMovement(branch: string, movementId: string) {
    props.navigate("/ledger?" + query({ branch, search: movementId }));
  }
  return <>
    <div className="toolbar"><button className="secondary" onClick={() => props.navigate(purchasePath(props.branchId))}>Back to purchase orders</button>
      <button className="secondary" onClick={() => { props.discard(() => { props.refresh(""); }); }}>Refresh order</button></div>
    <RequestMessage error={detail?.error} loading={!detail} />
    {order && <>
      <section className="panel item-detail">
        <header className="record-header"><div><h2>{order.supplier}</h2><p>{order.branchName}, expected {shortDate(order.expectedDate)}</p><p className="muted">Purchase order {shortRef(order.id)}</p></div>
          <span className={`badge ${order.remaining ? "low" : ""}`}>{orderStatus(order)}</span></header>
        {order.notes && <p>{order.notes}</p>}
        <dl className="stats"><div><dt>Ordered</dt><dd>{order.ordered}</dd></div><div><dt>Received</dt><dd>{order.received}</dd></div>
          <div><dt>Remaining</dt><dd>{order.remaining}</dd></div></dl>
        <Track value={order.received} max={order.ordered} />
        <div className="document-lines">{order.lines.map((line) => <div className="document-line" key={line.productId}>
          <strong>{line.name}</strong><p>{line.received} of {line.quantity} received, {line.sku}</p>
          <p className="muted">{money(line.unitCost)} each, {money(line.quantity * line.unitCost)} in total</p>
        </div>)}</div>
      </section>
      {writable && order.remaining > 0 && <ReceiveOrder props={props} order={order} />}
      <section className="panel item-detail"><h2>Deliveries</h2>
        {order.receipts.length === 0 && <p className="muted">No deliveries posted.</p>}
        <div className="document-lines">{order.receipts.map((receipt) => <article className="document-line" key={receipt.id}>
          <strong>{receipt.reference || `Receipt ${shortRef(receipt.id)}`}</strong><p className="muted">{timestamp(receipt.createdAt)}, {receipt.actor}</p>
          <ul>{receipt.lines.map((line) => <li key={line.productId}>
            {order.lines.find((product) => product.productId === line.productId)?.name}, {line.quantity} {line.quantity === 1 ? "unit" : "units"}
            {line.movementId && <button className="link movement-link" onClick={() => showMovement(order.branchId, line.movementId!)}>View movement</button>}
          </li>)}</ul>
        </article>)}</div>
      </section>
      <section className="panel"><h2>Supplier payables</h2>
        {order.bills.length === 0 && <p className="muted">No supplier bills recorded.</p>}
        <div className="document-lines">{order.bills.map((bill) => <article className="document-line" key={bill.id}>
          <strong>{bill.reference}</strong><p>Due {shortDate(bill.dueDate)}, recorded by {bill.actor}</p>
          <p>{money(bill.paid)} of {money(bill.amount)} paid, <strong>{money(bill.outstanding)} still to pay</strong></p>
          {bill.payments.length > 0 && <ul>{bill.payments.map((payment) => <li key={payment.id}>
            {money(payment.amount)} on {shortDate(payment.paidDate)}, {payment.reference}, {payment.actor}
          </li>)}</ul>}
          {writable && bill.outstanding > 0 && <PayableForm props={props} orderId={id} bill={bill} />}
        </article>)}</div>
        {writable && <PayableForm props={props} orderId={id} />}
      </section>
    </>}
  </>;
}

function Payables(props: ViewProps) {
  const result = useData<Payable[]>("/supplier-payables?" + query({ branchId: props.branchId }), props.token, props.revision);
  const [showPaid, setShowPaid] = useState(false);
  const rows = result?.data?.filter((bill) => showPaid || bill.outstanding > 0);
  return <>
    <div className="toolbar"><label className="check"><input type="checkbox" checked={showPaid} onChange={(event) =>
      setShowPaid(event.target.checked)} /> Include paid bills</label></div>
    <RequestMessage error={result?.error} loading={!result} />
    {rows?.length === 0 && <p className="empty">{showPaid ? "No supplier bills yet. Record one from its purchase order." : "No supplier bills to pay."}</p>}
    <div className="cards">{rows?.map((bill) => <article className="panel record-card" key={bill.id}>
      <h2>{bill.supplier}</h2><p>{bill.reference}, {bill.branchName}</p>
      <p>Due {shortDate(bill.dueDate)}, {money(bill.paid)} paid</p><p><strong>{money(bill.outstanding)} still to pay</strong></p>
      <button className="link" onClick={() => props.navigate(purchasePath(bill.branchId, { order: bill.orderId }))}>View purchase order</button>
    </article>)}</div>
  </>;
}

function ReorderRow({ row, props }: { row: Suggestion; props: ViewProps }) {
  const [editing, setEditing] = useState(false);
  const saving = useSave(props);
  const ordering = useSave(props);
  const suppliers = useData<Supplier[]>(editing ? "/suppliers?" + query({ branchId: row.branchId }) : null, props.token, props.revision);
  const routes = stockBranches(props.session).filter((branch) => branch.active);
  const defaults = row.supplierId && row.unitCost !== null && row.quantity !== null;
  return <article className="panel record-card">
    <div className="record-header"><div><h2>{row.name}</h2><p>{row.sku}, {row.branchName}</p></div><span className={row.available <= 0 ? "badge down" : "badge low"}>{row.available <= 0 ? "Out of stock" : "Low stock"}</span></div>
    <Track value={row.available} max={Math.max(row.reorderPoint * 1.5, row.available, 1)} marker={row.reorderPoint} tone={row.available <= 0 ? "late" : "low"} />
    <p><strong>{row.available}</strong> available, reorder at {row.reorderPoint}{row.pending > 0 && `, ${row.pending} already ordered`}</p>
    {defaults && <p>{row.orderQuantity} to order from {row.supplier} at {money(row.unitCost!)} each</p>}
    <div className="actions">
      {defaults && row.orderQuantity > 0 && <button disabled={ordering.busy} onClick={() =>
        void ordering.post<{ id: string }>("/reorder-purchase-orders", {
          branchId: row.branchId, productId: row.productId, supplierId: row.supplierId, quantity: row.orderQuantity, unitCost: row.unitCost,
        },
          "Purchase order created.", ({ id }) => props.navigate(purchasePath(row.branchId, { order: id })))}>
        Create purchase order
      </button>}
      {defaults && row.orderQuantity === 0 && <p className="muted">Open orders cover the reorder quantity.</p>}
      {!editing && <button className="secondary" onClick={() => setEditing(true)}>{defaults ? "Edit reorder defaults" : "Set reorder defaults"}</button>}
      {routes.length > 1 && <button className="secondary" onClick={() => props.navigate("/transfers?" + query({
        branch: row.branchId, draft: "yes", destination: row.branchId, product: row.productId,
      }))}>Draft transfer</button>}
    </div>
    <RequestMessage error={ordering.error} />
    {editing && <form className="document-action" onChange={() => props.setDirty(true)} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void saving.save("/reorder-defaults", "PUT", {
        branchId: row.branchId, productId: row.productId, supplierId: dataText(form, "supplier"),
        quantity: Number(form.get("quantity")), unitCost: cents(form.get("cost")), leadDays: Number(form.get("leadDays")),
      }, "Reorder defaults saved.", () => setEditing(false));
    }}>
      <div className="field-grid">
        <label>Supplier<select name="supplier" defaultValue={row.supplierId ?? ""} required key={String(Boolean(suppliers?.data))}>
          <option value="">Choose a supplier</option>{suppliers?.data?.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
        <label>Reorder quantity<input name="quantity" type="number" defaultValue={row.quantity ?? Math.max(1, row.reorderPoint + 1 - row.available)}
          min={1} max={999999} required /></label>
        <label>Unit cost (PHP)<input name="cost" type="number" defaultValue={row.unitCost === null ? "" : row.unitCost / 100}
          min={0} max="99999999.99" step=".01" required /></label>
        <label>Delivery lead days<input name="leadDays" type="number" defaultValue={row.leadDays ?? 0} min={0} max={365} required /></label>
      </div>
      {suppliers?.data?.length === 0 && <p className="muted">Add a supplier for this branch from the Suppliers view.</p>}
      <RequestMessage error={saving.error ?? suppliers?.error} loading={!suppliers} />
      <div className="actions"><button disabled={saving.busy || !suppliers?.data?.length}>Save defaults</button>
        <button type="button" className="secondary" onClick={() => {
          props.discard(() => { setEditing(false); });
        }}>Cancel</button></div>
    </form>}
  </article>;
}

function ReorderQueue(props: ViewProps & Params) {
  const rows = useData<Suggestion[]>("/reorder-suggestions?" + query({
    branchId: props.branchId, productId: props.params.get("product") ?? "",
  }), props.token, props.revision);
  return <>
    <div className="toolbar"><button className="secondary" onClick={() => {
      props.discard(() => { props.refresh(""); });
    }}>Refresh reorder queue</button></div>
    <RequestMessage error={rows?.error} loading={!rows} />
    {rows?.data?.length === 0 && <p className="empty">Nothing needs reordering. Every item is above its reorder point.</p>}
    <div className="cards">{rows?.data?.map((row) => <ReorderRow key={row.branchId + row.productId} row={row} props={props} />)}</div>
  </>;
}

function Orders(props: ViewProps) {
  const [adding, setAdding] = useState(false);
  const [status, setStatus] = useState("all");
  const result = useData<Order[]>("/purchase-orders?" + query({ branchId: props.branchId }), props.token, props.revision);
  const rows = result?.data?.filter((order) => status === "all" || orderStatus(order) === status);
  const canAdd = stockBranches(props.session).some((branch) => branch.active && (!props.branchId || branch.id === props.branchId));
  return <>
    <div className="toolbar">
      <label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}>
        <option value="all">All orders</option><option>Open</option><option>Partially received</option><option>Received</option>
      </select></label>
      {canAdd && !adding && <button onClick={() => setAdding(true)}>New purchase order</button>}
    </div>
    {adding && <OrderForm props={props} close={() => { props.discard(() => { setAdding(false); }); }} />}
    <RequestMessage error={result?.error} loading={!result} />
    {rows?.length === 0 && <p className="empty">No purchase orders here. Choose another status, or create one.</p>}
    <div className="cards">{rows?.map((order) => <article className="panel record-card" key={order.id}>
      <div className="record-header"><h2>{order.supplier}</h2><span className={`badge ${order.remaining ? "low" : ""}`}>{orderStatus(order)}</span></div>
      <p>{order.branchName}, expected {shortDate(order.expectedDate)}</p>
      <Track value={order.received} max={order.ordered} />
      <p>{order.received} of {order.ordered} units received</p>
      <button className="link" onClick={() => props.navigate(purchasePath(order.branchId, { order: order.id }))}>View purchase order</button>
    </article>)}</div>
  </>;
}

export function Purchasing(props: ViewProps & Params) {
  const order = props.params.get("order");
  if (order) return <OrderView props={props} id={order} />;
  const view = props.params.get("view") ?? "orders";
  const views = [["orders", "Purchase orders"], ["suppliers", "Suppliers"], ["reorder", "Reorder queue"], ["payables", "Supplier payables"]];
  return <>
    <div className="toolbar"><div className="segmented" role="group" aria-label="Purchasing views">
      {views.map(([key, label]) => <button key={key} aria-pressed={view === key}
        onClick={() => props.navigate(purchasePath(props.branchId, key === "orders" ? {} : { view: key }))}>{label}</button>)}
    </div></div>
    {view === "suppliers" ? <Suppliers {...props} /> : view === "reorder" ? <ReorderQueue {...props} />
      : view === "payables" ? <Payables {...props} /> : <Orders {...props} />}
  </>;
}
