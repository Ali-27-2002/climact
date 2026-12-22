import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { createOrganization, type Locale, messages, register, sql } from './helpers';

const field = (page: Page, name: string) => page.locator(`#${name}`);
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const projectUrl = /\/projects\/[0-9a-f-]{36}$/;

async function createProject(page: Page, slug: string, code: string, name: string, locale: Locale = 'ar') {
  await page.goto(`/${locale}/o/${slug}/projects/new`);
  await field(page, 'code').fill(code);
  await field(page, 'name').fill(name);
  await page.getByRole('button', { name: messages[locale].projects.create.submit }).click();
  await expect(page).toHaveURL(projectUrl);
  await expect(title(page)).toHaveText(name);
  return new URL(page.url()).pathname;
}
const join = (page: Page, slug: string, email: string, role = 'member') =>
  sql(
    page,
    `insert into public.organization_members (organization_id, user_id, role)
     select o.id, u.id, $3::public.org_role from public.organizations o, auth.users u where o.slug = $1 and u.email = $2`,
    [slug, email, role],
  );

for (const locale of ['ar', 'en'] as const) {
  const t = messages[locale].projects;

  test(`${locale}: create a project, change it, and find the change in the log`, async ({ page }, info) => {
    test.setTimeout(120_000); // six accessibility scans, on a slow computer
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
    const slug = await createOrganization(page, 'Green Tigris', locale);
    await page.getByRole('link', { name: t.title }).click();
    await expect(page.getByText(t.none)).toBeVisible(); // no invented example
    await page.getByRole('link', { name: t.create.title }).click();

    await field(page, 'name').fill('Marsh restoration');
    await field(page, 'status').selectOption('active');
    await field(page, 'start_date').fill('2026-05-01');
    await field(page, 'end_date').fill('2026-04-01');
    await field(page, 'budget_amount').fill('1,5');
    await page.getByRole('button', { name: t.create.submit }).click();
    for (const name of ['code', 'end_date', 'budget_amount'] as const) await expect(page.getByText(t.invalid[name])).toBeVisible();
    await expect(page.getByText(t.invalid.name, { exact: true })).toHaveCount(0);
    await expect(field(page, 'name')).toHaveValue('Marsh restoration'); // what was typed is kept
    await expect(field(page, 'status')).toHaveValue('active');
    await check('new');

    await field(page, 'code').fill('MARSH-01');
    await field(page, 'name_ar').fill('إحياء الأهوار');
    await field(page, 'end_date').fill('2027-04-30');
    await field(page, 'budget_amount').fill('٢٥٬٠٠٠٫٥');
    await field(page, 'budget_currency').selectOption('EUR');
    await page.getByRole('button', { name: t.create.submit }).click();
    await expect(page).toHaveURL(projectUrl);
    const shown = locale === 'ar' ? 'إحياء الأهوار' : 'Marsh restoration';
    await expect(title(page)).toHaveText(shown);
    await expect(page.locator('main dl').first()).toContainText(t.statuses.active);
    await expect(page.locator('main dl').first()).toContainText(locale === 'ar' ? '2027' : 'April 30, 2027');
    await expect(page.locator('main dl').first()).toContainText('25,000.50');
    await expect(page.locator('main dl').first()).toContainText(t.notSet); // the funder
    await expect(page.getByText(t.team.none)).toBeVisible();
    await check('project');

    await page.getByRole('link', { name: t.edit.title }).click();
    await expect(field(page, 'budget_amount')).toHaveValue('25000.5');
    await expect(field(page, 'budget_currency')).toHaveValue('EUR');
    await field(page, 'status').selectOption('on_hold');
    await field(page, 'budget_amount').fill('');
    await page.getByRole('button', { name: t.edit.submit }).click();
    await expect(page.getByRole('status')).toHaveText(t.saved);
    await expect(field(page, 'status')).toHaveValue('on_hold');

    await page.getByRole('link', { name: t.title, exact: true }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'MARSH-01' })).toContainText(t.statuses.on_hold);
    await check('list');

    await page.goto(`/${locale}/o/${slug}/log`);
    const latest = page.locator('main ol > li').first();
    const audit = messages[locale].audit;
    await expect(latest).toContainText(audit.events.projectChanged);
    await expect(latest).toContainText(shown);
    await expect(latest).toContainText(t.statuses.active);
    await expect(latest).toContainText(t.statuses.on_hold);
    await expect(latest).toContainText(audit.fields.budget_amount);
  });
}

