ALTER TABLE orders_order ADD COLUMN customer_name text;
ALTER TABLE orders_bill ADD COLUMN voided_at timestamptz;
ALTER TABLE orders_bill DROP CONSTRAINT orders_bill_order_id_key;
CREATE UNIQUE INDEX current_bill_per_order ON orders_bill(order_id) WHERE voided_at IS NULL;
