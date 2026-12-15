-- Independent, transactional document sequences for each business unit.
-- Existing document identifiers are deliberately not renumbered.
CREATE TABLE document_number_counters (
 business_unit_id uuid NOT NULL REFERENCES business_units(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('estimate','invoice')),
 last_number numeric(78,0) NOT NULL CHECK (last_number>0),
 PRIMARY KEY (business_unit_id,kind)
);
