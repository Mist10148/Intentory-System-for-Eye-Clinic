import { useRef, useState } from "react";
import { categoryNames, stockRoles, query, useData, type Movement, type Stock } from "./api";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type InventoryProps = ViewProps & { params: URLSearchParams };
type LedgerResult = { entries: Movement[]; nextOffset: number | null };
const values = new Intl.NumberFormat("en-PH");
const dates = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
const movementNames: Record<string, string> = {
  opening: "Opening", receipt: "Manual receipt", issue: "Manual issue", count: "Count correction",
  purchase_receipt: "Purchase receipt", transfer_dispatch: "Transfer dispatch", transfer_receipt: "Transfer receipt",
};

function ProductForm({ props, item, close }: { props: ViewProps; item: Stock | null; close: () => void }) {
  const mutation = useSave(props);
  return <section className="panel editor">
    <h2>{item ? "Edit product variant" : "Add product variant"}</h2>
    <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void mutation.save(item ? `/products/${item.productId}` : "/products", item ? "PUT" : "POST", {
        sku: String(form.get("sku")).trim(), barcode: String(form.get("barcode")).trim() || null,
        name: form.get("name"), category: form.get("category"), variant: form.get("variant"),
        reorderPoint: Number(form.get("reorderPoint")),
      }, "Product variant saved.", close);
    }}>
      <div className="field-grid">
        <label>SKU<input name="sku" defaultValue={item?.sku} required maxLength={40} /></label>
        <label>Barcode<input name="barcode" defaultValue={item?.barcode ?? ""} maxLength={60} /></label>
        <label>Product name<input name="name" defaultValue={item?.name} required maxLength={120} /></label>
        <label>Category<select name="category" defaultValue={item?.category}>{categoryNames.map((name) => <option key={name}>{name}</option>)}</select></label>
        <label>Variant<input name="variant" defaultValue={item?.variant} maxLength={120} placeholder="Color or size" /></label>
        <label>Default reorder point<input name="reorderPoint" type="number" defaultValue={item?.productReorderPoint ?? 0} required min="0" max="999999" /></label>
      </div>
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={mutation.busy}>Save variant</button><button className="secondary" type="button" onClick={close}>Cancel</button></div>
    </form>
  </section>;
}

function StockControls({ props, item, correction }: { props: ViewProps; item: Stock; correction: string }) {
  const adjustment = useSave(props);
  const reorder = useSave(props);
  const [kind, setKind] = useState("receipt");
  const requestKey = useRef(crypto.randomUUID());
  return <div className="stock-editors">
    <section className="panel editor">
      <h2>Adjust stock · {item.branchName}</h2>
      <p className="muted">On hand {values.format(item.onHand)} · reserved {values.format(item.reserved)} · available {values.format(item.available)}</p>
      <form onChange={() => { requestKey.current = crypto.randomUUID(); props.setDirty(true); }} onSubmit={(event) => {
        event.preventDefault();
        const formElement = event.currentTarget;
        const data = new FormData(formElement);
        const correctsId = String(data.get("correctsId")).trim() || undefined;
        void adjustment.save<{ movementId: string | null }>("/inventory/adjustments", "POST", {
          branchId: item.branchId, productId: item.productId, kind, quantity: Number(data.get("quantity")),
          expectedOnHand: kind === "count" ? item.onHand : undefined, reason: data.get("reason"),
          reference: data.get("reference"), correctsId, requestKey: requestKey.current,
        }, ({ movementId }) => movementId ? "Adjustment posted." : "Stock count matches. No movement was posted.", () => {
          requestKey.current = crypto.randomUUID();
          formElement.reset();
          setKind("receipt");
        });
      }}>
        <div className="field-grid">
          <label>Movement<select aria-label="Movement" value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="receipt">Manual receipt</option><option value="issue">Manual issue</option><option value="count">Physical count</option>
          </select></label>
          <label>{kind === "count" ? "Counted on hand" : "Units"}<input type="number" name="quantity" required min={kind === "count" ? 0 : 1} max="999999" step="1" /></label>
          <label className="full">Reason<input name="reason" maxLength={240} required /></label>
          <label>Reference <small>(optional)</small><input name="reference" maxLength={80} /></label>
          <label>Correct movement ID <small>(optional)</small><input name="correctsId" defaultValue={correction} maxLength={36} /></label>
        </div>
        <RequestMessage error={adjustment.error} />
        <div className="actions"><button disabled={adjustment.busy}>Post adjustment</button></div>
      </form>
    </section>
    <section className="panel editor">
      <h2>Branch reorder point</h2>
      <p className="muted">Leave blank to use the product default of {item.productReorderPoint}.</p>
      <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault();
        const value = new FormData(event.currentTarget).get("reorderOverride");
        void reorder.save("/inventory/reorder-point", "PUT", {
          branchId: item.branchId, productId: item.productId, reorderOverride: value === "" ? null : Number(value),
        }, "Branch reorder point saved.");
      }}>
        <label>Branch override<input name="reorderOverride" type="number" min="0" max="999999" key={String(item.reorderOverride)} defaultValue={item.reorderOverride ?? ""} /></label>
        <RequestMessage error={reorder.error} />
        <div className="actions"><button disabled={reorder.busy}>Save reorder point</button></div>
      </form>
    </section>
  </div>;
}

