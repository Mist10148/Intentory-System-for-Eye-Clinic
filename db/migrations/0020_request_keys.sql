-- Lets a retried create return its first result. Holds a fingerprint of the request, never its contents.
CREATE TABLE ops.request_keys (
  staff_id uuid NOT NULL REFERENCES ops.staff(id),
  request_key uuid NOT NULL,
  request_hash text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (staff_id,request_key)
);
