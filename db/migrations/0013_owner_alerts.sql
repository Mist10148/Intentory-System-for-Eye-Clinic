CREATE TABLE ops.owner_alert_incidents (
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  kind text NOT NULL CHECK (kind IN ('late_job','low_stock')),
  record_id uuid NOT NULL,
  episode bigint NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (branch_id,kind,record_id)
);

CREATE TABLE ops.owner_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES ops.staff(id),
  branch_id uuid REFERENCES ops.branches(id),
  kind text NOT NULL CHECK (kind IN ('daily','variance','late_job','low_stock','prc')),
  event_key text NOT NULL,
  title text NOT NULL,
  detail text NOT NULL,
  link text NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','sent','failed')),
  attempts int NOT NULL DEFAULT 0,
  last_attempt_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (owner_id,kind,event_key)
);
CREATE INDEX owner_alerts_inbox ON ops.owner_alerts(owner_id,created_at DESC);
CREATE INDEX owner_alerts_pending ON ops.owner_alerts(id) WHERE state='pending';
