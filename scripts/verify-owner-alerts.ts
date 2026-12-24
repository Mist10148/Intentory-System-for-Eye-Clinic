import assert from "node:assert/strict";
import type pg from "pg";
import { queueAlertEmails, sendAlertEmails } from "../src/api/ops/alert-email.ts";
import type { Mail } from "../src/api/ops/mail.ts";
import { sweepOwnerAlerts } from "../src/api/ops/owner-alerts.ts";

type Send = (method: "GET" | "POST" | "PUT", path: string, token?: string, payload?: object) => Promise<{ statusCode: number; body: string; json: () => any }>;
type Person = { id: string; token: string };

export async function verifyOwnerAlerts({ pool, send, owner, cashier, otherBranchCashier, city, pavia, shiftId, yesterday, mails }: {
  pool: pg.Pool; app: unknown; send: Send; owner: string; cashier: Person; otherBranchCashier: Person; city: string; pavia: string;
  shiftId: string; yesterday: string; mails: { sent: Mail[]; problem: string };
}) {
  const base = "/reports/alerts";
  async function call(method: "GET" | "POST" | "PUT", path: string, payload?: object, status = 200, token = owner) {
    const result = await send(method, base + path, token, payload);
    assert.equal(result.statusCode, status, method + " " + path + " " + result.body);
    return result.body ? result.json() : undefined;
  }
  const settings = { emailOn: false, email: "", emailKinds: ["variance", "discount", "refund", "late_job", "prc"], quietFrom: null, quietUntil: null, dailyAt: "08:00",
    varianceOver: 0, discountOver: 20, refundOver: 0, lateAfter: 0 };
  const mine = "owner_id=(SELECT id FROM ops.staff WHERE name='Demo Owner')";
  const events = async () => (await pool.query(`SELECT id,kind,event_key,title,detail FROM ops.owner_alerts WHERE ${mine}`)).rows as
    { id: string; kind: string; event_key: string; title: string; detail: string }[];
  const closeShift = async (branch: string, person: Person, counted: number) => (await pool.query(`INSERT INTO ops.counter_shifts(branch_id,cashier_id,closed_at,cash_count,expected_cash)
    VALUES ($1,$2,now(),$3,50000) RETURNING id`, [branch, person.id, counted])).rows[0].id as string;

  await Promise.all([sweepOwnerAlerts(pool), sweepOwnerAlerts(pool)]);
  await sweepOwnerAlerts(pool);
  let list = await events();
  const find = (kind: string, key: string) => list.find((event) => event.kind === kind && event.event_key.includes(key));
  assert.match(find("variance", shiftId)!.title, /^Cash was ₱1\.00 over at shift close$/);
  assert(find("prc", ":60") && find("prc", ":30"));
  assert.match(find("prc", ":30")!.title, /expires in 30 days/);
  assert.match(list.find((event) => event.kind === "late_job")!.title, /^Job J-\d+ is late$/);
  assert.match(list.find((event) => event.kind === "low_stock")!.title, /^Low stock: .+/, "The alert names the item");
  assert(find("refund", ""), "Money paid back raises an alert");
  const { rows: [clock] } = await pool.query("SELECT (now() AT TIME ZONE 'Asia/Manila')::time>='08:00' AS due");
  if (clock.due) assert(find("daily", yesterday));
  assert.equal(new Set(list.map((event) => event.kind + ":" + event.event_key)).size, list.length, "Each event alerts once");

  // Discounts above the owner's limit, and not at it.
  const discounted = async (discount: number) => (await pool.query(`INSERT INTO ops.counter_sales(branch_id,cashier_id,shift_id,subtotal,discount)
    VALUES ($1,$2,$3,100000,$4) RETURNING id`, [city, cashier.id, shiftId, discount])).rows[0].id as string;
  const [allowed, large] = [await discounted(20000), await discounted(35000)];
  await call("PUT", "/settings", settings, 403, cashier.token);
  await call("PUT", "/settings", { ...settings, varianceOver: 10000 }, 204);
  const [small, big] = [await closeShift(pavia, otherBranchCashier, 45000), await closeShift(pavia, otherBranchCashier, 35000)];
  await sweepOwnerAlerts(pool);
  list = await events();
  assert(!find("discount", allowed) && !find("variance", small), "Amounts within the limits stay quiet");
  assert.match(find("discount", large)!.detail, /^35% off a sale of ₱1,000\.00/);
  assert.match(find("variance", big)!.title, /^Cash was ₱150\.00 short/);

  // The bell counts what this owner has not read.
  const before = (await call("GET", "/unseen")).count as number;
  assert(before >= 5);
  await call("POST", "/seen", { ids: [find("variance", big)!.id] }, 204);
  assert.equal((await call("GET", "/unseen")).count, before - 1);
  await call("POST", "/seen", {}, 204);
  assert.equal((await call("GET", "/unseen")).count, 0);

  // Email: nothing old, nothing while quiet, one message for several alerts, and no staff names.
  for (const wrong of [{ email: "" }, { email: "two@example.com, more@example.com" }, { email: "a@example.com\nBcc: b@example.com" }, { quietFrom: "21:00" }, { quietFrom: "09:00", quietUntil: "09:00" }]) {
    await call("PUT", "/settings", { ...settings, emailOn: true, email: "owner@example.com", ...wrong }, 400);
  }
  const { rows: [hours] } = await pool.query(`SELECT to_char(t-interval '1 hour','HH24:MI') AS "quietFrom",to_char(t+interval '1 hour','HH24:MI') AS "quietUntil"
    FROM (SELECT now() AT TIME ZONE 'Asia/Manila' AS t) c`);
  const on = { ...settings, emailOn: true, email: "owner@example.com" };
  // A lower limit also covers the past day, so let those alerts appear before email is on.
  await call("PUT", "/settings", settings, 204);
  await call("POST", "/check");
  assert(find("variance", small) === undefined && (await events()).some((event) => event.event_key === small));
  mails.sent.length = 0;
  await call("PUT", "/settings", { ...on, ...hours }, 204);
  await call("POST", "/check");
  await closeShift(pavia, otherBranchCashier, 30000);
  await discounted(40000);
  await call("POST", "/check");
  assert.equal(mails.sent.length, 0, "Quiet hours hold email back");
  await call("PUT", "/settings", on, 204);
  await call("POST", "/check");
  assert.equal(mails.sent.length, 1);
  assert.equal(mails.sent[0]!.to, "owner@example.com");
  assert.equal(mails.sent[0]!.subject, "2 clinic alerts");
  assert(mails.sent[0]!.text.includes("₱200.00 short") && !mails.sent[0]!.text.includes("Synthetic Employee"));
  await call("POST", "/check");
  assert.equal(mails.sent.length, 1, "Nothing is emailed twice");

  // A provider failure is retried, then reported, and can be sent again.
  mails.problem = "ECONNECTION";
  await closeShift(city, cashier, 20000);
  await call("POST", "/check");
  const latest = async () => (await pool.query(`SELECT id,state,attempts FROM ops.alert_emails WHERE ${mine} ORDER BY created_at DESC LIMIT 1`)).rows[0] as { id: string; state: string; attempts: number };
  assert.deepEqual([(await latest()).state, (await latest()).attempts], ["waiting", 1]);
  await call("POST", "/check");
  assert.equal((await latest()).attempts, 1, "A retry waits its turn");
  const refuse = async () => { throw Object.assign(new Error("owner@example.com refused"), { code: "EENVELOPE" }); };
  for (let attempt = 0; attempt < 5; attempt++) {
    await pool.query("UPDATE ops.alert_emails SET next_attempt_at=now() WHERE state='waiting'");
    await Promise.all([sendAlertEmails(pool, refuse, "http://localhost"), sendAlertEmails(pool, refuse, "http://localhost")]);
  }
  const failed = await latest();
  assert.deepEqual([failed.state, failed.attempts], ["failed", 6]);
  const { rows: tries } = await pool.query("SELECT problem FROM ops.alert_email_attempts WHERE email_id=$1", [failed.id]);
  assert.equal(tries.length, 6);
  assert(tries.every((row) => !row.problem.includes("owner@example.com")), "The log keeps codes, not addresses");
  const shown = (await call("GET", "?kind=variance")).rows.find((row: { emailId: string }) => row.emailId === failed.id);
  assert.equal(shown.email, "failed");
  await call("POST", `/emails/${failed.id}/retry`, undefined, 403, cashier.token);
  mails.problem = "";
  assert.equal((await call("POST", `/emails/${failed.id}/retry`)).state, "sent");
  await call("POST", `/emails/${failed.id}/retry`, undefined, 409);

  // Turning email off cancels what was waiting.
  mails.problem = "ETIMEDOUT";
  await closeShift(city, cashier, 10000);
  await call("POST", "/check");
  await call("PUT", "/settings", settings, 204);
  mails.problem = "";
  const count = mails.sent.length;
  await pool.query("UPDATE ops.alert_emails SET next_attempt_at=now() WHERE state='waiting'");
  await call("POST", "/check");
  assert.equal((await latest()).state, "cancelled");
  assert.equal(mails.sent.length, count);
  await queueAlertEmails(pool);
}
