import {test} from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
process.env.TEST_DB='1';
process.env.NFE_IDENTITY_HMAC_KEY='ac'.repeat(32);
const {default:app}=await import('../src/app.js');
const {migrate,query}=await import('../src/db.js');
const {hashPassword}=await import('../src/domain.js');
test('Massey mantém o part number completo',()=>{
  for(const company of ['MAGPARANA','JUMASA']){
    for(const code of ['71393285','1097013M1','1606890M91','4304616','0000123','P123','Q005']){
      assert.deepEqual(ConferenciaBrands.parse(code+'\r\n',company),{code,quantity:'1',structured:false});
    }
    for(const raw of ['@P123@Q5@','A  0009973612        00005,00','123 45'])assert.throws(()=>ConferenciaBrands.parse(raw,company));
  }
});
test('empresa, nota, auditoria e autorização de excedente são validadas no servidor',async()=>{
  await migrate();
  const password='PasswordTeste123!',unit=randomUUID(),email='admin@teste.invalid';
  await query('INSERT INTO conferencia.units(id,name) VALUES($1,$2)',[unit,'Matriz']);
  await query("INSERT INTO conferencia.users(id,unit_id,email,password,role) VALUES($1,$2,$3,$4,'superadmin')",[randomUUID(),unit,email,await hashPassword(password)]);
  const root=request.agent(app);
  await root.post('/api/login').send({email,password}).expect(200);
  const company='MAGPARANA';
  const branch=(await root.post('/api/units').send({company,name:'Matriz'}).expect(201)).body.id;
  await root.post('/api/users').send({email:'fail@test.com',password,company,unit_id:unit}).expect(404);
  const agents=[];
  for(const role of ['operator','admin']){
    const email=role+'@mf.invalid';
    await root.post('/api/users').send({company,unit_id:branch,role,email,password}).expect(200);
    const client=request.agent(app);
    await client.post('/api/login').send({email,password}).expect(200);
    assert.equal((await client.get('/api/me')).body.manufacturer,'MASSEY_FERGUSON');
    agents.push(client);
  }
  const [operator,admin]=agents;
  await root.get('/api/state').set('X-Unit-Id',branch).expect(404);
  await admin.get('/api/state').set('X-Unit-Id',unit).expect(404);
  const content=(await readFile('samples/nfe-exemplo.xml','utf8')).replace('>000123<','>001097013M1<');
  await admin.post('/api/import/xml').send({files:[{content}]}).expect(200);
  const item=(await operator.get('/api/state')).body.items.find(i=>i.code==='001097013M1');
  assert.equal(item.barcode,null);
  const path='/api/items/'+item.id;
  await root.patch(path).send({counted:'1',previous:'0'}).expect(404);
  await operator.patch(path).send({counted:'1',previous:'0',raw:'1097013M1'}).expect(400);
  await operator.post('/api/station').send({printer:'Teste'}).expect(403);
  const station=(await admin.post('/api/station').send({printer:'Teste'}).expect(200)).body;
  await root.get('/api/station').set('X-Unit-Id',branch).expect(404);
  const {digest}=await import('../src/domain.js');
  await query("INSERT INTO conferencia.print_links(id,station,qr_hash,expires) VALUES($1,$2,$3,now()+interval '5 minutes')",[randomUUID(),station.id,digest('teste')]);
  await query('INSERT INTO conferencia.locations(unit_id,code,message) VALUES($1,$2,$3)',[branch,item.code,'B-02']);
  const scan={counted:'1',previous:'0',raw:item.code,remote:{station:station.id,preprinted:true}};
  await operator.patch(path).set('X-Conference-Only','1').send(scan).expect(403);
  await operator.post('/api/station/pair').set('X-Conference-Only','1').send({station:station.id,code:'teste'}).expect(200);
  const counted=await operator.patch(path).set('X-Conference-Only','1').send(scan).expect(200);
  assert.ok(counted.body.job);
  const poll=await request(app).post('/api/station/poll').set('Authorization','Bearer '+station.token).send({printer:'Teste',version:5,ready:true}).expect(200);
  assert.equal(poll.body.job.payload.layout.mag,true);
  assert.equal(poll.body.job.payload.location,'B-02');
  await operator.patch(path).send({counted:'3',previous:'1',authorizeExcess:true}).expect(403);
  await admin.patch(path).send({counted:'3',previous:'1'}).expect(403);
  await admin.patch(path).send({counted:'3',previous:'1',authorizeExcess:true}).expect(200);
  assert.equal((await admin.get('/api/audit')).body.find(x=>x.detail.reading)?.detail.reading.interpreted,item.code);
  await admin.post('/api/labels').send({code:item.code,description:'Teste',location:'A01'}).expect(200);
  await admin.post('/api/locations').send({code:item.code,message:'A01'}).expect(200);
  const global=(await root.get('/api/state').set('X-Unit-Id','all')).body;
  for(const key of ['labels','locations','items','batches'])assert.equal(global[key].length,0);
  assert.equal((await root.get('/api/dashboard/details/pieces')).body.total,0);
  assert.equal((await root.get('/api/dashboard')).body.units.length,1);
  assert.equal((await root.get('/api/locations').set('X-Unit-Id','all')).body.rows.length,0);
  assert.ok(!(await root.get('/api/export/conference').set('X-Unit-Id','all')).text.includes(item.code));

  const target=(await operator.get('/api/me')).body;
  await admin.patch('/api/users/'+target.id).send({company:'INGA',unit_id:unit}).expect(403);
  await root.patch('/api/users/'+target.id).send({company:'INGA',unit_id:unit}).expect(200);
  await operator.get('/api/me').expect(401);
  await operator.post('/api/login').send({email:target.email,password}).expect(200);
  assert.equal((await operator.get('/api/me')).body.manufacturer,'MERCEDES_BENZ');
  await operator.patch(path).send({counted:'1',previous:'3'}).expect(404);
});
