import { randomUUID } from 'node:crypto';
import type { Question } from '@climact/forms';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { createOrganization, createProject, expectAccessible, joinOrganization, joinProject, messages, register, sql } from './helpers';

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const q = (key: string, type: Question['type'], text: string, part: Partial<Question> = {}): Question => ({
  key, type, label: { ar: text, en: '' }, required: false, personal: false, min: '', max: '', options: [], showIf: null, ...part,
});
const questions = [
  q('q1', 'single', 'Source', { required: true, options: ['River', 'Well'].map((ar, n) => ({ key: `o${n + 2}`, label: { ar, en: '' } })) }),
  q('q4', 'number', 'Acidity', { required: true, min: '0', max: '14' }),
  q('q5', 'text', 'Owner', { personal: true, showIf: { question: 'q1', operator: 'is', value: 'o3' } }),
  q('q6', 'location', 'Place', { required: true }),
  q('q7', 'photo', 'Pictures', { required: true }),
];
/** Publishes a form directly; building one has its own test. Returns the form's path. */
async function publish(page: Page, project: string, version = 1, form: string = randomUUID(), asked = questions) {
  const id = project.split('/').at(-1)!;
  if (version === 1)
    await sql(page, "insert into public.forms (id, organization_id, project_id, name) select $1::uuid, organization_id, id, 'Water quality' from public.projects where id = $2::uuid", [form, id]);
  await sql(
    page,
    `insert into public.form_versions (organization_id, project_id, form_id, version, definition, name, published_at)
     select organization_id, id, $1::uuid, $3::int, $4::jsonb, 'Water quality', now() from public.projects where id = $2::uuid`,
    [form, id, String(version), JSON.stringify({ next: 20, questions: asked })],
  );
  return `${project}/forms/${form}`;
}
/** A real picture, wider than what is sent, made by the browser. */
const picture = async (page: Page, colour: string) =>
  Buffer.from(
    (await page.evaluate((fill) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 3000, height: 1500 });
      const context = canvas.getContext('2d')!;
      context.fillStyle = fill;
      context.fillRect(0, 0, 3000, 1500);
      return canvas.toDataURL('image/png').split(',')[1]!;
    }, colour)),
    'base64',
  );
const addPictures = async (page: Page, colours: string[]) =>
  page.getByLabel('Pictures', { exact: true }).setInputFiles(
    await Promise.all(colours.map(async (colour) => ({ name: `${colour}.png`, mimeType: 'image/png', buffer: await picture(page, colour) }))),
  );
const stand = async (context: BrowserContext) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 33.3123456, longitude: 44.3654321, accuracy: 7.4 });
};

