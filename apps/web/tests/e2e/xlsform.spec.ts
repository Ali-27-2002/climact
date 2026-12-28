import { crc32, deflateRawSync } from 'node:zlib';
import { expect, type Page, test } from '@playwright/test';
import { createOrganization, createProject, expectAccessible, joinOrganization, joinProject, messages, register, sql } from './helpers';

const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** A workbook as Excel writes it: shared texts, packed, one file per sheet. */
function workbook(sheets: Record<string, string[][]>) {
  const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const links = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const names = Object.keys(sheets);
  const texts: string[] = [];
  const safe = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const cell = (text: string, row: number, column: number) => {
    const place = `${String.fromCharCode(65 + column)}${row + 1}`;
    if (!text) return '';
    if (/^\d+$/.test(text)) return `<c r="${place}"><v>${text}</v></c>`;
    return `<c r="${place}" t="s"><v>${texts.push(text) - 1}</v></c>`;
  };
  const pages = names.map((name, index) => [
    `xl/worksheets/sheet${index + 1}.xml`,
    `<worksheet ${main}><sheetData>${sheets[name]!.map((row, r) => `<row r="${r + 1}">${row.map((text, c) => cell(text, r, c)).join('')}</row>`).join('')}</sheetData></worksheet>`,
  ]);
  return zip([
    ['xl/workbook.xml', `<workbook ${main} xmlns:r="${links}"><sheets>${names.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`],
    ...pages,
    ['xl/sharedStrings.xml', `<sst ${main}>${texts.map((text) => `<si><r><t>${safe(text.slice(0, 1))}</t></r><r><t xml:space="preserve">${safe(text.slice(1))}</t></r></si>`).join('')}</sst>`],
  ] as [string, string][]);
}
function zip(files: [string, string][]) {
  const [bodies, list]: [Buffer[], Buffer[]] = [[], []];
  let at = 0;
  for (const [name, text] of files) {
    const [title, plain] = [Buffer.from(name), Buffer.from(text)];
    const data = deflateRawSync(plain);
    const facts = Buffer.alloc(26);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(8, 4);
    facts.writeUInt32LE(crc32(plain), 10);
    facts.writeUInt32LE(data.length, 14);
    facts.writeUInt32LE(plain.length, 18);
    facts.writeUInt16LE(title.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(at, 10);
    const body = Buffer.concat([Buffer.from('PK\x03\x04'), facts, title, data]);
    list.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), facts, place, title);
    bodies.push(body);
    at += body.length;
  }
  const index = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...bodies, index, end]);
}
const xlsx = (name: string, sheets: Record<string, string[][]>) => ({ name, mimeType: type, buffer: workbook(sheets) });
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const wells = {
  survey: [
    ['type', 'name', 'label::Arabic (ar)', 'label::English (en)', 'label::Kurdish (ku)', 'required', 'relevant', 'constraint'],
    ['start', 'start'],
    ['select_one src', 'source', 'مصدر الماء', 'Water source', 'سەرچاوە', 'yes'],
    ['decimal', 'ph', 'الحموضة', 'Acidity', '', 'yes', "${source} = '2'", '. >= 0 and . <= 14'],
    ['geoshape', 'field', 'حدود الحقل', 'Field & border'],
    ['text', 'owner', 'اسم المالك', 'Owner', '', 'yes', 'string-length(${source}) > 0'],
  ],
  choices: [['list_name', 'name', 'label::Arabic (ar)', 'label::English (en)'], ['src', '1', 'نهر', 'River'], ['src', '2', 'بئر', 'Well']],
  settings: [['form_title'], ['Wells <2025>']],
};

