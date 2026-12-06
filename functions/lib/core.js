import { DiscountCreate, DiscountUpdate } from '../../contracts/http.js';
import { databaseSchema } from './environment.js';
export const EVENT = 'takeoff-tokyo-2027';
export class HttpError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export function required(env, key) {
  if (!env[key]) throw new HttpError(503, 'Ticketing service is not configured');
  return env[key];
}
export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
export async function rpc(env, name, args = {}) {
  const res = await fetch(`${required(env, 'SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: required(env, 'SUPABASE_SERVICE_ROLE_KEY'),
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      'Content-Profile': databaseSchema(env),
    },
    body: JSON.stringify(args),
  });
  const raw = await res.text();
  let data = null;
  try {
    if (raw.trim()) data = JSON.parse(raw);
  } catch {
    throw new HttpError(503, 'Ticketing service temporarily unavailable');
  }
  if (!res.ok) {
    const code = data?.code;
    if (code === 'P0001' && /^[A-Z][A-Z_]+$/.test(data.message)) {
      let details;
      try {
        details = JSON.parse(data.details || 'null') || undefined;
      } catch {
        /* Legacy details are plain text. */
      }
      const status =
        {
          FORBIDDEN: 403,
          EMAIL_NOT_VERIFIED: 401,
          NOT_FOUND: 404,
          RATE_LIMITED: 429,
          INVITE_INVALID: 404,
        }[data.message] || 409;
      throw new HttpError(
        status,
        data.message.toLowerCase().replaceAll('_', ' '),
        data.message,
        details,
      );
    }
    const status =
      code === '42501'
        ? 403
        : code === '28000'
          ? 401
          : code === 'P0002'
            ? 404
            : code === 'P0001' || code === '23505'
              ? 409
              : code?.startsWith('22') || code?.startsWith('23')
                ? 400
                : 503;
    if (status === 503) console.error('Database operation failed', name, code);
    throw new HttpError(
      status,
      status === 503
        ? 'Ticketing service temporarily unavailable'
        : status === 400
          ? 'Invalid ticket data'
          : data.message,
    );
  }
  return data;
}
export async function authenticate(env, request) {
  databaseSchema(env);
  const token = request.headers.get('Authorization');
  if (!token?.startsWith('Bearer ')) throw new HttpError(401, 'Please sign in');
  const res = await fetch(`${required(env, 'SUPABASE_URL')}/auth/v1/user`, {
    headers: { apikey: required(env, 'SUPABASE_SERVICE_ROLE_KEY'), Authorization: token },
  });
  if (!res.ok) throw new HttpError(401, 'Your sign-in expired. Please sign in again.');
  const user = await res.json();
  if (!user.id || !user.email_confirmed_at)
    throw new HttpError(401, 'Verify your email before continuing');
  return user;
}
export async function body(request) {
  if (Number(request.headers.get('Content-Length') || 0) > 20000)
    throw new HttpError(413, 'Request too large');
  const raw = await request.text();
  if (raw.length > 20000) throw new HttpError(413, 'Request too large');
  try {
    const data = JSON.parse(raw);
    if (!data || Array.isArray(data) || typeof data !== 'object') throw 0;
    return data;
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}
export function uuid(value) {
  if (
    typeof value !== 'string' ||
    !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)
  )
    throw new HttpError(400, 'Invalid identifier');
  return value.toLowerCase();
}
export function email(value) {
  if (
    typeof value !== 'string' ||
    value.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  )
    throw new HttpError(400, 'Valid recipient email required');
  return value.trim().toLowerCase();
}
export function text(value, max = 200, mandatory = false) {
  if (value == null && !mandatory) return null;
  if (typeof value !== 'string' || value.length > max || (mandatory && !value.trim()))
    throw new HttpError(400, 'Invalid or missing text field');
  return value.trim();
}
export function origin(env) {
  try {
    const url = new URL(env.SITE_URL);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password)
      return url.origin;
  } catch {
    // Report configuration failures without exposing the configured value.
  }
  console.error('SITE_URL must be configured as a valid HTTP(S) URL in the Worker runtime');
  throw new HttpError(503, 'Ticketing service is not configured');
}
export async function sha256(value) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
  )
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
async function qrKey(env) {
  const secret = required(env, 'QR_SIGNING_SECRET');
  if (secret.length < 32)
    throw new HttpError(503, 'QR signing secret must contain at least 32 characters');
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
}
export async function verifyCredential(env, value) {
  if (typeof value !== 'string' || !/^tt1\.[\da-f-]{36}\.[\da-f]{64}$/.test(value))
    throw new HttpError(400, 'Invalid QR code');
  const [, id, signature] = value.split('.');
  uuid(id);
  const valid = await crypto.subtle.verify(
    'HMAC',
    await qrKey(env),
    Uint8Array.from(signature.match(/../g).map((s) => parseInt(s, 16))),
    new TextEncoder().encode(id),
  );
  if (!valid) throw new HttpError(400, 'Invalid QR signature');
  return sha256(id);
}

export function readInput(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError(
      400,
      issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message,
    );
  }
  return result.data;
}

export function discountCode(value) {
  return readInput(DiscountCreate.shape.code, value);
}

export function discountInput(data, { creating = true } = {}) {
  const result = (creating ? DiscountCreate : DiscountUpdate).safeParse(data);
  if (!result.success) {
    const field = result.error.issues[0].path[0];
    const messages = {
      maxUses: creating
        ? 'Maximum uses must be a positive whole number up to 2147483647'
        : 'Maximum uses is set when the discount is created',
      percentage: 'Percentage must be between 0.01 and 100, with at most two decimal places',
      tickets: 'Select specific public ticket types',
      code: 'Use letters, numbers, hyphens or underscores for the discount code',
      active: 'Active must be true or false',
    };
    throw new HttpError(400, messages[field] || 'Invalid discount');
  }
  const discount = result.data;
  return { ...discount, active: discount.active ?? true, tickets: [...new Set(discount.tickets)] };
}
