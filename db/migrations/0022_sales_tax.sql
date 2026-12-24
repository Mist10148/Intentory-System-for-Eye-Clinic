-- Sales tax is off until the owner sets a rate. A rate starts on its own date, and each sale keeps the rate it was made with.
CREATE TABLE ops.tax_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  effective_from date NOT NULL,
  basis_points integer NOT NULL CHECK (basis_points BETWEEN 0 AND 5000),
  included boolean NOT NULL,
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX tax_rates_branch ON ops.tax_rates(branch_id,effective_from DESC,created_at DESC);
CREATE TRIGGER immutable_tax_rates BEFORE UPDATE OR DELETE ON ops.tax_rates
  FOR EACH ROW EXECUTE FUNCTION ops.protect_counter_event();
CREATE TRIGGER audit_tax_rates AFTER INSERT ON ops.tax_rates
  FOR EACH ROW EXECUTE FUNCTION ops.record_change('id','branch_id','');

ALTER TABLE ops.counter_sales
  ADD COLUMN tax bigint NOT NULL DEFAULT 0 CHECK (tax >= 0),
  ADD COLUMN tax_basis_points integer NOT NULL DEFAULT 0 CHECK (tax_basis_points BETWEEN 0 AND 5000),
  ADD COLUMN tax_included boolean NOT NULL DEFAULT false,
  ALTER COLUMN total DROP EXPRESSION;
-- The total stays calculated from its parts. Tax already inside the price does not change it.
CREATE FUNCTION ops.total_counter_sale() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.total := NEW.subtotal-NEW.discount+CASE WHEN NEW.tax_included THEN 0 ELSE NEW.tax END;
  RETURN NEW;
END $$;
CREATE TRIGGER total_counter_sale BEFORE INSERT ON ops.counter_sales
  FOR EACH ROW EXECUTE FUNCTION ops.total_counter_sale();
ALTER TABLE ops.counter_sales
  ALTER COLUMN total SET NOT NULL,
  ADD CONSTRAINT counter_sales_total_check CHECK (total=subtotal-discount+CASE WHEN tax_included THEN 0 ELSE tax END);

ALTER TABLE ops.counter_sale_lines ADD COLUMN tax bigint NOT NULL DEFAULT 0 CHECK (tax >= 0);
ALTER TABLE ops.retail_sales
  ADD COLUMN tax bigint NOT NULL DEFAULT 0 CHECK (tax >= 0),
  ADD COLUMN tax_basis_points integer NOT NULL DEFAULT 0 CHECK (tax_basis_points BETWEEN 0 AND 5000),
  ADD COLUMN tax_included boolean NOT NULL DEFAULT false;
