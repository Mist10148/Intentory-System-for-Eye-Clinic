import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { addedTax, lineTax, noTax, taxLabel, type TaxRate } from "../../src/api/ops/tax";
import { api, categoryNames, useData, write } from "./api";
import { ProductIcon } from "./brand";
import { findPatients, patientName, shortDate, type Patient, type PatientSummary } from "./clinical-patients";
import { centavos, ChooseBranch, counterPath, counterRoute, manilaToday, PatientPicker, pesosInput, tenderNames,
  type HandoffChoice, type PatientChoice, type Tender } from "./counter-forms";
import { eligibleScope, readScope, unsentUnits, type CatalogItem, type Shift } from "./offline-store";
import { enqueue, operationsPath, Setup, useEnrollment, type OperationView } from "./operations";
import { money, timestamp } from "./procurement";
import { RequestMessage, useSave } from "./workspace";

type Product = CatalogItem & { elsewhere?: { branch: string; available: number } | null };
type Line = { product: Product; quantity: number; reserved?: boolean };
type Discount = "none" | "senior" | "pwd" | "referral";
type Terms = "full" | "half" | "custom" | "bill";
const offlineBlock = "You are offline. A sale with a customer, made-to-order item, discount, company account, card or e-wallet has to wait for the connection. The cart stays here.";
type CheckoutView = { checkoutEnabled: boolean; offlineEnabled: boolean; shift: Shift | null; products: Product[]; tax: TaxRate };
type Totals = { subtotal: number; discount: number; tax: number; rate: TaxRate; total: number; readyTotal: number };
type Settings = {
  enabled: boolean;
  policy: { statutoryBasisPoints: number; eligibleCategories: string[]; referralCentavos: number };
  accounts: { id: string; kind: "company" | "hmo"; name: string }[];
  tax: TaxRate; nextTax: (TaxRate & { from: string }) | null; lastJob: { lab: string; supplier: string } | null;
};
export type { Settings as CounterSettings };

const inAWeek = () => {
  const day = new Date(manilaToday() + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + 7);
  return day.toISOString().slice(0, 10);
};
const sphere = (patient: Patient, eye: string) => patient.prescription?.snapshot[`new${eye}Sphere`] || "—";

function CustomerCard({ props, base, patient, loading, error, locked, disabled, onChoose }: {
  props: OperationView; base: string; patient?: Patient; loading: boolean; error?: string; locked: boolean; disabled: boolean;
  onChoose: (id: string) => void;
}) {
  const [term, setTerm] = useState("");
  const [found, setFound] = useState<{ rows: PatientSummary[]; total: number }>();
  const [problem, setProblem] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setFound(undefined); setProblem("");
    if (term.trim().length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => findPatients(base, props.token, term.trim(), 1, controller.signal).then(
      ({ rows, total }) => { if (!controller.signal.aborted) setFound({ rows: rows.slice(0, 6), total }); },
      (failure: Error) => { if (!controller.signal.aborted) setProblem(failure.message); }), 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term, base, props.token]);
  const online = props.sync.connection === "online";
  const rx = patient?.prescription;
  const searching = open || !patient;
  return <section className="panel sale-customer" aria-label="Customer">
    <div className="sale-person"><span className="avatar" aria-hidden="true">{patient ? patient.firstName[0]! + patient.lastName[0]! : "–"}</span>
      <div><strong>{patient ? patientName(patient) : loading ? "Loading customer…" : "Walk-in customer"}</strong>
        <small>{patient ? `${patient.patientNumber}, ` : ""}{!patient ? "No patient record on this sale"
          : rx ? `Rx ${shortDate(rx.issuedOn)}: OD ${sphere(patient, "OD")}, OS ${sphere(patient, "OS")}` : "No prescription on file"}</small></div></div>
    {!locked && (searching ? <div className="sale-find">
      <input type="search" aria-label="Find a customer" placeholder={online ? "Find a customer" : "Connect to find a customer"} value={term}
        disabled={!online || disabled} onChange={(event) => setTerm(event.target.value)} />
      {patient && <button type="button" className="link" onClick={() => { setOpen(false); setTerm(""); }}>Keep {patient.firstName}</button>}
    </div> : <div className="sale-find">
      <button type="button" className="secondary" disabled={disabled} onClick={() => setOpen(true)}>Change</button>
      <button type="button" className="link" disabled={disabled} onClick={() => onChoose("")}>Walk-in</button></div>)}
    {searching && !locked && (found || problem) && <div className="sale-matches" role="status">
      {problem && <p className="notice error">{problem}</p>}
      {found?.total === 0 && <p className="muted">No matching patients at this branch.</p>}
      {found?.rows.map((row) => <button key={row.id} type="button" className="secondary" onClick={() => { setOpen(false); setTerm(""); onChoose(row.id); }}>
        <strong>{patientName(row)}</strong><small>{[row.patientNumber, row.mobile].filter(Boolean).join(", ")}</small></button>)}
      {found && found.total > 6 && <p className="muted">{found.total - 6} more match. Add a first name, phone or ID to narrow it down.</p>}
    </div>}
    {error && <p className="notice error full" role="alert">{error}</p>}
  </section>;
}

