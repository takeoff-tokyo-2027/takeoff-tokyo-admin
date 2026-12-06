import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { discountInput } from '../functions/lib/core.js';
import { onRequest } from '../functions/api/[[path]].js';

const spec = JSON.parse(readFileSync(new URL('../public/openapi.json', import.meta.url)));

test('discount contracts and HTTP handlers enforce a create-only usage limit', async (t) => {
  const fields = { code: 'demo', percentage: '01.25', tickets: ['startup'] };
  const paths = spec.paths;
  for (const [path, method, name] of [
    ['/api/admin/discounts', 'post', 'DiscountCreate'],
    ['/api/admin/discounts/{id}', 'patch', 'DiscountUpdate'],
  ]) {
    assert.equal(
      paths[path][method].requestBody.content['application/json'].schema.$ref,
      '#/components/schemas/' + name,
    );
  }
  const { DiscountCreate, DiscountUpdate } = spec.components.schemas;
  assert.ok(DiscountCreate.required.includes('maxUses'));
  assert.deepEqual(DiscountUpdate.properties.maxUses, { not: {} });
  assert.equal(discountInput(fields, { creating: false }).percentage, 1.25);
  const id = crypto.randomUUID();
  const env = {
    APP_ENV: 'local',
    SUPABASE_URL: 'http://127.0.0.1:54321',
    SUPABASE_SERVICE_ROLE_KEY: 'test',
  };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (new URL(url).pathname === '/auth/v1/user')
      return Response.json({ id, email_confirmed_at: '2026-11-01' });
    const { p_data } = JSON.parse(options.body);
    assert.equal(p_data.code, 'DEMO');
    return Response.json({
      id,
      code: p_data.code,
      percentage: p_data.percentage,
      active: true,
      max_uses: 1,
      deleted_at: null,
    });
  });
  async function save(method, body) {
    const path = '/api/admin/discounts' + (method === 'PATCH' ? '/' + id : '');
    return (
      await onRequest({
        env,
        request: new Request('http://127.0.0.1:8789' + path, {
          method,
          headers: { Authorization: 'Bearer test' },
          body: JSON.stringify(body),
        }),
      })
    ).status;
  }
  assert.equal(await save('POST', fields), 400);
  assert.equal(await save('POST', { ...fields, maxUses: 1 }), 201);
  assert.equal(await save('PATCH', { ...fields, maxUses: 1 }), 400);
  assert.equal(await save('PATCH', fields), 200);
});
