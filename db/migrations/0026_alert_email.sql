-- Each owner's alert limits and email choices, and a record of every email attempt.
CREATE TABLE ops.alert_settings (
  owner_id uuid PRIMARY KEY REFERENCES ops.staff(id),
  email_on boolean NOT NULL DEFAULT false,
  email text NOT NULL DEFAULT '' CHECK (length(email)<=254),
  -- Alerts made before email was turned on stay in the app.
  email_since timestamptz,
  email_kinds text[] NOT NULL DEFAULT ARRAY['daily','variance','late_job','low_stock','prc','discount','refund'],
  quiet_from time,
  quiet_until time,
  daily_at time NOT NULL DEFAULT '08:00',
  variance_over bigint NOT NULL DEFAULT 0 CHECK (variance_over>=0),
  discount_over integer NOT NULL DEFAULT 20 CHECK (discount_over BETWEEN 0 AND 100),
  refund_over bigint NOT NULL DEFAULT 0 CHECK (refund_over>=0),
  late_after integer NOT NULL DEFAULT 0 CHECK (late_after BETWEEN 0 AND 60),
  CHECK (NOT email_on OR (email<>'' AND email_since IS NOT NULL)),
  CHECK ((quiet_from IS NULL)=(quiet_until IS NULL)),
  CHECK (quiet_from<>quiet_until)
);
CREATE TRIGGER audit_alert_settings AFTER INSERT OR UPDATE ON ops.alert_settings
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('owner_id','','email');

CREATE TABLE ops.alert_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES ops.staff(id),
  email text NOT NULL,
  state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting','sending','sent','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  sent_at timestamptz
);
CREATE INDEX alert_emails_due ON ops.alert_emails(next_attempt_at) WHERE state IN ('waiting','sending');
CREATE TABLE ops.alert_email_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id uuid NOT NULL REFERENCES ops.alert_emails(id),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  sent boolean NOT NULL,
  problem text NOT NULL DEFAULT ''
);
CREATE INDEX alert_email_attempts_email ON ops.alert_email_attempts(email_id,at);
CREATE TRIGGER immutable_alert_email_attempts BEFORE UPDATE OR DELETE ON ops.alert_email_attempts
  FOR EACH ROW EXECUTE FUNCTION ops.reject_audit_change();

-- state, attempts, last_attempt_at and delivered_at described a pretend delivery and are no longer used.
ALTER TABLE ops.owner_alerts
  DROP CONSTRAINT owner_alerts_kind_check,
  ADD CONSTRAINT owner_alerts_kind_check CHECK (kind IN ('daily','variance','late_job','low_stock','prc','discount','refund')),
  ADD COLUMN email_id uuid REFERENCES ops.alert_emails(id),
  ADD COLUMN seen_at timestamptz;
CREATE INDEX owner_alerts_unseen ON ops.owner_alerts(owner_id) WHERE seen_at IS NULL;
CREATE INDEX owner_alerts_email ON ops.owner_alerts(email_id);
