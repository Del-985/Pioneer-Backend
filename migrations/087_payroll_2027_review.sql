-- Permit 2027 signed W-4 transcription in the gated withholding review candidate.
-- Existing snapshots and tax records remain immutable.
ALTER TABLE payroll_tax_elections
 DROP CONSTRAINT payroll_tax_elections_w4_form_year_check,
 ADD CONSTRAINT payroll_tax_elections_w4_form_year_check CHECK(w4_form_year BETWEEN 2020 AND 2027),
 DROP CONSTRAINT payroll_tax_elections_federal_exemption_year_check,
 ADD CONSTRAINT payroll_tax_elections_federal_exemption_year_check CHECK(federal_exemption_year BETWEEN 2020 AND 2027);
