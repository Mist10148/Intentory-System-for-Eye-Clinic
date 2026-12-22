CREATE TABLE ops.sales_targets (
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  staff_id uuid REFERENCES ops.staff(id),
  month date NOT NULL CHECK (extract(day FROM month)=1),
  target bigint NOT NULL CHECK (target>0),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE NULLS NOT DISTINCT (branch_id,staff_id,month)
);

CREATE TABLE ops.commission_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  effective_on date NOT NULL,
  name text NOT NULL,
  basis_points int NOT NULL CHECK (basis_points BETWEEN 0 AND 10000),
  synthetic boolean NOT NULL,
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (branch_id,synthetic,effective_on)
);
CREATE TRIGGER immutable_commission_rule BEFORE UPDATE OR DELETE ON ops.commission_rules
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
