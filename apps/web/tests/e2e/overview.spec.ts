import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { createOrganization, createProject, joinOrganization, joinProject, messages, register, sql } from './helpers';

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const items = (page: Page) => page.locator('main li');
const number = (page: Page, label: string) => page.locator('main').getByRole('link', { name: label });
/** Days are counted from today in Baghdad, the zone of a new organization. */
const addTask = (page: Page, project: string, name: string, days: number | null, email = '') =>
  sql(
    page,
    `insert into public.tasks (organization_id, project_id, title, due_date, assignee_id)
     select p.organization_id, p.id, $2, (now() at time zone 'Asia/Baghdad')::date + $3::int, (select id from auth.users where email = $4)
     from public.projects p where p.id = $1::uuid`,
    [project.split('/').at(-1)!, name, days as never, email],
  );

for (const locale of ['ar', 'en'] as const) {
  const t = messages[locale].work;

  test(`${locale}: every number on the overview opens the list behind it`, async ({ page }, info) => {
    test.setTimeout(90_000);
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
    const { email } = await register(page, locale);
    const slug = await createOrganization(page, 'Green Tigris', locale);
    const home = `/${locale}/o/${slug}`;
    await expect(page.getByText(messages[locale].projects.none)).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/[0-9٠-٩]/); // nothing to count, so no figures

    const first = await createProject(page, slug, 'M-1', 'Marshes', locale);
    const second = await createProject(page, slug, 'R-1', 'Rivers', locale);
    const ended = await createProject(page, slug, 'E-1', 'Ended', locale);
    await sql(page, `update public.projects set status = 'active' where id = $1::uuid`, [first.split('/').at(-1)!]);
    await sql(page, `update public.projects set status = 'completed' where id = $1::uuid`, [ended.split('/').at(-1)!]);
    await joinProject(page, first, email, 'manager');
    await addTask(page, first, 'Late mine', -3, email);
    await addTask(page, second, 'Late nobody', -1);
    await addTask(page, second, 'Due today', 0);
    await addTask(page, second, 'No date', null);
    await addTask(page, ended, 'Left over', -30);

    await page.goto(home);
    for (const [label, count] of [[t.numbers.projects, 1], [t.numbers.overdue, 2], [t.numbers.open, 4], [t.numbers.mine, 1]] as const) {
      await expect(number(page, label)).toContainText(String(count));
      if (label === t.numbers.projects) await check('numbers');
      await number(page, label).click();
      await expect(title(page)).not.toHaveText('Green Tigris');
      await expect(items(page)).toHaveCount(count);
      if (label === t.numbers.overdue) {
        await expect(items(page).first()).toContainText('Late mine'); // the longest overdue first
        await expect(items(page).first()).toContainText('Marshes');
        await check('overdue');
      }
      await page.goto(home);
    }

    await page.goto(`${home}/work?show=mine`);
    await items(page).getByRole('link').click();
    await expect(title(page)).toHaveText(messages[locale].plan.title);
    await expect(items(page).filter({ hasText: 'Late mine' })).toContainText(messages[locale].plan.overdue);
    await page.goto(`${second}/plan`);
    await expect(items(page).filter({ hasText: 'Due today' })).not.toContainText(messages[locale].plan.overdue);
  });
}

test('what is overdue follows the time zone of the organization', async ({ page }) => {
  const t = messages.ar;
  await register(page);
  const slug = await createOrganization(page, 'منظمة التوقيت');
  const project = await createProject(page, slug, 'Z-1', 'مشروع');
  // Between these two zones the date always differs.
  await sql(
    page,
    `insert into public.tasks (organization_id, project_id, title, due_date)
     select organization_id, id, 'مهمة', (now() at time zone 'Pacific/Pago_Pago')::date from public.projects where id = $1::uuid`,
    [project.split('/').at(-1)!],
  );
  const zone = (name: string) => sql(page, 'update public.organizations set timezone = $1 where slug = $2', [name, slug]);
  await zone('Pacific/Pago_Pago');
  await page.goto(`/ar/o/${slug}/work`);
  await expect(page.getByText(t.work.none.overdue)).toBeVisible();
  await zone('Pacific/Kiritimati');
  await page.reload();
  await expect(items(page)).toHaveCount(1);

  await zone('Asia/Baghdad');
  await page.goto(`/ar/o/${slug}/settings`);
  await page.getByLabel(t.organizations.fields.timezone).selectOption('Asia/Dubai');
  await page.getByRole('button', { name: t.organizations.settings.submit }).click();
  await expect(page.getByRole('status')).toHaveText(t.organizations.saved);
  await expect(page.getByLabel(t.organizations.fields.timezone)).toHaveValue('Asia/Dubai');
  await page.goto(`/ar/o/${slug}/log`);
  await expect(items(page).first()).toContainText('الإمارات');
});

test('numbers count only the projects a person may see', async ({ page, browser }) => {
  const t = messages.ar.work;
  await register(page);
  const slug = await createOrganization(page, 'منظمة الأرقام');
  const open = await createProject(page, slug, 'A-1', 'مشروع أول');
  const closed = await createProject(page, slug, 'B-1', 'مشروع مخفي');
  await addTask(page, open, 'مهمة ظاهرة', -2);
  await addTask(page, closed, 'مهمة مخفية', -2);

  const member = await (await browser.newContext()).newPage();
  const { email } = await register(member);
  await member.goto(`/ar/o/${slug}/work`);
  await expect(title(member)).toHaveText(messages.ar.notFound.title);
  await joinOrganization(page, slug, email);
  await member.goto(`/ar/o/${slug}`);
  await expect(member.getByText(messages.ar.projects.noneForYou)).toBeVisible();
  await joinProject(page, open, email, 'viewer');
  await member.reload();
  await expect(number(member, t.numbers.overdue)).toContainText('1');
  await number(member, t.numbers.overdue).click();
  await expect(items(member)).toHaveCount(1);
  await expect(member.locator('body')).not.toContainText('مهمة مخفية');
});
