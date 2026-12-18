-- A payroll person survives invitations, credential changes and rehires.
-- Login links are evidence of the same person, not the ongoing payroll key.
ALTER TABLE employees ADD COLUMN payroll_person_id uuid;
UPDATE employees SET payroll_person_id=coalesce(user_id,id);
ALTER TABLE employees ALTER COLUMN payroll_person_id SET NOT NULL;
CREATE INDEX employees_payroll_person_idx ON employees(payroll_person_id);
CREATE TABLE payroll_login_people (
 login_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 person_id uuid NOT NULL
);
INSERT INTO payroll_login_people SELECT DISTINCT user_id,payroll_person_id FROM employees WHERE user_id IS NOT NULL;
CREATE FUNCTION stable_payroll_person() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE mapped uuid;
BEGIN
 IF TG_OP='INSERT' THEN NEW.payroll_person_id:=gen_random_uuid();
 ELSE NEW.payroll_person_id:=OLD.payroll_person_id;
 END IF;
 IF NEW.user_id IS NOT NULL THEN
   INSERT INTO payroll_login_people(login_id,person_id) VALUES (NEW.user_id,NEW.payroll_person_id)
   ON CONFLICT(login_id) DO NOTHING;
   SELECT person_id INTO mapped FROM payroll_login_people WHERE login_id=NEW.user_id;
   IF TG_OP='UPDATE' AND mapped <> OLD.payroll_person_id THEN
     RAISE EXCEPTION 'Login belongs to a different payroll person. Review identity before linking.' USING ERRCODE='23514';
   END IF;
   NEW.payroll_person_id:=mapped;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assign_payroll_person BEFORE INSERT OR UPDATE OF user_id,payroll_person_id ON employees
FOR EACH ROW EXECUTE FUNCTION stable_payroll_person();
-- Reconcile old unlinked and linked history through the employment it belongs to.
-- The append-only payment evidence itself must never be changed.
CREATE VIEW payroll_person_payments AS
 SELECT p.*,e.payroll_person_id::text AS stable_person
 FROM payroll_payments p JOIN employees e ON e.id=p.employee_id AND e.business_unit_id=p.business_unit_id;
CREATE INDEX payroll_history_by_employment ON payroll_payments(legal_entity_id,employee_id,pay_date);
