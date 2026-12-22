import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { createOrganization, createProject, joinOrganization, joinProject, messages, register } from './helpers';

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const card = (page: Page, text: string) => page.locator('main li').filter({ hasText: text });
const choose = (page: Page, name: string, content = 'contents') =>
  page.locator('#document-file').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) });

for (const locale of ['ar', 'en'] as const) {
  const t = messages[locale].documents;

  test(`${locale}: add a document, open it, restrict it, delete it`, async ({ page }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 360, height: 740 });
    await register(page, locale);
    const slug = await createOrganization(page, 'Green Tigris', locale);
    await createProject(page, slug, 'M-1', 'Marshes', locale);
    await page.getByRole('link', { name: t.show }).click();
    await expect(page.getByText(t.none)).toBeVisible();

    const add = page.getByRole('button', { name: t.add });
    await add.click();
    await expect(page.getByText(t.problems.missing)).toBeVisible();
    await choose(page, 'program.exe');
    await add.click();
    await expect(page.getByText(t.problems.type)).toBeVisible();
    await choose(page, 'empty.pdf', '');
    await add.click();
    await expect(page.getByText(t.problems.empty)).toBeVisible();

    await choose(page, 'تقرير 2026.pdf', 'the report');
    await add.click();
    const report = card(page, 'تقرير 2026.pdf');
    await expect(report).toBeVisible();
    await expect(page.getByRole('status')).toContainText('تقرير 2026.pdf');
    await expect(report).toContainText('سارة أحمد');
    await expect(page.locator('#document-file')).toHaveValue('');

    const downloading = page.waitForEvent('download');
    await report.getByRole('link').click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('تقرير 2026.pdf');
    expect(await readFile(await download.path(), 'utf8')).toBe('the report');

    await report.getByRole('button', { name: t.restrict }).click();
    await expect(report.getByRole('button', { name: t.unrestrict })).toBeVisible();
    await expect(report).toContainText(t.restricted);
    await report.locator('summary').click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations).toEqual([]);
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.screenshot({ path: info.outputPath(`${locale}-documents.png`), fullPage: true });
    await report.getByRole('button', { name: t.removeConfirm }).click();
    await expect(report).toHaveCount(0);
    await expect(page.getByText(t.none)).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0); // no longer says that it was added

    await page.goto(`/${locale}/o/${slug}/log`);
    const e = messages[locale].audit.events;
    const entries = page.locator('main ol > li');
    await expect(entries.locator('p:first-child')).toHaveText([
      e.documentRemoved, e.documentChanged, e.documentAdded, e.projectCreated, e.joined, e.orgCreated,
    ]);
    await expect(entries.nth(2)).toContainText('تقرير 2026.pdf');
    await expect(entries.nth(1)).toContainText(messages[locale].audit.fields.restricted);
  });
}

test('people outside the project cannot open a file, even with its address', async ({ page, browser }) => {
  const t = messages.ar.documents;
  await register(page);
  const slug = await createOrganization(page, 'منظمة الوثائق');
  const project = await createProject(page, slug, 'D-1', 'مشروع الوثائق');
  await page.goto(`${project}/documents`);
  for (const [name, restricted] of [['open.pdf', false], ['contract.pdf', true]] as const) {
    await choose(page, name);
    if (restricted) await page.getByLabel(t.restricted).check();
    await page.getByRole('button', { name: t.add }).click();
    await expect(card(page, name)).toBeVisible();
  }
  const addressOf = async (name: string) => (await card(page, name).getByRole('link').getAttribute('href'))!;
  const [open, contract] = [await addressOf('open.pdf'), await addressOf('contract.pdf')];

  const other = await (await browser.newContext()).newPage();
  await other.goto(open);
  await expect(other).toHaveURL(/\/sign-in/);
  const { email } = await register(other);
  await joinOrganization(page, slug, email); // in the organization, not on the project
  for (const closed of [open, contract, `${project}/documents`]) {
    await other.goto(closed);
    await expect(title(other)).toHaveText(messages.ar.notFound.title);
  }

  await joinProject(page, project, email, 'viewer');
  await other.goto(contract);
  await expect(title(other)).toHaveText(t.title);
  await expect(card(other, 'open.pdf')).toBeVisible();
  expect(await other.content()).not.toContain('contract.pdf');
  await expect(other.locator('#document-file')).toHaveCount(0);
  await expect(card(other, 'open.pdf').getByRole('button')).toHaveCount(0);
  const downloading = other.waitForEvent('download');
  await card(other, 'open.pdf').getByRole('link').click();
  expect((await downloading).suggestedFilename()).toBe('open.pdf');
});

test('an upload that breaks off leaves no document, and can be repeated', async ({ page }) => {
  const t = messages.ar.documents;
  await register(page);
  const slug = await createOrganization(page, 'منظمة الاتصال');
  await page.goto(`${await createProject(page, slug, 'C-1', 'مشروع')}/documents`);
  await page.route('**/storage/v1/**', (route) => route.abort());
  await choose(page, 'map.kml');
  await page.getByRole('button', { name: t.add }).click();
  await expect(page.getByText(t.problems.interrupted)).toBeVisible();
  await page.reload();
  await expect(page.getByText(t.none)).toBeVisible();
  await page.unroute('**/storage/v1/**');
  await choose(page, 'map.kml');
  await page.getByRole('button', { name: t.add }).click();
  await expect(card(page, 'map.kml')).toBeVisible();
});
