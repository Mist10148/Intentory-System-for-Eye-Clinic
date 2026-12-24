import { useEffect, useRef, useState } from "react";
import { categoryNames, query, useData } from "./api";
import { centavos, ChooseBranch, counterPath, counterRoute, manilaToday, paymentFrom, pesosInput, shortRef, TenderFields, tenderNames, type Tender } from "./counter-forms";
import type { CounterSettings } from "./checkout";
import { taxLabel } from "../../src/api/ops/tax";
import { shortDate } from "./clinical-patients";
import { OverUnder, Stack, tenderColor } from "./charts";
import { clearCapturedShift, currentDevice, pendingShiftSales, readIntents, type Shift } from "./offline-store";
import type { Sync } from "./operations";
import { money, timestamp } from "./procurement";
import { PageButtons } from "./reporting";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type PaymentRow = { id: string; saleId: string; tender: Tender; amount: number; postedAt: string };
type SaleRow = { id: string; balance: number; payer?: string; total: number; createdAt: string; corrected?: boolean; age?: number };
type SaleSummary = { rows: SaleRow[]; totals: { net: number; count: number };
  adjustments?: { id: string; saleId: string; kind: string; amount: number; postedAt: string }[];
  collections: { tender: Tender; net: number }[]; paymentRows: PaymentRow[]; counts: { sales: number; payments: number; adjustments: number } };
type SaleDetail = SaleRow & { tax: number; taxBasisPoints: number; taxIncluded: boolean; subtotal: number; discount: number; discountKind?: string; paid: number; accountKind?: "hmo" | "company";
  branch: string; cashier: string; guaranteeReference?: string; externalReference?: string; jobId?: string; jobStatus?: string;
  correctionReason?: string; legacy?: boolean;
  lines: { id: string; sku: string; name: string; quantity: number; unitPrice: number; discount: number; issueId?: string; reserved: boolean }[];
  payments: (PaymentRow & { refundable: number; cashReceived: number | null })[];
};

export function PaymentTable({ props, rows, link = false }: { props: ViewProps; rows: PaymentRow[]; link?: boolean }) {
  if (!rows.length) return <p className="muted">No posted payments in this view.</p>;
  return <div className="table-region" role="region" tabIndex={0} aria-label="Posted payments">
    <table className="fold-table plain"><thead><tr><th>Time</th><th>Tender</th><th className="number">Amount</th>{link && <th>Sale</th>}</tr></thead>
      <tbody>{rows.map((p) => <tr key={p.id}><td>{timestamp(p.postedAt)}</td><td>{tenderNames[p.tender]}</td>
        <td className="number">{money(p.amount)}</td>{link && <td><button className="link"
          onClick={() => props.navigate(counterRoute("/sales", props.branchId, { sale: p.saleId }))}>{shortRef(p.saleId)}</button></td>}</tr>)}</tbody></table>
  </div>;
}

