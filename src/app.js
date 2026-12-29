import {poll,remoteRoutes,queueReading,printKey} from './remote-print.js';
import '../public/barcode.js';
import '../public/brands.js';
const brands=globalThis.ConferenciaBrands;
function companyOf(req){
  const company=req.body.company??req.user.company;
  if(!Object.hasOwn(brands.companies,company))throw new InputError('Empresa inválida.');
  if(company!==req.user.company&&req.user.role!=='superadmin')throw new InputError('Empresa não autorizada.',403);
  return company;
}
function interpret(raw,company){
  try{return brands.parse(raw,company);}catch(error){throw new InputError(error.message);}
}
import { localMassey, demoUnit, demoBatch, masseyUnit, masseyBatch, magUnit, magBatch, demoUnits, canTestMag, prepareMag, isDemo, prepareDemo } from './demo.js';
import express from 'express';
import helmet from 'helmet';
import Decimal from 'decimal.js';
import { gunzip } from 'node:zlib';
import { promisify } from 'node:util';
import { randomUUID, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { query, transaction } from './db.js';
import { protectNfeIdentity, protectedIdentityPattern } from './nfe-identity.js';
import { InputError, required, quantity, parseNfe, readCsv, csv, digest, verifyPassword, hashPassword, isResetCode, verifyResetCode } from './domain.js';
import {pushRouter} from './count-push.js';
import {inventory,canInventory,myCounts} from './inventory.js';
const app = express();
const decompressCsv = promisify(gunzip);
const isAdmin = user => ['admin','superadmin'].includes(user.role);
app.disable('x-powered-by');
app.use(helmet({contentSecurityPolicy:{directives:{connectSrc:["'self'","http://127.0.0.1:18191"]}}}));
const jsonBody = express.json({ limit: '3mb' });
const locationImportBody = express.json({ limit: 4000000 });
app.use((req,res,next) => {
  const parser = req.method === 'POST' && /^\/api\/import\/locations\/?$/i.test(req.path)
    ? locationImportBody : jsonBody;
  parser(req,res,next);
});
app.use('/api', (req,res,next) => {
  res.set('Cache-Control','no-store');
  if (!['GET','HEAD','OPTIONS'].includes(req.method)) {
    const origin = req.get('origin');
    const expected = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    if (origin && origin !== new URL(expected).origin) return res.status(403).json({error:'Origem não autorizada.'});
    if (!req.is('application/json')) return res.status(415).json({error:'Envie application/json.'});
  }
  next();
});
const tokenFrom = req => req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('session='))?.slice(8);
const audit = (client, user, operation, detail = {}) => client.query('INSERT INTO conferencia.audit(id,unit_id,user_id,operation,detail) VALUES($1,$2,$3,$4,$5)',[randomUUID(),user.unit_id,user.id,operation,JSON.stringify(detail)]);
app.get('/api/health', async(req,res) => { await query('SELECT 1'); res.json({ok:true}); });
app.post('/api/station/poll',poll);
app.post('/api/login', async(req,res) => {
  const email = required(req.body.email,'E-mail',254).toLowerCase();
  required(req.body.password,'Senha',256);
  const key = digest(email);
  const attempt = await query(`INSERT INTO conferencia.login_attempts(key,attempts,updated) VALUES($1,1,now()) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN login_attempts.updated < now()-interval '15 minutes' THEN 1 ELSE login_attempts.attempts+1 END, updated=CASE WHEN login_attempts.updated < now()-interval '15 minutes' THEN now() ELSE login_attempts.updated END RETURNING attempts`,[key]);
  if (attempt.rows[0].attempts > 10) throw new InputError('Muitas tentativas. Aguarde 15 minutos.',429);
  const result = await query('SELECT * FROM conferencia.users WHERE email=$1 AND active=true',[email]);
  const user = result.rows[0];
  if (user && isResetCode(user.password)) {
    if (!await verifyResetCode(req.body.password,user.password)) throw new InputError('E-mail ou senha inválidos.',401);
    if (req.body.newPassword===undefined) return res.json({changeRequired:true});
    if (req.body.newPassword===req.body.password) throw new InputError('Escolha uma senha diferente da temporária.');
    const hash=await hashPassword(req.body.newPassword);
    await transaction(async c=>{
      const changed=await c.query('UPDATE conferencia.users SET password=$1 WHERE id=$2 AND active=true AND password=$3 RETURNING id',[hash,user.id,user.password]);
      if (!changed.rows.length) throw new InputError('Código já utilizado. Entre com a nova senha.',401);
      await c.query('DELETE FROM conferencia.sessions WHERE user_id=$1',[user.id]);
      await c.query('DELETE FROM conferencia.login_attempts WHERE key=$1',[key]);
      await audit(c,user,'change_password',{temporary:true});
    });
    return res.json({passwordChanged:true});
  }
  if (req.body.newPassword!==undefined) throw new InputError('Entre com a senha atual.',401);
  if (!user || !(await verifyPassword(req.body.password,user.password))) throw new InputError('E-mail ou senha inválidos.',401);
  await prepareDemo(user);
  const token = randomBytes(32).toString('hex');
  const issued=await query("INSERT INTO conferencia.sessions SELECT $1,id,now()+interval '8 hours' FROM conferencia.users WHERE id=$2 AND password=$3 AND active=true FOR SHARE RETURNING user_id",[digest(token),user.id,user.password]);
  if(!issued.rows.length)throw new InputError('Credenciais alteradas. Entre novamente.',401);
  await query('DELETE FROM conferencia.login_attempts WHERE key=$1',[key]);
  res.cookie('session',token,{httpOnly:true,secure:!!process.env.VERCEL || process.env.NODE_ENV==='production',sameSite:'lax',maxAge:8*3600000,path:'/'});
  res.json({ok:true});
});
app.use('/api', async(req,res,next) => {
  const token = tokenFrom(req);
  if (!token) throw new InputError('Entre para continuar.',401);
  const result = await query('SELECT u.id,u.email,u.role,u.unit_id,n.company,n.name AS unit FROM conferencia.sessions s JOIN conferencia.users u ON u.id=s.user_id JOIN conferencia.units n ON n.id=u.unit_id WHERE s.token=$1 AND s.expires>now() AND u.active=true',[digest(token)]);
  if (!result.rows[0]) throw new InputError('Sessão expirada.',401);
  const mobile = req.get('X-Conference-Only')==='1' || req.get('Sec-CH-UA-Mobile')==='?1'
    || /Android|iPhone|iPad|iPod|Mobile/i.test(req.get('User-Agent')||'');
  if (mobile && !['GET','HEAD','OPTIONS'].includes(req.method)) {
    const allowed = (req.method==='POST' && (['/count-push','/logout','/password','/station/reprint','/station/pair'].includes(req.path)||/^\/my-counts\/[^/]+$/.test(req.path)
        ||(result.rows[0].role==='superadmin'&&/^\/count-preview\/[a-f0-9-]{36}\/[a-f0-9-]{36}$/i.test(req.path))))
      || (req.method==='PATCH' && (/^\/items\/[^/]+$/.test(req.path)
        || (/^\/batches\/[^/]+$/.test(req.path) && req.body.status==='closed')));
    if(!allowed) throw new InputError('Operação disponível apenas no computador.',403);
  }
  req.user = result.rows[0];
  req.mobileClient=mobile;
  req.sessionKey=digest(token);
  if(req.user.role==='counter'){
    const permitted=['/me','/logout','/password','/count-push','/my-counts'].includes(req.path)
      || /^\/my-counts\/[0-9a-f-]{36}$/i.test(req.path);
    if(!permitted)throw new InputError('Perfil exclusivo de conferência de estoque.',403);
  }
  req.user.manufacturer=brands.profile(req.user.company).manufacturer;
  req.user.home_unit_id = req.user.unit_id;
  const selected = req.get('X-Unit-Id');
  if (selected) {
    if (!isAdmin(req.user)) throw new InputError('Somente administradores podem trocar de filial.',403);
    if(selected==='all'){
      req.user.all_units=true;req.user.unit='Todas as filiais';
      if(!['GET','HEAD','OPTIONS'].includes(req.method)&&!['/count-push','/logout','/password','/users','/units'].includes(req.path))throw new InputError('Selecione uma filial para alterar dados ou iniciar uma conferência.',400);
    }else{
      const unit=(await query('SELECT id,name,company FROM conferencia.units WHERE id=$1 AND (company=$2 OR ($3::boolean AND id=ANY($4::uuid[])))',[selected,req.user.company,canTestMag(req.user),isDemo(req.user)?demoUnits:[magUnit]])).rows[0];
      if(!unit||(demoUnits.includes(unit.id)&&!(isDemo(req.user)||unit.id===magUnit&&canTestMag(req.user))))throw new InputError('Filial não encontrada.',404);
      if(req.user.role!=='superadmin'&&unit.id!==req.user.home_unit_id&&!['GET','HEAD','OPTIONS'].includes(req.method))throw new InputError('Somente o administrador geral pode alterar outra filial.',403);
      req.user.company=unit.company;req.user.manufacturer=brands.profile(unit.company).manufacturer;
      req.user.unit_id=unit.id;req.user.unit=unit.name;
    }
  }
  next();
});
app.use('/api/count-push',pushRouter);
app.use('/api/my-counts',myCounts);
app.get('/api/count-preview-options',async(req,res)=>{
  if(req.user.role!=='superadmin')throw new InputError('Acesso restrito.',403);
  const {rows}=await query(`SELECT u.id,u.email,n.name AS unit,coalesce(t.pending,0)::int AS pending,
      coalesce(t.jobs,0)::int AS jobs
    FROM conferencia.users u JOIN conferencia.units n ON n.id=u.unit_id
    LEFT JOIN (
      SELECT l.assigned_to,count(*) FILTER (WHERE l.verified_at IS NULL) AS pending,
        count(DISTINCT i.id) AS jobs
      FROM conferencia.inventory_lines l JOIN conferencia.inventories i ON i.id=l.inventory_id
      WHERE i.closed IS NULL AND l.assigned_to IS NOT NULL GROUP BY l.assigned_to
    ) t ON t.assigned_to=u.id
    WHERE u.active ORDER BY pending DESC,jobs DESC,u.email`);
  res.json(rows);
});
// Keep the administrator's identity and session intact. This router has no write-through mode.
app.use('/api/count-preview/:participant',async(req,res,next)=>{
  if(!isAdmin(req.user))throw new InputError('Acesso restrito.',403);
  const participant=(await query('SELECT id,email,role,unit_id FROM conferencia.users WHERE id=$1 AND active',[req.params.participant])).rows[0];
  if(!participant||req.user.role!=='superadmin'&&(participant.unit_id!==req.user.home_unit_id||participant.role==='superadmin'))
    throw new InputError('Participante indisponível.',403);
  req.previewParticipant=participant.id;
  if(req.path==='/'||req.method==='POST'){
    await audit({query},req.user,'inventory_preview',{participant:participant.id,inventory:req.path.slice(1)||null,method:req.method});
  }
  next();
},myCounts);
app.use('/api/inventory',inventory);
remoteRoutes(app);
app.post('/api/demo/mag/reset',async(req,res)=>{
  if(!canTestMag(req.user)||req.user.unit_id!==magUnit||req.user.all_units)throw new InputError('Acesso restrito à demonstração MAG.',403);
  await transaction(async c=>{
    await prepareMag(c,true);
    await audit(c,req.user,'reset_mag_demo',{batch:magBatch});
  });
  res.json({ok:true});
});
app.get('/api/me',(req,res)=>res.json(isDemo(req.user)?{...req.user,canInventory:canInventory(req.user),demoUnit:localMassey?magUnit:demoUnit,demoUnits,magUnit,magDemo:req.user.unit_id===magUnit,demoBatch:req.user.unit_id===magUnit?magBatch:req.user.unit_id===masseyUnit?masseyBatch:demoBatch}:canTestMag(req.user)?{...req.user,magUnit,demoUnits:[magUnit],magDemo:req.user.unit_id===magUnit,demoBatch:req.user.unit_id===magUnit?magBatch:undefined}:req.user));
app.get('/api/units',async(req,res)=>{
  const catalog=req.query.catalog==='1'&&req.user.role==='superadmin';
  const rows=await query('SELECT id,name,company FROM conferencia.units WHERE ($1::boolean OR company=$2 OR id=ANY($6::uuid[])) AND ($3::boolean OR id=$4) AND (id<>ALL($5::uuid[]) OR id=ANY($6::uuid[])) ORDER BY name',
    [catalog,req.user.company,isAdmin(req.user),req.user.unit_id,demoUnits,catalog?[]:isDemo(req.user)?demoUnits:canTestMag(req.user)?[magUnit]:[]]);
  res.json(rows.rows);
});
app.post('/api/units',async(req,res)=>{
  if(req.user.role!=='superadmin')throw new InputError('Somente o administrador geral pode cadastrar unidades.',403);
  const company=companyOf(req);
  const name=required(req.body.name,'Nome da unidade',100),id=randomUUID();
  await transaction(async c=>{
    if((await c.query('SELECT id FROM conferencia.units WHERE lower(name)=lower($1) AND company=$2',[name,company])).rows.length)throw new InputError('Unidade já cadastrada.',409);
    await c.query('INSERT INTO conferencia.units(id,name,company) VALUES($1,$2,$3)',[id,name,company]);
    await audit(c,req.user,'create_unit',{id,name,company});
  });res.status(201).json({id,name,company});
});
app.post('/api/logout',async(req,res)=>{await query('DELETE FROM conferencia.sessions WHERE token=$1',[digest(tokenFrom(req))]);res.clearCookie('session',{path:'/'});res.json({ok:true});});
app.get('/api/dashboard',async(req,res)=>{
  const global=isAdmin(req.user)&&(!req.get('X-Unit-Id')||req.user.all_units===true);
  const rows=(await query(`SELECT u.id,u.name,
    COALESCE(i.planned,0)::text AS planned,COALESCE(i.actual,0)::text AS actual,
    COALESCE(i.lines,0)::int AS lines,COALESCE(i.completed,0)::int AS completed,
    COALESCE(i.pending,0)::int AS pending,COALESCE(d.notes,0)::int AS notes,
    COALESCE(b.open,0)::int AS open,COALESCE(l.locations,0)::int AS locations
    FROM conferencia.units u
    LEFT JOIN (SELECT d.unit_id,SUM(i.expected) AS planned,SUM(i.counted) AS actual,
      COUNT(*) AS lines,COUNT(*) FILTER(WHERE i.counted=i.expected) AS completed,
      COUNT(*) FILTER(WHERE i.counted=0 AND i.counted<>i.expected) AS pending
      FROM conferencia.items i JOIN conferencia.documents d ON d.id=i.document_id GROUP BY d.unit_id) i ON i.unit_id=u.id
    LEFT JOIN (SELECT unit_id,COUNT(*) AS notes FROM conferencia.documents GROUP BY unit_id) d ON d.unit_id=u.id
    LEFT JOIN (SELECT unit_id,COUNT(*) FILTER(WHERE status='open') AS open FROM conferencia.batches GROUP BY unit_id) b ON b.unit_id=u.id
    LEFT JOIN (SELECT unit_id,COUNT(*) AS locations FROM conferencia.locations GROUP BY unit_id) l ON l.unit_id=u.id
    WHERE (($1::boolean AND u.id NOT IN ('${demoUnit}','${masseyUnit}','${magUnit}') AND u.id IN (SELECT id FROM conferencia.units WHERE company=(SELECT company FROM conferencia.units WHERE id=$2::uuid))) OR (NOT $1::boolean AND u.id=$2::uuid)) ORDER BY u.name`,[global,req.user.unit_id])).rows;
  res.json({scope:global?'all':'unit',units:rows});
});
app.get('/api/dashboard/details/:kind',async(req,res)=>{
 const sources={
 notes:`SELECT d.id,u.id AS unit_id,u.name AS unit,d.number,b.name AS batch,b.status,COUNT(i.id)::int AS lines,COALESCE(SUM(i.expected),0)::text AS planned,COALESCE(SUM(i.counted),0)::text AS actual FROM conferencia.documents d JOIN conferencia.units u ON u.id=d.unit_id LEFT JOIN conferencia.batches b ON b.id=d.batch_id LEFT JOIN conferencia.items i ON i.document_id=d.id GROUP BY d.id,u.id,u.name,b.name,b.status`,
 pieces:`SELECT i.id,u.id AS unit_id,u.name AS unit,d.number,i.code,i.description,i.expected::text AS planned,i.counted::text AS actual,(i.expected-i.counted)::text AS balance FROM conferencia.items i JOIN conferencia.documents d ON d.id=i.document_id JOIN conferencia.units u ON u.id=d.unit_id`,
 open:`SELECT b.id,u.id AS unit_id,u.name AS unit,b.name AS batch,b.created,COUNT(DISTINCT d.id)::int AS notes,COALESCE(SUM(i.expected),0)::text AS planned,COALESCE(SUM(i.counted),0)::text AS actual FROM conferencia.batches b JOIN conferencia.units u ON u.id=b.unit_id LEFT JOIN conferencia.documents d ON d.batch_id=b.id LEFT JOIN conferencia.items i ON i.document_id=d.id WHERE b.status='open' GROUP BY b.id,u.id,u.name`,
 locations:`SELECT u.id AS unit_id,u.name AS unit,l.code,l.message,l.enabled FROM conferencia.locations l JOIN conferencia.units u ON u.id=l.unit_id`
 };
 const source=sources[req.params.kind];if(!source)throw new InputError('Indicador inválido.',404);
 const page=Math.max(1,Number.parseInt(req.query.page,10)||1),limit=50;
 const search=String(req.query.search||'').slice(0,150),unit=String(req.query.unit||'');
 const global=isAdmin(req.user)&&(!req.get('X-Unit-Id')||req.user.all_units===true);
 const params=[global,req.user.unit_id,unit,search];
 const filter=` FROM (${source}) detail WHERE (($1::boolean AND unit_id NOT IN ('${demoUnit}','${masseyUnit}','${magUnit}') AND unit_id IN (SELECT id FROM conferencia.units WHERE company=(SELECT company FROM conferencia.units WHERE id=$2::uuid))) OR (NOT $1::boolean AND unit_id=$2::uuid)) AND ($3='' OR unit_id::text=$3) AND ($4='' OR strpos(lower(row_to_json(detail)::text),lower($4))>0)`;
 const [count,rows]=await Promise.all([query('SELECT COUNT(*)::int AS total'+filter,params),query('SELECT *'+filter+' ORDER BY unit,unit_id,row_to_json(detail)::text LIMIT $5 OFFSET $6',[...params,limit,(page-1)*limit])]);
 res.json({rows:rows.rows,total:count.rows[0].total,page,limit,scope:global?'all':'unit'});
});
app.get('/api/state',async(req,res)=>{
  const params=[req.user.all_units===true,req.user.unit_id];
  const [batches,items,locations,labels]=await Promise.all([
    query(`SELECT b.*,u.name AS unit FROM conferencia.batches b JOIN conferencia.units u ON u.id=b.unit_id WHERE (($1::boolean AND b.unit_id NOT IN ('${demoUnit}','${masseyUnit}','${magUnit}') AND b.unit_id IN (SELECT id FROM conferencia.units WHERE company=(SELECT company FROM conferencia.units WHERE id=$2::uuid))) OR (NOT $1::boolean AND b.unit_id=$2::uuid)) ORDER BY b.created DESC`,params),
    query(`SELECT i.*,d.number,d.batch_id,d.unit_id,u.name AS unit FROM conferencia.items i JOIN conferencia.documents d ON d.id=i.document_id JOIN conferencia.units u ON u.id=d.unit_id WHERE (($1::boolean AND d.unit_id NOT IN ('${demoUnit}','${masseyUnit}','${magUnit}') AND d.unit_id IN (SELECT id FROM conferencia.units WHERE company=(SELECT company FROM conferencia.units WHERE id=$2::uuid))) OR (NOT $1::boolean AND d.unit_id=$2::uuid)) ORDER BY u.name,d.number,i.code`,params),
    req.query.locations === 'omit' ? {rows:[]} :
      query(`SELECT l.*,u.name AS unit FROM conferencia.locations l JOIN conferencia.units u ON u.id=l.unit_id WHERE (($1::boolean AND l.unit_id NOT IN ('${demoUnit}','${masseyUnit}','${magUnit}') AND l.unit_id IN (SELECT id FROM conferencia.units WHERE company=(SELECT company FROM conferencia.units WHERE id=$2::uuid))) OR (NOT $1::boolean AND l.unit_id=$2::uuid)) ORDER BY u.name,l.code`,params),
    query(`SELECT l.*,u.name AS unit FROM conferencia.labels l JOIN conferencia.units u ON u.id=l.unit_id WHERE (($1::boolean AND l.unit_id NOT IN ('${demoUnit}','${masseyUnit}','${magUnit}') AND l.unit_id IN (SELECT id FROM conferencia.units WHERE company=(SELECT company FROM conferencia.units WHERE id=$2::uuid))) OR (NOT $1::boolean AND l.unit_id=$2::uuid)) ORDER BY u.name,l.code`,params)]);
  res.json({batches:batches.rows,items:items.rows,locations:locations.rows,labels:labels.rows});
});
app.get('/api/locations',async(req,res)=>{
  const offset = Number(req.query.offset ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) throw new InputError('Página inválida.');
  const pageSize = 5000;
  const {rows} = await query(`SELECT l.*,u.name AS unit FROM conferencia.locations l JOIN conferencia.units u ON u.id=l.unit_id WHERE (($1::boolean AND l.unit_id NOT IN ('${demoUnit}','${masseyUnit}','${magUnit}') AND l.unit_id IN (SELECT id FROM conferencia.units WHERE company=(SELECT company FROM conferencia.units WHERE id=$2::uuid))) OR (NOT $1::boolean AND l.unit_id=$2::uuid)) ORDER BY u.name,u.id,l.code LIMIT $3 OFFSET $4`,
    [req.user.all_units === true,req.user.unit_id,pageSize + 1,offset]);
  let bytes = 0;
  const page = [];
  for (const row of rows.slice(0,pageSize)) {
    bytes += Buffer.byteLength(JSON.stringify(row)) + 1;
    if (bytes > 3800000) break;
    page.push(row);
  }
  res.json({rows:page,next:page.length < rows.length ? offset + page.length : null});
});
app.post('/api/import/xml',async(req,res)=>{
  const files = req.body.files;
  if(!Array.isArray(files)||!files.length||files.length>30) throw new InputError('Selecione entre 1 e 30 XML.');
  const docs=files.map(f=>{try{return parseNfe(f.content);}catch(e){throw new InputError(`${String(f.name).slice(0,100)}: ${e.message}`);}});
  if(req.user.company!=='INGA')for(const doc of docs)for(const item of doc.items){interpret(item.code,req.user.company);item.barcode=null;}
  if(docs.reduce((n,d)=>n+d.items.length,0)>5000) throw new InputError('Limite de 5000 itens por importação.');
  const batch=randomUUID();
  await transaction(async client=>{
    const legacy=await client.query('SELECT 1 FROM conferencia.documents WHERE unit_id=$1 AND identity !~ $2 LIMIT 1',[req.user.unit_id,protectedIdentityPattern]);
    if(legacy.rows.length) throw new InputError('Importação temporariamente indisponível durante a migração de notas.',503);
    await client.query('INSERT INTO conferencia.batches(id,unit_id,name) VALUES($1,$2,$3)',[batch,req.user.unit_id,required(req.body.name || `Importação ${new Date().toLocaleDateString('pt-BR')}`,'Nome',150)]);
    for(const doc of docs){
      const id=randomUUID();
      const identity=protectNfeIdentity(doc.identity);
      const inserted=await client.query('INSERT INTO conferencia.documents(id,unit_id,batch_id,identity,number) VALUES($1,$2,$3,$4,$5) ON CONFLICT(unit_id,identity) DO NOTHING RETURNING id',[id,req.user.unit_id,batch,identity,doc.number]);
      if(!inserted.rows.length) throw new InputError(`NF ${doc.number} já importada. Nenhum arquivo deste envio foi gravado.`,409);
      for(const i of doc.items) await client.query('INSERT INTO conferencia.items(id,document_id,code,barcode,description,expected,measure) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),id,i.code,i.barcode,i.description,i.expected,i.measure]);
    }
    await audit(client,req.user,'import_xml',{batch,documents:docs.length});
  });
  res.json({ok:true,batch});
});
app.patch('/api/items/:id',async(req,res)=>{
  const count=quantity(req.body.counted);
  let job;
  await transaction(async client=>{
    const item=(await client.query(`SELECT i.id,i.code,i.barcode,i.description,d.number,b.created,i.expected,i.counted,b.id AS batch_id,b.status FROM conferencia.items i JOIN conferencia.documents d ON d.id=i.document_id JOIN conferencia.batches b ON b.id=d.batch_id WHERE i.id=$1 AND d.unit_id=$2 FOR UPDATE OF b,i`,[req.params.id,req.user.unit_id])).rows[0];
    if(!item) throw new InputError('Item não encontrado.',404);
    if(item.status!=='open') throw new InputError('Conferência concluída. Reabra antes de editar.',409);
    if(!new Decimal(quantity(req.body.previous)).eq(item.counted)) throw new InputError('Item alterado por outro operador. Atualize a tela.',409);
    const massey=req.user.manufacturer==='MASSEY_FERGUSON';
    let reading;
    if(req.body.raw!==undefined){
      const raw=req.body.raw;
      if(typeof raw!=='string'||raw.length>4096)throw new InputError('Leitura inválida.');
      const parsed=interpret(raw,req.user.company);
      const norm=globalThis.ConferenciaBarcode.normalize;
      const matches=massey ? item.code.toUpperCase()===parsed.code.toUpperCase()
        : [item.code,item.barcode].filter(Boolean).some(code=>norm(code)===norm(parsed.code))||
          (!parsed.structured&&/^P/i.test(parsed.code)&&norm(item.code)===norm(parsed.code.slice(1)));
      if(!matches||!new Decimal(item.counted).plus(parsed.quantity).eq(count))throw new InputError('A leitura não corresponde ao item ou à quantidade da NF.');
      reading={raw,interpreted:parsed.code,quantity:parsed.quantity};
    }
    const excess=massey&&new Decimal(count).gt(item.expected)&&new Decimal(count).gt(item.counted);
    if(excess&&(!isAdmin(req.user)||req.body.authorizeExcess!==true))throw new InputError('Excedente exige confirmação de um administrador.',403);
    if(req.body.remote)job=await queueReading(client,req.user,item,reading,req.body.remote,printKey(req));
    await client.query('UPDATE conferencia.items SET counted=$1 WHERE id=$2',[count,item.id]);
    await audit(client,req.user,'count',{item:item.id,before:item.counted,after:count,manufacturer:req.user.manufacturer,reading,authorizedExcess:excess,job});
  });res.json({ok:true,job});
});
app.patch('/api/batches/:id',async(req,res)=>{
  const status=req.body.status;
  if(!['open','closed'].includes(status)) throw new InputError('Status inválido.');
  if(status==='open'&&!isAdmin(req.user)) throw new InputError('Somente administradores podem reabrir.',403);
  await transaction(async client=>{
    const b=await client.query('SELECT id FROM conferencia.batches WHERE id=$1 AND unit_id=$2 FOR UPDATE',[req.params.id,req.user.unit_id]);
    if(!b.rows.length)throw new InputError('Conferência não encontrada.',404);
    await client.query('UPDATE conferencia.batches SET status=$1 WHERE id=$2',[status,req.params.id]);
    await audit(client,req.user,status==='open'?'reopen':'close',{batch:req.params.id});
  });res.json({ok:true});
});
async function saveLocations(client,unit,rows){
  // Keep the last value for repeated codes, as in sequential upserts.
  const uniqueRows = [...new Map(rows.map(row => [row.code,row])).values()];
  const batchSize = 1000;
  for (let start = 0; start < uniqueRows.length; start += batchSize) {
    const params = [unit];
    const values = uniqueRows.slice(start,start + batchSize).map(row => {
      const offset = params.length;
      params.push(row.code,row.message,row.enabled);
      return '($1,$' + (offset + 1) + ',$' + (offset + 2) + ',$' + (offset + 3) + ')';
    });
    await client.query(`INSERT INTO conferencia.locations(unit_id,code,message,enabled)
      VALUES ${values.join(',')}
      ON CONFLICT(unit_id,code) DO UPDATE SET message=excluded.message,enabled=excluded.enabled`,params);
  }
}
app.post('/api/locations',async(req,res)=>{
  if(req.user.company!=='INGA')interpret(req.body.code,req.user.company);
  const row={code:required(req.body.code),message:required(req.body.message,'Mensagem'),enabled:req.body.enabled!==false};
  await transaction(async c=>{await saveLocations(c,req.user.unit_id,[row]);await audit(c,req.user,'save_location',{code:row.code});});res.json({ok:true});
});
app.post('/api/import/:kind',async(req,res)=>{
  const kind=req.params.kind;
  if(!['locations','labels'].includes(kind))throw new InputError('Tipo inválido.');
  let content = req.body.content;
  if (kind === 'locations' && typeof req.body.compressed === 'string') {
    try {
      content = (await decompressCsv(Buffer.from(req.body.compressed,'base64'),{maxOutputLength:32000000})).toString('utf8');
    } catch {
      throw new InputError('CSV compactado inválido ou muito grande.');
    }
  }
  const rows=readCsv(content,kind);
  if(req.user.company!=='INGA')for(const row of rows)interpret(row.code,req.user.company);
  await transaction(async c=>{
    if(kind==='locations')await saveLocations(c,req.user.unit_id,rows);
    else for(const r of rows)await c.query('INSERT INTO conferencia.labels VALUES($1,$2,$3,$4,$5)',[randomUUID(),req.user.unit_id,r.code,r.description,r.location]);
    await audit(c,req.user,`import_${kind}`,{records:rows.length});
  });res.json({ok:true,count:rows.length});
});
app.post('/api/labels',async(req,res)=>{
  const code=required(req.body.code);
  if(req.user.company!=='INGA')interpret(code,req.user.company);
  const description=String(req.body.description||'').slice(0,1000),location=String(req.body.location||'').slice(0,1000);
  await transaction(async c=>{await c.query('INSERT INTO conferencia.labels VALUES($1,$2,$3,$4,$5)',[randomUUID(),req.user.unit_id,code,description,location]);await audit(c,req.user,'add_label',{code});});res.json({ok:true});
});
app.delete('/api/labels/:id',async(req,res)=>{
  await transaction(async c=>{await c.query('DELETE FROM conferencia.labels WHERE id=$1 AND unit_id=$2',[req.params.id,req.user.unit_id]);await audit(c,req.user,'remove_label',{id:req.params.id});});res.json({ok:true});
});
app.get('/api/export/:kind',async(req,res)=>{
  let rows;
  if(req.params.kind==='locations')rows=[['barcode_code','custom_message'],...(await query(`SELECT code,message FROM conferencia.locations WHERE (($1::boolean AND unit_id NOT IN ('${demoUnit}','${masseyUnit}','${magUnit}') AND unit_id IN (SELECT id FROM conferencia.units WHERE company=(SELECT company FROM conferencia.units WHERE id=$2::uuid))) OR (NOT $1::boolean AND unit_id=$2::uuid)) ORDER BY code`,[req.user.all_units===true,req.user.unit_id])).rows.map(r=>[r.code,r.message])];
  else if(req.params.kind==='conference')rows=[['lote','nota','codigo','codigo_barras','descricao','esperado','conferido','diferenca'],...(await query(`SELECT b.name,d.number,i.* FROM conferencia.items i JOIN conferencia.documents d ON d.id=i.document_id JOIN conferencia.batches b ON b.id=d.batch_id WHERE (($1::boolean AND d.unit_id NOT IN ('${demoUnit}','${masseyUnit}','${magUnit}') AND d.unit_id IN (SELECT id FROM conferencia.units WHERE company=(SELECT company FROM conferencia.units WHERE id=$2::uuid))) OR (NOT $1::boolean AND d.unit_id=$2::uuid))`,[req.user.all_units===true,req.user.unit_id])).rows.map(r=>[r.name,r.number,r.code,r.barcode,r.description,r.expected,r.counted,new Decimal(r.counted).minus(r.expected).toFixed()])];
  else throw new InputError('Exportação inválida.');
  res.type('text/csv').attachment(`${req.params.kind}.csv`).send(csv(rows));
});
app.get('/api/audit',async(req,res)=>{
  if(!isAdmin(req.user))throw new InputError('Acesso restrito.',403);
  res.json((await query('SELECT a.*,u.email,n.name AS unit FROM conferencia.audit a JOIN conferencia.users u ON u.id=a.user_id JOIN conferencia.units n ON n.id=a.unit_id '+(req.user.role==='superadmin'?'WHERE n.company=$1 ':'WHERE a.unit_id=$1 ')+'ORDER BY a.created DESC LIMIT 200',req.user.role==='superadmin'?[req.user.company]:[req.user.unit_id])).rows);
});
app.get('/api/users',async(req,res)=>{
  if(!isAdmin(req.user))throw new InputError('Acesso restrito.',403);
  res.json((await query('SELECT u.id,u.email,u.role,u.active,u.unit_id,n.company,n.name AS unit FROM conferencia.users u JOIN conferencia.units n ON n.id=u.unit_id '+(req.user.role==='superadmin'?'':'WHERE u.unit_id=$1 ')+'ORDER BY u.email',req.user.role==='superadmin'?[]:[req.user.unit_id])).rows);
});
app.post('/api/users',async(req,res)=>{
  if(!isAdmin(req.user))throw new InputError('Acesso restrito.',403);
  const email=required(req.body.email,'E-mail',254).toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new InputError('E-mail inválido.');
  const role=req.body.role || 'operator';
  if(!['operator','admin','superadmin','counter'].includes(role))throw new InputError('Perfil inválido.');
  if(role==='superadmin'&&req.user.role!=='superadmin')throw new InputError('Somente o administrador geral pode criar outro administrador geral.',403);
  const company=companyOf(req);
  const unit=req.body.unit_id || req.user.unit_id;
  if(unit!==req.user.unit_id&&req.user.role!=='superadmin')throw new InputError('Unidade não autorizada.',403);
  const password=await hashPassword(req.body.password);
  await transaction(async c=>{
    if(!(await c.query('SELECT id FROM conferencia.units WHERE id=$1 AND id<>ALL($2::uuid[]) AND company=$3',[unit,demoUnits,company])).rows.length)throw new InputError('Unidade não encontrada.',404);
    await c.query('INSERT INTO conferencia.users(id,unit_id,email,password,role) VALUES($1,$2,$3,$4,$5)',[randomUUID(),unit,email,password,role]);
    await audit(c,req.user,'create_user',{email,role,unit_id:unit,company});
  });res.json({ok:true});
});
app.patch('/api/users/:id',async(req,res)=>{
  if(!isAdmin(req.user)||req.params.id===req.user.id)throw new InputError('Você não pode alterar este usuário.',403);
  if(req.body.company!==undefined){
    if(req.user.role!=='superadmin')throw new InputError('Acesso restrito ao administrador geral.',403);
    const company=companyOf(req),unit=required(req.body.unit_id,'Filial',36);
    await transaction(async c=>{
      const target=(await c.query('SELECT id,unit_id,role FROM conferencia.users WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
      if(!target||target.role==='superadmin')throw new InputError('Alteração não permitida.',403);
      const branch=await c.query('SELECT id FROM conferencia.units WHERE id=$1 AND company=$2 AND id<>ALL($3::uuid[])',[unit,company,demoUnits]);
      if(!branch.rows.length)throw new InputError('Filial incompatível com a empresa.',400);
      await c.query('UPDATE conferencia.users SET unit_id=$1 WHERE id=$2',[unit,target.id]);
      await c.query('DELETE FROM conferencia.sessions WHERE user_id=$1',[target.id]);
      await audit(c,req.user,'change_company',{id:target.id,from:target.unit_id,unit,company});
    });
    return res.json({ok:true});
  }
  if(typeof req.body.active!=='boolean')throw new InputError('Status inválido.');
  await transaction(async c=>{
    const target=(await c.query('SELECT id,unit_id,role FROM conferencia.users WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!target || (req.user.role!=='superadmin'&&target.unit_id!==req.user.unit_id))throw new InputError('Usuário não encontrado.',404);
    if(target.role==='superadmin'&&req.user.role!=='superadmin')throw new InputError('Acesso restrito ao administrador geral.',403);
    await c.query('UPDATE conferencia.users SET active=$1 WHERE id=$2',[req.body.active,target.id]);
    await c.query('DELETE FROM conferencia.sessions WHERE user_id=$1',[target.id]);
    await audit(c,req.user,'user_status',{id:target.id,active:req.body.active,unit_id:target.unit_id});
  });res.json({ok:true});
});
app.post('/api/password',async(req,res)=>{
  const current=(await query('SELECT password FROM conferencia.users WHERE id=$1',[req.user.id])).rows[0];
  if(!await verifyPassword(required(req.body.current,'Senha atual',256),current.password))throw new InputError('Senha atual incorreta.',400);
  const password=await hashPassword(req.body.password);
  await transaction(async c=>{const changed=await c.query('UPDATE conferencia.users SET password=$1 WHERE id=$2 AND password=$3 RETURNING id',[password,req.user.id,current.password]);if(!changed.rows.length)throw new InputError('Credenciais alteradas. Entre novamente.',401);await c.query('DELETE FROM conferencia.sessions WHERE user_id=$1',[req.user.id]);await audit(c,req.user,'change_password');});res.clearCookie('session',{path:'/'}).json({ok:true});
});
app.use('/api',(req,res)=>res.status(404).json({error:'Rota não encontrada.'}));
app.use(express.static(fileURLToPath(new URL('../public',import.meta.url))));
app.use((error,req,res,next)=>{
  const status=error.status || (error.code==='23505'?409:error.code==='22P02'?400:500);
  if(status===500)console.error(JSON.stringify({event:'request_error',id:randomUUID(),code:error.code || error.name}));
  res.status(status).json({error:status===500?'Falha no servidor. Verifique a configuração do banco.':error.code==='23505'?'Registro já existente.':error.code==='22P02'?'Identificador inválido.':error.message});
});
export default app;
