ALTER TABLE ops.memberships DROP CONSTRAINT memberships_role_check;
ALTER TABLE ops.memberships ADD CHECK (role IN ('stock','counter','optometrist','dispensing','manager'));

CREATE TABLE ops.counter_policies (
  branch_id uuid PRIMARY KEY REFERENCES ops.branches(id),
  statutory_basis_points integer NOT NULL DEFAULT 0 CHECK (statutory_basis_points BETWEEN 0 AND 10000),
  eligible_categories text[] NOT NULL DEFAULT '{}',
  referral_centavos bigint NOT NULL DEFAULT 0 CHECK (referral_centavos >= 0)
);

CREATE TABLE ops.billing_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('company','hmo')),
  UNIQUE (branch_id,kind,name)
);

CREATE TABLE ops.counter_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  cashier_id uuid NOT NULL REFERENCES ops.staff(id),
  shift_id uuid NOT NULL REFERENCES ops.counter_shifts(id),
  patient_id uuid REFERENCES ops.patients(id),
  prescription_id uuid REFERENCES ops.prescriptions(id),
  account_id uuid REFERENCES ops.billing_accounts(id),
  guarantee_reference text,
  external_reference text,
  subtotal bigint NOT NULL CHECK (subtotal > 0),
  discount bigint NOT NULL CHECK (discount BETWEEN 0 AND subtotal),
  discount_kind text CHECK (discount_kind IN ('senior','pwd','referral')),
  discount_basis jsonb NOT NULL DEFAULT '{}',
  referral_patient_id uuid REFERENCES ops.patients(id),
  total bigint GENERATED ALWAYS AS (subtotal-discount) STORED,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((account_id IS NULL) = (guarantee_reference IS NULL)),
  CHECK (account_id IS NULL OR patient_id IS NOT NULL)
);
CREATE INDEX counter_sales_branch ON ops.counter_sales(branch_id,created_at DESC);
CREATE INDEX counter_sales_shift ON ops.counter_sales(shift_id);
CREATE INDEX counter_sales_patient ON ops.counter_sales(patient_id);

CREATE TABLE ops.optical_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  patient_id uuid NOT NULL REFERENCES ops.patients(id),
  prescription_id uuid REFERENCES ops.prescriptions(id),
  sale_id uuid UNIQUE REFERENCES ops.counter_sales(id),
  lab text NOT NULL,
  supplier text NOT NULL,
  instructions text NOT NULL,
  promised_on date NOT NULL,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','at_lab','ready','collected','cancelled')),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  at_lab_at timestamptz,
  ready_at timestamptz
);
CREATE INDEX optical_jobs_branch ON ops.optical_jobs(branch_id,status,promised_on);
CREATE INDEX optical_jobs_patient ON ops.optical_jobs(patient_id);

CREATE TABLE ops.optical_job_components (
  job_id uuid NOT NULL REFERENCES ops.optical_jobs(id),
  product_id uuid NOT NULL REFERENCES ops.products(id),
  reservation_id uuid NOT NULL UNIQUE REFERENCES ops.reservations(id),
  issue_id uuid UNIQUE REFERENCES ops.movements(id),
  PRIMARY KEY (job_id,product_id)
);

CREATE TABLE ops.optical_job_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES ops.optical_jobs(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  kind text NOT NULL CHECK (kind IN ('reserved','at_lab','ready','collected','cancelled','move_back','remake','warranty')),
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX optical_job_events_job ON ops.optical_job_events(job_id,created_at);

CREATE TABLE ops.counter_sale_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES ops.counter_sales(id),
  product_id uuid NOT NULL REFERENCES ops.products(id),
  sku text NOT NULL,
  name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price bigint NOT NULL CHECK (unit_price > 0),
  discount bigint NOT NULL CHECK (discount BETWEEN 0 AND quantity*unit_price),
  job_id uuid REFERENCES ops.optical_jobs(id),
  issue_id uuid UNIQUE REFERENCES ops.movements(id),
  CHECK ((job_id IS NULL) <> (issue_id IS NULL))
);
CREATE INDEX counter_sale_lines_sale ON ops.counter_sale_lines(sale_id);

