import { z } from 'zod';

export const kinds = ['ngo', 'ingo', 'un_agency', 'university', 'government', 'research', 'other'] as const;
// Iraq first, then the rest of the region.
export const countries = [
  'IQ', 'AE', 'BH', 'DJ', 'DZ', 'EG', 'IR', 'JO', 'KW', 'LB', 'LY', 'MA', 'MR', 'OM', 'PS', 'QA', 'SA', 'SD', 'SO', 'SY', 'TN', 'TR', 'YE',
] as const;

export type OrganizationField = 'name' | 'name_ar' | 'kind' | 'country_code' | 'website' | 'description';
export type OrganizationFormState = {
  status: 'idle' | 'saved' | 'error';
  problem?: 'denied' | 'unavailable';
  fields?: OrganizationField[];
  values?: Partial<Record<OrganizationField, string>>;
};

export const emptyAsNull = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), schema.nullable());

// The limits repeat the database's own checks, to explain a problem before it gets there.
const basics = {
  name: z.string().trim().min(2).max(200),
  kind: z.enum(kinds),
  country_code: z.enum(countries),
};
export const createSchema = z.object(basics);
export const settingsSchema = z.object({
  ...basics,
  name_ar: emptyAsNull(z.string().trim().min(2).max(200)),
  website: emptyAsNull(z.string().trim().max(500).pipe(z.url({ protocol: /^https?$/ }))),
  description: emptyAsNull(z.string().trim().max(2000)),
});

/** The part of the web address that names the organization. Arabic names have no Latin letters to use. */
export function slugFor(name: string, suffix: string) {
  const latin = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
  return `${latin || 'org'}-${suffix}`;
}

export const displayName = (org: { name: string; name_ar: string | null }, locale: string) =>
  (locale === 'ar' && org.name_ar) || org.name;
