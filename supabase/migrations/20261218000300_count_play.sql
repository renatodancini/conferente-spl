ALTER TABLE conferencia.inventories ADD COLUMN IF NOT EXISTS team_plan uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE conferencia.inventories ADD COLUMN IF NOT EXISTS team_started timestamptz;
ALTER TABLE conferencia.inventories ADD COLUMN IF NOT EXISTS team_version integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS conferencia.count_push (
  endpoint text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES conferencia.users(id) ON DELETE CASCADE,
  subscription jsonb NOT NULL,
  updated timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS count_push_user ON conferencia.count_push(user_id);
ALTER TABLE conferencia.count_push ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON conferencia.count_push FROM PUBLIC, anon, authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON conferencia.count_push TO conferencia_backend;
CREATE POLICY backend_access ON conferencia.count_push FOR ALL TO conferencia_backend USING (true) WITH CHECK (true);
