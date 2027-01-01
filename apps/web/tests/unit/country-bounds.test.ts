import { expect, it } from 'vitest';
import { countryBounds, readCountry } from '../../src/lib/country-bounds';
import { countries } from '../../src/lib/organization-rules';

it.each(countries)('%s has a view of its own, inside what the climate worker reads for the region', (code) => {
  const [west, south, east, north] = countryBounds[code];
  expect(west).toBeLessThan(east);
  expect(south).toBeLessThan(north);
  // The region "mena" in services/worker/climate/regions.py.
  expect([west > -18, south > -2, east < 64, north < 43]).toEqual([true, true, true, true]);
});
it('falls back to Iraq', () => expect(readCountry('XX')).toBe('IQ'));
