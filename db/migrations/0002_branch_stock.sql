CREATE SCHEMA ops;

CREATE TABLE ops.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  address text NOT NULL DEFAULT '' CHECK (length(address) <= 240),
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE ops.staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('demo', 'cognito')),
  subject text NOT NULL,
  name text NOT NULL,
  owner boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (provider, subject)
);

CREATE TABLE ops.memberships (
  staff_id uuid NOT NULL REFERENCES ops.staff(id),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  role text NOT NULL CHECK (role IN ('stock', 'counter', 'optometrist', 'dispensing')),
  PRIMARY KEY (staff_id, branch_id, role)
);
CREATE INDEX memberships_branch ON ops.memberships(branch_id);

CREATE TABLE ops.demo_sessions (
  token_digest text PRIMARY KEY,
  staff_id uuid NOT NULL REFERENCES ops.staff(id),
  expires_at timestamptz NOT NULL
);

CREATE TABLE ops.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text NOT NULL UNIQUE CHECK (sku ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
  barcode text UNIQUE CHECK (barcode ~ '^[A-Z0-9][A-Z0-9._-]{0,59}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  category text NOT NULL CHECK (category IN ('Frames', 'Lenses', 'Contacts', 'Solutions', 'Accessories')),
  variant text NOT NULL DEFAULT '' CHECK (length(variant) <= 120),
  reorder_point integer NOT NULL DEFAULT 0 CHECK (reorder_point BETWEEN 0 AND 999999)
);

-- Mutations affecting a balance serialize on this row.
CREATE TABLE ops.stock_positions (
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  product_id uuid NOT NULL REFERENCES ops.products(id),
  reorder_override integer CHECK (reorder_override BETWEEN 0 AND 999999),
  PRIMARY KEY (branch_id, product_id)
);

CREATE TABLE ops.reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL,
  product_id uuid NOT NULL,
  reference text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  released_at timestamptz,
  UNIQUE (branch_id, product_id, reference),
  FOREIGN KEY (branch_id, product_id) REFERENCES ops.stock_positions(branch_id, product_id)
);

CREATE TABLE ops.movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL,
  product_id uuid NOT NULL,
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  kind text NOT NULL CHECK (kind IN ('opening', 'receipt', 'issue', 'count')),
  quantity_delta integer NOT NULL CHECK (quantity_delta <> 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 240),
  reference text NOT NULL CHECK (length(btrim(reference)) BETWEEN 1 AND 80),
  corrects_id uuid REFERENCES ops.movements(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (branch_id, product_id) REFERENCES ops.stock_positions(branch_id, product_id)
);
CREATE INDEX movements_position ON ops.movements(branch_id, product_id, created_at DESC);

CREATE FUNCTION ops.protect_posted_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Posted movements are immutable';
END;
$$;
CREATE TRIGGER protect_posted_movement BEFORE UPDATE OR DELETE ON ops.movements
FOR EACH ROW EXECUTE FUNCTION ops.protect_posted_movement();

CREATE TABLE ops.adjustment_requests (
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  request_key uuid NOT NULL,
  payload jsonb NOT NULL,
  result jsonb,
  PRIMARY KEY (actor_id, request_key)
);

CREATE VIEW ops.position_balances AS
SELECT s.branch_id, s.product_id, s.reorder_override,
  COALESCE(m.on_hand, 0) AS on_hand, COALESCE(r.reserved, 0) AS reserved
FROM ops.stock_positions s
LEFT JOIN (
  SELECT branch_id, product_id, sum(quantity_delta) AS on_hand
  FROM ops.movements GROUP BY branch_id, product_id
) m USING (branch_id, product_id)
LEFT JOIN (
  SELECT branch_id, product_id, sum(quantity) AS reserved
  FROM ops.reservations WHERE released_at IS NULL GROUP BY branch_id, product_id
) r USING (branch_id, product_id);
