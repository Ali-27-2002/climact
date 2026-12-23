import { expect, type Page, test } from '@playwright/test';
import {
  addPictures, createOrganization, createProject, expectAccessible, joinOrganization, joinProject, type Locale, messages, publish, q, register,
} from './helpers';

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const acidity = q('q1', 'number', 'Acidity', { required: true, min: '0', max: '14' });
const pictures = q('q2', 'photo', 'Pictures', { required: true });

async function send(page: Page, form: string, value: string, locale: Locale = 'ar') {
  const t = messages[locale].submissions;
  await page.goto(`${form}/fill`);
  await page.getByLabel('Acidity').fill(value);
  if (await page.getByLabel('Pictures', { exact: true }).count()) {
    await addPictures(page, ['red']);
    await expect(page.locator('main form img')).toHaveCount(1);
  }
  await page.getByRole('button', { name: t.send }).click();
  await expect(page.getByText(t.sent)).toBeVisible();
  await page.getByRole('link', { name: t.open }).click();
  await expect(page.getByText(t.statuses.submitted)).toBeVisible();
  return new URL(page.url()).pathname;
}

for (const locale of ['ar', 'en'] as const)
  test(`${locale}: answers are returned, corrected and approved`, async ({ page, browser }, info) => {
    test.setTimeout(150_000);
    const t = messages[locale].submissions;
    const r = t.review;
    const main = page.locator('main');
    await register(page, locale);
    const slug = await createOrganization(page, 'Green Tigris', locale);
    const project = await createProject(page, slug, 'M-1', 'Marshes', locale);
    const form = await publish(page, project, [acidity, pictures]);
    const collector = await (await browser.newContext()).newPage();
    const { email } = await register(collector, locale);
    await joinOrganization(page, slug, email);
    await joinProject(page, project, email, 'collector');
    for (const one of [page, collector]) await one.setViewportSize({ width: 360, height: 740 });
    const check = async (one: Page, name: string) => {
      expect(await one.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      for (const colorScheme of ['light', 'dark'] as const) {
        await one.emulateMedia({ colorScheme });
        await expectAccessible(one);
      }
      await one.emulateMedia({ colorScheme: 'light' });
      await one.screenshot({ path: info.outputPath(`${locale}-${name}.png`), fullPage: true });
    };

    const answers = await send(collector, form, '6', locale);
    await expect(collector.getByRole('button', { name: r.decide.approved })).toHaveCount(0);

    await page.goto(`${project}/forms`);
    await page.getByRole('link', { name: t.waiting.review.replace('{count}', '1') }).click();
    // The page left behind also has one entry, and its title goes a moment before the new one comes.
    await expect(page).toHaveTitle(new RegExp(`^${t.title}`));
    await expect(title(page)).toHaveText(t.title);
    await expect(page.locator('main li')).toHaveCount(1);
    await check(page, 'list');
    await expect(title(page)).toHaveText(t.title);
    await page.locator('main li').getByRole('link').click();
    await expect(page.getByLabel(r.note)).toBeVisible();
    // The same answers, open in a second window.
    const late = await page.context().newPage();
    await late.setViewportSize({ width: 360, height: 740 });
    await late.goto(answers);
    await page.getByRole('button', { name: r.decide.returned }).click();
    await expect(page.getByText(r.problems.note)).toBeVisible();
    await check(page, 'review');
    await page.getByLabel(r.note).fill('Measure again');
    await page.getByRole('button', { name: r.decide.returned }).click();
    await expect(page.getByText(r.saved)).toBeVisible();
    await expect(main).toContainText(t.statuses.returned);
    await expect(page.getByLabel(r.note)).toHaveValue('');

    await collector.goto(`${project}/forms`);
    await collector.getByRole('link', { name: t.waiting.correct.replace('{count}', '1') }).click();
    await expect(title(collector)).toHaveText(t.title);
    await collector.locator('main li').getByRole('link').click();
    await expect(collector.getByText('Measure again')).toBeVisible();
    await collector.getByRole('link', { name: t.correct }).click();
    await expect(collector).toHaveTitle(new RegExp(`^${t.correct}`));
    await expect(title(collector)).toHaveText(t.correct);
    await expect(collector.getByLabel('Acidity')).toHaveValue('6');
    const photo = collector.locator('main form img');
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2048);
    await check(collector, 'correct');
    await collector.getByLabel('Acidity').fill('7.5');
    await addPictures(collector, ['blue']);
    await expect(photo).toHaveCount(2);
    await collector.getByRole('button', { name: t.send }).click();
    await expect(collector.getByText(t.sent)).toBeVisible();
    await collector.getByRole('link', { name: t.open }).click();
    await expect(collector.getByText(t.statuses.submitted)).toBeVisible();
    await expect(collector.getByText(t.corrected)).toHaveCount(2);
    await expect(collector.locator('main > div > dl dd img')).toHaveCount(2);

    // Nobody decides about answers they have not seen.
    await late.getByRole('button', { name: r.decide.approved }).click();
    await expect(late.getByText(r.problems.changed)).toBeVisible();
    await late.reload();
    await late.locator('main summary').click();
    await expect(late.locator('main details')).toContainText('Measure again');
    await expect(late.locator('main details dd').first()).toHaveText('6');
    await check(late, 'corrected');
    await late.getByRole('button', { name: r.decide.approved }).click();
    await expect(late.getByText(r.saved)).toBeVisible();
    await expect(late.getByRole('button', { name: r.decide.approved })).toHaveCount(0);

    // Decided: there is nothing left to correct.
    await collector.goto(`${answers}/correct`);
    await expect(collector).toHaveURL(new RegExp(`${answers}$`));
    await expect(collector.getByText(t.statuses.approved)).toBeVisible();
    await expect(collector.getByRole('link', { name: t.correct })).toHaveCount(0);

    const e = messages[locale].audit.events;
    await page.goto(`/${locale}/o/${slug}/log`);
    for (const event of [e.answersReturned, e.answersCorrected, e.answersApproved]) await expect(page.getByText(event, { exact: true })).toHaveCount(1);
    await expect(main).not.toContainText('Measure again');
  });

