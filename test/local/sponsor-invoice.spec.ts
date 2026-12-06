import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';

const email = 'admin@example.com';
const publicOrigin = 'http://127.0.0.1:8788';
const inbox = 'http://127.0.0.1:54324';

async function latestCodeMessage(request: APIRequestContext): Promise<string | undefined> {
  const response = await request.get(`${inbox}/api/v1/search`, {
    params: { query: `to:${email} subject:"Takeoff Tokyo testing sign-in code"`, limit: '1' },
  });
  await expect(response).toBeOK();
  return (await response.json()).messages[0]?.ID;
}

test.beforeAll(async ({ request }) => {
  const headers = { 'X-Takeoff-Environment': 'local' };
  const publicCatalog = await request.get(`${publicOrigin}/api/ticket-types`, { headers });
  await expect(publicCatalog).toBeOK();
  const staffProfile = await request.get('/api/me', { headers });
  expect(staffProfile.status()).toBe(401);
});

test('staff creates an invoice that opens on the public website', async ({ page, request }) => {
  const previousMessage = await latestCodeMessage(request);
  await page.goto('/sponsors');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  let messageId: string | undefined;
  await expect
    .poll(
      async () => {
        messageId = await latestCodeMessage(request);
        return Boolean(messageId && messageId !== previousMessage);
      },
      { message: 'Wait for a fresh staff OTP in the local inbox', timeout: 20_000 },
    )
    .toBe(true);
  const message = await request.get(`${inbox}/api/v1/message/${messageId}`);
  await expect(message).toBeOK();
  const code = (await message.json()).Text.match(/\b\d{6}\b/)?.[0];
  if (!code) throw new Error('The sign-in email did not contain a six-digit code');
  await page.getByLabel('One-time code').fill(code);
  const verified = page.waitForResponse('http://127.0.0.1:54321/auth/v1/verify');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  expect((await verified).ok()).toBe(true);

  const slug = `demo-sponsor-${randomUUID()}`;
  const name = `Demo Sponsor ${slug.slice(-12)}`;
  await page.getByRole('button', { name: 'Create sponsor invoice' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Sponsor name').fill(name);
  await dialog.getByLabel('URL slug').fill(slug);
  await dialog.getByLabel('Currency', { exact: true }).selectOption('USD');
  await dialog.getByLabel('Amount (USD').fill('125.50');
  await dialog.getByLabel('Perk 1').fill('Demo exhibition space');
  await dialog.getByRole('button', { name: 'Save invoice' }).click();
  const invoice = page
    .locator('.ticket-card')
    .filter({ has: page.getByRole('heading', { name, exact: true }) });
  await expect(invoice).toBeVisible();
  try {
    const url = `${publicOrigin}/thanks-${slug}`;
    const link = invoice.getByRole('link');
    await expect(link).toHaveAttribute('href', url);
    const [publicPage] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await expect(publicPage).toHaveURL(url);
    await expect(publicPage.getByRole('heading', { name: 'Sponsorship invoice' })).toBeVisible();
    await expect(publicPage.getByText(name, { exact: true })).toBeVisible();
    await expect(publicPage.getByText('$125.50', { exact: true })).toBeVisible();
    await expect(publicPage.getByText('Demo exhibition space', { exact: true })).toBeVisible();
  } finally {
    await invoice.getByRole('button', { name: 'Delete', exact: true }).click();
    await dialog.getByRole('button', { name: 'Confirm deletion' }).click();
    await expect(invoice).toHaveCount(0);
  }
});
