import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { createOrganization, createProject, joinOrganization, joinProject, messages, register } from './helpers';

const field = (page: Page, name: string) => page.locator(`#${name}`);
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const card = (page: Page, text: string) => page.locator('main li').filter({ hasText: text });

for (const locale of ['ar', 'en'] as const) {
  const t = messages[locale].plan;

  test(`${locale}: plan an activity, give out a task, do it, and find it in the log`, async ({ page }, info) => {
    test.setTimeout(120_000);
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
    const save = () => page.getByRole('button', { name: t.save }).click();
    const { email } = await register(page, locale);
    const slug = await createOrganization(page, 'Green Tigris', locale);
    const project = await createProject(page, slug, 'M-1', 'Marshes', locale);
    await page.getByRole('link', { name: t.show }).click();
    await expect(page.getByText(t.noTasks)).toBeVisible(); // no invented example
    await expect(page.getByText(t.noActivities)).toBeVisible();

    await page.getByRole('link', { name: t.newActivity }).click();
    await expect(page.getByText(t.noTeam)).toBeVisible();
    await joinProject(page, project, email, 'manager');
    await page.reload();
    await field(page, 'name').fill('Planting reeds');
    await field(page, 'completion').fill('150');
    await field(page, 'start_date').fill('2026-05-01');
    await field(page, 'end_date').fill('2026-04-01');
    await field(page, 'responsible_id').selectOption({ label: `سارة أحمد · ${email}` });
    await save();
    await expect(page.getByText(t.invalid.completion)).toBeVisible();
    await expect(page.getByText(t.invalid.end_date)).toBeVisible();
    await expect(field(page, 'name')).toHaveValue('Planting reeds');
    await expect(field(page, 'responsible_id')).not.toHaveValue('');
    await check('form');
    await field(page, 'completion').fill('٤٠');
    await field(page, 'end_date').fill('2026-06-30');
    await save();
    await expect(title(page)).toHaveText(t.title);
    await expect(card(page, 'Planting reeds')).toContainText('40');
    await expect(card(page, 'Planting reeds')).toContainText('2026');
    await expect(card(page, 'Planting reeds')).toContainText(t.you);

    await page.getByRole('link', { name: t.newTask }).click();
    await field(page, 'title').fill('Buy seedlings');
    await field(page, 'assignee_id').selectOption({ label: `سارة أحمد · ${email}` });
    await field(page, 'due_date').fill('2026-05-10');
    await field(page, 'priority').selectOption('high');
    await field(page, 'activity_id').selectOption({ label: 'Planting reeds' });
    await field(page, 'description').fill('From the nursery');
    await save();
    const task = card(page, 'Buy seedlings');
    await expect(page.getByRole('heading', { name: t.own.title })).toBeVisible();
    for (const text of ['From the nursery', 'Planting reeds', t.priorities.high, t.taskStatuses.open]) await expect(task).toContainText(text);
    await check('plan');

    await task.getByRole('button', { name: t.own.in_progress }).click();
    await expect(task).toContainText(t.taskStatuses.in_progress);
    await task.getByRole('button', { name: t.own.done }).click();
    await expect(page.getByText(t.noTasks)).toBeVisible();
    await page.getByText(t.closedTasks.replace('{count}', '1')).click();
    await expect(task).toContainText(t.taskStatuses.done);

    await card(page, 'Planting reeds').getByRole('link', { name: t.edit }).last().click();
    await expect(title(page)).toHaveText(t.editActivity);
    await expect(field(page, 'completion')).toHaveValue('40');
    await field(page, 'status').selectOption('completed');
    await field(page, 'responsible_id').selectOption('');
    await save();
    await page.getByText(t.closedActivities.replace('{count}', '1')).click();
    await expect(page.locator('main li').filter({ hasText: t.activityStatuses.completed })).toContainText('100');

    await page.goto(`/${locale}/o/${slug}/log`);
    const audit = messages[locale].audit;
    await expect(page.locator('main ol > li p:first-child')).toHaveText([
      audit.events.activityChanged, audit.events.taskChanged, audit.events.taskChanged, audit.events.taskCreated, audit.events.activityCreated,
      audit.events.teamAdded, audit.events.projectCreated, audit.events.joined, audit.events.orgCreated,
    ]);
    const entries = page.locator('main ol > li');
    for (const text of ['Planting reeds', t.activityStatuses.planned, t.activityStatuses.completed, '40%', '100%', audit.fields.responsible_id, email])
      await expect(entries.first()).toContainText(text);
    await expect(entries.nth(1)).toContainText(t.taskStatuses.done);
    await expect(entries.nth(1)).toContainText('Buy seedlings');
  });
}

