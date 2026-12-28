import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import { createOrganization, createProject, expectAccessible, joinOrganization, joinProject, messages, publish, q, register, sql } from './helpers';

const option = (key: string, text: string) => ({ key, label: { ar: text, en: '' } });
const asked = [
  q('q1', 'number', 'Acidity', { required: true, min: '0', max: '14' }),
  q('q2', 'single', 'Source', { options: [option('o3', 'نهر'), option('o4', 'بئر')] }),
  q('q5', 'text', 'Farmer', { personal: true }),
];
const file = (name: string, text: string) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
async function download(page: Page, button: string) {
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()]);
  return { name: saved.suggestedFilename(), text: await readFile(await saved.path(), 'utf8') };
}
const title = (page: Page) => page.getByRole('heading', { level: 1 });

for (const locale of ['ar', 'en'] as const)
  test(`${locale}: answers come in from a file, are reviewed and go out again`, async ({ page, browser }, info) => {
    test.setTimeout(150_000);
    const t = messages[locale].data;
    const s = messages[locale].submissions;
    const c = t.columns;
    const check = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await expectAccessible(page);
      }
      await page.emulateMedia({ colorScheme: 'light' });
      await page.screenshot({ path: info.outputPath(`${locale}-${name}.png`), fullPage: true });
    };
    await register(page, locale);
    const slug = await createOrganization(page, 'Green Tigris', locale);
    const project = await createProject(page, slug, 'M-1', 'Marshes', locale);
    const form = await publish(page, project, asked);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`${project}/forms`);
    await page.getByRole('link', { name: t.title }).click();
    await expect(page).toHaveTitle(new RegExp(`^${t.title}`));
    await expect(title(page)).toHaveText(t.title);

    const template = await download(page, t.import.template);
    expect(template.text).toBe(`\uFEFF${c.collectedAt},${c.siteCode},Acidity,Source,Farmer\r\n`);

    const choose = page.getByLabel(t.import.choose);
    await choose.setInputFiles(file('x.csv', 'Acidity\n7'));
    await expect(page.locator('main').getByRole('alert')).toHaveText(t.import.fileProblems.noDate.replace('{date}', c.collectedAt));
    const text = `${c.collectedAt};Acidity;Source;Farmer;Notes\n5/6/2025 14:30;6.5;نهر;=Ali;x\n5/6/2025;99;;;\n5/6/2025;7;بئر;;\n`;
    await choose.setInputFiles(file('old wells.csv', text));
    await expect(page.getByText(t.import.wrong.replace('{count}', '3'))).toBeVisible();
    await page.getByLabel(t.import.day).check();
    await expect(page.getByText(t.import.ready.replace('{count}', '2'))).toBeVisible();
    await expect(page.getByText(t.import.problems.limits)).toBeVisible();
    await expect(page.getByText('Notes')).toBeVisible();
    await check('found');
    const send = page.getByRole('button', { name: t.import.submit.replace('{count}', '2') });
    await send.click();
    await expect(page.getByText(t.import.done.replace('{added}', '2'))).toBeVisible();
    await check('done');

    // The same file again stores nothing.
    await page.getByRole('button', { name: t.import.again }).click();
    await choose.setInputFiles(file('copy.csv', text));
    await page.getByLabel(t.import.day).check();
    await send.click();
    await expect(page.getByText(t.import.known.replace('{count}', '2'))).toBeVisible();

    await page.getByRole('link', { name: t.import.open }).click();
    await expect(title(page)).toHaveText(s.title);
    await expect(page.locator('main li')).toHaveCount(2);
    await page.locator('main li').last().getByRole('link').click();
    await expect(page.getByText('old wells.csv')).toBeVisible();
    await expect(page.locator('main')).toContainText(locale === 'ar' ? '2:30 م' : '2:30 PM');
    await expect(page.getByText(s.review.own)).toBeVisible();
    const answers = new URL(page.url()).pathname;
    await check('answers');

    const manager = await (await browser.newContext()).newPage();
    const { email } = await register(manager, locale);
    await joinOrganization(page, slug, email);
    await joinProject(page, project, email, 'manager');
    await manager.goto(answers);
    await manager.getByRole('button', { name: s.review.decide.approved }).click();
    await expect(manager.getByText(s.review.saved)).toBeVisible();

    await page.goto(`${form}/data`);
    await expect(page.getByText(t.download.approved.replace('{count}', '1'))).toBeVisible();
    await expect(page.getByText('Farmer')).toBeVisible();
    await check('page');
    const approved = await download(page, t.download.csv);
    expect(approved.name).toMatch(/^Water quality \d{4}-\d\d-\d\d\.csv$/);
    expect(approved.text.startsWith('\uFEFF')).toBe(true);
    expect(approved.text.trim().split('\r\n')).toHaveLength(2);
    expect(approved.text).toContain('2025-06-05 14:30');
    expect(approved.text).toContain(',6.5,نهر,');
    expect(approved.text).not.toMatch(/Ali|سارة|Farmer/);
    await page.getByLabel(t.download.all.replace('{count}', '2')).check();
    await page.getByLabel(t.download.personal).check();
    const all = await download(page, t.download.csv);
    expect(all.text.trim().split('\r\n')).toHaveLength(3);
    expect(all.text).toContain("'=Ali");
    const map = JSON.parse((await download(page, t.download.geojson)).text);
    expect(map.features).toHaveLength(2);
    expect(map.features[0].properties).toMatchObject({ Acidity: 6.5, Farmer: '=Ali', [c.file]: 'old wells.csv' });

    // What was downloaded is recognised when it comes back.
    await choose.setInputFiles(file('back.csv', all.text));
    await send.click();
    await expect(page.getByText(t.import.known.replace('{count}', '2'))).toBeVisible();
    expect((await page.request.get(`${form}/data?failed=yes`)).ok()).toBe(true);
  });

