import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { type Locale, messages, register, sql } from './helpers';

const main = (page: Page) => page.locator('main');
const slugOf = (page: Page) => new URL(page.url()).pathname.split('/')[3]!;

async function create(page: Page, name: string, locale: Locale = 'ar') {
  const t = messages[locale].organizations;
  await page.goto(`/${locale}/organizations/new`);
  await page.getByLabel(t.fields.name, { exact: true }).fill(name);
  await page.getByRole('button', { name: t.create.submit }).click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/o/[a-z0-9-]+$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  return slugOf(page);
}

for (const locale of ['ar', 'en'] as const) {
  const t = messages[locale].organizations;

  test(`${locale}: create an organization and change its settings`, async ({ page }, info) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const check = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        expect(violations).toEqual([]);
      }
      await page.emulateMedia({ colorScheme: 'light' });
      await page.screenshot({ path: info.outputPath(`${locale}-${name}.png`), fullPage: true });
    };

    await register(page, locale);
    await page.getByRole('link', { name: t.create.title }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.create.title);
    await page.getByLabel(t.fields.kind).selectOption('university');
    await page.getByRole('button', { name: t.create.submit }).click();
    await expect(page.getByText(t.invalid.name)).toBeVisible();
    await expect(page.getByLabel(t.fields.kind)).toHaveValue('university'); // what was chosen is kept
    await check('new');

    await create(page, 'Green Tigris', locale);
    await check('overview');

    await page.getByRole('link', { name: t.settings.title }).click();
    await page.getByLabel(t.fields.website).fill('javascript:alert(1)');
    await page.getByRole('button', { name: t.settings.submit }).click();
    await expect(page.getByText(t.invalid.website)).toBeVisible();
    await check('settings');

    await page.getByLabel(t.fields.website).fill('https://example.org');
    await page.getByLabel(t.fields.name_ar).fill('دجلة الخضراء');
    await page.getByLabel(t.fields.kind).selectOption('research');
    await page.getByRole('button', { name: t.settings.submit }).click();
    await expect(page.getByRole('status')).toHaveText(t.saved);
    await expect(page.getByLabel(t.fields.kind)).toHaveValue('research');
    const shown = locale === 'ar' ? 'دجلة الخضراء' : 'Green Tigris';
    await expect(page.getByRole('navigation', { name: t.menu })).toContainText(shown);

    await page.goto(`/${locale}/account`);
    await page.getByRole('link', { name: shown }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(shown);
    await expect(main(page).getByText(t.kinds.research)).toBeVisible();
  });
}

test('another organization looks like one that does not exist', async ({ page, browser }) => {
  await register(page);
  const slug = await create(page, 'منظمة خاصة');

  const stranger = await (await browser.newContext()).newPage();
  await register(stranger);
  for (const path of [slug, `${slug}/settings`, 'org-nothere']) {
    await stranger.goto(`/ar/o/${path}`);
    await expect(stranger.getByRole('heading', { level: 1 })).toHaveText(messages.ar.notFound.title);
    await expect(stranger.locator('body')).not.toContainText('منظمة خاصة');
  }
  await stranger.goto('/ar/account');
  await expect(stranger.getByText(messages.ar.organizations.none)).toBeVisible();
});

test('switching leaves nothing of the previous organization on screen', async ({ page }) => {
  const t = messages.ar.organizations;
  await register(page);
  const first = await create(page, 'المنظمة الأولى');
  await sql(page, 'update public.organizations set description = $1 where slug = $2', ['وصف الأولى', first]);
  await create(page, 'المنظمة الثانية');

  await page.getByText(t.switch).click();
  await page.getByRole('link', { name: 'المنظمة الأولى' }).click();
  await expect(page.getByText('وصف الأولى')).toBeVisible();

  await page.getByText(t.switch).click();
  await page.getByRole('link', { name: 'المنظمة الثانية' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('المنظمة الثانية');
  await expect(page.locator('body')).not.toContainText('وصف الأولى');
});

test('members without the permission get no settings, and suspension closes the organization', async ({ page, browser }) => {
  const t = messages.ar.organizations;
  await register(page);
  const slug = await create(page, 'منظمة الأعضاء');

  const member = await (await browser.newContext()).newPage();
  const { email } = await register(member);
  await sql(
    page,
    `insert into public.organization_members (organization_id, user_id, role)
     select o.id, u.id, 'member' from public.organizations o, auth.users u where o.slug = $1 and u.email = $2`,
    [slug, email],
  );
  await member.goto(`/ar/o/${slug}`);
  await expect(member.getByRole('heading', { level: 1 })).toHaveText('منظمة الأعضاء');
  await expect(member.getByRole('link', { name: t.settings.title })).toHaveCount(0);
  await member.goto(`/ar/o/${slug}/settings`);
  await expect(member.getByRole('heading', { level: 1 })).toHaveText(messages.ar.notFound.title);

  // A settings page left open while the role is taken away.
  await page.goto(`/ar/o/${slug}/settings`);
  await sql(page, `update public.organizations set status = 'suspended' where slug = $1`, [slug]);
  await page.getByLabel(t.fields.name, { exact: true }).fill('اسم آخر');
  await page.getByRole('button', { name: t.settings.submit }).click();
  await expect(main(page).getByRole('alert')).toHaveText(t.problems.denied);
  await page.goto(`/ar/o/${slug}`);
  await expect(main(page).getByRole('alert')).toHaveText(t.blocked.suspended);
});
