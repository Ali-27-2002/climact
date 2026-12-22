import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { createOrganization, createProject, joinOrganization, messages, register, sql } from './helpers';

const field = (page: Page, name: string) => page.locator(`#${name}`);
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const card = (page: Page, text: string) => page.locator('main li').filter({ hasText: text });

/** Tests do not depend on the outside map service. */
const emptyBaseMap = (page: Page) =>
  page.context().route('https://tiles.openfreemap.org/**', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { version: 8, sources: {}, layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#e8eeec' } }] },
    }),
  );
const mapReady = (page: Page, state = 'ready') => expect(page.locator('[data-state]')).toHaveAttribute('data-state', state);

for (const locale of ['ar', 'en'] as const) {
  const t = messages[locale].sites;

  test(`${locale}: add a point and an area on the map, change one, and archive it`, async ({ page }, info) => {
    test.setTimeout(120_000);
    await emptyBaseMap(page);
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
    const project = await createProject(page, slug, 'M-1', 'Marshes', locale);
    await page.getByRole('link', { name: t.open }).click();
    await expect(page.getByText(t.none)).toBeVisible();
    await page.getByRole('link', { name: t.create.title }).click();
    await mapReady(page);

    // Nothing chosen yet: the reasons are shown, what was typed is kept.
    await field(page, 'name').fill('Well one');
    await page.getByLabel(t.restricted).check();
    await page.getByRole('button', { name: t.create.submit }).click();
    await expect(page.getByText(t.invalid.code)).toBeVisible();
    await expect(page.getByText(t.shapes.missing)).toBeVisible();
    await expect(field(page, 'name')).toHaveValue('Well one');
    await expect(page.getByLabel(t.restricted)).toBeChecked();
    await check('new');

    // A press on the map fills in the coordinates.
    await field(page, 'code').fill('W-1');
    await page.locator('[data-state] canvas').click();
    await expect(field(page, 'latitude')).toHaveValue(/^3[23]\.\d+$/); // the map starts with Iraq in view
    await expect(field(page, 'longitude')).toHaveValue(/^4[34]\.\d+$/);
    await field(page, 'latitude').fill('٣٣٫٣١٥٢');
    await field(page, 'longitude').fill('44.3661');
    await page.getByRole('button', { name: t.create.submit }).click();
    await expect(card(page, 'W-1')).toContainText('33.3152, 44.3661');
    await expect(card(page, 'W-1')).toContainText(t.restricted);

    // An area: corners by pressing and by typing.
    await page.getByRole('link', { name: t.create.title }).click();
    await mapReady(page);
    await field(page, 'code').fill('A-1');
    await field(page, 'name').fill('Field one');
    await page.getByLabel(t.modes.area, { exact: true }).check();
    const corners = (count: number) => expect(page.getByText(t.corners.replace('{count}', String(count)))).toBeVisible();
    const canvas = page.locator('[data-state] canvas');
    for (const [n, position] of [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }].entries()) {
      await canvas.click({ position });
      await corners(n + 1);
    }
    await page.getByRole('button', { name: t.undo }).click();
    await corners(2);
    await field(page, 'latitude').fill('30.5');
    await field(page, 'longitude').fill('47.8');
    await page.getByRole('button', { name: t.addCorner }).click();
    await corners(3);
    await page.getByRole('button', { name: t.create.submit }).click();
    await expect(card(page, 'A-1')).toContainText(t.kinds.Polygon);
    await mapReady(page);
    await check('list');

    // Move the point, then archive it.
    await card(page, 'W-1').getByRole('link').click();
    await expect(field(page, 'longitude')).toHaveValue('44.3661');
    await field(page, 'longitude').fill('44.4');
    await page.getByRole('button', { name: t.edit.submit }).click();
    await expect(page.getByText(t.saved)).toBeVisible();
    await page.getByRole('button', { name: t.archive }).click();
    await expect(page.getByText(t.archived.replace('{count}', '1'))).toBeVisible();
    await expect(page.getByText('33.3152, 44.4')).toBeHidden();

    await page.goto(`/${locale}/o/${slug}/log`);
    const e = messages[locale].audit.events;
    await expect(page.locator('main ol > li p:first-child')).toHaveText([
      e.siteArchived, e.siteMoved, e.siteCreated, e.siteCreated, e.projectCreated, e.joined, e.orgCreated,
    ]);
    await expect(page.locator('main ol > li').first()).toContainText('W-1 · Well one');
    await expect(page.locator('main')).not.toContainText('44.3661'); // the log holds no coordinates
    await expect(page.locator('main')).not.toContainText('redacted');
    expect(project).toContain('/projects/');
  });
}

