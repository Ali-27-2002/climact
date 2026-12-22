import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const languages = [
  { locale: 'ar', dir: 'rtl' },
  { locale: 'en', dir: 'ltr' },
];

test('the bare address opens Arabic, even in an English browser', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/ar$/);
});

for (const { locale, dir } of languages) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`home ${locale} ${colorScheme}: direction, phone width, accessibility`, async ({ page }, info) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto(`/${locale}`);
      await expect(page.locator('html')).toHaveAttribute('dir', dir);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => [...document.fonts].some((f) => f.status === 'loaded'))).toBe(true);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(violations).toEqual([]);
      await page.screenshot({ path: info.outputPath(`${locale}-${colorScheme}.png`), fullPage: true });
    });
  }

  test(`unknown address in ${locale}: translated 404`, async ({ page }) => {
    const response = await page.goto(`/${locale}/does-not-exist`);
    expect(response?.status()).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('dir', dir);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
}

test('switching language keeps the page', async ({ page }) => {
  await page.goto('/ar');
  await page.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

test('security headers are sent', async ({ request }) => {
  const headers = (await request.get('/ar')).headers();
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-powered-by']).toBeUndefined();
});
