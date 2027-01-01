import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { createOrganization, createProject, expectAccessible, joinOrganization, joinProject, messages, register, sql } from './helpers';

/** Made-up values for the last 30 whole months, in the test database only. One month is left out and one is a gap. */
async function addValues(page: Page, project: string, code: string) {
  await sql(page, `insert into climate.ingestion_runs (dataset_id, status, source_uri, payload_sha256, provider_version, software_version, finished_at)
    select id, 'succeeded', 'https://example.test', repeat('a', 64), 'v-test', 'test', now() from climate.datasets where $1 <> ''`, ['x']);
  await sql(page, `insert into climate.observations (indicator_id, dataset_id, area_id, period_start, period_end, methodology_id, ingestion_run_id, value, missing_reason, coverage, finality)
    select i.id, d.id, a.id, m::date, (m + interval '1 month - 1 day')::date, t.id, r.id,
      case when i.id = 'rainfall_percent' and extract(month from m) between 6 and 9 then null
           when i.id like 'rainfall%' then 40 - 3 * n % 37 else 25 + (case i.id when 'temperature_max' then 8 when 'temperature_min' then -8 else 0 end) + n % 12 end,
      case when i.id = 'rainfall_percent' and extract(month from m) between 6 and 9 then 'normal_too_low' end,
      case when i.id = 'rainfall' then 1 end, case when i.id like 'temperature%' and n <= 3 then 'preliminary' else 'final' end
    from public.sites s join climate.areas a on a.site_id = s.id
    cross join generate_series(1, 30) n cross join lateral (select date_trunc('month', now()) - n * interval '1 month' as m) months
    cross join climate.indicators i
    join climate.datasets d on d.source_id = case when i.id like 'rainfall%' then 'chirps' else 'nasa_power' end
    join lateral (select id from climate.ingestion_runs where dataset_id = d.id limit 1) r on true
    join climate.methodologies t on t.code = case i.id when 'rainfall' then 'rain_area_mean' when 'rainfall_normal' then 'rain_normal_1991_2020'
      when 'rainfall_percent' then 'rain_percent_1991_2020' else 'cell_month_mean' end
    where s.project_id = $1::uuid and s.code = $2 and not (i.id like 'rainfall%' and n = 5)`, [project.split('/').at(-1)!, code]);
}
const addSite = (page: Page, project: string, code: string, name: string, sensitivity = 'normal') =>
  sql(page, `insert into public.sites (organization_id, project_id, code, name, geom, location_sensitivity)
    select organization_id, id, $2, $3, extensions.st_geomfromtext('POINT(45.28 31.31)', 4326), $4 from public.projects where id = $1::uuid`, [project.split('/').at(-1)!, code, name, sensitivity]);

for (const locale of ['ar', 'en'] as const) {
  const t = messages[locale].climate;

  test(`${locale}: climate values come with their source, as charts, a table and a file`, async ({ page }, info) => {
    test.setTimeout(120_000);
    await register(page, locale);
    const slug = await createOrganization(page, 'Green Tigris', locale);
    const project = await createProject(page, slug, 'C-1', 'Marshes', locale);
    await page.getByRole('link', { name: t.show }).click();
    await expect(page.getByText(t.noSites)).toBeVisible();
    await addSite(page, project, 'W-1', 'Well one');
    await page.reload();
    await expect(page.getByText(t.none)).toBeVisible();
    await expect(page.locator('main svg')).toHaveCount(0); // nothing is drawn without values

    await addValues(page, project, 'W-1');
    await page.reload();
    await expect(page.getByText(t.review)).toBeVisible();
    await expect(page.locator('main svg')).toHaveCount(2);
    for (const width of [360, 1100]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await expectAccessible(page);
        await page.screenshot({ path: info.outputPath(`${locale}-${width}-${colorScheme}.png`), fullPage: true });
      }
    }
    const first = page.locator('details').first();
    await first.locator('summary').click();
    for (const part of ['CHIRPS v3', '0.05°', 'https://doi.org/10.15780/G2JQ0P', 'CC BY 4.0', t.kindsText.estimated]) await expect(first).toContainText(part);
    await expect(page.getByText(t.finality.preliminary).first()).toBeVisible();

    const table = page.locator('details').filter({ has: page.locator('table') }).first();
    await table.locator('summary').click();
    await expect(table.locator('tbody tr')).toHaveCount(24);
    await expect(table.locator('tbody tr').nth(4)).toContainText(t.gap); // the month that is missing keeps its row
    await expect(table.locator('tbody tr').nth(4)).not.toContainText(/\b0\b/);
    await page.locator('select[name=span]').selectOption('60');
    await page.getByRole('button', { name: t.apply, exact: true }).click();
    await expect(page).toHaveURL(/span=60/);

    const waiting = page.waitForEvent('download');
    await page.getByRole('button', { name: t.export.csv, exact: true }).click();
    const text = readFileSync(await (await waiting).path(), 'utf8');
    const lines = text.trim().split('\r\n');
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(lines).toHaveLength(1 + 30 * 6 - 3);
    for (const line of lines.slice(1)) expect(line).toMatch(/CHIRPS v3|NASA POWER/);
    expect(lines.filter((line) => line.includes(t.gaps.normal_too_low)).length).toBeGreaterThan(0);
  });
}

test('a viewer sees neither a restricted site nor its climate, and strangers see nothing', async ({ page, browser }) => {
  await register(page);
  const slug = await createOrganization(page, 'منظمة المناخ');
  const project = await createProject(page, slug, 'C-2', 'مشروع المناخ');
  await addSite(page, project, 'OPEN', 'موقع عام');
  await addSite(page, project, 'SECRET', 'ملجأ', 'restricted');
  await addValues(page, project, 'SECRET');
  await page.goto(`${project}/climate`);
  await page.locator('select[name=site]').selectOption({ label: 'SECRET · ملجأ' });
  await page.getByRole('button', { name: messages.ar.climate.apply, exact: true }).click();
  await expect(page.locator('main svg')).toHaveCount(2);
  const secret = new URL(page.url()).searchParams.get('site')!;

  const viewer = await (await browser.newContext()).newPage();
  const { email } = await register(viewer);
  await viewer.goto(`${project}/climate`);
  await expect(viewer.getByRole('heading', { level: 1 })).toHaveText(messages.ar.notFound.title);
  await joinOrganization(page, slug, email, 'guest');
  await joinProject(page, project, email, 'viewer');
  await viewer.goto(`${project}/climate?site=${secret}`);
  await expect(viewer.getByText(messages.ar.climate.none)).toBeVisible(); // falls back to the open site, which has no values
  expect(await viewer.content()).not.toContain('SECRET');
  expect((await viewer.request.get(`${project}/climate/file?site=${secret}`)).status()).toBe(404);
});
