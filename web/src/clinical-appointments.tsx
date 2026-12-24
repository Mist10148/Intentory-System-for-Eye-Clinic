import { Brand } from "./brand";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, useData, write } from "./api";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Slot = { id: string; branch: string; startsAt: string; remaining: number; capacity: number;
  bookings: { id: string; name: string; phone: string }[] };
type Confirmation = { id: string; branch: string; startsAt: string };
export const manilaTime = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

export function Booking() {
  useEffect(() => { document.title = "Book an eye appointment · Your Optical Co."; }, []);
  const [revision, setRevision] = useState(0);
  const [confirmed, setConfirmed] = useState<Confirmation>();
  const [slot, setSlot] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const slots = useData<Slot[]>("/public/appointments/slots", "", revision);
  return <main className="login-wrap">
    <Brand /><div className="login-heading"><h1>Book an eye appointment</h1></div>
    {confirmed ? <section className="panel" role="status"><h2>Appointment confirmed</h2>
      <p>{confirmed.branch} · {manilaTime.format(new Date(confirmed.startsAt))}</p><p>Booking reference {confirmed.id}</p>
    </section> : <section className="panel editor">
      <RequestMessage error={slots?.error} loading={!slots} />
      {slots?.data?.length === 0 && <p className="notice">No appointments are available right now.</p>}
      {Boolean(slots?.data?.length) && <form onSubmit={async (event) => {
        event.preventDefault();
        if (submitting.current) return;
        const form = new FormData(event.currentTarget);
        const input = { slotId: slot, name: String(form.get("name")).trim(), phone: String(form.get("phone")).trim() };
        const storageKey = "optical.pending-booking." + slot;
        const requestKey = sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
        sessionStorage.setItem(storageKey, requestKey);
        submitting.current = true;
        setBusy(true);
        setError("");
        try {
          setConfirmed(await api<Confirmation>("/public/appointments", "", write("POST", { ...input, requestKey })));
          sessionStorage.removeItem(storageKey);
        } catch (problem) {
          if (problem instanceof ApiError && [400, 404, 409].includes(problem.status)) {
            sessionStorage.removeItem(storageKey);
            if (problem.status !== 400) {
              setSlot("");
              setRevision((value) => value + 1);
            }
          }
          setError(problem instanceof Error ? problem.message : "Could not confirm the appointment. Retry with the same details.");
        } finally {
          submitting.current = false;
          setBusy(false);
        }
      }}>
        <div className="field-grid">
          <label className="full">Appointment time<select value={slot} required onChange={(event) => setSlot(event.target.value)}>
            <option value="">Choose a slot</option>{slots?.data?.map((item) =>
              <option key={item.id} value={item.id}>{item.branch} · {manilaTime.format(new Date(item.startsAt))}</option>)}
          </select><small>Times are shown in Asia/Manila.</small></label>
          <label>Name<input name="name" autoComplete="name" maxLength={120} required /></label>
          <label>Contact number<input name="phone" type="tel" autoComplete="tel" minLength={7} maxLength={32} required /></label>
        </div>
        <p className="muted">The clinic uses these details to manage this appointment.</p>
        <RequestMessage error={error} />
        <div className="actions"><button disabled={busy}>Confirm appointment</button></div>
      </form>}
    </section>}
  </main>;
}

export function Appointments(props: ViewProps) {
  const base = `/clinical/${props.branchId}/appointments`;
  const slots = useData<Slot[]>(props.branchId ? base : null, props.token, props.revision);
  const mutation = useSave(props);
  if (!props.branchId) return <p className="notice">Select an assigned branch to open its calendar.</p>;
  const active = props.session.branches.find((branch) => branch.id === props.branchId)?.active;
  return <>
    <div className="toolbar"><a className="button-link secondary" href="/booking" target="_blank" rel="noreferrer">Open public booking</a></div>
    {active && <section className="panel editor">
      <h2>Add appointment slot</h2>
      <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        void mutation.save(base + "/slots", "POST", {
          localStart: fields.get("start"), capacity: Number(fields.get("capacity")),
        }, "Appointment slot published.", () => form.reset());
      }}>
        <div className="field-grid">
          <label>Start time (Manila)<input name="start" type="datetime-local" required /></label>
          <label>Capacity<input name="capacity" type="number" min={1} max={20} defaultValue={1} required /></label>
        </div>
        <RequestMessage error={mutation.error} />
        <div className="actions"><button disabled={mutation.busy}>Publish slot</button></div>
      </form>
    </section>}
    <RequestMessage error={slots?.error} loading={!slots} />
    {slots?.data?.length === 0 && <p className="notice">No appointment slots in this branch.</p>}
    <div className="document-lines">{slots?.data?.map((slot) => <article className="panel" key={slot.id}>
      <h2>{manilaTime.format(new Date(slot.startsAt))}</h2>
      <p>{slot.remaining} of {slot.capacity} spots remaining</p>
      {slot.bookings.length > 0 && <ul>{slot.bookings.map((booking) => <li key={booking.id}>
        {booking.name} · {booking.phone} <small>{booking.id}</small>
      </li>)}</ul>}
    </article>)}</div>
  </>;
}