CREATE TABLE ops.counter_payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES ops.counter_sales(id),
  shift_id uuid NOT NULL REFERENCES ops.counter_shifts(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  tender text NOT NULL CHECK (tender IN ('cash','card','ewallet','company','hmo')),
  amount bigint NOT NULL CHECK (amount <> 0),
  cash_received bigint CHECK (cash_received >= amount),
  reference text CHECK (length(btrim(reference)) BETWEEN 1 AND 80),
  reverses_id uuid REFERENCES ops.counter_payment_events(id),
  posted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((amount < 0) = (reverses_id IS NOT NULL)),
  CHECK (tender = 'cash' OR reference IS NOT NULL)
);
CREATE INDEX counter_payment_sale ON ops.counter_payment_events(sale_id);
CREATE INDEX counter_payment_shift ON ops.counter_payment_events(shift_id);
CREATE INDEX counter_payment_reverse ON ops.counter_payment_events(reverses_id);
CREATE UNIQUE INDEX counter_payment_external ON ops.counter_payment_events(tender,reference)
  WHERE tender <> 'cash' AND amount > 0;
CREATE UNIQUE INDEX counter_refund_external ON ops.counter_payment_events(tender,reference)
  WHERE tender <> 'cash' AND amount < 0;

CREATE TABLE ops.counter_sale_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid REFERENCES ops.counter_sales(id),
  legacy_sale_id uuid REFERENCES ops.retail_sales(id),
  kind text NOT NULL CHECK (kind IN ('sale','job')),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  amount bigint NOT NULL CHECK (amount <= 0),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (sale_id,kind),
  UNIQUE (legacy_sale_id,kind),
  CHECK ((sale_id IS NULL) <> (legacy_sale_id IS NULL)),
  CHECK (legacy_sale_id IS NULL OR kind='sale')
);

CREATE TABLE ops.legacy_cash_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL UNIQUE REFERENCES ops.retail_cash_payments(sale_id),
  shift_id uuid NOT NULL REFERENCES ops.counter_shifts(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  amount bigint NOT NULL CHECK (amount < 0),
  posted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE ops.counter_stock_returns (
  correction_id uuid NOT NULL REFERENCES ops.counter_sale_corrections(id),
  movement_id uuid NOT NULL UNIQUE REFERENCES ops.movements(id),
  PRIMARY KEY (correction_id,movement_id)
);

ALTER TABLE ops.counter_shifts ADD COLUMN opening_cash bigint NOT NULL DEFAULT 0 CHECK (opening_cash >= 0);
ALTER TABLE ops.counter_shifts ADD COLUMN close_summary jsonb;
ALTER TABLE ops.counter_shifts DROP CONSTRAINT counter_shifts_expected_cash_check;
CREATE TABLE ops.shift_reviews (
  shift_id uuid PRIMARY KEY REFERENCES ops.counter_shifts(id),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE OR REPLACE VIEW ops.counter_posted_payments AS
  SELECT p.id,p.sale_id,p.shift_id,s.branch_id,p.tender,p.amount,p.posted_at FROM ops.counter_payment_events p
  JOIN ops.counter_sales s ON s.id=p.sale_id
  UNION ALL
  SELECT s.id,s.id,s.shift_id,s.branch_id,'cash',p.amount,s.created_at
  FROM ops.retail_sales s JOIN ops.retail_cash_payments p ON p.sale_id=s.id
  UNION ALL
  SELECT p.id,s.id,p.shift_id,s.branch_id,'cash',p.amount,p.posted_at
  FROM ops.retail_sales s JOIN ops.legacy_cash_refunds p ON p.sale_id=s.id;

CREATE FUNCTION ops.protect_counter_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Posted counter events are immutable';
END;
$$;

CREATE TRIGGER immutable_counter_sales BEFORE UPDATE OR DELETE ON ops.counter_sales
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
CREATE TRIGGER immutable_counter_lines BEFORE UPDATE OR DELETE ON ops.counter_sale_lines
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
CREATE TRIGGER immutable_counter_payments BEFORE UPDATE OR DELETE ON ops.counter_payment_events
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
CREATE TRIGGER immutable_counter_corrections BEFORE UPDATE OR DELETE ON ops.counter_sale_corrections
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
CREATE TRIGGER immutable_counter_job_events BEFORE UPDATE OR DELETE ON ops.optical_job_events
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
CREATE TRIGGER immutable_counter_returns BEFORE UPDATE OR DELETE ON ops.counter_stock_returns
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
CREATE TRIGGER immutable_legacy_cash_refunds BEFORE UPDATE OR DELETE ON ops.legacy_cash_refunds
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
CREATE TRIGGER immutable_retail_sales BEFORE UPDATE OR DELETE ON ops.retail_sales
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
CREATE TRIGGER immutable_retail_lines BEFORE UPDATE OR DELETE ON ops.retail_sale_lines
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
CREATE TRIGGER immutable_retail_payments BEFORE UPDATE OR DELETE ON ops.retail_cash_payments
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
CREATE TRIGGER immutable_shift_reviews BEFORE UPDATE OR DELETE ON ops.shift_reviews
FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
