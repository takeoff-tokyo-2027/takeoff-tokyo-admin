import { defineConfig } from '@playwright/test';

// Neither hosted project is part of the default browser suite.
export default defineConfig({
  testDir: './test/hosted',
  workers: 1,
  retries: 0,
  timeout: 60_000,
  use: { serviceWorkers: 'block', trace: 'off' },
  projects: [{ name: 'staging' }, { name: 'production' }],
});
