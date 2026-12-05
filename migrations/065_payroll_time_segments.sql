-- Preserve historical whole-shift payroll lines and allow nonoverlapping segments.
ALTER TABLE payroll_run_lines ADD COLUMN segment_start_at timestamptz, ADD COLUMN segment_end_at timestamptz;
UPDATE payroll_run_lines l SET segment_start_at=t.clock_in_at,segment_end_at=t.clock_out_at
 FROM employee_time_entries t WHERE t.id=l.time_entry_id;
ALTER TABLE payroll_run_lines ALTER COLUMN segment_start_at SET NOT NULL,
 ALTER COLUMN segment_end_at SET NOT NULL,
 ADD CONSTRAINT payroll_segment_nonempty CHECK(segment_end_at>segment_start_at),
 DROP CONSTRAINT payroll_run_lines_time_entry_id_key,
 ADD CONSTRAINT payroll_segment_unique UNIQUE(time_entry_id,segment_start_at);
CREATE OR REPLACE FUNCTION prevent_overlapping_payroll_segments() RETURNS trigger AS $$
DECLARE entry employee_time_entries%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.time_entry_id::text,65001));
 SELECT * INTO entry FROM employee_time_entries WHERE id=NEW.time_entry_id;
 -- Legacy writers that omit segment bounds retain whole-shift behavior.
 NEW.segment_start_at=coalesce(NEW.segment_start_at,entry.clock_in_at);
 NEW.segment_end_at=coalesce(NEW.segment_end_at,entry.clock_out_at);
 IF NOT FOUND OR entry.clock_out_at IS NULL OR entry.review_status <> 'approved'
 OR NEW.employee_id<>entry.employee_id OR NEW.business_unit_id<>entry.business_unit_id
 OR NEW.segment_start_at<entry.clock_in_at OR NEW.segment_end_at>entry.clock_out_at THEN
 RAISE EXCEPTION 'Payroll segment must belong to approved source time';
 END IF;
 IF EXISTS(SELECT 1 FROM payroll_run_lines l WHERE l.time_entry_id=NEW.time_entry_id AND l.id<>NEW.id
 AND tstzrange(l.segment_start_at,l.segment_end_at,'[)') && tstzrange(NEW.segment_start_at,NEW.segment_end_at,'[)')) THEN
 RAISE EXCEPTION 'Payroll time segment overlaps an existing payroll line';
 END IF;
 RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER payroll_segment_no_overlap BEFORE INSERT OR UPDATE ON payroll_run_lines
 FOR EACH ROW EXECUTE FUNCTION prevent_overlapping_payroll_segments();
