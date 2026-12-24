import type { Pool } from "pg";
import { inTransaction } from "./access.ts";
import type { Mailer } from "./mail.ts";

// Minutes to wait after each failed try. After the last one the owner sees it in the app and can try again.
const waits = [1, 5, 30, 120, 360];
const quiet = `(s.quiet_from IS NOT NULL AND CASE WHEN s.quiet_from<s.quiet_until THEN c.t>=s.quiet_from AND c.t<s.quiet_until ELSE c.t>=s.quiet_from OR c.t<s.quiet_until END)`;
const clock = "(SELECT (now() AT TIME ZONE 'Asia/Manila')::time AS t) c";

// Groups an owner's new alerts into one email, held back during quiet hours.
export async function queueAlertEmails(pool: Pool) {
  await inTransaction(pool, async (db) => {
    const { rows: [lock] } = await db.query("SELECT pg_try_advisory_xact_lock(142117,6) AS held");
    if (!lock.held) return;
    const { rows: owners } = await db.query<{ id: string; email: string }>(`SELECT s.owner_id AS id,s.email FROM ops.alert_settings s
      JOIN ops.staff o ON o.id=s.owner_id AND o.active AND o.owner CROSS JOIN ${clock} WHERE s.email_on AND NOT ${quiet}
        AND EXISTS (SELECT 1 FROM ops.owner_alerts a WHERE a.owner_id=s.owner_id AND a.email_id IS NULL AND a.created_at>=s.email_since AND a.kind=ANY(s.email_kinds))`);
    for (const owner of owners) {
      const { rows: [email] } = await db.query("INSERT INTO ops.alert_emails(owner_id,email) VALUES ($1,$2) RETURNING id", [owner.id, owner.email]);
      await db.query(`UPDATE ops.owner_alerts a SET email_id=$2 FROM ops.alert_settings s WHERE s.owner_id=a.owner_id AND a.owner_id=$1
        AND a.email_id IS NULL AND a.created_at>=s.email_since AND a.kind=ANY(s.email_kinds)`, [owner.id, email.id]);
    }
  });
}

export async function sendAlertEmails(pool: Pool, mailer: Mailer, appUrl: string) {
  // Someone who is no longer an owner, or who turned email off, gets nothing more.
  await pool.query(`UPDATE ops.alert_emails e SET state='cancelled' WHERE e.state='waiting' AND NOT EXISTS (SELECT 1 FROM ops.alert_settings s
    JOIN ops.staff o ON o.id=s.owner_id WHERE s.owner_id=e.owner_id AND s.email_on AND s.email=e.email AND o.active AND o.owner)`);
  // Claiming first means two servers never send the same email. A claim left by a crash is picked up again after ten minutes.
  const { rows: emails } = await pool.query<{ id: string; email: string; attempts: number }>(`UPDATE ops.alert_emails SET state='sending',attempts=attempts+1,
    next_attempt_at=now()+interval '10 minutes' WHERE id IN (SELECT e.id FROM ops.alert_emails e JOIN ops.alert_settings s ON s.owner_id=e.owner_id CROSS JOIN ${clock}
      WHERE e.state IN ('waiting','sending') AND e.next_attempt_at<=now() AND NOT ${quiet} ORDER BY e.next_attempt_at LIMIT 20 FOR UPDATE OF e SKIP LOCKED)
    RETURNING id,email,attempts`);
  for (const email of emails) {
    const { rows: alerts } = await pool.query<{ title: string; detail: string; branch: string | null; kind: string; link: string }>(
      `SELECT a.title,a.detail,a.kind,a.link,b.name AS branch FROM ops.owner_alerts a LEFT JOIN ops.branches b ON b.id=a.branch_id
       WHERE a.email_id=$1 ORDER BY a.created_at,a.id`, [email.id]);
    const shown = alerts.slice(0, 40);
    // License alerts name a person, so the email leaves that part in the app.
    const text = [...shown.map((alert) => [alert.title + (alert.branch ? ` (${alert.branch})` : ""), alert.kind === "prc" ? "" : alert.detail, appUrl + alert.link].filter(Boolean).join("\n")),
      ...(alerts.length > shown.length ? [`${alerts.length - shown.length} more in the app.`] : []),
      `Change what is emailed: ${appUrl}/owner-alerts?settings=1`].join("\n\n");
    let problem = "";
    try {
      await mailer({ id: email.id, to: email.email, subject: alerts.length === 1 ? alerts[0]!.title : `${alerts.length} clinic alerts`, text });
    } catch (error) {
      const code = error instanceof Error && "code" in error ? String(error.code) : "";
      const reply = error instanceof Error && "responseCode" in error ? String(error.responseCode) : "";
      // Codes only. A provider's full reply can repeat addresses or account details.
      problem = ["Not sent", code, reply].filter(Boolean).join(" · ").slice(0, 120);
    }
    await inTransaction(pool, async (db) => {
      await db.query("INSERT INTO ops.alert_email_attempts(email_id,sent,problem) VALUES ($1,$2,$3)", [email.id, !problem, problem]);
      const wait = waits[email.attempts - 1];
      await db.query(`UPDATE ops.alert_emails SET state=$2,sent_at=CASE WHEN $2='sent' THEN now() END,next_attempt_at=now()+make_interval(mins=>$3) WHERE id=$1 AND state='sending'`,
        [email.id, !problem ? "sent" : wait ? "waiting" : "failed", wait ?? 0]);
    });
  }
  return emails.length;
}
