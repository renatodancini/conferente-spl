import {test,expect} from '@playwright/test';
test('inventario exclusivo da conta designada e isolado por filial',async({page})=>{
  async function login(mail){
    await page.goto('/');
    await page.fill('#login-form [name=email]',mail);
    await page.fill('#login-form [name=password]','SomenteTeste123!');
    await page.click('#login-form [type=submit]');
    await expect(page.locator('#workspace')).toBeVisible();
    await page.waitForSelector('body:not([aria-busy])');
  }
  await login('admin@conferencia.local');
  await page.click('#stock-link');
  await page.click('#stock-admin-view');
  await page.click('#stock-new');
  await page.fill('#stock-create [name=name]','Inventario A');
  await page.setInputFiles('#stock-create [type=file]','public/modelo-estoque.csv');
  await page.click('#stock-create button');
  await expect(page.locator('#stock-lines')).toContainText('1097013M1');
  const id=await page.inputValue('#stock-list');
  const input=page.locator('#stock-scan input');
  for(const key of ['Tab','Enter']){
    await input.fill('1097013M1');
    await input.press(key);
  }
  await expect(page.locator('#stock-message')).toContainText('Total contado: 2');
  await expect(page.locator('#stock-lines')).toContainText('-8');
  await page.locator('#stock-lines button').first().click();
  await page.fill('#stock-action input','10');
  await page.click('#stock-accept');
  await expect(page.locator('#stock-message')).toContainText('Total contado: 10');
  await page.check('#stock-filter');
  await expect(page.locator('#stock-lines')).not.toContainText('1097013M1');
  await input.fill('999987');
  await input.press('Enter');
  await expect(page.locator('#stock-lines')).toContainText('Fora da lista');
  const download=page.waitForEvent('download');
  await page.click('#stock-export');
  expect((await download).suggestedFilename()).toBe('estoque.csv');
  await page.click('#stock-close');
  await page.click('#stock-accept');
  await expect(input).toBeHidden();
  await page.click('#stock-new');
  await page.fill('#stock-create [name=name]','Livre');
  await page.click('#stock-create button');
  await input.fill('A  0009973612        00005,00');
  await input.press('Enter');
  await expect(page.locator('#stock-message')).toContainText('Total contado: 5');
  await expect(page.locator('#stock-summary')).toContainText('0 diverg');
  await page.click('#stock-dismiss');
  const url='/api/inventory/'+id;
  const headers={'X-Unit-Id':await page.inputValue('#unit-switch')};
  expect((await page.request.post(url+'/scan',{headers,data:{code:'123'}})).status()).toBe(409);
  expect((await page.request.get(url)).status()).toBe(404);
  await page.click('#logout');
  await expect(page.locator('#login')).toBeVisible();
  await login('global@exemplo.com');
  await expect(page.locator('#stock-link')).toBeHidden();
  for(const path of ['/api/inventory',url,url+'?csv=1'])expect((await page.request.get(path)).status()).toBe(403);
  expect((await page.request.post('/api/inventory',{data:{name:'Teste'}})).status()).toBe(403);
});
test('mapa de 24 caixas acompanha leituras, sobras e correcoes',async({page})=>{
  await page.goto('/');
  await page.fill('#login-form [name=email]','admin@conferencia.local');
  await page.fill('#login-form [name=password]','SomenteTeste123!');
  await page.click('#login-form [type=submit]');
  await page.click('#stock-link');
  await page.click('#stock-admin-view');
  await page.click('#stock-new');
  await page.fill('#stock-create [name=name]','Teste do mapa');
  await page.setInputFiles('#stock-create [type=file]','public/inventario-teste.csv');
  await page.click('#stock-create button');
  await expect(page.locator('#wh-percent')).toHaveText('0%');
  await expect(page.locator('#wh-art [data-slot]')).toHaveCount(24);
  const input=page.locator('#stock-scan input');
  async function scan(code){
    await input.fill(code);
    await input.press('Enter');
    await expect(page.locator('#stock-list')).toBeEnabled();
  }
  await scan('1097013M1');
  await expect(page.locator('#wh-units')).toContainText('1 de 48');
  await scan('1097013M1');
  await expect(page.locator('#wh-units')).toContainText('1 de 48');
  await scan('1447048M1');
  await expect(page.locator('#wh-percent')).toHaveText('4,2%');
  await expect(page.locator('#wh-stats')).toContainText('Parcial 1');
  await scan('MF1001');
  await page.locator('#warehouse').screenshot({path:'playwright-results/mapa.png'});
  await page.locator('#wh-art [data-slot]').first().click();
  await expect(page.locator('#wh-caption')).toContainText('1097013M1');
  await page.locator('#stock-lines button').first().click();
  await page.fill('#stock-action input','0');
  await page.click('#stock-accept');
  await expect(page.locator('#wh-units')).toContainText('2 de 48');
  const data=await (await page.request.get('/inventario-teste.csv')).text();
  for(const row of data.trim().split('\n').slice(1)){
    const [code,,qty]=row.split(';');
    const previous=code==='1097013M1'?2:code==='1447048M1'?1:0;
    for(let i=previous;i<Number(qty);i++)await scan(code);
  }
  await expect(page.locator('#wh-percent')).toHaveText('100%');
  await expect(page.locator('#wh-stats')).toContainText('Excedente 1');
  await expect(page.locator('#wh-units')).toContainText('48 de 48');
});
test('24 etiquetas de teste Code 128 correspondem ao CSV',async({page})=>{
  await page.goto('/etiquetas-inventario.html');
  await page.addScriptTag({url:'/vendor/zxing-browser.min.js'});
  const codes=await page.evaluate(()=>{
    const reader=new ZXingBrowser.BrowserMultiFormatReader();
    reader.possibleFormats=[ZXingBrowser.BarcodeFormat.CODE_128];
    return Array.from(document.querySelectorAll('article svg'),svg=>{
      const canvas=document.createElement('canvas');
      canvas.width=svg.viewBox.baseVal.width*3;canvas.height=72;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,72);
      ctx.scale(3,3);ctx.fillStyle='black';
      ctx.fill(new Path2D(svg.querySelector('path').getAttribute('d')));
      return reader.decodeFromCanvas(canvas).getText();
    });
  });
  const csv=await (await page.request.get('/inventario-teste.csv')).text();
  expect(codes).toEqual(csv.trim().split('\n').slice(1).map(row=>row.split(';')[0]));
});
test('relatorio Mercedes completo com varias filiais',async({page})=>{
  test.skip(!process.env.INVENTORY_TEST_CSV,'Informe o caminho local do CSV de estoque');
  await page.goto('/');
  await page.fill('#login-form [name=email]','admin@conferencia.local');
  await page.fill('#login-form [name=password]','SomenteTeste123!');
  await page.click('#login-form [type=submit]');
  await page.click('#stock-link');
  await page.click('#stock-admin-view');
  await page.click('#stock-new');
  await page.fill('#stock-create [name=name]','Relatorio');
  await page.setInputFiles('#stock-create [type=file]',process.env.INVENTORY_TEST_CSV);
  const source=page.locator('#stock-source');
  await expect(source.locator('option')).toHaveCount(30);
  for(const [idx,len] of [[4,5370],[2,2298]]){
    if(idx===2){
      await page.click('#stock-new');
      await page.fill('#stock-create [name=name]','Fracionado');
      await page.setInputFiles('#stock-create [type=file]',process.env.INVENTORY_TEST_CSV);
    }
    await source.selectOption(String(idx));
    await page.click('#stock-create button');
    await expect(page.locator('#stock-summary')).toContainText(String(len),{timeout:15000});
    await expect(page.locator('#stock-lines tr')).toHaveCount(80);
    if(idx===2){
      await page.fill('#stock-pages input','53366');
      await expect(page.locator('#stock-lines')).toContainText('473,5');
      await page.fill('#stock-scan input','53366');
      await page.press('#stock-scan input','Enter');
      await expect(page.locator('#stock-lines')).toContainText('-472,5');
    }
  }
});
test('filial do estoque independente do recebimento e tela unica',async({page})=>{
  await page.goto('/');
  await page.fill('#login-form [name=email]','admin@conferencia.local');
  await page.fill('#login-form [name=password]','SomenteTeste123!');
  await page.click('#login-form [type=submit]');
  await page.waitForSelector('#workspace');
  await page.waitForSelector('body:not([aria-busy])');
  const receiving=await page.inputValue('#unit-switch');
  await page.click('#stock-link');
  await page.click('#stock-admin-view');
  await expect(page.locator('#stock-branch')).toBeEnabled();
  const massey=await page.locator('#stock-branch option').filter({hasText:'Massey'}).getAttribute('value');
  await page.selectOption('#stock-branch',massey);
  await expect(page.locator('#stock-branch')).toBeEnabled();
  await page.click('#stock-new');
  await page.fill('#stock-create [name=name]','Estoque separado');
  await page.click('#stock-create button');
  await expect(page.locator('#stock-scan')).toBeVisible();
  const id=await page.inputValue('#stock-list');
  await page.click('#stock-personal-view');
  await expect(page.locator('#stock #count-empty')).toBeVisible();
  await expect(page.locator('#stock-management')).toBeHidden();
  await page.click('#stock-admin-view');
  await expect(page.locator('#stock-scan')).toBeVisible();
  await expect(page.locator('#stock-list')).toHaveValue(id);
  await expect(page.locator('#stock-branch')).toBeEnabled();
  await page.click('#stock-dismiss');
  await expect(page.locator('#unit-switch')).toHaveValue(receiving);
});
test('painel inicial, progresso, pendencias e acesso direto',async({page})=>{
  await page.goto('/');
  await page.fill('#login-form [name=email]','admin@conferencia.local');
  await page.fill('#login-form [name=password]','SomenteTeste123!');
  await page.click('#login-form [type=submit]');
  await page.click('#stock-link');
  await expect(page.locator('#stock-overview')).toBeVisible();
  await expect(page.locator('#ov-update')).toContainText('Atualizado');
  await expect(page.locator('#stock-management')).toBeHidden();
  await page.click('#ov-new');
  await page.fill('#stock-create [name=name]','Contagem teste painel');
  await page.setInputFiles('#stock-create [type=file]','public/inventario-teste.csv');
  await page.click('#stock-create button');
  await expect(page.locator('#stock-summary')).toContainText('24 pendentes');
  await expect(page.locator('#stock-summary')).toContainText('0 diverg');
  const id=await page.inputValue('#stock-list');
  await page.fill('#stock-scan input','1097013M1');
  await page.press('#stock-scan input','Enter');
  await expect(page.locator('#stock-message')).toContainText('1097013M1');
  await page.click('#stock-overview-view');
  const item=page.locator('#ov-list button').filter({hasText:'Contagem teste painel'});
  await expect(item).toContainText('1 de 24');
  await expect(item).toContainText('2,1%');
  await expect(item.locator('.ov-diff b')).toHaveText('0');
  await page.screenshot({path:'playwright-results/painel.png'});
  await item.click();
  await expect(page.locator('#stock-list')).toHaveValue(id);
  await expect(page.locator('#stock-summary')).toContainText('23 pendentes');
});