export function Inventory(props: InventoryProps) {
  const [search, setSearch] = useState(props.params.get("search") ?? "");
  const [category, setCategory] = useState(props.params.get("category") ?? "");
  const [low, setLow] = useState(props.params.get("low") === "yes");
  const [editing, setEditing] = useState(false);
  const itemId = props.params.get("item") || "";
  const correction = props.params.get("corrects") || "";
  const positionId = props.params.get("position") || props.branchId;
  const filters = query({ branchId: props.branchId, search, category });
  const [matrix, setMatrix] = useState(true);
  const branches = props.session.branches.filter(b => props.session.actor.owner || b.roles.some(role => stockRoles.includes(role)));
  const transferBranches = branches.filter(b => b.active && (props.session.actor.owner || b.roles.includes("counter")));
  const list = useData<Stock[]>(itemId ? null : "/inventory?" + filters, props.token, props.revision);
  const detail = useData<Stock[]>(itemId ? "/inventory?" + query({ productId: itemId }) : null, props.token, props.revision);
  const item = detail?.data?.[0];
  const position = detail?.data?.find((row) => row.branchId === positionId) ?? (positionId ? undefined : item);
  const roles = props.session.branches.find((branch) => branch.id === position?.branchId)?.roles || [];
  const manage = Boolean(position?.active && (props.session.actor.owner || roles.includes("counter")));
  const history = props.session.actor.owner || roles.includes("counter");
  const browse = { branch: props.branchId, search, category, low: low ? "yes" : "" };
  const inventoryLink = "/inventory?" + query(browse);
  function selectPosition(row: Stock) {
    props.navigate("/inventory?" + query({ ...browse, item: row.productId, position: row.branchId }));
  }

  if (itemId) return <>
    <div className="toolbar"><button className="secondary" onClick={() => props.navigate(inventoryLink)}>Back to inventory</button></div>
    <RequestMessage error={detail?.error} loading={!detail} />
    {detail?.data?.length === 0 && <p className="notice">This item is unavailable in your branches.</p>}
    {item && <>
      <section className="panel item-detail">
        <div className="record-header"><div><p className="eyebrow">{item.sku}{item.barcode && ` · ${item.barcode}`}</p><h2>{item.name}</h2>
          <p className="muted">{item.category}{item.variant && ` · ${item.variant}`}</p></div>
          {props.session.actor.owner && !editing && <button className="secondary" onClick={() => {
            if (props.canDiscard()) { props.setDirty(false); setEditing(true); }
          }}>Edit variant</button>}
        </div>
        <StockTable rows={detail.data!} onSelect={selectPosition} />
        {position && history && <div className="actions">
          <button className="secondary" onClick={() => props.navigate("/ledger?" + query({ branch: position.branchId, item: item.productId }))}>View branch ledger</button>
          {manage && position.low && <button className="secondary" onClick={() => props.navigate("/purchasing?" + query({
            branch: position.branchId, view: "reorder", product: item.productId,
          }))}>Replenish low stock</button>}
          {manage && position.low && props.session.branches.filter((branch) =>
            branch.active && (props.session.actor.owner || branch.roles.includes("counter"))).length > 1 &&
            <button className="secondary" onClick={() => props.navigate("/transfers?" + query({
              branch: position.branchId, draft: "yes", destination: position.branchId, product: item.productId,
            }))}>Draft transfer</button>}
        </div>}
      </section>
      {editing && <ProductForm props={props} item={item} close={() => { props.setDirty(false); setEditing(false); }} />}
      {position && manage && !editing && <StockControls props={props} item={position} correction={correction} />}
    </>}
  </>;

  return <>
    <input className="inventory-search" aria-label="Search item or code" type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={120} placeholder="Search item or code" />
    <div className="cats" role="group" aria-label="Stock filters">
      {[{id:"",name:"All branches"},...branches].map(b => <button key={b.id} aria-pressed={b.id === props.branchId}
        className={b.id === props.branchId ? "" : "secondary"} onClick={() => props.navigate("/inventory?"+query({...browse,branch:b.id}))}>{b.name}</button>)}
      <button className={low ? "" : "secondary"} aria-pressed={low} onClick={() => setLow(!low)}>Low stock only</button>
      <button className="secondary" onClick={() => setMatrix(!matrix)}>{matrix ? "Detailed balances" : "Stock matrix"}</button>
    </div>
    <RequestMessage error={list?.error} loading={!list} />
    {list?.data && (matrix ? <StockMatrix rows={list.data} low={low} select={selectPosition}
      transferIds={transferBranches.map(b => b.id)} transfer={row => props.navigate("/transfers?" + query({
        branch:row.branchId,destination:row.branchId,draft:"yes",product:row.productId,
      }))} /> : <StockTable rows={list.data.filter(row => !low || row.low)} onSelect={selectPosition} singleBranch={Boolean(props.branchId)} />)}
    <details className="inventory-tools" open={Boolean(category || editing)}><summary>Catalog controls</summary><div className="toolbar">
      <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}>
        <option value="">All categories</option>{categoryNames.map((name) => <option key={name}>{name}</option>)}
      </select></label>

      {props.session.actor.owner && !editing && <button onClick={() => setEditing(true)}>Add product</button>}
    </div>
    </details>
    {editing && <ProductForm props={props} item={null} close={() => { props.setDirty(false); setEditing(false); }} />}
  </>;
}

