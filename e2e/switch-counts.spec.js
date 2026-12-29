import {test,expect} from '@playwright/test';
for(const device of ['mobile','standalone']){
  test('Alternar NF e estoque no '+device+' sem perder o lote',async({browser})=>{
    const page=await browser.newPage(device==='mobile'?{viewport:{width:390,height:844},userAgent:'Android Mobile',hasTouch:true}:{});
    if(device==='standalone')await page.addInitScript(()=>{
      const media=window.matchMedia.bind(window);
      window.matchMedia=q=>q==='(display-mode: standalone)'?media('all'):media(q);
    });
    await page.goto('/');
    await page.fill('#login-form [name=email]','admin@conferencia.local');
    await page.fill('#login-form [name=password]','SomenteTeste123!');
    await page.click('#login-form [type=submit]');
    await expect(page.locator('#items')).toContainText('0009973612');
    await page.waitForSelector('body:not([aria-busy])');
    const batch=await page.inputValue('#batch');
    expect(batch).toBeTruthy();
    await expect(page.locator('#nf-navigation')).toBeVisible();
    if(device==='mobile')await page.screenshot({path:'playwright-results/nf-app.png'});
    await page.click('#my-counts-open');
    await expect(page.locator('#stock-navigation')).toBeVisible();
    await expect(page.locator('#count-empty')).toBeVisible();
    await expect(page.locator('#stock-management')).toBeHidden();
    await page.click('#return-nf');
    await expect(page.locator('#stock')).toBeHidden();
    await expect(page.locator('#batch')).toHaveValue(batch);
    await expect(page.locator('#my-counts-open')).toBeVisible();
    await page.close();
  });
}
