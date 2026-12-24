-- Government numbers and uploaded files are stored encrypted. key_version is null only for rows saved before this
-- migration; npm run db:encrypt converts them.
ALTER TABLE ops.staff_identifiers
  ALTER COLUMN value DROP NOT NULL,
  ADD COLUMN sealed bytea,
  ADD COLUMN last_four text CHECK (length(last_four) <= 4),
  ADD COLUMN key_version smallint,
  ADD CONSTRAINT staff_identifiers_one_form CHECK (
    (value IS NOT NULL AND sealed IS NULL AND last_four IS NULL AND key_version IS NULL)
    OR (value IS NULL AND sealed IS NOT NULL AND last_four IS NOT NULL AND key_version IS NOT NULL));

-- Encryption adds 28 bytes to a file.
ALTER TABLE ops.staff_documents ADD COLUMN key_version smallint,
  DROP CONSTRAINT staff_documents_content_check,
  ADD CONSTRAINT staff_documents_content_check CHECK (octet_length(content) BETWEEN 1 AND 2097180);
ALTER TABLE ops.clinical_documents ADD COLUMN key_version smallint,
  DROP CONSTRAINT clinical_documents_content_check,
  ADD CONSTRAINT clinical_documents_content_check CHECK (octet_length(content) BETWEEN 1 AND 2097180);

DROP TRIGGER audit_staff_identifiers ON ops.staff_identifiers;
CREATE TRIGGER audit_staff_identifiers AFTER INSERT OR UPDATE OR DELETE ON ops.staff_identifiers
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('employee_id,field','','value,sealed,last_four');