for (const locale of ['ar', 'en'] as const)
  test(`${locale}: a form comes in from an XLSForm and is published`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const t = messages[locale].xlsform;
    const f = messages[locale].forms;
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
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`${project}/forms`);
    await page.getByRole('link', { name: t.title }).click();
    await expect(title(page)).toHaveText(t.title);
    await expect(page).toHaveTitle(new RegExp(`^${t.title.replace(/[()]/g, '\\$&')}`));

    const choose = page.getByLabel(t.choose);
    const alert = page.locator('main').getByRole('alert');
    await choose.setInputFiles({ name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x') });
    await expect(alert).toHaveText(t.fileProblems.old);
    await choose.setInputFiles({ name: 'broken.xlsx', mimeType: type, buffer: workbook(wells).subarray(0, 900) });
    await expect(alert).toHaveText(t.fileProblems.unreadable);
    await choose.setInputFiles(xlsx('table.xlsx', { Sheet1: [['a', 'b']] }));
    await expect(alert).toHaveText(t.fileProblems.noSurvey);

    await choose.setInputFiles(xlsx('wells.xlsx', wells));
    await expect(page.getByText(t.found.replace('{count}', '3'))).toBeVisible();
    await expect(page.locator('main')).toContainText('حدود الحقل (geoshape)');
    await expect(page.locator('main')).toContainText(t.notes.condition);
    await expect(page.locator('main')).toContainText('Kurdish (ku)');
    await expect(page.getByText(t.personal)).toBeVisible();
    await expect(page.locator('#name')).toHaveValue('Wells <2025>');
    await page.locator('summary').click();
    await check('found');
    await page.locator('#name').fill('W');
    await page.getByRole('button', { name: t.create }).click();
    await expect(page.getByText(f.invalid.name)).toBeVisible();
    await page.locator('#name').fill('Wells 2025');
    await page.getByRole('button', { name: t.create }).click();
    await expect(page.getByText(t.done)).toBeVisible();
    await expect(page.locator('main')).toContainText('حدود الحقل (geoshape)'); // still there to work from
    await check('done');

    const [builder] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: t.open }).click()]);
    await expect(title(builder)).toHaveText(f.editTitle);
    await expect(builder.locator('summary', { hasText: locale === 'ar' ? 'الحموضة' : 'Acidity' })).toContainText(f.conditional);
    // A page that has just opened does not react to clicks yet.
    await expect(async () => {
      await builder.getByRole('button', { name: f.preview }).click();
      await expect(builder.getByRole('button', { name: f.hidePreview })).toBeVisible({ timeout: 1000 });
    }).toPass();
    await builder.getByRole('button', { name: f.publish, exact: true }).click();
    await expect(title(builder)).toHaveText(f.title);
    await expect(builder.locator('main li')).toHaveCount(1);
    await builder.getByRole('link', { name: messages[locale].submissions.fill }).click();
    await builder.getByLabel(locale === 'ar' ? 'بئر' : 'Well').check();
    await expect(builder.getByLabel(locale === 'ar' ? 'الحموضة' : 'Acidity')).toBeVisible();
  });

test('only builders of forms import them, and a failed attempt leaves one form', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const t = messages.ar.xlsform;
  await register(page);
  const slug = await createOrganization(page, 'منظمة الاستيراد');
  const project = await createProject(page, slug, 'X-1', 'مشروع الاستيراد');
  const other = await (await browser.newContext()).newPage();
  const { email } = await register(other);
  await joinOrganization(page, slug, email);
  await joinProject(page, project, email, 'collector');
  await other.goto(`${project}/forms`);
  await expect(title(other)).toHaveText(messages.ar.forms.title);
  await expect(other.getByRole('link', { name: t.title })).toHaveCount(0);
  await other.goto(`${project}/forms/import`);
  await expect(title(other)).toHaveText(messages.ar.notFound.title);

  await page.goto(`${project}/forms/import`);
  await page.getByLabel(t.choose).setInputFiles(xlsx('آبار.xlsx', { ...wells, settings: [] }));
  await expect(page.locator('#name')).toHaveValue('آبار');
  await expect(page.locator('#name_ar')).toHaveValue('آبار');
  await page.route('**/forms/import', (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
  await page.getByRole('button', { name: t.create }).click();
  await expect(page.getByText(t.problems.interrupted)).toBeVisible();
  await page.unroute('**/forms/import');

  // The form is made, but its questions cannot be saved: the next attempt goes on with the same form.
  await sql(page, "create function public.no_questions() returns trigger language plpgsql as 'begin raise exception ''broken''; end'", []);
  await sql(page, `create trigger no_questions before insert on public.form_versions for each row when (new.project_id = '${project.split('/').at(-1)}') execute function public.no_questions()`, []);
  try {
    await page.getByRole('button', { name: t.create }).click();
    await expect(page.getByText(t.problems.unavailable)).toBeVisible();
  } finally {
    await sql(page, 'drop function public.no_questions cascade', []);
  }
  await page.getByRole('button', { name: t.create }).click();
  await expect(page.getByText(t.done)).toBeVisible();
  await page.goto(`${project}/forms`);
  await expect(page.locator('main li')).toHaveCount(1);
});