test('only people on the project open it, and each role does no more than it may', async ({ page, browser }) => {
  const t = messages.ar.projects;
  const missing = messages.ar.notFound.title;
  await register(page);
  const slug = await createOrganization(page, 'منظمة الأنهار');
  const path = await createProject(page, slug, 'R-1', 'مشروع سري');
  await createProject(page, slug, 'R-2', 'مشروع آخر');

  const member = await (await browser.newContext()).newPage();
  const { email } = await register(member);
  await join(page, slug, email);
  await member.goto(`/ar/o/${slug}/projects`);
  await expect(member.getByText(t.noneForYou)).toBeVisible();
  await expect(member.getByRole('link', { name: t.create.title })).toHaveCount(0);
  for (const closed of [path, `${path}/edit`, `/ar/o/${slug}/projects/new`, `/ar/o/${slug}/projects/not-an-id`]) {
    await member.goto(closed);
    await expect(title(member)).toHaveText(missing);
    await expect(member.locator('body')).not.toContainText('مشروع سري');
  }

  // Added as a viewer: sees this project and nothing more.
  await page.goto(path);
  await page.locator('#team-person').selectOption({ label: `سارة أحمد · ${email}` });
  await page.locator('#team-role').selectOption('viewer');
  await page.getByRole('button', { name: t.team.add }).click();
  const row = page.locator('main li').filter({ hasText: email });
  await expect(row).toContainText(t.roles.viewer);
  await member.goto(`/ar/o/${slug}/projects`);
  await expect(member.locator('main li')).toHaveCount(1);
  await member.getByRole('link', { name: 'مشروع سري' }).click();
  await expect(title(member)).toHaveText('مشروع سري');
  await expect(member.getByRole('link', { name: t.edit.title })).toHaveCount(0);
  await expect(member.getByRole('button', { name: t.team.add })).toHaveCount(0);
  await expect(member.getByRole('button', { name: t.team.saveRole })).toHaveCount(0);
  await member.goto(`${path}/edit`);
  await expect(title(member)).toHaveText(missing);

  // As manager they may edit; with the role taken away, a page left open saves nothing.
  await row.getByRole('combobox').selectOption('manager');
  await row.getByRole('button', { name: t.team.saveRole }).click();
  await expect(row.locator('p').filter({ hasText: t.roles.manager })).toBeVisible();
  await member.goto(`${path}/edit`);
  await field(member, 'funder').fill('جهة أولى');
  await member.getByRole('button', { name: t.edit.submit }).click();
  await expect(member.getByRole('status')).toHaveText(t.saved);
  await row.getByRole('combobox').selectOption('collector');
  await row.getByRole('button', { name: t.team.saveRole }).click();
  await expect(row.locator('p').filter({ hasText: t.roles.collector })).toBeVisible();
  await field(member, 'funder').fill('جهة ثانية');
  await member.getByRole('button', { name: t.edit.submit }).click();
  await expect(member.locator('main').getByRole('alert')).toHaveText(t.problems.denied);
  await page.reload();
  await expect(page.locator('main dl').first()).toContainText('جهة أولى');

  await row.getByText(t.team.remove, { exact: true }).click();
  await row.getByRole('button', { name: t.team.removeConfirm }).click();
  await expect(row).toHaveCount(0);
  await member.goto(path);
  await expect(title(member)).toHaveText(missing);

  await page.goto(`/ar/o/${slug}/log`);
  const latest = page.locator('main ol > li').first();
  await expect(latest).toContainText(messages.ar.audit.events.teamRemoved);
  await expect(latest).toContainText('مشروع سري');
  await expect(latest).toContainText(email);
});

test('another organization cannot open a project, not even through its own address', async ({ page, browser }) => {
  await register(page);
  const slug = await createOrganization(page, 'منظمة أولى');
  const path = await createProject(page, slug, 'A-1', 'مشروع المنظمة الأولى');
  const id = path.split('/').at(-1);

  const stranger = await (await browser.newContext()).newPage();
  await register(stranger);
  const own = await createOrganization(stranger, 'منظمة ثانية');
  for (const url of [path, `/ar/o/${own}/projects/${id}`, `/ar/o/${own}/projects/${id}/edit`]) {
    await stranger.goto(url);
    await expect(title(stranger)).toHaveText(messages.ar.notFound.title);
    await expect(stranger.locator('body')).not.toContainText('مشروع المنظمة الأولى');
  }
});

test('a code is used once, a guest manager works without the member list, and leaving the team leads back', async ({ page, browser }) => {
  const t = messages.ar.projects;
  await register(page);
  const slug = await createOrganization(page, 'منظمة الرموز');
  const path = await createProject(page, slug, 'C-1', 'الأول');
  await page.goto(`/ar/o/${slug}/projects/new`);
  await field(page, 'code').fill('C-1');
  await field(page, 'name').fill('الثاني');
  await page.getByRole('button', { name: t.create.submit }).click();
  await expect(page.locator('main').getByRole('alert')).toHaveText(t.problems.codeTaken);
  await expect(field(page, 'name')).toHaveValue('الثاني');

  const guest = await (await browser.newContext()).newPage();
  const { email } = await register(guest);
  await join(page, slug, email, 'guest');
  await page.goto(path);
  await page.locator('#team-person').selectOption({ label: `سارة أحمد · ${email}` });
  await page.locator('#team-role').selectOption('manager');
  await page.getByRole('button', { name: t.team.add }).click();
  await expect(page.locator('main li').filter({ hasText: email })).toContainText(t.roles.manager);

  await guest.goto(path);
  await expect(guest.getByRole('link', { name: t.edit.title })).toBeVisible();
  await expect(guest.getByRole('button', { name: t.team.add })).toHaveCount(0); // would list the members
  const own = guest.locator('main li').first();
  await own.getByText(t.team.remove, { exact: true }).click();
  await own.getByRole('button', { name: t.team.removeConfirm }).click();
  await expect(guest).toHaveURL(new RegExp(`/ar/o/${slug}/projects$`));
  await expect(guest.getByText(t.noneForYou)).toBeVisible();
});
