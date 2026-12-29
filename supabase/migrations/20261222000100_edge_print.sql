ALTER TABLE conferencia.print_stations ADD COLUMN IF NOT EXISTS edge_mode boolean NOT NULL DEFAULT false;
ALTER TABLE conferencia.print_links ADD COLUMN IF NOT EXISTS device_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS print_links_device ON conferencia.print_links(station,device_hash);
