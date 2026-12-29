import {randomUUID,randomBytes} from 'node:crypto';
import {stationQr} from './station-qr.js';
import '../public/label-template.js';
import {query,transaction} from './db.js';
import {digest,InputError,required} from './domain.js';
import {demoUnits,magUnit,canTestMag,isDemo} from './demo.js';

const edgeName='Navegador · Impressora padrão';
const cookie=(req,name)=>req.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
const cookieSettings={httpOnly:true,secure:!!process.env.VERCEL||process.env.NODE_ENV==='production',sameSite:'strict',maxAge:365*86400000};
const deviceKey=(user,token)=>digest('mobile:'+user.id+':'+token);
export function printKey(req){
  const device=cookie(req,'printDevice');
  return {session:req.sessionKey,device:device?deviceKey(req.user,device):null};
}
function check(user,manage=false){
  const home=user.unit_id===user.home_unit_id;
  const demo=demoUnits.includes(user.unit_id);
  const eligible=demo?(user.unit_id===magUnit?canTestMag(user):isDemo(user)):home||user.role==='superadmin';
  if(!eligible||user.all_units||!['operator','admin','superadmin'].includes(user.role)||manage&&user.role==='operator')
    throw new InputError('Sem permissão para esta estação de impressão.',403);
}
const stationSql="SELECT id,printer,edge_mode,seen>now()-interval '25 seconds' AS online,ready FROM conferencia.print_stations WHERE unit_id=$1";
async function station(c,user){
  check(user);
  return (await c.query(stationSql+' FOR UPDATE',[user.unit_id])).rows[0];
}
async function paired(c,id,key){
  return !!(await c.query('SELECT id FROM conferencia.print_links WHERE station=$1 AND (session_key=$2 OR device_hash=$3) AND expires>now()',[id,key.session,key.device])).rows.length;
}
async function enqueue(c,user,id,payload,key){
  const target=await station(c,user);
  if(!target||target.id!==id)throw new InputError('Estação alterada. Atualize a conexão.',409);
  if(target.edge_mode&&!payload.label)throw new InputError('Etiqueta indisponível para a central de impressão.');
  if(key&&!await paired(c,id,key))throw new InputError('Escaneie o QR Code atual da estação para imprimir.',403);
  const job=randomUUID();
  await c.query('INSERT INTO conferencia.print_queue(id,station,requester,payload) VALUES($1,$2,$3,$4)',[job,id,user.id,payload]);
  return job;
}
export async function queueReading(c,user,item,reading,options,key){
  check(user);
  if(!reading)throw new InputError('Somente leituras de NF geram etiquetas automáticas.');
  const codes=[item.barcode,item.code].filter(Boolean);
  const keys=codes.map(globalThis.ConferenciaBarcode.normalize);
  const loc=(await c.query(`SELECT message,enabled FROM conferencia.locations WHERE unit_id=$1
    AND (code=ANY($2::text[]) OR upper(regexp_replace(code,'[[:space:]\u200b\u200c\u200d\ufeff]','','g'))=ANY($3::text[]))
    ORDER BY CASE WHEN code=$2[1] THEN 0 WHEN upper(regexp_replace(code,'[[:space:]\u200b\u200c\u200d\ufeff]','','g'))=$3[1] THEN 1
      WHEN code=$2[2] THEN 2 ELSE 3 END,code LIMIT 1`,[user.unit_id,codes,keys])).rows[0];
  if(!loc?.enabled||!loc.message?.trim())throw new InputError('Alocação ausente ou desativada. Contagem não registrada. Desmarque a impressão para conferir sem etiqueta.');
  const profile=globalThis.ConferenciaBrands.profile(user.company);
  const label={...profile,branch:user.unit,code:item.code,description:item.description,location:loc.message,invoice:item.number,
    quantity:reading.quantity,entryDate:new Date(item.created).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}),preprinted:options.preprinted!==false};
  if(user.company==='JUMASA'){
    label.widthMm=options.widthMm??profile.widthMm;
    label.heightMm=options.heightMm??profile.heightMm;
  }
  let layout;
  try{layout=globalThis.conferenciaLayout(label);}catch(e){throw new InputError(e.message);}
  return enqueue(c,user,options.station,{code:item.code,location:loc.message,layout,label},key);
}

