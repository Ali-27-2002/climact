import { type Answers, answersSchema, definitionSchema } from '@climact/forms';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { displayName } from './organization-rules';
import { loadProject } from './projects';
import type { SubmissionStatus } from './submission-rules';
import { requireUser } from './supabase';

type Row = {
  id: string; form_version_id: string; site_id: string | null; collected_by: string | null; collected_at: string; received_at: string;
  revision: number; status: SubmissionStatus; reviewed_by: string | null; reviewed_at: string | null; imported_from: string | null;
};
type Revision = {
  revision: number; site_id: string | null; answers: unknown;
  reviewed_by: string | null; reviewed_at: string | null; review_note: string | null; replaced_at: string;
};
type Version = { id: string; version: number; name: string; name_ar: string | null };
type SiteName = { id: string; code: string; name: string; name_ar: string | null };
export type Photo = { id: string; uploaded_at: string | null };
const columns = 'id,form_version_id,site_id,collected_by,collected_at,received_at,revision,status,reviewed_by,reviewed_at,imported_from';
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
  const nameOf = (id: string | null) => person.get(id ?? '')?.full_name;
  const siteOf = (id: string | null) => site.get(id ?? '');
  const describe = <T extends Row>(row: T) => ({
    ...row,
    version: version.get(row.form_version_id)!,
    site: siteOf(row.site_id),
    collector: nameOf(row.collected_by),
    reviewer: nameOf(row.reviewed_by),
    own: row.collected_by === user.id,
  });
  return { ...loaded, supabase, describe, nameOf, siteOf };
}

/** Submissions this person may read, latest first. */
export async function loadSubmissions(locale: string, slug: string, project: string, status?: SubmissionStatus, before?: string) {
  const { supabase, describe, ...loaded } = await open(locale, slug, project);
  let query = supabase.from('submissions').select(columns).eq('project_id', loaded.project.id);
  if (status) query = query.eq('status', status);
  if (before) query = query.lt('received_at', before);
  // One more than a page holds tells whether there are older ones.
  const { data, error } = await query.order('received_at', { ascending: false }).limit(pageSize + 1).returns<Row[]>();
  if (error) throw new Error(`submissions could not be read: ${error.code}`);
  return { ...loaded, submissions: data.slice(0, pageSize).map(describe), more: data.length > pageSize };
}

/** The sites that answers can be about. One that was archived since it was chosen stays in the list. */
export async function loadSiteChoices(locale: string, project: string, chosen?: SiteName) {
  const { supabase } = await requireUser(locale);
  const { data, error } = await supabase
    .from('sites')
    .select('id,code,name,name_ar')
    .eq('project_id', project)
    .is('archived_at', null)
    .order('code')
    .returns<SiteName[]>();
  if (error) throw new Error(`sites could not be read: ${error.code}`);
  const all = chosen && !data.some(({ id }) => id === chosen.id) ? [chosen, ...data] : data;
  return all.map((site) => ({ id: site.id, name: `${site.code} · ${displayName(site, locale)}` }));
}

/** What waits for this person: answers to review, and own answers to correct. */
export async function loadWaiting(locale: string, project: string, can: (permission: string) => boolean) {
  const { supabase, user } = await requireUser(locale);
  const count = async (status: SubmissionStatus, own: boolean) => {
    let query = supabase.from('submissions').select('id', { count: 'exact', head: true }).eq('project_id', project).eq('status', status);
    if (own) query = query.eq('collected_by', user.id);
    const { count: found, error } = await query;
    if (error) throw new Error(`waiting submissions could not be counted: ${error.code}`);
    return found ?? 0;
  };
  const [review, correct] = await Promise.all([
    can('submission.review') ? count('submitted', false) : 0,
    can('submission.create') ? count('returned', true) : 0,
  ]);
  return { review, correct };
}

/** One submission with the questions exactly as they were asked, its photos, and what it was before each correction. */
export async function loadSubmission(locale: string, slug: string, project: string, id: string) {
  const { supabase, describe, nameOf, siteOf, ...loaded } = await open(locale, slug, project);
  if (!z.uuid().safeParse(id).success) notFound();
  const [row, photos, revisions] = await Promise.all([
    supabase.from('submissions').select(`${columns},answers,review_note`).eq('project_id', loaded.project.id).eq('id', id).maybeSingle<Row & { answers: unknown; review_note: string | null }>(),
    supabase.from('submission_photos').select('id,uploaded_at').eq('submission_id', id).returns<Photo[]>(),
    supabase
      .from('submission_revisions')
      .select('revision,site_id,answers,reviewed_by,reviewed_at,review_note,replaced_at')
      .eq('submission_id', id)
      .order('revision', { ascending: false })
      .returns<Revision[]>(),
  ]);
  const error = row.error ?? photos.error ?? revisions.error;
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
    earlier: revisions.data!.map((before) => ({
      ...before,
      answers: answersSchema.parse(before.answers) as Answers,
      reviewer: nameOf(before.reviewed_by),
      site: siteOf(before.site_id),
    })),
    arrived: new Set(photos.data!.filter(({ uploaded_at }) => uploaded_at).map((photo) => photo.id)),
  };
}

/** Every site by its code, archived ones too: old answers can be about them. */
export async function loadSiteCodes(locale: string, project: string) {
  const { supabase } = await requireUser(locale);
  const { data, error } = await supabase.from('sites').select('id,code').eq('project_id', project).returns<{ id: string; code: string }[]>();
  if (error) throw new Error(`sites could not be read: ${error.code}`);
  return data;
}
