import {test,expect} from '@playwright/test';
import {startRemote} from '../public/print-agent/agent.mjs';
for(const [brand,code,raw] of [['MAG Paraná','1097013M1','1097013M1'],['Jumasa','1097013M1','1097013M1'],['Mercedes-Benz','000123','7891234567895']])
test(brand+': celular envia pelo conector, sem diálogo nem navegador no PC',async({browser})=>{
 const desk=await browser.newPage();
 async function login(p,url='/',email='admin@conferencia.local'){
   await p.goto(url);
   await p.fill('#login-form [name=email]',email);
   await p.fill('#login-form [name=password]','SomenteTeste123!');
   await p.click('#login-form [type=submit]');
   await p.waitForSelector('#workspace');
   await p.waitForSelector('body:not([aria-busy])');
 }
 await login(desk);
 const id=await desk.locator('#unit-switch option').filter({hasText:brand}).getAttribute('value');
 await desk.selectOption('#unit-switch',id);
 await expect(desk.locator('#station-setup')).toContainText('Conferente-Windows.msi');
 await expect(desk.locator('#station-find')).toBeVisible();
 const printer='Zebra teste';
 let token;
 await desk.evaluate(name=>{
   ConferenciaPrinter.connect=async()=>({printers:[name]});
   ConferenciaPrinter.remote=async(_,value)=>window.testToken=value;
 },printer);
 await desk.click('#station-find');
 await desk.click('#station-register');
 await expect(desk.locator('#station-qr')).toBeVisible();
 await expect(desk.locator('#station-qr')).toHaveAttribute('src',/^data:image/);
 token=await desk.evaluate(()=>window.testToken);
 const headers={'X-Unit-Id':id};
 const st=(await (await desk.request.get('/api/station',{headers})).json()).id;
 await desk.addScriptTag({url:'/vendor/zxing-browser.min.js'});
 const link=await desk.evaluate(async()=>{
   const img=document.querySelector('#station-qr');await img.decode();
   const canvas=document.createElement('canvas');canvas.width=canvas.height=img.naturalWidth;canvas.getContext('2d').drawImage(img,0,0);
   return new ZXingBrowser.BrowserQRCodeReader().decodeFromCanvas(canvas).getText();
 });
 const url=new URL(link);
 expect(url.searchParams.get('station')).toBe(st);
 const adminPhone=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,userAgent:'Android Mobile'});
 await login(adminPhone,'/'+url.search);
 await expect(adminPhone.locator('#station-state')).toContainText('leia o QR Code');
 const mobileHeaders={...headers,'X-Conference-Only':'1'};
 expect((await adminPhone.request.get('/api/station/qr',{headers:mobileHeaders})).status()).toBe(403);
 expect((await adminPhone.request.post('/api/station/pair',{headers:mobileHeaders,data:{station:st,code:'expirado'}})).status()).toBe(403);
 await adminPhone.goto('/'+url.search+url.hash);
 await adminPhone.reload();
 await expect(adminPhone.locator('#station-auto')).toBeChecked();
 await adminPhone.close();
 await desk.close();
 const phone=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,userAgent:'Android Mobile'});
 await phone.addInitScript(()=>{window.print=()=>window.didPrint=true;});
 await login(phone,'/'+url.search+url.hash,brand==='MAG Paraná'?'marco.antonio@ingaveiculos.com.br':'admin@conferencia.local');
 if(brand==='MAG Paraná')await expect(phone.locator('#unit-switch option').filter({hasText:'Demonstração'})).toHaveCount(1);
 await expect(phone.locator('#station-auto')).toBeChecked();
 if(brand==='MAG Paraná')await phone.selectOption('#station-roll','blank');
 else await expect(phone.locator('#station-roll')).toBeHidden();
 if(brand==='Jumasa')await phone.fill('#remote-width','90');
 const other=await adminUnit(phone,id);
 if(other)expect((await phone.request.post('/api/station/pair',{headers:{'X-Unit-Id':other},data:{station:st,code:url.hash.slice(6)}})).status()).toBe(403);
 await phone.fill('#scan-form input',raw);
 await phone.press('#scan-form input','Enter');
 const status=async()=>await (await phone.request.get('/api/station',{headers})).json();
 await expect.poll(async()=>(await status()).pending).toBe(1);
 const printed=[];
 const send=async body=>{
   const r=await phone.request.post('/api/station/poll',{headers:{Authorization:'Bearer '+token},data:{version:5,...body}});
   expect(r.status()).toBe(200);
   return r.json();
 };
 const stop=startRemote({config:{remote:{token,printer}},driver:{ready:async()=>true,print:async job=>printed.push(job)},send});
 try{
   await expect.poll(async()=>(await status()).jobs[0].status).toBe('submitted');
   expect(printed).toHaveLength(1);
   const label=printed[0].labels[0];
   expect(label.code).toBe(code);
   if(brand==='Mercedes-Benz')expect(label.location).toBe('DEMO-B01');
   if(brand==='Jumasa')expect(label.layout).toMatchObject({massey:true,widthMm:90,heightMm:25});
   if(brand==='MAG Paraná')expect(label.layout).toMatchObject({mag:true,preprinted:false,widthMm:50,heightMm:30});
   expect(await phone.evaluate(()=>window.didPrint)).toBeFalsy();
   expect(await send({printer,ready:true})).toEqual({});
 }finally{stop();}
 const [first]=(await status()).jobs;
 const repeat=await phone.request.post('/api/station/reprint',{headers,data:{id:first.id,station:st}});
 expect(repeat.status()).toBe(200);
 const claimed=await send({printer,ready:true});
 expect(claimed.job.payload.code).toBe(code);
 expect(await send({printer,ready:true})).toEqual({});
 await send({printer,ready:true,ack:{id:claimed.job.id,status:'failed'}});
 expect((await status()).jobs[0].status).toBe('failed');
 expect((await phone.request.post('/api/station/remove',{headers:{...headers,'X-Conference-Only':'1'},data:{station:st}})).status()).toBe(403);
 const pc=await browser.newPage();
 await login(pc);
 const reset=await pc.request.post('/api/station/remove',{headers,data:{station:st}});
 expect(reset.status()).toBe(200);
 expect((await phone.request.post('/api/station/poll',{headers:{Authorization:'Bearer '+token},data:{printer,ready:true}})).status()).toBe(401);
 const second=await pc.request.post('/api/station',{headers,data:{printer}});
 expect(second.status()).toBe(200);
 const replacement=(await second.json()).id;
 expect(replacement).not.toBe(st);
 const items=async()=>(await (await phone.request.get('/api/state',{headers})).json()).items;
 const item=(await items()).find(i=>i.code===code);
 const stale=await phone.request.patch('/api/items/'+item.id,{headers,data:{raw:item.code,previous:item.counted,counted:String(Number(item.counted)+1),remote:{station:st}}});
 expect(stale.status()).toBe(409);
 expect((await items()).find(i=>i.id===item.id).counted).toBe(item.counted);
 await pc.request.post('/api/station/remove',{headers,data:{station:replacement}});
 await pc.close();
 await phone.close();
});

