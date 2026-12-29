import {test,expect} from '@playwright/test';
for(const [brand,raw,code] of [['Jumasa','1097013M1','1097013M1'],['Mercedes-Benz','7891234567895','000123'],['MAG Paraná']])
test((raw?'Chrome ':'Edge ')+brand+': teste único, duas etiquetas, vínculo por conta e retomada',async({browser})=>{
 const context=await browser.newContext({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/145.0.0.0 Safari/537.36'+(raw?'':' Edg/145.0.0.0')});
 const pc=await context.newPage();
 async function login(page,url,email='admin@conferencia.local'){
   await page.goto(url);
   await page.fill('#login-form [name=email]',email);
   await page.fill('#login-form [name=password]','SomenteTeste123!');
   await page.click('#login-form [type=submit]');
   await page.waitForSelector('#workspace');
   await page.waitForSelector('body:not([aria-busy])');
 }
 await login(pc,'/');
 const id=await pc.locator('#unit-switch option').filter({hasText:brand}).getAttribute('value');
 await pc.selectOption('#unit-switch',id);
 await expect(pc.locator('#edge-open')).toBeVisible();
 let edge=await pc.context().newPage();
 await pc.context().addInitScript(()=>{
   window.print=()=>{
     localStorage.setItem('calls',JSON.stringify([...JSON.parse(localStorage.getItem('calls')||'[]'),document.querySelector('#print-area').textContent]));
     window.dispatchEvent(new Event('afterprint'));
   };
 });
 await edge.goto(await pc.locator('#edge-open').getAttribute('href'));
 await edge.click('#test');
 await expect(edge.locator('#activate')).toBeDisabled();
 await edge.check('#confirmed');
 await edge.click('#activate');
 await expect(edge.locator('#status')).toContainText('Central ativa');
 await expect(edge.locator('#qr')).toHaveAttribute('src',/^data:image/);
 await edge.addScriptTag({url:'/vendor/zxing-browser.min.js'});
 const link=await edge.evaluate(async()=>{
   const img=document.querySelector('#qr');await img.decode();
   const canvas=document.createElement('canvas');canvas.width=canvas.height=img.naturalWidth;canvas.getContext('2d').drawImage(img,0,0);
   return new ZXingBrowser.BrowserQRCodeReader().decodeFromCanvas(canvas).getText();
 });
 const url=new URL(link);
 const phone=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,userAgent:'Android Mobile'});
 await login(phone,'/'+url.search+url.hash,raw?undefined:'marco.antonio@ingaveiculos.com.br');
 await expect(phone.locator('#station-auto')).toBeChecked();
 const calls=()=>edge.evaluate(()=>JSON.parse(localStorage.getItem('calls')));
 const read=async code=>{
   await phone.fill('#scan-form input',code);
   await phone.press('#scan-form input','Enter');
   await phone.waitForSelector('body:not([aria-busy])');
 };
 const original=edge;
 if(raw){
   await pc.reload();
   await pc.waitForSelector('#queue-backup',{state:'attached'});
   await original.close();
   edge=pc.frames().find(f=>f.url().includes('backup=1'));
   await expect(edge.locator('#status')).toContainText('Central ativa');
   if(brand==='Jumasa')await phone.fill('#remote-width','90');
   await read(raw);
   await expect.poll(async()=>(await calls()).length,{timeout:12000}).toBe(2);
   expect((await calls())[1]).toContain(code);
   expect(await edge.locator('#paper').evaluate(el=>el.sheet.cssRules[0].style.size)).toBe(brand==='Jumasa'?'90mm 25mm':'100mm 25mm');
 }else{
 await read('1097013M1');
 await read('1447048M1');
 await expect.poll(async()=>(await calls()).length,{timeout:12000}).toBe(3);
 const rows=await calls();
 expect(rows[0]).toContain('TESTE');
 expect(rows[1]).toContain('1097013M1');
 expect(rows[2]).toContain('1447048M1');
 await edge.reload();
 await expect(edge.locator('#status')).toContainText('Central ativa');
 await phone.request.post('/api/logout',{data:{}});
 await login(phone,'/','marco.antonio@ingaveiculos.com.br');
 await expect(phone.locator('#station-auto')).toBeChecked();
 await read('71393285');
 await expect.poll(async()=>(await calls()).length,{timeout:12000}).toBe(4);
 await phone.request.post('/api/logout',{data:{}});
 await login(phone,'/'+url.search);
 await expect(phone.locator('#station-state')).toContainText('leia o QR Code');
 }
 const remove=await pc.request.post('/api/station/remove',{headers:{'X-Unit-Id':id},data:{station:url.searchParams.get('station')}});
 expect(remove.status()).toBe(200);
 await expect(edge.locator('#status')).toContainText('desvinculada',{timeout:9000});
 await phone.close();await original.close();await context.close();
});