function StockMatrix({ rows, low, select, transferIds, transfer }: {
  rows:Stock[]; low:boolean; select:(row:Stock)=>void; transferIds:string[]; transfer:(row:Stock)=>void;
}) {
  const branches = new Map(rows.map(row => [row.branchId,row.branchName]));
  const groups = new Map<string,Map<string,Stock>>();
  for (const row of rows) {
    if (!groups.has(row.productId)) groups.set(row.productId,new Map());
    groups.get(row.productId)!.set(row.branchId,row);
  }
  const products = [...groups.values()].filter(group => !low || [...group.values()].some(row => row.low));
  if (!products.length) return <p className="notice">No stock positions match these filters.</p>;
  return <>
    <div className="table-region stock-matrix" role="region" aria-label="Available stock by branch" tabIndex={0}>
      <table><thead><tr><th>Item</th><th>Category</th>
        {[...branches].map(([id,name]) => <th key={id}>{name}</th>)}
        {branches.size > 1 && <th>Total</th>}<th>Reorder at</th>
      </tr></thead><tbody>{products.map(group => {
        const positions = [...group.values()];
        const item = positions[0]!;
        const thresholds = new Set(positions.map(row => row.reorderPoint));
        return <tr key={item.productId}>
          <th scope="row"><button className="link" onClick={() => select(item)}>{item.name}</button>
            <small>{item.sku} · {item.variant}</small></th><td>{item.category}</td>
          {[...branches.keys()].map(id => {
            const row = group.get(id);
            if (!row) return <td key={id}>—</td>;
            const plan = row.low && transferIds.length > 1 && transferIds.includes(id);
            return <td key={id}><button className={row.low ? "cell low" : "cell"}
              aria-label={row.branchName + " · " + row.available + " available · " + (plan ? "Plan a transfer" : "View stock details")}
              onClick={() => plan ? transfer(row) : select(row)}>{row.available}
              {row.low && <span>{row.available === 0 ? "Out" : "Low"}</span>}</button>
              {thresholds.size > 1 && <small>Reorder at {row.reorderPoint}</small>}</td>;
          })}
          {branches.size > 1 && <td className="mono">{positions.reduce((n,row) => n + row.available,0)}</td>}
          <td className="mono">{thresholds.size > 1 ? "Varies" : item.reorderPoint}</td>
        </tr>;
      })}</tbody></table>
    </div>
    <p className="muted">Quantities show available stock after reservations. {transferIds.length > 1 && "Select a low quantity at a managed branch to plan a transfer."}</p>
  </>;
}