async function adminUnit(page,id){
 return page.locator('#unit-switch option').evaluateAll((nodes,id)=>nodes.map(n=>n.value).find(v=>v!==id&&v!=='all'),id);
}

test('Marco configura Vitorino e vê o QR sem abrir outro menu',async({page})=>{
  await page.goto('/');
  await page.fill('#login-form [name=email]','marco.antonio@ingaveiculos.com.br');
  await page.fill('#login-form [name=password]','SomenteTeste123!');
  await page.click('#login-form [type=submit]');
  await page.waitForSelector('#workspace');
  await expect(page.locator('#station-state')).toContainText('Selecione a filial');
  await page.selectOption('#unit-switch',{label:'Vitorino'});
  await expect(page.locator('#station-find')).toBeVisible();
  await expect(page.locator('#station-state')).toContainText('Vitorino');
  await page.evaluate(()=>{ConferenciaPrinter.connect=async()=>{throw Error('Conector indisponível');};});
  await page.click('#station-find');
  await expect(page.locator('#station-help')).toContainText('Conector indisponível');
  await page.evaluate(()=>{
    ConferenciaPrinter.connect=async()=>({printers:['Térmica Vitorino']});
    ConferenciaPrinter.remote=async()=>{};
  });
  await page.click('#station-find');
  await page.click('#station-register');
  await expect(page.locator('#station-qr')).toHaveAttribute('src',/^data:image/);
  await expect(page.locator('#station-qr')).toBeVisible();
  page.once('dialog',d=>d.accept());
  await page.click('#station-remove');
  await expect(page.locator('#station-find')).toBeVisible();
});