function SalesDetail({ props, id, manager, cashier }: { props: ViewProps; id: string; manager: boolean; cashier: boolean }) {
  const path = counterPath(props.branchId) + "/sales/" + id;
  const result = useData<SaleDetail>(path, props.token, props.revision);
  const shift = useData<{ shift: Shift | null }>(cashier ? "/operations/" + props.branchId + "/checkout" : null, props.token, props.revision);
  const mutation = useSave(props);
  const [tender, setTender] = useState<Tender>("cash");
  const [refundId, setRefundId] = useState("");
  const sale = result?.data;
  if (!sale) return <RequestMessage loading={!result} error={result?.error} />;
  const shiftId = shift?.data?.shift?.id;
  const refund = sale.payments.find((payment) => payment.id === refundId);
  const allowsCorrection = manager && !sale.corrected && (!sale.jobStatus || ["cancelled", "collected"].includes(sale.jobStatus));
  return <>
    <article className="panel counter-detail prescription-slip">
      <div className="record-header"><div><h2>Internal sale summary {shortRef(sale.id)}</h2>
        <p>{sale.branch}, {timestamp(sale.createdAt)}, served by {sale.cashier}</p></div>
        <span className={sale.balance ? "badge low" : "badge"}>{sale.balance > 0 ? "Balance due" : sale.balance < 0 ? "Credit to refund" : "Settled"}</span></div>
      <p className="print-only">Internal reference {sale.id}</p>
      {sale.payer && <p>Billed to {sale.payer}, guarantee letter {sale.guaranteeReference}</p>}
      {sale.externalReference && <p>External document reference {sale.externalReference}</p>}
      <ul className="sale-lines">{sale.lines.map((line) => <li key={line.id}><span>{line.name}<small>{line.quantity} × {money(line.unitPrice)}, {line.sku}{line.reserved && !line.issueId && ", reserved for the job"}</small></span><strong className="number">{money(line.unitPrice * line.quantity - line.discount)}</strong></li>)}</ul>
      <dl className="counter-totals">
        <div><dt>Subtotal</dt><dd>{money(sale.subtotal)}</dd></div>
        {sale.discount > 0 && <div><dt>{sale.discountKind?.toUpperCase()} discount</dt><dd>{money(sale.discount)}</dd></div>}
        {sale.taxBasisPoints > 0 && <div><dt>{taxLabel({ basisPoints: sale.taxBasisPoints, included: sale.taxIncluded })}</dt><dd>{money(sale.tax)}</dd></div>}
        <div><dt>Original sale total</dt><dd>{money(sale.total)}</dd></div>
        <div><dt>Net payments</dt><dd>{money(sale.paid)}</dd></div>
        <div><dt>{sale.balance < 0 ? "Credit to refund" : "Outstanding balance"}</dt><dd>{money(Math.abs(sale.balance))}</dd></div>
      </dl>
      {sale.correctionReason && <p>Corrected: {sale.correctionReason}</p>}
      <h3>Payment history</h3><PaymentTable props={props} rows={sale.payments} />
      {sale.payments.filter((entry) => entry.cashReceived != null).map((entry) => <p key={entry.id}>
        Cash received {money(entry.cashReceived!)}, change {money(entry.cashReceived! - entry.amount)}
      </p>)}
    </article>
    <div className="toolbar"><button className="secondary" onClick={() => window.print()}>Print internal summary</button>
      {cashier && <button onClick={() => props.navigate(counterRoute("/checkout", props.branchId))}>New sale</button>}
      {sale.jobId && <button className="secondary" onClick={() => props.navigate(counterRoute("/jobs", props.branchId, { job: sale.jobId! }))}>Open job</button>}
    </div>
    <RequestMessage error={mutation.error} />
    {cashier && sale.balance > 0 && !sale.corrected && <section className="panel editor"><h2>Record installment</h2>
      {shiftId ? <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault(); const form = new FormData(event.currentTarget);
        void mutation.post(path + "/payments", { shiftId, payment: paymentFrom(form, tender, centavos(form.get("amount"))) },
          "Payment posted.", () => event.currentTarget?.reset());
      }}><TenderFields key={props.revision} tender={tender} onTender={setTender} amount={sale.balance} showAmount accountKind={sale.accountKind ?? undefined} />
        <div className="actions"><button disabled={mutation.busy}>Confirm payment</button></div>
      </form> : <p>Open a counter shift before collecting a payment.</p>}</section>}
    {allowsCorrection && <section className="panel editor"><h2>Correct this sale</h2>
      <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void mutation.post(path + "/correct", { reason: form.get("reason"), returnedIssues: form.getAll("returned") },
          "Sale correction posted. Review any remaining payment credit.");
      }}>
        <p>Confirm each issued line that physically returned in full and can go back into stock.</p>
        {sale.lines.filter((line) => line.issueId).map((line) => <label className="check full" key={line.id}>
          <input type="checkbox" name="returned" value={line.issueId} />{line.quantity} × {line.name} ({line.sku})
        </label>)}
        <label>Correction reason<textarea name="reason" required maxLength={240} /></label>
        <div className="actions"><button disabled={mutation.busy}>Post sale correction</button></div>
      </form>
    </section>}
    {cashier && sale.balance < 0 && <section className="panel editor"><h2>Record refund</h2>
      {shiftId ? <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void mutation.post(path + "/refund", { shiftId, paymentId: refundId,
          amount: sale.legacy ? -sale.balance : centavos(form.get("refund")), reference: String(form.get("reference") ?? "") },
        "Refund posted.", () => setRefundId(""));
      }}>
        <label>Original payment<select value={refundId} required onChange={(event) => setRefundId(event.target.value)}>
          <option value="">Choose payment</option>{sale.payments.filter((p) => p.refundable > 0).map((p) => <option key={p.id} value={p.id}>
            {tenderNames[p.tender]}, {money(p.refundable)}, {timestamp(p.postedAt)}
          </option>)}
        </select></label>
        {refund && (sale.legacy ? <p>Refund {money(-sale.balance)} cash.</p> : <>
          <label>Refund amount (PHP)<input name="refund" {...pesosInput} min=".01" max={(Math.min(-sale.balance, refund.refundable) / 100).toFixed(2)} required /></label>
          {refund.tender !== "cash" && <label>Confirmed refund reference<input name="reference" maxLength={80} required /></label>}
        </>)}
        <div className="actions"><button disabled={!refund || mutation.busy}>Confirm refund record</button></div>
      </form> : <p>Open a counter shift before recording a refund.</p>}
    </section>}
  </>;
}

