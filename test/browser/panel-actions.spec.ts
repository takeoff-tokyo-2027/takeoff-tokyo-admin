import { test, expect } from '@playwright/test';
import { id, setup } from './panel-fixtures';

test('retrying a Crew issuance reuses its request key', async ({ page }) => {
  await setup(page);
  const requestKeys: string[] = [];
  await page.route('**/api/admin/crew-tickets', (route) => {
    const { name, email, requestKey } = route.request().postDataJSON();
    expect({ name, email }).toEqual({ name: 'Test Crew', email: 'crew@example.test' });
    requestKeys.push(requestKey);
    if (requestKeys.length === 1)
      return route.fulfill({ status: 503, json: { error: 'Please retry' } });
    return route.fulfill({ status: 201, json: { id } });
  });
  await page.goto('/crew');
  await page.getByRole('button', { name: 'Issue Crew ticket' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Name').fill('Test Crew');
  await modal.getByLabel('Email').fill('crew@example.test');
  await modal.getByRole('button', { name: 'Issue ticket' }).click();
  await expect(modal.getByRole('alert')).toHaveText('Please retry');
  await modal.getByRole('button', { name: 'Issue ticket' }).click();
  await expect(modal).toHaveCount(0);
  await expect(page).toHaveURL(/\/crew$/);
  expect(requestKeys[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(requestKeys[1]).toBe(requestKeys[0]);
});

test('a revocation error is reported after the staff session is cleared from this device', async ({
  page,
}) => {
  await setup(page);
  await page.route('**/auth/v1/logout**', (route) =>
    route.fulfill({
      status: 400,
      json: { code: 'request_failed', message: 'Unable to revoke this session' },
    }),
  );
  await page.goto('/registrations');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Staff sign-in' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText(
    'Signed out on this device. Unable to revoke this session',
  );
  await expect(page.getByRole('navigation', { name: 'Admin navigation' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('sb-example-auth-token'))).toBeNull();
});

test('back navigation closes a pending ticket revocation', async ({ page }) => {
  await setup(page);
  await page.goto('/registrations');
  await page.getByRole('link', { name: 'View', exact: true }).click();
  await page.getByRole('button', { name: 'Revoke ticket', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Test holder');
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goForward();
  await expect(page.getByRole('button', { name: 'Revoke ticket', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a failed discount report cannot show buyers from the previous report', async ({ page }) => {
  await setup(page);
  const firstId = '00000000-0000-4000-8000-000000000033';
  const nextId = '00000000-0000-4000-8000-000000000034';
  await page.route('**/api/admin/discounts', (route) =>
    route.fulfill({
      json: {
        discounts: [firstId, nextId].map((id, index) => ({
          id,
          code: 'DEMO' + index,
          percentage: 10,
          tickets: ['startup'],
          active: true,
          usage_count: 1,
          deleted_at: null,
        })),
      },
    }),
  );
  await page.route('**/api/admin/discounts/*/uses?*', (route) => {
    if (route.request().url().includes(nextId))
      return route.fulfill({ status: 503, json: { error: 'Report unavailable' } });
    return route.fulfill({
      json: {
        uses: [
          {
            order_id: firstId,
            email: 'buyer@example.test',
            buyer_name: 'Demo Buyer',
            paid_at: '2026-11-01T00:00:00Z',
            discount_percentage: 10,
            discount_amount: 100,
            currency: 'JPY',
            status: 'paid',
          },
        ],
      },
    });
  });
  await page.goto('/discounts/' + firstId);
  await expect(page.getByText('buyer@example.test')).toBeVisible();
  await page.getByRole('link', { name: 'Back to discounts' }).click();
  await page.getByRole('article').filter({ hasText: 'DEMO1' }).getByRole('link').click();
  await expect(page.getByRole('alert')).toContainText('Report unavailable');
  await expect(page.getByText('buyer@example.test')).toHaveCount(0);
});

test('an admin can create, edit, and resend a registration', async ({ page }) => {
  await setup(page);
  let delivery: 'unsent' | 'sending' | 'sent' = 'unsent';
  let attendee = { full_name: '', email: '', company: '', role: '' };
  await page.route('**/api/admin/ticket-types', (route) =>
    route.fulfill({
      json: {
        ticketTypes: [{ id, code: 'startup', label: 'Startup', deleted_at: null }],
      },
    }),
  );
  await page.route(
    (url) => url.pathname === '/api/admin/tickets',
    (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill({
          json: {
            tickets: attendee.email
              ? [
                  {
                    id,
                    ...attendee,
                    code: 'startup',
                    status: delivery === 'sent' ? 'active' : 'not_sent',
                    delivery_pending: delivery === 'sending',
                    payment_status: 'not_applicable',
                    created_at: '2026-11-29',
                  },
                ]
              : [],
            hasMore: false,
          },
        });
      const input = route.request().postDataJSON();
      expect(input.type).toBe('startup');
      attendee = { ...attendee, full_name: input.name, email: input.email };
      return route.fulfill({ status: 201, json: { id } });
    },
  );
  await page.route(`**/api/admin/tickets/${id}`, (route) => {
    if (route.request().method() === 'PATCH') {
      const data = route.request().postDataJSON();
      expect(data.previousEmail).toBe(attendee.email);
      attendee = { ...attendee, email: data.email, company: data.company };
      return route.fulfill({ json: { id } });
    }
    return route.fulfill({
      json: {
        id,
        ...attendee,
        attendee,
        code: 'startup',
        status: delivery === 'sent' ? 'active' : 'not_sent',
        delivery_pending: delivery === 'sending',
        payment_status: 'not_applicable',
      },
    });
  });
  await page.route(`**/api/admin/tickets/${id}/resend`, (route) => {
    expect(Object.keys(route.request().postDataJSON())).toEqual(['requestKey']);
    delivery = 'sending';
    return route.fulfill({ status: 202, json: { queued: true, email: attendee.email } });
  });
  await page.goto('/registrations');
  await expect(page.getByText('No registrations match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Issue new ticket' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Full name').fill('Demo Attendee');
  await dialog.getByLabel('Registered email').fill('first@example.test');
  await dialog.getByLabel('Ticket type').selectOption('startup');
  await dialog.getByRole('button', { name: 'Issue new ticket' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/registrations$/);
  await expect(page.getByRole('cell', { name: 'Not Sent', exact: true })).toBeVisible();
  await page
    .getByRole('row')
    .filter({ hasText: 'Demo Attendee' })
    .getByRole('link', { name: 'View', exact: true })
    .click();
  await page.getByRole('button', { name: 'Edit registration' }).click();
  await expect(dialog.getByLabel('Full name')).toHaveValue('Demo Attendee');
  await dialog.getByLabel('Registered email').fill('updated@example.test');
  await dialog.getByLabel('Company / fund').fill('Example Company');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Example Company', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Resend ticket email' }).click();
  await expect(dialog).toContainText('updated@example.test');
  await dialog.getByRole('button', { name: 'Send email' }).click();
  await expect(page.getByText('Ticket email queued for updated@example.test')).toBeVisible();
  await expect(page.getByText(/startup · Not Sent/)).toBeVisible();
  delivery = 'sent';
  await expect(page.getByText(/startup · Active/)).toBeVisible();
});

test('bulk resend queues only selected registrations and reuses the key on retry', async ({
  page,
}) => {
  await setup(page);
  const tickets = ['One', 'Two', 'Three'].map((name, i) => ({
    id: id.slice(0, -1) + i,
    full_name: 'Demo ' + name,
    email: name.toLowerCase() + '@example.test',
    code: 'startup',
    status: 'active',
    payment_status: 'not_applicable',
    created_at: '2026-11-29',
  }));
  await page.route(
    (url) => url.pathname === '/api/admin/tickets',
    (route) => route.fulfill({ json: { tickets, hasMore: false } }),
  );
  const keys: string[] = [];
  await page.route('**/api/admin/tickets/resend', (route) => {
    const { ids, requestKey } = route.request().postDataJSON();
    expect(ids).toEqual([tickets[0].id, tickets[2].id]);
    keys.push(requestKey);
    return route.fulfill(
      keys.length === 1
        ? { status: 503, json: { error: 'Please retry' } }
        : { status: 202, json: { queued: 2 } },
    );
  });
  await page.goto('/registrations');
  const send = page.getByRole('button', { name: /Resend selected emails/ });
  await expect(send).toBeDisabled();
  const all = page.getByLabel('Select this page');
  await all.check();
  await page.getByLabel(/Select ticket for Demo Two/).uncheck();
  await expect(all).toBeChecked({ indeterminate: true });
  await send.click();
  await expect(page.getByRole('alert')).toContainText('Please retry');
  await send.click();
  await expect(page.getByText('2 ticket emails queued')).toBeVisible();
  expect(keys[1]).toBe(keys[0]);
  await expect(send).toBeDisabled();
  await expect(all).not.toBeChecked();
});

test('a checked-in versioned registration has no cancellation action', async ({ page }) => {
  await setup(page);
  await page.route('**/api/admin/tickets/' + id, (r) =>
    r.fulfill({
      json: {
        id,
        code: 'startup',
        full_name: 'Test Guest',
        email: 'guest@example.test',
        status: 'active',
        state: 'CHECKED_IN',
        checkins: [],
      },
    }),
  );
  await page.goto('/registrations/' + id);
  await expect(page.getByRole('heading', { name: 'Ticket history' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revoke ticket', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Void', exact: true })).toHaveCount(0);
});
