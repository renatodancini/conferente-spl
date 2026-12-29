import { pathToFileURL } from 'node:url';
import { db, transaction } from '../src/db.js';
import { protectNfeIdentity, protectedIdentityPattern } from '../src/nfe-identity.js';

export async function protectStoredNfeIdentities() {
  protectNfeIdentity('');
  return transaction(async client => {
    await client.query('LOCK TABLE conferencia.documents IN SHARE ROW EXCLUSIVE MODE');
    const { rows } = await client.query(
      'SELECT id, identity FROM conferencia.documents WHERE identity !~ $1',
      [protectedIdentityPattern]
    );
    for (const { id, identity } of rows) {
      await client.query('UPDATE conferencia.documents SET identity=$1 WHERE id=$2',
        [protectNfeIdentity(identity), id]);
    }
    return rows.length;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(`Identificadores protegidos: ${await protectStoredNfeIdentities()}`);
  } catch (error) {
    console.error('Migração de identificadores cancelada.', error.code || error.name);
    process.exitCode = 1;
  } finally {
    const store = await db().catch(() => null);
    if (store?.end) await store.end();
  }
}
