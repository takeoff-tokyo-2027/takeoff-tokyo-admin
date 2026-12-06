import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { discountInput } from '../functions/lib/core.js';
import { checkoutInput } from '../../takeoff-tokyo-main-website/functions/lib/core.js';
import { onRequest as staffApi } from '../functions/api/[[path]].js';
import { onRequest as websiteApi } from '../../takeoff-tokyo-main-website/functions/api/[[path]].js';
import { catalogRequest } from '../../takeoff-tokyo-main-website/functions/lib/catalog-service.js';

const shared = {
  APP_ENV: 'local',
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_SERVICE_ROLE_KEY: 'example',
  QR_SIGNING_SECRET: 'shared-local-test-signing-secret',
};
const website = { ...shared, SITE_URL: 'http://127.0.0.1:8788' };
const staff = {
  ...shared,
  SITE_URL: 'http://127.0.0.1:8789',
  TICKET_PRICING: { fetch: (request) => catalogRequest(request, website) },
};

function request(env, path, token, method = 'GET', data) {
  return new Request(env.SITE_URL + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, Origin: env.SITE_URL },
    body: JSON.stringify(data),
  });
}

test('the staff scanner accepts the credential returned by the website ticket API', async (t) => {
  const ticket = randomUUID();
  const credential = randomUUID();
  const holder = randomUUID();
  const scanner = randomUUID();
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url).pathname;
    if (path === '/auth/v1/user') {
      const id = { 'Bearer holder': holder, 'Bearer scanner': scanner }[
        options.headers.Authorization
      ];
      assert.ok(id);
      return Response.json({ id, email_confirmed_at: '2026-11-01' });
    }
    assert.equal(path, '/rest/v1/rpc/ticket_command');
    const command = JSON.parse(options.body);
    if (command.p_action === 'qr') {
      assert.deepEqual(command, { p_action: 'qr', p_user: holder, p_data: { id: ticket } });
      return Response.json({ credentialId: credential });
    }
    assert.deepEqual(command, {
      p_action: 'checkin',
      p_user: scanner,
      p_data: { tokenHash: createHash('sha256').update(credential).digest('hex') },
    });
    return Response.json({ admitted: true });
  });

  const qr = await websiteApi({
    env: website,
    request: request(website, '/api/tickets/' + ticket + '/qr', 'holder'),
  });
  assert.equal(qr.status, 200);
  const scan = await staffApi({
    env: staff,
    request: request(staff, '/api/checkins', 'scanner', 'POST', await qr.json()),
  });
  assert.equal(scan.status, 200);
  assert.deepEqual(await scan.json(), { admitted: true });
});

test('staff catalog edits and price retries reach the matching website pricing handler', async (t) => {
  const actor = randomUUID();
  const id = randomUUID();
  const path = '/api/admin/ticket-types/' + id;
  const edit = { label: 'Demo ticket', publicPurchase: false };
  const price = { amount: 1500, requestKey: randomUUID() };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const pathname = new URL(url).pathname;
    if (pathname === '/auth/v1/user') {
      assert.equal(options.headers.Authorization, 'Bearer staff');
      return Response.json({ id: actor, email_confirmed_at: '2026-11-01' });
    }
    const command = JSON.parse(options.body);
    if (pathname === '/rest/v1/rpc/save_ticket_catalog_edit') {
      assert.deepEqual(command, { p_user: actor, p_data: { ...edit, id } });
      return Response.json({ updated: true });
    }
    assert.equal(pathname, '/rest/v1/rpc/ticket_catalog_admin');
    assert.deepEqual(command, {
      p_action: 'price:prepare',
      p_user: actor,
      p_data: { ...price, id },
    });
    return Response.json({ status: 'applied' });
  });
  for (const [method, suffix, input, expected] of [
    ['PATCH', '', edit, { updated: true }],
    ['POST', '/prices', price, { applied: true }],
  ]) {
    const response = await staffApi({
      env: staff,
      request: request(staff, path + suffix, 'staff', method, input),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), expected);
  }
});

test('staff-created discount codes and public checkout use the same syntax and normalization', () => {
  const create = (code) =>
    discountInput({ code, percentage: 10, tickets: ['startup'], maxUses: 5 });
  const checkout = (discountCode) =>
    checkoutInput({
      name: 'Demo buyer',
      qty: { startup: 1 },
      requestKey: randomUUID(),
      discountCode,
    });
  for (const code of [' demo-10_a ', 'a'.repeat(40), '0']) {
    assert.equal(checkout(code).discountCode, create(code).code);
  }
  for (const code of ['-demo', 'two words', 'a'.repeat(41), 'ßale', false, 0]) {
    assert.throws(() => create(code));
    assert.throws(() => checkout(code));
  }
});
