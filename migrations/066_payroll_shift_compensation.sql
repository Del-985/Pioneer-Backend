CREATE TABLE payroll_shift_compensation (
 time_entry_id uuid PRIMARY KEY REFERENCES employee_time_entries(id) ON DELETE RESTRICT,
 business_unit_id uuid NOT NULL REFERENCES business_units(id) ON DELETE RESTRICT,
 mode text NOT NULL CHECK(mode IN ('hourly','piece_only','hourly_plus_piece')),
 quantity integer NOT NULL CHECK(quantity BETWEEN 0 AND 100000),
 piece_rate_cents integer NOT NULL CHECK(piece_rate_cents BETWEEN 0 AND 1000000),
 bonus_cents integer NOT NULL CHECK(bonus_cents BETWEEN 0 AND 50000000),
 source_start_at timestamptz NOT NULL,source_end_at timestamptz NOT NULL,
 source_unpaid_seconds integer NOT NULL,
 evidence text NOT NULL CHECK(length(evidence) BETWEEN 12 AND 1000),
 reviewed_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 CHECK((mode='hourly' AND quantity=0 AND piece_rate_cents=0) OR (mode<>'hourly' AND piece_rate_cents>0)),
 CHECK(quantity::bigint*piece_rate_cents<=50000000)
);
ALTER TABLE payroll_run_lines ADD COLUMN compensation_snapshot jsonb;
ALTER TABLE payroll_run_lines ADD CONSTRAINT compensation_snapshot_object CHECK(compensation_snapshot IS NULL OR jsonb_typeof(compensation_snapshot) IN ('object','null'));
