import { origin } from './core.js';

export function environment(env) {
  const name = env.APP_ENV || 'production';
  if (!['local', 'staging', 'production'].includes(name)) throw new Error('Invalid APP_ENV');
  return name;
}
export function loopback(value) {
  try {
    const u = new URL(value);
    return (
      ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) &&
      ['http:', 'https:'].includes(u.protocol) &&
      !u.username &&
      !u.password
    );
  } catch {
    return false;
  }
}
export function databaseSchema(env) {
  const name = environment(env),
    schema = env.SUPABASE_DB_SCHEMA || 'public';
  if (schema !== (name === 'staging' ? 'staging' : 'public'))
    throw new Error('Database schema does not match environment');
  if (name === 'local' && !loopback(env.SUPABASE_URL))
    throw new Error('Local testing cannot use a hosted Supabase URL');
  return schema;
}
export function allowedOrigin(env, request) {
  const header = request.headers.get('Origin');
  return header === origin(env);
}
