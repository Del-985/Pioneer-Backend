ALTER TABLE estimates DROP CONSTRAINT estimates_status_check;
ALTER TABLE estimates ADD CONSTRAINT estimates_status_check CHECK (status IN ('draft','sent','accepted','completed','rejected','expired','void'));
CREATE INDEX estimates_completed_customer_idx ON estimates(business_unit_id,customer_id) WHERE status='completed';
