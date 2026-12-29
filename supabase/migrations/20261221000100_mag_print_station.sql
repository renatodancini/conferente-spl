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
REVOKE ALL ON conferencia.print_stations, conferencia.print_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT,INSERT,UPDATE ON conferencia.print_stations, conferencia.print_queue TO conferencia_backend;
CREATE POLICY backend_access ON conferencia.print_stations FOR ALL TO conferencia_backend USING (true) WITH CHECK (true);
CREATE POLICY backend_access ON conferencia.print_queue FOR ALL TO conferencia_backend USING (true) WITH CHECK (true);
