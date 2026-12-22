CREATE TABLE ops.staff_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  staff_id uuid UNIQUE REFERENCES ops.staff(id),
  employee_no text NOT NULL UNIQUE,
  profile jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_records_branch ON ops.staff_records(branch_id);

CREATE TABLE ops.staff_identifiers (
  employee_id uuid NOT NULL REFERENCES ops.staff_records(id),
  field text NOT NULL CHECK (field IN ('SSS','PhilHealth','Pag-IBIG','TIN','GSIS','PRC')),
  value text NOT NULL,
  PRIMARY KEY (employee_id,field)
);

CREATE TABLE ops.staff_identifier_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  employee_id uuid NOT NULL REFERENCES ops.staff_records(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  field text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('revealed','missing','denied')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER immutable_staff_reveals BEFORE UPDATE OR DELETE ON ops.staff_identifier_audit
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
