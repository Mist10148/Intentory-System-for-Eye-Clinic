ALTER TABLE ops.stock_positions ADD COLUMN revision bigint NOT NULL DEFAULT 0;

CREATE FUNCTION ops.bump_position_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'DELETE' THEN
    UPDATE ops.stock_positions SET revision=revision+1
    WHERE branch_id=NEW.branch_id AND product_id=NEW.product_id;
  ELSE
    UPDATE ops.stock_positions SET revision=revision+1
    WHERE branch_id=OLD.branch_id AND product_id=OLD.product_id;
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER movement_position_revision AFTER INSERT ON ops.movements
FOR EACH ROW EXECUTE FUNCTION ops.bump_position_revision();
CREATE TRIGGER reservation_position_revision AFTER INSERT OR UPDATE OR DELETE ON ops.reservations
FOR EACH ROW EXECUTE FUNCTION ops.bump_position_revision();

CREATE TABLE ops.checkout_prices (
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  product_id uuid NOT NULL REFERENCES ops.products(id),
  unit_price bigint NOT NULL CHECK (unit_price BETWEEN 1 AND 9999999999),
  PRIMARY KEY (branch_id,product_id)
);
CREATE TABLE ops.counter_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  cashier_id uuid NOT NULL REFERENCES ops.staff(id),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  cash_count bigint CHECK (cash_count >= 0),
  expected_cash bigint CHECK (expected_cash >= 0)
);
CREATE UNIQUE INDEX active_counter_shift ON ops.counter_shifts(branch_id,cashier_id) WHERE closed_at IS NULL;

CREATE TABLE ops.offline_leases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid NOT NULL,
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  staff_id uuid NOT NULL REFERENCES ops.staff(id),
  capability text NOT NULL CHECK (capability IN ('sale','count')),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX offline_lease_scope ON ops.offline_leases(staff_id,branch_id,device_id,capability,expires_at DESC);

CREATE TABLE ops.retail_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  cashier_id uuid NOT NULL REFERENCES ops.staff(id),
  shift_id uuid NOT NULL REFERENCES ops.counter_shifts(id),
  total bigint NOT NULL CHECK (total > 0),
  received bigint NOT NULL CHECK (received >= total),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX retail_sales_shift ON ops.retail_sales(shift_id);
CREATE TABLE ops.retail_sale_lines (
  sale_id uuid NOT NULL REFERENCES ops.retail_sales(id),
  product_id uuid NOT NULL REFERENCES ops.products(id),
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price bigint NOT NULL CHECK (unit_price > 0),
  movement_id uuid NOT NULL UNIQUE REFERENCES ops.movements(id),
  PRIMARY KEY (sale_id,product_id)
);
CREATE TABLE ops.retail_cash_payments (
  sale_id uuid PRIMARY KEY REFERENCES ops.retail_sales(id),
  amount bigint NOT NULL CHECK (amount > 0)
);

CREATE TABLE ops.offline_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  staff_id uuid NOT NULL REFERENCES ops.staff(id),
  lease_id uuid NOT NULL REFERENCES ops.offline_leases(id),
  product_id uuid NOT NULL REFERENCES ops.products(id),
  observed_at timestamptz NOT NULL,
  counted integer NOT NULL CHECK (counted >= 0),
  baseline integer NOT NULL CHECK (baseline >= 0),
  baseline_revision bigint NOT NULL CHECK (baseline_revision >= 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 240),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX offline_counts_branch ON ops.offline_counts(branch_id,created_at DESC);
CREATE TABLE ops.count_reviews (
  count_id uuid PRIMARY KEY REFERENCES ops.offline_counts(id),
  reviewer_id uuid NOT NULL REFERENCES ops.staff(id),
  reviewed_quantity integer NOT NULL CHECK (reviewed_quantity >= 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 240),
  movement_id uuid UNIQUE REFERENCES ops.movements(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ops.offline_commands (
  staff_id uuid NOT NULL REFERENCES ops.staff(id),
  request_key uuid NOT NULL,
  payload jsonb NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY (staff_id,request_key)
);
