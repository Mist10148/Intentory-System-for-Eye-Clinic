-- Weekly schedules, clock-in history and corrections for staff attendance.
CREATE TABLE ops.staff_schedules (
  employee_id uuid NOT NULL REFERENCES ops.staff_records(id),
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  starts_at time NOT NULL,
  ends_at time NOT NULL,
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  since date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Manila')::date,
  PRIMARY KEY (employee_id,weekday),
  CHECK (starts_at<>ends_at)
);

-- What was actually pressed, and when. Corrections change the day's record and leave these rows alone.
CREATE TABLE ops.staff_clock_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES ops.staff_records(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  kind text NOT NULL CHECK (kind IN ('in','out')),
  day date NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX staff_clock_events_recent ON ops.staff_clock_events(employee_id,at DESC);
CREATE TRIGGER immutable_staff_clock_events BEFORE UPDATE OR DELETE ON ops.staff_clock_events
  FOR EACH ROW EXECUTE FUNCTION ops.reject_audit_change();

ALTER TABLE ops.staff_attendance
  ADD COLUMN corrected_by uuid REFERENCES ops.staff(id),
  ADD COLUMN reason text NOT NULL DEFAULT '';

CREATE TRIGGER audit_staff_schedules AFTER INSERT OR UPDATE OR DELETE ON ops.staff_schedules
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('employee_id,weekday','branch_id','');
CREATE TRIGGER audit_staff_attendance AFTER UPDATE ON ops.staff_attendance
  FOR EACH ROW WHEN (NEW.corrected_by IS NOT NULL)
  EXECUTE FUNCTION ops.record_change('employee_id,day','branch_id','');
CREATE TRIGGER audit_staff_contributions AFTER INSERT OR UPDATE ON ops.staff_contributions
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('employee_id,month,agency','branch_id','reference');
CREATE TRIGGER audit_staff_leave_balances AFTER INSERT OR UPDATE ON ops.staff_leave_balances
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('employee_id','branch_id','');
CREATE TRIGGER audit_staff_documents AFTER INSERT ON ops.staff_documents
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('employee_id,kind','branch_id','content,name');