test('a file is read, and a wrong one is refused with the reason', async ({ page }) => {
  const t = messages.ar.sites;
  await emptyBaseMap(page);
  await register(page);
  const slug = await createOrganization(page, 'منظمة الملفات');
  const project = await createProject(page, slug, 'F-1', 'مشروع الملفات');
  await page.goto(`${project}/sites/new`);
  await field(page, 'code').fill('X-1');
  await field(page, 'name').fill('حقل');
  await page.getByLabel(t.modes.file, { exact: true }).check();
  const choose = (value: unknown) =>
    field(page, 'shape-file').setInputFiles({ name: 'site.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(JSON.stringify(value)) });

  await choose({ type: 'LineString', coordinates: [[44, 33], [45, 34]] });
  await expect(page.getByText(t.shapes.kind)).toBeVisible();
  await choose({ type: 'Point', coordinates: [441234, 3687654] });
  await expect(page.getByText(t.shapes.range)).toBeVisible();
  // Only the database can tell that this outline crosses itself.
  await choose({ type: 'Polygon', coordinates: [[[44, 33], [45, 34], [45, 33], [44, 34], [44, 33]]] });
  await page.getByRole('button', { name: t.create.submit }).click();
  await expect(page.getByText(t.shapes.crosses)).toBeVisible();
  await expect(field(page, 'code')).toHaveValue('X-1');
  await choose({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[44, 33], [45, 33], [45, 34], [44, 33]]] } }] });
  await expect(page.getByRole('status')).toHaveText(t.kinds.Polygon);
  await expect(page.getByText(t.shapes.crosses)).toHaveCount(0); // that was about the other file
  await page.getByRole('button', { name: t.create.submit }).click();
  await expect(card(page, 'X-1')).toBeVisible();

  await page.goto(`${project}/sites/new`);
  await field(page, 'code').fill('X-1');
  await field(page, 'name').fill('آخر');
  await field(page, 'latitude').fill('33');
  await field(page, 'longitude').fill('44');
  await page.getByRole('button', { name: t.create.submit }).click();
  await expect(page.getByText(t.problems.codeTaken)).toBeVisible();
});

test('viewers see no trace of a restricted site, and cannot change any', async ({ page, browser }) => {
  const t = messages.ar.sites;
  await emptyBaseMap(page);
  await register(page);
  const slug = await createOrganization(page, 'منظمة المواقع');
  const project = await createProject(page, slug, 'S-1', 'مشروع المواقع');
  for (const [code, name, restricted] of [['OPEN', 'موقع عام', false], ['SECRET', 'ملجأ', true]] as const) {
    await page.goto(`${project}/sites/new`);
    await field(page, 'code').fill(code);
    await field(page, 'name').fill(name);
    await field(page, 'latitude').fill('33.1');
    await field(page, 'longitude').fill('44.1');
    if (restricted) await page.getByLabel(t.restricted).check();
    await page.getByRole('button', { name: t.create.submit }).click();
    await expect(card(page, code)).toBeVisible();
  }
  const secret = (await card(page, 'SECRET').getByRole('link').getAttribute('href'))!;
  const open = (await card(page, 'OPEN').getByRole('link').getAttribute('href'))!;

  const viewer = await (await browser.newContext()).newPage();
  await emptyBaseMap(viewer);
  const { email } = await register(viewer);
  await joinOrganization(page, slug, email, 'guest');
  await sql(
    page,
    `insert into public.project_members (organization_id, project_id, user_id, role)
     select p.organization_id, p.id, u.id, 'viewer' from public.projects p, auth.users u where p.id = $1::uuid and u.email = $2`,
    [project.split('/').at(-1)!, email],
  );
  await viewer.goto(`${project}/sites`);
  await expect(card(viewer, 'OPEN')).toBeVisible();
  await expect(viewer.getByRole('link', { name: t.create.title })).toHaveCount(0);
  expect(await viewer.content()).not.toContain('SECRET'); // also not in the data sent to the browser
  for (const closed of [secret, open, `${project}/sites/new`]) {
    await viewer.goto(closed);
    await expect(title(viewer)).toHaveText(messages.ar.notFound.title);
  }
});

test('without the map service, sites can still be added', async ({ page }) => {
  const t = messages.ar.sites;
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort());
  await register(page);
  const slug = await createOrganization(page, 'منظمة بلا خريطة');
  await page.goto(`${await createProject(page, slug, 'N-1', 'مشروع')}/sites/new`);
  await mapReady(page, 'plain');
  await expect(page.getByText(t.map.plain)).toBeVisible();
  await page.locator('[data-state] canvas').click();
  await expect(field(page, 'latitude')).not.toHaveValue('');
});