export function CounterSales(props: ViewProps & { params: URLSearchParams }) {
  const id = props.params.get("sale");
  const [mode, setMode] = useState(props.params.get("view") === "balances" ? "balances" : "sales");
  const [filter, setFilter] = useState({ from: manilaToday(), to: manilaToday() });
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [page, setPage] = useState(1);
  const roles = props.session.branches.find((branch) => branch.id === props.branchId)?.roles ?? [];
  const manager = props.session.actor.owner;
  const cashier = roles.includes("counter");
  const base = counterPath(props.branchId);
  const sales = useData<SaleSummary>(props.branchId && !id && mode !== "balances" ? base + "/sales?" + query({ ...filter, page: String(page) }) : null, props.token, props.revision);
  const balances = useData<{ rows: SaleRow[]; outstanding: number; overdue: number; total: number }>(
    props.branchId && !id && mode === "balances" ? base + "/balances?" + query({ page: String(page), overdue: onlyOverdue ? "true" : "" }) : null, props.token, props.revision);
  if (!props.branchId) return <ChooseBranch props={props} title="Which branch’s sales?" route="/sales" counterOnly={!props.session.actor.owner} />;
  if (id) return <><div className="toolbar"><button className="secondary" onClick={() => props.navigate(counterRoute("/sales", props.branchId))}>Back to sales</button></div>
    <SalesDetail props={props} id={id} manager={manager} cashier={cashier} /></>;
  const current = mode === "balances" ? balances : sales;
  const rows = current?.data?.rows;
  return <>
    <div className="toolbar"><div className="segmented" role="group" aria-label="Sales views">{["sales", "collections", "balances"].map((key) =>
      <button key={key} aria-pressed={mode === key} onClick={() => { setMode(key); setPage(1); }}>
        {key[0].toUpperCase() + key.slice(1)}
      </button>)}</div></div>
    {mode !== "balances" ? <form className="toolbar date-range" onSubmit={(event) => {
      event.preventDefault(); const form = new FormData(event.currentTarget);
      setPage(1);
      setFilter({ from: String(form.get("from")), to: String(form.get("to")) });
    }}>
      <label>From<input type="date" name="from" defaultValue={filter.from} /></label>
      <label>To<input type="date" name="to" defaultValue={filter.to} /></label>
      <button className="secondary">Apply dates</button>
    </form> : <label className="check"><input type="checkbox" checked={onlyOverdue}
      onChange={(event) => { setOnlyOverdue(event.target.checked); setPage(1); }} /> Only balances older than 30 days</label>}
    <RequestMessage loading={!current} error={current?.error} />
    {mode === "balances" && balances?.data && <div className="counter-metrics">
      <div className="counter-metric"><span>Outstanding now</span><strong>{money(balances.data.outstanding)}</strong></div>
      <div className="counter-metric"><span>Over 30 days</span><strong>{money(balances.data.overdue)}</strong></div>
    </div>}
    {mode === "sales" && sales?.data && <div className="counter-metrics">
      <div className="counter-metric"><span>Net posted sales</span><strong>{money(sales.data.totals.net)}</strong></div>
      <div className="counter-metric"><span>Sale count</span><strong>{sales.data.totals.count}</strong></div>
    </div>}
    {mode === "collections" && sales?.data ? <>
      <section className="panel counter-detail"><h2>Net collected</h2><p className="muted">Payments after refunds</p>
        <Stack empty="No payments in these dates." parts={sales.data.collections.map((item) => ({ key: item.tender, name: tenderNames[item.tender],
          value: item.net, text: money(item.net), color: tenderColor(item.tender) }))} /></section>
      <PaymentTable props={props} rows={sales.data.paymentRows} link />
    </> : <>
      {rows?.length === 0 && <p className="empty">{mode === "balances" ? onlyOverdue ? "No balances are older than 30 days." : "Every sale at this branch is paid." : "No sales in these dates. Choose other dates, or start a new sale."}</p>}
      {Boolean(rows?.length) && <div className="table-region" tabIndex={0} role="region" aria-label={mode === "balances" ? "Outstanding balances" : "Posted sales"}>
        <table className="fold-table plain"><thead><tr><th>Sale</th><th>Posted</th><th>Payer</th><th className="number">{mode === "balances" ? "Age" : "Sale total"}</th><th className="number">Balance</th></tr></thead>
          <tbody>{rows?.map((row) => <tr key={row.id}><th scope="row"><button className="link"
            onClick={() => props.navigate(counterRoute("/sales", props.branchId, { sale: row.id }))}>{shortRef(row.id)}</button>
            {row.corrected && <small>Corrected</small>}</th><td>{timestamp(row.createdAt)}</td><td>{row.payer || "Customer"}</td>
            <td className="number" data-label={mode === "balances" ? "Age" : "Total"}>{mode === "balances" ? <span className={(row.age ?? 0) > 30 ? "badge down" : ""}>{row.age} {row.age === 1 ? "day" : "days"}</span> : money(row.total)}</td>
            <td className="number" data-label="Balance">{row.balance === 0 ? <span className="muted">Paid</span> : money(row.balance)}</td></tr>)}</tbody></table>
      </div>}
    </>}
    {mode === "sales" && Boolean(sales?.data?.adjustments?.length) && <section className="counter-detail">
      <h2>Corrections posted in this period</h2>
      <div className="table-region" role="region" tabIndex={0} aria-label="Posted sale corrections">
        <table><thead><tr><th>Original sale</th><th>Time</th><th>Adjustment</th><th>Amount</th></tr></thead>
          <tbody>{sales?.data?.adjustments?.map((event) => <tr key={event.id}><td><button className="link"
            onClick={() => props.navigate(counterRoute("/sales", props.branchId, { sale: event.saleId }))}>{shortRef(event.saleId)}</button></td>
            <td>{timestamp(event.postedAt)}</td><td>{event.kind === "job" ? "Job cancellation" : "Sale correction"}</td>
            <td className="number">{money(event.amount)}</td></tr>)}</tbody></table>
      </div>
    </section>}
    {mode === "balances" ? balances?.data && <PageButtons page={page} pageSize={50} total={balances.data.total} onPage={setPage} />
      : sales?.data && <PageButtons page={page} pageSize={50} onPage={setPage}
        total={mode === "collections" ? sales.data.counts.payments : Math.max(sales.data.counts.sales, sales.data.counts.adjustments)} />}
  </>;
}

