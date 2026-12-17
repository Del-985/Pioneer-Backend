CREATE UNIQUE INDEX journal_payroll_tax_remittance_once
 ON journal_entries(source_id)
 WHERE source_type='payroll_tax_remittance' AND source_id IS NOT NULL;
