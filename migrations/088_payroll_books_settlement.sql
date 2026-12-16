-- Exactly one dedicated Books settlement source journal per recorded payment.
-- A reversed journal still occupies its source slot; any correction is reviewed separately.
CREATE UNIQUE INDEX journal_payroll_payment_settlement_once
 ON journal_entries(source_id)
 WHERE source_type='payroll_payment_settlement' AND source_id IS NOT NULL;
