-- What an optometrist has typed but not saved. One copy per person, patient and exam; it is not part of the record.
CREATE TABLE ops.exam_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES ops.staff(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  patient_id uuid NOT NULL REFERENCES ops.patients(id),
  encounter_id uuid REFERENCES ops.encounters(id),
  base_version integer,
  content jsonb NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE NULLS NOT DISTINCT (staff_id,branch_id,patient_id,encounter_id),
  CHECK ((encounter_id IS NULL) = (base_version IS NULL))
);

ALTER TABLE ops.appointments
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by uuid REFERENCES ops.staff(id),
  ADD COLUMN cancel_reason text,
  ADD CONSTRAINT appointments_cancelled CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL) AND (cancelled_at IS NULL) = (cancel_reason IS NULL));
CREATE INDEX appointments_contact ON ops.appointments(contact_number) WHERE cancelled_at IS NULL;
ALTER TABLE ops.appointment_slots ADD COLUMN closed_at timestamptz;
