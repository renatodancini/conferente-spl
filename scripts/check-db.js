import { db, query } from '../src/db.js';
try {
  const result = await query(`SELECT current_database() AS database,
    count(*)::int AS tables,
    count(*) FILTER (WHERE c.relrowsecurity)::int AS protected_tables
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='conferencia' AND c.relkind='r'`);
  const row=result.rows[0];
  if(row.tables!==10 || row.protected_tables!==10) throw new Error('Schema incompleto. Execute npm run db:init.');
  await query('SELECT id FROM conferencia.units LIMIT 1');
  console.log('Conexão PostgreSQL OK; schema conferencia com 10 tabelas e RLS habilitado.');
} catch(error) {
  console.error('Não foi possível validar a conexão:', error.code || error.message);
  process.exitCode=1;
} finally { const store=await db().catch(()=>null); if(store?.end)await store.end(); }
