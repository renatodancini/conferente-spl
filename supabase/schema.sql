CREATE SCHEMA IF NOT EXISTS conferencia;
CREATE TABLE IF NOT EXISTS conferencia.units(id uuid PRIMARY KEY, name text NOT NULL);
  CREATE TABLE IF NOT EXISTS conferencia.users(id uuid PRIMARY KEY, unit_id uuid NOT NULL REFERENCES conferencia.units(id), email text UNIQUE NOT NULL, password text NOT NULL, role text NOT NULL CHECK(role IN ('admin','operator','superadmin','counter')), active boolean NOT NULL DEFAULT true);
  CREATE TABLE IF NOT EXISTS conferencia.sessions(token text PRIMARY KEY, user_id uuid NOT NULL REFERENCES conferencia.users(id), expires timestamptz NOT NULL);
  CREATE TABLE IF NOT EXISTS conferencia.login_attempts(key text PRIMARY KEY, attempts int NOT NULL, updated timestamptz NOT NULL);
  CREATE TABLE IF NOT EXISTS conferencia.locations(unit_id uuid REFERENCES conferencia.units(id), code text NOT NULL, message text NOT NULL, enabled boolean NOT NULL DEFAULT true, PRIMARY KEY(unit_id,code));
  CREATE TABLE IF NOT EXISTS conferencia.batches(id uuid PRIMARY KEY, unit_id uuid REFERENCES conferencia.units(id), name text NOT NULL, status text NOT NULL DEFAULT 'open', created timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS conferencia.documents(id uuid PRIMARY KEY, unit_id uuid REFERENCES conferencia.units(id), batch_id uuid REFERENCES conferencia.batches(id), identity text NOT NULL, number text NOT NULL, UNIQUE(unit_id,identity));
  CREATE TABLE IF NOT EXISTS conferencia.items(id uuid PRIMARY KEY, document_id uuid REFERENCES conferencia.documents(id), code text NOT NULL, barcode text, description text NOT NULL, expected numeric(20,6) NOT NULL, counted numeric(20,6) NOT NULL DEFAULT 0, measure text);
  CREATE TABLE IF NOT EXISTS conferencia.labels(id uuid PRIMARY KEY, unit_id uuid REFERENCES conferencia.units(id), code text NOT NULL, description text NOT NULL, location text NOT NULL);
  CREATE TABLE IF NOT EXISTS conferencia.audit(id uuid PRIMARY KEY, unit_id uuid REFERENCES conferencia.units(id), user_id uuid REFERENCES conferencia.users(id), operation text NOT NULL, detail jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now());
  CREATE INDEX IF NOT EXISTS items_document_idx ON conferencia.items(document_id);
  CREATE INDEX IF NOT EXISTS documents_batch_idx ON conferencia.documents(batch_id);
  CREATE INDEX IF NOT EXISTS audit_unit_idx ON conferencia.audit(unit_id,created);
  CREATE INDEX IF NOT EXISTS sessions_user_idx ON conferencia.sessions(user_id);
ALTER TABLE conferencia.units ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SCHEMA conferencia FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON SCHEMA conferencia FROM anon;
    REVOKE ALL ON ALL TABLES IN SCHEMA conferencia FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON SCHEMA conferencia FROM authenticated;
    REVOKE ALL ON ALL TABLES IN SCHEMA conferencia FROM authenticated;
  END IF;
END $$;
ALTER TABLE conferencia.units ADD COLUMN IF NOT EXISTS company text NOT NULL DEFAULT 'INGA'
  CHECK (company IN ('INGA','MAGPARANA','JUMASA'));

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
ALTER TABLE conferencia.inventory_lines ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES conferencia.users(id);
ALTER TABLE conferencia.inventory_lines ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE conferencia.inventory_lines ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES conferencia.users(id);
ALTER TABLE conferencia.inventory_lines ADD COLUMN IF NOT EXISTS count_note text;
ALTER TABLE conferencia.inventory_lines ADD COLUMN IF NOT EXISTS source_data jsonb;
CREATE INDEX IF NOT EXISTS inventory_counter_idx ON conferencia.inventory_lines(assigned_to,inventory_id) WHERE assigned_to IS NOT NULL;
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

CREATE TABLE IF NOT EXISTS conferencia.print_stations(
 id uuid PRIMARY KEY, unit_id uuid UNIQUE REFERENCES conferencia.units(id),
 owner_id uuid NOT NULL REFERENCES conferencia.users(id), printer text NOT NULL,
 secret_hash text UNIQUE NOT NULL, seen timestamptz, ready boolean NOT NULL DEFAULT false);
CREATE TABLE IF NOT EXISTS conferencia.print_queue(
 id uuid PRIMARY KEY, station uuid NOT NULL REFERENCES conferencia.print_stations(id),
 requester uuid NOT NULL REFERENCES conferencia.users(id), payload jsonb NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','submitted','failed','cancelled')),
 created timestamptz NOT NULL DEFAULT now(), changed timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS print_queue_pending ON conferencia.print_queue(station,status,created);
ALTER TABLE conferencia.print_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.print_stations ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS conferencia.print_links(
 id uuid PRIMARY KEY, station uuid NOT NULL REFERENCES conferencia.print_stations(id),
 qr_hash text UNIQUE, session_key text REFERENCES conferencia.sessions(token) ON DELETE CASCADE,
 expires timestamptz NOT NULL, UNIQUE(station,session_key));
ALTER TABLE conferencia.print_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE conferencia.print_stations ADD COLUMN IF NOT EXISTS edge_mode boolean NOT NULL DEFAULT false;
ALTER TABLE conferencia.print_links ADD COLUMN IF NOT EXISTS device_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS print_links_device ON conferencia.print_links(station,device_hash);
