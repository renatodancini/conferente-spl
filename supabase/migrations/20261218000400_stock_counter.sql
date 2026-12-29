BEGIN;
ALTER TABLE conferencia.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE conferencia.users ADD CONSTRAINT users_role_check CHECK (role IN ('admin','operator','superadmin','counter'));
COMMIT;
