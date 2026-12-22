import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { type Locale, mailLink, messages, register, signIn, sql } from './helpers';
import { totp } from './totp.mjs';

const alert = (page: Page) => page.locator('main').getByRole('alert');

/** Sets it up as a person would, and returns the key in the app. */
async function setUp(page: Page, locale: Locale = 'ar', check?: () => Promise<void>) {
  const t = messages[locale].twoStep;
  await page.goto(`/${locale}/account/two-step`);
  await page.getByRole('button', { name: t.start }).click();
  const secret = (await page.locator('code').innerText()).trim();
  await page.getByLabel(t.code).fill('12');
  await page.getByRole('button', { name: t.turnOn }).click();
  await expect(alert(page)).toHaveText(messages[locale].auth.problems.code);
  await expect(page.locator('code')).toHaveText(secret); // the key survives a mistyped code
  await check?.();
  await page.getByLabel(t.code).fill(totp(secret));
  await page.getByRole('button', { name: t.turnOn }).click();
  await expect(page.getByRole('status')).toHaveText(t.isOn);
  return secret;
}
async function enterCode(page: Page, code: string, locale: Locale = 'ar') {
  const t = messages[locale].twoStep;
  await page.getByLabel(t.code).fill(code);
  await page.getByRole('button', { name: t.continue }).click();
}

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: set up two-step sign-in, use it, turn it off`, async ({ page }, info) => {
    const t = messages[locale].twoStep;
    await page.setViewportSize({ width: 360, height: 740 });
    const user = await register(page, locale);
    const secret = await setUp(page, locale, async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations).toEqual([]);
      await page.screenshot({ path: info.outputPath(`${locale}-two-step.png`), fullPage: true });
    });

    await page.goto(`/${locale}/account`);
    await page.getByRole('button', { name: messages[locale].auth.account.signOut }).click();
    await expect(page).toHaveURL(/sign-in$/);
    await signIn(page, user, locale);
    await expect(page).toHaveURL(new RegExp(`/${locale}/two-step`));
    // The password alone opens nothing.
    for (const path of ['account', 'organizations/new', 'reset-password', 'account/two-step']) {
      await page.goto(`/${locale}/${path}`);
      await expect(page).toHaveURL(new RegExp(`/${locale}/two-step`));
    }
    await page.goto(`/${locale}/account`);
    await enterCode(page, totp(secret, 50), locale);
    await expect(alert(page)).toHaveText(messages[locale].auth.problems.code);
    // Arabic keyboards may type Arabic digits.
    await enterCode(page, totp(secret).replace(/\d/g, (d: string) => (locale === 'ar' ? '٠١٢٣٤٥٦٧٨٩'[Number(d)]! : d)), locale);
    await expect(page).toHaveURL(`http://localhost:3100/${locale}/account`);

    await page.goto(`/${locale}/account/two-step`);
    await page.getByLabel(t.code).fill(totp(secret));
    await page.getByRole('button', { name: t.turnOff }).click();
    await expect(page.getByRole('button', { name: t.start })).toBeVisible();
  });
}

test('a reset link still needs the second step', async ({ page }) => {
  const t = messages.ar;
  const user = await register(page);
  const secret = await setUp(page);
  await page.goto('/ar/account');
  await page.getByRole('button', { name: t.auth.account.signOut }).click();
  await expect(page).toHaveURL(/sign-in$/);
  await page.goto('/ar/forgot-password');
  await page.getByLabel(t.auth.fields.email).fill(user.email);
  await page.getByRole('button', { name: t.auth.forgot.submit }).click();
  await expect(page.getByRole('status')).toHaveText(t.auth.forgot.sent);
  await page.goto((await mailLink(page, user.email))!);
  await expect(page).toHaveURL(/\/ar\/two-step/);
  await enterCode(page, totp(secret));
  await expect(page).toHaveURL('http://localhost:3100/ar/reset-password');
});

test('an organization can demand two-step sign-in', async ({ page, browser }) => {
  const t = messages.ar;
  const rule = t.twoStep.rule;
  await register(page);
  await page.goto('/ar/organizations/new');
  await page.getByLabel(t.organizations.fields.name, { exact: true }).fill('منظمة محمية');
  await page.getByRole('button', { name: t.organizations.create.submit }).click();
  await expect(page).toHaveURL(/\/ar\/o\/[a-z0-9-]+$/);
  const home = new URL(page.url()).pathname;
  await sql(page, `update public.organizations set description = 'وصف داخلي' where slug = $1`, [home.split('/')[3]!]);

  const member = await (await browser.newContext()).newPage();
  const { email } = await register(member);
  await sql(
    page,
    `insert into public.organization_members (organization_id, user_id, role)
     select o.id, u.id, 'member' from public.organizations o, auth.users u where o.slug = $1 and u.email = $2`,
    [home.split('/')[3]!, email],
  );
  await member.goto(home);
  await expect(member.getByText('وصف داخلي')).toBeVisible();

  // Without the app on their own account, the owner cannot switch it on and lock themselves out.
  await page.goto(`${home}/settings`);
  await expect(page.getByText(rule.problems.needTwoStep)).toBeVisible();
  await expect(page.getByRole('button', { name: rule.turnOn })).toHaveCount(0);
  await setUp(page);
  await page.goto(`${home}/settings`);
  await page.getByRole('button', { name: rule.turnOn }).click();
  await expect(page.getByRole('button', { name: rule.turnOff })).toBeVisible();

  await member.goto(home);
  await expect(alert(member)).toContainText(t.organizations.blocked.mfa);
  await expect(member.locator('body')).not.toContainText('وصف داخلي');
  await setUp(member);
  await member.goto(home);
  await expect(member.getByText('وصف داخلي')).toBeVisible();
});
