'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { localeOf } from './form-locale';
import { logFailure } from './log-failure';
import { loadProject } from './projects';
import { readShape, shapeProblemOf, type Shape, type SiteField, type SiteFormState, siteSchema } from './site-rules';
import { loadSite } from './sites';
import { requireUser } from './supabase';

const refresh = () => revalidatePath('/[locale]/o/[slug]', 'layout');
const text = (form: FormData, name: string) => String(form.get(name) ?? '');
const typed = (form: FormData): SiteFormState['values'] => ({
  code: text(form, 'code'),
  name: text(form, 'name'),
  name_ar: text(form, 'name_ar'),
  restricted: text(form, 'restricted'),
});

function read(form: FormData): { refused: SiteFormState } | { row: Record<string, unknown> & { geom: Shape } } {
  const input = siteSchema.safeParse(Object.fromEntries(form));
  const place = readShape(text(form, 'geom'));
  if (!input.success || 'problem' in place)
    return {
      refused: {
        status: 'error',
        fields: [...new Set(input.error?.issues.map((issue) => issue.path[0] as SiteField))],
        shape: 'problem' in place ? place.problem : undefined,
        values: typed(form),
      },
    };
  return { row: { ...input.data, geom: place.shape, location_sensitivity: form.get('restricted') ? 'restricted' : 'normal' } };
}

function failed(step: string, error: { code: string; message: string }, form: FormData): SiteFormState {
  const values = typed(form);
  if (error.code === '42501') return { status: 'error', problem: 'denied', values };
  if (error.code === '23505') return { status: 'error', problem: 'codeTaken', fields: ['code'], values };
  const shape = error.code === '23514' ? shapeProblemOf(error.message) : undefined;
  if (shape) return { status: 'error', shape, values };
  void logFailure('site_failed', step, { code: error.code });
  return { status: 'error', problem: 'unavailable', values };
}
const denied = { code: '42501', message: '' };

export async function createSite(_: SiteFormState, form: FormData): Promise<SiteFormState> {
  const locale = localeOf(form);
  const { supabase, user } = await requireUser(locale);
  const input = read(form);
  if ('refused' in input) return input.refused;
  const { organization, project } = await loadProject(locale, text(form, 'slug'), text(form, 'project'));
  const { error } = await supabase
    .from('sites')
    .insert({ ...input.row, organization_id: organization.id, project_id: project.id, created_by: user.id });
  if (error) return failed('create', error, form);
  refresh();
  redirect(`/${locale}/o/${organization.slug}/projects/${project.id}/sites`);
}

export async function updateSite(_: SiteFormState, form: FormData): Promise<SiteFormState> {
  const locale = localeOf(form);
  const { supabase } = await requireUser(locale);
  const input = read(form);
  if ('refused' in input) return input.refused;
  const { site } = await loadSite(locale, text(form, 'slug'), text(form, 'project'), text(form, 'site'));
  const { data, error } = await supabase.from('sites').update(input.row).eq('id', site.id).select('id');
  if (error || !data.length) return failed('update', error ?? denied, form);
  refresh();
  return { status: 'saved' };
}

export async function archiveSite(_: SiteFormState, form: FormData): Promise<SiteFormState> {
  const locale = localeOf(form);
  const { supabase } = await requireUser(locale);
  const { organization, project, site } = await loadSite(locale, text(form, 'slug'), text(form, 'project'), text(form, 'site'));
  const archived_at = form.get('archive') === 'yes' ? new Date().toISOString() : null;
  const { data, error } = await supabase.from('sites').update({ archived_at }).eq('id', site.id).select('id');
  if (error || !data.length) return failed('archive', error ?? denied, form);
  refresh();
  redirect(`/${locale}/o/${organization.slug}/projects/${project.id}/sites`);
}
