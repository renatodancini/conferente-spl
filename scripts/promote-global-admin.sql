-- Executar apenas na conta administrativa designada para todas as unidades.
BEGIN;
WITH promoted AS (
  UPDATE conferencia.users SET role='superadmin'
  WHERE email='admin@conferencia.local' AND active=true AND role='admin'
  RETURNING id,unit_id,email
)
INSERT INTO conferencia.audit(id,unit_id,user_id,operation,detail)
SELECT gen_random_uuid(),unit_id,id,'promote_global_admin',
  jsonb_build_object('email',email,'before','admin','after','superadmin')
FROM promoted;
COMMIT;
