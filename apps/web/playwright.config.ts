import { defineConfig } from '@playwright/test';

// Expects `pnpm dev` (web, collab, grader) to be running already.
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  retries: 0,
  workers: 1,
  use: { baseURL: process.env.E2E_URL ?? 'http://localhost:3000', viewport: { width: 1440, height: 900 }, trace: 'off' },
});