type ShiftRow = { activity?: { sales:number; nonCash:number; refunds:number }; id: string; cashier: string; openedAt: string; closedAt: string | null; expected: number | null;
  count: number | null; variance: number | null; reviewReason?: string; reviewer?: string;
  summary?: { openingCash: number; saleCount: number; tenders: { tender: Tender; received: number; refunded: number }[] } };

export function CounterShifts(props: ViewProps & { sync: Sync; focusedShift?: string }) {
  const [selected, setSelected] = useState(props.focusedShift ?? "");
  const [justClosed, setJustClosed] = useState("");
  const [page, setPage] = useState(1);
  const [closeError, setCloseError] = useState("");
  const closing = useRef(false);
  const mutation = useSave(props);
  const roles = props.session.branches.find((branch) => branch.id === props.branchId)?.roles ?? [];
  const manager = props.session.actor.owner;
  const cashier = roles.includes("counter");
  const online = props.sync.connection === "online";
  const path = counterPath(props.branchId) + "/shifts";
  const list = path + "?" + query({ shift: props.focusedShift ?? "", page: page > 1 ? String(page) : "" });
  const result = useData<ShiftRow[]>(props.branchId && online ? list : null, props.token, props.revision);
  const movements = useData<PaymentRow[]>(props.branchId && online && selected ? path + "/" + selected + "/payments" : null, props.token, props.revision);
  const mine = result?.data?.find((row) => !row.closedAt);
  const place = props.session.branches.find((branch) => branch.id === props.branchId)?.name;
  useEffect(() => { if (place) props.setSubtitle(mine ? `${place}, opened ${timestamp(mine.openedAt)} by ${mine.cashier}` : `${place}, ${props.session.actor.name}`); },
    [place, mine?.id]);
  if (!props.branchId) return <ChooseBranch props={props} title="Which branch’s shift?" route="/shifts" counterOnly={!props.session.actor.owner} />;
  if (!online) return <p className="notice">Reconnect to close or reconcile a shift.</p>;
  const rows = result?.data ?? [];
  const open = rows.find((row) => !row.closedAt);
  const pending = pendingShiftSales(props.sync.entries, props.branchId, open?.id);
  const pendingNet = pending.reduce((sum, entry) =>
    sum + (entry.payload.lines ?? []).reduce((total, line) => total + line.unitPrice * line.quantity, 0), 0);
  const detail = rows.find((row) => row.id === selected);
  const finished = open ? undefined : rows.find((row) => row.id === justClosed);
  const nonCash = finished?.summary?.tenders.filter((row) => ["card", "ewallet"].includes(row.tender)).reduce((sum, row) => sum + row.received, 0) ?? 0;
  const refunded = finished?.summary?.tenders.reduce((sum, row) => sum + Math.abs(row.refunded), 0) ?? 0;
  const variance = rows.filter((row) => Boolean(row.variance) && !row.reviewReason);
  const widest = Math.max(1, ...rows.map((row) => Math.abs(row.variance ?? 0)));
  const difference = (value?: number | null) => value ? `${money(Math.abs(value))} ${value < 0 ? "short" : "over"}` : "None";
  const operation = "/operations/" + props.branchId + "/shifts";
  async function closeShift(shift: string, count: number) {
    if (closing.current) return;
    closing.current = true;
    setCloseError("");
    const actor = props.session.actor.id;
    try {
      const entries = await readIntents(actor).catch((problem) => {
        if (currentDevice()) throw problem;
        return [];
      });
      if (pendingShiftSales(entries, props.branchId, shift).length) {
        setCloseError("Resolve the pending sales for this shift before closing.");
        props.sync.retry();
        return;
      }
      await mutation.post(operation + "/" + shift + "/close", { count }, "Shift closed.", () => {
        setSelected(shift); setJustClosed(shift); setPage(1);
        if (currentDevice()) void clearCapturedShift(actor, props.branchId, shift)
          .catch(() => setCloseError("The shift closed. Refresh the offline snapshot before using this device again."));
      });
    } catch {
      setCloseError("Unable to check this device’s pending sales. Restore access to device storage before closing.");
    } finally { closing.current = false; }
  }
  return <>
    <RequestMessage error={result?.error || mutation.error || closeError} loading={!result} />
    {props.focusedShift && result?.data?.length === 0 && <p className="empty">This shift is not available to you, or it is still open.</p>}
    {cashier && !props.focusedShift && result?.data && <div className="shift-review">{finished ? <section className="panel"><h2>Shift closed</h2>
      <p>You counted {money(finished.count ?? 0)}.</p>
      <button onClick={() => setJustClosed("")}>Open a new shift</button></section>
      : <section className="panel editor"><h2>{open ? "Count the drawer" : "Open your shift"}</h2>
      <p className="muted">{open ? "Enter the cash you counted. The expected amount stays hidden until you submit, so the count is honest." : "Enter the cash already in the drawer. Sales are counted against this shift."}</p>
      {open && pending.length > 0 ? <div className="notice">
        <p>This device has {pending.length} pending or under review for this shift, {money(pendingNet)} in cash sales.</p>
        <button type="button" className="link" onClick={() => props.navigate(counterRoute("/sync", props.branchId, { shift: open.id }))}>Review shift queue</button>
      </div> :
        <form key={open?.id || "open"} onChange={() => props.setDirty(true)} onSubmit={(event) => {
          event.preventDefault();
          const value = centavos(new FormData(event.currentTarget).get("cash"));
          if (open) void closeShift(open.id, value);
          else void mutation.post(operation, { openingCash: value }, "Shift opened.");
        }}>
          <label>{open ? "Cash counted (PHP)" : "Opening cash (PHP)"}<input name="cash" placeholder="0.00" {...pesosInput} defaultValue={open ? "" : "0"} required /></label>
          <div className="actions"><button disabled={mutation.busy}>{open ? "Submit count and close shift" : "Open shift"}</button></div>
        </form>}
    </section>}
    {open?.activity && <section className="panel"><h2>Shift summary</h2>
      <dl className="counter-totals">
        <div><dt>Sales rung up</dt><dd>{open.activity.sales}</dd></div>
        <div><dt>Card and e-wallet</dt><dd>{money(open.activity.nonCash)}</dd></div>
        <div><dt>Refunds approved</dt><dd>{open.activity.refunds}</dd></div>
      </dl>
    </section>}
    {finished && <section className="panel"><h2>Shift summary</h2>
      <dl className="counter-totals">
        <div><dt>Sales rung up</dt><dd>{finished.summary?.saleCount ?? 0}</dd></div>
        <div><dt>Card and e-wallet</dt><dd>{money(nonCash)}</dd></div>
        <div><dt>Refunds</dt><dd>{money(refunded)}</dd></div>
      </dl>
      <p className={"sale-banner" + (finished.variance ? " warn" : "")} role="status">Expected cash {money(finished.expected ?? 0)}. {finished.variance
        ? `Difference of ${money(Math.abs(finished.variance))} ${finished.variance < 0 ? "short" : "over"}. The owner will review it.` : "The count matches."}</p>
    </section>}
    </div>}
    {manager && result?.data && <p className={"notice" + (variance.length ? " warn" : " success")}>{variance.length
      ? `${variance.length} recent ${variance.length === 1 ? "shift has" : "shifts have"} a cash difference to review.` : "No cash differences to review in recent shifts."}</p>}
    {detail?.closedAt && <section className="panel counter-detail"><h2>{detail.cashier}, closed {timestamp(detail.closedAt)}</h2>
      <dl className="counter-totals">
        {detail.summary && <div><dt>Opening cash</dt><dd>{money(detail.summary.openingCash)}</dd></div>}
        <div><dt>Expected cash</dt><dd>{money(detail.expected ?? 0)}</dd></div>
        <div><dt>Counted cash</dt><dd>{money(detail.count ?? 0)}</dd></div>
        <div><dt>Difference</dt><dd>{difference(detail.variance)}</dd></div>
        {detail.summary && <div><dt>Sales posted in shift</dt><dd>{detail.summary.saleCount}</dd></div>}
      </dl>
      {detail.summary && <ul>{detail.summary.tenders.map((tender) => <li key={tender.tender}>
        {tenderNames[tender.tender]}: {money(tender.received)} received{tender.refunded !== 0 && `, ${money(Math.abs(tender.refunded))} refunded`}
      </li>)}</ul>}
      <RequestMessage error={movements?.error} loading={!movements} />
      {movements?.data && <PaymentTable props={props} rows={movements.data} link />}
      {detail.reviewReason && <p>Reviewed by {detail.reviewer}: {detail.reviewReason}</p>}
      {manager && Boolean(detail.variance) && !detail.reviewReason && <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault();
        void mutation.post(path + "/" + detail.id + "/review", { reason: new FormData(event.currentTarget).get("reason") }, "Cash difference reviewed.");
      }}><label>Manager review note<textarea name="reason" required maxLength={240} /></label>
        <div className="actions"><button disabled={mutation.busy}>Save review</button></div>
      </form>}
    </section>}
    {rows.some((row) => row.closedAt) && <h2 className="section-title">Past shifts</h2>}
    <div className="job-rows shift-rows">{rows.filter((row) => Boolean(row.closedAt)).map((row) => <button className="counter-row" key={row.id}
      aria-current={selected === row.id ? "true" : undefined} onClick={() => setSelected(row.id)}>
      <span><strong>{row.cashier}</strong><small>{timestamp(row.closedAt!)}</small></span>
      {row.variance ? <OverUnder value={row.variance} max={widest} /> : <span />}
      <span className={!row.variance ? "badge" : row.reviewReason ? "badge neutral" : "badge low"}>
        {row.variance ? difference(row.variance) + (row.reviewReason ? ", reviewed" : ", needs review") : "Balanced"}
      </span></button>)}</div>
    {(page > 1 || rows.length === 50) && !props.focusedShift && <nav className="pager" aria-label="Pages"><button className="link" disabled={page === 1} onClick={() => setPage(page - 1)}>Newer shifts</button>
      <button className="link" disabled={rows.length < 50} onClick={() => setPage(page + 1)}>Older shifts</button></nav>}
  </>;
}

