import { z } from 'zod';
import { emptyAsNull } from './organization-rules';

export const projectStatuses = ['draft', 'pending_approval', 'active', 'on_hold', 'completed', 'cancelled', 'archived'] as const;
export type ProjectStatus = (typeof projectStatuses)[number];
export const projectRoles = ['manager', 'meal_officer', 'collector', 'viewer'] as const;
export type ProjectRole = (typeof projectRoles)[number];
export const currencies = [
  'USD', 'EUR', 'IQD', 'GBP', 'SEK', 'NOK', 'DKK', 'CHF', 'CAD', 'JPY', 'AED', 'SAR', 'KWD', 'QAR', 'JOD',
] as const;

export const projectFields = [
  'code', 'name', 'name_ar', 'status', 'start_date', 'end_date', 'funder', 'budget_amount', 'budget_currency', 'description',
] as const;
export type ProjectField = (typeof projectFields)[number];
export type ProjectFormState = {
  status: 'idle' | 'saved' | 'error';
  problem?: 'denied' | 'unavailable' | 'codeTaken';
  fields?: ProjectField[];
  values?: Partial<Record<ProjectField, string>>;
};
export type TeamState = { problem?: 'denied' | 'unavailable' };

/** Arabic digits, decimal and thousands signs as Latin ones. */
export const latinDigits = (text: string) =>
  text
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',');

/**
 * An amount as people type it: Arabic or Latin digits, with or without thousands separators.
 * "1,5" could mean one and a half or fifteen, so it is refused rather than guessed.
 */
export function plainAmount(text: string) {
  const latin = latinDigits(text);
  return /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(latin) ? latin.replace(/,/g, '') : latin;
}

// The limits repeat the database's own checks, to explain a problem before it gets there.
export const projectSchema = z
  .object({
    code: z.string().trim().min(1).max(40),
    name: z.string().trim().min(2).max(300),
    name_ar: emptyAsNull(z.string().trim().min(2).max(300)),
    status: z.enum(projectStatuses),
    start_date: emptyAsNull(z.iso.date()),
    end_date: emptyAsNull(z.iso.date()),
    funder: emptyAsNull(z.string().trim().max(300)),
    budget_amount: emptyAsNull(z.string().transform(plainAmount).pipe(z.string().regex(/^\d{1,12}(\.\d{1,2})?$/))),
    budget_currency: z.enum(currencies),
    description: emptyAsNull(z.string().trim().max(4000)),
  })
  .refine(({ start_date, end_date }) => !start_date || !end_date || end_date >= start_date, { path: ['end_date'] })
  // The form always sends a currency; without an amount it means nothing.
  .transform((project) => ({ ...project, budget_currency: project.budget_amount === null ? null : project.budget_currency }));

export const teamAddition = z.object({ user: z.uuid(), role: z.enum(projectRoles) });
export const teamChange = teamAddition.extend({ do: z.enum(['role', 'remove']) });
