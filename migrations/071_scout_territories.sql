CREATE TABLE scout_territories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_unit_id uuid NOT NULL REFERENCES business_units(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
 color text NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
 boundary jsonb NOT NULL CHECK (jsonb_typeof(boundary)='array' AND jsonb_array_length(boundary) BETWEEN 3 AND 100),
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 active boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scout_territories_unit ON scout_territories(business_unit_id) WHERE active;
CREATE TABLE scout_territory_assignments (
 territory_id uuid NOT NULL REFERENCES scout_territories(id) ON DELETE CASCADE,
 employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 PRIMARY KEY(territory_id,employee_id)
);
CREATE INDEX scout_territory_assignments_employee ON scout_territory_assignments(employee_id);
