-- Lets the owner see which devices can sell offline, and records when that permission is stopped.
ALTER TABLE ops.offline_leases ADD COLUMN prepared_at timestamptz;
ALTER TABLE ops.offline_leases ALTER COLUMN prepared_at SET DEFAULT clock_timestamp();
CREATE INDEX offline_leases_open ON ops.offline_leases(expires_at DESC) WHERE revoked_at IS NULL;
CREATE TRIGGER audit_offline_leases AFTER UPDATE ON ops.offline_leases
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','branch_id','');
