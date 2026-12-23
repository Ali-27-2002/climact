import { type Definition, definitionSchema, emptyDefinition } from '@climact/forms';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { loadProject } from './projects';
import { requireUser } from './supabase';

export type Form = { id: string; name: string; name_ar: string | null; archived_at: string | null };
type Version = {
  id: string;
  form_id: string;
  version: number;
  edits: number;
  name: string | null;
  name_ar: string | null;
  published_at: string | null;
  published_by: string | null;
};
const versionColumns = 'id,form_id,version,edits,name,name_ar,published_at,published_by';

async function open(locale: string, slug: string, project: string) {
  const loaded = await loadProject(locale, slug, project);
  // Viewers may not know a project's questions.
  if (!loaded.can('form.write') && !loaded.can('submission.create')) notFound();
  return { ...loaded, supabase: (await requireUser(locale)).supabase };
}

/** The forms of a project, each with its latest published version and whether there is a draft. */
export async function loadForms(locale: string, slug: string, project: string) {
  const { supabase, ...loaded } = await open(locale, slug, project);
  const [forms, versions] = await Promise.all([
    supabase.from('forms').select('id,name,name_ar,archived_at').eq('project_id', loaded.project.id).order('created_at').returns<Form[]>(),
    supabase.from('form_versions').select(versionColumns).eq('project_id', loaded.project.id).order('version', { ascending: false }).returns<Version[]>(),
  ]);
  const error = forms.error ?? versions.error;
  if (error) throw new Error(`forms could not be read: ${error.code}`);
  return {
    ...loaded,
    forms: forms.data!.map((form) => {
      const own = versions.data!.filter(({ form_id }) => form_id === form.id);
      return { ...form, published: own.find(({ published_at }) => published_at), draft: own.some(({ published_at }) => !published_at) };
    }),
  };
}

export const newestPublished = 'newest';

/** One form with its versions, newest first, and the questions of the version asked for, or of the newest. */
export async function loadForm(locale: string, slug: string, project: string, id: string, version?: number | typeof newestPublished) {
  const { supabase, ...loaded } = await open(locale, slug, project);
  if (!z.uuid().safeParse(id).success) notFound();
  const [form, versions] = await Promise.all([
    supabase.from('forms').select('id,name,name_ar,archived_at').eq('project_id', loaded.project.id).eq('id', id).maybeSingle<Form>(),
    supabase.from('form_versions').select(versionColumns).eq('form_id', id).order('version', { ascending: false }).returns<Version[]>(),
  ]);
  const error = form.error ?? versions.error;
  if (error) throw new Error(`form could not be read: ${error.code}`);
  if (!form.data) notFound();
  const shown = version
    ? versions.data!.find((v) => v.published_at && (version === newestPublished || v.version === version))
    : versions.data![0];
  if (version && !shown) notFound();
  let definition: Definition = emptyDefinition;
  if (shown) {
    const row = await supabase.from('form_versions').select('definition').eq('id', shown.id).single<{ definition: unknown }>();
    if (row.error) throw new Error(`form version could not be read: ${row.error.code}`);
    definition = definitionSchema.parse(row.data.definition);
  }
  return { ...loaded, form: form.data, versions: versions.data!, shown, definition };
}
