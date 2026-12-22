import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { messages, register, type User } from './helpers';

// playwright.config.ts sends the site's output here.
const lines = () =>
  readFileSync(join(import.meta.dirname, '../../.next/e2e.log'), 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
const setOutage = async (page: Page, user: User, part: 'data' | 'auth' | null) => {
  const reply = await page.request.post('http://localhost:3199/_outage', { data: { email: user.email, part } });
  expect(reply.ok()).toBe(true);
};

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: an error shows a code, is logged with its request id, and can be retried`, async ({ page }) => {
    const t = messages[locale];
    const user = await register(page, locale);
    await setOutage(page, user, 'data');
    // An id sent by the visitor must not be trusted.
    await page.setExtraHTTPHeaders({ 'x-request-id': 'forged' });
    const response = await page.goto(`/${locale}/account`);
    await page.setExtraHTTPHeaders({});
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.error.title);
    await expect(page.locator('main')).not.toContainText('XX000'); // details stay on the server

    const requestId = response!.headers()['x-request-id'];
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    await expect.poll(() => lines().filter((line) => line.requestId === requestId).length).toBeGreaterThan(0);
    const entry = lines().find((line) => line.requestId === requestId)!;
    expect(entry).toMatchObject({ level: 'error', event: 'request_error', method: 'GET', route: '/[locale]/account' });
    expect(entry.message).toContain('XX000');
    await expect(page.locator('main')).toContainText(t.error.reference.replace('{code}', String(entry.code)));

    await setOutage(page, user, null);
    await page.getByRole('button', { name: t.error.retry }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.auth.account.title);
    expect(JSON.stringify(lines())).not.toContain('@example.test');
  });
}

test('when sign-in is down, people see an error, not a sign-in page', async ({ page }) => {
  const user = await register(page);
  await setOutage(page, user, 'auth');
  await page.goto('/ar/account');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.ar.error.title);
  await expect(page).toHaveURL(/\/account$/);
  await setOutage(page, user, null);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.ar.auth.account.title);
});

test('an error in the browser reaches the log without personal data', async ({ page, request }) => {
  await page.goto('/ar');
  const mark = `mark-${Date.now()}`;
  await page.evaluate((text) => void setTimeout(() => { throw new Error(text); }), `${mark} sara@example.test`);
  await expect.poll(() => lines().find((line) => line.message === `${mark} [email]`)).toMatchObject({ event: 'browser_error', path: '/ar' });
  // Reports that do not come from our own pages are refused.
  const foreign = await request.post('/api/browser-error', { data: { name: 'x', message: 'x', path: '/' } });
  expect(foreign.status()).toBe(400);
});

test('a deployment can be checked from outside', async ({ request }) => {
  const reply = await request.get('/api/health');
  expect(reply.status()).toBe(200);
  expect(await reply.json()).toEqual({ ok: true, version: 'local' });
  expect((await request.get('/ar')).headers()['x-robots-tag']).toBe('noindex');
});
