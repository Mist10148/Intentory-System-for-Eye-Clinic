CREATE TABLE ops.staff_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES ops.staff_records(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  kind text NOT NULL CHECK (kind IN ('photo','contract','nbi','medical','201')),
  name text NOT NULL,
  mime text NOT NULL CHECK (mime IN ('application/pdf','image/png','image/jpeg')),
  expires_on date,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX staff_documents_employee ON ops.staff_documents(employee_id,created_at DESC);
