import {test,expect} from '@playwright/test';
test('troca obrigatória antes da entrada',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/login',route=>route.fulfill({json:route.request().postDataJSON().newPassword?{passwordChanged:true}:{changeRequired:true}}));
  await page.goto('/');
  const form=page.locator('#login-form');
  await expect(form.locator('#reset-fields')).toBeHidden();
  await expect(form.locator('#reset-cancel')).toBeHidden();
  await form.locator('[name=email]').fill('reset@example.invalid');
  await form.locator('[name=password]').fill('test-code');
  await form.locator('[type=submit]').click();
  await expect(form.locator('#reset-fields')).toBeVisible();
  await form.locator('[name=newPassword]').fill('TestPlaceholder123');
  await form.locator('[name=confirmation]').fill('TestPlaceholder123');
  await form.locator('[type=submit]').click();
  await expect(page.locator('#toast')).toContainText('Senha alterada');
  await expect(page.locator('#workspace')).toBeHidden();
});
