'use server';

import { problemsOf } from '@climact/forms';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { localeOf } from './form-locale';
import {
  draftSchema, type FormDraftState, type FormNameField, formNames, type ImportedForm, importedSchema, mostFormBytes, type NewFormState,
} from './form-rules';
import { logFailure } from './log-failure';
import { loadProject } from './projects';
import { requireUser } from './supabase';

const refresh = () => revalidatePath('/[locale]/o/[slug]', 'layout');
const text = (form: FormData, name: string) => String(form.get(name) ?? '');
const invalid = (error: { issues: { path: PropertyKey[] }[] }) => [...new Set(error.issues.map(({ path }) => path[0] as FormNameField))];

export async function createForm(_: NewFormState, data: FormData): Promise<NewFormState> {
  const locale = localeOf(data);
  const { supabase, user } = await requireUser(locale);
  const values = { name: text(data, 'name'), name_ar: text(data, 'name_ar') };
  const names = formNames.safeParse(values);
  if (!names.success) return { fields: invalid(names.error), values };
  const { organization, project } = await loadProject(locale, text(data, 'slug'), text(data, 'project'));
  const { data: rows, error } = await supabase
    .from('forms')
    .insert({ ...names.data, organization_id: organization.id, project_id: project.id, created_by: user.id })
    .select('id');
  if (error?.code === '42501') return { problem: 'denied', values };
  if (error) {
    void logFailure('form_failed', 'create', { code: error.code });
    return { problem: 'unavailable', values };
  }
  refresh();
  redirect(`/${locale}/o/${organization.slug}/projects/${project.id}/forms/${rows[0]!.id}`);
}

/** Makes a form with questions that the browser read from a file. It stays a draft until someone looks at it and publishes it. */
export async function importForm(data: FormData): Promise<ImportedForm> {
  const locale = localeOf(data);
  const { supabase, user } = await requireUser(locale);
  const names = formNames.safeParse({ name: text(data, 'name'), name_ar: text(data, 'name_ar') });
  const sent = importedSchema.safeParse({ form: data.get('form') ?? undefined, definition: text(data, 'definition') });
  if (!sent.success) return { problem: 'unavailable' };
  const { definition } = sent.data;
  let { form } = sent.data;
  if (!names.success) return { fields: invalid(names.error), form };
  if (Buffer.byteLength(JSON.stringify(definition)) > mostFormBytes) return { problem: 'size', form };
  const { organization, project } = await loadProject(locale, text(data, 'slug'), text(data, 'project'));
  if (!form) {
    const { data: rows, error } = await supabase
      .from('forms')
      .insert({ ...names.data, organization_id: organization.id, project_id: project.id, created_by: user.id })
      .select('id');
    if (error?.code === '42501') return { problem: 'denied' };
    if (error) {
      void logFailure('form_failed', 'import', { code: error.code });
      return { problem: 'unavailable' };
    }
    form = rows[0]!.id as string;
  }
  const saved = await supabase.rpc('save_form_draft', {
    p_form: form, p_name: names.data.name, p_name_ar: names.data.name_ar, p_definition: definition, p_edits: 0,
  });
  refresh();
  if (!saved.error) return { form };
  if (saved.error.code === 'P0002') return { problem: 'denied', form };
  if (saved.error.code === '23514') return { problem: 'size', form };
  void logFailure('form_failed', 'import', { code: saved.error.code });
  return { problem: 'unavailable', form };
}

/** Saves the draft, and publishes it if that was asked for and nothing is missing. */
export async function saveDraft(before: FormDraftState, data: FormData): Promise<FormDraftState> {
  const locale = localeOf(data);
  const { supabase } = await requireUser(locale);
  const names = formNames.safeParse({ name: text(data, 'name'), name_ar: text(data, 'name_ar') });
  const draft = draftSchema.safeParse(Object.fromEntries(data));
  if (!draft.success) return { ...before, fields: undefined, problem: 'unavailable' };
  const { form, definition, stamp } = draft.data;
  if (!names.success) return { ...before, problem: undefined, fields: invalid(names.error) };

  const failed = (step: string, code: string): FormDraftState => {
    if (code === 'P0002') return { ...before, fields: undefined, problem: 'denied' };
    if (code === '55000') return { ...before, fields: undefined, problem: 'changed' };
    if (code === '23514') return { ...before, fields: undefined, problem: 'size' };
    void logFailure('form_failed', step, { code });
    return { ...before, fields: undefined, problem: 'unavailable' };
  };
  const saved = await supabase.rpc('save_form_draft', {
    p_form: form,
    p_name: names.data.name,
    p_name_ar: names.data.name_ar,
    p_definition: definition,
    p_edits: draft.data.edits,
  });
  if (saved.error) return failed('save', saved.error.code);
  const state: FormDraftState = { edits: saved.data as number, saved: stamp };
  refresh();
  if (data.get('intent') !== 'publish') return state;

  if (problemsOf(definition).length) return { ...state, problem: 'incomplete' };
  if (!state.edits) return { ...state, problem: 'unchanged' };
  const published = await supabase.rpc('publish_form', { p_form: form, p_edits: state.edits });
  if (published.error) return { ...failed('publish', published.error.code), ...state };
  refresh();
  const { organization, project } = await loadProject(locale, text(data, 'slug'), text(data, 'project'));
  redirect(`/${locale}/o/${organization.slug}/projects/${project.id}/forms`);
}

export async function archiveForm(_: NewFormState, data: FormData): Promise<NewFormState> {
  const { supabase } = await requireUser(localeOf(data));
  const archived_at = data.get('archive') === 'yes' ? new Date().toISOString() : null;
  const { data: rows, error } = await supabase.from('forms').update({ archived_at }).eq('id', text(data, 'form')).select('id');
  if (error && error.code !== '42501') {
    void logFailure('form_failed', 'archive', { code: error.code });
    return { problem: 'unavailable' };
  }
  if (error || !rows.length) return { problem: 'denied' };
  refresh();
  return {};
}
