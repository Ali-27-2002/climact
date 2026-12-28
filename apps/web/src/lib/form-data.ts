import { type Answers, answersSchema, type Definition, definitionSchema } from '@climact/forms';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { loadForm, newestPublished } from './forms';
import { displayName } from './organization-rules';
import type { Shape } from './site-rules';
import { requireUser } from './supabase';
import { columnKeys, type ColumnNames, type ExportRow } from './table-rules';

const pageSize = 500;

async function columnNames(locale: string) {
  const t = await getTranslations({ locale, namespace: 'data.columns' });
  return Object.fromEntries(columnKeys.map((key) => [key, t(key)])) as ColumnNames;
}

/** A form with everything its table needs. Only for those who may read all answers. */
export async function loadFormData(locale: string, slug: string, project: string, id: string) {
  const loaded = await loadForm(locale, slug, project, id, newestPublished);
  if (!loaded.can('submission.read_all')) notFound();
  const { supabase } = await requireUser(locale);
  const { data, error } = await supabase.from('form_versions').select('id,version,definition,published_at').eq('form_id', loaded.form.id)
    .order('version', { ascending: false }).returns<{ id: string; version: number; definition: unknown; published_at: string | null }[]>();
  if (error) throw new Error(`questions of a form could not be read: ${error.code}`);
  const asked = data.filter(({ published_at }) => published_at).map((v) => ({ id: v.id, version: v.version, definition: definitionSchema.parse(v.definition) }));
  const [ar, en] = await Promise.all(['ar', 'en'].map(columnNames));
  return { ...loaded, supabase, asked, names: [ar!, en!], own: locale === 'ar' ? ar! : en! };
}
type Loaded = Awaited<ReturnType<typeof loadFormData>>;

/** How many answers a download holds. */
export async function countAnswers({ supabase, asked }: Loaded, approvedOnly: boolean) {
  let query = supabase.from('submissions').select('id', { count: 'exact', head: true }).in('form_version_id', asked.map(({ id }) => id));
  if (approvedOnly) query = query.eq('status', 'approved');
  const { count, error } = await query;
  if (error) throw new Error(`answers could not be counted: ${error.code}`);
  return count ?? 0;
}

type Row = {
  id: string; form_version_id: string; site_id: string | null; collected_by: string | null; collected_at: string; received_at: string; status: string;
  imported_from: string | null; answers: unknown;
};
type SiteRow = { id: string; code: string; name: string; name_ar: string | null; location_sensitivity: string; geom?: Shape };

/** All answers to a form, in the order they arrived. */
export async function loadRows(locale: string, { supabase, project, asked }: Loaded, approvedOnly: boolean, withShapes: boolean, address: string): Promise<ExportRow[]> {
  const t = await getTranslations('submissions');
  const [sites, people] = await Promise.all([
    supabase.from('sites').select(`id,code,name,name_ar,location_sensitivity${withShapes ? ',geom' : ''}`).eq('project_id', project.id).returns<SiteRow[]>(),
    supabase.from('profiles').select('id,full_name').returns<{ id: string; full_name: string }[]>(),
  ]);
  const problem = sites.error ?? people.error;
  if (problem) throw new Error(`names for a download could not be read: ${problem.code}`);
  const site = new Map(sites.data!.map((s) => [s.id, { code: s.code, name: displayName(s, locale), restricted: s.location_sensitivity !== 'normal', geom: s.geom }]));
  const person = new Map(people.data!.map((p) => [p.id, p.full_name]));
  const version = new Map(asked.map((v) => [v.id, v]));
  const rows: Row[] = [];
  // Page by page after the last id, so that answers arriving meanwhile cannot push one out.
  for (;;) {
    let query = supabase.from('submissions')
      .select('id,form_version_id,site_id,collected_by,collected_at,received_at,status,imported_from,answers')
      .in('form_version_id', asked.map(({ id }) => id));
    if (approvedOnly) query = query.eq('status', 'approved');
    if (rows.length) query = query.gt('id', rows.at(-1)!.id);
    const { data, error } = await query.order('id').limit(pageSize).returns<Row[]>();
    if (error) throw new Error(`answers for a download could not be read: ${error.code}`);
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  // Rows of one import are microseconds apart, which Date does not see; the database leaves out zeros at the end.
  const micro = (time: string) => (time.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0');
  rows.sort((a, b) => Date.parse(a.received_at) - Date.parse(b.received_at) || micro(a.received_at).localeCompare(micro(b.received_at)));
  return rows.map((row) => {
    const { version: number, definition } = version.get(row.form_version_id) as { version: number; definition: Definition };
    return {
      id: row.id,
      status: t(`statuses.${row.status as 'approved'}`),
      collected_at: row.collected_at,
      received_at: row.received_at,
      site: site.get(row.site_id ?? ''),
      sender: person.get(row.collected_by ?? '') ?? t(row.collected_by ? 'outside' : 'nobody'),
      version: number,
      file: row.imported_from,
      link: `${address}/${row.id}`,
      answers: answersSchema.parse(row.answers) as Answers,
      definition,
    };
  });
}
