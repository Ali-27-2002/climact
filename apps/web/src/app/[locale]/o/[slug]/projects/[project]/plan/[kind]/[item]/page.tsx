import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { PlanForm } from '@/components/plan-form';
import { Link } from '@/i18n/routing';
import { displayName } from '@/lib/organization-rules';
import { loadPlan } from '@/lib/plan';
import { activityStatuses, priorities, taskStatuses } from '@/lib/plan-rules';

type Props = PageProps<'/[locale]/o/[slug]/projects/[project]/plan/[kind]/[item]'>;

const titles = {
  activities: { new: 'newActivity', edit: 'editActivity' },
  tasks: { new: 'newTask', edit: 'editTask' },
} as const;
const titleOf = (kind: string, item: string) =>
  Object.hasOwn(titles, kind) ? titles[kind as keyof typeof titles][item === 'new' ? 'new' : 'edit'] : notFound();

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { kind, item } = await params;
  return { title: (await getTranslations('plan'))(titleOf(kind, item)) };
}

/** Adds ("new") or changes one activity or task. */
export default async function PlanItemPage({ params }: Props) {
  const { locale, slug, project, kind, item } = await params;
  const title = titleOf(kind, item);
  const { can, activities, tasks, team, sites } = await loadPlan(locale, slug, project);
  if (!can('plan.write')) notFound();
  const t = await getTranslations('plan');

  const isTask = kind === 'tasks';
  const found = item === 'new' ? null : (isTask ? tasks : activities).find(({ id }) => id === item);
  if (found === undefined) notFound();
  const task = isTask ? tasks.find(({ id }) => id === item) : undefined;
  // Names are chosen freely, so whoever may see the address sees both.
  const people = team.map(({ id, name, email }) => ({ value: id, label: [name || t('noName'), email].filter(Boolean).join(' · ') }));

  return (
    <section className="max-w-2xl py-10">
      <Link href={`/o/${slug}/projects/${project}/plan`} className="inline-block py-2 text-river underline underline-offset-4">
        {t('title')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t(title)}</h1>
      {!team.length && <p className="mt-3 leading-relaxed text-muted">{t('noTeam')}</p>}
      <PlanForm
        kind={isTask ? 'tasks' : 'activities'}
        submit={t('save')}
        slug={slug}
        project={project}
        id={found?.id}
        initial={found ?? (isTask ? { status: 'open', priority: 'normal' } : { status: 'planned', completion: 0 })}
        options={
          isTask
            ? {
                assignee_id: people,
                priority: priorities.map((value) => ({ value, label: t(`priorities.${value}`) })),
                status: taskStatuses.map((value) => ({ value, label: t(`taskStatuses.${value}`) })),
                activity_id: activities.map((activity) => ({ value: activity.id, label: displayName(activity, locale) })),
                // An archived site is offered only where it is already chosen.
                site_id: sites
                  .filter(({ id, archived_at }) => !archived_at || id === task?.site_id)
                  .map((site) => ({ value: site.id, label: `${site.code} · ${displayName(site, locale)}` })),
              }
            : { responsible_id: people, status: activityStatuses.map((value) => ({ value, label: t(`activityStatuses.${value}`) })) }
        }
      />
    </section>
  );
}
