import { Art } from "./art";
import { Brand } from "./brand";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, query, useData, write } from "./api";
import { ChooseBranch } from "./counter-forms";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

type Slot = { id: string; branchId: string; branch: string; startsAt: string; remaining: number; capacity: number;
  closed: boolean;
  bookings: { id: string; name: string; phone: string; cancelled: string | null }[] };
type Confirmation = { id: string; branch: string; startsAt: string };
export const manilaTime = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
const manilaDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" });
const slotTime = new Intl.DateTimeFormat("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });
const dayName = new Intl.DateTimeFormat("en-PH", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
function byDay(slots: Slot[]) {
  const days = new Map<string, Slot[]>();
  for (const slot of slots) {
    const day = manilaDay.format(new Date(slot.startsAt));
    days.set(day, [...(days.get(day) ?? []), slot]);
  }
  return days;
}

export function Booking() {
  useEffect(() => { document.title = "Book an eye appointment, Your Optical Co."; }, []);
  const [revision, setRevision] = useState(0);
  const [confirmed, setConfirmed] = useState<Confirmation>();
  const [slot, setSlot] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const slots = useData<Slot[]>("/public/appointments/slots", "", revision);
  const [branch, setBranch] = useState(new URLSearchParams(window.location.search).get("branch") ?? "");
  const branches = [...new Map(slots?.data?.map((item) => [item.branchId, item.branch]))];
  const open = slots?.data?.filter((item) => !branches.some(([id]) => id === branch) || item.branchId === branch) ?? [];
  const days = [...byDay(open)];
  const chosen = open.find((item) => item.id === slot);
  return <main className="login-wrap booking">
    <Brand /><div className="login-heading"><Art name="visit" /><h1>Book an eye appointment</h1></div>
    {confirmed ? <section className="panel booked" role="status"><h2>Appointment confirmed</h2>
      <p><strong>{manilaTime.format(new Date(confirmed.startsAt))}</strong><br />{confirmed.branch}</p><p>Booking reference {confirmed.id.slice(0, 8).toUpperCase()}. Call the clinic if you need to change or cancel.</p>
    </section> : <section className="panel editor">
      <RequestMessage error={slots?.error} loading={!slots} />
      {slots?.data?.length === 0 && <p className="empty">No appointments are available right now. Please call the clinic.</p>}
      {Boolean(slots?.data?.length) && <form onSubmit={async (event) => {
        event.preventDefault();
        if (submitting.current) return;
        if (!slot) { setError("Choose an appointment time first."); return; }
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
          {branches.length > 1 && <label className="full">Branch<select value={branches.some(([id]) => id === branch) ? branch : ""} onChange={(event) => { setBranch(event.target.value); setSlot(""); }}>
            <option value="">All branches</option>{branches.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
          <fieldset className="full times"><legend>Appointment time</legend>
            {days.map(([day, times], index) => <details key={day} open={index === 0 || undefined}><summary>{dayName.format(new Date(day + "T00:00:00Z"))}<small>{times.length === 1 ? "1 time" : times.length + " times"}</small></summary>
              <div className="time-choices">{[...times].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.branch.localeCompare(b.branch)).map((item) => <label key={item.id}><input type="radio" name="slot" value={item.id} checked={slot === item.id} onChange={() => setSlot(item.id)} />
                <span>{slotTime.format(new Date(item.startsAt))}{branches.length > 1 && !branches.some(([id]) => id === branch) && <small>{item.branch}</small>}</span></label>)}</div></details>)}
            <small>Times are in Philippine time.</small></fieldset>
          <label>Name<input name="name" autoComplete="name" maxLength={120} required /></label>
          <label>Contact number<input name="phone" type="tel" autoComplete="tel" minLength={7} maxLength={32} required /></label>
        </div>
        <p className="muted">The clinic uses your name and number only to manage this appointment.</p>
        <RequestMessage error={error} />
        {chosen && <p className="booking-choice">{manilaTime.format(new Date(chosen.startsAt))} at {chosen.branch}</p>}
        <div className="actions"><button disabled={busy}>Confirm appointment</button></div>
      </form>}
    </section>}
  </main>;
}

function Bookings({ props, base, slot }: { props: ViewProps; base: string; slot: Slot }) {
  const mutation = useSave(props);
  const [cancelling, setCancelling] = useState("");
  const past = new Date(slot.startsAt) < new Date();
  return <><ul className="booking-list">{slot.bookings.map((booking) => <li key={booking.id}>
    <div><strong>{booking.name}</strong>, {booking.phone}{booking.cancelled && <span className="muted">. Cancelled: {booking.cancelled}</span>}</div>
    {!booking.cancelled && <div className="actions">
      <button className="link" onClick={() => props.navigate("/patients?" + query({ branch: props.branchId, find: booking.phone }))}>Find patient</button>
      {!past && <button className="link" onClick={() => setCancelling(cancelling === booking.id ? "" : booking.id)}>Cancel booking</button>}</div>}
    {cancelling === booking.id && <form className="toolbar" onSubmit={(event) => {
      event.preventDefault();
      void mutation.save(`${base}/${booking.id}/cancel`, "POST", { reason: new FormData(event.currentTarget).get("reason") }, "Booking cancelled. The place is open again.");
    }}><label>Reason for cancelling<input name="reason" maxLength={240} required /></label><button disabled={mutation.busy}>Cancel {booking.name}&apos;s booking</button></form>}
  </li>)}</ul><RequestMessage error={mutation.error} /></>;
}

export function Appointments(props: ViewProps) {
  const base = `/clinical/${props.branchId}/appointments`;
  const slots = useData<Slot[]>(props.branchId ? base : null, props.token, props.revision);
  const mutation = useSave(props);
  const [several, setSeveral] = useState(false);
  const [earlier, setEarlier] = useState(false);
  if (!props.branchId) return <ChooseBranch props={props} title="Which branch's calendar?" route="/appointments" counterOnly={false} />;
  const active = props.session.branches.find((branch) => branch.id === props.branchId)?.active;
  const today = manilaDay.format(new Date());
  const shown = slots?.data?.filter((slot) => manilaDay.format(new Date(slot.startsAt)) < today === earlier) ?? [];
  const days = [...byDay(earlier ? shown.reverse() : shown)];
  return <>
    <div className="toolbar"><a className="button-link secondary" href={"/booking?" + query({ branch: props.branchId })} target="_blank" rel="noreferrer">Open this branch&apos;s booking page</a>
      <button className="secondary" aria-pressed={earlier} onClick={() => setEarlier(!earlier)}>{earlier ? "Show upcoming" : "Show past 30 days"}</button></div>
    {active && !earlier && <section className="panel editor">
      <h2>Open appointment times</h2>
      <form onChange={() => props.setDirty(true)} onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        void mutation.save<{ added: number }>(base + "/slots", "POST", {
          localStart: fields.get("start"), capacity: Number(fields.get("capacity")),
          ...(several ? { until: fields.get("until"), minutes: Number(fields.get("minutes")) } : {}),
        }, ({ added }) => added === 1 ? "Appointment time opened." : `${added} appointment times opened.`, () => form.reset());
      }}>
        <div className="field-grid">
          <label>Start time<input name="start" type="datetime-local" required /></label>
          <label>Patients per time<input name="capacity" type="number" min={1} max={20} defaultValue={1} required /></label>
          <label className="check"><input type="checkbox" checked={several} onChange={(event) => setSeveral(event.target.checked)} />Fill the rest of that day</label>
          {several && <><label>Last time ends at<input name="until" type="time" defaultValue="17:00" required /></label>
            <label>Minutes each<input name="minutes" type="number" min={10} max={240} step={5} defaultValue={30} required /></label></>}
        </div>
        <p className="muted">Times are in Philippine time. Times already open are left as they are.</p>
        <RequestMessage error={mutation.error} />
        <div className="actions"><button disabled={mutation.busy}>Open times</button></div>
      </form>
    </section>}
    <RequestMessage error={slots?.error} loading={!slots} />
    {slots?.data && days.length === 0 && <p className="empty">{earlier ? "No appointments in the past 30 days." : "No appointment times are open in this branch. Open some with the form."}</p>}
    {days.map(([day, times]) => <section className="panel item-detail" key={day}><h2>{dayName.format(new Date(day + "T00:00:00Z"))}</h2>
      {times.map((slot) => <div className="slot-row" key={slot.id}>
        <strong className="mono">{slotTime.format(new Date(slot.startsAt))}</strong>
        <div><span className="slot-places" aria-hidden="true">{Array.from({ length: slot.capacity }, (_, place) => <i key={place} data-taken={place < slot.capacity - slot.remaining || undefined} />)}</span><span className="muted">{slot.closed ? "Closed to new bookings" : slot.remaining === 0 ? "Full" : `${slot.remaining} of ${slot.capacity} open`}</span>
          {slot.bookings.length > 0 && <Bookings props={props} base={base} slot={slot} />}</div>
        {active && !earlier && <button className="link" disabled={mutation.busy} onClick={() => void mutation.save(`${base}/slots/${slot.id}`, "PUT", { closed: !slot.closed },
          slot.closed ? "Time open for booking." : "Time closed. Existing bookings are kept.")}>{slot.closed ? "Open again" : "Close"}</button>}
      </div>)}</section>)}
  </>;
}
