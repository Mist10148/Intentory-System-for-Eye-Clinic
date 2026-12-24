-- Records what each spreadsheet import added, so a mistaken import can be taken back.
-- The file itself is not kept.
CREATE TABLE ops.import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('products','stock','patients')),
  branch_id uuid REFERENCES ops.branches(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 160),
  left_out integer NOT NULL CHECK (left_out >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  undone_at timestamptz,
  undone_by uuid REFERENCES ops.staff(id),
  CHECK ((kind='products') = (branch_id IS NULL)),
  CHECK ((undone_at IS NULL) = (undone_by IS NULL))
);
CREATE INDEX import_batches_recent ON ops.import_batches(created_at DESC,id);

-- No foreign key on record_id: undoing an unused product or patient removes that record.
CREATE TABLE ops.import_rows (
  batch_id uuid NOT NULL REFERENCES ops.import_batches(id),
  line integer NOT NULL CHECK (line > 1),
  record_id uuid NOT NULL,
  movement_id uuid REFERENCES ops.movements(id),
  undone_at timestamptz,
  PRIMARY KEY (batch_id,line)
);

CREATE TRIGGER audit_import_batches AFTER INSERT OR UPDATE ON ops.import_batches
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','branch_id','');
CREATE TRIGGER audit_products_removed AFTER DELETE ON ops.products
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','','');
CREATE TRIGGER audit_checkout_prices_removed AFTER DELETE ON ops.checkout_prices
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('branch_id,product_id','branch_id','');
CREATE TRIGGER audit_patients_removed AFTER DELETE ON ops.patients
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','home_branch_id','discountId');

-- The app may not delete products or patients. This function removes only a record that an import added and nobody has
-- used or edited since. A record with any history stays, because its foreign keys refuse the delete.
CREATE FUNCTION ops.undo_import_row(batch uuid, row_line integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  target uuid;
  batch_kind text;
BEGIN
  SELECT r.record_id,b.kind INTO target,batch_kind
    FROM ops.import_rows r JOIN ops.import_batches b ON b.id=r.batch_id
    WHERE r.batch_id=batch AND r.line=row_line AND r.undone_at IS NULL FOR UPDATE OF r;
  IF target IS NULL OR batch_kind NOT IN ('products','patients') THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM ops.audit_log WHERE entity=batch_kind AND action='changed' AND record_key=jsonb_build_object('id',target)) THEN
    RETURN false;
  END IF;
  BEGIN
    IF batch_kind='products' THEN
      DELETE FROM ops.checkout_prices WHERE product_id=target;
      DELETE FROM ops.products WHERE id=target;
    ELSE
      DELETE FROM ops.patients WHERE id=target;
    END IF;
  EXCEPTION WHEN foreign_key_violation THEN
    RETURN false;
  END;
  UPDATE ops.import_rows SET undone_at=clock_timestamp() WHERE batch_id=batch AND line=row_line;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION ops.undo_import_row(uuid,integer) FROM PUBLIC;
