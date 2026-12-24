CREATE TABLE ops.access_requests (
  subject uuid PRIMARY KEY,
  email text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  requested_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined','invited')),
  decided_by uuid REFERENCES ops.staff,
  decided_at timestamptz,
  CHECK ((status = 'pending') = (decided_by IS NULL AND decided_at IS NULL))
);
