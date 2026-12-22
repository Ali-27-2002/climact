import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import ar from '@climact/i18n/ar.json' with { type: 'json' };
import en from '@climact/i18n/en.json' with { type: 'json' };

const texts = { ar: ar.auth, en: en.auth };
const newUser = () => ({ email: `${randomUUID()}@example.test`, password: randomUUID() });

async function mailLink(page: Page, email: string) {
  const reply = await page.request.get('http://localhost:3199/_mail', { params: { email } });
  return (await reply.json()).link as string | null;
}
async function signUp(page: Page, user: { email: string; password: string }, locale: 'ar' | 'en' = 'ar') {
  const t = texts[locale];
  await page.goto(`/${locale}/sign-up`);
  await page.getByLabel(t.fields.fullName).fill('سارة أحمد');
  await page.getByLabel(t.fields.email).fill(user.email);
  await page.getByLabel(t.fields.newPassword).fill(user.password);
  await page.getByRole('button', { name: t.signUp.submit }).click();
  await expect(page.getByRole('status')).toHaveText(t.signUp.sent);
}
async function signIn(page: Page, user: { email: string; password: string }, locale: 'ar' | 'en' = 'ar') {
  const t = texts[locale];
  await page.goto(`/${locale}/sign-in`);
  await page.getByLabel(t.fields.email).fill(user.email);
  await page.getByLabel(t.fields.password).fill(user.password);
  await page.getByRole('button', { name: t.signIn.submit }).click();
}
const alert = (page: Page) => page.locator('main').getByRole('alert');

for (const locale of ['ar', 'en'] as const) {
  const t = texts[locale];

  test(`${locale}: sign up, confirm, sign out, sign in`, async ({ page }) => {
    const user = newUser();
    await signUp(page, user, locale);

    await signIn(page, user, locale);
    await expect(alert(page)).toHaveText(t.problems.unconfirmed);

    await page.goto((await mailLink(page, user.email))!);
    await expect(page).toHaveURL(new RegExp(`/${locale}/account$`));
    await expect(page.getByText('سارة أحمد')).toBeVisible();
    await expect(page.getByText(user.email)).toBeVisible();

    await page.getByRole('button', { name: t.account.signOut }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/sign-in$`));
    await page.goto(`/${locale}/account`);
    await expect(page).toHaveURL(new RegExp(`/${locale}/sign-in$`));

    await signIn(page, user, locale);
    await expect(page).toHaveURL(new RegExp(`/${locale}/account$`));
  });

  for (const path of ['sign-in', 'sign-up', 'forgot-password']) {
    test(`${locale} ${path}: phone width and accessibility, also with errors shown`, async ({ page }, info) => {
      await page.setViewportSize({ width: 360, height: 740 });
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await page.goto(`/${locale}/${path}`);
        await page.locator('main form button').click();
        await expect(page.locator('[aria-invalid=true]').first()).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        expect(violations).toEqual([]);
        await page.screenshot({ path: info.outputPath(`${locale}-${path}-${colorScheme}.png`), fullPage: true });
      }
    });
  }
}

test('a forgotten password can be replaced, and other devices are signed out', async ({ page, browser }) => {
  const user = newUser();
  await signUp(page, user);
  await page.goto((await mailLink(page, user.email))!);

  const other = await (await browser.newContext()).newPage();
  await signIn(other, user);
  await expect(other).toHaveURL(/\/ar\/account$/);

  await page.getByRole('button', { name: texts.ar.account.signOut }).click();
  await expect(page).toHaveURL(/sign-in$/);
  await page.goto('/ar/forgot-password');
  await page.getByLabel(texts.ar.fields.email).fill(user.email);
  await page.getByRole('button', { name: texts.ar.forgot.submit }).click();
  await expect(page.getByRole('status')).toHaveText(texts.ar.forgot.sent);

  const link = (await mailLink(page, user.email))!;
  await page.goto(link);
  await expect(page).toHaveURL(/\/ar\/reset-password$/);
  const changed = { ...user, password: randomUUID() };
  await page.getByLabel(texts.ar.fields.newPassword).fill(changed.password);
  await page.getByRole('button', { name: texts.ar.reset.submit }).click();
  await expect(page).toHaveURL(/\/ar\/account$/);

  await other.reload();
  await expect(other).toHaveURL(/\/ar\/sign-in$/);
  await signIn(other, user);
  await expect(alert(other)).toHaveText(texts.ar.problems.credentials);
  await signIn(other, changed);
  await expect(other).toHaveURL(/\/ar\/account$/);

  // The link works once.
  await other.goto(link);
  await expect(other).toHaveURL(/sign-in|account/);
  const third = await (await browser.newContext()).newPage();
  await third.goto(link);
  await expect(alert(third)).toHaveText(texts.ar.problems.linkExpired);
});

test('nothing reveals whether an address is registered', async ({ page }) => {
  const known = newUser();
  await signUp(page, known);
  await signUp(page, { ...newUser(), email: known.email }); // same "sent" text, asserted inside

  await signIn(page, { ...known, password: 'wrong password' });
  await expect(alert(page)).toHaveText(texts.ar.problems.credentials);
  await signIn(page, newUser());
  await expect(alert(page)).toHaveText(texts.ar.problems.credentials);

  await page.goto('/ar/forgot-password');
  await page.getByLabel(texts.ar.fields.email).fill(newUser().email);
  await page.getByRole('button', { name: texts.ar.forgot.submit }).click();
  await expect(page.getByRole('status')).toHaveText(texts.ar.forgot.sent);
});

test('scripts on the page cannot read the session', async ({ page, context }) => {
  const user = newUser();
  await signUp(page, user);
  await page.goto((await mailLink(page, user.email))!);
  const session = (await context.cookies()).filter((c) => c.name.startsWith('sb-'));
  expect(session.length).toBeGreaterThan(0);
  expect(session.every((c) => c.httpOnly && c.sameSite === 'Lax')).toBe(true);
});

test('an expiring session is renewed without signing in again', async ({ page }) => {
  const user = { ...newUser(), email: `short-${randomUUID()}@example.test` };
  await signUp(page, user);
  await page.goto((await mailLink(page, user.email))!);
  // Renewal uses up the old token, so later visits only work if the new one was saved.
  for (let visit = 0; visit < 3; visit++) {
    await page.goto('/ar/account');
    await expect(page).toHaveURL(/\/ar\/account$/);
  }
});

test('an email link cannot lead to another site', async ({ page }) => {
  await page.goto('/auth/callback?code=x&next=https://example.com/ar/account');
  await expect(page).toHaveURL('http://localhost:3100/ar/sign-in?link=invalid');
});