for (const locale of ['ar', 'en'] as const) {
  const t = messages[locale].submissions;
  const f = messages[locale].forms;

  test(`${locale}: fill in a form with a place and photos, send it and read it`, async ({ page, context }, info) => {
    test.setTimeout(120_000);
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
    const send = page.getByRole('button', { name: t.send });
    await register(page, locale);
    const slug = await createOrganization(page, 'Green Tigris', locale);
    const project = await createProject(page, slug, 'M-1', 'Marshes', locale);
    await sql(
      page,
      `insert into public.sites (organization_id, project_id, code, name, geom)
       select organization_id, id, 'S1', 'North marsh', extensions.st_geomfromtext('POINT(47 31)', 4326) from public.projects where id = $1::uuid`,
      [project.split('/').at(-1)!],
    );
    await publish(page, project);
    await page.goto(`${project}/forms`);
    await page.getByRole('link', { name: t.fill }).click();
    await expect(title(page)).toHaveText('Water quality');

    await send.click();
    await expect(page.getByText(f.answer.required)).toHaveCount(4);
    await page.getByLabel(t.site).selectOption({ label: 'S1 · North marsh' });
    await page.getByLabel('Well').check();
    await page.getByLabel('Owner').fill('Umm Ali');
    await page.getByLabel('Acidity').fill('٧٫١٠');
    await page.getByLabel(f.place.latitude).fill('95');
    await expect(page.getByText(f.answer.place)).toBeVisible();
    await page.getByRole('button', { name: f.place.locate }).click(); // not allowed yet
    await expect(page.getByText(f.place.refused)).toBeVisible();
    await stand(context);
    await page.getByRole('button', { name: f.place.locate }).click();
    await expect(page.getByLabel(f.place.latitude)).toHaveValue('33.312346');
    await expect(page.getByText(f.place.measured.replace('{metres}', '8'))).toBeVisible();

    const input = page.getByLabel('Pictures', { exact: true });
    await input.setInputFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('no picture') });
    await expect(page.getByText(f.photos.unreadable)).toBeVisible();
    await addPictures(page, ['red', 'green', 'blue']);
    const pictures = page.locator('main form img');
    await expect(pictures).toHaveCount(3);
    await page.getByRole('button', { name: f.photos.remove }).last().click();
    await expect(pictures).toHaveCount(2);
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
    await check('fill');

    await send.click();
    await expect(page.getByText(t.sent)).toBeVisible();
    await check('sent');
    await page.getByRole('link', { name: t.open }).click();
    await expect(title(page)).toHaveText('Water quality');
    const main = page.locator('main');
    for (const text of ['سارة أحمد', 'S1 · North marsh', 'Well', 'Umm Ali', f.personal, '7.10', '33.312346, 44.365432', f.place.measured.replace('{metres}', '8')])
      await expect(main).toContainText(text);
    await expect(main).not.toContainText(t.doubtful);
    const shown = page.locator('main dd img');
    await expect(shown).toHaveCount(2);
    for (const image of await shown.all()) {
      await image.scrollIntoViewIfNeeded();
      // Made smaller before it was sent.
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight].join())).toBe('2048,1024');
    }
    await check('answers');
    await page.getByRole('link', { name: t.title }).click();
    await expect(page.locator('main li')).toHaveCount(1);
    await expect(page.locator('main li')).toContainText('North marsh');
    await check('list');
  });
}

test('a lost connection loses nothing and stores nothing twice', async ({ page, context }) => {
  test.setTimeout(120_000);
  const t = messages.ar.submissions;
  const f = messages.ar.forms;
  await stand(context);
  await register(page);
  const slug = await createOrganization(page, 'منظمة الاتصال');
  const project = await createProject(page, slug, 'C-1', 'مشروع الاتصال');
  const form = await publish(page, project);
  await page.goto(`${form}/fill`);
  const fill = async (acidity: string) => {
    await page.getByLabel('River').check();
    await page.getByLabel('Acidity').fill(acidity);
    await page.getByRole('button', { name: f.place.locate }).click();
    await expect(page.getByLabel(f.place.latitude)).not.toHaveValue('');
    await addPictures(page, ['red', 'green']);
    await expect(page.locator('main form img')).toHaveCount(2);
  };
  const send = page.getByRole('button', { name: t.send });
  await fill('6');

  // The answers arrive, but the page does not hear of it.
  let lost = 0;
  await page.route('**/fill', async (route) => {
    if (route.request().method() !== 'POST' || lost) return route.fallback();
    lost++;
    await route.fetch();
    await route.abort();
  });
  await send.click();
  await expect(page.getByText(t.problems.interrupted)).toBeVisible();
  await expect(page.getByLabel('Acidity')).toHaveValue('6');

  // The first photo cannot be sent, the second can.
  let refused = 0;
  await page.route('**/storage/v1/object/upload/sign/**', (route) => (route.request().method() === 'PUT' && !refused++ ? route.abort() : route.fallback()));
  await send.click();
  await expect(page.getByText(t.answersSent)).toBeVisible();
  await expect(page.getByText(t.photoProblems.interrupted)).toBeVisible();
  await page.getByRole('button', { name: t.photosAgain }).click();
  await expect(page.getByText(t.sent)).toBeVisible();

  // Changed after an attempt that had arrived: the stored answers stay, and that is said.
  await page.getByRole('button', { name: t.fillAgain }).click();
  await expect(page.getByLabel('Acidity')).toHaveValue('');
  await fill('7');
  lost = 0;
  await send.click();
  await expect(page.getByText(t.problems.interrupted)).toBeVisible();
  await page.getByLabel('Acidity').fill('8');
  await send.click();
  await expect(page.getByText(t.problems.sentBefore)).toBeVisible();
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('alert').getByRole('link', { name: t.open }).click();

  // Its photos never came; they can still be sent from there.
  await expect(page.getByText(t.photoMissing.replace('{number}', '1'))).toBeVisible();
  await expect(page.locator('main')).toContainText('7');
  await page.getByLabel(t.late.replace('{number}', '1')).setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: await picture(page, 'red') });
  await expect(page.locator('main dd img')).toHaveCount(1);
  await expect(page.getByText(t.photoMissing.replace('{number}', '2'))).toBeVisible();
  await page.goto(`${project}/submissions`);
  await expect(page.locator('main li')).toHaveCount(2);
});

