import { migrate, query, transaction } from '../src/db.js';
import { hashPassword, required } from '../src/domain.js';
import { randomUUID } from 'node:crypto';
if (process.env.DATABASE_URL) await query('SELECT id FROM conferencia.units LIMIT 0');
else await migrate();
const email = required(process.env.ADMIN_EMAIL, 'ADMIN_EMAIL').toLowerCase();
const password = await hashPassword(process.env.ADMIN_PASSWORD);
const existing = await query('SELECT id FROM conferencia.users WHERE email=$1',[email]);
if (existing.rows.length) throw new Error('Usuário já existe; nenhuma senha foi alterada.');
const unit = randomUUID();
await transaction(async client => {
  await client.query('INSERT INTO conferencia.units VALUES($1,$2)',[unit, process.env.UNIT_NAME || 'Vitorino']);
  await client.query('INSERT INTO conferencia.users(id,unit_id,email,password,role) VALUES($1,$2,$3,$4,$5)',[randomUUID(),unit,email,password,'admin']);
});
console.log('Banco preparado e administrador criado.');
process.exit(0);
