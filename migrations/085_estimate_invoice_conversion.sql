-- A converted invoice retains its source, even after a cancellation or void.
ALTER TABLE invoices ADD COLUMN estimate_id uuid REFERENCES estimates(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX invoices_estimate_conversion_uidx ON invoices(estimate_id) WHERE estimate_id IS NOT NULL;
CREATE SEQUENCE invoice_auto_number_seq START WITH 1 INCREMENT BY 1;
