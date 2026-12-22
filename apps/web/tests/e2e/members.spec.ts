import AxeBuilder from '@axe-core/playwright';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { createOrganization, type Locale, mailLink, messages, newUser, register, sql } from './helpers';

const alert = (page: Page) => page.locator('main').getByRole('alert');
const freshPage = async (browser: Browser) => (await browser.newContext()).newPage();
const card = (page: Page, email: string) => page.getByRole('listitem').filter({ hasText: email });

async function invite(page: Page, slug: string, email: string, locale: Locale = 'ar') {
  const t = messages[locale].members;
  await page.goto(`/${locale}/o/${slug}/members`);
  await page.getByLabel(t.email).fill(email);
  await page.getByRole('button', { name: t.createLink }).click();
  await expect(page.getByRole('status')).toContainText(email.toLowerCase());
  return page.getByRole('status').locator('code').innerText();
}

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: invite someone new, change their role, suspend and remove them`, async ({ page, browser }, info) => {
    test.setTimeout(60_000);
    const t = messages[locale].members;
    const auth = messages[locale].auth;
    await page.setViewportSize({ width: 360, height: 740 });
    await register(page, locale);
    const slug = await createOrganization(page, 'Green Tigris', locale);
    await page.getByRole('link', { name: t.title }).click();
    await page.getByLabel(t.email).fill('not an address');
    await page.getByRole('button', { name: t.createLink }).click();
    await expect(alert(page)).toHaveText(t.problems.email);

    const person = newUser();
    const link = await invite(page, slug, person.email, locale);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const axe = async (p: Page) =>
      expect((await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations).toEqual([]);
    await axe(page);
    await page.screenshot({ path: info.outputPath(`${locale}-members.png`), fullPage: true });

    // The invited person has no account yet, and comes back to the invitation after confirming the email.
    const other = await freshPage(browser);
    await other.goto(link);
    await axe(other);
    await other.getByRole('link', { name: t.newAccount }).click();
    await other.getByLabel(auth.fields.fullName).fill('Omar Ali');
    await other.getByLabel(auth.fields.email).fill(person.email);
    await other.getByLabel(auth.fields.newPassword).fill(person.password);
    await other.getByRole('button', { name: auth.signUp.submit }).click();
    await expect(other.getByRole('status')).toHaveText(auth.signUp.sent);
    await other.goto((await mailLink(other, person.email))!);
    await expect(other).toHaveURL(link);
    await expect(other.getByText('Green Tigris')).toBeVisible();
    await axe(other);
    await other.screenshot({ path: info.outputPath(`${locale}-invite.png`), fullPage: true });
    await other.getByRole('button', { name: t.join }).click();
    await expect(other.getByRole('heading', { level: 1 })).toHaveText('Green Tigris');
    const settings = other.getByRole('link', { name: messages[locale].organizations.settings.title });
    await expect(settings).toHaveCount(0);
    // An ordinary member sees names, but neither addresses nor controls.
    await other.getByRole('link', { name: t.title }).click();
    await expect(other.getByRole('listitem')).toHaveCount(2);
    await expect(other.locator('main')).not.toContainText('@');
    await expect(other.getByRole('button', { name: t.saveRole })).toHaveCount(0);

    await page.reload();
    const theirs = card(page, person.email);
    await theirs.getByRole('combobox').selectOption('admin');
    await theirs.getByRole('button', { name: t.saveRole }).click();
    await expect(theirs.locator('p').filter({ hasText: t.roles.admin })).toBeVisible();
    await other.reload();
    await expect(settings).toBeVisible();

    await theirs.getByRole('button', { name: t.suspend }).click();
    await expect(theirs.getByText(t.suspended)).toBeVisible();
    await other.reload();
    await expect(other.getByRole('heading', { level: 1 })).toHaveText(messages[locale].notFound.title);

    await theirs.getByRole('button', { name: t.activate }).click();
    await expect(theirs.getByText(t.suspended)).toHaveCount(0);
    await theirs.getByText(t.remove, { exact: true }).click();
    await theirs.getByRole('button', { name: t.removeConfirm }).click();
    await expect(theirs).toHaveCount(0);
    await other.reload();
    await expect(other.getByRole('heading', { level: 1 })).toHaveText(messages[locale].notFound.title);
  });
}

test('an invitation works once, for one address, until it is replaced, revoked or expired', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const t = messages.ar.members;
  await register(page);
  const slug = await createOrganization(page, 'منظمة الدعوات');
  const guest = await freshPage(browser);
  const { email } = await register(guest);
  const invalid = async (p: Page, link: string) => {
    await p.goto(link);
    await expect(alert(p)).toHaveText(t.problems.invitation);
    await expect(p.locator('body')).not.toContainText('منظمة الدعوات');
  };

  const first = await invite(page, slug, email);
  const second = await invite(page, slug, email.toUpperCase());
  await invalid(guest, first); // replaced
  await invalid(page, second); // the owner is not the invited person

  await page.goto(`/ar/o/${slug}/members`);
  await page.getByRole('button', { name: t.revokeOf.replace('{email}', email) }).click();
  await expect(page.getByText(t.open)).toHaveCount(0);
  await invalid(guest, second);

  const third = await invite(page, slug, email);
  await guest.goto(third);
  await expect(guest.getByRole('button', { name: t.join })).toBeVisible();
  await sql(page, `update public.organization_invitations set expires_at = now() - interval '1 minute' where email = $1 and revoked_at is null`, [email]);
  await guest.getByRole('button', { name: t.join }).click(); // expired while the page was open
  await expect(alert(guest)).toHaveText(t.problems.invitation);

  const fourth = await invite(page, slug, email);
  await guest.goto(fourth);
  await guest.getByRole('button', { name: t.join }).click();
  await expect(guest.getByRole('heading', { level: 1 })).toHaveText('منظمة الدعوات');
  await invalid(guest, fourth); // used
});

test('the last owner cannot leave; after handing over they can', async ({ page, browser }) => {
  const t = messages.ar.members;
  await register(page);
  const slug = await createOrganization(page, 'منظمة المالك');
  await page.goto(`/ar/o/${slug}/members`);
  const leave = async () => {
    await page.getByText(t.leave, { exact: true }).click();
    await page.getByRole('button', { name: t.leaveConfirm }).click();
  };
  await leave();
  await expect(alert(page)).toHaveText(t.problems.lastOwner);

  const heir = await freshPage(browser);
  const user = await register(heir);
  const link = await invite(page, slug, user.email);
  // Signing in from the invitation leads back to it.
  await heir.goto('/ar/account');
  await heir.getByRole('button', { name: messages.ar.auth.account.signOut }).click();
  await expect(heir).toHaveURL(/sign-in$/);
  await heir.goto(link);
  await heir.getByRole('link', { name: t.haveAccount }).click();
  await heir.waitForURL(/sign-in\?next=/);
  await signInHere(heir, user);
  await expect(heir).toHaveURL(link);
  await heir.getByRole('button', { name: t.join }).click();
  await expect(heir.getByRole('heading', { level: 1 })).toHaveText('منظمة المالك');

  await page.reload();
  const theirs = card(page, user.email);
  await theirs.getByRole('combobox').selectOption('owner');
  await theirs.getByRole('button', { name: t.saveRole }).click();
  await expect(theirs.locator('p').filter({ hasText: t.roles.owner })).toBeVisible();
  await leave();
  await expect(page).toHaveURL('http://localhost:3100/ar/account');
  await expect(page.locator('main')).not.toContainText('منظمة المالك');
});

async function signInHere(page: Page, user: { email: string; password: string }) {
  const t = messages.ar.auth;
  await page.getByLabel(t.fields.email).fill(user.email);
  await page.getByLabel(t.fields.password).fill(user.password);
  await page.getByRole('button', { name: t.signIn.submit }).click();
}
