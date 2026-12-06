import test from 'node:test';
import assert from 'node:assert/strict';
const key = crypto.randomUUID();
test('only authenticated catalog edits and price changes reach the private pricing binding', async (t) => {
  const { onRequest } = await import('../functions/api/[[path]].js');
  const site = 'http://127.0.0.1:8789',
    id = crypto.randomUUID(),
    calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(new URL(url).pathname, '/auth/v1/user');
    return Response.json({ id, email_confirmed_at: '2026-11-01' });
  });
  const env = {
    APP_ENV: 'local',
    SITE_URL: site,
    SUPABASE_URL: 'http://127.0.0.1:54321',
    SUPABASE_SERVICE_ROLE_KEY: 'test',
    TICKET_PRICING: {
      async fetch(request) {
        assert.equal(request.headers.get('X-Takeoff-Environment'), 'local');
        assert.equal(request.headers.get('Authorization'), 'Bearer staff');
        calls.push([request.method, new URL(request.url).pathname, await request.json()]);
        return Response.json({ error: 'Admin required' }, { status: 403 });
      },
    },
  };
  for (const [method, suffix, data] of [
    ['PATCH', '', { label: 'Demo Ticket', publicPurchase: true }],
    ['POST', '/prices', { amount: 1000, requestKey: key }],
  ]) {
    const path = '/api/admin/ticket-types/' + id + suffix;
    const send = (headers) =>
      onRequest({
        env,
        request: new Request(site + path, { method, headers, body: JSON.stringify(data) }),
      });
    assert.equal((await send({})).status, 401);
    assert.equal((await send({ Authorization: 'Bearer staff' })).status, 403);
    assert.deepEqual(calls.shift(), [method, path, data]);
    assert.equal(calls.length, 0);
  }
  for (const [method, suffix] of [
    ['POST', ''],
    ['DELETE', '/' + id],
    ['POST', '/' + id + '/restore'],
  ]) {
    const response = await onRequest({
      env,
      request: new Request(site + '/api/admin/ticket-types' + suffix, {
        method,
        headers: { Authorization: 'Bearer staff' },
      }),
    });
    assert.equal(response.status, 404);
  }
});
