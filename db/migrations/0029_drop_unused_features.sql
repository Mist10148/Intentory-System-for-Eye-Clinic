-- Removes storage for features outside V1: spreadsheet imports, offline stock counts, and discount and refund alerts.
-- This deletes the rows in these tables. Take a backup first if they are still wanted.
-- Stock movements, products, patients, audit entries and alerts already raised all stay.
DROP FUNCTION ops.undo_import_row(uuid,integer);
DROP TABLE ops.import_rows;
DROP TABLE ops.import_batches;

DROP TABLE ops.count_reviews;
DROP TABLE ops.offline_counts;

ALTER TABLE ops.alert_settings
  DROP COLUMN discount_over,
  DROP COLUMN refund_over,
  ALTER COLUMN email_kinds SET DEFAULT ARRAY['daily','variance','late_job','low_stock','prc'];
UPDATE ops.alert_settings SET email_kinds=array_remove(array_remove(email_kinds,'discount'),'refund')
  WHERE email_kinds && ARRAY['discount','refund'];
