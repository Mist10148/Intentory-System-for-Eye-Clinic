-- One append-only record of who changed what, with the old and new value of each changed field.
-- Stock, sales, payments, exams and prescriptions already keep their own immutable history.
CREATE TABLE ops.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid REFERENCES ops.staff(id),
  branch_id uuid REFERENCES ops.branches(id),
  entity text NOT NULL,
  record_key jsonb NOT NULL,
  action text NOT NULL CHECK (action IN ('created','changed','removed')),
  old_values jsonb NOT NULL DEFAULT '{}',
  new_values jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_log_recent ON ops.audit_log(created_at DESC,id);
CREATE INDEX audit_log_entity ON ops.audit_log(entity,created_at DESC);

CREATE FUNCTION ops.reject_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'The audit log is immutable';
END $$;
CREATE TRIGGER immutable_audit_log BEFORE UPDATE OR DELETE ON ops.audit_log
  FOR EACH ROW EXECUTE FUNCTION ops.reject_audit_change();
CREATE TRIGGER immutable_audit_log_table BEFORE TRUNCATE ON ops.audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION ops.reject_audit_change();

-- Lifts the fields inside a JSON profile to the top level so each one is compared by itself.
CREATE FUNCTION ops.audit_fields(source jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(source->'profile')='object'
    THEN (source-'profile') || (source->'profile') ELSE source END
$$;

-- Arguments: key columns, the branch column (or an empty string), and fields whose values stay out of the log.
CREATE FUNCTION ops.record_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  before jsonb := CASE WHEN TG_OP='INSERT' THEN '{}'::jsonb ELSE ops.audit_fields(to_jsonb(OLD)) END;
  after jsonb := CASE WHEN TG_OP='DELETE' THEN '{}'::jsonb ELSE ops.audit_fields(to_jsonb(NEW)) END;
  subject jsonb := CASE WHEN TG_OP='DELETE' THEN before ELSE after END;
  hidden text[] := string_to_array(TG_ARGV[2],',');
  old_values jsonb;
  new_values jsonb;
BEGIN
  SELECT coalesce(jsonb_object_agg(key,CASE WHEN key=ANY(hidden) THEN '"[hidden]"'::jsonb ELSE value END),'{}') INTO old_values
    FROM jsonb_each(before) WHERE value IS DISTINCT FROM after->key;
  SELECT coalesce(jsonb_object_agg(key,CASE WHEN key=ANY(hidden) THEN '"[hidden]"'::jsonb ELSE value END),'{}') INTO new_values
    FROM jsonb_each(after) WHERE value IS DISTINCT FROM before->key;
  IF TG_OP='UPDATE' AND (old_values-'version'-'updated_at'-'actor_id')='{}' AND (new_values-'version'-'updated_at'-'actor_id')='{}' THEN
    RETURN NULL;
  END IF;
  INSERT INTO ops.audit_log (actor_id,branch_id,entity,record_key,action,old_values,new_values) VALUES (
    nullif(current_setting('ops.actor_id',true),'')::uuid,
    CASE WHEN TG_ARGV[1]<>'' THEN (subject->>TG_ARGV[1])::uuid END,
    TG_TABLE_NAME,
    (SELECT jsonb_object_agg(key,subject->key) FROM unnest(string_to_array(TG_ARGV[0],',')) key),
    CASE TG_OP WHEN 'INSERT' THEN 'created' WHEN 'UPDATE' THEN 'changed' ELSE 'removed' END,
    old_values,new_values);
  RETURN NULL;
END $$;

CREATE TRIGGER audit_branches AFTER INSERT OR UPDATE ON ops.branches
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','id','');
CREATE TRIGGER audit_staff AFTER INSERT OR UPDATE ON ops.staff
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','','subject');
CREATE TRIGGER audit_memberships AFTER INSERT OR UPDATE OR DELETE ON ops.memberships
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('staff_id,branch_id,role','branch_id','');
CREATE TRIGGER audit_products AFTER INSERT OR UPDATE ON ops.products
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','','');
CREATE TRIGGER audit_checkout_prices AFTER INSERT OR UPDATE ON ops.checkout_prices
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('branch_id,product_id','branch_id','');
CREATE TRIGGER audit_reorder_points AFTER UPDATE OF reorder_override ON ops.stock_positions
  FOR EACH ROW WHEN (OLD.reorder_override IS DISTINCT FROM NEW.reorder_override)
  EXECUTE FUNCTION ops.record_change('branch_id,product_id','branch_id','');
CREATE TRIGGER audit_suppliers AFTER INSERT OR UPDATE ON ops.suppliers
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','branch_id','');
CREATE TRIGGER audit_counter_policies AFTER INSERT OR UPDATE ON ops.counter_policies
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('branch_id','branch_id','');
CREATE TRIGGER audit_billing_accounts AFTER INSERT OR UPDATE ON ops.billing_accounts
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','branch_id','');
CREATE TRIGGER audit_patients AFTER INSERT OR UPDATE ON ops.patients
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','home_branch_id','discountId');
CREATE TRIGGER audit_patient_grants AFTER INSERT OR UPDATE ON ops.patient_grants
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('patient_id,branch_id','branch_id','');
CREATE TRIGGER audit_patient_relationships AFTER INSERT OR UPDATE ON ops.patient_relationships
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','','');
CREATE TRIGGER audit_diagnoses AFTER INSERT OR UPDATE ON ops.diagnoses
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','','');
CREATE TRIGGER audit_clinical_issuers AFTER INSERT OR UPDATE ON ops.clinical_issuers
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('staff_id','','');
CREATE TRIGGER audit_clinical_settings AFTER INSERT OR UPDATE ON ops.clinical_settings
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('branch_id','branch_id','');
CREATE TRIGGER audit_staff_records AFTER INSERT OR UPDATE ON ops.staff_records
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','branch_id','');
CREATE TRIGGER audit_staff_identifiers AFTER INSERT OR UPDATE OR DELETE ON ops.staff_identifiers
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('employee_id,field','','value');
CREATE TRIGGER audit_sales_targets AFTER INSERT OR UPDATE ON ops.sales_targets
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('branch_id,staff_id,month','branch_id','');
CREATE TRIGGER audit_commission_rules AFTER INSERT OR UPDATE ON ops.commission_rules
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('branch_id,effective_on','branch_id','');
