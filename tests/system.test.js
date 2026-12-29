import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
process.env.TEST_DB='1';
process.env.NFE_IDENTITY_HMAC_KEY='a1'.repeat(32);
const {default:app}=await import('../src/app.js');
const {query,migrate}=await import('../src/db.js');
const {hashPassword,parseNfe,readCsv,csv}=await import('../src/domain.js');
const {protectStoredNfeIdentities}=await import('../scripts/protect-nfe-identities.js');
const {protectNfeIdentity}=await import('../src/nfe-identity.js');
let a,b,operator,item,batch;
const xml=await readFile(new URL('../samples/nfe-exemplo.xml',import.meta.url),'utf8');
before(async()=>{
  await migrate();
  const password=await hashPassword('UmaSenhaSegura123!');
  for(const [email,role] of [['a@test.com','admin'],['b@test.com','admin'],['operator@test.com','operator']]){
    const unit=email.startsWith('operator')?(await query("SELECT unit_id FROM conferencia.users WHERE email='a@test.com'")).rows[0].unit_id:randomUUID();
    if(!email.startsWith('operator'))await query('INSERT INTO conferencia.units VALUES($1,$2)',[unit,email]);
    await query('INSERT INTO conferencia.users(id,unit_id,email,password,role) VALUES($1,$2,$3,$4,$5)',[randomUUID(),unit,email,password,role]);
  }
  [a,b,operator]=[request.agent(app),request.agent(app),request.agent(app)];
  for(const [agent,email] of [[a,'a@test.com'],[b,'b@test.com'],[operator,'operator@test.com']])await agent.post('/api/login').send({email,password:'UmaSenhaSegura123!'}).expect(200);
});
test('XML mantém códigos, decimais, rejeita entidades e XML malformado',()=>{
  const doc=parseNfe(xml);assert.equal(doc.items[0].code,'000123');assert.equal(doc.items[1].expected,'1.25');
  assert.throws(()=>parseNfe('<!DOCTYPE foo><NFe/>'));assert.throws(()=>parseNfe('<NFe>'));assert.throws(()=>parseNfe(xml.replace('4.00','3.10').replace('versao="4.00"','versao="3.10"')));
});
test('CSV aceita BOM, dois separadores, aspas e rejeita linhas ruins',()=>{
  assert.equal(readCsv('\uFEFFbarcode_code;custom_message\n0001;"A;B"','locations')[0].message,'A;B');
  assert.equal(readCsv('barcode_code,custom_message\n0001,"A,B"','locations')[0].code,'0001');
  assert.throws(()=>readCsv('codigo;descricao;locacao\n;abc;x','labels'),/Linha 2/);
  assert.match(csv([['=HYPERLINK("x")']]),/'=HYPERLINK/);
});
test('autenticação, logout e origem protegidos',async()=>{
  await request(app).get('/api/state').expect(401);
  await a.post('/api/labels').set('Origin','https://evil.test').send({code:'x'}).expect(403);
  await request(app).post('/api/login').send({email:'a@test.com',password:'errada'}).expect(401);
});
test('importação atômica, duplicidade e isolamento entre unidades',async()=>{
  const r=await a.post('/api/import/xml').send({files:[{name:'teste.xml',content:xml}]}).expect(200);batch=r.body.batch;
  let data=(await a.get('/api/state').expect(200)).body;assert.equal(data.items.length,2);item=data.items[0];
  assert.equal((await b.get('/api/state')).body.items.length,0);
  await a.post('/api/import/xml').send({files:[{name:'teste.xml',content:xml}]}).expect(409);
  data=(await a.get('/api/state')).body;assert.equal(data.batches.length,1);
  await b.patch('/api/items/'+item.id).send({counted:'1',previous:'0'}).expect(404);
});
test('contagem, conflito de edição, fechamento e reabertura',async()=>{
  await a.patch('/api/items/'+item.id).send({counted:'1.125',previous:'0'}).expect(200);
  await a.patch('/api/items/'+item.id).send({counted:'2',previous:'0'}).expect(409);
  await a.patch('/api/items/'+item.id).send({counted:'-1',previous:'1.125'}).expect(400);
  await a.patch('/api/batches/'+batch).send({status:'closed'}).expect(200);
  await a.patch('/api/items/'+item.id).send({counted:'2',previous:'1.125'}).expect(409);
  await operator.patch('/api/batches/'+batch).send({status:'open'}).expect(403);
  await a.patch('/api/batches/'+batch).send({status:'open'}).expect(200);
});
test('protege identificadores fiscais sem perder a deduplicação de notas antigas',async()=>{
  const unit=(await b.get('/api/me')).body.unit_id;
  const fallbackXml=xml.replace(/\sId="[^"]*"/,'')
    .replace(/<CNPJ>[^<]+<\/CNPJ>/,'<CPF>12345678901</CPF>');
  const doc=parseNfe(fallbackXml);
  assert.match(doc.identity,/^12345678901:/);
  const {rows:[batch]}=await query('INSERT INTO conferencia.batches(id,unit_id,name) VALUES($1,$2,$3) RETURNING id',[randomUUID(),unit,'Legado']);
  await query('INSERT INTO conferencia.documents(id,unit_id,batch_id,identity,number) VALUES($1,$2,$3,$4,$5)',[randomUUID(),unit,batch.id,doc.identity,doc.number]);
  const payload={files:[{name:'teste.xml',content:fallbackXml}]};
  await b.post('/api/import/xml').send(payload).expect(503);
  assert.equal(await protectStoredNfeIdentities(),1);
  assert.equal(await protectStoredNfeIdentities(),0);
  const {rows:[saved]}=await query('SELECT identity,number FROM conferencia.documents WHERE batch_id=$1',[batch.id]);
  assert.deepEqual(saved,{identity:protectNfeIdentity(doc.identity),number:doc.number});
  await b.post('/api/import/xml').send(payload).expect(409);
  const fresh=await a.post('/api/import/xml').send(payload).expect(200);
  const result=await query('SELECT identity FROM conferencia.documents WHERE batch_id=$1',[fresh.body.batch]);
  assert.equal(result.rows[0].identity,saved.identity);
  await a.post('/api/import/xml').send(payload).expect(409);
});
test('locações, exportação e etiquetas persistem por unidade',async()=>{
  await a.post('/api/locations').send({code:'000123',message:'A-02',enabled:false}).expect(200);
  await a.post('/api/import/locations').send({content:'barcode_code,custom_message\n000456,B-02'}).expect(200);
  const data=(await a.get('/api/state')).body;assert.equal(data.locations.length,2);assert.equal(data.locations[0].enabled,false);
  assert.equal((await b.get('/api/state')).body.locations.length,0);
  const exported=await a.get('/api/export/locations').expect(200);assert.match(exported.text,/000123/);
  await a.post('/api/labels').send({code:''}).expect(400);
  await a.post('/api/import/labels').send({content:'codigo;descricao;locacao\n0001;Produto;A1'}).expect(200);
  const label=(await a.get('/api/state')).body.labels[0];
  await b.delete('/api/labels/'+label.id).send({}).expect(200);
  assert.equal((await a.get('/api/state')).body.labels.length,1);
  await a.delete('/api/labels/'+label.id).send({}).expect(200);
  assert.equal((await a.get('/api/state')).body.labels.length,0);
  assert.ok((await a.get('/api/audit').expect(200)).body.length>0);
});
test('administrador geral acessa unidades e administra usuários sem permitir elevação local',async()=>{
  const home=(await a.get('/api/me')).body.unit_id;
  const id=randomUUID();
  await query('INSERT INTO conferencia.users(id,unit_id,email,password,role) VALUES($1,$2,$3,$4,$5)',[id,home,'global@test.com',await hashPassword('SenhaGlobalSegura123!'),'superadmin']);
  const global=request.agent(app);
  await global.post('/api/login').send({email:'global@test.com',password:'SenhaGlobalSegura123!'}).expect(200);
  assert.equal((await global.get('/api/units')).body.length,2);
  const created=await global.post('/api/units').send({name:'Nova unidade'}).expect(201);
  const unit=created.body.id;
  await a.post('/api/units').send({name:'Proibida'}).expect(403);
  await a.get('/api/state').set('X-Unit-Id',unit).expect(200);await a.post('/api/labels').set('X-Unit-Id',unit).send({code:'BLOCKED'}).expect(403);
  await operator.get('/api/state').set('X-Unit-Id',unit).expect(403);
  await a.post('/api/users').send({email:'escalada@test.com',password:'SenhaSeguraNova123!',role:'superadmin'}).expect(403);
  await a.post('/api/users').send({email:'outra@test.com',password:'SenhaSeguraNova123!',role:'admin',unit_id:unit}).expect(403);
  await a.patch('/api/users/'+id).send({active:false}).expect(403);
  const me=(await global.get('/api/me').set('X-Unit-Id',unit)).body;assert.equal(me.unit,'Nova unidade');
  await global.post('/api/labels').set('X-Unit-Id',unit).send({code:'NOVA'}).expect(200);
  assert.equal((await global.get('/api/state').set('X-Unit-Id',unit)).body.labels.length,1);
  assert.equal((await a.get('/api/state')).body.labels.length,0);
  await global.post('/api/users').send({email:'novaunidade@test.com',password:'SenhaSeguraNova123!',role:'admin',unit_id:unit}).expect(200);
  const rows=(await global.get('/api/users')).body;const target=rows.find(u=>u.email==='novaunidade@test.com');assert.equal(target.unit_id,unit);
  await global.patch('/api/users/'+target.id).send({active:false}).expect(200);
  await global.get('/api/state').set('X-Unit-Id',randomUUID()).expect(404);
  await global.patch('/api/users/'+id).send({active:false}).expect(403);
});
test('imports 100000 allocation rows and serves them in scoped pages',async()=>{
  const records = Array.from({length:99999},(_,i)=>'BULK'+String(i).padStart(5,'0')+';Setor A corredor 10 prateleira 15 posição 120');
  const content = ['barcode_code;custom_message',...records,'BULK99998;Último valor'].join('\n');
  assert.ok(Buffer.byteLength(content)>4000000);
  const result = await b.post('/api/import/locations').send({compressed:gzipSync(content).toString('base64')}).expect(200);
  assert.equal(result.body.count,100000);
  const first = (await b.get('/api/locations').expect(200)).body;
  assert.equal(first.rows.length,5000);
  assert.equal(first.rows[0].code,'BULK00000');
  assert.equal(first.next,5000);
  const last = (await b.get('/api/locations?offset=95000').expect(200)).body;
  assert.equal(last.rows.length,4999);
  assert.equal(last.rows.at(-1).message,'Último valor');
  assert.equal(last.next,null);
  assert.equal((await b.get('/api/state?locations=omit').expect(200)).body.locations.length,0);
  assert.ok(!(await a.get('/api/locations').expect(200)).body.rows.some(row=>row.code.startsWith('BULK')));
});

test('administração, desativação e troca de senha invalidam sessões',async()=>{
  await operator.get('/api/audit').expect(403);await operator.get('/api/users').expect(403);
  await a.post('/api/users').send({email:'novo@test.com',password:'OutraSenhaLonga123',role:'operator'}).expect(200);
  const id=(await a.get('/api/users')).body.find(u=>u.email==='operator@test.com').id;
  await a.patch('/api/users/'+id).send({active:false}).expect(200);await operator.get('/api/me').expect(401);
  await a.post('/api/password').send({current:'UmaSenhaSegura123!',password:'MinhaSenhaNova123!'}).expect(200);await a.get('/api/me').expect(401);
});