function StockTable({ rows, onSelect, singleBranch = false }: { rows: Stock[]; onSelect: (row: Stock) => void; singleBranch?: boolean }) {
  if (!rows.length) return <p className="notice">No stock positions match these filters.</p>;
  return <>
    {singleBranch && <div className="stock-cards">{rows.map((row) => <article key={row.productId} className="panel record-card">
      <div className="record-header"><h2>{row.name}</h2><span className={row.low ? "badge low" : "badge"}>{row.low ? "Low stock" : "In stock"}</span></div>
      <p>{row.sku} · {row.branchName}{row.variant && ` · ${row.variant}`}</p>
      <dl className="profile-values">{[["On hand",row.onHand],["Reserved",row.reserved],["Available",row.available],["Reorder point",row.reorderPoint]].map(([label,value]) =>
        <div key={label}><dt>{label}</dt><dd>{values.format(Number(value))}</dd></div>)}</dl>
      <button className="link" onClick={() => onSelect(row)}>View stock details</button>
    </article>)}</div>}
    <div className={`table-region${singleBranch ? " branch-stock-table" : ""}`} role="region" aria-label="Stock by branch" tabIndex={0}>
    <table>
      <thead><tr><th scope="col">Product</th><th scope="col">Branch</th><th scope="col">On hand</th><th scope="col">Reserved</th><th scope="col">Available</th><th scope="col">Reorder point</th><th scope="col">Status</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.productId + row.branchId}>
        <th scope="row"><button className="link" onClick={() => onSelect(row)} aria-label={`View ${row.name} at ${row.branchName}`}>{row.name}</button>
          <small>{row.sku}{row.variant && ` · ${row.variant}`}</small></th>
        <td>{row.branchName}{!row.active && <small>Archived</small>}</td><td className="number">{values.format(row.onHand)}</td><td className="number">{values.format(row.reserved)}</td>
        <td className="number strong">{values.format(row.available)}</td><td className="number">{values.format(row.reorderPoint)}</td>
        <td><span className={row.low ? "badge low" : "badge"}>{row.low ? "Low stock" : "In stock"}</span></td>
      </tr>)}</tbody>
    </table>
    </div>
  </>;
}

export function Ledger(props: InventoryProps) {
  const [search, setSearch] = useState(props.params.get("search") ?? "");
  const [offset, setOffset] = useState(0);
  const item = props.params.get("item") || "";
  const list = useData<LedgerResult>("/ledger?" + query({
    branchId: props.branchId, productId: item, search, offset: String(offset),
  }), props.token, props.revision);
  return <>
    <div className="toolbar">
      <label>Search movement history<input type="search" value={search} maxLength={120} onChange={(event) => { setSearch(event.target.value); setOffset(0); }} placeholder="Item, movement, reason or reference" /></label>
      {item && <button className="secondary" onClick={() => props.navigate("/ledger?" + query({ branch: props.branchId }))}>Clear item filter</button>}
    </div>
    <RequestMessage error={list?.error} loading={!list} />
    {list?.data?.entries.length === 0 && <p className="notice">No movements match this view.</p>}
    {list?.data && list.data.entries.length > 0 && <>
      <div className="stock-cards">{list.data.entries.map((entry) => <article className="panel record-card" key={entry.id}>
        <h2>{entry.name}</h2><p>{entry.sku} · {entry.branchName}</p>
        <p><strong>{entry.delta > 0 ? "+" : ""}{entry.delta}</strong> · {movementNames[entry.kind] || entry.kind}</p>
        <p>{dates.format(new Date(entry.createdAt))} · {entry.actor}</p><p>{entry.reference} · {entry.reason}</p>
        {entry.correctsId && <p>Corrects {entry.correctsId}</p>}
        {props.session.branches.find(({ id }) => id === entry.branchId)?.active &&
          <button className="link" onClick={() => props.navigate("/inventory?" + query({
            branch: entry.branchId, item: entry.productId, position: entry.branchId, corrects: entry.id,
          }))}>Correct movement</button>}
      </article>)}</div>
      <div className="table-region branch-stock-table" role="region" aria-label="Stock movements" tabIndex={0}>
        <table><thead><tr><th scope="col">Item and branch</th><th scope="col">Movement</th><th scope="col">Units</th><th scope="col">Date and actor</th><th scope="col">Reference and reason</th><th scope="col">Action</th></tr></thead>
          <tbody>{list.data.entries.map((entry) => <tr key={entry.id}>
            <th scope="row">{entry.name}<small>{entry.sku} · {entry.branchName}</small></th>
            <td>{movementNames[entry.kind] || entry.kind}</td><td className="number">{entry.delta > 0 ? "+" : ""}{entry.delta}</td>
            <td>{dates.format(new Date(entry.createdAt))}<small>{entry.actor}</small></td>
            <td>{entry.reference}<small>{entry.reason}</small>{entry.correctsId && <small>Corrects {entry.correctsId}</small>}</td>
            <td>{props.session.branches.find(({ id }) => id === entry.branchId)?.active &&
              <button className="link" onClick={() => props.navigate("/inventory?" + query({ branch: entry.branchId, item: entry.productId, position: entry.branchId, corrects: entry.id }))}>Correct movement</button>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="actions pagination">
        <button className="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Previous</button>
        <button className="secondary" disabled={list.data.nextOffset === null} onClick={() => setOffset(list.data?.nextOffset ?? offset)}>Next</button>
      </div>
    </>}
  </>;
}
