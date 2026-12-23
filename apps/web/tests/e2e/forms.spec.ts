import { expect, type Page, test } from '@playwright/test';
import { createOrganization, createProject, expectAccessible, joinOrganization, joinProject, messages, register } from './helpers';

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const card = (page: Page, text: string) => page.locator('main li').filter({ hasText: text });

for (const locale of ['ar', 'en'] as const) {
  const t = messages[locale].forms;
  const other = locale === 'ar' ? 'en' : 'ar';

  test(`${locale}: build a form, try it, publish it and publish a new version`, async ({ page }, info) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 360, height: 740 });
    const check = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await expectAccessible(page);
      }
      await page.emulateMedia({ colorScheme: 'light' });
      await page.screenshot({ path: info.outputPath(`${locale}-${name}.png`), fullPage: true });
    };
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const editor = page.locator('details[open]');
    const label = (language: 'ar' | 'en', n = 0) => editor.getByLabel(t.in[language], { exact: true }).nth(n);
    await register(page, locale);
    const slug = await createOrganization(page, 'Green Tigris', locale);
    const project = await createProject(page, slug, 'M-1', 'Marshes', locale);
    await page.getByRole('link', { name: t.show }).click();
    await expect(page.getByText(t.none)).toBeVisible(); // no invented example
    await page.getByRole('link', { name: t.new }).click();
    await page.locator('#name').fill('W');
    await button(t.create).click();
    await expect(page.getByText(t.invalid.name)).toBeVisible();
    await page.locator('#name').fill('Water quality');
    await button(t.create).click();
    await expect(title(page)).toHaveText(t.editTitle);

    // An empty form is saved but not published.
    await button(t.publish).click();
    await expect(page.getByText(t.problems.incomplete)).toBeVisible();

    await button(t.types.single).click();
    await expect(label(locale)).toBeFocused();
    await label(locale).fill('Source');
    await label(locale, 1).fill('River');
    await label(other, 2).fill('Well'); // translated later: shown as it is
    await button(t.types.number).click();
    await label(locale).fill('Acidity');
    await editor.getByLabel(t.min, { exact: true }).fill('٠');
    await editor.getByLabel(t.max, { exact: true }).fill('-1');
    await editor.getByLabel(t.requiredLabel).check();
    await button(t.types.text).click();
    await label(locale).fill('Owner');
    await editor.getByLabel(t.personalLabel).check();
    await editor.getByLabel(t.showIfQuestion).selectOption({ label: '1. Source' });
    await editor.getByLabel(t.value).selectOption({ label: 'Well' });
    await button(t.types.photo).click();
    await expect(page.getByText(t.unsaved)).toBeVisible();

    await button(t.publish).click();
    await expect(page.getByText(t.problems.incomplete)).toBeVisible();
    await expect(page.getByText(t.needsWork)).toHaveCount(2); // the range, and the photo without a text
    await expect(editor.getByText(t.missing.label)).toBeVisible();
    await check('builder');
    await label(locale).fill('Picture');
    await page.locator('summary', { hasText: 'Acidity' }).click();
    await expect(editor.getByText(t.missing.limits)).toBeVisible();
    await editor.getByLabel(t.max, { exact: true }).fill('14');
    await expect(page.getByText(t.needsWork)).toHaveCount(0);

    // Moving the deciding question below the one that depends on it is noticed.
    await page.locator('summary', { hasText: 'Owner' }).focus();
    // One question is open at a time, without a moment in which two are.
    const openAtOnce = await page.evaluate(() => {
      (document.activeElement as HTMLElement).click();
      return new Promise<number>((done) => queueMicrotask(() => done(document.querySelectorAll('details[open]').length)));
    });
    expect(openAtOnce).toBe(1);
    await editor.getByRole('button', { name: t.moveUp }).click();
    await editor.getByRole('button', { name: t.moveUp }).click();
    await expect(editor.getByText(t.missing.condition)).toBeVisible();
    await editor.getByRole('button', { name: t.moveDown }).click();
    await editor.getByRole('button', { name: t.moveDown }).click();
    await expect(page.getByText(t.needsWork)).toHaveCount(0);

    await button(t.save).click();
    await expect(page.getByText(t.saved)).toBeVisible();
    await page.reload();
    await expect(page.locator('main summary').filter({ hasText: 'Owner' })).toContainText(t.personal);

    await button(t.preview).click();
    await expect(page.getByLabel('Owner')).toHaveCount(0);
    await page.getByLabel('Well').check();
    await expect(page.getByLabel('Owner')).toBeVisible();
    await page.getByLabel('River').check();
    await expect(page.getByLabel('Owner')).toHaveCount(0);
    await button(t.check).click();
    await expect(page.getByText(t.answer.required)).toBeVisible();
    await page.getByLabel('Acidity').fill('١٥');
    await expect(page.getByText(t.answer.limits)).toBeVisible();
    await check('preview');
    await page.getByLabel('Acidity').fill('٧٫١');
    await expect(page.getByText(t.checkedFine)).toBeVisible();

    await button(t.publish).click();
    await expect(title(page)).toHaveText(t.title);
    const version = (n: number) => t.publishedOn.split('،')[0]!.split(',')[0]!.replace('{version}', String(n));
    await expect(card(page, 'Water quality')).toContainText(version(1));
    await check('list');

    // Nothing changed, so there is nothing to publish; a change makes a draft beside version 1.
    await page.getByRole('link', { name: t.edit }).first().click();
    await button(t.publish).click();
    await expect(page.getByText(t.problems.unchanged)).toBeVisible();
    await page.locator('summary', { hasText: 'Acidity' }).click();
    await label(locale).fill('pH value');
    await button(t.save).click();
    await expect(page.getByText(t.saved)).toBeVisible();
    await page.getByRole('link', { name: t.title }).click();
    await expect(page.getByText(t.hasDraft)).toBeVisible();
    await page.getByRole('link', { name: t.view }).click();
    await expect(title(page)).toHaveText('Water quality');
    await expect(page.getByLabel('Acidity')).toBeVisible();
    const first = page.url();
    await page.getByRole('link', { name: t.title }).click();
    await page.getByRole('link', { name: t.edit }).first().click();
    await button(t.publish).click();
    await expect(card(page, 'Water quality')).toContainText(version(2));
    await page.goto(first);
    await expect(page.getByLabel('Acidity')).toBeVisible(); // version 1 still asks what it asked

    await page.goto(`${project}/forms`);
    await page.getByRole('button', { name: t.archive }).click();
    await page.getByText(t.archived.replace('{count}', '1')).click();
    await page.getByRole('button', { name: t.restore }).click();
    await expect(page.getByRole('link', { name: t.edit }).first()).toBeVisible();

    await page.goto(`/${locale}/o/${slug}/log`);
    const { events } = messages[locale].audit;
    await expect(page.locator('main ol > li p:first-child')).toHaveText([
      events.formRestored, events.formArchived, events.formPublished, events.formPublished, events.formCreated,
      events.projectCreated, events.joined, events.orgCreated,
    ]);
    await expect(page.locator('main ol > li').nth(2)).toContainText('Water quality · 2');
    await expect(page.locator('main')).not.toContainText('Acidity');
  });
}

