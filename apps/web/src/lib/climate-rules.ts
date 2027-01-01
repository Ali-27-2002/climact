import { z } from 'zod';

const text = z.string().min(1);
const day = z.string().regex(/^\d{4}-\d\d-\d\d$/);

/** A climate value together with everything that explains it. There is no type for a bare number, on purpose. */
const recordSchema = z.object({
  id: z.number(),
  indicator_id: z.enum(['rainfall', 'rainfall_normal', 'rainfall_percent', 'temperature_mean', 'temperature_max', 'temperature_min']),
  indicator_name: text,
  indicator_name_ar: text,
  value: z.number().nullable(),
  unit: text,
  missing_reason: z.enum(['provider_fill_value', 'insufficient_coverage', 'normal_too_low', 'cloud']).nullable(),
  coverage: z.number().nullable(),
  finality: z.enum(['near_real_time', 'preliminary', 'final']),
  period_start: day,
  period_end: day,
  retrieved_at: text,
  area_name: text,
  area_name_ar: z.string().nullable(),
  boundary_version: text,
  source_name: text,
  provider: text,
  homepage_url: text,
  licence: text,
  licence_url: text,
  attribution: text,
  dataset_name: text,
  dataset_version: text,
  data_kind: z.enum(['observed', 'modelled', 'estimated']),
  spatial_resolution: text,
  citation: text,
  doi: z.string().nullable(),
  provider_version: z.string().nullable(),
  methodology_name: text,
  methodology_name_ar: text,
  methodology_version: text,
  methodology_description: text,
  methodology_description_ar: text,
}).refine(({ value, missing_reason }) => (value === null) === (missing_reason !== null));

export type ClimateRecord = z.infer<typeof recordSchema>;
export type Indicator = ClimateRecord['indicator_id'];
export const climateColumns = Object.keys(recordSchema.shape).join(',');
/** Throws if any part of the explanation is missing. */
export const readRecords = (rows: unknown) => z.array(recordSchema).parse(rows);

export const spans = [24, 60, 120] as const;
export type Span = (typeof spans)[number];
export const readSpan = (value: unknown): Span => spans.find((one) => String(one) === value) ?? 24;

const monthOf = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const firstDay = (month: number) => `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-01`;

/** Values that begin after this day belong to the span, which ends with the last whole month. */
export function startOf(span: Span, today: string) {
  return new Date(Date.parse(firstDay(monthOf(today) - span)) - 86_400_000).toISOString().slice(0, 10);
}

/** One entry per month, also for months without any record, so that a chart shows them as empty. */
export function byMonth(records: ClimateRecord[]) {
  const found = new Map<number, Partial<Record<Indicator, ClimateRecord>>>();
  for (const one of records) {
    const month = monthOf(one.period_start);
    found.set(month, { ...found.get(month), [one.indicator_id]: one });
  }
  if (!found.size) return [];
  const [first, last] = [Math.min(...found.keys()), Math.max(...found.keys())];
  return Array.from({ length: last - first + 1 }, (_, n) => ({ month: firstDay(first + n), ...found.get(first + n) }));
}
export type Month = ReturnType<typeof byMonth>[number];

/** Round steps for an axis that holds these values. Rain begins at zero. */
export function axisSteps(values: number[], fromZero: boolean) {
  const low = fromZero ? 0 : Math.min(...values);
  const high = Math.max(...values, fromZero ? 1 : low + 1);
  const rough = (high - low) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough)!;
  const from = Math.floor(low / step);
  return Array.from({ length: Math.ceil(high / step) - from + 1 }, (_, n) => Number(((from + n) * step).toFixed(6)));
}

/** What to write under a figure, with the day on which it was fetched. */
export const fullCitation = (one: ClimateRecord, fetched: string) =>
  [one.citation, one.provider_version && one.provider_version !== one.dataset_version ? one.provider_version : '', one.doi ? `https://doi.org/${one.doi}` : one.homepage_url, fetched]
    .filter(Boolean)
    .join(', ');
