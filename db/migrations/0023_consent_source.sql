-- A child's consent comes from a parent or guardian, so each choice records who gave it.
ALTER TABLE ops.patient_consents
  ADD COLUMN given_by text NOT NULL DEFAULT '',
  ADD COLUMN relation text NOT NULL DEFAULT '';
