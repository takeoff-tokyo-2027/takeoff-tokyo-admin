import { HttpError, email, required, rpc } from './core.js';
import { databaseSchema } from './environment.js';
import { isBootstrapAdmin } from './admin-bootstrap.js';

export async function requestSignIn(env, input, waitUntil) {
  const address = email(input.email);
  const purpose = input.purpose ?? 'admin';
  if (purpose !== 'admin') throw new HttpError(400, 'Invalid sign-in request');
  databaseSchema(env);
  const delivery = deliverCode(env, address).catch(() => {
    console.error('Sign-in code delivery unavailable');
  });
  // Keep both response content and timing independent of address eligibility.
  if (waitUntil) waitUntil(delivery);
  else await delivery;
  return { sent: true };
}

async function deliverCode(env, address) {
  const eligible =
    isBootstrapAdmin(env, address) ||
    (await rpc(env, 'request_sign_in', {
      p_email: address,
      p_purpose: 'admin',
      p_token_hash: null,
    }));
  if (eligible !== true) return;

  // Only request a code after database or bootstrap-list eligibility. Never
  // return privileged credentials or an authenticated session from this route.
  const key = required(env, 'SUPABASE_SERVICE_ROLE_KEY');
  const response = await fetch(`${required(env, 'SUPABASE_URL')}/auth/v1/otp`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: address, create_user: true }),
  });
  if (!response.ok && response.status !== 429)
    console.error('Sign-in code provider returned HTTP', response.status);
}
