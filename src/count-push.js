import * as webpush from 'web-push';
import {Router} from 'express';
import {query} from './db.js';
import {InputError} from './domain.js';

const keys=process.env.COUNT_VAPID_KEYS?JSON.parse(process.env.COUNT_VAPID_KEYS):
  process.env.TEST_DB==='1'?webpush.generateVAPIDKeys():null;
const providers=/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
export const pushRouter=Router();
pushRouter.get('/',(req,res)=>res.json({publicKey:keys?.publicKey||null}));
pushRouter.post('/',async(req,res)=>{
  const {endpoint,keys:client,remove}=req.body;
  if(typeof endpoint!=='string'||endpoint.length>2000)throw new InputError('Inscrição inválida.');
  if(remove===true){
    await query('DELETE FROM conferencia.count_push WHERE endpoint=$1 AND user_id=$2',[endpoint,req.user.id]);
    return res.json({enabled:false});
  }
  if(!keys)throw new InputError('Notificações indisponíveis.',503);
  let url;
  try{url=new URL(endpoint);}catch{throw new InputError('Endereço inválido.');}
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||!providers.test(url.hostname)||
    !/^[\w-]{87}=?$/.test(client?.p256dh||'')||!/^[\w-]{22}(==)?$/.test(client?.auth||''))throw new InputError('Inscrição de push inválida.');
  const subscription={endpoint:url.href,keys:{p256dh:client.p256dh,auth:client.auth}};
  await query(`INSERT INTO conferencia.count_push(endpoint,user_id,subscription) VALUES($1,$2,$3)
    ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,subscription=excluded.subscription,updated=now()`,[url.href,req.user.id,JSON.stringify(subscription)]);
  res.json({enabled:true});
});

export async function notifyCounters(id,people,send=webpush.sendNotification){
  const accepted=new Set();
  if(!keys)return 0;
  const rows=(await query(`SELECT s.user_id,s.subscription FROM conferencia.count_push s
    JOIN conferencia.users u ON u.id=s.user_id WHERE u.active AND s.user_id=ANY($1::uuid[])`,[people])).rows;
  const payload=JSON.stringify({type:'inventory',id});
  for(let i=0;i<rows.length;i+=12){
    await Promise.allSettled(rows.slice(i,i+12).map(async({user_id,subscription})=>{
      try{
        await send(subscription,payload,{TTL:3600,urgency:'high',timeout:5000,
          vapidDetails:{...keys,subject:'https://conferencia-jade.vercel.app'}});
        accepted.add(user_id);
      }catch(error){
        if([404,410].includes(error.statusCode))await query('DELETE FROM conferencia.count_push WHERE endpoint=$1 AND user_id=$2',[subscription.endpoint,user_id]);
      }
    }));
  }
  return accepted.size;
}
