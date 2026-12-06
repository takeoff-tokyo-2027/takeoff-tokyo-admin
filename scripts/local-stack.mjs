import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { databaseSchema, loopback } from '../functions/lib/environment.js';

const root = resolve(import.meta.dirname, '..');
const folder = resolve(root, '.local-testing/tmux');
try {
  const values = parseEnv(readFileSync(process.argv[2], 'utf8'));
  if (values.APP_ENV !== 'local' || !loopback(values.SITE_URL))
    throw new Error('Expected local website settings from npm run local:prepare.');
  databaseSchema(values);
  if (
    !values.SUPABASE_SERVICE_ROLE_KEY ||
    !values.VITE_SUPABASE_ANON_KEY ||
    !values.QR_SIGNING_SECRET
  )
    throw new Error('Missing local credentials. Run npm run local:prepare in the website repo.');
  const runtime = {
    APP_ENV: 'local',
    SITE_URL: 'http://127.0.0.1:8789',
    SUPABASE_URL: values.SUPABASE_URL,
    SUPABASE_DB_SCHEMA: 'public',
    SUPABASE_SERVICE_ROLE_KEY: values.SUPABASE_SERVICE_ROLE_KEY,
    QR_SIGNING_SECRET: values.QR_SIGNING_SECRET,
    ADMIN_BOOTSTRAP_EMAILS: 'admin@example.com',
  };
  mkdirSync(folder, { recursive: true });
  const secrets = resolve(folder, '.dev.vars');
  writeFileSync(
    secrets,
    Object.entries(runtime)
      .map(([k, v]) => k + '=' + JSON.stringify(v))
      .join('\n') + '\n',
    { mode: 0o600 },
  );
  const assets = resolve(folder, 'dist');
  execFileSync(
    resolve(root, 'node_modules/.bin/vite'),
    ['build', '--mode', 'local-testing', '--outDir', assets],
    {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        VITE_APP_ENV: 'local',
        VITE_PUBLIC_SITE_URL: values.SITE_URL,
        VITE_SUPABASE_URL: values.SUPABASE_URL,
        VITE_SUPABASE_ANON_KEY: values.VITE_SUPABASE_ANON_KEY,
      },
    },
  );
  execFileSync(
    resolve(root, 'node_modules/.bin/wrangler'),
    [
      'dev',
      '--local',
      '--ip',
      '127.0.0.1',
      '--port',
      '8789',
      '--inspector-port',
      '9230',
      '--config',
      'wrangler.local.toml',
      '--assets',
      assets,
      '--env-file',
      secrets,
    ],
    {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'true',
      },
    },
  );
} catch (error) {
  console.error('Local staff startup failed:', error.message);
  process.exitCode = 1;
}
