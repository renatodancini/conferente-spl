import http from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
const root=dirname(fileURLToPath(import.meta.url));
function powershell(args){return new Promise((resolve,reject)=>{const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',...args],{windowsHide:true});let output='',error='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>error+=d);child.on('error',reject);child.on('close',code=>code===0?resolve(output.trim()):reject(new Error(error.trim()||'Falha no spooler do Windows.')));});}
export function windowsDriver(){return {
  ready:async name=>{
    const script="Get-CimInstance Win32_Printer | Where-Object { -not $_.WorkOffline -and $_.PrinterStatus -notin 6,7 -and $_.PortName -notmatch '^(FILE:|PORTPROMPT:|NUL:)' } | ForEach-Object { $_.Name }";
    const list=await powershell(['-Command','[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; '+script]);
    return list.split(/\r?\n/).includes(name);
  },
  printers:async()=>JSON.parse(await powershell(['-Command',"[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; ConvertTo-Json -Compress -InputObject @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters | ForEach-Object { [string]$_ })"])) ,
  pair:async()=>await powershell(['-Command',"Add-Type -AssemblyName System.Windows.Forms; if([System.Windows.Forms.MessageBox]::Show('Autorizar o sistema Conferencia a imprimir neste computador?','Conferencia - Autorizar navegador','YesNo','Question') -eq 'Yes'){exit 0}else{exit 1}"]),
  print:async(job)=>{const file=join(root,'job-'+job.id+'.json');await writeFile(file,JSON.stringify(job),{mode:0o600});try{await powershell(['-File',join(root,'print.ps1'),'-JobPath',file]);}finally{await import('node:fs/promises').then(fs=>fs.unlink(file).catch(()=>{}));}},
};}
export function startRemote({config,driver,send=async body=>{
  const response=await fetch('https://conferencia-jade.vercel.app/api/station/poll',{
    method:'POST',redirect:'error',headers:{Authorization:'Bearer '+config.remote.token,'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(15000)
  });
  if(response.status===401)return {revoked:true};
  if(!response.ok)throw Error('Estação indisponível');
  return response.json();
}}){
  let ack,checked=0,ready=false,stopped=false,timer;
  async function step(){
    const station=config.remote;
    let delay=4000;
    try{
      if(!station)return;
      if(Date.now()-checked>15000){
        ready=driver.ready?await driver.ready(station.printer):(await driver.printers()).includes(station.printer);
        checked=Date.now();
      }
      const {job,revoked}=await send({printer:station.printer,ready,ack,version:5});
      ack=undefined;
      if(station!==config.remote)return;
      if(revoked){config.remote=null;return;}
      if(!job)return;
      if(!/^[a-f0-9-]{36}$/.test(job.id)||!/^[1-4]{13,200}$/.test(job.payload?.layout?.bars||''))throw Error('Etiqueta inválida');
      try{
        await driver.print({id:job.id,printer:station.printer,labels:[job.payload]});
        ack={id:job.id,status:'submitted'};
      }catch{
        ack={id:job.id,status:'failed'};
        checked=0;
      }
      delay=10;
    }catch{delay=12000;}
    finally{if(!stopped){timer=setTimeout(step,delay);timer.unref();}}
  }
  step();
  return ()=>{stopped=true;clearTimeout(timer);};
}
export async function createAgent({directory=root,driver=windowsDriver(),origins=['https://conferencia-jade.vercel.app','https://conferencia-ia-mundi.vercel.app']}={}){
  await mkdir(directory,{recursive:true});const configFile=join(directory,'settings.json');
  let config;try{config=JSON.parse(await readFile(configFile,'utf8'));}catch{config={token:randomBytes(32).toString('hex'),printer:'',jobs:{}};}
  const save=()=>writeFile(configFile,JSON.stringify(config),{mode:0o600});await save();
  let serial=Promise.resolve(),pairing=false;
  const printers=async()=>(await driver.printers()).filter(name=>!/(?:print to pdf|onenote|xps document|^fax$)/i.test(name));
  const server=http.createServer(async(req,res)=>{
    const origin=req.headers.origin;
    const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    if(!origins.includes(origin))return reply(403,{error:'Origem não autorizada.'});
    if(!/^127\.0\.0\.1:\d+$/.test(req.headers.host||''))return reply(403,{error:'Host inválido.'});
    res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');
    res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
    try{
      if(req.url==='/health'&&req.method==='GET')return reply(200,{ok:true,version:5});
      if(req.url==='/pair'&&req.method==='POST'){
        if(pairing)return reply(409,{error:'Uma autorização já está aberta no Windows.'});
        pairing=true;try{await driver.pair();return reply(200,{token:config.token});}finally{pairing=false;}
      }
      const token=String(req.headers.authorization||'').replace(/^Bearer /,'');
      if(token.length!==config.token.length||!timingSafeEqual(Buffer.from(token),Buffer.from(config.token)))return reply(401,{error:'Autorize este navegador no conector local.'});
      if(req.method==='GET'&&req.url==='/printers')return reply(200,{printers:await printers(),selected:config.printer});
      if(req.method!=='POST')return reply(404,{error:'Rota não encontrada.'});
      if(!/^application\/json/.test(req.headers['content-type']||''))return reply(415,{error:'JSON obrigatório.'});
      let body='';for await(const chunk of req){body+=chunk;if(body.length>2000000)throw new Error('Pedido muito grande.');}
      const data=JSON.parse(body);
      if(req.url==='/remote'){
        if(!/^[a-f0-9]{64}$/.test(data.token)||!(await printers()).includes(data.printer))return reply(400,{error:'Impressora ou autorização inválida.'});
        config.remote={token:data.token,printer:data.printer};
        await save();
        return reply(200,{ok:true});
      }
      if(req.url==='/settings'){
        if(!(await printers()).includes(data.printer))return reply(400,{error:'Selecione uma impressora física instalada neste PC.'});
        config.printer=data.printer;await save();return reply(200,{ok:true,selected:config.printer});
      }
      if(req.url!=='/print')return reply(404,{error:'Rota não encontrada.'});
      if(!/^[a-zA-Z0-9-]{16,80}$/.test(data.id||''))return reply(400,{error:'Identificador de impressão inválido.'});
      if(config.jobs[data.id])return reply(config.jobs[data.id].status==='submitted'?200:409,config.jobs[data.id]);
      if(!Array.isArray(data.labels)||!data.labels.length||data.labels.length>500)return reply(400,{error:'Informe de 1 a 500 etiquetas.'});
      for(const label of data.labels){for(const key of ['code','description','location'])if(typeof label[key]!=='string'||label[key].length>1000)throw new Error('Dados de etiqueta inválidos.');if(!label.code.trim())throw new Error('Código obrigatório.');}
      if(!config.printer||!(await printers()).includes(config.printer))return reply(409,{error:'Selecione uma impressora física instalada neste computador.'});
      config.jobs[data.id]={status:'pending'};await save();
      const printer=config.printer;
      const run=serial.then(async()=>{
        config.jobs[data.id]={status:'printing'};await save();
        try{await driver.print({id:data.id,printer,labels:data.labels});config.jobs[data.id]={status:'submitted'};}
        catch(error){config.jobs[data.id]={status:'failed',error:error.message};}
        const ids=Object.keys(config.jobs);for(const id of ids.slice(0,-200))delete config.jobs[id];await save();return config.jobs[data.id];
      });serial=run.catch(()=>{});const result=await run;reply(result.status==='submitted'?200:502,result);
    }catch(error){reply(400,{error:error.message||'Falha no conector.'});}
  });
  const stop=startRemote({config,driver});
  server.on('close',stop);
  return server;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const server=await createAgent();server.on('error',()=>console.error('Não foi possível iniciar o conector na porta 18191.'));server.listen(18191,'127.0.0.1',()=>console.log('Conector Conferencia ativo em 127.0.0.1:18191'));
}
