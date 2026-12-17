ALTER TABLE payroll_filing_packets DROP CONSTRAINT payroll_filing_packets_tax_year_check,
 DROP CONSTRAINT payroll_filing_packets_quarter_check,
 ADD CHECK(tax_year IN (2026,2027)),
 ADD CHECK(quarter BETWEEN 1 AND 4 AND (tax_year=2027 OR quarter>=3));
CREATE TABLE payroll_annual_packets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 legal_entity_id uuid NOT NULL REFERENCES legal_entities(id),
 created_from_business_unit_id uuid NOT NULL REFERENCES business_units(id),
 tax_year integer NOT NULL CHECK(tax_year IN (2026,2027)),
 inputs jsonb NOT NULL, source_digest text NOT NULL, snapshot jsonb NOT NULL,
 created_by_user_id uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX payroll_annual_packets_entity ON payroll_annual_packets(legal_entity_id,created_at DESC);
CREATE TABLE payroll_annual_reviews (
 packet_id uuid PRIMARY KEY REFERENCES payroll_annual_packets(id),
 reviewed_by_user_id uuid NOT NULL REFERENCES users(id), reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER payroll_annual_packets_fixed BEFORE UPDATE OR DELETE ON payroll_annual_packets
 FOR EACH ROW EXECUTE FUNCTION payroll_native_fixed_evidence();
CREATE TRIGGER payroll_annual_reviews_fixed BEFORE UPDATE OR DELETE ON payroll_annual_reviews
 FOR EACH ROW EXECUTE FUNCTION payroll_native_fixed_evidence();
