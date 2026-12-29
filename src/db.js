import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
let database;
let queue = Promise.resolve();
export async function db() {
  if (!database) {
    if (process.env.TEST_DB === '1') database = new PGlite('memory://');
    else if (process.env.DATABASE_URL) {
      const url = new URL(process.env.DATABASE_URL);
      const supabase = /\.(supabase\.co|supabase\.com)$/.test(url.hostname);
      if (supabase) for (const key of ['sslmode','sslcert','sslkey','sslrootcert']) url.searchParams.delete(key);
      database = new pg.Pool({
        connectionString: url.toString(), max: 3,
        connectionTimeoutMillis: 10000, idleTimeoutMillis: 10000,
        ...(supabase ? { ssl: { rejectUnauthorized:true, ...(process.env.DATABASE_CA_CERT ? {ca:process.env.DATABASE_CA_CERT.replaceAll('\\n','\n')} : {}) } } : {}),
      });
      database.on('error', error => console.error(JSON.stringify({event:'database_pool_error',code:error.code || error.name})));
    }
    else {
      throw new Error('Configure DATABASE_URL com a conexão PostgreSQL do Supabase.');
    }
  }
  return database;
}
export async function query(sql, params = []) { return (await db()).query(sql, params); }
export async function transaction(work) {
  const run = async () => {
    const store = await db();
    if (store instanceof PGlite) return store.transaction(work);
    const client = await store.connect();
    try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
    catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  };
  const result = queue.then(run, run); queue = result.catch(() => {}); return result;
}
export async function migrate() {
  const schema = await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  const store = await db();
  if (store instanceof PGlite) await store.exec(schema); else await store.query(schema);
}