test('an assignee completes their own task and nothing else', async ({ page, browser }) => {
  const t = messages.ar.plan;
  const missing = messages.ar.notFound.title;
  await register(page);
  const slug = await createOrganization(page, 'منظمة المهام');
  const project = await createProject(page, slug, 'T-1', 'مشروع المهام');
  const collector = await (await browser.newContext()).newPage();
  const { email } = await register(collector);
  await joinOrganization(page, slug, email);
  await collector.goto(`${project}/plan`);
  await expect(title(collector)).toHaveText(missing); // not on the project yet
  await joinProject(page, project, email, 'collector');

  for (const [name, assignee] of [['مهمة لها', `سارة أحمد · ${email}`], ['مهمة لغيرها', undefined]] as const) {
    await page.goto(`${project}/plan/tasks/new`);
    await field(page, 'title').fill(name);
    if (assignee) await field(page, 'assignee_id').selectOption({ label: assignee });
    await page.getByRole('button', { name: t.save }).click();
    await expect(card(page, name)).toBeVisible();
  }
  await expect(card(page, 'مهمة لها').getByRole('button')).toHaveCount(0); // the owner edits instead
  const edit = (await card(page, 'مهمة لها').getByRole('link').getAttribute('href'))!;

  await collector.goto(`${project}/plan`);
  await expect(card(collector, 'مهمة لغيرها')).toContainText(t.nobody);
  await expect(card(collector, 'مهمة لغيرها').getByRole('button')).toHaveCount(0);
  await expect(collector.locator('main').getByRole('link')).toHaveCount(1 + 3); // back, and the organization's own pages
  for (const closed of [edit, `${project}/plan/tasks/new`, `${project}/plan/activities/new`, `${project}/plan/other/new`]) {
    await collector.goto(closed);
    await expect(title(collector)).toHaveText(missing);
  }
  await collector.goto(`${project}/plan`);
  await card(collector, 'مهمة لها').getByRole('button', { name: t.own.done }).click();
  await collector.getByText(t.closedTasks.replace('{count}', '1')).click();
  await card(collector, 'مهمة لها').getByRole('button', { name: t.own.open }).click();
  await expect(card(collector, 'مهمة لها')).toContainText(t.taskStatuses.open);

  // The manager cancels it while the assignee still has the old page open.
  await page.goto(edit);
  await field(page, 'status').selectOption('cancelled');
  await page.getByRole('button', { name: t.save }).click();
  await expect(title(page)).toHaveText(t.title);
  await card(collector, 'مهمة لها').getByRole('button', { name: t.own.done }).click();
  await expect(collector.getByText(t.problems.notYours)).toBeVisible();
  await page.reload();
  await page.getByText(t.closedTasks.replace('{count}', '1')).click();
  await expect(card(page, 'مهمة لها')).toContainText(t.taskStatuses.cancelled);

  // Someone taken off the team leaves the task behind; a form still naming them is explained.
  await page.goto(edit);
  const other = await page.context().newPage();
  await other.goto(project);
  const team = messages.ar.projects.team;
  await other.locator('main li').filter({ hasText: email }).getByText(team.remove, { exact: true }).click();
  await other.getByRole('button', { name: team.removeConfirm }).click();
  await expect(other.getByText(team.none)).toBeVisible();
  await page.getByRole('button', { name: t.save }).click();
  await expect(page.getByText(t.problems.gone)).toBeVisible();
  await page.goto(`${project}/plan`);
  await page.getByText(t.closedTasks.replace('{count}', '1')).click();
  await expect(card(page, 'مهمة لها')).toContainText(t.nobody);
});
