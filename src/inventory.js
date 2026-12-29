import {notifyCounters} from './count-push.js';
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { query, transaction } from './db.js';
import { InputError, quantity, required, csv } from './domain.js';
import { isDemo, demoUnits } from './demo.js';

export const canInventory = user => isDemo(user);
export const inventory = Router();
inventory.use((req,res,next)=>{
  if (!canInventory(req.user)) throw new InputError('Acesso restrito.',403);
  if (req.user.all_units && req.path!=='/overview') throw new InputError('Selecione uma filial.');
  next();
});

function importRows(content) {
  if (content===undefined) return [];
  if(typeof content!=='string'||!content.trim())throw new InputError('CSV vazio ou inválido.');
  const header = 'codigo;descricao;saldo';
  let rows;
  try {
    rows = parse(content,{delimiter:';',bom:true,trim:true,skip_empty_lines:true});
  } catch { throw new InputError('Confira as colunas do CSV.'); }
  if (rows.shift()?.join(';').toLowerCase() !== header || !rows.length || rows.length>10000)
    throw new InputError('Use codigo;descricao;saldo e de 1 a 10.000 produtos.');
  const seen = new Set();
  return rows.map(([code,description,saldo],i)=>{
    const key_code = ConferenciaBarcode.normalize(required(code));
    if (!key_code || seen.has(key_code)) throw new InputError('Código vazio ou repetido na linha '+(i+2));
    seen.add(key_code);
    return {key_code,code,description,expected:quantity(required(saldo,'Saldo').replace(',','.'))};
  });
}
inventory.get('/',async(req,res)=>{
  res.json((await query('SELECT id,name,created,closed FROM conferencia.inventories WHERE unit_id=$1 AND owner_id=$2 ORDER BY created DESC',[req.user.unit_id,req.user.id])).rows);
});
inventory.post('/',async(req,res)=>{
  const id=randomUUID(),name=required(req.body.name,'Nome',120),rows=importRows(req.body.content);
  await transaction(async c=>{
    await c.query('INSERT INTO conferencia.inventories(id,unit_id,owner_id,name) VALUES ($1,$2,$3,$4)',[id,req.user.unit_id,req.user.id,name]);
    if(rows.length) await c.query(`INSERT INTO conferencia.inventory_lines(inventory_id,key_code,code,description,expected)
      SELECT $1,key_code,code,description,expected FROM jsonb_to_recordset($2::jsonb)
      AS r(key_code text,code text,description text,expected numeric)`,[id,JSON.stringify(rows)]);
  });
  res.status(201).json({id});
});
async function find(req,client) {
  const {rows}=await (client||{query}).query('SELECT id,name,closed,team_plan,team_version,team_started FROM conferencia.inventories WHERE id=$1 AND unit_id=$2 AND owner_id=$3'+(client?' FOR UPDATE':''),[req.params.id,req.user.unit_id,req.user.id]);
  if(!rows.length)throw new InputError('Inventário não encontrado.',404);
  if(client && rows[0].closed)throw new InputError('Inventário encerrado.',409);
  return rows[0];
}
// Aggregate in the database. Never send the entire product catalogue to the overview.
inventory.get('/overview',async(req,res)=>{
  const result=await query(`
    SELECT i.id,i.name,i.created,i.unit_id,i.team_started,cardinality(i.team_plan) AS prepared,u.name AS unit,
      count(l.expected)::int AS planned,
      count(*) FILTER (WHERE l.expected IS NOT NULL AND
        (l.verified_at IS NOT NULL OR l.counted>=l.expected))::int AS done,
      count(*) FILTER (WHERE l.expected IS NOT NULL AND l.verified_at IS NULL
        AND l.counted>0 AND l.counted<l.expected)::int AS partial,
      count(*) FILTER (WHERE l.expected IS NOT NULL AND
        (l.verified_at IS NOT NULL OR l.counted>0) AND l.counted<>l.expected)::int AS differences,
      count(*) FILTER (WHERE l.expected IS NULL AND l.counted>0)::int AS unlisted,
      count(distinct l.assigned_to)::int AS people,
      coalesce(sum(least(l.counted,l.expected)) FILTER (WHERE l.expected IS NOT NULL),0) AS covered,
      coalesce(sum(l.expected),0) AS target,
      count(distinct coalesce(substring(l.description from '\\[([^]]+)\\]$'),'')) FILTER (WHERE l.expected IS NOT NULL)::int AS measures,
      count(l.verified_at)::int AS verified,
      count(*) FILTER (WHERE l.counted>0 OR l.verified_at IS NOT NULL)::int AS started
    FROM conferencia.inventories i JOIN conferencia.units u ON u.id=i.unit_id
    LEFT JOIN conferencia.inventory_lines l ON l.inventory_id=i.id
    WHERE i.owner_id=$1 AND i.closed IS NULL
      AND (u.company=(SELECT company FROM conferencia.units WHERE id=$2) OR u.id=ANY($3::uuid[]))
    GROUP BY i.id,u.name ORDER BY i.created DESC,i.name`,
    [req.user.id,req.user.home_unit_id,demoUnits]);
  res.json(result.rows);
});
inventory.get('/:id',async(req,res)=>{
  const record=await find(req);
  const lines=(await query('SELECT l.code,l.description,l.expected,l.counted,l.counted-l.expected AS difference,l.assigned_to,l.verified_at,l.count_note,u.email AS counter FROM conferencia.inventory_lines l LEFT JOIN conferencia.users u ON u.id=l.assigned_to WHERE l.inventory_id=$1 ORDER BY l.code',[record.id])).rows;
  if(req.query.csv==='1'){
    const data=lines.map(i=>[i.code,i.description,i.expected,i.counted,i.difference,i.counter,i.verified_at,i.count_note]);
    return res.attachment('estoque.csv').type('text/csv').send(csv([['codigo','descricao','saldo','contado','diferenca','responsavel','conferido_em','motivo'],...data]));
  }
  res.json({...record,lines});
});
inventory.post('/:id/scan',async(req,res)=>{
  const adjust=req.body.total!==undefined;
  let reading;
  try { if(!adjust)reading=ConferenciaBrands.parse(required(req.body.code,'Código',4096),req.user.company); }
  catch(e){throw new InputError(e.message);}
  const code=required(adjust?req.body.code:reading.code),key=ConferenciaBarcode.normalize(code);
  if(!key) throw new InputError('Código inválido.');
  const amount=adjust?quantity(required(req.body.total,'Quantidade').replace(',','.')):quantity(reading.quantity);
  const line=await transaction(async c=>{
    const {id}=await find(req,c);
    const assigned=await c.query('SELECT assigned_to FROM conferencia.inventory_lines WHERE inventory_id=$1 AND key_code=$2',[id,key]);
    if(assigned.rows[0]?.assigned_to)throw new InputError('Use a lista do participante para conferir essa peça.',409);
    if(adjust){
      const updated=await c.query('UPDATE conferencia.inventory_lines SET counted=$3 WHERE inventory_id=$1 AND key_code=$2 RETURNING code,description,expected,counted,counted-expected AS difference',[id,key,amount]);
      if(!updated.rows.length)throw new InputError('Peça não encontrada.',404);
      return updated.rows[0];
    }
    const result=await c.query(`INSERT INTO conferencia.inventory_lines AS l(inventory_id,key_code,code,description,counted)
      VALUES($1,$2,$3,'',$4) ON CONFLICT(inventory_id,key_code) DO UPDATE SET
      counted=l.counted+excluded.counted
      RETURNING code,description,expected,counted,counted-expected AS difference`,[id,key,code,amount]);
    return result.rows[0];
  });
  res.json(line);
});
inventory.post('/:id/close',async(req,res)=>{
  await transaction(async c=>{
    const {id}=await find(req,c);
    if((await c.query('SELECT 1 FROM conferencia.inventory_lines WHERE inventory_id=$1 AND assigned_to IS NOT NULL AND verified_at IS NULL LIMIT 1',[id])).rows.length)throw new InputError('Há tarefas da equipe em aberto.',409);
    await c.query('UPDATE conferencia.inventories SET closed=now() WHERE id=$1',[id]);
  });
  res.json({ok:true});
});

