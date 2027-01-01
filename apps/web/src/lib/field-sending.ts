import type { PhotoReply, photoRequest, Sent, sendRequest, SendResult } from '@climact/core';
import { answersSchema } from '@climact/forms';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { describeError, log } from './log';

type Incoming = z.infer<typeof sendRequest>['submissions'][number];

/**
 * Answers that do not fit their questions are stored all the same and marked when they are read: the phone holds the only copy,
 * and refusing them would leave field data nobody can reach. Only what is not in the form of answers at all is refused.
 */
async function store(supabase: SupabaseClient, { id, version, site, collected_at, corrects, answers }: Incoming): Promise<SendResult> {
  const read = answersSchema.safeParse(answers);
  if (!read.success) return 'invalid';
  const { data, error } = await supabase.rpc('save_submission', {
    p_id: id, p_version: version, p_site: site, p_collected_at: collected_at, p_answers: read.data, p_corrects: corrects,
  });
  if (!error) return data as SendResult;
  if (error.code === '42501') return 'forbidden';
  if (error.code === '23503') return 'site';
  if (error.code === '23514') return 'invalid';
  log('api_error', { step: 'save', ...describeError(new Error(`submission could not be stored: ${error.code}`)) });
  return 'unavailable';
}

/** One after the other, each on its own: one that cannot be stored does not hold up the rest. */
export async function storeSubmissions(supabase: SupabaseClient, submissions: Incoming[]) {
  const results: { id: string; result: SendResult }[] = [];
  for (const one of submissions) results.push({ id: one.id, result: await store(supabase, one).catch((): SendResult => 'unavailable') });
  return results;
}

/** Called before a photo is sent, and again after. Every step can be repeated after a lost connection. */
export async function takePhoto(supabase: SupabaseClient, { id, submission, question }: z.infer<typeof photoRequest>): Promise<PhotoReply> {
  const found = await supabase.from('submissions').select('organization_id,project_id').eq('id', submission)
    .maybeSingle<{ organization_id: string; project_id: string }>();
  if (found.error) throw new Error(`submission could not be read: ${found.error.code}`);
  if (!found.data) return { state: 'refused' };
  const { organization_id, project_id } = found.data;
  const announced = await supabase.from('submission_photos').insert({ id, organization_id, project_id, submission_id: submission, question_key: question });
  if (announced.error && announced.error.code !== '23505') {
    if (announced.error.code !== '42501') throw new Error(`photo could not be announced: ${announced.error.code}`);
    // Once the answers are decided about, no photo is added. One that had arrived before counts as arrived.
  }
  if (announced.error) {
    const finished = await supabase.rpc('finish_photo', { p_id: id });
    if (!finished.error) return { state: 'arrived' };
    if (finished.error.code !== 'P0002') throw new Error(`photo could not be finished: ${finished.error.code}`);
    if (announced.error.code === '42501') return { state: 'refused' };
  }
  const address = await supabase.storage.from('photos').createSignedUploadUrl(`${organization_id}/${project_id}/${submission}/${id}`);
  if (!address.error) return { state: 'send', url: address.data.signedUrl };
  // Announced in time, but decided about before it came.
  if ('status' in address.error && [400, 403].includes(Number(address.error.status))) return { state: 'refused' };
  throw new Error('no address for a photo');
}

const latest = 50;
const mostReturned = 200;
type Row = { id: string; project_id: string; form_version_id: string; site_id: string | null; status: Sent['status']; revision: number; review_note: string | null; collected_at: string; answers: unknown };
const columns = 'id,project_id,form_version_id,site_id,status,revision,review_note,collected_at,answers';

export async function loadSent(supabase: SupabaseClient, person: string): Promise<Sent[]> {
  const own = () => supabase.from('submissions').select(columns).eq('collected_by', person).is('imported_from', null).order('received_at', { ascending: false });
  const [recent, returned] = await Promise.all([own().limit(latest).returns<Row[]>(), own().eq('status', 'returned').limit(mostReturned).returns<Row[]>()]);
  const error = recent.error ?? returned.error;
  if (error) throw new Error(`sent answers could not be read: ${error.code}`);
  const rows = [...new Map([...returned.data!, ...recent.data!].map((row) => [row.id, row])).values()];
  if (!rows.length) return [];
  const versions = await supabase.from('form_versions').select('id,form_id,name,name_ar').in('id', [...new Set(rows.map((row) => row.form_version_id))])
    .returns<{ id: string; form_id: string; name: string; name_ar: string | null }[]>();
  if (versions.error) throw new Error(`form versions could not be read: ${versions.error.code}`);
  const named = new Map(versions.data.map((version) => [version.id, version]));
  return rows.flatMap((row) => {
    const version = named.get(row.form_version_id);
    if (!version) return [];
    return {
      id: row.id, project_id: row.project_id, form_id: version.form_id, version_id: version.id, name: version.name, name_ar: version.name_ar,
      status: row.status, revision: row.revision, note: row.review_note, collected_at: row.collected_at, site: row.site_id,
      answers: row.status === 'returned' ? row.answers : null,
    };
  });
}
