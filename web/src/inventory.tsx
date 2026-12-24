import { Track } from "./charts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { categoryNames, stockRoles, query, useData, type Movement, type Stock } from "./api";
import { centavos, pesosInput } from "./counter-forms";
import { manilaTime, PageButtons } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type InventoryProps = ViewProps & { params: URLSearchParams };
type LedgerResult = { entries: Movement[]; nextOffset: number | null };
const values = new Intl.NumberFormat("en-PH");
const movementNames: Record<string, string> = {
  opening: "Opening", receipt: "Manual receipt", issue: "Manual issue", count: "Count correction",
  purchase_receipt: "Purchase receipt", transfer_dispatch: "Transfer dispatch", transfer_receipt: "Transfer receipt",
};

// Sales and pickups post as stock issues; the reason says which one it was.
const movementName = ({ kind, reason }: Movement) => kind === "issue" && /sale|checkout/i.test(reason) ? "Sale"
  : kind === "issue" && /pickup/i.test(reason) ? "Job pickup" : movementNames[kind] || kind;
const plainReference = (reference: string) => reference.replace(/^(SALE-|COUNT-)?([0-9a-f]{8})-[0-9a-f-]{27}$/i, (_, __, start: string) => "Ref " + start.toUpperCase());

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
      <h2>Adjust stock at {item.branchName}</h2>
      <p className="muted">On hand {values.format(item.onHand)}, reserved {values.format(item.reserved)}, available {values.format(item.available)}</p>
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

const unpriced = (row: Stock) => row.active && row.unitPrice === null;

function PriceForm({ props, item, children }: { props: ViewProps; item: Stock; children?: ReactNode }) {
  const mutation = useSave(props);
  return <form onSubmit={(event) => {
    event.preventDefault();
    void mutation.save(`/operations/${item.branchId}/prices`, "PUT", { productId: item.productId,
      unitPrice: centavos(new FormData(event.currentTarget).get("price")) }, `Price of ${item.name} at ${item.branchName} saved.`);
  }}>{children}
    <input {...pesosInput} key={String(item.unitPrice)} aria-label={`Price of ${item.name} at ${item.branchName} (PHP)`} min=".01" name="price" required
      defaultValue={item.unitPrice === null ? "" : item.unitPrice / 100} />
    <button className="secondary" disabled={mutation.busy} aria-label={`Save price of ${item.name} at ${item.branchName}`}>Save price</button>
    <RequestMessage error={mutation.error} />
  </form>;
}