export const myCounts=Router();
myCounts.get('/',async(req,res)=>{
  res.json((await query(`SELECT i.id,i.name,u.name as unit,count(*)::int as total,count(l.verified_at)::int as done
    FROM conferencia.inventories i JOIN conferencia.units u ON u.id=i.unit_id
    JOIN conferencia.inventory_lines l ON l.inventory_id=i.id
    WHERE l.assigned_to=$1 AND i.closed IS NULL GROUP BY i.id,u.name ORDER BY i.created DESC`,[req.previewParticipant||req.user.id])).rows);
});
myCounts.get('/:id',async(req,res)=>{
  const rows=(await query(`SELECT l.code,l.description,l.expected,l.counted,l.verified_at,l.count_note
    FROM conferencia.inventory_lines l JOIN conferencia.inventories i ON i.id=l.inventory_id
    WHERE l.assigned_to=$1 AND i.id=$2 AND i.closed IS NULL ORDER BY l.verified_at NULLS FIRST,l.code`,[req.previewParticipant||req.user.id,req.params.id])).rows;
  if(!rows.length)throw new InputError('Contagem indisponível.',404);
  res.json(rows);
});
myCounts.post('/:id',async(req,res)=>{
  const code=required(req.body.code),key=ConferenciaBarcode.normalize(code);
  const amount=quantity(required(req.body.amount,'Quantidade').replace(',','.'));
  const missing=req.body.missing===true;
  if(missing && amount!=='0')throw new InputError('Uma peça não encontrada deve ter quantidade zero.');
  const result=await transaction(async c=>{
    const inv=(await c.query(`SELECT i.closed,u.company FROM conferencia.inventories i JOIN conferencia.units u ON u.id=i.unit_id
      WHERE i.id=$1 FOR UPDATE OF i`,[req.params.id])).rows[0];
    if(!inv||inv.closed)throw new InputError('Contagem indisponível.',409);
    const params=[req.params.id,key,req.previewParticipant||req.user.id];
    const line=(await c.query('SELECT code,description,expected,verified_at FROM conferencia.inventory_lines WHERE inventory_id=$1 AND key_code=$2 AND assigned_to=$3',params)).rows[0];
    if(!line)throw new InputError('Item não atribuído a você.',403);
    if(line.verified_at)throw new InputError('Peça já conferida. Atualize a lista.',409);
    if(!missing){
      const raw=required(req.body.scan,'Leitura',4096);
      let read;
      try{read=ConferenciaBrands.parse(raw,inv.company).code;}catch(e){throw new InputError(e.message);}
      if(ConferenciaBarcode.normalize(read)!==key)throw new InputError('Código diferente da peça selecionada.');
    }
    const different=quantity(line.expected)!==amount;
    const note=different||missing?required(req.body.note,'Motivo da divergência',400):'';
    if(req.previewParticipant){
      return {...line,counted:amount,verified_at:new Date().toISOString(),count_note:note,preview:true};
    }
    return (await c.query(`UPDATE conferencia.inventory_lines SET counted=$4,verified_at=now(),verified_by=$3,count_note=$5
      WHERE inventory_id=$1 AND key_code=$2 AND assigned_to=$3
      RETURNING code,description,expected,counted,verified_at,count_note`,[...params,amount,missing?'Não localizado • '+note:note])).rows[0];
  });
  res.json(result);
});