export function CounterSettingsView(props: ViewProps) {
  const path = counterPath(props.branchId);
  const settings = useData<CounterSettings>(props.branchId ? path + "/settings" : null, props.token, props.revision);
  const mutation = useSave(props);
  if (!props.branchId) return <ChooseBranch props={props} title="Which branch’s setup?" route="/counter-settings" counterOnly={false} />;
  if (!settings?.data) return <RequestMessage error={settings?.error} loading={!settings} />;
  const data = settings.data;
  return <>
    <RequestMessage error={mutation.error} />
    {props.session.actor.owner && <section className="panel editor"><h2>Discount policy</h2>
      <form key={props.revision} onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault(); const form = new FormData(event.currentTarget);
        void mutation.save(path + "/policy", "PUT", { statutoryBasisPoints: centavos(form.get("percent")),
          eligibleCategories: form.getAll("category"), referralCentavos: centavos(form.get("referral")) }, "Policy saved.");
      }}>
        <label>Approved senior/PWD rate (%)<input name="percent" {...pesosInput} max="100" required defaultValue={data.policy.statutoryBasisPoints / 100} /></label>
        <fieldset className="document-line"><legend>Eligible item categories</legend>{categoryNames.map((category) => <label key={category} className="check">
          <input type="checkbox" name="category" value={category} defaultChecked={data.policy.eligibleCategories.includes(category)} />{category}
        </label>)}</fieldset>
        <label>Referral discount (PHP)<input name="referral" {...pesosInput} defaultValue={data.policy.referralCentavos / 100} required /></label>
        <div className="actions"><button disabled={mutation.busy}>Save policy</button></div>
      </form>
    </section>}
    {props.session.actor.owner && <section className="panel editor"><h2>Sales tax</h2>
      <p>{data.tax.basisPoints ? `${data.tax.basisPoints / 100}% ${data.tax.included ? "is already inside the prices" : "is added on top of the prices"}.` : "Tax is off. Sales show no tax line."}
        {data.nextTax && ` From ${shortDate(data.nextTax.from)}: ${data.nextTax.basisPoints ? `${data.nextTax.basisPoints / 100}% ${data.nextTax.included ? "inside the prices" : "added on top"}` : "off"}.`}</p>
      <p className="muted">Ask your accountant for the right rate. Past sales keep the rate they were made with. Official receipts stay outside this app.</p>
      <form key={"tax" + props.revision} onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault(); const form = new FormData(event.currentTarget);
        void mutation.post(path + "/tax", { basisPoints: centavos(form.get("rate")), included: form.get("included") === "yes", from: form.get("from") }, "Sales tax saved.");
      }}>
        <label>Tax rate (%), 0 turns it off<input name="rate" {...pesosInput} max="50" required defaultValue={data.tax.basisPoints / 100} /></label>
        <label>Prices<select name="included" defaultValue={data.tax.basisPoints && !data.tax.included ? "no" : "yes"}>
          <option value="yes">Already include the tax</option><option value="no">Tax is added on top</option></select></label>
        <label>Starts on<input name="from" type="date" min={manilaToday()} defaultValue={manilaToday()} required /></label>
        <div className="actions"><button disabled={mutation.busy}>Save sales tax</button></div>
      </form>
    </section>}
    <section className="panel editor"><h2>Company and HMO accounts</h2>
      {data.accounts.length ? <ul>{data.accounts.map((account) => <li key={account.id}>{account.name} ({account.kind === "hmo" ? "HMO" : "company"})</li>)}</ul> : <p>No billing accounts at this branch.</p>}
      <form key={props.revision} className="toolbar" onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault(); const form = new FormData(event.currentTarget);
        void mutation.post(path + "/accounts", { name: form.get("name"), kind: form.get("kind") }, "Billing account added.");
      }}><label>Account name<input name="name" required maxLength={120} /></label>
        <label>Account kind<select name="kind"><option value="company">Company</option><option value="hmo">HMO</option></select></label>
        <button disabled={mutation.busy}>Add billing account</button>
      </form>
    </section>
  </>;
}
