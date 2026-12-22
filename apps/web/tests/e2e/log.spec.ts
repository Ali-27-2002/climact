import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createOrganization, messages, register, sql } from './helpers';

for (const locale of ['ar', 'en'] as const) {
  test(`${locale}: the log tells who changed what, also about people who left`, async ({ page, browser }, info) => {
    test.setTimeout(60_000);
    const t = messages[locale].audit;
    const org = messages[locale].organizations;
    const members = messages[locale].members;
    await page.setViewportSize({ width: 360, height: 740 });
    const owner = await register(page, locale);
    const slug = await createOrganization(page, 'Green Tigris', locale);

    await page.goto(`/${locale}/o/${slug}/settings`);
    await page.getByLabel(org.fields.name, { exact: true }).fill('Blue Euphrates');
    await page.getByRole('button', { name: org.settings.submit }).click();
    await expect(page.getByRole('status')).toHaveText(org.saved);

    const other = await (await browser.newContext()).newPage();
    const person = await register(other, locale);
    await page.goto(`/${locale}/o/${slug}/members`);
    await page.getByLabel(members.email).fill(person.email);
    await page.getByRole('button', { name: members.createLink }).click();
    await other.goto(await page.getByRole('status').locator('code').innerText());
    await other.getByRole('button', { name: members.join }).click();
    await expect(other.getByRole('heading', { level: 1 })).toHaveText('Blue Euphrates');

    // An ordinary member is not offered the log, and cannot open it.
    await expect(other.getByRole('link', { name: t.title })).toHaveCount(0);
    await other.goto(`/${locale}/o/${slug}/log`);
    await expect(other.getByRole('heading', { level: 1 })).toHaveText(messages[locale].notFound.title);

    await page.reload();
    const theirs = page.getByRole('listitem').filter({ hasText: person.email });
    await theirs.getByRole('combobox').selectOption('admin');
    await theirs.getByRole('button', { name: members.saveRole }).click();
    await expect(theirs.locator('p').filter({ hasText: members.roles.admin })).toBeVisible();
    await theirs.getByText(members.remove, { exact: true }).click();
    await theirs.getByRole('button', { name: members.removeConfirm }).click();
    await expect(theirs).toHaveCount(0);

    await page.getByRole('link', { name: t.title }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.title);
    const entries = page.locator('main ol > li');
    const e = t.events;
    // Joining writes two entries in one step.
    await expect(entries.locator('p:first-child')).toHaveText([
      e.memberRemoved, e.memberChanged, e.inviteAccepted, e.joined, e.invited, e.orgChanged, e.joined, e.orgCreated,
    ]);
    for (const n of [0, 1]) {
      await expect(entries.nth(n)).toContainText(person.email); // about someone who is gone
      await expect(entries.nth(n)).toContainText(owner.email); // done by
    }
    await expect(entries.nth(1)).toContainText(members.roles.member);
    await expect(entries.nth(1)).toContainText(members.roles.admin);
    await expect(entries.nth(3)).toContainText(person.email);
    await expect(entries.nth(5)).toContainText('Green Tigris');
    await expect(entries.nth(5)).toContainText('Blue Euphrates');
    await expect(page.locator('main')).not.toContainText('[redacted]');

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(axe.violations).toEqual([]);
    await page.screenshot({ path: info.outputPath(`${locale}-log.png`), fullPage: true });
  });
}

test('a long log is read page by page, without entries of another organization', async ({ page }) => {
  const t = messages.ar.audit;
  await register(page);
  const slug = await createOrganization(page, 'منظمة السجل');
  // 60 changes by the system, each followed by one in some other organization.
  await sql(
    page,
    `insert into public.audit_log (organization_id, actor_kind, action, table_name, record_id, old_data, new_data)
     select case part when 1 then o.id else gen_random_uuid() end, 'system', 'update', 'organizations', o.id::text,
            jsonb_build_object('name', 'before'), jsonb_build_object('name', case part when 1 then 'change ' else 'foreign ' end || n)
     from public.organizations o, generate_series(1, 60) n, generate_series(1, 2) part where o.slug = $1 order by n, part`,
    [slug],
  );
  const entries = page.locator('main ol > li');
  await page.goto(`/ar/o/${slug}/log`);
  await expect(entries).toHaveCount(50);
  await expect(entries.first()).toContainText('change 60');
  await expect(entries.first()).toContainText(t.system);
  await expect(page.locator('main')).not.toContainText('foreign');
  await page.getByRole('link', { name: t.older }).click();
  await expect(entries).toHaveCount(12); // 10 changes, creation and joining
  await expect(entries.first()).toContainText('change 10');
  await expect(page.getByRole('link', { name: t.older })).toHaveCount(0);
  await page.getByRole('link', { name: t.newest }).click();
  await expect(entries).toHaveCount(50);
  await page.goto(`/ar/o/${slug}/log?before=x'--`);
  await expect(entries).toHaveCount(50);
});
