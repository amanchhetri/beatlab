import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  use: {
    baseURL: 'http://localhost:5173',
    headless: true,
  },
  webServer: [
    {
      // The app, pointed at the local jam server below.
      command: 'npm run dev',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
      timeout: 60_000,
      env: { VITE_JAM_URL: 'ws://localhost:8787' },
    },
    {
      // The jam room server (Cloudflare Worker + Durable Object, run locally).
      command: 'npm --prefix server run dev',
      port: 8787,
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
