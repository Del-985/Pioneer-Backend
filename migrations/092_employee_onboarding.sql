INSERT INTO permissions(key,description) VALUES
 ('personnel.review','Review confidential employee onboarding and certify employment eligibility'),
 ('personnel.private','Reauthenticate to access payroll identity and protected personnel documents')
 ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
 SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
 WHERE r.key IN ('platform_admin','entity_admin') AND p.key IN ('personnel.review','personnel.private')
 ON CONFLICT DO NOTHING;
ALTER TABLE employees ADD COLUMN onboarding_cycle uuid NOT NULL DEFAULT gen_random_uuid();
CREATE TABLE employment_history (
 cycle uuid PRIMARY KEY,employee_id uuid NOT NULL REFERENCES employees(id),
 hired date, separated date NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION renew_employee_cycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status='terminated' AND NEW.status<>'terminated' THEN
   -- Reversing a mistaken separation before any payout retains the same employment.
   IF NEW.termination_date IS NULL AND NEW.hire_date IS NOT DISTINCT FROM OLD.hire_date THEN
     IF EXISTS(SELECT 1 FROM payroll_run_leave_payout_lines p JOIN payroll_runs r ON r.id=p.payroll_run_id
       WHERE p.employee_id=OLD.id AND p.separation_date=OLD.termination_date AND r.status<>'void') THEN
       RAISE EXCEPTION 'Resolve the separation payout before cancelling termination' USING ERRCODE='23514';
     END IF;
     RETURN NEW;
   END IF;
   IF NEW.hire_date IS NULL OR NEW.hire_date<=coalesce(OLD.termination_date,OLD.hire_date,CURRENT_DATE) THEN
     RAISE EXCEPTION 'Enter the new hire date after separation' USING ERRCODE='23514';
   END IF;
   INSERT INTO employment_history(cycle,employee_id,hired,separated) VALUES(OLD.onboarding_cycle,OLD.id,OLD.hire_date,coalesce(OLD.termination_date,CURRENT_DATE));
   NEW.onboarding_cycle:=gen_random_uuid();
   NEW.termination_date:=NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER employee_return BEFORE UPDATE OF status ON employees FOR EACH ROW EXECUTE FUNCTION renew_employee_cycle();
CREATE TABLE personnel_records(
 id uuid PRIMARY KEY, unit_id uuid NOT NULL REFERENCES business_units(id), employee_id uuid NOT NULL REFERENCES employees(id),
 cycle uuid NOT NULL, kind text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 recorded_by uuid NOT NULL REFERENCES users(id), previous_id uuid REFERENCES personnel_records(id),
 sealed bytea NOT NULL CHECK(octet_length(sealed)>28), digest text NOT NULL CHECK(length(digest)=64)
);
CREATE INDEX personnel_lookup ON personnel_records(employee_id,cycle,kind,recorded_at DESC);
CREATE TRIGGER personnel_retained BEFORE UPDATE OR DELETE ON personnel_records FOR EACH ROW EXECUTE FUNCTION payroll_native_fixed_evidence();
CREATE TABLE personnel_access (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, employee_id uuid NOT NULL REFERENCES employees(id),
 actor uuid NOT NULL REFERENCES users(id), action text NOT NULL, record_id uuid REFERENCES personnel_records(id),
 accessed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX personnel_access_by_employee ON personnel_access(employee_id,accessed_at DESC);
CREATE TRIGGER personnel_access_retained BEFORE UPDATE OR DELETE ON personnel_access FOR EACH ROW EXECUTE FUNCTION payroll_native_fixed_evidence();
-- A missing certificate is never represented as a signed certificate.
DO $$ DECLARE check_name text;
BEGIN
 SELECT conname INTO STRICT check_name FROM pg_constraint WHERE conrelid='payroll_tax_elections'::regclass
   AND contype='c' AND pg_get_constraintdef(oid) LIKE '%signed_federal_w4_on_file%';
 EXECUTE format('ALTER TABLE payroll_tax_elections DROP CONSTRAINT %I',check_name);
END $$;
ALTER TABLE payroll_tax_elections
 ADD COLUMN federal_default boolean NOT NULL DEFAULT false,
 ADD COLUMN ohio_default boolean NOT NULL DEFAULT false,
 ADD COLUMN cycle uuid,
 ADD CONSTRAINT withholding_sources CHECK (
 verified_school_district AND signed_federal_w4_on_file<>federal_default AND signed_ohio_it4_on_file<>ohio_default
 AND (NOT federal_default OR (NOT federal_exempt AND federal_status='single' AND NOT federal_two_jobs
    AND federal_step3_credits_cents=0 AND federal_step4a_income_cents=0 AND federal_step4b_deductions_cents=0 AND federal_step4c_extra_cents=0))
 AND (NOT ohio_default OR (ohio_it4_exemptions=0 AND ohio_extra_cents=0)));
ALTER TABLE payroll_tax_elections DROP CONSTRAINT payroll_tax_elections_employee_id_effective_on_key;
ALTER TABLE payroll_tax_elections ALTER COLUMN created_at SET DEFAULT clock_timestamp();
CREATE INDEX payroll_election_revisions ON payroll_tax_elections(employee_id,effective_on DESC,created_at DESC);
CREATE FUNCTION bind_election_cycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 SELECT onboarding_cycle INTO STRICT NEW.cycle FROM employees WHERE id=NEW.employee_id AND business_unit_id=NEW.business_unit_id;
 RETURN NEW;
END $$;
CREATE TRIGGER assign_election_cycle BEFORE INSERT ON payroll_tax_elections FOR EACH ROW EXECUTE FUNCTION bind_election_cycle();
-- Rehiring permits a second final payout while retaining the previous payout.
ALTER TABLE payroll_run_leave_payout_lines DROP CONSTRAINT payroll_run_leave_payout_lines_employee_id_leave_type_key;
ALTER TABLE payroll_run_leave_payout_lines ADD UNIQUE(employee_id,leave_type,separation_date);
