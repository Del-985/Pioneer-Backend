CREATE TABLE scout_mutation_receipts (
 business_unit_id uuid NOT NULL REFERENCES business_units(id) ON DELETE CASCADE,
 mutation_id uuid NOT NULL,
 employee_id uuid NOT NULL REFERENCES employees(id),
 payload_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (business_unit_id, mutation_id)
);
