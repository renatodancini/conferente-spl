CREATE TABLE IF NOT EXISTS conferencia.print_links(
 id uuid PRIMARY KEY, station uuid NOT NULL REFERENCES conferencia.print_stations(id),
 qr_hash text UNIQUE, session_key text REFERENCES conferencia.sessions(token) ON DELETE CASCADE,
 expires timestamptz NOT NULL, UNIQUE(station,session_key));
ALTER TABLE conferencia.print_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON conferencia.print_links FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON conferencia.print_links TO conferencia_backend;
CREATE POLICY backend_access ON conferencia.print_links FOR ALL TO conferencia_backend USING (true) WITH CHECK (true);