type Sent = { id: string; patientId: string; patientName: string; patientNumber: string; createdAt: string };
function SentPrescriptions({ props, base, onChoose }: { props: OperationView; base: string; onChoose?: (id: string) => void }) {
  const list = useData<{ rows: Sent[]; total: number }>(base + "/handoffs", props.token, props.revision);
  const [all, setAll] = useState(false);
  if (list?.error) return <RequestMessage error={list.error} />;
  if (!list?.data?.total) return null;
  const { rows, total } = list.data;
  return <section className="panel sent-list" aria-label="Sent by the optometrist"><h2>Sent by the optometrist</h2>
    <ul>{rows.slice(0, all ? rows.length : 3).map((row) => <li key={row.id}>
      <span><strong>{row.patientName}</strong><small>{row.patientNumber}, {timestamp(row.createdAt)}</small></span>
      <button type="button" className="link" aria-label={"Job without a sale for " + row.patientName}
        onClick={() => props.navigate(counterRoute("/jobs", props.branchId, { new: "1", handoff: row.id }))}>Job without a sale</button>
      {onChoose && <button type="button" className="secondary" aria-label={"Start sale for " + row.patientName} onClick={() => onChoose(row.patientId)}>Start sale</button>}
    </li>)}</ul>
    {!all && rows.length > 3 && <button type="button" className="link" onClick={() => setAll(true)}>Show all {total}</button>}
  </section>;
}

