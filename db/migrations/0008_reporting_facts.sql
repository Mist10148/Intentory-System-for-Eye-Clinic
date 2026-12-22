CREATE VIEW ops.report_sales AS
  SELECT s.id, s.branch_id, s.cashier_id, s.created_at, s.total, false AS legacy
  FROM ops.counter_sales s
  UNION ALL
  SELECT s.id, s.branch_id, s.cashier_id, s.created_at, s.total, true
  FROM ops.retail_sales s;

CREATE VIEW ops.report_sale_events AS
  SELECT id, id AS sale_id, branch_id, cashier_id, created_at AS posted_at, total AS amount,
    'original'::text AS kind, legacy
  FROM ops.report_sales
  UNION ALL
  SELECT c.id, s.id, s.branch_id, s.cashier_id, c.created_at, c.amount, c.kind, false
  FROM ops.counter_sale_corrections c JOIN ops.counter_sales s ON s.id=c.sale_id
  UNION ALL
  SELECT c.id, s.id, s.branch_id, s.cashier_id, c.created_at, c.amount, c.kind, true
  FROM ops.counter_sale_corrections c JOIN ops.retail_sales s ON s.id=c.legacy_sale_id;
