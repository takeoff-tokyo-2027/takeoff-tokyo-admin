import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const schema = resolve(process.env.SCHEMA_REPO_DIR || '../takeoff-tokyo-supabase');
const { applyLocalSponsorMigration } = await import(
  pathToFileURL(resolve(schema, 'scripts/sponsor-migrations.mjs')).href
);
execFileSync('supabase', ['migration', 'up', '--local', '--workdir', schema], { stdio: 'inherit' });
applyLocalSponsorMigration(schema);
