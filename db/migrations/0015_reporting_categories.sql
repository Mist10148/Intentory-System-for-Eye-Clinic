ALTER TABLE ops.counter_sale_lines ADD COLUMN posted_category text;
ALTER TABLE ops.retail_sale_lines ADD COLUMN posted_category text;

CREATE FUNCTION ops.snapshot_sale_category() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT category INTO NEW.posted_category FROM ops.products WHERE id=NEW.product_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER snapshot_counter_sale_category BEFORE INSERT ON ops.counter_sale_lines
FOR EACH ROW EXECUTE FUNCTION ops.snapshot_sale_category();
CREATE TRIGGER snapshot_retail_sale_category BEFORE INSERT ON ops.retail_sale_lines
FOR EACH ROW EXECUTE FUNCTION ops.snapshot_sale_category();

CREATE INDEX report_payment_posting_window ON ops.counter_payment_events(posted_at,sale_id);
CREATE INDEX report_correction_posting_window ON ops.counter_sale_corrections(created_at,sale_id,legacy_sale_id);
CREATE INDEX report_retail_branch_window ON ops.retail_sales(branch_id,created_at);
CREATE INDEX report_exam_branch_window ON ops.encounters(branch_id,visit_date) WHERE status='finalized';
