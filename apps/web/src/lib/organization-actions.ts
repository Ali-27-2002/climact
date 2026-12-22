'use server';

import { randomBytes } from 'node:crypto';
import { hasLocale } from 'next-intl';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ZodError } from 'zod';
import { routing } from '@/i18n/routing';
import { logFailure } from './log-failure';
import { createSchema, type OrganizationField, type OrganizationFormState, settingsSchema, slugFor } from './organization-rules';
import { requireUser } from './supabase';

const localeOf = (form: FormData) => {
  const locale = form.get('locale');
  return hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
};

const typed = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string')) as OrganizationFormState['values'];

const invalid = (error: ZodError, form: FormData): OrganizationFormState => ({
  status: 'error',
  fields: [...new Set(error.issues.map((issue) => issue.path[0] as OrganizationField))],
  values: typed(form),
});

function failed(step: string, code: string, form: FormData): OrganizationFormState {
  if (code === '42501') return { status: 'error', problem: 'denied', values: typed(form) };
  void logFailure('organization_failed', step, { code });
  return { status: 'error', problem: 'unavailable', values: typed(form) };
}

export async function createOrganization(_: OrganizationFormState, form: FormData): Promise<OrganizationFormState> {
  const locale = localeOf(form);
  const { supabase } = await requireUser(locale);
  const input = createSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return invalid(input.error, form);

  // The random ending avoids clashes, and with them any hint that another organization has the same name.
  const slug = slugFor(input.data.name, randomBytes(3).toString('hex'));
  const { error } = await supabase.rpc('create_organization', {
    p_name: input.data.name,
    p_slug: slug,
    p_kind: input.data.kind,
    p_country: input.data.country_code,
  });
  if (error) return failed('create', error.code, form);
  redirect(`/${locale}/o/${slug}`);
}

export async function updateOrganization(_: OrganizationFormState, form: FormData): Promise<OrganizationFormState> {
  const { supabase } = await requireUser(localeOf(form));
  const input = settingsSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return invalid(input.error, form);

  // The slug comes from the browser. The database changes the row only if this person may update it.
  const { data, error } = await supabase
    .from('organizations')
    .update(input.data)
    .eq('slug', String(form.get('slug')))
    .select('id');
  if (error) return failed('update', error.code, form);
  if (!data.length) return failed('update', '42501', form);
  revalidatePath('/[locale]/o/[slug]', 'layout');
  return { status: 'saved' };
}
