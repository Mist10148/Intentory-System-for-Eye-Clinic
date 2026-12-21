CREATE TABLE ops.patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  home_branch_id uuid NOT NULL REFERENCES ops.branches(id),
  first_name text NOT NULL,
  last_name text NOT NULL,
  middle_name text NOT NULL,
  birth_date date NOT NULL,
  profile jsonb NOT NULL,
  merged_into uuid REFERENCES ops.patients(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (id <> merged_into)
);
CREATE INDEX patients_branch ON ops.patients(home_branch_id);
CREATE INDEX patients_alias ON ops.patients(merged_into) WHERE merged_into IS NOT NULL;
CREATE INDEX patients_identity ON ops.patients(birth_date, lower(last_name));

CREATE FUNCTION ops.patient_identity_ids(root uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE identities(id) AS (
    SELECT root
    UNION
    SELECT p.id FROM ops.patients p JOIN identities i ON p.merged_into=i.id
  )
  SELECT id FROM identities
$$;

CREATE TABLE ops.patient_grants (
  patient_id uuid NOT NULL REFERENCES ops.patients(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  active boolean NOT NULL,
  PRIMARY KEY (patient_id, branch_id)
);
CREATE INDEX patient_grants_branch ON ops.patient_grants(branch_id, patient_id) WHERE active;

CREATE TABLE ops.patient_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES ops.patients(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX patient_audit_patient ON ops.patient_audit(patient_id, created_at);
CREATE TABLE ops.patient_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES ops.patients(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  consent_date date NOT NULL,
  storage_allowed boolean NOT NULL,
  recall_allowed boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX patient_consents_latest ON ops.patient_consents(patient_id,created_at DESC,id);

CREATE TABLE ops.patient_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES ops.patients(id),
  related_id uuid NOT NULL REFERENCES ops.patients(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  relation text NOT NULL,
  guardian_authorized boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (patient_id, related_id),
  CHECK (patient_id <> related_id)
);

CREATE TABLE ops.clinical_issuers (
  staff_id uuid PRIMARY KEY REFERENCES ops.staff(id),
  license text NOT NULL
);
CREATE TABLE ops.diagnoses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX diagnoses_name ON ops.diagnoses(lower(name));
INSERT INTO ops.diagnoses (name) VALUES
  ('Myopia'), ('Hyperopia'), ('Astigmatism'), ('Presbyopia'), ('Anisometropia'),
  ('Amblyopia'), ('Strabismus'), ('Dry eye'), ('Conjunctivitis'), ('Pterygium'),
  ('Cataract suspect'), ('Glaucoma suspect'), ('Diabetic eye changes suspect'),
  ('Keratoconus suspect'), ('Normal');
CREATE TABLE ops.clinical_settings (
  branch_id uuid PRIMARY KEY REFERENCES ops.branches(id),
  comparison_threshold numeric(5,2) NOT NULL CHECK (comparison_threshold BETWEEN 0.01 AND 99.99)
);

CREATE TABLE ops.encounters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES ops.patients(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  clinician_id uuid NOT NULL REFERENCES ops.staff(id),
  visit_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','finalized')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0)
);
CREATE INDEX encounters_patient ON ops.encounters(patient_id, visit_date DESC);
CREATE TABLE ops.encounter_versions (
  encounter_id uuid NOT NULL REFERENCES ops.encounters(id),
  version integer NOT NULL,
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  data jsonb NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (encounter_id, version)
);
CREATE TABLE ops.prescriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL,
  encounter_version integer NOT NULL,
  patient_id uuid NOT NULL REFERENCES ops.patients(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  clinician_id uuid NOT NULL REFERENCES ops.staff(id),
  version integer NOT NULL,
  issuer_name text NOT NULL,
  issuer_license text NOT NULL,
  valid_until date NOT NULL,
  follow_up_due date NOT NULL,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (encounter_id, encounter_version) REFERENCES ops.encounter_versions(encounter_id,version),
  UNIQUE (encounter_id, version),
  UNIQUE (encounter_id, encounter_version)
);
CREATE INDEX prescriptions_patient ON ops.prescriptions(patient_id,created_at DESC);
CREATE TABLE ops.dispensing_handoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES ops.patients(id),
  prescription_id uuid NOT NULL REFERENCES ops.prescriptions(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (prescription_id, branch_id)
);

CREATE TABLE ops.clinical_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES ops.patients(id),
  encounter_id uuid REFERENCES ops.encounters(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  name text NOT NULL,
  category text NOT NULL,
  media_type text NOT NULL,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX clinical_documents_patient ON ops.clinical_documents(patient_id, created_at DESC);

CREATE TABLE ops.recalls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES ops.patients(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  prescription_id uuid NOT NULL REFERENCES ops.prescriptions(id),
  cycle_date date NOT NULL,
  channel text NOT NULL,
  status text NOT NULL CHECK (status IN ('queued','failed','delivered','suppressed')),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (patient_id, cycle_date)
);
CREATE TABLE ops.recall_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recall_id uuid NOT NULL REFERENCES ops.recalls(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ops.appointment_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  starts_at timestamptz NOT NULL,
  capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 20),
  created_by uuid NOT NULL REFERENCES ops.staff(id),
  UNIQUE (branch_id, starts_at)
);
CREATE TABLE ops.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_id uuid NOT NULL REFERENCES ops.appointment_slots(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  request_key uuid NOT NULL UNIQUE,
  contact_name text NOT NULL,
  contact_number text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX appointments_slot ON ops.appointments(slot_id);
CREATE INDEX appointments_branch ON ops.appointments(branch_id);

CREATE FUNCTION ops.protect_clinical_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Clinical history is immutable';
END;
$$;
CREATE TRIGGER immutable_encounter_versions BEFORE UPDATE OR DELETE ON ops.encounter_versions
FOR EACH ROW EXECUTE FUNCTION ops.protect_clinical_history();
CREATE TRIGGER immutable_prescriptions BEFORE UPDATE OR DELETE ON ops.prescriptions
FOR EACH ROW EXECUTE FUNCTION ops.protect_clinical_history();
CREATE TRIGGER immutable_patient_audit BEFORE UPDATE OR DELETE ON ops.patient_audit
FOR EACH ROW EXECUTE FUNCTION ops.protect_clinical_history();
CREATE TRIGGER immutable_consents BEFORE UPDATE OR DELETE ON ops.patient_consents
FOR EACH ROW EXECUTE FUNCTION ops.protect_clinical_history();
CREATE TRIGGER immutable_recall_events BEFORE UPDATE OR DELETE ON ops.recall_events
FOR EACH ROW EXECUTE FUNCTION ops.protect_clinical_history();
