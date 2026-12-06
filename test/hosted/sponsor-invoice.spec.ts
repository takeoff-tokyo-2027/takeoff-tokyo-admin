import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import type { BrowserContext } from '@playwright/test';
import type { z } from 'zod';
import type { ListedInvoice } from '../../contracts/http.js';

type Storage = Awaited<ReturnType<BrowserContext['storageState']>>;
function setting(environment: string, key: string) {
  const name = 'SMOKE_' + environment.toUpperCase() + '_' + key;
  const value = process.env[name];
  if (!value) throw Error('Set ' + name + ' for this hosted smoke check.');
  return value;
}
function origin(environment: string, key: string) {
  const value = setting(environment, key);
  const url = new URL(value);
  if (url.protocol !== 'https:' || value.replace(/\/$/, '') !== url.origin)
    throw Error(key + ' must be a bare HTTPS origin.');
  return url.origin;
}

test('staff invoice link and public invoice agree', async ({ browser, request }, info) => {
  const environment = info.project.name;
  const staging = environment === 'staging';
  const staff = origin(environment, 'STAFF_ORIGIN');
  const site = origin(environment, 'PUBLIC_ORIGIN');
  expect(staff).not.toBe(site);
  const headers = { 'X-Takeoff-Environment': environment };
  // Both Workers reject a mismatched environment before DB access. Probe each
  // explicitly before sending a credential or creating a staging fixture.
  for (const endpoint of [site + '/api/ticket-types', staff + '/api/me']) {
    const mismatch = await request.get(endpoint, {
      headers: { 'X-Takeoff-Environment': 'local' },
      maxRedirects: 0,
    });
    expect(mismatch.status()).toBe(409);
  }
  await expect(
    await request.get(site + '/api/ticket-types', { headers, maxRedirects: 0 }),
  ).toBeOK();
  expect((await request.get(staff + '/api/me', { headers, maxRedirects: 0 })).status()).toBe(401);

  const state: Storage = JSON.parse(readFileSync(setting(environment, 'STAFF_STATE'), 'utf8'));
  const key = 'takeoff-' + environment + '-auth';
  const session = state.origins
    .find((row) => row.origin === staff)
    ?.localStorage.find((item) => item.name === key);
  if (!session)
    throw Error(
      'Expected a signed-in staff storage state for the configured origin and environment.',
    );
  const token = JSON.parse(session.value).access_token;
  if (!token) throw Error('Staff session has no access token.');
  const staffHeaders = { ...headers, Authorization: 'Bearer ' + token };
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [{ origin: staff, localStorage: [session] }] },
    serviceWorkers: 'block',
  });
  context.setDefaultTimeout(15_000);
  // A fresh, pre-authenticated session suffices. Permit only reads while
  // inspecting the staff UI, including in production.
  await context.route('**/*', (route) =>
    ['GET', 'HEAD'].includes(route.request().method()) ? route.continue() : route.abort(),
  );
  let created: { id: string; version: number } | undefined;
  try {
    const slug = staging ? 'demo-smoke-' + randomUUID() : setting(environment, 'FIXTURE_SLUG');
    if (!/^demo-smoke-[a-z0-9-]{1,65}$/.test(slug))
      throw Error('Use a fictional demo-smoke-* invoice fixture.');
    const name = 'Demo Sponsor Smoke Test';
    if (staging) {
      const response = await request.post(staff + '/api/admin/sponsors', {
        headers: staffHeaders,
        maxRedirects: 0,
        data: {
          slug,
          name,
          amount: 12550,
          currency: 'USD',
          perks: ['Demo exhibition space'],
          requestKey: randomUUID(),
        },
      });
      expect(response.status()).toBe(201);
      created = await response.json();
    }
    const page = await context.newPage();
    const list = page.waitForResponse(
      (res) => res.url() === staff + '/api/admin/sponsors' && res.request().method() === 'GET',
    );
    await page.goto(staff + '/sponsors');
    const response = await list;
    expect(response.ok()).toBe(true);
    expect(await response.request().headerValue('x-takeoff-environment')).toBe(environment);
    const invoices: z.output<typeof ListedInvoice>[] = (await response.json()).sponsors;
    const fixture = invoices.find((row) => row.slug === slug);
    if (!fixture || fixture.name !== name)
      throw Error('Expected the fictional invoice in the staff catalog.');
    const target = site + '/thanks-' + slug;
    const card = page
      .locator('.ticket-card')
      .filter({ has: page.getByRole('heading', { name, exact: true }) });
    const link = card.getByRole('link', { name: new RegExp('/thanks-' + slug + '$') });
    await expect(link).toHaveAttribute('href', target);
    const [publicPage, invoice] = await Promise.all([
      page.waitForEvent('popup'),
      context.waitForEvent(
        'response',
        (res) => res.url() === site + '/api/sponsors/' + slug && res.request().method() === 'GET',
      ),
      link.click(),
    ]);
    await expect(publicPage).toHaveURL(target);
    await expect(publicPage.getByRole('heading', { name: 'Sponsorship invoice' })).toBeVisible();
    await expect(publicPage.getByText(name, { exact: true })).toBeVisible();
    expect(invoice.ok()).toBe(true);
    expect(await invoice.request().headerValue('x-takeoff-environment')).toBe(environment);
    const { amount, currency, perks, status } = fixture;
    expect(await invoice.json()).toMatchObject({ slug, name, amount, currency, perks, status });
  } finally {
    try {
      if (staging && created) {
        const removed = await request.delete(staff + '/api/admin/sponsors/' + created.id, {
          headers: staffHeaders,
          data: { version: created.version },
          maxRedirects: 0,
        });
        expect(removed.ok()).toBe(true);
      }
    } finally {
      await context.close();
    }
  }
});
