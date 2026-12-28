import type { FieldWork } from '@climact/core';
import type { SupabaseClient } from '@supabase/supabase-js';

const page = 1000; // the most rows Supabase gives in one answer
type Rows<T> = PromiseLike<{ data: T[] | null; error: { code: string } | null }>;

/** All rows, however many. Goes on after the last id, so rows added meanwhile shift nothing. */
async function all<T extends { id: string }>(name: string, read: (after: string) => Rows<T>) {
  const rows: T[] = [];
  for (let after = '00000000-0000-0000-0000-000000000000'; ; after = rows.at(-1)!.id) {
    const { data, error } = await read(after);
    if (error) throw new Error(`${name} could not be read: ${error.code}`);
    rows.push(...data!);
    if (data!.length < page) return rows;
  }
}
const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, 'en', { numeric: true });

type Named = { id: string; name: string; name_ar: string | null };
type Organization = Named & { timezone: string; status: string; require_mfa: boolean };
type Project = Named & { organization_id: string; code: string };
type Site = Named & { project_id: string; code: string };
type Version = Named & { project_id: string; form_id: string; version: number; published_at: string };

/** The projects, sites and forms this person may see. The access rules of the database decide, as on the pages. */
export async function loadFieldWork(supabase: SupabaseClient, secondStepUsed: boolean): Promise<FieldWork> {
  const [organizations, projects, sites, forms, versions] = await Promise.all([
    all<Organization>('organizations', (after) =>
      supabase.from('organizations').select('id,name,name_ar,timezone,status,require_mfa').gt('id', after).order('id').limit(page).returns<Organization[]>(),
    ),
    all<Project>('projects', (after) =>
      supabase.from('projects').select('id,organization_id,code,name,name_ar').neq('status', 'archived').gt('id', after).order('id').limit(page).returns<Project[]>(),
    ),
    all<Site>('sites', (after) =>
      supabase.from('sites').select('id,project_id,code,name,name_ar').is('archived_at', null).gt('id', after).order('id').limit(page).returns<Site[]>(),
    ),
    all<{ id: string }>('forms', (after) =>
      supabase.from('forms').select('id').is('archived_at', null).gt('id', after).order('id').limit(page).returns<{ id: string }[]>(),
    ),
    // People who build forms may read drafts too; nobody fills those in.
    all<Version>('form versions', (after) =>
      supabase.from('form_versions').select('id,project_id,form_id,version,name,name_ar,published_at').not('published_at', 'is', null).gt('id', after).order('id').limit(page).returns<Version[]>(),
    ),
  ]);

  const inUse = new Set(forms.map(({ id }) => id));
  const newest = new Map<string, Version>();
  for (const version of versions) {
    if (inUse.has(version.form_id) && version.version > (newest.get(version.form_id)?.version ?? 0)) newest.set(version.form_id, version);
  }
  const sitesOf = Map.groupBy(sites, ({ project_id }) => project_id);
  const formsOf = Map.groupBy(newest.values(), ({ project_id }) => project_id);
  return {
    organizations: organizations.map(({ status, require_mfa, ...organization }) => ({
      id: organization.id,
      name: organization.name,
      name_ar: organization.name_ar,
      timezone: organization.timezone,
      blocked: status !== 'active' ? 'suspended' : require_mfa && !secondStepUsed ? 'mfa' : null,
    })),
    projects: projects.sort(byCode).map(({ id, organization_id, code, name, name_ar }) => ({
      id,
      organization_id,
      code,
      name,
      name_ar,
      sites: (sitesOf.get(id) ?? []).sort(byCode).map((site) => ({ id: site.id, code: site.code, name: site.name, name_ar: site.name_ar })),
      forms: (formsOf.get(id) ?? [])
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((v) => ({ id: v.form_id, name: v.name, name_ar: v.name_ar, version_id: v.id, version: v.version, published_at: v.published_at })),
    })),
  };
}

/** The questions of a published version, or null if there is none that this person may see. */
export async function loadFormVersion(supabase: SupabaseClient, id: string) {
  const { data, error } = await supabase
    .from('form_versions')
    .select('id,definition')
    .eq('id', id)
    .not('published_at', 'is', null)
    .maybeSingle<{ id: string; definition: unknown }>();
  if (error) throw new Error(`form version could not be read: ${error.code}`);
  return data;
}
