'use server';

import { cleanAnswers, definitionSchema } from '@climact/forms';
import { revalidatePath } from 'next/cache';
import { localeOf } from './form-locale';
import { type ImportProblem, importProblems, importSchema } from './import-rules';
import { logFailure } from './log-failure';
import { requireUser } from './supabase';

function failed(step: string, error: { code?: string }): { problem: ImportProblem } {
  if (error.code === '42501') return { problem: 'denied' };
  if (error.code === '23503') return { problem: 'site' };
  void logFailure('import_failed', step, { code: error.code });
  return { problem: 'unavailable' };
}

/** Stores one part of a file, all of it or nothing. The browser has checked the rows; this server does not rely on that. */
export async function importRows(form: FormData): Promise<{ problem: ImportProblem } | { added: number; known: number }> {
  const { supabase } = await requireUser(localeOf(form));
  const input = importSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { problem: 'invalid' };
  const { version, file, rows } = input.data;
  const asked = await supabase.from('form_versions').select('definition,project_id').eq('id', version).maybeSingle<{ definition: unknown; project_id: string }>();
  if (asked.error) return failed('questions', asked.error);
  if (!asked.data) return { problem: 'denied' };
  const definition = definitionSchema.parse(asked.data.definition);
  const now = Date.now();
  const fits = rows.every(({ answers, collected_at }) => {
    const same = Object.keys(cleanAnswers(definition, answers)).length === Object.keys(answers).length;
    return same && !Object.keys(importProblems(definition, answers)).length && Date.parse(collected_at) <= now;
  });
  if (!fits) return { problem: 'invalid' };
  // Rows of a file that was downloaded here, whose answers are still here.
  const references = rows.map(({ reference }) => reference).filter(Boolean);
  const here = new Set<string>();
  if (references.length) {
    const found = await supabase.from('submissions').select('id').eq('project_id', asked.data.project_id).in('id', references).returns<{ id: string }[]>();
    if (found.error) return failed('known', found.error);
    for (const { id } of found.data) here.add(id);
  }
  const fresh = rows.filter(({ reference }) => !here.has(reference));
  if (!fresh.length) return { added: 0, known: rows.length };
  const { data, error } = await supabase.rpc('import_submissions', {
    p_version: version,
    p_file: file,
    p_rows: fresh.map(({ id, site, collected_at, answers }) => ({ id, site, collected_at, answers: cleanAnswers(definition, answers) })),
  });
  if (error) return failed('save', error);
  revalidatePath('/[locale]/o/[slug]', 'layout');
  return { added: data as number, known: rows.length - (data as number) };
}