function PriceList({ props, rows }: { props: ViewProps; rows: Stock[] }) {
  const [missing, setMissing] = useState(false);
  const [page, setPage] = useState(1);
  const active = rows.filter((row) => row.active);
  const count = active.filter(unpriced).length;
  const found = missing ? active.filter(unpriced) : active;
  const current = Math.min(page, Math.max(1, Math.ceil(found.length / 50)));
  return <>
    <label className="check"><input type="checkbox" checked={missing} onChange={(event) => { setMissing(event.target.checked); setPage(1); }} />Only items with no price ({values.format(count)})</label>
    {!found.length ? <p className="notice">{missing ? "Every item here has a price." : "No items match."}</p>
      : <section className="panel price-list" aria-label="Selling prices">{found.slice((current - 1) * 50, current * 50).map((row) =>
        <PriceForm key={row.productId + row.branchId} props={props} item={row}><div><b>{row.name}</b><small>{row.sku}{!props.branchId && ", " + row.branchName}</small></div></PriceForm>)}</section>}
    <PageButtons page={current} pageSize={50} total={found.length} onPage={setPage} />
  </>;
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
  const owner = props.session.actor.owner;
  const [pricing, setPricing] = useState(owner && props.params.get("view") === "prices");
  const branches = props.session.branches.filter(b => props.session.actor.owner || b.roles.some(role => stockRoles.includes(role)));
  const transferBranches = branches.filter(b => b.active && (props.session.actor.owner || b.roles.includes("counter")));
  const list = useData<Stock[]>(itemId ? null : "/inventory?" + filters, props.token, props.revision);
  const detail = useData<Stock[]>(itemId ? "/inventory?" + query({ productId: itemId }) : null, props.token, props.revision);
  const item = detail?.data?.[0];
  const position = detail?.data?.find((row) => row.branchId === positionId) ?? (positionId ? undefined : item);
  const roles = props.session.branches.find((branch) => branch.id === position?.branchId)?.roles || [];
  const manage = Boolean(position?.active && (props.session.actor.owner || roles.includes("counter")));
  const history = props.session.actor.owner || roles.includes("counter");
  const listed = list?.data;
  const missing = listed?.filter(unpriced).length ?? 0;
  useEffect(() => {
    if (!listed) return;
    const products = new Set(listed.map((row) => row.productId)).size;
    const short = listed.filter((row) => row.low).length;
    props.setSubtitle(`${values.format(products)} product${products === 1 ? "" : "s"}, ${values.format(short)} branch item${short === 1 ? "" : "s"} at or below reorder level`);
  }, [listed]);
  const browse = { branch: props.branchId, search, category, low: low ? "yes" : "", view: pricing ? "prices" : "" };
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
        <div className="record-header"><div><p className="eyebrow">{item.sku}{item.barcode && `, barcode ${item.barcode}`}</p><h2>{item.name}</h2>
          <p className="muted">{item.category}{item.variant && `, ${item.variant}`}</p></div>
          {props.session.actor.owner && !editing && <button className="secondary" onClick={() => {
            props.discard(() => { setEditing(true); });
          }}>Edit variant</button>}
        </div>
        <StockTable rows={detail.data!} onSelect={selectPosition} oneItem />
        {position && history && <div className="actions">
          <button className="secondary" onClick={() => props.navigate("/ledger?" + query({ branch: position.branchId, item: item.productId }))}>View stock history</button>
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
      {position?.active && owner && !editing && <section className="panel price-list item-price"><h2>Selling price at {position.branchName}</h2>
        {position.unitPrice === null && <p className="muted">This item cannot be sold here until it has a price.</p>}
        <PriceForm props={props} item={position} /></section>}
      {position && manage && !editing && <StockControls props={props} item={position} correction={correction} />}
    </>}
  </>;

  return <>
    <input className="inventory-search" aria-label="Search item or code" type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={120} placeholder="Search item or code" />
    <div className="cats" role="group" aria-label="Stock filters">
      {[{id:"",name:"All branches"},...branches].map(b => <button key={b.id} aria-pressed={b.id === props.branchId}
        className={b.id === props.branchId ? "" : "secondary"} onClick={() => props.navigate("/inventory?"+query({...browse,branch:b.id}))}>{b.name}</button>)}
      <button className={(low ? "" : "secondary ") + "push"} aria-pressed={low} onClick={() => setLow(!low)}>Low stock only</button>
      {owner && <button className={pricing ? "" : "secondary"} aria-pressed={pricing} onClick={() => setPricing(!pricing)}>Prices</button>}
    </div>
    {owner && !pricing && missing > 0 && <p className="notice">{missing === 1 ? "1 item has no price at a branch, so it cannot be sold there." : `${values.format(missing)} prices are missing. Items cannot be sold at a branch without one.`}{" "}
      <button className="link" onClick={() => setPricing(true)}>Set prices</button></p>}
    <RequestMessage error={list?.error} loading={!list} />
    {list?.data && (pricing ? <PriceList props={props} rows={list.data.filter((row) => !low || row.low)} /> : matrix ? <StockMatrix rows={list.data} low={low} select={selectPosition}
      transferIds={transferBranches.map(b => b.id)} transfer={row => props.navigate("/transfers?" + query({
        branch:row.branchId,destination:row.branchId,draft:"yes",product:row.productId,
      }))} /> : <StockTable rows={list.data.filter(row => !low || row.low)} onSelect={selectPosition} singleBranch={Boolean(props.branchId)} />)}
    <details className="inventory-tools" open={Boolean(category || editing)}><summary>Categories, detailed balances and products</summary><div className="toolbar">
      <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}>
        <option value="">All categories</option>{categoryNames.map((name) => <option key={name}>{name}</option>)}
      </select></label>
      <button className="secondary" onClick={() => setMatrix(!matrix)}>{matrix ? "Detailed balances" : "Stock matrix"}</button>
      {props.session.actor.owner && !editing && <button onClick={() => setEditing(true)}>Add product</button>}
    </div>
    </details>
    <button className="link" onClick={() => props.navigate("/ledger?" + query({ branch: props.branchId }))}>See all stock movements</button>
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
  const [sort, setSort] = useState<{ by: string; down: boolean }>({ by: "name", down: false });
  const [page, setPage] = useState(1);
  const products = [...groups.values()].filter(group => !low || [...group.values()].some(row => row.low));
  const total = (group: Map<string, Stock>) => [...group.values()].reduce((sum, row) => sum + row.available, 0);
  const first = (group: Map<string, Stock>) => [...group.values()][0]!;
  products.sort((a, b) => (sort.down ? -1 : 1) * (sort.by === "total" ? total(a) - total(b)
    : sort.by === "category" ? first(a).category.localeCompare(first(b).category) : sort.by === "name" ? first(a).name.localeCompare(first(b).name)
      : (a.get(sort.by)?.available ?? 0) - (b.get(sort.by)?.available ?? 0)));
  const size = 50;
  const current = Math.min(page, Math.max(1, Math.ceil(products.length / size)));
  const header = (by: string, label: string) => <th key={by} scope="col" aria-sort={sort.by === by ? sort.down ? "descending" : "ascending" : undefined}>
    <button className="sort" onClick={() => { setSort({ by, down: sort.by === by && !sort.down }); setPage(1); }}>{label}{sort.by === by && <span aria-hidden="true">{sort.down ? " ↓" : " ↑"}</span>}</button></th>;
  if (!products.length) return <p className="empty">{low ? "Nothing here is at or below its reorder level." : "No items match. Try another word, branch or category."}</p>;
  const single = branches.size === 1;
  // Each bar runs to four times its own reorder level, or further when there is more stock.
  const scale = (row: Stock) => Math.max(row.available, row.reorderPoint * 4, 1);
  return <>
    <label className="phone-sort">Sort by<select value={sort.by} onChange={(event) => { setSort({ by: event.target.value, down: false }); setPage(1); }}>
      <option value="name">Item name</option><option value="category">Category</option>
      {[...branches].map(([id, name]) => <option key={id} value={id}>Fewest at {name}</option>)}{!single && <option value="total">Fewest in total</option>}</select></label>
    <div className="table-region stock-matrix" role="region" aria-label="Available stock by branch" tabIndex={0}>
      <table><thead><tr>{header("name", "Item")}{header("category", "Category")}
        {[...branches].map(([id,name]) => header(id, name))}
        {single && <th scope="col">Level</th>}{!single && header("total", "Total")}<th scope="col">Reorder at</th>
      </tr></thead><tbody>{products.slice((current - 1) * size, current * size).map(group => {
        const positions = [...group.values()];
        const item = positions[0]!;
        const thresholds = new Set(positions.map(row => row.reorderPoint));
        return <tr key={item.productId}>
          <th scope="row"><button className="link" onClick={() => select(item)}>{item.name}</button>
            <small>{item.sku}{item.variant && ", " + item.variant}</small></th><td className="matrix-category">{item.category}</td>
          {[...branches.keys()].map(id => {
            const row = group.get(id);
            if (!row) return <td key={id} data-label={branches.get(id)}>—</td>;
            const plan = row.low && transferIds.length > 1 && transferIds.includes(id);
            return <td key={id} data-label={single ? "Available" : branches.get(id)}><button className={row.low ? "cell low" : "cell"}
              aria-label={row.branchName + ", " + row.available + " available. " + (plan ? "Plan a transfer" : "View stock details")}
              onClick={() => plan ? transfer(row) : select(row)}>{values.format(row.available)}
              {row.low && <span>{row.available === 0 ? "Out" : "Low"}</span>}</button>
              {thresholds.size > 1 && <small>Reorder at {row.reorderPoint}</small>}</td>;
          })}
          {single && <td className="level-cell"><Track value={item.available} max={scale(item)} marker={item.reorderPoint} tone={item.available <= 0 ? "late" : item.low ? "low" : undefined} /></td>}
          {!single && <td className="mono" data-label="Total">{values.format(positions.reduce((n,row) => n + row.available,0))}</td>}
          <td className="mono" data-label="Reorder at">{thresholds.size > 1 ? "Varies" : item.reorderPoint}</td>
        </tr>;
      })}</tbody></table>
    </div>
    <PageButtons page={current} pageSize={size} total={products.length} onPage={setPage} />
    <p className="muted">Items at or below their reorder level show Low or Out. {single && "Each bar has its own scale, and the mark is the reorder level. "}{transferIds.length > 1 && "Tap one to plan a transfer from the best-stocked branch. "}Stock reserved for job orders is not counted.</p>
  </>;
}

