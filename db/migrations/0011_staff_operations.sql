CREATE TABLE ops.staff_contributions (
  employee_id uuid NOT NULL REFERENCES ops.staff_records(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  month date NOT NULL CHECK (extract(day FROM month)=1),
  agency text NOT NULL CHECK (agency IN ('SSS','PhilHealth','Pag-IBIG')),
  paid boolean NOT NULL,
  reference text NOT NULL,
  paid_on date,
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  CHECK ((paid AND paid_on IS NOT NULL AND length(btrim(reference))>0) OR
    (NOT paid AND paid_on IS NULL AND reference='')),
  PRIMARY KEY (employee_id,branch_id,month,agency)
);

CREATE TABLE ops.staff_attendance (
  employee_id uuid NOT NULL REFERENCES ops.staff_records(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  day date NOT NULL,
  schedule text NOT NULL,
  time_in time,
  time_out time,
  status text NOT NULL CHECK (status IN ('present','late','absent','leave')),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  CHECK (time_out IS NULL OR time_in IS NOT NULL),
  PRIMARY KEY (employee_id,branch_id,day)
);

CREATE TABLE ops.staff_leave_balances (
  employee_id uuid PRIMARY KEY REFERENCES ops.staff_records(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  minutes integer NOT NULL CHECK (minutes>=0),
  actor_id uuid NOT NULL REFERENCES ops.staff(id)
);

CREATE TABLE ops.staff_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES ops.staff_records(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  kind text NOT NULL CHECK (kind IN ('commendation','warning')),
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE VIEW ops.staff_record_flags AS
SELECT s.id AS employee_id,
  EXISTS (SELECT 1 FROM (
    SELECT DISTINCT ON (kind) expires_on FROM ops.staff_documents
    WHERE employee_id=s.id ORDER BY kind,created_at DESC,id DESC
  ) d WHERE d.expires_on<(now() AT TIME ZONE 'Asia/Manila')::date) AS expired_document,
  EXISTS (SELECT 1 FROM unnest(ARRAY['SSS','PhilHealth','Pag-IBIG']) required(agency)
    WHERE NOT EXISTS (SELECT 1 FROM ops.staff_contributions c
      WHERE c.employee_id=s.id AND c.branch_id=s.branch_id AND c.agency=required.agency AND c.paid
      AND c.month=date_trunc('month',now() AT TIME ZONE 'Asia/Manila')::date)) AS unpaid_contribution,
  (s.profile->>'licenseExpiresOn')::date-(now() AT TIME ZONE 'Asia/Manila')::date AS license_days
FROM ops.staff_records s;