test('collectors read their own answers, staff read all, others none', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const t = messages.ar.submissions;
  const missing = messages.ar.notFound.title;
  await register(page);
  const slug = await createOrganization(page, 'منظمة الأجوبة');
  const project = await createProject(page, slug, 'A-1', 'مشروع الأجوبة');
  const asked = questions.slice(0, 2);
  const form = await publish(page, project, 1, undefined, asked);
  const person = async (role?: string) => {
    const own = await (await browser.newContext()).newPage();
    const { email } = await register(own);
    if (role) {
      await joinOrganization(page, slug, email);
      await joinProject(page, project, email, role);
    }
    return own;
  };
  const collector = await person('collector');
  const other = await person('collector');
  const viewer = await person('viewer');
  const outsider = await person();

  const answer = async (who: Page, acidity: string) => {
    await who.getByLabel('River').check();
    await who.getByLabel('Acidity').fill(acidity);
    await who.getByRole('button', { name: t.send }).click();
    await expect(who.getByText(t.sent)).toBeVisible();
  };
  await collector.goto(`${project}/forms`);
  await collector.getByRole('link', { name: t.fill }).click();
  // A newer version is published while the form is being filled in: the answers keep the questions that were asked.
  await expect(collector.getByLabel('Acidity')).toBeVisible();
  await publish(page, project, 2, form.split('/').at(-1), [asked[0]!, { ...asked[1]!, label: { ar: 'pH value', en: '' } }]);
  await answer(collector, '6.5');
  await collector.getByRole('link', { name: t.open }).click();
  await expect(collector.getByText('Acidity')).toBeVisible();
  const own = collector.url();
  await collector.goto(`${form}/fill`);
  await expect(collector.getByLabel('pH value')).toBeVisible();

  await other.goto(`${project}/submissions`);
  await expect(other.getByText(t.none)).toBeVisible();
  await page.goto(`${project}/submissions`);
  await expect(page.locator('main li')).toHaveCount(1);
  await page.goto(own);
  await expect(page.getByText('6.5')).toBeVisible();
  for (const [who, closed] of [
    [other, own], [viewer, own], [viewer, `${project}/submissions`], [viewer, `${form}/fill`], [outsider, own], [outsider, `${form}/fill`],
  ] as const) {
    await who.goto(closed);
    await expect(title(who)).toHaveText(missing);
  }

  // Archived while someone is filling it in: the answers still count. Afterwards nobody can begin.
  await collector.goto(`${form}/fill`);
  await expect(collector.getByLabel('pH value')).toBeVisible();
  await sql(page, 'update public.forms set archived_at = now() where id = $1::uuid', [form.split('/').at(-1)!]);
  await collector.getByLabel('River').check();
  await collector.getByLabel('pH value').fill('7');
  await collector.getByRole('button', { name: t.send }).click();
  await expect(collector.getByText(t.sent)).toBeVisible();
  await collector.goto(`${project}/submissions`);
  await expect(collector.locator('main li')).toHaveCount(2);
  await collector.goto(`${form}/fill`);
  await expect(title(collector)).toHaveText(missing);
});
