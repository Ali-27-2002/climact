'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { cleanFileName, documentChange, type DocumentProblem, fileProblem, typeOf } from './document-rules';
import { localeOf } from './form-locale';
import { logFailure } from './log-failure';
import { loadProject } from './projects';
import { requireUser } from './supabase';

const refresh = () => revalidatePath('/[locale]/o/[slug]', 'layout');
const text = (form: FormData, name: string) => String(form.get(name) ?? '');

function failed(step: string, error: { code?: string; statusCode?: string }): { problem: DocumentProblem } {
  if (error.code === '42501' || error.code === 'P0002') return { problem: 'denied' };
  void logFailure('document_failed', step, { code: error.code ?? error.statusCode });
  return { problem: 'unavailable' };
}

/**
 * Announces a file and returns the address the browser sends it to. Files do not pass through this server,
 * which accepts only small requests. The address works for this one file and cannot replace another.
 */
export async function prepareDocument(
  form: FormData,
): Promise<{ problem: DocumentProblem } | { id: string; url: string; type: string }> {
  const locale = localeOf(form);
  const { supabase, user } = await requireUser(locale);
  const name = cleanFileName(text(form, 'name'));
  const problem = fileProblem({ name, size: Number(text(form, 'size')) });
  if (problem) return { problem };
  const { organization, project } = await loadProject(locale, text(form, 'slug'), text(form, 'project'));
  const { data, error } = await supabase
    .from('documents')
    .insert({
      organization_id: organization.id,
      project_id: project.id,
      name,
      restricted: form.get('restricted') === 'on',
      uploaded_by: user.id,
    })
    .select('id,storage_path')
    .single();
  if (error) return failed('announce', error);
  const address = await supabase.storage.from('documents').createSignedUploadUrl(data.storage_path);
  if (address.error) return failed('address', address.error);
  return { id: data.id, url: address.data.signedUrl, type: typeOf(name)! };
}

/** The file has arrived; from now on others see it. */
export async function finishDocument(form: FormData): Promise<{ problem?: DocumentProblem }> {
  const { supabase } = await requireUser(localeOf(form));
  const id = z.uuid().safeParse(form.get('document'));
  if (!id.success) return { problem: 'unavailable' };
  const { error } = await supabase.rpc('finish_document', { p_id: id.data });
  if (error) return failed('finish', error);
  refresh();
  return {};
}

export async function changeDocument(_: { problem?: DocumentProblem }, form: FormData): Promise<{ problem?: DocumentProblem }> {
  const { supabase } = await requireUser(localeOf(form));
  const input = documentChange.safeParse(Object.fromEntries(form));
  if (!input.success) return { problem: 'unavailable' };
  const { document, do: change } = input.data;
  const rows = supabase.from('documents');
  if (change === 'remove') {
    const found = await rows.select('storage_path').eq('id', document).maybeSingle();
    if (found.error) return failed('remove', found.error);
    // The file first: its rules ask for the row. A file that is already gone is not an error.
    const file = found.data && (await supabase.storage.from('documents').remove([found.data.storage_path]));
    if (file?.error) return failed('remove', file.error);
  }
  const { data, error } = await (change === 'remove' ? rows.delete() : rows.update({ restricted: change === 'restrict' }))
    .eq('id', document)
    .select('id');
  if (error) return failed(change, error);
  if (!data.length) return { problem: 'denied' };
  refresh();
  return {};
}
