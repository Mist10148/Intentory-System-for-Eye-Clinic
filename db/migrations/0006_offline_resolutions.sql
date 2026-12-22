CREATE TABLE ops.offline_resolutions (
  staff_id uuid NOT NULL REFERENCES ops.staff(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  operation_id uuid NOT NULL,
  capability text NOT NULL CHECK (capability IN ('sale','count')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 240),
  reference text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_id,operation_id)
);
