import { expect, it, test } from 'vitest';
import { boundsOf, readDegrees, readShape, shapeProblemOf } from '../../src/lib/site-rules';

const point = { type: 'Point', coordinates: [44.36, 33.31] };
const ring = [[44, 33], [45, 33], [45, 34], [44, 33]];
const read = (value: unknown) => readShape(JSON.stringify(value));

it('reads a point or an area, alone or as the only feature, without heights', () => {
  expect(read(point)).toEqual({ shape: point });
  expect(read({ type: 'Feature', properties: {}, geometry: point })).toEqual({ shape: point });
  expect(read({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: point }] })).toEqual({ shape: point });
  expect(read({ type: 'Point', coordinates: [44.36, 33.31, 35] })).toEqual({ shape: point });
  expect(read({ type: 'Polygon', coordinates: [ring] })).toEqual({ shape: { type: 'Polygon', coordinates: [ring] } });
  expect(read({ type: 'MultiPolygon', coordinates: [[ring]] })).toEqual({ shape: { type: 'MultiPolygon', coordinates: [[ring]] } });
  expect(readShape(`\uFEFF${JSON.stringify(point)}`)).toEqual({ shape: point }); // as some Windows programs save it
  expect(read({ ...point, crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } } })).toEqual({ shape: point });
});

test.each([
  ['missing', ''],
  ['missing', { type: 'FeatureCollection', features: [] }],
  ['notGeoJson', 'not json'],
  ['notGeoJson', 'null'],
  ['notGeoJson', [1, 2]],
  ['notGeoJson', { type: 'Feature', geometry: null }],
  ['several', { type: 'FeatureCollection', features: [{}, {}] }],
  ['kind', { type: 'LineString', coordinates: ring }],
  ['system', { ...point, crs: { properties: { name: 'urn:ogc:def:crs:EPSG::32638' } } }],
  ['numbers', { type: 'Point', coordinates: ['44', '33'] }],
  ['numbers', { type: 'Point' }],
  ['numbers', { type: 'Polygon', coordinates: [] }],
  ['range', { type: 'Point', coordinates: [33, 144] }],
  ['range', { type: 'Point', coordinates: [441234, 3687654] }],
  ['ring', { type: 'Polygon', coordinates: [[[44, 33], [45, 33], [45, 34]]] }],
  ['ring', { type: 'Polygon', coordinates: [[[44, 33], [45, 33], [44, 33]]] }],
  ['tooLarge', { type: 'Polygon', coordinates: [[...Array.from({ length: 5000 }, (_, i) => [i / 100, 1]), [0, 1]]] }],
])('explains the problem: %s', (problem, value) =>
  expect(readShape(typeof value === 'string' ? value : JSON.stringify(value))).toEqual({ problem }),
);

it('reads typed degrees in both kinds of digits, and nothing that is unclear', () => {
  expect(readDegrees('33.3152', 90)).toBe(33.3152);
  expect(readDegrees(' ٣٣٫٣١٥٢ ', 90)).toBe(33.3152);
  expect(readDegrees('-120', 180)).toBe(-120);
  for (const text of ['', '33,3', '91', '33° 18′', '1e1', 'N33']) expect(readDegrees(text, 90)).toBeNull();
});

it('finds the bounds, and the reason in a refusal of the database', () => {
  expect(boundsOf([])).toBeNull();
  expect(boundsOf([{ type: 'Polygon', coordinates: [ring as never] }, { type: 'Point', coordinates: [47, 30] }])).toEqual([44, 30, 47, 34]);
  expect(shapeProblemOf('new row for relation "sites" violates check constraint "sites_geom_valid"')).toBe('crosses');
  expect(shapeProblemOf('new row for relation "sites" violates check constraint "sites_name_check"')).toBeUndefined();
});
