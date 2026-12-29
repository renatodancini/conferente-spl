import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAgent} from '../public/print-agent/agent.mjs';
await import('../public/barcode.js');
test('VDA: quantidade vem do campo Q e não do número de etiquetas',()=>{
  const parser=globalThis.ConferenciaBarcode;
  assert.deepEqual(parser.parse('[)>\x1E06\x1DPA  00022005950012\x1DQ100\x1E\x04'),{code:'A  00022005950012',quantity:'100',structured:true});
  assert.equal(parser.parse('A9584620296').quantity,'1');
  assert.equal(parser.parse('@PA9584620296@Q5@').quantity,'5');
  assert.equal(parser.add('1.250000','5'),'6.250000');
  assert.throws(()=>parser.parse('@PA9584620296@Q0@'));
  assert.throws(()=>parser.parse('Q100'));
});
test('conector local protege origem/token, seleciona impressora e evita repetição de job',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'conferencia-agent-'));const jobs=[];
  const server=await createAgent({directory,driver:{printers:async()=>['Zebra Teste'],pair:async()=>{},print:async job=>jobs.push(job)}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const endpoint='http://127.0.0.1:'+server.address().port;const origin='https://conferencia-jade.vercel.app';
  const request=(path,method='GET',body,token)=>fetch(endpoint+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});
  try{
    assert.equal((await fetch(endpoint+'/health',{headers:{Origin:'https://evil.test'}})).status,403);
    assert.equal((await request('/printers')).status,401);
    const {token}=await (await request('/pair','POST',{})).json();
    assert.deepEqual((await (await request('/printers','GET',undefined,token)).json()).printers,['Zebra Teste']);
    assert.equal((await request('/settings','POST',{printer:'Inexistente'},token)).status,400);
    assert.equal((await request('/settings','POST',{printer:'Zebra Teste'},token)).status,200);
    const job={id:'12345678-1234-1234-1234-123456789012',labels:[{code:'A0001',description:'ARRUELA',location:'A-01'},{code:'A0001',description:'ARRUELA',location:'A-01'}]};
    assert.equal((await request('/print','POST',job,token)).status,200);
    assert.equal((await request('/print','POST',job,token)).status,200);
    assert.equal(jobs.length,1);assert.equal(jobs[0].labels.length,2);
  }finally{await new Promise(resolve=>server.close(resolve));assert.ok(directory.startsWith(join(tmpdir(),'conferencia-agent-')));await rm(directory,{recursive:true,force:true});}
});
