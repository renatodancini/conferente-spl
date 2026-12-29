import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  outputDir: './playwright-results',
  use: { baseURL:'http://localhost:3101', channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', screenshot:'only-on-failure' },
  webServer: { command:'node scripts/e2e-server.js',env:{E2E_PORT:'3101'},url:'http://localhost:3101/api/health',reuseExistingServer:false,timeout:30000 },
});
