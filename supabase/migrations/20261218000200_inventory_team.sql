ALTER TABLE conferencia.inventory_lines ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES conferencia.users(id);
ALTER TABLE conferencia.inventory_lines ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE conferencia.inventory_lines ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES conferencia.users(id);
ALTER TABLE conferencia.inventory_lines ADD COLUMN IF NOT EXISTS count_note text;
ALTER TABLE conferencia.inventory_lines ADD COLUMN IF NOT EXISTS source_data jsonb;
CREATE INDEX IF NOT EXISTS inventory_counter_idx ON conferencia.inventory_lines(assigned_to,inventory_id) WHERE assigned_to IS NOT NULL;
