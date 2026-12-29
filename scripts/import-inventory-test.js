import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parse} from 'csv-parse/sync';
import {demoUnit,isDemo} from '../src/demo.js';
import {db,transaction} from '../src/db.js';
import {quantity} from '../src/domain.js';

const buffer=await readFile(process.argv[2]);
const hash=createHash('sha256').update(buffer).digest('hex');
const rows=parse(buffer,{delimiter:';',columns:true,trim:true,bom:true,skip_empty_lines:true});
const groups=new Map();
for(const r of rows){
  const name='TESTE • '+r.FILIAL+' ('+r.EMPRESA+'/'+r.REVENDA+')';
  const code=r.CODIGO_ITEM;
  if(!r.FILIAL||!r.REVENDA||!r.EMPRESA||!code||!r.DESCRICAO_ITEM)throw Error('Dados incompletos');
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name).push({code,description:r.DESCRICAO_ITEM+' ['+r.UNIDADE_MEDIDA+']',expected:quantity(r.QUANTIDADE_ESTOQUE.replace(',','.')),source_data:r});
}
if(rows.length!==48186||groups.size!==29)throw Error('Arquivo diferente do relatório de teste.');
const pool=await db();
try {
  await transaction(async c=>{
    const owner=(await c.query("SELECT id,email,role FROM conferencia.users WHERE active AND email='admin@conferencia.local'")).rows[0];
    if(!owner||!isDemo(owner))throw Error('Administrador inválido');
    const ids=[];
    for(const [name,items] of groups){
      const id=createHash('sha256').update(hash+name).digest('hex').slice(0,32);
      ids.push(id);
      const result=await c.query('INSERT INTO conferencia.inventories(id,unit_id,owner_id,name) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING RETURNING id',[id,demoUnit,owner.id,name]);
      if(!result.rowCount)continue;
      await c.query(`INSERT INTO conferencia.inventory_lines(inventory_id,key_code,code,description,expected,source_data)
        SELECT $1,code,code,description,expected,source_data FROM jsonb_to_recordset($2::jsonb)
        AS s(code text,description text,expected numeric,source_data jsonb)`,[id,JSON.stringify(items)]);
    }
    const summary=(await c.query(`SELECT count(distinct i.id) as inventories,count(l.code) as items,
      count(*) filter(where l.expected=(l.source_data->>'QUANTIDADE_ESTOQUE')::numeric AND l.code=l.source_data->>'CODIGO_ITEM') as matched
      FROM conferencia.inventories i join conferencia.inventory_lines l on l.inventory_id=i.id
      where i.unit_id=$1 and i.owner_id=$2 and i.id=ANY($3::uuid[])`,[demoUnit,owner.id,ids])).rows[0];
    if(+summary.inventories!==groups.size||+summary.matched!==rows.length||+summary.items!==rows.length)throw Error('Falha de validação');
    console.log(summary);
  });
  console.log('Importação confirmada');
} finally {await pool.end();}