inventory.get('/:id/team',async(req,res)=>{
  const {id}=await find(req);
  res.json((await query(`SELECT u.id,u.email,n.name as unit,n.company,EXISTS(SELECT 1 FROM conferencia.count_push p WHERE p.user_id=u.id) AS push,count(l.code)::int AS total,count(l.verified_at)::int AS done
    FROM conferencia.users u JOIN conferencia.units n ON n.id=u.unit_id
    LEFT JOIN conferencia.inventory_lines l ON l.assigned_to=u.id AND l.inventory_id=$1
    WHERE u.active GROUP BY u.id,n.company,n.name ORDER BY n.company,n.name,u.email`,[id])).rows);
});
async function validateTeam(c,people){
  if(!Array.isArray(people)||!people.length||new Set(people).size!==people.length)throw new InputError('Selecione os participantes.');
  const eligible=await c.query(`SELECT id FROM conferencia.users WHERE active AND id=ANY($1::uuid[]) FOR SHARE`,[people]);
  if(eligible.rows.length!==people.length)throw new InputError('Equipe inválida ou inativa.');
}
inventory.post('/:id/team',async(req,res)=>{
  const {people,version}=req.body;
  const result=await transaction(async c=>{
    const inv=await find(req,c);
    if(inv.team_version!==version)throw new InputError('A equipe mudou. Atualize a tela.',409);
    await validateTeam(c,people);
    const total=(await c.query(`SELECT count(*)::int AS n FROM conferencia.inventory_lines WHERE inventory_id=$1
      AND expected IS NOT NULL AND verified_at IS NULL AND counted=0`,[inv.id])).rows[0].n;
    if(total<people.length)throw new InputError('Há mais participantes que itens pendentes.');
    await c.query('UPDATE conferencia.inventories SET team_plan=$2,team_version=team_version+1 WHERE id=$1',[inv.id,people]);
    return {total,version:version+1};
  });
  res.json(result);
});
inventory.post('/:id/start',async(req,res)=>{
  const result=await transaction(async c=>{
    const {id,team_plan:people,team_version}=await find(req,c);
    if(team_version!==req.body.version||!people.length)throw new InputError('Equipe alterada ou contagem já iniciada. Atualize a tela.',409);
    await validateTeam(c,people);
    const assigned=await c.query(`WITH work AS (
      SELECT key_code,row_number() OVER(ORDER BY key_code) AS seq
      FROM conferencia.inventory_lines WHERE inventory_id=$1 AND expected IS NOT NULL AND verified_at IS NULL AND counted=0
    ) UPDATE conferencia.inventory_lines l SET assigned_to=($2::uuid[])[1+((work.seq-1)%$3)::int]
    FROM work WHERE l.inventory_id=$1 AND l.key_code=work.key_code RETURNING l.key_code`,[id,people,people.length]);
    if(assigned.rows.length!==req.body.total||assigned.rows.length<people.length)throw new InputError('O saldo de tarefas mudou. Atualize a divisão antes de iniciar.',409);
    await c.query("UPDATE conferencia.inventories SET team_started=now(),team_plan='{}',team_version=team_version+1 WHERE id=$1",[id]);
    return {id,people,total:assigned.rows.length};
  });
  const notified=await notifyCounters(result.id,result.people).catch(()=>0);
  res.json({total:result.total,participants:result.people.length,notified});
});
