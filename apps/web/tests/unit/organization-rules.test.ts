import { expect, it } from 'vitest';
import { settingsSchema, slugFor } from '../../src/lib/organization-rules';

it('builds an address the database accepts from any name', () => {
  const allowed = /^[a-z0-9](-?[a-z0-9])*$/; // the check on organizations.slug
  expect(slugFor('Green Tigris', 'a1b2c3')).toBe('green-tigris-a1b2c3');
  expect(slugFor('دجلة الخضراء', 'a1b2c3')).toBe('org-a1b2c3');
  for (const name of ['--', 'É tude!!', 'a'.repeat(39) + ' b' + 'c'.repeat(100), '٣ أنهار / 3 rivers']) {
    expect(slugFor(name, 'a1b2c3')).toMatch(allowed);
    expect(slugFor(name, 'a1b2c3').length).toBeLessThanOrEqual(60);
  }
});

it('stores empty optional fields as nothing, and only web addresses as website', () => {
  const base = { name: 'Org', kind: 'ngo', country_code: 'IQ', name_ar: ' ', website: '', description: '' };
  expect(settingsSchema.parse(base)).toMatchObject({ name_ar: null, website: null, description: null });
  for (const website of ['javascript:alert(1)', 'example.org', 'ftp://example.org'])
    expect(settingsSchema.safeParse({ ...base, website }).success).toBe(false);
});