export function Checkout(props: OperationView & { handoffId?: string; patientId?: string }) {
  const online = props.sync.connection === "online";
  const base = operationsPath(props);
  const clinical = "/clinical/" + props.branchId;
  const counter = counterPath(props.branchId);
  const data = useData<CheckoutView>(props.branchId && online ? base + "/checkout" : null, props.token, props.revision);
  const [lastCheckout, setLastCheckout] = useState<CheckoutView>();
  const settings = useData<Settings>(online && props.branchId ? counter + "/settings" : null, props.token, props.revision);
  const enrolled = useEnrollment(props);
  const mutation = useSave(props);
  const [cart, setCart] = useState<Record<string, Line>>({});
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [scanned, setScanned] = useState("");
  const [customerId, setCustomerId] = useState(props.patientId ?? "");
  const [discount, setDiscount] = useState<Discount>("none");
  const [referrer, setReferrer] = useState<PatientChoice | null>(null);
  const [accountId, setAccountId] = useState("");
  const [terms, setTerms] = useState<Terms>("full");
  const [custom, setCustom] = useState("");
  const [tender, setTender] = useState<Tender>("cash");
  const [cash, setCash] = useState("");
  const [quoted, setQuoted] = useState<{ key: string; quote?: Totals; error?: string }>();
  const [error, setError] = useState("");
  const [productError, setProductError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ message: string; saleId?: string; lines: Line[]; totals: Totals; due: number }>();
  const [reviewing, setReviewing] = useState(false);
  const [allProducts, setAllProducts] = useState(false);
  const scan = useRef<HTMLInputElement>(null);
  const summary = useRef<HTMLHeadingElement>(null);
  const running = useRef(false);
  const retry = useRef<(() => void) | undefined>(undefined);
  const branch = props.session.branches.find((row) => row.id === props.branchId);

  const handoff = useData<HandoffChoice>(props.handoffId && online ? `${clinical}/handoffs/${props.handoffId}` : null, props.token, props.revision);
  const person = handoff?.data?.patientId ?? customerId;
  const record = useData<Patient & { handoffId: string | null }>(person && online ? `${clinical}/patients/${person}` : null, props.token, props.revision);
  const [lastPatient, setLastPatient] = useState<Patient & { handoffId: string | null }>();
  useEffect(() => { if (data?.data) setLastCheckout(data.data); }, [data]);
  useEffect(() => { if (record?.data) setLastPatient(record.data); }, [record]);
  useEffect(() => { if (branch) props.setSubtitle(`${branch.name}, cashier ${props.session.actor.name}`); }, [branch?.name, props.session.actor.name]);
  const patient = lastPatient?.id === person ? lastPatient : record?.data;

  const checkout = data?.data ?? lastCheckout;
  const unsent = unsentUnits(props.sync.entries, props.branchId);
  // Stock this device already sold but has not posted is no longer available here.
  const products: Product[] = ((online ? checkout?.products : enrolled.scope?.products ?? checkout?.products) ?? [])
    .map((product: Product) => unsent.has(product.id) ? { ...product, onHand: product.onHand - unsent.get(product.id)! } : product);
  const shift = online && checkout ? checkout.shift : enrolled.scope?.shift ?? null;
  const rate = (online ? checkout?.tax : enrolled.scope?.tax) ?? noTax;
  const handoffId = props.handoffId ? handoff?.data?.valid ? props.handoffId : null : patient?.handoffId ?? null;
  const fresh = new Map(products.map((product) => [product.id, product]));

  // Lenses for a customer with a current prescription, and the frame sold with them, are made to order unless staff say otherwise.
  const stored = Object.values(cart);
  const making = Boolean(online && settings?.data?.enabled && handoffId && stored.some((line) => line.product.category === "Lenses" && line.reserved !== false));
  const lines = done?.lines ?? stored.map((line) => ({ ...line, product: fresh.get(line.product.id) ?? line.product,
    reserved: line.reserved ?? (making && ["Lenses", "Frames"].includes(line.product.category ?? "")) }));
  const repriced = done ? [] : lines.filter((line) => line.product.unitPrice !== cart[line.product.id]?.product.unitPrice);
  const isJob = lines.some((line) => line.reserved);
  const account = settings?.data?.accounts.find((row) => row.id === accountId);
  const connected = Boolean(online && settings?.data?.enabled && (person || isJob || account || discount !== "none" || tender !== "cash"));
  // Offline, only a plain cash sale can be saved. Anything else would lose the customer, discount or payment details.
  const needsConnection = !online && Boolean(person || isJob || account || discount !== "none" || tender !== "cash");
  const units = lines.reduce((sum, line) => sum + line.quantity, 0);

  const sums = lines.map((line) => ({ ...line, net: line.quantity * (line.product.unitPrice ?? 0) }));
  const subtotal = sums.reduce((sum, line) => sum + line.net, 0);
  const tax = sums.reduce((sum, line) => sum + lineTax(line.net, rate), 0);
  const estimate: Totals = { subtotal, discount: 0, tax, rate, total: subtotal + addedTax(tax, rate),
    readyTotal: sums.filter((line) => !line.reserved).reduce((sum, line) => sum + line.net + addedTax(lineTax(line.net, rate), rate), 0) };
  const basket = {
    patientId: person || null, handoffId: isJob || props.handoffId ? handoffId : null, discount, referralPatientId: discount === "referral" ? referrer?.id ?? null : null,
    lines: lines.map(({ product, quantity, reserved }) => ({ productId: product.id, quantity, reserved: Boolean(reserved), unitPrice: product.unitPrice ?? 0 })),
  };
  const key = JSON.stringify([basket, rate]);
  const waitingReferrer = discount === "referral" && !referrer;
  const wantsQuote = connected && lines.length > 0 && !done && !mutation.uncertain && !waitingReferrer && Boolean(!person || patient);
  useEffect(() => {
    if (!wantsQuote || quoted?.key === key && quoted.quote) return;
    let alive = true;
    const timer = window.setTimeout(() => api<Totals>(counter + "/quote", props.token, write("POST", basket)).then(
      (quote) => { if (alive) setQuoted({ key, quote }); },
      (problem: Error) => { if (alive) setQuoted({ key, error: problem.message }); }), 200);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [wantsQuote, key, counter, props.token, props.revision]);
  const quote = quoted?.key === key ? quoted.quote : undefined;
  const totals = done?.totals ?? (connected ? quote ?? estimate : estimate);

  const plan: Terms = !isJob && !account ? "full" : terms === "bill" && !account || terms === "half" && !isJob ? "full" : terms;
  const minimum = !account && isJob ? totals.readyTotal + Number(totals.total > totals.readyTotal) : 0;
  const due = done?.due ?? (plan === "bill" ? 0 : plan === "half" ? totals.readyTotal + Math.ceil((totals.total - totals.readyTotal) / 2)
    : plan === "custom" ? centavos(custom) : totals.total);
  const received = cash.trim() ? centavos(cash) : due;
  const frozen = busy || mutation.busy || mutation.uncertain || Boolean(done);

  if (!props.branchId) return <ChooseBranch props={props} title="Which branch is this sale for?" route="/checkout" />;

  function setQuantity(product: Product, amount: number, report = setError) {
    if (frozen) return false;
    const current = fresh.get(product.id);
    const free = current ? current.onHand - current.reserved : 0;
    if (amount && amount > free) { report(`Only ${free} of ${product.name} available at this branch.`); setScanned(""); return false; }
    setError(""); setProductError("");
    setCart((before) => {
      const next = { ...before };
      if (amount > 0) next[product.id] = { product: current ?? product, quantity: amount, reserved: before[product.id]?.reserved };
      else delete next[product.id];
      return next;
    });
    props.setDirty(true);
    return true;
  }
  const add = (product: Product) => { if (setQuantity(product, (cart[product.id]?.quantity ?? 0) + 1, setProductError)) { setScanned(`Added ${product.name}.`); return true; } return false; };
  function choose(id: string) { setCustomerId(id); setDiscount("none"); setReferrer(null); }
  function restart() {
    setCart({}); setCustomerId(""); setDiscount("none"); setReferrer(null); setAccountId(""); setTerms("full"); setCustom(""); setTender("cash");
    setCash(""); setError(""); setProductError(""); setScanned(""); setQuoted(undefined); setReviewing(false); setDone(undefined); props.setDirty(false);
    if (props.handoffId || props.patientId) props.navigate(counterRoute("/checkout", props.branchId));
    else scan.current?.focus();
  }
  function finish(message: string, saleId?: string) {
    const change = tender === "cash" && received > due ? ` Change ${money(received - due)}.` : "";
    setDone({ message: message + change, saleId, lines, totals, due });
  }

  async function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current || frozen || !shift || !lines.length) return;
    setError("");
    if (props.sync.connection === "sign-in") { setError("Sign in again before taking payment."); return; }
    if (needsConnection) { setError(offlineBlock); return; }
    if (tender === "cash" && received < due) { setError("Cash received must cover the amount due."); return; }
    if (connected) {
      if (!quote) return;
      if (due < minimum || due > quote.total || plan === "custom" && due <= 0) {
        setError(due > quote.total ? "The payment is more than the total." : `Take at least ${money(Math.max(minimum, 1))} now.`); return;
      }
      const form = new FormData(event.currentTarget);
      const read = (name: string) => String(form.get(name) ?? "").trim();
      const job = isJob ? { lab: read("lab"), supplier: read("supplier"), instructions: read("instructions"), promisedOn: read("promisedOn") } : null;
      const payload = { ...basket, shiftId: shift.id, expectedTotal: quote.total, job, accountId: account?.id ?? null,
        payment: { tender, amount: due, received: tender === "cash" ? received : 0, reference: tender === "cash" ? "" : read("paymentReference") },
        guaranteeReference: read("guaranteeReference"), externalReference: read("externalReference") };
      const post = () => void mutation.post<{ id: string; job: { reference: string } | null; balance: number }>(counter + "/sales", payload, "Sale recorded.", (sale) => {
        finish([
          sale.job ? `Job order ${sale.job.reference} created, promised ${shortDate(job!.promisedOn)}.` : "",
          due === 0 ? `${money(sale.balance)} billed to ${account!.name}.`
            : sale.balance > 0 ? `Paid ${money(due)} by ${tenderNames[tender].toLowerCase()}, balance ${money(sale.balance)} ${account ? "billed to " + account.name : "due at pickup"}.`
              : `Paid ${money(due)} in full by ${tenderNames[tender].toLowerCase()}.`,
        ].filter(Boolean).join(" "), sale.id);
      });
      retry.current = post;
      post();
      return;
    }
    // Walk-in cash. A prepared device saves the sale first, so it survives a lost connection.
    if (basket.lines.some((line) => line.unitPrice < 1)) { setError("Refresh the branch price before completing this sale."); return; }
    const grant = eligibleScope(enrolled.scope);
    if (!online && !grant) { setError("This device is not prepared for offline sales. Reconnect to finish."); return; }
    const payload = { shiftId: shift.id, cash: received, leaseId: grant?.id ?? null, deviceId: grant?.deviceId ?? null,
      lines: basket.lines.map(({ productId, quantity, unitPrice }) => ({ productId, quantity, unitPrice })), ...(rate.basisPoints ? { tax: rate } : {}) };
    if (!grant) {
      const post = () => void mutation.post<{ id: string }>(base + "/sales", payload, "Sale recorded.", ({ id }) => finish(`Paid ${money(due)} in full by cash.`, id));
      retry.current = post;
      post();
      return;
    }
    running.current = true; setBusy(true);
    try {
      if (!online) {
        const latest = eligibleScope(await readScope(grant.key));
        if (latest?.id !== grant.id || latest.shift?.id !== shift.id) { setError("The prepared shift changed. Reconnect and check the shift before taking cash."); return; }
      }
      await enqueue(props, `Cash sale, ${money(totals.total)}`, payload, [
        ...lines.map(({ product, quantity }) => `${product.sku}, ${quantity} × ${money(product.unitPrice ?? 0)}`),
        ...(totals.tax ? [`${taxLabel(rate)} ${money(totals.tax)}`] : []),
        `Cash recorded ${money(received)}, change ${money(received - totals.total)}`,
      ]);
      finish(`${money(due)} cash. The sale is on this device and posts to the branch by itself. Check it in the sync queue.`);
    } catch { setError("This sale could not be saved on the device. Keep the cart and retry."); }
    finally { running.current = false; setBusy(false); }
  }

  const term = search.trim().toLowerCase();
  const matches = products.filter((item) => (!category || item.category === category) && `${item.name} ${item.sku} ${item.barcode ?? ""}`.toLowerCase().includes(term));
  const policy = settings?.data?.policy;
  const eligible = patient?.discountEligibility;
  const referral = Boolean(person && (policy?.referralCentavos ?? 0) > 0);
  const statutory = Boolean(eligible && (policy?.statutoryBasisPoints ?? 0) > 0);
  const extras = online && settings?.data?.enabled;
  const lensNeedsRx = lines.some((line) => line.product.category === "Lenses") && !handoffId;

  return <>
    <RequestMessage error={data?.error} loading={online && !data && !lastCheckout} />
    {!online && enrolled.scope && shift && <p className="notice">Using branch snapshot from {timestamp(enrolled.scope.capturedAt)}. Stock is checked when the sale syncs.</p>}
    {needsConnection && lines.length > 0 && !done && <p className="notice error" role="alert">{offlineBlock}</p>}
    {props.sync.connection === "offline" && !shift && <p className="notice">Reconnect and prepare this device with an open cash shift before accepting cash.</p>}
    {checkout && !checkout.checkoutEnabled && <p className="notice">Cash checkout is awaiting clinic activation.</p>}
    {checkout?.checkoutEnabled && online && !shift && <section className="panel"><h2>Open a shift to start selling</h2>
      <p className="muted">Payments are counted against your open shift.</p>
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={mutation.busy} onClick={() => void mutation.save(base + "/shifts", "POST", undefined, "Cash shift opened.")}>Open cash shift</button></div></section>}
    {online && checkout && !shift && <SentPrescriptions props={props} base={clinical} />}
    {shift && (checkout?.checkoutEnabled || !online) && <div className="checkout-layout" data-step={reviewing ? "review" : undefined}>
      <div className="sale-main">
        <CustomerCard props={props} base={clinical} patient={patient} loading={Boolean(person && !patient && !record?.error)} disabled={frozen} locked={Boolean(props.handoffId)}
          error={record?.error ?? handoff?.error ?? (handoff?.data && !handoff.data.valid ? "This prescription is no longer current. Ask the optometrist to send a new one." : undefined)}
          onChoose={choose} />
        {online && !person && !props.handoffId && !frozen && !done && <SentPrescriptions props={props} base={clinical} onChoose={choose} />}
        <section className="panel">
          <h2>Products</h2>
          <form onSubmit={(event) => {
            event.preventDefault();
            if (!term) return;
            const exact = products.filter((item) => term === item.sku.toLowerCase() || term === item.barcode?.toLowerCase());
            if (exact.length === 1) { if (add(exact[0]!)) setSearch(""); }
            else { setScanned(""); setProductError(exact.length ? "More than one item has this code. Choose the item below." : "No item has this code. Check the label or search by name."); }
            scan.current?.focus(); scan.current?.select();
          }}><input className="sale-scan" aria-label="Scan or type an item code" placeholder="Scan or type an item code, then press Enter" ref={scan} type="search"
            value={search} autoComplete="off" onChange={(event) => { setSearch(event.target.value); setScanned(""); setProductError(""); }} /></form>
          {(scanned || productError) && <p className={"sale-banner" + (productError ? " bad" : "")} role={productError ? "alert" : "status"}>{productError || scanned}</p>}
          <div className="cats" role="group" aria-label="Category">{["", ...categoryNames].map((name) =>
            <button key={name} type="button" className={category === name ? "" : "secondary"} aria-pressed={category === name} onClick={() => setCategory(name)}>{name || "All"}</button>)}</div>
          {matches.length === 0 && <p className="muted">No products match. Try another word or category.</p>}
          <ul className="sale-products" data-short={!term && !category && !allProducts ? true : undefined}>{matches.slice(0, 80).map((item) => {
            const free = item.onHand - item.reserved;
            const inCart = cart[item.id]?.quantity ?? 0;
            return <li key={item.id} data-chosen={inCart > 0 || undefined}><span className="sale-icon"><ProductIcon category={item.category ?? ""} /></span>
              <span className="sale-name">{item.name}<small>{item.sku}, {free > 0 ? free + " in stock"
                : item.elsewhere ? `Out here, ${item.elsewhere.available} at ${item.elsewhere.branch}` : "Out of stock"}</small></span>
              <strong>{money(item.unitPrice ?? 0)}</strong>
              <span className="sale-add">{inCart > 0 && !done && <><button type="button" className="secondary" aria-label={"Remove one " + item.sku} disabled={frozen}
                onClick={(event) => {
                  if (inCart === 1) event.currentTarget.parentElement?.querySelector<HTMLElement>("button:last-child")?.focus();
                  setScanned(""); setQuantity(item, inCart - 1, setProductError); }}>−</button><b aria-label={inCart + " in this order"}>{inCart}</b></>}
                <button key="add" type="button" className="secondary" aria-label={"Add " + item.sku} disabled={frozen || free <= inCart} onClick={() => add(item)}>{inCart > 0 && !done ? "+" : "Add"}</button></span></li>;
          })}</ul>
          {!term && !category && !allProducts && matches.length > 8 && <button type="button" className="secondary show-products" onClick={() => setAllProducts(true)}>Show all {matches.length} products</button>}
          {matches.length > 80 && <p className="muted">Showing 80 of {matches.length}. Search or pick a category to see the rest.</p>}
        </section>
      </div>
      <section className="panel cart-pane" aria-label="Order summary">
        <h2 tabIndex={-1} ref={summary}>Order summary</h2>{units > 0 && <span className="count" aria-hidden="true">{units}</span>}
        {lines.length === 0 && <p className="muted">The order is empty. Add a product from the list.</p>}
        {lines.map(({ product, quantity, reserved }) => <div className="cart-line" key={product.id}>
          <div>{product.name}<small>{money(product.unitPrice ?? 0)} each{repriced.some((line) => line.product.id === product.id) && ", price updated"}</small>
            {extras && person && ["Lenses", "Frames"].includes(product.category ?? "") && !done && (product.category !== "Lenses" || handoffId) && <label className="check">
              <input type="checkbox" checked={Boolean(reserved)} disabled={frozen} onChange={(event) => { const next = event.target.checked;
                setCart((before) => ({ ...before, [product.id]: { ...before[product.id]!, reserved: next } })); }} />Make to order</label>}</div>
          <div className="stepper"><button type="button" className="secondary" aria-label={"Remove one " + product.name} disabled={frozen} onClick={() => setQuantity(product, quantity - 1)}>−</button>
            <input aria-label={"Units, " + product.sku} inputMode="numeric" value={quantity} disabled={frozen} onChange={(event) => {
              const next = Number(event.target.value); if (Number.isInteger(next) && next > 0 && next <= 999999) setQuantity(product, next); }} />
            <button type="button" className="secondary" aria-label={"Add one " + product.name} disabled={frozen} onClick={() => setQuantity(product, quantity + 1)}>+</button></div>
        </div>)}
        {extras && lensNeedsRx && !done && <p className="muted sale-hint">{person ? "This customer has no current prescription at this branch. The lenses will be sold as they are."
          : "To make these lenses to order, choose a customer with a current prescription."}</p>}
        <dl className="sale-totals">
          <div><dt>Subtotal</dt><dd>{money(totals.subtotal)}</dd></div>
          {totals.discount > 0 && <div><dt>{discount === "referral" ? "Referral" : discount === "pwd" ? "PWD" : "Senior"} discount</dt><dd>−{money(totals.discount)}</dd></div>}
          {totals.rate.basisPoints > 0 && <div><dt>{taxLabel(totals.rate)}</dt><dd>{money(totals.tax)}</dd></div>}
          <div className="grand"><dt>Total</dt><dd>{money(totals.total)}</dd></div>
        </dl>
        <form onChange={() => props.setDirty(true)} onSubmit={(event) => void complete(event)}>
          <fieldset disabled={frozen}><legend className="sr-only">Payment</legend>
            {isJob && !done && <div className="form-grid">
              <div className="field"><label htmlFor="sale-lab">Lab</label><input id="sale-lab" name="lab" required maxLength={120} defaultValue={settings?.data?.lastJob?.lab} /></div>
              <div className="field"><label htmlFor="sale-promised">Promised date</label><input id="sale-promised" name="promisedOn" type="date" required min={manilaToday()} defaultValue={inAWeek()} /></div></div>}
            {(isJob || account) && <div className="field"><span className="field-label" id="sale-terms">Payment terms</span>
              <div className="segmented" role="group" aria-labelledby="sale-terms">{([["full", "Pay in full"], ...(isJob ? [["half", "50% deposit"]] : []), ["custom", "Other"], ...(account ? [["bill", "Bill all"]] : [])] as [Terms, string][])
                .map(([value, label]) => <button key={value} type="button" aria-pressed={plan === value} onClick={() => setTerms(value)}>{label}</button>)}</div></div>}
            {plan === "custom" && !done && <div className="field"><label htmlFor="sale-custom">Pay now (₱)</label><input id="sale-custom" {...pesosInput} required value={custom} onChange={(event) => setCustom(event.target.value)} /></div>}
            <div className="field"><span className="field-label" id="sale-method">Payment method</span>
              <div className="segmented" role="group" aria-labelledby="sale-method">{(["cash", "card", "ewallet"] as const).map((method) =>
                <button key={method} type="button" aria-pressed={tender === method} disabled={method !== "cash" && !extras} onClick={() => setTender(method)}>{tenderNames[method]}</button>)}</div></div>
            {due > 0 && !done && (tender === "cash"
              ? <div className="field"><label htmlFor="sale-cash">Cash received (PHP)</label><input id="sale-cash" {...pesosInput} placeholder={`Exact amount, ${money(due)}`} value={cash}
                onChange={(event) => setCash(event.target.value)} />{received > due && <small role="status">Change {money(received - due)}</small>}</div>
              : <div className="field"><label htmlFor="sale-reference">Payment reference</label><input id="sale-reference" name="paymentReference" required maxLength={80} autoComplete="off"
                placeholder="From the card terminal or e-wallet" /></div>)}
            {extras && !done && <details className="more-fields"><summary>Discount, billing and notes</summary><div className="form-grid">
              <label>Discount<select value={discount} onChange={(event) => setDiscount(event.target.value as Discount)}><option value="none">None</option>
                {statutory && <option value={eligible!}>{eligible === "pwd" ? "PWD" : "Senior"} discount</option>}{referral && <option value="referral">Referral discount</option>}</select>
                {!statutory && !referral && <small>{person ? "No discount applies to this customer." : "Choose a customer to apply a discount."}</small>}</label>
              <label>Bill to<select value={accountId} disabled={!person} onChange={(event) => { setAccountId(event.target.value); setTerms("full"); }}><option value="">Customer</option>
                {settings?.data?.accounts.map((row) => <option key={row.id} value={row.id}>{row.name} ({row.kind === "hmo" ? "HMO" : "company"})</option>)}</select></label>
              {account && <label>Guarantee letter number<input name="guaranteeReference" required maxLength={80} /></label>}
              {isJob && <><label>Supplier<input name="supplier" maxLength={120} defaultValue={settings?.data?.lastJob?.supplier} /></label>
                <label>Lab instructions<textarea name="instructions" rows={2} maxLength={500} /></label></>}
              <label>Other document number<input name="externalReference" maxLength={80} /></label>
            </div></details>}
          </fieldset>
          <div className="due-now">Due now<strong>{money(due)}</strong><small>{totals.total - due > 0 ? `${account ? "Billed to " + account.name : "Balance at pickup"} ${money(totals.total - due)}` : "Nothing left to pay"}</small></div>
          {connected && !done && quoted?.key === key && quoted.error && <div className="notice error" role="alert"><p>{quoted.error}</p>
            <button type="button" className="link" onClick={() => { setQuoted(undefined); props.refresh(""); }}>Reload prices and try again</button></div>}
          <RequestMessage error={error || mutation.error} />
          {mutation.uncertain && <div className="actions"><button type="button" disabled={mutation.busy} onClick={() => retry.current?.()}>Retry the same sale</button></div>}
          {done ? <><p className="sale-banner" role="status">{done.message}</p>
            <div className="actions"><button type="button" onClick={restart}>Start a new sale</button>
              {done.saleId ? <button type="button" className="secondary" onClick={() => props.navigate(counterRoute("/sales", props.branchId, { sale: done.saleId! }))}>Open receipt</button>
                : <button type="button" className="secondary" onClick={() => props.navigate(counterRoute("/sync", props.branchId))}>Open sync queue</button>}</div></>
            : !mutation.uncertain && <div className="actions"><button className="sale-complete" disabled={!lines.length || frozen || waitingReferrer || connected && !quote}>
              {busy || mutation.busy ? "Recording…" : "Complete sale"}</button></div>}
        </form>
        {discount === "referral" && !done && <PatientPicker props={props} label="Referred by" selected={referrer} onSelect={setReferrer} />}
        {reviewing && !done && <button className="secondary phone-back" onClick={() => { setReviewing(false); scan.current?.focus(); }}>Back to products</button>}
      </section>
      {lines.length > 0 && !reviewing && !done && <div className="phone-cart"><span>{units} item{units === 1 ? "" : "s"}<strong>{money(due)}</strong></span>
        <button onClick={() => { flushSync(() => setReviewing(true)); summary.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); }}>Review order</button></div>}
    </div>}
    {checkout?.offlineEnabled && shift && <Setup enrolled={enrolled} online={online} />}
  </>;
}
