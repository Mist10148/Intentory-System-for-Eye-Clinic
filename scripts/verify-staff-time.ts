import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type pg from "pg";

type Send = (method: "GET" | "POST" | "PUT", path: string, token?: string, payload?: object) => Promise<{ statusCode: number; body: string; json: () => any }>;

export async function verifyStaffTime({ pool, send, owner, person, other, employeeId, branch, otherBranch }: {
  pool: pg.Pool; send: Send; owner: string; person: string; other: string; employeeId: string; branch: string; otherBranch: string;
}) {
  async function call(method: "GET" | "POST" | "PUT", path: string, token: string, payload?: object, status = 200) {
    const result = await send(method, path, token, payload);
    assert.equal(result.statusCode, status, method + " " + path + " " + result.body);
    return result.body ? result.json() : undefined;
  }
  const record = "/staff-records/" + employeeId, mine = "/my-attendance";
  const clock = (kind: string, branchId = branch) => ({ kind, branchId });
  const { rows: [now] } = await pool.query(`SELECT extract(dow FROM t)::int AS weekday,t::date::text AS today,(t::date-1)::text AS yesterday,
    extract(dow FROM t-interval '1 day')::int AS before,to_char(t::date-1,'YYYY-MM') AS month FROM (SELECT now() AT TIME ZONE 'Asia/Manila' AS t) c`);
  await pool.query("DELETE FROM ops.staff_attendance WHERE employee_id=$1", [employeeId]);

  assert.equal((await call("GET", mine, other)).linked, false);
  await call("POST", mine + "/clock", other, clock("in"), 409);
  // A shift that began at midnight makes any clock-in late, except in the first minute of the day.
  const week = [...new Set([now.weekday, now.before])].map((weekday) => ({ weekday, branchId: branch, startsAt: "00:00", endsAt: "23:59" }));
  await call("PUT", record + "/schedule", person, { week }, 403);
  await call("PUT", record + "/schedule", owner, { week: [week[0], week[0]] }, 400);
  await call("PUT", record + "/schedule", owner, { week }, 204);
  await pool.query("UPDATE ops.staff_schedules SET since=since-10 WHERE employee_id=$1", [employeeId]);

  await call("POST", mine + "/clock", person, clock("out"), 409);
  await call("POST", mine + "/clock", person, clock("in", otherBranch), 403);
  const presses = await Promise.all([0, 1, 2].map(() => send("POST", mine + "/clock", person, clock("in"))));
  assert.deepEqual(presses.map((press) => press.statusCode).sort(), [200, 409, 409], "Three quick presses clock in once");
  let state = await call("GET", mine, person);
  assert.equal(state.clockedIn.branchId, branch);
  assert(["late", "present"].includes(state.days[0].status));
  await call("POST", mine + "/clock", person, clock("out"));
  state = await call("GET", mine, person);
  assert.equal(state.clockedIn, null);
  assert.match(state.days[0].timeOut, /^\d\d:\d\d$/);
  await call("POST", mine + "/clock", person, clock("in"));
  await call("POST", mine + "/clock", person, clock("out"));
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM ops.staff_clock_events WHERE employee_id=$1", [employeeId])).rows[0].n, 4);
  await assert.rejects(pool.query("UPDATE ops.staff_clock_events SET at=now() WHERE employee_id=$1", [employeeId]), /immutable/);

  const register = (await call("GET", "/staff-records", owner)).find((row: { id: string }) => row.id === employeeId);
  assert.match(register.today.timeIn, /^\d\d:\d\d$/);
  const operations = record + "/operations";
  assert((await call("GET", operations + "?month=" + now.month, owner)).unrecorded.includes(now.yesterday), "A scheduled day with nothing recorded is listed");
  const day = { day: now.today, schedule: "", status: "present", timeIn: "09:00", timeOut: "18:00" };
  await call("PUT", operations + "/attendance", owner, day, 400);
  await call("PUT", operations + "/attendance", owner, { ...day, branchId: branch, reason: "Synthetic device was down" }, 204);
  await call("PUT", operations + "/attendance", owner, { ...day, day: now.yesterday, status: "leave", timeIn: null, timeOut: null }, 204);
  const work = await call("GET", operations + "?month=" + now.today.slice(0, 7), owner);
  const fixed = work.attendance.find((row: { day: string }) => row.day === now.today);
  assert.deepEqual([fixed.timeIn, fixed.corrected, fixed.reason], ["09:00", true, "Synthetic device was down"]);
  assert.equal(work.clock.length, 4, "A correction leaves the original presses");
  assert.equal((await call("GET", operations + "?month=" + now.month, owner)).leaveTaken, 1);
  const { rows: changes } = await pool.query("SELECT old_values,new_values FROM ops.audit_log WHERE entity='staff_attendance' AND record_key->>'employee_id'=$1", [employeeId]);
  assert(changes.some((row) => row.new_values.reason === "Synthetic device was down"), "Corrections are logged with old and new times");
  const { rows: payments } = await pool.query("SELECT new_values FROM ops.audit_log WHERE entity='staff_contributions' AND record_key->>'employee_id'=$1", [employeeId]);
  assert(payments.length >= 3 && payments.every((row) => row.new_values.reference === "[hidden]"));
}
