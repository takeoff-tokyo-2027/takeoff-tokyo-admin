import { onRequest } from '../functions/api/[[path]].js';
import { createHmac } from 'node:crypto';
import { verifyCredential, sha256 } from '../functions/lib/core.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { discountCode, discountInput } from '../functions/lib/core.js';
test('discount inputs normalize codes and enforce specific tickets and percentage bounds', () => {
  assert.equal(discountCode(' launch20 '), 'LAUNCH20');
  assert.equal(
    discountInput({ code: 'x', maxUses: 1, percentage: 12.5, tickets: ['startup'] }).percentage,
    12.5,
  );
  for (const maxUses of [undefined, null, 0, -1, 1.5, '1', true, 2147483648])
    assert.throws(
      () => discountInput({ code: 'X', percentage: 10, tickets: ['startup'], maxUses }),
      /Maximum uses/,
    );
  for (const percentage of [0, -1, 100.01, 1.234, null, 'bad'])
    assert.throws(() => discountInput({ code: 'X', maxUses: 1, percentage, tickets: ['startup'] }));
  for (const tickets of [[], ['crew'], ['bad-code'], 'startup'])
    assert.throws(() => discountInput({ code: 'X', maxUses: 1, percentage: 10, tickets }));
});

test('only accepted resends wake the private delivery service', async (t) => {
  const { default: worker } = await import('../workers/site.js');
  const env = {
    APP_ENV: 'local',
    SUPABASE_URL: 'http://127.0.0.1:54321',
    SUPABASE_SERVICE_ROLE_KEY: 'test',
    SITE_URL: 'http://127.0.0.1:8789',
  };
  const actor = crypto.randomUUID(),
    id = crypto.randomUUID();
  const wakes = [];
  env.TICKET_EMAIL = {
    async wake(environment) {
      wakes.push(environment);
    },
  };
  const ctx = { waitUntil() {} };
  let allowed = true;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (new URL(url).pathname === '/auth/v1/user')
      return Response.json({ id: actor, email_confirmed_at: '2026-11-01' });
    assert.equal(new URL(url).pathname, '/rest/v1/rpc/admin_registration');
    assert.equal(JSON.parse(options.body).p_user, actor);
    return allowed
      ? Response.json({ queued: 1 })
      : Response.json({ code: '42501', message: 'Admin required' }, { status: 403 });
  });
  for (const bulk of [false, true]) {
    for (allowed of [true, false]) {
      const req = new Request(
        env.SITE_URL + '/api/admin/tickets/' + (bulk ? '' : id + '/') + 'resend',
        {
          method: 'POST',
          headers: { Authorization: 'Bearer staff', Origin: env.SITE_URL },
          body: JSON.stringify({ ids: [id], requestKey: crypto.randomUUID() }),
        },
      );
      assert.equal((await worker.fetch(req, env, ctx)).status, allowed ? 202 : 403);
    }
  }
  assert.deepEqual(wakes, ['local', 'local']);
});
test('QR credentials are authenticated, opaque, and tamper resistant', async () => {
  const env = { QR_SIGNING_SECRET: 'test-secret-'.repeat(4) };
  const id = crypto.randomUUID();
  const token =
    'tt1.' + id + '.' + createHmac('sha256', env.QR_SIGNING_SECRET).update(id).digest('hex');
  assert.equal(await verifyCredential(env, token), await sha256(id));
  await assert.rejects(() =>
    verifyCredential(env, token.slice(0, -1) + (token.endsWith('0') ? '1' : '0')),
  );
  await assert.rejects(() =>
    verifyCredential({ ...env, QR_SIGNING_SECRET: 'different-secret'.repeat(4) }, token),
  );
  assert.equal(token.includes('@'), false);
});
test('staff reports normalize historical payment states', async (t) => {
  const env = {
    APP_ENV: 'local',
    SITE_URL: 'http://127.0.0.1:8789',
    SUPABASE_URL: 'http://127.0.0.1:54321',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  };

  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const id = crypto.randomUUID();
  const order = { id, status: 'archived' };
  const registration = { status: 'active', payment_status: 'archived', purchase: order };
  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    if (path === '/auth/v1/user')
      return Response.json({ id, email: 'admin@example.test', email_confirmed_at: '2026-11-01' });
    const { p_action, p_kind } = JSON.parse(options.body);
    if (p_kind === 'list') return Response.json({ tickets: [registration], hasMore: false });
    if (p_kind === 'detail') return Response.json(registration);
    if (p_action === 'me') return Response.json({ orders: [order] });
    if (p_action === 'list')
      return Response.json({
        sponsors: [
          {
            ...order,
            request_key: id,
            name: 'Demo Sponsor',
            slug: 'demo-sponsor',
            amount: 5000,
            currency: 'JPY',
            perks: [],
            version: 1,
            contact_email: null,
            created_at: '2026-11-01',
            paid_at: null,
            view_count: 0,
            checkout_locked: false,
          },
        ],
      });
    if (p_action === 'discount:uses')
      return Response.json([
        {
          ...order,
          order_id: id,
          email: 'buyer@example.test',
          buyer_name: 'Example Buyer',
          paid_at: '2026-11-01',
          discount_percentage: 10,
          discount_amount: 500,
          currency: 'JPY',
        },
      ]);
    return Response.json(order);
  };
  const get = async (path) => {
    const response = await onRequest({
      env,
      request: new Request(env.SITE_URL + '/api' + path, {
        headers: { Authorization: 'Bearer test' },
      }),
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.doesNotMatch(JSON.stringify(data), /archived/);
    return data;
  };
  assert.equal((await get('/admin/sponsors')).sponsors[0].status, 'needs_review');
  assert.equal((await get('/admin/discounts/' + id + '/uses')).uses[0].status, 'needs_review');
  const list = (await get('/admin/tickets')).tickets[0];
  assert.equal(list.status, 'active');
  assert.equal(list.payment_status, 'needs_review');
  assert.equal((await get('/admin/tickets/' + id)).purchase.status, 'needs_review');
});

test('versioned ticket changes require a reason and pass the verified staff identity', async (t) => {
  const actor = crypto.randomUUID(),
    ticket = crypto.randomUUID();
  const env = {
    APP_ENV: 'local',
    SITE_URL: 'http://127.0.0.1:8789',
    SUPABASE_URL: 'http://127.0.0.1:54321',
    SUPABASE_SERVICE_ROLE_KEY: 'test',
  };
  let writes = 0;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (new URL(url).pathname === '/auth/v1/user')
      return Response.json({
        id: actor,
        email: 'test@example.test',
        email_confirmed_at: '2027-01-10',
      });
    assert.equal(new URL(url).pathname, '/rest/v1/rpc/staff_ticket_operation');
    const params = JSON.parse(opts.body);
    assert.equal(params.p_user, actor);
    assert.equal(params.p_action, 'transfer');
    assert.equal(params.p_data.reason, 'Test correction');
    assert.equal(params.p_data.override, true);
    assert.equal(params.p_data.staff, undefined);
    writes++;
    return Response.json({ saved: true });
  });
  const data = {
    id: ticket,
    action: 'transfer',
    override: true,
    email: 'new@example.test',
    requestKey: crypto.randomUUID(),
    p_user: ticket,
    staff: true,
  };
  for (const reason of ['', 'Test correction']) {
    const request = new Request(env.SITE_URL + '/api/admin/ticket-flow/actions', {
      method: 'POST',
      headers: { Authorization: 'Bearer session' },
      body: JSON.stringify({ ...data, reason }),
    });
    const res = await onRequest({ request, env });
    assert.equal(res.status, reason ? 200 : 400);
  }
  assert.equal(writes, 1);
});
