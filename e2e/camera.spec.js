import {test,expect,chromium} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import zxing from '@zxing/library';

test('câmera no celular lê uma única etiqueta Mercedes e preserva a quantidade',async({page})=>{
  // A NF-e é preparada no computador antes da conferência móvel.
  await page.goto('/');
  await page.locator('#login-form [name=email]').fill('global@exemplo.com');
  await page.locator('#login-form [name=password]').fill('SomenteTeste123!');
  await page.locator('#login-form button[type=submit]').click();
  await expect(page.locator('#global-admin')).toBeVisible();
  await page.locator('#unit-form [name=name]').fill('Câmera Mercedes');
  await page.locator('#unit-form button').click();
  await expect(page.locator('#toast')).toContainText('Unidade cadastrada');
  await page.locator('#unit-switch').selectOption({label:'Câmera Mercedes'});
  await expect(page.locator('#toast')).toContainText('Unidade em operação');
  const xml=(await readFile('samples/nfe-exemplo.xml','utf8')).replace('<cProd>000123</cProd>','<cProd>A  0009973612</cProd>').replace('<cEAN>7891234567895</cEAN>','<cEAN>SEM GTIN</cEAN>').replace('<qCom>2.000000</qCom>','<qCom>100.000000</qCom>');
  await page.locator('#xml').setInputFiles({name:'mercedes.xml',mimeType:'text/xml',buffer:Buffer.from(xml)});
  await expect(page.locator('#toast')).toContainText(/importad|recebid/i);
  await page.waitForSelector('body:not([aria-busy])');
  await page.evaluate(()=>localStorage.setItem('auto-print-per-scan-v3','scan'));
  let printRequests=0;
  await page.route('http://127.0.0.1:18191/**',route=>{printRequests++;return route.abort()});
  await expect(page.locator('#open-camera')).toBeHidden();
  await page.evaluate(()=>document.querySelector('#open-camera').click());
  await expect(page.locator('#camera')).toBeHidden();
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('#open-camera')).toBeHidden();
  await expect(page.locator('#scan-form input')).toBeEditable();
  await page.addInitScript(()=>Object.defineProperty(navigator,'userAgent',{value:'Mozilla/5.0 (iPhone) Mobile Safari'}));
  await page.reload();
  await expect(page.locator('#items')).toContainText('Produto de exemplo');
  for(const selector of ['.sidebar','#dashboard','#global-admin','#admin','#auto-print-mode','#export-conference','#print-labels','#xml'])
    await expect(page.locator(selector)).toBeHidden();
  const blocked=await page.evaluate(async()=> (await fetch('/api/import/xml',{method:'POST',headers:{'Content-Type':'application/json','X-Conference-Only':'1'},body:'{}'})).status);
  expect(blocked).toBe(403);
  const matrix=new zxing.DataMatrixWriter().encode('A  0009973612        00005,00',zxing.BarcodeFormat.DATA_MATRIX,240,240);
  const points=[];
  for(let x=0;x<240;x++)for(let y=0;y<240;y++)if(matrix.get(x,y))points.push([x,y]);
  await page.evaluate(points=>{
    navigator.mediaDevices.getUserMedia=async()=>{
      const c=document.createElement('canvas');
      c.width=640;c.height=480;
      const ctx=c.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,640,480);
      ctx.fillStyle='black';
      points.forEach(([x,y])=>ctx.fillRect(x+200,y+120,1,1));
      window.testStream=c.captureStream(10);
      return window.testStream;
    };
  },points);
  await page.locator('#open-camera').click();
  await expect(page.locator('#manual-beep')).toBeEnabled();
  await expect(page.locator('#auto-beep')).not.toBeChecked();
  await page.waitForTimeout(600);
  await expect(page.locator('#camera')).toBeVisible();
  await page.click('#manual-beep');
  await expect(page.locator('#copies-scan-quantity')).toHaveText('5,00');
  expect(await page.evaluate(()=>window.testStream.getTracks()[0].readyState)).toBe('ended');
  await page.locator('#copies-submit').click();
  await expect(page.locator('#missing-location-dialog')).toBeHidden();
  await expect(page.locator('#printer-setup-dialog')).toBeHidden();
  await expect(page.locator('#items tr').filter({hasText:'Produto de exemplo'}).locator('input')).toHaveValue('5.00');
  expect(printRequests).toBe(0);
  await page.screenshot({path:'playwright-results/mobile.png'});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await page.evaluate(()=>{
    window.focusModes=[];
    navigator.mediaDevices.getUserMedia=async()=>{
      const c=document.createElement('canvas');
      c.width=1600;c.height=900;
      const ctx=c.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
      const stream=c.captureStream(12);
      const track=stream.getVideoTracks()[0];
      track.getCapabilities=()=>({focusMode:['continuous','single-shot']});
      track.applyConstraints=async options=>window.focusModes.push(options.advanced[0].focusMode);
      window.showBars=async()=>{
        const image=new Image();image.src='/teste-leitor.svg';await image.decode();
        ctx.drawImage(image,12,234,1576,432);
      };
      return stream;
    };
  });
  await page.locator('#open-camera').click();
  await expect.poll(()=>page.evaluate(()=>window.focusModes)).toContain('continuous');
  const finder=page.locator('#camera .viewfinder');
  const box=await finder.boundingBox();
  expect(box.width).toBeGreaterThan(box.height);
  await page.click('#manual-beep');
  await expect(page.locator('#manual-beep')).toBeDisabled();
  await expect(page.locator('#manual-beep')).toBeEnabled();
  await finder.click();
  expect(await page.evaluate(()=>window.focusModes)).toContain('single-shot');
  await page.check('#auto-beep');
  await expect(page.locator('#manual-beep')).toBeHidden();
  await page.uncheck('#auto-beep');
  await expect(page.locator('#manual-beep')).toBeVisible();
  await page.check('#auto-beep');
  await page.evaluate(()=>window.showBars());
  await expect(page.locator('#copies-dialog')).toBeVisible();
  await expect(page.locator('#copies-scan-quantity')).toHaveText('5,00');
  await page.locator('#copies-cancel').click();
  await page.waitForSelector('body:not([aria-busy])');
  await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError')}});
  await page.locator('#open-camera').click();
  await expect(page.locator('#auto-beep')).toBeChecked();
  await expect(page.locator('#manual-beep')).toBeHidden();
  await expect(page.locator('#camera p')).toContainText('Permita');
  await page.locator('#stop-camera').click();
  await expect(page.locator('#scan-form input')).toBeEditable();
});

