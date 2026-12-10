CREATE TABLE scout_field_grants (
 employee_id uuid PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
 granted_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz
);
CREATE TABLE scout_field_snapshots (
 business_unit_id uuid PRIMARY KEY REFERENCES business_units(id) ON DELETE CASCADE,
 snapshot jsonb NOT NULL DEFAULT '{"properties":[],"leads":[],"appointments":[]}'::jsonb,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (octet_length(snapshot::text) <= 8388608)
);