test('a colleague is not overwritten; collectors see only what is published; viewers nothing', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const t = messages.ar.forms;
  const missing = messages.ar.notFound.title;
  await register(page);
  const slug = await createOrganization(page, 'منظمة الاستمارات');
  const project = await createProject(page, slug, 'F-1', 'مشروع الاستمارات');
  const person = async (role: string) => {
    const own = await (await browser.newContext()).newPage();
    const { email } = await register(own);
    await joinOrganization(page, slug, email);
    await joinProject(page, project, email, role);
    return own;
  };
  const officer = await person('meal_officer');
  const collector = await person('collector');
  const viewer = await person('viewer');

  await officer.goto(`${project}/forms/new`);
  await officer.locator('#name').fill('مسح الآبار');
  await officer.getByRole('button', { name: t.create }).click();
  await expect(title(officer)).toHaveText(t.editTitle);
  const edit = officer.url();
  await page.goto(edit);
  const ask = async (who: Page, text: string) => {
    await who.getByRole('button', { name: t.types.text, exact: true }).click();
    await who.locator('details[open]').getByLabel(t.in.ar).fill(text);
  };
  await ask(officer, 'اسم البئر');
  await officer.getByRole('button', { name: t.save, exact: true }).click();
  await expect(officer.getByText(t.saved)).toBeVisible();
  await ask(page, 'عمق البئر');
  await page.getByRole('button', { name: t.publish }).click();
  await expect(page.getByText(t.problems.changed)).toBeVisible();
  await expect(page.locator('summary', { hasText: 'عمق البئر' })).toBeVisible(); // still there to copy

  await collector.goto(`${project}/forms`);
  await expect(collector.getByText(t.nonePublished)).toBeVisible();
  await collector.goto(edit);
  await expect(title(collector)).toHaveText(missing);
  await officer.getByRole('button', { name: t.publish }).click();
  await expect(title(officer)).toHaveText(t.title);
  await collector.goto(`${project}/forms`);
  // To fill in and to read, not to edit.
  await expect(collector.locator('main li').getByRole('link')).toContainText([messages.ar.submissions.fill, t.view]);
  await expect(collector.locator('main li').getByRole('link')).toHaveCount(2);
  await collector.getByRole('link', { name: t.view }).click();
  await expect(collector.getByLabel('اسم البئر')).toBeVisible();
  for (const closed of [edit, `${project}/forms/new`, `${edit}/2`, `${edit}/x`]) {
    await collector.goto(closed);
    await expect(title(collector)).toHaveText(missing);
  }
  await viewer.goto(project);
  await expect(viewer.getByRole('link', { name: t.show })).toHaveCount(0);
  for (const closed of [`${project}/forms`, edit, `${edit}/1`]) {
    await viewer.goto(closed);
    await expect(title(viewer)).toHaveText(missing);
  }
});
