import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import { zoneName } from '@/lib/country-names';
import { displayName } from '@/lib/organization-rules';
import { loadOrganization } from '@/lib/organizations';
import type { ActivityStatus, TaskStatus } from '@/lib/plan-rules';
import { requireUser } from '@/lib/supabase';
import { openWork, workViews } from '@/lib/work';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('work'))('title') };
}

const most = 200;
type Work = {
  id: string;
  project_id: string;
  name: string;
  name_ar: string | null;
  due: string | null;
  person: string | null;
  overdue: boolean;
} & ({ kind: 'tasks'; status: TaskStatus } | { kind: 'activities'; status: ActivityStatus });

export default async function WorkPage({ params, searchParams }: PageProps<'/[locale]/o/[slug]/work'>) {
  const { locale, slug } = await params;
  const { organization, can } = await loadOrganization(locale, slug);
  if (!can('org.access')) return null;
  const { supabase, user } = await requireUser(locale);
  const { show } = await searchParams;
  const view = workViews.find((name) => name === show) ?? 'overdue';

  const [work, projects, profiles] = await Promise.all([
    openWork(supabase, organization.id, view, user.id, 'id,kind,project_id,name,name_ar,status,due,person,overdue')
      .order('due')
      .limit(most)
      .returns<Work[]>(),
    supabase
      .from('projects')
      .select('id,name,name_ar')
      .eq('organization_id', organization.id)
      .returns<{ id: string; name: string; name_ar: string | null }[]>(),
    supabase.from('profiles').select('id,full_name'),
  ]);
  const error = work.error ?? projects.error ?? profiles.error;
  if (error) throw new Error(`open work could not be read: ${error.code}`);

  const t = await getTranslations('work');
  const plan = await getTranslations('plan');
  const format = await getFormatter();
  const projectOf = new Map(projects.data!.map((project) => [project.id, project]));
  const names = new Map(profiles.data!.map((p) => [p.id as string, p.full_name as string]));

  return (
    <div className="max-w-2xl py-10">
      <h1 className="text-3xl font-semibold">{t('title')}</h1>
      <p className="mt-3 leading-relaxed text-muted">{t('text', { zone: zoneName(organization.timezone, locale) })}</p>
      <nav aria-label={t('title')} className="mt-6 flex flex-wrap gap-x-5">
        {workViews.map((name) => (
          <Link
            key={name}
            href={{ pathname: `/o/${slug}/work`, query: { show: name } }}
            aria-current={name === view ? 'page' : undefined}
            className="py-2 text-river underline underline-offset-4 aria-[current=page]:font-semibold aria-[current=page]:text-ink aria-[current=page]:no-underline"
          >
            {t(`views.${name}`)}
          </Link>
        ))}
      </nav>
      <p role="status" className="mt-6">
        {work.count ? t('count', { count: work.count }) : t(`none.${view}`)}
        {work.count! > most && ` ${t('most', { most })}`}
      </p>
      <ul className="mt-5 grid gap-4">
        {work.data!.map((item) => {
          const project = projectOf.get(item.project_id);
          return (
            <li key={item.id} className="rounded-lg border border-line bg-surface p-5">
              <p className="text-lg font-semibold wrap-anywhere">
                <bdi>{displayName(item, locale)}</bdi>
              </p>
              <p className="mt-1 text-muted">
                {t(`kinds.${item.kind}`)} ·{' '}
                {item.kind === 'tasks' ? plan(`taskStatuses.${item.status}`) : plan(`activityStatuses.${item.status}`)}
              </p>
              <p className={item.overdue ? 'mt-1 font-semibold text-alarm' : 'mt-1'}>
                {item.due
                  ? t(item.overdue ? 'wasDue' : 'due', {
                      // A calendar day, not a moment: shown as entered.
                      date: format.dateTime(new Date(item.due), { dateStyle: 'long', timeZone: 'UTC' }),
                    })
                  : t('noDate')}
              </p>
              <p className="mt-1">
                {item.person ? <bdi>{names.get(item.person) || plan('noName')}</bdi> : plan('nobody')}
                {item.person === user.id && ` (${plan('you')})`}
              </p>
              {project && (
                <Link
                  href={`/o/${slug}/projects/${project.id}/plan`}
                  className="mt-1 inline-block py-2 wrap-anywhere text-river underline underline-offset-4"
                >
                  <bdi>{displayName(project, locale)}</bdi>
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
