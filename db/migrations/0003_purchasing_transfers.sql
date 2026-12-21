ALTER TABLE ops.movements DROP CONSTRAINT movements_kind_check;
ALTER TABLE ops.movements ADD CHECK (kind IN (
  'opening', 'receipt', 'issue', 'count', 'purchase_receipt', 'transfer_dispatch', 'transfer_receipt'
));

CREATE TABLE ops.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  contact text NOT NULL DEFAULT '',
  updated_by uuid NOT NULL REFERENCES ops.staff(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, branch_id)
);
CREATE INDEX suppliers_branch ON ops.suppliers(branch_id, name);

CREATE TABLE ops.reorder_defaults (
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  product_id uuid NOT NULL REFERENCES ops.products(id),
  supplier_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 999999),
  unit_cost bigint NOT NULL CHECK (unit_cost BETWEEN 0 AND 9999999999),
  lead_days integer NOT NULL CHECK (lead_days BETWEEN 0 AND 365),
  PRIMARY KEY (branch_id, product_id),
  FOREIGN KEY (supplier_id, branch_id) REFERENCES ops.suppliers(id, branch_id)
);

CREATE TABLE ops.purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  supplier_id uuid NOT NULL,
  supplier_name text NOT NULL,
  expected_date date NOT NULL,
  notes text NOT NULL,
  created_by uuid NOT NULL REFERENCES ops.staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  FOREIGN KEY (supplier_id, branch_id) REFERENCES ops.suppliers(id, branch_id),
  UNIQUE (id, branch_id, supplier_id)
);
CREATE INDEX purchase_orders_branch ON ops.purchase_orders(branch_id, created_at DESC);

CREATE TABLE ops.purchase_lines (
  order_id uuid NOT NULL REFERENCES ops.purchase_orders(id),
  product_id uuid NOT NULL REFERENCES ops.products(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 999999),
  unit_cost bigint NOT NULL CHECK (unit_cost BETWEEN 0 AND 9999999999),
  PRIMARY KEY (order_id, product_id)
);
CREATE INDEX purchase_lines_product ON ops.purchase_lines(product_id, order_id);

CREATE TABLE ops.purchase_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES ops.purchase_orders(id),
  reference text NOT NULL,
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, order_id)
);
CREATE INDEX purchase_receipts_order ON ops.purchase_receipts(order_id);
CREATE TABLE ops.purchase_receipt_lines (
  receipt_id uuid NOT NULL,
  order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 999999),
  movement_id uuid NOT NULL UNIQUE REFERENCES ops.movements(id),
  PRIMARY KEY (receipt_id, product_id),
  FOREIGN KEY (receipt_id, order_id) REFERENCES ops.purchase_receipts(id, order_id),
  FOREIGN KEY (order_id, product_id) REFERENCES ops.purchase_lines(order_id, product_id)
);
CREATE INDEX receipt_lines_order ON ops.purchase_receipt_lines(order_id, product_id);

CREATE TABLE ops.supplier_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  reference text NOT NULL CHECK (length(btrim(reference)) BETWEEN 1 AND 80),
  due_date date NOT NULL,
  amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 999999999999),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (order_id, branch_id, supplier_id) REFERENCES ops.purchase_orders(id, branch_id, supplier_id)
);
CREATE INDEX supplier_bills_order ON ops.supplier_bills(order_id);
CREATE UNIQUE INDEX supplier_bills_reference ON ops.supplier_bills(supplier_id, lower(reference));

CREATE TABLE ops.supplier_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id uuid NOT NULL REFERENCES ops.supplier_bills(id),
  reference text NOT NULL CHECK (length(btrim(reference)) BETWEEN 1 AND 80),
  amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 999999999999),
  paid_date date NOT NULL,
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supplier_payments_bill ON ops.supplier_payments(bill_id);
CREATE UNIQUE INDEX supplier_payments_reference ON ops.supplier_payments(bill_id, lower(reference));

CREATE TABLE ops.transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES ops.branches(id),
  destination_id uuid NOT NULL REFERENCES ops.branches(id),
  notes text NOT NULL,
  created_by uuid NOT NULL REFERENCES ops.staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_transit', 'received')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK (source_id <> destination_id)
);
CREATE INDEX transfers_source ON ops.transfers(source_id, created_at DESC);
CREATE INDEX transfers_destination ON ops.transfers(destination_id, created_at DESC);

CREATE TABLE ops.transfer_lines (
  transfer_id uuid NOT NULL REFERENCES ops.transfers(id),
  product_id uuid NOT NULL REFERENCES ops.products(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 999999),
  PRIMARY KEY (transfer_id, product_id)
);
CREATE TABLE ops.transfer_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id uuid NOT NULL REFERENCES ops.transfers(id),
  action text NOT NULL CHECK (action IN ('dispatch', 'receive', 'discrepancy')),
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (transfer_id, action),
  UNIQUE (id, transfer_id)
);
CREATE TABLE ops.transfer_event_lines (
  event_id uuid NOT NULL,
  transfer_id uuid NOT NULL,
  product_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 0 AND 999999),
  movement_id uuid UNIQUE REFERENCES ops.movements(id),
  PRIMARY KEY (event_id, product_id),
  FOREIGN KEY (event_id, transfer_id) REFERENCES ops.transfer_events(id, transfer_id),
  FOREIGN KEY (transfer_id, product_id) REFERENCES ops.transfer_lines(transfer_id, product_id)
);

CREATE TABLE ops.procurement_requests (
  actor_id uuid NOT NULL REFERENCES ops.staff(id),
  request_key uuid NOT NULL,
  branch_id uuid NOT NULL REFERENCES ops.branches(id),
  payload jsonb NOT NULL,
  result jsonb,
  PRIMARY KEY (actor_id, request_key)
);
