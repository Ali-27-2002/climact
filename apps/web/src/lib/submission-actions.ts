'use server';

// Sending answers and photos does not refresh the page: it would close a form that was archived while photos are still being sent.

import { answerProblems, cleanAnswers, definitionSchema } from '@climact/forms';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { localeOf } from './form-locale';
import { logFailure } from './log-failure';
import { loadProject } from './projects';
import {
  needsNote, type PhotoProblem, photoSchema, reviewSchema, type ReviewState, type SubmissionProblem, submissionSchema,
} from './submission-rules';
import { requireUser } from './supabase';

const text = (form: FormData, name: string) => String(form.get(name) ?? '');

function failed(step: string, error: { code?: string; statusCode?: string }): { problem: 'denied' | 'unavailable' } {
  if (error.code === '42501' || error.code === 'P0002') return { problem: 'denied' };
  void logFailure('submission_failed', step, { code: error.code ?? error.statusCode });
  return { problem: 'unavailable' };
}

/** Stores the answers. The same submission can be sent again after a lost connection: it is stored once. */
export async function sendSubmission(form: FormData): Promise<{ problem?: SubmissionProblem }> {
  const { supabase } = await requireUser(localeOf(form));
  const input = submissionSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { problem: 'invalid' };
  const { submission, version, site, collected_at, corrects } = input.data;
  const asked = await supabase.from('form_versions').select('definition').eq('id', version).maybeSingle<{ definition: unknown }>();
  if (asked.error) return failed('questions', asked.error);
  if (!asked.data) return { problem: 'denied' };
  const definition = definitionSchema.parse(asked.data.definition);
  const answers = cleanAnswers(definition, input.data.answers);
  if (Object.keys(answerProblems(definition, answers)).length) return { problem: 'invalid' };
  const { data, error } = await supabase.rpc('save_submission', {
    p_id: submission,
    p_version: version,
    p_site: site,
    p_collected_at: collected_at,
    p_answers: answers,
    p_corrects: corrects,
  });
  if (error?.code === '23503') return { problem: 'site' };
  if (error) return failed('save', error);
  if (data === 'conflict') return { problem: corrects ? 'closed' : 'sentBefore' };
  return {};
}

/** Announces a photo that the answers name, and returns the address the browser sends it to; none if it is here already. */
export async function preparePhoto(form: FormData): Promise<{ problem: PhotoProblem } | { url?: string }> {
  const locale = localeOf(form);
  const { supabase } = await requireUser(locale);
  const input = photoSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { problem: 'unavailable' };
  const { photo, submission, question } = input.data;
  const { organization, project } = await loadProject(locale, text(form, 'slug'), text(form, 'project'));
  const { error } = await supabase
    .from('submission_photos')
    .insert({ id: photo, organization_id: organization.id, project_id: project.id, submission_id: submission, question_key: question });
  if (error && error.code !== '23505') return failed('announce', error);
  // Announced before: the file may have arrived too, with only the answer lost.
  if (error && !(await supabase.rpc('finish_photo', { p_id: photo })).error) return {};
  const path = `${organization.id}/${project.id}/${submission}/${photo}`;
  const address = await supabase.storage.from('photos').createSignedUploadUrl(path);
  if (address.error) return failed('address', address.error);
  return { url: address.data.signedUrl };
}

/** The photo has arrived; from now on it is shown. */
export async function finishPhoto(form: FormData): Promise<{ problem?: PhotoProblem }> {
  const { supabase } = await requireUser(localeOf(form));
  const id = z.uuid().safeParse(form.get('photo'));
  if (!id.success) return { problem: 'unavailable' };
  const { error } = await supabase.rpc('finish_photo', { p_id: id.data });
  if (error) return failed('finish', error);
  return {};
}

/** Decides about the answers as the reviewer saw them. */
export async function reviewSubmission(_: ReviewState, form: FormData): Promise<ReviewState> {
  const { supabase } = await requireUser(localeOf(form));
  const note = text(form, 'note');
  const input = reviewSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { problem: 'unavailable', note };
  const { submission, revision, status, decision } = input.data;
  if (needsNote(status, decision) && !input.data.note) return { problem: 'note' };
  const { error } = await supabase.rpc('review_submission', {
    p_id: submission,
    p_revision: revision,
    p_status: status,
    p_decision: decision,
    p_note: input.data.note,
  });
  if (error?.code === '55000') return { problem: 'changed', note };
  if (error) return { ...failed('review', error), note };
  revalidatePath('/[locale]/o/[slug]', 'layout');
  return { saved: true };
}
