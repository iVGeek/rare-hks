import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:3199',
    headless: true,
  },
  webServer: {
    command: 'node server.js',
    url: 'http://127.0.0.1:3199/api/health',
    reuseExistingServer: false,
    timeout: 30000,
    env: {
      PORT: '3199',
      ADMIN_PASSWORD: 'TestPass123!',
      ADMIN_EMAIL: 'admin@example.com',
      SESSION_SECRET: 'playwright-secret',
      PUBLIC_BASE_URL: 'http://127.0.0.1:3199',
    },
  },
});