test('PWA no computador permite camera sem alterar o campo do leitor',async({page})=>{
  await page.addInitScript(()=>{
    const media=window.matchMedia.bind(window);
    window.matchMedia=q=>q==='(display-mode: standalone)'?media('all'):media(q);
  });
  await page.goto('/');
  await page.fill('#login-form [name=email]','admin@conferencia.local');
  await page.fill('#login-form [name=password]','SomenteTeste123!');
  await page.click('#login-form [type=submit]');
  await expect(page.locator('#open-camera')).toBeVisible();
  await expect(page.locator('#scan-form input')).toBeEditable();
  await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError')}});
  await page.click('#open-camera');
  await expect(page.locator('#camera p')).toContainText('Permita');
});

test('celular com agente desktop e instalacao do PWA',async({baseURL})=>{
  const context=await chromium.launchPersistentContext('',{channel:'chrome',baseURL,hasTouch:true,viewport:{width:980,height:720},screen:{width:390,height:844}});
  try {
  const page=context.pages()[0];
  await page.goto('/');
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Page.enable');
  expect((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);
  expect(await page.evaluate(()=>ConferenciaDevice.cameraAllowed())).toBe(true);
  await page.evaluate(()=>{
    const event=new Event('beforeinstallprompt',{cancelable:true});
    event.prompt=async()=>{window.didPrompt=true};
    window.dispatchEvent(event);
  });
  await page.click('#login-form [data-install]');
  expect(await page.evaluate(()=>window.didPrompt)).toBe(true);
  await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
  await expect(page.locator('#login-form [data-install]')).toBeHidden();
  } finally { await context.close(); }
});
test('iPhone mostra como adicionar pelo Safari',async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(navigator,'userAgent',{value:'iPhone Mobile Safari'}));
  await page.goto('/');
  await page.click('#login-form [data-install]');
  await expect(page.locator('#install-help')).toContainText('Safari');
});
