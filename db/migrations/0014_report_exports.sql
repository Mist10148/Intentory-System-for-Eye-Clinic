CREATE TABLE ops.report_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  branch_ids uuid[] NOT NULL,
  data jsonb NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes'
);
CREATE INDEX report_snapshot_expiry ON ops.report_snapshots(expires_at);
CREATE TABLE ops.report_export_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  snapshot_id uuid NOT NULL,
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  branch_ids uuid[] NOT NULL,
  format text NOT NULL CHECK (format IN ('pdf','xlsx')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER immutable_export_audit BEFORE UPDATE OR DELETE ON ops.report_export_events
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
