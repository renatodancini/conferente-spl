BEGIN;
CREATE TABLE IF NOT EXISTS conferencia.inventories (
  id uuid PRIMARY KEY,
  unit_id uuid NOT NULL REFERENCES conferencia.units(id),
  owner_id uuid NOT NULL REFERENCES conferencia.users(id),
  name text NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  closed timestamptz
);
CREATE TABLE IF NOT EXISTS conferencia.inventory_lines (
  inventory_id uuid NOT NULL REFERENCES conferencia.inventories(id),
  key_code text NOT NULL,
  code text NOT NULL,
  description text NOT NULL,
  expected numeric(20,6),
  counted numeric(20,6) NOT NULL DEFAULT 0 CHECK (counted >= 0),
  PRIMARY KEY (inventory_id,key_code)
);
ALTER TABLE conferencia.inventories ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.inventory_lines ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON conferencia.inventories, conferencia.inventory_lines FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON conferencia.inventories, conferencia.inventory_lines TO conferencia_backend;
CREATE POLICY backend_access ON conferencia.inventories FOR ALL TO conferencia_backend USING (true) WITH CHECK (true);
CREATE POLICY backend_access ON conferencia.inventory_lines FOR ALL TO conferencia_backend USING (true) WITH CHECK (true);
COMMIT;