// Only the station credential can claim a job. A lost reply must never trigger a second print.
export async function poll(req,res){
  const edge=req.body.edge===true;
  const secret=edge?cookie(req,'printEdge'):(req.get('authorization')||'').replace(/^Bearer /,'');
  if(!secret)throw new InputError('Estação não autorizada.',401);
  const key=digest(secret);
  const {ack,ready,printer}=req.body;
  const result=await transaction(async c=>{
    const st=(await c.query(`UPDATE conferencia.print_stations s SET seen=now(),ready=$2
      FROM conferencia.users u, conferencia.units branch WHERE s.secret_hash=$1 AND s.edge_mode=$5 AND (NOT $5 OR s.id=$6::uuid) AND s.printer=$3 AND branch.id=s.unit_id
        AND (branch.company='MAGPARANA' OR $5 OR $4::boolean) AND u.id=s.owner_id AND u.active
        AND (u.role='superadmin' OR (u.role='admin' AND u.unit_id=s.unit_id)) RETURNING s.id`,[key,ready===true,printer,req.body.version===5,edge,edge?req.body.station:null])).rows[0];
    if(!st)throw new InputError('Estação não autorizada.',401);
    if(ack&&['submitted','failed'].includes(ack.status)){
      await c.query("UPDATE conferencia.print_queue SET status=$1,changed=now() WHERE station=$2 AND id=$3 AND status='sending'",[ack.status,st.id,ack.id]);
    }
    if(ready!==true)return {};
    const job=(await c.query(`UPDATE conferencia.print_queue SET status='sending',changed=now()
      WHERE id=(SELECT id FROM conferencia.print_queue WHERE station=$1 AND status='queued'
        ORDER BY created LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id,payload`,[st.id])).rows[0];
    return {job};
  });
  res.json(result);
}
export function remoteRoutes(app){
  app.get('/api/station',async(req,res)=>{
    check(req.user);
    const st=(await query(stationSql,[req.user.unit_id])).rows[0];
    if(!st)return res.json({company:req.user.company,branch:req.user.unit});
    if(req.mobileClient&&!await paired({query},st.id,printKey(req)))return res.json({id:st.id,needsPair:true});
    const jobs=(await query(`SELECT id,payload->>'code' AS code,created,
      CASE WHEN status='sending' AND changed<now()-interval '90 seconds' THEN 'unknown' ELSE status END AS status
      FROM conferencia.print_queue WHERE station=$1 ORDER BY created DESC LIMIT 20`,[st.id])).rows;
    const pending=(await query("SELECT count(*)::int AS n FROM conferencia.print_queue WHERE station=$1 AND status='queued'",[st.id])).rows[0].n;
    res.json({...st,jobs,pending});
  });
  app.post('/api/station/pair',async(req,res)=>{
    const device=randomBytes(32).toString('hex');
    let remember=false;
    await transaction(async c=>{
      const st=await station(c,req.user);
      if(!st||st.id!==req.body.station)throw new InputError('Estação inválida.',403);
      const valid=await c.query("SELECT id FROM conferencia.print_links WHERE station=$1 AND qr_hash=$2 AND expires>now()",[st.id,digest(required(req.body.code,'QR Code',80))]);
      if(!valid.rows.length)throw new InputError('QR Code expirado. Leia o QR atual no PC.',403);
      if(st.edge_mode){
        await c.query("INSERT INTO conferencia.print_links(id,station,device_hash,expires) VALUES($1,$2,$3,now()+interval '365 days')",[randomUUID(),st.id,deviceKey(req.user,device)]);
        remember=true;
        return;
      }
      await c.query("INSERT INTO conferencia.print_links(id,station,session_key,expires) SELECT $1,$2,token,expires FROM conferencia.sessions WHERE token=$3 AND user_id=$4 ON CONFLICT(station,session_key) DO NOTHING",[randomUUID(),st.id,req.sessionKey,req.user.id]);
    });
    if(remember)res.cookie('printDevice',device,{...cookieSettings,path:'/api'});
    res.json({ok:true});
  });
  app.get('/api/station/qr',async(req,res)=>{
    if(req.mobileClient)throw new InputError('O QR Code é exibido no PC.',403);
    check(req.user);
    const st=(await query(stationSql,[req.user.unit_id])).rows[0];
    if(!st)throw new InputError('Configure a estação.');
    let code,image;
    for(let i=0;i<4&&!image;i++){
      code=randomBytes(16).toString('base64url');
      image=await stationQr('https://conferencia-jade.vercel.app/?station='+st.id+'&unit='+req.user.unit_id+'#pair='+code);
    }
    if(!image)throw new InputError('Não foi possível gerar o QR Code. Tente novamente.',503);
    await query('DELETE FROM conferencia.print_links WHERE expires<=now()');
    await query("INSERT INTO conferencia.print_links(id,station,qr_hash,expires) VALUES($1,$2,$3,now()+interval '5 minutes')",[randomUUID(),st.id,digest(code)]);
    res.json({image});
  });
  app.post('/api/station',async(req,res)=>{
    check(req.user,true);
    const edge=req.body.edge===true;
    if(edge&&(req.mobileClient||req.body.tested!==true))
      throw new InputError('Teste a impressão silenciosa na filial.',403);
    const printer=edge?edgeName:required(req.body.printer,'Impressora',256);
    const token=randomBytes(32).toString('hex'),id=randomUUID();
    const saved=await query('INSERT INTO conferencia.print_stations(id,unit_id,owner_id,printer,secret_hash,edge_mode) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(unit_id) DO NOTHING RETURNING id',[id,req.user.unit_id,req.user.id,printer,digest(token),edge]);
    if(!saved.rows.length)throw new InputError('Já existe uma estação. Desvincule antes de trocar.',409);
    if(edge){
      res.cookie('printEdge',token,{...cookieSettings,path:'/api/station/poll'});
      return res.json({id,printer});
    }
    res.json({id,token});
  });
  app.post('/api/station/remove',async(req,res)=>{
    check(req.user,true);
    await transaction(async c=>{
      const st=await station(c,req.user);
      if(!st||st.id!==req.body.station)throw new InputError('Estação alterada.',409);
      await c.query("UPDATE conferencia.print_queue SET status='cancelled',changed=now() WHERE station=$1 AND status='queued'",[st.id]);
      await c.query("UPDATE conferencia.print_stations SET unit_id=null,secret_hash=$1,ready=false,seen=null WHERE id=$2",[digest(randomUUID()),st.id]);
    });
    res.json({ok:true});
  });
  app.post('/api/station/reprint',async(req,res)=>{
    check(req.user);
    const job=await transaction(async c=>{
      const st=await station(c,req.user);
      if(!st||st.id!==req.body.station)throw new InputError('Estação alterada.',409);
      const prev=(await c.query("SELECT payload FROM conferencia.print_queue WHERE station=$1 AND id=$2 AND (status IN ('submitted','failed') OR (status='sending' AND changed<now()-interval '90 seconds'))",[st.id,req.body.id])).rows[0];
      if(!prev)throw new InputError('Aguarde o resultado da impressão.',409);
      return enqueue(c,req.user,st.id,prev.payload,req.mobileClient?printKey(req):null);
    });
    res.json({job});
  });
}
