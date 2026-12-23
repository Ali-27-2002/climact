import { type Answers, answersSchema, definitionSchema } from '@climact/forms';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { loadProject } from './projects';
import { requireUser } from './supabase';

type Row = { id: string; form_version_id: string; site_id: string | null; collected_by: string | null; collected_at: string; received_at: string };
type Version = { id: string; version: number; name: string; name_ar: string | null };
type SiteName = { id: string; code: string; name: string; name_ar: string | null };
export type Photo = { id: string; uploaded_at: string | null };
const columns = 'id,form_version_id,site_id,collected_by,collected_at,received_at';
export const pageSize = 50;

async function open(locale: string, slug: string, project: string) {
  const loaded = await loadProject(locale, slug, project);
  // Viewers may not read answers, which can be personal.
  if (!loaded.can('submission.read_all') && !loaded.can('submission.create')) notFound();
  const { supabase, user } = await requireUser(locale);
  const [versions, sites, profiles] = await Promise.all([
    supabase.from('form_versions').select('id,version,name,name_ar').eq('project_id', loaded.project.id).returns<Version[]>(),
    supabase.from('sites').select('id,code,name,name_ar').eq('project_id', loaded.project.id).returns<SiteName[]>(),
    supabase.from('profiles').select('id,full_name').returns<{ id: string; full_name: string }[]>(),
  ]);
  const error = versions.error ?? sites.error ?? profiles.error;
  if (error) throw new Error(`names for submissions could not be read: ${error.code}`);
  const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((row) => [row.id, row]));
  const [version, site, person] = [byId(versions.data!), byId(sites.data!), byId(profiles.data!)];
  const describe = (row: Row) => ({
    ...row,
    version: version.get(row.form_version_id)!,
    site: site.get(row.site_id ?? ''),
    collector: person.get(row.collected_by ?? '')?.full_name,
    own: row.collected_by === user.id,
  });
  return { ...loaded, supabase, describe };
}

/** Submissions this person may read, latest first. */
export async function loadSubmissions(locale: string, slug: string, project: string, before?: string) {
  const { supabase, describe, ...loaded } = await open(locale, slug, project);
  let query = supabase.from('submissions').select(columns).eq('project_id', loaded.project.id);
  if (before) query = query.lt('received_at', before);
  // One more than a page holds tells whether there are older ones.
  const { data, error } = await query.order('received_at', { ascending: false }).limit(pageSize + 1).returns<Row[]>();
  if (error) throw new Error(`submissions could not be read: ${error.code}`);
  return { ...loaded, submissions: data.slice(0, pageSize).map(describe), more: data.length > pageSize };
}

/** One submission with the questions exactly as they were asked, and its photos. */
export async function loadSubmission(locale: string, slug: string, project: string, id: string) {
  const { supabase, describe, ...loaded } = await open(locale, slug, project);
  if (!z.uuid().safeParse(id).success) notFound();
  const [row, photos] = await Promise.all([
    supabase.from('submissions').select(`${columns},answers`).eq('project_id', loaded.project.id).eq('id', id).maybeSingle<Row & { answers: unknown }>(),
    supabase.from('submission_photos').select('id,uploaded_at').eq('submission_id', id).returns<Photo[]>(),
  ]);
  const error = row.error ?? photos.error;
  if (error) throw new Error(`submission could not be read: ${error.code}`);
  if (!row.data) notFound();
  const asked = await supabase.from('form_versions').select('definition').eq('id', row.data.form_version_id).single<{ definition: unknown }>();
  if (asked.error) throw new Error(`questions of a submission could not be read: ${asked.error.code}`);
  const answers: Answers = answersSchema.parse(row.data.answers);
  return {
    ...loaded,
    submission: describe(row.data),
    definition: definitionSchema.parse(asked.data.definition),
    answers,
    arrived: new Set(photos.data!.filter(({ uploaded_at }) => uploaded_at).map((photo) => photo.id)),
  };
}
