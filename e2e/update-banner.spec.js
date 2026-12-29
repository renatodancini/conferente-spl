import { test, expect } from '@playwright/test';

test('aviso de atualização some depois de carregar a nova versão', async ({ page }) => {
  let remoteVersion;
  await page.route('**/version.json', async route => {
    if (!remoteVersion) return route.continue();
    await route.fulfill({ json: { version: remoteVersion } });
  });
  await page.goto('/');
  const banner = page.locator('#update-banner');
  await expect(banner).toBeHidden();

  remoteVersion = 'next-test-version';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(banner).toBeVisible();

  remoteVersion = undefined;
  await page.getByRole('button', { name: 'Atualizar ferramenta' }).click();
  await expect(page).toHaveURL(/[?&]v=\d+/);
  await expect(banner).toBeHidden();
});
