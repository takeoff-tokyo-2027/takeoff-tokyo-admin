import test from 'node:test';
import assert from 'node:assert/strict';

import { sponsorInput } from '../functions/lib/sponsor-invoices.js';
import { onRequest } from '../functions/api/[[path]].js';
const id = '00000000-0000-4000-8000-000000000029';
const env = {
  APP_ENV: 'staging',
  SUPABASE_DB_SCHEMA: 'staging',
  SITE_URL: 'https://dev.example',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  STRIPE_SECRET_KEY: 'sk_test_example',
  STRIPE_WEBHOOK_SECRET: 'whsec_test',
};
const input = {
  name: 'Demo Sponsor',
  slug: 'demo-sponsor',
  amount: 12550,
  currency: 'USD',
  perks: ['Booth'],
  requestKey: id,
};
function mockFetch(t, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  t.after(() => {
    globalThis.fetch = original;
  });
}
function request(path, data, headers = {}) {
  return new Request(env.SITE_URL + '/api' + path, {
    method: data ? 'POST' : 'GET',
    headers,
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
}
test('sponsor validation rejects unsafe amounts, unsupported currencies, malformed slugs and oversized perks', () => {
  assert.equal(sponsorInput(input).amount, 12550);
  for (const invalid of [
    { amount: 1.5 },
    { amount: -1 },
    { amount: 100000000 },
    { currency: 'GBP' },
    { slug: '../bad' },
    { perks: Array(31).fill('x') },
    { contactEmail: 'bad' },
    { requestKey: 'bad' },
  ])
    assert.throws(() => sponsorInput({ ...input, ...invalid }));
});
test('sponsor invoices enforce the minimum in each supported currency', () => {
  for (const [currency, minimum] of Object.entries({ JPY: '¥50', USD: '$0.50', EUR: '€0.50' })) {
    assert.throws(() => sponsorInput({ ...input, currency, amount: 49 }), {
      message: `Enter at least ${minimum} ${currency} for a sponsor invoice`,
      status: 400,
    });
    assert.equal(sponsorInput({ ...input, currency, amount: 50 }).amount, 50);
  }
});
test('sponsor admin API requires authentication and delegates role checks to service-only RPC', async (t) => {
  mockFetch(t, async (url, options) => {
    if (String(url).includes('/auth/v1/user'))
      return Response.json({ id, email_confirmed_at: new Date().toISOString() });
    const data = JSON.parse(options.body);
    assert.equal(data.p_user, id);
    return Response.json({ code: '42501', message: 'Admin required' }, { status: 403 });
  });
  assert.equal((await onRequest({ request: request('/admin/sponsors'), env })).status, 401);
  assert.equal(
    (
      await onRequest({
        request: request('/admin/sponsors', null, { Authorization: 'Bearer test' }),
        env,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await onRequest({
        request: request(
          '/sponsors/demo-sponsor/checkout',
          {},
          { Origin: 'https://foreign.example' },
        ),
        env,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await onRequest({
        request: request('/sponsors/demo-sponsor', null, { 'X-Takeoff-Environment': 'local' }),
        env,
      })
    ).status,
    409,
  );
});
test('sponsor delete forwards the displayed version and rejects a missing version', async (t) => {
  const deletes = [];
  mockFetch(t, async (url, options) => {
    if (new URL(url).pathname === '/auth/v1/user')
      return Response.json({ id, email_confirmed_at: '2026-11-01' });
    deletes.push(JSON.parse(options.body));
    return Response.json({});
  });
  const remove = (version) =>
    onRequest({
      env,
      request: new Request(env.SITE_URL + '/api/admin/sponsors/' + id, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer test' },
        body: JSON.stringify({ version }),
      }),
    });
  assert.equal((await remove()).status, 400);
  assert.equal((await remove(3)).status, 200);
  assert.deepEqual(deletes, [{ p_action: 'delete', p_user: id, p_data: { id, version: 3 } }]);
});
