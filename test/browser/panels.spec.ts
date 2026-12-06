import { test, expect } from '@playwright/test';
import { id, setup } from './panel-fixtures';

test('sponsor invoices support creation, currency conversion, logs and paid protection', async ({
  page,
}) => {
  await setup(page);
  let invoices: Record<string, unknown>[] = [];
  await page.route('**/api/admin/sponsors**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/views'))
      return route.fulfill({
        json: { views: [{ viewed_at: '2026-11-28T12:00:00Z', city: 'Tokyo', country: 'JP' }] },
      });
    if (route.request().method() === 'PATCH') {
      const data = route.request().postDataJSON();
      expect(data.slug).toBe('demo-sponsor-custom');
      expect(data.perks).toEqual(['Logo placement', 'Event listing']);
      invoices[0] = { ...invoices[0], ...data, version: Number(invoices[0].version) + 1 };
      return route.fulfill({ json: invoices[0] });
    }
    if (route.request().method() === 'DELETE') {
      expect(route.request().postDataJSON()).toEqual({ version: 2 });
      invoices = [];
      return route.fulfill({ json: {} });
    }
    if (route.request().method() === 'POST') {
      const data = route.request().postDataJSON();
      expect(data.amount).toBe(12550);
      expect(data.slug).toBe('demo-sponsor-custom');
      expect(data.perks).toEqual(['Exhibition booth', 'Logo placement']);
      invoices = [
        {
          ...data,
          id,
          request_key: data.requestKey,
          version: 1,
          contact_email: data.contactEmail,
          status: 'pending',
          created_at: '2026-11-28T12:00:00Z',
          paid_at: null,
          view_count: 1,
          checkout_locked: false,
        },
      ];
      return route.fulfill({ json: invoices[0] });
    }
    return route.fulfill({ json: { sponsors: invoices } });
  });
  await page.goto('/sponsors');
  await expect(
    page
      .getByRole('navigation', { name: 'Admin navigation' })
      .getByRole('link', { name: 'Sponsor Invoice' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Create sponsor invoice' }).click();
  const dialog = page.getByRole('dialog');
  const sponsorName = dialog.getByLabel('Sponsor name');
  const slug = dialog.getByLabel('URL slug');
  await sponsorName.fill('架空協賛社');
  await expect(slug).toHaveValue(/^sponsor-[a-f0-9]{8}$/);
  await sponsorName.fill('Ｄｅｍｏ Sponsor');
  await expect(slug).toHaveValue('demo-sponsor');
  await sponsorName.fill('Demo Sponsor Team');
  await expect(slug).toHaveValue('demo-sponsor-team');
  await slug.fill('demo-sponsor-custom');
  await sponsorName.fill('Demo Sponsor');
  await expect(slug).toHaveValue('demo-sponsor-custom');
  await dialog.getByLabel('Currency', { exact: true }).selectOption('USD');
  await dialog.getByLabel('Amount (USD').fill('125.50');
  const perks = dialog.getByRole('group', { name: 'Package perks (up to 30)' });
  const firstPerk = perks.getByRole('textbox', { name: 'Perk 1' });
  const secondPerk = perks.getByRole('textbox', { name: 'Perk 2' });
  await expect(perks.getByRole('textbox')).toHaveCount(1);
  await expect(perks.getByRole('button', { name: 'Add perk' })).toHaveCount(0);
  await expect(firstPerk).toHaveAttribute('enterkeyhint', 'enter');
  await firstPerk.pressSequentially('Exhibition booth');
  await firstPerk.press('Enter');
  await expect(secondPerk).toBeFocused();
  await secondPerk.fill('Logo placement');
  await secondPerk.press('Enter');
  await dialog.getByRole('button', { name: 'Save invoice' }).click();
  await expect(
    page.getByRole('link', { name: 'https://takeoff-tokyo.com/thanks-demo-sponsor-custom' }),
  ).toHaveAttribute('href', 'https://takeoff-tokyo.com/thanks-demo-sponsor-custom');
  await expect(page.getByText('$125.50', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '1 view', exact: true }).click();
  await expect(dialog.getByText('Tokyo, JP')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await sponsorName.fill('Demo Sponsor Revised');
  await expect(slug).toHaveAttribute('readonly', '');
  await expect(slug).toHaveValue('demo-sponsor-custom');
  await expect(firstPerk).toHaveValue('Exhibition booth');
  await expect(secondPerk).toHaveValue('Logo placement');
  await perks.getByRole('button', { name: 'Remove perk 1' }).click();
  await expect(firstPerk).toHaveValue('Logo placement');
  await expect(firstPerk).toBeFocused();
  await firstPerk.press('Enter');
  await secondPerk.fill('Event listing');
  await dialog.getByLabel('Amount (USD').fill('150.00');
  await dialog.getByRole('button', { name: 'Save invoice' }).click();
  await expect(page.getByText('$150.00', { exact: true })).toBeVisible();
  await page.clock.install();
  invoices[0].checkout_locked = true;
  invoices[0].checkout_expires_at = new Date(
    (await page.evaluate(() => Date.now())) + 120_000,
  ).toISOString();
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(
    page.getByText(/Checkout in Progress\. Refresh or retry operations in (02:00|01:59)/),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled();
  await page.clock.fastForward(60_000);
  await expect(
    page.getByText(/Checkout in Progress\. Refresh or retry operations in (01:00|00:59)/),
  ).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(page.getByText('Checkout timer ended. Refresh for invoice status.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled();
  invoices[0].checkout_expires_at = null;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByText('Checkout in Progress. Refresh for updates.')).toBeVisible();
  invoices[0].status = 'paid';
  invoices[0].checkout_locked = false;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByText('Paid', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('sponsor-admin.png'), fullPage: true });
  invoices[0].status = 'pending';
  invoices[0].checkout_locked = false;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await dialog.getByRole('button', { name: 'Confirm deletion' }).click();
  await expect(page.getByText('No sponsor invoices yet.')).toBeVisible();
});

test('check-in staff cannot open sponsor invoices', async ({ page }) => {
  await setup(page, 'checkin');
  await page.goto('/sponsors');
  await expect(page.getByRole('link', { name: 'Sponsor Invoice' })).toHaveCount(0);
  await expect(page.getByText('This account only has access to')).toBeVisible();
});
test('global admin search and dedicated details', async ({ page }) => {
  await setup(page);
  await page.goto('/registrations');
  await expect(page.getByRole('cell', { name: 'Test holder', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Search all registrations' }).fill('buyer@example.com');
  const filtered = page.waitForRequest((r) => {
    const url = new URL(r.url());
    return (
      url.pathname === '/api/admin/tickets' && url.searchParams.get('q') === 'buyer@example.com'
    );
  });
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await filtered;
  expect(new URL(page.url()).searchParams.has('q')).toBe(false);
  await page.getByRole('link', { name: 'View', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Revoke ticket', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Revoke ticket', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to list' }).click();
  await expect(page.getByRole('textbox', { name: 'Search all registrations' })).toHaveValue(
    'buyer@example.com',
  );
  expect(new URL(page.url()).searchParams.has('q')).toBe(false);
});
test('ordinary user cannot open admin data', async ({ page }) => {
  await setup(page, null);
  await page.goto('/registrations');
  await expect(page.getByRole('alert')).toContainText('permission');
});
for (const width of [320, 768, 1024, 1440])
  test(`admin layout fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await setup(page);
    await page.goto('/registrations');
    await expect(page.getByRole('link', { name: 'View', exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
  });
test('check-in staff land on the scanner', async ({ page }) => {
  await setup(page, 'checkin');
  await page.goto('/');
  await expect(page).toHaveURL(/\/check-in$/);
  await expect(page.getByRole('button', { name: 'Scan next ticket' })).toBeVisible();
});
test('revocation dialog supports escape and restores focus', async ({ page }) => {
  await setup(page);
  await page.goto(`/registrations/${id}`);
  const trigger = page.getByRole('button', { name: 'Revoke ticket', exact: true });
  await trigger.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('admin creates public types, manages JPY prices and cannot delete purchased types', async ({
  page,
}) => {
  await setup(page);
  const types = [
    {
      id,
      code: 'startup',
      label: 'Startup',
      public_purchase: true,
      deleted_at: null,
      ever_purchased: true,
      purchase_count: 1,
      prices: [
        {
          id: 'old',
          amount: 3000,
          currency: 'JPY',
          active: true,
          created_at: new Date().toISOString(),
        },
      ],
    },
  ];
  let salesEnabled = true;
  await page.route('**/api/admin/ticket-types**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const input = method === 'GET' ? null : route.request().postDataJSON();
    if (method === 'POST' && path === '/api/admin/ticket-types') {
      types.push({
        id: '00000000-0000-4000-8000-000000000099',
        code: input.code,
        label: input.label,
        public_purchase: false,
        deleted_at: null,
        ever_purchased: false,
        purchase_count: 0,
        prices: [],
      });
      return route.fulfill({ json: types.at(-1) });
    }
    const ticket = types.at(-1)!;
    if (method === 'POST' && path.endsWith('/prices')) {
      expect(input.amount).toBe(4500);
      ticket.prices.push({
        id: 'new',
        amount: input.amount,
        currency: 'JPY',
        active: true,
        created_at: new Date().toISOString(),
      });
    }
    if (method === 'PATCH') {
      ticket.label = input.label;
      ticket.public_purchase = input.publicPurchase;
    }
    return route.fulfill({
      json: method === 'GET' ? { ticketTypes: types, salesEnabled } : { saved: true },
    });
  });
  await page.route('**/api/admin/ticket-sales', async (route) => {
    salesEnabled = route.request().postDataJSON().enabled;
    return route.fulfill({ json: { saved: true } });
  });
  await page.goto('/ticket-types');
  await expect(page.getByRole('button', { name: 'Delete Startup', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Create ticket type', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Ticket code').fill('general');
  await dialog.getByLabel('Ticket name').fill('General admission');
  await dialog.getByRole('button', { name: 'Create type', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Set price', exact: true }).click();
  await dialog.getByRole('spinbutton', { name: 'Price (JPY)', exact: true }).fill('4500');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Edit General admission', exact: true }).click();
  await dialog.getByLabel('Available for public purchase').check();
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('¥4,500', { exact: false }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Close sales', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open sales', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 800 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
});

test('discount eligibility includes additional public ticket types', async ({ page }) => {
  await setup(page);
  await page.route('**/api/admin/ticket-types', (route) =>
    route.fulfill({
      json: {
        ticketTypes: [
          { id, code: 'general', label: 'General admission', deleted_at: null },
          { id: 'crew', code: 'crew', label: 'Crew', deleted_at: null },
        ],
      },
    }),
  );
  await page.goto('/discounts');
  await page.getByRole('button', { name: 'Create discount', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('checkbox', { name: 'General admission', exact: true }),
  ).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Crew', exact: true })).toHaveCount(0);
});

test('admin price controls respect bounds and submit the stepped value', async ({ page }) => {
  await setup(page);
  let savedAmount: number | undefined;
  await page.route('**/api/admin/ticket-types', (route) =>
    route.fulfill({
      json: {
        salesEnabled: true,
        ticketTypes: [
          {
            id,
            code: 'startup',
            label: 'Startup',
            public_purchase: true,
            deleted_at: null,
            ever_purchased: false,
            purchase_count: 0,
            prices: [],
          },
        ],
      },
    }),
  );
  await page.route(`**/api/admin/ticket-types/${id}/prices`, (route) => {
    savedAmount = route.request().postDataJSON().amount;
    return route.fulfill({ json: {} });
  });
  await page.goto('/ticket-types');
  await page.getByRole('button', { name: 'Set price', exact: true }).click();
  const modal = page.getByRole('dialog'),
    amount = modal.getByRole('spinbutton', { name: 'Price (JPY)' });
  await expect(amount).toHaveValue('');
  await modal.getByRole('button', { name: 'Increase Price (JPY)' }).click();
  await expect(amount).toHaveValue('50');
  await expect(modal.getByRole('button', { name: 'Decrease Price (JPY)' })).toBeDisabled();
  await amount.fill('99999999');
  await expect(modal.getByRole('button', { name: 'Increase Price (JPY)' })).toBeDisabled();
  await amount.fill('4200');
  await modal.getByRole('button', { name: 'Decrease Price (JPY)' }).click();
  await expect(amount).toHaveValue('4199');
  await modal.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(modal).toBeHidden();
  expect(savedAmount).toBe(4199);
});

test('admin percentage controls support decimals, empty edits, and presets', async ({ page }) => {
  await setup(page);
  let savedPercentage: number | undefined;
  let savedMaxUses: number | undefined;
  await page.route('**/api/admin/ticket-types', (route) =>
    route.fulfill({
      json: { ticketTypes: [{ id, code: 'startup', label: 'Startup', deleted_at: null }] },
    }),
  );
  await page.route('**/api/admin/discounts', (route) => {
    if (route.request().method() === 'POST') {
      savedPercentage = route.request().postDataJSON().percentage;
      savedMaxUses = route.request().postDataJSON().maxUses;
      return route.fulfill({ json: {} });
    }
    return route.fulfill({ json: { discounts: [] } });
  });
  await page.goto('/discounts');
  await page.getByRole('button', { name: 'Create discount', exact: true }).click();
  const modal = page.getByRole('dialog'),
    percentage = modal.getByRole('spinbutton', { name: 'Percentage discount' });
  await percentage.fill('');
  await expect(percentage).toHaveValue('');
  await modal.getByRole('button', { name: 'Increase Percentage discount' }).click();
  await expect(percentage).toHaveValue('0.01');
  await expect(modal.getByRole('button', { name: 'Decrease Percentage discount' })).toBeDisabled();
  await percentage.fill('12.34');
  await modal.getByRole('button', { name: 'Increase Percentage discount' }).click();
  await expect(percentage).toHaveValue('12.35');
  await percentage.fill('100');
  await expect(modal.getByRole('button', { name: 'Increase Percentage discount' })).toBeDisabled();
  await modal.getByRole('button', { name: '20%', exact: true }).click();
  await expect(percentage).toHaveValue('20');
  await modal.getByRole('button', { name: 'Decrease Percentage discount' }).click();
  await expect(percentage).toHaveValue('19.99');
  const maximum = modal.getByRole('spinbutton', { name: 'Maximum uses' });
  await expect(maximum).toHaveValue('');
  await expect(maximum).toHaveAttribute('required', '');
  await maximum.fill('5');
  await modal.getByLabel('Discount code', { exact: true }).fill('SAVE');
  await modal.getByRole('checkbox', { name: 'Startup' }).check();
  await modal.getByRole('button', { name: 'Create discount', exact: true }).click();
  await expect(modal).toBeHidden();
  expect(savedPercentage).toBe(19.99);
  expect(savedMaxUses).toBe(5);
});

test('a refresh preserves a staff draft and revoked access clears it', async ({ page }) => {
  await setup(page);
  await page.route('**/api/admin/sponsors', (route) => route.fulfill({ json: { sponsors: [] } }));
  await page.goto('/sponsors');
  await page.getByRole('button', { name: 'Create sponsor invoice' }).click();
  const field = page.getByLabel('Sponsor name');
  await field.fill('Demo Sponsor Draft');
  async function refresh(sequence: number) {
    await page.evaluate((sequence) => {
      const key = 'sb-example-auth-token';
      const session = JSON.parse(localStorage.getItem(key)!);
      session.access_token =
        session.access_token.split('.').slice(0, 2).join('.') + '.test' + sequence;
      localStorage.setItem(key, JSON.stringify(session));
      const channel = new BroadcastChannel(key);
      channel.postMessage({ event: 'TOKEN_REFRESHED', session });
      channel.close();
    }, sequence);
  }
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/me', async (route) => {
    await pending;
    await route.fulfill({ json: { email: 'buyer@example.com', staffRole: 'admin' } });
  });
  const refreshing = page.waitForRequest((req) => new URL(req.url()).pathname === '/api/me');
  const refreshed = page.waitForResponse((res) => new URL(res.url()).pathname === '/api/me');
  await refresh(1);
  await refreshing;
  try {
    await expect(field).toHaveValue('Demo Sponsor Draft');
  } finally {
    release();
  }
  await refreshed;
  await expect(field).toHaveValue('Demo Sponsor Draft');
  await page.route('**/api/me', (route) =>
    route.fulfill({ status: 403, json: { error: 'Access revoked' } }),
  );
  await refresh(2);
  await expect(page.getByText('Access revoked')).toBeVisible();
  await expect(field).toHaveCount(0);
});

test('sign out revokes only the current staff session', async ({ page }) => {
  await setup(page);
  await page.goto('/registrations');
  const logout = page.waitForRequest((req) => new URL(req.url()).pathname === '/auth/v1/logout');
  await page.getByRole('button', { name: 'Sign out' }).click();
  expect(new URL((await logout).url()).searchParams.get('scope')).toBe('local');
  await expect(page.getByRole('heading', { name: 'Staff sign-in' })).toBeVisible();
});