test('files are only for those who read all answers, and a lost connection adds nothing twice', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const t = messages.ar.data;
  await register(page);
  const slug = await createOrganization(page, 'منظمة الملفات');
  const project = await createProject(page, slug, 'F-1', 'مشروع الملفات');
  const form = await publish(page, project, asked);
  for (const role of ['collector', 'viewer', '']) {
    const other = await (await browser.newContext()).newPage();
    const { email } = await register(other);
    if (role) {
      await joinOrganization(page, slug, email);
      await joinProject(page, project, email, role);
    }
    await other.goto(`${form}/data`);
    await expect(title(other)).toHaveText(messages.ar.notFound.title);
    const direct = await other.request.get(`${form}/data/file?kind=csv&which=all`);
    expect(direct.status()).toBe(404);
    if (role === 'collector') {
      await other.goto(`${project}/forms`);
      await expect(other.getByRole('link', { name: messages.ar.submissions.fill })).toBeVisible();
      await expect(other.getByRole('link', { name: t.title })).toHaveCount(0);
    }
  }

  await page.goto(`${form}/data`);
  await page.getByLabel(t.import.choose).setInputFiles(
    file('many.csv', `تاريخ الملء,Acidity\n${Array.from({ length: 150 }, (_, i) => `2025-01-01,${i / 100}`).join('\n')}`),
  );
  let calls = 0;
  await page.route('**/data', async (route) => {
    if (route.request().method() !== 'POST' || ++calls !== 2) return route.fallback();
    await route.fetch(); // it arrives, but the answer is lost
    await route.abort();
  });
  const send = page.getByRole('button', { name: t.import.submit.replace('{count}', '150') });
  await send.click();
  await expect(page.getByText(t.import.sendProblems.interrupted)).toBeVisible();
  await expect(page.getByText(t.import.partly.replace('{count}', '100'))).toBeVisible();
  await send.click();
  await expect(page.getByText(t.import.known.replace('{count}', '150'))).toBeVisible();
  // Rows of one import all find their place in the pages of the list.
  await page.goto(`${project}/submissions`);
  await expect(page.locator('main li')).toHaveCount(50);
  for (let i = 0; i < 2; i++) {
    const old = page.url();
    await page.getByRole('link', { name: messages.ar.submissions.older }).click();
    await expect(page).not.toHaveURL(old);
    await expect(page.locator('main li')).toHaveCount(50);
  }
  await expect(page.getByRole('link', { name: messages.ar.submissions.older })).toHaveCount(0);

  // More than one page of the database, and the archive.
  await sql(page, `insert into public.submissions (id, organization_id, project_id, form_version_id, collected_at, answers)
    select gen_random_uuid(), organization_id, project_id, id, now(), '{"q1":"5"}' from public.form_versions, generate_series(1, 900) where form_id = $1::uuid`, [form.split('/').at(-1)!]);
  const all = await (await page.request.get(`${form}/data/file?kind=csv&which=all&separator=semicolon`)).text();
  const lines = all.trim().split('\r\n');
  expect(lines).toHaveLength(1051);
  expect(new Set(lines.map((line) => line.split(';')[0])).size).toBe(1051);
  await sql(page, 'update public.forms set archived_at = now() where id = $1::uuid', [form.split('/').at(-1)!]);
  await page.goto(`${form}/data`);
  await expect(page.getByText(t.import.archived)).toBeVisible();
  await expect(page.getByLabel(t.import.choose)).toHaveCount(0);
});
