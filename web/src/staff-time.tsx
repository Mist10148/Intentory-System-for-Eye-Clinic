import { useState } from "react";
import { useData } from "./api";
import { shortDate } from "./clinical-patients";
import { manilaTime, ReportTable } from "./reporting";
import type { Operations } from "./staff-records";
import { RequestMessage, useSave, type ViewProps } from "./workspace";

export const attendanceNames: Record<string, string> = { present: "On time", late: "Late", absent: "Absent", leave: "On leave" };
export const attendanceTone = (status: string) => status === "late" ? "low" : status === "absent" ? "down" : status === "leave" ? "neutral" : "";
export const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function clockText(time: string | null) {
  if (!time) return "–";
  const [hour = 0, minute = "00"] = [Number(time.slice(0, 2)), time.slice(3, 5)];
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? "AM" : "PM"}`;
}
type Mine = { linked: boolean; clockedIn: { at: string; branchId: string; day: string } | null;
  schedule: { weekday: number; branch: string; startsAt: string; endsAt: string }[];
  days: { day: string; branch: string; status: string; timeIn: string | null; timeOut: string | null; corrected: boolean }[] };

export function MyAttendance(props: ViewProps) {
  const mine = useData<Mine>("/my-attendance", props.token, props.revision);
  const save = useSave(props);
  const places = props.session.branches.filter((branch) => branch.active && (props.session.actor.owner || branch.roles.length > 0));
  const [picked, setPicked] = useState(props.branchId);
  const data = mine?.data;
  const open = data?.clockedIn;
  const branchId = open?.branchId ?? (places.some((branch) => branch.id === picked) ? picked : places[0]?.id ?? "");
  const place = props.session.branches.find((branch) => branch.id === branchId)?.name;
  return <>
    <RequestMessage error={mine?.error || save.error} loading={!mine} />
    {data && !data.linked && <section className="panel empty-state"><h2>Your staff record is not linked yet</h2>
      <p className="muted">Ask the owner to choose your sign-in account in your staff record. You can clock in after that.</p></section>}
    {data?.linked && <>
      <section className="panel item-detail clock-panel">
        <h2>{open ? `Clocked in at ${place}` : "Not clocked in"}</h2>
        {open && <p>Since {manilaTime(open.at)}</p>}
        {!open && places.length > 1 && <label>Branch<select value={branchId} onChange={(event) => setPicked(event.target.value)}>
          {places.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
        <button disabled={save.busy || !branchId} onClick={() => void save.post("/my-attendance/clock", { kind: open ? "out" : "in", branchId },
          open ? "Clocked out." : "Clocked in.")}>{open ? "Clock out" : "Clock in"}</button>
        <p className="muted">The time comes from the clinic&apos;s server. If you forget, ask the owner to correct the day.</p>
      </section>
      <section className="panel item-detail"><h2>My week</h2>{data.schedule.length === 0 ? <p className="muted">No schedule set.</p>
        : <dl className="week-list">{data.schedule.map((day) => <div key={day.weekday}><dt>{weekdays[day.weekday]}</dt><dd>{clockText(day.startsAt)} to {clockText(day.endsAt)} at {day.branch}</dd></div>)}</dl>}</section>
      <section className="panel item-detail"><h2>Past 30 days</h2>{data.days.length === 0 ? <p className="muted">Nothing recorded yet.</p>
        : <ReportTable fold title="My attendance" headings={["Date", "Branch", "Status", "In", "Out"]} rows={data.days.map((day) => [shortDate(day.day), day.branch,
          <><span className={"badge " + attendanceTone(day.status)}>{attendanceNames[day.status]}</span>{day.corrected && <small> Entered by the owner</small>}</>, clockText(day.timeIn), clockText(day.timeOut)])} />}</section>
    </>}
  </>;
}

// The month at a glance. The table beside it gives the same days in words.
export function MonthGrid({ month, days }: { month: string; days: { day: string; status: string }[] }) {
  const first = new Date(month + "-01T00:00:00Z");
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const of = (date: number) => days.find((row) => Number(row.day.slice(8, 10)) === date)?.status;
  const present = Object.entries(attendanceNames).map(([key, name]) => ({ key, name, count: days.filter((row) => row.status === key).length }));
  if (!days.length) return null;
  return <figure className="month"><div className="month-grid" role="img" aria-label={"Attendance by day: " + present.map(({ name, count }) => name + " " + count).join(", ")}>
    {weekdays.map((name) => <b key={name}>{name.slice(0, 2)}</b>)}
    {Array.from({ length }, (_, index) => <span key={index} data-status={of(index + 1)} style={index === 0 ? { gridColumnStart: first.getUTCDay() + 1 } : undefined}>{index + 1}</span>)}</div>
    <ul className="month-key">{present.map(({ key, name, count }) => <li key={key}><i data-status={key} />{name} <b>{count}</b></li>)}</ul></figure>;
}

export function SchedulePlan({ props, path, schedule, home }: { props: ViewProps; path: string; schedule: Operations["schedule"]; home: string }) {
  const save = useSave(props);
  const [week, setWeek] = useState(() => weekdays.map((_, weekday) => {
    const day = schedule.find((item) => item.weekday === weekday);
    return { on: Boolean(day), weekday, branchId: day?.branchId ?? home, startsAt: day?.startsAt ?? "09:00", endsAt: day?.endsAt ?? "18:00" };
  }));
  const change = (weekday: number, values: Partial<typeof week[number]>) => {
    props.setDirty(true);
    setWeek(week.map((day) => day.weekday === weekday ? { ...day, ...values } : day));
  };
  return <details className="document-action"><summary>Weekly schedule{schedule.length ? `, ${schedule.length} ${schedule.length === 1 ? "day" : "days"}` : ", not set"}</summary>
    <form onSubmit={(event) => {
      event.preventDefault();
      void save.save(path, "PUT", { week: week.filter((day) => day.on).map(({ on, ...day }) => day) }, "Schedule saved.");
    }}>
      {[1, 2, 3, 4, 5, 6, 0].map((weekday) => {
        const day = week[weekday]!, name = weekdays[weekday]!;
        return <div className="schedule-row" key={weekday}><label className="check"><input type="checkbox" checked={day.on} onChange={(event) => change(weekday, { on: event.target.checked })} />{name}</label>
          {day.on && <><input type="time" aria-label={name + " start"} required value={day.startsAt} onChange={(event) => change(weekday, { startsAt: event.target.value })} />
            <input type="time" aria-label={name + " end"} required value={day.endsAt} onChange={(event) => change(weekday, { endsAt: event.target.value })} />
            <select aria-label={name + " branch"} value={day.branchId} onChange={(event) => change(weekday, { branchId: event.target.value })}>
              {props.session.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></>}</div>;
      })}
      <RequestMessage error={save.error} />
      <div className="actions"><button disabled={save.busy}>Save schedule</button></div>
    </form></details>;
}