function StockTable({ rows, onSelect, singleBranch = false, oneItem = false }: { rows: Stock[]; onSelect: (row: Stock) => void; singleBranch?: boolean; oneItem?: boolean }) {
  if (!rows.length) return <p className="empty">No items match. Try another word, branch or category.</p>;
  return <>
    {singleBranch && <div className="stock-cards">{rows.map((row) => <article key={row.productId} className="panel record-card">
      <div className="record-header"><h2>{row.name}</h2><span className={row.low ? "badge low" : "badge"}>{row.low ? "Low stock" : "In stock"}</span></div>
      <p>{row.sku} at {row.branchName}{row.variant && `, ${row.variant}`}</p>
      <dl className="profile-values">{[["On hand",row.onHand],["Reserved",row.reserved],["Available",row.available],["Reorder point",row.reorderPoint]].map(([label,value]) =>
        <div key={label}><dt>{label}</dt><dd>{values.format(Number(value))}</dd></div>)}</dl>
      <button className="link" onClick={() => onSelect(row)}>View stock details</button>
    </article>)}</div>}
    <div className={`table-region${singleBranch ? " branch-stock-table" : ""}`} role="region" aria-label="Stock by branch" tabIndex={0}>
    <table className={oneItem ? "fold-table plain" : undefined}>
      <thead><tr>{!oneItem && <th scope="col">Product</th>}<th scope="col">Branch</th><th scope="col" className="number">On hand</th><th scope="col" className="number">Reserved</th><th scope="col" className="number">Available</th><th scope="col" className="number">Reorder point</th><th scope="col">Status</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.productId + row.branchId}>
        <th scope="row"><button className="link" onClick={() => onSelect(row)} aria-label={`View ${row.name} at ${row.branchName}`}>{oneItem ? row.branchName : row.name}</button>
          {oneItem ? !row.active && <small>Archived</small> : <small>{row.sku}{row.variant && `, ${row.variant}`}</small>}</th>
        {!oneItem && <td>{row.branchName}{!row.active && <small>Archived</small>}</td>}<td className="number" data-label="On hand">{values.format(row.onHand)}</td><td className="number" data-label="Reserved">{values.format(row.reserved)}</td>
        <td className="number strong" data-label="Available">{values.format(row.available)}</td><td className="number" data-label="Reorder point">{values.format(row.reorderPoint)}</td>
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
    <button className="link back-search" onClick={() => props.navigate("/inventory?" + query({ branch: props.branchId, item, position: item && props.branchId }))}>{item ? "Back to item" : "Back to inventory"}</button>
    <div className="toolbar">
      <label>Search movement history<input type="search" value={search} maxLength={120} onChange={(event) => { setSearch(event.target.value); setOffset(0); }} placeholder="Item, movement, reason or reference" /></label>
      {item && <button className="secondary" onClick={() => props.navigate("/ledger?" + query({ branch: props.branchId }))}>Clear item filter</button>}
    </div>
    <RequestMessage error={list?.error} loading={!list} />
    {list?.data?.entries.length === 0 && <p className="empty">No movements match. Try another word.</p>}
    {list?.data && list.data.entries.length > 0 && <>
      <div className="stock-cards">{list.data.entries.map((entry) => <article className="panel record-card" key={entry.id}>
        <h2>{entry.name}</h2><p>{entry.sku}, {entry.branchName}</p>
        <p><strong>{entry.delta > 0 ? "+" : ""}{entry.delta}</strong> {movementName(entry)}</p>
        <p>{manilaTime(entry.createdAt)}, {entry.actor}</p><p>{[plainReference(entry.reference), entry.reason].filter(Boolean).join(", ")}</p>
        {entry.correctsId && <p>Corrects an earlier movement</p>}
        {props.session.branches.find(({ id }) => id === entry.branchId)?.active &&
          <button className="link" onClick={() => props.navigate("/inventory?" + query({
            branch: entry.branchId, item: entry.productId, position: entry.branchId, corrects: entry.id,
          }))}>Correct movement</button>}
      </article>)}</div>
      <div className="table-region branch-stock-table" role="region" aria-label="Stock movements" tabIndex={0}>
        <table><thead><tr><th scope="col">Item and branch</th><th scope="col">Movement</th><th scope="col" className="number">Units</th><th scope="col">Date and person</th><th scope="col">Reference and reason</th><th scope="col">Action</th></tr></thead>
          <tbody>{list.data.entries.map((entry) => <tr key={entry.id}>
            <th scope="row">{entry.name}<small>{entry.sku} at {entry.branchName}</small></th>
            <td>{movementName(entry)}</td><td className="number">{entry.delta > 0 ? "+" : ""}{entry.delta}</td>
            <td>{manilaTime(entry.createdAt)}<small>{entry.actor}</small></td>
            <td>{plainReference(entry.reference)}<small>{entry.reason}</small>{entry.correctsId && <small>Corrects an earlier movement</small>}</td>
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
