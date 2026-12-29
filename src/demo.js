import { randomUUID } from 'node:crypto';
import { transaction } from './db.js';
import { protectNfeIdentity } from './nfe-identity.js';

export const demoUnit = '31e0ef60-7729-4652-aec5-58ab483ba32a';
export const demoBatch = '735fe14d-b06c-4c86-a09c-f4d673606181';
const documentId = '22484e4b-10e4-49b2-9061-201c64460cfc';
export const localMassey = process.env.TEST_DB==='1' && process.env.MASSEY_LOCAL==='1';
export const isDemo = user => localMassey ? user.email==='adm.massey@conferencia.local' && user.role==='superadmin' : user.id === '2e60c3e1-8e58-40e2-a8de-cd7a302ff981'
  && user.email === 'admin@conferencia.local' && user.role === 'superadmin';

export const masseyUnit = '9b21035e-0af6-4d01-98c2-97d4d030b256';
export const masseyBatch = '7ff09eec-1589-44bc-b28b-9994fa425668';
export const magUnit='5fe49e8f-73f7-41bc-a6d7-63072c68b523';
export const canTestMag=user=>isDemo(user)||(user.role==='superadmin'&&user.id==='3a059139-b8d3-4937-bfa6-428cdd9d65d3'&&user.email==='marco.antonio@ingaveiculos.com.br');
export const magBatch='3447787d-df26-4680-920c-0e227f187e96';
export const demoUnits=[demoUnit,masseyUnit,magUnit];
export const magScenario={
  unit:magUnit,batch:magBatch,doc:'3d504888-2ceb-4bd0-9fb8-d63d8b53fd55',
  company:'MAGPARANA',brand:'MAG Paraná',number:'900456',items:[
    ['1097013M1',null,'FILTRO HIDRÁULICO',10,'A-01-01'],
    ['001606890M91',null,'KIT DE REPARO',4,'A-01-02'],
    ['1447048M1',null,'ANEL DE VEDAÇÃO',8,'A-02-01'],
    ['2654403',null,'FILTRO DE ÓLEO',1,'B-01-01'],
    ['71393285',null,'BUCHA DO EIXO',3,'B-02-03'],
    ['4304616',null,'RETENTOR',6,'C-03-02'],
    ['0000123',null,'ARRUELA DE PRESSÃO',12,'C-04-01'],
    ['MF1001',null,'CORREIA DO ALTERNADOR',2,'D-01-05']
  ]
};
const scenarios = [
  magScenario,
  {unit:demoUnit,batch:demoBatch,doc:documentId,company:'INGA',brand:'Mercedes-Benz',number:'TESTE-001',items:[
        ['A  0009973612',null,'Teste Mercedes • quantidade da etiqueta',100,'DEMO-A01'],
        ['A  9584620296',null,'Teste Mercedes • leitura P/Q',50,'DEMO-A02'],
        ['000123','7891234567895','Teste • leitura unitária EAN',20,'DEMO-B01'],
        ['000456',null,'Teste • divergência de quantidade',1,'DEMO-B02']
      ]},
  {unit:masseyUnit,batch:masseyBatch,doc:'240ccdc9-516f-4901-bfbf-279311d96208',
    company:'JUMASA',brand:'Massey Ferguson • Jumasa',number:'900123',items:[
      ['1097013M1',null,'FILTRO DO SISTEMA HIDRÁULICO',10,'MF-A01'],
      ['1447048M1',null,'ANEL DE VEDAÇÃO',5,'MF-B02'],
      ['2654403',null,'FILTRO DE ÓLEO',1,'MF-C03']
    ]}
];

export async function prepareDemo(user) {
  if (!isDemo(user)){
    if(canTestMag(user))await transaction(async c=>{
      if(!(await c.query('SELECT id FROM conferencia.units WHERE id=$1',[magUnit])).rows.length)await prepareMag(c);
    });
    return;
  }
  await transaction(async c => {
    for (const scenario of scenarios) if(!localMassey || scenario.unit!==demoUnit) await prepareScenario(c,scenario);
  });
}

export async function prepareMag(c,reset=false){
  await prepareScenario(c,magScenario);
  if(reset)await c.query('UPDATE conferencia.items SET counted=0 WHERE document_id=$1',[magScenario.doc]);
}

async function prepareScenario(c,{unit:demoUnit,batch:demoBatch,doc:documentId,company,brand,number,items}) {
    await c.query('INSERT INTO conferencia.units(id,name,company) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING',
      [demoUnit,'Demonstração • '+brand,company]);
    await c.query("INSERT INTO conferencia.batches(id,unit_id,name) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET status='open' WHERE batches.unit_id=excluded.unit_id",
      [demoBatch,demoUnit,'TESTE • Leitor '+brand]);
    const doc = await c.query('INSERT INTO conferencia.documents(id,unit_id,batch_id,identity,number) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING RETURNING id',
      [documentId,demoUnit,demoBatch,protectNfeIdentity((company==='INGA'?'demo-mercedes-':'demo-massey-')+documentId),number]);
    if (doc.rows.length) {
      for (const [code,barcode,description,qty,location] of items) {
        await c.query("INSERT INTO conferencia.items(id,document_id,code,barcode,description,expected,measure) VALUES($1,$2,$3,$4,$5,$6,'UN')",
          [randomUUID(),documentId,code,barcode,description,qty]);
        await c.query('INSERT INTO conferencia.locations(unit_id,code,message) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[demoUnit,barcode||code,location]);
      }
    } else {
      await c.query('UPDATE conferencia.items i SET counted=0 FROM conferencia.documents d WHERE i.document_id=d.id AND d.id=$1 AND d.unit_id=$2 AND d.batch_id=$3 AND i.counted>=i.expected',[documentId,demoUnit,demoBatch]);
    }
}
