import { useEffect, useRef, useState } from "react";
import { api, useData, write } from "./api";
import { centavos, counterPath, counterRoute, JobFields, jobFrom, PatientPicker, paymentFrom, pesosInput, TenderFields,
  type HandoffChoice, type PatientChoice, type Tender } from "./counter-forms";
import { findPatients } from "./clinical-patients";
import { money } from "./procurement";
import type { CatalogItem, Shift } from "./offline-store";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

export type CheckoutLine = { product: CatalogItem; quantity: number; reserved: boolean };
type Quote = { subtotal: number; discount: number; total: number; readyTotal: number };
type Discount = "none" | "senior" | "pwd" | "referral";
export type CounterSettings = {
  enabled: boolean;
  policy: { statutoryBasisPoints: number; eligibleCategories: string[]; referralCentavos: number };
  accounts: { id: string; kind: "company" | "hmo"; name: string }[];
};

export function CheckoutPayment({ initialTender, props, settings, items, shift, handoffId, patientId, online, clear, setAwaitingCheckout }: {
  initialTender:Tender; props: ViewProps; settings?: CounterSettings; items: CheckoutLine[]; shift: Shift; handoffId: string; patientId?: string; online: boolean; clear: () => void;
  setAwaitingCheckout: (value: boolean) => void;
}) {
  const [patient, setPatient] = useState<PatientChoice | null>(null);
  const [referral, setReferral] = useState<PatientChoice | null>(null);
  const [discount, setDiscount] = useState<Discount>("none");
  const [accountId, setAccountId] = useState("");
  const [kind, setKind] = useState("full");
  const [custom, setCustom] = useState("");
  const [tender, setTender] = useState<Tender>(initialTender);
  const [review, setReview] = useState<{ key: string; quote: Quote }>();
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [error, setError] = useState("");
  const mutation = useSave(props);
  useEffect(() => {
    if (!patientId || handoffId) return;
    const controller = new AbortController();
    findPatients("/clinical/" + props.branchId, props.token, patientId, 1, controller.signal).then(({ rows }) => {
      if (!controller.signal.aborted && rows[0]?.id === patientId) setPatient(rows[0]);
    }, () => undefined);
    return () => controller.abort();
  }, [patientId, handoffId, props.branchId, props.token]);
  const pending = useRef<object | undefined>(undefined);
  useEffect(() => {
    setAwaitingCheckout(mutation.busy || mutation.uncertain);
  }, [mutation.busy, mutation.uncertain, setAwaitingCheckout]);
  const path = counterPath(props.branchId);
  const handoff = useData<HandoffChoice>(handoffId ? "/clinical/" + props.branchId + "/handoffs/" + handoffId : null, props.token, props.revision);
  const identity = handoff?.data?.patientId ?? patient?.id ?? null;
  const isJob = items.some((line) => line.reserved);
  const account = settings?.accounts.find((item) => item.id === accountId);
  const basket = {
    patientId: identity, handoffId: handoffId || null, discount, referralPatientId: discount === "referral" ? referral?.id ?? null : null,
    lines: items.map(({ product, quantity, reserved }) => ({ productId: product.id, quantity, reserved, unitPrice: product.unitPrice })),
  };
  const key = JSON.stringify(basket);
  const quote = review?.key === key ? review.quote : undefined;
  const due = quote ? kind === "bill" ? 0 : kind === "half" ? quote.readyTotal + Math.ceil((quote.total - quote.readyTotal) / 2)
    : kind === "custom" ? centavos(custom) : quote.total : 0;
  const minimum = !account && isJob && quote ? quote.readyTotal + Number(quote.total > quote.readyTotal) : 0;
  const validChoice = (!isJob && !account && kind !== "full") || (kind === "bill" && !account)
    ? false : Boolean(quote && due >= minimum && due <= quote.total && (kind !== "custom" || due > 0));
  function submit(payload: object) {
    pending.current = payload;
    props.setDirty(true);
    void mutation.post<{ id: string }>(path + "/sales", payload, "Sale posted.", ({ id }) => {
      clear(); props.navigate(counterRoute("/sales", props.branchId, { sale: id }));
    });
  }
  async function reviewPrices() {
    setQuoteBusy(true);
    setError("");
    try {
      const priced = await api<Quote>(path + "/quote", props.token, write("POST", basket));
      setReview({ key, quote: priced });
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Could not review this order."); }
    finally { setQuoteBusy(false); }
  }
  return <div className="counter-payment">
    {!online && <p className="notice" role="status">Reconnect to continue this order. Your cart is still here.</p>}
    {mutation.uncertain && <div className="notice" role="alert">
      <p>Checkout could not confirm the result. Retry the original submission before making another payment.</p>
      <button type="button" disabled={!online || mutation.busy} onClick={() => { if (pending.current) submit(pending.current); }}>Retry original checkout</button>
    </div>}
    <fieldset disabled={mutation.busy || mutation.uncertain}>
    <legend className="sr-only">Checkout review and payment</legend>
    {handoffId ? <>
      <RequestMessage error={handoff?.error} loading={!handoff} />
      {handoff?.data && <div className="counter-selection"><strong>{handoff.data.patientName}</strong>
        <span>{handoff.data.patientNumber} · Rx version {handoff.data.version}</span>
        {!handoff.data.valid && <p className="notice error">Ask the optometrist for a current handoff.</p>}</div>}
    </> : <PatientPicker props={props} label="Patient" selected={patient} onSelect={(value) => {
      setPatient(value); setDiscount("none"); props.setDirty(true);
    }} />}
    <div className="counter-fields">
      <label>Discount<select value={discount} onChange={(event) => setDiscount(event.target.value as Discount)}>
        <option value="none">None</option>
        {identity && (settings?.policy.statutoryBasisPoints ?? 0) > 0 && <>
          <option value="senior">Senior discount</option><option value="pwd">PWD discount</option>
        </>}
        {identity && (settings?.policy.referralCentavos ?? 0) > 0 && <option value="referral">Referral discount</option>}
      </select></label>
      <label>Bill to<select value={accountId} onChange={(event) => {
        setAccountId(event.target.value); setKind("full"); props.setDirty(true);
      }}><option value="">Customer</option>
        {settings?.accounts.map((value) => <option value={value.id} key={value.id}>{value.name} · {value.kind.toUpperCase()}</option>)}
      </select></label>
    </div>
    {discount === "referral" && <PatientPicker props={props} label="Referrer" selected={referral} onSelect={setReferral} />}
    {isJob && !identity && <p className="notice">Select a patient before reserving job components.</p>}
    {account && !identity && <p className="notice">Select a patient for the billing account.</p>}
    <RequestMessage error={error} />
    {!quote && <button type="button" disabled={!online || mutation.uncertain || !items.length || quoteBusy || Boolean((isJob || account) && !identity)
      || Boolean(handoffId && !handoff?.data?.valid)} onClick={() => void reviewPrices()}>
      {quoteBusy ? "Checking order…" : "Review payment"}
    </button>}
    {quote && <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
      event.preventDefault();
      if (!online || mutation.uncertain || !validChoice || !settings?.enabled) return;
      const form = new FormData(event.currentTarget);
      submit({
        ...basket, shiftId: shift.id, expectedTotal: quote.total, job: isJob ? jobFrom(form) : null,
        payment: paymentFrom(form, tender, due), accountId: account?.id ?? null,
        guaranteeReference: String(form.get("guaranteeReference") ?? ""), externalReference: String(form.get("externalReference") ?? ""),
      });
    }}>
      {isJob && <fieldset><legend>Made-to-order job</legend><JobFields /></fieldset>}
      {account && <label>Guarantee letter number<input name="guaranteeReference" required maxLength={80} /></label>}
      {isJob && <div><b>Payment terms</b><div className="segmented">
        <button type="button" aria-pressed={kind==="full"} onClick={()=>setKind("full")}>Pay in full</button>
        <button type="button" aria-pressed={kind==="half"} onClick={()=>setKind("half")}>50% deposit</button>
      </div></div>}
      {(isJob || account) && <label>Amount due now<select value={kind} onChange={(event) => setKind(event.target.value)}>
        <option value="full">Full payment</option>{isJob && <option value="half">50% deposit</option>}
        <option value="custom">Custom payment</option>{account && <option value="bill">Bill the balance to {account.name}</option>}
      </select></label>}
      {kind === "custom" && <label>Payment now (PHP)<input {...pesosInput} required value={custom} onChange={(event) => setCustom(event.target.value)} /></label>}
      {kind === "custom" && due < minimum && <p role="alert">Enter at least {money(minimum)} to cover ready-stock items and a job deposit.</p>}
      <dl className="counter-totals">
        <div><dt>Subtotal</dt><dd>{money(quote.subtotal)}</dd></div>
        {quote.discount > 0 && <div><dt>Discount</dt><dd>{money(quote.discount)}</dd></div>}
        <div><dt>Total</dt><dd>{money(quote.total)}</dd></div>
        <div><dt>Due now</dt><dd>{money(due)}</dd></div>
        <div><dt>Balance after payment</dt><dd>{money(quote.total - due)}</dd></div>
      </dl>
      {due > 0 && <TenderFields tender={tender} onTender={setTender} amount={due} />}
      <label>External document reference (optional)<input name="externalReference" maxLength={80} /></label>
      <RequestMessage error={mutation.error} />
      <div className="actions"><button disabled={!online || mutation.uncertain || !validChoice || mutation.busy || !settings?.enabled}>
        {mutation.busy ? "Confirming…" : due ? "Confirm sale and payment" : "Confirm sale"}
      </button></div>
    </form>}
    </fieldset>
  </div>;
}
