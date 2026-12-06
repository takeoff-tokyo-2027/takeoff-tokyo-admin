import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/local',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:8789' },
});
