import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/routing';
import { type AuditEntry, type AuditField, describe } from '@/lib/audit-rules';
import { countryName } from '@/lib/country-names';
import type { Role } from '@/lib/member-rules';
import { displayName, type kinds } from '@/lib/organization-rules';
import { loadOrganization } from '@/lib/organizations';
import type { ProjectRole, ProjectStatus } from '@/lib/project-rules';
import { requireUser } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('audit'))('title') };
}

const pageSize = 50;
type Person = { user_id: string; full_name: string; email: string };

export default async function LogPage({ params, searchParams }: PageProps<'/[locale]/o/[slug]/log'>) {
  const { locale, slug } = await params;
  const { organization, can } = await loadOrganization(locale, slug);
  if (!can('audit.read')) notFound();
  const { supabase } = await requireUser(locale);

  const { before } = await searchParams;
  const older = typeof before === 'string' && /^\d{1,15}$/.test(before) ? before : undefined;
  let query = supabase
    .from('audit_log')
    .select('id,actor_id,action,table_name,record_id,old_data,new_data,created_at')
    .eq('organization_id', organization.id);
  if (older) query = query.lt('id', older);
  // One more than a page holds tells whether there are older entries.
  const { data, error } = await query
    .order('id', { ascending: false })
    .limit(pageSize + 1)
    .returns<AuditEntry[]>();
  if (error) throw new Error(`audit log could not be read: ${error.code}`);
  const entries = data.slice(0, pageSize).map((entry) => ({ ...entry, ...describe(entry) }));

  const ids = [...new Set(entries.flatMap(({ actor_id, person }) => [actor_id, person]).filter((id) => !!id))];
  const people = await supabase.rpc('audit_people', { p_org: organization.id, p_users: ids });
  if (people.error) throw new Error(`people of the audit log could not be read: ${people.error.code}`);
  const known = new Map((people.data as Person[]).map((person) => [person.user_id, person]));

  const projects = await supabase.from('projects').select('id,code,name,name_ar').eq('organization_id', organization.id);
  if (projects.error) throw new Error(`projects of the audit log could not be read: ${projects.error.code}`);
  const projectNames = new Map(projects.data.map((p) => [p.id as string, `${p.code} · ${displayName(p as never, locale)}`]));

  const t = await getTranslations('audit');
  const projectRoles = await getTranslations('projects.roles');
  const projectStatuses = await getTranslations('projects.statuses');
  const roles = await getTranslations('members.roles');
  const kindNames = await getTranslations('organizations.kinds');
  const format = await getFormatter();

  const personName = (id: string) => {
    const person = known.get(id);
    if (!person) return t('deletedAccount');
    return (
      <>
        <bdi>{person.full_name}</bdi> <bdi className="break-all text-muted">{person.email}</bdi>
      </>
    );
  };
  const show = (field: AuditField, value: unknown, inProject: boolean) => {
    if (value === null || value === undefined || value === '') return t('empty');
    if (typeof value === 'boolean') return t(value ? 'yes' : 'no');
    const text = String(value);
    if (field === 'role' && inProject) return projectRoles(text as ProjectRole);
    if (field === 'status' && inProject) return projectStatuses(text as ProjectStatus);
    if (field === 'role') return roles(text as Role);
    if (field === 'status') return t(`statuses.${text as 'active' | 'suspended'}`);
    if (field === 'location_sensitivity') return t(value === 'restricted' ? 'yes' : 'no');
    if (field === 'kind') return kindNames(text as (typeof kinds)[number]);
    if (field === 'country_code') return countryName(text, locale);
    return text;
  };

  return (
    <div className="max-w-2xl py-10">
      <h1 className="text-3xl font-semibold">{t('title')}</h1>
      <p className="mt-3 leading-relaxed text-muted">{t('text')}</p>
      {entries.length === 0 && <p className="mt-8">{t('none')}</p>}
      <ol className="mt-8 grid gap-4">
        {entries.map(({ id, event, person, project, site, email, role, changes, actor_id, created_at }) => (
          <li key={id} className="rounded-lg border border-line bg-surface p-5 leading-relaxed">
            <p className="font-semibold">{t(`events.${event}`)}</p>
            {project && (
              <p className="wrap-anywhere">
                <bdi>{projectNames.get(project) ?? t('deletedProject')}</bdi>
              </p>
            )}
            {site && (
              <p className="wrap-anywhere">
                <bdi>{site}</bdi>
              </p>
            )}
            {person && (project || person !== actor_id) && <p>{personName(person)}</p>}
            {email && (
              <p className="break-all">
                <bdi>{email}</bdi>
              </p>
            )}
            {role && (
              <p>
                {t('fields.role')}: {show('role', role, !!project)}
              </p>
            )}
            {changes.length > 0 && (
              <dl className="mt-1 grid gap-1">
                {changes.map(({ field, from, to }) => (
                  <div key={field}>
                    <dt className="inline text-muted">{t(`fields.${field}`)}: </dt>
                    <dd className="inline wrap-anywhere">
                      {t.rich('change', {
                        from: () => <bdi>{show(field, from, !!project)}</bdi>,
                        to: () => <bdi className="font-semibold">{show(field, to, !!project)}</bdi>,
                      })}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <p className="mt-2 border-t border-line pt-2">
              {t('by')} {actor_id ? personName(actor_id) : t('system')}
            </p>
            <time dateTime={created_at} className="text-muted">
              {format.dateTime(new Date(created_at), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Baghdad' })}
            </time>
          </li>
        ))}
      </ol>
      <nav aria-label={t('pages')} className="mt-8 flex flex-wrap gap-6">
        {older && (
          <Link href={`/o/${slug}/log`} className="py-2 text-river underline underline-offset-4">
            {t('newest')}
          </Link>
        )}
        {data.length > pageSize && (
          <Link
            href={{ pathname: `/o/${slug}/log`, query: { before: entries.at(-1)!.id } }}
            className="py-2 text-river underline underline-offset-4"
          >
            {t('older')}
          </Link>
        )}
      </nav>
    </div>
  );
}