test('people review their own answers only if the organization allows it', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const t = messages.ar.submissions;
  const rule = messages.ar.projects.independentReview;
  await register(page);
  const slug = await createOrganization(page, 'منظمة صغيرة');
  const project = await createProject(page, slug, 'S-1', 'مشروع صغير');
  const form = await publish(page, project, [acidity]);
  const own = await send(page, form, '6');
  await expect(page.getByText(t.review.own)).toBeVisible();
  await expect(page.getByLabel(t.review.note)).toHaveCount(0);

  const manager = await (await browser.newContext()).newPage();
  const { email } = await register(manager);
  await joinOrganization(page, slug, email);
  await joinProject(page, project, email, 'manager');
  await manager.goto(`${project}/edit`);
  await expect(manager.locator('#code')).toBeVisible();
  await expect(manager.getByText(rule.title)).toHaveCount(0);

  await page.goto(`${project}/edit`);
  await expect(page.getByText(rule.on)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: rule.turnOff }).click();
  await expect(page.getByText(rule.off)).toBeVisible();
  await page.goto(own);
  await page.getByRole('button', { name: t.review.decide.approved }).click();
  await expect(page.getByText(t.review.saved)).toBeVisible();

  // Someone else thinks otherwise, and says why.
  await manager.goto(own);
  await manager.getByRole('button', { name: t.review.decide.rejected }).click();
  await expect(manager.getByText(t.review.problems.note)).toBeVisible();
  await manager.getByLabel(t.review.note).fill('قراءة مكررة');
  await manager.getByRole('button', { name: t.review.decide.rejected }).click();
  await expect(manager.getByText(t.review.saved)).toBeVisible();
  await manager.goto(`${project}/submissions?status=approved`);
  await expect(manager.getByText(t.noneSuch)).toBeVisible();
  await manager.getByRole('navigation', { name: t.filter }).getByRole('link', { name: t.statuses.rejected }).click();
  await expect(manager.locator('main li')).toHaveCount(1);
  await page.goto(`/ar/o/${slug}/log`);
  await expect(page.getByText(messages.ar.audit.fields.require_independent_review)).toBeVisible();
});

test('a correction survives a lost connection, and only its sender can make it', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const t = messages.ar.submissions;
  await register(page);
  const slug = await createOrganization(page, 'منظمة التصحيح');
  const project = await createProject(page, slug, 'C-1', 'مشروع التصحيح');
  const form = await publish(page, project, [acidity]);
  const person = async (role: string) => {
    const own = await (await browser.newContext()).newPage();
    const { email } = await register(own);
    await joinOrganization(page, slug, email);
    await joinProject(page, project, email, role);
    return own;
  };
  const collector = await person('collector');
  const answers = await send(collector, form, '6');
  const giveBack = async () => {
    await page.goto(answers);
    await page.getByLabel(t.review.note).fill('أعد القياس');
    await page.getByRole('button', { name: t.review.decide.returned }).click();
    await expect(page.getByText(t.review.saved)).toBeVisible();
  };
  await giveBack();
  for (const other of [await person('collector'), await person('viewer'), page]) {
    await other.goto(`${answers}/correct`);
    await expect(title(other)).toHaveText(messages.ar.notFound.title);
  }

  await collector.goto(`${answers}/correct`);
  let lost = 0;
  await collector.route('**/correct', async (route) => {
    if (route.request().method() !== 'POST' || lost++) return route.fallback();
    await route.fetch();
    await route.abort();
  });
  const again = collector.getByRole('button', { name: t.send });
  await collector.getByLabel('Acidity').fill('7');
  await again.click();
  await expect(collector.getByText(t.problems.interrupted)).toBeVisible();
  // It had arrived: changed answers are not taken, the same ones are fine.
  await collector.getByLabel('Acidity').fill('8');
  await again.click();
  await expect(collector.getByText(t.problems.closed)).toBeVisible();
  await collector.getByLabel('Acidity').fill('7');
  await again.click();
  await expect(collector.getByText(t.sent)).toBeVisible();

  // Returned once more: the collector stands by the answers.
  await giveBack();
  await collector.goto(`${answers}/correct`);
  await expect(collector.getByLabel('Acidity')).toHaveValue('7');
  await again.click();
  await expect(collector.getByText(t.sent)).toBeVisible();
  await collector.getByRole('link', { name: t.open }).click();
  await expect(collector.getByText(t.statuses.submitted)).toBeVisible();
  await expect(collector.locator('main details')).toHaveCount(2);
  await expect(collector.getByText(t.corrected)).toHaveCount(0);
});
