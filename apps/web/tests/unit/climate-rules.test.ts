import { describe, expect, it } from 'vitest';
import { axisSteps, byMonth, fullCitation, readRecords, readSpan, startOf } from '../../src/lib/climate-rules';

const record = {
  id: 1, indicator_id: 'rainfall', indicator_name: 'Rainfall', indicator_name_ar: 'الأمطار', value: 12.5, unit: 'mm', missing_reason: null, coverage: 1,
  finality: 'final', period_start: '2026-11-01', period_end: '2026-11-30', retrieved_at: '2026-12-20T05:00:00+00:00', area_name: 'Well', area_name_ar: null,
  boundary_version: '1', source_name: 'CHIRPS v3', provider: 'CHC', homepage_url: 'https://example.org', licence: 'CC BY 4.0', licence_url: 'https://example.org/l',
  attribution: 'CHC', dataset_name: 'Monthly', dataset_version: '3.0', data_kind: 'estimated', spatial_resolution: '0.05°', citation: 'CHIRPS3', doi: '10.15780/G2JQ0P',
  provider_version: '3.0', methodology_name: 'Mean', methodology_name_ar: 'متوسط', methodology_version: '1', methodology_description: 'x', methodology_description_ar: 'x',
};

describe('a climate value', () => {
  it('is read with everything that explains it', () => expect(readRecords([record])).toHaveLength(1));
  it.each(['source_name', 'area_name', 'period_start', 'methodology_name', 'data_kind', 'citation', 'spatial_resolution'])('is refused without %s', (key) => {
    expect(() => readRecords([{ ...record, [key]: null }])).toThrow();
  });
  it('is a number or a gap with a reason, never neither', () => {
    expect(() => readRecords([{ ...record, value: null }])).toThrow();
    expect(() => readRecords([{ ...record, missing_reason: 'cloud' }])).toThrow();
    expect(readRecords([{ ...record, value: null, missing_reason: 'insufficient_coverage' }])[0]!.value).toBeNull();
  });
  it('is cited with its version, address and date', () => {
    const [one] = readRecords([record]);
    expect(fullCitation(one!, '2026-12-20')).toBe('CHIRPS3, https://doi.org/10.15780/G2JQ0P, 2026-12-20');
    expect(fullCitation({ ...one!, doi: null, provider_version: 'v2.10.0' }, '2026-12-20')).toBe('CHIRPS3, v2.10.0, https://example.org, 2026-12-20');
  });
});

describe('months', () => {
  it('without a record stay in the row, empty', () => {
    const months = byMonth(readRecords([record, { ...record, id: 2, period_start: '2027-02-01', period_end: '2027-02-28' }]));
    expect(months.map(({ month, rainfall }) => [month, rainfall?.value])).toEqual([['2026-11-01', 12.5], ['2026-12-01', undefined], ['2027-01-01', undefined], ['2027-02-01', 12.5]]);
  });
  it('of a span are the last whole ones', () => {
    // 24 months up to December 2026 begin with January 2025.
    expect(startOf(24, '2027-01-15')).toBe('2024-12-31');
    expect(startOf(60, '2026-03-01')).toBe('2021-02-28');
  });
  it('have known spans only', () => expect([readSpan('60'), readSpan('61'), readSpan(undefined)]).toEqual([60, 24, 24]));
});

it('an axis holds all values in round steps', () => {
  expect(axisSteps([0, 83], true)).toEqual([0, 50, 100]);
  expect(axisSteps([-3.2, 44], false)).toEqual([-20, 0, 20, 40, 60]);
  expect(axisSteps([0, 0], true)).toEqual([0, 0.5, 1]);
});
